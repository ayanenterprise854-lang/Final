import {
  collection,
  doc,
  getDocs,
  getDoc,
  query,
  orderBy,
  runTransaction,
  limit,
  deleteDoc,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase/config';
import { getLocalISODate, isInvoiceDraft, isInvoiceEditLocked } from '../utils/bengaliUtils';
import {
  DEMO_MODE,
  readDemoCollection,
  mutateDemoDb,
  generateDemoId,
} from '../demo/demoStore';
import {
  Invoice,
  InvoiceItem,
  InvoiceReturn,
  ReturnItem,
  Product,
  Customer,
  Payment,
  DamageRecord,
  StaffCommission,
  Expense,
  CustomerDueRecord,
  DeliverySheetCustomerDueInput,
  DeliverySheetExpenseInput,
  DeliverySheetDamageInput,
} from '../types';

const INVOICES_COLLECTION = 'invoices';
const RETURNS_COLLECTION = 'invoice_returns';
const PRODUCTS_COLLECTION = 'products';
const CUSTOMERS_COLLECTION = 'customers';
const PAYMENTS_COLLECTION = 'payments';
const DAMAGES_COLLECTION = 'damages';
const COMMISSIONS_COLLECTION = 'commissions';
const EXPENSES_COLLECTION = 'expenses';
const CUSTOMER_DUES_COLLECTION = 'customer_dues';

export interface CreateInvoicePayload {
  customerId: string;
  customCustomer?: {
    shopName: string;
    name?: string;
    phone?: string;
    address?: string;
  };
  items: {
    productId: string;
    cartonQty: number;
    unitPrice: number;
    discountType: 'percentage' | 'fixed';
    discountValue: number;
  }[];
  inlineReturns?: {
    productId: string;
    productName?: string;
    cartonQty: number;
    loosePieces?: number;
    unitPrice: number;
    condition: 'good' | 'damaged';
  }[];
  paidAmount: number;
  deliveryStaffId?: string;
  deliveryStaffName?: string;
  ratePerCarton?: number;
  note?: string;
  userName: string;
}

/**
 * Generate human-friendly invoice numbers like INV-20261022-001
 */
function generateInvoiceNumber(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  const rand = Math.floor(100 + Math.random() * 900);
  return `INV-${year}${month}${day}-${rand}`;
}

function generateReturnNumber(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  const rand = Math.floor(100 + Math.random() * 900);
  return `RET-${year}${month}${day}-${rand}`;
}

/**
 * Atomically create an invoice, deduct stock, handle inline returns (good vs damaged),
 * update customer ledger with custom name support, record payment, and log SR commission.
 */
export async function createInvoice(payload: CreateInvoicePayload): Promise<Invoice> {
  const {
    customerId: initialCustomerId,
    customCustomer,
    items,
    inlineReturns = [],
    paidAmount,
    deliveryStaffId,
    deliveryStaffName,
    ratePerCarton,
    note,
    userName,
  } = payload;

  if (!items || items.length === 0) {
    throw new Error('চালানে অন্তত একটি সফট ড্রিংক আইটেম যোগ করুন');
  }

  if (DEMO_MODE) {
    return mutateDemoDb((dbData) => {
      const now = new Date().toISOString();
      const todayLocal = getLocalISODate();

      let customerId = initialCustomerId;
      const existingCustIdx = customerId
        ? dbData.customers.findIndex((c) => c.id === customerId)
        : -1;
      const existingCust = existingCustIdx >= 0 ? dbData.customers[existingCustIdx] : undefined;

      let customerName = 'ক্যাশ খদ্দের';
      let customerShop = customCustomer?.shopName || 'সাধারণ ক্রেতা';
      let customerPhone = customCustomer?.phone || '০১৭০০০০০০০০';
      let curDue = 0;
      let curBilled = 0;
      let curPaid = 0;
      let isNewCustomer = false;

      if (customCustomer && customCustomer.shopName.trim()) {
        customerShop = customCustomer.shopName.trim();
        customerName = customCustomer.name?.trim() || customerShop;
        customerPhone = customCustomer.phone?.trim() || '০১৭০০০০০০০০';
        if (!existingCust) {
          customerId = generateDemoId('cust');
          isNewCustomer = true;
        } else {
          customerName = existingCust.name;
          customerShop = existingCust.shopName;
          customerPhone = existingCust.phone;
          curDue = existingCust.dueBalance || 0;
          curBilled = existingCust.totalBilled || 0;
          curPaid = existingCust.totalPaid || 0;
        }
      } else if (existingCust) {
        customerName = existingCust.name;
        customerShop = existingCust.shopName;
        customerPhone = existingCust.phone;
        curDue = existingCust.dueBalance || 0;
        curBilled = existingCust.totalBilled || 0;
        curPaid = existingCust.totalPaid || 0;
      } else {
        throw new Error('অনুগ্রহ করে সঠিক দোকানদার নির্বাচন করুন অথবা কাস্টম নাম প্রদান করুন');
      }

      const productMap = new Map<string, Product>();
      dbData.products.forEach((p) => productMap.set(p.id, p));

      const validatedItems: InvoiceItem[] = [];
      const stockDeltaByProductId = new Map<string, number>();
      let calculatedGross = 0;
      let calculatedDiscount = 0;
      let totalCartons = 0;

      for (const itemReq of items) {
        const product = productMap.get(itemReq.productId);
        if (!product) {
          throw new Error(`পণ্য পাওয়া যায়নি: আইডি ${itemReq.productId}`);
        }
        if (itemReq.cartonQty <= 0) {
          throw new Error(`${product.name}: কার্টন সংখ্যা অবশ্যই শূন্যের বেশি হতে হবে`);
        }

        const unitPrice = itemReq.unitPrice;
        const lineGross = Math.round(itemReq.cartonQty * unitPrice * 100) / 100;
        const lineDiscount =
          itemReq.discountType === 'percentage'
            ? Math.round(lineGross * (itemReq.discountValue / 100) * 100) / 100
            : Math.round(Math.min(lineGross, itemReq.discountValue) * 100) / 100;
        const lineNet = Math.round((lineGross - lineDiscount) * 100) / 100;

        calculatedGross += lineGross;
        calculatedDiscount += lineDiscount;
        totalCartons += itemReq.cartonQty;

        stockDeltaByProductId.set(
          itemReq.productId,
          (stockDeltaByProductId.get(itemReq.productId) || 0) - itemReq.cartonQty
        );

        validatedItems.push({
          productId: itemReq.productId,
          productCode: product.productCode || '',
          productName: product.name,
          brand: product.brand,
          sizeVariant: product.sizeVariant,
          cartonQty: itemReq.cartonQty,
          unitPrice,
          unitCost: product.costPrice || 0,
          discountType: itemReq.discountType,
          discountValue: itemReq.discountValue,
          lineGross,
          lineDiscount,
          lineNet,
          returnedQty: 0,
        });
      }

      for (const [pid, delta] of stockDeltaByProductId.entries()) {
        const product = productMap.get(pid);
        if (product && (product.stockCartons || 0) + delta < 0) {
          throw new Error(
            `অপর্যাপ্ত স্টক: ${product.name} (বর্তমান স্টক: ${product.stockCartons || 0} কার্টন)`
          );
        }
      }

      calculatedGross = Math.round(calculatedGross * 100) / 100;
      calculatedDiscount = Math.round(calculatedDiscount * 100) / 100;

      let inlineReturnCredit = 0;
      const validatedInlineReturns = [];
      const pendingDamages: DamageRecord[] = [];

      for (const ret of inlineReturns) {
        if (!ret.productId || (ret.cartonQty <= 0 && (!ret.loosePieces || ret.loosePieces <= 0))) {
          continue;
        }
        const product = productMap.get(ret.productId);
        if (!product) continue;

        const bottlesPerCarton = product.bottlesPerCarton || 24;
        const cartonQty = ret.cartonQty || 0;
        const loosePieces = ret.loosePieces || 0;
        const lineCredit =
          Math.round(
            (cartonQty * ret.unitPrice + loosePieces * (ret.unitPrice / bottlesPerCarton)) * 100
          ) / 100;
        inlineReturnCredit += lineCredit;

        validatedInlineReturns.push({
          productId: ret.productId,
          productName: product.name,
          cartonQty,
          loosePieces,
          unitPrice: ret.unitPrice,
          condition: ret.condition,
          lineCredit,
        });

        if (ret.condition === 'good') {
          const restoredDelta = cartonQty + (loosePieces > 0 ? loosePieces / bottlesPerCarton : 0);
          stockDeltaByProductId.set(
            ret.productId,
            (stockDeltaByProductId.get(ret.productId) || 0) + restoredDelta
          );
        } else {
          const unitPieceCost = Math.round((product.costPrice / bottlesPerCarton) * 100) / 100;
          const totalPieces = cartonQty * bottlesPerCarton + loosePieces;
          pendingDamages.push({
            id: generateDemoId('dmg'),
            productId: product.id,
            productName: product.name,
            shopName: customerShop,
            cartonQty,
            piecesCount: totalPieces,
            unitPieceCost,
            unitCost: product.costPrice,
            lossCost: lineCredit > 0 ? lineCredit : Math.round(totalPieces * unitPieceCost * 100) / 100,
            reason: `চালান চালুর সময় ${customerShop} হতে ড্যামেজ ফেরত`,
            damageDate: todayLocal,
            source: 'customer_return',
            recordedBy: userName,
            createdAt: now,
          });
        }
      }

      inlineReturnCredit = Math.round(inlineReturnCredit * 100) / 100;
      const netTotal = Math.max(
        0,
        Math.round((calculatedGross - calculatedDiscount - inlineReturnCredit) * 100) / 100
      );
      const dueAmount = Math.max(0, Math.round((netTotal - paidAmount) * 100) / 100);

      let status: 'paid' | 'partial' | 'unpaid' = 'unpaid';
      if (paidAmount >= netTotal && netTotal >= 0) {
        status = 'paid';
      } else if (paidAmount > 0) {
        status = 'partial';
      }

      const commRate = ratePerCarton || 0;
      const commissionAmount = Math.round(totalCartons * commRate * 100) / 100;
      const invoiceId = generateDemoId('inv');
      const invoiceNumber = generateInvoiceNumber();

      const invoiceData: Invoice = {
        id: invoiceId,
        invoiceNumber,
        deliveryDate: todayLocal,
        customerId,
        customerName,
        customerShop,
        customerPhone,
        isCustomCustomer: !!customCustomer,
        items: validatedItems,
        inlineReturns: validatedInlineReturns,
        inlineReturnCredit,
        grossTotal: calculatedGross,
        totalDiscount: calculatedDiscount,
        netTotal,
        paidAmount,
        dueAmount,
        deliveryStaffId: deliveryStaffId || '',
        deliveryStaffName: deliveryStaffName || '',
        commissionAmount,
        status,
        returnCount: 0,
        returnTotalCredit: 0,
        netAfterReturns: netTotal,
        note: note || '',
        createdAt: now,
        createdBy: userName,
      };

      const newDue = Math.round((curDue + dueAmount) * 100) / 100;
      const newBilled = Math.round((curBilled + netTotal) * 100) / 100;
      const newPaidTotal = Math.round((curPaid + paidAmount) * 100) / 100;

      if (isNewCustomer) {
        dbData.customers.push({
          id: customerId,
          name: customerName,
          shopName: customerShop,
          phone: customerPhone,
          address: customCustomer?.address || 'ঢাকা',
          dueBalance: newDue,
          totalBilled: newBilled,
          totalPaid: newPaidTotal,
          createdAt: now,
          updatedAt: now,
        });
      } else if (existingCustIdx >= 0) {
        dbData.customers[existingCustIdx] = {
          ...dbData.customers[existingCustIdx],
          dueBalance: newDue,
          totalBilled: newBilled,
          totalPaid: newPaidTotal,
          updatedAt: now,
        };
      }

      for (const [pid, delta] of stockDeltaByProductId.entries()) {
        if (delta === 0) continue;
        const pIdx = dbData.products.findIndex((p) => p.id === pid);
        if (pIdx >= 0) {
          dbData.products[pIdx] = {
            ...dbData.products[pIdx],
            stockCartons: Math.round(((dbData.products[pIdx].stockCartons || 0) + delta) * 100) / 100,
            updatedAt: now,
          };
        }
      }

      dbData.damages.push(...pendingDamages);
      dbData.invoices.push(invoiceData);

      if (paidAmount > 0) {
        dbData.payments.push({
          id: generateDemoId('pay'),
          customerId,
          customerName,
          customerShop,
          invoiceId,
          amount: paidAmount,
          paymentMethod: 'cash',
          note: `চালান #${invoiceNumber} তৈরির সময় নগদ আদায়`,
          collectedBy: userName,
          createdAt: now,
        });
      }

      if (deliveryStaffId && commissionAmount > 0) {
        dbData.commissions.push({
          id: generateDemoId('comm'),
          staffId: deliveryStaffId,
          staffName: deliveryStaffName || 'ডেলিভারি স্টাফ',
          invoiceId,
          invoiceNumber,
          cartonCount: totalCartons,
          ratePerCarton: commRate,
          totalCommission: commissionAmount,
          status: 'earned',
          createdAt: now,
        });
      }

      return invoiceData;
    });
  }

  try {
    return await runTransaction(db, async (transaction) => {
      const now = new Date().toISOString();
      const todayLocal = getLocalISODate();

      // 1. ALL READS FIRST (Customer + Unique Products across items & inlineReturns)
      let customerId = initialCustomerId;
      let customerRef = customerId ? doc(db, CUSTOMERS_COLLECTION, customerId) : null;
      const customerSnap = customerRef ? await transaction.get(customerRef) : null;

      const uniqueProductIds = Array.from(
        new Set([
          ...items.map((it) => it.productId).filter(Boolean),
          ...inlineReturns.map((ret) => ret.productId).filter(Boolean),
        ])
      );

      const uniqueProductSnaps = await Promise.all(
        uniqueProductIds.map((pid) => transaction.get(doc(db, PRODUCTS_COLLECTION, pid)))
      );

      const productMap = new Map<string, Product>();
      uniqueProductIds.forEach((pid, idx) => {
        const snap = uniqueProductSnaps[idx];
        if (snap.exists()) {
          productMap.set(pid, snap.data() as Product);
        }
      });

      // Resolve customer values (do NOT write yet)
      let customerName = 'ক্যাশ খদ্দের';
      let customerShop = customCustomer?.shopName || 'সাধারণ ক্রেতা';
      let customerPhone = customCustomer?.phone || '০১৭০০০০০০০০';
      let curDue = 0;
      let curBilled = 0;
      let curPaid = 0;
      let isNewCustomer = false;

      if (customCustomer && customCustomer.shopName.trim()) {
        customerShop = customCustomer.shopName.trim();
        customerName = customCustomer.name?.trim() || customerShop;
        customerPhone = customCustomer.phone?.trim() || '০১৭০০০০০০০০';

        if (!customerSnap || !customerSnap.exists()) {
          const newCustRef = doc(collection(db, CUSTOMERS_COLLECTION));
          customerId = newCustRef.id;
          customerRef = newCustRef;
          isNewCustomer = true;
        } else {
          const existingCust = customerSnap.data() as Customer;
          customerName = existingCust.name;
          customerShop = existingCust.shopName;
          customerPhone = existingCust.phone;
          curDue = existingCust.dueBalance || 0;
          curBilled = existingCust.totalBilled || 0;
          curPaid = existingCust.totalPaid || 0;
        }
      } else if (customerSnap && customerSnap.exists()) {
        const existingCust = customerSnap.data() as Customer;
        customerName = existingCust.name;
        customerShop = existingCust.shopName;
        customerPhone = existingCust.phone;
        curDue = existingCust.dueBalance || 0;
        curBilled = existingCust.totalBilled || 0;
        curPaid = existingCust.totalPaid || 0;
      } else {
        throw new Error('অনুগ্রহ করে সঠিক দোকানদার নির্বাচন করুন অথবা কাস্টম নাম প্রদান করুন');
      }

      // 2. Validate & aggregate stock deltas in memory
      const validatedItems: InvoiceItem[] = [];
      const stockDeltaByProductId = new Map<string, number>();
      let calculatedGross = 0;
      let calculatedDiscount = 0;
      let totalCartons = 0;

      for (const itemReq of items) {
        const product = productMap.get(itemReq.productId);
        if (!product) {
          throw new Error(`পণ্য পাওয়া যায়নি: আইডি ${itemReq.productId}`);
        }

        if (itemReq.cartonQty <= 0) {
          throw new Error(`${product.name}: কার্টন সংখ্যা অবশ্যই শূন্যের বেশি হতে হবে`);
        }

        const unitPrice = itemReq.unitPrice;
        const lineGross = Math.round(itemReq.cartonQty * unitPrice * 100) / 100;

        let lineDiscount = 0;
        if (itemReq.discountType === 'percentage') {
          lineDiscount = Math.round(lineGross * (itemReq.discountValue / 100) * 100) / 100;
        } else {
          lineDiscount = Math.round(Math.min(lineGross, itemReq.discountValue) * 100) / 100;
        }

        const lineNet = Math.round((lineGross - lineDiscount) * 100) / 100;

        calculatedGross += lineGross;
        calculatedDiscount += lineDiscount;
        totalCartons += itemReq.cartonQty;

        stockDeltaByProductId.set(
          itemReq.productId,
          (stockDeltaByProductId.get(itemReq.productId) || 0) - itemReq.cartonQty
        );

        validatedItems.push({
          productId: itemReq.productId,
          productCode: product.productCode || '',
          productName: product.name,
          brand: product.brand,
          sizeVariant: product.sizeVariant,
          cartonQty: itemReq.cartonQty,
          unitPrice,
          unitCost: product.costPrice || 0,
          discountType: itemReq.discountType,
          discountValue: itemReq.discountValue,
          lineGross,
          lineDiscount,
          lineNet,
          returnedQty: 0,
        });
      }

      // Verify combined stock per product is sufficient
      for (const [pid, delta] of stockDeltaByProductId.entries()) {
        const product = productMap.get(pid);
        if (product && (product.stockCartons || 0) + delta < 0) {
          throw new Error(
            `অপর্যাপ্ত স্টক: ${product.name} (বর্তমান স্টক: ${product.stockCartons || 0} কার্টন)`
          );
        }
      }

      calculatedGross = Math.round(calculatedGross * 100) / 100;
      calculatedDiscount = Math.round(calculatedDiscount * 100) / 100;

      // 3. Process Inline Returns (calculate credits & damage entries in memory)
      let inlineReturnCredit = 0;
      const validatedInlineReturns = [];
      const pendingDamageWrites: { ref: ReturnType<typeof doc>; data: DamageRecord }[] = [];

      for (const ret of inlineReturns) {
        if (!ret.productId || (ret.cartonQty <= 0 && (!ret.loosePieces || ret.loosePieces <= 0))) {
          continue;
        }

        const product = productMap.get(ret.productId);
        if (!product) continue;

        const bottlesPerCarton = product.bottlesPerCarton || 24;
        const cartonQty = ret.cartonQty || 0;
        const loosePieces = ret.loosePieces || 0;
        const lineCredit =
          Math.round(
            (cartonQty * ret.unitPrice + loosePieces * (ret.unitPrice / bottlesPerCarton)) * 100
          ) / 100;

        inlineReturnCredit += lineCredit;

        validatedInlineReturns.push({
          productId: ret.productId,
          productName: product.name,
          cartonQty,
          loosePieces,
          unitPrice: ret.unitPrice,
          condition: ret.condition,
          lineCredit,
        });

        if (ret.condition === 'good') {
          const restoredDelta = cartonQty + (loosePieces > 0 ? loosePieces / bottlesPerCarton : 0);
          stockDeltaByProductId.set(
            ret.productId,
            (stockDeltaByProductId.get(ret.productId) || 0) + restoredDelta
          );
        } else {
          const dmgRef = doc(collection(db, DAMAGES_COLLECTION));
          const unitPieceCost = Math.round((product.costPrice / bottlesPerCarton) * 100) / 100;
          const totalPieces = cartonQty * bottlesPerCarton + loosePieces;
          const damageData: DamageRecord = {
            id: dmgRef.id,
            productId: product.id,
            productName: product.name,
            shopName: customerShop,
            cartonQty,
            piecesCount: totalPieces,
            unitPieceCost,
            unitCost: product.costPrice,
            lossCost: lineCredit > 0 ? lineCredit : Math.round(totalPieces * unitPieceCost * 100) / 100,
            reason: `চালান চালুর সময় ${customerShop} হতে ড্যামেজ ফেরত`,
            damageDate: todayLocal,
            source: 'customer_return',
            recordedBy: userName,
            createdAt: now,
          };
          pendingDamageWrites.push({ ref: dmgRef, data: damageData });
        }
      }

      inlineReturnCredit = Math.round(inlineReturnCredit * 100) / 100;
      const netTotal = Math.max(
        0,
        Math.round((calculatedGross - calculatedDiscount - inlineReturnCredit) * 100) / 100
      );
      const dueAmount = Math.max(0, Math.round((netTotal - paidAmount) * 100) / 100);

      let status: 'paid' | 'partial' | 'unpaid' = 'unpaid';
      if (paidAmount >= netTotal && netTotal >= 0) {
        status = 'paid';
      } else if (paidAmount > 0) {
        status = 'partial';
      }

      const commRate = ratePerCarton || 0;
      const commissionAmount = Math.round(totalCartons * commRate * 100) / 100;

      const invoiceRef = doc(collection(db, INVOICES_COLLECTION));
      const invoiceNumber = generateInvoiceNumber();

      const invoiceData: Invoice = {
        id: invoiceRef.id,
        invoiceNumber,
        deliveryDate: todayLocal,
        customerId,
        customerName,
        customerShop,
        customerPhone,
        isCustomCustomer: !!customCustomer,
        items: validatedItems,
        inlineReturns: validatedInlineReturns,
        inlineReturnCredit,
        grossTotal: calculatedGross,
        totalDiscount: calculatedDiscount,
        netTotal,
        paidAmount,
        dueAmount,
        deliveryStaffId: deliveryStaffId || '',
        deliveryStaffName: deliveryStaffName || '',
        commissionAmount,
        status,
        returnCount: 0,
        returnTotalCredit: 0,
        netAfterReturns: netTotal,
        note: note || '',
        createdAt: now,
        createdBy: userName,
      };

      // 4. ALL WRITES AFTER ALL READS
      if (customerRef) {
        const newDue = Math.round((curDue + dueAmount) * 100) / 100;
        const newBilled = Math.round((curBilled + netTotal) * 100) / 100;
        const newPaidTotal = Math.round((curPaid + paidAmount) * 100) / 100;

        if (isNewCustomer) {
          const newCustData: Customer = {
            id: customerId,
            name: customerName,
            shopName: customerShop,
            phone: customerPhone,
            address: customCustomer?.address || 'ঢাকা',
            dueBalance: newDue,
            totalBilled: newBilled,
            totalPaid: newPaidTotal,
            createdAt: now,
            updatedAt: now,
          };
          transaction.set(customerRef, newCustData);
        } else {
          transaction.update(customerRef, {
            dueBalance: newDue,
            totalBilled: newBilled,
            totalPaid: newPaidTotal,
            updatedAt: now,
          });
        }
      }

      for (const [pid, delta] of stockDeltaByProductId.entries()) {
        const product = productMap.get(pid);
        if (!product || delta === 0) continue;
        const updatedStock = Math.round(((product.stockCartons || 0) + delta) * 100) / 100;
        transaction.update(doc(db, PRODUCTS_COLLECTION, pid), {
          stockCartons: updatedStock,
          updatedAt: now,
        });
      }

      for (const pendingDmg of pendingDamageWrites) {
        transaction.set(pendingDmg.ref, pendingDmg.data);
      }

      transaction.set(invoiceRef, invoiceData);

      if (paidAmount > 0) {
        const paymentRef = doc(collection(db, PAYMENTS_COLLECTION));
        const paymentData: Payment = {
          id: paymentRef.id,
          customerId,
          customerName,
          customerShop,
          invoiceId: invoiceRef.id,
          amount: paidAmount,
          paymentMethod: 'cash',
          note: `চালান #${invoiceNumber} তৈরির সময় নগদ আদায়`,
          collectedBy: userName,
          createdAt: now,
        };
        transaction.set(paymentRef, paymentData);
      }

      if (deliveryStaffId && commissionAmount > 0) {
        const commRef = doc(collection(db, COMMISSIONS_COLLECTION));
        const commData: StaffCommission = {
          id: commRef.id,
          staffId: deliveryStaffId,
          staffName: deliveryStaffName || 'ডেলিভারি স্টাফ',
          invoiceId: invoiceRef.id,
          invoiceNumber,
          cartonCount: totalCartons,
          ratePerCarton: commRate,
          totalCommission: commissionAmount,
          status: 'earned',
          createdAt: now,
        };
        transaction.set(commRef, commData);
      }

      return invoiceData;
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, INVOICES_COLLECTION);
  }
}

export interface ReturnPayload {
  invoiceId: string;
  items: {
    productId: string;
    cartonQty: number;
    condition: 'good' | 'damaged';
  }[];
  refundMethod: 'adjust_due' | 'cash_refund';
  note?: string;
  userName: string;
}

/**
 * Process returns linked to original invoices.
 * Good returns increase saleable stock; damaged returns do not.
 * Return credits use original invoice prices and discounts.
 */
export async function processInvoiceReturn(payload: ReturnPayload): Promise<InvoiceReturn> {
  const { invoiceId, items, refundMethod, note, userName } = payload;

  if (!items || items.length === 0) {
    throw new Error('ফেরতের জন্য অন্তত একটি আইটেম নির্বাচন করুন');
  }

  if (DEMO_MODE) {
    return mutateDemoDb((dbData) => {
      const invIdx = dbData.invoices.findIndex((i) => i.id === invoiceId);
      if (invIdx === -1) {
        throw new Error('মূল বিক্রয় চালানটি পাওয়া যায়নি');
      }

      const invoice = dbData.invoices[invIdx];
      const originalItems = invoice.items.map((it) => ({ ...it }));
      const validatedReturnItems: ReturnItem[] = [];
      const stockRestoreByProductId = new Map<string, number>();
      const pendingDamages: DamageRecord[] = [];

      let totalReturnCredit = 0;
      let totalReturnedCartons = 0;
      const now = new Date().toISOString();
      const todayLocal = getLocalISODate();

      for (const retReq of items) {
        const origItemIdx = originalItems.findIndex((it) => it.productId === retReq.productId);
        if (origItemIdx === -1) {
          throw new Error('এই পণ্যটি মূল চালানে বিদ্যমান ছিল না');
        }

        const origItem = originalItems[origItemIdx];
        const alreadyReturned = origItem.returnedQty || 0;
        const availableToReturn = origItem.cartonQty - alreadyReturned;

        if (retReq.cartonQty <= 0) {
          throw new Error(`${origItem.productName}: ফেরত কার্টন সংখ্যা অবশ্যই ০-এর বেশি হতে হবে`);
        }

        if (retReq.cartonQty > availableToReturn) {
          throw new Error(
            `${origItem.productName}: সর্বোচ্চ ${availableToReturn} কার্টন ফেরত দেওয়া সম্ভব (চাওয়া হয়েছে: ${retReq.cartonQty})`
          );
        }

        const netUnitPrice = Math.round((origItem.lineNet / origItem.cartonQty) * 100) / 100;
        const lineCredit = Math.round(netUnitPrice * retReq.cartonQty * 100) / 100;

        totalReturnCredit += lineCredit;
        totalReturnedCartons += retReq.cartonQty;
        origItem.returnedQty = alreadyReturned + retReq.cartonQty;

        validatedReturnItems.push({
          productId: origItem.productId,
          productName: origItem.productName,
          cartonQty: retReq.cartonQty,
          unitPrice: origItem.unitPrice,
          discountType: origItem.discountType,
          discountValue: origItem.discountValue,
          netUnitPrice,
          lineCredit,
          condition: retReq.condition,
        });

        if (retReq.condition === 'good') {
          stockRestoreByProductId.set(
            retReq.productId,
            (stockRestoreByProductId.get(retReq.productId) || 0) + retReq.cartonQty
          );
        } else {
          const pCost = origItem.unitCost || 0;
          const bottlesPerCarton = 24;
          const unitPieceCost = Math.round((pCost / bottlesPerCarton) * 100) / 100;
          const totalPieces = retReq.cartonQty * bottlesPerCarton;
          pendingDamages.push({
            id: generateDemoId('dmg'),
            productId: origItem.productId,
            productName: origItem.productName,
            shopName: invoice.customerShop || invoice.customerName,
            cartonQty: retReq.cartonQty,
            piecesCount: totalPieces,
            unitPieceCost,
            unitCost: pCost,
            lossCost: Math.round(retReq.cartonQty * pCost * 100) / 100,
            reason: `চালান #${invoice.invoiceNumber} হতে নষ্ট / ড্যামেজ ফেরত`,
            damageDate: todayLocal,
            source: 'customer_return',
            recordedBy: userName,
            createdAt: now,
          });
        }
      }

      totalReturnCredit = Math.round(totalReturnCredit * 100) / 100;

      for (const [pid, addQty] of stockRestoreByProductId.entries()) {
        if (addQty <= 0) continue;
        const pIdx = dbData.products.findIndex((p) => p.id === pid);
        if (pIdx >= 0) {
          dbData.products[pIdx] = {
            ...dbData.products[pIdx],
            stockCartons: Math.round(((dbData.products[pIdx].stockCartons || 0) + addQty) * 100) / 100,
            updatedAt: now,
          };
        }
      }

      dbData.damages.push(...pendingDamages);

      if (refundMethod === 'adjust_due' && invoice.customerId) {
        const cIdx = dbData.customers.findIndex((c) => c.id === invoice.customerId);
        if (cIdx >= 0) {
          const curDue = dbData.customers[cIdx].dueBalance || 0;
          dbData.customers[cIdx] = {
            ...dbData.customers[cIdx],
            dueBalance: Math.max(0, Math.round((curDue - totalReturnCredit) * 100) / 100),
            updatedAt: now,
          };
        }
      }

      const prevReturnCredit = invoice.returnTotalCredit || 0;
      const prevReturnCount = invoice.returnCount || 0;
      const newTotalReturnCredit = Math.round((prevReturnCredit + totalReturnCredit) * 100) / 100;
      const newNetAfterReturns = Math.max(
        0,
        Math.round((invoice.netTotal - newTotalReturnCredit) * 100) / 100
      );
      const totalSoldCartons = invoice.items.reduce((sum, it) => sum + it.cartonQty, 0);
      const newTotalReturnedCartons = prevReturnCount + totalReturnedCartons;

      dbData.invoices[invIdx] = {
        ...invoice,
        items: originalItems,
        returnCount: newTotalReturnedCartons,
        returnTotalCredit: newTotalReturnCredit,
        netAfterReturns: newNetAfterReturns,
        status: newTotalReturnedCartons >= totalSoldCartons ? 'returned' : invoice.status,
      };

      const returnRecord: InvoiceReturn = {
        id: generateDemoId('ret'),
        returnNumber: generateReturnNumber(),
        invoiceId: invoice.id,
        invoiceNumber: invoice.invoiceNumber,
        customerId: invoice.customerId,
        customerName: invoice.customerName,
        returnDate: todayLocal,
        items: validatedReturnItems,
        totalCredit: totalReturnCredit,
        refundMethod,
        note: note || '',
        createdBy: userName,
        createdAt: now,
      };
      dbData.invoice_returns.push(returnRecord);
      return returnRecord;
    });
  }

  try {
    return await runTransaction(db, async (transaction) => {
      // 1. ALL READS FIRST
      const invoiceRef = doc(db, INVOICES_COLLECTION, invoiceId);
      const invoiceSnap = await transaction.get(invoiceRef);

      if (!invoiceSnap.exists()) {
        throw new Error('মূল বিক্রয় চালানটি পাওয়া যায়নি');
      }

      const invoice = invoiceSnap.data() as Invoice;
      const originalItems = [...invoice.items];

      const uniqueProductIds = Array.from(new Set(items.map((it) => it.productId).filter(Boolean)));
      const productSnaps = await Promise.all(
        uniqueProductIds.map((pid) => transaction.get(doc(db, PRODUCTS_COLLECTION, pid)))
      );
      const productMap = new Map<string, Product>();
      uniqueProductIds.forEach((pid, idx) => {
        if (productSnaps[idx].exists()) {
          productMap.set(pid, productSnaps[idx].data() as Product);
        }
      });

      const customerRef = invoice.customerId ? doc(db, CUSTOMERS_COLLECTION, invoice.customerId) : null;
      const customerSnap = customerRef ? await transaction.get(customerRef) : null;
      const customer = customerRef && customerSnap && customerSnap.exists() ? (customerSnap.data() as Customer) : null;

      const validatedReturnItems: ReturnItem[] = [];
      const stockRestoreByProductId = new Map<string, number>();
      const pendingDamageWrites: { ref: ReturnType<typeof doc>; data: DamageRecord }[] = [];

      let totalReturnCredit = 0;
      let totalReturnedCartons = 0;
      const now = new Date().toISOString();
      const todayLocal = getLocalISODate();

      for (const retReq of items) {
        const origItemIdx = originalItems.findIndex((it) => it.productId === retReq.productId);

        if (origItemIdx === -1) {
          throw new Error('এই পণ্যটি মূল চালানে বিদ্যমান ছিল না');
        }

        const origItem = originalItems[origItemIdx];
        const alreadyReturned = origItem.returnedQty || 0;
        const availableToReturn = origItem.cartonQty - alreadyReturned;

        if (retReq.cartonQty <= 0) {
          throw new Error(`${origItem.productName}: ফেরত কার্টন সংখ্যা অবশ্যই ০-এর বেশি হতে হবে`);
        }

        if (retReq.cartonQty > availableToReturn) {
          throw new Error(
            `${origItem.productName}: সর্বোচ্চ ${availableToReturn} কার্টন ফেরত দেওয়া সম্ভব (চাওয়া হয়েছে: ${retReq.cartonQty})`
          );
        }

        const netUnitPrice = Math.round((origItem.lineNet / origItem.cartonQty) * 100) / 100;
        const lineCredit = Math.round(netUnitPrice * retReq.cartonQty * 100) / 100;

        totalReturnCredit += lineCredit;
        totalReturnedCartons += retReq.cartonQty;

        origItem.returnedQty = alreadyReturned + retReq.cartonQty;

        validatedReturnItems.push({
          productId: origItem.productId,
          productName: origItem.productName,
          cartonQty: retReq.cartonQty,
          unitPrice: origItem.unitPrice,
          discountType: origItem.discountType,
          discountValue: origItem.discountValue,
          netUnitPrice,
          lineCredit,
          condition: retReq.condition,
        });

        if (retReq.condition === 'good') {
          stockRestoreByProductId.set(
            retReq.productId,
            (stockRestoreByProductId.get(retReq.productId) || 0) + retReq.cartonQty
          );
        } else {
          const damageRef = doc(collection(db, DAMAGES_COLLECTION));
          const pCost = origItem.unitCost || 0;
          const bottlesPerCarton = 24;
          const unitPieceCost = Math.round((pCost / bottlesPerCarton) * 100) / 100;
          const totalPieces = retReq.cartonQty * bottlesPerCarton;
          const damageData: DamageRecord = {
            id: damageRef.id,
            productId: origItem.productId,
            productName: origItem.productName,
            shopName: invoice.customerShop || invoice.customerName,
            cartonQty: retReq.cartonQty,
            piecesCount: totalPieces,
            unitPieceCost,
            unitCost: pCost,
            lossCost: Math.round(retReq.cartonQty * pCost * 100) / 100,
            reason: `চালান #${invoice.invoiceNumber} হতে নষ্ট / ড্যামেজ ফেরত`,
            damageDate: todayLocal,
            source: 'customer_return',
            recordedBy: userName,
            createdAt: now,
          };
          pendingDamageWrites.push({ ref: damageRef, data: damageData });
        }
      }

      totalReturnCredit = Math.round(totalReturnCredit * 100) / 100;

      // 2. ALL WRITES AFTER ALL READS
      for (const [pid, addQty] of stockRestoreByProductId.entries()) {
        const product = productMap.get(pid);
        if (!product || addQty <= 0) continue;
        transaction.update(doc(db, PRODUCTS_COLLECTION, pid), {
          stockCartons: Math.round(((product.stockCartons || 0) + addQty) * 100) / 100,
          updatedAt: now,
        });
      }

      for (const pendingDmg of pendingDamageWrites) {
        transaction.set(pendingDmg.ref, pendingDmg.data);
      }

      if (refundMethod === 'adjust_due' && customerRef && customer) {
        const curDue = customer.dueBalance || 0;
        const newDue = Math.max(0, Math.round((curDue - totalReturnCredit) * 100) / 100);
        transaction.update(customerRef, {
          dueBalance: newDue,
          updatedAt: now,
        });
      }

      const prevReturnCredit = invoice.returnTotalCredit || 0;
      const prevReturnCount = invoice.returnCount || 0;
      const newTotalReturnCredit = Math.round((prevReturnCredit + totalReturnCredit) * 100) / 100;
      const newNetAfterReturns = Math.max(
        0,
        Math.round((invoice.netTotal - newTotalReturnCredit) * 100) / 100
      );

      const totalSoldCartons = invoice.items.reduce((sum, it) => sum + it.cartonQty, 0);
      const newTotalReturnedCartons = prevReturnCount + totalReturnedCartons;

      transaction.update(invoiceRef, {
        items: originalItems,
        returnCount: newTotalReturnedCartons,
        returnTotalCredit: newTotalReturnCredit,
        netAfterReturns: newNetAfterReturns,
        status: newTotalReturnedCartons >= totalSoldCartons ? 'returned' : invoice.status,
      });

      const returnRef = doc(collection(db, RETURNS_COLLECTION));
      const returnNumber = generateReturnNumber();
      const returnRecord: InvoiceReturn = {
        id: returnRef.id,
        returnNumber,
        invoiceId: invoice.id,
        invoiceNumber: invoice.invoiceNumber,
        customerId: invoice.customerId,
        customerName: invoice.customerName,
        returnDate: todayLocal,
        items: validatedReturnItems,
        totalCredit: totalReturnCredit,
        refundMethod,
        note: note || '',
        createdBy: userName,
        createdAt: now,
      };

      transaction.set(returnRef, returnRecord);

      return returnRecord;
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, RETURNS_COLLECTION);
  }
}

export async function getInvoices(): Promise<Invoice[]> {
  if (DEMO_MODE) {
    return readDemoCollection('invoices').sort((a, b) =>
      (b.createdAt || '').localeCompare(a.createdAt || '')
    );
  }
  try {
    const q = query(collection(db, INVOICES_COLLECTION), orderBy('createdAt', 'desc'));
    const snapshot = await getDocs(q);
    return snapshot.docs.map((d) => ({ id: d.id, ...d.data() })) as Invoice[];
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, INVOICES_COLLECTION);
  }
}

export async function getInvoice(invoiceId: string): Promise<Invoice | null> {
  if (DEMO_MODE) {
    return readDemoCollection('invoices').find((i) => i.id === invoiceId) || null;
  }
  try {
    const snap = await getDoc(doc(db, INVOICES_COLLECTION, invoiceId));
    if (snap.exists()) {
      return { id: snap.id, ...snap.data() } as Invoice;
    }
    return null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `${INVOICES_COLLECTION}/${invoiceId}`);
  }
}

export async function getReturns(): Promise<InvoiceReturn[]> {
  if (DEMO_MODE) {
    return readDemoCollection('invoice_returns').sort((a, b) =>
      (b.createdAt || '').localeCompare(a.createdAt || '')
    );
  }
  try {
    const q = query(collection(db, RETURNS_COLLECTION), orderBy('createdAt', 'desc'));
    const snapshot = await getDocs(q);
    return snapshot.docs.map((d) => ({ id: d.id, ...d.data() })) as InvoiceReturn[];
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, RETURNS_COLLECTION);
  }
}

