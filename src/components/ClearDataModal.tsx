import React, { useState, useEffect } from 'react';
import {
  Trash2,
  AlertTriangle,
  X,
  CheckCircle2,
  Loader2,
  ShieldAlert,
  ArrowRight,
  RotateCcw,
} from 'lucide-react';
import { clearAllDatabaseData } from '../services/dbAdminService';
import { useAuth } from '../context/AuthContext';

interface ClearDataModalProps {
  isOpen: boolean;
  onClose: () => void;
  onRefreshAll: () => Promise<void>;
}

export const ClearDataModal: React.FC<ClearDataModalProps> = ({
  isOpen,
  onClose,
  onRefreshAll,
}) => {
  const { isDemoMode } = useAuth();
  const [warningStep, setWarningStep] = useState<1 | 2 | 3>(1);
  const [isDeleting, setIsDeleting] = useState(false);
  const [successResult, setSuccessResult] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setWarningStep(1);
      setSuccessResult(null);
      setErrorMsg(null);
      setIsDeleting(false);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleClose = () => {
    if (isDeleting) return;
    setWarningStep(1);
    setErrorMsg(null);
    setSuccessResult(null);
    onClose();
  };

  const handleClearAll = async () => {
    setIsDeleting(true);
    setErrorMsg(null);
    setSuccessResult(null);

    try {
      await clearAllDatabaseData();
      await onRefreshAll();
      setSuccessResult(
        isDemoMode
          ? 'এই ব্রাউজারের সকল ডেমো ব্যবসায়িক ডেটা সফলভাবে রিসেট ও মুছে ফেলা হয়েছে!'
          : 'সিস্টেমের সমস্ত ব্যবসায়িক ডেটা সফলভাবে রিসেট ও মুছে ফেলা হয়েছে! ৩ ইউজারের লগইন ও রোল অক্ষুণ্ণ রয়েছে।'
      );
      setTimeout(() => {
        setWarningStep(1);
        setSuccessResult(null);
        onClose();
      }, 2200);
    } catch (err: any) {
      console.error('Failed to clear database:', err);
      setErrorMsg(err.message || 'ডেটা রিসেট করতে ব্যর্থ হয়েছে। আবার চেষ্টা করুন।');
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-3xl shadow-2xl max-w-md w-full p-6 border-2 border-rose-200 space-y-4">
        {/* Header */}
        <div className="flex items-center justify-between border-b pb-3">
          <div className="flex items-center gap-2 text-rose-700">
            <RotateCcw className="w-5 h-5" />
            <div>
              <h3 className="font-extrabold text-base leading-tight">
                {isDemoMode ? 'ডেমো ডেটা রিসেট' : 'অ্যাডমিন সিস্টেম ডেটা রিসেট'}
              </h3>
              <p className="text-[11px] font-bold text-slate-500">
                ধাপ {warningStep} / ৩ — ৩ বার সতর্কতা যাচাইকরণ
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            disabled={isDeleting}
            className="p-1.5 rounded-xl hover:bg-slate-100 text-slate-500 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 3-Step Indicator */}
        <div className="grid grid-cols-3 gap-2 text-[11px] font-bold text-center">
          <div
            className={`py-1.5 px-2 rounded-xl border ${
              warningStep === 1
                ? 'bg-amber-100 border-amber-400 text-amber-900'
                : 'bg-emerald-50 border-emerald-200 text-emerald-700'
            }`}
          >
            ১ম সতর্কতা
          </div>
          <div
            className={`py-1.5 px-2 rounded-xl border ${
              warningStep === 2
                ? 'bg-orange-100 border-orange-400 text-orange-900'
                : warningStep > 2
                ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                : 'bg-slate-100 border-slate-200 text-slate-400'
            }`}
          >
            ২য় সতর্কতা
          </div>
          <div
            className={`py-1.5 px-2 rounded-xl border ${
              warningStep === 3
                ? 'bg-rose-100 border-rose-500 text-rose-900'
                : 'bg-slate-100 border-slate-200 text-slate-400'
            }`}
          >
            ৩য় চূড়ান্ত সতর্কতা
          </div>
        </div>

        {/* Step Content */}
        {!successResult && warningStep === 1 && (
          <div className="p-4 bg-amber-50 border border-amber-300 rounded-2xl flex items-start gap-3 text-xs text-amber-950 leading-relaxed">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <strong className="block font-extrabold text-sm text-amber-900">
                প্রথম সতর্কবার্তা (১/৩): সব ডেটা রিসেট করবেন?
              </strong>
              <p className="mt-1.5">
                আপনি কি নিশ্চিতভাবে আয়ান এন্টারপ্রাইজের সকল ব্যবসায়িক রেকর্ড রিসেট করতে চান? এতে সকল বিক্রয় চালান, ডেলিভারি খাতা, বাকি খাতা, কাস্টমার লেজার, আরজিবি বোতল হিসাব, খরচ, ড্যামেজ ও পণ্যের স্টক মুছে যাবে।
              </p>
              <p className="mt-1.5 text-[11px] font-semibold text-emerald-800">
                {isDemoMode
                  ? '* উল্লেখ্য: এটি শুধুমাত্র এই ব্রাউজারের ডেমো ডেটা রিসেট করবে।'
                  : '* উল্লেখ্য: ৩ ইউজারের জিমেইল ও রোল অনুমতি (Admin / Manager / Delivery Man) অক্ষুণ্ণ থাকবে।'}
              </p>
            </div>
          </div>
        )}

        {!successResult && warningStep === 2 && (
          <div className="p-4 bg-orange-50 border-2 border-orange-400 rounded-2xl flex items-start gap-3 text-xs text-orange-950 leading-relaxed">
            <AlertTriangle className="w-5 h-5 text-orange-600 shrink-0 mt-0.5" />
            <div>
              <strong className="block font-extrabold text-sm text-orange-900">
                দ্বিতীয় সতর্কবার্তা (২/৩): ডেটা আর ফিরে পাওয়া যাবে না!
              </strong>
              <p className="mt-1.5">
                {isDemoMode
                  ? 'সাবধান! এই ব্রাউজার থেকে একবার সব ডেমো ডেটা রিসেট হয়ে গেলে পুরাতন কোনো চালান, বকেয়া টাকা, পেমেন্ট বা স্টকের হিসাব আর ফিরিয়ে আনা সম্ভব হবে না।'
                  : 'সাবধান! ক্লাউড ডাটাবেজ থেকে একবার সব ডেটা রিসেট হয়ে গেলে পুরাতন কোনো চালান, বকেয়া টাকা, পেমেন্ট বা স্টকের হিসাব আর ব্যাকআপ থেকে ফিরিয়ে আনা সম্ভব হবে না।'}
              </p>
              <p className="mt-1.5 font-bold">
                আপনি কি নিশ্চিতভাবে চূড়ান্ত ধাপে এগোতে চান?
              </p>
            </div>
          </div>
        )}

        {!successResult && warningStep === 3 && (
          <div className="p-4 bg-rose-50 border-2 border-rose-500 rounded-2xl flex items-start gap-3 text-xs text-rose-950 leading-relaxed">
            <ShieldAlert className="w-6 h-6 text-rose-600 shrink-0 mt-0.5" />
            <div>
              <strong className="block font-extrabold text-sm text-rose-800">
                তৃতীয় ও চূড়ান্ত সতর্কবার্তা (৩/৩): শেষ সুযোগ!
              </strong>
              <p className="mt-1.5">
                এটি আপনার চূড়ান্ত নিশ্চিতকরণ। নিচের লাল বাটনে ক্লিক করার সাথে সাথে সমস্ত ব্যবসায়িক ডেটা স্থায়ীভাবে মুছে গিয়ে অ্যাপটি সম্পূর্ণ নতুন অবস্থায় রিসেট হয়ে যাবে।
              </p>
            </div>
          </div>
        )}

        {successResult && (
          <div className="p-4 bg-emerald-50 border border-emerald-300 rounded-2xl text-xs font-semibold text-emerald-900 flex items-center gap-2.5">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
            <span>{successResult}</span>
          </div>
        )}

        {errorMsg && (
          <div className="p-3 bg-rose-50 border border-rose-200 rounded-2xl text-xs font-semibold text-rose-800">
            {errorMsg}
          </div>
        )}

        {/* Action Controls */}
        {!successResult && (
          <div className="flex items-center justify-between gap-2 pt-3 border-t">
            <button
              type="button"
              onClick={handleClose}
              disabled={isDeleting}
              className="px-4 py-2.5 border border-slate-300 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              বাতিল করুন
            </button>

            {warningStep === 1 && (
              <button
                type="button"
                onClick={() => setWarningStep(2)}
                className="px-4 py-2.5 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-xl text-xs font-extrabold shadow-sm flex items-center gap-1.5 cursor-pointer"
              >
                <span>বুঝেছি, এগিয়ে যান (১/৩)</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            )}

            {warningStep === 2 && (
              <button
                type="button"
                onClick={() => setWarningStep(3)}
                className="px-4 py-2.5 bg-orange-600 hover:bg-orange-500 text-white rounded-xl text-xs font-extrabold shadow-sm flex items-center gap-1.5 cursor-pointer"
              >
                <span>হ্যাঁ, শেষ ধাপে যান (২/৩)</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            )}

            {warningStep === 3 && (
              <button
                type="button"
                onClick={handleClearAll}
                disabled={isDeleting}
                className="px-4 py-2.5 bg-rose-600 hover:bg-rose-500 disabled:bg-rose-400 text-white rounded-xl text-xs font-extrabold shadow-md flex items-center gap-1.5 cursor-pointer"
              >
                {isDeleting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>সব ডেটা রিসেট হচ্ছে...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="w-4 h-4" />
                    <span>চূড়ান্ত রিসেট করুন (৩/৩)</span>
                  </>
                )}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
