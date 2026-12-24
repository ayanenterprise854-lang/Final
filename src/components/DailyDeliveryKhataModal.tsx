import React, { useState, useEffect } from 'react';
import {
  X,
  Truck,
  Plus,
  Trash2,
  AlertCircle,
  CheckCircle2,
  Printer,
  AlertTriangle,
  Loader2,
  ChevronDown,
  ChevronUp,
  Search,
  Save,
  Lock,
  Clock,
  FileText,
  Wine,
  Wallet,
} from 'lucide-react';
import {
  Product,
  Invoice,
  DamageRecord,
  Expense,
  Payment,
  DeliverySheetDamageInput,
} from '../types';
import { createDailyDeliverySheet, updateDailyDeliverySheet } from '../services/invoiceService';
import {
  formatBDT,
  formatBengaliDate,
  toBengaliNumber,
  getLocalISODate,
  getDisplayProductCode,
  isInvoiceDraft,
  isInvoiceEditLocked,
  getInvoiceRemainingEditLabel,
  formatAppError,
} from '../utils/bengaliUtils';
import { computeDailyIncomeExpenseSummary } from '../utils/dailyLedgerUtils';
import { useAuth } from '../context/AuthContext';

interface DailyDeliveryKhataModalProps {
  isOpen: boolean;
  onClose: () => void;
  products: Product[];
  invoices?: Invoice[];
  expenses?: Expense[];
  damages?: DamageRecord[];
  payments?: Payment[];
  editingInvoice?: Invoice | null;
  onSaved: (invoice: Invoice) => void;
  onPrintRequest?: (invoice: Invoice) => void;
}

interface KhataRowDraft {
  productId: string;
  productCode: string;
  productName: string;
  sizeVariant: string;
  deliveryQty: number; // সকালের ডেলিভারি লোড (কার্টন - দশমিক গ্রহণযোগ্য)
  returnQty: number; // বিকালের ফেরত (কার্টন - দশমিক গ্রহণযোগ্য)
  saleQty: number; // বিক্রি কার্টন (deliveryQty - returnQty)
  unitPrice: number; // দর (৳)
  commissionPercent: number; // কমি (%)
  lineGross: number; // বিক্রি * দর
  lineCommission: number; // lineGross * (comm / 100)
  lineNet: number; // lineGross - lineCommission
}

