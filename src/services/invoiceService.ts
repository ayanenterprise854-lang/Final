import {
  collection,
  doc,
  getDocs,
  getDoc,
  setDoc,
  query,
  orderBy,
  runTransaction,
  limit,
  deleteDoc,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase/config';
import {
  getLocalISODate,
  isInvoiceDraft,
  isInvoiceEditLocked,
  clampStr,
  nonNegRound2,
  isLocalValidationError,
  stripUndefined,
} from '../utils/bengaliUtils';
import { buildPermissionDiag, ALLOWED_KEYS, WriteDiagPayload } from '../utils/firestoreDiag';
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

  let diagPayload: WriteDiagPayload = { op: 'createInvoice', collection: INVOICES_COLLECTION };
  try {
    if (items.length > 100) {
      throw new Error('একটি চালানে সর্বোচ্চ ১০০ টি পণ্য লাইন যোগ করা যাবে।');
    }
    const cleanPaidInput = nonNegRound2(paidAmount);
    const cleanNoteInput = clampStr(note, 300);
    const cleanUserName = clampStr(userName, 128) || 'ম্যানেজার';
    const cleanDeliveryStaffId = clampStr(deliveryStaffId, 128);
    const cleanDeliveryStaffName = clampStr(deliveryStaffName, 100);
    const cleanCommRate = nonNegRound2(ratePerCarton);

    return await runTransaction(db, async (transaction) => {
      const now = new Date().toISOString();
      const todayLocal = getLocalISODate();

      // 1. ALL READS FIRST (Customer + Unique Products across items & inlineReturns)
      let customerId = clampStr(initialCustomerId, 128);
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
      let customerShop = clampStr(customCustomer?.shopName, 120) || 'সাধারণ ক্রেতা';
      let customerPhone = clampStr(customCustomer?.phone, 30) || '০১৭০০০০০০০০';
      let curDue = 0;
      let curBilled = 0;
      let curPaid = 0;
      let isNewCustomer = false;

      if (customCustomer && customCustomer.shopName.trim()) {
        customerShop = clampStr(customCustomer.shopName, 120);
        customerName = clampStr(customCustomer.name, 100) || clampStr(customerShop, 100);
        customerPhone = clampStr(customCustomer.phone, 30) || '০১৭০০০০০০০০';

        if (!customerSnap || !customerSnap.exists()) {
          const newCustRef = doc(collection(db, CUSTOMERS_COLLECTION));
          customerId = newCustRef.id;
          customerRef = newCustRef;
          isNewCustomer = true;
        } else {
          const existingCust = customerSnap.data() as Customer;
          customerName = clampStr(existingCust.name, 100) || clampStr(customerShop, 100);
          customerShop = clampStr(existingCust.shopName, 120) || customerShop;
          customerPhone = clampStr(existingCust.phone, 30);
          curDue = nonNegRound2(existingCust.dueBalance);
          curBilled = nonNegRound2(existingCust.totalBilled);
          curPaid = nonNegRound2(existingCust.totalPaid);
        }
      } else if (customerSnap && customerSnap.exists()) {
        const existingCust = customerSnap.data() as Customer;
        customerName = clampStr(existingCust.name, 100) || 'দোকানদার';
        customerShop = clampStr(existingCust.shopName, 120) || 'সাধারণ দোকান';
        customerPhone = clampStr(existingCust.phone, 30);
        curDue = nonNegRound2(existingCust.dueBalance);
        curBilled = nonNegRound2(existingCust.totalBilled);
        curPaid = nonNegRound2(existingCust.totalPaid);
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

        const unitPrice = nonNegRound2(itemReq.unitPrice);
        const discountVal = nonNegRound2(itemReq.discountValue);
        const qtyVal = nonNegRound2(itemReq.cartonQty);
        const lineGross = nonNegRound2(qtyVal * unitPrice);

        let lineDiscount = 0;
        if (itemReq.discountType === 'percentage') {
          lineDiscount = nonNegRound2(lineGross * (discountVal / 100));
        } else {
          lineDiscount = nonNegRound2(Math.min(lineGross, discountVal));
        }

        const lineNet = nonNegRound2(Math.max(0, lineGross - lineDiscount));

        calculatedGross += lineGross;
        calculatedDiscount += lineDiscount;
        totalCartons += qtyVal;

        stockDeltaByProductId.set(
          itemReq.productId,
          (stockDeltaByProductId.get(itemReq.productId) || 0) - qtyVal
        );

        validatedItems.push({
          productId: clampStr(itemReq.productId, 128),
          productCode: clampStr(product.productCode, 40),
          productName: clampStr(product.name, 100),
          brand: clampStr(product.brand, 80),
          sizeVariant: clampStr(product.sizeVariant, 50),
          cartonQty: qtyVal,
          unitPrice,
          unitCost: nonNegRound2(product.costPrice),
          discountType: itemReq.discountType === 'fixed' ? 'fixed' : 'percentage',
          discountValue: discountVal,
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

      calculatedGross = nonNegRound2(calculatedGross);
      calculatedDiscount = nonNegRound2(calculatedDiscount);

      // 3. Process Inline Returns (calculate credits & damage entries in memory)
      let inlineReturnCredit = 0;
      const validatedInlineReturns = [];
      const pendingDamageWrites: { ref: ReturnType<typeof doc>; data: DamageRecord }[] = [];

      for (const ret of inlineReturns) {
        if (!ret.productId || (ret.cartonQty <= 0 && (!ret.loosePieces || ret.loosePieces <= 0))) {
          continue;
        }
        if (validatedInlineReturns.length >= 100) break;

        const product = productMap.get(ret.productId);
        if (!product) continue;

        const bottlesPerCarton = Math.max(1, Number(product.bottlesPerCarton) || 24);
        const cartonQty = nonNegRound2(ret.cartonQty);
        const loosePieces = nonNegRound2(ret.loosePieces);
        const retUnitPrice = nonNegRound2(ret.unitPrice);
        const lineCredit = nonNegRound2(
          cartonQty * retUnitPrice + loosePieces * (retUnitPrice / bottlesPerCarton)
        );

        inlineReturnCredit += lineCredit;

        validatedInlineReturns.push({
          productId: clampStr(ret.productId, 128),
          productName: clampStr(product.name, 100),
          cartonQty,
          loosePieces,
          unitPrice: retUnitPrice,
          condition: (ret.condition === 'damaged' ? 'damaged' : 'good') as 'good' | 'damaged',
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
          const prodCost = nonNegRound2(product.costPrice);
          const unitPieceCost = nonNegRound2(prodCost / bottlesPerCarton);
          const totalPieces = cartonQty * bottlesPerCarton + loosePieces;
          const damageData: DamageRecord = {
            id: dmgRef.id,
            productId: clampStr(product.id, 128),
            productName: clampStr(product.name, 100),
            shopName: clampStr(customerShop, 120),
            cartonQty,
            piecesCount: totalPieces,
            unitPieceCost,
            unitCost: prodCost,
            lossCost: lineCredit > 0 ? lineCredit : nonNegRound2(totalPieces * unitPieceCost),
            reason: clampStr(`চালান চালুর সময় ${customerShop} হতে ড্যামেজ ফেরত`, 300),
            damageDate: todayLocal,
            source: 'customer_return',
            recordedBy: cleanUserName,
            createdAt: now,
          };
          pendingDamageWrites.push({ ref: dmgRef, data: damageData });
        }
      }

      inlineReturnCredit = nonNegRound2(inlineReturnCredit);
      const netTotal = nonNegRound2(calculatedGross - calculatedDiscount - inlineReturnCredit);
      const dueAmount = nonNegRound2(netTotal - cleanPaidInput);

      let status: 'paid' | 'partial' | 'unpaid' = 'unpaid';
      if (cleanPaidInput >= netTotal && netTotal >= 0) {
        status = 'paid';
      } else if (cleanPaidInput > 0) {
        status = 'partial';
      }

      const commissionAmount = nonNegRound2(totalCartons * cleanCommRate);

      const invoiceRef = doc(collection(db, INVOICES_COLLECTION));
      const invoiceNumber = generateInvoiceNumber();

      const invoiceData: Invoice = stripUndefined({
        id: invoiceRef.id,
        invoiceNumber,
        deliveryDate: todayLocal,
        customerId: clampStr(customerId, 128),
        customerName: clampStr(customerName, 100),
        customerShop: clampStr(customerShop, 120),
        customerPhone: clampStr(customerPhone, 30),
        isCustomCustomer: !!customCustomer,
        items: validatedItems,
        inlineReturns: validatedInlineReturns,
        inlineReturnCredit,
        grossTotal: calculatedGross,
        totalDiscount: calculatedDiscount,
        netTotal,
        paidAmount: cleanPaidInput,
        dueAmount,
        deliveryStaffId: cleanDeliveryStaffId,
        deliveryStaffName: cleanDeliveryStaffName,
        commissionAmount,
        status,
        returnCount: 0,
        returnTotalCredit: 0,
        netAfterReturns: netTotal,
        note: cleanNoteInput,
        createdAt: now,
        createdBy: cleanUserName,
      });

      // 4. ALL WRITES AFTER ALL READS
      if (customerRef) {
        const newDue = nonNegRound2(curDue + dueAmount);
        const newBilled = nonNegRound2(curBilled + netTotal);
        const newPaidTotal = nonNegRound2(curPaid + cleanPaidInput);

        if (isNewCustomer) {
          const newCustData: Customer = {
            id: customerId,
            name: clampStr(customerName, 100),
            shopName: clampStr(customerShop, 120),
            phone: clampStr(customerPhone, 30),
            address: clampStr(customCustomer?.address, 200) || 'ঢাকা',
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

      if (cleanPaidInput > 0) {
        const paymentRef = doc(collection(db, PAYMENTS_COLLECTION));
        const paymentData: Payment = {
          id: paymentRef.id,
          customerId: clampStr(customerId, 128),
          customerName: clampStr(customerName, 100),
          customerShop: clampStr(customerShop, 120),
          invoiceId: invoiceRef.id,
          amount: cleanPaidInput,
          paymentMethod: 'cash',
          note: clampStr(`চালান #${invoiceNumber} তৈরির সময় নগদ আদায়`, 300),
          collectedBy: cleanUserName,
          createdAt: now,
        };
        transaction.set(paymentRef, paymentData);
      }

      if (cleanDeliveryStaffId && commissionAmount > 0) {
        const commRef = doc(collection(db, COMMISSIONS_COLLECTION));
        const commData: StaffCommission = {
          id: commRef.id,
          staffId: cleanDeliveryStaffId,
          staffName: cleanDeliveryStaffName || 'ডেলিভারি স্টাফ',
          invoiceId: invoiceRef.id,
          invoiceNumber,
          cartonCount: totalCartons,
          ratePerCarton: cleanCommRate,
          totalCommission: commissionAmount,
          status: 'earned',
          createdAt: now,
        };
        transaction.set(commRef, commData);
      }

      diagPayload = {
        op: 'createInvoice',
        collection: INVOICES_COLLECTION,
        ids: {
          products: Array.from(stockDeltaByProductId.keys()),
          customers: customerRef ? [customerId] : [],
          invoices: [invoiceRef.id],
        },
        docs: [{ label: 'invoice', data: invoiceData as unknown as Record<string, unknown>, allowedKeys: ALLOWED_KEYS.invoice }],
      };

      return invoiceData;
    });
  } catch (err) {
    if (isLocalValidationError(err)) throw err;
    const diag = await buildPermissionDiag(err, diagPayload);
    handleFirestoreError(err, OperationType.WRITE, INVOICES_COLLECTION, diag);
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
            productId: clampStr(origItem.productId, 128),
            productName: clampStr(origItem.productName, 100),
            shopName: clampStr(invoice.customerShop || invoice.customerName, 120),
            cartonQty: nonNegRound2(retReq.cartonQty),
            piecesCount: nonNegRound2(totalPieces),
            unitPieceCost: nonNegRound2(unitPieceCost),
            unitCost: nonNegRound2(pCost),
            lossCost: nonNegRound2(retReq.cartonQty * pCost),
            reason: clampStr(`চালান #${invoice.invoiceNumber} হতে নষ্ট / ড্যামেজ ফেরত`, 300),
            damageDate: todayLocal,
            source: 'customer_return',
            recordedBy: clampStr(userName, 128) || 'ম্যানেজার',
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
      const returnRecord: InvoiceReturn = stripUndefined({
        id: returnRef.id,
        returnNumber,
        invoiceId: clampStr(invoice.id, 128),
        invoiceNumber: clampStr(invoice.invoiceNumber, 50),
        customerId: clampStr(invoice.customerId, 128),
        customerName: clampStr(invoice.customerName, 100),
        returnDate: todayLocal,
        items: validatedReturnItems,
        totalCredit: totalReturnCredit,
        refundMethod: refundMethod === 'cash_refund' ? 'cash_refund' : 'adjust_due',
        note: clampStr(note, 300),
        createdBy: clampStr(userName, 128) || 'ম্যানেজার',
        createdAt: now,
      });

      transaction.set(returnRef, returnRecord);

      return returnRecord;
    });
  } catch (err) {
    if (isLocalValidationError(err)) throw err;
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

  const cleanVanName = clampStr(vanName, 100) || 'ডেলিভারি ভ্যান';
  const cleanShopLabel = clampStr(`দৈনিক ডেলিভারি চালান (${clampStr(cleanVanName, 85)})`, 120);
  const cleanPayShopLabel = clampStr(`দৈনিক ডেলিভারি (${clampStr(cleanVanName, 90)})`, 120);
  const cleanUserName = clampStr(userName, 128) || 'ম্যানেজার';
  const cleanNote = clampStr(note, 300);
  const cleanDeliveryDate = clampStr(deliveryDate, 30) || getLocalISODate();
  const cleanDepRec = nonNegRound2(rgbDepositReceived);
  const cleanDepRef = nonNegRound2(rgbDepositRefunded);
  const cleanDepNote = clampStr(rgbDepositNote, 200);

  if (!items || items.length === 0) {
    throw new Error('চালানে অন্তত একটি সফট ড্রিংক আইটেম যোগ করুন');
  }
  if (items.length > 100) {
    throw new Error('একটি চালানে সর্বোচ্চ ১০০ টি পণ্য লাইন যোগ করা যাবে।');
  }

  const sanitizedDraftDamages: DeliverySheetDamageInput[] = damages
    .filter((d) => {
      const lc = nonNegRound2(d.lossCost);
      const pc = nonNegRound2(d.piecesCount);
      return lc > 0 || pc > 0;
    })
    .slice(0, 100)
    .map((d) => ({
      productId: clampStr(d.productId, 128),
      productName: clampStr(d.productName, 100) || 'ড্রিংক আইটেম',
      shopName: clampStr(d.shopName, 120) || cleanVanName,
      piecesCount: nonNegRound2(d.piecesCount),
      cartonQty: nonNegRound2(d.cartonQty),
      unitPieceCost: nonNegRound2(d.unitPieceCost),
      lossCost: nonNegRound2(d.lossCost),
      reason: clampStr(d.reason, 300),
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

  let diagPayload: WriteDiagPayload = {
    op: asDraft ? 'createDailyDeliverySheet(draft)' : 'createDailyDeliverySheet(confirm)',
    collection: INVOICES_COLLECTION,
  };
  try {
    if (asDraft) {
      const now = new Date().toISOString();
      const uniqueProductIds = Array.from(new Set(items.map((it) => it.productId).filter(Boolean)));
      const productSnaps = await Promise.all(
        uniqueProductIds.map((pid) => getDoc(doc(db, PRODUCTS_COLLECTION, pid)))
      );
      const productMap = new Map<string, Product>();
      uniqueProductIds.forEach((pid, idx) => {
        if (productSnaps[idx].exists()) {
          productMap.set(pid, productSnaps[idx].data() as Product);
        }
      });

      const validatedItems: InvoiceItem[] = [];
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
        const unitPrice = nonNegRound2(itemReq.unitPrice) || nonNegRound2(product.salePrice);
        const discountValue = nonNegRound2(itemReq.discountValue);
        const lineGross = nonNegRound2(saleQty * unitPrice);
        const lineDiscount = nonNegRound2(lineGross * (discountValue / 100));
        const lineNet = nonNegRound2(Math.max(0, lineGross - lineDiscount));
        calculatedGross += lineGross;
        calculatedCommission += lineDiscount;
        validatedItems.push({
          productId: clampStr(itemReq.productId, 128),
          productCode: clampStr(product.productCode, 40),
          productName: clampStr(product.name, 100),
          brand: clampStr(product.brand, 80),
          sizeVariant: clampStr(product.sizeVariant, 50),
          deliveryQty,
          returnQty,
          cartonQty: saleQty,
          unitPrice,
          unitCost: nonNegRound2(product.costPrice),
          discountType: 'percentage',
          discountValue,
          lineGross,
          lineDiscount,
          lineNet,
          returnedQty: returnQty,
        });
      }

      calculatedGross = Math.round(calculatedGross * 100) / 100;
      calculatedCommission = Math.round(calculatedCommission * 100) / 100;
      const subTotal = Math.max(0, Math.round((calculatedGross - calculatedCommission) * 100) / 100);
      const draftDamageTotal = nonNegRound2(
        sanitizedDraftDamages.reduce((s, d) => s + (d.lossCost || 0), 0)
      );
      const netPayable = nonNegRound2(subTotal - draftDamageTotal + cleanDepRec - cleanDepRef);
      const paid = nonNegRound2(paidAmount);
      const dueAmount = nonNegRound2(netPayable - paid);
      const invoiceRef = doc(collection(db, INVOICES_COLLECTION));
      const invoiceNumber = clampStr(
        `DEL-${cleanDeliveryDate.replace(/-/g, '')}-${Math.floor(100 + Math.random() * 900)}`,
        50
      );
      const draftInvoice: Invoice = stripUndefined({
        id: invoiceRef.id,
        invoiceNumber,
        deliveryDate: cleanDeliveryDate,
        vanName: cleanVanName,
        isDailyDispatch: true,
        isDraft: true,
        confirmedAt: '',
        draftDamages: sanitizedDraftDamages,
        customerId: '',
        customerName: cleanVanName,
        customerShop: cleanShopLabel,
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
        deliveryStaffName: cleanVanName,
        commissionAmount: calculatedCommission,
        status: 'draft',
        returnCount: validatedItems.reduce((sum, it) => sum + (it.returnQty || 0), 0),
        returnTotalCredit: 0,
        netAfterReturns: netPayable,
        note: cleanNote || clampStr(`খসড়া ডেলিভারি চালান [তারিখ: ${cleanDeliveryDate}]`, 300),
        createdAt: now,
        createdBy: cleanUserName,
        updatedAt: now,
      });
      diagPayload = {
        op: 'createDailyDeliverySheet(draft/setDoc)',
        collection: INVOICES_COLLECTION,
        ids: { products: uniqueProductIds, invoices: [invoiceRef.id] },
        docs: [{ label: 'invoice', data: draftInvoice as unknown as Record<string, unknown>, allowedKeys: ALLOWED_KEYS.invoice }],
      };
      await setDoc(invoiceRef, draftInvoice);
      return draftInvoice;
    }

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

        const unitPrice = nonNegRound2(itemReq.unitPrice) || nonNegRound2(product.salePrice);
        const discountValue = nonNegRound2(itemReq.discountValue);

        const lineGross = nonNegRound2(saleQty * unitPrice);
        const lineDiscount = nonNegRound2(lineGross * (discountValue / 100));
        const lineNet = nonNegRound2(Math.max(0, lineGross - lineDiscount));

        calculatedGross += lineGross;
        calculatedCommission += lineDiscount;

        stockDeductionByProductId.set(
          itemReq.productId,
          (stockDeductionByProductId.get(itemReq.productId) || 0) + saleQty
        );

        validatedItems.push({
          productId: clampStr(itemReq.productId, 128),
          productCode: clampStr(product.productCode, 40),
          productName: clampStr(product.name, 100),
          brand: clampStr(product.brand, 80),
          sizeVariant: clampStr(product.sizeVariant, 50),
          deliveryQty,
          returnQty,
          cartonQty: saleQty,
          unitPrice,
          unitCost: nonNegRound2(product.costPrice),
          discountType: 'percentage',
          discountValue,
          lineGross,
          lineDiscount,
          lineNet,
          returnedQty: returnQty,
        });
      }

      // Enforce non-zero and sufficient stock for every confirmed delivered product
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

      calculatedGross = Math.round(calculatedGross * 100) / 100;
      calculatedCommission = Math.round(calculatedCommission * 100) / 100;
      const subTotal = Math.max(0, Math.round((calculatedGross - calculatedCommission) * 100) / 100);

      const invoiceRef = doc(collection(db, INVOICES_COLLECTION));
      const invoiceNumber = clampStr(
        `DEL-${cleanDeliveryDate.replace(/-/g, '')}-${Math.floor(100 + Math.random() * 900)}`,
        50
      );

      let totalDamageDeduction = 0;
      const pendingDamageWrites: { ref: ReturnType<typeof doc>; data: DamageRecord }[] = [];
      for (const dmg of sanitizedDraftDamages) {
        const lossCost = Math.round((parseFloat(String(dmg.lossCost)) || 0) * 100) / 100;
        if (lossCost <= 0 && (!dmg.piecesCount || dmg.piecesCount <= 0)) continue;

        totalDamageDeduction += lossCost;
        const dmgRef = doc(collection(db, DAMAGES_COLLECTION));
        const dmgData: DamageRecord = {
          id: dmgRef.id,
          productId: clampStr(dmg.productId, 128),
          productName: clampStr(dmg.productName, 100) || 'ড্রিংক আইটেম',
          shopName: clampStr(dmg.shopName, 120) || cleanVanName,
          cartonQty: nonNegRound2(dmg.cartonQty),
          piecesCount: nonNegRound2(dmg.piecesCount),
          unitPieceCost: nonNegRound2(dmg.unitPieceCost),
          unitCost: nonNegRound2((dmg.unitPieceCost || 0) * 24),
          lossCost,
          reason: clampStr(dmg.reason, 300) || clampStr(`ডেলিভারি চালান #${invoiceNumber} হতে ড্যামেজ ফেরত`, 300),
          damageDate: cleanDeliveryDate,
          source: 'customer_return',
          invoiceId: invoiceRef.id,
          invoiceNumber,
          recordedBy: cleanUserName,
          createdAt: now,
        };
        pendingDamageWrites.push({ ref: dmgRef, data: dmgData });
      }

      let totalExpenseDeduction = 0;
      const pendingExpenseWrites: { ref: ReturnType<typeof doc>; data: Expense }[] = [];
      for (const exp of expenses) {
        const expAmount = nonNegRound2(exp.amount);
        if (expAmount <= 0) continue;

        totalExpenseDeduction += expAmount;
        const expRef = doc(collection(db, EXPENSES_COLLECTION));
        const expData: Expense = {
          id: expRef.id,
          category: exp.category,
          categoryBangla: clampStr(exp.categoryBangla, 80) || 'পরিচালন খরচ',
          amount: expAmount,
          description: clampStr(exp.description, 300) || clampStr(`চালান #${invoiceNumber} ভ্যান পরিচালন খরচ`, 300),
          expenseDate: cleanDeliveryDate,
          invoiceId: invoiceRef.id,
          invoiceNumber,
          recordedBy: cleanUserName,
          createdAt: now,
        };
        pendingExpenseWrites.push({ ref: expRef, data: expData });
      }

      let totalCustomerDues = 0;
      const pendingNewCustomers: { ref: ReturnType<typeof doc>; data: Customer }[] = [];
      const customerDueIncrement = new Map<string, number>();
      const pendingDueRecords: { ref: ReturnType<typeof doc>; data: CustomerDueRecord }[] = [];

      for (const due of customerDues) {
        const dAmount = nonNegRound2(due.amount);
        if (dAmount <= 0 || !due.shopName?.trim()) continue;

        totalCustomerDues += dAmount;
        let custId = clampStr(due.customerId, 128);
        const existingCust = custId ? customerMap.get(custId) : undefined;
        const resolvedDueShop = clampStr(due.shopName, 120);
        const resolvedDueName = clampStr(due.name, 100) || clampStr(resolvedDueShop, 100);

        if (!existingCust) {
          const newCustRef = doc(collection(db, CUSTOMERS_COLLECTION));
          custId = newCustRef.id;
          const newCustData: Customer = {
            id: newCustRef.id,
            name: resolvedDueName,
            shopName: resolvedDueShop,
            phone: clampStr(due.phone, 30) || '০১৭০০০০০০০০',
            address: 'বাজার/দোকান',
            dueBalance: dAmount,
            totalBilled: dAmount,
            totalPaid: 0,
            createdAt: now,
            updatedAt: now,
          };
          pendingNewCustomers.push({ ref: newCustRef, data: newCustData });
        } else {
          customerDueIncrement.set(custId, (customerDueIncrement.get(custId) || 0) + dAmount);
        }

        const dueRef = doc(collection(db, CUSTOMER_DUES_COLLECTION));
        const dueRecord: CustomerDueRecord = {
          id: dueRef.id,
          customerId: custId || dueRef.id,
          customerName: resolvedDueName,
          customerShop: resolvedDueShop,
          invoiceId: invoiceRef.id,
          invoiceNumber,
          amount: dAmount,
          dueDate: cleanDeliveryDate,
          note: clampStr(due.note, 300) || clampStr(`চালান #${invoiceNumber} বাকী`, 300),
          recordedBy: cleanUserName,
          createdAt: now,
        };
        pendingDueRecords.push({ ref: dueRef, data: dueRecord });
      }

      totalDamageDeduction = nonNegRound2(totalDamageDeduction);
      totalExpenseDeduction = nonNegRound2(totalExpenseDeduction);
      totalCustomerDues = nonNegRound2(totalCustomerDues);

      const netPayable = nonNegRound2(
        subTotal - totalDamageDeduction - totalExpenseDeduction + cleanDepRec - cleanDepRef
      );
      const paid = nonNegRound2(paidAmount);
      const dueAmount = nonNegRound2(netPayable - paid);

      let status: 'paid' | 'partial' | 'unpaid' = 'unpaid';
      if (paid >= netPayable && netPayable > 0) {
        status = 'paid';
      } else if (paid > 0) {
        status = 'partial';
      }

      const invoiceData: Invoice = stripUndefined({
        id: invoiceRef.id,
        invoiceNumber,
        deliveryDate: cleanDeliveryDate,
        vanName: cleanVanName,
        isDailyDispatch: true,
        isDraft: false,
        confirmedAt: now,
        draftDamages: [],
        customerId: '',
        customerName: cleanVanName,
        customerShop: cleanShopLabel,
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
        deliveryStaffName: cleanVanName,
        commissionAmount: calculatedCommission,
        status,
        returnCount: validatedItems.reduce((sum, it) => sum + (it.returnQty || 0), 0),
        returnTotalCredit: 0,
        netAfterReturns: netPayable,
        note: cleanNote || clampStr(`দৈনিক ডেলিভারি বের হওয়ার খাতা চালান [তারিখ: ${cleanDeliveryDate}]`, 300),
        createdAt: now,
        createdBy: cleanUserName,
        updatedAt: now,
      });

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
          dueBalance: nonNegRound2((existingCust.dueBalance || 0) + incAmt),
          totalBilled: nonNegRound2((existingCust.totalBilled || 0) + incAmt),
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
          customerName: cleanVanName,
          customerShop: cleanPayShopLabel,
          invoiceId: invoiceRef.id,
          amount: paid,
          paymentMethod: 'cash',
          note: clampStr(`ডেলিভারি চালান #${invoiceNumber} জমা ক্যাশ আদায়`, 300),
          collectedBy: cleanUserName,
          createdAt: now,
        };
        transaction.set(paymentRef, paymentData);
      }

      diagPayload = {
        op: 'createDailyDeliverySheet(confirm)',
        collection: INVOICES_COLLECTION,
        ids: {
          products: Array.from(stockDeductionByProductId.keys()),
          invoices: [invoiceRef.id],
          customers: Array.from(customerDueIncrement.keys()),
          damages: pendingDamageWrites.map((w) => w.ref.id),
        },
        docs: [
          { label: 'invoice', data: invoiceData as unknown as Record<string, unknown>, allowedKeys: ALLOWED_KEYS.invoice },
          ...Array.from(stockDeductionByProductId.entries())
            .filter(([, q]) => q !== 0)
            .map(([pid]) => ({
              label: `product(${pid})`,
              data: (productMap.get(pid) || {}) as unknown as Record<string, unknown>,
              allowedKeys: ALLOWED_KEYS.product,
            })),
          ...pendingDamageWrites.map((w, idx) => ({
            label: `damage(${idx})`,
            data: w.data as unknown as Record<string, unknown>,
            allowedKeys: ALLOWED_KEYS.damage,
          })),
        ],
        notes: [
          `writes: prod=${Array.from(stockDeductionByProductId.values()).filter((v) => v !== 0).length}, dmg=${pendingDamageWrites.length}, exp=${pendingExpenseWrites.length}, newCust=${pendingNewCustomers.length}, updCust=${customerDueIncrement.size}, due=${pendingDueRecords.length}, pay=${paid > 0 ? 1 : 0}`,
        ],
      };

      return invoiceData;
    });
  } catch (err) {
    if (isLocalValidationError(err)) throw err;
    const diag = await buildPermissionDiag(err, diagPayload);
    handleFirestoreError(err, OperationType.WRITE, INVOICES_COLLECTION, diag);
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
        const lc = nonNegRound2(d.lossCost);
        const pc = nonNegRound2(d.piecesCount);
        return lc > 0 || pc > 0;
      })
      .slice(0, 100)
      .map((d) => ({
        productId: clampStr(d.productId, 128),
        productName: clampStr(d.productName, 100) || 'ড্রিংক আইটেম',
        shopName: clampStr(d.shopName, 120) || clampStr(fallbackShop, 120),
        piecesCount: nonNegRound2(d.piecesCount),
        cartonQty: nonNegRound2(d.cartonQty),
        unitPieceCost: nonNegRound2(d.unitPieceCost),
        lossCost: nonNegRound2(d.lossCost),
        reason: clampStr(d.reason, 300),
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

  let diagPayload: WriteDiagPayload = {
    op: confirmDraft ? 'updateDailyDeliverySheet(confirmDraft)' : 'updateDailyDeliverySheet',
    collection: INVOICES_COLLECTION,
    ids: { invoices: [invoiceId] },
  };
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
      const effectiveDate = clampStr(deliveryDate || existingInvoice.deliveryDate || existingInvoice.createdAt.slice(0, 10), 30);
      const effectiveVan = clampStr(vanName || existingInvoice.vanName || 'ভ্যান ডেলিভারি', 100);
      const cleanUserName = clampStr(userName, 128) || 'ম্যানেজার';
      const cleanNote = note !== undefined ? clampStr(note, 300) : clampStr(existingInvoice.note, 300);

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

        const unitPrice = nonNegRound2(itemReq.unitPrice) || nonNegRound2(product.salePrice);
        const discountValue = nonNegRound2(itemReq.discountValue);

        const lineGross = nonNegRound2(newSaleQty * unitPrice);
        const lineDiscount = nonNegRound2(lineGross * (discountValue / 100));
        const lineNet = nonNegRound2(Math.max(0, lineGross - lineDiscount));

        calculatedGross += lineGross;
        calculatedCommission += lineDiscount;

        updatedItems.push({
          productId: clampStr(itemReq.productId, 128),
          productCode: clampStr(product.productCode, 40),
          productName: clampStr(product.name, 100),
          brand: clampStr(product.brand, 80),
          sizeVariant: clampStr(product.sizeVariant, 50),
          deliveryQty,
          returnQty,
          cartonQty: newSaleQty,
          unitPrice,
          unitCost: nonNegRound2(product.costPrice),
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
      if (updatedItems.length > 100) {
        throw new Error('একটি চালানে সর্বোচ্চ ১০০ টি পণ্য লাইন যোগ করা যাবে।');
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
        const draftDamageTotal = nonNegRound2(
          effectiveDamages.reduce((s, d) => s + (d.lossCost || 0), 0)
        );
        const netPayable = nonNegRound2(subTotal - draftDamageTotal + effDepRec - effDepRef);
        const paid = nonNegRound2(paidAmount);
        const dueAmount = nonNegRound2(netPayable - paid);

        const updatedDraftData: Partial<Invoice> = stripUndefined({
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
          note: cleanNote,
          updatedAt: now,
        });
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
          productId: clampStr(dmg.productId, 128),
          productName: clampStr(dmg.productName, 100) || 'ড্রিংক আইটেম',
          shopName: clampStr(dmg.shopName, 120) || effectiveVan,
          cartonQty: nonNegRound2(dmg.cartonQty),
          piecesCount: nonNegRound2(dmg.piecesCount),
          unitPieceCost: nonNegRound2(dmg.unitPieceCost),
          unitCost: nonNegRound2((dmg.unitPieceCost || 0) * 24),
          lossCost,
          reason: clampStr(dmg.reason, 300) || clampStr(`ডেলিভারি চালান #${existingInvoice.invoiceNumber} হতে ড্যামেজ ফেরত`, 300),
          damageDate: effectiveDate,
          source: 'customer_return',
          invoiceId: existingInvoice.id,
          invoiceNumber: clampStr(existingInvoice.invoiceNumber, 50),
          recordedBy: cleanUserName,
          createdAt: now,
        };
        pendingDamageWrites.push({ ref: dmgRef, data: dmgData });
      }

      const baseDamageDed = wasDraft ? 0 : nonNegRound2(existingInvoice.damageDeduction);
      const dmgDed = nonNegRound2(baseDamageDed + addedDamageDeduction);
      const expDed = nonNegRound2(existingInvoice.expenseDeduction);
      const netPayable = nonNegRound2(subTotal - dmgDed - expDed + effDepRec - effDepRef);
      const paid = nonNegRound2(paidAmount);
      const dueAmount = nonNegRound2(netPayable - paid);

      let status: 'paid' | 'partial' | 'unpaid' = 'unpaid';
      if (paid >= netPayable && netPayable > 0) {
        status = 'paid';
      } else if (paid > 0) {
        status = 'partial';
      }

      const updatedInvoiceData: Partial<Invoice> = stripUndefined({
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
        confirmedAt: clampStr(wasDraft ? now : (existingInvoice.confirmedAt || existingInvoice.createdAt), 64),
        draftDamages: [],
        returnCount: updatedItems.reduce((sum, it) => sum + (it.returnQty || 0), 0),
        netAfterReturns: netPayable,
        note: cleanNote,
        updatedAt: now,
      });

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
          customerShop: clampStr(`দৈনিক ডেলিভারি (${clampStr(effectiveVan, 90)})`, 120),
          invoiceId: existingInvoice.id,
          amount: paid,
          paymentMethod: 'cash',
          note: clampStr(`ডেলিভারি চালান #${existingInvoice.invoiceNumber} কনফার্ম ও নগদ আদায়`, 300),
          collectedBy: cleanUserName,
          createdAt: now,
        };
        transaction.set(paymentRef, paymentData);
      }

      transaction.update(invoiceRef, updatedInvoiceData);

      diagPayload = {
        op: confirmDraft ? 'updateDailyDeliverySheet(confirmDraft)' : 'updateDailyDeliverySheet(edit)',
        collection: INVOICES_COLLECTION,
        ids: { invoices: [invoiceId], products: uniqueProductIds },
        docs: [
          { label: 'existingInvoice', data: existingInvoice as unknown as Record<string, unknown>, allowedKeys: ALLOWED_KEYS.invoice },
          ...uniqueProductIds.map((pid) => ({
            label: `product(${pid})`,
            data: (productMap.get(pid) || {}) as unknown as Record<string, unknown>,
            allowedKeys: ALLOWED_KEYS.product,
          })),
        ],
        notes: [`wasDraft=${wasDraft}, dmg=${pendingDamageWrites.length}, pay=${wasDraft && paid > 0 ? 1 : 0}`],
      };

      return {
        ...existingInvoice,
        ...updatedInvoiceData,
      } as Invoice;
    });
  } catch (err) {
    if (isLocalValidationError(err)) throw err;
    const diag = await buildPermissionDiag(err, diagPayload);
    handleFirestoreError(err, OperationType.WRITE, INVOICES_COLLECTION, diag);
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

      const cleanAmount = Math.round((Number(amount) || 0) * 100) / 100;
      if (!Number.isFinite(cleanAmount) || cleanAmount <= 0) {
        throw new Error('সঠিক পরিশোধের পরিমাণ লিখুন (০ এর বেশি হতে হবে)।');
      }
      const payAmt = Math.min(cleanAmount, curDue);
      const newPaid = Math.max(0, Math.round((curPaid + payAmt) * 100) / 100);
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
        customerId: (invData.customerId || '').trim().slice(0, 128),
        customerName: (invData.customerName || invData.vanName || '').trim().slice(0, 100),
        customerShop: (invData.customerShop || invData.vanName || '').trim().slice(0, 120),
        invoiceId: invData.id,
        amount: payAmt,
        paymentMethod,
        note: (note || `চালান #${invData.invoiceNumber} এর বাকি পরিশোধ`).trim().slice(0, 300),
        collectedBy: (collectedBy || 'ম্যানেজার').trim().slice(0, 128),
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
    const cleanAmount = Math.round((Number(amount) || 0) * 100) / 100;
    if (!Number.isFinite(cleanAmount) || cleanAmount <= 0) {
      throw new Error('সঠিক পরিশোধের পরিমাণ লিখুন (০ এর বেশি হতে হবে)।');
    }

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

      const curPaid = Math.max(0, Number(invData.paidAmount) || 0);
      const netBill = Number(invData.netAfterReturns !== undefined ? invData.netAfterReturns : (invData.netTotal || 0));
      const curDue = invData.dueAmount !== undefined ? Math.max(0, Number(invData.dueAmount) || 0) : Math.max(0, netBill - curPaid);

      if (curDue <= 0) {
        throw new Error('এই চালানে কোনো বকেয়া বাকি নেই, এটি ইতোমধ্যে সম্পূর্ণ পরিশোধিত');
      }

      const payAmt = Math.min(cleanAmount, curDue);
      const newPaid = Math.max(0, Math.round((curPaid + payAmt) * 100) / 100);
      const newDue = Math.max(0, Math.round((curDue - payAmt) * 100) / 100);
      const newStatus: 'paid' | 'partial' = newDue <= 0 ? 'paid' : 'partial';
      const now = new Date().toISOString();

      // 2. ALL WRITES AFTER ALL READS
      transaction.update(invoiceRef, {
        paidAmount: newPaid,
        dueAmount: newDue,
        status: newStatus,
        updatedAt: now,
      });

      const paymentRef = doc(collection(db, PAYMENTS_COLLECTION));
      const paymentRecord: Payment = {
        id: paymentRef.id,
        customerId: (invData.customerId || '').trim().slice(0, 128),
        customerName: (invData.customerName || invData.vanName || '').trim().slice(0, 100),
        customerShop: (invData.customerShop || invData.vanName || '').trim().slice(0, 120),
        invoiceId: invData.id,
        amount: payAmt,
        paymentMethod,
        note: (note || `চালান #${invData.invoiceNumber} এর বাকি পরিশোধ`).trim().slice(0, 300),
        collectedBy: (collectedBy || 'ম্যানেজার').trim().slice(0, 128),
        createdAt: now,
      };
      transaction.set(paymentRef, paymentRecord);

      if (custRef && custSnap && custSnap.exists()) {
        const cust = custSnap.data() as Customer;
        const cDue = Math.max(0, Math.round(((Number(cust.dueBalance) || 0) - payAmt) * 100) / 100);
        const cPaid = Math.max(0, Math.round(((Number(cust.totalPaid) || 0) + payAmt) * 100) / 100);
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
    if (isLocalValidationError(err)) {
      throw err;
    }
    const diag = await buildPermissionDiag(err, {
      op: 'settleInvoiceDue',
      collection: INVOICES_COLLECTION,
      ids: { invoices: [invoiceId] },
    });
    handleFirestoreError(err, OperationType.WRITE, INVOICES_COLLECTION, diag);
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


