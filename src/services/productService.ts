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
 * Record stock-in receipts from soft drink companies.
 * Uses Weighted Average Cost (WAC) formula:
 * New Avg Cost = ((Current Stock * Old Cost) + (Received Qty * Purchase Price)) / (Current Stock + Received Qty)
 */
export async function recordStockReceipt(
  supplierName: string,
  invoiceRef: string,
  receiptDate: string,
  items: StockReceiptItem[],
  note: string,
  userName: string
): Promise<StockReceipt> {
  try {
    return await runTransaction(db, async (transaction) => {
      // 1. Read all product docs to calculate new Weighted Average Cost and stock
      const productSnaps = await Promise.all(
        items.map((item) => transaction.get(doc(db, PRODUCTS_COLLECTION, item.productId)))
      );

      let totalCost = 0;

      // 2. Perform calculations and updates
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        const snap = productSnaps[i];
        if (!snap.exists()) {
          throw new Error(`পণ্য পাওয়া যায়নি: ${item.productName}`);
        }

        const currentProduct = snap.data() as Product;
        const currentStock = currentProduct.stockCartons || 0;
        const currentCost = currentProduct.costPrice || 0;

        const newStock = currentStock + item.cartonQty;
        // WAC Calculation
        const newCostPrice =
          newStock > 0
            ? Math.round(
                (((currentStock * currentCost) + (item.cartonQty * item.unitCost)) / newStock) * 100
              ) / 100
            : item.unitCost;

        totalCost += item.totalCost;

        const pRef = doc(db, PRODUCTS_COLLECTION, item.productId);
        transaction.update(pRef, {
          stockCartons: newStock,
          costPrice: newCostPrice,
          updatedAt: new Date().toISOString(),
        });
      }

      // 3. Save receipt record
      const receiptRef = doc(collection(db, RECEIPTS_COLLECTION));
      const receiptData: StockReceipt = {
        id: receiptRef.id,
        supplierName,
        invoiceRef,
        receiptDate,
        items,
        totalCost,
        note,
        createdBy: userName,
        createdAt: new Date().toISOString(),
      };
      transaction.set(receiptRef, receiptData);

      return receiptData;
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, RECEIPTS_COLLECTION);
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
