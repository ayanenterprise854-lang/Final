import React, { useState } from 'react';
import {
  X,
  Smartphone,
  Monitor,
  Globe,
  Share2,
  CheckCircle2,
  ExternalLink,
  Copy,
  Download,
} from 'lucide-react';

interface AppGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const AppGuideModal: React.FC<AppGuideModalProps> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;

  const [copied, setCopied] = useState(false);
  const appUrl = typeof window !== 'undefined' && window.location.origin ? window.location.origin : 'https://ais-pre-jmb6ilftrxkzukfudvvgkx-39960085157.asia-east1.run.app';

  const copyUrl = () => {
    navigator.clipboard.writeText(appUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
      <div className="bg-white rounded-3xl shadow-2xl max-w-2xl w-full max-h-[92vh] flex flex-col overflow-hidden border border-slate-200">
        {/* Header */}
        <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-600 flex items-center justify-center">
              <Smartphone className="w-5 h-5 text-white" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold">
                মোবাইল ও কম্পিউটারে অ্যাপ বা ওয়েবসাইট হিসেবে ব্যবহারের নির্দেশিকা
              </h2>
              <p className="text-xs text-slate-400">
                সহজেই অ্যাপ আইকন তৈরি করে অথবা ব্রাউজারে সরাসরি ব্যবহার করুন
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

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5 text-xs sm:text-sm text-slate-700">
          {/* Web App Link Box */}
          <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-2">
            <div className="font-bold text-slate-900 flex items-center gap-1.5 text-xs">
              <Globe className="w-4 h-4 text-emerald-600" />
              আপনার সফটওয়্যারের সরাসরি ক্লাউড লিঙ্ক (Live URL):
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={appUrl}
                className="w-full p-2 bg-white border border-slate-300 rounded-lg font-mono text-xs text-slate-800 select-all"
              />
              <button
                onClick={copyUrl}
                className="flex items-center gap-1 px-3 py-2 bg-slate-900 hover:bg-slate-800 text-white font-medium rounded-lg text-xs shrink-0 transition"
              >
                {copied ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                    <span className="text-emerald-300">কপি হয়েছে!</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>কপি</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Option 1: Mobile App (Android / iPhone) */}
          <div className="p-4 bg-emerald-50/70 border border-emerald-200 rounded-2xl space-y-2">
            <h3 className="font-bold text-emerald-950 text-sm flex items-center gap-2">
              <Smartphone className="w-4 h-4 text-emerald-700" />
              ১. মোবাইলে কীভাবে অ্যাপ বানাবেন (Android & iPhone PWA)
            </h3>
            <p className="text-slate-600 leading-relaxed text-xs">
              প্লে-স্টোর বা অ্যাপল স্টোরে না গিয়েও আপনি সরাসরি আপনার ফোনের স্ক্রিনে একটি পরিপূর্ণ অ্যাপ আইকন তৈরি করতে পারবেন (Progressive Web App):
            </p>

            <div className="space-y-1.5 text-xs bg-white p-3 rounded-xl border border-emerald-100">
              <p className="font-bold text-slate-900">অ্যান্ড্রয়েড ফোন (Chrome ব্রাউজার):</p>
              <ol className="list-decimal pl-5 space-y-1 text-slate-600">
                <li>মোবাইলে Google Chrome দিয়ে ওপরের লিঙ্কে প্রবেশ করুন।</li>
                <li>ব্রাউজারের উপরে ডানদিকের তিনটি ডট (<strong className="text-slate-900">⋮</strong>) মেনুতে চাপ দিন।</li>
                <li><strong className="text-emerald-700">&quot;Add to Home screen&quot; (হোম স্ক্রিনে যোগ করুন)</strong> অথবা <strong className="text-emerald-700">&quot;Install app&quot;</strong> অপশন সিলেক্ট করুন।</li>
                <li>সাথে সাথে আপনার মোবাইলের হোম স্ক্রিনে একটি সুন্দর অ্যাপ আইকন যুক্ত হয়ে যাবে। এবার এক চাপে যেকোনো সময় আসল অ্যান্ড্রয়েড অ্যাপের মতো ফুলস্ক্রিনে চালাতে পারবেন!</li>
              </ol>
            </div>

            <div className="space-y-1.5 text-xs bg-white p-3 rounded-xl border border-emerald-100 mt-2">
              <p className="font-bold text-slate-900">আইফোন (Safari ব্রাউজার):</p>
              <ol className="list-decimal pl-5 space-y-1 text-slate-600">
                <li>Safari ব্রাউজারে লিঙ্কটি খুলুন।</li>
                <li>নিচের শেয়ার (<strong className="text-slate-900">Share / তীর চিহ্নিত</strong>) বাটনে চাপ দিন।</li>
                <li><strong className="text-emerald-700">&quot;Add to Home Screen&quot;</strong> এ ক্লিক করুন।</li>
              </ol>
            </div>
          </div>

          {/* Option 2: Web Page on PC / Mobile */}
          <div className="p-4 bg-blue-50/70 border border-blue-200 rounded-2xl space-y-2">
            <h3 className="font-bold text-blue-950 text-sm flex items-center gap-2">
              <Globe className="w-4 h-4 text-blue-700" />
              ২. অ্যাপ না বানিয়ে কি সাধারণ ওয়েব পেজ হিসেবে ব্যবহার করা যাবে?
            </h3>
            <p className="text-slate-700 leading-relaxed text-xs">
              <strong className="text-emerald-700">হ্যাঁ, অবশ্যই!</strong> আপনি চাইলে কোনো অ্যাপ ইনস্টল না করেই যেকোনো কম্পিউটার, ল্যাপটপ, ট্যাবলেট বা মোবাইলের ব্রাউজার থেকে সরাসরি সাধারণ ওয়েবসাইটের মতো ব্যবহার করতে পারবেন।
            </p>
            <ul className="list-disc pl-5 space-y-1 text-xs text-slate-600">
              <li>কম্পিউটারে ক্রোম, এজ বা ফায়ারফক্স ব্রাউজারে লিঙ্কটি ফেভারিট বা বুকমার্ক (<strong className="text-slate-800">Ctrl + D</strong>) করে রাখুন।</li>
              <li>দোকান বা অফিসের যেকোনো কম্পিউটার থেকে লগইন করলেই লাইভ ডাটা স্বয়ংক্রিয়ভাবে সিঙ্ক থাকবে।</li>
            </ul>
          </div>

          {/* Option 3: Desktop App on Computer */}
          <div className="p-4 bg-amber-50/70 border border-amber-200 rounded-2xl space-y-2">
            <h3 className="font-bold text-amber-950 text-sm flex items-center gap-2">
              <Monitor className="w-4 h-4 text-amber-700" />
              ৩. কম্পিউটারে ডেস্কটপ সফটওয়্যার হিসেবে চালানোর নিয়ম
            </h3>
            <p className="text-slate-700 leading-relaxed text-xs">
              কম্পিউটারে গুগল ক্রোম বা এজ ব্রাউজারে এই লিঙ্কটি ওপেন করলে অ্যাড্রেস বারের একদম ডানপাশে একটি ছোট <strong className="text-amber-800">&quot;Install&quot; (ডেস্কটপে ইনস্টল)</strong> আইকন দেখতে পাবেন। সেখানে চাপ দিলে এটি আপনার কম্পিউটারের টাস্কবার ও ডেস্কটপে স্বতন্ত্র সফটওয়্যার হিসেবে সেভ হয়ে যাবে।
            </p>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex justify-end">
          <button
            onClick={onClose}
            className="px-6 py-2 bg-slate-900 hover:bg-slate-800 text-white font-medium rounded-xl text-xs sm:text-sm transition shadow-sm"
          >
            বুঝেছি, বন্ধ করুন
          </button>
        </div>
      </div>
    </div>
  );
};
