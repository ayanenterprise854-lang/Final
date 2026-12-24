import {
  collection,
  doc,
  getDocs,
  getDoc,
  setDoc,
  updateDoc,
  runTransaction,
  query,
  orderBy,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase/config';
import { Customer, Payment, CustomerDueRecord } from '../types';
import { clampStr, nonNegRound2, isLocalValidationError } from '../utils/bengaliUtils';
import { buildPermissionDiag, ALLOWED_KEYS, WriteDiagPayload } from '../utils/firestoreDiag';
import {
  DEMO_MODE,
  readDemoCollection,
  mutateDemoDb,
  generateDemoId,
} from '../demo/demoStore';

const CUSTOMERS_COLLECTION = 'customers';
const PAYMENTS_COLLECTION = 'payments';
const CUSTOMER_DUES_COLLECTION = 'customer_dues';

export async function getCustomers(): Promise<Customer[]> {
  if (DEMO_MODE) {
    return readDemoCollection('customers').sort((a, b) => a.name.localeCompare(b.name));
  }
  try {
    const q = query(collection(db, CUSTOMERS_COLLECTION), orderBy('name'));
    const snapshot = await getDocs(q);
    return snapshot.docs.map((docSnap) => ({
      id: docSnap.id,
      ...docSnap.data(),
    })) as Customer[];
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, CUSTOMERS_COLLECTION);
  }
}

export async function getCustomer(customerId: string): Promise<Customer | null> {
  if (DEMO_MODE) {
    return readDemoCollection('customers').find((c) => c.id === customerId) || null;
  }
  try {
    const snap = await getDoc(doc(db, CUSTOMERS_COLLECTION, customerId));
    if (snap.exists()) {
      return { id: snap.id, ...snap.data() } as Customer;
    }
    return null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `${CUSTOMERS_COLLECTION}/${customerId}`);
  }
}

export async function addCustomer(
  data: Omit<Customer, 'id' | 'createdAt' | 'updatedAt' | 'totalBilled' | 'totalPaid' | 'dueBalance'> & {
    initialDue?: number;
  }
): Promise<Customer> {
  if (DEMO_MODE) {
    return mutateDemoDb((dbData) => {
      const now = new Date().toISOString();
      const newCustomer: Customer = {
        id: generateDemoId('cust'),
        name: (data.name || '').trim() || (data.shopName || '').trim() || 'দোকানদার',
        shopName: (data.shopName || '').trim() || 'সাধারণ দোকান',
        phone: (data.phone || '').trim(),
        address: (data.address || '').trim(),
        dueBalance: Number(data.initialDue) || 0,
        totalBilled: Number(data.initialDue) || 0,
        totalPaid: 0,
        createdAt: now,
        updatedAt: now,
      };
      dbData.customers.push(newCustomer);
      return newCustomer;
    });
  }
  try {
    const customerRef = doc(collection(db, CUSTOMERS_COLLECTION));
    const now = new Date().toISOString();
    const initialDue = nonNegRound2(data.initialDue);
    const resolvedShop = clampStr(data.shopName, 120) || 'সাধারণ দোকান';
    const resolvedName = clampStr(data.name, 100) || clampStr(resolvedShop, 100) || 'দোকানদার';
    const newCustomer: Customer = {
      id: customerRef.id,
      name: resolvedName,
      shopName: resolvedShop,
      phone: clampStr(data.phone, 30),
      address: clampStr(data.address, 200),
      dueBalance: initialDue,
      totalBilled: initialDue,
      totalPaid: 0,
      createdAt: now,
      updatedAt: now,
    };
    await setDoc(customerRef, newCustomer);
    return newCustomer;
  } catch (err) {
    if (isLocalValidationError(err)) throw err;
    handleFirestoreError(err, OperationType.CREATE, CUSTOMERS_COLLECTION);
  }
}

