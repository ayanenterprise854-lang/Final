import React, { useState } from 'react';
import {
  FileText,
  Search,
  Printer,
  RotateCcw,
  Plus,
  ChevronDown,
  ChevronUp,
  ShoppingBag,
  Truck,
  Edit2,
  CheckCircle2,
  AlertCircle,
  Loader2,
  X,
  Trash2,
  BookOpen,
  Lock,
  Clock,
  AlertTriangle,
} from 'lucide-react';
import { Invoice, Customer, CustomerDueRecord, Expense, DamageRecord, Payment } from '../types';
import {
  formatBDT,
  formatBengaliDate,
  toBengaliNumber,
  getLocalISODate,
  isInvoiceDraft,
  isInvoiceEditLocked,
  getInvoiceRemainingEditLabel,
  formatAppError,
} from '../utils/bengaliUtils';
import { computeDailyIncomeExpenseSummary } from '../utils/dailyLedgerUtils';
import { settleInvoiceDue, deleteInvoice, confirmDraftDeliverySheet } from '../services/invoiceService';
import { addCustomer, recordCustomerDue } from '../services/customerService';
import { useAuth } from '../context/AuthContext';

interface InvoiceListProps {
  invoices: Invoice[];
  customers?: Customer[];
  customerDues?: CustomerDueRecord[];
  expenses?: Expense[];
  damages?: DamageRecord[];
  payments?: Payment[];
  onOpenCreateModal: () => void;
  onOpenDispatchModal?: () => void;
  onEditDeliveryInvoice?: (invoice: Invoice) => void;
  onOpenReturnModal?: (invoice: Invoice) => void;
  onPrintInvoice: (invoice: Invoice) => void;
  onRefresh?: () => void;
}

