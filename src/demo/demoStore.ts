import {
  Product,
  StockReceipt,
  Customer,
  CustomerDueRecord,
  Invoice,
  InvoiceReturn,
  Payment,
  Expense,
  DamageRecord,
  StaffCommission,
  RGBRecord,
} from '../types';

/**
 * Dynamic Demo Mode flag (backed by sessionStorage so page refreshes preserve the active choice).
 * Default is FALSE so the standard 3-user Firebase login (Admin, Manager, DSR) always loads first.
 * When the user clicks "Demo User" on the login screen:
 * - No email or Google login is required and all roles are unified into one full-access user.
 * - All data is stored strictly inside browser localStorage (never touching live Firestore).
 */
export const DEMO_SESSION_KEY = 'ayan_enterprise_demo_active';

function readInitialDemoFlag(): boolean {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      return window.sessionStorage.getItem(DEMO_SESSION_KEY) === 'true';
    }
  } catch {
    // Ignore storage access errors
  }
  return false;
}

export let DEMO_MODE = readInitialDemoFlag();

export function isDemoModeActive(): boolean {
  return DEMO_MODE;
}

export function setDemoModeActive(active: boolean): void {
  DEMO_MODE = active;
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      if (active) {
        window.sessionStorage.setItem(DEMO_SESSION_KEY, 'true');
      } else {
        window.sessionStorage.removeItem(DEMO_SESSION_KEY);
      }
    }
  } catch {
    // Ignore storage access errors
  }
}

export const DEMO_STORAGE_KEY = 'ayan_enterprise_demo_db_v1';

export interface DemoDatabase {
  products: Product[];
  stock_receipts: StockReceipt[];
  customers: Customer[];
  customer_dues: CustomerDueRecord[];
  invoices: Invoice[];
  invoice_returns: InvoiceReturn[];
  payments: Payment[];
  expenses: Expense[];
  damages: DamageRecord[];
  commissions: StaffCommission[];
  rgb_records: RGBRecord[];
}

export type DemoCollectionName = keyof DemoDatabase;

const ALL_COLLECTIONS: DemoCollectionName[] = [
  'products',
  'stock_receipts',
  'customers',
  'customer_dues',
  'invoices',
  'invoice_returns',
  'payments',
  'expenses',
  'damages',
  'commissions',
  'rgb_records',
];

function createEmptyDb(): DemoDatabase {
  return {
    products: [],
    stock_receipts: [],
    customers: [],
    customer_dues: [],
    invoices: [],
    invoice_returns: [],
    payments: [],
    expenses: [],
    damages: [],
    commissions: [],
    rgb_records: [],
  };
}

let memoryFallbackDb: DemoDatabase | null = null;
const listeners = new Set<() => void>();

function notifyListeners() {
  listeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // Ignore individual subscriber errors
    }
  });
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === DEMO_STORAGE_KEY) {
      notifyListeners();
    }
  });
}

export function subscribeDemoUpdates(callback: () => void): () => void {
  listeners.add(callback);
  return () => {
    listeners.delete(callback);
  };
}

export function readDemoDb(): DemoDatabase {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(DEMO_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<DemoDatabase>;
        const base = createEmptyDb();
        for (const name of ALL_COLLECTIONS) {
          if (Array.isArray(parsed[name])) {
            (base as any)[name] = parsed[name];
          }
        }
        return base;
      }
    }
  } catch {
    // Fallback to in-memory copy if storage is unavailable
  }
  if (!memoryFallbackDb) {
    memoryFallbackDb = createEmptyDb();
  }
  return memoryFallbackDb;
}

export function writeDemoDb(dbData: DemoDatabase): void {
  memoryFallbackDb = dbData;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(dbData));
    }
  } catch {
    // Non-fatal in restricted storage environments
  }
  notifyListeners();
}

export function readDemoCollection<K extends DemoCollectionName>(
  name: K
): DemoDatabase[K] {
  const data = readDemoDb();
  return [...data[name]] as DemoDatabase[K];
}

export function writeDemoCollection<K extends DemoCollectionName>(
  name: K,
  items: DemoDatabase[K]
): void {
  const data = readDemoDb();
  data[name] = [...items] as DemoDatabase[K];
  writeDemoDb(data);
}

export function mutateDemoDb<T>(mutator: (dbData: DemoDatabase) => T): T {
  const data = readDemoDb();
  const result = mutator(data);
  writeDemoDb(data);
  return result;
}

export function generateDemoId(prefix: string = 'demo'): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${rand}`;
}

export const DEMO_SEEDED_KEY = 'ayan_enterprise_demo_seeded_from_main_v1';

export function isDemoSeededFromMain(): boolean {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem(DEMO_SEEDED_KEY) === 'true';
    }
  } catch {
    // Ignore storage access errors
  }
  return false;
}

/**
 * Copies a full snapshot of the main Firestore database into Demo localStorage EXACTLY ONCE.
 * Once seeded, DEMO_SEEDED_KEY remains permanently 'true' so main and demo data stay
 * completely independent forever (even after resetting demo data).
 */
export function seedDemoDbFromMainOnce(snapshot: DemoDatabase): boolean {
  if (isDemoSeededFromMain()) {
    return false;
  }
  const cleanCopy = createEmptyDb();
  for (const name of ALL_COLLECTIONS) {
    if (Array.isArray(snapshot[name])) {
      (cleanCopy as any)[name] = JSON.parse(JSON.stringify(snapshot[name]));
    }
  }
  writeDemoDb(cleanCopy);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(DEMO_SEEDED_KEY, 'true');
    }
  } catch {
    // Ignore storage access errors
  }
  return true;
}

export function clearDemoDatabase(): Record<string, number> {
  const current = readDemoDb();
  const deletedCounts: Record<string, number> = {};
  for (const name of ALL_COLLECTIONS) {
    deletedCounts[name] = current[name].length;
  }
  // Note: intentionally preserves DEMO_SEEDED_KEY so main data is never auto-copied again
  writeDemoDb(createEmptyDb());
  return deletedCounts;
}
