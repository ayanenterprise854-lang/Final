import React, { useState } from 'react';
import {
  Package,
  Plus,
  ArrowDownToLine,
  Search,
  AlertTriangle,
  Edit2,
  Trash2,
  Info,
  CheckCircle2,
  AlertCircle,
  Lock,
  X,
  Printer,
  History,
  Check,
  Ban,
  Clock,
  Loader2,
  ShieldCheck,
} from 'lucide-react';
import { Product, StockReceipt, StockReceiptItem } from '../types';
import {
  addProduct,
  updateProduct,
  deleteProduct,
  recordStockReceipt,
  approveStockReceipt,
  rejectStockReceipt,
  deleteStockReceipt,
} from '../services/productService';
import { formatBDT, formatCartons, formatBengaliDate, toBengaliNumber, getLocalISODate } from '../utils/bengaliUtils';
import { useAuth } from '../context/AuthContext';

interface ProductManagementProps {
  products: Product[];
  stockReceipts?: StockReceipt[];
  onRefresh: () => void;
}

export const ProductManagement: React.FC<ProductManagementProps> = ({
  products,
  stockReceipts = [],
  onRefresh,
}) => {
  const { isAdmin, canEditBusiness, canDeleteCoreData, userProfile } = useAuth();

  const [searchTerm, setSearchTerm] = useState('');
  const [selectedBrand, setSelectedBrand] = useState('all');
  const [viewMode, setViewMode] = useState<'list' | 'grid' | 'history'>('list');
  const [feedbackBanner, setFeedbackBanner] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [confirmDeleteProduct, setConfirmDeleteProduct] = useState<Product | null>(null);
  const [isDeletingProduct, setIsDeletingProduct] = useState(false);
  const [showPrintStock, setShowPrintStock] = useState(false);

  // Stock-In History & Admin Approval State
  const [historySearch, setHistorySearch] = useState('');
  const [historyDateFilter, setHistoryDateFilter] = useState('');
  const [historyStatusFilter, setHistoryStatusFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('all');
  const [processingReceiptId, setProcessingReceiptId] = useState<string | null>(null);
  const [confirmRejectReceipt, setConfirmRejectReceipt] = useState<StockReceipt | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [confirmDeleteReceipt, setConfirmDeleteReceipt] = useState<StockReceipt | null>(null);
  const [isDeletingReceipt, setIsDeletingReceipt] = useState(false);

  React.useEffect(() => {
    if (!showPrintStock) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowPrintStock(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showPrintStock]);

  // Modals
  const [showProductModal, setShowProductModal] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);

  // Stock In Modal
  const [showStockInModal, setShowStockInModal] = useState(false);
  const [supplierName, setSupplierName] = useState('কোকাকোলা বাংলাদেশ বেভারেজেস');
  const [invoiceRef, setInvoiceRef] = useState('');
  const [stockInDate, setStockInDate] = useState(getLocalISODate());
  const [stockInItems, setStockInItems] = useState<StockReceiptItem[]>([
    { productId: '', productName: '', cartonQty: 10, unitCost: 450, totalCost: 4500 },
  ]);
  const [stockInNote, setStockInNote] = useState('');
  const [isSubmittingStockIn, setIsSubmittingStockIn] = useState(false);

  // Product Form state
  const [name, setName] = useState('');
  const [brand, setBrand] = useState('Coca-Cola');
  const [sizeVariant, setSizeVariant] = useState('৫০০ মিলি পেট');
  const [bottlesPerCarton, setBottlesPerCarton] = useState(24);
  const [costPrice, setCostPrice] = useState(450);
  const [salePrice, setSalePrice] = useState(540);
  const [stockCartons, setStockCartons] = useState(50);
  const [minAlertStock, setMinAlertStock] = useState(15);
  const [isSavingProduct, setIsSavingProduct] = useState(false);

  const openAddModal = () => {
    setEditingProduct(null);
    setModalError(null);
    setName('');
    setBrand('Coca-Cola');
    setSizeVariant('৫০০ মিলি পেট');
    setBottlesPerCarton(24);
    setCostPrice(450);
    setSalePrice(540);
    setStockCartons(50);
    setMinAlertStock(15);
    setShowProductModal(true);
  };

  const openEditModal = (p: Product) => {
    setEditingProduct(p);
    setModalError(null);
    setName(p.name);
    setBrand(p.brand);
    setSizeVariant(p.sizeVariant);
    setBottlesPerCarton(p.bottlesPerCarton);
    setCostPrice(p.costPrice);
    setSalePrice(p.salePrice);
    setStockCartons(p.stockCartons);
    setMinAlertStock(p.minAlertStock);
    setShowProductModal(true);
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);
    setIsSavingProduct(true);
    try {
      if (editingProduct) {
        // 2nd time onwards: ONLY price (costPrice & salePrice) can be edited!
        await updateProduct(editingProduct.id, {
          costPrice: Number(costPrice) || 0,
          salePrice: Number(salePrice) || 0,
        });
        setFeedbackBanner({ type: 'success', message: `"${editingProduct.name}" এর দর হালনাগাদ হয়েছে।` });
      } else {
        // 1st time: All fields can be entered!
        await addProduct({
          name,
          brand,
          sizeVariant,
          bottlesPerCarton,
          costPrice,
          salePrice,
          stockCartons,
          minAlertStock,
        });
        setFeedbackBanner({ type: 'success', message: `নতুন পণ্য "${name}" সফলভাবে যুক্ত হয়েছে।` });
      }
      setShowProductModal(false);
      onRefresh();
    } catch (err: any) {
      setModalError(err.message || 'পণ্য সংরক্ষণে ত্রুটি হয়েছে');
    } finally {
      setIsSavingProduct(false);
    }
  };

  const handleConfirmDeleteProduct = async () => {
    if (!confirmDeleteProduct) return;
    setIsDeletingProduct(true);
    try {
      const deletedName = confirmDeleteProduct.name;
      await deleteProduct(confirmDeleteProduct.id);
      setConfirmDeleteProduct(null);
      onRefresh();
      setFeedbackBanner({ type: 'success', message: `পণ্য "${deletedName}" সফলভাবে মুছে ফেলা হয়েছে।` });
    } catch (err: any) {
      setConfirmDeleteProduct(null);
      setFeedbackBanner({ type: 'error', message: 'পণ্য মুছতে ত্রুটি: ' + err.message });
    } finally {
      setIsDeletingProduct(false);
    }
  };

  // Stock In Form Handlers
  const handleStockInProductSelect = (index: number, pId: string) => {
    const prod = products.find((p) => p.id === pId);
    setStockInItems((prev) => {
      const next = [...prev];
      const cur = next[index];
      const cost = prod ? prod.costPrice : cur.unitCost;
      next[index] = {
        ...cur,
        productId: pId,
        productName: prod ? prod.name : '',
        unitCost: cost,
        totalCost: cur.cartonQty * cost,
      };
      return next;
    });
  };

  const handleStockInChange = (
    index: number,
    field: 'cartonQty' | 'unitCost',
    val: number
  ) => {
    setStockInItems((prev) => {
      const next = [...prev];
      const cur = { ...next[index], [field]: val };
      cur.totalCost = cur.cartonQty * cur.unitCost;
      next[index] = cur;
      return next;
    });
  };

  const addStockInLine = () => {
    setStockInItems((prev) => [
      ...prev,
      { productId: '', productName: '', cartonQty: 10, unitCost: 450, totalCost: 4500 },
    ]);
  };

  const removeStockInLine = (index: number) => {
    if (stockInItems.length <= 1) return;
    setStockInItems((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSaveStockIn = async (e: React.FormEvent) => {
    e.preventDefault();
    const invalid = stockInItems.find((it) => !it.productId || it.cartonQty <= 0);
    if (invalid) {
      setModalError('প্রতিটি লাইনে পণ্য ও সঠিক কার্টন সংখ্যা নির্বাচন করুন');
      return;
    }

    setModalError(null);
    setIsSubmittingStockIn(true);
    try {
      await recordStockReceipt(
        supplierName,
        invoiceRef || 'INW-' + Date.now().toString().slice(-6),
        stockInDate || getLocalISODate(),
        stockInItems,
        stockInNote,
        userProfile?.displayName || 'গুদাম ম্যানেজার',
        userProfile?.email || ''
      );
      setShowStockInModal(false);
      setStockInItems([
        { productId: '', productName: '', cartonQty: 10, unitCost: 450, totalCost: 4500 },
      ]);
      setInvoiceRef('');
      setStockInDate(getLocalISODate());
      setStockInNote('');
      setFeedbackBanner({
        type: 'success',
        message: 'কোম্পানি চালানটি জমা দেওয়া হয়েছে! অ্যাডমিন (Admin) অনুমোদন দিলে এটি মূল পণ্য স্টকে যুক্ত হবে।',
      });
      onRefresh();
    } catch (err: any) {
      setModalError(err.message || 'চালান গ্রহণে ত্রুটি হয়েছে');
    } finally {
      setIsSubmittingStockIn(false);
    }
  };

  const handleApproveReceipt = async (receipt: StockReceipt) => {
    setProcessingReceiptId(receipt.id);
    setFeedbackBanner(null);
    try {
      await approveStockReceipt(receipt.id, userProfile?.displayName || 'মূল অ্যাডমিন');
      setFeedbackBanner({
        type: 'success',
        message: `চালান #${receipt.invoiceRef || receipt.id.slice(0, 6)} অনুমোদিত হয়েছে এবং পণ্যের স্টক ও গড় ক্রয়মূল্য হালনাগাদ হয়েছে।`,
      });
      onRefresh();
    } catch (err: any) {
      setFeedbackBanner({
        type: 'error',
        message: 'অনুমোদন ব্যর্থ হয়েছে: ' + (err.message || 'অনুমতি বা স্টক যাচাই করুন'),
      });
    } finally {
      setProcessingReceiptId(null);
    }
  };

  const handleConfirmRejectReceipt = async () => {
    if (!confirmRejectReceipt) return;
    setProcessingReceiptId(confirmRejectReceipt.id);
    setFeedbackBanner(null);
    try {
      await rejectStockReceipt(
        confirmRejectReceipt.id,
        userProfile?.displayName || 'মূল অ্যাডমিন',
        rejectReason
      );
      const refLabel = confirmRejectReceipt.invoiceRef || confirmRejectReceipt.id.slice(0, 6);
      setConfirmRejectReceipt(null);
      setRejectReason('');
      setFeedbackBanner({
        type: 'success',
        message: `চালান #${refLabel} বাতিল করা হয়েছে (স্টকে কোনো পরিবর্তন হয়নি)।`,
      });
      onRefresh();
    } catch (err: any) {
      setConfirmRejectReceipt(null);
      setFeedbackBanner({
        type: 'error',
        message: 'চালান বাতিল করতে ত্রুটি: ' + (err.message || 'পুনরায় চেষ্টা করুন'),
      });
    } finally {
      setProcessingReceiptId(null);
    }
  };

  const handleConfirmDeleteReceipt = async () => {
    if (!confirmDeleteReceipt) return;
    setIsDeletingReceipt(true);
    try {
      const refLabel = confirmDeleteReceipt.invoiceRef || confirmDeleteReceipt.id.slice(0, 6);
      await deleteStockReceipt(confirmDeleteReceipt.id);
      setConfirmDeleteReceipt(null);
      setFeedbackBanner({
        type: 'success',
        message: `স্টক-ইন চালান হিস্ট্রি #${refLabel} মুছে ফেলা হয়েছে।`,
      });
      onRefresh();
    } catch (err: any) {
      setConfirmDeleteReceipt(null);
      setFeedbackBanner({
        type: 'error',
        message: 'হিস্ট্রি মুছতে ত্রুটি: ' + (err.message || 'পুনরায় চেষ্টা করুন'),
      });
    } finally {
      setIsDeletingReceipt(false);
    }
  };

  // Filter products
  const brands = Array.from(new Set(products.map((p) => p.brand)));
  const filteredProducts = products.filter((p) => {
    const matchesSearch =
      p.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      p.brand.toLowerCase().includes(searchTerm.toLowerCase()) ||
      p.sizeVariant.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesBrand = selectedBrand === 'all' || p.brand === selectedBrand;
    return matchesSearch && matchesBrand;
  });

  const totalCartonsInWarehouse = products.reduce((sum, p) => sum + p.stockCartons, 0);
  const totalValuationWAC = products.reduce((sum, p) => sum + p.stockCartons * p.costPrice, 0);
  const filteredTotalCartons = filteredProducts.reduce((sum, p) => sum + p.stockCartons, 0);
  const filteredTotalBottles = filteredProducts.reduce(
    (sum, p) => sum + Math.round((p.stockCartons || 0) * (p.bottlesPerCarton || 24)),
    0
  );
  const filteredTotalCostValue = filteredProducts.reduce(
    (sum, p) => sum + p.stockCartons * p.costPrice,
    0
  );
  const filteredTotalSaleValue = filteredProducts.reduce(
    (sum, p) => sum + p.stockCartons * p.salePrice,
    0
  );

  // Stock-In Receipts & Pending Approvals
  const getReceiptStatus = (r: StockReceipt): 'pending' | 'approved' | 'rejected' =>
    r.status || 'approved';

  const pendingReceipts = stockReceipts.filter((r) => getReceiptStatus(r) === 'pending');

  const filteredReceipts = stockReceipts.filter((r) => {
    const status = getReceiptStatus(r);
    const matchesStatus = historyStatusFilter === 'all' || status === historyStatusFilter;
    const matchesDate = !historyDateFilter || r.receiptDate === historyDateFilter;
    const q = historySearch.trim().toLowerCase();
    const matchesSearch =
      !q ||
      (r.supplierName || '').toLowerCase().includes(q) ||
      (r.invoiceRef || '').toLowerCase().includes(q) ||
      (r.createdBy || '').toLowerCase().includes(q) ||
      (r.items || []).some((it) => (it.productName || '').toLowerCase().includes(q));
    return matchesStatus && matchesDate && matchesSearch;
  });

  const filteredHistoryCartons = filteredReceipts.reduce(
    (sum, r) => sum + (r.items || []).reduce((s, it) => s + (Number(it.cartonQty) || 0), 0),
    0
  );
  const filteredHistoryCost = filteredReceipts.reduce(
    (sum, r) => sum + (Number(r.totalCost) || 0),
    0
  );

  return (
    <>
    <div className={showPrintStock ? 'space-y-6 print:hidden' : 'space-y-6'}>
      {/* Top Action Bar */}
      <div className="bg-white p-4 sm:p-5 rounded-2xl shadow-sm border border-slate-200 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg sm:text-xl font-bold text-slate-900 flex items-center gap-2">
            <Package className="w-5 h-5 text-amber-500" />
            সফট ড্রিংক পণ্য তালিকা ও কার্টন ইনভেন্টরি
          </h2>
          <p className="text-xs text-slate-500">
            গুদামে মোট বর্তমান স্টক: <strong className="text-slate-800">{toBengaliNumber(totalCartonsInWarehouse)} কার্টন</strong> | মোট ক্রয়মূল্য মূল্যায়ন (WAC): <strong className="text-emerald-700">{formatBDT(totalValuationWAC)}</strong>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setShowPrintStock(true)}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-amber-400 font-bold rounded-xl text-xs sm:text-sm shadow-sm transition cursor-pointer"
            title="বর্তমান মোট পণ্যের স্টক তালিকা প্রিন্ট করুন"
          >
            <Printer className="w-4 h-4" />
            <span>স্টক প্রিন্ট করুন</span>
          </button>

          {canEditBusiness && (
            <>
              <button
                onClick={() => {
                  setModalError(null);
                  setShowStockInModal(true);
                }}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-medium rounded-xl text-xs sm:text-sm shadow-sm transition"
              >
                <ArrowDownToLine className="w-4 h-4" />
                <span>কোম্পানি চালান গ্রহণ (Stock In)</span>
              </button>

              <button
                onClick={openAddModal}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-xl text-xs sm:text-sm shadow-sm transition cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>নতুন ড্রিংক যোগ করুন</span>
              </button>
            </>
          )}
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

        {/* Pending Admin Approval Panel */}
        {pendingReceipts.length > 0 && (
          <div className="bg-amber-50/90 border-2 border-amber-300 rounded-2xl p-4 sm:p-5 space-y-3 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200 pb-2.5">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-amber-500 text-slate-950 flex items-center justify-center">
                  <Clock className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-amber-950">
                    অ্যাডমিন অনুমোদনের অপেক্ষায় থাকা স্টক-ইন চালান ({toBengaliNumber(pendingReceipts.length)} টি)
                  </h3>
                  <p className="text-[11px] text-amber-800">
                    {isAdmin
                      ? 'ম্যানেজারের যোগ করা চালানগুলো যাচাই করে "অনুমোদন দিন" বাটনে ক্লিক করলেই মূল স্টকে পণ্য যোগ হবে।'
                      : 'অ্যাডমিন অনুমোদন দেওয়ার সাথে সাথে এই চালানের পণ্যগুলো স্বয়ংক্রিয়ভাবে মূল স্টকে যোগ হয়ে যাবে।'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setViewMode('history')}
                className="text-xs font-bold text-amber-900 bg-white hover:bg-amber-100 border border-amber-300 px-3 py-1.5 rounded-xl transition cursor-pointer"
              >
                সব হিস্ট্রি দেখুন
              </button>
            </div>

            <div className="space-y-2.5">
              {pendingReceipts.map((receipt) => {
                const isProcessing = processingReceiptId === receipt.id;
                const totalItemsCarton = (receipt.items || []).reduce(
                  (s, it) => s + (Number(it.cartonQty) || 0),
                  0
                );
                return (
                  <div
                    key={receipt.id}
                    className="bg-white rounded-xl border border-amber-200 p-3.5 space-y-2.5 shadow-xs"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-extrabold bg-slate-900 text-amber-300 px-2 py-0.5 rounded-md">
                            #{receipt.invoiceRef || receipt.id.slice(0, 6)}
                          </span>
                          <span className="font-bold text-slate-900 text-xs sm:text-sm">
                            {receipt.supplierName}
                          </span>
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300">
                            <Clock className="w-3 h-3" /> অনুমোদনের অপেক্ষায়
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500">
                          তারিখ: <strong className="text-slate-700">{formatBengaliDate(receipt.receiptDate)}</strong> • এন্ট্রিকারী: <strong className="text-slate-700">{receipt.createdBy || 'ম্যানেজার'}</strong> • মোট কার্টন: <strong className="text-slate-800">{toBengaliNumber(totalItemsCarton)} কা.</strong> • মোট মূল্য: <strong className="text-emerald-700">{formatBDT(receipt.totalCost)}</strong>
                        </p>
                      </div>

                      {isAdmin ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={isProcessing}
                            onClick={() => handleApproveReceipt(receipt)}
                            className="flex items-center gap-1.5 px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl text-xs shadow-xs transition disabled:opacity-50 cursor-pointer"
                          >
                            {isProcessing ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Check className="w-3.5 h-3.5" />
                            )}
                            <span>অনুমোদন দিন (স্টকে যোগ হবে)</span>
                          </button>
                          <button
                            type="button"
                            disabled={isProcessing}
                            onClick={() => {
                              setRejectReason('');
                              setConfirmRejectReceipt(receipt);
                            }}
                            className="flex items-center gap-1 px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold rounded-xl text-xs transition disabled:opacity-50 cursor-pointer"
                          >
                            <Ban className="w-3.5 h-3.5" />
                            <span>বাতিল</span>
                          </button>
                        </div>
                      ) : (
                        <span className="text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-lg">
                          অ্যাডমিনের অনুমোদনের অপেক্ষায় রয়েছে
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-1.5 pt-1 border-t border-slate-100">
                      {(receipt.items || []).map((it, idx) => (
                        <span
                          key={idx}
                          className="text-[11px] bg-slate-50 border border-slate-200 px-2.5 py-1 rounded-lg text-slate-700"
                        >
                          <strong>{it.productName}</strong> — {toBengaliNumber(it.cartonQty)} কা. × {formatBDT(it.unitCost)} = <strong className="text-slate-900">{formatBDT(it.totalCost)}</strong>
                        </span>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

      {/* Filter, Search and View Mode Switcher */}
      <div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3">
        {viewMode === 'history' ? (
          <>
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="চালান নং, কোম্পানি বা পণ্যের নাম খুঁজুন..."
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                className="w-full pl-9 pr-4 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs sm:text-sm focus:bg-white focus:ring-2 focus:ring-amber-500"
              />
            </div>

            <input
              type="date"
              value={historyDateFilter}
              onChange={(e) => setHistoryDateFilter(e.target.value)}
              className="p-2 bg-slate-50 border border-slate-300 rounded-xl text-xs sm:text-sm font-medium"
              title="তারিখ অনুযায়ী ফিল্টার"
            />

            <select
              value={historyStatusFilter}
              onChange={(e) => setHistoryStatusFilter(e.target.value as any)}
              className="p-2 bg-slate-50 border border-slate-300 rounded-xl text-xs sm:text-sm font-medium"
            >
              <option value="all">সকল স্ট্যাটাস</option>
              <option value="pending">অপেক্ষমাণ (Pending)</option>
              <option value="approved">অনুমোদিত (Approved)</option>
              <option value="rejected">বাতিল (Rejected)</option>
            </select>
          </>
        ) : (
          <>
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="পণ্য বা ব্র্যান্ডের নাম খুঁজুন (যেমন: কোকাকোলা, স্প্রাইট, মোজো)..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-9 pr-4 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs sm:text-sm focus:bg-white focus:ring-2 focus:ring-amber-500"
              />
            </div>

            <select
              value={selectedBrand}
              onChange={(e) => setSelectedBrand(e.target.value)}
              className="p-2 bg-slate-50 border border-slate-300 rounded-xl text-xs sm:text-sm font-medium"
            >
              <option value="all">সকল ব্র্যান্ড ও কোম্পানি</option>
              {brands.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </>
        )}

        {/* View Mode Switcher */}
        <div className="inline-flex flex-wrap p-1 bg-slate-100 rounded-xl border border-slate-200 text-xs font-semibold gap-1">
          <button
            type="button"
            onClick={() => setViewMode('list')}
            className={`px-3 py-1 rounded-lg transition cursor-pointer ${
              viewMode === 'list'
                ? 'bg-white text-slate-900 font-bold shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            📋 তালিকা ভিউ (List)
          </button>
          <button
            type="button"
            onClick={() => setViewMode('grid')}
            className={`px-3 py-1 rounded-lg transition cursor-pointer ${
              viewMode === 'grid'
                ? 'bg-white text-slate-900 font-bold shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            ▦ গ্রিড কার্ড (Grid)
          </button>
          <button
            type="button"
            onClick={() => setViewMode('history')}
            className={`px-3 py-1 rounded-lg transition inline-flex items-center gap-1.5 cursor-pointer ${
              viewMode === 'history'
                ? 'bg-slate-900 text-amber-300 font-bold shadow-xs'
                : 'text-slate-700 hover:text-slate-950'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            <span>স্টক-ইন হিস্ট্রি ({toBengaliNumber(stockReceipts.length)})</span>
            {pendingReceipts.length > 0 && (
              <span className="bg-amber-500 text-slate-950 text-[10px] font-black px-1.5 py-0.2 rounded-full">
                {toBengaliNumber(pendingReceipts.length)}
              </span>
            )}
          </button>
        </div>
      </div>

      {viewMode === 'history' ? (
        /* Stock-In Chalan History View */
        <div className="space-y-4">
          {/* History Summary Bar */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-xs">
              <span className="text-slate-500 block">মোট স্টক-ইন চালান</span>
              <strong className="text-lg font-extrabold text-slate-900">
                {toBengaliNumber(filteredReceipts.length)} টি
              </strong>
            </div>
            <div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-xs">
              <span className="text-slate-500 block">মোট চালান কার্টন</span>
              <strong className="text-lg font-extrabold text-amber-800">
                {formatCartons(filteredHistoryCartons)}
              </strong>
            </div>
            <div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-xs">
              <span className="text-slate-500 block">মোট ক্রয় মূল্য</span>
              <strong className="text-lg font-extrabold text-emerald-700">
                {formatBDT(filteredHistoryCost)}
              </strong>
            </div>
          </div>

          {filteredReceipts.length === 0 ? (
            <div className="bg-white p-10 rounded-2xl border border-slate-200 text-center text-slate-400 text-xs space-y-2">
              <History className="w-8 h-8 mx-auto text-slate-300" />
              <p>কোনো কোম্পানি স্টক-ইন চালানের ইতিহাস পাওয়া যায়নি।</p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredReceipts.map((receipt) => {
                const status = getReceiptStatus(receipt);
                const isProcessing = processingReceiptId === receipt.id;
                const totalCartons = (receipt.items || []).reduce(
                  (s, it) => s + (Number(it.cartonQty) || 0),
                  0
                );

                return (
                  <div
                    key={receipt.id}
                    className={`bg-white rounded-2xl border shadow-xs overflow-hidden ${
                      status === 'pending'
                        ? 'border-amber-300'
                        : status === 'rejected'
                        ? 'border-rose-200'
                        : 'border-slate-200'
                    }`}
                  >
                    <div className="p-4 bg-slate-50/80 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-extrabold bg-slate-900 text-amber-300 px-2.5 py-0.5 rounded-lg">
                            #{receipt.invoiceRef || receipt.id.slice(0, 6)}
                          </span>
                          <span className="font-bold text-slate-900 text-sm">
                            {receipt.supplierName}
                          </span>
                          {status === 'pending' && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300">
                              <Clock className="w-3 h-3" /> অনুমোদনের অপেক্ষায়
                            </span>
                          )}
                          {status === 'approved' && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
                              <ShieldCheck className="w-3 h-3" /> অনুমোদিত (স্টকে যুক্ত)
                            </span>
                          )}
                          {status === 'rejected' && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-300">
                              <Ban className="w-3 h-3" /> বাতিলকৃত
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-600 flex flex-wrap gap-x-3 gap-y-0.5">
                          <span>
                            চালান তারিখ: <strong>{formatBengaliDate(receipt.receiptDate)}</strong>
                          </span>
                          <span>
                            এন্ট্রিকারী: <strong>{receipt.createdBy || 'ম্যানেজার'}</strong>
                          </span>
                          {receipt.approvedBy && (
                            <span>
                              {status === 'rejected' ? 'বাতিলকারী' : 'অনুমোদনকারী'}:{' '}
                              <strong>{receipt.approvedBy}</strong>
                              {receipt.approvedAt ? ` (${formatBengaliDate(receipt.approvedAt)})` : ''}
                            </span>
                          )}
                        </div>
                        {receipt.note && (
                          <p className="text-[11px] text-slate-500">নোট: {receipt.note}</p>
                        )}
                        {receipt.rejectionReason && (
                          <p className="text-[11px] text-rose-700 font-semibold">
                            বাতিলের কারণ: {receipt.rejectionReason}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <div className="text-right mr-2">
                          <div className="text-[10px] text-slate-500">মোট {toBengaliNumber(totalCartons)} কার্টন</div>
                          <div className="text-sm font-black text-emerald-700">
                            {formatBDT(receipt.totalCost)}
                          </div>
                        </div>

                        {isAdmin && status === 'pending' && (
                          <>
                            <button
                              type="button"
                              disabled={isProcessing}
                              onClick={() => handleApproveReceipt(receipt)}
                              className="flex items-center gap-1 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl text-xs transition disabled:opacity-50 cursor-pointer"
                            >
                              {isProcessing ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Check className="w-3.5 h-3.5" />
                              )}
                              <span>অনুমোদন দিন</span>
                            </button>
                            <button
                              type="button"
                              disabled={isProcessing}
                              onClick={() => {
                                setRejectReason('');
                                setConfirmRejectReceipt(receipt);
                              }}
                              className="flex items-center gap-1 px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold rounded-xl text-xs transition disabled:opacity-50 cursor-pointer"
                            >
                              <Ban className="w-3.5 h-3.5" />
                              <span>বাতিল</span>
                            </button>
                          </>
                        )}

                        {canDeleteCoreData && (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteReceipt(receipt)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                            title="চালান হিস্ট্রি ডিলিট করুন (Admin)"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-left border-collapse">
                        <thead>
                          <tr className="bg-slate-100 text-slate-700 text-[11px] border-b border-slate-200">
                            <th className="p-2.5 text-center w-10">#</th>
                            <th className="p-2.5">পণ্যের নাম</th>
                            <th className="p-2.5 text-center">কার্টন সংখ্যা</th>
                            <th className="p-2.5 text-right">প্রতি কার্টন দর</th>
                            <th className="p-2.5 text-right">মোট মূল্য</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {(receipt.items || []).map((item, idx) => (
                            <tr key={idx} className="hover:bg-slate-50/70">
                              <td className="p-2.5 text-center font-mono text-slate-400">
                                {toBengaliNumber(idx + 1)}
                              </td>
                              <td className="p-2.5 font-bold text-slate-800">{item.productName}</td>
                              <td className="p-2.5 text-center font-bold text-amber-900">
                                {toBengaliNumber(item.cartonQty)} কার্টন
                              </td>
                              <td className="p-2.5 text-right text-slate-700">
                                {formatBDT(item.unitCost)}
                              </td>
                              <td className="p-2.5 text-right font-bold text-slate-900">
                                {formatBDT(item.totalCost)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : filteredProducts.length === 0 ? (
        <div className="bg-white p-10 rounded-2xl border border-slate-200 text-center text-slate-400 text-xs">
          কোনো সফট ড্রিংক আইটেম খুঁজে পাওয়া যায়নি।
        </div>
      ) : viewMode === 'list' ? (
        /* The requested List-wise Product & Stock View */
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="bg-slate-900 text-white text-[11px]">
                  <th className="p-3 text-center w-10">#</th>
                  <th className="p-3">ড্রিংকের নাম ও ব্র্যান্ড</th>
                  <th className="p-3">সাইজ / ভ্যারিয়েন্ট</th>
                  <th className="p-3 text-center">বোতল/কা.</th>
                  <th className="p-3 text-right">ক্রয়মূল্য (WAC)</th>
                  <th className="p-3 text-right">বিক্রয়মূল্য</th>
                  <th className="p-3 text-center">বর্তমান স্টক (কার্টন)</th>
                  <th className="p-3 text-center">স্টক স্ট্যাটাস</th>
                  <th className="p-3 text-right">মোট স্টক মূল্য</th>
                  {(canEditBusiness || canDeleteCoreData) && <th className="p-3 text-center">অ্যাকশন</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredProducts.map((product, idx) => {
                  const isLowStock = product.stockCartons <= product.minAlertStock;
                  const isOutOfStock = product.stockCartons <= 0;
                  const valuation = product.stockCartons * product.costPrice;

                  return (
                    <tr
                      key={product.id}
                      className={`hover:bg-slate-50/80 transition ${
                        isOutOfStock
                          ? 'bg-rose-50/30'
                          : isLowStock
                          ? 'bg-amber-50/30'
                          : ''
                      }`}
                    >
                      <td className="p-3 text-center font-mono text-slate-400">
                        {toBengaliNumber(idx + 1)}
                      </td>
                      <td className="p-3 font-medium">
                        <div className="font-bold text-slate-900 text-sm">{product.name}</div>
                        <div className="text-[10px] text-amber-700 font-semibold tracking-wide">
                          {product.brand}
                        </div>
                      </td>
                      <td className="p-3 text-slate-600 font-medium">{product.sizeVariant}</td>
                      <td className="p-3 text-center font-bold text-slate-700 font-mono">
                        {toBengaliNumber(product.bottlesPerCarton)}
                      </td>
                      <td className="p-3 text-right font-medium text-slate-800">
                        {formatBDT(product.costPrice)}
                      </td>
                      <td className="p-3 text-right font-bold text-emerald-700">
                        {formatBDT(product.salePrice)}
                      </td>
                      <td className="p-3 text-center">
                        <span className="font-extrabold text-sm text-slate-900 font-mono">
                          {toBengaliNumber(product.stockCartons)}
                        </span>
                        <span className="text-[10px] text-slate-500 ml-1">কা.</span>
                      </td>
                      <td className="p-3 text-center">
                        {isOutOfStock ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black bg-rose-100 text-rose-800 border border-rose-300">
                            স্টক শেষ
                          </span>
                        ) : isLowStock ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black bg-amber-100 text-amber-800 border border-amber-300">
                            <AlertTriangle className="w-3 h-3 text-amber-600" />
                            কম স্টক ({toBengaliNumber(product.minAlertStock)} কা.)
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800 border border-emerald-300">
                            <CheckCircle2 className="w-3 h-3" />
                            পর্যাপ্ত স্টক
                          </span>
                        )}
                      </td>
                      <td className="p-3 text-right font-bold text-slate-900">
                        {formatBDT(valuation)}
                      </td>
                      {(canEditBusiness || canDeleteCoreData) && (
                        <td className="p-3 text-center">
                          <div className="inline-flex items-center gap-1.5">
                            {canEditBusiness && (
                              <button
                                onClick={() => openEditModal(product)}
                                className="px-2.5 py-1 text-xs font-semibold text-amber-900 bg-amber-100 hover:bg-amber-200 border border-amber-300 rounded-lg transition inline-flex items-center gap-1 cursor-pointer"
                                title="দর সম্পাদনা করুন"
                              >
                                <Edit2 className="w-3.5 h-3.5 text-amber-800" />
                                <span>এডিট</span>
                              </button>
                            )}
                            {canDeleteCoreData && (
                              <button
                                onClick={() => setConfirmDeleteProduct(product)}
                                className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                                title="পণ্য ডিলিট করুন (Admin)"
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
              <tfoot>
                <tr className="bg-slate-100 font-extrabold border-t-2 border-slate-300 text-slate-900">
                  <td colSpan={6} className="p-3 text-right">
                    মোট স্টক কার্টন ও সর্বমোট মূল্যায়ন:
                  </td>
                  <td className="p-3 text-center font-black text-amber-950">
                    {formatCartons(totalCartonsInWarehouse)}
                  </td>
                  <td></td>
                  <td className="p-3 text-right font-black text-emerald-800">
                    {formatBDT(totalValuationWAC)}
                  </td>
                  {(canEditBusiness || canDeleteCoreData) && <td></td>}
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      ) : (
        /* Products Grid */
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredProducts.map((product) => {
            const isLowStock = product.stockCartons <= product.minAlertStock;
            const isOutOfStock = product.stockCartons <= 0;

            return (
              <div
                key={product.id}
                className={`bg-white rounded-2xl p-4 border transition hover:shadow-md flex flex-col justify-between ${
                  isOutOfStock
                    ? 'border-rose-300 bg-rose-50/20'
                    : isLowStock
                    ? 'border-amber-300 bg-amber-50/20'
                    : 'border-slate-200'
                }`}
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="text-[10px] font-bold text-amber-700 bg-amber-100 px-2 py-0.5 rounded-full uppercase tracking-wider">
                        {product.brand}
                      </span>
                      <h3 className="font-bold text-slate-900 text-base mt-1">
                        {product.name}
                      </h3>
                      <p className="text-xs text-slate-500">
                        সাইজ: {product.sizeVariant} | প্রতি কার্টনে {toBengaliNumber(product.bottlesPerCarton)} বোতল
                      </p>
                    </div>

                    <div className="text-right">
                      <span
                        className={`inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-lg ${
                          isOutOfStock
                            ? 'bg-rose-100 text-rose-800'
                            : isLowStock
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-emerald-100 text-emerald-800'
                        }`}
                      >
                        {isLowStock && <AlertTriangle className="w-3 h-3 text-amber-600" />}
                        {formatCartons(product.stockCartons)}
                      </span>
                      <div className="text-[10px] text-slate-400 mt-0.5">
                        সতর্কতা মাত্রা: {toBengaliNumber(product.minAlertStock)} কার্টন
                      </div>
                    </div>
                  </div>

                  {/* Price Breakdown */}
                  <div className="grid grid-cols-2 gap-2 bg-slate-50 p-2.5 rounded-xl border border-slate-200 text-xs">
                    <div>
                      <span className="text-slate-500 block text-[11px]">ভারিত ক্রয়মূল্য (WAC)</span>
                      <span className="font-bold text-slate-800">{formatBDT(product.costPrice)} / কা.</span>
                    </div>
                    <div className="text-right">
                      <span className="text-slate-500 block text-[11px]">বিক্রয়মূল্য</span>
                      <span className="font-bold text-emerald-700">{formatBDT(product.salePrice)} / কা.</span>
                    </div>
                  </div>
                </div>

                {/* Bottom Actions */}
                {(canEditBusiness || canDeleteCoreData) && (
                  <div className="flex items-center justify-end gap-2 pt-3 mt-3 border-t border-slate-100">
                    {canEditBusiness && (
                      <button
                        onClick={() => openEditModal(product)}
                        className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-900 bg-amber-100/80 hover:bg-amber-200/80 border border-amber-300 rounded-xl transition shadow-xs cursor-pointer"
                        title="দর সম্পাদনা করুন"
                      >
                        <Edit2 className="w-3.5 h-3.5 text-amber-700" />
                        <span>এডিট দর</span>
                      </button>
                    )}
                    {canDeleteCoreData && (
                      <button
                        onClick={() => setConfirmDeleteProduct(product)}
                        className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                        title="পণ্য ডিলিট করুন (Admin)"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Add / Edit Product Modal */}
      {showProductModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl max-w-lg w-full p-6 space-y-4 border border-slate-200">
            <h3 className="text-base font-bold text-slate-900">
              {editingProduct ? 'সফট ড্রিংক তথ্য সম্পাদনা' : 'নতুন সফট ড্রিংক আইটেম যোগ করুন'}
            </h3>

            {modalError && (
              <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl flex items-center gap-2 text-xs font-semibold">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{modalError}</span>
              </div>
            )}

            {editingProduct && (
              <div className="p-3 bg-amber-50 border border-amber-300 rounded-xl text-amber-950 text-xs font-bold flex items-start gap-2">
                <Lock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <span>
                  স্টক ও হিসাব নিরাপত্তার স্বার্থে ২য় বার থেকে শুধুমাত্র ড্রিংকের বিক্রয়মূল্য ও ক্রয়মূল্য আপডেট করা যাবে। নাম, ব্র্যান্ড, সাইজ ও স্টক অপরিবর্তনশীল।
                </span>
              </div>
            )}

            <form onSubmit={handleSaveProduct} className="space-y-3 text-xs">
              <div>
                <label className="font-semibold text-slate-700 block mb-1 flex items-center justify-between">
                  <span>ড্রিংকের নাম</span>
                  {editingProduct && (
                    <span className="text-[10px] text-amber-800 bg-amber-100 px-2 py-0.5 rounded-full font-bold flex items-center gap-1 border border-amber-200">
                      <Lock className="w-3 h-3 text-amber-700" /> নাম স্থায়ী (লকড)
                    </span>
                  )}
                </label>
                <input
                  type="text"
                  value={name}
                  disabled={!!editingProduct}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="যেমন: কোকা-কোলা ৫০০ মি.লি."
                  className={`w-full p-2 border rounded-lg ${
                    editingProduct
                      ? 'bg-slate-100 border-slate-200 text-slate-500 font-semibold cursor-not-allowed'
                      : 'border-slate-300 bg-white'
                  }`}
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">কোম্পানি / ব্র্যান্ড</label>
                  <input
                    type="text"
                    value={brand}
                    disabled={!!editingProduct}
                    onChange={(e) => setBrand(e.target.value)}
                    placeholder="যেমন: Coca-Cola, Akij"
                    className={`w-full p-2 border rounded-lg ${
                      editingProduct
                        ? 'bg-slate-100 border-slate-200 text-slate-500 cursor-not-allowed font-medium'
                        : 'border-slate-300 bg-white'
                    }`}
                    required
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">সাইজ / ভ্যারিয়েন্ট</label>
                  <input
                    type="text"
                    value={sizeVariant}
                    disabled={!!editingProduct}
                    onChange={(e) => setSizeVariant(e.target.value)}
                    placeholder="যেমন: ৫০০ মিলি পেট"
                    className={`w-full p-2 border rounded-lg ${
                      editingProduct
                        ? 'bg-slate-100 border-slate-200 text-slate-500 cursor-not-allowed font-medium'
                        : 'border-slate-300 bg-white'
                    }`}
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">কার্টনে বোতল</label>
                  <input
                    type="number"
                    min="1"
                    value={bottlesPerCarton}
                    disabled={!!editingProduct}
                    onChange={(e) => setBottlesPerCarton(parseInt(e.target.value) || 24)}
                    className={`w-full p-2 border rounded-lg text-center ${
                      editingProduct
                        ? 'bg-slate-100 border-slate-200 text-slate-500 cursor-not-allowed font-medium'
                        : 'border-slate-300 bg-white'
                    }`}
                    required
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-800 block mb-1 flex items-center justify-between">
                    <span>ক্রয়মূল্য (৳/কা.) *</span>
                    {editingProduct && (
                      <span className="text-[9px] text-amber-800 bg-amber-100 px-1 rounded font-bold">এডিটেবল</span>
                    )}
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={costPrice}
                    onChange={(e) => setCostPrice(parseFloat(e.target.value) || 0)}
                    className="w-full p-2 border-2 border-amber-300 rounded-lg text-right font-bold text-slate-900 bg-white focus:ring-2 focus:ring-amber-500"
                    required
                  />
                </div>
                <div>
                  <label className="font-bold text-emerald-800 block mb-1 flex items-center justify-between">
                    <span>বিক্রয়মূল্য (৳/কা.) *</span>
                    {editingProduct && (
                      <span className="text-[9px] text-emerald-800 bg-emerald-100 px-1 rounded font-bold">এডিটেবল</span>
                    )}
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={salePrice}
                    onChange={(e) => setSalePrice(parseFloat(e.target.value) || 0)}
                    className="w-full p-2 border-2 border-emerald-400 rounded-lg text-right font-black text-emerald-700 bg-white focus:ring-2 focus:ring-emerald-500"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1 flex items-center justify-between">
                    <span>{editingProduct ? 'বর্তমান কার্টন স্টক' : 'প্রারম্ভিক স্টক (কার্টন)'}</span>
                    {editingProduct && (
                      <span className="text-[10px] text-amber-700 bg-amber-100 px-1.5 py-0.2 rounded font-bold flex items-center gap-1">
                        <Lock className="w-2.5 h-2.5" /> অপরিবর্তনশীল
                      </span>
                    )}
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={stockCartons}
                    disabled={!!editingProduct}
                    onChange={(e) => setStockCartons(parseFloat(e.target.value) || 0)}
                    className={`w-full p-2 border rounded-lg text-center font-bold ${
                      editingProduct
                        ? 'bg-slate-100 border-slate-200 text-slate-500 cursor-not-allowed'
                        : 'border-slate-300 bg-white'
                    }`}
                    required
                  />
                  {editingProduct && (
                    <p className="text-[10px] text-slate-500 mt-1 leading-tight">
                      🔒 স্টক সরাসরি এডিট করা যায় না। শুধুমাত্র চালান বিক্রয়, স্টক-ইন ও পণ্য ফেরতের মাধ্যমে ক্লাউডে স্বয়ংক্রিয়ভাবে পরিবর্তিত হয়।
                    </p>
                  )}
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">সতর্কতা স্টক মাত্রা</label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={minAlertStock}
                    disabled={!!editingProduct}
                    onChange={(e) => setMinAlertStock(parseFloat(e.target.value) || 10)}
                    className={`w-full p-2 border rounded-lg text-center ${
                      editingProduct
                        ? 'bg-slate-100 border-slate-200 text-slate-500 cursor-not-allowed'
                        : 'border-slate-300 bg-white'
                    }`}
                    required
                  />
                  <p className="text-[10px] text-slate-400 mt-1">
                    কার্টন এই সংখ্যার নিচে নামলে সতর্কবার্তা দেবে
                  </p>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t">
                <button
                  type="button"
                  onClick={() => setShowProductModal(false)}
                  className="px-4 py-2 border rounded-lg text-slate-600 hover:bg-slate-50"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={isSavingProduct}
                  className="px-5 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-lg shadow-sm"
                >
                  {isSavingProduct ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Stock In (চালান গ্রহণ) Modal with WAC */}
      {showStockInModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-xl max-w-2xl w-full p-6 space-y-4 border border-slate-200">
            <div>
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <ArrowDownToLine className="w-5 h-5 text-emerald-600" />
                কোম্পানি চালান গ্রহণ ও স্টক ইন (Stock Inward)
              </h3>
              <p className="text-xs text-slate-500">
                ভারিত গড় ক্রয়মূল্য (Weighted Average Cost - WAC) পদ্ধতিতে ইনভেন্টরি ও গড় দর হালনাগাদ হবে
              </p>
            </div>

            {modalError && (
              <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl flex items-center gap-2 text-xs font-semibold">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{modalError}</span>
              </div>
            )}

            <div className="p-3 bg-amber-50 border border-amber-300 rounded-xl text-amber-950 text-xs font-semibold flex items-start gap-2">
              <Clock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <span>
                ম্যানেজার চালানটি সাবমিট করার পর সেটি &quot;অপেক্ষমাণ (Pending)&quot; হিসেবে স্টক-ইন হিস্ট্রিতে জমা হবে। মূল অ্যাডমিন (Admin) অনুমোদন দিলে তবেই পণ্যের কার্টন স্টকে যুক্ত হবে।
              </span>
            </div>

            <form onSubmit={handleSaveStockIn} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">সরবরাহকারী কোম্পানি</label>
                  <input
                    type="text"
                    value={supplierName}
                    onChange={(e) => setSupplierName(e.target.value)}
                    placeholder="যেমন: কোকাকোলা বেভারেজেস"
                    className="w-full p-2 border border-slate-300 rounded-lg"
                    required
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">কোম্পানি চালান রেফারেন্স নং</label>
                  <input
                    type="text"
                    value={invoiceRef}
                    onChange={(e) => setInvoiceRef(e.target.value)}
                    placeholder="যেমন: CH-202610-890"
                    className="w-full p-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">চালানের তারিখ</label>
                  <input
                    type="date"
                    value={stockInDate}
                    onChange={(e) => setStockInDate(e.target.value)}
                    className="w-full p-2 border border-slate-300 rounded-lg bg-white"
                    required
                  />
                </div>
              </div>

              {/* Items Table */}
              <div className="space-y-2">
                <label className="font-bold text-slate-700 block">চালানের সফট ড্রিংক আইটেম সমূহ</label>
                {stockInItems.map((item, idx) => (
                  <div
                    key={idx}
                    className="p-3 bg-slate-50 rounded-xl border border-slate-200 grid grid-cols-1 sm:grid-cols-12 gap-2 items-center"
                  >
                    <div className="sm:col-span-5">
                      <select
                        value={item.productId}
                        onChange={(e) => handleStockInProductSelect(idx, e.target.value)}
                        className="w-full p-1.5 border border-slate-300 rounded-lg bg-white"
                        required
                      >
                        <option value="">পণ্য নির্বাচন করুন...</option>
                        {products.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} (বর্তমান স্টক: {p.stockCartons} কা.)
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="sm:col-span-2">
                      <input
                        type="number"
                        step="any"
                        min="0.1"
                        value={item.cartonQty}
                        onChange={(e) =>
                          handleStockInChange(idx, 'cartonQty', parseFloat(e.target.value) || 0)
                        }
                        placeholder="কার্টন"
                        className="w-full p-1.5 border border-slate-300 rounded-lg text-center font-bold"
                        required
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <input
                        type="number"
                        step="any"
                        min="0"
                        value={item.unitCost}
                        onChange={(e) =>
                          handleStockInChange(idx, 'unitCost', parseFloat(e.target.value) || 0)
                        }
                        placeholder="দর (৳)"
                        className="w-full p-1.5 border border-slate-300 rounded-lg text-right"
                        required
                      />
                    </div>

                    <div className="sm:col-span-2 text-right font-bold text-emerald-800">
                      {formatBDT(item.totalCost)}
                    </div>

                    <div className="sm:col-span-1 text-center">
                      {stockInItems.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeStockInLine(idx)}
                          className="text-slate-400 hover:text-rose-600 p-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}

                <button
                  type="button"
                  onClick={addStockInLine}
                  className="text-xs text-emerald-700 font-semibold hover:underline"
                >
                  + আরও আইটেম যোগ করুন
                </button>
              </div>

              {/* Formula Documentation Box */}
              <div className="p-3 bg-emerald-50 rounded-xl border border-emerald-200 text-[11px] text-emerald-800 space-y-1">
                <div className="font-bold flex items-center gap-1">
                  <Info className="w-3.5 h-3.5" />
                  ভারিত গড় ব্যয় (WAC) সূত্র:
                </div>
                <p>
                  নতুন গড় ক্রয়মূল্য = [(পূর্বের স্টক × পূর্বের গড় দর) + (নতুন চালান কার্টন × চালান দর)] ÷ (মোট নতুন স্টক)
                </p>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t">
                <button
                  type="button"
                  onClick={() => setShowStockInModal(false)}
                  className="px-4 py-2 border rounded-lg text-slate-600 hover:bg-slate-50"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingStockIn}
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-lg shadow-sm"
                >
                  {isSubmittingStockIn ? 'জমা হচ্ছে...' : 'অনুমোদনের জন্য চালান জমা দিন'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Reject Pending Stock-In Receipt Modal (Admin Only) */}
      {confirmRejectReceipt && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl max-w-sm w-full p-5 space-y-4 border border-slate-200">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Ban className="w-4 h-4 text-rose-600" />
              <span>স্টক-ইন চালান বাতিল নিশ্চিতকরণ</span>
            </h3>
            <p className="text-xs text-slate-600">
              আপনি কি চালান <strong className="text-slate-900">#{confirmRejectReceipt.invoiceRef || confirmRejectReceipt.id.slice(0, 6)}</strong> ({confirmRejectReceipt.supplierName}) বাতিল করতে চান? বাতিল করলে এটি মূল স্টকে যোগ হবে না।
            </p>
            <div>
              <label className="text-xs font-semibold text-slate-700 block mb-1">
                বাতিলের কারণ (ঐচ্ছিক)
              </label>
              <input
                type="text"
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="যেমন: কার্টন সংখ্যায় গরমিল রয়েছে"
                className="w-full p-2 border border-slate-300 rounded-xl text-xs"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmRejectReceipt(null)}
                disabled={processingReceiptId === confirmRejectReceipt.id}
                className="px-4 py-2 border border-slate-300 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                ফিরে যান
              </button>
              <button
                type="button"
                onClick={handleConfirmRejectReceipt}
                disabled={processingReceiptId === confirmRejectReceipt.id}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs font-bold shadow-xs disabled:opacity-50"
              >
                {processingReceiptId === confirmRejectReceipt.id ? 'বাতিল হচ্ছে...' : 'হ্যাঁ, বাতিল করুন'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Stock-In History Confirmation Modal (Admin Only) */}
      {confirmDeleteReceipt && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl max-w-sm w-full p-5 space-y-4 border border-slate-200">
            <h3 className="text-sm font-bold text-slate-900">স্টক-ইন চালান হিস্ট্রি ডিলিট</h3>
            <p className="text-xs text-slate-600">
              আপনি কি নিশ্চিতভাবে চালান <strong className="text-slate-900">#{confirmDeleteReceipt.invoiceRef || confirmDeleteReceipt.id.slice(0, 6)}</strong> এর হিস্ট্রি রেকর্ড মুছে ফেলতে চান? (পণ্য স্টকে কোনো পরিবর্তন হবে না)
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteReceipt(null)}
                disabled={isDeletingReceipt}
                className="px-4 py-2 border border-slate-300 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteReceipt}
                disabled={isDeletingReceipt}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs font-bold shadow-xs disabled:opacity-50"
              >
                {isDeletingReceipt ? 'মুছছে...' : 'ডিলিট করুন'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Product Confirmation Modal (Admin Only) */}
      {confirmDeleteProduct && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl max-w-sm w-full p-5 space-y-4 border border-slate-200">
            <h3 className="text-sm font-bold text-slate-900">পণ্য ডিলিট নিশ্চিতকরণ</h3>
            <p className="text-xs text-slate-600">
              আপনি কি নিশ্চিতভাবে <strong className="text-slate-900">{confirmDeleteProduct.name}</strong> ({confirmDeleteProduct.sizeVariant}) পণ্যটি তালিকা থেকে স্থায়ীভাবে মুছে ফেলতে চান?
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteProduct(null)}
                disabled={isDeletingProduct}
                className="px-4 py-2 border border-slate-300 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteProduct}
                disabled={isDeletingProduct}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs font-bold shadow-xs disabled:opacity-50"
              >
                {isDeletingProduct ? 'মুছছে...' : 'ডিলিট করুন'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>

    {/* Printable Product Stock Report Modal */}
    {showPrintStock && (
      <div className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex flex-col items-center justify-start p-2 sm:p-6 overflow-y-auto print:p-0 print:bg-white print:static">
        {/* Sticky Control Bar */}
        <div className="sticky top-0 z-50 w-full max-w-4xl bg-slate-900 text-white px-4 py-3 rounded-2xl shadow-xl flex flex-wrap items-center justify-between gap-3 mb-3 border border-slate-700 print:hidden">
          <button
            type="button"
            onClick={() => setShowPrintStock(false)}
            className="flex items-center gap-2 px-4 py-2 bg-rose-600 hover:bg-rose-500 text-white font-extrabold rounded-xl text-xs sm:text-sm shadow-md transition cursor-pointer"
          >
            <span className="text-base font-bold">←</span>
            <span>পেছনে ফিরে যান (Back to App)</span>
          </button>

          <div className="flex items-center gap-2">
            {(searchTerm || selectedBrand !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setSearchTerm('');
                  setSelectedBrand('all');
                }}
                className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-amber-300 font-bold rounded-xl text-xs border border-slate-600 cursor-pointer"
              >
                সকল পণ্য দেখান
              </button>
            )}
            <button
              type="button"
              onClick={() => window.print()}
              className="flex items-center gap-2 px-4 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold rounded-xl text-xs sm:text-sm shadow-md transition cursor-pointer"
            >
              <Printer className="w-4 h-4 text-slate-950" />
              <span>প্রিন্ট করুন (Print / PDF)</span>
            </button>
            <button
              type="button"
              onClick={() => setShowPrintStock(false)}
              className="p-2 text-slate-300 hover:text-white rounded-xl bg-slate-800 hover:bg-slate-700 transition cursor-pointer"
              title="বন্ধ করুন"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Printable Sheet */}
        <div className="bg-white rounded-2xl shadow-2xl max-w-4xl w-full p-5 sm:p-8 space-y-5 text-slate-900 print:shadow-none print:p-2 print:max-w-none">
          {/* Header */}
          <div className="text-center border-b-2 border-slate-900 pb-3">
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-950">
              আয়ান এন্টারপ্রাইজ
            </h1>
            <p className="text-xs sm:text-sm font-semibold text-slate-700">
              সফট ড্রিংক পাইকারি ডিলারশিপ ও ডিপো
            </p>
            <div className="inline-block mt-1.5 px-3 py-0.5 bg-slate-900 text-white font-bold text-xs rounded">
              গুদামের মোট পণ্য ও বর্তমান স্টক রিপোর্ট
            </div>
          </div>

          {/* Meta Row */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-slate-50 p-3 rounded-xl border border-slate-300">
            <div>
              <span className="text-slate-500 block text-[10px]">প্রিন্ট তারিখ</span>
              <strong className="text-slate-900">{formatBengaliDate(getLocalISODate())}</strong>
            </div>
            <div>
              <span className="text-slate-500 block text-[10px]">তালিকা ফিল্টার</span>
              <strong className="text-slate-900">
                {selectedBrand === 'all' ? 'সকল ব্র্যান্ড ও পণ্য' : selectedBrand}
              </strong>
            </div>
            <div>
              <span className="text-slate-500 block text-[10px]">মোট পণ্যের আইটেম</span>
              <strong className="text-slate-900">{toBengaliNumber(filteredProducts.length)} টি</strong>
            </div>
            <div className="sm:text-right">
              <span className="text-slate-500 block text-[10px]">মোট গুদাম স্টক</span>
              <strong className="text-emerald-800 text-sm">{formatCartons(filteredTotalCartons)}</strong>
            </div>
          </div>

          {/* Stock Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse border border-slate-300">
              <thead>
                <tr className="bg-slate-900 text-white text-[11px]">
                  <th className="p-2 border border-slate-700 text-center w-8">#</th>
                  <th className="p-2 border border-slate-700">ড্রিংকের নাম ও ব্র্যান্ড</th>
                  <th className="p-2 border border-slate-700">সাইজ</th>
                  <th className="p-2 border border-slate-700 text-center">বোতল/কা.</th>
                  <th className="p-2 border border-slate-700 text-right">ক্রয়মূল্য</th>
                  <th className="p-2 border border-slate-700 text-right">বিক্রয়মূল্য</th>
                  <th className="p-2 border border-slate-700 text-center bg-slate-800">বর্তমান স্টক (কা.)</th>
                  <th className="p-2 border border-slate-700 text-right">মোট ক্রয় মূল্য</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredProducts.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-6 text-center text-slate-400">
                      গুদামে কোনো পণ্য পাওয়া যায়নি।
                    </td>
                  </tr>
                ) : (
                  filteredProducts.map((p, idx) => (
                    <tr key={p.id} className="hover:bg-slate-50">
                      <td className="p-2 border border-slate-200 text-center font-mono text-slate-500">
                        {toBengaliNumber(idx + 1)}
                      </td>
                      <td className="p-2 border border-slate-200">
                        <div className="font-bold text-slate-900">{p.name}</div>
                        <div className="text-[10px] text-slate-500">{p.brand}</div>
                      </td>
                      <td className="p-2 border border-slate-200 text-slate-700">{p.sizeVariant}</td>
                      <td className="p-2 border border-slate-200 text-center font-mono">
                        {toBengaliNumber(p.bottlesPerCarton)}
                      </td>
                      <td className="p-2 border border-slate-200 text-right">
                        {formatBDT(p.costPrice)}
                      </td>
                      <td className="p-2 border border-slate-200 text-right font-semibold text-emerald-800">
                        {formatBDT(p.salePrice)}
                      </td>
                      <td className="p-2 border border-slate-200 text-center font-extrabold text-slate-950 bg-amber-50/40">
                        {toBengaliNumber(p.stockCartons)} কা.
                      </td>
                      <td className="p-2 border border-slate-200 text-right font-bold text-slate-900">
                        {formatBDT(p.stockCartons * p.costPrice)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
              <tfoot>
                <tr className="bg-slate-100 font-extrabold border-t-2 border-slate-400 text-slate-950">
                  <td colSpan={6} className="p-2.5 text-right">
                    সর্বমোট স্টক ও ইনভেন্টরি মূল্যায়ন:
                  </td>
                  <td className="p-2.5 text-center bg-amber-100/70">
                    {formatCartons(filteredTotalCartons)}
                  </td>
                  <td className="p-2.5 text-right text-emerald-800">
                    {formatBDT(filteredTotalCostValue)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>

          {/* Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs pt-1">
            <div className="p-3 bg-slate-50 rounded-xl border border-slate-300">
              <span className="text-slate-500 block">মোট স্টক পরিমাণ</span>
              <strong className="text-base font-black text-slate-900">
                {formatCartons(filteredTotalCartons)}
              </strong>
              <span className="block text-[10px] text-slate-500 mt-0.5">
                আনুমানিক {toBengaliNumber(filteredTotalBottles)} বোতল / ক্যান
              </span>
            </div>
            <div className="p-3 bg-emerald-50 rounded-xl border border-emerald-300">
              <span className="text-emerald-800 block">মোট ক্রয়মূল্য (WAC)</span>
              <strong className="text-base font-black text-emerald-900">
                {formatBDT(filteredTotalCostValue)}
              </strong>
            </div>
            <div className="p-3 bg-amber-50 rounded-xl border border-amber-300">
              <span className="text-amber-900 block">সম্ভাব্য মোট বিক্রয়মূল্য</span>
              <strong className="text-base font-black text-amber-950">
                {formatBDT(filteredTotalSaleValue)}
              </strong>
            </div>
          </div>

          {/* Signatures */}
          <div className="pt-8 border-t border-slate-300 grid grid-cols-2 gap-8 text-xs text-center text-slate-600">
            <div>
              <div className="border-t border-slate-400 w-44 mx-auto mb-1"></div>
              <p>গুদাম ইনচার্জ স্বাক্ষর</p>
            </div>
            <div>
              <div className="border-t border-slate-400 w-44 mx-auto mb-1"></div>
              <p>কর্তৃপক্ষ / মালিক স্বাক্ষর</p>
              <p className="text-[10px] text-slate-400">আয়ান এন্টারপ্রাইজ</p>
            </div>
          </div>
        </div>
      </div>
    )}
    </>
  );
};
