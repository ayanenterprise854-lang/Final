export type UserRole = 'admin' | 'manager' | 'delivery_staff';

export interface RoleAssignment {
  email: string;
  role: UserRole;
  displayName: string;
  updatedAt: string;
  updatedBy: string;
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  phone?: string;
}

export interface Product {
  id: string;
  productCode?: string; // e.g. PRD-001
  productCodeEdited?: boolean; // একবার এডিট হয়ে গেলে লক হবে
  name: string;
  brand: string; // e.g. Coca-Cola, PepsiCo, Akij, Pran
  sizeVariant: string; // e.g. ২৫০ মি.লি., ৫০০ মি.লি., ১ লিটার, ২ লিটার
  bottlesPerCarton: number; // e.g. 24 or 12
  costPrice: number; // Documented WAC (ভারিত গড় ক্রয়মূল্য per carton)
  salePrice: number; // বিক্রয়মূল্য per carton
  stockCartons: number; // বর্তমান স্টক (কার্টন)
  minAlertStock: number; // স্টক সতর্কতা মাত্রা
  createdAt: string;
  updatedAt: string;
}

export interface StockReceiptItem {
  productId: string;
  productName: string;
  cartonQty: number;
  unitCost: number;
  totalCost: number;
}

export interface StockReceipt {
  id: string;
  supplierName: string; // e.g. কোকাকোলা বাংলাদেশ বেভারেজেস
  invoiceRef: string;
  receiptDate: string;
  items: StockReceiptItem[];
  totalCost: number;
  note?: string;
  status?: 'pending' | 'approved' | 'rejected';
  createdBy: string;
  createdByEmail?: string;
  createdAt: string;
  approvedBy?: string;
  approvedAt?: string;
  rejectionReason?: string;
}

export interface Customer {
  id: string;
  name: string;
  shopName: string;
  phone: string;
  address: string;
  dueBalance: number; // বর্তমান বাকী (BDT)
  totalBilled: number;
  totalPaid: number;
  createdAt: string;
  updatedAt: string;
}

export type DiscountType = 'percentage' | 'fixed';

export interface InvoiceItem {
  productId: string;
  productCode?: string;
  productName: string;
  brand: string;
  sizeVariant: string;
  deliveryQty?: number; // সকালের ডেলিভারি লোড কার্টন
  returnQty?: number; // বিকালের ফেরত কার্টন
  cartonQty: number; // প্রকৃত বিক্রি কার্টন (deliveryQty - returnQty)
  unitPrice: number; // প্রতি কার্টন বিক্রয়মূল্য / দর
  unitCost: number; // প্রতি কার্টন ক্রয়মূল্য (COGS এর জন্য সংরক্ষিত)
  discountType: DiscountType; // 'percentage' | 'fixed'
  discountValue: number; // কমিশন হার বা পরিমাণ (e.g. 8% or 10 BDT)
  lineGross: number; // cartonQty * unitPrice
  lineDiscount: number; // total discount / commission on this line
  lineNet: number; // lineGross - lineDiscount
  returnedQty?: number; // ইতিমধ্যে কত কার্টন ফেরত নেওয়া হয়েছে
}

export interface InlineInvoiceReturn {
  productId: string;
  productName: string;
  cartonQty: number;
  loosePieces: number;
  unitPrice: number;
  condition: 'good' | 'damaged';
  lineCredit: number;
}

export interface CustomerDueRecord {
  id: string;
  customerId: string;
  customerName: string;
  customerShop: string;
  invoiceId?: string; // সংযুক্ত ডেলিভারি চালান
  invoiceNumber?: string;
  amount: number; // বাকী টাকা
  dueDate: string;
  note?: string;
  recordedBy: string;
  createdAt: string;
}

export interface DeliverySheetCustomerDueInput {
  id?: string;
  customerId?: string;
  shopName: string;
  name?: string;
  phone?: string;
  amount: number;
  note?: string;
}

export interface DeliverySheetExpenseInput {
  id?: string;
  category: ExpenseCategory;
  categoryBangla: string;
  amount: number;
  description: string;
}

export interface DeliverySheetDamageInput {
  id?: string;
  productId: string;
  productName: string;
  shopName?: string;
  piecesCount: number;
  cartonQty: number;
  unitPieceCost: number;
  lossCost: number;
  reason?: string;
}

