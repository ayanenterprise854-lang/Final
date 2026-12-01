import React, { useState } from 'react';
import {
  X,
  RotateCcw,
  AlertCircle,
  CheckCircle2,
  Package,
  Loader2,
  ShieldCheck,
  ShieldAlert,
} from 'lucide-react';
import { Invoice, InvoiceReturn } from '../types';
import { processInvoiceReturn } from '../services/invoiceService';
import { formatBDT, formatBengaliDate, toBengaliNumber } from '../utils/bengaliUtils';
import { useAuth } from '../context/AuthContext';

interface ReturnModalProps {
  isOpen: boolean;
  onClose: () => void;
  invoice: Invoice | null;
  onReturnProcessed: (ret: InvoiceReturn) => void;
}

interface ItemReturnDraft {
  productId: string;
  cartonQty: number;
  condition: 'good' | 'damaged';
}

export const ReturnModal: React.FC<ReturnModalProps> = ({
  isOpen,
  onClose,
  invoice,
  onReturnProcessed,
}) => {
  const { userProfile } = useAuth();

  const [returnDrafts, setReturnDrafts] = useState<Record<string, ItemReturnDraft>>({});
  const [refundMethod, setRefundMethod] = useState<'adjust_due' | 'cash_refund'>('adjust_due');
  const [note, setNote] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successReturn, setSuccessReturn] = useState<InvoiceReturn | null>(null);

  if (!isOpen || !invoice) return null;

  const handleQtyChange = (productId: string, qty: number, maxQty: number) => {
    const validQty = Math.max(0, Math.min(qty, maxQty));
    setReturnDrafts((prev) => ({
      ...prev,
      [productId]: {
        productId,
        cartonQty: validQty,
        condition: prev[productId]?.condition || 'good',
      },
    }));
  };

  const handleConditionChange = (productId: string, condition: 'good' | 'damaged') => {
    setReturnDrafts((prev) => ({
      ...prev,
      [productId]: {
        productId,
        cartonQty: prev[productId]?.cartonQty || 0,
        condition,
      },
    }));
  };

  // Calculate total return credit using original unit prices and original line discounts
  const activeReturns = Object.values(returnDrafts).filter((d) => d.cartonQty > 0);

  let calculatedCredit = 0;
  for (const ret of activeReturns) {
    const orig = invoice.items.find((it) => it.productId === ret.productId);
    if (orig) {
      // Effective net unit price = lineNet / cartonQty
      const netUnitPrice = Math.round((orig.lineNet / orig.cartonQty) * 100) / 100;
      calculatedCredit += ret.cartonQty * netUnitPrice;
    }
  }
  calculatedCredit = Math.round(calculatedCredit * 100) / 100;

  const handleSubmitReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (activeReturns.length === 0) {
      setErrorMessage('অনুগ্রহ করে অন্তত একটি পণ্য এবং ফেরত কার্টন সংখ্যা নির্বাচন করুন');
      return;
    }

    setIsSubmitting(true);

    try {
      const returnResult = await processInvoiceReturn({
        invoiceId: invoice.id,
        items: activeReturns,
        refundMethod,
        note,
        userName: userProfile?.displayName || 'আয়ান এন্টারপ্রাইজ',
      });

      onReturnProcessed(returnResult);
      setSuccessReturn(returnResult);
    } catch (err: any) {
      console.error('Return processing error:', err);
      setErrorMessage(
        err.message || 'ফেরত সম্পন্ন করা যায়নি। ইনপুট অক্ষত আছে, পুনরায় চেষ্টা করুন।'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-2xl max-w-3xl w-full max-h-[90vh] flex flex-col overflow-hidden border border-slate-200">
        {/* Header */}
        <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between border-b border-slate-800">
          <div className="flex items-center gap-2">
            <RotateCcw className="w-5 h-5 text-amber-400" />
            <div>
              <h2 className="text-base sm:text-lg font-bold">
                বিক্রয় চালান ফেরত ও ক্রেডিট সমন্বয় (Return to Invoice)
              </h2>
              <p className="text-xs text-slate-400">
                মূল চালানের দর ও ডিসকাউন্ট সংরক্ষিত রেখে স্টক ও ক্রেডিট সমন্বয়
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {successReturn ? (
          <div className="p-8 text-center flex-1 flex flex-col items-center justify-center space-y-4">
            <div className="w-16 h-16 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center shadow-inner">
              <CheckCircle2 className="w-10 h-10" />
            </div>
            <h3 className="text-xl font-bold text-slate-800">
              ফেরত সফলভাবে প্রসেস হয়েছে!
            </h3>
            <p className="text-sm text-slate-600 max-w-md">
              ফেরত নং: <span className="font-bold text-slate-900">{successReturn.returnNumber}</span> | মোট ক্রেডিট: <span className="font-bold text-emerald-700">{formatBDT(successReturn.totalCredit)}</span>
            </p>
            <p className="text-xs text-slate-500">
              ভালো কার্টনসমূহ স্বয়ংক্রিয়ভাবে গুদাম স্টকে যুক্ত হয়েছে এবং ড্যামেজ কার্টন ক্ষতি হিসাবে নথিভুক্ত হয়েছে।
            </p>
            <button
              onClick={onClose}
              className="px-6 py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-medium rounded-xl transition"
            >
              বন্ধ করুন
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmitReturn} className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
            {/* Error Banner */}
            {errorMessage && (
              <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl flex items-center gap-2 text-xs">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{errorMessage}</span>
              </div>
            )}

            {/* Original Invoice Info Card */}
            <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div>
                <span className="text-slate-500 block">মূল চালান নং</span>
                <span className="font-bold font-mono text-slate-900">{invoice.invoiceNumber}</span>
              </div>
              <div>
                <span className="text-slate-500 block">দোকান / কাস্টমার</span>
                <span className="font-bold text-slate-900">{invoice.customerShop}</span>
              </div>
              <div>
                <span className="text-slate-500 block">মূল নিট বিক্রয়</span>
                <span className="font-bold text-emerald-700">{formatBDT(invoice.netTotal)}</span>
              </div>
              <div>
                <span className="text-slate-500 block">ইতিপূর্বে ফেরত ক্রেডিট</span>
                <span className="font-bold text-rose-600">{formatBDT(invoice.returnTotalCredit || 0)}</span>
              </div>
            </div>

            {/* Items list with max returnable quantity */}
            <div className="space-y-3">
              <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wide">
                চালানের পণ্য তালিকা ও ফেরত নির্বাচন
              </h3>

              <div className="space-y-2.5">
                {invoice.items.map((item) => {
                  const alreadyReturned = item.returnedQty || 0;
                  const availableToReturn = item.cartonQty - alreadyReturned;
                  const draft = returnDrafts[item.productId] || {
                    productId: item.productId,
                    cartonQty: 0,
                    condition: 'good',
                  };

                  const netUnitPrice = Math.round((item.lineNet / item.cartonQty) * 100) / 100;
                  const lineCredit = Math.round(draft.cartonQty * netUnitPrice * 100) / 100;

                  return (
                    <div
                      key={item.productId}
                      className={`p-3.5 rounded-xl border text-xs transition ${
                        draft.cartonQty > 0
                          ? 'bg-amber-50/50 border-amber-300'
                          : 'bg-white border-slate-200'
                      }`}
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
                        {/* Product Info (5 cols) */}
                        <div className="sm:col-span-5">
                          <p className="font-bold text-slate-900 text-sm">{item.productName}</p>
                          <div className="text-slate-500 text-[11px] flex flex-wrap gap-x-2 mt-0.5">
                            <span>মূল কার্টন: {toBengaliNumber(item.cartonQty)}</span>
                            <span>•</span>
                            <span>ফেরতযোগ্য: <strong className="text-slate-800">{toBengaliNumber(availableToReturn)} কার্টন</strong></span>
                            <span>•</span>
                            <span>নিট দর: {formatBDT(netUnitPrice)}</span>
                          </div>
                        </div>

                        {/* Return Qty Input (2 cols) */}
                        <div className="sm:col-span-2">
                          <label className="text-[11px] text-slate-600 block mb-1">
                            ফেরত কার্টন
                          </label>
                          <input
                            type="number"
                            min="0"
                            max={availableToReturn}
                            value={draft.cartonQty}
                            disabled={availableToReturn <= 0}
                            onChange={(e) =>
                              handleQtyChange(
                                item.productId,
                                parseInt(e.target.value) || 0,
                                availableToReturn
                              )
                            }
                            className="w-full p-2 border border-slate-300 rounded-lg text-center font-bold bg-white focus:ring-2 focus:ring-amber-500 disabled:bg-slate-100"
                          />
                        </div>

                        {/* Condition selector (3 cols) */}
                        <div className="sm:col-span-3">
                          <label className="text-[11px] text-slate-600 block mb-1">
                            অবস্থা ও স্টক আচরণ
                          </label>
                          <select
                            value={draft.condition}
                            onChange={(e) =>
                              handleConditionChange(
                                item.productId,
                                e.target.value as 'good' | 'damaged'
                              )
                            }
                            disabled={draft.cartonQty <= 0}
                            className="w-full p-2 border border-slate-300 rounded-lg bg-white text-xs disabled:bg-slate-100"
                          >
                            <option value="good">ভালো কার্টন (স্টকে যোগ হবে)</option>
                            <option value="damaged">নষ্ট/ড্যামেজ (স্টকে যোগ হবে না)</option>
                          </select>
                        </div>

                        {/* Credit Value (2 cols) */}
                        <div className="sm:col-span-2 text-right">
                          <span className="text-[11px] text-slate-500 block">ক্রেডিট মূল্য</span>
                          <span className="font-bold text-emerald-700 text-sm">
                            {formatBDT(lineCredit)}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Refund Options & Note */}
            <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <label className="font-bold text-slate-700 block mb-1.5">
                  ক্রেডিট ফেরত পদ্ধতি (Refund Method)
                </label>
                <div className="space-y-1.5">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="refundMethod"
                      value="adjust_due"
                      checked={refundMethod === 'adjust_due'}
                      onChange={() => setRefundMethod('adjust_due')}
                      className="text-amber-500 focus:ring-amber-500"
                    />
                    <span>দোকানদারের বর্তমান বাকী হতে কর্তন (Adjust with Due)</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="refundMethod"
                      value="cash_refund"
                      checked={refundMethod === 'cash_refund'}
                      onChange={() => setRefundMethod('cash_refund')}
                      className="text-amber-500 focus:ring-amber-500"
                    />
                    <span>নগদ ফেরত প্রদান (Cash Refund)</span>
                  </label>
                </div>
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1.5">
                  ফেরতের কারণ / নোট
                </label>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="যেমন: অবিক্রীত অক্ষত বোতল ফেরত"
                  className="w-full p-2 border border-slate-300 rounded-lg bg-white"
                />
              </div>
            </div>

            {/* Total Credit Bar */}
            <div className="p-4 bg-slate-900 text-white rounded-xl flex items-center justify-between">
              <div>
                <span className="text-xs text-slate-400 block">মোট সমন্বিত ফেরত ক্রেডিট</span>
                <span className="text-xs text-slate-300">
                  মূল চালানের প্রকৃত নিট মূল্যে হিসাবকৃত
                </span>
              </div>
              <div className="text-xl sm:text-2xl font-bold text-amber-400">
                {formatBDT(calculatedCredit)}
              </div>
            </div>

            {/* Actions */}
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={onClose}
                disabled={isSubmitting}
                className="px-4 py-2 border border-slate-300 text-slate-700 rounded-xl hover:bg-slate-100 text-xs sm:text-sm font-medium transition"
              >
                বাতিল
              </button>
              <button
                type="submit"
                disabled={isSubmitting || calculatedCredit <= 0}
                className="flex items-center gap-2 px-6 py-2.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-xl shadow-lg transition disabled:opacity-50 text-xs sm:text-sm"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>ক্লাউডে প্রসেস হচ্ছে...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    <span>ফেরত অনুমোদন ও স্টক সমন্বয় করুন</span>
                  </>
                )}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
