import React, { useState } from 'react';
import {
  Users,
  Search,
  Plus,
  Phone,
  MapPin,
  CheckCircle2,
  DollarSign,
  Loader2,
  FileText,
  Trash2,
  AlertCircle,
  BookOpen,
  X,
} from 'lucide-react';
import { Customer, Payment, CustomerDueRecord, Invoice } from '../types';
import {
  addCustomer,
  recordPayment,
  recordCustomerDue,
  deleteCustomerDue,
  deleteCustomer,
  deletePayment,
} from '../services/customerService';
import {
  formatBDT,
  formatBengaliDate,
  toBengaliNumber,
  getLocalISODate,
  isInvoiceDraft,
  formatAppError,
} from '../utils/bengaliUtils';
import { useAuth } from '../context/AuthContext';

interface CustomerLedgerProps {
  customers: Customer[];
  payments: Payment[];
  customerDues?: CustomerDueRecord[];
  invoices?: Invoice[];
  onRefresh: () => void;
}

export const CustomerLedger: React.FC<CustomerLedgerProps> = ({
  customers,
  payments,
  customerDues = [],
  invoices = [],
  onRefresh,
}) => {
  const { userProfile, canEditBusiness, canDeleteData, canDeleteCoreData } = useAuth();

  const [activeSubTab, setActiveSubTab] = useState<'customers' | 'dues_log' | 'payments_log'>('customers');
  const [searchTerm, setSearchTerm] = useState('');
  const [feedbackBanner, setFeedbackBanner] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [confirmDeleteDueId, setConfirmDeleteDueId] = useState<string | null>(null);
  const [confirmDeleteCustomerId, setConfirmDeleteCustomerId] = useState<string | null>(null);
  const [confirmDeletePaymentId, setConfirmDeletePaymentId] = useState<string | null>(null);

  // Modals
  const [showAddCustomerModal, setShowAddCustomerModal] = useState(false);
  const [showAddDueModal, setShowAddDueModal] = useState(false);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);

  // Add Customer Form
  const [name, setName] = useState('');
  const [shopName, setShopName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [initialDue, setInitialDue] = useState(0);
  const [isSavingCustomer, setIsSavingCustomer] = useState(false);

  // Add Due Entry Form (Linked to Delivery Invoice!)
  const [isCustomDueCustomer, setIsCustomDueCustomer] = useState(false);
  const [customDueShopName, setCustomDueShopName] = useState('');
  const [customDueOwnerName, setCustomDueOwnerName] = useState('');
  const [customDuePhone, setCustomDuePhone] = useState('');
  const [dueCustomerId, setDueCustomerId] = useState('');
  const [dueAmount, setDueAmount] = useState<number>(1000);
  const [dueInvoiceId, setDueInvoiceId] = useState('');
  const [dueDate, setDueDate] = useState(getLocalISODate());
  const [dueNote, setDueNote] = useState('');
  const [isSubmittingDue, setIsSubmittingDue] = useState(false);

  // Payment Form
  const [payAmount, setPayAmount] = useState<number>(0);
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'bkash' | 'nagad' | 'bank'>('cash');
  const [payNote, setPayNote] = useState('');
  const [payInvoiceId, setPayInvoiceId] = useState<string>('');
  const [isSubmittingPayment, setIsSubmittingPayment] = useState(false);

  const openPaymentModal = (cust: Customer) => {
    setSelectedCustomer(cust);
    setModalError(null);
    setPayAmount(cust.dueBalance > 0 ? cust.dueBalance : 0);
    setPaymentMethod('cash');
    setPayNote('');

    // Only preselect a non-draft invoice that is actually linked to this customer
    const confirmedInvoices = invoices.filter(
      (inv) => !inv.isDraft && inv.status !== 'draft'
    );
    const linkedDue = customerDues.find(
      (d) =>
        (d.customerId === cust.id || d.customerShop === cust.shopName) &&
        d.invoiceId &&
        confirmedInvoices.some((inv) => inv.id === d.invoiceId && (inv.dueAmount || 0) > 0)
    );

    const matchingInv = linkedDue
      ? confirmedInvoices.find((inv) => inv.id === linkedDue.invoiceId)
      : confirmedInvoices.find(
          (inv) =>
            (inv.customerId === cust.id ||
              (cust.shopName && inv.customerShop === cust.shopName)) &&
            (inv.dueAmount || 0) > 0
        );

    setPayInvoiceId(matchingInv?.id || '');
    setShowPaymentModal(true);
  };

  const openAddDueModal = (cust?: Customer) => {
    setModalError(null);
    if (cust) {
      setIsCustomDueCustomer(false);
      setDueCustomerId(cust.id);
    } else if (customers.length > 0) {
      setIsCustomDueCustomer(false);
      setDueCustomerId(customers[0].id);
    } else {
      setIsCustomDueCustomer(true);
      setDueCustomerId('');
    }
    const confirmedInvoices = invoices.filter((inv) => !isInvoiceDraft(inv));
    const defaultInv = confirmedInvoices.find((inv) => (inv.dueAmount || 0) > 0) || confirmedInvoices[0];
    const loggedOnDefaultInv = defaultInv
      ? customerDues
          .filter((d) => d.invoiceId === defaultInv.id)
          .reduce((s, d) => s + (d.amount || 0), 0)
      : 0;
    const unallocatedDefault = defaultInv
      ? Math.max(0, Math.round(((defaultInv.dueAmount || 0) - loggedOnDefaultInv) * 100) / 100)
      : 0;

    setCustomDueShopName('');
    setCustomDueOwnerName('');
    setCustomDuePhone('');
    setDueInvoiceId(defaultInv?.id || '');
    setDueAmount(unallocatedDefault > 0 ? unallocatedDefault : (defaultInv?.dueAmount || 0));
    setDueDate(getLocalISODate());
    setDueNote('');
    setShowAddDueModal(true);
  };

  const handleSaveCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);
    setIsSavingCustomer(true);
    try {
      await addCustomer({
        name,
        shopName,
        phone,
        address,
        initialDue: Number(initialDue) || 0,
      });
      setShowAddCustomerModal(false);
      setFeedbackBanner({ type: 'success', message: `নতুন দোকানদার "${shopName}" সফলভাবে যুক্ত হয়েছে।` });
      setName('');
      setShopName('');
      setPhone('');
      setAddress('');
      setInitialDue(0);
      onRefresh();
    } catch (err: any) {
      setModalError(formatAppError(err, 'দোকানদার সংরক্ষণে ত্রুটি হয়েছে'));
    } finally {
      setIsSavingCustomer(false);
    }
  };

  const handleRecordDue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (dueAmount <= 0) {
      setModalError('সঠিক বাকী টাকার পরিমাণ লিখুন');
      return;
    }

    let targetCustomerId = dueCustomerId;
    let targetShopName = '';

    setModalError(null);
    setIsSubmittingDue(true);
    try {
      if (isCustomDueCustomer || customers.length === 0) {
        if (!customDueShopName.trim()) {
          setModalError('অনুগ্রহ করে দোকানের নাম লিখুন');
          setIsSubmittingDue(false);
          return;
        }
        targetShopName = customDueShopName.trim();
        const existingMatch = customers.find(
          (c) => c.shopName.trim().toLowerCase() === targetShopName.toLowerCase()
        );
        if (existingMatch) {
          targetCustomerId = existingMatch.id;
        } else {
          const createdCust = await addCustomer({
            name: customDueOwnerName.trim() || targetShopName,
            shopName: targetShopName,
            phone: customDuePhone.trim() || '',
            address: '',
            initialDue: 0,
          });
          targetCustomerId = createdCust.id;
        }
      } else {
        if (!targetCustomerId) {
          setModalError('অনুগ্রহ করে দোকানদার নির্বাচন করুন অথবা কাস্টম নাম লিখুন');
          setIsSubmittingDue(false);
          return;
        }
        const selectedCust = customers.find((c) => c.id === targetCustomerId);
        targetShopName = selectedCust?.shopName || '';
      }

      const selectedInv = invoices.find((inv) => inv.id === dueInvoiceId);

      await recordCustomerDue(
        targetCustomerId,
        Number(dueAmount),
        dueDate,
        dueNote || `${selectedInv ? selectedInv.invoiceNumber : 'ডেলিভারি'} চালানের বাকি`,
        userProfile?.displayName || 'ম্যানেজার',
        dueInvoiceId,
        selectedInv?.invoiceNumber
      );
      setShowAddDueModal(false);
      onRefresh();
      setFeedbackBanner({
        type: 'success',
        message: `${targetShopName} এর নামে ${formatBengaliDate(dueDate)} তারিখে ${formatBDT(dueAmount)} টাকা বাকী নথিভুক্ত হয়েছে।`,
      });
    } catch (err: any) {
      setModalError(formatAppError(err, 'বাকী সংরক্ষণে ত্রুটি হয়েছে'));
    } finally {
      setIsSubmittingDue(false);
    }
  };

  const handleConfirmDeleteDue = async () => {
    if (!confirmDeleteDueId) return;
    try {
      await deleteCustomerDue(confirmDeleteDueId);
      setConfirmDeleteDueId(null);
      onRefresh();
      setFeedbackBanner({ type: 'success', message: 'বাকী এন্ট্রি সফলভাবে মুছে ফেলা হয়েছে।' });
    } catch (err: any) {
      setConfirmDeleteDueId(null);
      setFeedbackBanner({ type: 'error', message: formatAppError(err, 'বাকী রেকর্ড মুছতে ত্রুটি হয়েছে।') });
    }
  };

  const handleConfirmDeleteCustomer = async () => {
    if (!confirmDeleteCustomerId) return;
    try {
      await deleteCustomer(confirmDeleteCustomerId);
      setConfirmDeleteCustomerId(null);
      onRefresh();
      setFeedbackBanner({ type: 'success', message: 'দোকানদারের তথ্য সফলভাবে মুছে ফেলা হয়েছে।' });
    } catch (err: any) {
      setConfirmDeleteCustomerId(null);
      setFeedbackBanner({ type: 'error', message: formatAppError(err, 'দোকানদার মুছতে ত্রুটি হয়েছে।') });
    }
  };

  const handleConfirmDeletePayment = async () => {
    if (!confirmDeletePaymentId) return;
    try {
      await deletePayment(confirmDeletePaymentId);
      setConfirmDeletePaymentId(null);
      onRefresh();
      setFeedbackBanner({ type: 'success', message: 'ক্যাশ আদায় রেকর্ডটি মুছে ফেলা হয়েছে ও বকেয়া সমন্বয় হয়েছে।' });
    } catch (err: any) {
      setConfirmDeletePaymentId(null);
      setFeedbackBanner({ type: 'error', message: formatAppError(err, 'আদায় রেকর্ড মুছতে ত্রুটি হয়েছে।') });
    }
  };

  const formatPaymentError = (err: unknown): string =>
    formatAppError(err, 'টাকা আদায়ে ত্রুটি হয়েছে');

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCustomer || payAmount <= 0) {
      setModalError('সঠিক টাকা ও দোকানদার নির্বাচন করুন');
      return;
    }

    setModalError(null);
    setIsSubmittingPayment(true);
    try {
      await recordPayment(
        selectedCustomer.id,
        Number(payAmount),
        paymentMethod,
        payNote || 'বাকি আদায়',
        userProfile?.displayName || 'ম্যানেজার',
        payInvoiceId || undefined
      );
      setShowPaymentModal(false);
      onRefresh();
      setFeedbackBanner({
        type: 'success',
        message: payInvoiceId
          ? `${selectedCustomer.shopName} হতে ${formatBDT(payAmount)} টাকা আদায় সফল হয়েছে এবং চালানের বকেয়া সমন্বয় হয়েছে।`
          : `${selectedCustomer.shopName} হতে ${formatBDT(payAmount)} টাকা সাধারণ বকেয়া আদায় সফল হয়েছে।`,
      });
    } catch (err: any) {
      setModalError(formatPaymentError(err));
    } finally {
      setIsSubmittingPayment(false);
    }
  };

  const [dueStatusFilter, setDueStatusFilter] = useState<'all' | 'due' | 'settled'>('all');
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('list');

  const filteredCustomers = customers.filter((c) => {
    const matchesSearch =
      c.shopName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      c.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      c.phone.includes(searchTerm) ||
      c.address.toLowerCase().includes(searchTerm.toLowerCase());

    const hasDue = (c.dueBalance || 0) > 0;
    if (dueStatusFilter === 'due') return matchesSearch && hasDue;
    if (dueStatusFilter === 'settled') return matchesSearch && !hasDue;
    return matchesSearch;
  });

  const dueCustomersCount = customers.filter((c) => (c.dueBalance || 0) > 0).length;
  const settledCustomersCount = customers.filter((c) => (c.dueBalance || 0) <= 0).length;

  const totalOutstandingDue = customers.reduce((sum, c) => sum + (c.dueBalance || 0), 0);
  const totalCollected = customers.reduce((sum, c) => sum + (c.totalPaid || 0), 0);
  const totalDailyDuesLogged = customerDues.reduce((sum, d) => sum + (d.amount || 0), 0);

  return (
    <div className="space-y-6">
      {/* Top Banner & Stats */}
      <div className="bg-white p-4 sm:p-5 rounded-2xl shadow-sm border border-slate-200 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg sm:text-xl font-bold text-slate-900 flex items-center gap-2">
            <BookOpen className="w-5 h-5 text-amber-500" />
            দোকানদার বাকী খাতা ও ডেলিভারি বাকী সমন্বয় লেজার
          </h2>
          <p className="text-xs text-slate-500">
            মোট দোকানদার: <strong className="text-slate-800">{toBengaliNumber(customers.length)} টি</strong> |
            সর্বমোট বকেয়া বাকী: <strong className="text-rose-600">{formatBDT(totalOutstandingDue)}</strong> |
            মোট আদায়: <strong className="text-emerald-700">{formatBDT(totalCollected)}</strong>
          </p>
        </div>

        {canEditBusiness && (
          <div className="flex flex-wrap items-center gap-2">
            {/* Main Requested Feature: Add Delivery Due */}
            <button
              onClick={() => openAddDueModal()}
              className="flex items-center gap-1.5 px-3.5 py-2.5 bg-gradient-to-r from-rose-600 to-rose-700 hover:from-rose-500 hover:to-rose-600 text-white font-bold rounded-xl text-xs sm:text-sm shadow-md transition"
              title="প্রতিদিনের ডেলিভারিতে যে টাকা বাকি হবে, তা দোকানদারের নামে এখানে লিখুন এবং চালানে শো করবে"
            >
              <Plus className="w-4 h-4" />
              <span>+ ডেলিভারির বাকী এন্ট্রি করুন</span>
            </button>

            <button
              onClick={() => {
                setModalError(null);
                setShowAddCustomerModal(true);
              }}
              className="flex items-center gap-1.5 px-3.5 py-2.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-xl text-xs sm:text-sm shadow-md transition"
            >
              <Users className="w-4 h-4" />
              <span>+ নতুন দোকানদার যোগ</span>
            </button>
          </div>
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

      {/* Sub Tabs: Customers vs Dues Log vs Payment history */}
      <div className="flex border-b border-slate-200 space-x-2 bg-white px-4 pt-2 rounded-t-2xl">
        <button
          onClick={() => setActiveSubTab('customers')}
          className={`flex items-center gap-2 py-2.5 px-4 font-bold text-xs sm:text-sm border-b-2 transition ${
            activeSubTab === 'customers'
              ? 'border-amber-500 text-slate-950 bg-amber-50/50 rounded-t-xl'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <Users className="w-4 h-4" />
          <span>দোকানদারদের বকেয়া তালিকা ({toBengaliNumber(customers.length)})</span>
        </button>

        <button
          onClick={() => setActiveSubTab('dues_log')}
          className={`flex items-center gap-2 py-2.5 px-4 font-bold text-xs sm:text-sm border-b-2 transition ${
            activeSubTab === 'dues_log'
              ? 'border-rose-500 text-rose-700 bg-rose-50/50 rounded-t-xl'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <FileText className="w-4 h-4" />
          <span>দৈনিক ডেলিভারির বাকী লগ ({toBengaliNumber(customerDues.length)})</span>
          {customerDues.length > 0 && (
            <span className="text-[10px] bg-rose-100 text-rose-800 px-1.5 py-0.2 rounded-full">
              {formatBDT(totalDailyDuesLogged)}
            </span>
          )}
        </button>

        <button
          onClick={() => setActiveSubTab('payments_log')}
          className={`flex items-center gap-2 py-2.5 px-4 font-bold text-xs sm:text-sm border-b-2 transition ${
            activeSubTab === 'payments_log'
              ? 'border-emerald-500 text-emerald-800 bg-emerald-50/50 rounded-t-xl'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <DollarSign className="w-4 h-4" />
          <span>ক্যাশ আদায় হিস্ট্রি ({toBengaliNumber(payments.length)})</span>
        </button>
      </div>

      {/* Subtab 1: Customers Ledger */}
      {activeSubTab === 'customers' && (
        <div className="space-y-4">
          {/* Controls: Search, Status Filter, and View Switcher */}
          <div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="দোকানের নাম, প্রোপাইটার, বা মোবাইল নম্বর দিয়ে খুঁজুন..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-9 pr-4 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs sm:text-sm focus:bg-white focus:ring-2 focus:ring-amber-500"
              />
            </div>

            {/* Status Filter Buttons */}
            <div className="flex items-center gap-1.5 text-xs font-bold">
              <button
                type="button"
                onClick={() => setDueStatusFilter('all')}
                className={`px-3 py-1.5 rounded-xl transition ${
                  dueStatusFilter === 'all'
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                সকল ({toBengaliNumber(customers.length)})
              </button>
              <button
                type="button"
                onClick={() => setDueStatusFilter('due')}
                className={`flex items-center gap-1 px-3 py-1.5 rounded-xl border transition ${
                  dueStatusFilter === 'due'
                    ? 'bg-rose-600 text-white border-rose-600 shadow-xs'
                    : 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100'
                }`}
              >
                <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse"></span>
                <span>বাকি পাবো (লাল) ({toBengaliNumber(dueCustomersCount)})</span>
              </button>
              <button
                type="button"
                onClick={() => setDueStatusFilter('settled')}
                className={`flex items-center gap-1 px-3 py-1.5 rounded-xl border transition ${
                  dueStatusFilter === 'settled'
                    ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                    : 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                }`}
              >
                <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                <span>পরিশোধিত (সবুজ) ({toBengaliNumber(settledCustomersCount)})</span>
              </button>
            </div>

            {/* View Mode Toggle */}
            <div className="inline-flex p-1 bg-slate-100 rounded-xl border border-slate-200 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={`px-3 py-1 rounded-lg transition ${
                  viewMode === 'list'
                    ? 'bg-white text-slate-900 font-bold shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                তালিকা (List)
              </button>
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                className={`px-3 py-1 rounded-lg transition ${
                  viewMode === 'grid'
                    ? 'bg-white text-slate-900 font-bold shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                কার্ড (Grid)
              </button>
            </div>
          </div>

          {filteredCustomers.length === 0 ? (
            <div className="bg-white p-10 rounded-2xl border border-slate-200 text-center text-slate-400 text-xs">
              কোনো দোকানদারের তথ্য খুঁজে পাওয়া যায়নি।
            </div>
          ) : viewMode === 'list' ? (
            /* Table / List View */
            <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-900 text-white text-[11px]">
                      <th className="p-3 text-center w-10">#</th>
                      <th className="p-3">দোকানের নাম ও প্রোপাইটার</th>
                      <th className="p-3">মোবাইল ও ঠিকানা</th>
                      <th className="p-3 text-right">মোট বিল</th>
                      <th className="p-3 text-right">মোট আদায়</th>
                      <th className="p-3 text-center">বর্তমান অবস্থা (স্ট্যাটাস)</th>
                      <th className="p-3 text-right">বর্তমান বাকী</th>
                      {(canEditBusiness || canDeleteCoreData) && <th className="p-3 text-center">অ্যাকশন</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {filteredCustomers.map((cust, idx) => {
                      const hasDue = (cust.dueBalance || 0) > 0;
                      return (
                        <tr
                          key={cust.id}
                          className={`transition ${
                            hasDue
                              ? 'bg-rose-50/40 hover:bg-rose-50/80 border-l-4 border-l-rose-500'
                              : 'bg-emerald-50/20 hover:bg-emerald-50/50 border-l-4 border-l-emerald-500'
                          }`}
                        >
                          <td className="p-3 text-center text-slate-400 font-mono">
                            {toBengaliNumber(idx + 1)}
                          </td>
                          <td className="p-3 font-medium">
                            <div className="font-bold text-slate-900 text-sm">{cust.shopName}</div>
                            <div className="text-[11px] text-slate-500">{cust.name}</div>
                          </td>
                          <td className="p-3 text-slate-600">
                            <div className="flex items-center gap-1 font-mono">
                              <Phone className="w-3 h-3 text-slate-400" />
                              <span>{cust.phone}</span>
                            </div>
                            <div className="text-[11px] text-slate-500 truncate max-w-[180px]">
                              {cust.address}
                            </div>
                          </td>
                          <td className="p-3 text-right font-medium text-slate-700">
                            {formatBDT(cust.totalBilled || 0)}
                          </td>
                          <td className="p-3 text-right font-bold text-emerald-700">
                            {formatBDT(cust.totalPaid || 0)}
                          </td>
                          <td className="p-3 text-center">
                            {hasDue ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-black bg-rose-600 text-white shadow-xs">
                                <span className="w-1.5 h-1.5 rounded-full bg-white animate-ping"></span>
                                বাকি পাবো
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-black bg-emerald-600 text-white shadow-xs">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                পরিশোধিত
                              </span>
                            )}
                          </td>
                          <td className="p-3 text-right">
                            <span
                              className={`text-sm font-black ${
                                hasDue ? 'text-rose-600' : 'text-emerald-700'
                              }`}
                            >
                              {formatBDT(cust.dueBalance || 0)}
                            </span>
                          </td>
                          {(canEditBusiness || canDeleteCoreData) && (
                            <td className="p-3 text-center">
                              <div className="inline-flex items-center gap-1.5">
                                {canEditBusiness && (
                                  <>
                                    <button
                                      onClick={() => openPaymentModal(cust)}
                                      className="px-3 py-1.5 text-xs font-bold text-slate-950 bg-amber-400 hover:bg-amber-300 rounded-xl transition shadow-xs cursor-pointer"
                                      title="টাকা জমা / আদায় রেকর্ড করুন"
                                    >
                                      ক্যাশ আদায়
                                    </button>
                                    <button
                                      onClick={() => openAddDueModal(cust)}
                                      className="px-2.5 py-1.5 text-xs font-bold text-rose-700 bg-white hover:bg-rose-50 border border-rose-300 rounded-xl transition cursor-pointer"
                                      title="এই দোকানে ডেলিভারির বাকি লিখুন"
                                    >
                                      + বাকী
                                    </button>
                                  </>
                                )}
                                {canDeleteCoreData && (
                                  <button
                                    onClick={() => setConfirmDeleteCustomerId(cust.id)}
                                    className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                                    title="দোকানদার ডিলিট করুন (Admin)"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                )}
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            /* Grid Card View */
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredCustomers.map((cust) => {
                const hasDue = (cust.dueBalance || 0) > 0;
                return (
                  <div
                    key={cust.id}
                    className={`bg-white rounded-2xl p-4.5 border-2 transition-all shadow-xs flex flex-col justify-between ${
                      hasDue
                        ? 'border-rose-400 bg-rose-50/25 hover:border-rose-500 hover:shadow-md'
                        : 'border-emerald-300 bg-emerald-50/20 hover:border-emerald-400 hover:shadow-md'
                    }`}
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h3 className="font-extrabold text-slate-900 text-base leading-tight">
                            {cust.shopName}
                          </h3>
                          <p className="text-xs text-slate-500 font-semibold">{cust.name}</p>
                        </div>
                        <span
                          className={`text-xs font-black px-2.5 py-1 rounded-xl shadow-xs ${
                            hasDue
                              ? 'bg-rose-600 text-white'
                              : 'bg-emerald-600 text-white'
                          }`}
                        >
                          {hasDue ? '🔴 বাকি পাবো' : '🟢 পরিশোধিত'}
                        </span>
                      </div>

                      <div className="text-xs text-slate-600 space-y-1.5 pt-2 border-t border-slate-200">
                        <div className="flex items-center gap-1.5 font-mono">
                          <Phone className="w-3.5 h-3.5 text-slate-400" />
                          <span>{cust.phone}</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span className="truncate">{cust.address}</span>
                        </div>
                      </div>
                    </div>

                    <div className="mt-4 pt-3 border-t border-slate-200 flex items-center justify-between">
                      <div>
                        <div className="text-[10px] text-slate-500 font-semibold">
                          {hasDue ? 'দোকানে বকেয়া বাকী:' : 'অবশিষ্ট ব্যালেন্স:'}
                        </div>
                        <div
                          className={`text-lg font-black ${
                            hasDue ? 'text-rose-600' : 'text-emerald-700'
                          }`}
                        >
                          {formatBDT(cust.dueBalance || 0)}
                        </div>
                      </div>

                      {(canEditBusiness || canDeleteCoreData) && (
                        <div className="flex items-center gap-1.5">
                          {canEditBusiness && (
                            <>
                              <button
                                onClick={() => openAddDueModal(cust)}
                                className="px-2.5 py-1.5 text-xs font-bold text-rose-700 bg-white hover:bg-rose-100 border border-rose-300 rounded-xl transition"
                                title="এই দোকানদারের নামে চালানের বাকী লিখুন"
                              >
                                + বাকী
                              </button>
                              <button
                                onClick={() => openPaymentModal(cust)}
                                className="px-3.5 py-1.5 text-xs font-black text-slate-950 bg-amber-400 hover:bg-amber-300 rounded-xl transition shadow-xs"
                                title="টাকা আদায় রেকর্ড করুন"
                              >
                                ক্যাশ আদায়
                              </button>
                            </>
                          )}
                          {canDeleteCoreData && (
                            <button
                              onClick={() => setConfirmDeleteCustomerId(cust.id)}
                              className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                              title="দোকানদার ডিলিট করুন (Admin)"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Subtab 2: Daily Delivery Dues Log (Connected to Delivery Invoices!) */}
      {activeSubTab === 'dues_log' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-4 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <FileText className="w-4 h-4 text-rose-600" />
                দৈনিক ডেলিভারির বাকী রেকর্ড তালিকা
              </h3>
              <p className="text-xs text-slate-500">
                এখানে এন্ট্রি দেওয়া বাকি স্বয়ংক্রিয়ভাবে সংশ্লিষ্ট ডেলিভারি চালানে সংযুক্ত হয় এবং সেখান থেকে প্রদর্শিত হয়।
              </p>
            </div>
            {canEditBusiness && (
              <button
                onClick={() => openAddDueModal()}
                className="flex items-center gap-1 px-3 py-1.5 bg-rose-600 hover:bg-rose-500 text-white font-bold rounded-xl text-xs shadow-xs transition"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>+ নতুন বাকী এন্ট্রি</span>
              </button>
            )}
          </div>

          {customerDues.length === 0 ? (
            <div className="p-10 text-center text-slate-400 text-xs">
              এখনও কোনো ডেলিভারির বাকী এন্ট্রি করা হয়নি।
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200">
                  <tr>
                    <th className="p-3">তারিখ</th>
                    <th className="p-3">দোকানের নাম ও খদ্দের</th>
                    <th className="p-3">সংযুক্ত ডেলিভারি চালান</th>
                    <th className="p-3">মন্তব্য / বিবরণ</th>
                    <th className="p-3">নথিভুক্তকারী</th>
                    <th className="p-3 text-right">বাকী টাকা (BDT)</th>
                    {canDeleteData && <th className="p-3 text-center">অ্যাকশন</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {customerDues.map((d) => (
                    <tr key={d.id} className="hover:bg-slate-50/80">
                      <td className="p-3 font-medium text-slate-800">
                        {formatBengaliDate(d.dueDate || d.createdAt)}
                      </td>
                      <td className="p-3">
                        <strong className="text-slate-900 font-semibold">{d.customerShop}</strong>
                        <div className="text-[11px] text-slate-500">{d.customerName}</div>
                      </td>
                      <td className="p-3">
                        {d.invoiceNumber ? (
                          <span className="font-mono bg-amber-50 text-amber-900 px-2 py-0.5 rounded border border-amber-200">
                            {d.invoiceNumber}
                          </span>
                        ) : (
                          <span className="text-slate-400">সাধারণ খাতা বাকী</span>
                        )}
                      </td>
                      <td className="p-3 text-slate-600">{d.note || '-'}</td>
                      <td className="p-3 text-slate-500">{d.recordedBy}</td>
                      <td className="p-3 text-right font-extrabold text-rose-600 text-sm">
                        {formatBDT(d.amount)}
                      </td>
                      {canDeleteData && (
                        <td className="p-3 text-center">
                          <button
                            onClick={() => setConfirmDeleteDueId(d.id)}
                            className="p-1 text-slate-400 hover:text-rose-600 transition cursor-pointer"
                            title="এই বাকী রেকর্ডটি মুছুন"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-slate-50 font-bold border-t border-slate-200">
                    <td colSpan={5} className="p-3 text-right text-slate-700">
                      মোট ডেলিভারি বাকী এন্ট্রি:
                    </td>
                    <td className="p-3 text-right text-rose-700 text-sm">
                      {formatBDT(totalDailyDuesLogged)}
                    </td>
                    {canDeleteData && <td></td>}
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Subtab 3: Payments History Log */}
      {activeSubTab === 'payments_log' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-4 bg-slate-50 border-b border-slate-200">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <DollarSign className="w-4 h-4 text-emerald-600" />
              ক্যাশ আদায় ও কালেকশন হিস্ট্রি
            </h3>
          </div>

          {payments.length === 0 ? (
            <div className="p-10 text-center text-slate-400 text-xs">
              এখনও কোনো ক্যাশ আদায় এন্ট্রি করা হয়নি
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200">
                  <tr>
                    <th className="p-3">তারিখ</th>
                    <th className="p-3">দোকানের নাম</th>
                    <th className="p-3">মাধ্যম</th>
                    <th className="p-3">বিবরণ / চালান</th>
                    <th className="p-3">আদায়কারী</th>
                    <th className="p-3 text-right">আদায়কৃত টাকা (BDT)</th>
                    {canDeleteCoreData && <th className="p-3 text-center">অ্যাকশন</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {payments.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50/80">
                      <td className="p-3 font-medium text-slate-800">
                        {formatBengaliDate(p.createdAt)}
                      </td>
                      <td className="p-3 font-bold text-slate-900">{p.customerShop}</td>
                      <td className="p-3">
                        <span className="uppercase text-[10px] bg-slate-100 px-2 py-0.5 rounded font-mono">
                          {p.paymentMethod}
                        </span>
                      </td>
                      <td className="p-3 text-slate-600">{p.note || '-'}</td>
                      <td className="p-3 text-slate-500">{p.collectedBy}</td>
                      <td className="p-3 text-right font-extrabold text-emerald-700 text-sm">
                        {formatBDT(p.amount)}
                      </td>
                      {canDeleteCoreData && (
                        <td className="p-3 text-center">
                          <button
                            onClick={() => setConfirmDeletePaymentId(p.id)}
                            className="p-1 text-slate-400 hover:text-rose-600 transition cursor-pointer"
                            title="এই আদায় রেকর্ডটি মুছুন (Admin)"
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
      )}

      {/* Modal 1: Add Delivery Due (The core user request) */}
      {showAddDueModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-2xl max-w-lg w-full p-6 space-y-4 border border-slate-200">
            <div className="flex items-center justify-between pb-2 border-b">
              <div className="flex items-center gap-2">
                <div className="w-9 h-9 rounded-xl bg-rose-100 flex items-center justify-center text-rose-600">
                  <FileText className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    দৈনিক ডেলিভারির বাকী এন্ট্রি
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    দোকানদারের নামে লিখলে এই টাকা সংযুক্ত ডেলিভারি চালানে শো করবে
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowAddDueModal(false)}
                className="text-slate-400 hover:text-slate-600 p-1"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleRecordDue} className="space-y-3 text-xs">
              {modalError && (
                <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl flex items-center gap-2 font-semibold">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{modalError}</span>
                </div>
              )}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="font-bold text-slate-700">
                    দোকানদার / কাস্টমার *
                  </label>
                  {customers.length > 0 && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setIsCustomDueCustomer(false)}
                        className={`px-2 py-0.5 rounded-lg text-[10px] font-bold transition cursor-pointer ${
                          !isCustomDueCustomer
                            ? 'bg-rose-600 text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        তালিকা থেকে
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsCustomDueCustomer(true)}
                        className={`px-2 py-0.5 rounded-lg text-[10px] font-bold transition cursor-pointer ${
                          isCustomDueCustomer
                            ? 'bg-rose-600 text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        কাস্টম নাম লিখুন
                      </button>
                    </div>
                  )}
                </div>

                {!isCustomDueCustomer && customers.length > 0 ? (
                  <select
                    value={dueCustomerId}
                    onChange={(e) => setDueCustomerId(e.target.value)}
                    className="w-full p-2.5 border border-slate-300 rounded-xl bg-white font-bold text-slate-900 text-xs"
                    required={!isCustomDueCustomer}
                  >
                    <option value="">দোকানদার নির্বাচন করুন...</option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.shopName} ({c.name}) - বর্তমান বাকী: {formatBDT(c.dueBalance)}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="space-y-2">
                    <input
                      type="text"
                      value={customDueShopName}
                      onChange={(e) => setCustomDueShopName(e.target.value)}
                      placeholder="দোকানের নাম লিখুন (যেমন: সততা জেনারেল স্টোর) *"
                      className="w-full p-2.5 border border-rose-300 rounded-xl bg-white font-bold text-slate-900 text-xs focus:ring-2 focus:ring-rose-500"
                      required={isCustomDueCustomer || customers.length === 0}
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={customDueOwnerName}
                        onChange={(e) => setCustomDueOwnerName(e.target.value)}
                        placeholder="মালিক / খদ্দের নাম (ঐচ্ছিক)"
                        className="w-full p-2 border border-slate-300 rounded-xl bg-white text-xs"
                      />
                      <input
                        type="tel"
                        value={customDuePhone}
                        onChange={(e) => setCustomDuePhone(e.target.value)}
                        placeholder="মোবাইল নম্বর (ঐচ্ছিক)"
                        className="w-full p-2 border border-slate-300 rounded-xl bg-white text-xs"
                      />
                    </div>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">
                    বাকি টাকার পরিমাণ (BDT) *
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={dueAmount}
                    onChange={(e) => setDueAmount(parseFloat(e.target.value) || 0)}
                    className="w-full p-2.5 border border-rose-300 rounded-xl font-extrabold text-sm text-rose-700 bg-white"
                    placeholder="টাকা"
                    required
                  />
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">
                    ডেলিভারির তারিখ *
                  </label>
                  <input
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="w-full p-2.5 border border-slate-300 rounded-xl bg-white font-medium"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">
                  সংযুক্ত ডেলিভারি চালান নির্বাচন করুন (ঐচ্ছিক):
                </label>
                <select
                  value={dueInvoiceId}
                  onChange={(e) => {
                    const invId = e.target.value;
                    setDueInvoiceId(invId);
                    const inv = invoices.find((item) => item.id === invId);
                    if (inv) {
                      const logged = customerDues
                        .filter((d) => d.invoiceId === inv.id)
                        .reduce((s, d) => s + (d.amount || 0), 0);
                      const unallocated = Math.max(0, Math.round(((inv.dueAmount || 0) - logged) * 100) / 100);
                      if (unallocated > 0) setDueAmount(unallocated);
                      else if ((inv.dueAmount || 0) > 0) setDueAmount(inv.dueAmount);
                    }
                  }}
                  className="w-full p-2.5 border border-slate-300 rounded-xl bg-white font-medium text-xs text-slate-800"
                >
                  <option value="">চালান নির্বাচন না করলেও তারিখ অনুযায়ী শো করবে</option>
                  {invoices.map((inv) => (
                    <option key={inv.id} value={inv.id}>
                      {inv.invoiceNumber} - {inv.vanName || inv.customerShop} ({inv.deliveryDate || inv.createdAt.slice(0, 10)}) — {(inv.dueAmount || 0) > 0 ? `বাকি: ৳${inv.dueAmount}` : 'পরিশোধিত'}
                    </option>
                  ))}
                </select>

                {(() => {
                  const selectedInv = invoices.find((inv) => inv.id === dueInvoiceId);
                  if (!selectedInv) return null;
                  const loggedOnInv = customerDues
                    .filter((d) => d.invoiceId === selectedInv.id)
                    .reduce((s, d) => s + (d.amount || 0), 0);
                  const remainingUnallocated = Math.max(
                    0,
                    Math.round(((selectedInv.dueAmount || 0) - loggedOnInv) * 100) / 100
                  );
                  return (
                    <div className="mt-2 p-3 rounded-xl border border-amber-300 bg-amber-50/70 space-y-1.5 text-[11px]">
                      <div className="flex items-center justify-between font-bold text-slate-800">
                        <span>নির্বাচিত চালান: <span className="font-mono">{selectedInv.invoiceNumber}</span></span>
                        <button
                          type="button"
                          onClick={() =>
                            setDueAmount(
                              remainingUnallocated > 0 ? remainingUnallocated : (selectedInv.dueAmount || 0)
                            )
                          }
                          className="px-2 py-0.5 bg-rose-600 hover:bg-rose-500 text-white rounded-lg font-bold text-[10px] cursor-pointer"
                        >
                          সম্পূর্ণ বাকি বসাও
                        </button>
                      </div>
                      <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-slate-700">
                        <div className="flex justify-between">
                          <span>মোট বিল:</span>
                          <strong>{formatBDT(selectedInv.netAfterReturns || selectedInv.netTotal)}</strong>
                        </div>
                        <div className="flex justify-between">
                          <span>জমা ক্যাশ:</span>
                          <strong className="text-emerald-700">{formatBDT(selectedInv.paidAmount || 0)}</strong>
                        </div>
                        <div className="flex justify-between">
                          <span>চালানে বাকি:</span>
                          <strong className="text-rose-700">{formatBDT(selectedInv.dueAmount || 0)}</strong>
                        </div>
                        <div className="flex justify-between">
                          <span>খাতায় এন্ট্রি:</span>
                          <strong className="text-slate-900">{formatBDT(loggedOnInv)}</strong>
                        </div>
                      </div>
                      <div className="flex justify-between pt-1 border-t border-amber-200 font-extrabold text-rose-800">
                        <span>অবশিষ্ট অ-বণ্টিত বাকি:</span>
                        <span>{formatBDT(remainingUnallocated)}</span>
                      </div>
                    </div>
                  );
                })()}
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">
                  মন্তব্য / বিবরণ
                </label>
                <input
                  type="text"
                  value={dueNote}
                  onChange={(e) => setDueNote(e.target.value)}
                  placeholder="যেমন: ৫ কার্টন কোক ও ৩ কার্টন ফান্টার বাকী"
                  className="w-full p-2.5 border border-slate-300 rounded-xl bg-white"
                />
              </div>

              <div className="p-3 bg-amber-50 rounded-xl border border-amber-200 text-amber-900 text-[11px] flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span>
                  এই বাকী টাকা দোকানদারের বর্তমান লেজারে যোগ হবে এবং সংশ্লিষ্ট ডেলিভারি চালানের সামারিতে &quot;বাকি খাতা হতে এন্ট্রি&quot; হিসেবে প্রদর্শিত হবে।
                </span>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t">
                <button
                  type="button"
                  onClick={() => setShowAddDueModal(false)}
                  className="px-4 py-2 border rounded-xl text-slate-600 hover:bg-slate-50"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingDue}
                  className="flex items-center gap-1.5 px-5 py-2.5 bg-rose-600 hover:bg-rose-500 text-white font-bold rounded-xl shadow-md transition disabled:opacity-50"
                >
                  {isSubmittingDue ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>সংরক্ষণ হচ্ছে...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      <span>বাকী নিশ্চিত করুন</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal 2: Add Customer Modal */}
      {showAddCustomerModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-xl max-w-md w-full p-6 space-y-4 border border-slate-200">
            <h3 className="text-base font-bold text-slate-900">
              নতুন দোকানদার / রিটেইলার নিবন্ধন
            </h3>

            {modalError && (
              <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl flex items-center gap-2 text-xs font-semibold">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{modalError}</span>
              </div>
            )}

            <form onSubmit={handleSaveCustomer} className="space-y-3 text-xs">
              <div>
                <label className="font-bold text-slate-700 block mb-1">দোকানের নাম *</label>
                <input
                  type="text"
                  value={shopName}
                  onChange={(e) => setShopName(e.target.value)}
                  placeholder="যেমন: সততা জেনারেল স্টোর"
                  className="w-full p-2 border border-slate-300 rounded-lg font-medium"
                  required
                />
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">প্রোপাইটার / স্বত্বাধিকারী</label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="যেমন: মোঃ রফিকুল ইসলাম"
                  className="w-full p-2 border border-slate-300 rounded-lg"
                  required
                />
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">মোবাইল নম্বর (ঐচ্ছিক)</label>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="যেমন: ০১৭১১-২২৩৩৪৪"
                  className="w-full p-2 border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">দোকানের ঠিকানা / বাজার</label>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="যেমন: মিরপুর ১০ গোলচত্বর, ঢাকা"
                  className="w-full p-2 border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">পূর্বের প্রারম্ভিক বাকী (ঐচ্ছিক)</label>
                <input
                  type="number"
                  min="0"
                  value={initialDue}
                  onChange={(e) => setInitialDue(parseFloat(e.target.value) || 0)}
                  className="w-full p-2 border border-slate-300 rounded-lg"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t">
                <button
                  type="button"
                  onClick={() => setShowAddCustomerModal(false)}
                  className="px-4 py-2 border rounded-lg text-slate-600 hover:bg-slate-50"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={isSavingCustomer}
                  className="px-5 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-lg shadow-sm"
                >
                  {isSavingCustomer ? 'সংরক্ষণ হচ্ছে...' : 'দোকানদার সংরক্ষণ'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal 3: Record Payment Modal */}
      {showPaymentModal && selectedCustomer && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-xl max-w-md w-full p-6 space-y-4 border border-slate-200">
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <DollarSign className="w-5 h-5 text-emerald-600" />
              ক্যাশ আদায় রেকর্ড: {selectedCustomer.shopName}
            </h3>

            <div className="p-3 bg-slate-50 rounded-xl border text-xs space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-500">প্রোপাইটার:</span>
                <span className="font-semibold">{selectedCustomer.name}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">বর্তমান বকেয়া বাকী:</span>
                <span className="font-bold text-rose-600">{formatBDT(selectedCustomer.dueBalance)}</span>
              </div>
            </div>

            <form onSubmit={handleRecordPayment} className="space-y-3 text-xs">
              {modalError && (
                <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl flex items-center gap-2 font-semibold">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{modalError}</span>
                </div>
              )}
              <div>
                <label className="font-bold text-slate-700 block mb-1">আদায়কৃত টাকার পরিমাণ (BDT) *</label>
                <input
                  type="number"
                  step="any"
                  min="0.01"
                  value={payAmount}
                  onChange={(e) => setPayAmount(parseFloat(e.target.value) || 0)}
                  className="w-full p-2.5 border border-emerald-300 rounded-xl font-bold text-base text-emerald-800 bg-white"
                  required
                />
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">পেমেন্ট মাধ্যম</label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as any)}
                  className="w-full p-2 border border-slate-300 rounded-lg bg-white"
                >
                  <option value="cash">নগদ ক্যাশ (Cash)</option>
                  <option value="bkash">বিকাশ (bKash)</option>
                  <option value="nagad">নগদ ওয়ালেট (Nagad)</option>
                  <option value="bank">ব্যাংক ট্রান্সফার / চেক</option>
                </select>
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">
                  সংযুক্ত চালান / ভাউচার (ঐচ্ছিক):
                </label>
                <select
                  value={payInvoiceId}
                  onChange={(e) => {
                    const invId = e.target.value;
                    setPayInvoiceId(invId);
                    const selectedInv = invoices.find((inv) => inv.id === invId);
                    if (selectedInv && (selectedInv.dueAmount || 0) > 0) {
                      setPayAmount(selectedInv.dueAmount);
                    }
                  }}
                  className="w-full p-2 border border-slate-300 rounded-lg bg-white font-medium text-xs text-slate-800"
                >
                  <option value="">সকল বাকির সাধারণ সমন্বয় (কোনো নির্দিষ্ট চালান নয়)</option>
                  {invoices
                    .filter((inv) => !inv.isDraft && inv.status !== 'draft')
                    .map((inv) => (
                      <option key={inv.id} value={inv.id}>
                        {inv.invoiceNumber} - {inv.vanName || inv.customerShop} ({inv.deliveryDate || inv.createdAt.slice(0, 10)}) {inv.dueAmount ? `(বাকি ৳${inv.dueAmount})` : (inv.status === 'paid' ? '(পরিশোধিত)' : '')}
                      </option>
                    ))}
                </select>
                <p className="text-[10px] text-slate-500 mt-0.5">
                  * চালান নির্বাচন করলে উক্ত চালানের বাকি সমন্বয় হয়ে পরিশোধিত হিসেবে চিহ্নিত হবে
                </p>
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">মন্তব্য / রসিদ নম্বর</label>
                <input
                  type="text"
                  value={payNote}
                  onChange={(e) => setPayNote(e.target.value)}
                  placeholder="যেমন: দোকান ভিজিটের সময় নগদ আদায়"
                  className="w-full p-2 border border-slate-300 rounded-lg"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t">
                <button
                  type="button"
                  onClick={() => setShowPaymentModal(false)}
                  className="px-4 py-2 border rounded-lg text-slate-600 hover:bg-slate-50"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingPayment}
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-lg shadow-sm"
                >
                  {isSubmittingPayment ? 'আদায় হচ্ছে...' : 'ক্যাশ আদায় সংরক্ষণ'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Due Confirmation Modal */}
      {confirmDeleteDueId && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl max-w-sm w-full p-5 space-y-4 border border-slate-200">
            <h3 className="text-sm font-bold text-slate-900">বাকী এন্ট্রি মুছে ফেলার নিশ্চিতকরণ</h3>
            <p className="text-xs text-slate-600">
              আপনি কি এই বাকী এন্ট্রিটি মুছে ফেলতে চান? এটি কাস্টমারের বকেয়া থেকে বিয়োগ হবে।
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteDueId(null)}
                className="px-4 py-2 border border-slate-300 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteDue}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs font-bold shadow-xs"
              >
                মুছে ফেলুন
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Customer Confirmation Modal (Admin) */}
      {confirmDeleteCustomerId && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl max-w-sm w-full p-5 space-y-4 border border-slate-200">
            <h3 className="text-sm font-bold text-slate-900">দোকানদার ডিলিট নিশ্চিতকরণ</h3>
            <p className="text-xs text-slate-600">
              আপনি কি নিশ্চিতভাবে এই দোকানদারের লেজার প্রোফাইলটি স্থায়ীভাবে মুছে ফেলতে চান?
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteCustomerId(null)}
                className="px-4 py-2 border border-slate-300 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteCustomer}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs font-bold shadow-xs"
              >
                ডিলিট করুন
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Payment Confirmation Modal (Admin) */}
      {confirmDeletePaymentId && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl max-w-sm w-full p-5 space-y-4 border border-slate-200">
            <h3 className="text-sm font-bold text-slate-900">ক্যাশ আদায় ডিলিট নিশ্চিতকরণ</h3>
            <p className="text-xs text-slate-600">
              আপনি কি এই ক্যাশ আদায় রেকর্ডটি মুছে ফেলতে চান? মুছে ফেললে সংশ্লিষ্ট দোকানদার ও চালানের বকেয়া পুনরায় সমন্বয় হবে।
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDeletePaymentId(null)}
                className="px-4 py-2 border border-slate-300 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={handleConfirmDeletePayment}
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
