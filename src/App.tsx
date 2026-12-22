/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useCallback } from 'react';
import { collection, onSnapshot, query, orderBy } from 'firebase/firestore';
import { db } from './firebase/config';
import {
  subscribeDemoUpdates,
  isDemoSeededFromMain,
  seedDemoDbFromMainOnce,
} from './demo/demoStore';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LoginScreen } from './components/LoginScreen';
import { UserManagementModal } from './components/UserManagementModal';
import { Navbar } from './components/Navbar';
import { Dashboard } from './components/Dashboard';
import { ProductManagement } from './components/ProductManagement';
import { InvoiceList } from './components/InvoiceList';
import { CreateInvoiceModal } from './components/CreateInvoiceModal';
import { CustomerLedger } from './components/CustomerLedger';
import { ExpenseTracker } from './components/ExpenseTracker';
import { DamageTracker } from './components/DamageTracker';
import { CommissionTracker } from './components/CommissionTracker';
import { ReportsView } from './components/ReportsView';
import { PrintInvoice } from './components/PrintInvoice';
import { DailyDispatchModal } from './components/DailyDispatchModal';
import { RGBManagement } from './components/RGBManagement';
import { ClearDataModal } from './components/ClearDataModal';
import { DiscountCommissionReport } from './components/DiscountCommissionReport';
import {
  Product,
  Invoice,
  Customer,
  Payment,
  Expense,
  DamageRecord,
  StaffCommission,
  CustomerDueRecord,
  RGBRecord,
  StockReceipt,
} from './types';
import { getProducts, getStockReceipts } from './services/productService';
import { getCustomers, getCustomerDues, getPayments } from './services/customerService';
import { getInvoices, getReturns } from './services/invoiceService';
import { getRGBRecords } from './services/rgbService';
import { getExpenses, getDamages, getCommissions } from './services/reportService';
import { Cloud, Loader2, Eye, CheckCircle2, X } from 'lucide-react';