export interface Invoice {
  id: string;
  invoiceNumber: string; // e.g. INV-20261022-001
  deliveryDate?: string; // ডেলিভারি তারিখ (e.g. 2026-10-22)
  vanName?: string; // ভ্যান নং বা চালকের নাম
  isDailyDispatch?: boolean; // খাতা স্টাইল দৈনিক ডেলিভারি চালান কিনা
  customerId: string;
  customerName: string;
  customerShop: string;
  customerPhone: string;
  isCustomCustomer?: boolean;
  items: InvoiceItem[];
  inlineReturns?: InlineInvoiceReturn[];
  inlineReturnCredit?: number; // চালানে তাৎক্ষণিক ফেরত পণ্যের ক্রেডিট সমন্বয়
  grossTotal: number; // মোট গ্রস / মোট বিল (ছাড়ের পূর্বে)
  totalDiscount: number; // মোট কমিশন / ছাড়
  totalCommission?: number; // মোট কমিশন
  netTotal: number; // নিট বিক্রয়মূল্য (grossTotal - totalDiscount - inlineReturnCredit)
  damageDeduction?: number; // ড্যামেজ রেকর্ড হতে সরাসরি বিয়োগ
  expenseDeduction?: number; // পরিচালন খরচ হতে সরাসরি বিয়োগ
  rgbDepositReceived?: number; // RGB বোতল জামানত গ্রহণ (চালালের সাথে + যোগ হবে)
  rgbDepositRefunded?: number; // RGB বোতল জামানত ফেরত (চালান থেকে - বাদ যাবে)
  rgbDepositNote?: string; // RGB জামানত বিবরণ / দোকানের নাম
  customerDuesTotal?: number; // বাকি খাতা হতে মোট বাকি
  paidAmount: number; // নগদ জমা / আদায়
  dueAmount: number; // অবশিষ্ট বাকি (netTotal - paidAmount)
  deliveryStaffId?: string;
  deliveryStaffName?: string;
  commissionAmount: number;
  status: 'paid' | 'partial' | 'unpaid' | 'returned' | 'draft';
  isDraft?: boolean; // খসড়া চালান কিনা (স্টক/পেমেন্ট কাটা হয়নি)
  confirmedAt?: string; // কনফার্ম হওয়ার সময় (২৪ ঘন্টা এডিট লকের জন্য)
  draftDamages?: DeliverySheetDamageInput[]; // খসড়া অবস্থায় সংরক্ষিত ড্যামেজ তালিকা
  returnCount: number; // মোট ফেরত কার্টন সংখ্যা
  returnTotalCredit: number; // পরবর্তী ফেরত ক্রেডিট সমন্বয়
  netAfterReturns: number; // চূড়ান্ত নিট বিক্রয়
  note?: string;
  createdAt: string;
  createdBy: string;
  updatedAt?: string;
}

export interface ReturnItem {
  productId: string;
  productName: string;
  cartonQty: number;
  unitPrice: number; // মূল ইনভয়েসের ইউনিট প্রাইস
  discountType: DiscountType;
  discountValue: number;
  netUnitPrice: number; // ইউনিট প্রাইস বিয়োগ ডিসকাউন্ট প্রতি ইউনিট
  lineCredit: number; // cartonQty * netUnitPrice
  condition: 'good' | 'damaged'; // good = বৃদ্ধি পাবে গুদাম স্টক; damaged = বৃদ্ধি পাবে ড্যামেজ স্টক
}

export interface InvoiceReturn {
  id: string;
  returnNumber: string;
  invoiceId: string;
  invoiceNumber: string;
  customerId: string;
  customerName: string;
  returnDate: string;
  items: ReturnItem[];
  totalCredit: number;
  refundMethod: 'adjust_due' | 'cash_refund';
  note?: string;
  createdBy: string;
  createdAt: string;
}

export interface Payment {
  id: string;
  customerId: string;
  customerName: string;
  customerShop: string;
  invoiceId?: string;
  amount: number;
  paymentMethod: 'cash' | 'bkash' | 'nagad' | 'bank';
  note?: string;
  collectedBy: string;
  createdAt: string;
}

export type ExpenseCategory =
  | 'fuel'
  | 'rent'
  | 'salary'
  | 'entertainment'
  | 'utility'
  | 'maintenance'
  | 'other';

export interface Expense {
  id: string;
  invoiceId?: string; // সংযুক্ত ডেলিভারি চালান আইডি
  invoiceNumber?: string; // সংযুক্ত ডেলিভারি চালান নম্বর
  category: ExpenseCategory;
  categoryBangla: string;
  amount: number;
  description: string;
  expenseDate: string;
  recordedBy: string;
  createdAt: string;
}