export const DailyDeliveryKhataModal: React.FC<DailyDeliveryKhataModalProps> = ({
  isOpen,
  onClose,
  products,
  invoices = [],
  expenses = [],
  damages = [],
  payments = [],
  editingInvoice,
  onSaved,
  onPrintRequest,
}) => {
  const { userProfile } = useAuth();

  const [deliveryDate, setDeliveryDate] = useState<string>(getLocalISODate());
  const [vanName, setVanName] = useState<string>('ভ্যান ১ (DSR Md Zahid)');
  const [paidAmount, setPaidAmount] = useState<number>(0);
  const [rgbDepositReceived, setRgbDepositReceived] = useState<number>(0);
  const [rgbDepositRefunded, setRgbDepositRefunded] = useState<number>(0);
  const [rgbDepositNote, setRgbDepositNote] = useState<string>('');
  const [note, setNote] = useState<string>('দৈনিক মার্কেট ডেলিভারি ও খাতা চালান');

  // 1. Products Rows
  const [rows, setRows] = useState<KhataRowDraft[]>([]);

  // 2. Damages (Direct entry on the sheet)
  const [damagesList, setDamagesList] = useState<DeliverySheetDamageInput[]>([]);
  const [showDamagesSection, setShowDamagesSection] = useState(true);
  const [showDailyLedgerSection, setShowDailyLedgerSection] = useState(true);

  // 3. Search & Highlight inside Delivery Chalan
  const [productSearch, setProductSearch] = useState<string>('');
  const [highlightedProductId, setHighlightedProductId] = useState<string | null>(null);

  // Status & Feedback
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submittingMode, setSubmittingMode] = useState<'draft' | 'confirm' | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successInvoice, setSuccessInvoice] = useState<Invoice | null>(null);
  const [stockAlertPopup, setStockAlertPopup] = useState<{ title: string; message: string } | null>(null);

  const isEditingDraft = isInvoiceDraft(editingInvoice);
  const isEditingLocked = Boolean(
    editingInvoice && !isEditingDraft && isInvoiceEditLocked(editingInvoice)
  );
  const remainingEditLabel =
    editingInvoice && !isEditingDraft ? getInvoiceRemainingEditLabel(editingInvoice) : null;

  // Reset & Initialize data whenever modal opens or editingInvoice changes
  useEffect(() => {
    if (!isOpen) return;
    setSuccessInvoice(null);
    setErrorMessage(null);
    setProductSearch('');
    setHighlightedProductId(null);

    if (editingInvoice && editingInvoice.items && editingInvoice.items.length > 0) {
      setDeliveryDate(editingInvoice.deliveryDate || getLocalISODate(new Date(editingInvoice.createdAt)));
      setVanName(editingInvoice.vanName || editingInvoice.deliveryStaffName || 'ভ্যান ১');
      setPaidAmount(editingInvoice.paidAmount || 0);
      setRgbDepositReceived(editingInvoice.rgbDepositReceived || 0);
      setRgbDepositRefunded(editingInvoice.rgbDepositRefunded || 0);
      setRgbDepositNote(editingInvoice.rgbDepositNote || '');
      setNote(editingInvoice.note || '');

      if (isInvoiceDraft(editingInvoice)) {
        setDamagesList(
          (editingInvoice.draftDamages || []).map((d) => ({ ...d }))
        );
      } else {
        setDamagesList([]);
      }

      const loadedRows: KhataRowDraft[] = editingInvoice.items.map((it) => {
        const matchedProd = products.find((p) => p.id === it.productId);
        const pIdx = products.findIndex((p) => p.id === it.productId);
        const delQty = it.deliveryQty !== undefined ? it.deliveryQty : it.cartonQty;
        const retQty = it.returnQty !== undefined ? it.returnQty : (it.returnedQty || 0);
        const saleQty = Math.max(0, Math.round((delQty - retQty) * 100) / 100);
        const price = it.unitPrice || 0;
        const commRate = it.discountValue || 0;
        const lineGross = Math.round(saleQty * price * 100) / 100;
        const lineCommission = Math.round(lineGross * (commRate / 100) * 100) / 100;
        const lineNet = Math.round((lineGross - lineCommission) * 100) / 100;

        return {
          productId: it.productId,
          productCode: it.productCode || getDisplayProductCode(matchedProd, pIdx >= 0 ? pIdx : undefined),
          productName: it.productName,
          sizeVariant: it.sizeVariant || '',
          deliveryQty: delQty,
          returnQty: retQty,
          saleQty,
          unitPrice: price,
          commissionPercent: commRate,
          lineGross,
          lineCommission,
          lineNet,
        };
      });
      setRows(loadedRows);
    } else {
      setDamagesList([]);
      setDeliveryDate(getLocalISODate());
      setVanName('ভ্যান ১ (DSR Md Zahid)');
      setPaidAmount(0);
      setRgbDepositReceived(0);
      setRgbDepositRefunded(0);
      setRgbDepositNote('');
      setNote('দৈনিক মার্কেট ডেলিভারি ও খাতা চালান');

      const defaultRows: KhataRowDraft[] =
        products.length > 0
          ? products.map((p, idx) => {
              const price = p.salePrice || 540;
              const comm = 8;
              return {
                productId: p.id,
                productCode: getDisplayProductCode(p, idx),
                productName: p.name,
                sizeVariant: p.sizeVariant || '',
                deliveryQty: 0,
                returnQty: 0,
                saleQty: 0,
                unitPrice: price,
                commissionPercent: comm,
                lineGross: 0,
                lineCommission: 0,
                lineNet: 0,
              };
            })
          : [];
      setRows(defaultRows);
    }
  }, [isOpen, editingInvoice, products]);

  if (!isOpen) return null;

  const getEffectiveAvailableStock = (productId: string): number => {
    const prod = products.find((p) => p.id === productId);
    const currentStock = Number(prod?.stockCartons) || 0;
    if (!editingInvoice?.items || isEditingDraft) return currentStock;
    const prevSold = editingInvoice.items
      .filter((it) => it.productId === productId)
      .reduce((sum, it) => {
        const del = it.deliveryQty !== undefined ? it.deliveryQty : it.cartonQty;
        const ret = it.returnQty !== undefined ? it.returnQty : (it.returnedQty || 0);
        return sum + Math.max(0, del - ret);
      }, 0);
    return Math.round((currentStock + prevSold) * 100) / 100;
  };

  // Products Row Updates (Decimals fully supported)
  const updateRow = (index: number, updates: Partial<KhataRowDraft>) => {
    const targetRow = rows[index];
    if (targetRow && updates.deliveryQty !== undefined && (parseFloat(String(updates.deliveryQty)) || 0) > 0) {
      const targetProdId = updates.productId || targetRow.productId;
      const prod = products.find((p) => p.id === targetProdId);
      const avail = getEffectiveAvailableStock(targetProdId);
      if (prod && avail <= 0) {
        setStockAlertPopup({
          title: 'পণ্যটি স্টকে নেই!',
          message: `"${prod.name}" (${prod.sizeVariant}) পণ্যটি বর্তমানে গুদামে স্টকে নেই (০ কার্টন)। স্টকে না থাকায় এই পণ্য দিয়ে চালান তৈরি করা যাবে না।`,
        });
        return;
      }
    }

    setRows((prev) => {
      const next = [...prev];
      const cur = { ...next[index], ...updates };

      const del = Math.max(0, parseFloat(String(cur.deliveryQty)) || 0);
      const ret = Math.max(0, parseFloat(String(cur.returnQty)) || 0);
      const sale = Math.max(0, Math.round((del - ret) * 100) / 100);
      const rate = parseFloat(String(cur.unitPrice)) || 0;
      const commRate = parseFloat(String(cur.commissionPercent)) || 0;

      const gross = Math.round(sale * rate * 100) / 100;
      const comm = Math.round(gross * (commRate / 100) * 100) / 100;
      const net = Math.round((gross - comm) * 100) / 100;

      next[index] = {
        ...cur,
        deliveryQty: del,
        returnQty: ret,
        saleQty: sale,
        unitPrice: rate,
        commissionPercent: commRate,
        lineGross: gross,
        lineCommission: comm,
        lineNet: net,
      };
      return next;
    });
  };

  const handleProductChange = (index: number, prodId: string) => {
    const prodIdx = products.findIndex((p) => p.id === prodId);
    const prod = prodIdx >= 0 ? products[prodIdx] : undefined;
    if (!prod) return;
    const avail = getEffectiveAvailableStock(prod.id);
    if (avail <= 0) {
      setStockAlertPopup({
        title: 'পণ্যটি স্টকে নেই!',
        message: `"${prod.name}" (${prod.sizeVariant}) পণ্যটি বর্তমানে গুদামে স্টকে নেই (০ কার্টন)। স্টকে না থাকায় এই পণ্য দিয়ে চালান তৈরি করা যাবে না।`,
      });
      return;
    }
    updateRow(index, {
      productId: prod.id,
      productCode: getDisplayProductCode(prod, prodIdx),
      productName: prod.name,
      sizeVariant: prod.sizeVariant,
      unitPrice: prod.salePrice,
    });
  };

  // Search products inside chalan by code, name, brand, or size
  const filteredSearchProducts = productSearch.trim()
    ? products
        .map((p, idx) => ({ product: p, code: getDisplayProductCode(p, idx) }))
        .filter(({ product, code }) => {
          const q = productSearch.trim().toLowerCase();
          return (
            code.toLowerCase().includes(q) ||
            (product.productCode || '').toLowerCase().includes(q) ||
            (product.name || '').toLowerCase().includes(q) ||
            (product.brand || '').toLowerCase().includes(q) ||
            (product.sizeVariant || '').toLowerCase().includes(q)
          );
        })
        .slice(0, 8)
    : [];

  const handleQuickAddOrFocusProduct = (prod: Product) => {
    const pIdx = products.findIndex((p) => p.id === prod.id);
    const code = getDisplayProductCode(prod, pIdx >= 0 ? pIdx : undefined);
    const avail = getEffectiveAvailableStock(prod.id);
    if (avail <= 0) {
      setStockAlertPopup({
        title: 'পণ্যটি স্টকে নেই!',
        message: `[${code}] "${prod.name}" (${prod.sizeVariant}) পণ্যটি বর্তমানে গুদামে স্টকে নেই (০ কার্টন)। স্টকে না থাকায় এই পণ্যটি চালানে যোগ করা যাবে না।`,
      });
      return;
    }

    const existingRowIdx = rows.findIndex((r) => r.productId === prod.id);
    if (existingRowIdx >= 0) {
      setHighlightedProductId(prod.id);
      setProductSearch('');
      setTimeout(() => {
        const el = document.getElementById(`khata-row-${existingRowIdx}`);
        el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        const inputEl = document.getElementById(`khata-del-qty-${existingRowIdx}`) as HTMLInputElement | null;
        inputEl?.focus();
      }, 60);
      setTimeout(() => setHighlightedProductId((prev) => (prev === prod.id ? null : prev)), 2500);
      return;
    }

    const newRowIdx = rows.length;
    const newRow: KhataRowDraft = {
      productId: prod.id,
      productCode: code,
      productName: prod.name,
      sizeVariant: prod.sizeVariant || '',
      deliveryQty: 0,
      returnQty: 0,
      saleQty: 0,
      unitPrice: prod.salePrice || 500,
      commissionPercent: 8,
      lineGross: 0,
      lineCommission: 0,
      lineNet: 0,
    };
    setRows((prev) => [...prev, newRow]);
    setHighlightedProductId(prod.id);
    setProductSearch('');
    setTimeout(() => {
      const el = document.getElementById(`khata-row-${newRowIdx}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      const inputEl = document.getElementById(`khata-del-qty-${newRowIdx}`) as HTMLInputElement | null;
      inputEl?.focus();
    }, 60);
    setTimeout(() => setHighlightedProductId((prev) => (prev === prod.id ? null : prev)), 2500);
  };

  const addRow = () => {
    if (products.length === 0) {
      setErrorMessage('পণ্য তালিকা খালি — প্রথমে "পণ্য ও স্টক" মেনু থেকে পণ্য যোগ করুন।');
      return;
    }
    const availableIdx = products.findIndex((p) => (Number(p.stockCartons) || 0) > 0);
    const availableProd = availableIdx >= 0 ? products[availableIdx] : undefined;
    if (!availableProd) {
      setStockAlertPopup({
        title: 'কোনো পণ্য স্টকে নেই!',
        message: 'বর্তমানে গুদামে কোনো পণ্যের স্টক নেই। প্রথমে "পণ্য ও স্টক" মেনু থেকে কোম্পানি চালান যুক্ত করে অ্যাডমিনের অনুমোদন নিন।',
      });
      return;
    }
    const newRow: KhataRowDraft = {
      productId: availableProd.id,
      productCode: getDisplayProductCode(availableProd, availableIdx),
      productName: availableProd.name,
      sizeVariant: availableProd.sizeVariant || '',
      deliveryQty: 0,
      returnQty: 0,
      saleQty: 0,
      unitPrice: availableProd.salePrice || 500,
      commissionPercent: 8,
      lineGross: 0,
      lineCommission: 0,
      lineNet: 0,
    };
    setRows((prev) => [...prev, newRow]);
  };

  const removeRow = (index: number) => {
    if (rows.length <= 1) return;
    setRows((prev) => prev.filter((_, i) => i !== index));
  };

  // --- Embedded Damages Handlers ---
  const addDamageRow = () => {
    const firstProd = products[0];
    const unitPrice = firstProd ? firstProd.salePrice / (firstProd.bottlesPerCarton || 24) : 22.5;
    setDamagesList((prev) => [
      ...prev,
      {
        productId: firstProd?.id || '',
        productName: firstProd?.name || 'ড্রিংক আইটেম',
        shopName: '',
        piecesCount: 1,
        cartonQty: 0,
        unitPieceCost: Math.round(unitPrice * 100) / 100,
        lossCost: Math.round(unitPrice * 100) / 100,
        reason: 'ভাঙা বোতল ফেরত',
      },
    ]);
  };

  const updateDamageRow = (index: number, updates: Partial<DeliverySheetDamageInput>) => {
    setDamagesList((prev) => {
      const next = [...prev];
      const cur = { ...next[index], ...updates };

      if (updates.productId) {
        const p = products.find((prod) => prod.id === updates.productId);
        if (p) {
          cur.productName = p.name;
          const uCost = Math.round((p.salePrice / (p.bottlesPerCarton || 24)) * 100) / 100;
          cur.unitPieceCost = uCost;
          cur.lossCost = Math.round(((cur.piecesCount || 0) * uCost) * 100) / 100;
        }
      } else if (updates.piecesCount !== undefined || updates.unitPieceCost !== undefined) {
        const pcs = parseFloat(String(cur.piecesCount)) || 0;
        const uCost = parseFloat(String(cur.unitPieceCost)) || 0;
        cur.lossCost = Math.round(pcs * uCost * 100) / 100;
      }

      next[index] = cur;
      return next;
    });
  };

  const removeDamageRow = (index: number) => {
    setDamagesList((prev) => prev.filter((_, i) => i !== index));
  };

  // Calculations
  const grossBill = Math.round(rows.reduce((sum, r) => sum + (r.lineGross || 0), 0) * 100) / 100;
  const totalCommission = Math.round(rows.reduce((sum, r) => sum + (r.lineCommission || 0), 0) * 100) / 100;
  const subTotal = Math.max(0, Math.round((grossBill - totalCommission) * 100) / 100);

  const existingDamageDeduction = isEditingDraft ? 0 : (editingInvoice?.damageDeduction || 0);
  const totalDamageDeduction = Math.round(
    damagesList.reduce((sum, d) => sum + (parseFloat(String(d.lossCost)) || 0), 0) * 100
  ) / 100;
  const combinedDamageDeduction = Math.round((existingDamageDeduction + totalDamageDeduction) * 100) / 100;

  const cleanDepReceived = Math.max(0, Math.round((parseFloat(String(rgbDepositReceived)) || 0) * 100) / 100);
  const cleanDepRefunded = Math.max(0, Math.round((parseFloat(String(rgbDepositRefunded)) || 0) * 100) / 100);

  const netPayable = Math.max(
    0,
    Math.round((subTotal - combinedDamageDeduction + cleanDepReceived - cleanDepRefunded) * 100) / 100
  );
  const cleanPaid = Math.round((parseFloat(String(paidAmount)) || 0) * 100) / 100;
  const balanceDue = Math.max(0, Math.round((netPayable - cleanPaid) * 100) / 100);

  // Same-day Income & Expense Summary (আয়-ব্যয় হিসাব)
  const sameDayLedger = computeDailyIncomeExpenseSummary({
    targetDate: deliveryDate,
    invoices,
    expenses,
    damages,
    payments,
    preview: {
      excludeInvoiceId: editingInvoice?.id,
      netTotal: netPayable,
      paidAmount: cleanPaid,
      rgbDepositReceived: cleanDepReceived,
      rgbDepositRefunded: cleanDepRefunded,
    },
  });

  const totalDeliveryCartons = Math.round(rows.reduce((sum, r) => sum + (r.deliveryQty || 0), 0) * 100) / 100;
  const totalReturnCartons = Math.round(rows.reduce((sum, r) => sum + (r.returnQty || 0), 0) * 100) / 100;
  const totalSaleCartons = Math.round(rows.reduce((sum, r) => sum + (r.saleQty || 0), 0) * 100) / 100;

  // Submit Handler (supports Draft vs Confirm)
  const submitSheet = async (asDraft: boolean) => {
    setErrorMessage(null);

    if (isEditingLocked) {
      setErrorMessage('চালান কনফার্ম হওয়ার ২৪ ঘণ্টা পার হয়ে গেছে। এখন এটি আর এডিট করা যাবে না।');
      return;
    }

    if (products.length === 0) {
      setErrorMessage('পণ্য তালিকা খালি — প্রথমে "পণ্য ও স্টক" মেনু থেকে পণ্য যোগ করুন।');
      return;
    }

    const activeRows = rows.filter((r) => r.deliveryQty > 0);
    if (activeRows.length === 0) {
      setErrorMessage('চালানে অন্তত একটি পণ্যের ডেলিভারি কার্টন সংখ্যা প্রদান করুন');
      return;
    }

    for (const r of activeRows) {
      if (!r.productId || !r.productId.trim()) {
        setErrorMessage('অনুগ্রহ করে প্রতিটি আইটেমের জন্য সঠিক পণ্য নির্বাচন করুন');
        return;
      }
      if (r.returnQty > r.deliveryQty) {
        setErrorMessage(
          `"${r.productName}": ফেরত কার্টন (${r.returnQty}) ডেলিভারি কার্টনের (${r.deliveryQty}) চেয়ে বেশি হতে পারে না`
        );
        return;
      }
      if (!asDraft) {
        const avail = getEffectiveAvailableStock(r.productId);
        if (avail <= 0) {
          setStockAlertPopup({
            title: 'পণ্যটি স্টকে নেই!',
            message: `"${r.productName}" পণ্যটি বর্তমানে গুদামে স্টকে নেই (০ কার্টন)। স্টকে না থাকায় এই পণ্য দিয়ে চালান কনফার্ম করা যাবে না। চাইলে খসড়া (Draft) হিসেবে সেভ করতে পারেন।`,
          });
          return;
        }
      }
    }

    if (!asDraft) {
      // Combined sold qty validation per productId
      const requiredSaleByProduct: Record<string, number> = {};
      for (const r of activeRows) {
        const sale = Math.max(0, Math.round(((parseFloat(String(r.deliveryQty)) || 0) - (parseFloat(String(r.returnQty)) || 0)) * 100) / 100);
        requiredSaleByProduct[r.productId] = (requiredSaleByProduct[r.productId] || 0) + sale;
      }
      for (const [prodId, reqSaleQty] of Object.entries(requiredSaleByProduct)) {
        const prod = products.find((p) => p.id === prodId);
        const avail = getEffectiveAvailableStock(prodId);
        if (!prod) {
          setStockAlertPopup({
            title: 'পণ্যটি স্টকে পাওয়া যায়নি!',
            message: 'নির্বাচিত পণ্যটি গুদামের স্টক তালিকায় খুঁজে পাওয়া যায়নি।',
          });
          return;
        }
        if (reqSaleQty > avail) {
          setStockAlertPopup({
            title: 'পর্যাপ্ত স্টক নেই!',
            message: `"${prod.name}" পণ্যটির পর্যাপ্ত স্টক নেই। বর্তমান স্টক: ${toBengaliNumber(avail)} কার্টন, কিন্তু আপনি ${toBengaliNumber(reqSaleQty)} কার্টন বিক্রির চালান করছেন।`,
          });
          return;
        }
      }
    }

    setIsSubmitting(true);
    setSubmittingMode(asDraft ? 'draft' : 'confirm');

    try {
      const itemsPayload = activeRows.map((r) => ({
        productId: r.productId,
        deliveryQty: parseFloat(String(r.deliveryQty)) || 0,
        returnQty: parseFloat(String(r.returnQty)) || 0,
        unitPrice: parseFloat(String(r.unitPrice)) || 0,
        discountValue: parseFloat(String(r.commissionPercent)) || 0,
      }));

      const cleanDamagesPayload = damagesList
        .filter((dmg) => (parseFloat(String(dmg.lossCost)) || 0) > 0 || (dmg.piecesCount || 0) > 0)
        .map((dmg) => ({
          ...dmg,
          piecesCount: parseFloat(String(dmg.piecesCount)) || 0,
          cartonQty: parseFloat(String(dmg.cartonQty)) || 0,
          unitPieceCost: parseFloat(String(dmg.unitPieceCost)) || 0,
          lossCost: parseFloat(String(dmg.lossCost)) || 0,
        }));

      let saved: Invoice;
      if (editingInvoice?.id) {
        saved = await updateDailyDeliverySheet({
          invoiceId: editingInvoice.id,
          deliveryDate,
          vanName,
          items: itemsPayload,
          customerDues: [],
          expenses: [],
          damages: cleanDamagesPayload,
          paidAmount: cleanPaid,
          damageDeduction: totalDamageDeduction,
          expenseDeduction: 0,
          rgbDepositReceived: cleanDepReceived,
          rgbDepositRefunded: cleanDepRefunded,
          rgbDepositNote: rgbDepositNote.trim(),
          note,
          userName: userProfile?.displayName || 'ম্যানেজার',
          confirmDraft: isEditingDraft && !asDraft,
        });
      } else {
        saved = await createDailyDeliverySheet({
          vanName,
          deliveryDate,
          items: itemsPayload,
          customerDues: [],
          expenses: [],
          damages: cleanDamagesPayload,
          paidAmount: cleanPaid,
          rgbDepositReceived: cleanDepReceived,
          rgbDepositRefunded: cleanDepRefunded,
          rgbDepositNote: rgbDepositNote.trim(),
          note,
          userName: userProfile?.displayName || 'ম্যানেজার',
          asDraft,
        });
      }

      onSaved(saved);
      setSuccessInvoice(saved);
    } catch (err: any) {
      setErrorMessage(formatAppError(err, 'ডেলিভারি খাতা চালান সংরক্ষণ করা যায়নি'));
    } finally {
      setIsSubmitting(false);
      setSubmittingMode(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitSheet(false);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
      <div className="bg-white rounded-3xl shadow-2xl max-w-5xl w-full max-h-[96vh] flex flex-col overflow-hidden border border-slate-200">
        {/* Header */}
        <div className="px-5 py-3.5 bg-gradient-to-r from-amber-600 via-amber-700 to-rose-700 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-white/20 flex items-center justify-center shadow-inner">
              <Truck className="w-6 h-6 text-white" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold flex items-center gap-2">
                <span>আয়ান এন্টারপ্রাইজ - দৈনিক ডেলিভারি খাতা চালান</span>
                <span className="text-[11px] bg-white/20 px-2 py-0.5 rounded-full font-normal">
                  দশমিক সহ হিসাব
                </span>
              </h2>
              <p className="text-xs text-amber-100">
                বিক্রি ও জমা ক্যাশ অনুযায়ী অবশিষ্ট চালান বাকি স্বয়ংক্রিয়ভাবে সংরক্ষিত হবে
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-white/80 hover:text-white p-1.5 rounded-xl hover:bg-white/10 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {successInvoice ? (
          <div className="p-8 text-center flex-1 flex flex-col items-center justify-center space-y-4">
            <div className={`w-16 h-16 rounded-full flex items-center justify-center shadow-inner ${isInvoiceDraft(successInvoice) ? 'bg-amber-100 text-amber-600' : 'bg-emerald-100 text-emerald-600'}`}>
              {isInvoiceDraft(successInvoice) ? <FileText className="w-10 h-10" /> : <CheckCircle2 className="w-10 h-10" />}
            </div>
            <h3 className="text-xl font-bold text-slate-800">
              {isInvoiceDraft(successInvoice)
                ? 'খসড়া (Draft) ডেলিভারি চালান সফলভাবে সংরক্ষিত হয়েছে!'
                : 'দৈনিক ডেলিভারি খাতা চালান ও সংশ্লিষ্ট সকল হিসাব সফলভাবে কনফার্ম হয়েছে!'}
            </h3>
            <p className="text-sm text-slate-600 max-w-lg">
              চালান নং: <strong className="text-slate-900 font-mono">{successInvoice.invoiceNumber}</strong>
              <br />
              মোট নিট বিক্রি: <strong className="text-emerald-700">{formatBDT(successInvoice.netTotal)}</strong> |
              জমা ক্যাশ: <strong className="text-slate-800">{formatBDT(successInvoice.paidAmount)}</strong> |
              অবশিষ্ট বাকি: <strong className="text-rose-600">{formatBDT(successInvoice.dueAmount)}</strong>
            </p>
            <p className="text-xs text-slate-500 max-w-md">
              {isInvoiceDraft(successInvoice)
                ? '* এই চালানটি খসড়া অবস্থায় আছে — এখনো গুদামের স্টক বা ক্যাশ হিসাব থেকে কাটা হয়নি। পরবর্তীতে "বিক্রয় চালান" তালিকা থেকে যেকোনো সময় এডিট বা কনফার্ম করতে পারবেন।'
                : '* চালান কনফার্ম হওয়ার ২৪ ঘণ্টা পর্যন্ত এটি এডিট করা যাবে। ২৪ ঘণ্টা পর এটি স্থায়ীভাবে লক হয়ে যাবে।'}
            </p>

            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              {onPrintRequest && (
                <button
                  onClick={() => {
                    onClose();
                    onPrintRequest(successInvoice);
                  }}
                  className="flex items-center gap-2 px-5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-xl transition shadow-md text-xs sm:text-sm"
                >
                  <Printer className="w-4 h-4 text-amber-400" />
                  <span>খাতা মেমো প্রিন্ট করুন (Print Memo)</span>
                </button>
              )}
              <button
                onClick={onClose}
                className="px-6 py-2.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-xl transition shadow-md text-xs sm:text-sm"
              >
                সম্পন্ন
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-3 sm:p-5 space-y-4 text-xs">
            {errorMessage && (
              <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl flex items-center gap-2 font-medium">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{errorMessage}</span>
              </div>
            )}

            {/* Status Banners: Draft / 24h Edit Window / Locked */}
            {isEditingDraft && (
              <div className="p-3 bg-amber-50 border-2 border-amber-300 text-amber-950 rounded-xl flex items-center gap-2.5 font-semibold">
                <FileText className="w-5 h-5 text-amber-600 shrink-0" />
                <span>
                  খসড়া (Draft) চালান এডিট করছেন — এখনো গুদামের স্টক বা পেমেন্ট হিসাব কাটা হয়নি। পরিবর্তন শেষে &quot;খসড়া আপডেট&quot; অথবা &quot;চালান কনফার্ম করুন&quot; চাপুন।
                </span>
              </div>
            )}
            {editingInvoice && !isEditingDraft && !isEditingLocked && remainingEditLabel && (
              <div className="p-3 bg-sky-50 border border-sky-300 text-sky-900 rounded-xl flex items-center gap-2 font-semibold">
                <Clock className="w-4 h-4 text-sky-600 shrink-0" />
                <span>
                  এডিট সময়সীমা: কনফার্ম হওয়ার পর <strong>{remainingEditLabel}</strong>। ২৪ ঘণ্টা শেষ হলে এই চালানটি আর এডিট করা যাবে না।
                </span>
              </div>
            )}
            {isEditingLocked && (
              <div className="p-3.5 bg-rose-50 border-2 border-rose-300 text-rose-900 rounded-xl flex items-center gap-2.5 font-bold">
                <Lock className="w-5 h-5 text-rose-600 shrink-0" />
                <span>
                  চালানটি লকড! কনফার্ম হওয়ার ২৪ ঘণ্টা পার হয়ে যাওয়ায় এখন এটি আর এডিট করা যাবে না।
                </span>
              </div>
            )}

            {/* Top Control Bar: Date, Van name, Note */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-50 p-3.5 rounded-2xl border border-slate-200">
              <div>
                <label className="font-bold text-slate-700 block mb-1">
                  তারিখ (Date):
                </label>
                <input
                  type="date"
                  value={deliveryDate}
                  onChange={(e) => setDeliveryDate(e.target.value)}
                  className="w-full p-2 border border-slate-300 rounded-xl bg-white font-medium text-slate-800"
                  required
                />
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">
                  ভ্যান নং / ডেলিভারি চালক (SR/Van):
                </label>
                <input
                  type="text"
                  value={vanName}
                  onChange={(e) => setVanName(e.target.value)}
                  placeholder="যেমন: ভ্যান ১ (DSR Md Zahid)"
                  className="w-full p-2 border border-slate-300 rounded-xl bg-white font-bold text-slate-900"
                  required
                />
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">
                  মন্তব্য / রুট বিবরণ:
                </label>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="যেমন: বাজার ডেলিভারি সামারি"
                  className="w-full p-2 border border-slate-300 rounded-xl bg-white"
                />
              </div>
            </div>

            {products.length === 0 && (
              <div className="p-3.5 bg-amber-50 border-2 border-amber-300 text-amber-950 rounded-xl flex items-center gap-2.5 font-bold">
                <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
                <span>
                  পণ্য তালিকা খালি — প্রথমে &apos;পণ্য ও স্টক&apos; মেনু থেকে পণ্য যোগ করুন, তারপর ডেলিভারি চালান তৈরি করুন।
                </span>
              </div>
            )}

            {/* SECTION 1: The 7-Column Ledger Table + Quick Search */}
            <div className="border border-slate-300 rounded-2xl overflow-hidden shadow-xs bg-white">
              <div className="bg-slate-900 text-white p-2.5 flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold uppercase tracking-wider text-[11px] sm:text-xs">
                  ১. মালের বিবরণ ও ডেলিভারি হিসাব (খাতার ছবির অনুরূপ)
                </span>
                <span className="text-amber-300 font-bold text-xs">
                  লোড: {toBengaliNumber(totalDeliveryCartons)} কা. | ফেরত: {toBengaliNumber(totalReturnCartons)} কা. | বিক্রি: {toBengaliNumber(totalSaleCartons)} কা.
                </span>
              </div>

              {/* Product Search Bar (by Code / Name / Brand / Size) */}
              {products.length > 0 && !isEditingLocked && (
                <div className="p-2.5 bg-amber-50/70 border-b border-amber-200 relative">
                  <div className="relative flex items-center">
                    <Search className="w-4 h-4 text-amber-700 absolute left-3 pointer-events-none" />
                    <input
                      type="text"
                      value={productSearch}
                      onChange={(e) => setProductSearch(e.target.value)}
                      placeholder="পণ্যের কোড (যেমন: PRD-001), নাম, ব্র্যান্ড বা সাইজ লিখে খুঁজুন..."
                      className="w-full pl-9 pr-9 py-2 bg-white border-2 border-amber-300 focus:border-amber-500 rounded-xl text-xs font-medium text-slate-900 outline-none shadow-xs"
                    />
                    {productSearch && (
                      <button
                        type="button"
                        onClick={() => setProductSearch('')}
                        className="absolute right-2.5 text-slate-400 hover:text-slate-700 p-0.5"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  {productSearch.trim() && (
                    <div className="mt-2 bg-white border border-amber-300 rounded-xl shadow-lg max-h-60 overflow-y-auto divide-y divide-slate-100">
                      {filteredSearchProducts.length === 0 ? (
                        <div className="p-3 text-center text-slate-500 text-xs">
                          &quot;{productSearch}&quot; দিয়ে কোনো পণ্য পাওয়া যায়নি।
                        </div>
                      ) : (
                        filteredSearchProducts.map(({ product: p, code }) => {
                          const avail = getEffectiveAvailableStock(p.id);
                          const alreadyInRows = rows.some((r) => r.productId === p.id);
                          return (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() => handleQuickAddOrFocusProduct(p)}
                              className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-amber-50 transition cursor-pointer"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="font-mono text-[10px] font-bold bg-slate-900 text-amber-300 px-1.5 py-0.5 rounded shrink-0">
                                  {code}
                                </span>
                                <div className="truncate">
                                  <span className="font-bold text-slate-900 text-xs">{p.name}</span>
                                  <span className="text-[10px] text-slate-500 ml-1.5">
                                    ({p.sizeVariant}) • {p.brand}
                                  </span>
                                </div>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <span className={`text-[10px] font-bold px-2 py-0.5 rounded ${avail <= 0 ? 'bg-rose-100 text-rose-700' : 'bg-emerald-50 text-emerald-700'}`}>
                                  {avail <= 0 ? 'স্টক নেই' : `স্টক: ${toBengaliNumber(avail)} কা.`}
                                </span>
                                <span className="text-[11px] font-bold text-slate-700">
                                  {formatBDT(p.salePrice)}
                                </span>
                                <span className="text-[10px] font-bold bg-amber-500 text-slate-950 px-2 py-1 rounded-lg">
                                  {alreadyInRows ? 'দেখুন' : '+ যোগ'}
                                </span>
                              </div>
                            </button>
                          );
                        })
                      )}
                    </div>
                  )}
                </div>
              )}

              {rows.length === 0 ? (
                <div className="p-6 text-center text-slate-400 font-medium">
                  কোনো পণ্য নির্বাচন করা যায়নি। আগে &apos;পণ্য ও স্টক&apos; মেনুতে অন্তত একটি পণ্য যোগ করুন।
                </div>
              ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[700px]">
                  <thead>
                    <tr className="bg-slate-100 text-slate-800 text-[11px] font-bold border-b border-slate-300">
                      <th className="p-2 text-center w-8">#</th>
                      <th className="p-2 min-w-[200px]">কোড ও বিবরণ (ড্রিংকের নাম ও সাইজ)</th>
                      <th className="p-2 text-center w-24 bg-amber-50 text-amber-950">
                        ডেলিভারি (কা.)
                      </th>
                      <th className="p-2 text-center w-20 bg-rose-50 text-rose-950">
                        ফেরত (কা.)
                      </th>
                      <th className="p-2 text-center w-20 bg-emerald-50 text-emerald-950">
                        বিক্রি (কা.)
                      </th>
                      <th className="p-2 text-center w-24">দর (৳)</th>
                      <th className="p-2 text-center w-20">কমি (%)</th>
                      <th className="p-2 text-right w-28 bg-slate-50 font-extrabold text-slate-900">
                        মোট টাকা (৳)
                      </th>
                      <th className="p-2 text-center w-10"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {rows.map((row, idx) => {
                      const prodIdx = products.findIndex((p) => p.id === row.productId);
                      const prod = prodIdx >= 0 ? products[prodIdx] : undefined;
                      const currentStock = prod ? Number(prod.stockCartons) || 0 : 0;
                      const displayCode = row.productCode || getDisplayProductCode(prod, prodIdx >= 0 ? prodIdx : undefined);
                      const isHighlighted = highlightedProductId === row.productId;
                      return (
                        <tr
                          key={idx}
                          id={`khata-row-${idx}`}
                          className={`transition ${isHighlighted ? 'bg-amber-100/80 ring-2 ring-inset ring-amber-500' : 'hover:bg-slate-50/70'}`}
                        >
                          <td className="p-2 text-center text-slate-400 font-mono text-[11px]">
                            {idx + 1}
                          </td>

                          {/* কোড ও বিবরণ */}
                          <td className="p-2">
                            {products.length > 0 ? (
                              <select
                                value={row.productId}
                                disabled={isEditingLocked}
                                onChange={(e) => handleProductChange(idx, e.target.value)}
                                className="w-full p-1.5 border border-slate-300 rounded-lg bg-white font-medium text-xs text-slate-900 disabled:bg-slate-100"
                              >
                                {products.map((p, pI) => (
                                  <option key={p.id} value={p.id}>
                                    [{getDisplayProductCode(p, pI)}] {p.name} ({p.sizeVariant}) - {p.stockCartons <= 0 ? 'স্টক নেই (০ কা.)' : `স্টক: ${p.stockCartons} কা.`}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <input
                                type="text"
                                value={row.productName}
                                disabled={isEditingLocked}
                                onChange={(e) => updateRow(idx, { productName: e.target.value })}
                                placeholder="ড্রিংকের নাম ও সাইজ"
                                className="w-full p-1.5 border border-slate-300 rounded-lg bg-white font-medium text-xs text-slate-900"
                              />
                            )}
                            <div className="flex items-center gap-2 mt-0.5 pl-0.5">
                              {displayCode && (
                                <span className="font-mono text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-300 px-1.5 py-0.2 rounded">
                                  {displayCode}
                                </span>
                              )}
                              <span className={`text-[10px] ${currentStock <= 0 ? 'text-rose-600 font-bold' : 'text-slate-500'}`}>
                                {currentStock <= 0 ? (
                                  <span>⚠️ স্টক নেই (০ কা.)</span>
                                ) : (
                                  <>
                                    স্টক: <strong className="text-slate-800">{toBengaliNumber(currentStock)} কা.</strong>
                                  </>
                                )}
                              </span>
                            </div>
                          </td>

                          {/* ডেলিভারি (দশমিক সাপোর্ট) */}
                          <td className="p-2 bg-amber-50/40">
                            <input
                              id={`khata-del-qty-${idx}`}
                              type="number"
                              step="any"
                              min="0"
                              disabled={isEditingLocked}
                              value={row.deliveryQty === 0 ? '' : row.deliveryQty}
                              onChange={(e) =>
                                updateRow(idx, { deliveryQty: parseFloat(e.target.value) || 0 })
                              }
                              placeholder="০"
                              className="w-full p-1.5 border border-amber-300 rounded-lg text-center font-bold text-amber-950 bg-white disabled:bg-slate-100"
                              title="সকালে ভ্যানে বের হওয়া মোট কার্টন (দশমিক গ্রহণযোগ্য)"
                            />
                          </td>

                          {/* ফেরত (দশমিক সাপোর্ট) */}
                          <td className="p-2 bg-rose-50/40">
                            <input
                              type="number"
                              step="any"
                              min="0"
                              value={row.returnQty === 0 ? '' : row.returnQty}
                              onChange={(e) =>
                                updateRow(idx, { returnQty: parseFloat(e.target.value) || 0 })
                              }
                              placeholder="০"
                              className="w-full p-1.5 border border-rose-300 rounded-lg text-center font-bold text-rose-950 bg-white"
                              title="বিকাল বা সন্ধ্যায় অবিক্রীত ফেরত কার্টন"
                            />
                          </td>

                          {/* বিক্রি (ডেলিভারি - ফেরত) */}
                          <td className="p-2 bg-emerald-50/40 text-center font-extrabold text-sm text-emerald-800">
                            {toBengaliNumber(row.saleQty)}
                          </td>

                          {/* দর */}
                          <td className="p-2">
                            <input
                              type="number"
                              step="any"
                              min="0"
                              value={row.unitPrice}
                              onChange={(e) =>
                                updateRow(idx, { unitPrice: parseFloat(e.target.value) || 0 })
                              }
                              className="w-full p-1.5 border border-slate-300 rounded-lg text-center font-medium bg-white"
                              title="প্রতি কার্টন বিক্রয়মূল্য / দর"
                            />
                          </td>

                          {/* কমি (%) */}
                          <td className="p-2">
                            <input
                              type="number"
                              step="any"
                              min="0"
                              max="100"
                              value={row.commissionPercent}
                              onChange={(e) =>
                                updateRow(idx, {
                                  commissionPercent: parseFloat(e.target.value) || 0,
                                })
                              }
                              className="w-full p-1.5 border border-slate-300 rounded-lg text-center font-medium bg-white"
                              title="কমিশন শতকরা হার"
                            />
                          </td>

                          {/* মোট টাকা */}
                          <td className="p-2 text-right bg-slate-50/80 font-bold text-slate-900">
                            <div>{formatBDT(row.lineNet)}</div>
                            {row.lineCommission > 0 && (
                              <div className="text-[10px] text-amber-700 font-normal">
                                কমি: -{formatBDT(row.lineCommission)}
                              </div>
                            )}
                          </td>

                          {/* Delete Action */}
                          <td className="p-2 text-center">
                            {rows.length > 1 && (
                              <button
                                type="button"
                                onClick={() => removeRow(idx)}
                                className="p-1 text-slate-400 hover:text-rose-600 transition"
                                title="আইটেম মুছুন"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              )}

              <div className="p-2.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between">
                <button
                  type="button"
                  onClick={addRow}
                  disabled={products.length === 0}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300 font-bold rounded-xl transition text-xs disabled:opacity-50"
                >
                  <Plus className="w-4 h-4" />
                  <span>+ আরও ড্রিংক আইটেম যোগ করুন</span>
                </button>
              </div>
            </div>



            {/* SECTION 2: Embedded Damages (ড্যামেজ রেকর্ড) */}
            <div className="border border-amber-200 rounded-2xl overflow-hidden bg-amber-50/30">
              <div
                onClick={() => setShowDamagesSection(!showDamagesSection)}
                className="bg-amber-900 text-white p-2.5 flex items-center justify-between cursor-pointer select-none"
              >
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-300" />
                  <span className="font-bold text-xs">
                    ২. ড্যামেজ ও নষ্ট বোতল ফেরত (ঐচ্ছিক)
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="bg-white/20 px-2 py-0.5 rounded text-xs font-bold text-amber-300">
                    মোট ড্যামেজ: {formatBDT(totalDamageDeduction)}
                  </span>
                  {showDamagesSection ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </div>
              </div>

              {showDamagesSection && (
                <div className="p-3 space-y-2">
                  {damagesList.length === 0 ? (
                    <p className="text-[11px] text-slate-500 italic py-1">
                      দোকান থেকে ভাঙা বা নষ্ট বোতল ফেরত আসলে নিচে এন্ট্রি দিন, তা চালানের মোট থেকে মাইনাস হবে।
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {damagesList.map((dmg, dmIdx) => (
                        <div
                          key={dmIdx}
                          className="bg-white p-2.5 rounded-xl border border-amber-200 grid grid-cols-1 sm:grid-cols-12 gap-2 items-center"
                        >
                          <div className="sm:col-span-4">
                            <label className="text-[10px] font-bold text-slate-500 block mb-0.5">পণ্য:</label>
                            {products.length > 0 ? (
                              <select
                                value={dmg.productId}
                                onChange={(e) => updateDamageRow(dmIdx, { productId: e.target.value })}
                                className="w-full p-1.5 border border-slate-300 rounded-lg text-xs bg-white font-medium"
                              >
                                {products.map((p) => (
                                  <option key={p.id} value={p.id}>
                                    {p.name} ({p.sizeVariant})
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <input
                                type="text"
                                value={dmg.productName}
                                onChange={(e) => updateDamageRow(dmIdx, { productName: e.target.value })}
                                placeholder="পণ্যের নাম"
                                className="w-full p-1.5 border border-slate-300 rounded-lg text-xs font-medium"
                              />
                            )}
                          </div>

                          <div className="sm:col-span-2">
                            <label className="text-[10px] font-bold text-slate-500 block mb-0.5">নষ্ট পিস:</label>
                            <input
                              type="number"
                              step="any"
                              min="0"
                              value={dmg.piecesCount}
                              onChange={(e) =>
                                updateDamageRow(dmIdx, { piecesCount: parseFloat(e.target.value) || 0 })
                              }
                              className="w-full p-1.5 border border-slate-300 rounded-lg text-xs text-center font-bold"
                            />
                          </div>

                          <div className="sm:col-span-2">
                            <label className="text-[10px] font-bold text-slate-500 block mb-0.5">এক পিসের দাম:</label>
                            <input
                              type="number"
                              step="any"
                              min="0"
                              value={dmg.unitPieceCost}
                              onChange={(e) =>
                                updateDamageRow(dmIdx, { unitPieceCost: parseFloat(e.target.value) || 0 })
                              }
                              className="w-full p-1.5 border border-slate-300 rounded-lg text-xs text-right font-medium"
                            />
                          </div>

                          <div className="sm:col-span-3">
                            <label className="text-[10px] font-bold text-slate-500 block mb-0.5">মোট ক্ষতি (৳):</label>
                            <input
                              type="number"
                              step="any"
                              min="0"
                              value={dmg.lossCost}
                              onChange={(e) =>
                                updateDamageRow(dmIdx, { lossCost: parseFloat(e.target.value) || 0 })
                              }
                              className="w-full p-1.5 border border-rose-300 rounded-lg text-xs font-bold text-rose-700 text-right bg-white"
                            />
                          </div>

                          <div className="sm:col-span-1 text-center pt-2">
                            <button
                              type="button"
                              onClick={() => removeDamageRow(dmIdx)}
                              className="p-1 text-slate-400 hover:text-rose-600"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={addDamageRow}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300 font-bold rounded-xl text-xs"
                  >
                    <Plus className="w-4 h-4" />
                    <span>+ ড্যামেজ যোগ করুন</span>
                  </button>
                </div>
              )}
            </div>

            {/* SECTION 3: Summary & Reconciliation Box */}
            <div className="bg-amber-50/60 p-4 rounded-2xl border-2 border-amber-300 shadow-sm space-y-2 text-xs">
              <div className="font-extrabold text-slate-900 text-sm border-b border-amber-300 pb-1.5 flex items-center justify-between">
                <span>📜 খাতা সামারি ও ফাইনাল ব্যালান্স</span>
                <span className="text-[11px] font-normal text-slate-600">খাতার ক্যালকুলেশন</span>
              </div>

              {/* ১. মোট বিল */}
              <div className="flex justify-between items-center py-1 border-b border-amber-200/60">
                <span className="text-slate-700">১. মোট বিল (গ্রস বিক্রি):</span>
                <span className="font-bold text-slate-900 text-sm">{formatBDT(grossBill)}</span>
              </div>

              {/* ২. কমিশন */}
              <div className="flex justify-between items-center py-1 text-amber-800 border-b border-amber-200/60">
                <span>২. কমিশন (কমিঃ -):</span>
                <span className="font-bold">- {formatBDT(totalCommission)}</span>
              </div>

              {/* ৩. সাবটোটাল */}
              <div className="flex justify-between items-center py-1 border-b border-amber-200/60 font-semibold text-slate-800">
                <span>৩. সাবটোটাল:</span>
                <span>{formatBDT(subTotal)}</span>
              </div>

              {/* ৪. ড্যামেজ */}
              {combinedDamageDeduction > 0 && (
                <div className="flex justify-between items-center py-1 text-rose-700 border-b border-amber-200/60">
                  <span>
                    ৪. ড্যামেজ ক্ষতি (- ড্যামেজ){existingDamageDeduction > 0 && totalDamageDeduction > 0 ? ` [পূর্বের ${formatBDT(existingDamageDeduction)} + নতুন ${formatBDT(totalDamageDeduction)}]` : ''}:
                  </span>
                  <span className="font-bold">- {formatBDT(combinedDamageDeduction)}</span>
                </div>
              )}

              {/* RGB বোতল জামানত গ্রহণ / ফেরত */}
              <div className="bg-purple-50/80 border border-purple-200 rounded-xl p-3 space-y-2">
                <div className="flex items-center gap-1.5 font-bold text-purple-950 text-xs">
                  <Wine className="w-4 h-4 text-purple-700" />
                  <span>RGB কাঁচের বোতল জামানত হিসাব (ঐচ্ছিক)</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="text-[11px] font-bold text-emerald-900 block mb-1">
                      + RGB জামানত গ্রহণ (দোকানদার জমা দিল)
                    </label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      disabled={isEditingLocked}
                      value={rgbDepositReceived === 0 ? '' : rgbDepositReceived}
                      onChange={(e) => setRgbDepositReceived(parseFloat(e.target.value) || 0)}
                      placeholder="০"
                      className="w-full p-1.5 border border-emerald-300 rounded-lg text-right font-bold text-emerald-800 bg-white disabled:bg-slate-100"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-rose-900 block mb-1">
                      - RGB জামানত ফেরত (দোকানদারকে ফেরত দেওয়া হলো)
                    </label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      disabled={isEditingLocked}
                      value={rgbDepositRefunded === 0 ? '' : rgbDepositRefunded}
                      onChange={(e) => setRgbDepositRefunded(parseFloat(e.target.value) || 0)}
                      placeholder="০"
                      className="w-full p-1.5 border border-rose-300 rounded-lg text-right font-bold text-rose-800 bg-white disabled:bg-slate-100"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-slate-700 block mb-1">
                      জামানত নোট (ঐচ্ছিক)
                    </label>
                    <input
                      type="text"
                      disabled={isEditingLocked}
                      value={rgbDepositNote}
                      onChange={(e) => setRgbDepositNote(e.target.value)}
                      placeholder="যেমন: ২ কেস জামানত জমা / ১ কেস ফেরত"
                      className="w-full p-1.5 border border-slate-300 rounded-lg bg-white text-xs disabled:bg-slate-100"
                    />
                  </div>
                </div>
                {(cleanDepReceived > 0 || cleanDepRefunded > 0) && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] pt-1 border-t border-purple-200/70">
                    {cleanDepReceived > 0 && (
                      <span className="font-bold text-emerald-800">
                        + চালানে জামানত যোগ: {formatBDT(cleanDepReceived)}
                      </span>
                    )}
                    {cleanDepRefunded > 0 && (
                      <span className="font-bold text-rose-700">
                        - চালান থেকে জামানত বাদ: {formatBDT(cleanDepRefunded)}
                      </span>
                    )}
                  </div>
                )}
              </div>

              {/* ৫. সর্বমোট প্রদেয় */}
              <div className="flex justify-between items-center py-1.5 bg-amber-100/70 px-2 rounded-lg font-extrabold text-slate-900 text-sm border border-amber-300">
                <span>সর্বমোট প্রদেয় (নিট বিল):</span>
                <span className="text-emerald-800">{formatBDT(netPayable)}</span>
              </div>

              {/* ৬. জমা (ক্যাশ) */}
              <div className="flex justify-between items-center py-2 bg-emerald-50 px-2 rounded-lg border border-emerald-300">
                <label className="font-bold text-emerald-950">
                  জমা (ক্যাশ আদায় / জমা -):
                </label>
                <div className="w-36">
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={paidAmount === 0 ? '' : paidAmount}
                    onChange={(e) => setPaidAmount(parseFloat(e.target.value) || 0)}
                    placeholder="ক্যাশ জমা"
                    className="w-full p-1.5 border border-emerald-400 rounded-lg text-right font-extrabold text-sm text-emerald-900 bg-white"
                    title="ড্রাইভারের জমা দেওয়া মোট নগদ টাকা"
                  />
                </div>
              </div>

              {/* ৭. অবশিষ্ট চালানের বাকি */}
              <div className="flex justify-between items-center py-2 bg-rose-50 px-3 rounded-lg border border-rose-300 font-extrabold text-rose-950 text-sm">
                <div>
                  <span>অবশিষ্ট চালানের বাকি:</span>
                  <div className="text-[10px] text-slate-500 font-normal">
                    * যেমন {formatBDT(netPayable)} টাকার বিলে {formatBDT(cleanPaid)} টাকা জমা দিলে চালানে {formatBDT(balanceDue)} টাকা বাকি থাকবে। এই টাকা &apos;বাকী খাতা&apos; মেনুতে গিয়ে দোকানদারের নামে এন্ট্রি দিবেন।
                  </div>
                </div>
                <span className="text-base font-black text-rose-700">
                  {formatBDT(balanceDue)}
                </span>
              </div>
            </div>

            {/* SECTION 4: Same-Day Income & Expense Summary (ঐ দিনের সমস্ত আয়-ব্যয় হিসাব) */}
            <div className="border border-sky-300 rounded-2xl overflow-hidden bg-sky-50/40">
              <div
                onClick={() => setShowDailyLedgerSection(!showDailyLedgerSection)}
                className="bg-sky-900 text-white px-3 py-2.5 flex items-center justify-between cursor-pointer select-none"
              >
                <div className="flex items-center gap-2">
                  <Wallet className="w-4 h-4 text-amber-300" />
                  <span className="font-bold text-xs">
                    ৪. ঐ দিনের সমস্ত আয়-ব্যয় হিসাব ({formatBengaliDate(deliveryDate)})
                  </span>
                </div>
                <div className="flex items-center gap-2.5">
                  <span className="bg-white/15 px-2 py-0.5 rounded text-[11px] font-bold text-amber-200">
                    নেট ক্যাশ: {formatBDT(sameDayLedger.netCashBalance)}
                  </span>
                  {showDailyLedgerSection ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </div>
              </div>

              {showDailyLedgerSection && (
                <div className="p-3 space-y-2.5 text-xs">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <div className="bg-white p-2.5 rounded-xl border border-emerald-200">
                      <span className="text-[10px] text-slate-500 block">মোট চালান বিক্রি ({toBengaliNumber(sameDayLedger.confirmedInvoiceCount)} টি)</span>
                      <strong className="text-emerald-800 text-sm">{formatBDT(sameDayLedger.confirmedSalesTotal)}</strong>
                    </div>
                    <div className="bg-white p-2.5 rounded-xl border border-emerald-300">
                      <span className="text-[10px] text-slate-500 block">মোট নগদ আয় (জমা + বকেয়া আদায়)</span>
                      <strong className="text-emerald-700 text-sm">{formatBDT(sameDayLedger.totalCashIn)}</strong>
                    </div>
                    <div className="bg-white p-2.5 rounded-xl border border-rose-200">
                      <span className="text-[10px] text-slate-500 block">মোট পরিচালন খরচ ({toBengaliNumber(sameDayLedger.expenses.length)} টি)</span>
                      <strong className="text-rose-700 text-sm">- {formatBDT(sameDayLedger.totalExpenses)}</strong>
                    </div>
                    <div className={`p-2.5 rounded-xl border ${sameDayLedger.netCashBalance >= 0 ? 'bg-emerald-50 border-emerald-300' : 'bg-rose-50 border-rose-300'}`}>
                      <span className="text-[10px] text-slate-600 block">নেট ব্যালেন্স (আয় - খরচ)</span>
                      <strong className={`text-sm font-black ${sameDayLedger.netCashBalance >= 0 ? 'text-emerald-900' : 'text-rose-800'}`}>
                        {formatBDT(sameDayLedger.netCashBalance)}
                      </strong>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]">
                    <div className="bg-white px-2.5 py-1.5 rounded-lg border border-slate-200 flex justify-between">
                      <span className="text-slate-600">RGB জামানত গ্রহণ (+):</span>
                      <strong className="text-emerald-700">{formatBDT(sameDayLedger.totalRgbDepositReceived)}</strong>
                    </div>
                    <div className="bg-white px-2.5 py-1.5 rounded-lg border border-slate-200 flex justify-between">
                      <span className="text-slate-600">RGB জামানত ফেরত (-):</span>
                      <strong className="text-rose-700">{formatBDT(sameDayLedger.totalRgbDepositRefunded)}</strong>
                    </div>
                    <div className="bg-white px-2.5 py-1.5 rounded-lg border border-slate-200 flex justify-between">
                      <span className="text-slate-600">ঐ দিনের মোট ড্যামেজ:</span>
                      <strong className="text-amber-800">{formatBDT(sameDayLedger.totalDamages)}</strong>
                    </div>
                  </div>

                  {sameDayLedger.expenses.length > 0 && (
                    <div className="bg-white rounded-xl border border-slate-200 p-2.5 space-y-1">
                      <div className="font-bold text-slate-700 text-[11px]">
                        ঐ দিনের পরিচালন খরচের তালিকা:
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {sameDayLedger.expenses.map((exp) => (
                          <span
                            key={exp.id}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-rose-50 border border-rose-200 text-[11px] text-rose-900"
                          >
                            <span>{exp.description || exp.categoryBangla || exp.category}</span>
                            <strong>-{formatBDT(exp.amount)}</strong>
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {sameDayLedger.otherPaymentsCollected > 0 && (
                    <div className="text-[11px] text-emerald-800 font-semibold">
                      * ঐ দিনে আলাদা বকেয়া আদায় / পেমেন্ট: {formatBDT(sameDayLedger.otherPaymentsCollected)} (মোট নগদ আয়ে যুক্ত)
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Action Buttons */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-slate-200">
              <div className="text-slate-500 text-[11px]">
                {isEditingLocked
                  ? '* কনফার্ম হওয়ার ২৪ ঘণ্টা পার হওয়ায় এই চালানটি স্থায়ীভাবে লক করা হয়েছে।'
                  : (!editingInvoice || isEditingDraft)
                  ? '* "খসড়া সংরক্ষণ" করলে স্টক কাটা হবে না। "কনফার্ম করুন" করলে স্টক ও ড্যামেজ হিসাব যুক্ত হবে।'
                  : '* কনফার্ম চালান ২৪ ঘণ্টার মধ্যে হালনাগাদ করলে স্টক স্বয়ংক্রিয়ভাবে সমন্বয় হবে।'}
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 border border-slate-300 rounded-xl text-slate-700 hover:bg-slate-50 font-medium cursor-pointer"
                >
                  বাতিল
                </button>
                {!isEditingLocked && (!editingInvoice || isEditingDraft) && (
                  <button
                    type="button"
                    disabled={isSubmitting || products.length === 0}
                    onClick={() => submitSheet(true)}
                    className="flex items-center gap-1.5 px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-amber-300 border border-slate-700 font-bold rounded-xl shadow-sm transition disabled:opacity-50 cursor-pointer"
                  >
                    {isSubmitting && submittingMode === 'draft' ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>খসড়া সেভ হচ্ছে...</span>
                      </>
                    ) : (
                      <>
                        <Save className="w-4 h-4" />
                        <span>{isEditingDraft ? 'খসড়া আপডেট করুন' : 'খসড়া সংরক্ষণ (Draft)'}</span>
                      </>
                    )}
                  </button>
                )}
                {!isEditingLocked && (
                  <button
                    type="submit"
                    disabled={isSubmitting || products.length === 0}
                    className="flex items-center gap-2 px-5 py-2.5 bg-gradient-to-r from-amber-600 to-amber-700 hover:from-amber-500 hover:to-amber-600 text-white font-bold rounded-xl shadow-md transition disabled:opacity-50 cursor-pointer"
                  >
                    {isSubmitting && submittingMode === 'confirm' ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>সংরক্ষণ হচ্ছে...</span>
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="w-4 h-4" />
                        <span>
                          {isEditingDraft
                            ? 'কনফার্ম করুন (স্টক কাটবে)'
                            : editingInvoice
                            ? 'হালনাগাদ নিশ্চিত করুন'
                            : 'চালান কনফার্ম করুন'}
                        </span>
                      </>
                    )}
                  </button>
                )}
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
