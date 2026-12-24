import {
  collection,
  doc,
  getDocs,
  setDoc,
  deleteDoc,
  query,
  orderBy,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase/config';
import { RGBRecord, RGBShopSummary, Customer } from '../types';
import {
  DEMO_MODE,
  readDemoCollection,
  mutateDemoDb,
  generateDemoId,
} from '../demo/demoStore';
import { clampStr, nonNegRound2, isLocalValidationError, stripUndefined } from '../utils/bengaliUtils';

const RGB_COLLECTION = 'rgb_records';

export const COMMON_RGB_BOTTLE_TYPES = [
  '২৫০ মি.লি. কাচের বোতল (২৪ পিস কেস)',
  '২০০ মি.লি. কাচের বোতল (২৪ পিস কেস)',
  '১ লিটার রিটার্নেবল গ্লাস বোতল (১২ পিস কেস)',
  'অন্যান্য সাইজের কাচের বোতল',
];

/**
 * Record an RGB (Returnable Glass Bottle) Transaction
 * action: 'give' = দোকানে কাচের বোতল সরবরাহ, 'return' = দোকান থেকে খালি বোতল ফেরত
 */
export async function recordRGBTransaction(data: {
  customerId?: string;
  customerShop: string;
  customerName?: string;
  customerPhone?: string;
  isCustomCustomer?: boolean;
  action: 'give' | 'return';
  bottleType: string;
  cases: number;
  looseBottles?: number;
  depositAmount?: number;
  depositRefund?: number;
  date: string;
  invoiceId?: string;
  invoiceNumber?: string;
  note?: string;
  recordedBy: string;
}): Promise<RGBRecord> {
  if (DEMO_MODE) {
    return mutateDemoDb((dbData) => {
      const record: RGBRecord = {
        id: generateDemoId('rgb'),
        customerId: data.customerId || '',
        customerShop: data.customerShop || '',
        customerName: data.customerName || data.customerShop || '',
        customerPhone: data.customerPhone || '',
        isCustomCustomer: !!data.isCustomCustomer,
        action: data.action,
        bottleType: data.bottleType || COMMON_RGB_BOTTLE_TYPES[0],
        cases: Number(data.cases) || 0,
        looseBottles: Number(data.looseBottles) || 0,
        depositAmount: Math.round((Number(data.depositAmount) || 0) * 100) / 100,
        depositRefund: Math.round((Number(data.depositRefund) || 0) * 100) / 100,
        date: data.date,
        invoiceId: data.invoiceId || '',
        invoiceNumber: data.invoiceNumber || '',
        note: data.note || '',
        recordedBy: data.recordedBy || 'ডেমো ইউজার',
        createdAt: new Date().toISOString(),
      };
      dbData.rgb_records.unshift(record);
      return record;
    });
  }
  try {
    const cleanCases = nonNegRound2(data.cases);
    if (cleanCases <= 0) {
      throw new Error('সঠিক কেস সংখ্যা লিখুন (০ এর বেশি হতে হবে)।');
    }
    const cleanAction: 'give' | 'return' = data.action === 'return' ? 'return' : 'give';
    const docRef = doc(collection(db, RGB_COLLECTION));
    const now = new Date().toISOString();
    const resolvedShop = clampStr(data.customerShop, 120) || 'সাধারণ দোকান';
    const record: RGBRecord = stripUndefined({
      id: docRef.id,
      customerId: clampStr(data.customerId, 128),
      customerShop: resolvedShop,
      customerName: clampStr(data.customerName || resolvedShop, 100),
      customerPhone: clampStr(data.customerPhone, 30),
      isCustomCustomer: !!data.isCustomCustomer,
      action: cleanAction,
      bottleType: clampStr(data.bottleType, 120) || COMMON_RGB_BOTTLE_TYPES[0],
      cases: cleanCases,
      looseBottles: nonNegRound2(data.looseBottles),
      depositAmount: nonNegRound2(data.depositAmount),
      depositRefund: nonNegRound2(data.depositRefund),
      date: clampStr(data.date, 30) || now.slice(0, 10),
      invoiceId: clampStr(data.invoiceId, 128),
      invoiceNumber: clampStr(data.invoiceNumber, 50),
      note: clampStr(data.note, 300),
      recordedBy: clampStr(data.recordedBy, 128) || 'স্টাফ',
      createdAt: now,
    });
    await setDoc(docRef, record);
    return record;
  } catch (err) {
    if (isLocalValidationError(err)) throw err;
    handleFirestoreError(err, OperationType.CREATE, RGB_COLLECTION);
  }
}

export async function getRGBRecords(): Promise<RGBRecord[]> {
  if (DEMO_MODE) {
    return readDemoCollection('rgb_records').sort((a, b) =>
      (b.date || '').localeCompare(a.date || '')
    );
  }
  try {
    const q = query(collection(db, RGB_COLLECTION), orderBy('date', 'desc'));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...d.data() })) as RGBRecord[];
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, RGB_COLLECTION);
  }
}

