import React, { useMemo, useState } from 'react';
import {
  Percent,
  Search,
  Calendar,
  Printer,
  X,
  FileText,
  TrendingDown,
  RotateCcw,
} from 'lucide-react';
import { Invoice } from '../types';
import {
  formatBDT,
  formatBengaliDate,
  toBengaliNumber,
  isInvoiceDraft,
} from '../utils/bengaliUtils';
import { toDateKey } from '../utils/dailyLedgerUtils';

interface DiscountCommissionReportProps {
  invoices: Invoice[];
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export const DiscountCommissionReport: React.FC<DiscountCommissionReportProps> = ({
  invoices,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [singleDate, setSingleDate] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [selectedMonth, setSelectedMonth] = useState('');
  const [showPrintView, setShowPrintView] = useState(false);

  React.useEffect(() => {
    if (!showPrintView) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowPrintView(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showPrintView]);

  // Exclude draft chalans completely
  const confirmedInvoices = useMemo(
    () =>
      invoices
        .filter((inv) => !isInvoiceDraft(inv))
        .map((inv) => {
          const discountAmount = round2(
            Number(inv.totalCommission ?? inv.totalDiscount ?? 0) || 0
          );
          const dateKey = toDateKey(inv.deliveryDate || inv.createdAt);
          return {
            invoice: inv,
            dateKey,
            grossTotal: round2(Number(inv.grossTotal) || 0),
            discountAmount,
            netTotal: round2(Number(inv.netAfterReturns ?? inv.netTotal) || 0),
          };
        }),
    [invoices]
  );

  // Lifetime total discount / commission given to date
  const lifetimeStats = useMemo(() => {
    const totalDiscount = round2(
      confirmedInvoices.reduce((s, r) => s + r.discountAmount, 0)
    );
    const totalGross = round2(
      confirmedInvoices.reduce((s, r) => s + r.grossTotal, 0)
    );
    const discountedCount = confirmedInvoices.filter(
      (r) => r.discountAmount > 0
    ).length;
    return {
      totalDiscount,
      totalGross,
      discountedCount,
      avgRate: totalGross > 0 ? round2((totalDiscount / totalGross) * 100) : 0,
    };
  }, [confirmedInvoices]);

  // Available months for month dropdown
  const availableMonths = useMemo(() => {
    const set = new Set<string>();
    for (const r of confirmedInvoices) {
      if (r.dateKey.length >= 7) set.add(r.dateKey.slice(0, 7));
    }
    return Array.from(set).sort().reverse();
  }, [confirmedInvoices]);

  const formatMonthLabel = (ym: string) => {
    const [y, m] = ym.split('-');
    const months = [
      'জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন',
      'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর',
    ];
    const idx = parseInt(m, 10) - 1;
    return `${months[idx] || m}, ${toBengaliNumber(y)}`;
  };

  // Filtered invoices
  const filteredRows = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return confirmedInvoices
      .filter((r) => {
        if (singleDate && r.dateKey !== singleDate) return false;
        if (!singleDate && selectedMonth && !r.dateKey.startsWith(selectedMonth)) return false;
        if (!singleDate && startDate && r.dateKey < startDate) return false;
        if (!singleDate && endDate && r.dateKey > endDate) return false;
        if (q) {
          const inv = r.invoice;
          const matches =
            (inv.invoiceNumber || '').toLowerCase().includes(q) ||
            (inv.vanName || '').toLowerCase().includes(q) ||
            (inv.customerShop || '').toLowerCase().includes(q) ||
            (inv.customerName || '').toLowerCase().includes(q);
          if (!matches) return false;
        }
        return true;
      })
      .sort((a, b) => (b.dateKey || '').localeCompare(a.dateKey || ''));
  }, [confirmedInvoices, searchTerm, singleDate, selectedMonth, startDate, endDate]);

  const filteredStats = useMemo(() => {
    const totalDiscount = round2(
      filteredRows.reduce((s, r) => s + r.discountAmount, 0)
    );
    const totalGross = round2(
      filteredRows.reduce((s, r) => s + r.grossTotal, 0)
    );
    const totalNet = round2(
      filteredRows.reduce((s, r) => s + r.netTotal, 0)
    );
    const discountedCount = filteredRows.filter((r) => r.discountAmount > 0).length;
    const avgPerChalan =
      discountedCount > 0 ? round2(totalDiscount / discountedCount) : 0;
    const avgRate = totalGross > 0 ? round2((totalDiscount / totalGross) * 100) : 0;
    return {
      totalDiscount,
      totalGross,
      totalNet,
      totalChalans: filteredRows.length,
      discountedCount,
      avgPerChalan,
      avgRate,
    };
  }, [filteredRows]);

  // Date-wise aggregation (respects search, month & range filters, ignores singleDate so user can click between dates easily)
  const dateWiseSummary = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const map = new Map<
      string,
      { date: string; chalanCount: number; discountedCount: number; grossTotal: number; discountTotal: number; netTotal: number }
    >();

    for (const r of confirmedInvoices) {
      if (!r.dateKey) continue;
      if (selectedMonth && !r.dateKey.startsWith(selectedMonth)) continue;
      if (startDate && r.dateKey < startDate) continue;
      if (endDate && r.dateKey > endDate) continue;
      if (q) {
        const inv = r.invoice;
        const matches =
          (inv.invoiceNumber || '').toLowerCase().includes(q) ||
          (inv.vanName || '').toLowerCase().includes(q) ||
          (inv.customerShop || '').toLowerCase().includes(q) ||
          (inv.customerName || '').toLowerCase().includes(q);
        if (!matches) continue;
      }

      const cur = map.get(r.dateKey) || {
        date: r.dateKey,
        chalanCount: 0,
        discountedCount: 0,
        grossTotal: 0,
        discountTotal: 0,
        netTotal: 0,
      };
      cur.chalanCount += 1;
      if (r.discountAmount > 0) cur.discountedCount += 1;
      cur.grossTotal = round2(cur.grossTotal + r.grossTotal);
      cur.discountTotal = round2(cur.discountTotal + r.discountAmount);
      cur.netTotal = round2(cur.netTotal + r.netTotal);
      map.set(r.dateKey, cur);
    }

    return Array.from(map.values()).sort((a, b) => b.date.localeCompare(a.date));
  }, [confirmedInvoices, searchTerm, selectedMonth, startDate, endDate]);

  const hasActiveFilters = Boolean(
    searchTerm || singleDate || startDate || endDate || selectedMonth
  );

  const resetFilters = () => {
    setSearchTerm('');
    setSingleDate('');
    setStartDate('');
    setEndDate('');
    setSelectedMonth('');
  };

  const filterDescription = singleDate
    ? `তারিখ: ${formatBengaliDate(singleDate)}`
    : startDate || endDate
    ? `সময়কাল: ${startDate ? formatBengaliDate(startDate) : 'শুরু'} থেকে ${endDate ? formatBengaliDate(endDate) : 'আজ'}`
    : selectedMonth
    ? `মাস: ${formatMonthLabel(selectedMonth)}`
    : 'সকল সময় (শুরু থেকে আজ পর্যন্ত)';

  return (
    <>
      <div className={showPrintView ? 'space-y-6 print:hidden' : 'space-y-6'}>
        {/* Header Bar */}
        <div className="bg-white p-4 sm:p-5 rounded-2xl shadow-sm border border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg sm:text-xl font-bold text-slate-900 flex items-center gap-2">
              <Percent className="w-5 h-5 text-amber-500" />
              <span>ডিসকাউন্ট / কমিশন হিসাব ও তারিখভিত্তিক রিপোর্ট</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              সকল কনফার্মড চালানে এখন পর্যন্ত মোট প্রদত্ত ডিসকাউন্ট ও কমিশনের পূর্ণাঙ্গ হিসাব (খসড়া চালান বাদে)
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowPrintView(true)}
            className="flex items-center gap-1.5 px-4 py-2 bg-slate-900 hover:bg-slate-800 text-amber-400 font-bold rounded-xl text-xs sm:text-sm shadow-sm transition cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>রিপোর্ট প্রিন্ট করুন</span>
          </button>
        </div>

        {/* Lifetime Hero Banner */}
        <div className="bg-gradient-to-r from-amber-600 via-amber-700 to-rose-700 rounded-2xl p-5 text-white shadow-md flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <span className="text-xs font-bold uppercase tracking-wider text-amber-100 flex items-center gap-1.5">
              <TrendingDown className="w-4 h-4" />
              <span>এখন পর্যন্ত মোট ডিসকাউন্ট / কমিশন</span>
            </span>
            <div className="text-3xl sm:text-4xl font-black tracking-tight">
              {formatBDT(lifetimeStats.totalDiscount)}
            </div>
            <p className="text-xs text-amber-100">
              মোট {toBengaliNumber(lifetimeStats.discountedCount)} টি চালানে গড় কমিশন হার:{' '}
              <strong>{toBengaliNumber(lifetimeStats.avgRate)}%</strong> (মোট গ্রস বিক্রি: {formatBDT(lifetimeStats.totalGross)})
            </p>
          </div>
          <div className="bg-white/15 backdrop-blur-xs border border-white/25 rounded-2xl px-4 py-3 text-right">
            <span className="block text-[11px] text-amber-100">
              {hasActiveFilters ? 'ফিল্টারকৃত সময়ের মোট' : 'সর্বমোট নিট ডিসকাউন্ট'}
            </span>
            <strong className="text-xl sm:text-2xl font-black">
              {formatBDT(filteredStats.totalDiscount)}
            </strong>
            <span className="block text-[10px] text-amber-100 mt-0.5">
              {toBengaliNumber(filteredStats.discountedCount)} টি চালানে
            </span>
          </div>
        </div>

        {/* 4 Summary Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="bg-white p-4 rounded-2xl border border-amber-200 shadow-xs">
            <span className="text-slate-500 block text-[11px]">নির্বাচিত সময়ের ডিসকাউন্ট / কমিশন</span>
            <strong className="text-lg sm:text-xl font-black text-amber-700 mt-1 block">
              {formatBDT(filteredStats.totalDiscount)}
            </strong>
          </div>
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
            <span className="text-slate-500 block text-[11px]">ডিসকাউন্টযুক্ত চালান সংখ্যা</span>
            <strong className="text-lg sm:text-xl font-black text-slate-900 mt-1 block">
              {toBengaliNumber(filteredStats.discountedCount)}{' '}
              <span className="text-xs font-semibold text-slate-500">
                / {toBengaliNumber(filteredStats.totalChalans)} টি
              </span>
            </strong>
          </div>
          <div className="bg-white p-4 rounded-2xl border border-emerald-200 shadow-xs">
            <span className="text-slate-500 block text-[11px]">চালানপ্রতি গড় কমিশন</span>
            <strong className="text-lg sm:text-xl font-black text-emerald-700 mt-1 block">
              {formatBDT(filteredStats.avgPerChalan)}
            </strong>
          </div>
          <div className="bg-white p-4 rounded-2xl border border-indigo-200 shadow-xs">
            <span className="text-slate-500 block text-[11px]">গড় কমিশন শতকরা হার</span>
            <strong className="text-lg sm:text-xl font-black text-indigo-800 mt-1 block">
              {toBengaliNumber(filteredStats.avgRate)}%
            </strong>
          </div>
        </div>

        {/* Filters */}
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="relative lg:col-span-2">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="চালান নং, DSR/ভ্যান বা দোকানের নাম খুঁজুন..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:ring-2 focus:ring-amber-500"
              />
            </div>

            <div>
              <label className="text-[10px] font-bold text-slate-500 block mb-0.5">একক তারিখ</label>
              <input
                type="date"
                value={singleDate}
                onChange={(e) => {
                  setSingleDate(e.target.value);
                  if (e.target.value) {
                    setSelectedMonth('');
                    setStartDate('');
                    setEndDate('');
                  }
                }}
                className="w-full p-2 bg-slate-50 border border-slate-300 rounded-xl font-semibold"
              />
            </div>

            <div>
              <label className="text-[10px] font-bold text-slate-500 block mb-0.5">মাস অনুযায়ী</label>
              <select
                value={selectedMonth}
                onChange={(e) => {
                  setSelectedMonth(e.target.value);
                  if (e.target.value) {
                    setSingleDate('');
                    setStartDate('');
                    setEndDate('');
                  }
                }}
                className="w-full p-2 bg-slate-50 border border-slate-300 rounded-xl font-semibold"
              >
                <option value="">সকল মাস</option>
                {availableMonths.map((ym) => (
                  <option key={ym} value={ym}>
                    {formatMonthLabel(ym)}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-end">
              {hasActiveFilters ? (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="w-full flex items-center justify-center gap-1.5 px-3 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold rounded-xl transition cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>ফিল্টার রিসেট</span>
                </button>
              ) : (
                <div className="w-full text-center text-[11px] text-slate-400 py-2">
                  সকল তারিখ দেখানো হচ্ছে
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-slate-100">
            <div>
              <label className="text-[10px] font-bold text-slate-500 block mb-0.5">শুরুর তারিখ (Range)</label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => {
                  setStartDate(e.target.value);
                  setSingleDate('');
                  setSelectedMonth('');
                }}
                className="w-full p-2 bg-slate-50 border border-slate-300 rounded-xl"
              />
            </div>
            <div>
              <label className="text-[10px] font-bold text-slate-500 block mb-0.5">শেষ তারিখ (Range)</label>
              <input
                type="date"
                value={endDate}
                onChange={(e) => {
                  setEndDate(e.target.value);
                  setSingleDate('');
                  setSelectedMonth('');
                }}
                className="w-full p-2 bg-slate-50 border border-slate-300 rounded-xl"
              />
            </div>
            <div className="sm:col-span-2 flex items-end">
              <div className="w-full px-3 py-2 bg-amber-50 border border-amber-200 rounded-xl text-[11px] text-amber-950 font-semibold flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                <span>বর্তমান ভিউ: {filterDescription}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Date-wise Summary Table */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="px-4 py-3 bg-indigo-950 text-white flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs sm:text-sm font-bold flex items-center gap-2">
              <Calendar className="w-4 h-4 text-amber-400" />
              <span>তারিখভিত্তিক ডিসকাউন্ট / কমিশন সারসংক্ষেপ</span>
            </h3>
            <span className="text-[11px] text-indigo-200">
              যেকোনো তারিখে ক্লিক করলে নিচে ঐ দিনের চালানগুলো ফিল্টার হবে
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="bg-slate-100 text-slate-700 text-[11px] border-b border-slate-200">
                  <th className="p-2.5">তারিখ</th>
                  <th className="p-2.5 text-center">চালান সংখ্যা</th>
                  <th className="p-2.5 text-right">মোট গ্রস বিক্রি</th>
                  <th className="p-2.5 text-right text-amber-900 font-extrabold">ডিসকাউন্ট / কমিশন</th>
                  <th className="p-2.5 text-center">কমিশন %</th>
                  <th className="p-2.5 text-right">নিট বিক্রি</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {dateWiseSummary.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-6 text-center text-slate-400">
                      কোনো তারিখভিত্তিক তথ্য পাওয়া যায়নি।
                    </td>
                  </tr>
                ) : (
                  dateWiseSummary.map((day) => {
                    const isSelected = singleDate === day.date;
                    const rate =
                      day.grossTotal > 0
                        ? round2((day.discountTotal / day.grossTotal) * 100)
                        : 0;
                    return (
                      <tr
                        key={day.date}
                        onClick={() =>
                          setSingleDate((prev) => (prev === day.date ? '' : day.date))
                        }
                        className={`cursor-pointer transition ${
                          isSelected
                            ? 'bg-amber-50 ring-1 ring-inset ring-amber-400 font-bold'
                            : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="p-2.5 font-semibold text-slate-900 whitespace-nowrap">
                          {formatBengaliDate(day.date)}
                          {isSelected && (
                            <span className="ml-2 text-[10px] bg-amber-500 text-slate-950 px-1.5 py-0.5 rounded-full font-bold">
                              নির্বাচিত
                            </span>
                          )}
                        </td>
                        <td className="p-2.5 text-center font-mono text-slate-700">
                          {toBengaliNumber(day.chalanCount)} টি
                        </td>
                        <td className="p-2.5 text-right text-slate-800">
                          {formatBDT(day.grossTotal)}
                        </td>
                        <td className="p-2.5 text-right font-extrabold text-amber-800 bg-amber-50/40">
                          {formatBDT(day.discountTotal)}
                        </td>
                        <td className="p-2.5 text-center text-indigo-800 font-semibold">
                          {toBengaliNumber(rate)}%
                        </td>
                        <td className="p-2.5 text-right font-bold text-emerald-800">
                          {formatBDT(day.netTotal)}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
              {dateWiseSummary.length > 0 && (
                <tfoot>
                  <tr className="bg-slate-100 font-extrabold border-t-2 border-slate-300 text-slate-900">
                    <td className="p-2.5 text-right">মোট:</td>
                    <td className="p-2.5 text-center font-mono">
                      {toBengaliNumber(
                        dateWiseSummary.reduce((s, d) => s + d.chalanCount, 0)
                      )}{' '}
                      টি
                    </td>
                    <td className="p-2.5 text-right">
                      {formatBDT(
                        dateWiseSummary.reduce((s, d) => s + d.grossTotal, 0)
                      )}
                    </td>
                    <td className="p-2.5 text-right text-amber-900 bg-amber-100/70">
                      {formatBDT(
                        dateWiseSummary.reduce((s, d) => s + d.discountTotal, 0)
                      )}
                    </td>
                    <td className="p-2.5 text-center text-indigo-800">
                      {toBengaliNumber(
                        (() => {
                          const g = dateWiseSummary.reduce((s, d) => s + d.grossTotal, 0);
                          const dis = dateWiseSummary.reduce((s, d) => s + d.discountTotal, 0);
                          return g > 0 ? round2((dis / g) * 100) : 0;
                        })()
                      )}
                      %
                    </td>
                    <td className="p-2.5 text-right text-emerald-800">
                      {formatBDT(
                        dateWiseSummary.reduce((s, d) => s + d.netTotal, 0)
                      )}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </div>

        {/* Chalan-wise Detailed Table */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="px-4 py-3 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs sm:text-sm font-bold flex items-center gap-2">
              <FileText className="w-4 h-4 text-amber-400" />
              <span>চালানভিত্তিক ডিসকাউন্ট / কমিশন বিস্তারিত তালিকা</span>
            </h3>
            <span className="text-[11px] text-amber-300 font-semibold">
              মোট {toBengaliNumber(filteredRows.length)} টি চালান
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="bg-slate-100 text-slate-700 text-[11px] border-b border-slate-200">
                  <th className="p-2.5">তারিখ</th>
                  <th className="p-2.5">চালান নং</th>
                  <th className="p-2.5">ভ্যান / DSR / দোকান</th>
                  <th className="p-2.5 text-right">গ্রস বিক্রি</th>
                  <th className="p-2.5 text-right text-amber-900 font-extrabold">ডিসকাউন্ট / কমিশন</th>
                  <th className="p-2.5 text-center">হার (%)</th>
                  <th className="p-2.5 text-right">নিট বিল</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredRows.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-6 text-center text-slate-400">
                      এই ফিল্টারে কোনো চালান পাওয়া যায়নি।
                    </td>
                  </tr>
                ) : (
                  filteredRows.map((row) => {
                    const rate =
                      row.grossTotal > 0
                        ? round2((row.discountAmount / row.grossTotal) * 100)
                        : 0;
                    return (
                      <tr key={row.invoice.id} className="hover:bg-slate-50">
                        <td className="p-2.5 whitespace-nowrap text-slate-700">
                          {formatBengaliDate(row.dateKey)}
                        </td>
                        <td className="p-2.5 font-mono font-bold text-slate-900">
                          {row.invoice.invoiceNumber}
                        </td>
                        <td className="p-2.5 font-medium text-slate-800">
                          {row.invoice.vanName || row.invoice.customerShop}
                        </td>
                        <td className="p-2.5 text-right text-slate-700">
                          {formatBDT(row.grossTotal)}
                        </td>
                        <td className="p-2.5 text-right font-extrabold text-amber-800 bg-amber-50/40">
                          {formatBDT(row.discountAmount)}
                        </td>
                        <td className="p-2.5 text-center text-indigo-800 font-semibold">
                          {toBengaliNumber(rate)}%
                        </td>
                        <td className="p-2.5 text-right font-bold text-emerald-800">
                          {formatBDT(row.netTotal)}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
              {filteredRows.length > 0 && (
                <tfoot>
                  <tr className="bg-slate-100 font-extrabold border-t-2 border-slate-300 text-slate-900">
                    <td colSpan={3} className="p-2.5 text-right">
                      সর্বমোট ({toBengaliNumber(filteredRows.length)} টি চালান):
                    </td>
                    <td className="p-2.5 text-right">{formatBDT(filteredStats.totalGross)}</td>
                    <td className="p-2.5 text-right text-amber-900 bg-amber-100/70">
                      {formatBDT(filteredStats.totalDiscount)}
                    </td>
                    <td className="p-2.5 text-center text-indigo-800">
                      {toBengaliNumber(filteredStats.avgRate)}%
                    </td>
                    <td className="p-2.5 text-right text-emerald-800">
                      {formatBDT(filteredStats.totalNet)}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </div>
      </div>

      {/* Printable Modal */}
      {showPrintView && (
        <div className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex flex-col items-center justify-start p-2 sm:p-6 overflow-y-auto print:p-0 print:bg-white print:static">
          <div className="sticky top-0 z-50 w-full max-w-4xl bg-slate-900 text-white px-4 py-3 rounded-2xl shadow-xl flex items-center justify-between gap-3 mb-3 border border-slate-700 print:hidden">
            <button
              type="button"
              onClick={() => setShowPrintView(false)}
              className="flex items-center gap-2 px-4 py-2 bg-rose-600 hover:bg-rose-500 text-white font-extrabold rounded-xl text-xs sm:text-sm cursor-pointer"
            >
              <span>←</span>
              <span>পেছনে ফিরে যান</span>
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="flex items-center gap-2 px-4 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold rounded-xl text-xs sm:text-sm cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>প্রিন্ট করুন</span>
              </button>
              <button
                type="button"
                onClick={() => setShowPrintView(false)}
                className="p-2 text-slate-300 hover:text-white rounded-xl bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          <div className="bg-white rounded-2xl shadow-2xl max-w-4xl w-full p-6 space-y-4 text-slate-900 print:shadow-none print:p-2">
            <div className="text-center border-b-2 border-slate-900 pb-3">
              <h1 className="text-2xl font-extrabold">আয়ান এন্টারপ্রাইজ</h1>
              <p className="text-xs font-semibold text-slate-700">
                ডিসকাউন্ট ও কমিশন রিপোর্ট ({filterDescription})
              </p>
              <p className="text-[11px] text-slate-500 mt-1">
                এখন পর্যন্ত মোট ডিসকাউন্ট/কমিশন: <strong>{formatBDT(lifetimeStats.totalDiscount)}</strong> | নির্বাচিত সময়ের মোট: <strong>{formatBDT(filteredStats.totalDiscount)}</strong>
              </p>
            </div>

            <table className="w-full text-xs text-left border-collapse border border-slate-300">
              <thead>
                <tr className="bg-slate-900 text-white text-[11px]">
                  <th className="p-2 border border-slate-700">তারিখ</th>
                  <th className="p-2 border border-slate-700">চালান নং</th>
                  <th className="p-2 border border-slate-700">ভ্যান / DSR / দোকান</th>
                  <th className="p-2 border border-slate-700 text-right">গ্রস বিক্রি</th>
                  <th className="p-2 border border-slate-700 text-right">ডিসকাউন্ট / কমিশন</th>
                  <th className="p-2 border border-slate-700 text-right">নিট বিল</th>
                </tr>
              </thead>
              <tbody>
                {filteredRows.map((row) => (
                  <tr key={row.invoice.id}>
                    <td className="p-2 border border-slate-200">{formatBengaliDate(row.dateKey)}</td>
                    <td className="p-2 border border-slate-200 font-mono font-bold">{row.invoice.invoiceNumber}</td>
                    <td className="p-2 border border-slate-200">{row.invoice.vanName || row.invoice.customerShop}</td>
                    <td className="p-2 border border-slate-200 text-right">{formatBDT(row.grossTotal)}</td>
                    <td className="p-2 border border-slate-200 text-right font-bold">{formatBDT(row.discountAmount)}</td>
                    <td className="p-2 border border-slate-200 text-right font-bold">{formatBDT(row.netTotal)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-slate-100 font-extrabold">
                  <td colSpan={3} className="p-2 border border-slate-300 text-right">
                    সর্বমোট:
                  </td>
                  <td className="p-2 border border-slate-300 text-right">{formatBDT(filteredStats.totalGross)}</td>
                  <td className="p-2 border border-slate-300 text-right">{formatBDT(filteredStats.totalDiscount)}</td>
                  <td className="p-2 border border-slate-300 text-right">{formatBDT(filteredStats.totalNet)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}
    </>
  );
};
