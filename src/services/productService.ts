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
import {
  generateNextProductCode,
  clampStr,
  nonNegRound2,
  isLocalValidationError,
  stripUndefined,
} from '../utils/bengaliUtils';
import {
  DEMO_MODE,
  readDemoCollection,
  mutateDemoDb,
  generateDemoId,
} from '../demo/demoStore';

const PRODUCTS_COLLECTION = 'products';
const RECEIPTS_COLLECTION = 'stock_receipts';

export async function getProducts(): Promise<Product[]> {
  if (DEMO_MODE) {
    return readDemoCollection('products').sort((a, b) => a.name.localeCompare(b.name));
  }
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
  if (DEMO_MODE) {
    return readDemoCollection('products').find((p) => p.id === productId) || null;
  }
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
  if (DEMO_MODE) {
    return mutateDemoDb((data) => {
      const now = new Date().toISOString();
      const resolvedCode =
        (productData.productCode || '').trim().toUpperCase() ||
        generateNextProductCode(data.products);
      const newProduct: Product = {
        ...productData,
        productCode: resolvedCode,
        id: generateDemoId('prod'),
        createdAt: now,
        updatedAt: now,
      };
      data.products.push(newProduct);
      return newProduct;
    });
  }
  try {
    const productRef = doc(collection(db, PRODUCTS_COLLECTION));
    const now = new Date().toISOString();
    const resolvedCodeRaw = clampStr(productData.productCode || '', 40).toUpperCase();
    let resolvedCode = resolvedCodeRaw;
    if (!resolvedCode) {
      const existingSnap = await getDocs(collection(db, PRODUCTS_COLLECTION));
      const existingProducts = existingSnap.docs.map((d) => d.data() as Product);
      resolvedCode = clampStr(generateNextProductCode(existingProducts), 40).toUpperCase();
    }
    const newProduct: Product = stripUndefined({
      ...productData,
      productCode: resolvedCode,
      productCodeEdited: Boolean(productData.productCodeEdited),
      name: clampStr(productData.name, 100) || 'পণ্য',
      brand: clampStr(productData.brand, 80) || 'সাধারণ ব্র্যান্ড',
      sizeVariant: clampStr(productData.sizeVariant, 50) || '৫০০ মিলি পেট',
      bottlesPerCarton: Math.max(0, Math.round(Number(productData.bottlesPerCarton) || 0)),
      costPrice: nonNegRound2(productData.costPrice),
      salePrice: nonNegRound2(productData.salePrice),
      stockCartons: Number.isFinite(Number(productData.stockCartons))
        ? Math.round(Number(productData.stockCartons) * 100) / 100
        : 0,
      minAlertStock: nonNegRound2(productData.minAlertStock),
      id: productRef.id,
      createdAt: now,
      updatedAt: now,
    });
    await setDoc(productRef, newProduct);
    return newProduct;
  } catch (err) {
    if (isLocalValidationError(err)) throw err;
    handleFirestoreError(err, OperationType.CREATE, PRODUCTS_COLLECTION);
  }
}

/**
 * Permanently stamps sequential product codes (PRD-001, PRD-002, ...) on any existing product missing one.
 */
export async function assignMissingProductCodes(products: Product[]): Promise<number> {
  const missing = products
    .filter((p) => !p.productCode || !p.productCode.trim())
    .sort((a, b) => (a.name || '').localeCompare(b.name || ''));

  if (missing.length === 0) return 0;

  if (DEMO_MODE) {
    return mutateDemoDb((data) => {
      const now = new Date().toISOString();
      const working = [...data.products];
      let count = 0;
      for (const p of missing) {
        const idx = data.products.findIndex((item) => item.id === p.id);
        if (idx === -1) continue;
        if (data.products[idx].productCode && data.products[idx].productCode!.trim()) continue;
        const nextCode = generateNextProductCode(working);
        data.products[idx] = {
          ...data.products[idx],
          productCode: nextCode,
          updatedAt: now,
        };
        working.push({ productCode: nextCode } as Product);
        count += 1;
      }
      return count;
    });
  }

  try {
    const now = new Date().toISOString();
    const working: { productCode?: string }[] = products.map((p) => ({
      productCode: p.productCode,
    }));
    let count = 0;
    for (const p of missing) {
      const nextCode = generateNextProductCode(working);
      const productRef = doc(db, PRODUCTS_COLLECTION, p.id);
      await updateDoc(productRef, {
        productCode: nextCode,
        updatedAt: now,
      });
      working.push({ productCode: nextCode });
      count += 1;
    }
    return count;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, PRODUCTS_COLLECTION);
  }
}