export async function updateCustomer(
  customerId: string,
  updates: Partial<Omit<Customer, 'id' | 'createdAt'>>
): Promise<void> {
  if (DEMO_MODE) {
    mutateDemoDb((dbData) => {
      const idx = dbData.customers.findIndex((c) => c.id === customerId);
      if (idx === -1) throw new Error('দোকানদার / কাস্টমার পাওয়া যায়নি');
      dbData.customers[idx] = {
        ...dbData.customers[idx],
        ...updates,
        updatedAt: new Date().toISOString(),
      };
    });
    return;
  }
  try {
    const customerRef = doc(db, CUSTOMERS_COLLECTION, customerId);
    const sanitized: Record<string, unknown> = {
      updatedAt: new Date().toISOString(),
    };
    if (updates.name !== undefined) sanitized.name = clampStr(updates.name, 100) || 'দোকানদার';
    if (updates.shopName !== undefined) sanitized.shopName = clampStr(updates.shopName, 120) || 'সাধারণ দোকান';
    if (updates.phone !== undefined) sanitized.phone = clampStr(updates.phone, 30);
    if (updates.address !== undefined) sanitized.address = clampStr(updates.address, 200);
    if (updates.dueBalance !== undefined) sanitized.dueBalance = nonNegRound2(updates.dueBalance);
    if (updates.totalBilled !== undefined) sanitized.totalBilled = nonNegRound2(updates.totalBilled);
    if (updates.totalPaid !== undefined) sanitized.totalPaid = nonNegRound2(updates.totalPaid);
    await updateDoc(customerRef, sanitized);
  } catch (err) {
    if (isLocalValidationError(err)) throw err;
    handleFirestoreError(err, OperationType.UPDATE, `${CUSTOMERS_COLLECTION}/${customerId}`);
  }
}

