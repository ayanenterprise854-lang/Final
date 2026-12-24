import React, { useState, useEffect } from 'react';
import {
  X,
  Plus,
  Trash2,
  AlertCircle,
  CheckCircle2,
  Printer,
  ShoppingBag,
  Percent,
  Coins,
  Loader2,
  UserPlus,
  RotateCcw,
  PackageCheck,
  PackageX,
  Building2,
  User,
  AlertTriangle,
} from 'lucide-react';
import { Product, Customer, Invoice, DiscountType } from '../types';
import { createInvoice } from '../services/invoiceService';
import { formatBDT, formatCartons, toBengaliNumber, formatAppError } from '../utils/bengaliUtils';
import { useAuth } from '../context/AuthContext';

interface CreateInvoiceModalProps {
  isOpen: boolean;
  onClose: () => void;
  products: Product[];
  customers: Customer[];
  onInvoiceCreated: (invoice: Invoice) => void;
  onCustomerCreated: (customer: Customer) => void;
  onPrintRequest: (invoice: Invoice) => void;
}

interface InvoiceLineDraft {
  productId: string;
  cartonQty: number;
  unitPrice: number;
  discountType: DiscountType;
  discountValue: number;
}

interface InlineReturnDraft {
  productId: string;
  cartonQty: number;
  loosePieces: number;
  unitPrice: number;
  condition: 'good' | 'damaged';
}