export async function updateProduct(
  productId: string,
  updates: Partial<Omit<Product, 'id' | 'createdAt'>>
): Promise<void> {
  if (DEMO_MODE) {
    mutateDemoDb((data) => {
      const idx = data.products.findIndex((p) => p.id === productId);
      if (idx === -1) throw new Error('পণ্য পাওয়া যায়নি');
      data.products[idx] = {
        ...data.products[idx],
        ...updates,
        updatedAt: new Date().toISOString(),
      };
    });
    return;
  }
  try {
    const productRef = doc(db, PRODUCTS_COLLECTION, productId);
    const sanitizedUpdates: Record<string, unknown> = {
      updatedAt: new Date().toISOString(),
    };
    if (updates.productCode !== undefined) {
      sanitizedUpdates.productCode = clampStr(updates.productCode, 40).toUpperCase();
    }
    if (updates.productCodeEdited !== undefined) {
      sanitizedUpdates.productCodeEdited = Boolean(updates.productCodeEdited);
    }
    if (updates.name !== undefined) {
      sanitizedUpdates.name = clampStr(updates.name, 100) || 'পণ্য';
    }
    if (updates.brand !== undefined) {
      sanitizedUpdates.brand = clampStr(updates.brand, 80) || 'সাধারণ ব্র্যান্ড';
    }
    if (updates.sizeVariant !== undefined) {
      sanitizedUpdates.sizeVariant = clampStr(updates.sizeVariant, 50) || '৫০০ মিলি পেট';
    }
    if (updates.bottlesPerCarton !== undefined) {
      sanitizedUpdates.bottlesPerCarton = Math.max(0, Math.round(Number(updates.bottlesPerCarton) || 0));
    }
    if (updates.costPrice !== undefined) {
      sanitizedUpdates.costPrice = nonNegRound2(updates.costPrice);
    }
    if (updates.salePrice !== undefined) {
      sanitizedUpdates.salePrice = nonNegRound2(updates.salePrice);
    }
    if (updates.stockCartons !== undefined) {
      const n = Number(updates.stockCartons);
      sanitizedUpdates.stockCartons = Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
    }
    if (updates.minAlertStock !== undefined) {
      sanitizedUpdates.minAlertStock = nonNegRound2(updates.minAlertStock);
    }
    await updateDoc(productRef, sanitizedUpdates);
  } catch (err) {
    if (isLocalValidationError(err)) throw err;
    handleFirestoreError(err, OperationType.UPDATE, `${PRODUCTS_COLLECTION}/${productId}`);
  }
}

