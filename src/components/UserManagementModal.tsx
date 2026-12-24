import React, { useEffect, useState } from 'react';
import { X, Users, Eye, ShieldCheck, Wine, CheckCircle2, AlertCircle, Loader2, Trash2 } from 'lucide-react';
import { collection, deleteDoc, doc, getDocs, setDoc } from 'firebase/firestore';
import { db } from '../firebase/config';
import { RoleAssignment, UserRole } from '../types';
import { useAuth } from '../context/AuthContext';
import { clampStr, formatAppError } from '../utils/bengaliUtils';

interface UserManagementModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const ROOT_OWNER_EMAIL = 'ayanenterprise854@gmail.com';

export const UserManagementModal: React.FC<UserManagementModalProps> = ({ isOpen, onClose }) => {
  const { isRootOwner, currentUser } = useAuth();

  const [assignments, setAssignments] = useState<RoleAssignment[]>([]);
  const [adminEmail, setAdminEmail] = useState(ROOT_OWNER_EMAIL);
  const [adminName, setAdminName] = useState('অ্যাডমিন (আয়ান এন্টারপ্রাইজ)');
  const [managerEmail, setManagerEmail] = useState('');
  const [managerName, setManagerName] = useState('ম্যানেজার');
  const [deliveryEmail, setDeliveryEmail] = useState('');
  const [deliveryName, setDeliveryName] = useState('ডেলিভারি ম্যান');

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen || !isRootOwner) return;

    const loadAssignments = async () => {
      setLoading(true);
      setErrorMsg(null);
      setSuccessMsg(null);
      try {
        const snap = await getDocs(collection(db, 'role_assignments'));
        const list = snap.docs.map((d) => d.data() as RoleAssignment);
        setAssignments(list);

        const adminDoc = list.find((a) => a.role === 'admin');
        const managerDoc = list.find((a) => a.role === 'manager');
        const deliveryDoc = list.find((a) => a.role === 'delivery_staff');

        setAdminEmail(adminDoc?.email || ROOT_OWNER_EMAIL);
        setAdminName(adminDoc?.displayName || 'অ্যাডমিন (আয়ান এন্টারপ্রাইজ)');
        setManagerEmail(managerDoc?.email || '');
        setManagerName(managerDoc?.displayName || 'ম্যানেজার');
        setDeliveryEmail(deliveryDoc?.email || '');
        setDeliveryName(deliveryDoc?.displayName || 'ডেলিভারি ম্যান');
      } catch (err: any) {
        console.error('Failed to load role assignments:', err);
        setErrorMsg('ইউজার তালিকা লোড করতে সমস্যা হয়েছে।');
      } finally {
        setLoading(false);
      }
    };

    loadAssignments();
  }, [isOpen, isRootOwner]);

  if (!isOpen || !isRootOwner) return null;

  const normalizeEmail = (val: string) => val.trim().toLowerCase();
  const isValidEmail = (val: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    const slots: { role: UserRole; email: string; displayName: string; label: string }[] = [
      { role: 'admin', email: normalizeEmail(adminEmail), displayName: clampStr(adminName, 100) || 'অ্যাডমিন', label: 'অ্যাডমিন' },
      { role: 'manager', email: normalizeEmail(managerEmail), displayName: clampStr(managerName, 100) || 'ম্যানেজার', label: 'ম্যানেজার' },
      { role: 'delivery_staff', email: normalizeEmail(deliveryEmail), displayName: clampStr(deliveryName, 100) || 'ডেলিভারি ম্যান', label: 'ডেলিভারি ম্যান' },
    ];

    const populated = slots.filter((s) => s.email.length > 0);
    if (populated.length === 0) {
      setErrorMsg('অন্তত একজন ইউজারের জিমেইল প্রদান করুন।');
      return;
    }

    for (const slot of populated) {
      if (!isValidEmail(slot.email)) {
        setErrorMsg(`${slot.label}-এর জিমেইল ঠিকানা সঠিক নয়: ${slot.email}`);
        return;
      }
    }

    const emailSet = new Set(populated.map((s) => s.email));
    if (emailSet.size !== populated.length) {
      setErrorMsg('একই জিমেইল একাধিক ভূমিকায় ব্যবহার করা যাবে না। প্রতিটি ভূমিকার জন্য আলাদা জিমেইল দিন।');
      return;
    }

    setSaving(true);
    try {
      const now = new Date().toISOString();
      const updater = clampStr(currentUser?.email || ROOT_OWNER_EMAIL, 128);

      // Delete old assignments that are no longer in the 3 slots
      const targetEmails = new Set(populated.map((s) => s.email));
      for (const existing of assignments) {
        const exEmail = normalizeEmail(existing.email);
        if (!targetEmails.has(exEmail)) {
          await deleteDoc(doc(db, 'role_assignments', exEmail));
        }
      }

      // Upsert current 3-user slot assignments
      const newList: RoleAssignment[] = [];
      for (const slot of populated) {
        const record: RoleAssignment = {
          email: slot.email,
          role: slot.role,
          displayName: slot.displayName,
          updatedAt: now,
          updatedBy: updater,
        };
        await setDoc(doc(db, 'role_assignments', slot.email), record);
        newList.push(record);
      }

      setAssignments(newList);
      setSuccessMsg('৩ ইউজারের অ্যাক্সেস ও ভূমিকা সফলভাবে সংরক্ষিত হয়েছে!');
    } catch (err: any) {
      console.error('Failed to save role assignments:', err);
      setErrorMsg(formatAppError(err, 'ইউজার সেটআপ সংরক্ষণ করা যায়নি।'));
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveSlot = async (emailToRemove: string, role: UserRole) => {
    const clean = normalizeEmail(emailToRemove);
    if (!clean) return;
    setSaving(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await deleteDoc(doc(db, 'role_assignments', clean));
      setAssignments((prev) => prev.filter((a) => normalizeEmail(a.email) !== clean));
      if (role === 'manager') setManagerEmail('');
      if (role === 'delivery_staff') setDeliveryEmail('');
      if (role === 'admin') setAdminEmail(ROOT_OWNER_EMAIL);
      setSuccessMsg('নির্বাচিত ইউজারের অ্যাক্সেস অপসারণ করা হয়েছে।');
    } catch (err: any) {
      setErrorMsg(err?.message || 'অপসারণ করতে সমস্যা হয়েছে।');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-3xl shadow-2xl max-w-2xl w-full overflow-hidden border border-slate-200 my-6">
        <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-500/20 border border-amber-400/40 flex items-center justify-center">
              <Users className="w-5 h-5 text-amber-400" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold">৩ ইউজার অ্যাক্সেস সেটআপ (RBAC)</h2>
              <p className="text-[11px] text-slate-300">
                অ্যাডমিন (শুধু দেখা), ম্যানেজার (সব কাজ) এবং ডেলিভারি ম্যান (শুধু RGB) নির্ধারণ করুন
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-slate-300 hover:text-white hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 sm:p-6 space-y-4 text-xs">
          {errorMsg && (
            <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl flex items-center gap-2 font-medium">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl flex items-center gap-2 font-bold">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          {loading ? (
            <div className="py-12 flex flex-col items-center justify-center gap-2 text-slate-500">
              <Loader2 className="w-6 h-6 animate-spin text-amber-500" />
              <span>বর্তমান ইউজার তালিকা লোড হচ্ছে...</span>
            </div>
          ) : (
            <form onSubmit={handleSave} className="space-y-4">
              {/* Slot 1: Admin (View Only) */}
              <div className="p-4 rounded-2xl border border-sky-200 bg-sky-50/50 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 font-bold text-sky-950 text-sm">
                    <Eye className="w-4 h-4 text-sky-600" />
                    <span>১. অ্যাডমিন ইউজার (তদারকি, অনুমোদন ও ডিলিট)</span>
                  </div>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-sky-100 text-sky-800">
                    Admin Oversight
                  </span>
                </div>
                <p className="text-[11px] text-slate-600">
                  সব ড্যাশবোর্ড ও রিপোর্ট দেখতে, স্টক-ইন চালান অনুমোদন/বাতিল করতে, পণ্যের সম্পূর্ণ তথ্য এডিট করতে ও যেকোনো ডাটা ডিলিট/রিসেট করতে পারবে (দৈনিক চালান ও বাকি আদায় কেবল ম্যানেজার করবে)।
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="font-semibold text-slate-700 block mb-1">অ্যাডমিন জিমেইল</label>
                    <input
                      type="email"
                      value={adminEmail}
                      onChange={(e) => setAdminEmail(e.target.value)}
                      placeholder="admin@gmail.com"
                      className="w-full p-2.5 border border-slate-300 rounded-xl bg-white font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="font-semibold text-slate-700 block mb-1">নাম / পদবি</label>
                    <input
                      type="text"
                      value={adminName}
                      onChange={(e) => setAdminName(e.target.value)}
                      placeholder="অ্যাডমিন নাম"
                      className="w-full p-2.5 border border-slate-300 rounded-xl bg-white text-xs"
                    />
                  </div>
                </div>
              </div>

              {/* Slot 2: Manager (Full Operational Control) */}
              <div className="p-4 rounded-2xl border border-emerald-200 bg-emerald-50/50 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 font-bold text-emerald-950 text-sm">
                    <ShieldCheck className="w-4 h-4 text-emerald-600" />
                    <span>২. ম্যানেজার ইউজার (সম্পূর্ণ কাজ করতে পারবে)</span>
                  </div>
                  {managerEmail && (
                    <button
                      type="button"
                      onClick={() => handleRemoveSlot(managerEmail, 'manager')}
                      className="text-rose-600 hover:text-rose-700 inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>অপসারণ</span>
                    </button>
                  )}
                </div>
                <p className="text-[11px] text-slate-600">
                  ডেলিভারি খাতা চালান, পণ্য স্টক, দাম এডিট, বাকি খাতা আদায়, RGB, খরচ ও ড্যামেজসহ অ্যাপের সকল কাজ করতে পারবে।
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="font-semibold text-slate-700 block mb-1">ম্যানেজার জিমেইল</label>
                    <input
                      type="email"
                      value={managerEmail}
                      onChange={(e) => setManagerEmail(e.target.value)}
                      placeholder="manager@gmail.com"
                      className="w-full p-2.5 border border-slate-300 rounded-xl bg-white font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="font-semibold text-slate-700 block mb-1">ম্যানেজারের নাম</label>
                    <input
                      type="text"
                      value={managerName}
                      onChange={(e) => setManagerName(e.target.value)}
                      placeholder="ম্যানেজারের নাম"
                      className="w-full p-2.5 border border-slate-300 rounded-xl bg-white text-xs"
                    />
                  </div>
                </div>
              </div>

              {/* Slot 3: Delivery Man (RGB Only) */}
              <div className="p-4 rounded-2xl border border-amber-200 bg-amber-50/50 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 font-bold text-amber-950 text-sm">
                    <Wine className="w-4 h-4 text-amber-600" />
                    <span>৩. ডেলিভারি ম্যান (শুধু RGB বোতল এন্ট্রি)</span>
                  </div>
                  {deliveryEmail && (
                    <button
                      type="button"
                      onClick={() => handleRemoveSlot(deliveryEmail, 'delivery_staff')}
                      className="text-rose-600 hover:text-rose-700 inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>অপসারণ</span>
                    </button>
                  )}
                </div>
                <p className="text-[11px] text-slate-600">
                  শুধুমাত্র আরজিবি কাচের বোতল সরবরাহ, ফেরত ও জামানত এন্ট্রি করতে পারবে; অন্য কোনো হিসাব বা মেনু দেখতে পাবে না।
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="font-semibold text-slate-700 block mb-1">ডেলিভারি ম্যান জিমেইল</label>
                    <input
                      type="email"
                      value={deliveryEmail}
                      onChange={(e) => setDeliveryEmail(e.target.value)}
                      placeholder="delivery@gmail.com"
                      className="w-full p-2.5 border border-slate-300 rounded-xl bg-white font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="font-semibold text-slate-700 block mb-1">ডেলিভারি ম্যানের নাম</label>
                    <input
                      type="text"
                      value={deliveryName}
                      onChange={(e) => setDeliveryName(e.target.value)}
                      placeholder="ডেলিভারি ম্যানের নাম"
                      className="w-full p-2.5 border border-slate-300 rounded-xl bg-white text-xs"
                    />
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-slate-200">
                <span className="text-[11px] text-slate-500">
                  মূল মালিক (<span className="font-mono">{ROOT_OWNER_EMAIL}</span>) সর্বদা সেটআপ পরিবর্তন করতে পারবেন।
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 border border-slate-300 rounded-xl text-slate-700 hover:bg-slate-50 font-semibold cursor-pointer"
                  >
                    বন্ধ করুন
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="flex items-center gap-1.5 px-5 py-2.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-xl shadow-md transition disabled:opacity-60 cursor-pointer"
                  >
                    {saving ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>সংরক্ষণ হচ্ছে...</span>
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="w-4 h-4" />
                        <span>ইউজার সেটআপ সংরক্ষণ করুন</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
