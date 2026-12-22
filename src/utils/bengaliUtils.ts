// Utility functions for Bengali formatting and soft drink warehouse calculations

const bengaliDigits = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

export function toBengaliNumber(num: number | string | null | undefined): string {
  if (num === null || num === undefined) return '০';
  const numStr = typeof num === 'number' ? num.toLocaleString('en-US') : String(num);
  return numStr.replace(/\d/g, (d) => bengaliDigits[parseInt(d, 10)]);
}

export function formatBDT(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || isNaN(amount)) return '৳ ০';
  const rounded = Math.round(amount * 100) / 100;
  const parts = rounded.toFixed(rounded % 1 === 0 ? 0 : 2).split('.');
  const intPartFormatted = parseInt(parts[0], 10).toLocaleString('en-US');
  const bdtInt = intPartFormatted.replace(/\d/g, (d) => bengaliDigits[parseInt(d, 10)]);
  if (parts.length > 1) {
    const bdtDec = parts[1].replace(/\d/g, (d) => bengaliDigits[parseInt(d, 10)]);
    return `৳ ${bdtInt}.${bdtDec}`;
  }
  return `৳ ${bdtInt}`;
}

export function formatCartons(cartons: number | null | undefined): string {
  return `${toBengaliNumber(cartons || 0)} কার্টন`;
}

/**
 * Returns local YYYY-MM-DD date string without UTC timezone shift
 */