export async function deleteProduct(productId: string): Promise<void> {
  if (DEMO_MODE) {
    mutateDemoDb((data) => {
      data.products = data.products.filter((p) => p.id !== productId);
    });
    return;
  }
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
  if (DEMO_MODE) {
    return mutateDemoDb((data) => {
      const totalCost = Math.round(
        items.reduce((sum, item) => sum + (Number(item.totalCost) || 0), 0) * 100
      ) / 100;
      const receiptData: StockReceipt = {
        id: generateDemoId('rec'),
        supplierName: (supplierName || '').trim() || 'কোম্পানি সরবরাহকারী',
        invoiceRef: (invoiceRef || '').trim() || 'INW-' + Date.now().toString().slice(-6),
        receiptDate,
        items: items.map((it) => ({ ...it })),
        totalCost,
        note: (note || '').trim(),
        status: 'pending',
        createdBy: userName || 'ডেমো ইউজার',
        createdByEmail: userEmail || '',
        createdAt: new Date().toISOString(),
      };
      data.stock_receipts.unshift(receiptData);
      return receiptData;
    });
  }
  try {
    if (!items || items.length === 0) {
      throw new Error('চালানে অন্তত একটি পণ্য যোগ করুন।');
    }
    if (items.length > 100) {
      throw new Error('একটি চালানে সর্বোচ্চ ১০০ টি পণ্য লাইন যোগ করা যাবে।');
    }
    const cleanItems: StockReceiptItem[] = items.map((it) => {
      const cartonQty = nonNegRound2(it.cartonQty);
      const unitCost = nonNegRound2(it.unitCost);
      const itemTotal = nonNegRound2(it.totalCost !== undefined ? it.totalCost : cartonQty * unitCost);
      return {
        productId: clampStr(it.productId, 128),
        productName: clampStr(it.productName, 100),
        cartonQty,
        unitCost,
        totalCost: itemTotal,
      };
    });
    const receiptRef = doc(collection(db, RECEIPTS_COLLECTION));
    const totalCost = nonNegRound2(
      cleanItems.reduce((sum, item) => sum + item.totalCost, 0)
    );

    const receiptData: StockReceipt = stripUndefined({
      id: receiptRef.id,
      supplierName: clampStr(supplierName, 100) || 'কোম্পানি সরবরাহকারী',
      invoiceRef: clampStr(invoiceRef, 80) || 'INW-' + Date.now().toString().slice(-6),
      receiptDate: clampStr(receiptDate, 30) || new Date().toISOString().slice(0, 10),
      items: cleanItems,
      totalCost,
      note: clampStr(note, 300),
      status: 'pending',
      createdBy: clampStr(userName, 128) || 'ম্যানেজার',
      createdByEmail: clampStr(userEmail, 128),
      createdAt: new Date().toISOString(),
    });
    await setDoc(receiptRef, receiptData);
    return receiptData;
  } catch (err) {
    if (isLocalValidationError(err)) throw err;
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
  if (DEMO_MODE) {
    mutateDemoDb((data) => {
      const receipt = data.stock_receipts.find((r) => r.id === receiptId);
      if (!receipt) throw new Error('চালানটি ডাটাবেজে পাওয়া যায়নি');
      if (receipt.status !== 'pending') {
        throw new Error('এই চালানটি ইতোমধ্যে প্রক্রিয়াকরণ করা হয়েছে');
      }

      const items = receipt.items || [];
      const productState = new Map<string, { stock: number; cost: number; name: string }>();
      for (const item of items) {
        if (!productState.has(item.productId)) {
          const p = data.products.find((prod) => prod.id === item.productId);
          if (!p) throw new Error(`পণ্য পাওয়া যায়নি: ${item.productName}`);
          productState.set(item.productId, {
            stock: Number(p.stockCartons) || 0,
            cost: Number(p.costPrice) || 0,
            name: p.name,
          });
        }
        const cur = productState.get(item.productId)!;
        const addQty = Number(item.cartonQty) || 0;
        const unitCost = Number(item.unitCost) || 0;
        const newStock = Math.round((cur.stock + addQty) * 100) / 100;
        const newCostPrice =
          newStock > 0
            ? Math.round((((cur.stock * cur.cost) + (addQty * unitCost)) / newStock) * 100) / 100
            : unitCost;
        productState.set(item.productId, { ...cur, stock: newStock, cost: newCostPrice });
      }

      const now = new Date().toISOString();
      for (const [pid, updated] of productState.entries()) {
        const idx = data.products.findIndex((prod) => prod.id === pid);
        if (idx !== -1) {
          data.products[idx] = {
            ...data.products[idx],
            stockCartons: updated.stock,
            costPrice: updated.cost,
            updatedAt: now,
          };
        }
      }

      receipt.status = 'approved';
      receipt.approvedBy = adminName || 'ডেমো ইউজার';
      receipt.approvedAt = now;
    });
    return;
  }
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
        approvedBy: clampStr(adminName, 128) || 'অ্যাডমিন',
        approvedAt: now,
      });
    });
  } catch (err) {
    if (isLocalValidationError(err)) throw err;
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
  if (DEMO_MODE) {
    mutateDemoDb((data) => {
      const receipt = data.stock_receipts.find((r) => r.id === receiptId);
      if (!receipt) throw new Error('চালানটি ডাটাবেজে পাওয়া যায়নি');
      if (receipt.status !== 'pending') {
        throw new Error('এই চালানটি ইতোমধ্যে প্রক্রিয়াকরণ করা হয়েছে');
      }
      receipt.status = 'rejected';
      receipt.approvedBy = adminName || 'ডেমো ইউজার';
      receipt.approvedAt = new Date().toISOString();
      receipt.rejectionReason = (reason || '').trim();
    });
    return;
  }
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
        approvedBy: clampStr(adminName, 128) || 'অ্যাডমিন',
        approvedAt: new Date().toISOString(),
        rejectionReason: clampStr(reason, 300),
      });
    });
  } catch (err) {
    if (isLocalValidationError(err)) throw err;
    handleFirestoreError(err, OperationType.UPDATE, `${RECEIPTS_COLLECTION}/${receiptId}`);
  }
}

export async function deleteStockReceipt(receiptId: string): Promise<void> {
  if (DEMO_MODE) {
    mutateDemoDb((data) => {
      data.stock_receipts = data.stock_receipts.filter((r) => r.id !== receiptId);
    });
    return;
  }
  try {
    await deleteDoc(doc(db, RECEIPTS_COLLECTION, receiptId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `${RECEIPTS_COLLECTION}/${receiptId}`);
  }
}

export async function getStockReceipts(): Promise<StockReceipt[]> {
  if (DEMO_MODE) {
    return readDemoCollection('stock_receipts').sort((a, b) =>
      (b.createdAt || '').localeCompare(a.createdAt || '')
    );
  }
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
