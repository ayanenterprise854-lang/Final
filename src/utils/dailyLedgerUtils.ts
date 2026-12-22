import { Invoice, Expense, DamageRecord, Payment } from '../types';
import { isInvoiceDraft } from './bengaliUtils';

const round2 = (n: number) => Math.round(n * 100) / 100;

export const toDateKey = (value?: string | null): string =>
  value && typeof value === 'string' && value.length >= 10 ? value.slice(0, 10) : '';

export interface DailyLedgerPreview {
  excludeInvoiceId?: string;
  netTotal?: number;
  paidAmount?: number;
  rgbDepositReceived?: number;
  rgbDepositRefunded?: number;
  damageDeduction?: number;
}

export interface DailyIncomeExpenseSummary {
  date: string;
  confirmedInvoiceCount: number;
  confirmedSalesTotal: number;
  chalanCashCollected: number;
  otherPaymentsCollected: number;
  totalCashIn: number;
  totalRgbDepositReceived: number;
  totalRgbDepositRefunded: number;
  expenses: Expense[];
  totalExpenses: number;
  damages: DamageRecord[];
  totalDamages: number;
  totalOutflowForDisplay: number;
  netCashBalance: number;
  hasAnyActivity: boolean;
}

export function computeDailyIncomeExpenseSummary(params: {
  targetDate: string;
  invoices?: Invoice[];
  expenses?: Expense[];
  damages?: DamageRecord[];
  payments?: Payment[];
  preview?: DailyLedgerPreview;
}): DailyIncomeExpenseSummary {
  const {
    targetDate,
    invoices = [],
    expenses = [],
    damages = [],
    payments = [],
    preview,
  } = params;

  const dayKey = toDateKey(targetDate);

  const dayInvoices = invoices.filter((inv) => {
    if (isInvoiceDraft(inv)) return false;
    if (preview?.excludeInvoiceId && inv.id === preview.excludeInvoiceId) return false;
    const d = toDateKey(inv.deliveryDate || inv.createdAt);
    return d === dayKey;
  });

  const dayInvoiceIdSet = new Set(dayInvoices.map((i) => i.id));
  if (preview?.excludeInvoiceId) {
    dayInvoiceIdSet.add(preview.excludeInvoiceId);
  }

  let confirmedSalesTotal = dayInvoices.reduce(
    (sum, inv) => sum + (Number(inv.netAfterReturns ?? inv.netTotal) || 0),
    0
  );
  let chalanCashCollected = dayInvoices.reduce(
    (sum, inv) => sum + (Number(inv.paidAmount) || 0),
    0
  );
  let totalRgbDepositReceived = dayInvoices.reduce(
    (sum, inv) => sum + (Number(inv.rgbDepositReceived) || 0),
    0
  );
  let totalRgbDepositRefunded = dayInvoices.reduce(
    (sum, inv) => sum + (Number(inv.rgbDepositRefunded) || 0),
    0
  );

  if (preview) {
    confirmedSalesTotal += Number(preview.netTotal) || 0;
    chalanCashCollected += Number(preview.paidAmount) || 0;
    totalRgbDepositReceived += Number(preview.rgbDepositReceived) || 0;
    totalRgbDepositRefunded += Number(preview.rgbDepositRefunded) || 0;
  }

  const otherPaymentsCollected = payments
    .filter((p) => {
      if (toDateKey(p.createdAt) !== dayKey) return false;
      if (p.invoiceId && dayInvoiceIdSet.has(p.invoiceId)) return false;
      return true;
    })
    .reduce((sum, p) => sum + (Number(p.amount) || 0), 0);

  const dayExpenses = expenses.filter((e) => toDateKey(e.expenseDate || e.createdAt) === dayKey);
  const totalExpenses = dayExpenses.reduce((sum, e) => sum + (Number(e.amount) || 0), 0);

  const dayDamages = damages.filter((d) => toDateKey(d.damageDate || d.createdAt) === dayKey);
  const totalDamages = dayDamages.reduce((sum, d) => sum + (Number(d.lossCost) || 0), 0);

  confirmedSalesTotal = round2(confirmedSalesTotal);
  chalanCashCollected = round2(chalanCashCollected);
  const cleanOtherPayments = round2(otherPaymentsCollected);
  const totalCashIn = round2(chalanCashCollected + cleanOtherPayments);
  totalRgbDepositReceived = round2(totalRgbDepositReceived);
  totalRgbDepositRefunded = round2(totalRgbDepositRefunded);
  const cleanTotalExpenses = round2(totalExpenses);
  const cleanTotalDamages = round2(totalDamages);

  const totalOutflowForDisplay = round2(cleanTotalExpenses + cleanTotalDamages + totalRgbDepositRefunded);
  const netCashBalance = round2(totalCashIn - cleanTotalExpenses);

  const confirmedInvoiceCount = dayInvoices.length + (preview ? 1 : 0);
  const hasAnyActivity =
    confirmedInvoiceCount > 0 ||
    cleanOtherPayments > 0 ||
    dayExpenses.length > 0 ||
    dayDamages.length > 0 ||
    totalRgbDepositReceived > 0 ||
    totalRgbDepositRefunded > 0;

  return {
    date: dayKey,
    confirmedInvoiceCount,
    confirmedSalesTotal,
    chalanCashCollected,
    otherPaymentsCollected: cleanOtherPayments,
    totalCashIn,
    totalRgbDepositReceived,
    totalRgbDepositRefunded,
    expenses: dayExpenses,
    totalExpenses: cleanTotalExpenses,
    damages: dayDamages,
    totalDamages: cleanTotalDamages,
    totalOutflowForDisplay,
    netCashBalance,
    hasAnyActivity,
  };
}