export async function deleteRGBRecord(id: string): Promise<void> {
  if (DEMO_MODE) {
    mutateDemoDb((dbData) => {
      dbData.rgb_records = dbData.rgb_records.filter((r) => r.id !== id);
    });
    return;
  }
  try {
    await deleteDoc(doc(db, RGB_COLLECTION, id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `${RGB_COLLECTION}/${id}`);
  }
}

/**
 * Calculates per-shop RGB balance and deposit summary
 */
export function calculateRGBShopSummaries(
  customers: Customer[],
  records: RGBRecord[]
): RGBShopSummary[] {
  const map = new Map<string, RGBShopSummary>();

  // Initialize with all existing registered customers
  for (const cust of customers) {
    map.set(cust.id, {
      customerId: cust.id,
      shopName: cust.shopName,
      ownerName: cust.name,
      phone: cust.phone,
      address: cust.address,
      isCustomCustomer: false,
      totalCasesGiven: 0,
      totalCasesReturned: 0,
      balanceCases: 0,
      status: 'settled',
      totalDepositGiven: 0,
      totalDepositRefunded: 0,
      balanceDeposit: 0,
      depositStatus: 'settled',
      lastTransactionDate: '',
    });
  }

  // Aggregate transactions (handles both registered and custom shops)
  for (const r of records) {
    const key = r.customerId || `custom_${(r.customerShop || '').trim().toLowerCase()}`;
    let summary = map.get(key);
    if (!summary) {
      summary = {
        customerId: r.customerId || key,
        shopName: r.customerShop || 'সাধারণ দোকানদার',
        ownerName: r.customerName || '',
        phone: r.customerPhone || '',
        isCustomCustomer: !r.customerId,
        totalCasesGiven: 0,
        totalCasesReturned: 0,
        balanceCases: 0,
        status: 'settled',
        totalDepositGiven: 0,
        totalDepositRefunded: 0,
        balanceDeposit: 0,
        depositStatus: 'settled',
        lastTransactionDate: r.date,
      };
      map.set(key, summary);
    }

    if (r.action === 'give') {
      summary.totalCasesGiven += r.cases || 0;
    } else if (r.action === 'return') {
      summary.totalCasesReturned += r.cases || 0;
    }

    summary.totalDepositGiven += r.depositAmount || 0;
    summary.totalDepositRefunded += r.depositRefund || 0;

    if (!summary.lastTransactionDate || r.date > summary.lastTransactionDate) {
      summary.lastTransactionDate = r.date;
    }
  }

  // Calculate net balances and statuses
  const summaries: RGBShopSummary[] = Array.from(map.values()).map((s) => {
    const balance = Math.round((s.totalCasesGiven - s.totalCasesReturned) * 100) / 100;
    const balanceDep = Math.round((s.totalDepositGiven - s.totalDepositRefunded) * 100) / 100;
    const status: RGBShopSummary['status'] =
      balance > 0 ? 'due' : balance < 0 ? 'shop_receivable' : 'settled';
    return {
      ...s,
      balanceCases: balance,
      status,
      balanceDeposit: balanceDep,
      depositStatus: balanceDep > 0 ? 'due' : 'settled',
    };
  });

  // Sort: shops owing bottles first, then shops owed bottles, then settled
  return summaries.sort(
    (a, b) =>
      Math.abs(b.balanceCases) - Math.abs(a.balanceCases) ||
      b.balanceCases - a.balanceCases ||
      b.balanceDeposit - a.balanceDeposit
  );
}