export const CreateInvoiceModal: React.FC<CreateInvoiceModalProps> = ({
  isOpen,
  onClose,
  products,
  customers,
  onInvoiceCreated,
  onCustomerCreated,
  onPrintRequest,
}) => {
  const { userProfile } = useAuth();

  // Customer Mode: 'registered' or 'custom'
  const [customerMode, setCustomerMode] = useState<'registered' | 'custom'>('registered');
  const [customerId, setCustomerId] = useState('');

  // Custom customer direct input
  const [customShopName, setCustomShopName] = useState('');
  const [customCustomerName, setCustomCustomerName] = useState('');
  const [customPhone, setCustomPhone] = useState('');
  const [customAddress, setCustomAddress] = useState('');

  // Sales Lines State
  const [lines, setLines] = useState<InvoiceLineDraft[]>([
    {
      productId: '',
      cartonQty: 1,
      unitPrice: 0,
      discountType: 'percentage',
      discountValue: 0,
    },
  ]);

  // Inline Returns State
  const [hasInlineReturns, setHasInlineReturns] = useState(false);
  const [inlineReturns, setInlineReturns] = useState<InlineReturnDraft[]>([]);

  // Payment & Staff State
  const [paidAmount, setPaidAmount] = useState<number>(0);
  const [deliveryStaffName, setDeliveryStaffName] = useState('DSR Md Zahid');
  const [ratePerCarton, setRatePerCarton] = useState<number>(5); // BDT 5 per carton standard
  const [note, setNote] = useState('');

  // Transaction Status
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [createdInvoice, setCreatedInvoice] = useState<Invoice | null>(null);
  const [stockAlertPopup, setStockAlertPopup] = useState<{ title: string; message: string } | null>(null);

  useEffect(() => {
    if (customers.length > 0 && !customerId) {
      setCustomerId(customers[0].id);
    }
  }, [customers, customerId]);

  useEffect(() => {
    if (!isOpen) return;
    setCreatedInvoice(null);
    setErrorMessage(null);
    setPaidAmount(0);
    setNote('');
    setInlineReturns([]);
    setHasInlineReturns(false);
    setLines([
      {
        productId: '',
        cartonQty: 1,
        unitPrice: 0,
        discountType: 'percentage',
        discountValue: 0,
      },
    ]);
  }, [isOpen]);

  if (!isOpen) return null;

  const handleProductSelect = (index: number, pId: string) => {
    if (!pId) {
      setLines((prev) => {
        const next = [...prev];
        next[index] = {
          ...next[index],
          productId: '',
          unitPrice: 0,
        };
        return next;
      });
      return;
    }

    const selectedProd = products.find((p) => p.id === pId);
    if (selectedProd && (Number(selectedProd.stockCartons) || 0) <= 0) {
      setStockAlertPopup({
        title: 'পণ্যটি স্টকে নেই!',
        message: `"${selectedProd.name}" (${selectedProd.sizeVariant}) পণ্যটি বর্তমানে গুদামে স্টকে নেই (০ কার্টন)। স্টকে না থাকায় এই পণ্য দিয়ে চালান তৈরি করা যাবে না।`,
      });
      setLines((prev) => {
        const next = [...prev];
        next[index] = {
          ...next[index],
          productId: '',
          unitPrice: 0,
        };
        return next;
      });
      return;
    }

    setLines((prev) => {
      const next = [...prev];
      next[index] = {
        ...next[index],
        productId: pId,
        unitPrice: selectedProd ? selectedProd.salePrice : 0,
      };
      return next;
    });
  };

  const handleLineChange = (
    index: number,
    field: keyof InvoiceLineDraft,
    value: any
  ) => {
    setLines((prev) => {
      const next = [...prev];
      next[index] = {
        ...next[index],
        [field]: value,
      };
      return next;
    });
  };

  const addLine = () => {
    setLines((prev) => [
      ...prev,
      {
        productId: '',
        cartonQty: 1,
        unitPrice: 0,
        discountType: 'percentage',
        discountValue: 0,
      },
    ]);
  };

  const removeLine = (index: number) => {
    if (lines.length <= 1) return;
    setLines((prev) => prev.filter((_, i) => i !== index));
  };

  // Inline Returns Handlers
  const addInlineReturn = () => {
    setInlineReturns((prev) => [
      ...prev,
      {
        productId: products[0]?.id || '',
        cartonQty: 1,
        loosePieces: 0,
        unitPrice: products[0]?.salePrice || 0,
        condition: 'good',
      },
    ]);
    setHasInlineReturns(true);
  };

  const handleReturnProductSelect = (index: number, pId: string) => {
    const selectedProd = products.find((p) => p.id === pId);
    setInlineReturns((prev) => {
      const next = [...prev];
      next[index] = {
        ...next[index],
        productId: pId,
        unitPrice: selectedProd ? selectedProd.salePrice : 0,
      };
      return next;
    });
  };

  const handleReturnLineChange = (
    index: number,
    field: keyof InlineReturnDraft,
    value: any
  ) => {
    setInlineReturns((prev) => {
      const next = [...prev];
      next[index] = {
        ...next[index],
        [field]: value,
      };
      return next;
    });
  };

  const removeInlineReturn = (index: number) => {
    const next = inlineReturns.filter((_, i) => i !== index);
    setInlineReturns(next);
    if (next.length === 0) setHasInlineReturns(false);
  };

  // Calculations
  const calculatedLines = lines.map((line) => {
    const product = products.find((p) => p.id === line.productId);
    const gross = (line.cartonQty || 0) * (line.unitPrice || 0);
    let discount = 0;
    if (line.discountType === 'percentage') {
      discount = (gross * (line.discountValue || 0)) / 100;
    } else {
      discount = Math.min(gross, line.discountValue || 0);
    }
    const net = Math.max(0, gross - discount);
    return {
      ...line,
      product,
      lineGross: gross,
      lineDiscount: discount,
      lineNet: net,
    };
  });

  const grossTotal = calculatedLines.reduce((sum, l) => sum + l.lineGross, 0);
  const totalDiscount = calculatedLines.reduce((sum, l) => sum + l.lineDiscount, 0);

  // Return credit calculation
  let totalReturnCredit = 0;
  const calculatedReturns = inlineReturns.map((ret) => {
    const product = products.find((p) => p.id === ret.productId);
    const bottlesPerCarton = product?.bottlesPerCarton || 24;
    const cartonCredit = (ret.cartonQty || 0) * (ret.unitPrice || 0);
    const pieceCredit = (ret.loosePieces || 0) * ((ret.unitPrice || 0) / bottlesPerCarton);
    const credit = Math.round((cartonCredit + pieceCredit) * 100) / 100;
    totalReturnCredit += credit;
    return {
      ...ret,
      product,
      credit,
    };
  });

  const netTotal = Math.max(0, Math.round((grossTotal - totalDiscount - totalReturnCredit) * 100) / 100);
  const totalCartons = lines.reduce((sum, l) => sum + (Number(l.cartonQty) || 0), 0);
  const calculatedCommission = Math.round(totalCartons * (ratePerCarton || 0) * 100) / 100;
  const remainingDue = Math.max(0, Math.round((netTotal - (paidAmount || 0)) * 100) / 100);

  const selectedCustomer = customers.find((c) => c.id === customerId);

  // Submit Handler
  const handleSubmitInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    // Customer Validation
    if (customerMode === 'registered' && !customerId) {
      setErrorMessage('অনুগ্রহ করে একজন তালিকাভুক্ত দোকানদার নির্বাচন করুন');
      return;
    }

    if (customerMode === 'custom' && !customShopName.trim()) {
      setErrorMessage('অনুগ্রহ করে কাস্টম দোকানের নাম লিখুন');
      return;
    }

    const invalidLine = lines.find((l) => !l.productId || l.cartonQty <= 0);
    if (invalidLine) {
      setErrorMessage('প্রতিটি লাইনে সঠিক সফট ড্রিংক ও বৈধ কার্টন সংখ্যা নির্বাচন করুন');
      return;
    }

    // Check combined stock across all lines per productId
    const requiredByProduct: Record<string, number> = {};
    for (const line of lines) {
      requiredByProduct[line.productId] = (requiredByProduct[line.productId] || 0) + Number(line.cartonQty);
    }
    for (const [prodId, reqQty] of Object.entries(requiredByProduct)) {
      const prod = products.find((p) => p.id === prodId);
      if (!prod) {
        setStockAlertPopup({
          title: 'পণ্যটি স্টকে নেই!',
          message: 'নির্বাচিত পণ্যটি গুদামের স্টক তালিকায় পাওয়া যায়নি।',
        });
        return;
      }
      if ((Number(prod.stockCartons) || 0) <= 0) {
        setStockAlertPopup({
          title: 'পণ্যটি স্টকে নেই!',
          message: `"${prod.name}" (${prod.sizeVariant}) পণ্যটি বর্তমানে গুদামে স্টকে নেই (০ কার্টন)। স্টকে না থাকায় এই পণ্য দিয়ে চালান তৈরি করা যাবে না।`,
        });
        return;
      }
      if (prod.stockCartons < reqQty) {
        setStockAlertPopup({
          title: 'অপর্যাপ্ত স্টক!',
          message: `"${prod.name}" পণ্যটির পর্যাপ্ত স্টক নেই। বর্তমান স্টক: ${toBengaliNumber(prod.stockCartons)} কার্টন, মোট বিক্রয় চাওয়া হয়েছে: ${toBengaliNumber(reqQty)} কার্টন।`,
        });
        return;
      }
    }

    setIsSubmitting(true);

    try {
      const payloadItems = lines.map((l) => ({
        productId: l.productId,
        cartonQty: Number(l.cartonQty),
        unitPrice: Number(l.unitPrice),
        discountType: l.discountType,
        discountValue: Number(l.discountValue),
      }));

      const payloadInlineReturns = inlineReturns
        .filter((r) => r.productId && (r.cartonQty > 0 || r.loosePieces > 0))
        .map((r) => ({
          productId: r.productId,
          cartonQty: Number(r.cartonQty) || 0,
          loosePieces: Number(r.loosePieces) || 0,
          unitPrice: Number(r.unitPrice) || 0,
          condition: r.condition,
        }));

      const newInvoice = await createInvoice({
        customerId: customerMode === 'registered' ? customerId : '',
        customCustomer:
          customerMode === 'custom'
            ? {
                shopName: customShopName.trim(),
                name: customCustomerName.trim() || customShopName.trim(),
                phone: customPhone.trim() || '০১৭০০০০০০০০',
                address: customAddress.trim() || 'ঢাকা',
              }
            : undefined,
        items: payloadItems,
        inlineReturns: payloadInlineReturns,
        paidAmount: Number(paidAmount) || 0,
        deliveryStaffId: 'sr_01',
        deliveryStaffName: deliveryStaffName || 'ডেলিভারি স্টাফ',
        ratePerCarton: Number(ratePerCarton) || 0,
        note,
        userName: userProfile?.displayName || 'ম্যানেজার',
      });

      onInvoiceCreated(newInvoice);
      setCreatedInvoice(newInvoice);
    } catch (err: any) {
      console.error('Invoice persistence error:', err);
      setErrorMessage(
        formatAppError(err, 'ক্লাউড ডাটাবেজে চালান সংরক্ষণ করা যায়নি। আপনার ইনপুট অক্ষত আছে, পুনরায় চেষ্টা করুন।')
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResetForNew = () => {
    setCreatedInvoice(null);
    setLines([
      {
        productId: '',
        cartonQty: 1,
        unitPrice: 0,
        discountType: 'percentage',
        discountValue: 0,
      },
    ]);
    setInlineReturns([]);
    setHasInlineReturns(false);
    setPaidAmount(0);
    setNote('');
    setErrorMessage(null);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-2xl max-w-4xl w-full max-h-[92vh] flex flex-col overflow-hidden border border-slate-200">
        {/* Header */}
        <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between border-b border-slate-800">
          <div className="flex items-center gap-2">
            <ShoppingBag className="w-5 h-5 text-amber-400" />
            <div>
              <h2 className="text-base sm:text-lg font-bold">
                নতুন বিক্রয় চালান তৈরি (Create Multi-Product Invoice)
              </h2>
              <p className="text-xs text-slate-400">
                কাস্টম দোকানদার নাম, লাইন ডিসকাউন্ট, এবং তাৎক্ষণিক ফেরত সমন্বয়ের সুবিধা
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

        {/* Success View */}
        {createdInvoice ? (
          <div className="p-8 text-center flex-1 flex flex-col items-center justify-center space-y-4">
            <div className="w-16 h-16 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center shadow-inner">
              <CheckCircle2 className="w-10 h-10" />
            </div>
            <h3 className="text-xl font-bold text-slate-800">
              চালান সফলভাবে ক্লাউড ডাটাবেজে সংরক্ষিত হয়েছে!
            </h3>
            <p className="text-sm text-slate-600 max-w-md">
              দোকান: <span className="font-bold text-slate-900">{createdInvoice.customerShop}</span> | নিট মূল্য: <span className="font-bold text-emerald-700">{formatBDT(createdInvoice.netTotal)}</span> | বকেয়া বাকী: <span className="font-bold text-rose-600">{formatBDT(createdInvoice.dueAmount)}</span>
            </p>
            <p className="text-xs text-slate-500">
              বাকি টাকা উক্ত দোকানদারের নামে লেজারে যুক্ত হয়েছে এবং কার্টন স্টক স্বয়ংক্রিয়ভাবে ক্লাউডে হালনাগাদ হয়েছে।
            </p>

            <div className="flex flex-wrap gap-3 pt-4">
              <button
                onClick={() => {
                  onPrintRequest(createdInvoice);
                  onClose();
                }}
                className="flex items-center gap-2 px-5 py-2.5 bg-slate-800 hover:bg-slate-700 text-white font-medium rounded-xl shadow-md transition"
              >
                <Printer className="w-4 h-4 text-amber-400" />
                <span>প্রিন্ট মেমো / চালান ভাউচার</span>
              </button>
              <button
                onClick={handleResetForNew}
                className="flex items-center gap-2 px-5 py-2.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-xl shadow-md transition"
              >
                <Plus className="w-4 h-4" />
                <span>নতুন আরও চালান তৈরি করুন</span>
              </button>
              <button
                onClick={onClose}
                className="px-5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium rounded-xl transition"
              >
                বন্ধ করুন
              </button>
            </div>
          </div>
        ) : (
          /* Main Invoice Form */
          <form onSubmit={handleSubmitInvoice} className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
            {/* Error Banner */}
            {errorMessage && (
              <div className="p-3.5 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl flex items-start gap-2.5 text-xs sm:text-sm">
                <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">চালান সংরক্ষণ ব্যর্থ হয়েছে:</p>
                  <p>{errorMessage}</p>
                </div>
              </div>
            )}

            {/* Customer Selection / Custom Shop Name Box */}
            <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
                <div className="flex items-center gap-3">
                  <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5 uppercase tracking-wide">
                    <Building2 className="w-4 h-4 text-amber-600" />
                    খদ্দের / দোকানদার নির্ধারণ
                  </label>
                </div>

                {/* Toggle Registered vs Custom Mode */}
                <div className="inline-flex rounded-lg bg-slate-200 p-0.5 text-xs font-semibold">
                  <button
                    type="button"
                    onClick={() => setCustomerMode('registered')}
                    className={`px-3 py-1 rounded-md transition ${
                      customerMode === 'registered'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    তালিকাভুক্ত দোকান
                  </button>
                  <button
                    type="button"
                    onClick={() => setCustomerMode('custom')}
                    className={`px-3 py-1 rounded-md transition ${
                      customerMode === 'custom'
                        ? 'bg-amber-500 text-slate-950 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    ✏️ কাস্টম নাম লিখুন
                  </button>
                </div>
              </div>

              {customerMode === 'registered' ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                  <div>
                    <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                      দোকানদার ড্রপডাউন নির্বাচন
                    </label>
                    <select
                      value={customerId}
                      onChange={(e) => setCustomerId(e.target.value)}
                      className="w-full text-xs sm:text-sm p-2.5 border border-slate-300 rounded-lg bg-white font-medium text-slate-800"
                      required
                    >
                      <option value="">দোকানদার বাছুন...</option>
                      {customers.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.shopName} ({c.name}) - বর্তমান বাকী: {formatBDT(c.dueBalance)}
                        </option>
                      ))}
                    </select>
                  </div>

                  {selectedCustomer && (
                    <div className="text-xs bg-white p-2.5 rounded-lg border border-slate-200 text-slate-600 flex justify-between items-center">
                      <span>ঠিকানা: {selectedCustomer.address}</span>
                      <span className="font-bold text-rose-600">
                        পূর্বের বাকী: {formatBDT(selectedCustomer.dueBalance)}
                      </span>
                    </div>
                  )}
                </div>
              ) : (
                /* Custom Customer Input Fields */
                <div className="space-y-2 bg-white p-3.5 rounded-xl border border-amber-300 shadow-xs">
                  <div className="text-xs font-bold text-amber-900 mb-1 flex items-center justify-between">
                    <span>কাস্টম দোকানদারের নাম (চালান ও বাকী টাকা এই নামে সংরক্ষিত হবে):</span>
                    <span className="text-[11px] text-amber-700 bg-amber-100 px-2 py-0.5 rounded">
                      স্বয়ংক্রিয় লেজারে বাকী যুক্ত হবে
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                    <div>
                      <label className="font-semibold text-slate-700 block mb-1">
                        দোকানের নাম <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="text"
                        value={customShopName}
                        onChange={(e) => setCustomShopName(e.target.value)}
                        placeholder="যেমন: মায়ের দোয়া স্টোর / ভাই ভাই ট্রেডার্স"
                        className="w-full p-2 border border-slate-300 rounded-lg font-bold text-slate-900"
                        required
                      />
                    </div>
                    <div>
                      <label className="font-semibold text-slate-700 block mb-1">
                        দোকানদার / প্রোপাইটার নাম (ঐচ্ছিক)
                      </label>
                      <input
                        type="text"
                        value={customCustomerName}
                        onChange={(e) => setCustomCustomerName(e.target.value)}
                        placeholder="যেমন: মোঃ রফিকুল ইসলাম"
                        className="w-full p-2 border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="font-semibold text-slate-700 block mb-1">
                        মোবাইল নম্বর (ঐচ্ছিক)
                      </label>
                      <input
                        type="text"
                        value={customPhone}
                        onChange={(e) => setCustomPhone(e.target.value)}
                        placeholder="যেমন: ০১৭১১২২৩৩৪৪"
                        className="w-full p-2 border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="font-semibold text-slate-700 block mb-1">
                        বাজার / এলাকা ঠিকানা (ঐচ্ছিক)
                      </label>
                      <input
                        type="text"
                        value={customAddress}
                        onChange={(e) => setCustomAddress(e.target.value)}
                        placeholder="যেমন: মিরপুর ১০ বাজার, ঢাকা"
                        className="w-full p-2 border border-slate-300 rounded-lg"
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Sales Beverage Lines */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wide flex items-center gap-1.5">
                  <ShoppingBag className="w-4 h-4 text-amber-500" />
                  নতুন বিক্রয় আইটেম সমূহ (Carton Lines)
                </h3>
                <span className="text-xs text-slate-500">
                  মোট বিক্রয় কার্টন: <strong className="text-slate-800">{toBengaliNumber(totalCartons)}</strong>
                </span>
              </div>

              <div className="space-y-2.5">
                {lines.map((line, idx) => {
                  const prod = products.find((p) => p.id === line.productId);
                  const gross = (line.cartonQty || 0) * (line.unitPrice || 0);
                  let discount = 0;
                  if (line.discountType === 'percentage') {
                    discount = (gross * (line.discountValue || 0)) / 100;
                  } else {
                    discount = Math.min(gross, line.discountValue || 0);
                  }
                  const net = Math.max(0, gross - discount);

                  return (
                    <div
                      key={idx}
                      className="p-3 bg-slate-50 border border-slate-200 rounded-xl grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end text-xs"
                    >
                      {/* Product select (4 cols) */}
                      <div className="md:col-span-4 space-y-1">
                        <label className="text-[11px] font-semibold text-slate-600 flex justify-between">
                          <span>পণ্য #{toBengaliNumber(idx + 1)}</span>
                          {prod && (
                            <span className={prod.stockCartons < line.cartonQty ? 'text-rose-600 font-bold' : 'text-emerald-700'}>
                              স্টক: {toBengaliNumber(prod.stockCartons)} কার্টন
                            </span>
                          )}
                        </label>
                        <select
                          value={line.productId}
                          onChange={(e) => handleProductSelect(idx, e.target.value)}
                          className="w-full p-2 border border-slate-300 rounded-lg bg-white font-medium"
                          required
                        >
                          <option value="">ড্রিংক ব্র্যান্ড নির্বাচন করুন...</option>
                          {products.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name} ({p.sizeVariant}) - {p.stockCartons <= 0 ? 'স্টক নেই (০ কা.)' : `স্টক: ${p.stockCartons} কা.`} | ৳{p.salePrice}
                            </option>
                          ))}
                        </select>
                      </div>

                      {/* Carton Quantity (2 cols) */}
                      <div className="md:col-span-2 space-y-1">
                        <label className="text-[11px] font-semibold text-slate-600">
                          কার্টন সংখ্যা
                        </label>
                        <input
                          type="number"
                          min="1"
                          value={line.cartonQty}
                          onChange={(e) =>
                            handleLineChange(idx, 'cartonQty', Math.max(1, parseInt(e.target.value) || 1))
                          }
                          className="w-full p-2 border border-slate-300 rounded-lg bg-white text-center font-bold"
                          required
                        />
                      </div>

                      {/* Unit Price per carton (2 cols) */}
                      <div className="md:col-span-2 space-y-1">
                        <label className="text-[11px] font-semibold text-slate-600">
                          প্রতি কার্টন দর (৳)
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={line.unitPrice}
                          onChange={(e) =>
                            handleLineChange(idx, 'unitPrice', Math.max(0, parseFloat(e.target.value) || 0))
                          }
                          className="w-full p-2 border border-slate-300 rounded-lg bg-white text-right font-medium"
                          required
                        />
                      </div>

                      {/* Line Discount Type & Value (2 cols) */}
                      <div className="md:col-span-2 space-y-1">
                        <div className="flex items-center justify-between">
                          <label className="text-[11px] font-semibold text-slate-600">
                            ছাড় (Discount)
                          </label>
                          <div className="inline-flex rounded-sm bg-slate-200 p-0.5">
                            <button
                              type="button"
                              onClick={() => handleLineChange(idx, 'discountType', 'percentage')}
                              className={`px-1 text-[10px] rounded ${
                                line.discountType === 'percentage'
                                  ? 'bg-amber-500 font-bold text-slate-900'
                                  : 'text-slate-600'
                              }`}
                            >
                              %
                            </button>
                            <button
                              type="button"
                              onClick={() => handleLineChange(idx, 'discountType', 'fixed')}
                              className={`px-1 text-[10px] rounded ${
                                line.discountType === 'fixed'
                                  ? 'bg-amber-500 font-bold text-slate-900'
                                  : 'text-slate-600'
                              }`}
                            >
                              ৳
                            </button>
                          </div>
                        </div>
                        <input
                          type="number"
                          min="0"
                          max={line.discountType === 'percentage' ? 100 : gross}
                          step={line.discountType === 'percentage' ? 0.5 : 1}
                          value={line.discountValue}
                          onChange={(e) =>
                            handleLineChange(idx, 'discountValue', parseFloat(e.target.value) || 0)
                          }
                          placeholder={line.discountType === 'percentage' ? '১০%' : '৳'}
                          className="w-full p-2 border border-slate-300 rounded-lg bg-white text-right"
                        />
                      </div>

                      {/* Line Net + Delete (2 cols) */}
                      <div className="md:col-span-2 flex items-center justify-between gap-1 bg-white p-1.5 rounded-lg border border-slate-200">
                        <div className="text-right flex-1">
                          <div className="text-[10px] text-slate-400 line-through">
                            {discount > 0 ? formatBDT(gross) : ''}
                          </div>
                          <div className="font-bold text-slate-900 text-xs sm:text-sm">
                            {formatBDT(net)}
                          </div>
                        </div>
                        {lines.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeLine(idx)}
                            className="p-1 text-slate-400 hover:text-rose-600"
                            title="আইটেম মুছুন"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={addLine}
                className="flex items-center gap-1.5 text-xs font-semibold text-amber-700 bg-amber-50 hover:bg-amber-100 border border-amber-200 px-3 py-2 rounded-xl transition"
              >
                <Plus className="w-4 h-4" />
                <span>+ আরও সফট ড্রিংক আইটেম যোগ করুন</span>
              </button>
            </div>

            {/* INLINE RETURNS SECTION (USER REQUEST: চালানেই ফেরতের অপশন) */}
            <div className="p-4 bg-amber-50/60 border border-amber-300 rounded-2xl space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-xs font-bold text-amber-950 uppercase tracking-wide flex items-center gap-1.5">
                    <RotateCcw className="w-4 h-4 text-amber-600" />
                    চালানের সাথে তাৎক্ষণিক পণ্য ফেরত সমন্বয় (Exchange / Return)
                  </h3>
                  <p className="text-[11px] text-amber-800">
                    দোকানদার থেকে ফেরত নেওয়া কার্টন/পিস সরাসরি চালান থেকে বিয়োগ হবে এবং স্টক সমন্বয় হবে
                  </p>
                </div>

                <button
                  type="button"
                  onClick={addInlineReturn}
                  className="flex items-center gap-1 px-3 py-1.5 bg-amber-600 hover:bg-amber-500 text-white font-bold rounded-xl text-xs shadow-xs transition"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>+ ফেরত আইটেম যোগ</span>
                </button>
              </div>

              {inlineReturns.length > 0 ? (
                <div className="space-y-2 pt-1">
                  {inlineReturns.map((ret, rIdx) => {
                    const prod = products.find((p) => p.id === ret.productId);
                    const bottlesPerCarton = prod?.bottlesPerCarton || 24;
                    const cartonCredit = (ret.cartonQty || 0) * (ret.unitPrice || 0);
                    const pieceCredit = (ret.loosePieces || 0) * ((ret.unitPrice || 0) / bottlesPerCarton);
                    const totalLineCredit = Math.round((cartonCredit + pieceCredit) * 100) / 100;

                    return (
                      <div
                        key={rIdx}
                        className="p-3 bg-white border border-amber-200 rounded-xl grid grid-cols-1 md:grid-cols-12 gap-2 items-center text-xs"
                      >
                        {/* Return Product Select (4 cols) */}
                        <div className="md:col-span-4">
                          <label className="text-[10px] font-semibold text-slate-500 block mb-0.5">
                            ফেরত সফট ড্রিংক
                          </label>
                          <select
                            value={ret.productId}
                            onChange={(e) => handleReturnProductSelect(rIdx, e.target.value)}
                            className="w-full p-1.5 border border-slate-300 rounded-lg bg-white text-xs font-medium"
                            required
                          >
                            {products.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name} ({p.sizeVariant}) - দর: ৳{p.salePrice}
                              </option>
                            ))}
                          </select>
                        </div>

                        {/* Return Cartons (2 cols) */}
                        <div className="md:col-span-2">
                          <label className="text-[10px] font-semibold text-slate-500 block mb-0.5">
                            কার্টন
                          </label>
                          <input
                            type="number"
                            min="0"
                            value={ret.cartonQty}
                            onChange={(e) =>
                              handleReturnLineChange(rIdx, 'cartonQty', parseInt(e.target.value) || 0)
                            }
                            className="w-full p-1.5 border border-slate-300 rounded-lg text-center font-bold"
                          />
                        </div>

                        {/* Loose Pieces (2 cols) */}
                        <div className="md:col-span-2">
                          <label className="text-[10px] font-semibold text-slate-500 block mb-0.5">
                            ছুটা পিস (বোতল)
                          </label>
                          <input
                            type="number"
                            min="0"
                            max={bottlesPerCarton - 1}
                            value={ret.loosePieces}
                            onChange={(e) =>
                              handleReturnLineChange(rIdx, 'loosePieces', parseInt(e.target.value) || 0)
                            }
                            className="w-full p-1.5 border border-slate-300 rounded-lg text-center"
                          />
                        </div>

                        {/* Condition (2 cols) */}
                        <div className="md:col-span-2">
                          <label className="text-[10px] font-semibold text-slate-500 block mb-0.5">
                            অবস্থা
                          </label>
                          <select
                            value={ret.condition}
                            onChange={(e) =>
                              handleReturnLineChange(rIdx, 'condition', e.target.value as any)
                            }
                            className="w-full p-1.5 border border-slate-300 rounded-lg bg-white text-[11px]"
                          >
                            <option value="good">ভালো (স্টকে যোগ)</option>
                            <option value="damaged">নষ্ট (ড্যামেজ ক্ষতি)</option>
                          </select>
                        </div>

                        {/* Credit Value & Remove (2 cols) */}
                        <div className="md:col-span-2 flex items-center justify-between gap-1 text-right">
                          <div className="flex-1">
                            <span className="text-[10px] text-slate-400 block">ক্রেডিট</span>
                            <span className="font-bold text-rose-700 text-xs sm:text-sm">
                              - {formatBDT(totalLineCredit)}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => removeInlineReturn(rIdx)}
                            className="p-1 text-slate-400 hover:text-rose-600"
                            title="ফেরত লাইন বাদ দিন"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}

                  <div className="flex justify-end pt-1">
                    <span className="text-xs font-bold text-rose-700 bg-rose-50 px-3 py-1 rounded-lg border border-rose-200">
                      মোট ফেরত ক্রেডিট কর্তন: - {formatBDT(totalReturnCredit)}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="text-center py-2 text-xs text-amber-800/80">
                  চালানের সময় দোকানদার কোনো কার্টন বা বোতল ফেরত দিলে উপরে &apos;+ ফেরত আইটেম যোগ&apos; বাটনে ক্লিক করে যোগ করুন।
                </div>
              )}
            </div>

            {/* Delivery Details */}
            <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="font-semibold text-slate-700 block mb-1">
                  ডেলিভারি স্টাফ / এসআর নাম
                </label>
                <input
                  type="text"
                  value={deliveryStaffName}
                  onChange={(e) => setDeliveryStaffName(e.target.value)}
                  placeholder="যেমন: DSR Md Zahid"
                  className="w-full p-2 border border-slate-300 rounded-lg bg-white"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700 block mb-1 flex justify-between">
                  <span>প্রতি কার্টনে এসআর কমিশন (৳)</span>
                  <span className="text-amber-700 font-bold">
                    মোট কমিশন: {formatBDT(calculatedCommission)}
                  </span>
                </label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={ratePerCarton}
                  onChange={(e) => setRatePerCarton(parseFloat(e.target.value) || 0)}
                  className="w-full p-2 border border-slate-300 rounded-lg bg-white"
                />
              </div>
            </div>

            {/* Financial Summary */}
            <div className="bg-gradient-to-br from-slate-900 to-slate-800 text-white p-4 rounded-2xl shadow-md space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center border-b border-slate-700/80 pb-3">
                <div>
                  <div className="text-[10px] text-slate-400">মোট গ্রস বিক্রয়</div>
                  <div className="text-xs sm:text-sm font-semibold">{formatBDT(grossTotal)}</div>
                </div>
                <div>
                  <div className="text-[10px] text-amber-400">মোট ছাড় (Discount)</div>
                  <div className="text-xs sm:text-sm font-semibold text-amber-400">
                    - {formatBDT(totalDiscount)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-rose-300">ফেরত সমন্বয় (Return)</div>
                  <div className="text-xs sm:text-sm font-semibold text-rose-300">
                    - {formatBDT(totalReturnCredit)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-emerald-400">চূড়ান্ত নিট প্রদেয়</div>
                  <div className="text-sm sm:text-base font-extrabold text-emerald-400">
                    {formatBDT(netTotal)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-rose-300">অবশিষ্ট বাকী (Due)</div>
                  <div className="text-sm sm:text-base font-extrabold text-rose-300">
                    {formatBDT(remainingDue)}
                  </div>
                </div>
              </div>

              {/* Cash Paid input */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center pt-1">
                <div>
                  <label className="text-xs text-slate-300 block mb-1">
                    নগদ জমা / তাৎক্ষণিক আদায় (BDT ৳)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max={netTotal}
                    step="1"
                    value={paidAmount}
                    onChange={(e) => setPaidAmount(parseFloat(e.target.value) || 0)}
                    placeholder="নগদ জমা টাকা"
                    className="w-full p-2.5 rounded-lg bg-slate-950 border border-slate-700 text-white font-bold text-sm focus:ring-2 focus:ring-amber-400"
                  />
                  <div className="flex gap-2 mt-1.5">
                    <button
                      type="button"
                      onClick={() => setPaidAmount(netTotal)}
                      className="text-[10px] bg-slate-700 hover:bg-slate-600 px-2 py-0.5 rounded text-slate-200"
                    >
                      সম্পূর্ণ নগদ পরিশোধ
                    </button>
                    <button
                      type="button"
                      onClick={() => setPaidAmount(0)}
                      className="text-[10px] bg-slate-700 hover:bg-slate-600 px-2 py-0.5 rounded text-slate-200"
                    >
                      সম্পূর্ণ বাকী
                    </button>
                  </div>
                </div>

                <div>
                  <label className="text-xs text-slate-300 block mb-1">নোট / মন্তব্য (ঐচ্ছিক)</label>
                  <input
                    type="text"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="যেমন: বিশেষ ছাড় ও ফেরত সমন্বয় করা হলো"
                    className="w-full p-2.5 rounded-lg bg-slate-950 border border-slate-700 text-white text-xs"
                  />
                </div>
              </div>

              {remainingDue > 0 && (
                <div className="text-[11px] text-rose-200 bg-rose-950/60 p-2 rounded-lg border border-rose-800/80">
                  📌 অবশিষ্ট বকেয়া বাকী <strong>{formatBDT(remainingDue)}</strong> সরাসরি{' '}
                  <strong>
                    {customerMode === 'custom' ? customShopName || 'কাস্টম দোকানদার' : selectedCustomer?.shopName || 'দোকানদার'}
                  </strong>{' '}
                  এর নামের বাকী খাতায় যুক্ত হবে।
                </div>
              )}
            </div>

            {/* Bottom Actions */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200">
              <div className="text-xs text-slate-500">
                ⚠️ সেভ বাটনে ক্লিক করলে ডাটাবেজে কার্টন স্টক সাথে সাথে বিয়োগ হবে এবং খদ্দেরের বাকী লেজার হালনাগাদ হবে।
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={isSubmitting}
                  className="px-4 py-2 border border-slate-300 text-slate-700 rounded-xl hover:bg-slate-100 text-xs sm:text-sm font-medium transition"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting || lines.length === 0}
                  className="flex items-center gap-2 px-6 py-2.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-xl shadow-lg transition disabled:opacity-50 text-xs sm:text-sm"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>ক্লাউড ডাটাবেজে সংরক্ষিত হচ্ছে...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      <span>চালান সংরক্ষণ করুন (Save Invoice)</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>

      {/* Out-of-Stock Popup Alert */}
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