export const InvoiceList: React.FC<InvoiceListProps> = ({
  invoices,
  customers = [],
  customerDues = [],
  expenses = [],
  damages = [],
  payments = [],
  onOpenCreateModal,
  onOpenDispatchModal,
  onEditDeliveryInvoice,
  onPrintInvoice,
  onRefresh,
}) => {
  const { userProfile, canEditBusiness, canDeleteCoreData } = useAuth();
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [expandedInvoiceId, setExpandedInvoiceId] = useState<string | null>(null);
  const [feedbackBanner, setFeedbackBanner] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [confirmDeleteInvoice, setConfirmDeleteInvoice] = useState<Invoice | null>(null);
  const [isDeletingInvoice, setIsDeletingInvoice] = useState(false);
  const [confirmingDraftId, setConfirmingDraftId] = useState<string | null>(null);
  const [stockAlertPopup, setStockAlertPopup] = useState<{ title: string; message: string } | null>(null);

  // Direct Shopkeeper Due Entry Modal State (from an Invoice)
  const [dueTargetInvoice, setDueTargetInvoice] = useState<Invoice | null>(null);
  const [isCustomDueCustomer, setIsCustomDueCustomer] = useState(false);
  const [dueCustomerId, setDueCustomerId] = useState('');
  const [customDueShopName, setCustomDueShopName] = useState('');
  const [customDueOwnerName, setCustomDueOwnerName] = useState('');
  const [customDuePhone, setCustomDuePhone] = useState('');
  const [dueEntryAmount, setDueEntryAmount] = useState<number>(0);
  const [dueEntryDate, setDueEntryDate] = useState<string>(getLocalISODate());
  const [dueEntryNote, setDueEntryNote] = useState('');
  const [dueEntryError, setDueEntryError] = useState<string | null>(null);
  const [isSubmittingDueEntry, setIsSubmittingDueEntry] = useState(false);

  // Settle Invoice Due Modal State
  const [settlingInvoice, setSettlingInvoice] = useState<Invoice | null>(null);
  const [settleAmount, setSettleAmount] = useState<number>(0);
  const [settleMethod, setSettleMethod] = useState<'cash' | 'bkash' | 'nagad' | 'bank'>('cash');
  const [settleNote, setSettleNote] = useState('');
  const [settleError, setSettleError] = useState<string | null>(null);
  const [isSubmittingSettle, setIsSubmittingSettle] = useState(false);

  const handleOpenSettle = (inv: Invoice) => {
    setSettlingInvoice(inv);
    setSettleAmount(inv.dueAmount || 0);
    setSettleMethod('cash');
    setSettleNote('');
    setSettleError(null);
  };

  const handleConfirmSettle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settlingInvoice || settleAmount <= 0) {
      setSettleError('সঠিক পরিশোধের পরিমাণ প্রদান করুন');
      return;
    }

    setSettleError(null);
    setIsSubmittingSettle(true);
    try {
      const settledNo = settlingInvoice.invoiceNumber;
      await settleInvoiceDue(
        settlingInvoice.id,
        Number(settleAmount),
        settleMethod,
        settleNote,
        userProfile?.displayName || 'ম্যানেজার'
      );
      setSettlingInvoice(null);
      if (onRefresh) onRefresh();
      setFeedbackBanner({
        type: 'success',
        message: `চালান #${settledNo} এর বাকি পরিশোধ সম্পন্ন হয়েছে এবং চালানের স্ট্যাটাস আপডেট হয়েছে।`,
      });
    } catch (err: any) {
      setSettleError(formatAppError(err, 'বাকি পরিশোধে ত্রুটি হয়েছে'));
    } finally {
      setIsSubmittingSettle(false);
    }
  };

  const handleOpenAddDue = (inv: Invoice) => {
    const loggedOnInv = customerDues
      .filter((d) => d.invoiceId === inv.id)
      .reduce((s, d) => s + (d.amount || 0), 0);
    const unallocatedDue = Math.max(
      0,
      Math.round(((inv.dueAmount || 0) - loggedOnInv) * 100) / 100
    );

    setDueTargetInvoice(inv);
    setDueEntryError(null);
    if (customers.length > 0) {
      setIsCustomDueCustomer(false);
      setDueCustomerId(customers[0].id);
    } else {
      setIsCustomDueCustomer(true);
      setDueCustomerId('');
    }
    setCustomDueShopName('');
    setCustomDueOwnerName('');
    setCustomDuePhone('');
    setDueEntryAmount(unallocatedDue > 0 ? unallocatedDue : (inv.dueAmount || 0));
    setDueEntryDate(inv.deliveryDate || getLocalISODate());
    setDueEntryNote(`${inv.invoiceNumber} চালানের বাকি`);
  };

  const handleConfirmAddDue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dueTargetInvoice || dueEntryAmount <= 0) {
      setDueEntryError('অনুগ্রহ করে সঠিক বাকি টাকার পরিমাণ লিখুন');
      return;
    }

    setDueEntryError(null);
    setIsSubmittingDueEntry(true);
    try {
      let targetCustomerId = dueCustomerId;
      let targetShopName = '';

      if (isCustomDueCustomer || customers.length === 0) {
        if (!customDueShopName.trim()) {
          setDueEntryError('অনুগ্রহ করে দোকানের নাম লিখুন');
          setIsSubmittingDueEntry(false);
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
          setDueEntryError('অনুগ্রহ করে দোকানদার নির্বাচন করুন');
          setIsSubmittingDueEntry(false);
          return;
        }
        const selectedCust = customers.find((c) => c.id === targetCustomerId);
        targetShopName = selectedCust?.shopName || '';
      }

      await recordCustomerDue(
        targetCustomerId,
        Number(dueEntryAmount),
        dueEntryDate,
        dueEntryNote || `${dueTargetInvoice.invoiceNumber} চালানের বাকি`,
        userProfile?.displayName || 'ম্যানেজার',
        dueTargetInvoice.id,
        dueTargetInvoice.invoiceNumber
      );

      const invNo = dueTargetInvoice.invoiceNumber;
      setDueTargetInvoice(null);
      if (onRefresh) onRefresh();
      setFeedbackBanner({
        type: 'success',
        message: `চালান #${invNo} এর আওতায় "${targetShopName}" এর নামে ${formatBDT(dueEntryAmount)} টাকা বাকি এন্ট্রি হয়েছে।`,
      });
    } catch (err: any) {
      setDueEntryError(formatAppError(err, 'বাকি এন্ট্রি সংরক্ষণে ত্রুটি হয়েছে'));
    } finally {
      setIsSubmittingDueEntry(false);
    }
  };

  const handleConfirmDeleteInvoice = async () => {
    if (!confirmDeleteInvoice) return;
    setIsDeletingInvoice(true);
    try {
      const invNo = confirmDeleteInvoice.invoiceNumber;
      await deleteInvoice(confirmDeleteInvoice.id);
      setConfirmDeleteInvoice(null);
      if (onRefresh) onRefresh();
      setFeedbackBanner({
        type: 'success',
        message: `চালান #${invNo} স্থায়ীভাবে মুছে ফেলা হয়েছে (পণ্য স্টকে কোনো কার্টন যুক্ত হয়নি)।`,
      });
    } catch (err: any) {
      setConfirmDeleteInvoice(null);
      setFeedbackBanner({ type: 'error', message: formatAppError(err, 'চালান মুছতে ত্রুটি হয়েছে') });
    } finally {
      setIsDeletingInvoice(false);
    }
  };

  const handleConfirmDraftInvoice = async (inv: Invoice) => {
    setConfirmingDraftId(inv.id);
    setFeedbackBanner(null);
    try {
      await confirmDraftDeliverySheet(inv, userProfile?.displayName || 'ম্যানেজার');
      if (onRefresh) onRefresh();
      setFeedbackBanner({
        type: 'success',
        message: `খসড়া চালান #${inv.invoiceNumber} সফলভাবে কনফার্ম করা হয়েছে এবং স্টক ও হিসাব হালনাগাদ হয়েছে। ২৪ ঘণ্টার মধ্যে এটি এডিট করা যাবে।`,
      });
    } catch (err: any) {
      const msg = formatAppError(err, 'চালান কনফার্ম করতে ত্রুটি হয়েছে');
      if (msg.includes('স্টক')) {
        setStockAlertPopup({
          title: 'স্টক পর্যাপ্ত নয়!',
          message: msg,
        });
      } else {
        setFeedbackBanner({ type: 'error', message: msg });
      }
    } finally {
      setConfirmingDraftId(null);
    }
  };

  const filteredInvoices = invoices.filter((inv) => {
    const q = searchTerm.toLowerCase();
    const matchesSearch =
      inv.invoiceNumber.toLowerCase().includes(q) ||
      inv.customerShop.toLowerCase().includes(q) ||
      inv.customerName.toLowerCase().includes(q) ||
      (inv.vanName && inv.vanName.toLowerCase().includes(q)) ||
      inv.customerPhone.includes(searchTerm) ||
      (inv.items || []).some(
        (it) =>
          (it.productCode && it.productCode.toLowerCase().includes(q)) ||
          (it.productName && it.productName.toLowerCase().includes(q))
      );

    const invIsDraft = isInvoiceDraft(inv);
    const matchesStatus =
      statusFilter === 'all' ||
      (statusFilter === 'draft' ? invIsDraft : !invIsDraft && inv.status === statusFilter);
    return matchesSearch && matchesStatus;
  });

  const confirmedInvoices = invoices.filter((inv) => !isInvoiceDraft(inv));
  const draftCount = invoices.length - confirmedInvoices.length;
  const totalSales = confirmedInvoices.reduce((sum, inv) => sum + (inv.netAfterReturns || inv.netTotal), 0);
  const totalDue = confirmedInvoices.reduce((sum, inv) => sum + inv.dueAmount, 0);
  const totalPaid = confirmedInvoices.reduce((sum, inv) => sum + inv.paidAmount, 0);

  const toggleExpand = (id: string) => {
    setExpandedInvoiceId((prev) => (prev === id ? null : id));
  };

  const getStatusBadge = (status: string, isDraft?: boolean) => {
    if (isDraft || status === 'draft') {
      return (
        <span className="bg-amber-100 text-amber-900 border border-amber-400 text-[11px] font-bold px-2.5 py-0.5 rounded-full inline-flex items-center gap-1">
          <FileText className="w-3 h-3" />
          খসড়া (Draft)
        </span>
      );
    }
    switch (status) {
      case 'paid':
        return (
          <span className="bg-emerald-100 text-emerald-800 text-[11px] font-bold px-2.5 py-0.5 rounded-full">
            পরিশোধিত
          </span>
        );
      case 'partial':
        return (
          <span className="bg-blue-100 text-blue-800 text-[11px] font-bold px-2.5 py-0.5 rounded-full">
            আংশিক বাকী
          </span>
        );
      case 'unpaid':
        return (
          <span className="bg-rose-100 text-rose-800 text-[11px] font-bold px-2.5 py-0.5 rounded-full">
            বাকী
          </span>
        );
      case 'returned':
        return (
          <span className="bg-purple-100 text-purple-800 text-[11px] font-bold px-2.5 py-0.5 rounded-full">
            ফেরতকৃত
          </span>
        );
      default:
        return null;
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Banner & Stats */}
      <div className="bg-white p-4 sm:p-5 rounded-2xl shadow-sm border border-slate-200 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg sm:text-xl font-bold text-slate-900 flex items-center gap-2">
            <FileText className="w-5 h-5 text-amber-500" />
            বিক্রয় চালান ও দৈনিক ডেলিভারি খাতা হিসাব
          </h2>
          <p className="text-xs text-slate-500">
            কনফার্ম চালান: <strong className="text-slate-800">{toBengaliNumber(confirmedInvoices.length)} টি</strong>
            {draftCount > 0 && (
              <>
                {' '}| খসড়া (Draft): <strong className="text-amber-700">{toBengaliNumber(draftCount)} টি</strong>
              </>
            )}{' '}
            | মোট নিট বিক্রয়: <strong className="text-emerald-700">{formatBDT(totalSales)}</strong> |
            বকেয়া বাকী: <strong className="text-rose-600">{formatBDT(totalDue)}</strong>
          </p>
        </div>

        {canEditBusiness && (
          <div className="flex flex-wrap items-center gap-2">
            {onOpenDispatchModal && (
              <button
                onClick={onOpenDispatchModal}
                className="flex items-center gap-1.5 px-4 py-2.5 bg-gradient-to-r from-amber-600 to-amber-700 hover:from-amber-500 hover:to-amber-600 text-white font-bold rounded-xl text-xs sm:text-sm shadow-md transition"
                title="প্রতিদিনের সকালের ভ্যান ডেলিভারি ও খাতা চালান তৈরি করুন"
              >
                <Truck className="w-4 h-4 text-amber-200" />
                <span>+ দৈনিক ডেলিভারি খাতা চালান</span>
              </button>
            )}

            <button
              onClick={onOpenCreateModal}
              className="flex items-center gap-1.5 px-3.5 py-2.5 bg-slate-900 hover:bg-slate-800 text-amber-400 font-bold rounded-xl text-xs sm:text-sm shadow-md transition"
            >
              <Plus className="w-4 h-4" />
              <span>+ সাধারণ ক্রেতা চালান</span>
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

      {/* Filter and Search */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="relative sm:col-span-2">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            placeholder="চালান নং, ভ্যান নং, দোকানের নাম বা মোবাইল নম্বর দিয়ে খুঁজুন..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-9 pr-4 py-2.5 bg-white border border-slate-300 rounded-xl text-xs sm:text-sm focus:ring-2 focus:ring-amber-500"
          />
        </div>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="p-2.5 bg-white border border-slate-300 rounded-xl text-xs sm:text-sm font-medium"
        >
          <option value="all">সকল চালান অবস্থা</option>
          <option value="draft">খসড়া (Draft - {toBengaliNumber(draftCount)})</option>
          <option value="paid">পরিশোধিত (Paid)</option>
          <option value="partial">আংশিক পরিশোধ (Partial)</option>
          <option value="unpaid">বকেয়া / বাকী (Unpaid)</option>
          <option value="returned">ফেরতকৃত (Returned)</option>
        </select>
      </div>

      {/* Invoice Cards */}
      {filteredInvoices.length === 0 ? (
        <div className="bg-white rounded-2xl p-12 text-center border border-slate-200 text-slate-500 space-y-3">
          <ShoppingBag className="w-12 h-12 text-slate-300 mx-auto" />
          <p className="text-sm font-medium">কোনো বিক্রয় চালান পাওয়া যায়নি</p>
          <p className="text-xs text-slate-400">
            নতুন চালান তৈরি করতে উপরের &apos;+ দৈনিক ডেলিভারি খাতা চালান&apos; বাটনে ক্লিক করুন।
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredInvoices.map((inv) => {
            const isExpanded = expandedInvoiceId === inv.id;
            const isDraft = isInvoiceDraft(inv);
            const isLocked = !isDraft && isInvoiceEditLocked(inv);
            const remainingLabel = !isDraft ? getInvoiceRemainingEditLabel(inv) : null;
            const isDeliverySheet = inv.isDailyDispatch || inv.invoiceNumber.startsWith('DEL-') || !!inv.vanName;
            const totalCartons = inv.items.reduce((s, it) => s + it.cartonQty, 0);
            const invDues = customerDues.filter((d) => d.invoiceId === inv.id);
            const invDuesTotal = invDues.reduce((s, d) => s + (d.amount || 0), 0);

            return (
              <div
                key={inv.id}
                className={`rounded-2xl border shadow-sm overflow-hidden transition ${
                  isDraft
                    ? 'bg-amber-50/40 border-amber-300 border-dashed hover:border-amber-400'
                    : 'bg-white border-slate-200 hover:border-slate-300'
                }`}
              >
                {/* Invoice Main Row */}
                <div className="p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-bold text-sm text-slate-900">
                        {inv.invoiceNumber}
                      </span>
                      {isDeliverySheet ? (
                        <span className="bg-amber-100 text-amber-900 text-[10px] font-bold px-2 py-0.5 rounded-full flex items-center gap-1 border border-amber-300">
                          <Truck className="w-3 h-3 text-amber-700" />
                          খাতা ডেলিভারি চালান
                        </span>
                      ) : null}
                      {getStatusBadge(inv.status, isDraft)}
                      {isLocked && (
                        <span className="bg-slate-100 text-slate-600 border border-slate-300 text-[10px] font-bold px-2 py-0.5 rounded-full inline-flex items-center gap-1">
                          <Lock className="w-3 h-3" />
                          লকড (২৪ ঘ. শেষ)
                        </span>
                      )}
                      {!isDraft && !isLocked && remainingLabel && (
                        <span className="bg-sky-50 text-sky-800 border border-sky-200 text-[10px] font-bold px-2 py-0.5 rounded-full inline-flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          এডিট: {remainingLabel}
                        </span>
                      )}
                      {inv.returnCount > 0 && (
                        <span className="bg-rose-100 text-rose-900 text-[10px] font-bold px-2 py-0.5 rounded-full flex items-center gap-1">
                          <RotateCcw className="w-3 h-3" />
                          {toBengaliNumber(inv.returnCount)} কার্টন ফেরত
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-600 flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="font-bold text-slate-900">
                        {inv.vanName || inv.customerShop}
                      </span>
                      <span>({inv.customerName})</span>
                      <span>•</span>
                      <span className="text-slate-400">
                        {inv.deliveryDate ? formatBengaliDate(inv.deliveryDate) : formatBengaliDate(inv.createdAt)}
                      </span>
                      {invDues.length > 0 && (
                        <span className="bg-rose-50 text-rose-800 border border-rose-200 px-2 py-0.5 rounded-full text-[10px] font-bold">
                          বাকী খাতায় এন্ট্রি: {formatBDT(invDuesTotal)} ({toBengaliNumber(invDues.length)} দোকান)
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Financial Overview */}
                  <div className="flex items-center gap-4 text-xs">
                    <div className="text-right">
                      <div className="text-slate-400 text-[11px]">নিট বিল</div>
                      <div className="font-bold text-slate-900 text-sm">
                        {formatBDT(inv.netAfterReturns || inv.netTotal)}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-slate-400 text-[11px]">জমা ক্যাশ</div>
                      <div className="font-bold text-emerald-700 text-sm">
                        {formatBDT(inv.paidAmount)}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-slate-400 text-[11px]">অবশিষ্ট বাকি</div>
                      <div className="font-bold text-rose-600 text-sm">
                        {formatBDT(inv.dueAmount)}
                      </div>
                    </div>

                    {/* Actions */}
                    <div className="flex flex-wrap items-center gap-1.5 pl-2 border-l border-slate-200">
                      {canEditBusiness && isDraft && (
                        <button
                          onClick={() => handleConfirmDraftInvoice(inv)}
                          disabled={confirmingDraftId === inv.id}
                          className="flex items-center gap-1 px-3 py-1.5 text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl shadow-xs transition cursor-pointer disabled:opacity-50"
                          title="খসড়া চালান কনফার্ম করুন (গুদামের স্টক কাটা হবে)"
                        >
                          {confirmingDraftId === inv.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-100" />
                          )}
                          <span>কনফার্ম করুন</span>
                        </button>
                      )}

                      {canEditBusiness && !isDraft && (inv.dueAmount > 0 || isDeliverySheet) && (
                        <button
                          onClick={() => handleOpenAddDue(inv)}
                          className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-300 rounded-xl transition cursor-pointer"
                          title="এই চালানের বিপরীতে দোকানদারের বাকি এন্ট্রি করুন"
                        >
                          <BookOpen className="w-3.5 h-3.5" />
                          <span>+ বাকি এন্ট্রি</span>
                        </button>
                      )}

                      {canEditBusiness && !isDraft && inv.dueAmount > 0 && (
                        <button
                          onClick={() => handleOpenSettle(inv)}
                          className="flex items-center gap-1 px-3 py-1.5 text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl shadow-xs transition cursor-pointer"
                          title="এই চালানের বাকি টাকা আদায় / পরিশোধ করুন"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-100" />
                          <span>বাকি পরিশোধ</span>
                        </button>
                      )}

                      <button
                        onClick={() => onPrintInvoice(inv)}
                        className="p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition cursor-pointer"
                        title="খাতা ক্যাশ মেমো প্রিন্ট করুন"
                      >
                        <Printer className="w-4 h-4 text-amber-600" />
                      </button>

                      {/* Edit Button (Free for Draft; within 24h for Confirmed; Locked after 24h) */}
                      {canEditBusiness && onEditDeliveryInvoice && (
                        isLocked ? (
                          <span
                            className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold bg-slate-100 text-slate-400 border border-slate-200 rounded-lg cursor-not-allowed select-none"
                            title="কনফার্ম হওয়ার ২৪ ঘণ্টা পার হওয়ায় এটি আর এডিট করা যাবে না"
                          >
                            <Lock className="w-3.5 h-3.5" />
                            <span className="hidden sm:inline">এডিট লকড</span>
                          </span>
                        ) : (
                          <button
                            onClick={() => onEditDeliveryInvoice(inv)}
                            className={`flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold border rounded-lg transition cursor-pointer ${
                              isDraft
                                ? 'bg-amber-200 hover:bg-amber-300 text-amber-950 border-amber-400'
                                : 'bg-amber-50 hover:bg-amber-100 text-amber-950 border-amber-300'
                            }`}
                            title={isDraft ? 'খসড়া চালান এডিট করুন' : 'বিকালে ফেরত মাল ও ক্যাশ সমন্বয় করুন (২৪ ঘণ্টার মধ্যে)'}
                          >
                            <Edit2 className="w-3.5 h-3.5 text-amber-700" />
                            <span className="hidden sm:inline">
                              {isDraft ? 'খসড়া এডিট' : 'খাতা এডিট / ফেরত দিন'}
                            </span>
                          </button>
                        )
                      )}

                      {/* Admin Delete Invoice */}
                      {canDeleteCoreData && (
                        <button
                          onClick={() => setConfirmDeleteInvoice(inv)}
                          className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                          title="চালান ডিলিট করুন (Admin)"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}

                      <button
                        onClick={() => toggleExpand(inv.id)}
                        className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition cursor-pointer"
                        title="বিস্তারিত দেখুন"
                      >
                        {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                </div>

                {/* Expanded Item Details */}
                {isExpanded && (
                  <div className="bg-slate-50 border-t border-slate-200 p-4 space-y-3 text-xs">
                    <div className="font-semibold text-slate-700 flex justify-between items-center">
                      <span>
                        ডেলিভারি ড্রিংক আইটেম হিসাব (মোট বিক্রি {toBengaliNumber(totalCartons)} কার্টন):
                      </span>
                      {inv.deliveryStaffName && (
                        <span className="text-slate-500 font-normal">
                          এসআর / ভ্যান: <strong className="text-slate-800">{inv.deliveryStaffName}</strong>
                        </span>
                      )}
                    </div>

                    {/* 7 Columns Table matching the user's handwritten ledger */}
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse bg-white rounded-xl overflow-hidden border border-slate-200 min-w-[600px]">
                        <thead className="bg-slate-100 text-slate-800 font-bold text-[11px] border-b border-slate-200">
                          <tr>
                            <th className="p-2.5">বিবরণ (পণ্য ও সাইজ)</th>
                            <th className="p-2.5 text-center bg-amber-50 text-amber-950">ডেলিভারি</th>
                            <th className="p-2.5 text-center bg-rose-50 text-rose-950">ফেরত</th>
                            <th className="p-2.5 text-center bg-emerald-50 text-emerald-950">বিক্রি</th>
                            <th className="p-2.5 text-right">দর (৳)</th>
                            <th className="p-2.5 text-center">কমি (%)</th>
                            <th className="p-2.5 text-right font-extrabold text-slate-900">মোট টাকা (৳)</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {inv.items.map((it, idx) => {
                            const delQty = it.deliveryQty !== undefined ? it.deliveryQty : it.cartonQty;
                            const retQty = it.returnQty !== undefined ? it.returnQty : (it.returnedQty || 0);
                            return (
                              <tr key={idx} className="hover:bg-slate-50">
                                <td className="p-2.5 font-medium text-slate-900">
                                  {it.productCode && (
                                    <span className="font-mono text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-300 px-1.5 py-0.5 rounded mr-1.5">
                                      {it.productCode}
                                    </span>
                                  )}
                                  {it.productName} ({it.sizeVariant})
                                </td>
                                <td className="p-2.5 text-center font-bold text-amber-950 bg-amber-50/30">
                                  {toBengaliNumber(delQty)}
                                </td>
                                <td className="p-2.5 text-center font-bold text-rose-950 bg-rose-50/30">
                                  {toBengaliNumber(retQty)}
                                </td>
                                <td className="p-2.5 text-center font-extrabold text-emerald-800 bg-emerald-50/30">
                                  {toBengaliNumber(it.cartonQty)}
                                </td>
                                <td className="p-2.5 text-right font-medium">
                                  {formatBDT(it.unitPrice)}
                                </td>
                                <td className="p-2.5 text-center text-amber-900 font-medium">
                                  {toBengaliNumber(it.discountValue)}%
                                </td>
                                <td className="p-2.5 text-right font-bold text-slate-900">
                                  {formatBDT(it.lineNet)}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    {/* Summary Reconciliation Box */}
                    <div className="flex flex-wrap items-center justify-between gap-3 bg-amber-50/60 p-3 rounded-xl border border-amber-200">
                      <div className="flex flex-wrap items-center gap-4 text-slate-700 text-xs">
                        <div>
                          মোট বিল: <strong className="text-slate-900">{formatBDT(inv.grossTotal)}</strong>
                        </div>
                        <div>
                          কমিশনঃ <strong className="text-amber-800">- {formatBDT(inv.totalCommission || inv.totalDiscount)}</strong>
                        </div>
                        {inv.damageDeduction && inv.damageDeduction > 0 ? (
                          <div className="text-rose-700 font-bold">
                            ড্যামেজঃ - {formatBDT(inv.damageDeduction)}
                          </div>
                        ) : null}
                        {inv.expenseDeduction && inv.expenseDeduction > 0 ? (
                          <div className="text-rose-700 font-bold">
                            পরিচালন খরচঃ - {formatBDT(inv.expenseDeduction)}
                          </div>
                        ) : null}
                        {inv.rgbDepositReceived && inv.rgbDepositReceived > 0 ? (
                          <div className="text-emerald-800 font-bold bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md">
                            RGB জামানত গ্রহণ: + {formatBDT(inv.rgbDepositReceived)}
                          </div>
                        ) : null}
                        {inv.rgbDepositRefunded && inv.rgbDepositRefunded > 0 ? (
                          <div className="text-rose-800 font-bold bg-rose-50 border border-rose-200 px-2 py-0.5 rounded-md">
                            RGB জামানত ফেরত: - {formatBDT(inv.rgbDepositRefunded)}
                          </div>
                        ) : null}
                      </div>

                      <div className="flex items-center gap-3">
                        <div className="text-right">
                          <span className="text-slate-500 text-[11px]">নিট বিল: </span>
                          <strong className="text-slate-900 text-xs">{formatBDT(inv.netTotal)}</strong>
                        </div>
                        <div className="text-right bg-emerald-100/70 px-2.5 py-1 rounded-lg">
                          <span className="text-emerald-900 text-[11px] font-bold">জমা: </span>
                          <strong className="text-emerald-900 text-xs">{formatBDT(inv.paidAmount)}</strong>
                        </div>
                        <div className="text-right bg-rose-100/70 px-2.5 py-1 rounded-lg">
                          <span className="text-rose-900 text-[11px] font-bold">অবশিষ্ট বাকি: </span>
                          <strong className="text-rose-900 text-xs">{formatBDT(inv.dueAmount)}</strong>
                        </div>
                      </div>
                    </div>

                    {inv.rgbDepositNote && (
                      <div className="text-[11px] text-purple-900 bg-purple-50 border border-purple-200 px-3 py-1.5 rounded-xl">
                        <strong>RGB জামানত নোট:</strong> {inv.rgbDepositNote}
                      </div>
                    )}

                    {/* Same-day Income & Expense Summary */}
                    {(() => {
                      const dKey = (inv.deliveryDate || inv.createdAt || '').slice(0, 10);
                      const ledger = computeDailyIncomeExpenseSummary({
                        targetDate: dKey,
                        invoices,
                        expenses,
                        damages,
                        payments,
                      });
                      if (!ledger.hasAnyActivity) return null;
                      return (
                        <div className="bg-sky-50/70 border border-sky-200 rounded-xl p-2.5 space-y-1.5 text-[11px]">
                          <div className="flex flex-wrap items-center justify-between gap-2 font-bold text-sky-950">
                            <span>ঐ দিনের আয়-ব্যয় হিসাব ({formatBengaliDate(dKey)})</span>
                            <span className={ledger.netCashBalance >= 0 ? 'text-emerald-800' : 'text-rose-700'}>
                              নেট ক্যাশ ব্যালেন্স: {formatBDT(ledger.netCashBalance)}
                            </span>
                          </div>
                          <div className="flex flex-wrap gap-x-4 gap-y-1 text-slate-700">
                            <span>
                              মোট নগদ আয়: <strong className="text-emerald-800">{formatBDT(ledger.totalCashIn)}</strong>
                            </span>
                            <span>
                              পরিচালন খরচ: <strong className="text-rose-700">- {formatBDT(ledger.totalExpenses)}</strong>
                            </span>
                            <span>
                              ড্যামেজ: <strong className="text-amber-800">{formatBDT(ledger.totalDamages)}</strong>
                            </span>
                            {(ledger.totalRgbDepositReceived > 0 || ledger.totalRgbDepositRefunded > 0) && (
                              <span>
                                RGB জামানত: <strong className="text-emerald-800">+{formatBDT(ledger.totalRgbDepositReceived)}</strong> / <strong className="text-rose-700">-{formatBDT(ledger.totalRgbDepositRefunded)}</strong>
                              </span>
                            )}
                          </div>
                          {ledger.expenses.length > 0 && (
                            <div className="text-[10px] text-slate-600">
                              খরচসমূহ: {ledger.expenses.map((e) => `${e.description || e.categoryBangla || e.category} (${formatBDT(e.amount)})`).join(', ')}
                            </div>
                          )}
                        </div>
                      );
                    })()}

                    {invDues.length > 0 && (
                      <div className="bg-rose-50/70 p-3 rounded-xl border border-rose-200 space-y-1.5">
                        <div className="font-bold text-rose-900 flex items-center justify-between">
                          <span>এই চালান হতে দোকানদার বাকি খাতায় এন্ট্রি ({toBengaliNumber(invDues.length)} টি):</span>
                          <span>মোট: {formatBDT(invDuesTotal)}</span>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {invDues.map((d) => (
                            <span
                              key={d.id}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-white border border-rose-200 rounded-lg text-[11px] font-semibold text-slate-800"
                            >
                              <span>{d.customerShop}</span>
                              <strong className="text-rose-700">{formatBDT(d.amount)}</strong>
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {inv.note && (
                      <p className="text-slate-500 italic text-[11px]">নোট: {inv.note}</p>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Settle Invoice Due Modal */}
      {settlingInvoice && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-2xl max-w-md w-full p-6 space-y-4 border border-slate-200">
            <div className="flex items-center justify-between pb-2 border-b">
              <div className="flex items-center gap-2">
                <div className="w-9 h-9 rounded-xl bg-emerald-100 flex items-center justify-center text-emerald-600">
                  <CheckCircle2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    চালানের বাকি পরিশোধ ও আদায়
                  </h3>
                  <p className="text-[11px] text-slate-500 font-mono">
                    চালান #{settlingInvoice.invoiceNumber}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setSettlingInvoice(null)}
                className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Financial Details */}
            <div className="p-3 bg-slate-50 rounded-2xl border text-xs space-y-1.5">
              <div className="flex justify-between">
                <span className="text-slate-500">ভ্যান / খাতা:</span>
                <span className="font-bold text-slate-800">{settlingInvoice.vanName || settlingInvoice.customerShop}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">ডেলিভারির তারিখ:</span>
                <span className="font-medium text-slate-800">
                  {settlingInvoice.deliveryDate ? formatBengaliDate(settlingInvoice.deliveryDate) : formatBengaliDate(settlingInvoice.createdAt)}
                </span>
              </div>
              <div className="flex justify-between pt-1 border-t border-slate-200">
                <span className="text-slate-500">চালানের মোট নিট বিল:</span>
                <span className="font-bold text-slate-900">{formatBDT(settlingInvoice.netAfterReturns || settlingInvoice.netTotal)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">পূর্বে জমা ক্যাশ:</span>
                <span className="font-bold text-emerald-700">{formatBDT(settlingInvoice.paidAmount)}</span>
              </div>
              <div className="flex justify-between bg-rose-50 p-2 rounded-xl border border-rose-200">
                <span className="font-bold text-rose-800">বর্তমানে অবশিষ্ট বকেয়া বাকি:</span>
                <span className="font-black text-rose-700 text-sm">{formatBDT(settlingInvoice.dueAmount)}</span>
              </div>
            </div>

            <form onSubmit={handleConfirmSettle} className="space-y-3 text-xs">
              {settleError && (
                <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl flex items-center gap-2 font-medium">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{settleError}</span>
                </div>
              )}
              <div>
                <label className="font-bold text-slate-700 block mb-1">
                  পরিশোধকৃত টাকার পরিমাণ (BDT) *
                </label>
                <input
                  type="number"
                  step="any"
                  min="0.01"
                  max={settlingInvoice.dueAmount}
                  value={settleAmount}
                  onChange={(e) => setSettleAmount(parseFloat(e.target.value) || 0)}
                  className="w-full p-2.5 border-2 border-emerald-400 rounded-xl font-black text-base text-emerald-800 bg-white"
                  required
                />
                <p className="text-[10px] text-slate-500 mt-0.5">
                  * সম্পূর্ণ {formatBDT(settlingInvoice.dueAmount)} টাকা দিলে চালানের স্ট্যাটাস &apos;পরিশোধিত (Paid)&apos; হয়ে যাবে
                </p>
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">পরিশোধের মাধ্যম</label>
                <select
                  value={settleMethod}
                  onChange={(e) => setSettleMethod(e.target.value as any)}
                  className="w-full p-2 border border-slate-300 rounded-xl bg-white font-medium"
                >
                  <option value="cash">নগদ ক্যাশ (Cash)</option>
                  <option value="bkash">বিকাশ (bKash)</option>
                  <option value="nagad">নগদ ওয়ালেট (Nagad)</option>
                  <option value="bank">ব্যাংক চেক / ট্রান্সফার</option>
                </select>
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">মন্তব্য / বিবরণ</label>
                <input
                  type="text"
                  value={settleNote}
                  onChange={(e) => setSettleNote(e.target.value)}
                  placeholder="যেমন: দোকানের বাকি পরিশোধ এনে ক্যাশে জমা"
                  className="w-full p-2 border border-slate-300 rounded-xl bg-white"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t">
                <button
                  type="button"
                  onClick={() => setSettlingInvoice(null)}
                  className="px-4 py-2 border rounded-xl text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingSettle}
                  className="flex items-center gap-1.5 px-5 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl shadow-md transition disabled:opacity-50 cursor-pointer"
                >
                  {isSubmittingSettle ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>পরিশোধ হচ্ছে...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      <span>বাকি পরিশোধ নিশ্চিত করুন</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Direct Shopkeeper Due Entry Modal (from Invoice) */}
      {dueTargetInvoice && (() => {
        const invDuesList = customerDues.filter((d) => d.invoiceId === dueTargetInvoice.id);
        const loggedTotal = invDuesList.reduce((s, d) => s + (d.amount || 0), 0);
        const unallocatedRemaining = Math.max(
          0,
          Math.round(((dueTargetInvoice.dueAmount || 0) - loggedTotal) * 100) / 100
        );
        return (
          <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
            <div className="bg-white rounded-3xl shadow-2xl max-w-lg w-full p-6 space-y-4 border border-slate-200 my-6">
              <div className="flex items-center justify-between pb-2 border-b">
                <div className="flex items-center gap-2">
                  <div className="w-9 h-9 rounded-xl bg-rose-100 flex items-center justify-center text-rose-600">
                    <BookOpen className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-slate-900">
                      চালান হতে দোকানদার বাকি এন্ট্রি
                    </h3>
                    <p className="text-[11px] text-slate-500 font-mono">
                      চালান #{dueTargetInvoice.invoiceNumber} — {dueTargetInvoice.vanName || dueTargetInvoice.customerShop}
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => setDueTargetInvoice(null)}
                  className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
                >
                  ✕
                </button>
              </div>

              {/* Invoice Due Breakdown Summary */}
              <div className="p-3 bg-amber-50/80 rounded-2xl border border-amber-300 text-xs space-y-1.5">
                <div className="grid grid-cols-2 gap-2">
                  <div className="flex justify-between">
                    <span className="text-slate-600">মোট নিট বিল:</span>
                    <strong className="text-slate-900">{formatBDT(dueTargetInvoice.netAfterReturns || dueTargetInvoice.netTotal)}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">জমা ক্যাশ:</span>
                    <strong className="text-emerald-700">{formatBDT(dueTargetInvoice.paidAmount || 0)}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">চালানে মোট বাকি:</span>
                    <strong className="text-rose-700">{formatBDT(dueTargetInvoice.dueAmount || 0)}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">খাতায় এন্ট্রি হয়েছে:</span>
                    <strong className="text-slate-900">{formatBDT(loggedTotal)}</strong>
                  </div>
                </div>
                <div className="flex items-center justify-between pt-1.5 border-t border-amber-200 bg-rose-50 px-2.5 py-1.5 rounded-xl">
                  <span className="font-bold text-rose-900">অবশিষ্ট অ-বণ্টিত বাকি:</span>
                  <div className="flex items-center gap-2">
                    <strong className="text-rose-700 text-sm font-black">{formatBDT(unallocatedRemaining)}</strong>
                    {unallocatedRemaining > 0 && (
                      <button
                        type="button"
                        onClick={() => setDueEntryAmount(unallocatedRemaining)}
                        className="px-2 py-0.5 bg-rose-600 hover:bg-rose-500 text-white rounded-lg text-[10px] font-bold cursor-pointer"
                      >
                        সম্পূর্ণ বসাও
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <form onSubmit={handleConfirmAddDue} className="space-y-3 text-xs">
                {dueEntryError && (
                  <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl flex items-center gap-2 font-semibold">
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                    <span>{dueEntryError}</span>
                  </div>
                )}

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="font-bold text-slate-700">দোকানদার / কাস্টমার *</label>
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
                          {c.shopName} ({c.name}) - বর্তমান বাকি: {formatBDT(c.dueBalance)}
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
                        className="w-full p-2.5 border border-rose-300 rounded-xl bg-white font-bold text-slate-900 text-xs"
                        required={isCustomDueCustomer || customers.length === 0}
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={customDueOwnerName}
                          onChange={(e) => setCustomDueOwnerName(e.target.value)}
                          placeholder="প্রোপাইটার নাম (ঐচ্ছিক)"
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
                    <label className="font-bold text-slate-700 block mb-1">বাকি টাকার পরিমাণ (BDT) *</label>
                    <input
                      type="number"
                      step="any"
                      min="1"
                      value={dueEntryAmount}
                      onChange={(e) => setDueEntryAmount(parseFloat(e.target.value) || 0)}
                      className="w-full p-2.5 border border-rose-300 rounded-xl font-extrabold text-sm text-rose-700 bg-white"
                      required
                    />
                  </div>
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">তারিখ *</label>
                    <input
                      type="date"
                      value={dueEntryDate}
                      onChange={(e) => setDueEntryDate(e.target.value)}
                      className="w-full p-2.5 border border-slate-300 rounded-xl bg-white font-medium"
                      required
                    />
                  </div>
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">মন্তব্য / বিবরণ</label>
                  <input
                    type="text"
                    value={dueEntryNote}
                    onChange={(e) => setDueEntryNote(e.target.value)}
                    placeholder="যেমন: ২ কার্টন স্প্রাইট বাকি"
                    className="w-full p-2.5 border border-slate-300 rounded-xl bg-white"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-2 border-t">
                  <button
                    type="button"
                    onClick={() => setDueTargetInvoice(null)}
                    className="px-4 py-2 border rounded-xl text-slate-600 hover:bg-slate-50 cursor-pointer"
                  >
                    বাতিল
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmittingDueEntry}
                    className="flex items-center gap-1.5 px-5 py-2.5 bg-rose-600 hover:bg-rose-500 text-white font-bold rounded-xl shadow-md transition disabled:opacity-50 cursor-pointer"
                  >
                    {isSubmittingDueEntry ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>সংরক্ষণ হচ্ছে...</span>
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="w-4 h-4" />
                        <span>বাকি এন্ট্রি নিশ্চিত করুন</span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* Delete Invoice Confirmation Modal (Admin Only) */}
      {confirmDeleteInvoice && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl max-w-sm w-full p-5 space-y-4 border border-slate-200">
            <h3 className="text-sm font-bold text-slate-900">চালান ডিলিট নিশ্চিতকরণ</h3>
            <p className="text-xs text-slate-600">
              আপনি কি নিশ্চিতভাবে চালান <strong className="font-mono text-slate-900">#{confirmDeleteInvoice.invoiceNumber}</strong> স্থায়ীভাবে মুছে ফেলতে চান? গুদামের পণ্যের স্টকে কোনো কার্টন ফেরত যুক্ত হবে না।
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteInvoice(null)}
                disabled={isDeletingInvoice}
                className="px-4 py-2 border border-slate-300 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteInvoice}
                disabled={isDeletingInvoice}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs font-bold shadow-xs disabled:opacity-50"
              >
                {isDeletingInvoice ? 'মুছছে...' : 'ডিলিট করুন'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Out-of-Stock Popup when confirming a draft */}
      {stockAlertPopup && (
        <div className="fixed inset-0 z-[70] bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-sm w-full p-6 border-2 border-rose-300 text-center space-y-4">
            <div className="w-14 h-14 mx-auto rounded-full bg-rose-100 text-rose-600 flex items-center justify-center">
              <AlertTriangle className="w-8 h-8" />
            </div>
            <div className="space-y-1.5">
              <h3 className="text-lg font-extrabold text-rose-800">{stockAlertPopup.title}</h3>
              <p className="text-xs sm:text-sm text-slate-700 leading-relaxed font-medium">
                {stockAlertPopup.message}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setStockAlertPopup(null)}
              className="w-full py-2.5 bg-rose-600 hover:bg-rose-500 text-white font-bold rounded-xl shadow-md transition text-sm cursor-pointer"
            >
              ঠিক আছে (বুঝেছি)
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

