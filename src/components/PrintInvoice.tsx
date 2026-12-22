import React from 'react';
import { X, Printer } from 'lucide-react';
import { Invoice, Expense, DamageRecord, Payment } from '../types';
import { formatBDT, formatBengaliDate, toBengaliNumber } from '../utils/bengaliUtils';
import { computeDailyIncomeExpenseSummary } from '../utils/dailyLedgerUtils';

interface PrintInvoiceProps {
  invoice: Invoice | null;
  expenses?: Expense[];
  damages?: DamageRecord[];
  invoices?: Invoice[];
  payments?: Payment[];
  onClose: () => void;
}

export const PrintInvoice: React.FC<PrintInvoiceProps> = ({
  invoice,
  expenses = [],
  damages = [],
  invoices = [],
  payments = [],
  onClose,
}) => {
  // Listen for Escape key to easily go back (hook unconditionally before early return)
  React.useEffect(() => {
    if (!invoice) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [invoice, onClose]);

  if (!invoice) return null;

  const handlePrint = () => {
    window.print();
  };

  const isDeliveryKhata = invoice.isDailyDispatch || invoice.invoiceNumber.startsWith('DEL-') || !!invoice.vanName;

  const totalDeliveryCartons = invoice.items.reduce(
    (sum, item) => sum + (item.deliveryQty !== undefined ? item.deliveryQty : item.cartonQty),
    0
  );
  const totalReturnCartons = invoice.items.reduce(
    (sum, item) => sum + (item.returnQty !== undefined ? item.returnQty : (item.returnedQty || 0)),
    0
  );
  const totalSaleCartons = invoice.items.reduce((sum, item) => sum + item.cartonQty, 0);
  const chalanDateKey = (invoice.deliveryDate || invoice.createdAt || '').slice(0, 10);
  const sameDayLedger = computeDailyIncomeExpenseSummary({
    targetDate: chalanDateKey,
    invoices: invoices.length > 0 ? invoices : [invoice],
    expenses,
    damages,
    payments,
  });

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex flex-col items-center justify-start p-2 sm:p-6 overflow-y-auto print:p-0 print:bg-white print:static">
      {/* Sticky Top Bar with High-Visibility Return/Back Button */}
      <div className="sticky top-0 z-50 w-full max-w-3xl bg-slate-900 text-white px-4 py-3 rounded-2xl shadow-xl flex items-center justify-between gap-3 mb-3 border border-slate-700 print:hidden">
        <button
          onClick={onClose}
          type="button"
          className="flex items-center gap-2 px-4 py-2 bg-rose-600 hover:bg-rose-500 text-white font-extrabold rounded-xl text-xs sm:text-sm shadow-md transition transform active:scale-95 cursor-pointer"
          title="অ্যাপে ফিরে যেতে এখানে চাপুন (বা কীবোর্ডের Esc চাপুন)"
        >
          <span className="text-base font-bold">←</span>
          <span>পেছনে ফিরে যান (Back to App)</span>
        </button>

        <div className="flex items-center gap-2">
          <button
            onClick={handlePrint}
            type="button"
            className="flex items-center gap-2 px-4 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold rounded-xl text-xs sm:text-sm shadow-md transition cursor-pointer"
          >
            <Printer className="w-4 h-4 text-slate-950" />
            <span>প্রিন্ট করুন (Print / PDF)</span>
          </button>
          <button
            onClick={onClose}
            type="button"
            className="p-2 text-slate-300 hover:text-white rounded-xl bg-slate-800 hover:bg-slate-700 transition"
            title="বন্ধ করুন"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      <div className="bg-white rounded-2xl shadow-2xl max-w-3xl w-full p-4 sm:p-8 flex flex-col space-y-5 print:shadow-none print:p-2 print:border-none">
        {/* Printable Document Area */}
        <div className="space-y-5 text-slate-900 bg-white" id="printable-area">
          {/* Header */}
          <div className="text-center border-b-2 border-slate-900 pb-3">
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-950">
              আয়ান এন্টারপ্রাইজ
            </h1>
            <p className="text-xs sm:text-sm font-semibold text-slate-700">
              সফট ড্রিংক পাইকারি ডিলারশিপ ও ডিপো
            </p>
            <p className="text-[11px] text-slate-500">
              কোকাকোলা, পেপসিকো, আকিজ ও প্রাণ বেভারেজের অনুমোদিত পরিবেশক | ইমেইল: ayanenterprise854@gmail.com
            </p>
            <div className="inline-block mt-1.5 px-3 py-0.5 bg-slate-900 text-white font-bold text-xs uppercase rounded">
              {isDeliveryKhata ? 'দৈনিক ডেলিভারি বের হওয়ার চালান ও খাতা হিসাব' : 'বিক্রয় চালান ও ক্যাশ মেমো (SALES INVOICE)'}
            </div>
          </div>

          {/* Metadata Block */}
          <div className="grid grid-cols-2 gap-3 text-xs bg-slate-50 p-3 rounded-xl border border-slate-300">
            <div>
              <p><strong className="text-slate-700">ভ্যান / এসআর বিবরণ:</strong> <span className="font-bold text-slate-900">{invoice.vanName || invoice.customerShop}</span></p>
              <p><strong className="text-slate-700">চালান নম্বর:</strong> <span className="font-mono font-bold">{invoice.invoiceNumber}</span></p>
            </div>
            <div className="text-right">
              <p><strong className="text-slate-700">তারিখ:</strong> {invoice.deliveryDate ? formatBengaliDate(invoice.deliveryDate) : formatBengaliDate(invoice.createdAt)}</p>
              {invoice.note && <p className="text-[11px] text-slate-500">নোট: {invoice.note}</p>}
            </div>
          </div>

          {/* The 7-Column Physical Khata Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse border border-slate-300">
              <thead>
                <tr className="bg-slate-900 text-white text-[11px]">
                  <th className="p-2 border border-slate-700 text-center w-8">#</th>
                  <th className="p-2 border border-slate-700">বিবরণ (ড্রিংকের নাম ও সাইজ)</th>
                  <th className="p-2 border border-slate-700 text-center w-16">ডেলিভারি</th>
                  <th className="p-2 border border-slate-700 text-center w-16">ফেরত</th>
                  <th className="p-2 border border-slate-700 text-center w-16 font-extrabold bg-slate-800">বিক্রি</th>
                  <th className="p-2 border border-slate-700 text-right w-16">দর</th>
                  <th className="p-2 border border-slate-700 text-center w-16">কমি (%)</th>
                  <th className="p-2 border border-slate-700 text-right w-24">মোট টাকা</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {invoice.items.map((item, idx) => {
                  const delQty = item.deliveryQty !== undefined ? item.deliveryQty : item.cartonQty;
                  const retQty = item.returnQty !== undefined ? item.returnQty : (item.returnedQty || 0);
                  const saleQty = item.cartonQty;
                  return (
                    <tr key={idx} className="hover:bg-slate-50">
                      <td className="p-2 border border-slate-200 text-center font-mono text-slate-500">
                        {toBengaliNumber(idx + 1)}
                      </td>
                      <td className="p-2 border border-slate-200 font-medium">
                        <div>{item.productName}</div>
                        <div className="text-[10px] text-slate-400">{item.brand} | {item.sizeVariant}</div>
                      </td>
                      <td className="p-2 border border-slate-200 text-center font-bold text-amber-950">
                        {toBengaliNumber(delQty)}
                      </td>
                      <td className="p-2 border border-slate-200 text-center font-bold text-rose-800">
                        {toBengaliNumber(retQty)}
                      </td>
                      <td className="p-2 border border-slate-200 text-center font-extrabold text-emerald-800 bg-emerald-50/40">
                        {toBengaliNumber(saleQty)}
                      </td>
                      <td className="p-2 border border-slate-200 text-right">
                        {toBengaliNumber(item.unitPrice)}/-
                      </td>
                      <td className="p-2 border border-slate-200 text-center text-amber-900 font-medium">
                        {toBengaliNumber(item.discountValue)}%
                      </td>
                      <td className="p-2 border border-slate-200 text-right font-bold text-slate-900">
                        {formatBDT(item.lineNet)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="bg-slate-100 font-bold border-t-2 border-slate-400">
                  <td colSpan={2} className="p-2 text-right">মোট কার্টন:</td>
                  <td className="p-2 text-center text-amber-950">{toBengaliNumber(totalDeliveryCartons)}</td>
                  <td className="p-2 text-center text-rose-800">{toBengaliNumber(totalReturnCartons)}</td>
                  <td className="p-2 text-center text-emerald-900 bg-emerald-100/50">{toBengaliNumber(totalSaleCartons)}</td>
                  <td colSpan={2} className="p-2 text-right">মোট বিল:</td>
                  <td className="p-2 text-right font-extrabold text-slate-900">{formatBDT(invoice.grossTotal)}</td>
                </tr>
              </tfoot>
            </table>
          </div>

          {/* Physical Ledger Calculation Block (Matching Picture) */}
          <div className="flex justify-end pt-1">
            <div className="w-full sm:w-80 space-y-1.5 text-xs bg-amber-50/60 p-3.5 rounded-xl border-2 border-amber-300">
              <div className="flex justify-between font-medium">
                <span className="text-slate-700">মোট বিল (গ্রস বিক্রি):</span>
                <span className="font-bold">{formatBDT(invoice.grossTotal)}</span>
              </div>
              <div className="flex justify-between text-amber-900">
                <span>কমিশন (কমিঃ -):</span>
                <span className="font-semibold">- {formatBDT(invoice.totalCommission || invoice.totalDiscount)}</span>
              </div>
              <div className="flex justify-between border-t border-amber-200 pt-1 font-semibold text-slate-800">
                <span>সাবটোটাল:</span>
                <span>{formatBDT(Math.max(0, invoice.grossTotal - (invoice.totalCommission || invoice.totalDiscount)))}</span>
              </div>
              {invoice.damageDeduction && invoice.damageDeduction > 0 ? (
                <div className="flex justify-between text-rose-700 font-medium">
                  <span>ড্যামেজ (- ড্যামেজ):</span>
                  <span className="font-bold">- {formatBDT(invoice.damageDeduction)}</span>
                </div>
              ) : null}
              {invoice.expenseDeduction && invoice.expenseDeduction > 0 ? (
                <div className="flex justify-between text-rose-700 font-medium">
                  <span>পরিচালন খরচ / স্পেশাল ছাড় (-):</span>
                  <span className="font-bold">- {formatBDT(invoice.expenseDeduction)}</span>
                </div>
              ) : null}
              {invoice.rgbDepositReceived && invoice.rgbDepositReceived > 0 ? (
                <div className="flex justify-between text-emerald-800 font-semibold">
                  <span>RGB বোতল জামানত গ্রহণ (+):</span>
                  <span className="font-bold">+ {formatBDT(invoice.rgbDepositReceived)}</span>
                </div>
              ) : null}
              {invoice.rgbDepositRefunded && invoice.rgbDepositRefunded > 0 ? (
                <div className="flex justify-between text-rose-700 font-semibold">
                  <span>RGB বোতল জামানত ফেরত (-):</span>
                  <span className="font-bold">- {formatBDT(invoice.rgbDepositRefunded)}</span>
                </div>
              ) : null}
              {invoice.rgbDepositNote ? (
                <div className="text-[10px] text-purple-900 bg-purple-50 border border-purple-200 px-2 py-1 rounded">
                  জামানত নোট: {invoice.rgbDepositNote}
                </div>
              ) : null}
              <div className="flex justify-between border-t-2 border-slate-900 pt-1 text-sm font-extrabold text-slate-950">
                <span>সর্বমোট প্রদেয় (নিট):</span>
                <span className="text-emerald-800">{formatBDT(invoice.netTotal)}</span>
              </div>
              <div className="flex justify-between text-slate-800 bg-white/80 p-1.5 rounded border border-amber-200">
                <span className="font-bold">জমা (ক্যাশ আদায় / জমা -):</span>
                <span className="font-extrabold text-emerald-800">{formatBDT(invoice.paidAmount)}</span>
              </div>
              <div className="flex justify-between text-rose-700 font-black text-sm pt-1 border-t border-dashed border-rose-300">
                <span>অবশিষ্ট বাকি:</span>
                <span>{formatBDT(invoice.dueAmount)}</span>
              </div>
            </div>
          </div>

          {/* Same-day Income & Expense Summary on Printed Chalan */}
          {sameDayLedger.hasAnyActivity && (
            <div className="border border-slate-400 rounded-xl overflow-hidden text-[11px] bg-slate-50/70">
              <div className="bg-slate-800 text-white px-3 py-1.5 font-bold flex items-center justify-between">
                <span>ঐ দিনের আয়-ব্যয় হিসাব ({formatBengaliDate(chalanDateKey)})</span>
                <span>নেট ক্যাশ: {formatBDT(sameDayLedger.netCashBalance)}</span>
              </div>
              <div className="p-2.5 grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div className="bg-white p-2 rounded border border-slate-200">
                  <span className="block text-[10px] text-slate-500">মোট নগদ আয়</span>
                  <strong className="text-emerald-800">{formatBDT(sameDayLedger.totalCashIn)}</strong>
                </div>
                <div className="bg-white p-2 rounded border border-slate-200">
                  <span className="block text-[10px] text-slate-500">পরিচালন খরচ ({toBengaliNumber(sameDayLedger.expenses.length)} টি)</span>
                  <strong className="text-rose-700">- {formatBDT(sameDayLedger.totalExpenses)}</strong>
                </div>
                <div className="bg-white p-2 rounded border border-slate-200">
                  <span className="block text-[10px] text-slate-500">RGB জামানত (গ্রহণ/ফেরত)</span>
                  <strong className="text-slate-900">
                    +{formatBDT(sameDayLedger.totalRgbDepositReceived)} / -{formatBDT(sameDayLedger.totalRgbDepositRefunded)}
                  </strong>
                </div>
                <div className="bg-white p-2 rounded border border-slate-200">
                  <span className="block text-[10px] text-slate-500">মোট ড্যামেজ ক্ষতি</span>
                  <strong className="text-amber-800">{formatBDT(sameDayLedger.totalDamages)}</strong>
                </div>
              </div>
              {sameDayLedger.expenses.length > 0 && (
                <div className="px-2.5 pb-2 text-[10px] text-slate-700">
                  <strong>খরচের বিবরণ: </strong>
                  {sameDayLedger.expenses.map((e) => `${e.description || e.categoryBangla || e.category} (${formatBDT(e.amount)})`).join(' • ')}
                </div>
              )}
            </div>
          )}

          {/* Signatures */}
          <div className="pt-8 border-t border-slate-300 grid grid-cols-2 gap-8 text-xs text-center text-slate-600">
            <div>
              <div className="border-t border-slate-400 w-44 mx-auto mb-1"></div>
              <p>ডেলিভারি চালক / এসআর স্বাক্ষর</p>
            </div>
            <div>
              <div className="border-t border-slate-400 w-44 mx-auto mb-1"></div>
              <p>কর্তৃপক্ষ / ক্যাশিয়ার স্বাক্ষর</p>
              <p className="text-[10px] text-slate-400">আয়ান এন্টারপ্রাইজ</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