export interface DamageRecord {
  id: string;
  invoiceId?: string; // সংযুক্ত ডেলিভারি চালান আইডি
  invoiceNumber?: string; // সংযুক্ত ডেলিভারি চালান নম্বর
  productId: string;
  productName: string;
  shopName?: string; // যে দোকান থেকে ড্যামেজ আনা হলো
  cartonQty: number; // কার্টন সংখ্যা
  piecesCount: number; // পিস বা বোতল সংখ্যা
  unitPieceCost: number; // এক পিসের দাম (৳)
  unitCost: number; // প্রতি কার্টনের দাম (৳)
  lossCost: number; // মোট ক্ষতির পরিমাণ (দোকান থেকে আনা ড্যামেজের মোট টাকা)
  reason: string;
  damageDate: string;
  source: 'warehouse' | 'customer_return' | 'transit';
  recordedBy: string;
  createdAt: string;
}

export interface StaffCommission {
  id: string;
  staffId: string;
  staffName: string;
  invoiceId: string;
  invoiceNumber: string;
  cartonCount: number;
  ratePerCarton: number;
  totalCommission: number;
  status: 'earned' | 'paid';
  createdAt: string;
}

export interface ProfitLossReport {
  period: string;
  grossSales: number; // মোট গ্রস বিক্রয়
  totalDiscounts: number; // মোট ছাড়
  returnCredits: number; // মোট ফেরত ক্রেডিট
  netSales: number; // নিট বিক্রয় = grossSales - totalDiscounts - returnCredits
  cogs: number; // বিক্রীত পণ্যের ভারিত গড় ক্রয়মূল্য (WAC অনুযায়ী)
  grossProfit: number; // মোট লাভ = netSales - cogs
  operatingExpenses: number; // মোট খরচ
  damageLosses: number; // মোট ড্যামেজ ক্ষতি
  staffCommissions: number; // এসআর কমিশন
  netProfit: number; // নিট পরিচালন লাভ = grossProfit - (operatingExpenses + damageLosses + staffCommissions)
  costingMethodNote: string; // ভারিত গড় ব্যয় (WAC) পদ্ধতি বিবরণী
}

export interface RGBRecord {
  id: string;
  customerId: string;
  customerShop: string;
  customerName: string;
  customerPhone?: string;
  isCustomCustomer?: boolean;
  action: 'give' | 'return'; // 'give' = দোকানে কাচের বোতল দেওয়া, 'return' = দোকান থেকে ফেরত নেওয়া
  bottleType: string; // e.g. ২৫০ মি.লি. কাচের বোতল (২৪ পিস কেস)
  cases: number; // কেস সংখ্যা
  looseBottles?: number; // অতিরিক্ত খুচরা বোতল
  depositAmount?: number; // কাচের খালি বোতলে জামানতের সিস্টেম: কত টাকা জামানত দেওয়া/নেওয়া হয়েছে (৳)
  depositRefund?: number; // কাচের খালি বোতলে জামানতের সিস্টেম: কত টাকা জামানত ফেরত দেওয়া/পাওয়া হয়েছে (৳)
  date: string;
  invoiceId?: string;
  invoiceNumber?: string;
  note?: string;
  recordedBy: string;
  createdAt: string;
}

export interface RGBShopSummary {
  customerId: string;
  shopName: string;
  ownerName: string;
  phone: string;
  address?: string;
  isCustomCustomer?: boolean;
  totalCasesGiven: number; // মোট সরবরাহকৃত কেস
  totalCasesReturned: number; // মোট ফেরত পাওয়া কেস
  balanceCases: number; // ধনাত্মক = দোকানদারের কাছে পাওয়া যাবে, ঋণাত্মক = দোকানদার বোতল পাবে
  status: 'due' | 'settled' | 'shop_receivable'; // due = দোকানদারের কাছে পাওয়া যাবে (রেড), shop_receivable = দোকানদার বোতল পাবে (নীল), settled = পরিশোধিত (গ্রিন)
  totalDepositGiven: number; // মোট জামানত টাকা
  totalDepositRefunded: number; // মোট ফেরত জামানত টাকা
  balanceDeposit: number; // অবশিষ্ট জামানত (টাকা)
  depositStatus: 'due' | 'settled'; // due = জামানত বাকি (রেড), settled = ক্লিয়ার (গ্রিন)
  lastTransactionDate: string;
}