export interface DailyDeliverySheetItemInput {
  productId: string;
  deliveryQty: number;
  returnQty: number;
  unitPrice: number;
  discountValue: number;
}

export interface CreateDailyDeliverySheetPayload {
  vanName: string;
  deliveryDate: string;
  items: DailyDeliverySheetItemInput[];
  customerDues?: DeliverySheetCustomerDueInput[];
  expenses?: DeliverySheetExpenseInput[];
  damages?: DeliverySheetDamageInput[];
  paidAmount: number;
  rgbDepositReceived?: number;
  rgbDepositRefunded?: number;
  rgbDepositNote?: string;
  note?: string;
  userName: string;
  asDraft?: boolean;
}

/**
 * Creates a Daily Delivery Khata sheet invoice.
 * When asDraft is true, saves the sheet as a draft without deducting stock or creating payment/damage records.
 * When confirmed (asDraft !== true), atomically validates and deducts sold cartons from warehouse stock.
 */
export async function createDailyDeliverySheet(payload: CreateDailyDeliverySheetPayload): Promise<Invoice> {
  const {
    vanName,
    deliveryDate,
    items,
    customerDues = [],
    expenses = [],
    damages = [],
    paidAmount = 0,
    rgbDepositReceived = 0,
    rgbDepositRefunded = 0,
    rgbDepositNote = '',
    note = '',
    userName,
    asDraft = false,
  } = payload;

  const cleanDepRec = Math.max(0, Math.round((parseFloat(String(rgbDepositReceived)) || 0) * 100) / 100);
  const cleanDepRef = Math.max(0, Math.round((parseFloat(String(rgbDepositRefunded)) || 0) * 100) / 100);
  const cleanDepNote = (rgbDepositNote || '').trim().slice(0, 200);

  if (!items || items.length === 0) {
    throw new Error('চালানে অন্তত একটি সফট ড্রিংক আইটেম যোগ করুন');
  }

  const sanitizedDraftDamages: DeliverySheetDamageInput[] = damages
    .filter((d) => {
      const lc = parseFloat(String(d.lossCost)) || 0;
      const pc = parseFloat(String(d.piecesCount)) || 0;
      return lc > 0 || pc > 0;
    })
    .map((d) => ({
      productId: d.productId || '',
      productName: d.productName || 'ড্রিংক আইটেম',
      shopName: d.shopName?.trim() || vanName,
      piecesCount: parseFloat(String(d.piecesCount)) || 0,
      cartonQty: parseFloat(String(d.cartonQty)) || 0,
      unitPieceCost: parseFloat(String(d.unitPieceCost)) || 0,
      lossCost: Math.round((parseFloat(String(d.lossCost)) || 0) * 100) / 100,
      reason: d.reason || '',
    }));

  if (DEMO_MODE) {
    return mutateDemoDb((dbData) => {
      const now = new Date().toISOString();
      const productMap = new Map<string, Product>();
      dbData.products.forEach((p) => productMap.set(p.id, p));

      const validatedItems: InvoiceItem[] = [];
      const stockDeductionByProductId = new Map<string, number>();
      let calculatedGross = 0;
      let calculatedCommission = 0;

      for (const itemReq of items) {
        const product = productMap.get(itemReq.productId);
        if (!product) {
          throw new Error(`পণ্য পাওয়া যায়নি: আইডি ${itemReq.productId}`);
        }

        const deliveryQty = Math.max(0, parseFloat(String(itemReq.deliveryQty)) || 0);
        const returnQty = Math.max(0, parseFloat(String(itemReq.returnQty)) || 0);
        const saleQty = Math.max(0, Math.round((deliveryQty - returnQty) * 100) / 100);

        if (deliveryQty <= 0) {
          throw new Error(`${product.name}: ডেলিভারি কার্টন সংখ্যা অন্তত ০-এর বেশি হতে হবে`);
        }
        if (returnQty > deliveryQty) {
          throw new Error(`${product.name}: ফেরত কার্টন ডেলিভারির চেয়ে বেশি হতে পারে না`);
        }

        const unitPrice = parseFloat(String(itemReq.unitPrice)) || product.salePrice;
        const discountValue = parseFloat(String(itemReq.discountValue)) || 0;
        const lineGross = Math.round(saleQty * unitPrice * 100) / 100;
        const lineDiscount = Math.round(lineGross * (discountValue / 100) * 100) / 100;
        const lineNet = Math.round((lineGross - lineDiscount) * 100) / 100;

        calculatedGross += lineGross;
        calculatedCommission += lineDiscount;
        stockDeductionByProductId.set(
          itemReq.productId,
          (stockDeductionByProductId.get(itemReq.productId) || 0) + saleQty
        );

        validatedItems.push({
          productId: itemReq.productId,
          productCode: product.productCode || '',
          productName: product.name,
          brand: product.brand,
          sizeVariant: product.sizeVariant,
          deliveryQty,
          returnQty,
          cartonQty: saleQty,
          unitPrice,
          unitCost: product.costPrice || 0,
          discountType: 'percentage',
          discountValue,
          lineGross,
          lineDiscount,
          lineNet,
          returnedQty: returnQty,
        });
      }

      if (!asDraft) {
        for (const [pid, soldQty] of stockDeductionByProductId.entries()) {
          const product = productMap.get(pid);
          if (!product) continue;
          const availableStock = Number(product.stockCartons) || 0;
          if (availableStock <= 0) {
            throw new Error(
              `"${product.name}" পণ্যটি বর্তমানে স্টকে নেই (০ কার্টন)। স্টক ছাড়া চালান তৈরি করা যাবে না।`
            );
          }
          if (soldQty > availableStock) {
            throw new Error(
              `অপর্যাপ্ত স্টক: ${product.name} (বর্তমান স্টক: ${availableStock} কার্টন, চাওয়া হয়েছে: ${soldQty} কার্টন)`
            );
          }
        }
      }

      calculatedGross = Math.round(calculatedGross * 100) / 100;
      calculatedCommission = Math.round(calculatedCommission * 100) / 100;
      const subTotal = Math.max(0, Math.round((calculatedGross - calculatedCommission) * 100) / 100);

      const invoiceId = generateDemoId('inv');
      const invoiceNumber = `DEL-${deliveryDate.replace(/-/g, '')}-${Math.floor(100 + Math.random() * 900)}`;

      if (asDraft) {
        const draftDamageTotal = Math.round(
          sanitizedDraftDamages.reduce((s, d) => s + (d.lossCost || 0), 0) * 100
        ) / 100;
        const netPayable = Math.max(
          0,
          Math.round((subTotal - draftDamageTotal + cleanDepRec - cleanDepRef) * 100) / 100
        );
        const paid = Math.round((parseFloat(String(paidAmount)) || 0) * 100) / 100;
        const dueAmount = Math.max(0, Math.round((netPayable - paid) * 100) / 100);

        const draftInvoice: Invoice = {
          id: invoiceId,
          invoiceNumber,
          deliveryDate,
          vanName,
          isDailyDispatch: true,
          isDraft: true,
          confirmedAt: '',
          draftDamages: sanitizedDraftDamages,
          customerId: '',
          customerName: vanName,
          customerShop: `দৈনিক ডেলিভারি চালান (${vanName})`,
          customerPhone: '০১৭০০০০০০০০',
          isCustomCustomer: true,
          items: validatedItems,
          grossTotal: calculatedGross,
          totalDiscount: calculatedCommission,
          totalCommission: calculatedCommission,
          netTotal: netPayable,
          damageDeduction: draftDamageTotal,
          expenseDeduction: 0,
          rgbDepositReceived: cleanDepRec,
          rgbDepositRefunded: cleanDepRef,
          rgbDepositNote: cleanDepNote,
          customerDuesTotal: 0,
          paidAmount: paid,
          dueAmount,
          deliveryStaffName: vanName,
          commissionAmount: calculatedCommission,
          status: 'draft',
          returnCount: validatedItems.reduce((sum, it) => sum + (it.returnQty || 0), 0),
          returnTotalCredit: 0,
          netAfterReturns: netPayable,
          note: note || `খসড়া ডেলিভারি চালান [তারিখ: ${deliveryDate}]`,
          createdAt: now,
          createdBy: userName,
          updatedAt: now,
        };
        dbData.invoices.push(draftInvoice);
        return draftInvoice;
      }

      let totalDamageDeduction = 0;
      const pendingDamages: DamageRecord[] = [];
      for (const dmg of sanitizedDraftDamages) {
        const lossCost = Math.round((parseFloat(String(dmg.lossCost)) || 0) * 100) / 100;
        if (lossCost <= 0 && (!dmg.piecesCount || dmg.piecesCount <= 0)) continue;
        totalDamageDeduction += lossCost;
        pendingDamages.push({
          id: generateDemoId('dmg'),
          productId: dmg.productId || '',
          productName: dmg.productName || 'ড্রিংক আইটেম',
          shopName: dmg.shopName?.trim() || vanName,
          cartonQty: parseFloat(String(dmg.cartonQty)) || 0,
          piecesCount: parseFloat(String(dmg.piecesCount)) || 0,
          unitPieceCost: parseFloat(String(dmg.unitPieceCost)) || 0,
          unitCost: (parseFloat(String(dmg.unitPieceCost)) || 0) * 24,
          lossCost,
          reason: dmg.reason || `ডেলিভারি চালান #${invoiceNumber} হতে ড্যামেজ ফেরত`,
          damageDate: deliveryDate,
          source: 'customer_return',
          invoiceId,
          invoiceNumber,
          recordedBy: userName,
          createdAt: now,
        });
      }

      let totalExpenseDeduction = 0;
      const pendingExpenses: Expense[] = [];
      for (const exp of expenses) {
        const expAmount = Math.round((parseFloat(String(exp.amount)) || 0) * 100) / 100;
        if (expAmount <= 0) continue;
        totalExpenseDeduction += expAmount;
        pendingExpenses.push({
          id: generateDemoId('exp'),
          category: exp.category,
          categoryBangla: exp.categoryBangla || 'পরিচালন খরচ',
          amount: expAmount,
          description: exp.description || `চালান #${invoiceNumber} ভ্যান পরিচালন খরচ`,
          expenseDate: deliveryDate,
          invoiceId,
          invoiceNumber,
          recordedBy: userName,
          createdAt: now,
        });
      }

      let totalCustomerDues = 0;
      const pendingNewCustomers: Customer[] = [];
      const customerDueIncrement = new Map<string, number>();
      const pendingDueRecords: CustomerDueRecord[] = [];

      for (const due of customerDues) {
        const dAmount = Math.round((parseFloat(String(due.amount)) || 0) * 100) / 100;
        if (dAmount <= 0 || !due.shopName?.trim()) continue;
        totalCustomerDues += dAmount;

        let custId = due.customerId;
        const existingCust = custId ? dbData.customers.find((c) => c.id === custId) : undefined;

        if (!existingCust) {
          custId = generateDemoId('cust');
          pendingNewCustomers.push({
            id: custId,
            name: due.name?.trim() || due.shopName.trim(),
            shopName: due.shopName.trim(),
            phone: due.phone?.trim() || '০১৭০০০০০০০০',
            address: 'বাজার/দোকান',
            dueBalance: dAmount,
            totalBilled: dAmount,
            totalPaid: 0,
            createdAt: now,
            updatedAt: now,
          });
        } else {
          customerDueIncrement.set(custId!, (customerDueIncrement.get(custId!) || 0) + dAmount);
        }

        pendingDueRecords.push({
          id: generateDemoId('due'),
          customerId: custId!,
          customerName: due.name?.trim() || due.shopName.trim(),
          customerShop: due.shopName.trim(),
          invoiceId,
          invoiceNumber,
          amount: dAmount,
          dueDate: deliveryDate,
          note: due.note || `চালান #${invoiceNumber} বাকী`,
          recordedBy: userName,
          createdAt: now,
        });
      }

      totalDamageDeduction = Math.round(totalDamageDeduction * 100) / 100;
      totalExpenseDeduction = Math.round(totalExpenseDeduction * 100) / 100;
      totalCustomerDues = Math.round(totalCustomerDues * 100) / 100;

      const netPayable = Math.max(
        0,
        Math.round((subTotal - totalDamageDeduction - totalExpenseDeduction + cleanDepRec - cleanDepRef) * 100) / 100
      );
      const paid = Math.round((parseFloat(String(paidAmount)) || 0) * 100) / 100;
      const dueAmount = Math.max(0, Math.round((netPayable - paid) * 100) / 100);

      let status: 'paid' | 'partial' | 'unpaid' = 'unpaid';
      if (paid >= netPayable && netPayable > 0) {
        status = 'paid';
      } else if (paid > 0) {
        status = 'partial';
      }

      const invoiceData: Invoice = {
        id: invoiceId,
        invoiceNumber,
        deliveryDate,
        vanName,
        isDailyDispatch: true,
        isDraft: false,
        confirmedAt: now,
        draftDamages: [],
        customerId: '',
        customerName: vanName,
        customerShop: `দৈনিক ডেলিভারি চালান (${vanName})`,
        customerPhone: '০১৭০০০০০০০০',
        isCustomCustomer: true,
        items: validatedItems,
        grossTotal: calculatedGross,
        totalDiscount: calculatedCommission,
        totalCommission: calculatedCommission,
        netTotal: netPayable,
        damageDeduction: totalDamageDeduction,
        expenseDeduction: totalExpenseDeduction,
        rgbDepositReceived: cleanDepRec,
        rgbDepositRefunded: cleanDepRef,
        rgbDepositNote: cleanDepNote,
        customerDuesTotal: totalCustomerDues,
        paidAmount: paid,
        dueAmount,
        deliveryStaffName: vanName,
        commissionAmount: calculatedCommission,
        status,
        returnCount: validatedItems.reduce((sum, it) => sum + (it.returnQty || 0), 0),
        returnTotalCredit: 0,
        netAfterReturns: netPayable,
        note: note || `দৈনিক ডেলিভারি বের হওয়ার খাতা চালান [তারিখ: ${deliveryDate}]`,
        createdAt: now,
        createdBy: userName,
        updatedAt: now,
      };

      for (const [pid, soldQty] of stockDeductionByProductId.entries()) {
        if (soldQty === 0) continue;
        const pIdx = dbData.products.findIndex((p) => p.id === pid);
        if (pIdx >= 0) {
          const currentStock = Number(dbData.products[pIdx].stockCartons) || 0;
          dbData.products[pIdx] = {
            ...dbData.products[pIdx],
            stockCartons: Math.round((currentStock - soldQty) * 100) / 100,
            updatedAt: now,
          };
        }
      }

      dbData.damages.push(...pendingDamages);
      dbData.expenses.push(...pendingExpenses);
      dbData.customers.push(...pendingNewCustomers);
      for (const [cid, incAmt] of customerDueIncrement.entries()) {
        const cIdx = dbData.customers.findIndex((c) => c.id === cid);
        if (cIdx >= 0) {
          dbData.customers[cIdx] = {
            ...dbData.customers[cIdx],
            dueBalance: Math.round(((dbData.customers[cIdx].dueBalance || 0) + incAmt) * 100) / 100,
            totalBilled: Math.round(((dbData.customers[cIdx].totalBilled || 0) + incAmt) * 100) / 100,
            updatedAt: now,
          };
        }
      }
      dbData.customer_dues.push(...pendingDueRecords);
      dbData.invoices.push(invoiceData);

      if (paid > 0) {
        dbData.payments.push({
          id: generateDemoId('pay'),
          customerId: '',
          customerName: vanName,
          customerShop: `দৈনিক ডেলিভারি (${vanName})`,
          invoiceId,
          amount: paid,
          paymentMethod: 'cash',
          note: `ডেলিভারি চালান #${invoiceNumber} জমা ক্যাশ আদায়`,
          collectedBy: userName,
          createdAt: now,
        });
      }

      return invoiceData;
    });
  }

  try {
    return await runTransaction(db, async (transaction) => {
      const now = new Date().toISOString();

      // 1. ALL READS FIRST (Unique products + any customer dues)
      const uniqueProductIds = Array.from(new Set(items.map((it) => it.productId).filter(Boolean)));
      const productSnaps = await Promise.all(
        uniqueProductIds.map((pid) => transaction.get(doc(db, PRODUCTS_COLLECTION, pid)))
      );
      const productMap = new Map<string, Product>();
      uniqueProductIds.forEach((pid, idx) => {
        if (productSnaps[idx].exists()) {
          productMap.set(pid, productSnaps[idx].data() as Product);
        }
      });

      const dueCustomerIds = Array.from(
        new Set(customerDues.map((d) => d.customerId).filter((id): id is string => !!id))
      );
      const dueCustSnaps = await Promise.all(
        dueCustomerIds.map((cid) => transaction.get(doc(db, CUSTOMERS_COLLECTION, cid)))
      );
      const customerMap = new Map<string, Customer>();
      dueCustomerIds.forEach((cid, idx) => {
        if (dueCustSnaps[idx].exists()) {
          customerMap.set(cid, dueCustSnaps[idx].data() as Customer);
        }
      });

      const validatedItems: InvoiceItem[] = [];
      const stockDeductionByProductId = new Map<string, number>();
      let calculatedGross = 0;
      let calculatedCommission = 0;

      for (const itemReq of items) {
        const product = productMap.get(itemReq.productId);
        if (!product) {
          throw new Error(`পণ্য পাওয়া যায়নি: আইডি ${itemReq.productId}`);
        }

        const deliveryQty = Math.max(0, parseFloat(String(itemReq.deliveryQty)) || 0);
        const returnQty = Math.max(0, parseFloat(String(itemReq.returnQty)) || 0);
        const saleQty = Math.max(0, Math.round((deliveryQty - returnQty) * 100) / 100);

        if (deliveryQty <= 0) {
          throw new Error(`${product.name}: ডেলিভারি কার্টন সংখ্যা অন্তত ০-এর বেশি হতে হবে`);
        }

        if (returnQty > deliveryQty) {
          throw new Error(`${product.name}: ফেরত কার্টন ডেলিভারির চেয়ে বেশি হতে পারে না`);
        }

        const unitPrice = parseFloat(String(itemReq.unitPrice)) || product.salePrice;
        const discountValue = parseFloat(String(itemReq.discountValue)) || 0;

        const lineGross = Math.round(saleQty * unitPrice * 100) / 100;
        const lineDiscount = Math.round(lineGross * (discountValue / 100) * 100) / 100;
        const lineNet = Math.round((lineGross - lineDiscount) * 100) / 100;

        calculatedGross += lineGross;
        calculatedCommission += lineDiscount;

        stockDeductionByProductId.set(
          itemReq.productId,
          (stockDeductionByProductId.get(itemReq.productId) || 0) + saleQty
        );

        validatedItems.push({
          productId: itemReq.productId,
          productCode: product.productCode || '',
          productName: product.name,
          brand: product.brand,
          sizeVariant: product.sizeVariant,
          deliveryQty,
          returnQty,
          cartonQty: saleQty,
          unitPrice,
          unitCost: product.costPrice || 0,
          discountType: 'percentage',
          discountValue,
          lineGross,
          lineDiscount,
          lineNet,
          returnedQty: returnQty,
        });
      }

      // Enforce non-zero and sufficient stock for every confirmed delivered product
      if (!asDraft) {
        for (const [pid, soldQty] of stockDeductionByProductId.entries()) {
          const product = productMap.get(pid);
          if (!product) continue;
          const availableStock = Number(product.stockCartons) || 0;
          if (availableStock <= 0) {
            throw new Error(
              `"${product.name}" পণ্যটি বর্তমানে স্টকে নেই (০ কার্টন)। স্টক ছাড়া চালান তৈরি করা যাবে না।`
            );
          }
          if (soldQty > availableStock) {
            throw new Error(
              `অপর্যাপ্ত স্টক: ${product.name} (বর্তমান স্টক: ${availableStock} কার্টন, চাওয়া হয়েছে: ${soldQty} কার্টন)`
            );
          }
        }
      }

      calculatedGross = Math.round(calculatedGross * 100) / 100;
      calculatedCommission = Math.round(calculatedCommission * 100) / 100;
      const subTotal = Math.max(0, Math.round((calculatedGross - calculatedCommission) * 100) / 100);

      const invoiceRef = doc(collection(db, INVOICES_COLLECTION));
      const invoiceNumber = `DEL-${deliveryDate.replace(/-/g, '')}-${Math.floor(100 + Math.random() * 900)}`;

      if (asDraft) {
        const draftDamageTotal = Math.round(
          sanitizedDraftDamages.reduce((s, d) => s + (d.lossCost || 0), 0) * 100
        ) / 100;
        const netPayable = Math.max(
          0,
          Math.round((subTotal - draftDamageTotal + cleanDepRec - cleanDepRef) * 100) / 100
        );
        const paid = Math.round((parseFloat(String(paidAmount)) || 0) * 100) / 100;
        const dueAmount = Math.max(0, Math.round((netPayable - paid) * 100) / 100);

        const draftInvoice: Invoice = {
          id: invoiceRef.id,
          invoiceNumber,
          deliveryDate,
          vanName,
          isDailyDispatch: true,
          isDraft: true,
          confirmedAt: '',
          draftDamages: sanitizedDraftDamages,
          customerId: '',
          customerName: vanName,
          customerShop: `দৈনিক ডেলিভারি চালান (${vanName})`,
          customerPhone: '০১৭০০০০০০০০',
          isCustomCustomer: true,
          items: validatedItems,
          grossTotal: calculatedGross,
          totalDiscount: calculatedCommission,
          totalCommission: calculatedCommission,
          netTotal: netPayable,
          damageDeduction: draftDamageTotal,
          expenseDeduction: 0,
          rgbDepositReceived: cleanDepRec,
          rgbDepositRefunded: cleanDepRef,
          rgbDepositNote: cleanDepNote,
          customerDuesTotal: 0,
          paidAmount: paid,
          dueAmount,
          deliveryStaffName: vanName,
          commissionAmount: calculatedCommission,
          status: 'draft',
          returnCount: validatedItems.reduce((sum, it) => sum + (it.returnQty || 0), 0),
          returnTotalCredit: 0,
          netAfterReturns: netPayable,
          note: note || `খসড়া ডেলিভারি চালান [তারিখ: ${deliveryDate}]`,
          createdAt: now,
          createdBy: userName,
          updatedAt: now,
        };
        transaction.set(invoiceRef, draftInvoice);
        return draftInvoice;
      }

      let totalDamageDeduction = 0;
      const pendingDamageWrites: { ref: ReturnType<typeof doc>; data: DamageRecord }[] = [];
      for (const dmg of sanitizedDraftDamages) {
        const lossCost = Math.round((parseFloat(String(dmg.lossCost)) || 0) * 100) / 100;
        if (lossCost <= 0 && (!dmg.piecesCount || dmg.piecesCount <= 0)) continue;

        totalDamageDeduction += lossCost;
        const dmgRef = doc(collection(db, DAMAGES_COLLECTION));
        const dmgData: DamageRecord = {
          id: dmgRef.id,
          productId: dmg.productId || '',
          productName: dmg.productName || 'ড্রিংক আইটেম',
          shopName: dmg.shopName?.trim() || vanName,
          cartonQty: parseFloat(String(dmg.cartonQty)) || 0,
          piecesCount: parseFloat(String(dmg.piecesCount)) || 0,
          unitPieceCost: parseFloat(String(dmg.unitPieceCost)) || 0,
          unitCost: (parseFloat(String(dmg.unitPieceCost)) || 0) * 24,
          lossCost,
          reason: dmg.reason || `ডেলিভারি চালান #${invoiceNumber} হতে ড্যামেজ ফেরত`,
          damageDate: deliveryDate,
          source: 'customer_return',
          invoiceId: invoiceRef.id,
          invoiceNumber,
          recordedBy: userName,
          createdAt: now,
        };
        pendingDamageWrites.push({ ref: dmgRef, data: dmgData });
      }

      let totalExpenseDeduction = 0;
      const pendingExpenseWrites: { ref: ReturnType<typeof doc>; data: Expense }[] = [];
      for (const exp of expenses) {
        const expAmount = Math.round((parseFloat(String(exp.amount)) || 0) * 100) / 100;
        if (expAmount <= 0) continue;

        totalExpenseDeduction += expAmount;
        const expRef = doc(collection(db, EXPENSES_COLLECTION));
        const expData: Expense = {
          id: expRef.id,
          category: exp.category,
          categoryBangla: exp.categoryBangla || 'পরিচালন খরচ',
          amount: expAmount,
          description: exp.description || `চালান #${invoiceNumber} ভ্যান পরিচালন খরচ`,
          expenseDate: deliveryDate,
          invoiceId: invoiceRef.id,
          invoiceNumber,
          recordedBy: userName,
          createdAt: now,
        };
        pendingExpenseWrites.push({ ref: expRef, data: expData });
      }

      let totalCustomerDues = 0;
      const pendingNewCustomers: { ref: ReturnType<typeof doc>; data: Customer }[] = [];
      const customerDueIncrement = new Map<string, number>();
      const pendingDueRecords: { ref: ReturnType<typeof doc>; data: CustomerDueRecord }[] = [];

      for (const due of customerDues) {
        const dAmount = Math.round((parseFloat(String(due.amount)) || 0) * 100) / 100;
        if (dAmount <= 0 || !due.shopName?.trim()) continue;

        totalCustomerDues += dAmount;
        let custId = due.customerId;
        const existingCust = custId ? customerMap.get(custId) : undefined;

        if (!existingCust) {
          const newCustRef = doc(collection(db, CUSTOMERS_COLLECTION));
          custId = newCustRef.id;
          const newCustData: Customer = {
            id: newCustRef.id,
            name: due.name?.trim() || due.shopName.trim(),
            shopName: due.shopName.trim(),
            phone: due.phone?.trim() || '০১৭০০০০০০০০',
            address: 'বাজার/দোকান',
            dueBalance: dAmount,
            totalBilled: dAmount,
            totalPaid: 0,
            createdAt: now,
            updatedAt: now,
          };
          pendingNewCustomers.push({ ref: newCustRef, data: newCustData });
        } else {
          customerDueIncrement.set(custId!, (customerDueIncrement.get(custId!) || 0) + dAmount);
        }

        const dueRef = doc(collection(db, CUSTOMER_DUES_COLLECTION));
        const dueRecord: CustomerDueRecord = {
          id: dueRef.id,
          customerId: custId || dueRef.id,
          customerName: due.name?.trim() || due.shopName.trim(),
          customerShop: due.shopName.trim(),
          invoiceId: invoiceRef.id,
          invoiceNumber,
          amount: dAmount,
          dueDate: deliveryDate,
          note: due.note || `চালান #${invoiceNumber} বাকী`,
          recordedBy: userName,
          createdAt: now,
        };
        pendingDueRecords.push({ ref: dueRef, data: dueRecord });
      }

      totalDamageDeduction = Math.round(totalDamageDeduction * 100) / 100;
      totalExpenseDeduction = Math.round(totalExpenseDeduction * 100) / 100;
      totalCustomerDues = Math.round(totalCustomerDues * 100) / 100;

      const netPayable = Math.max(
        0,
        Math.round((subTotal - totalDamageDeduction - totalExpenseDeduction + cleanDepRec - cleanDepRef) * 100) / 100
      );
      const paid = Math.round((parseFloat(String(paidAmount)) || 0) * 100) / 100;
      const dueAmount = Math.max(0, Math.round((netPayable - paid) * 100) / 100);

      let status: 'paid' | 'partial' | 'unpaid' = 'unpaid';
      if (paid >= netPayable && netPayable > 0) {
        status = 'paid';
      } else if (paid > 0) {
        status = 'partial';
      }

      const invoiceData: Invoice = {
        id: invoiceRef.id,
        invoiceNumber,
        deliveryDate,
        vanName,
        isDailyDispatch: true,
        isDraft: false,
        confirmedAt: now,
        draftDamages: [],
        customerId: '',
        customerName: vanName,
        customerShop: `দৈনিক ডেলিভারি চালান (${vanName})`,
        customerPhone: '০১৭০০০০০০০০',
        isCustomCustomer: true,
        items: validatedItems,
        grossTotal: calculatedGross,
        totalDiscount: calculatedCommission,
        totalCommission: calculatedCommission,
        netTotal: netPayable,
        damageDeduction: totalDamageDeduction,
        expenseDeduction: totalExpenseDeduction,
        rgbDepositReceived: cleanDepRec,
        rgbDepositRefunded: cleanDepRef,
        rgbDepositNote: cleanDepNote,
        customerDuesTotal: totalCustomerDues,
        paidAmount: paid,
        dueAmount,
        deliveryStaffName: vanName,
        commissionAmount: calculatedCommission,
        status,
        returnCount: validatedItems.reduce((sum, it) => sum + (it.returnQty || 0), 0),
        returnTotalCredit: 0,
        netAfterReturns: netPayable,
        note: note || `দৈনিক ডেলিভারি বের হওয়ার খাতা চালান [তারিখ: ${deliveryDate}]`,
        createdAt: now,
        createdBy: userName,
        updatedAt: now,
      };

      // 2. ALL WRITES AFTER ALL READS
      for (const [pid, soldQty] of stockDeductionByProductId.entries()) {
        const product = productMap.get(pid);
        if (!product || soldQty === 0) continue;
        const currentStock = Number(product.stockCartons) || 0;
        transaction.update(doc(db, PRODUCTS_COLLECTION, pid), {
          stockCartons: Math.round((currentStock - soldQty) * 100) / 100,
          updatedAt: now,
        });
      }

      for (const w of pendingDamageWrites) transaction.set(w.ref, w.data);
      for (const w of pendingExpenseWrites) transaction.set(w.ref, w.data);
      for (const w of pendingNewCustomers) transaction.set(w.ref, w.data);
      for (const [cid, incAmt] of customerDueIncrement.entries()) {
        const existingCust = customerMap.get(cid);
        if (!existingCust) continue;
        transaction.update(doc(db, CUSTOMERS_COLLECTION, cid), {
          dueBalance: Math.round(((existingCust.dueBalance || 0) + incAmt) * 100) / 100,
          totalBilled: Math.round(((existingCust.totalBilled || 0) + incAmt) * 100) / 100,
          updatedAt: now,
        });
      }
      for (const w of pendingDueRecords) transaction.set(w.ref, w.data);

      transaction.set(invoiceRef, invoiceData);

      if (paid > 0) {
        const paymentRef = doc(collection(db, PAYMENTS_COLLECTION));
        const paymentData: Payment = {
          id: paymentRef.id,
          customerId: '',
          customerName: vanName,
          customerShop: `দৈনিক ডেলিভারি (${vanName})`,
          invoiceId: invoiceRef.id,
          amount: paid,
          paymentMethod: 'cash',
          note: `ডেলিভারি চালান #${invoiceNumber} জমা ক্যাশ আদায়`,
          collectedBy: userName,
          createdAt: now,
        };
        transaction.set(paymentRef, paymentData);
      }

      return invoiceData;
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, INVOICES_COLLECTION);
  }
}

export interface UpdateDailyDeliverySheetPayload {
  invoiceId: string;
  deliveryDate?: string;
  vanName?: string;
  items: DailyDeliverySheetItemInput[];
  customerDues?: DeliverySheetCustomerDueInput[];
  expenses?: DeliverySheetExpenseInput[];
  damages?: DeliverySheetDamageInput[];
  paidAmount: number;
  damageDeduction?: number;
  expenseDeduction?: number;
  rgbDepositReceived?: number;
  rgbDepositRefunded?: number;
  rgbDepositNote?: string;
  note?: string;
  userName: string;
  confirmDraft?: boolean;
}

/**
 * Updates an existing Daily Delivery Sheet:
 * - Drafts can be edited freely without affecting stock or payments.
 * - Passing confirmDraft: true converts a draft into a confirmed invoice, strictly checking & deducting stock.
 * - Confirmed invoices can only be edited within 24 hours of confirmation.
 */
export async function updateDailyDeliverySheet(payload: UpdateDailyDeliverySheetPayload): Promise<Invoice> {
  const {
    invoiceId,
    deliveryDate,
    vanName,
    items,
    damages,
    paidAmount = 0,
    rgbDepositReceived,
    rgbDepositRefunded,
    rgbDepositNote,
    note,
    userName,
    confirmDraft = false,
  } = payload;

  const sanitizeDamages = (raw: DeliverySheetDamageInput[] = [], fallbackShop: string): DeliverySheetDamageInput[] =>
    raw
      .filter((d) => {
        const lc = parseFloat(String(d.lossCost)) || 0;
        const pc = parseFloat(String(d.piecesCount)) || 0;
        return lc > 0 || pc > 0;
      })
      .map((d) => ({
        productId: d.productId || '',
        productName: d.productName || 'ড্রিংক আইটেম',
        shopName: d.shopName?.trim() || fallbackShop,
        piecesCount: parseFloat(String(d.piecesCount)) || 0,
        cartonQty: parseFloat(String(d.cartonQty)) || 0,
        unitPieceCost: parseFloat(String(d.unitPieceCost)) || 0,
        lossCost: Math.round((parseFloat(String(d.lossCost)) || 0) * 100) / 100,
        reason: d.reason || '',
      }));

  if (DEMO_MODE) {
    return mutateDemoDb((dbData) => {
      const now = new Date().toISOString();
      const invIdx = dbData.invoices.findIndex((i) => i.id === invoiceId);
      if (invIdx === -1) {
        throw new Error('ডেলিভারি চালানটি পাওয়া যায়নি');
      }

      const existingInvoice = dbData.invoices[invIdx];
      const wasDraft = isInvoiceDraft(existingInvoice);

      if (!wasDraft && isInvoiceEditLocked(existingInvoice)) {
        throw new Error('চালান কনফার্ম হওয়ার ২৪ ঘণ্টা পার হয়ে গেছে। এখন এটি আর এডিট করা যাবে না।');
      }

      const oldItems = existingInvoice.items || [];
      const effectiveDate = deliveryDate || existingInvoice.deliveryDate || existingInvoice.createdAt.slice(0, 10);
      const effectiveVan = vanName || existingInvoice.vanName || 'ভ্যান ডেলিভারি';

      const productMap = new Map<string, Product>();
      dbData.products.forEach((p) => productMap.set(p.id, p));

      const uniqueProductIds = Array.from(
        new Set([
          ...items.map((it) => it.productId).filter(Boolean),
          ...oldItems.map((it) => it.productId).filter(Boolean),
        ])
      );

      const oldSoldByProduct = new Map<string, number>();
      if (!wasDraft) {
        for (const oldItem of oldItems) {
          oldSoldByProduct.set(
            oldItem.productId,
            (oldSoldByProduct.get(oldItem.productId) || 0) + (Number(oldItem.cartonQty) || 0)
          );
        }
      }

      const newSoldByProduct = new Map<string, number>();
      const updatedItems: InvoiceItem[] = [];
      let calculatedGross = 0;
      let calculatedCommission = 0;

      for (const itemReq of items) {
        const product = productMap.get(itemReq.productId);
        if (!product) continue;

        const deliveryQty = Math.max(0, parseFloat(String(itemReq.deliveryQty)) || 0);
        const returnQty = Math.max(0, parseFloat(String(itemReq.returnQty)) || 0);
        const newSaleQty = Math.max(0, Math.round((deliveryQty - returnQty) * 100) / 100);

        if (returnQty > deliveryQty) {
          throw new Error(`${product.name}: ফেরত কার্টন ডেলিভারির চেয়ে বেশি হতে পারে না`);
        }

        newSoldByProduct.set(
          itemReq.productId,
          (newSoldByProduct.get(itemReq.productId) || 0) + newSaleQty
        );

        const unitPrice = parseFloat(String(itemReq.unitPrice)) || product.salePrice;
        const discountValue = parseFloat(String(itemReq.discountValue)) || 0;
        const lineGross = Math.round(newSaleQty * unitPrice * 100) / 100;
        const lineDiscount = Math.round(lineGross * (discountValue / 100) * 100) / 100;
        const lineNet = Math.round((lineGross - lineDiscount) * 100) / 100;

        calculatedGross += lineGross;
        calculatedCommission += lineDiscount;

        updatedItems.push({
          productId: itemReq.productId,
          productCode: product.productCode || '',
          productName: product.name,
          brand: product.brand,
          sizeVariant: product.sizeVariant,
          deliveryQty,
          returnQty,
          cartonQty: newSaleQty,
          unitPrice,
          unitCost: product.costPrice || 0,
          discountType: 'percentage',
          discountValue,
          lineGross,
          lineDiscount,
          lineNet,
          returnedQty: returnQty,
        });
      }

      if (updatedItems.length === 0) {
        throw new Error('চালানে অন্তত একটি সফট ড্রিংক আইটেম যোগ করুন');
      }

      calculatedGross = Math.round(calculatedGross * 100) / 100;
      calculatedCommission = Math.round(calculatedCommission * 100) / 100;
      const subTotal = Math.max(0, Math.round((calculatedGross - calculatedCommission) * 100) / 100);
      const effectiveDamages = sanitizeDamages(
        damages !== undefined ? damages : (wasDraft ? existingInvoice.draftDamages || [] : []),
        effectiveVan
      );

      const effDepRec = Math.max(
        0,
        Math.round(
          (parseFloat(
            String(
              rgbDepositReceived !== undefined
                ? rgbDepositReceived
                : existingInvoice.rgbDepositReceived || 0
            )
          ) || 0) * 100
        ) / 100
      );
      const effDepRef = Math.max(
        0,
        Math.round(
          (parseFloat(
            String(
              rgbDepositRefunded !== undefined
                ? rgbDepositRefunded
                : existingInvoice.rgbDepositRefunded || 0
            )
          ) || 0) * 100
        ) / 100
      );
      const effDepNote = (
        rgbDepositNote !== undefined
          ? rgbDepositNote
          : existingInvoice.rgbDepositNote || ''
      )
        .trim()
        .slice(0, 200);

      // Case 1: Updating a draft without confirming yet (no stock or payment writes)
      if (wasDraft && !confirmDraft) {
        const draftDamageTotal = Math.round(
          effectiveDamages.reduce((s, d) => s + (d.lossCost || 0), 0) * 100
        ) / 100;
        const netPayable = Math.max(
          0,
          Math.round((subTotal - draftDamageTotal + effDepRec - effDepRef) * 100) / 100
        );
        const paid = Math.round((parseFloat(String(paidAmount)) || 0) * 100) / 100;
        const dueAmount = Math.max(0, Math.round((netPayable - paid) * 100) / 100);

        const updatedDraft: Invoice = {
          ...existingInvoice,
          items: updatedItems,
          deliveryDate: effectiveDate,
          vanName: effectiveVan,
          deliveryStaffName: effectiveVan,
          customerName: effectiveVan,
          customerShop: `দৈনিক ডেলিভারি চালান (${effectiveVan})`,
          grossTotal: calculatedGross,
          totalDiscount: calculatedCommission,
          totalCommission: calculatedCommission,
          netTotal: netPayable,
          damageDeduction: draftDamageTotal,
          expenseDeduction: 0,
          rgbDepositReceived: effDepRec,
          rgbDepositRefunded: effDepRef,
          rgbDepositNote: effDepNote,
          draftDamages: effectiveDamages,
          paidAmount: paid,
          dueAmount,
          commissionAmount: calculatedCommission,
          status: 'draft',
          isDraft: true,
          confirmedAt: '',
          returnCount: updatedItems.reduce((sum, it) => sum + (it.returnQty || 0), 0),
          netAfterReturns: netPayable,
          note: note !== undefined ? note : existingInvoice.note,
          updatedAt: now,
        };
        dbData.invoices[invIdx] = updatedDraft;
        return updatedDraft;
      }

      // Case 2: Confirming a draft OR editing a confirmed invoice (<24h)
      for (const pid of uniqueProductIds) {
        const product = productMap.get(pid);
        if (!product) continue;
        const oldQty = wasDraft ? 0 : (oldSoldByProduct.get(pid) || 0);
        const newQty = newSoldByProduct.get(pid) || 0;
        const stockDiff = Math.round((newQty - oldQty) * 100) / 100;
        const currentStock = Number(product.stockCartons) || 0;
        if (wasDraft && newQty > 0 && currentStock <= 0) {
          throw new Error(
            `"${product.name}" পণ্যটি বর্তমানে স্টকে নেই (০ কার্টন)। স্টক ছাড়া চালান কনফার্ম করা যাবে না।`
          );
        }
        if (stockDiff > 0 && currentStock - stockDiff < 0) {
          throw new Error(
            `"${product.name}" পণ্যটির পর্যাপ্ত স্টক নেই (অতিরিক্ত চাওয়া হয়েছে: ${stockDiff} কার্টন, গুদামে আছে: ${currentStock} কার্টন)।`
          );
        }
      }

      let addedDamageDeduction = 0;
      const pendingDamages: DamageRecord[] = [];
      for (const dmg of effectiveDamages) {
        const lossCost = Math.round((parseFloat(String(dmg.lossCost)) || 0) * 100) / 100;
        if (lossCost <= 0 && (!dmg.piecesCount || dmg.piecesCount <= 0)) continue;
        addedDamageDeduction += lossCost;
        pendingDamages.push({
          id: generateDemoId('dmg'),
          productId: dmg.productId || '',
          productName: dmg.productName || 'ড্রিংক আইটেম',
          shopName: dmg.shopName?.trim() || effectiveVan,
          cartonQty: parseFloat(String(dmg.cartonQty)) || 0,
          piecesCount: parseFloat(String(dmg.piecesCount)) || 0,
          unitPieceCost: parseFloat(String(dmg.unitPieceCost)) || 0,
          unitCost: (parseFloat(String(dmg.unitPieceCost)) || 0) * 24,
          lossCost,
          reason: dmg.reason || `ডেলিভারি চালান #${existingInvoice.invoiceNumber} হতে ড্যামেজ ফেরত`,
          damageDate: effectiveDate,
          source: 'customer_return',
          invoiceId: existingInvoice.id,
          invoiceNumber: existingInvoice.invoiceNumber,
          recordedBy: userName,
          createdAt: now,
        });
      }

      const baseDamageDed = wasDraft ? 0 : (Number(existingInvoice.damageDeduction) || 0);
      const dmgDed = Math.round((baseDamageDed + addedDamageDeduction) * 100) / 100;
      const expDed = Number(existingInvoice.expenseDeduction) || 0;
      const netPayable = Math.max(
        0,
        Math.round((subTotal - dmgDed - expDed + effDepRec - effDepRef) * 100) / 100
      );
      const paid = Math.round((parseFloat(String(paidAmount)) || 0) * 100) / 100;
      const dueAmount = Math.max(0, Math.round((netPayable - paid) * 100) / 100);

      let status: 'paid' | 'partial' | 'unpaid' = 'unpaid';
      if (paid >= netPayable && netPayable > 0) {
        status = 'paid';
      } else if (paid > 0) {
        status = 'partial';
      }

      const updatedInvoice: Invoice = {
        ...existingInvoice,
        items: updatedItems,
        deliveryDate: effectiveDate,
        vanName: effectiveVan,
        deliveryStaffName: effectiveVan,
        customerName: effectiveVan,
        customerShop: `দৈনিক ডেলিভারি চালান (${effectiveVan})`,
        grossTotal: calculatedGross,
        totalDiscount: calculatedCommission,
        totalCommission: calculatedCommission,
        netTotal: netPayable,
        damageDeduction: dmgDed,
        expenseDeduction: expDed,
        rgbDepositReceived: effDepRec,
        rgbDepositRefunded: effDepRef,
        rgbDepositNote: effDepNote,
        paidAmount: paid,
        dueAmount,
        commissionAmount: calculatedCommission,
        status,
        isDraft: false,
        confirmedAt: wasDraft ? now : (existingInvoice.confirmedAt || existingInvoice.createdAt),
        draftDamages: [],
        returnCount: updatedItems.reduce((sum, it) => sum + (it.returnQty || 0), 0),
        netAfterReturns: netPayable,
        note: note !== undefined ? note : existingInvoice.note,
        updatedAt: now,
      };

      for (const pid of uniqueProductIds) {
        const oldQty = wasDraft ? 0 : (oldSoldByProduct.get(pid) || 0);
        const newQty = newSoldByProduct.get(pid) || 0;
        const stockDiff = Math.round((newQty - oldQty) * 100) / 100;
        if (stockDiff === 0) continue;
        const pIdx = dbData.products.findIndex((p) => p.id === pid);
        if (pIdx >= 0) {
          const currentStock = Number(dbData.products[pIdx].stockCartons) || 0;
          dbData.products[pIdx] = {
            ...dbData.products[pIdx],
            stockCartons: Math.round((currentStock - stockDiff) * 100) / 100,
            updatedAt: now,
          };
        }
      }

      dbData.damages.push(...pendingDamages);
      if (wasDraft && paid > 0) {
        dbData.payments.push({
          id: generateDemoId('pay'),
          customerId: '',
          customerName: effectiveVan,
          customerShop: `দৈনিক ডেলিভারি (${effectiveVan})`,
          invoiceId: existingInvoice.id,
          amount: paid,
          paymentMethod: 'cash',
          note: `ডেলিভারি চালান #${existingInvoice.invoiceNumber} কনফার্ম ও নগদ আদায়`,
          collectedBy: userName,
          createdAt: now,
        });
      }
      dbData.invoices[invIdx] = updatedInvoice;
      return updatedInvoice;
    });
  }

  try {
    return await runTransaction(db, async (transaction) => {
      const now = new Date().toISOString();

      // 1. ALL READS FIRST
      const invoiceRef = doc(db, INVOICES_COLLECTION, invoiceId);
      const invoiceSnap = await transaction.get(invoiceRef);

      if (!invoiceSnap.exists()) {
        throw new Error('ডেলিভারি চালানটি পাওয়া যায়নি');
      }

      const existingInvoice = invoiceSnap.data() as Invoice;
      const wasDraft = isInvoiceDraft(existingInvoice);

      if (!wasDraft && isInvoiceEditLocked(existingInvoice)) {
        throw new Error('চালান কনফার্ম হওয়ার ২৪ ঘণ্টা পার হয়ে গেছে। এখন এটি আর এডিট করা যাবে না।');
      }

      const oldItems = existingInvoice.items || [];
      const effectiveDate = deliveryDate || existingInvoice.deliveryDate || existingInvoice.createdAt.slice(0, 10);
      const effectiveVan = vanName || existingInvoice.vanName || 'ভ্যান ডেলিভারি';

      const uniqueProductIds = Array.from(
        new Set([
          ...items.map((it) => it.productId).filter(Boolean),
          ...oldItems.map((it) => it.productId).filter(Boolean),
        ])
      );

      const productSnaps = await Promise.all(
        uniqueProductIds.map((pid) => transaction.get(doc(db, PRODUCTS_COLLECTION, pid)))
      );
      const productMap = new Map<string, Product>();
      uniqueProductIds.forEach((pid, idx) => {
        if (productSnaps[idx].exists()) {
          productMap.set(pid, productSnaps[idx].data() as Product);
        }
      });

      const oldSoldByProduct = new Map<string, number>();
      if (!wasDraft) {
        for (const oldItem of oldItems) {
          oldSoldByProduct.set(
            oldItem.productId,
            (oldSoldByProduct.get(oldItem.productId) || 0) + (Number(oldItem.cartonQty) || 0)
          );
        }
      }

      const newSoldByProduct = new Map<string, number>();
      const updatedItems: InvoiceItem[] = [];
      let calculatedGross = 0;
      let calculatedCommission = 0;

      for (const itemReq of items) {
        const product = productMap.get(itemReq.productId);
        if (!product) continue;

        const deliveryQty = Math.max(0, parseFloat(String(itemReq.deliveryQty)) || 0);
        const returnQty = Math.max(0, parseFloat(String(itemReq.returnQty)) || 0);
        const newSaleQty = Math.max(0, Math.round((deliveryQty - returnQty) * 100) / 100);

        if (returnQty > deliveryQty) {
          throw new Error(`${product.name}: ফেরত কার্টন ডেলিভারির চেয়ে বেশি হতে পারে না`);
        }

        newSoldByProduct.set(
          itemReq.productId,
          (newSoldByProduct.get(itemReq.productId) || 0) + newSaleQty
        );

        const unitPrice = parseFloat(String(itemReq.unitPrice)) || product.salePrice;
        const discountValue = parseFloat(String(itemReq.discountValue)) || 0;

        const lineGross = Math.round(newSaleQty * unitPrice * 100) / 100;
        const lineDiscount = Math.round(lineGross * (discountValue / 100) * 100) / 100;
        const lineNet = Math.round((lineGross - lineDiscount) * 100) / 100;

        calculatedGross += lineGross;
        calculatedCommission += lineDiscount;

        updatedItems.push({
          productId: itemReq.productId,
          productCode: product.productCode || '',
          productName: product.name,
          brand: product.brand,
          sizeVariant: product.sizeVariant,
          deliveryQty,
          returnQty,
          cartonQty: newSaleQty,
          unitPrice,
          unitCost: product.costPrice || 0,
          discountType: 'percentage',
          discountValue,
          lineGross,
          lineDiscount,
          lineNet,
          returnedQty: returnQty,
        });
      }

      if (updatedItems.length === 0) {
        throw new Error('চালানে অন্তত একটি সফট ড্রিংক আইটেম যোগ করুন');
      }

      calculatedGross = Math.round(calculatedGross * 100) / 100;
      calculatedCommission = Math.round(calculatedCommission * 100) / 100;
      const subTotal = Math.max(0, Math.round((calculatedGross - calculatedCommission) * 100) / 100);
      const effectiveDamages = sanitizeDamages(
        damages !== undefined ? damages : (wasDraft ? existingInvoice.draftDamages || [] : []),
        effectiveVan
      );

      const effDepRec = Math.max(
        0,
        Math.round(
          (parseFloat(
            String(
              rgbDepositReceived !== undefined
                ? rgbDepositReceived
                : existingInvoice.rgbDepositReceived || 0
            )
          ) || 0) * 100
        ) / 100
      );
      const effDepRef = Math.max(
        0,
        Math.round(
          (parseFloat(
            String(
              rgbDepositRefunded !== undefined
                ? rgbDepositRefunded
                : existingInvoice.rgbDepositRefunded || 0
            )
          ) || 0) * 100
        ) / 100
      );
      const effDepNote = (
        rgbDepositNote !== undefined
          ? rgbDepositNote
          : existingInvoice.rgbDepositNote || ''
      )
        .trim()
        .slice(0, 200);

      // Case 1: Updating a draft without confirming
      if (wasDraft && !confirmDraft) {
        const draftDamageTotal = Math.round(
          effectiveDamages.reduce((s, d) => s + (d.lossCost || 0), 0) * 100
        ) / 100;
        const netPayable = Math.max(
          0,
          Math.round((subTotal - draftDamageTotal + effDepRec - effDepRef) * 100) / 100
        );
        const paid = Math.round((parseFloat(String(paidAmount)) || 0) * 100) / 100;
        const dueAmount = Math.max(0, Math.round((netPayable - paid) * 100) / 100);

        const updatedDraftData: Partial<Invoice> = {
          items: updatedItems,
          deliveryDate: effectiveDate,
          vanName: effectiveVan,
          deliveryStaffName: effectiveVan,
          grossTotal: calculatedGross,
          totalDiscount: calculatedCommission,
          totalCommission: calculatedCommission,
          netTotal: netPayable,
          damageDeduction: draftDamageTotal,
          expenseDeduction: 0,
          rgbDepositReceived: effDepRec,
          rgbDepositRefunded: effDepRef,
          rgbDepositNote: effDepNote,
          draftDamages: effectiveDamages,
          paidAmount: paid,
          dueAmount,
          commissionAmount: calculatedCommission,
          status: 'draft',
          isDraft: true,
          confirmedAt: '',
          returnCount: updatedItems.reduce((sum, it) => sum + (it.returnQty || 0), 0),
          netAfterReturns: netPayable,
          note: note !== undefined ? note : existingInvoice.note,
          updatedAt: now,
        };
        transaction.update(invoiceRef, updatedDraftData);
        return {
          ...existingInvoice,
          ...updatedDraftData,
        } as Invoice;
      }

      // Case 2: Confirming draft OR editing confirmed invoice (<24h)
      for (const pid of uniqueProductIds) {
        const product = productMap.get(pid);
        if (!product) continue;
        const oldQty = wasDraft ? 0 : (oldSoldByProduct.get(pid) || 0);
        const newQty = newSoldByProduct.get(pid) || 0;
        const stockDiff = Math.round((newQty - oldQty) * 100) / 100;
        const currentStock = Number(product.stockCartons) || 0;
        if (wasDraft && newQty > 0 && currentStock <= 0) {
          throw new Error(
            `"${product.name}" পণ্যটি বর্তমানে স্টকে নেই (০ কার্টন)। স্টক ছাড়া চালান কনফার্ম করা যাবে না।`
          );
        }
        if (stockDiff > 0 && currentStock - stockDiff < 0) {
          throw new Error(
            `"${product.name}" পণ্যটির পর্যাপ্ত স্টক নেই (অতিরিক্ত চাওয়া হয়েছে: ${stockDiff} কার্টন, গুদামে আছে: ${currentStock} কার্টন)।`
          );
        }
      }

      let addedDamageDeduction = 0;
      const pendingDamageWrites: { ref: ReturnType<typeof doc>; data: DamageRecord }[] = [];
      for (const dmg of effectiveDamages) {
        const lossCost = Math.round((parseFloat(String(dmg.lossCost)) || 0) * 100) / 100;
        if (lossCost <= 0 && (!dmg.piecesCount || dmg.piecesCount <= 0)) continue;

        addedDamageDeduction += lossCost;
        const dmgRef = doc(collection(db, DAMAGES_COLLECTION));
        const dmgData: DamageRecord = {
          id: dmgRef.id,
          productId: dmg.productId || '',
          productName: dmg.productName || 'ড্রিংক আইটেম',
          shopName: dmg.shopName?.trim() || effectiveVan,
          cartonQty: parseFloat(String(dmg.cartonQty)) || 0,
          piecesCount: parseFloat(String(dmg.piecesCount)) || 0,
          unitPieceCost: parseFloat(String(dmg.unitPieceCost)) || 0,
          unitCost: (parseFloat(String(dmg.unitPieceCost)) || 0) * 24,
          lossCost,
          reason: dmg.reason || `ডেলিভারি চালান #${existingInvoice.invoiceNumber} হতে ড্যামেজ ফেরত`,
          damageDate: effectiveDate,
          source: 'customer_return',
          invoiceId: existingInvoice.id,
          invoiceNumber: existingInvoice.invoiceNumber,
          recordedBy: userName,
          createdAt: now,
        };
        pendingDamageWrites.push({ ref: dmgRef, data: dmgData });
      }

      const baseDamageDed = wasDraft ? 0 : (Number(existingInvoice.damageDeduction) || 0);
      const dmgDed = Math.round((baseDamageDed + addedDamageDeduction) * 100) / 100;
      const expDed = Number(existingInvoice.expenseDeduction) || 0;
      const netPayable = Math.max(
        0,
        Math.round((subTotal - dmgDed - expDed + effDepRec - effDepRef) * 100) / 100
      );
      const paid = Math.round((parseFloat(String(paidAmount)) || 0) * 100) / 100;
      const dueAmount = Math.max(0, Math.round((netPayable - paid) * 100) / 100);

      let status: 'paid' | 'partial' | 'unpaid' = 'unpaid';
      if (paid >= netPayable && netPayable > 0) {
        status = 'paid';
      } else if (paid > 0) {
        status = 'partial';
      }

      const updatedInvoiceData: Partial<Invoice> = {
        items: updatedItems,
        deliveryDate: effectiveDate,
        vanName: effectiveVan,
        deliveryStaffName: effectiveVan,
        grossTotal: calculatedGross,
        totalDiscount: calculatedCommission,
        totalCommission: calculatedCommission,
        netTotal: netPayable,
        damageDeduction: dmgDed,
        expenseDeduction: expDed,
        rgbDepositReceived: effDepRec,
        rgbDepositRefunded: effDepRef,
        rgbDepositNote: effDepNote,
        paidAmount: paid,
        dueAmount,
        commissionAmount: calculatedCommission,
        status,
        isDraft: false,
        confirmedAt: wasDraft ? now : (existingInvoice.confirmedAt || existingInvoice.createdAt),
        draftDamages: [],
        returnCount: updatedItems.reduce((sum, it) => sum + (it.returnQty || 0), 0),
        netAfterReturns: netPayable,
        note: note !== undefined ? note : existingInvoice.note,
        updatedAt: now,
      };

      // 3. ALL WRITES AFTER ALL READS
      for (const pid of uniqueProductIds) {
        const product = productMap.get(pid);
        if (!product) continue;
        const oldQty = wasDraft ? 0 : (oldSoldByProduct.get(pid) || 0);
        const newQty = newSoldByProduct.get(pid) || 0;
        const stockDiff = Math.round((newQty - oldQty) * 100) / 100;
        if (stockDiff === 0) continue;

        const currentStock = Number(product.stockCartons) || 0;
        transaction.update(doc(db, PRODUCTS_COLLECTION, pid), {
          stockCartons: Math.round((currentStock - stockDiff) * 100) / 100,
          updatedAt: now,
        });
      }

      for (const w of pendingDamageWrites) {
        transaction.set(w.ref, w.data);
      }

      if (wasDraft && paid > 0) {
        const paymentRef = doc(collection(db, PAYMENTS_COLLECTION));
        const paymentData: Payment = {
          id: paymentRef.id,
          customerId: '',
          customerName: effectiveVan,
          customerShop: `দৈনিক ডেলিভারি (${effectiveVan})`,
          invoiceId: existingInvoice.id,
          amount: paid,
          paymentMethod: 'cash',
          note: `ডেলিভারি চালান #${existingInvoice.invoiceNumber} কনফার্ম ও নগদ আদায়`,
          collectedBy: userName,
          createdAt: now,
        };
        transaction.set(paymentRef, paymentData);
      }

      transaction.update(invoiceRef, updatedInvoiceData);

      return {
        ...existingInvoice,
        ...updatedInvoiceData,
      } as Invoice;
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, INVOICES_COLLECTION);
  }
}

/**
 * Convenience helper to confirm a saved draft delivery sheet directly from the invoice list.
 */
export async function confirmDraftDeliverySheet(invoice: Invoice, userName: string): Promise<Invoice> {
  if (!isInvoiceDraft(invoice)) {
    throw new Error('এই চালানটি ইতোমধ্যে কনফার্ম করা হয়েছে');
  }
  return updateDailyDeliverySheet({
    invoiceId: invoice.id,
    deliveryDate: invoice.deliveryDate,
    vanName: invoice.vanName,
    items: (invoice.items || []).map((it) => ({
      productId: it.productId,
      deliveryQty: it.deliveryQty ?? it.cartonQty ?? 0,
      returnQty: it.returnQty ?? 0,
      unitPrice: it.unitPrice,
      discountValue: it.discountValue || 0,
    })),
    damages: invoice.draftDamages || [],
    paidAmount: invoice.paidAmount || 0,
    rgbDepositReceived: invoice.rgbDepositReceived || 0,
    rgbDepositRefunded: invoice.rgbDepositRefunded || 0,
    rgbDepositNote: invoice.rgbDepositNote || '',
    note: invoice.note,
    userName,
    confirmDraft: true,
  });
}

/**
 * Settle the remaining due amount of a delivery/custom invoice.
 * Atomically updates invoice paidAmount, dueAmount, and status ('paid' or 'partial').
 * Also writes to payments collection and updates connected customer's balance if applicable.
 */
export async function settleInvoiceDue(
  invoiceId: string,
  amount: number,
  paymentMethod: 'cash' | 'bkash' | 'nagad' | 'bank' = 'cash',
  note?: string,
  collectedBy: string = 'ম্যানেজার'
): Promise<Invoice> {
  if (DEMO_MODE) {
    return mutateDemoDb((dbData) => {
      const invIdx = dbData.invoices.findIndex((i) => i.id === invoiceId);
      if (invIdx === -1) {
        throw new Error('চালান পাওয়া যায়নি');
      }

      const invData = dbData.invoices[invIdx];
      if (isInvoiceDraft(invData)) {
        throw new Error('খসড়া চালানে বাকি পরিশোধ করা যাবে না। আগে চালানটি কনফার্ম করুন।');
      }
      const curPaid = Number(invData.paidAmount) || 0;
      const netBill = Number(
        invData.netAfterReturns !== undefined ? invData.netAfterReturns : invData.netTotal || 0
      );
      const curDue =
        invData.dueAmount !== undefined ? Number(invData.dueAmount) : Math.max(0, netBill - curPaid);

      if (curDue <= 0) {
        throw new Error('এই চালানে কোনো বকেয়া বাকি নেই, এটি ইতোমধ্যে সম্পূর্ণ পরিশোধিত');
      }

      const payAmt = Math.min(amount, curDue);
      const newPaid = Math.round((curPaid + payAmt) * 100) / 100;
      const newDue = Math.max(0, Math.round((curDue - payAmt) * 100) / 100);
      const newStatus: 'paid' | 'partial' = newDue <= 0 ? 'paid' : 'partial';
      const now = new Date().toISOString();

      const updated: Invoice = {
        ...invData,
        paidAmount: newPaid,
        dueAmount: newDue,
        status: newStatus,
      };
      dbData.invoices[invIdx] = updated;

      dbData.payments.push({
        id: generateDemoId('pay'),
        customerId: invData.customerId || '',
        customerName: invData.customerName || invData.vanName || '',
        customerShop: invData.customerShop || invData.vanName || '',
        invoiceId: invData.id,
        amount: payAmt,
        paymentMethod,
        note: note || `চালান #${invData.invoiceNumber} এর বাকি পরিশোধ`,
        collectedBy,
        createdAt: now,
      });

      if (invData.customerId) {
        const cIdx = dbData.customers.findIndex((c) => c.id === invData.customerId);
        if (cIdx >= 0) {
          const cust = dbData.customers[cIdx];
          dbData.customers[cIdx] = {
            ...cust,
            dueBalance: Math.max(0, Math.round(((cust.dueBalance || 0) - payAmt) * 100) / 100),
            totalPaid: Math.round(((cust.totalPaid || 0) + payAmt) * 100) / 100,
            updatedAt: now,
          };
        }
      }

      return updated;
    });
  }

  try {
    return await runTransaction(db, async (transaction) => {
      // 1. ALL READS FIRST
      const invoiceRef = doc(db, INVOICES_COLLECTION, invoiceId);
      const invoiceSnap = await transaction.get(invoiceRef);

      if (!invoiceSnap.exists()) {
        throw new Error('চালান পাওয়া যায়নি');
      }

      const invData = invoiceSnap.data() as Invoice;
      if (isInvoiceDraft(invData)) {
        throw new Error('খসড়া চালানে বাকি পরিশোধ করা যাবে না। আগে চালানটি কনফার্ম করুন।');
      }
      const custRef = invData.customerId ? doc(db, CUSTOMERS_COLLECTION, invData.customerId) : null;
      const custSnap = custRef ? await transaction.get(custRef) : null;

      const curPaid = Number(invData.paidAmount) || 0;
      const netBill = Number(invData.netAfterReturns !== undefined ? invData.netAfterReturns : (invData.netTotal || 0));
      const curDue = invData.dueAmount !== undefined ? Number(invData.dueAmount) : Math.max(0, netBill - curPaid);

      if (curDue <= 0) {
        throw new Error('এই চালানে কোনো বকেয়া বাকি নেই, এটি ইতোমধ্যে সম্পূর্ণ পরিশোধিত');
      }

      const payAmt = Math.min(amount, curDue);
      const newPaid = Math.round((curPaid + payAmt) * 100) / 100;
      const newDue = Math.max(0, Math.round((curDue - payAmt) * 100) / 100);
      const newStatus: 'paid' | 'partial' = newDue <= 0 ? 'paid' : 'partial';
      const now = new Date().toISOString();

      // 2. ALL WRITES AFTER ALL READS
      transaction.update(invoiceRef, {
        paidAmount: newPaid,
        dueAmount: newDue,
        status: newStatus,
      });

      const paymentRef = doc(collection(db, PAYMENTS_COLLECTION));
      const paymentRecord: Payment = {
        id: paymentRef.id,
        customerId: invData.customerId || '',
        customerName: invData.customerName || invData.vanName || '',
        customerShop: invData.customerShop || invData.vanName || '',
        invoiceId: invData.id,
        amount: payAmt,
        paymentMethod,
        note: note || `চালান #${invData.invoiceNumber} এর বাকি পরিশোধ`,
        collectedBy,
        createdAt: now,
      };
      transaction.set(paymentRef, paymentRecord);

      if (custRef && custSnap && custSnap.exists()) {
        const cust = custSnap.data() as Customer;
        const cDue = Math.max(0, Math.round(((cust.dueBalance || 0) - payAmt) * 100) / 100);
        const cPaid = Math.round(((cust.totalPaid || 0) + payAmt) * 100) / 100;
        transaction.update(custRef, {
          dueBalance: cDue,
          totalPaid: cPaid,
          updatedAt: now,
        });
      }

      return {
        ...invData,
        paidAmount: newPaid,
        dueAmount: newDue,
        status: newStatus,
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, INVOICES_COLLECTION);
  }
}

/**
 * Deletes an invoice permanently without modifying warehouse product stock (Admin cleanup).
 */
export async function deleteInvoice(invoiceId: string): Promise<void> {
  if (DEMO_MODE) {
    mutateDemoDb((dbData) => {
      dbData.invoices = dbData.invoices.filter((i) => i.id !== invoiceId);
    });
    return;
  }
  try {
    await deleteDoc(doc(db, INVOICES_COLLECTION, invoiceId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `${INVOICES_COLLECTION}/${invoiceId}`);
  }
}


