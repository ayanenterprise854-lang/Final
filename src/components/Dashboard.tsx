import React, { useState, useMemo } from 'react';
import {
  Package,
  FileText,
  Users,
  TrendingUp,
  AlertTriangle,
  Plus,
  CheckCircle2,
  DollarSign,
  Truck,
  Calendar,
  BarChart3,
  CalendarDays,
  Clock,
  TrendingDown,
} from 'lucide-react';
import { Product, Invoice, Customer, Expense, DamageRecord } from '../types';
import {
  formatBDT,
  formatCartons,
  formatBengaliDate,
  toBengaliNumber,
  getLocalISODate,
  parseLocalDate,
  isInvoiceDraft,
} from '../utils/bengaliUtils';
import { useAuth } from '../context/AuthContext';

interface DashboardProps {
  products: Product[];
  invoices: Invoice[];
  customers: Customer[];
  expenses: Expense[];
  damages: DamageRecord[];
  onOpenCreateInvoice: () => void;
  onOpenDailyDispatch?: () => void;
  onOpenStockIn: () => void;
  onOpenTestModal?: () => void;
  onPrintInvoice?: (invoice: Invoice) => void;
  setActiveTab: (tab: string) => void;
}

type TimeframeType = 'yearly' | 'monthly' | 'weekly' | 'daily' | 'custom';

const BENGALI_MONTHS = [
  'জানুয়ারি',
  'ফেব্রুয়ারি',
  'মার্চ',
  'এপ্রিল',
  'মে',
  'জুন',
  'জুলাই',
  'আগস্ট',
  'সেপ্টেম্বর',
  'অক্টোবর',
  'নভেম্বর',
  'ডিসেম্বর',
];

const BENGALI_DAYS = [
  'রবিবার',
  'সোমবার',
  'মঙ্গলবার',
  'বুধবার',
  'বৃহস্পতিবার',
  'শুক্রবার',
  'শনিবার',
];

