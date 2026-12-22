import React, { useState } from 'react';
import { Package, ShieldAlert, LogOut, Loader2, CheckCircle2, PlayCircle } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { isDemoSeededFromMain } from '../demo/demoStore';

export const LoginScreen: React.FC<{ unauthorized?: boolean }> = ({ unauthorized = false }) => {
  const { currentUser, signInWithGoogle, enterDemoMode, logout, authError } = useAuth();
  const [signingIn, setSigningIn] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const handleGoogleLogin = async () => {
    setLocalError(null);
    setSigningIn(true);
    try {
      await signInWithGoogle();
    } catch (err: any) {
      const msg = err?.message || '';
      if (msg.includes('popup-closed-by-user')) {
        setLocalError('লগইন পপআপ বন্ধ করা হয়েছে। অনুগ্রহ করে পুনরায় চেষ্টা করুন।');
      } else if (msg.includes('unauthorized-domain')) {
        setLocalError(
          'এই ডোমেইনটি Firebase Authentication-এ অনুমোদিত নয়। Firebase Console > Authentication > Settings > Authorized domains এ ডোমেইনটি যোগ করুন।'
        );
      } else {
        setLocalError('গুগল লগইন সম্পন্ন করা যায়নি। পুনরায় চেষ্টা করুন।');
      }
    } finally {
      setSigningIn(false);
    }
  };

  if (unauthorized && currentUser) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-3xl shadow-2xl p-6 sm:p-8 text-center space-y-5 border border-rose-200">
          <div className="w-16 h-16 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center mx-auto shadow-inner">
            <ShieldAlert className="w-9 h-9" />
          </div>

          <div className="space-y-2">
            <h1 className="text-xl font-black text-slate-900">অনুমোদিত ইউজার নয়</h1>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              আপনার ইমেইল (<strong className="text-slate-900 font-mono">{currentUser.email}</strong>) এখনো{' '}
              <strong className="text-amber-700">আয়ান এন্টারপ্রাইজ</strong>-এর অনুমোদিত ৩ ইউজারের তালিকায় যুক্ত নেই।
            </p>
            <p className="text-xs text-slate-500">
              প্রবেশাধিকার পেতে প্রতিষ্ঠানের মূল অ্যাডমিন (<span className="font-mono">ayanenterprise854@gmail.com</span>)-কে আপনার জিমেইলটি ইউজার সেটআপে যোগ করতে বলুন।
            </p>
          </div>

          <div className="space-y-2.5">
            <button
              type="button"
              onClick={logout}
              className="w-full flex items-center justify-center gap-2 py-3 px-4 bg-rose-600 hover:bg-rose-500 text-white font-bold rounded-xl shadow-md transition cursor-pointer text-sm"
            >
              <LogOut className="w-4 h-4" />
              <span>অন্য জিমেইল দিয়ে লগইন করুন (লগআউট)</span>
            </button>

            <button
              type="button"
              onClick={enterDemoMode}
              className="w-full flex items-center justify-center gap-2 py-3 px-4 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-xl shadow-sm transition cursor-pointer text-sm"
            >
              <PlayCircle className="w-4 h-4" />
              <span>ডেমো ইউজার হিসেবে চালিয়ে যান</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-950 via-slate-900 to-slate-950 flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-white rounded-3xl shadow-2xl overflow-hidden border border-slate-800/40">
        <div className="bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900 p-6 sm:p-7 text-center text-white border-b border-slate-700">
          <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-amber-500 to-rose-600 flex items-center justify-center mx-auto mb-3 shadow-lg shadow-rose-950/50">
            <Package className="w-8 h-8 text-white" />
          </div>
          <h1 className="text-2xl font-black tracking-tight text-amber-300">আয়ান এন্টারপ্রাইজ</h1>
          <p className="text-xs text-slate-300 mt-1">
            সফট ড্রিংক পাইকারি ডিলারশিপ ও ডিপো ইনভেন্টরি ম্যানেজমেন্ট
          </p>
        </div>

        <div className="p-6 sm:p-7 space-y-5">

          {(localError || authError) && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 font-medium">
              {localError || authError}
            </div>
          )}

          <button
            type="button"
            onClick={handleGoogleLogin}
            disabled={signingIn}
            className="w-full flex items-center justify-center gap-3 py-3.5 px-4 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-2xl shadow-lg transition disabled:opacity-60 cursor-pointer text-sm"
          >
            {signingIn ? (
              <>
                <Loader2 className="w-5 h-5 animate-spin text-amber-400" />
                <span>লগইন হচ্ছে...</span>
              </>
            ) : (
              <>
                <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#EA4335"
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                  />
                  <path
                    fill="#4285F4"
                    d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58l3.76 2.91c2.2-2.03 3.66-5.02 3.66-8.73z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.76-2.91c-.98.66-2.23 1.06-3.52 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  />
                </svg>
                <span>Google অ্যাকাউন্ট দিয়ে লগইন করুন</span>
              </>
            )}
          </button>

          <div className="relative flex items-center py-0.5">
            <div className="flex-grow border-t border-slate-200" />
            <span className="shrink mx-3 text-[11px] font-semibold text-slate-400">অথবা</span>
            <div className="flex-grow border-t border-slate-200" />
          </div>

          <button
            type="button"
            onClick={enterDemoMode}
            disabled={signingIn}
            className="w-full flex items-center justify-center gap-2.5 py-3.5 px-4 bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold rounded-2xl shadow-md transition disabled:opacity-60 cursor-pointer text-sm border border-amber-400"
          >
            <PlayCircle className="w-5 h-5 shrink-0" />
            <span>ডেমো ইউজার হিসেবে প্রবেশ করুন (ইমেইল লাগবে না)</span>
          </button>

          <p className="text-[11px] text-center text-slate-500 leading-relaxed">
            {isDemoSeededFromMain()
              ? 'মূল ডেটা একবার ডেমো অ্যাকাউন্টে কপি হয়ে গেছে। এখন থেকে মূল ও ডেমো ডেটা সম্পূর্ণ আলাদা থাকবে।'
              : 'প্রথমবার Admin বা Manager দিয়ে লগইন করলেই মূল ডেটা একবারের জন্য ডেমোতে কপি হয়ে যাবে; এরপর থেকে মূল ও ডেমো ডেটা সম্পূর্ণ আলাদা থাকবে।'}
          </p>

          <p className="text-[11px] text-center text-slate-400 flex items-center justify-center gap-1 pt-1 border-t border-slate-100">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
            <span>মূল সিস্টেম অনুমোদিত ৩ জন ইউজারের (Admin, Manager, DSR) জন্য সংরক্ষিত</span>
          </p>
        </div>
      </div>
    </div>
  );
};