export function getLocalISODate(dateInput: Date = new Date()): string {
  const year = dateInput.getFullYear();
  const month = String(dateInput.getMonth() + 1).padStart(2, '0');
  const day = String(dateInput.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Safely parses either a YYYY-MM-DD date string (in local time) or a full ISO timestamp
 */
export function parseLocalDate(dateInput: string | Date): Date {
  if (dateInput instanceof Date) return dateInput;
  const trimmed = String(dateInput).trim();
  const dateOnlyMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (dateOnlyMatch) {
    const y = parseInt(dateOnlyMatch[1], 10);
    const m = parseInt(dateOnlyMatch[2], 10) - 1;
    const d = parseInt(dateOnlyMatch[3], 10);
    return new Date(y, m, d);
  }
  return new Date(trimmed);
}

export function formatBengaliDate(dateInput: string | Date | null | undefined): string {
  if (!dateInput) return '';
  const isDateOnly = typeof dateInput === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateInput.trim());
  const d = parseLocalDate(dateInput);
  if (isNaN(d.getTime())) return String(dateInput);

  const months = [
    'জানুয়ারি',
    'ফেব্রুয়ারি',
    'মার্চ',
    'এপ্রিল',
    'মে',
    'জুন',
    'জুলাই',
    'আগস্ট',
    'সেপ্টেম্বর',
    'অক্টোবর',
    'নভেম্বর',
    'ডিসেম্বর',
  ];

  const day = toBengaliNumber(d.getDate());
  const month = months[d.getMonth()];
  const year = toBengaliNumber(d.getFullYear());

  if (isDateOnly) {
    return `${day} ${month}, ${year}`;
  }

  let hours = d.getHours();
  const minutes = toBengaliNumber(d.getMinutes().toString().padStart(2, '0'));
  const ampm = hours >= 12 ? 'বিকাল/রাত' : 'সকাল';
  hours = hours % 12;
  hours = hours ? hours : 12;
  const bHours = toBengaliNumber(hours);

  return `${day} ${month}, ${year} (${ampm} ${bHours}:${minutes})`;
}

export function formatShortDate(dateInput: string | Date | null | undefined): string {
  if (!dateInput) return '';
  const d = parseLocalDate(dateInput);
  if (isNaN(d.getTime())) return String(dateInput);
  const day = toBengaliNumber(d.getDate().toString().padStart(2, '0'));
  const month = toBengaliNumber((d.getMonth() + 1).toString().padStart(2, '0'));
  const year = toBengaliNumber(d.getFullYear());
  return `${day}/${month}/${year}`;
}

export const ROLE_LABELS: Record<string, { label: string; shortLabel: string; badgeClass: string }> = {
  admin: {
    label: 'অ্যাডমিন (শুধু দর্শন)',
    shortLabel: 'অ্যাডমিন (View Only)',
    badgeClass: 'bg-sky-500/20 text-sky-200 border-sky-400/40',
  },
  manager: {
    label: 'ম্যানেজার (সম্পূর্ণ নিয়ন্ত্রণ)',
    shortLabel: 'ম্যানেজার (Full)',
    badgeClass: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40',
  },
  delivery_staff: {
    label: 'ডেলিভারি ম্যান (শুধু RGB এন্ট্রি)',
    shortLabel: 'ডেলিভারি ম্যান (RGB)',
    badgeClass: 'bg-amber-500/20 text-amber-200 border-amber-400/40',
  },
};

export const EXPENSE_CATEGORIES: { key: string; label: string }[] = [
  { key: 'fuel', label: 'গাড়ির জ্বালানি (সিএনজি/ডিজেল)' },
  { key: 'rent', label: 'গুদাম / ডিপো ভাড়া' },
  { key: 'salary', label: 'কর্মচারী ও শ্রমিকের বেতন' },
  { key: 'utility', label: 'বিদ্যুৎ ও পানি বিল' },
  { key: 'entertainment', label: 'চা-নাস্তা ও আপ্যায়ন' },
  { key: 'maintenance', label: 'গাড়ি ও গুদাম রক্ষণাবেক্ষণ' },
  { key: 'other', label: 'বিবিধ খরচ' },
];

export const EDIT_LOCK_HOURS = 24;
const EDIT_LOCK_MS = EDIT_LOCK_HOURS * 60 * 60 * 1000;

/**
 * Finds the next sequential product code (e.g., PRD-001, PRD-002...)
 */
export function generateNextProductCode(
  products: { productCode?: string }[]
): string {
  let maxNum = 0;
  for (const p of products) {
    const code = (p.productCode || '').trim().toUpperCase();
    const match = /^PRD-(\d+)$/.exec(code);
    if (match) {
      const n = parseInt(match[1], 10);
      if (n > maxNum) maxNum = n;
    }
  }
  return `PRD-${String(maxNum + 1).padStart(3, '0')}`;
}

/**
 * Returns the product's code if stored, otherwise a deterministic fallback code.
 */
export function getDisplayProductCode(
  product: { productCode?: string; id?: string } | undefined | null,
  fallbackIndex?: number
): string {
  if (!product) return '';
  if (product.productCode && product.productCode.trim()) {
    return product.productCode.trim().toUpperCase();
  }
  if (typeof fallbackIndex === 'number' && fallbackIndex >= 0) {
    return `PRD-${String(fallbackIndex + 1).padStart(3, '0')}`;
  }
  return '';
}

/**
 * Returns true if an invoice is still saved as a draft (not confirmed).
 */
export function isInvoiceDraft(
  inv: { isDraft?: boolean; status?: string } | undefined | null
): boolean {
  if (!inv) return false;
  return Boolean(inv.isDraft || inv.status === 'draft');
}

/**
 * Returns true when a confirmed invoice is older than 24 hours and can no longer be edited.
 * Draft invoices are never locked.
 */
export function isInvoiceEditLocked(
  inv: { isDraft?: boolean; status?: string; confirmedAt?: string; createdAt?: string } | undefined | null
): boolean {
  if (!inv || isInvoiceDraft(inv)) return false;
  const baseTs = inv.confirmedAt || inv.createdAt;
  if (!baseTs) return false;
  const ts = new Date(baseTs).getTime();
  if (isNaN(ts)) return false;
  return Date.now() - ts >= EDIT_LOCK_MS;
}

/**
 * Returns a Bengali label for how much edit time remains on a confirmed invoice (e.g., "১৮ ঘণ্টা ৩০ মিনিট বাকি").
 * Returns null if draft or already locked.
 */
export function getInvoiceRemainingEditLabel(
  inv: { isDraft?: boolean; status?: string; confirmedAt?: string; createdAt?: string } | undefined | null
): string | null {
  if (!inv || isInvoiceDraft(inv)) return null;
  const baseTs = inv.confirmedAt || inv.createdAt;
  if (!baseTs) return null;
  const ts = new Date(baseTs).getTime();
  if (isNaN(ts)) return null;
  const remainingMs = EDIT_LOCK_MS - (Date.now() - ts);
  if (remainingMs <= 0) return null;
  const totalMinutes = Math.ceil(remainingMs / (60 * 1000));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0 && minutes > 0) {
    return `${toBengaliNumber(hours)} ঘণ্টা ${toBengaliNumber(minutes)} মিনিট বাকি`;
  }
  if (hours > 0) {
    return `${toBengaliNumber(hours)} ঘণ্টা বাকি`;
  }
  return `${toBengaliNumber(minutes)} মিনিট বাকি`;
}

/**
 * Generates an array of YYYY-MM-DD strings from startDate up to endDate (inclusive).
 */
export function getDateRangeList(startDate: string, endDate: string): string[] {
  const result: string[] = [];
  const start = parseLocalDate(startDate);
  const end = parseLocalDate(endDate);
  if (isNaN(start.getTime()) || isNaN(end.getTime()) || start > end) return result;
  const cursor = new Date(start.getFullYear(), start.getMonth(), start.getDate());
  const limitDate = new Date(end.getFullYear(), end.getMonth(), end.getDate());
  let guard = 0;
  while (cursor <= limitDate && guard < 400) {
    result.push(getLocalISODate(cursor));
    cursor.setDate(cursor.getDate() + 1);
    guard += 1;
  }
  return result;
}

