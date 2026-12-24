import React, { useState } from 'react';
import { TrendingDown, Plus, Trash2, CheckCircle2, AlertCircle, X } from 'lucide-react';
import { Expense, ExpenseCategory, Invoice } from '../types';
import { addExpense, deleteExpense } from '../services/reportService';
import {
  formatBDT,
  formatBengaliDate,
  EXPENSE_CATEGORIES,
  getLocalISODate,
  formatAppError,
} from '../utils/bengaliUtils';
import { useAuth } from '../context/AuthContext';

interface ExpenseTrackerProps {
  expenses: Expense[];
  invoices?: Invoice[];
  onRefresh: () => void;
}

export const ExpenseTracker: React.FC<ExpenseTrackerProps> = ({
  expenses,
  invoices = [],
  onRefresh,
}) => {
  const { canEditBusiness, canDeleteData, userProfile } = useAuth();

  const [showAddModal, setShowAddModal] = useState(false);
  const [category, setCategory] = useState<ExpenseCategory>('fuel');
  const [amount, setAmount] = useState<number>(500);
  const [description, setDescription] = useState('');
  const [expenseDate, setExpenseDate] = useState<string>(getLocalISODate());
  const [invoiceId, setInvoiceId] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedbackBanner, setFeedbackBanner] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const openModal = () => {
    setModalError(null);
    setExpenseDate(getLocalISODate());
    setAmount(500);
    setDescription('');
    setInvoiceId('');
    setShowAddModal(true);
  };

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (amount <= 0) {
      setModalError('সঠিক খরচের পরিমাণ দিন');
      return;
    }

    const selectedInv = invoices.find((inv) => inv.id === invoiceId);

    setModalError(null);
    setIsSubmitting(true);
    try {
      const catObj = EXPENSE_CATEGORIES.find((c) => c.key === category);
      await addExpense({
        category,
        categoryBangla: catObj ? catObj.label : 'বিবিধ',
        amount: Number(amount),
        description: description || (catObj ? catObj.label : ''),
        expenseDate,
        invoiceId: invoiceId || '',
        invoiceNumber: selectedInv?.invoiceNumber || '',
        recordedBy: userProfile?.displayName || 'ম্যানেজার',
      });
      setShowAddModal(false);
      setDescription('');
      setAmount(500);
      setInvoiceId('');
      onRefresh();
      setFeedbackBanner({ type: 'success', message: 'পরিচালন খরচ সফলভাবে সংরক্ষিত হয়েছে।' });
    } catch (err: any) {
      setModalError(formatAppError(err, 'খরচ সংরক্ষণে ত্রুটি হয়েছে'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDeleteId) return;
    try {
      await deleteExpense(confirmDeleteId);
      setConfirmDeleteId(null);
      onRefresh();
      setFeedbackBanner({ type: 'success', message: 'খরচটি সফলভাবে মুছে ফেলা হয়েছে।' });
    } catch (err: any) {
      setConfirmDeleteId(null);
      setFeedbackBanner({ type: 'error', message: formatAppError(err, 'খরচ মুছতে ত্রুটি হয়েছে') });
    }
  };

  const totalExpenses = expenses.reduce((sum, e) => sum + e.amount, 0);

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="bg-white p-4 sm:p-5 rounded-2xl shadow-sm border border-slate-200 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg sm:text-xl font-bold text-slate-900 flex items-center gap-2">
            <TrendingDown className="w-5 h-5 text-rose-500" />
            গুদাম ও ডেলিভারি পরিচালন খরচ (Expenses)
          </h2>
          <p className="text-xs text-slate-500">
            সর্বমোট নথিভুক্ত খরচ: <strong className="text-rose-600">{formatBDT(totalExpenses)}</strong> | গাড়ির জ্বালানি, গুদাম ভাড়া, কর্মচারীর নাস্তা ও ডেলিভারি ছাড়
          </p>
        </div>

        {canEditBusiness && (
          <button
            onClick={openModal}
            className="flex items-center gap-2 px-3.5 py-2.5 bg-rose-600 hover:bg-rose-500 text-white font-bold rounded-xl text-xs sm:text-sm shadow-md transition"
          >
            <Plus className="w-4 h-4" />
            <span>+ নতুন খরচ এন্ট্রি</span>
          </button>
        )}
      </div>

      {feedbackBanner && (
        <div
          className={`p-3.5 rounded-2xl border flex items-center justify-between gap-2 text-xs sm:text-sm font-semibold ${
            feedbackBanner.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedbackBanner.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>{feedbackBanner.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedbackBanner(null)}
            className="p-1 rounded-lg hover:bg-black/5"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Expenses Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        {expenses.length === 0 ? (
          <div className="p-10 text-center text-slate-400 text-xs">
            এখনও কোনো পরিচালন খরচ এন্ট্রি করা হয়নি
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-700 font-semibold border-b border-slate-200">
                <tr>
                  <th className="p-3">তারিখ</th>
                  <th className="p-3">খাত / ক্যাটাগরি</th>
                  <th className="p-3">বিবরণ</th>
                  <th className="p-3">সংযুক্ত ডেলিভারি চালান</th>
                  <th className="p-3">নথিভুক্তকারী</th>
                  <th className="p-3 text-right">পরিমাণ (BDT)</th>
                  {canDeleteData && <th className="p-3 text-center">অ্যাকশন</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {expenses.map((exp) => (
                  <tr key={exp.id} className="hover:bg-slate-50/80">
                    <td className="p-3 font-medium text-slate-800">
                      {formatBengaliDate(exp.expenseDate)}
                    </td>
                    <td className="p-3">
                      <span className="bg-slate-100 text-slate-800 font-medium px-2 py-0.5 rounded">
                        {exp.categoryBangla}
                      </span>
                    </td>
                    <td className="p-3 text-slate-600">{exp.description}</td>
                    <td className="p-3">
                      {exp.invoiceNumber ? (
                        <span className="font-mono bg-amber-50 text-amber-900 px-2 py-0.5 rounded border border-amber-200 text-[11px]">
                          {exp.invoiceNumber}
                        </span>
                      ) : (
                        <span className="text-slate-400">সাধারণ খরচ</span>
                      )}
                    </td>
                    <td className="p-3 text-slate-500">{exp.recordedBy}</td>
                    <td className="p-3 text-right font-bold text-rose-600">
                      {formatBDT(exp.amount)}
                    </td>
                    {canDeleteData && (
                      <td className="p-3 text-center">
                        <button
                          onClick={() => setConfirmDeleteId(exp.id)}
                          className="text-slate-400 hover:text-rose-600 p-1 transition cursor-pointer"
                          title="খরচ মুছুন"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add Expense Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-xl max-w-md w-full p-6 space-y-4 border border-slate-200">
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <TrendingDown className="w-5 h-5 text-rose-600" />
              নতুন পরিচালন খরচ লিপিবদ্ধ করুন
            </h3>

            {modalError && (
              <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl flex items-center gap-2 text-xs font-semibold">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{modalError}</span>
              </div>
            )}

            <form onSubmit={handleAddExpense} className="space-y-3 text-xs">
              <div>
                <label className="font-bold text-slate-700 block mb-1">খরচের খাত *</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
                  className="w-full p-2 border border-slate-300 rounded-xl bg-white font-medium"
                >
                  {EXPENSE_CATEGORIES.map((cat) => (
                    <option key={cat.key} value={cat.key}>
                      {cat.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">খরচের পরিমাণ (৳) *</label>
                <input
                  type="number"
                  min="1"
                  step="1"
                  value={amount}
                  onChange={(e) => setAmount(parseFloat(e.target.value) || 0)}
                  className="w-full p-2.5 border border-rose-300 rounded-xl text-base font-bold text-rose-600 bg-white"
                  required
                />
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">তারিখ *</label>
                <input
                  type="date"
                  value={expenseDate}
                  onChange={(e) => setExpenseDate(e.target.value)}
                  className="w-full p-2 border border-slate-300 rounded-xl bg-white font-medium"
                  required
                />
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">
                  সংযুক্ত ডেলিভারি চালান (ঐচ্ছিক):
                </label>
                <select
                  value={invoiceId}
                  onChange={(e) => setInvoiceId(e.target.value)}
                  className="w-full p-2 border border-slate-300 rounded-xl bg-white text-xs font-medium text-slate-800"
                >
                  <option value="">সাধারণ খরচ (চালান ছাড়া)</option>
                  {invoices.map((inv) => (
                    <option key={inv.id} value={inv.id}>
                      {inv.invoiceNumber} - {inv.vanName || inv.customerShop} ({inv.deliveryDate || inv.createdAt.slice(0, 10)})
                    </option>
                  ))}
                </select>
                <span className="text-[10px] text-slate-500 pl-1">
                  * ডেলিভারি চালানের সাথে সংযুক্ত করলে তা স্বয়ংক্রিয়ভাবে চালানের &quot;পরিচালনা খরচ&quot; থেকে বিয়োগ হবে।
                </span>
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">বিবরণ / নোট</label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="যেমন: ডেলিভারি ভ্যান জ্বালানি ৫০০ টাকা"
                  className="w-full p-2 border border-slate-300 rounded-xl"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-2 border rounded-xl text-slate-600 hover:bg-slate-50"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting || amount <= 0}
                  className="px-5 py-2.5 bg-rose-600 hover:bg-rose-500 text-white font-bold rounded-xl shadow-sm transition"
                >
                  {isSubmitting ? 'সংরক্ষণ হচ্ছে...' : 'খরচ সংরক্ষণ করুন'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Expense Confirmation Modal */}
      {confirmDeleteId && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl max-w-sm w-full p-5 space-y-4 border border-slate-200">
            <h3 className="text-sm font-bold text-slate-900">খরচ মুছে ফেলার নিশ্চিতকরণ</h3>
            <p className="text-xs text-slate-600">
              আপনি কি নিশ্চিতভাবে এই পরিচালন খরচের এন্ট্রিটি স্থায়ীভাবে মুছে ফেলতে চান?
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteId(null)}
                className="px-4 py-2 border border-slate-300 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs font-bold shadow-xs"
              >
                মুছে ফেলুন
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
