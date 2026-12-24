import {
  collection,
  doc,
  getDocs,
  setDoc,
  deleteDoc,
  query,
  orderBy,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase/config';
import { Expense, DamageRecord, StaffCommission, ProfitLossReport } from '../types';
import { getInvoices, getReturns } from './invoiceService';
import {
  DEMO_MODE,
  readDemoCollection,
  mutateDemoDb,
  generateDemoId,
} from '../demo/demoStore';
import { clampStr, nonNegRound2, isLocalValidationError, stripUndefined } from '../utils/bengaliUtils';

const VALID_EXPENSE_CATEGORIES = [
  'fuel',
  'rent',
  'salary',
  'entertainment',
  'utility',
  'maintenance',
  'other',
] as const;

const VALID_DAMAGE_SOURCES = ['warehouse', 'customer_return', 'transit'] as const;

const EXPENSES_COLLECTION = 'expenses';
const DAMAGES_COLLECTION = 'damages';
const COMMISSIONS_COLLECTION = 'commissions';

export async function addExpense(
  expenseData: Omit<Expense, 'id' | 'createdAt'>
): Promise<Expense> {
  if (DEMO_MODE) {
    return mutateDemoDb((dbData) => {
      const newExpense: Expense = {
        id: generateDemoId('exp'),
        ...expenseData,
        createdAt: new Date().toISOString(),
      };
      dbData.expenses.unshift(newExpense);
      return newExpense;
    });
  }
  try {
    const cleanAmount = nonNegRound2(expenseData.amount);
    if (cleanAmount <= 0) {
      throw new Error('সঠিক খরচের পরিমাণ লিখুন (০ এর বেশি হতে হবে)।');
    }
    const cleanCategory = (VALID_EXPENSE_CATEGORIES as readonly string[]).includes(expenseData.category)
      ? expenseData.category
      : 'other';
    const expenseRef = doc(collection(db, EXPENSES_COLLECTION));
    const now = new Date().toISOString();
    const newExpense: Expense = stripUndefined({
      id: expenseRef.id,
      invoiceId: clampStr(expenseData.invoiceId, 128),
      invoiceNumber: clampStr(expenseData.invoiceNumber, 50),
      category: cleanCategory as Expense['category'],
      categoryBangla: clampStr(expenseData.categoryBangla, 80) || 'বিবিধ খরচ',
      amount: cleanAmount,
      description: clampStr(expenseData.description, 300),
      expenseDate: clampStr(expenseData.expenseDate, 30) || now.slice(0, 10),
      recordedBy: clampStr(expenseData.recordedBy, 128) || 'ম্যানেজার',
      createdAt: now,
    });
    await setDoc(expenseRef, newExpense);
    return newExpense;
  } catch (err) {
    if (isLocalValidationError(err)) throw err;
    handleFirestoreError(err, OperationType.CREATE, EXPENSES_COLLECTION);
  }
}

export async function getExpenses(): Promise<Expense[]> {
  if (DEMO_MODE) {
    return readDemoCollection('expenses').sort((a, b) =>
      (b.expenseDate || '').localeCompare(a.expenseDate || '')
    );
  }
  try {
    const q = query(collection(db, EXPENSES_COLLECTION), orderBy('expenseDate', 'desc'));
    const snapshot = await getDocs(q);
    return snapshot.docs.map((d) => ({ id: d.id, ...d.data() })) as Expense[];
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, EXPENSES_COLLECTION);
  }
}

