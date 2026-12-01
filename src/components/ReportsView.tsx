import React, { useState, useEffect } from 'react';
import {
  BarChart3,
  Download,
  Printer,
  Calendar,
  TrendingUp,
  TrendingDown,
  Info,
  DollarSign,
  Package,
  AlertTriangle,
  RotateCcw,
  Percent,
} from 'lucide-react';
import { ProfitLossReport } from '../types';
import { calculateProfitLoss } from '../services/reportService';
import { formatBDT, getLocalISODate } from '../utils/bengaliUtils';

export const ReportsView: React.FC = () => {
  const [period, setPeriod] = useState<'today' | 'month' | 'year' | 'all'>('month');
  const [report, setReport] = useState<ProfitLossReport | null>(null);
  const [loading, setLoading] = useState(true);

  const loadReport = async () => {
    setLoading(true);
    const now = new Date();
    const todayStr = getLocalISODate(now);
    const monthStart = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
    const yearStart = `${now.getFullYear()}-01-01`;

    let start: string | undefined;
    let label = 'চলতি মাস';

    if (period === 'today') {
      start = todayStr;
      label = 'আজকের হিসাব';
    } else if (period === 'month') {
      start = monthStart;
      label = 'চলতি মাসের হিসাব';
    } else if (period === 'year') {
      start = yearStart;
      label = 'চলতি বছরের হিসাব';
    } else {
      label = 'সর্বকালের সামগ্রিক হিসাব';
    }

    try {
      const res = await calculateProfitLoss(label, start);
      setReport(res);
    } catch (err) {
      console.error('Error calculating report:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadReport();
  }, [period]);

  const handleExportCSV = () => {
    if (!report) return;

    const rows = [
      ['বিবরণ', 'পরিমাণ (BDT ৳)'],
      ['হিসাবের সময়কাল', report.period],
      ['মোট গ্রস বিক্রয় (Gross Sales)', report.grossSales],
      ['মোট ছাড় (Total Discounts)', report.totalDiscounts],
      ['ফেরত ক্রেডিট সমন্বয় (Return Credits)', report.returnCredits],
      ['প্রকৃত নিট বিক্রয় (Net Sales)', report.netSales],
      ['বিক্রীত পণ্যের ভারিত গড় ক্রয়মূল্য (COGS - WAC)', report.cogs],
      ['মোট লাভ (Gross Profit)', report.grossProfit],
      ['পরিচালন খরচ (Operating Expenses)', report.operatingExpenses],
      ['ড্যামেজ ও নষ্ট ক্ষতি (Damages)', report.damageLosses],
      ['এসআর কমিশন (Staff Commissions)', report.staffCommissions],
      ['চূড়ান্ত নিট লাভ / ক্ষতি (Net Operating Profit)', report.netProfit],
      ['পদ্ধতি', report.costingMethodNote],
    ];

    const csvContent =
      'data:text/csv;charset=utf-8,\uFEFF' +
      rows.map((e) => e.map((cell) => `"${cell}"`).join(',')).join('\n');

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `Ayan_Enterprise_Report_${period}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handlePrint = () => {
    window.print();
  };

  if (loading || !report) {
    return (
      <div className="bg-white rounded-2xl p-12 text-center border border-slate-200">
        <div className="text-sm font-medium text-slate-600 animate-pulse">
          লাভ-ক্ষতি ও অডিট রিপোর্ট প্রস্তুত হচ্ছে...
        </div>
      </div>
    );
  }

  const isProfitable = report.netProfit >= 0;

  return (
    <div className="space-y-6">
      {/* Header & Filter Controls */}
      <div className="bg-white p-4 sm:p-5 rounded-2xl shadow-sm border border-slate-200 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg sm:text-xl font-bold text-slate-900 flex items-center gap-2">
            <BarChart3 className="w-5 h-5 text-amber-500" />
            লাভ-ক্ষতি বিবরণী ও অডিট রিপোর্ট (Profit & Loss Statement)
          </h2>
          <p className="text-xs text-slate-500">
            ভারিত গড় ব্যয় (Weighted Average Cost - WAC) পদ্ধতিতে ইনভেন্টরি ও মুনাফা বিশ্লেষণ
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Period Tabs */}
          <div className="inline-flex rounded-xl bg-slate-100 p-1 text-xs font-semibold">
            <button
              onClick={() => setPeriod('today')}
              className={`px-3 py-1.5 rounded-lg transition ${
                period === 'today' ? 'bg-amber-500 text-slate-950 shadow-xs' : 'text-slate-600'
              }`}
            >
              আজকে
            </button>
            <button
              onClick={() => setPeriod('month')}
              className={`px-3 py-1.5 rounded-lg transition ${
                period === 'month' ? 'bg-amber-500 text-slate-950 shadow-xs' : 'text-slate-600'
              }`}
            >
              চলতি মাস
            </button>
            <button
              onClick={() => setPeriod('year')}
              className={`px-3 py-1.5 rounded-lg transition ${
                period === 'year' ? 'bg-amber-500 text-slate-950 shadow-xs' : 'text-slate-600'
              }`}
            >
              চলতি বছর
            </button>
            <button
              onClick={() => setPeriod('all')}
              className={`px-3 py-1.5 rounded-lg transition ${
                period === 'all' ? 'bg-amber-500 text-slate-950 shadow-xs' : 'text-slate-600'
              }`}
            >
              সর্বমোট
            </button>
          </div>

          <button
            onClick={handleExportCSV}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-medium transition"
          >
            <Download className="w-3.5 h-3.5" />
            <span>CSV এক্সপোর্ট</span>
          </button>

          <button
            onClick={handlePrint}
            className="flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 text-slate-700 hover:bg-slate-100 rounded-xl text-xs font-medium transition"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>প্রিন্ট</span>
          </button>
        </div>
      </div>

      {/* Top Highlight Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Net Sales Card */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-1">
          <span className="text-xs font-semibold text-slate-500 flex items-center justify-between">
            <span>প্রকৃত নিট বিক্রয় (Net Sales)</span>
            <DollarSign className="w-4 h-4 text-emerald-600" />
          </span>
          <div className="text-2xl font-extrabold text-slate-900">
            {formatBDT(report.netSales)}
          </div>
          <p className="text-[11px] text-slate-400">
            গ্রস {formatBDT(report.grossSales)} বিয়োগ ছাড় ও ফেরত
          </p>
        </div>

        {/* COGS Card */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-1">
          <span className="text-xs font-semibold text-slate-500 flex items-center justify-between">
            <span>বিক্রীত পণ্যের ক্রয়মূল্য (COGS)</span>
            <Package className="w-4 h-4 text-blue-600" />
          </span>
          <div className="text-2xl font-extrabold text-blue-900">
            {formatBDT(report.cogs)}
          </div>
          <p className="text-[11px] text-slate-400">
            ভারিত গড় ক্রয়মূল্য (WAC) অনুযায়ী হিসাবকৃত
          </p>
        </div>

        {/* Gross Profit Card */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-1">
          <span className="text-xs font-semibold text-slate-500 flex items-center justify-between">
            <span>মোট লাভ (Gross Profit)</span>
            <TrendingUp className="w-4 h-4 text-emerald-600" />
          </span>
          <div className="text-2xl font-extrabold text-emerald-700">
            {formatBDT(report.grossProfit)}
          </div>
          <p className="text-[11px] text-slate-400">নিট বিক্রয় বিয়োগ বিক্রীত পণ্যের ক্রয়মূল্য</p>
        </div>

        {/* Net Operating Profit Card */}
        <div
          className={`p-5 rounded-2xl border shadow-sm space-y-1 ${
            isProfitable
              ? 'bg-emerald-50/70 border-emerald-300'
              : 'bg-rose-50/70 border-rose-300'
          }`}
        >
          <span className="text-xs font-bold text-slate-700 flex items-center justify-between">
            <span>চূড়ান্ত নিট পরিচালন লাভ / ক্ষতি</span>
            {isProfitable ? (
              <TrendingUp className="w-4 h-4 text-emerald-700" />
            ) : (
              <TrendingDown className="w-4 h-4 text-rose-700" />
            )}
          </span>
          <div
            className={`text-2xl font-black ${
              isProfitable ? 'text-emerald-800' : 'text-rose-800'
            }`}
          >
            {formatBDT(report.netProfit)}
          </div>
          <p className="text-[11px] text-slate-600">
            সকল পরিচালন খরচ, ড্যামেজ ও কমিশন বাদে
          </p>
        </div>
      </div>

      {/* Detailed Ledger Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-4">
        <h3 className="text-sm font-bold text-slate-900 border-b pb-2">
          {report.period} - আয় ও ব্যয়ের পূর্ণাঙ্গ বিবরণী
        </h3>

        <div className="space-y-3 text-xs sm:text-sm">
          {/* Revenue Section */}
          <div className="space-y-2">
            <h4 className="font-bold text-slate-700 uppercase tracking-wider text-[11px] text-slate-500">
              ১. বিক্রয় ও রাজস্ব (Revenue)
            </h4>
            <div className="flex justify-between py-1.5 border-b border-slate-100">
              <span>মোট গ্রস বিক্রয় (Gross Sales):</span>
              <span className="font-semibold text-slate-900">{formatBDT(report.grossSales)}</span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-slate-100 text-amber-700">
              <span>বাদ: বিক্রয় ছাড় (Line & Special Discounts):</span>
              <span className="font-semibold">- {formatBDT(report.totalDiscounts)}</span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-slate-100 text-rose-600">
              <span>বাদ: চালান ফেরত সমন্বয় (Invoice Return Credits):</span>
              <span className="font-semibold">- {formatBDT(report.returnCredits)}</span>
            </div>
            <div className="flex justify-between py-2 bg-slate-50 px-3 rounded-lg font-bold text-slate-900">
              <span>প্রকৃত নিট বিক্রয় (Net Sales):</span>
              <span className="text-emerald-700">{formatBDT(report.netSales)}</span>
            </div>
          </div>

          {/* COGS Section */}
          <div className="space-y-2 pt-2">
            <h4 className="font-bold text-slate-700 uppercase tracking-wider text-[11px] text-slate-500">
              ২. বিক্রীত পণ্যের উৎপাদন/ক্রয় ব্যয় (Cost of Goods Sold - COGS)
            </h4>
            <div className="flex justify-between py-1.5 border-b border-slate-100">
              <span>বিক্রীত কার্টনের ভারিত গড় ব্যয় (WAC অনুযায়ী):</span>
              <span className="font-semibold text-slate-900">{formatBDT(report.cogs)}</span>
            </div>
            <div className="flex justify-between py-2 bg-blue-50/70 px-3 rounded-lg font-bold text-blue-950">
              <span>মোট লাভ (Gross Profit):</span>
              <span className="text-emerald-700">{formatBDT(report.grossProfit)}</span>
            </div>
          </div>

          {/* Operating Deductions */}
          <div className="space-y-2 pt-2">
            <h4 className="font-bold text-slate-700 uppercase tracking-wider text-[11px] text-slate-500">
              ৩. পরিচালন ও অনাকাঙ্ক্ষিত ব্যয় (Operating Deductions)
            </h4>
            <div className="flex justify-between py-1.5 border-b border-slate-100 text-slate-600">
              <span>গুদাম পরিচালন খরচ (ভাড়া, জ্বালানি, বিল, কর্মচারীর বেতন ইত্যাদি):</span>
              <span className="font-semibold text-slate-900">{formatBDT(report.operatingExpenses)}</span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-slate-100 text-slate-600">
              <span>ড্যামেজ ও অপচয় আর্থিক ক্ষতি (Broken / Expired losses):</span>
              <span className="font-semibold text-slate-900">{formatBDT(report.damageLosses)}</span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-slate-100 text-slate-600">
              <span>এসআর ও ডেলিভারি স্টাফ কমিশন:</span>
              <span className="font-semibold text-slate-900">{formatBDT(report.staffCommissions)}</span>
            </div>
            <div className="flex justify-between py-2 bg-rose-50/60 px-3 rounded-lg font-semibold text-rose-900">
              <span>মোট পরিচালন ব্যয় ও ক্ষতি:</span>
              <span>
                - {formatBDT(report.operatingExpenses + report.damageLosses + report.staffCommissions)}
              </span>
            </div>
          </div>

          {/* Final Net Profit */}
          <div className="pt-3 border-t-2 border-slate-900">
            <div
              className={`flex justify-between items-center p-4 rounded-xl font-black text-base sm:text-lg ${
                isProfitable
                  ? 'bg-emerald-600 text-white shadow-md'
                  : 'bg-rose-700 text-white shadow-md'
              }`}
            >
              <span>চূড়ান্ত নিট পরিচালন লাভ / ক্ষতি (Net Profit):</span>
              <span>{formatBDT(report.netProfit)}</span>
            </div>
          </div>
        </div>

        {/* Costing Documentation Note */}
        <div className="mt-6 p-4 bg-amber-50 rounded-xl border border-amber-200 text-xs text-amber-900 space-y-1">
          <div className="font-bold flex items-center gap-1.5 text-amber-950">
            <Info className="w-4 h-4 text-amber-600" />
            ডকুমেন্টেড ইনভেন্টরি কস্টিং পদ্ধতি (Inventory Costing Documentation):
          </div>
          <p className="leading-relaxed">{report.costingMethodNote}</p>
        </div>
      </div>
    </div>
  );
};