function WarehouseApp() {
  const {
    currentUser,
    loading: authLoading,
    isAuthorized,
    isDemoMode,
    isAdmin,
    isDeliveryStaff,
    canEditBusiness,
    canViewAllTabs,
  } = useAuth();

  // Navigation State
  const [activeTab, setActiveTab] = useState('dashboard');

  // Live Cloud Firestore Data State
  const [products, setProducts] = useState<Product[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [customerDues, setCustomerDues] = useState<CustomerDueRecord[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [damages, setDamages] = useState<DamageRecord[]>([]);
  const [commissions, setCommissions] = useState<StaffCommission[]>([]);
  const [rgbRecords, setRgbRecords] = useState<RGBRecord[]>([]);
  const [stockReceipts, setStockReceipts] = useState<StockReceipt[]>([]);
  const [dataLoading, setDataLoading] = useState(false);

  // Modals State
  const [isCreateInvoiceOpen, setIsCreateInvoiceOpen] = useState(false);
  const [isDispatchModalOpen, setIsDispatchModalOpen] = useState(false);
  const [editingDeliveryInvoice, setEditingDeliveryInvoice] = useState<Invoice | null>(null);
  const [printTargetInvoice, setPrintTargetInvoice] = useState<Invoice | null>(null);
  const [isUserManagementOpen, setIsUserManagementOpen] = useState(false);
  const [isClearDataOpen, setIsClearDataOpen] = useState(false);
  const [demoSeedNotice, setDemoSeedNotice] = useState<string | null>(null);

  // Enforce tab lock for delivery_staff (RGB-only)
  useEffect(() => {
    if (isDeliveryStaff && activeTab !== 'rgb') {
      setActiveTab('rgb');
    } else if (!isDeliveryStaff && canViewAllTabs && !activeTab) {
      setActiveTab('dashboard');
    }
  }, [isDeliveryStaff, canViewAllTabs, activeTab]);

  // Role-scoped Firestore listeners & initial fetch
  useEffect(() => {
    if (!isDemoMode && (authLoading || !currentUser || !isAuthorized)) {
      setProducts([]);
      setInvoices([]);
      setCustomers([]);
      setCustomerDues([]);
      setPayments([]);
      setExpenses([]);
      setDamages([]);
      setCommissions([]);
      setRgbRecords([]);
      setStockReceipts([]);
      setDataLoading(false);
      return;
    }

    let cancelled = false;
    setDataLoading(true);

    // Clear previous mode data immediately to avoid briefly mixing Demo & Live views
    setProducts([]);
    setInvoices([]);
    setCustomers([]);
    setCustomerDues([]);
    setPayments([]);
    setExpenses([]);
    setDamages([]);
    setCommissions([]);
    setRgbRecords([]);
    setStockReceipts([]);

    const unsubs: (() => void)[] = [];

    if (!isDemoMode) {
      // Always attach RGB records listener for all authorized roles
      unsubs.push(
        onSnapshot(
          query(collection(db, 'rgb_records'), orderBy('date', 'desc')),
          (snapshot) => {
            setRgbRecords(snapshot.docs.map((d) => ({ id: d.id, ...d.data() })) as RGBRecord[]);
          },
          (error) => console.warn('RGB records sync listener:', error)
        )
      );

      // Full business collections are ONLY subscribed for Admin & Manager (never for delivery_staff)
      if (canViewAllTabs) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'products'), orderBy('name')),
          (snapshot) => {
            setProducts(snapshot.docs.map((d) => ({ id: d.id, ...d.data() })) as Product[]);
          },
          (error) => console.warn('Products sync listener:', error)
        ),
        onSnapshot(
          query(collection(db, 'invoices'), orderBy('createdAt', 'desc')),
          (snapshot) => {
            setInvoices(snapshot.docs.map((d) => ({ id: d.id, ...d.data() })) as Invoice[]);
          },
          (error) => console.warn('Invoices sync listener:', error)
        ),
        onSnapshot(
          query(collection(db, 'customers'), orderBy('name')),
          (snapshot) => {
            setCustomers(snapshot.docs.map((d) => ({ id: d.id, ...d.data() })) as Customer[]);
          },
          (error) => console.warn('Customers sync listener:', error)
        ),
        onSnapshot(
          query(collection(db, 'customer_dues'), orderBy('createdAt', 'desc')),
          (snapshot) => {
            setCustomerDues(snapshot.docs.map((d) => ({ id: d.id, ...d.data() })) as CustomerDueRecord[]);
          },
          (error) => console.warn('Customer dues sync listener:', error)
        ),
        onSnapshot(
          query(collection(db, 'payments'), orderBy('createdAt', 'desc')),
          (snapshot) => {
            setPayments(snapshot.docs.map((d) => ({ id: d.id, ...d.data() })) as Payment[]);
          },
          (error) => console.warn('Payments sync listener:', error)
        ),
        onSnapshot(
          query(collection(db, 'expenses'), orderBy('expenseDate', 'desc')),
          (snapshot) => {
            setExpenses(snapshot.docs.map((d) => ({ id: d.id, ...d.data() })) as Expense[]);
          },
          (error) => console.warn('Expenses sync listener:', error)
        ),
        onSnapshot(
          query(collection(db, 'damages'), orderBy('damageDate', 'desc')),
          (snapshot) => {
            setDamages(snapshot.docs.map((d) => ({ id: d.id, ...d.data() })) as DamageRecord[]);
          },
          (error) => console.warn('Damages sync listener:', error)
        ),
        onSnapshot(
          query(collection(db, 'commissions'), orderBy('createdAt', 'desc')),
          (snapshot) => {
            setCommissions(snapshot.docs.map((d) => ({ id: d.id, ...d.data() })) as StaffCommission[]);
          },
          (error) => console.warn('Commissions sync listener:', error)
        ),
        onSnapshot(
          query(collection(db, 'stock_receipts'), orderBy('createdAt', 'desc')),
          (snapshot) => {
            setStockReceipts(snapshot.docs.map((d) => ({ id: d.id, ...d.data() })) as StockReceipt[]);
          },
          (error) => console.warn('Stock receipts sync listener:', error)
        )
      );
      }
    }

    const fetchScoped = async () => {
      try {
        if (isDeliveryStaff) {
          const rgbs = await getRGBRecords();
          if (!cancelled && rgbs) setRgbRecords(rgbs);
        } else if (canViewAllTabs) {
          const shouldSeedDemoOnce = !isDemoMode && !isDemoSeededFromMain();

          const [prods, custs, dues, pays, invs, exps, dmgs, comms, rgbs, receipts, rets] = await Promise.all([
            getProducts(),
            getCustomers(),
            getCustomerDues(),
            getPayments(),
            getInvoices(),
            getExpenses(),
            getDamages(),
            getCommissions(),
            getRGBRecords(),
            getStockReceipts(),
            shouldSeedDemoOnce ? getReturns().catch(() => []) : Promise.resolve(null),
          ]);

          if (!cancelled) {
            if (prods) setProducts(prods);
            if (custs) setCustomers(custs);
            if (dues) setCustomerDues(dues);
            if (pays) setPayments(pays);
            if (invs) setInvoices(invs);
            if (exps) setExpenses(exps);
            if (dmgs) setDamages(dmgs);
            if (comms) setCommissions(comms);
            if (rgbs) setRgbRecords(rgbs);
            if (receipts) setStockReceipts(receipts);

            if (shouldSeedDemoOnce) {
              const seeded = seedDemoDbFromMainOnce({
                products: prods || [],
                stock_receipts: receipts || [],
                customers: custs || [],
                customer_dues: dues || [],
                invoices: invs || [],
                invoice_returns: rets || [],
                payments: pays || [],
                expenses: exps || [],
                damages: dmgs || [],
                commissions: comms || [],
                rgb_records: rgbs || [],
              });
              if (seeded) {
                const totalCopied =
                  (prods?.length || 0) +
                  (receipts?.length || 0) +
                  (custs?.length || 0) +
                  (dues?.length || 0) +
                  (invs?.length || 0) +
                  (rets?.length || 0) +
                  (pays?.length || 0) +
                  (exps?.length || 0) +
                  (dmgs?.length || 0) +
                  (comms?.length || 0) +
                  (rgbs?.length || 0);
                setDemoSeedNotice(
                  `মূল সিস্টেমের সম্পূর্ণ ডেটা একবারের জন্য ডেমো অ্যাকাউন্টে কপি করা হয়েছে (মোট ${totalCopied} টি রেকর্ড)। এরপর থেকে মূল ও ডেমো ডেটা সম্পূর্ণ আলাদা থাকবে।`
                );
              }
            }
          }
        }
      } catch (err) {
        console.error('Fetch error:', err);
      } finally {
        if (!cancelled) setDataLoading(false);
      }
    };

    fetchScoped();

    if (isDemoMode) {
      unsubs.push(
        subscribeDemoUpdates(() => {
          fetchScoped();
        })
      );
    }

    return () => {
      cancelled = true;
      unsubs.forEach((unsub) => unsub());
    };
  }, [authLoading, currentUser, isAuthorized, isDemoMode, canViewAllTabs, isDeliveryStaff]);

  const handleRefreshAll = useCallback(async () => {
    if (!isDemoMode && (!currentUser || !isAuthorized)) return;
    try {
      if (isDeliveryStaff) {
        const rgbs = await getRGBRecords();
        if (rgbs) setRgbRecords(rgbs);
        return;
      }

      if (canViewAllTabs) {
        const [prods, custs, dues, pays, invs, exps, dmgs, comms, rgbs, receipts] = await Promise.all([
          getProducts(),
          getCustomers(),
          getCustomerDues(),
          getPayments(),
          getInvoices(),
          getExpenses(),
          getDamages(),
          getCommissions(),
          getRGBRecords(),
          getStockReceipts(),
        ]);
        if (prods) setProducts(prods);
        if (custs) setCustomers(custs);
        if (dues) setCustomerDues(dues);
        if (pays) setPayments(pays);
        if (invs) setInvoices(invs);
        if (exps) setExpenses(exps);
        if (dmgs) setDamages(dmgs);
        if (comms) setCommissions(comms);
        if (rgbs) setRgbRecords(rgbs);
        if (receipts) setStockReceipts(receipts);
      }
    } catch (e) {
      console.error('Refresh error:', e);
    }
  }, [currentUser, isAuthorized, isDemoMode, isDeliveryStaff, canViewAllTabs]);

  // Close open modals cleanly whenever switching between Demo Mode and Live 3-user mode
  useEffect(() => {
    setIsCreateInvoiceOpen(false);
    setIsDispatchModalOpen(false);
    setEditingDeliveryInvoice(null);
    setPrintTargetInvoice(null);
    setIsUserManagementOpen(false);
    setIsClearDataOpen(false);
  }, [isDemoMode]);

  const handleOpenEditDeliveryInvoice = (invoice: Invoice) => {
    if (!canEditBusiness) return;
    setEditingDeliveryInvoice(invoice);
    setIsDispatchModalOpen(true);
  };

  if (authLoading || dataLoading) {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center text-white space-y-4">
        <div className="w-16 h-16 rounded-2xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center">
          <Loader2 className="w-8 h-8 text-amber-400 animate-spin" />
        </div>
        <div className="text-center space-y-1">
          <h2 className="text-lg font-bold text-amber-300">আয়ান এন্টারপ্রাইজ</h2>
          <p className="text-xs text-slate-400 flex items-center justify-center gap-1.5">
            <Cloud className="w-3.5 h-3.5 text-emerald-400" />{' '}
            {isDemoMode ? 'ডেমো ড্যাশবোর্ড চালু হচ্ছে...' : 'ক্লাউড ডাটাবেজ ও ইউজার অনুমতি যাচাই হচ্ছে...'}
          </p>
        </div>
      </div>
    );
  }

  if (!isDemoMode && !currentUser) {
    return <LoginScreen />;
  }

  if (!isDemoMode && !isAuthorized) {
    return <LoginScreen unauthorized />;
  }

  const effectiveTab = isDeliveryStaff ? 'rgb' : activeTab;

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col text-slate-900 font-sans">
      {/* Navigation Header */}
      <Navbar
        activeTab={effectiveTab}
        setActiveTab={(tab) => {
          if (isDeliveryStaff && tab !== 'rgb') return;
          setActiveTab(tab);
        }}
        onOpenUserManagement={() => setIsUserManagementOpen(true)}
        onOpenResetData={isAdmin ? () => setIsClearDataOpen(true) : undefined}
      />

      {/* One-time Demo Copy Confirmation Banner */}
      {demoSeedNotice && (
        <div className="bg-emerald-50 border-b border-emerald-200 px-4 py-2 text-xs text-emerald-950 print:hidden">
          <div className="max-w-7xl mx-auto flex items-center justify-between gap-2 font-semibold">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{demoSeedNotice}</span>
            </div>
            <button
              type="button"
              onClick={() => setDemoSeedNotice(null)}
              className="p-1 rounded-lg hover:bg-emerald-100 text-emerald-700 cursor-pointer shrink-0"
              aria-label="বন্ধ করুন"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Demo / Admin Notice Banner */}
      {isDemoMode ? (
        <div className="bg-amber-50 border-b border-amber-200 px-4 py-2 text-xs text-amber-950 print:hidden">
          <div className="max-w-7xl mx-auto flex items-center justify-center gap-2 font-semibold text-center">
            <Eye className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              {isDemoSeededFromMain()
                ? 'ডেমো মোড: মূল সিস্টেমের ডেটা একবার কপি করে নেওয়া হয়েছে। এখন থেকে ডেমো ও মূল ডাটাবেজ সম্পূর্ণ আলাদা—এখানে যা করবেন তা মূল সিস্টেমে যাবে না।'
                : 'ডেমো মোড: একবারের জন্য মূল ডেটা ডেমোতে কপি করতে একবার Admin বা Manager অ্যাকাউন্ট দিয়ে লগইন করুন—এরপর থেকে মূল ও ডেমো ডেটা সম্পূর্ণ আলাদা থাকবে।'}
            </span>
          </div>
        </div>
      ) : (
        isAdmin && (
          <div className="bg-sky-50 border-b border-sky-200 px-4 py-2 text-xs text-sky-900 print:hidden">
            <div className="max-w-7xl mx-auto flex items-center justify-center gap-2 font-semibold">
              <Eye className="w-4 h-4 text-sky-600 shrink-0" />
              <span>
                অ্যাডমিন মোড: আপনি সকল হিসাব, চালান, স্টক ও রিপোর্ট দেখতে পারবেন এবং প্রয়োজনে যেকোনো ডাটা ডিলিট করতে পারবেন (নতুন এন্ট্রি ও সম্পাদনা ম্যানেজার অ্যাকাউন্টের জন্য নির্ধারিত)।
              </span>
            </div>
          </div>
        )
      )}

      {/* Main Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6">
        {effectiveTab === 'dashboard' && canViewAllTabs && (
          <Dashboard
            products={products}
            invoices={invoices}
            customers={customers}
            expenses={expenses}
            damages={damages}
            onOpenCreateInvoice={() => canEditBusiness && setIsCreateInvoiceOpen(true)}
            onOpenDailyDispatch={() => {
              if (!canEditBusiness) return;
              setEditingDeliveryInvoice(null);
              setIsDispatchModalOpen(true);
            }}
            onOpenStockIn={() => setActiveTab('products')}
            onPrintInvoice={(inv) => setPrintTargetInvoice(inv)}
            setActiveTab={setActiveTab}
          />
        )}

        {effectiveTab === 'invoices' && canViewAllTabs && (
          <InvoiceList
            invoices={invoices}
            customers={customers}
            customerDues={customerDues}
            expenses={expenses}
            damages={damages}
            payments={payments}
            onOpenCreateModal={() => canEditBusiness && setIsCreateInvoiceOpen(true)}
            onOpenDispatchModal={() => {
              if (!canEditBusiness) return;
              setEditingDeliveryInvoice(null);
              setIsDispatchModalOpen(true);
            }}
            onEditDeliveryInvoice={canEditBusiness ? handleOpenEditDeliveryInvoice : undefined}
            onPrintInvoice={(inv) => setPrintTargetInvoice(inv)}
            onRefresh={handleRefreshAll}
          />
        )}

        {effectiveTab === 'products' && canViewAllTabs && (
          <ProductManagement
            products={products}
            stockReceipts={stockReceipts}
            invoices={invoices}
            onRefresh={handleRefreshAll}
          />
        )}

        {effectiveTab === 'customers' && canViewAllTabs && (
          <CustomerLedger
            customers={customers}
            payments={payments}
            customerDues={customerDues}
            invoices={invoices}
            onRefresh={handleRefreshAll}
          />
        )}

        {effectiveTab === 'rgb' && (
          <RGBManagement
            records={rgbRecords}
            customers={canViewAllTabs ? customers : []}
            invoices={canViewAllTabs ? invoices : []}
            onRefresh={handleRefreshAll}
          />
        )}

        {effectiveTab === 'expenses' && canViewAllTabs && (
          <ExpenseTracker
            expenses={expenses}
            invoices={invoices}
            onRefresh={handleRefreshAll}
          />
        )}

        {effectiveTab === 'damages' && canViewAllTabs && (
          <DamageTracker
            damages={damages}
            products={products}
            invoices={invoices}
            onRefresh={handleRefreshAll}
          />
        )}

        {effectiveTab === 'commissions' && canViewAllTabs && (
          <CommissionTracker commissions={commissions} onRefresh={handleRefreshAll} />
        )}

        {effectiveTab === 'discounts' && canViewAllTabs && (
          <DiscountCommissionReport invoices={invoices} />
        )}

        {effectiveTab === 'reports' && canViewAllTabs && <ReportsView />}
      </main>

      {/* Footer */}
      <footer className="bg-white border-t border-slate-200 py-4 mt-8 print:hidden">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
          <div className="flex items-center gap-2">
            <span className="font-bold text-slate-700">
              আয়ান এন্টারপ্রাইজ - সফট ড্রিংক ডিলারশিপ ও ডিপো
            </span>
            <span>•</span>
            <span>খাতা স্টাইল ডেলিভারি ও রিয়েল-টাইম স্টক লেজার</span>
          </div>

          <div className="flex items-center gap-3">
            <span className="flex items-center gap-1 text-emerald-700 font-medium">
              <Cloud className="w-3.5 h-3.5" /> {isDemoMode ? 'স্থানীয় ডেমো স্টোরেজ' : 'রিয়েল-টাইম ক্লাউড সিঙ্ক'}
            </span>
            <span>•</span>
            <span>মুদ্রা: BDT (৳) | একক: কার্টন ও বোতল</span>
          </div>
        </div>
      </footer>

      {/* Manager-Only Write Modals */}
      {canEditBusiness && (
        <>
          <CreateInvoiceModal
            isOpen={isCreateInvoiceOpen}
            onClose={() => setIsCreateInvoiceOpen(false)}
            products={products}
            customers={customers}
            onInvoiceCreated={() => {
              handleRefreshAll();
            }}
            onCustomerCreated={() => {
              handleRefreshAll();
            }}
            onPrintRequest={(inv) => {
              setPrintTargetInvoice(inv);
            }}
          />

          <DailyDispatchModal
            isOpen={isDispatchModalOpen}
            onClose={() => {
              setIsDispatchModalOpen(false);
              setEditingDeliveryInvoice(null);
            }}
            products={products}
            customers={customers}
            invoices={invoices}
            damages={damages}
            expenses={expenses}
            payments={payments}
            customerDues={customerDues}
            editingInvoice={editingDeliveryInvoice}
            onDispatchCreated={() => {
              handleRefreshAll();
            }}
            onPrintRequest={(inv) => {
              setPrintTargetInvoice(inv);
            }}
          />
        </>
      )}

      {/* Printable Invoice Modal (Accessible to Admin & Manager) */}
      {canViewAllTabs && (
        <PrintInvoice
          invoice={printTargetInvoice}
          invoices={invoices}
          expenses={expenses}
          damages={damages}
          payments={payments}
          onClose={() => setPrintTargetInvoice(null)}
        />
      )}

      {/* 3-User Role Setup Modal (Root Owner Only) */}
      <UserManagementModal
        isOpen={isUserManagementOpen}
        onClose={() => setIsUserManagementOpen(false)}
      />

      {/* Admin-Only 3-Warning Data Reset Modal */}
      {isAdmin && (
        <ClearDataModal
          isOpen={isClearDataOpen}
          onClose={() => setIsClearDataOpen(false)}
          onRefreshAll={handleRefreshAll}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <WarehouseApp />
      </AuthProvider>
    </ErrorBoundary>
  );
}