export async function deleteCustomer(customerId: string): Promise<void> {
  if (DEMO_MODE) {
    mutateDemoDb((dbData) => {
      dbData.customers = dbData.customers.filter((c) => c.id !== customerId);
    });
    return;
  }
  try {
    await runTransaction(db, async (transaction) => {
      const custRef = doc(db, CUSTOMERS_COLLECTION, customerId);
      const custSnap = await transaction.get(custRef);
      if (!custSnap.exists()) return;
      transaction.delete(custRef);
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `${CUSTOMERS_COLLECTION}/${customerId}`);
  }
}

/**
 * Record cash collection / payment from customer and atomically adjust outstanding due
 */
const VALID_PAYMENT_METHODS = ['cash', 'bkash', 'nagad', 'bank'] as const;

export async function recordPayment(
  customerId: string,
  amount: number,
  paymentMethod: 'cash' | 'bkash' | 'nagad' | 'bank',
  note: string,
  collectedBy: string,
  invoiceId?: string
): Promise<Payment> {
  const cleanAmount = Math.round((Number(amount) || 0) * 100) / 100;
  if (!Number.isFinite(cleanAmount) || cleanAmount <= 0) {
    throw new Error('সঠিক আদায়কৃত টাকার পরিমাণ লিখুন (০ এর বেশি হতে হবে)।');
  }
  const cleanMethod: 'cash' | 'bkash' | 'nagad' | 'bank' = VALID_PAYMENT_METHODS.includes(
    paymentMethod
  )
    ? paymentMethod
    : 'cash';
  const cleanInvoiceId = clampStr(invoiceId || '', 128);
  const cleanNote = clampStr(note || '', 300);

  if (DEMO_MODE) {
    return mutateDemoDb((dbData) => {
      const custIdx = dbData.customers.findIndex((c) => c.id === customerId);
      if (custIdx === -1) throw new Error('দোকানদার / কাস্টমার পাওয়া যায়নি');
      const customer = dbData.customers[custIdx];
      const now = new Date().toISOString();
      const newDue = Math.max(
        0,
        Math.round(((Number(customer.dueBalance) || 0) - cleanAmount) * 100) / 100
      );
      const newPaid = Math.max(
        0,
        Math.round(((Number(customer.totalPaid) || 0) + cleanAmount) * 100) / 100
      );
      dbData.customers[custIdx] = {
        ...customer,
        dueBalance: newDue,
        totalPaid: newPaid,
        updatedAt: now,
      };

      if (cleanInvoiceId) {
        const invIdx = dbData.invoices.findIndex((inv) => inv.id === cleanInvoiceId);
        if (invIdx !== -1) {
          const invData = dbData.invoices[invIdx] as any;
          if (invData.isDraft || invData.status === 'draft') {
            throw new Error('খসড়া চালানে বাকি পরিশোধ করা যাবে না। আগে চালানটি কনফার্ম করুন।');
          }
          const curInvPaid = Math.max(0, Number(invData.paidAmount) || 0);
          const totalInvBill = Number(
            invData.netAfterReturns !== undefined
              ? invData.netAfterReturns
              : invData.netTotal !== undefined
              ? invData.netTotal
              : invData.totalAmount || 0
          );
          const curInvDue =
            invData.dueAmount !== undefined
              ? Math.max(0, Number(invData.dueAmount) || 0)
              : Math.max(0, totalInvBill - curInvPaid);
          const updatedPaid = Math.max(0, Math.round((curInvPaid + cleanAmount) * 100) / 100);
          const updatedDue = Math.max(0, Math.round((curInvDue - cleanAmount) * 100) / 100);
          const updatedStatus = updatedDue <= 0 ? 'paid' : 'partial';
          dbData.invoices[invIdx] = {
            ...invData,
            paidAmount: updatedPaid,
            dueAmount: updatedDue,
            status: updatedStatus,
            updatedAt: now,
          };
        }
      }

      const paymentData: Payment = {
        id: generateDemoId('pay'),
        customerId: clampStr(customerId, 128),
        customerName: clampStr(customer.name || '', 100),
        customerShop: clampStr(customer.shopName || '', 120),
        invoiceId: cleanInvoiceId,
        amount: cleanAmount,
        paymentMethod: cleanMethod,
        note: cleanNote,
        collectedBy: clampStr(collectedBy || 'ডেমো ইউজার', 128),
        createdAt: now,
      };
      dbData.payments.unshift(paymentData);
      return paymentData;
    });
  }
  let diagPayload: WriteDiagPayload = {
    op: 'recordPayment',
    collection: PAYMENTS_COLLECTION,
    ids: { customers: [customerId], invoices: cleanInvoiceId ? [cleanInvoiceId] : [] },
  };
  try {
    return await runTransaction(db, async (transaction) => {
      // 1. ALL READS FIRST
      const customerRef = doc(db, CUSTOMERS_COLLECTION, customerId);
      const customerSnap = await transaction.get(customerRef);

      if (!customerSnap.exists()) {
        throw new Error('দোকানদার / কাস্টমার পাওয়া যায়নি');
      }

      const invRef = cleanInvoiceId ? doc(db, 'invoices', cleanInvoiceId) : null;
      const invSnap = invRef ? await transaction.get(invRef) : null;

      // 2. COMPUTE & ALL WRITES AFTER ALL READS
      const customer = customerSnap.data() as Customer;
      const currentDue = Number(customer.dueBalance) || 0;
      const currentPaid = Number(customer.totalPaid) || 0;

      const newDue = Math.max(0, Math.round((currentDue - cleanAmount) * 100) / 100);
      const newPaid = Math.max(0, Math.round((currentPaid + cleanAmount) * 100) / 100);
      const now = new Date().toISOString();

      transaction.update(customerRef, {
        dueBalance: newDue,
        totalPaid: newPaid,
        updatedAt: now,
      });

      if (invRef && invSnap && invSnap.exists()) {
        const invData = invSnap.data() as any;
        if (invData.isDraft || invData.status === 'draft') {
          throw new Error('খসড়া চালানে বাকি পরিশোধ করা যাবে না। আগে চালানটি কনফার্ম করুন।');
        }
        const curInvPaid = Math.max(0, Number(invData.paidAmount) || 0);
        const totalInvBill = Number(
          invData.netAfterReturns !== undefined
            ? invData.netAfterReturns
            : invData.netTotal !== undefined
            ? invData.netTotal
            : invData.totalAmount || 0
        );
        const curInvDue =
          invData.dueAmount !== undefined
            ? Math.max(0, Number(invData.dueAmount) || 0)
            : Math.max(0, totalInvBill - curInvPaid);
        const updatedPaid = Math.max(0, Math.round((curInvPaid + cleanAmount) * 100) / 100);
        const updatedDue = Math.max(0, Math.round((curInvDue - cleanAmount) * 100) / 100);
        const updatedStatus = updatedDue <= 0 ? 'paid' : 'partial';

        transaction.update(invRef, {
          paidAmount: updatedPaid,
          dueAmount: updatedDue,
          status: updatedStatus,
          updatedAt: now,
        });
      }

      const paymentRef = doc(collection(db, PAYMENTS_COLLECTION));
      const paymentData: Payment = {
        id: paymentRef.id,
        customerId: clampStr(customerId, 128),
        customerName: clampStr(customer.name || '', 100),
        customerShop: clampStr(customer.shopName || '', 120),
        invoiceId: cleanInvoiceId,
        amount: cleanAmount,
        paymentMethod: cleanMethod,
        note: cleanNote,
        collectedBy: clampStr(collectedBy || 'ম্যানেজার', 128),
        createdAt: now,
      };
      transaction.set(paymentRef, paymentData);

      diagPayload = {
        op: 'recordPayment',
        collection: PAYMENTS_COLLECTION,
        ids: { customers: [customerId], invoices: cleanInvoiceId ? [cleanInvoiceId] : [], payments: [paymentRef.id] },
        docs: [
          { label: 'payment', data: paymentData as unknown as Record<string, unknown>, allowedKeys: ALLOWED_KEYS.payment },
          { label: 'customer', data: customer as unknown as Record<string, unknown>, allowedKeys: ALLOWED_KEYS.customer },
          ...(invSnap && invSnap.exists()
            ? [{ label: 'invoice', data: invSnap.data() as Record<string, unknown>, allowedKeys: ALLOWED_KEYS.invoice }]
            : []),
        ],
      };

      return paymentData;
    });
  } catch (err) {
    if (isLocalValidationError(err)) {
      throw err;
    }
    const diag = await buildPermissionDiag(err, diagPayload);
    handleFirestoreError(err, OperationType.WRITE, PAYMENTS_COLLECTION, diag);
  }
}

export async function getPayments(): Promise<Payment[]> {
  if (DEMO_MODE) {
    return readDemoCollection('payments').sort((a, b) =>
      (b.createdAt || '').localeCompare(a.createdAt || '')
    );
  }
  try {
    const q = query(collection(db, PAYMENTS_COLLECTION), orderBy('createdAt', 'desc'));
    const snapshot = await getDocs(q);
    return snapshot.docs.map((d) => ({ id: d.id, ...d.data() })) as Payment[];
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, PAYMENTS_COLLECTION);
  }
}