export async function deleteExpense(expenseId: string): Promise<void> {
  if (DEMO_MODE) {
    mutateDemoDb((dbData) => {
      dbData.expenses = dbData.expenses.filter((e) => e.id !== expenseId);
    });
    return;
  }
  try {
    await deleteDoc(doc(db, EXPENSES_COLLECTION, expenseId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `${EXPENSES_COLLECTION}/${expenseId}`);
  }
}

export async function addDamageRecord(
  damageData: Omit<DamageRecord, 'id' | 'createdAt'>
): Promise<DamageRecord> {
  if (DEMO_MODE) {
    return mutateDemoDb((dbData) => {
      const newDamage: DamageRecord = {
        id: generateDemoId('dmg'),
        ...damageData,
        createdAt: new Date().toISOString(),
      };
      dbData.damages.unshift(newDamage);
      return newDamage;
    });
  }
  try {
    const cleanSource = (VALID_DAMAGE_SOURCES as readonly string[]).includes(damageData.source || '')
      ? damageData.source
      : 'warehouse';
    const damageRef = doc(collection(db, DAMAGES_COLLECTION));
    const now = new Date().toISOString();
    const newDamage: DamageRecord = stripUndefined({
      id: damageRef.id,
      invoiceId: clampStr(damageData.invoiceId, 128),
      invoiceNumber: clampStr(damageData.invoiceNumber, 50),
      productId: clampStr(damageData.productId, 128),
      productName: clampStr(damageData.productName, 100) || 'ড্রিংক আইটেম',
      shopName: clampStr(damageData.shopName, 120) || 'সাধারণ দোকান',
      cartonQty: nonNegRound2(damageData.cartonQty),
      piecesCount: nonNegRound2(damageData.piecesCount),
      unitPieceCost: nonNegRound2(damageData.unitPieceCost),
      unitCost: nonNegRound2(damageData.unitCost),
      lossCost: nonNegRound2(damageData.lossCost),
      reason: clampStr(damageData.reason, 300),
      damageDate: clampStr(damageData.damageDate, 30) || now.slice(0, 10),
      source: cleanSource as DamageRecord['source'],
      recordedBy: clampStr(damageData.recordedBy, 128) || 'ম্যানেজার',
      createdAt: now,
    });
    await setDoc(damageRef, newDamage);
    return newDamage;
  } catch (err) {
    if (isLocalValidationError(err)) throw err;
    handleFirestoreError(err, OperationType.CREATE, DAMAGES_COLLECTION);
  }
}

export async function getDamages(): Promise<DamageRecord[]> {
  if (DEMO_MODE) {
    return readDemoCollection('damages').sort((a, b) =>
      (b.damageDate || '').localeCompare(a.damageDate || '')
    );
  }
  try {
    const q = query(collection(db, DAMAGES_COLLECTION), orderBy('damageDate', 'desc'));
    const snapshot = await getDocs(q);
    return snapshot.docs.map((d) => ({ id: d.id, ...d.data() })) as DamageRecord[];
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, DAMAGES_COLLECTION);
  }
}

export async function deleteDamageRecord(damageId: string): Promise<void> {
  if (DEMO_MODE) {
    mutateDemoDb((dbData) => {
      dbData.damages = dbData.damages.filter((d) => d.id !== damageId);
    });
    return;
  }
  try {
    await deleteDoc(doc(db, DAMAGES_COLLECTION, damageId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `${DAMAGES_COLLECTION}/${damageId}`);
  }
}

export async function getCommissions(): Promise<StaffCommission[]> {
  if (DEMO_MODE) {
    return readDemoCollection('commissions').sort((a, b) =>
      (b.createdAt || '').localeCompare(a.createdAt || '')
    );
  }
  try {
    const q = query(collection(db, COMMISSIONS_COLLECTION), orderBy('createdAt', 'desc'));
    const snapshot = await getDocs(q);
    return snapshot.docs.map((d) => ({ id: d.id, ...d.data() })) as StaffCommission[];
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, COMMISSIONS_COLLECTION);
  }
}

