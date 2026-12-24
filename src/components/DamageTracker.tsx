import React, { useState, useEffect } from 'react';
import {
  AlertTriangle,
  Plus,
  Building2,
  CheckCircle2,
  AlertCircle,
  X,
  Trash2,
} from 'lucide-react';
import { DamageRecord, Product, Invoice } from '../types';
import { addDamageRecord, deleteDamageRecord } from '../services/reportService';
import {
  formatBDT,
  formatBengaliDate,
  toBengaliNumber,
  getLocalISODate,
  formatAppError,
} from '../utils/bengaliUtils';
import { useAuth } from '../context/AuthContext';

interface DamageTrackerProps {
  damages: DamageRecord[];
  products: Product[];
  invoices?: Invoice[];
  onRefresh: () => void;
}

export const DamageTracker: React.FC<DamageTrackerProps> = ({
  damages,
  products,
  invoices = [],
  onRefresh,
}) => {
  const { userProfile, canEditBusiness, canDeleteData } = useAuth();

  const [showAddModal, setShowAddModal] = useState(false);
  const [feedbackBanner, setFeedbackBanner] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Form State
  const [shopName, setShopName] = useState('');
  const [productId, setProductId] = useState('');
  const [invoiceId, setInvoiceId] = useState('');
  const [piecesCount, setPiecesCount] = useState<number>(1);
  const [cartonQty, setCartonQty] = useState<number>(0);
  const [unitPieceCost, setUnitPieceCost] = useState<number>(0);
  const [totalLossCost, setTotalLossCost] = useState<number>(0);
  const [isManualTotal, setIsManualTotal] = useState(false);
  const [reason, setReason] = useState('দোকান থেকে ড্যামেজ বোতল ফেরত');
  const [source, setSource] = useState<'customer_return' | 'warehouse' | 'transit'>('customer_return');
  const [damageDate, setDamageDate] = useState<string>(getLocalISODate());
  const [isSubmitting, setIsSubmitting] = useState(false);

  const selectedProduct = products.find((p) => p.id === productId);

  // Whenever product changes, auto-calculate piece cost
  useEffect(() => {
    if (selectedProduct) {
      const bottles = selectedProduct.bottlesPerCarton || 24;
      const pieceCost = Math.round((selectedProduct.costPrice / bottles) * 100) / 100;
      setUnitPieceCost(pieceCost);

      if (!isManualTotal) {
        const totalPieces = (cartonQty || 0) * bottles + (piecesCount || 0);
        setTotalLossCost(Math.round(totalPieces * pieceCost * 100) / 100);
      }
    }
  }, [selectedProduct, cartonQty, piecesCount, isManualTotal]);

  // Recalculate total when piece price changes
  const handlePieceCostChange = (val: number) => {
    setUnitPieceCost(val);
    if (selectedProduct && !isManualTotal) {
      const bottles = selectedProduct.bottlesPerCarton || 24;
      const totalPieces = (cartonQty || 0) * bottles + (piecesCount || 0);
      setTotalLossCost(Math.round(totalPieces * val * 100) / 100);
    }
  };

  const handleTotalLossChange = (val: number) => {
    setTotalLossCost(val);
    setIsManualTotal(true);
  };

  const resetForm = () => {
    setShopName('');
    setProductId(products[0]?.id || '');
    setInvoiceId(invoices[0]?.id || '');
    setPiecesCount(1);
    setCartonQty(0);
    setIsManualTotal(false);
    setReason('দোকান থেকে ড্যামেজ বোতল ফেরত');
    setSource('customer_return');
    setDamageDate(getLocalISODate());
    setModalError(null);
  };

  const openModal = () => {
    resetForm();
    if (products.length > 0) {
      const p = products[0];
      setProductId(p.id);
      const bottles = p.bottlesPerCarton || 24;
      const pieceCost = Math.round((p.costPrice / bottles) * 100) / 100;
      setUnitPieceCost(pieceCost);
      setTotalLossCost(pieceCost);
    }
    setShowAddModal(true);
  };

  const handleSaveDamage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProduct) {
      setModalError('অনুগ্রহ করে সফট ড্রিংক নির্বাচন করুন');
      return;
    }

    const bottles = selectedProduct.bottlesPerCarton || 24;
    const totalPieces = (cartonQty || 0) * bottles + (piecesCount || 0);

    if (totalPieces <= 0 && totalLossCost <= 0) {
      setModalError('সঠিক পিস সংখ্যা অথবা ড্যামেজ টাকার পরিমাণ দিন');
      return;
    }

    const selectedInv = invoices.find((inv) => inv.id === invoiceId);

    setModalError(null);
    setIsSubmitting(true);
    try {
      await addDamageRecord({
        productId: selectedProduct.id,
        productName: selectedProduct.name,
        shopName: shopName.trim() || 'সাধারণ দোকান',
        cartonQty: Number(cartonQty) || 0,
        piecesCount: totalPieces,
        unitPieceCost: Number(unitPieceCost) || 0,
        unitCost: selectedProduct.costPrice,
        lossCost: Number(totalLossCost) || 0,
        reason,
        damageDate,
        source,
        invoiceId: invoiceId || '',
        invoiceNumber: selectedInv?.invoiceNumber || '',
        recordedBy: userProfile?.displayName || 'ম্যানেজার',
      });
      setShowAddModal(false);
      resetForm();
      onRefresh();
      setFeedbackBanner({ type: 'success', message: 'ড্যামেজ রেকর্ড সফলভাবে সংরক্ষিত হয়েছে।' });
    } catch (err: any) {
      setModalError(formatAppError(err, 'ড্যামেজ সংরক্ষণে ত্রুটি হয়েছে'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDeleteId) return;
    try {
      await deleteDamageRecord(confirmDeleteId);
      setConfirmDeleteId(null);
      onRefresh();
      setFeedbackBanner({ type: 'success', message: 'ড্যামেজ রেকর্ড সফলভাবে মুছে ফেলা হয়েছে।' });
    } catch (err: any) {
      setConfirmDeleteId(null);
      setFeedbackBanner({ type: 'error', message: formatAppError(err, 'ড্যামেজ রেকর্ড মুছতে ত্রুটি হয়েছে') });
    }
  };

  const totalLoss = damages.reduce((sum, d) => sum + d.lossCost, 0);
  const totalPiecesCount = damages.reduce((sum, d) => sum + (d.piecesCount || d.cartonQty * 24), 0);

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="bg-white p-4 sm:p-5 rounded-2xl shadow-sm border border-slate-200 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg sm:text-xl font-bold text-slate-900 flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-amber-500" />
            ড্যামেজ ও নষ্ট বোতল/পিস রেকর্ড (Damage & Broken Bottle Tracker)
          </h2>
          <p className="text-xs text-slate-500">
            সর্বমোট ড্যামেজ ক্ষতি: <strong className="text-rose-600">{formatBDT(totalLoss)}</strong> | মোট ড্যামেজ বোতল/পিস: <strong className="text-slate-800">{toBengaliNumber(totalPiecesCount)} পিস</strong> (দোকানের ক্লেইম ও পিস হিসেবে সংরক্ষিত)
          </p>
        </div>

        {canEditBusiness && (
          <button
            onClick={openModal}
            className="flex items-center gap-2 px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-amber-400 hover:text-amber-300 font-bold rounded-xl text-xs sm:text-sm shadow-md transition"
          >
            <Plus className="w-4 h-4 text-amber-400" />
            <span>+ নতুন ড্যামেজ এন্ট্রি</span>
          </button>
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

      {/* Damages Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        {damages.length === 0 ? (
          <div className="p-10 text-center text-slate-400 text-xs">
            এখনও কোনো ড্যামেজ বা নষ্ট কার্টন/পিস এন্ট্রি করা হয়নি
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-700 font-semibold border-b border-slate-200">
                <tr>
                  <th className="p-3">তারিখ</th>
                  <th className="p-3">দোকানদারের নাম</th>
                  <th className="p-3">সফট ড্রিংক পণ্য</th>
                  <th className="p-3">সংযুক্ত ডেলিভারি চালান</th>
                  <th className="p-3 text-center">নষ্ট পিস / কার্টন</th>
                  <th className="p-3 text-right">এক পিসের দাম</th>
                  <th className="p-3 text-right">দোকান থেকে আনা ড্যামেজ (BDT)</th>
                  <th className="p-3">কারণ / বিবরণ</th>
                  {canDeleteData && <th className="p-3 text-center">অ্যাকশন</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {damages.map((dmg) => (
                  <tr key={dmg.id} className="hover:bg-slate-50/80">
                    <td className="p-3 text-slate-800 font-medium">
                      {formatBengaliDate(dmg.damageDate)}
                    </td>
                    <td className="p-3 font-semibold text-slate-900">
                      {dmg.shopName ? (
                        <span className="flex items-center gap-1">
                          <Building2 className="w-3.5 h-3.5 text-slate-400" />
                          {dmg.shopName}
                        </span>
                      ) : (
                        <span className="text-slate-400">গুদাম / কাস্টমার</span>
                      )}
                    </td>
                    <td className="p-3 font-medium text-slate-800">
                      {dmg.productName}
                    </td>
                    <td className="p-3">
                      {dmg.invoiceNumber ? (
                        <span className="font-mono bg-amber-50 text-amber-900 px-2 py-0.5 rounded border border-amber-200 text-[11px]">
                          {dmg.invoiceNumber}
                        </span>
                      ) : (
                        <span className="text-slate-400">সাধারণ ড্যামেজ</span>
                      )}
                    </td>
                    <td className="p-3 text-center font-bold text-amber-900">
                      {dmg.piecesCount ? (
                        <span>{toBengaliNumber(dmg.piecesCount)} পিস</span>
                      ) : (
                        <span>{toBengaliNumber(dmg.cartonQty)} কার্টন</span>
                      )}
                    </td>
                    <td className="p-3 text-right text-slate-600">
                      {dmg.unitPieceCost ? formatBDT(dmg.unitPieceCost) : '-'} / পিস
                    </td>
                    <td className="p-3 text-right font-extrabold text-rose-600 text-sm">
                      {formatBDT(dmg.lossCost)}
                    </td>
                    <td className="p-3 text-slate-600 text-[11px]">
                      {dmg.reason}
                    </td>
                    {canDeleteData && (
                      <td className="p-3 text-center">
                        <button
                          onClick={() => setConfirmDeleteId(dmg.id)}
                          className="p-1 text-slate-400 hover:text-rose-600 transition cursor-pointer"
                          title="ড্যামেজ রেকর্ড মুছুন"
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

      {/* Add Damage Record Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl shadow-2xl max-w-lg w-full p-6 space-y-4 border border-slate-200 my-8">
            <div className="flex items-center justify-between pb-2 border-b">
              <div className="flex items-center gap-2">
                <div className="w-9 h-9 rounded-xl bg-amber-100 flex items-center justify-center text-amber-600">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    দোকান থেকে আনা নষ্ট / ড্যামেজ এন্ট্রি
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    পিস ও বোতল হিসেবে দাম ও ক্ষতি হিসাব (ডেলিভারি চালানের সাথে যুক্ত হবে)
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowAddModal(false)}
                className="text-slate-400 hover:text-slate-600 p-1"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveDamage} className="space-y-3.5 text-xs">
              {modalError && (
                <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl flex items-center gap-2 font-semibold">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{modalError}</span>
                </div>
              )}
              {/* Shop Name */}
              <div>
                <label className="font-bold text-slate-800 block mb-1">
                  যে দোকান থেকে ড্যামেজ আনা হলো *
                </label>
                <input
                  type="text"
                  value={shopName}
                  onChange={(e) => setShopName(e.target.value)}
                  placeholder="যেমন: সততা স্টোর / ভাই ভাই ট্রেডার্স"
                  className="w-full p-2 border border-slate-300 rounded-lg text-slate-900 font-medium"
                  required
                />
              </div>

              {/* Product Select */}
              <div>
                <label className="font-bold text-slate-800 block mb-1">
                  সফট ড্রিংক নির্বাচন করুন *
                </label>
                <select
                  value={productId}
                  onChange={(e) => setProductId(e.target.value)}
                  className="w-full p-2 border border-slate-300 rounded-lg bg-white font-medium"
                  required
                >
                  <option value="">পণ্য নির্বাচন করুন...</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.sizeVariant}) - কার্টনে {p.bottlesPerCarton} বোতল | কার্টন ক্রয়: ৳{p.costPrice}
                    </option>
                  ))}
                </select>
              </div>

              {/* Link to Delivery Invoice */}
              <div>
                <label className="font-bold text-slate-800 block mb-1">
                  সংযুক্ত ডেলিভারি চালান নির্বাচন করুন (ঐচ্ছিক):
                </label>
                <select
                  value={invoiceId}
                  onChange={(e) => setInvoiceId(e.target.value)}
                  className="w-full p-2 border border-slate-300 rounded-xl bg-white text-xs font-medium text-slate-800"
                >
                  <option value="">চালান নির্বাচন না করলেও তারিখ অনুযায়ী শো করবে</option>
                  {invoices.map((inv) => (
                    <option key={inv.id} value={inv.id}>
                      {inv.invoiceNumber} - {inv.vanName || inv.customerShop} ({inv.deliveryDate || inv.createdAt.slice(0, 10)})
                    </option>
                  ))}
                </select>
                <span className="text-[10px] text-slate-500 pl-1">
                  * এখানে এন্ট্রি দিলে তা ডেলিভারি চালানের সামারিতে &quot;ড্যামেজ (-)&quot; কলামে বিয়োগ হিসেবে শো করবে।
                </span>
              </div>

              {/* Damage Quantities: Pieces and Cartons */}
              <div className="grid grid-cols-2 gap-3 bg-slate-50 p-3 rounded-xl border border-slate-200">
                <div>
                  <label className="font-bold text-slate-800 block mb-1">
                    কত পিস / বোতল ড্যামেজ? <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={piecesCount}
                    onChange={(e) => {
                      setPiecesCount(parseInt(e.target.value) || 0);
                      setIsManualTotal(false);
                    }}
                    className="w-full p-2 border border-slate-300 rounded-lg text-center font-black text-amber-900 bg-white"
                  />
                  <p className="text-[10px] text-slate-400 mt-0.5">ছুটা বোতল সংখ্যা</p>
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">
                    কার্টন সংখ্যা (যদি আস্ত কার্টন থাকে)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={cartonQty}
                    onChange={(e) => {
                      setCartonQty(parseInt(e.target.value) || 0);
                      setIsManualTotal(false);
                    }}
                    className="w-full p-2 border border-slate-300 rounded-lg text-center bg-white"
                  />
                  <p className="text-[10px] text-slate-400 mt-0.5">আস্ত কার্টন নষ্ট হলে</p>
                </div>
              </div>

              {/* Price per Piece & Total Damage Amount */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="bg-amber-50/70 p-3 rounded-xl border border-amber-200">
                  <label className="font-bold text-amber-950 block mb-1 flex items-center justify-between">
                    <span>এক পিসের দাম (৳):</span>
                    <span className="text-[10px] text-amber-700 font-normal">হিসাবকৃত</span>
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={unitPieceCost}
                    onChange={(e) => handlePieceCostChange(parseFloat(e.target.value) || 0)}
                    className="w-full p-1.5 border border-amber-300 rounded-lg text-center font-bold text-amber-950 bg-white"
                  />
                  <p className="text-[10px] text-amber-800/80 mt-1">
                    ১ কার্টন = {selectedProduct?.bottlesPerCarton || 24} পিস
                  </p>
                </div>

                <div className="bg-rose-50/70 p-3 rounded-xl border border-rose-200">
                  <label className="font-bold text-rose-950 block mb-1 flex items-center justify-between">
                    <span>দোকান থেকে আনা মোট ক্ষতি (৳):</span>
                    <span className="text-[10px] text-rose-600 font-normal">কাস্টমাইজ সম্ভব</span>
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={totalLossCost}
                    onChange={(e) => handleTotalLossChange(parseFloat(e.target.value) || 0)}
                    className="w-full p-1.5 border border-rose-300 rounded-lg text-center font-extrabold text-base text-rose-700 bg-white"
                    required
                  />
                  <p className="text-[10px] text-rose-700/80 mt-1">
                    দোকানদারকে দেওয়া ক্ষতিপূরণ
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">তারিখ</label>
                  <input
                    type="date"
                    value={damageDate}
                    onChange={(e) => setDamageDate(e.target.value)}
                    className="w-full p-2 border border-slate-300 rounded-lg bg-white"
                    required
                  />
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">ড্যামেজের উৎস</label>
                  <select
                    value={source}
                    onChange={(e) => setSource(e.target.value as any)}
                    className="w-full p-2 border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="customer_return">দোকান থেকে ফেরত (Market Return)</option>
                    <option value="transit">গাড়িতে বা পথে ভেঙেছে (Transit)</option>
                    <option value="warehouse">গুদামে নষ্ট বা মেয়াদোত্তীর্ণ</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">কারণ ও বিবরণ</label>
                <input
                  type="text"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="যেমন: ভাঙা বোতল / লিক হওয়া কার্টন"
                  className="w-full p-2 border border-slate-300 rounded-lg"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-2 border rounded-xl text-slate-600 hover:bg-slate-50"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-5 py-2.5 bg-rose-600 hover:bg-rose-500 text-white font-bold rounded-xl shadow-md transition"
                >
                  {isSubmitting ? 'সংরক্ষণ হচ্ছে...' : 'ড্যামেজ রেকর্ড নিশ্চিত করুন'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Delete Damage Confirmation Modal */}
      {confirmDeleteId && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl max-w-sm w-full p-5 space-y-4 border border-slate-200">
            <h3 className="text-sm font-bold text-slate-900">ড্যামেজ রেকর্ড মুছে ফেলার নিশ্চিতকরণ</h3>
            <p className="text-xs text-slate-600">
              আপনি কি নিশ্চিতভাবে এই ড্যামেজ রেকর্ডটি স্থায়ীভাবে মুছে ফেলতে চান?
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
                মুছে ফেলুন
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