export async function deletePayment(paymentId: string): Promise<void> {
  if (DEMO_MODE) {
    mutateDemoDb((dbData) => {
      const payData = dbData.payments.find((p) => p.id === paymentId);
      if (!payData) return;
      const now = new Date().toISOString();

      if (payData.customerId) {
        const custIdx = dbData.customers.findIndex((c) => c.id === payData.customerId);
        if (custIdx !== -1) {
          const cust = dbData.customers[custIdx];
          dbData.customers[custIdx] = {
            ...cust,
            dueBalance: Math.round(((cust.dueBalance || 0) + (payData.amount || 0)) * 100) / 100,
            totalPaid: Math.max(0, Math.round(((cust.totalPaid || 0) - (payData.amount || 0)) * 100) / 100),
            updatedAt: now,
          };
        }
      }

      if (payData.invoiceId) {
        const invIdx = dbData.invoices.findIndex((inv) => inv.id === payData.invoiceId);
        if (invIdx !== -1) {
          const inv = dbData.invoices[invIdx] as any;
          const newPaid = Math.max(0, Math.round(((inv.paidAmount || 0) - (payData.amount || 0)) * 100) / 100);
          const netTotal = Number(inv.netAfterReturns !== undefined ? inv.netAfterReturns : inv.netTotal || 0);
          const newDue = Math.max(0, Math.round((netTotal - newPaid) * 100) / 100);
          const newStatus = newDue <= 0 ? 'paid' : newPaid > 0 ? 'partial' : 'unpaid';
          dbData.invoices[invIdx] = {
            ...inv,
            paidAmount: newPaid,
            dueAmount: newDue,
            status: newStatus,
            updatedAt: now,
          };
        }
      }

      dbData.payments = dbData.payments.filter((p) => p.id !== paymentId);
    });
    return;
  }
  try {
    await runTransaction(db, async (transaction) => {
      const payRef = doc(db, PAYMENTS_COLLECTION, paymentId);
      const paySnap = await transaction.get(payRef);
      if (!paySnap.exists()) return;

      const payData = paySnap.data() as Payment;
      const custRef = payData.customerId ? doc(db, CUSTOMERS_COLLECTION, payData.customerId) : null;
      const custSnap = custRef ? await transaction.get(custRef) : null;

      const invRef = payData.invoiceId ? doc(db, 'invoices', payData.invoiceId) : null;
      const invSnap = invRef ? await transaction.get(invRef) : null;

      if (custRef && custSnap && custSnap.exists()) {
        const cust = custSnap.data() as Customer;
        const restoredDue = Math.round(((cust.dueBalance || 0) + (payData.amount || 0)) * 100) / 100;
        const restoredPaid = Math.max(0, Math.round(((cust.totalPaid || 0) - (payData.amount || 0)) * 100) / 100);
        transaction.update(custRef, {
          dueBalance: restoredDue,
          totalPaid: restoredPaid,
          updatedAt: new Date().toISOString(),
        });
      }

      if (invRef && invSnap && invSnap.exists()) {
        const inv = invSnap.data() as any;
        const newPaid = Math.max(0, Math.round(((inv.paidAmount || 0) - (payData.amount || 0)) * 100) / 100);
        const netTotal = Number(inv.netAfterReturns !== undefined ? inv.netAfterReturns : inv.netTotal || 0);
        const newDue = Math.max(0, Math.round((netTotal - newPaid) * 100) / 100);
        const newStatus = newDue <= 0 ? 'paid' : newPaid > 0 ? 'partial' : 'unpaid';
        transaction.update(invRef, {
          paidAmount: newPaid,
          dueAmount: newDue,
          status: newStatus,
          updatedAt: new Date().toISOString(),
        });
      }

      transaction.delete(payRef);
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `${PAYMENTS_COLLECTION}/${paymentId}`);
  }
}

/**
 * Record a customer due entry (e.g. from daily delivery market run)
 * Atomically updates customer outstanding balance and writes to customer_dues collection
 */
export async function recordCustomerDue(
  customerId: string,
  amount: number,
  dueDate: string,
  note: string,
  recordedBy: string,
  invoiceId?: string,
  invoiceNumber?: string
): Promise<CustomerDueRecord> {
  if (DEMO_MODE) {
    return mutateDemoDb((dbData) => {
      const custIdx = dbData.customers.findIndex((c) => c.id === customerId);
      if (custIdx === -1) throw new Error('দোকানদার / কাস্টমার পাওয়া যায়নি');
      const customer = dbData.customers[custIdx];
      const now = new Date().toISOString();
      dbData.customers[custIdx] = {
        ...customer,
        dueBalance: Math.round(((customer.dueBalance || 0) + amount) * 100) / 100,
        totalBilled: Math.round(((customer.totalBilled || 0) + amount) * 100) / 100,
        updatedAt: now,
      };
      const dueData: CustomerDueRecord = {
        id: generateDemoId('due'),
        customerId,
        customerName: customer.name || customer.shopName || 'দোকানদার',
        customerShop: customer.shopName || 'সাধারণ দোকান',
        invoiceId: invoiceId || '',
        invoiceNumber: invoiceNumber || '',
        amount: Math.round(Number(amount) * 100) / 100,
        dueDate,
        note: note || '',
        recordedBy,
        createdAt: now,
      };
      dbData.customer_dues.unshift(dueData);
      return dueData;
    });
  }
  try {
    const cleanAmount = nonNegRound2(amount);
    if (cleanAmount <= 0) {
      throw new Error('সঠিক বাকি টাকার পরিমাণ লিখুন (০ এর বেশি হতে হবে)।');
    }
    return await runTransaction(db, async (transaction) => {
      const customerRef = doc(db, CUSTOMERS_COLLECTION, customerId);
      const customerSnap = await transaction.get(customerRef);

      if (!customerSnap.exists()) {
        throw new Error('দোকানদার / কাস্টমার পাওয়া যায়নি');
      }

      const customer = customerSnap.data() as Customer;
      const currentDue = nonNegRound2(customer.dueBalance);
      const currentBilled = nonNegRound2(customer.totalBilled);

      const newDue = Math.round((currentDue + cleanAmount) * 100) / 100;
      const newBilled = Math.round((currentBilled + cleanAmount) * 100) / 100;
      const now = new Date().toISOString();

      // Update customer balance
      transaction.update(customerRef, {
        dueBalance: newDue,
        totalBilled: newBilled,
        updatedAt: now,
      });

      // Write customer due record
      const dueRef = doc(collection(db, CUSTOMER_DUES_COLLECTION));
      const dueData: CustomerDueRecord = {
        id: dueRef.id,
        customerId: clampStr(customerId, 128),
        customerName: clampStr(customer.name || customer.shopName || 'দোকানদার', 100),
        customerShop: clampStr(customer.shopName || 'সাধারণ দোকান', 120),
        invoiceId: clampStr(invoiceId || '', 128),
        invoiceNumber: clampStr(invoiceNumber || '', 50),
        amount: cleanAmount,
        dueDate: clampStr(dueDate, 30) || now.slice(0, 10),
        note: clampStr(note || '', 300),
        recordedBy: clampStr(recordedBy || 'ম্যানেজার', 128),
        createdAt: now,
      };
      transaction.set(dueRef, dueData);

      return dueData;
    });
  } catch (err) {
    if (isLocalValidationError(err)) throw err;
    handleFirestoreError(err, OperationType.WRITE, CUSTOMER_DUES_COLLECTION);
  }
}

export async function getCustomerDues(): Promise<CustomerDueRecord[]> {
  if (DEMO_MODE) {
    return readDemoCollection('customer_dues').sort((a, b) =>
      (b.createdAt || '').localeCompare(a.createdAt || '')
    );
  }
  try {
    const q = query(collection(db, CUSTOMER_DUES_COLLECTION), orderBy('createdAt', 'desc'));
    const snapshot = await getDocs(q);
    return snapshot.docs.map((d) => ({ id: d.id, ...d.data() })) as CustomerDueRecord[];
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, CUSTOMER_DUES_COLLECTION);
  }
}