export const Dashboard: React.FC<DashboardProps> = ({
  products,
  invoices,
  customers,
  expenses,
  damages,
  onOpenCreateInvoice,
  onOpenDailyDispatch,
  onPrintInvoice,
  setActiveTab,
}) => {
  const { canEditBusiness } = useAuth();

  // Current system date setup (local timezone safe)
  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth(); // 0-indexed
  const todayIso = getLocalISODate(now);

  // Timeframe selection - DEFAULT: 'yearly' (বাৎসরিক হিসাব)
  const [timeframe, setTimeframe] = useState<TimeframeType>('yearly');
  const [selectedYear, setSelectedYear] = useState<number>(currentYear);
  const [selectedMonth, setSelectedMonth] = useState<number>(currentMonth);
  const [selectedWeekDate, setSelectedWeekDate] = useState<string>(todayIso);
  const [selectedDailyDate, setSelectedDailyDate] = useState<string>(todayIso);
  const [customStartDate, setCustomStartDate] = useState<string>(
    getLocalISODate(new Date(now.getFullYear(), now.getMonth(), 1))
  );
  const [customEndDate, setCustomEndDate] = useState<string>(todayIso);

  // Sub-tab for viewing breakdowns
  const [activeBreakdownView, setActiveBreakdownView] = useState<
    'overview' | 'daily' | 'monthly' | 'weekly' | 'datewise'
  >('overview');

  // Extract date helper: looks for deliveryDate first, then falls back to createdAt
  const getItemDate = (item: { deliveryDate?: string; createdAt?: string; date?: string }) => {
    if (item.deliveryDate) return item.deliveryDate.slice(0, 10);
    if (item.date) return item.date.slice(0, 10);
    if (item.createdAt) return getLocalISODate(new Date(item.createdAt));
    return todayIso;
  };

  // Filter items according to timeframe
  const isDateInTimeframe = (dateStr: string) => {
    if (!dateStr) return false;
    const itemDate = parseLocalDate(dateStr);
    if (isNaN(itemDate.getTime())) return false;

    if (timeframe === 'daily') {
      return dateStr === selectedDailyDate;
    }

    if (timeframe === 'yearly') {
      return itemDate.getFullYear() === selectedYear;
    }

    if (timeframe === 'monthly') {
      return (
        itemDate.getFullYear() === selectedYear &&
        itemDate.getMonth() === selectedMonth
      );
    }

    if (timeframe === 'weekly') {
      // Find Sunday-to-Saturday around selectedWeekDate
      const base = parseLocalDate(selectedWeekDate);
      const dayOfWeek = base.getDay(); // 0 is Sun
      const weekStart = new Date(base);
      weekStart.setDate(base.getDate() - dayOfWeek);
      weekStart.setHours(0, 0, 0, 0);

      const weekEnd = new Date(weekStart);
      weekEnd.setDate(weekStart.getDate() + 6);
      weekEnd.setHours(23, 59, 59, 999);

      const target = parseLocalDate(dateStr);
      target.setHours(12, 0, 0, 0);
      return target >= weekStart && target <= weekEnd;
    }

    if (timeframe === 'custom') {
      return dateStr >= customStartDate && dateStr <= customEndDate;
    }

    return true;
  };

  // Exclude unconfirmed draft chalans from financial totals and sales charts
  const confirmedInvoices = useMemo(
    () => invoices.filter((inv) => !isInvoiceDraft(inv)),
    [invoices]
  );

  // Filtered collections
  const filteredInvoices = useMemo(
    () => confirmedInvoices.filter((inv) => isDateInTimeframe(getItemDate(inv))),
    [confirmedInvoices, timeframe, selectedYear, selectedMonth, selectedWeekDate, selectedDailyDate, customStartDate, customEndDate]
  );

  const filteredExpenses = useMemo(
    () => expenses.filter((exp) => isDateInTimeframe(getItemDate(exp))),
    [expenses, timeframe, selectedYear, selectedMonth, selectedWeekDate, selectedDailyDate, customStartDate, customEndDate]
  );

  const filteredDamages = useMemo(
    () => damages.filter((dmg) => isDateInTimeframe(getItemDate(dmg))),
    [damages, timeframe, selectedYear, selectedMonth, selectedWeekDate, selectedDailyDate, customStartDate, customEndDate]
  );

  // Timeframe Metrics
  const periodGrossSales = filteredInvoices.reduce(
    (sum, inv) => sum + (inv.grossTotal || inv.netTotal || 0),
    0
  );
  const periodCommission = filteredInvoices.reduce(
    (sum, inv) => sum + (inv.commissionAmount || 0),
    0
  );
  const periodNetSales = filteredInvoices.reduce(
    (sum, inv) => sum + (inv.netAfterReturns ?? inv.netTotal ?? 0),
    0
  );
  const periodCashPaid = filteredInvoices.reduce(
    (sum, inv) => sum + (inv.paidAmount || 0),
    0
  );
  const periodDueAmount = filteredInvoices.reduce(
    (sum, inv) => sum + (inv.dueAmount || 0),
    0
  );
  const periodExpenses = filteredExpenses.reduce((sum, exp) => sum + (exp.amount || 0), 0);
  const periodDamagesCost = filteredDamages.reduce((sum, dmg) => sum + (dmg.lossCost || 0), 0);

  // Total cartons sold in period
  const periodCartonsSold = filteredInvoices.reduce((sum, inv) => {
    const sheetCartons = (inv.items || []).reduce(
      (itemSum, it) => itemSum + (it.cartonQty || 0),
      0
    );
    return sum + sheetCartons;
  }, 0);

  // Estimated Gross Margin (Net Sales - Expenses - Damages)
  const periodEstimatedSurplus = periodNetSales - periodExpenses - periodDamagesCost;

  // Global Warehouse Totals (Current physical state)
  const totalCartonsInStock = products.reduce((sum, p) => sum + p.stockCartons, 0);
  const totalStockValue = products.reduce((sum, p) => sum + p.stockCartons * p.costPrice, 0);
  const totalCustomerDueAllTime = customers.reduce((sum, c) => sum + c.dueBalance, 0);
  const lowStockProducts = products.filter((p) => p.stockCartons <= p.minAlertStock);

  // 12-Month Breakdown for the selected year
  const monthlyData = useMemo(() => {
    return Array.from({ length: 12 }, (_, monthIdx) => {
      const monthInvs = confirmedInvoices.filter((inv) => {
        const d = parseLocalDate(getItemDate(inv));
        return !isNaN(d.getTime()) && d.getFullYear() === selectedYear && d.getMonth() === monthIdx;
      });
      const monthSales = monthInvs.reduce(
        (sum, inv) => sum + (inv.netAfterReturns ?? inv.netTotal ?? 0),
        0
      );
      const monthPaid = monthInvs.reduce((sum, inv) => sum + (inv.paidAmount || 0), 0);
      const monthDue = monthInvs.reduce((sum, inv) => sum + (inv.dueAmount || 0), 0);
      const monthCartons = monthInvs.reduce((sum, inv) => {
        return (
          sum +
          (inv.items || []).reduce(
            (iSum, it) => iSum + (it.cartonQty || 0),
            0
          )
        );
      }, 0);

      const monthExps = expenses
        .filter((e) => {
          const d = parseLocalDate(getItemDate(e));
          return !isNaN(d.getTime()) && d.getFullYear() === selectedYear && d.getMonth() === monthIdx;
        })
        .reduce((sum, e) => sum + (e.amount || 0), 0);

      const monthDmgs = damages
        .filter((dmg) => {
          const d = parseLocalDate(getItemDate(dmg));
          return !isNaN(d.getTime()) && d.getFullYear() === selectedYear && d.getMonth() === monthIdx;
        })
        .reduce((sum, dmg) => sum + (dmg.lossCost || 0), 0);

      return {
        monthIndex: monthIdx,
        monthName: BENGALI_MONTHS[monthIdx],
        invoiceCount: monthInvs.length,
        totalSales: monthSales,
        cashPaid: monthPaid,
        dueAmount: monthDue,
        cartonsSold: monthCartons,
        expenses: monthExps,
        damages: monthDmgs,
        netSurplus: monthSales - monthExps - monthDmgs,
      };
    });
  }, [confirmedInvoices, expenses, damages, selectedYear]);

  // Weekly breakdown (7 days for the selected week date)
  const weeklyDaysData = useMemo(() => {
    const base = parseLocalDate(selectedWeekDate);
    const dayOfWeek = base.getDay();
    const start = new Date(base);
    start.setDate(base.getDate() - dayOfWeek);

    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      const dateStr = getLocalISODate(d);

      const dayInvs = confirmedInvoices.filter((inv) => getItemDate(inv) === dateStr);
      const daySales = dayInvs.reduce(
        (sum, inv) => sum + (inv.netAfterReturns ?? inv.netTotal ?? 0),
        0
      );
      const dayPaid = dayInvs.reduce((sum, inv) => sum + (inv.paidAmount || 0), 0);
      const dayDue = dayInvs.reduce((sum, inv) => sum + (inv.dueAmount || 0), 0);
      const dayCartons = dayInvs.reduce((sum, inv) => {
        return (
          sum +
          (inv.items || []).reduce(
            (iSum, it) => iSum + (it.cartonQty || 0),
            0
          )
        );
      }, 0);

      const dayExps = expenses
        .filter((e) => getItemDate(e) === dateStr)
        .reduce((sum, e) => sum + (e.amount || 0), 0);

      const dayDmgs = damages
        .filter((dmg) => getItemDate(dmg) === dateStr)
        .reduce((sum, dmg) => sum + (dmg.lossCost || 0), 0);

      return {
        dateStr,
        dayName: BENGALI_DAYS[d.getDay()],
        dayNumber: d.getDate(),
        monthName: BENGALI_MONTHS[d.getMonth()],
        invoiceCount: dayInvs.length,
        sales: daySales,
        paid: dayPaid,
        due: dayDue,
        cartons: dayCartons,
        expenses: dayExps,
        damages: dayDmgs,
      };
    });
  }, [confirmedInvoices, expenses, damages, selectedWeekDate]);

  // Bengali Timeframe Label
  const timeframeLabel = useMemo(() => {
    if (timeframe === 'daily') {
      return `দৈনিক হিসাব (${formatBengaliDate(selectedDailyDate)})`;
    }
    if (timeframe === 'yearly') {
      return `বাৎসরিক হিসাব (${toBengaliNumber(selectedYear)} সাল)`;
    }
    if (timeframe === 'monthly') {
      return `মাসিক হিসাব (${BENGALI_MONTHS[selectedMonth]} ${toBengaliNumber(selectedYear)})`;
    }
    if (timeframe === 'weekly') {
      return `সাপ্তাহিক হিসাব (${formatBengaliDate(selectedWeekDate)}-এর সপ্তাহ)`;
    }
    return `তারিখভিত্তিক হিসাব (${formatBengaliDate(customStartDate)} হতে ${formatBengaliDate(
      customEndDate
    )})`;
  }, [timeframe, selectedDailyDate, selectedYear, selectedMonth, selectedWeekDate, customStartDate, customEndDate]);

  return (
    <div className="space-y-6">
      {/* TIMEFRAME CONTROLLER BAR (বাৎসরিক হিসাব / মাসিক / সাপ্তাহিক / তারিখভিত্তিক) */}
      <div className="bg-white rounded-3xl p-5 border border-slate-200 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-2">
            <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center font-bold">
              <Calendar className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-slate-900 text-sm sm:text-base flex items-center gap-2">
                <span>হিসাবের সময়কাল নির্বাচন (Timeframe Analytics)</span>
                <span className="text-[11px] font-semibold bg-emerald-100 text-emerald-800 px-2.5 py-0.5 rounded-full">
                  ডিফল্ট: বাৎসরিক
                </span>
              </h3>
              <p className="text-xs text-slate-500">
                বর্তমান প্রদর্শন: <strong className="text-slate-800 font-bold">{timeframeLabel}</strong>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Quick Action Buttons (Manager Only) */}
            {canEditBusiness && onOpenDailyDispatch && (
              <button
                onClick={onOpenDailyDispatch}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl shadow-xs transition text-xs"
                title="প্রতিদিনের ভ্যান ডেলিভারি খাতা ও চালান"
              >
                <Truck className="w-3.5 h-3.5 text-emerald-200" />
                <span>+ ডেলিভারি খাতা এন্ট্রি</span>
              </button>
            )}
            {canEditBusiness && (
              <button
                onClick={onOpenCreateInvoice}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-xl shadow-xs transition text-xs"
                title="নতুন কাস্টম চালান তৈরি করুন"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>+ কাস্টম চালান</span>
              </button>
            )}

            {/* Timeframe Mode Selector Buttons */}
            <div className="inline-flex p-1 bg-slate-100 rounded-2xl border border-slate-200 text-xs font-bold">
              <button
                onClick={() => {
                  setTimeframe('daily');
                  setActiveBreakdownView('daily');
                }}
                className={`px-3 py-1.5 rounded-xl transition ${
                  timeframe === 'daily'
                    ? 'bg-amber-500 text-slate-950 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
                }`}
              >
                দৈনিক (Daily)
              </button>
              <button
                onClick={() => {
                  setTimeframe('yearly');
                  setActiveBreakdownView('overview');
                }}
                className={`px-3 py-1.5 rounded-xl transition ${
                  timeframe === 'yearly'
                    ? 'bg-amber-500 text-slate-950 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
                }`}
              >
                বাৎসরিক (Yearly)
              </button>
              <button
                onClick={() => {
                  setTimeframe('monthly');
                  setActiveBreakdownView('monthly');
                }}
                className={`px-3 py-1.5 rounded-xl transition ${
                  timeframe === 'monthly'
                    ? 'bg-amber-500 text-slate-950 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
                }`}
              >
                মাসিক (Monthly)
              </button>
              <button
                onClick={() => {
                  setTimeframe('weekly');
                  setActiveBreakdownView('weekly');
                }}
                className={`px-3 py-1.5 rounded-xl transition ${
                  timeframe === 'weekly'
                    ? 'bg-amber-500 text-slate-950 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
                }`}
              >
                সাপ্তাহিক (Weekly)
              </button>
              <button
                onClick={() => {
                  setTimeframe('custom');
                  setActiveBreakdownView('datewise');
                }}
                className={`px-3 py-1.5 rounded-xl transition ${
                  timeframe === 'custom'
                    ? 'bg-amber-500 text-slate-950 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
                }`}
              >
                তারিখভিত্তিক
              </button>
            </div>
          </div>
        </div>

        {/* Dynamic Controls based on selected timeframe */}
        <div className="flex flex-wrap items-center gap-4 text-xs pt-1">
          {/* Daily date picker */}
          {timeframe === 'daily' && (
            <div className="flex items-center gap-2">
              <span className="font-semibold text-slate-600">ডেলিভারির তারিখ:</span>
              <input
                type="date"
                value={selectedDailyDate}
                onChange={(e) => setSelectedDailyDate(e.target.value)}
                className="px-3 py-1.5 border border-slate-300 rounded-xl bg-slate-50 font-bold text-slate-800 focus:bg-white"
              />
              <button
                type="button"
                onClick={() => setSelectedDailyDate(todayIso)}
                className="px-2.5 py-1 bg-amber-100 hover:bg-amber-200 text-amber-900 font-bold rounded-lg text-[11px] transition"
              >
                আজকের দিন
              </button>
            </div>
          )}

          {/* Year selector (active for yearly, monthly) */}
          {(timeframe === 'yearly' || timeframe === 'monthly') && (
            <div className="flex items-center gap-2">
              <span className="font-semibold text-slate-600">সাল:</span>
              <select
                value={selectedYear}
                onChange={(e) => setSelectedYear(parseInt(e.target.value))}
                className="px-3 py-1.5 border border-slate-300 rounded-xl bg-slate-50 font-bold text-slate-800 focus:bg-white"
              >
                {Array.from(new Set([currentYear + 1, currentYear, currentYear - 1, currentYear - 2, 2025, 2024])).map(
                  (yr) => (
                    <option key={yr} value={yr}>
                      {toBengaliNumber(yr)} সাল
                    </option>
                  )
                )}
              </select>
            </div>
          )}

          {/* Month selector (active for monthly) */}
          {timeframe === 'monthly' && (
            <div className="flex items-center gap-2">
              <span className="font-semibold text-slate-600">মাস:</span>
              <select
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(parseInt(e.target.value))}
                className="px-3 py-1.5 border border-slate-300 rounded-xl bg-slate-50 font-bold text-slate-800 focus:bg-white"
              >
                {BENGALI_MONTHS.map((m, idx) => (
                  <option key={idx} value={idx}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Week date picker (active for weekly) */}
          {timeframe === 'weekly' && (
            <div className="flex items-center gap-2">
              <span className="font-semibold text-slate-600">সপ্তাহের যেকোনো দিন:</span>
              <input
                type="date"
                value={selectedWeekDate}
                onChange={(e) => setSelectedWeekDate(e.target.value)}
                className="px-3 py-1.5 border border-slate-300 rounded-xl bg-slate-50 font-bold text-slate-800 focus:bg-white"
              />
            </div>
          )}

          {/* Custom Date Range (active for custom) */}
          {timeframe === 'custom' && (
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-slate-600">শুরুর তারিখ:</span>
                <input
                  type="date"
                  value={customStartDate}
                  onChange={(e) => setCustomStartDate(e.target.value)}
                  className="px-3 py-1.5 border border-slate-300 rounded-xl bg-slate-50 font-bold text-slate-800"
                />
              </div>
              <div className="flex items-center gap-2">
                <span className="font-semibold text-slate-600">শেষ তারিখ:</span>
                <input
                  type="date"
                  value={customEndDate}
                  onChange={(e) => setCustomEndDate(e.target.value)}
                  className="px-3 py-1.5 border border-slate-300 rounded-xl bg-slate-50 font-bold text-slate-800"
                />
              </div>
            </div>
          )}

          {/* Quick breakdown view switchers */}
          <div className="ml-auto flex items-center gap-2 border-l border-slate-200 pl-3">
            <span className="text-[11px] text-slate-400 font-medium">বিস্তারিত ভিউ:</span>
            <button
              onClick={() => setActiveBreakdownView('overview')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                activeBreakdownView === 'overview'
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              সামগ্রিক সারসংক্ষেপ
            </button>
            <button
              onClick={() => setActiveBreakdownView('daily')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                activeBreakdownView === 'daily'
                  ? 'bg-amber-500 text-slate-950 shadow-xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              দৈনিক ক্লোজিং
            </button>
            <button
              onClick={() => setActiveBreakdownView('weekly')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                activeBreakdownView === 'weekly'
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              সাপ্তাহিক চার্ট
            </button>
            <button
              onClick={() => setActiveBreakdownView('monthly')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                activeBreakdownView === 'monthly'
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              ১২ মাসের তুলনামূলক ছক
            </button>
            <button
              onClick={() => setActiveBreakdownView('datewise')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                activeBreakdownView === 'datewise'
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              তারিখভিত্তিক তালিকা
            </button>
          </div>
        </div>
      </div>

      {/* PRIMARY KPI METRICS CARDS (BASED ON SELECTED TIMEFRAME - YEARLY BY DEFAULT) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Total Net Sales in Period */}
        <div
          onClick={() => setActiveTab('invoices')}
          className="bg-white p-5 rounded-3xl border border-slate-200 shadow-sm hover:shadow-md transition cursor-pointer space-y-2 relative overflow-hidden"
        >
          <div className="flex items-center justify-between text-slate-500 text-xs font-semibold">
            <span>{timeframe === 'yearly' ? 'বাৎসরিক মোট নিট বিক্রয়' : 'নির্বাচিত সময়ের মোট বিক্রয়'}</span>
            <div className="w-8 h-8 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center font-bold">
              <FileText className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl sm:text-3xl font-black text-emerald-700">
            {formatBDT(periodNetSales)}
          </div>
          <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1 border-t border-slate-100">
            <span>মোট কার্টন বিক্রয়:</span>
            <strong className="text-slate-800 font-bold">{formatCartons(periodCartonsSold)}</strong>
          </div>
        </div>

        {/* Total Cash Collected in Period */}
        <div
          onClick={() => setActiveTab('invoices')}
          className="bg-white p-5 rounded-3xl border border-slate-200 shadow-sm hover:shadow-md transition cursor-pointer space-y-2"
        >
          <div className="flex items-center justify-between text-slate-500 text-xs font-semibold">
            <span>নগদ আদায়কৃত ক্যাশ</span>
            <div className="w-8 h-8 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center font-bold">
              <DollarSign className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl sm:text-3xl font-black text-blue-700">
            {formatBDT(periodCashPaid)}
          </div>
          <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1 border-t border-slate-100">
            <span>আদায়ের হার:</span>
            <strong className="text-blue-900 font-bold">
              {periodNetSales > 0
                ? toBengaliNumber(Math.round((periodCashPaid / periodNetSales) * 100)) + '%'
                : '০%'}
            </strong>
          </div>
        </div>

        {/* Total Outstanding Customer Due */}
        <div
          onClick={() => setActiveTab('customers')}
          className="bg-white p-5 rounded-3xl border border-slate-200 shadow-sm hover:shadow-md transition cursor-pointer space-y-2"
        >
          <div className="flex items-center justify-between text-slate-500 text-xs font-semibold">
            <span>{timeframe === 'yearly' ? 'নতুন বকেয়া বাকী (বছর)' : 'বকেয়া বাকী সৃষ্টি'}</span>
            <div className="w-8 h-8 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center font-bold">
              <Users className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl sm:text-3xl font-black text-rose-600">
            {formatBDT(periodDueAmount)}
          </div>
          <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1 border-t border-slate-100">
            <span>দোকানদার মোট বর্তমান বাকী:</span>
            <strong className="text-rose-700 font-bold">{formatBDT(totalCustomerDueAllTime)}</strong>
          </div>
        </div>

        {/* Expenses & Damage Losses */}
        <div
          onClick={() => setActiveTab('expenses')}
          className="bg-white p-5 rounded-3xl border border-slate-200 shadow-sm hover:shadow-md transition cursor-pointer space-y-2"
        >
          <div className="flex items-center justify-between text-slate-500 text-xs font-semibold">
            <span>পরিচালন খরচ ও ড্যামেজ ক্ষতি</span>
            <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center font-bold">
              <TrendingDown className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl sm:text-3xl font-black text-amber-800">
            {formatBDT(periodExpenses + periodDamagesCost)}
          </div>
          <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1 border-t border-slate-100">
            <span>খরচ: {formatBDT(periodExpenses)}</span>
            <span>ড্যামেজ: {formatBDT(periodDamagesCost)}</span>
          </div>
        </div>
      </div>

      {/* SECONDARY ROW: WAREHOUSE PHYSICAL STOCK SNAPSHOT */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div
          onClick={() => setActiveTab('products')}
          className="bg-gradient-to-br from-amber-500/10 via-amber-500/5 to-white p-5 rounded-3xl border border-amber-200 shadow-xs cursor-pointer flex items-center justify-between"
        >
          <div>
            <span className="text-xs font-semibold text-amber-900">গুদামে মোট বর্তমান কার্টন স্টক</span>
            <div className="text-2xl font-black text-slate-900 mt-1">
              {formatCartons(totalCartonsInStock)}
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5">
              মোট পণ্যের আইটেম: <strong>{toBengaliNumber(products.length)} টি</strong>
            </p>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-amber-500 text-slate-950 flex items-center justify-center font-bold shadow-md">
            <Package className="w-6 h-6" />
          </div>
        </div>

        <div
          onClick={() => setActiveTab('products')}
          className="bg-gradient-to-br from-emerald-500/10 via-emerald-500/5 to-white p-5 rounded-3xl border border-emerald-200 shadow-xs cursor-pointer flex items-center justify-between"
        >
          <div>
            <span className="text-xs font-semibold text-emerald-900">বর্তমান স্টকের মোট ক্রয়মূল্য</span>
            <div className="text-2xl font-black text-emerald-800 mt-1">
              {formatBDT(totalStockValue)}
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5">
              গড় ক্রয়মূল্য (WAC) পদ্ধতি অনুযায়ী
            </p>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-emerald-600 text-white flex items-center justify-center font-bold shadow-md">
            <DollarSign className="w-6 h-6" />
          </div>
        </div>

        <div
          onClick={() => setActiveTab('products')}
          className="bg-gradient-to-br from-purple-500/10 via-purple-500/5 to-white p-5 rounded-3xl border border-purple-200 shadow-xs cursor-pointer flex items-center justify-between"
        >
          <div>
            <span className="text-xs font-semibold text-purple-900">আনুমানিক নিট উদ্বৃত্ত / লাভ</span>
            <div className="text-2xl font-black text-purple-900 mt-1">
              {formatBDT(periodEstimatedSurplus)}
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5">
              নিট বিক্রয় হতে খরচ ও ড্যামেজ সমন্বিত
            </p>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-purple-600 text-white flex items-center justify-center font-bold shadow-md">
            <TrendingUp className="w-6 h-6" />
          </div>
        </div>
      </div>

      {/* DETAILED BREAKDOWNS AREA (DAILY / MONTHLY / WEEKLY / DATE-WISE) */}
      {activeBreakdownView === 'daily' && (
        <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-sm space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div>
              <h3 className="font-bold text-slate-900 text-base flex items-center gap-2">
                <Clock className="w-5 h-5 text-amber-500" />
                <span>দৈনিক ডেলিভারি ও বিক্রয় ক্লোজিং সামারি ({formatBengaliDate(selectedDailyDate)})</span>
              </h3>
              <p className="text-xs text-slate-500">
                নির্বাচিত দিনের ডেলিভারি চালান, সকালের বের হওয়া লোড, বিকালের ফেরত, ক্যাশ আদায় ও বকেয়ার সম্পূর্ণ হিসাব
              </p>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="date"
                value={selectedDailyDate}
                onChange={(e) => setSelectedDailyDate(e.target.value)}
                className="px-3 py-1.5 border border-slate-300 rounded-xl text-xs font-bold bg-slate-50"
              />
              <button
                type="button"
                onClick={() => setSelectedDailyDate(todayIso)}
                className="px-2.5 py-1.5 bg-amber-500 text-slate-950 hover:bg-amber-400 font-bold rounded-xl text-xs shadow-xs"
              >
                আজকের দিন
              </button>
            </div>
          </div>

          {/* Daily Closing KPI Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-200 space-y-1">
              <span className="text-slate-500 font-medium">ডেলিভারি কার্টন:</span>
              <div className="text-lg font-black text-slate-900">
                {formatCartons(
                  filteredInvoices.reduce((sum, inv) => {
                    return (
                      sum +
                      (inv.items || []).reduce(
                        (iSum, it) => iSum + (it.deliveryQty !== undefined ? it.deliveryQty : it.cartonQty),
                        0
                      )
                    );
                  }, 0)
                )}
              </div>
            </div>

            <div className="p-3.5 bg-rose-50/50 rounded-2xl border border-rose-200 space-y-1">
              <span className="text-rose-700 font-medium">বিকালের ফেরত কার্টন:</span>
              <div className="text-lg font-black text-rose-700">
                {formatCartons(
                  filteredInvoices.reduce((sum, inv) => {
                    return (
                      sum +
                      (inv.items || []).reduce(
                        (iSum, it) => iSum + (it.returnQty !== undefined ? it.returnQty : (it.returnedQty || 0)),
                        0
                      )
                    );
                  }, 0)
                )}
              </div>
            </div>

            <div className="p-3.5 bg-emerald-50/50 rounded-2xl border border-emerald-200 space-y-1">
              <span className="text-emerald-800 font-medium">প্রকৃত বিক্রি কার্টন:</span>
              <div className="text-lg font-black text-emerald-800">
                {formatCartons(periodCartonsSold)}
              </div>
            </div>

            <div className="p-3.5 bg-blue-50/50 rounded-2xl border border-blue-200 space-y-1">
              <span className="text-blue-800 font-medium">নগদ ক্যাশ আদায় (জমা):</span>
              <div className="text-lg font-black text-blue-800">
                {formatBDT(periodCashPaid)}
              </div>
            </div>
          </div>

          {/* Daily Invoices / Delivery Sheets */}
          {filteredInvoices.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400 bg-slate-50/50 rounded-2xl border border-dashed border-slate-200 space-y-2">
              <p>{formatBengaliDate(selectedDailyDate)} তারিখে কোনো ডেলিভারি চালান বা বিক্রয় সম্পন্ন হয়নি।</p>
              {canEditBusiness && onOpenDailyDispatch && (
                <button
                  type="button"
                  onClick={onOpenDailyDispatch}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl text-xs transition"
                >
                  + এই দিনের ডেলিভারি খাতা তৈরি করুন
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="bg-slate-900 text-white text-[11px]">
                    <th className="p-3 text-center w-10">#</th>
                    <th className="p-3">চালান নং ও ভ্যান</th>
                    <th className="p-3">গ্রাহক / বিবরণ</th>
                    <th className="p-3 text-center">কার্টন (ডেলিভারি / ফেরত / বিক্রি)</th>
                    <th className="p-3 text-right">মোট বিল</th>
                    <th className="p-3 text-right">ক্যাশ আদায়</th>
                    <th className="p-3 text-right">বকেয়া বাকী</th>
                    <th className="p-3 text-center">অ্যাকশন</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredInvoices.map((inv, idx) => {
                    const delivCartons = (inv.items || []).reduce(
                      (s, it) => s + (it.deliveryQty !== undefined ? it.deliveryQty : it.cartonQty),
                      0
                    );
                    const retCartons = (inv.items || []).reduce(
                      (s, it) => s + (it.returnQty !== undefined ? it.returnQty : (it.returnedQty || 0)),
                      0
                    );
                    const soldCartons = (inv.items || []).reduce((s, it) => s + it.cartonQty, 0);

                    return (
                      <tr key={inv.id} className="hover:bg-slate-50 transition">
                        <td className="p-3 text-center font-mono text-slate-400">
                          {toBengaliNumber(idx + 1)}
                        </td>
                        <td className="p-3 font-medium">
                          <span className="font-mono font-bold text-slate-900 block">
                            {inv.invoiceNumber}
                          </span>
                          <span className="text-[11px] text-slate-500">
                            {inv.vanName || inv.deliveryStaffName || 'ভ্যান ১'}
                          </span>
                        </td>
                        <td className="p-3 text-slate-700">
                          {inv.customerShop || 'মার্কেট ডেলিভারি'}
                        </td>
                        <td className="p-3 text-center font-mono">
                          <span className="font-bold text-amber-950">{toBengaliNumber(delivCartons)}</span>
                          <span className="text-slate-400 mx-1">/</span>
                          <span className="font-bold text-rose-700">{toBengaliNumber(retCartons)}</span>
                          <span className="text-slate-400 mx-1">/</span>
                          <span className="font-black text-emerald-800 bg-emerald-100 px-1.5 py-0.5 rounded">
                            {toBengaliNumber(soldCartons)}
                          </span>
                        </td>
                        <td className="p-3 text-right font-black text-slate-900">
                          {formatBDT(inv.netTotal || inv.grossTotal)}
                        </td>
                        <td className="p-3 text-right font-bold text-emerald-700">
                          {formatBDT(inv.paidAmount || 0)}
                        </td>
                        <td className="p-3 text-right font-bold text-rose-600">
                          {formatBDT(inv.dueAmount || 0)}
                        </td>
                        <td className="p-3 text-center">
                          {onPrintInvoice && (
                            <button
                              type="button"
                              onClick={() => onPrintInvoice(inv)}
                              className="px-2.5 py-1 text-xs font-bold text-slate-900 bg-amber-400 hover:bg-amber-300 rounded-lg transition shadow-xs cursor-pointer"
                              title="প্রিন্ট ভাউচার খুলুন"
                            >
                              প্রিন্ট ভাউচার
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="bg-slate-100 font-black border-t-2 border-slate-300 text-slate-900">
                    <td colSpan={4} className="p-3 text-right">
                      দিনের সর্বমোট যোগফল:
                    </td>
                    <td className="p-3 text-right text-slate-950 font-black">
                      {formatBDT(periodNetSales)}
                    </td>
                    <td className="p-3 text-right text-emerald-800 font-black">
                      {formatBDT(periodCashPaid)}
                    </td>
                    <td className="p-3 text-right text-rose-700 font-black">
                      {formatBDT(periodDueAmount)}
                    </td>
                    <td></td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>
      )}

      {/* DETAILED BREAKDOWNS AREA (MONTHLY / WEEKLY / DATE-WISE) */}
      {activeBreakdownView === 'monthly' && (
        <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div>
              <h3 className="font-bold text-slate-900 text-base flex items-center gap-2">
                <BarChart3 className="w-5 h-5 text-amber-500" />
                <span>১২ মাসের মাসিক বিক্রয় সামারি ({toBengaliNumber(selectedYear)} সাল)</span>
              </h3>
              <p className="text-xs text-slate-500">
                প্রতি মাসের নিট বিক্রয়, ক্যাশ আদায়, বকেয়া বাকী ও পরিচালন খরচের স্বয়ংক্রিয় সারাংশ
              </p>
            </div>
            <span className="text-xs font-bold text-slate-700 bg-slate-100 px-3 py-1 rounded-xl">
              মোট চালান: {toBengaliNumber(filteredInvoices.length)} টি
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                  <th className="p-3">মাস</th>
                  <th className="p-3 text-center">চালান সংখ্যা</th>
                  <th className="p-3 text-right">কার্টন বিক্রি</th>
                  <th className="p-3 text-right">মোট নিট বিক্রয়</th>
                  <th className="p-3 text-right">নগদ আদায়</th>
                  <th className="p-3 text-right">বকেয়া বাকী</th>
                  <th className="p-3 text-right">খরচ ও ক্ষতি</th>
                  <th className="p-3 text-right">নিট উদ্বৃত্ত</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {monthlyData.map((m) => (
                  <tr
                    key={m.monthIndex}
                    className={`hover:bg-slate-50/70 transition ${
                      m.monthIndex === currentMonth && selectedYear === currentYear
                        ? 'bg-amber-50/40 font-semibold'
                        : ''
                    }`}
                  >
                    <td className="p-3 font-bold text-slate-900 flex items-center gap-1.5">
                      <span>{m.monthName}</span>
                      {m.monthIndex === currentMonth && selectedYear === currentYear && (
                        <span className="text-[10px] bg-amber-200 text-amber-900 px-1.5 py-0.2 rounded-full">
                          চলতি মাস
                        </span>
                      )}
                    </td>
                    <td className="p-3 text-center text-slate-600">
                      {toBengaliNumber(m.invoiceCount)}
                    </td>
                    <td className="p-3 text-right font-medium text-slate-700">
                      {formatCartons(m.cartonsSold)}
                    </td>
                    <td className="p-3 text-right font-black text-emerald-700">
                      {formatBDT(m.totalSales)}
                    </td>
                    <td className="p-3 text-right font-bold text-blue-700">
                      {formatBDT(m.cashPaid)}
                    </td>
                    <td className="p-3 text-right font-bold text-rose-600">
                      {formatBDT(m.dueAmount)}
                    </td>
                    <td className="p-3 text-right text-slate-600">
                      {formatBDT(m.expenses + m.damages)}
                    </td>
                    <td className="p-3 text-right font-black text-slate-900">
                      {formatBDT(m.netSurplus)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-slate-100 text-slate-900 font-black border-t-2 border-slate-300">
                  <td className="p-3">বাৎসরিক মোট যোগফল</td>
                  <td className="p-3 text-center">{toBengaliNumber(filteredInvoices.length)} টি</td>
                  <td className="p-3 text-right">{formatCartons(periodCartonsSold)}</td>
                  <td className="p-3 text-right text-emerald-800">{formatBDT(periodNetSales)}</td>
                  <td className="p-3 text-right text-blue-800">{formatBDT(periodCashPaid)}</td>
                  <td className="p-3 text-right text-rose-700">{formatBDT(periodDueAmount)}</td>
                  <td className="p-3 text-right">{formatBDT(periodExpenses + periodDamagesCost)}</td>
                  <td className="p-3 text-right text-purple-900">{formatBDT(periodEstimatedSurplus)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {activeBreakdownView === 'weekly' && (
        <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div>
              <h3 className="font-bold text-slate-900 text-base flex items-center gap-2">
                <CalendarDays className="w-5 h-5 text-amber-500" />
                <span>সাপ্তাহিক বিক্রয় সামারি ({formatBengaliDate(selectedWeekDate)}-এর সপ্তাহ)</span>
              </h3>
              <p className="text-xs text-slate-500">
                সপ্তাহের ৭ দিনের প্রতিদিনের ডেলিভারি কার্টন, ক্যাশ আদায় ও বকেয়ার বিবরণী
              </p>
            </div>
            <input
              type="date"
              value={selectedWeekDate}
              onChange={(e) => setSelectedWeekDate(e.target.value)}
              className="px-3 py-1 border border-slate-300 rounded-xl text-xs font-bold"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-3">
            {weeklyDaysData.map((day) => (
              <div
                key={day.dateStr}
                className={`p-3.5 rounded-2xl border text-xs space-y-2 transition ${
                  day.dateStr === todayIso
                    ? 'border-amber-400 bg-amber-50/60 shadow-sm ring-2 ring-amber-400/30'
                    : 'border-slate-200 bg-slate-50/50 hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center justify-between border-b border-slate-200 pb-1.5">
                  <span className="font-bold text-slate-900">{day.dayName}</span>
                  <span className="text-[11px] text-slate-500 font-mono">
                    {toBengaliNumber(day.dayNumber)} {day.monthName.slice(0, 3)}
                  </span>
                </div>
                <div className="space-y-1">
                  <div className="text-[11px] text-slate-500 flex justify-between">
                    <span>বিক্রয়:</span>
                    <strong className="text-emerald-700 font-bold">{formatBDT(day.sales)}</strong>
                  </div>
                  <div className="text-[11px] text-slate-500 flex justify-between">
                    <span>আদায়:</span>
                    <strong className="text-blue-700 font-bold">{formatBDT(day.paid)}</strong>
                  </div>
                  <div className="text-[11px] text-slate-500 flex justify-between">
                    <span>বাকী:</span>
                    <strong className="text-rose-600 font-bold">{formatBDT(day.due)}</strong>
                  </div>
                  <div className="text-[11px] text-slate-500 flex justify-between">
                    <span>কার্টন:</span>
                    <strong className="text-slate-800">{formatCartons(day.cartons)}</strong>
                  </div>
                </div>
                <div className="pt-1.5 border-t border-slate-200 text-[10px] text-slate-400 text-center">
                  চালান: {toBengaliNumber(day.invoiceCount)} টি
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {activeBreakdownView === 'datewise' && (
        <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div>
              <h3 className="font-bold text-slate-900 text-base flex items-center gap-2">
                <Clock className="w-5 h-5 text-amber-500" />
                <span>তারিখভিত্তিক ডেলিভারি খাতা ও চালান তালিকা</span>
              </h3>
              <p className="text-xs text-slate-500">
                {formatBengaliDate(customStartDate)} হতে {formatBengaliDate(customEndDate)} তারিখের সমস্ত
                চালান
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <input
                type="date"
                value={customStartDate}
                onChange={(e) => setCustomStartDate(e.target.value)}
                className="px-2.5 py-1 border rounded-lg font-bold"
              />
              <span>থেকে</span>
              <input
                type="date"
                value={customEndDate}
                onChange={(e) => setCustomEndDate(e.target.value)}
                className="px-2.5 py-1 border rounded-lg font-bold"
              />
            </div>
          </div>

          {filteredInvoices.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">
              এই তারিখের পরিসরে কোনো ডেলিভারি চালান বা ইনভয়েস নেই।
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                    <th className="p-3">তারিখ</th>
                    <th className="p-3">চালান নং / বিবরণ</th>
                    <th className="p-3">ভ্যান / এসআর</th>
                    <th className="p-3 text-right">গ্রস মোট</th>
                    <th className="p-3 text-right">কমিশন</th>
                    <th className="p-3 text-right">নিট প্রদেয়</th>
                    <th className="p-3 text-right">নগদ আদায়</th>
                    <th className="p-3 text-right">বকেয়া বাকী</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredInvoices.map((inv) => (
                    <tr key={inv.id} className="hover:bg-slate-50">
                      <td className="p-3 font-medium text-slate-700">
                        {formatBengaliDate(inv.deliveryDate || inv.createdAt)}
                      </td>
                      <td className="p-3">
                        <span className="font-mono font-bold text-slate-900 block">
                          {inv.invoiceNumber}
                        </span>
                        <span className="text-[11px] text-slate-500">
                          {inv.customerShop || 'মার্কেট ডেলিভারি'}
                        </span>
                      </td>
                      <td className="p-3 text-slate-600">
                        {inv.vanName || inv.deliveryStaffName || 'ভ্যান ১'}
                      </td>
                      <td className="p-3 text-right font-medium">
                        {formatBDT(inv.grossTotal || inv.netTotal)}
                      </td>
                      <td className="p-3 text-right text-rose-600">
                        {formatBDT(inv.commissionAmount || 0)}
                      </td>
                      <td className="p-3 text-right font-black text-emerald-700">
                        {formatBDT(inv.netAfterReturns ?? inv.netTotal)}
                      </td>
                      <td className="p-3 text-right font-bold text-blue-700">
                        {formatBDT(inv.paidAmount || 0)}
                      </td>
                      <td className="p-3 text-right font-bold text-rose-600">
                        {formatBDT(inv.dueAmount || 0)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* MAIN TWO-COLUMN SECTION: LOW STOCK & RECENT INVOICES */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Low Stock Alerts */}
        <div className="bg-white rounded-3xl p-5 border border-slate-200 shadow-sm space-y-4">
          <div className="flex items-center justify-between border-b pb-3">
            <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-500" />
              <span>কম কার্টন স্টক সতর্কবার্তা</span>
            </h3>
            <span className="text-xs bg-amber-100 text-amber-800 font-bold px-2 py-0.5 rounded-full">
              {toBengaliNumber(lowStockProducts.length)} টি আইটেম
            </span>
          </div>

          {lowStockProducts.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500 flex flex-col items-center gap-2">
              <CheckCircle2 className="w-8 h-8 text-emerald-500" />
              <span>সকল সফট ড্রিংকের পর্যাপ্ত কার্টন স্টক রয়েছে।</span>
            </div>
          ) : (
            <div className="space-y-2.5">
              {lowStockProducts.slice(0, 5).map((p) => (
                <div
                  key={p.id}
                  className="p-3 bg-amber-50/70 rounded-2xl border border-amber-200 flex items-center justify-between text-xs"
                >
                  <div>
                    <h4 className="font-bold text-slate-900">{p.name}</h4>
                    <p className="text-[11px] text-slate-500">{p.sizeVariant}</p>
                  </div>
                  <div className="text-right">
                    <span className="text-rose-600 font-black text-sm">
                      {formatCartons(p.stockCartons)}
                    </span>
                    <p className="text-[10px] text-slate-400">
                      সতর্কতা: {toBengaliNumber(p.minAlertStock)} কা.
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}

          <button
            onClick={() => setActiveTab('products')}
            className="w-full py-2.5 text-center text-xs font-bold text-amber-800 bg-amber-50 hover:bg-amber-100 rounded-xl transition"
          >
            সকল পণ্যের ইনভেন্টরি দেখুন →
          </button>
        </div>

        {/* Recent Invoices / Delivery Sheets */}
        <div className="lg:col-span-2 bg-white rounded-3xl p-5 border border-slate-200 shadow-sm space-y-4">
          <div className="flex items-center justify-between border-b pb-3">
            <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
              <FileText className="w-4 h-4 text-amber-500" />
              <span>সাম্প্রতিক বিক্রয় ও ডেলিভারি চালানসমূহ</span>
            </h3>
            <button
              onClick={() => setActiveTab('invoices')}
              className="text-xs text-amber-700 font-semibold hover:underline"
            >
              সবগুলো দেখুন ({toBengaliNumber(invoices.length)}) →
            </button>
          </div>

          {invoices.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-400 space-y-3">
              <Package className="w-10 h-10 mx-auto text-slate-300" />
              <p>এখনও কোনো বিক্রয় চালান এন্ট্রি করা হয়নি।</p>
              {canEditBusiness && onOpenDailyDispatch && (
                <button
                  onClick={onOpenDailyDispatch}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl text-xs inline-flex items-center gap-1.5"
                >
                  <Truck className="w-3.5 h-3.5" />
                  <span>প্রথম ডেলিভারি খাতা শুরু করুন</span>
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-2.5">
              {invoices.slice(0, 5).map((inv) => (
                <div
                  key={inv.id}
                  className="p-3.5 rounded-2xl border border-slate-100 bg-slate-50/70 hover:bg-slate-50 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-slate-900">
                        {inv.invoiceNumber}
                      </span>
                      <span className="text-slate-700 font-semibold">
                        {inv.customerShop || inv.note || 'মার্কেট ডেলিভারি চালান'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      {formatBengaliDate(inv.deliveryDate || inv.createdAt)} |{' '}
                      {inv.vanName || inv.deliveryStaffName || 'ভ্যান ১'}
                    </p>
                  </div>

                  <div className="text-right">
                    <span className="font-black text-slate-900 text-sm block">
                      {formatBDT(inv.netAfterReturns || inv.netTotal)}
                    </span>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full inline-block mt-0.5 ${
                        inv.status === 'paid'
                          ? 'bg-emerald-100 text-emerald-800'
                          : inv.status === 'partial'
                          ? 'bg-blue-100 text-blue-800'
                          : 'bg-rose-100 text-rose-800'
                      }`}
                    >
                      {inv.status === 'paid'
                        ? 'পরিশোধিত'
                        : inv.status === 'partial'
                        ? 'আংশিক'
                        : 'বকেয়া'}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
