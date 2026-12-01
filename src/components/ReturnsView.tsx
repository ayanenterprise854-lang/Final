import React, { useState } from 'react';
import { RotateCcw, Search, Plus, PackageCheck, AlertTriangle } from 'lucide-react';
import { InvoiceReturn, Invoice } from '../types';
import { formatBDT, formatBengaliDate, toBengaliNumber } from '../utils/bengaliUtils';

interface ReturnsViewProps {
  returns: InvoiceReturn[];
  invoices: Invoice[];
  onOpenReturnForInvoice: (invoice: Invoice) => void;
}

export const ReturnsView: React.FC<ReturnsViewProps> = ({
  returns,
  invoices,
  onOpenReturnForInvoice,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [showInvoicePicker, setShowInvoicePicker] = useState(false);

  const filteredReturns = returns.filter(
    (r) =>
      r.returnNumber.toLowerCase().includes(searchTerm.toLowerCase()) ||
      r.invoiceNumber.toLowerCase().includes(searchTerm.toLowerCase()) ||
      r.customerName.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const totalReturnCredit = returns.reduce((sum, r) => sum + r.totalCredit, 0);
  const totalCartonsReturned = returns.reduce(
    (sum, r) => sum + r.items.reduce((isum, it) => isum + it.cartonQty, 0),
    0
  );

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="bg-white p-4 sm:p-5 rounded-2xl shadow-sm border border-slate-200 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg sm:text-xl font-bold text-slate-900 flex items-center gap-2">
            <RotateCcw className="w-5 h-5 text-amber-500" />
            চালান ফেরত ও ক্রেডিট সমন্বয় হিস্ট্রি
          </h2>
          <p className="text-xs text-slate-500">
            মোট ফেরত চালান: <strong className="text-slate-800">{toBengaliNumber(returns.length)} টি</strong> | সর্বমোট ফেরত কার্টন: <strong className="text-slate-800">{toBengaliNumber(totalCartonsReturned)} কার্টন</strong> | মোট ক্রেডিট সমন্বয়: <strong className="text-rose-600">{formatBDT(totalReturnCredit)}</strong>
          </p>
        </div>

        <button
          onClick={() => setShowInvoicePicker(true)}
          className="flex items-center gap-2 px-3.5 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-xl text-xs sm:text-sm shadow-md transition"
        >
          <Plus className="w-4 h-4" />
          <span>+ চালান নির্বাচন করে ফেরত নিন</span>
        </button>
      </div>

      {/* Search */}
      <div className="relative">
        <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
        <input
          type="text"
          placeholder="ফেরত নম্বর, চালান নম্বর বা দোকানদারের নাম দিয়ে খুঁজুন..."
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          className="w-full pl-9 pr-4 py-2.5 bg-white border border-slate-300 rounded-xl text-xs sm:text-sm focus:ring-2 focus:ring-amber-500"
        />
      </div>

      {/* Returns List */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        {filteredReturns.length === 0 ? (
          <div className="p-10 text-center text-slate-400 text-xs">
            এখনও কোনো পণ্য ফেরত বা ক্রেডিট সমন্বয় করা হয়নি
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-700 font-semibold border-b border-slate-200">
                <tr>
                  <th className="p-3">তারিখ</th>
                  <th className="p-3">ফেরত নং</th>
                  <th className="p-3">মূল চালান নং</th>
                  <th className="p-3">খদ্দের / দোকান</th>
                  <th className="p-3">ফেরতকৃত ড্রিংক ও শর্ত</th>
                  <th className="p-3 text-right">ক্রেডিট সমন্বয় (BDT)</th>
                  <th className="p-3 text-center">ফেরত পদ্ধতি</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredReturns.map((ret) => (
                  <tr key={ret.id} className="hover:bg-slate-50/80">
                    <td className="p-3 text-slate-800 font-medium">
                      {formatBengaliDate(ret.createdAt)}
                    </td>
                    <td className="p-3 font-mono font-bold text-slate-900">
                      {ret.returnNumber}
                    </td>
                    <td className="p-3 font-mono text-slate-600">
                      {ret.invoiceNumber}
                    </td>
                    <td className="p-3 font-semibold text-slate-800">
                      {ret.customerName}
                    </td>
                    <td className="p-3">
                      <div className="space-y-1">
                        {ret.items.map((it, idx) => (
                          <div key={idx} className="flex items-center gap-1.5 text-[11px]">
                            {it.condition === 'good' ? (
                              <span className="text-emerald-700 font-medium inline-flex items-center gap-1">
                                <PackageCheck className="w-3 h-3" /> {it.productName} ({toBengaliNumber(it.cartonQty)} কা. ভালো)
                              </span>
                            ) : (
                              <span className="text-rose-600 font-medium inline-flex items-center gap-1">
                                <AlertTriangle className="w-3 h-3" /> {it.productName} ({toBengaliNumber(it.cartonQty)} কা. নষ্ট/ড্যামেজ)
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                    </td>
                    <td className="p-3 text-right font-bold text-rose-600 text-sm">
                      {formatBDT(ret.totalCredit)}
                    </td>
                    <td className="p-3 text-center">
                      <span className="bg-slate-100 text-slate-700 px-2 py-0.5 rounded text-[10px] font-semibold">
                        {ret.refundMethod === 'adjust_due' ? 'বাকীতে সমন্বয়' : 'নগদ ফেরত'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Invoice Picker Modal to initiate return */}
      {showInvoicePicker && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl max-w-lg w-full p-6 space-y-4 border border-slate-200">
            <h3 className="text-base font-bold text-slate-900">
              ফেরতের জন্য বিক্রয় চালান নির্বাচন করুন
            </h3>
            <div className="max-h-72 overflow-y-auto space-y-2">
              {invoices.map((inv) => (
                <div
                  key={inv.id}
                  onClick={() => {
                    setShowInvoicePicker(false);
                    onOpenReturnForInvoice(inv);
                  }}
                  className="p-3 rounded-xl border border-slate-200 hover:border-amber-400 hover:bg-amber-50/50 cursor-pointer transition text-xs flex justify-between items-center"
                >
                  <div>
                    <span className="font-mono font-bold text-slate-900 block">
                      {inv.invoiceNumber}
                    </span>
                    <span className="text-slate-600">
                      {inv.customerShop} ({inv.customerName})
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="font-bold text-slate-900 block">
                      {formatBDT(inv.netAfterReturns || inv.netTotal)}
                    </span>
                    <span className="text-[10px] text-slate-400">
                      {formatBengaliDate(inv.createdAt)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
            <div className="flex justify-end pt-2">
              <button
                onClick={() => setShowInvoicePicker(false)}
                className="px-4 py-1.5 border rounded-lg text-xs font-medium text-slate-600"
              >
                বাতিল
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