export async function deleteCommission(commissionId: string): Promise<void> {
  if (DEMO_MODE) {
    mutateDemoDb((dbData) => {
      dbData.commissions = dbData.commissions.filter((c) => c.id !== commissionId);
    });
    return;
  }
  try {
    await deleteDoc(doc(db, COMMISSIONS_COLLECTION, commissionId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `${COMMISSIONS_COLLECTION}/${commissionId}`);
  }
}

/**
 * Generate Profit & Loss report using Weighted Average Cost (WAC) methodology
 */
export async function calculateProfitLoss(
  periodLabel: string,
  startDateStr?: string,
  endDateStr?: string
): Promise<ProfitLossReport> {
  const [invoices, returns, expenses, damages, commissions] = await Promise.all([
    getInvoices(),
    getReturns(),
    getExpenses(),
    getDamages(),
    getCommissions(),
  ]);

  // Filter by date if specified and exclude unconfirmed draft chalans
  const filteredInvoices = invoices.filter((inv) => {
    if (inv.isDraft || inv.status === 'draft') return false;
    const d = (inv.deliveryDate || inv.createdAt).slice(0, 10);
    if (startDateStr && d < startDateStr) return false;
    if (endDateStr && d > endDateStr) return false;
    return true;
  });

  const filteredReturns = returns.filter((ret) => {
    const d = (ret.returnDate || ret.createdAt).slice(0, 10);
    if (startDateStr && d < startDateStr) return false;
    if (endDateStr && d > endDateStr) return false;
    return true;
  });

  const filteredExpenses = expenses.filter((exp) => {
    const d = exp.expenseDate;
    if (startDateStr && d < startDateStr) return false;
    if (endDateStr && d > endDateStr) return false;
    return true;
  });

  const filteredDamages = damages.filter((dmg) => {
    const d = dmg.damageDate;
    if (startDateStr && d < startDateStr) return false;
    if (endDateStr && d > endDateStr) return false;
    return true;
  });

  const filteredCommissions = commissions.filter((comm) => {
    const d = comm.createdAt.slice(0, 10);
    if (startDateStr && d < startDateStr) return false;
    if (endDateStr && d > endDateStr) return false;
    return true;
  });

  let grossSales = 0;
  let totalDiscounts = 0;
  let inlineReturnCredits = 0;
  let cogs = 0;

  for (const inv of filteredInvoices) {
    grossSales += inv.grossTotal || 0;
    totalDiscounts += inv.totalDiscount || 0;
    inlineReturnCredits += inv.inlineReturnCredit || 0;

    const isDailySheet = !!inv.isDailyDispatch;
    for (const item of inv.items || []) {
      // For daily sheets, item.cartonQty is already net sold (deliveryQty - returnQty).
      // For standard invoices, subtract post-invoice returnedQty.
      const returnedGoodCartons =
        !isDailySheet && item.deliveryQty === undefined && (inv.returnCount || 0) > 0
          ? item.returnedQty || 0
          : 0;
      const netSoldCartons = Math.max(0, (item.cartonQty || 0) - returnedGoodCartons);
      const itemCost = item.unitCost || 0;
      cogs += netSoldCartons * itemCost;
    }
  }

  const returnCredits =
    inlineReturnCredits + filteredReturns.reduce((sum, r) => sum + (r.totalCredit || 0), 0);
  const netSales = Math.max(0, grossSales - totalDiscounts - returnCredits);
  const grossProfit = netSales - cogs;

  const operatingExpenses = filteredExpenses.reduce((sum, e) => sum + (e.amount || 0), 0);
  const damageLosses = filteredDamages.reduce((sum, d) => sum + (d.lossCost || 0), 0);
  const staffCommissions = filteredCommissions.reduce((sum, c) => sum + (c.totalCommission || 0), 0);

  const netProfit = grossProfit - (operatingExpenses + damageLosses + staffCommissions);

  return {
    period: periodLabel,
    grossSales: Math.round(grossSales * 100) / 100,
    totalDiscounts: Math.round(totalDiscounts * 100) / 100,
    returnCredits: Math.round(returnCredits * 100) / 100,
    netSales: Math.round(netSales * 100) / 100,
    cogs: Math.round(cogs * 100) / 100,
    grossProfit: Math.round(grossProfit * 100) / 100,
    operatingExpenses: Math.round(operatingExpenses * 100) / 100,
    damageLosses: Math.round(damageLosses * 100) / 100,
    staffCommissions: Math.round(staffCommissions * 100) / 100,
    netProfit: Math.round(netProfit * 100) / 100,
    costingMethodNote:
      'ইনভেন্টরি মূল্যায়ন পদ্ধতি: ভারিত গড় ক্রয়মূল্য (Weighted Average Cost - WAC)। স্টক চালানে নতুন কার্টন গ্রহণের সময় স্বয়ংক্রিয়ভাবে গড় ক্রয়মূল্য হালনাগাদ করা হয় এবং বিক্রিত পণ্যের ব্যয়ে (COGS) এই সংরক্ষিত ঐতিহাসিক হার প্রয়োগ করা হয়। ভালো অবস্থায় ফেরত আসা কার্টন পূর্বের ক্রয়মূল্যে স্টকে পুনঃযুক্ত হয়।',
  };
}
