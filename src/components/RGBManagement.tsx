import React, { useState, useMemo } from 'react';
import {
  Wine,
  RotateCcw,
  Search,
  CheckCircle2,
  Trash2,
  AlertCircle,
  FileText,
  Boxes,
  ArrowDownLeft,
  ArrowUpRight,
  Loader2,
  DollarSign,
  X,
} from 'lucide-react';
import { RGBRecord, Customer, Invoice } from '../types';
import {
  recordRGBTransaction,
  deleteRGBRecord,
  calculateRGBShopSummaries,
  COMMON_RGB_BOTTLE_TYPES,
} from '../services/rgbService';
import {
  formatBengaliDate,
  toBengaliNumber,
  formatBDT,
  getLocalISODate,
  formatAppError,
} from '../utils/bengaliUtils';
import { useAuth } from '../context/AuthContext';

interface RGBManagementProps {
  records: RGBRecord[];
  customers: Customer[];
  invoices?: Invoice[];
  onRefresh: () => void;
}

export const RGBManagement: React.FC<RGBManagementProps> = ({
  records,
  customers,
  invoices = [],
  onRefresh,
}) => {
  const { userProfile, canManageRGB, canDeleteData, isDeliveryStaff } = useAuth();

  const [activeTab, setActiveTab] = useState<'shop_ledger' | 'transactions_log'>('shop_ledger');
  const [statusFilter, setStatusFilter] = useState<'all' | 'due' | 'shop_receivable' | 'settled'>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [feedbackBanner, setFeedbackBanner] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [confirmDeleteRecordId, setConfirmDeleteRecordId] = useState<string | null>(null);

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalAction, setModalAction] = useState<'give' | 'return'>('give');

  // Custom Customer vs Registered/Existing Shop
  const [isCustomCustomer, setIsCustomCustomer] = useState(false);
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [customShopName, setCustomShopName] = useState('');
  const [customOwnerName, setCustomOwnerName] = useState('');
  const [customPhone, setCustomPhone] = useState('');

  // Bottle Details & Deposit (জামানত)
  const [bottleType, setBottleType] = useState(COMMON_RGB_BOTTLE_TYPES[0]);
  const [cases, setCases] = useState<number>(3);
  const [instantReturnedCases, setInstantReturnedCases] = useState<number>(0);
  const [looseBottles, setLooseBottles] = useState<number>(0);
  const [depositAmount, setDepositAmount] = useState<number>(0);
  const [depositRefund, setDepositRefund] = useState<number>(0);
  const [transDate, setTransDate] = useState(getLocalISODate());
  const [selectedInvoiceId, setSelectedInvoiceId] = useState('');
  const [note, setNote] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Compute Shop Summaries
  const shopSummaries = useMemo(
    () => calculateRGBShopSummaries(customers, records),
    [customers, records]
  );

  // Selectable shop options (uses registered customers if loaded, or existing RGB ledger shops for delivery_staff)
  const selectableShops = useMemo(() => {
    if (customers.length > 0) {
      return customers.map((c) => {
        const shopSum = shopSummaries.find((s) => s.customerId === c.id);
        return {
          id: c.id,
          shopName: c.shopName,
          ownerName: c.name,
          phone: c.phone,
          isCustomRecord: false,
          balanceCases: shopSum?.balanceCases || 0,
        };
      });
    }
    return shopSummaries.map((s) => ({
      id: s.customerId,
      shopName: s.shopName,
      ownerName: s.ownerName,
      phone: s.phone,
      isCustomRecord: s.isCustomCustomer,
      balanceCases: s.balanceCases || 0,
    }));
  }, [customers, shopSummaries]);

  // Filtered Summaries
  const filteredSummaries = useMemo(() => {
    return shopSummaries.filter((s) => {
      const matchesSearch =
        s.shopName.toLowerCase().includes(searchTerm.toLowerCase()) ||
        s.ownerName.toLowerCase().includes(searchTerm.toLowerCase()) ||
        s.phone.includes(searchTerm);

      if (statusFilter === 'due') {
        return matchesSearch && (s.status === 'due' || s.depositStatus === 'due');
      }
      if (statusFilter === 'shop_receivable') {
        return matchesSearch && s.status === 'shop_receivable';
      }
      if (statusFilter === 'settled') {
        return matchesSearch && s.status === 'settled' && s.depositStatus === 'settled';
      }
      return matchesSearch;
    });
  }, [shopSummaries, searchTerm, statusFilter]);

  // Overall Statistics
  const totalCasesGiven = records
    .filter((r) => r.action === 'give')
    .reduce((sum, r) => sum + (r.cases || 0), 0);

  const totalCasesReturned = records
    .filter((r) => r.action === 'return')
    .reduce((sum, r) => sum + (r.cases || 0), 0);

  const totalDueFromShops = Math.round(
    shopSummaries
      .filter((s) => s.balanceCases > 0)
      .reduce((sum, s) => sum + s.balanceCases, 0) * 100
  ) / 100;

  const totalOwedToShops = Math.round(
    shopSummaries
      .filter((s) => s.balanceCases < 0)
      .reduce((sum, s) => sum + Math.abs(s.balanceCases), 0) * 100
  ) / 100;

  const totalDepositGiven = records.reduce((sum, r) => sum + (r.depositAmount || 0), 0);
  const totalDepositRefunded = records.reduce((sum, r) => sum + (r.depositRefund || 0), 0);
  const totalOutstandingDeposit = Math.max(0, Math.round((totalDepositGiven - totalDepositRefunded) * 100) / 100);

  const totalDueShopsCount = shopSummaries.filter((s) => s.status === 'due' || s.depositStatus === 'due').length;
  const totalShopReceivableCount = shopSummaries.filter((s) => s.status === 'shop_receivable').length;
  const totalSettledShopsCount = shopSummaries.filter((s) => s.status === 'settled' && s.depositStatus === 'settled').length;

  const openActionModal = (action: 'give' | 'return', defaultCustId?: string) => {
    setModalAction(action);
    setModalError(null);
    if (defaultCustId) {
      if (defaultCustId.startsWith('custom_')) {
        setIsCustomCustomer(true);
        const summ = shopSummaries.find((s) => s.customerId === defaultCustId);
        setCustomShopName(summ?.shopName || '');
        setCustomOwnerName(summ?.ownerName || '');
        setCustomPhone(summ?.phone || '');
        setSelectedCustomerId('');
      } else {
        setIsCustomCustomer(false);
        setSelectedCustomerId(defaultCustId);
      }
    } else if (selectableShops.length > 0) {
      setIsCustomCustomer(false);
      setSelectedCustomerId(selectableShops[0].id);
    } else {
      setIsCustomCustomer(true);
      setSelectedCustomerId('');
    }

    setBottleType(COMMON_RGB_BOTTLE_TYPES[0]);
    setCases(3);
    setInstantReturnedCases(0);
    setLooseBottles(0);
    setDepositAmount(0);
    setDepositRefund(0);
    setTransDate(getLocalISODate());
    setSelectedInvoiceId('');
    setNote('');
    setIsModalOpen(true);
  };

  const handleSaveTransaction = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);

    const selectedShop = !isCustomCustomer
      ? selectableShops.find((s) => s.id === selectedCustomerId)
      : null;

    const targetShopName = isCustomCustomer
      ? customShopName.trim()
      : selectedShop?.shopName || '';

    if (!targetShopName || cases <= 0) {
      setModalError('অনুগ্রহ করে সঠিক দোকান ও কেস সংখ্যা নির্বাচন বা প্রদান করুন');
      return;
    }

    const selectedInv = invoices.find((inv) => inv.id === selectedInvoiceId);
    const resolvedIsCustom = isCustomCustomer || Boolean(selectedShop?.isCustomRecord);
    const resolvedCustomerId = resolvedIsCustom ? '' : selectedCustomerId;

    setIsSubmitting(true);
    try {
      // 1. Record Primary Transaction
      await recordRGBTransaction({
        customerId: resolvedCustomerId,
        customerShop: targetShopName,
        customerName: isCustomCustomer
          ? (customOwnerName.trim() || targetShopName)
          : (selectedShop?.ownerName || targetShopName),
        customerPhone: isCustomCustomer ? customPhone.trim() : (selectedShop?.phone || ''),
        isCustomCustomer: resolvedIsCustom,
        action: modalAction,
        bottleType,
        cases: Number(cases),
        looseBottles: Number(looseBottles) || 0,
        depositAmount: Number(depositAmount) || 0,
        depositRefund: Number(depositRefund) || 0,
        date: transDate,
        invoiceId: selectedInvoiceId,
        invoiceNumber: selectedInv?.invoiceNumber,
        note: note || (modalAction === 'give' && Number(instantReturnedCases) > 0 ? `${toBengaliNumber(cases)} কেস ভালো বোতল দেওয়া হয়েছে` : ''),
        recordedBy: userProfile?.displayName || 'স্টাফ',
      });

      // 2. If instant empty bottles were returned at the time of delivery
      if (modalAction === 'give' && Number(instantReturnedCases) > 0) {
        await recordRGBTransaction({
          customerId: resolvedCustomerId,
          customerShop: targetShopName,
          customerName: isCustomCustomer
            ? (customOwnerName.trim() || targetShopName)
            : (selectedShop?.ownerName || targetShopName),
          customerPhone: isCustomCustomer ? customPhone.trim() : (selectedShop?.phone || ''),
          isCustomCustomer: resolvedIsCustom,
          action: 'return',
          bottleType,
          cases: Number(instantReturnedCases),
          looseBottles: 0,
          depositAmount: 0,
          depositRefund: 0,
          date: transDate,
          invoiceId: selectedInvoiceId,
          invoiceNumber: selectedInv?.invoiceNumber,
          note: 'ডেলিভারির সময় তাৎক্ষণিক খালি বোতল ফেরত প্রাপ্তি',
          recordedBy: userProfile?.displayName || 'স্টাফ',
        });
      }

      setIsModalOpen(false);
      onRefresh();

      const netDiff = modalAction === 'give' ? Math.round((Number(cases) - Number(instantReturnedCases)) * 100) / 100 : 0;
      const giveOutcomeText =
        netDiff > 0
          ? `দোকানদারের কাছে পাওয়া যাবে = ${toBengaliNumber(netDiff)} কেস`
          : netDiff < 0
          ? `দোকানদার বোতল পাবে = ${toBengaliNumber(Math.abs(netDiff))} কেস`
          : 'পরিশোধিত (০ কেস)';
      const successMsg = modalAction === 'give'
        ? `${targetShopName}: ${toBengaliNumber(cases)} কেস সরবরাহ ও ${toBengaliNumber(instantReturnedCases)} কেস তাৎক্ষণিক ফেরত গ্রহণ সম্পন্ন (${giveOutcomeText})`
        : `${targetShopName} হতে ${toBengaliNumber(cases)} কেস খালি বোতল ফেরত গ্রহণ সম্পন্ন হয়েছে।`;
      setFeedbackBanner({ type: 'success', message: successMsg });
    } catch (err: any) {
      setModalError(formatAppError(err, 'আরজিবি লেনদেন সংরক্ষণে ত্রুটি হয়েছে'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmDeleteRecord = async () => {
    if (!confirmDeleteRecordId) return;
    try {
      await deleteRGBRecord(confirmDeleteRecordId);
      setConfirmDeleteRecordId(null);
      onRefresh();
      setFeedbackBanner({ type: 'success', message: 'আরজিবি রেকর্ডটি সফলভাবে মুছে ফেলা হয়েছে।' });
    } catch (err: any) {
      setConfirmDeleteRecordId(null);
      setFeedbackBanner({ type: 'error', message: formatAppError(err, 'রেকর্ড মুছতে ত্রুটি হয়েছে') });
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Banner & Quick Metrics */}
      <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-sm flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg sm:text-xl font-bold text-slate-900 flex items-center gap-2">
            <Wine className="w-5 h-5 text-amber-500" />
            <span>আরজিবি কাচের বোতল হিসাব ও জামানত লেজার (RGB Management)</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            দোকানদারদের সরবরাহকৃত কাচের বোতলের কেস, খালি বোতল ফেরত ও বোতলের জামানত (Deposit) ট্র্যাকিং।
          </p>
        </div>

        {/* Action Buttons (Manager & Delivery Staff) */}
        {canManageRGB && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => openActionModal('give')}
              className="flex items-center gap-1.5 px-4 py-2.5 bg-rose-600 hover:bg-rose-500 text-white font-extrabold rounded-xl text-xs sm:text-sm shadow-md transition cursor-pointer"
              title="দোকানে নতুন কাচের বোতল সরবরাহ এন্ট্রি করুন"
            >
              <ArrowUpRight className="w-4 h-4" />
              <span>+ কাচের বোতল সরবরাহ</span>
            </button>

            <button
              onClick={() => openActionModal('return')}
              className="flex items-center gap-1.5 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold rounded-xl text-xs sm:text-sm shadow-md transition cursor-pointer"
              title="দোকান হতে খালি কাচের বোতল ফেরত গ্রহণ এন্ট্রি করুন"
            >
              <ArrowDownLeft className="w-4 h-4" />
              <span>+ খালি বোতল ফেরত গ্রহণ</span>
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

      {/* 4 Core KPI Metrics Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Total Cases Issued */}
        <div className="bg-white p-4 sm:p-5 rounded-3xl border border-slate-200 shadow-xs space-y-2">
          <div className="flex items-center justify-between text-slate-500 text-xs font-semibold">
            <span>মোট সরবরাহকৃত বোতল</span>
            <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center font-bold">
              <Boxes className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl sm:text-3xl font-black text-slate-900">
            {toBengaliNumber(totalCasesGiven)} <span className="text-sm font-semibold text-slate-500">কেস</span>
          </div>
          <p className="text-[11px] text-slate-400">
            দোকানদারদের নিকট বিতরণকৃত পূর্ণ কেস
          </p>
        </div>

        {/* Total Cases Returned */}
        <div className="bg-white p-4 sm:p-5 rounded-3xl border border-slate-200 shadow-xs space-y-2">
          <div className="flex items-center justify-between text-slate-500 text-xs font-semibold">
            <span>মোট ফেরত প্রাপ্ত বোতল</span>
            <div className="w-8 h-8 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center font-bold">
              <RotateCcw className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl sm:text-3xl font-black text-emerald-700">
            {toBengaliNumber(totalCasesReturned)} <span className="text-sm font-semibold text-emerald-600">কেস</span>
          </div>
          <p className="text-[11px] text-slate-400">
            দোকান হতে ডিপোতে জমা হওয়া খালি কেস
          </p>
        </div>

        {/* Total Outstanding / Receivable Bottles */}
        <div className="bg-gradient-to-br from-rose-500/10 via-rose-500/5 to-white p-4 sm:p-5 rounded-3xl border-2 border-rose-300 shadow-xs space-y-2">
          <div className="flex items-center justify-between text-rose-700 text-xs font-bold">
            <span>দোকানদারের কাছে পাওয়া যাবে</span>
            <div className="w-8 h-8 rounded-xl bg-rose-600 text-white flex items-center justify-center font-bold shadow-xs">
              <Wine className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl sm:text-3xl font-black text-rose-600">
            {toBengaliNumber(totalDueFromShops)} <span className="text-sm font-semibold text-rose-700">কেস</span>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] font-semibold pt-1 border-t border-rose-200">
            <span className="text-rose-800">পাওয়া যাবে: {toBengaliNumber(totalDueShopsCount)} দোকান</span>
            {totalOwedToShops > 0 ? (
              <span className="text-sky-700 font-bold">
                দোকানদার পাবে: {toBengaliNumber(totalOwedToShops)} কেস ({toBengaliNumber(totalShopReceivableCount)})
              </span>
            ) : (
              <span className="text-emerald-700">পরিশোধিত: {toBengaliNumber(totalSettledShopsCount)} টি</span>
            )}
          </div>
        </div>

        {/* Bottle Deposit (জামানত) Overview */}
        <div className="bg-gradient-to-br from-amber-500/10 via-amber-500/5 to-white p-4 sm:p-5 rounded-3xl border-2 border-amber-300 shadow-xs space-y-2">
          <div className="flex items-center justify-between text-amber-800 text-xs font-bold">
            <span>কাচের খালি বোতলে জামানত ব্যালেন্স</span>
            <div className="w-8 h-8 rounded-xl bg-amber-600 text-white flex items-center justify-center font-bold shadow-xs">
              <DollarSign className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl sm:text-3xl font-black text-amber-900">
            {formatBDT(totalOutstandingDeposit)}
          </div>
          <div className="flex items-center justify-between text-[11px] text-slate-600 pt-1 border-t border-amber-200">
            <span>গৃহীত: {formatBDT(totalDepositGiven)}</span>
            <span>ফেরত: {formatBDT(totalDepositRefunded)}</span>
          </div>
        </div>
      </div>

      {/* Sub Tabs: Shop Ledger vs Full Log */}
      <div className="flex border-b border-slate-200 space-x-2 bg-white px-4 pt-2 rounded-t-2xl">
        <button
          onClick={() => setActiveTab('shop_ledger')}
          className={`flex items-center gap-2 py-2.5 px-4 font-bold text-xs sm:text-sm border-b-2 transition ${
            activeTab === 'shop_ledger'
              ? 'border-amber-500 text-slate-950 bg-amber-50/50 rounded-t-xl'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <Wine className="w-4 h-4" />
          <span>দোকানভিত্তিক বোতল ও জামানত লেজার ({toBengaliNumber(shopSummaries.length)})</span>
        </button>

        <button
          onClick={() => setActiveTab('transactions_log')}
          className={`flex items-center gap-2 py-2.5 px-4 font-bold text-xs sm:text-sm border-b-2 transition ${
            activeTab === 'transactions_log'
              ? 'border-slate-900 text-slate-950 bg-slate-100 rounded-t-xl'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <FileText className="w-4 h-4" />
          <span>সকল লেনদেন ও জামানত লগ ({toBengaliNumber(records.length)})</span>
        </button>
      </div>

      {/* Subtab 1: Shop Ledger with Red / Green Color Coding */}
      {activeTab === 'shop_ledger' && (
        <div className="space-y-4">
          {/* Controls: Search and Status Filters */}
          <div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="দোকানের নাম, প্রোপাইটার, বা মোবাইল দিয়ে খুঁজুন..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-9 pr-4 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs sm:text-sm focus:bg-white focus:ring-2 focus:ring-amber-500"
              />
            </div>

            {/* Status Filter Buttons */}
            <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold">
              <button
                onClick={() => setStatusFilter('all')}
                className={`px-3 py-1.5 rounded-xl transition ${
                  statusFilter === 'all'
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                সকল ({toBengaliNumber(shopSummaries.length)})
              </button>

              <button
                onClick={() => setStatusFilter('due')}
                className={`px-3 py-1.5 rounded-xl transition flex items-center gap-1 ${
                  statusFilter === 'due'
                    ? 'bg-rose-600 text-white shadow-xs'
                    : 'bg-rose-50 text-rose-700 hover:bg-rose-100'
                }`}
              >
                <span className="w-2 h-2 rounded-full bg-rose-500"></span>
                <span>দোকানদারের কাছে পাওয়া যাবে ({toBengaliNumber(totalDueShopsCount)})</span>
              </button>

              <button
                onClick={() => setStatusFilter('shop_receivable')}
                className={`px-3 py-1.5 rounded-xl transition flex items-center gap-1 ${
                  statusFilter === 'shop_receivable'
                    ? 'bg-sky-600 text-white shadow-xs'
                    : 'bg-sky-50 text-sky-700 hover:bg-sky-100'
                }`}
              >
                <span className="w-2 h-2 rounded-full bg-sky-500"></span>
                <span>দোকানদার বোতল পাবে ({toBengaliNumber(totalShopReceivableCount)})</span>
              </button>

              <button
                onClick={() => setStatusFilter('settled')}
                className={`px-3 py-1.5 rounded-xl transition flex items-center gap-1 ${
                  statusFilter === 'settled'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                }`}
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>পরিশোধিত ({toBengaliNumber(totalSettledShopsCount)})</span>
              </button>
            </div>
          </div>

          {/* Table View */}
          {filteredSummaries.length === 0 ? (
            <div className="bg-white p-12 text-center rounded-2xl border border-slate-200 text-slate-400 text-xs">
              কোনো দোকানদারের আরজিবি বোতল তথ্য পাওয়া যায়নি।
            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-900 text-white text-[11px]">
                      <th className="p-3 text-center w-10">#</th>
                      <th className="p-3">দোকানের নাম ও প্রোপাইটার</th>
                      <th className="p-3">মোবাইল নম্বর</th>
                      <th className="p-3 text-center">সরবরাহ (কেস)</th>
                      <th className="p-3 text-center">ফেরত (কেস)</th>
                      <th className="p-3 text-center">হিসাবের অবস্থা</th>
                      <th className="p-3 text-center font-extrabold text-amber-300">বোতল ব্যালেন্স (কেস)</th>
                      <th className="p-3 text-right">জামানত জমা (৳)</th>
                      <th className="p-3 text-right">জামানত ফেরত (৳)</th>
                      <th className="p-3 text-right font-extrabold text-amber-300">অবশিষ্ট জামানত (৳)</th>
                      <th className="p-3 text-center">সর্বশেষ তারিখ</th>
                      {canManageRGB && <th className="p-3 text-center">অ্যাকশন</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {filteredSummaries.map((s, idx) => {
                      const hasDue = s.balanceCases > 0;
                      const shopReceivable = s.balanceCases < 0;
                      const hasDepositDue = (s.balanceDeposit || 0) > 0;
                      const isRowDue = hasDue || hasDepositDue;

                      return (
                        <tr
                          key={s.customerId}
                          className={`transition ${
                            isRowDue
                              ? 'bg-rose-50/40 hover:bg-rose-50/80 border-l-4 border-l-rose-500'
                              : shopReceivable
                              ? 'bg-sky-50/40 hover:bg-sky-50/80 border-l-4 border-l-sky-500'
                              : 'bg-emerald-50/20 hover:bg-emerald-50/50 border-l-4 border-l-emerald-500'
                          }`}
                        >
                          <td className="p-3 text-center text-slate-400 font-mono">
                            {toBengaliNumber(idx + 1)}
                          </td>
                          <td className="p-3 font-medium">
                            <div className="font-bold text-slate-900 text-sm flex items-center gap-1.5">
                              <span>{s.shopName}</span>
                              {s.isCustomCustomer && (
                                <span className="text-[9px] bg-slate-200 text-slate-700 px-1 py-0.2 rounded font-normal">কাস্টম</span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500">{s.ownerName}</div>
                          </td>
                          <td className="p-3 font-mono text-slate-600">
                            {s.phone || '-'}
                          </td>
                          <td className="p-3 text-center font-bold text-slate-800">
                            {toBengaliNumber(s.totalCasesGiven)}
                          </td>
                          <td className="p-3 text-center font-bold text-emerald-700">
                            {toBengaliNumber(s.totalCasesReturned)}
                          </td>
                          <td className="p-3 text-center">
                            {hasDue ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-black bg-rose-600 text-white shadow-xs">
                                <span className="w-1.5 h-1.5 rounded-full bg-white animate-ping"></span>
                                দোকানদারের কাছে পাওয়া যাবে
                              </span>
                            ) : shopReceivable ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-black bg-sky-600 text-white shadow-xs">
                                <RotateCcw className="w-3 h-3" />
                                দোকানদার বোতল পাবে
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-black bg-emerald-600 text-white shadow-xs">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                পরিশোধিত
                              </span>
                            )}
                          </td>
                          <td className="p-3 text-center">
                            <span
                              className={`text-sm font-black ${
                                hasDue
                                  ? 'text-rose-600'
                                  : shopReceivable
                                  ? 'text-sky-700'
                                  : 'text-emerald-700'
                              }`}
                            >
                              {hasDue
                                ? `${toBengaliNumber(s.balanceCases)} কেস পাওয়া যাবে`
                                : shopReceivable
                                ? `${toBengaliNumber(Math.abs(s.balanceCases))} কেস দোকানদার পাবে`
                                : '০ কেস (পরিশোধিত)'}
                            </span>
                          </td>
                          <td className="p-3 text-right font-medium text-slate-700">
                            {formatBDT(s.totalDepositGiven || 0)}
                          </td>
                          <td className="p-3 text-right font-medium text-emerald-700">
                            {formatBDT(s.totalDepositRefunded || 0)}
                          </td>
                          <td className="p-3 text-right">
                            <span
                              className={`font-black text-xs ${
                                (s.balanceDeposit || 0) > 0 ? 'text-rose-600' : 'text-emerald-700'
                              }`}
                            >
                              {formatBDT(s.balanceDeposit || 0)}
                            </span>
                          </td>
                          <td className="p-3 text-center text-slate-500 font-mono text-[11px]">
                            {s.lastTransactionDate ? formatBengaliDate(s.lastTransactionDate) : '-'}
                          </td>
                          {canManageRGB && (
                            <td className="p-3 text-center">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  onClick={() => openActionModal('return', s.customerId)}
                                  className="px-2.5 py-1 text-xs font-bold text-emerald-800 bg-emerald-100 hover:bg-emerald-200 border border-emerald-300 rounded-lg transition cursor-pointer"
                                  title="খালি বোতল ফেরত গ্রহণ করুন"
                                >
                                  ফেরত নিন
                                </button>
                                <button
                                  onClick={() => openActionModal('give', s.customerId)}
                                  className="px-2.5 py-1 text-xs font-bold text-rose-800 bg-rose-100 hover:bg-rose-200 border border-rose-300 rounded-lg transition cursor-pointer"
                                  title="কাচের বোতল সরবরাহ করুন"
                                >
                                  + দিন
                                </button>
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="bg-slate-100 text-slate-900 font-black border-t-2 border-slate-300">
                      <td colSpan={3} className="p-3 text-right">
                        সর্বমোট যোগফল:
                      </td>
                      <td className="p-3 text-center">
                        {toBengaliNumber(totalCasesGiven)} কেস
                      </td>
                      <td className="p-3 text-center text-emerald-800">
                        {toBengaliNumber(totalCasesReturned)} কেস
                      </td>
                      <td></td>
                      <td className="p-3 text-center font-black text-xs space-y-0.5">
                        <div className="text-rose-700">
                          পাওয়া যাবে: {toBengaliNumber(totalDueFromShops)} কেস
                        </div>
                        {totalOwedToShops > 0 && (
                          <div className="text-sky-700">
                            দোকানদার পাবে: {toBengaliNumber(totalOwedToShops)} কেস
                          </div>
                        )}
                      </td>
                      <td className="p-3 text-right">
                        {formatBDT(totalDepositGiven)}
                      </td>
                      <td className="p-3 text-right text-emerald-800">
                        {formatBDT(totalDepositRefunded)}
                      </td>
                      <td className="p-3 text-right text-rose-700 font-black">
                        {formatBDT(totalOutstandingDeposit)}
                      </td>
                      <td colSpan={canManageRGB ? 2 : 1}></td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Subtab 2: Transactions Log */}
      {activeTab === 'transactions_log' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="p-4 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <FileText className="w-4 h-4 text-slate-700" />
                <span>কাচের বোতল সরবরাহ ও ফেরত প্রাপ্তির সম্পূর্ণ হিস্ট্রি লগ</span>
              </h3>
              <p className="text-xs text-slate-500">
                প্রতিটি এন্ট্রি অডিট, জামানত ট্র্যাকিং ও বোতল সমন্বয়ের জন্য সংরক্ষিত রয়েছে
              </p>
            </div>
            {canManageRGB && (
              <div className="flex items-center gap-2">
                <button
                  onClick={() => openActionModal('give')}
                  className="px-3 py-1.5 text-xs font-bold bg-rose-600 text-white rounded-xl hover:bg-rose-500 transition cursor-pointer"
                >
                  + সরবরাহ এন্ট্রি
                </button>
                <button
                  onClick={() => openActionModal('return')}
                  className="px-3 py-1.5 text-xs font-bold bg-emerald-600 text-white rounded-xl hover:bg-emerald-500 transition cursor-pointer"
                >
                  + ফেরত এন্ট্রি
                </button>
              </div>
            )}
          </div>

          {records.length === 0 ? (
            <div className="p-10 text-center text-slate-400 text-xs">
              এখনও কোনো আরজিবি কাচের বোতল লেনদেন এন্ট্রি করা হয়নি।
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200">
                    <th className="p-3">তারিখ</th>
                    <th className="p-3">দোকানের নাম</th>
                    <th className="p-3">লেনদেনের ধরন</th>
                    <th className="p-3">বোতলের বিবরণ</th>
                    <th className="p-3 text-center">কেস সংখ্যা</th>
                    <th className="p-3 text-right">জামানত জমা (৳)</th>
                    <th className="p-3 text-right">জামানত ফেরত (৳)</th>
                    <th className="p-3">মন্তব্য / বিবরণ</th>
                    <th className="p-3">নথিভুক্তকারী</th>
                    {canDeleteData && <th className="p-3 text-center">অ্যাকশন</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {records.map((r) => {
                    const isGive = r.action === 'give';
                    return (
                      <tr key={r.id} className="hover:bg-slate-50">
                        <td className="p-3 font-medium text-slate-800">
                          {formatBengaliDate(r.date)}
                        </td>
                        <td className="p-3">
                          <strong className="text-slate-900 block">{r.customerShop}</strong>
                          <span className="text-[11px] text-slate-500">{r.customerName}</span>
                        </td>
                        <td className="p-3">
                          {isGive ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black bg-rose-100 text-rose-800 border border-rose-300">
                              <ArrowUpRight className="w-3 h-3" />
                              দোকানে সরবরাহ
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800 border border-emerald-300">
                              <ArrowDownLeft className="w-3 h-3" />
                              খালি বোতল ফেরত
                            </span>
                          )}
                        </td>
                        <td className="p-3 text-slate-700">{r.bottleType}</td>
                        <td className="p-3 text-center font-extrabold text-sm">
                          <span className={isGive ? 'text-rose-600' : 'text-emerald-700'}>
                            {isGive ? '+' : '-'} {toBengaliNumber(r.cases)} কেস
                          </span>
                        </td>
                        <td className="p-3 text-right font-medium text-slate-800">
                          {r.depositAmount ? formatBDT(r.depositAmount) : '-'}
                        </td>
                        <td className="p-3 text-right font-medium text-emerald-700">
                          {r.depositRefund ? formatBDT(r.depositRefund) : '-'}
                        </td>
                        <td className="p-3 text-slate-600">{r.note || '-'}</td>
                        <td className="p-3 text-slate-500">{r.recordedBy}</td>
                        {canDeleteData && (
                          <td className="p-3 text-center">
                            <button
                              onClick={() => setConfirmDeleteRecordId(r.id)}
                              className="p-1 text-slate-400 hover:text-rose-600 transition cursor-pointer"
                              title="এই রেকর্ডটি মুছুন"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Modal: Record RGB Transaction (Give / Return) */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-2xl max-w-lg w-full p-6 space-y-4 border border-slate-200 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-2 border-b">
              <div className="flex items-center gap-2">
                <div
                  className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                    modalAction === 'give'
                      ? 'bg-rose-100 text-rose-600'
                      : 'bg-emerald-100 text-emerald-600'
                  }`}
                >
                  <Wine className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    {modalAction === 'give'
                      ? 'দোকানে কাচের বোতল সরবরাহ এন্ট্রি'
                      : 'দোকান হতে খালি বোতল ফেরত গ্রহণ এন্ট্রি'}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    {modalAction === 'give'
                      ? 'দোকানদারের নামে বকেয়া কেস বৃদ্ধি পাবে ও জামানত রেকর্ড হবে'
                      : 'দোকানদারের বকেয়া কেস হতে বিয়োগ হবে ও জামানত ফেরত সমন্বয় হবে'}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1 font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveTransaction} className="space-y-3 text-xs">
              {modalError && (
                <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl flex items-center gap-2 font-semibold">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{modalError}</span>
                </div>
              )}

              {/* Type Switcher */}
              <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-xl">
                <button
                  type="button"
                  onClick={() => setModalAction('give')}
                  className={`py-2 text-center rounded-lg font-bold transition cursor-pointer ${
                    modalAction === 'give'
                      ? 'bg-rose-600 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  কাচের বোতল সরবরাহ (+ দিন)
                </button>
                <button
                  type="button"
                  onClick={() => setModalAction('return')}
                  className={`py-2 text-center rounded-lg font-bold transition cursor-pointer ${
                    modalAction === 'return'
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  খালি বোতল ফেরত (- ফেরত নিন)
                </button>
              </div>

              {/* Customer Selector Mode (Registered/Existing vs Custom Text) */}
              <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200 space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="font-bold text-slate-800">
                    দোকানদার নির্ধারণ করুন *
                  </label>
                  <div className="flex items-center gap-2">
                    {selectableShops.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setIsCustomCustomer(false)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                          !isCustomCustomer
                            ? 'bg-slate-900 text-white'
                            : 'bg-white border text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        তালিকা থেকে
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setIsCustomCustomer(true)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                        isCustomCustomer
                          ? 'bg-amber-600 text-white'
                          : 'bg-white border text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      কাস্টম নাম লিখুন
                    </button>
                  </div>
                </div>

                {!isCustomCustomer && selectableShops.length > 0 ? (
                  <select
                    value={selectedCustomerId}
                    onChange={(e) => setSelectedCustomerId(e.target.value)}
                    className="w-full p-2.5 border border-slate-300 rounded-xl bg-white font-bold text-slate-900 text-xs"
                    required={!isCustomCustomer}
                  >
                    <option value="">দোকানদার নির্বাচন করুন...</option>
                    {selectableShops.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.shopName} ({c.ownerName}) -{' '}
                        {c.balanceCases > 0
                          ? `দোকানদারের কাছে পাওয়া যাবে: ${toBengaliNumber(c.balanceCases)} কেস`
                          : c.balanceCases < 0
                          ? `দোকানদার বোতল পাবে: ${toBengaliNumber(Math.abs(c.balanceCases))} কেস`
                          : 'পরিশোধিত (০ কেস)'}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="space-y-2 pt-1">
                    <div>
                      <input
                        type="text"
                        value={customShopName}
                        onChange={(e) => setCustomShopName(e.target.value)}
                        placeholder="দোকানের নাম লিখুন (যেমন: সততা জেনারেল স্টোর) *"
                        className="w-full p-2.5 border border-amber-300 rounded-xl bg-white font-bold text-slate-900 text-xs focus:ring-2 focus:ring-amber-500"
                        required={isCustomCustomer}
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={customOwnerName}
                        onChange={(e) => setCustomOwnerName(e.target.value)}
                        placeholder="প্রোপাইটার নাম (ঐচ্ছিক)"
                        className="w-full p-2 border border-slate-300 rounded-xl bg-white text-xs"
                      />
                      <input
                        type="tel"
                        value={customPhone}
                        onChange={(e) => setCustomPhone(e.target.value)}
                        placeholder="মোবাইল নম্বর (ঐচ্ছিক)"
                        className="w-full p-2 border border-slate-300 rounded-xl bg-white text-xs"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Bottle Type Selection */}
              <div>
                <label className="font-bold text-slate-700 block mb-1">
                  বোতলের ধরন / সাইজ *
                </label>
                <select
                  value={bottleType}
                  onChange={(e) => setBottleType(e.target.value)}
                  className="w-full p-2.5 border border-slate-300 rounded-xl bg-white font-medium"
                >
                  {COMMON_RGB_BOTTLE_TYPES.map((bt) => (
                    <option key={bt} value={bt}>
                      {bt}
                    </option>
                  ))}
                </select>
              </div>

              {/* Cases & Date */}
              {modalAction === 'give' ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="font-bold text-slate-700 block mb-1">
                        ভালো বোতল দেওয়া হয়েছে (কেস) *
                      </label>
                      <input
                        type="number"
                        step="any"
                        min="1"
                        value={cases}
                        onChange={(e) => setCases(parseFloat(e.target.value) || 0)}
                        placeholder="যেমন: ৩"
                        className="w-full p-2.5 border border-rose-300 rounded-xl font-black text-sm text-center bg-white text-rose-700"
                        required
                      />
                    </div>

                    <div>
                      <label className="font-bold text-slate-700 block mb-1">
                        তাৎক্ষণিক খালি ফেরত দিল (কেস)
                      </label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        value={instantReturnedCases}
                        onChange={(e) => setInstantReturnedCases(parseFloat(e.target.value) || 0)}
                        placeholder="যেমন: ২"
                        className="w-full p-2.5 border border-emerald-300 rounded-xl font-black text-sm text-center bg-white text-emerald-700"
                      />
                    </div>
                  </div>

                  {/* Calculation highlight banner */}
                  {(() => {
                    const netGiveCases = Math.round((cases - instantReturnedCases) * 100) / 100;
                    return (
                      <div
                        className={`p-2.5 border rounded-xl flex items-center justify-between text-xs ${
                          netGiveCases > 0
                            ? 'bg-rose-50 border-rose-200 text-rose-800'
                            : netGiveCases < 0
                            ? 'bg-sky-50 border-sky-200 text-sky-900'
                            : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        }`}
                      >
                        <span className="font-bold">
                          {netGiveCases > 0
                            ? 'দোকানদারের কাছে পাওয়া যাবে:'
                            : netGiveCases < 0
                            ? 'দোকানদার বোতল পাবে:'
                            : 'হিসাব অবস্থা:'}
                        </span>
                        <span className="font-black text-sm">
                          {netGiveCases === 0
                            ? 'পরিশোধিত (০ কেস)'
                            : `${toBengaliNumber(Math.abs(netGiveCases))} কেস`}
                        </span>
                      </div>
                    );
                  })()}

                  <div>
                    <label className="font-bold text-slate-700 block mb-1">
                      ডেলিভারির তারিখ *
                    </label>
                    <input
                      type="date"
                      value={transDate}
                      onChange={(e) => setTransDate(e.target.value)}
                      className="w-full p-2.5 border border-slate-300 rounded-xl bg-white font-medium"
                      required
                    />
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="font-bold text-slate-700 block mb-1">
                        ফেরত প্রাপ্ত খালি বোতল (কেস) *
                      </label>
                      <input
                        type="number"
                        step="any"
                        min="1"
                        value={cases}
                        onChange={(e) => setCases(parseFloat(e.target.value) || 0)}
                        className="w-full p-2.5 border border-emerald-300 rounded-xl font-black text-sm text-center bg-white text-emerald-700"
                        required
                      />
                    </div>

                    <div>
                      <label className="font-bold text-slate-700 block mb-1">
                        ফেরতের তারিখ *
                      </label>
                      <input
                        type="date"
                        value={transDate}
                        onChange={(e) => setTransDate(e.target.value)}
                        className="w-full p-2.5 border border-slate-300 rounded-xl bg-white font-medium"
                        required
                      />
                    </div>
                  </div>

                  {!isCustomCustomer && selectedCustomerId && (() => {
                    const currentShop = selectableShops.find((s) => s.id === selectedCustomerId);
                    if (!currentShop) return null;
                    const projectedBalance = Math.round((currentShop.balanceCases - cases) * 100) / 100;
                    return (
                      <div
                        className={`p-2.5 border rounded-xl flex items-center justify-between text-xs ${
                          projectedBalance > 0
                            ? 'bg-rose-50 border-rose-200 text-rose-800'
                            : projectedBalance < 0
                            ? 'bg-sky-50 border-sky-200 text-sky-900'
                            : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        }`}
                      >
                        <span className="font-bold">
                          {projectedBalance > 0
                            ? 'ফেরতের পর দোকানদারের কাছে পাওয়া যাবে:'
                            : projectedBalance < 0
                            ? 'ফেরতের পর দোকানদার বোতল পাবে:'
                            : 'ফেরতের পর হিসাব অবস্থা:'}
                        </span>
                        <span className="font-black text-sm">
                          {projectedBalance === 0
                            ? 'পরিশোধিত (০ কেস)'
                            : `${toBengaliNumber(Math.abs(projectedBalance))} কেস`}
                        </span>
                      </div>
                    );
                  })()}
                </div>
              )}

              {/* Security Deposit (জামানত) Section */}
              <div className="p-3 bg-amber-50/70 border border-amber-200 rounded-2xl space-y-2">
                <div className="flex items-center gap-1.5 font-bold text-amber-900 text-xs">
                  <DollarSign className="w-4 h-4 text-amber-700" />
                  <span>কাঁচের খালি বোতলে জামানত হিসাব (Security Deposit)</span>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-semibold text-slate-700 block mb-1 text-[11px]">
                      জামানত গ্রহণ / প্রদান (৳)
                    </label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={depositAmount}
                      onChange={(e) => setDepositAmount(parseFloat(e.target.value) || 0)}
                      placeholder="যেমন: ১০০০"
                      className="w-full p-2 border border-slate-300 rounded-xl bg-white font-bold text-slate-900"
                    />
                    <p className="text-[10px] text-slate-500 mt-0.5">কত টাকা জামানত নেওয়া/দেওয়া হলো</p>
                  </div>

                  <div>
                    <label className="font-semibold text-slate-700 block mb-1 text-[11px]">
                      জামানত ফেরত প্রদান / পাওয়া (৳)
                    </label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={depositRefund}
                      onChange={(e) => setDepositRefund(parseFloat(e.target.value) || 0)}
                      placeholder="যেমন: ৫০০"
                      className="w-full p-2 border border-slate-300 rounded-xl bg-white font-bold text-slate-900"
                    />
                    <p className="text-[10px] text-slate-500 mt-0.5">কত টাকা ফেরত দেওয়া/পাওয়া হলো</p>
                  </div>
                </div>
              </div>

              {/* Attached Delivery Invoice (Optional, Manager only when invoices exist) */}
              {!isDeliveryStaff && invoices.length > 0 && (
                <div>
                  <label className="font-bold text-slate-700 block mb-1">
                    সংযুক্ত ডেলিভারি চালান (ঐচ্ছিক):
                  </label>
                  <select
                    value={selectedInvoiceId}
                    onChange={(e) => setSelectedInvoiceId(e.target.value)}
                    className="w-full p-2.5 border border-slate-300 rounded-xl bg-white font-medium text-xs text-slate-800"
                  >
                    <option value="">চালান সংযুক্ত না করলেও চলবে</option>
                    {invoices.map((inv) => (
                      <option key={inv.id} value={inv.id}>
                        {inv.invoiceNumber} - {inv.vanName || inv.customerShop} ({inv.deliveryDate || inv.createdAt.slice(0, 10)})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Note */}
              <div>
                <label className="font-bold text-slate-700 block mb-1">
                  মন্তব্য / বিবরণ
                </label>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="যেমন: সকালে ৫ কেস লোড দেওয়া হয়েছে / খালি বোতল ফেরত এনে জামানত সমন্বয় করা হলো"
                  className="w-full p-2.5 border border-slate-300 rounded-xl bg-white"
                />
              </div>

              {/* Actions */}
              <div className="flex justify-end gap-2 pt-2 border-t">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 border rounded-xl text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className={`flex items-center gap-1.5 px-5 py-2.5 text-white font-bold rounded-xl shadow-md transition disabled:opacity-50 cursor-pointer ${
                    modalAction === 'give'
                      ? 'bg-rose-600 hover:bg-rose-500'
                      : 'bg-emerald-600 hover:bg-emerald-500'
                  }`}
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>সংরক্ষণ হচ্ছে...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      <span>নিশ্চিত করুন</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete RGB Record Confirmation Modal */}
      {confirmDeleteRecordId && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl max-w-sm w-full p-5 space-y-4 border border-slate-200">
            <h3 className="text-sm font-bold text-slate-900">আরজিবি রেকর্ড মুছে ফেলার নিশ্চিতকরণ</h3>
            <p className="text-xs text-slate-600">
              আপনি কি এই আরজিবি রেকর্ডটি মুছে ফেলতে চান? এটি সংশ্লিষ্ট দোকানের বোতল ব্যালেন্স ও জামানত সমন্বয় করবে।
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteRecordId(null)}
                className="px-4 py-2 border border-slate-300 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteRecord}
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
