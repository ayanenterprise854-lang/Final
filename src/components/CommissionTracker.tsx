import React, { useState } from 'react';
import { Award, CheckCircle, Trash2, CheckCircle2, AlertCircle, X } from 'lucide-react';
import { StaffCommission } from '../types';
import { formatBDT, formatBengaliDate, toBengaliNumber, formatAppError } from '../utils/bengaliUtils';
import { deleteCommission } from '../services/reportService';
import { useAuth } from '../context/AuthContext';

interface CommissionTrackerProps {
  commissions: StaffCommission[];
  onRefresh: () => void;
}

export const CommissionTracker: React.FC<CommissionTrackerProps> = ({ commissions, onRefresh }) => {
  const { canDeleteCoreData } = useAuth();
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [feedbackBanner, setFeedbackBanner] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const handleConfirmDelete = async () => {
    if (!confirmDeleteId) return;
    try {
      await deleteCommission(confirmDeleteId);
      setConfirmDeleteId(null);
      onRefresh();
      setFeedbackBanner({ type: 'success', message: 'কমিশন রেকর্ডটি সফলভাবে মুছে ফেলা হয়েছে।' });
    } catch (err: any) {
      setConfirmDeleteId(null);
      setFeedbackBanner({ type: 'error', message: formatAppError(err, 'কমিশন মুছতে ত্রুটি হয়েছে') });
    }
  };

  const totalCommission = commissions.reduce((sum, c) => sum + c.totalCommission, 0);
  const totalCartons = commissions.reduce((sum, c) => sum + c.cartonCount, 0);

  return (
    <div className="space-y-6">
      <div className="bg-white p-4 sm:p-5 rounded-2xl shadow-sm border border-slate-200 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg sm:text-xl font-bold text-slate-900 flex items-center gap-2">
            <Award className="w-5 h-5 text-amber-500" />
            ডেলিভারি স্টাফ ও এসআর কমিশন লেজার
          </h2>
          <p className="text-xs text-slate-500">
            মোট ডেলিভারি কার্টন: <strong className="text-slate-800">{toBengaliNumber(totalCartons)} কার্টন</strong> | সর্বমোট অর্জিত কমিশন: <strong className="text-amber-700">{formatBDT(totalCommission)}</strong>
          </p>
        </div>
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

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        {commissions.length === 0 ? (
          <div className="p-10 text-center text-slate-400 text-xs">
            এখনও কোনো ডেলিভারি কমিশন রেকর্ড তৈরি হয়নি
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-700 font-semibold border-b border-slate-200">
                <tr>
                  <th className="p-3">তারিখ</th>
                  <th className="p-3">স্টাফ / এসআর নাম</th>
                  <th className="p-3">চালান নম্বর</th>
                  <th className="p-3 text-center">ডেলিভারি কার্টন</th>
                  <th className="p-3 text-right">প্রতি কার্টনে রেট</th>
                  <th className="p-3 text-right">মোট কমিশন (BDT)</th>
                  <th className="p-3 text-center">অবস্থা</th>
                  {canDeleteCoreData && <th className="p-3 text-center">অ্যাকশন</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {commissions.map((comm) => (
                  <tr key={comm.id} className="hover:bg-slate-50/80">
                    <td className="p-3 text-slate-800 font-medium">
                      {formatBengaliDate(comm.createdAt)}
                    </td>
                    <td className="p-3 font-semibold text-slate-900">
                      {comm.staffName}
                    </td>
                    <td className="p-3 font-mono font-medium text-slate-700">
                      {comm.invoiceNumber}
                    </td>
                    <td className="p-3 text-center font-bold text-slate-900">
                      {toBengaliNumber(comm.cartonCount)}
                    </td>
                    <td className="p-3 text-right text-slate-600">
                      {formatBDT(comm.ratePerCarton)} / কা.
                    </td>
                    <td className="p-3 text-right font-bold text-amber-700">
                      {formatBDT(comm.totalCommission)}
                    </td>
                    <td className="p-3 text-center">
                      <span className="inline-flex items-center gap-1 bg-emerald-100 text-emerald-800 font-semibold px-2 py-0.5 rounded-full text-[11px]">
                        <CheckCircle className="w-3 h-3" /> অর্জিত
                      </span>
                    </td>
                    {canDeleteCoreData && (
                      <td className="p-3 text-center">
                        <button
                          onClick={() => setConfirmDeleteId(comm.id)}
                          className="p-1 text-slate-400 hover:text-rose-600 transition cursor-pointer"
                          title="কমিশন রেকর্ড ডিলিট করুন (Admin)"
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

      {confirmDeleteId && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl max-w-sm w-full p-5 space-y-4 border border-slate-200">
            <h3 className="text-sm font-bold text-slate-900">কমিশন রেকর্ড ডিলিট নিশ্চিতকরণ</h3>
            <p className="text-xs text-slate-600">
              আপনি কি নিশ্চিতভাবে এই কমিশন রেকর্ডটি স্থায়ীভাবে মুছে ফেলতে চান?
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
                ডিলিট করুন
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