export async function deleteCustomerDue(dueId: string): Promise<void> {
  if (DEMO_MODE) {
    mutateDemoDb((dbData) => {
      const dueData = dbData.customer_dues.find((d) => d.id === dueId);
      if (!dueData) return;
      if (dueData.customerId) {
        const custIdx = dbData.customers.findIndex((c) => c.id === dueData.customerId);
        if (custIdx !== -1) {
          const cust = dbData.customers[custIdx];
          dbData.customers[custIdx] = {
            ...cust,
            dueBalance: Math.max(0, Math.round(((cust.dueBalance || 0) - dueData.amount) * 100) / 100),
            updatedAt: new Date().toISOString(),
          };
        }
      }
      dbData.customer_dues = dbData.customer_dues.filter((d) => d.id !== dueId);
    });
    return;
  }
  try {
    await runTransaction(db, async (transaction) => {
      const dueRef = doc(db, CUSTOMER_DUES_COLLECTION, dueId);
      const dueSnap = await transaction.get(dueRef);
      if (!dueSnap.exists()) return;

      const dueData = dueSnap.data() as CustomerDueRecord;
      if (dueData.customerId) {
        const custRef = doc(db, CUSTOMERS_COLLECTION, dueData.customerId);
        const custSnap = await transaction.get(custRef);
        if (custSnap.exists()) {
          const cust = custSnap.data() as Customer;
          const currentDue = cust.dueBalance || 0;
          const newDue = Math.max(0, Math.round((currentDue - dueData.amount) * 100) / 100);
          transaction.update(custRef, {
            dueBalance: newDue,
            updatedAt: new Date().toISOString(),
          });
        }
      }
      transaction.delete(dueRef);
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `${CUSTOMER_DUES_COLLECTION}/${dueId}`);
  }
}
