import {
  collection,
  doc,
  getDocs,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  runTransaction,
  query,
  orderBy,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase/config';
import { Product, StockReceipt, StockReceiptItem } from '../types';

const PRODUCTS_COLLECTION = 'products';
const RECEIPTS_COLLECTION = 'stock_receipts';

export async function getProducts(): Promise<Product[]> {
  try {
    const q = query(collection(db, PRODUCTS_COLLECTION), orderBy('name'));
    const snapshot = await getDocs(q);
    return snapshot.docs.map((docSnap) => ({
      id: docSnap.id,
      ...docSnap.data(),
    })) as Product[];
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, PRODUCTS_COLLECTION);
  }
}

export async function getProduct(productId: string): Promise<Product | null> {
  try {
    const docSnap = await getDoc(doc(db, PRODUCTS_COLLECTION, productId));
    if (docSnap.exists()) {
      return { id: docSnap.id, ...docSnap.data() } as Product;
    }
    return null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `${PRODUCTS_COLLECTION}/${productId}`);
  }
}

export async function addProduct(
  productData: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>
): Promise<Product> {
  try {
    const productRef = doc(collection(db, PRODUCTS_COLLECTION));
    const now = new Date().toISOString();
    const newProduct: Product = {
      ...productData,
      id: productRef.id,
      createdAt: now,
      updatedAt: now,
    };
    await setDoc(productRef, newProduct);
    return newProduct;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, PRODUCTS_COLLECTION);
  }
}

export async function updateProduct(
  productId: string,
  updates: Partial<Omit<Product, 'id' | 'createdAt'>>
): Promise<void> {
  try {
    const productRef = doc(db, PRODUCTS_COLLECTION, productId);
    await updateDoc(productRef, {
      ...updates,
      updatedAt: new Date().toISOString(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `${PRODUCTS_COLLECTION}/${productId}`);
  }
}

export async function deleteProduct(productId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, PRODUCTS_COLLECTION, productId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `${PRODUCTS_COLLECTION}/${productId}`);
  }
}

/**
 * Record stock-in receipts from soft drink companies as PENDING.
 * Stock cartons and Weighted Average Cost (WAC) are ONLY added once the Admin approves the receipt.
 */
export async function recordStockReceipt(
  supplierName: string,
  invoiceRef: string,
  receiptDate: string,
  items: StockReceiptItem[],
  note: string,
  userName: string,
  userEmail: string = ''
): Promise<StockReceipt> {
  try {
    const receiptRef = doc(collection(db, RECEIPTS_COLLECTION));
    const totalCost = Math.round(
      items.reduce((sum, item) => sum + (Number(item.totalCost) || 0), 0) * 100
    ) / 100;

    const receiptData: StockReceipt = {
      id: receiptRef.id,
      supplierName: (supplierName || '').trim() || 'কোম্পানি সরবরাহকারী',
      invoiceRef: (invoiceRef || '').trim() || 'INW-' + Date.now().toString().slice(-6),
      receiptDate,
      items,
      totalCost,
      note: (note || '').trim(),
      status: 'pending',
      createdBy: userName || 'ম্যানেজার',
      createdByEmail: userEmail || '',
      createdAt: new Date().toISOString(),
    };
    await setDoc(receiptRef, receiptData);
    return receiptData;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, RECEIPTS_COLLECTION);
  }
}

/**
 * Admin approves a pending stock receipt, atomically adding cartons & updating WAC costPrice.
 */
export async function approveStockReceipt(
  receiptId: string,
  adminName: string
): Promise<void> {
  try {
    await runTransaction(db, async (transaction) => {
      // 1. ALL READS FIRST
      const receiptRef = doc(db, RECEIPTS_COLLECTION, receiptId);
      const receiptSnap = await transaction.get(receiptRef);
      if (!receiptSnap.exists()) {
        throw new Error('চালানটি ডাটাবেজে পাওয়া যায়নি');
      }

      const receipt = receiptSnap.data() as StockReceipt;
      if (receipt.status !== 'pending') {
        throw new Error('এই চালানটি ইতোমধ্যে প্রক্রিয়াকরণ করা হয়েছে');
      }

      const items = receipt.items || [];
      const uniqueProductIds = Array.from(
        new Set(items.map((it) => it.productId).filter(Boolean))
      );

      const productSnaps = await Promise.all(
        uniqueProductIds.map((pid) => transaction.get(doc(db, PRODUCTS_COLLECTION, pid)))
      );

      const productState = new Map<string, { stock: number; cost: number; name: string }>();
      uniqueProductIds.forEach((pid, idx) => {
        const snap = productSnaps[idx];
        if (snap.exists()) {
          const p = snap.data() as Product;
          productState.set(pid, {
            stock: Number(p.stockCartons) || 0,
            cost: Number(p.costPrice) || 0,
            name: p.name,
          });
        }
      });

      // Compute new stock & WAC sequentially across receipt items
      for (const item of items) {
        const cur = productState.get(item.productId);
        if (!cur) {
          throw new Error(`পণ্য পাওয়া যায়নি: ${item.productName}`);
        }
        const addQty = Number(item.cartonQty) || 0;
        const unitCost = Number(item.unitCost) || 0;
        const newStock = Math.round((cur.stock + addQty) * 100) / 100;
        const newCostPrice =
          newStock > 0
            ? Math.round((((cur.stock * cur.cost) + (addQty * unitCost)) / newStock) * 100) / 100
            : unitCost;

        productState.set(item.productId, {
          ...cur,
          stock: newStock,
          cost: newCostPrice,
        });
      }

      // 2. ALL WRITES AFTER ALL READS
      const now = new Date().toISOString();
      for (const [pid, updated] of productState.entries()) {
        transaction.update(doc(db, PRODUCTS_COLLECTION, pid), {
          stockCartons: updated.stock,
          costPrice: updated.cost,
          updatedAt: now,
        });
      }

      transaction.update(receiptRef, {
        status: 'approved',
        approvedBy: adminName || 'অ্যাডমিন',
        approvedAt: now,
      });
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `${RECEIPTS_COLLECTION}/${receiptId}`);
  }
}

/**
 * Admin rejects a pending stock receipt without modifying warehouse product stock.
 */
export async function rejectStockReceipt(
  receiptId: string,
  adminName: string,
  reason: string = ''
): Promise<void> {
  try {
    await runTransaction(db, async (transaction) => {
      const receiptRef = doc(db, RECEIPTS_COLLECTION, receiptId);
      const receiptSnap = await transaction.get(receiptRef);
      if (!receiptSnap.exists()) {
        throw new Error('চালানটি ডাটাবেজে পাওয়া যায়নি');
      }
      const receipt = receiptSnap.data() as StockReceipt;
      if (receipt.status !== 'pending') {
        throw new Error('এই চালানটি ইতোমধ্যে প্রক্রিয়াকরণ করা হয়েছে');
      }

      transaction.update(receiptRef, {
        status: 'rejected',
        approvedBy: adminName || 'অ্যাডমিন',
        approvedAt: new Date().toISOString(),
        rejectionReason: (reason || '').trim(),
      });
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `${RECEIPTS_COLLECTION}/${receiptId}`);
  }
}

export async function deleteStockReceipt(receiptId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, RECEIPTS_COLLECTION, receiptId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `${RECEIPTS_COLLECTION}/${receiptId}`);
  }
}

export async function getStockReceipts(): Promise<StockReceipt[]> {
  try {
    const q = query(collection(db, RECEIPTS_COLLECTION), orderBy('createdAt', 'desc'));
    const snapshot = await getDocs(q);
    return snapshot.docs.map((d) => ({ id: d.id, ...d.data() })) as StockReceipt[];
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, RECEIPTS_COLLECTION);
  }
}

/**
 * Seed initial Bangladeshi soft drink warehouse catalog
 */
export async function seedInitialBeverageData(): Promise<void> {
  const defaultProducts = [
    {
      name: 'কোকা-কোলা ৫০০ মি.লি.',
      brand: 'Coca-Cola',
      sizeVariant: '৫০০ মিলি পেট',
      bottlesPerCarton: 24,
      costPrice: 450,
      salePrice: 540,
      stockCartons: 80,
      minAlertStock: 20,
    },
    {
      name: 'স্প্রাইট ৫০০ মি.লি.',
      brand: 'Coca-Cola',
      sizeVariant: '৫০০ মিলি পেট',
      bottlesPerCarton: 24,
      costPrice: 500,
      salePrice: 600,
      stockCartons: 75,
      minAlertStock: 15,
    },
    {
      name: 'ফ্যান্টা ৫০০ মি.লি.',
      brand: 'Coca-Cola',
      sizeVariant: '৫০০ মিলি পেট',
      bottlesPerCarton: 24,
      costPrice: 450,
      salePrice: 540,
      stockCartons: 60,
      minAlertStock: 15,
    },
    {
      name: 'মাউন্টেন ডিউ ৫০০ মি.লি.',
      brand: 'PepsiCo (Transcom)',
      sizeVariant: '৫০০ মিলি পেট',
      bottlesPerCarton: 24,
      costPrice: 460,
      salePrice: 550,
      stockCartons: 70,
      minAlertStock: 20,
    },
    {
      name: 'সেভেন আপ ৫০০ মি.লি.',
      brand: 'PepsiCo (Transcom)',
      sizeVariant: '৫০০ মিলি পেট',
      bottlesPerCarton: 24,
      costPrice: 480,
      salePrice: 580,
      stockCartons: 65,
      minAlertStock: 15,
    },
    {
      name: 'মোজো ৫০০ মি.লি.',
      brand: 'Akij Food & Beverage',
      sizeVariant: '৫০০ মিলি পেট',
      bottlesPerCarton: 24,
      costPrice: 380,
      salePrice: 460,
      stockCartons: 110,
      minAlertStock: 25,
    },
    {
      name: 'স্পিড এনার্জি ড্রিংক ২৫০ মি.লি. ক্যান',
      brand: 'Akij Food & Beverage',
      sizeVariant: '২৫০ মিলি ক্যান',
      bottlesPerCarton: 24,
      costPrice: 620,
      salePrice: 720,
      stockCartons: 95,
      minAlertStock: 20,
    },
    {
      name: 'ক্লেমন ৫০০ মি.লি.',
      brand: 'Akij Food & Beverage',
      sizeVariant: '৫০০ মিলি পেট',
      bottlesPerCarton: 24,
      costPrice: 390,
      salePrice: 470,
      stockCartons: 50,
      minAlertStock: 15,
    },
    {
      name: 'প্রাণ আপ ৫০০ মি.লি.',
      brand: 'PRAN-RFL',
      sizeVariant: '৫০০ মিলি পেট',
      bottlesPerCarton: 24,
      costPrice: 375,
      salePrice: 450,
      stockCartons: 55,
      minAlertStock: 15,
    },
    {
      name: 'কোকা-কোলা ২৫০ মি.লি. ক্যান',
      brand: 'Coca-Cola',
      sizeVariant: '২৫০ মিলি ক্যান',
      bottlesPerCarton: 24,
      costPrice: 680,
      salePrice: 780,
      stockCartons: 40,
      minAlertStock: 10,
    },
  ];

  for (const item of defaultProducts) {
    await addProduct(item);
  }
}
