import { doc, getDocFromServer } from 'firebase/firestore';
import { auth, db } from '../firebase/config';

const ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

export interface WriteDiagPayload {
  op: string;
  collection: string;
  ids?: Record<string, string[]>;
  docs?: { label: string; data: Record<string, unknown>; allowedKeys: string[]; requiredKeys?: string[] }[];
  notes?: string[];
}

function isNonNegNum(v: unknown): boolean {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0;
}

function isPlainMap(v: unknown): boolean {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function checkOptStr(label: string, data: Record<string, unknown>, key: string, maxLen: number, issues: string[]) {
  if (!(key in data) || data[key] === null) return;
  const v = data[key];
  if (typeof v !== 'string') {
    issues.push(`${label}.${key}: not-string(${typeof v})`);
  } else if (v.length > maxLen) {
    issues.push(`${label}.${key}: len=${v.length}>${maxLen}`);
  }
}

function checkReqStr(label: string, data: Record<string, unknown>, key: string, minLen: number, maxLen: number, issues: string[]) {
  if (!(key in data) || typeof data[key] !== 'string') {
    issues.push(`${label}.${key}: missing/not-string(${typeof data[key]})`);
    return;
  }
  const len = (data[key] as string).length;
  if (len < minLen || len > maxLen) {
    issues.push(`${label}.${key}: len=${len} (allow ${minLen}..${maxLen})`);
  }
}

function checkOptNonNeg(label: string, data: Record<string, unknown>, key: string, issues: string[]) {
  if (!(key in data) || data[key] === null) return;
  if (!isNonNegNum(data[key])) {
    issues.push(`${label}.${key}=${String(data[key])} (${typeof data[key]})`);
  }
}

function checkOptBool(label: string, data: Record<string, unknown>, key: string, issues: string[]) {
  if (!(key in data) || data[key] === null) return;
  if (typeof data[key] !== 'boolean') {
    issues.push(`${label}.${key}: not-bool(${typeof data[key]})`);
  }
}

function checkObjSchema(
  label: string,
  data: Record<string, unknown>,
  allowedKeys: string[],
  requiredKeys: string[] = []
): string[] {
  const issues: string[] = [];
  const allowed = new Set(allowedKeys);
  const keys = Object.keys(data);

  for (const k of requiredKeys) {
    if (!(k in data) || data[k] === undefined || data[k] === null) {
      issues.push(`${label}: অনুপস্থিত ফিল্ড "${k}"`);
    }
  }
  for (const k of keys) {
    if (!allowed.has(k)) {
      issues.push(`${label}: অতিরিক্ত ফিল্ড "${k}"`);
    }
    const v = data[k];
    if (v === undefined) {
      issues.push(`${label}.${k}: undefined`);
    } else if (typeof v === 'number' && !Number.isFinite(v)) {
      issues.push(`${label}.${k}: অবৈধ সংখ্যা (${String(v)})`);
    }
  }
  return issues;
}

export const ALLOWED_KEYS = {
  product: [
    'id', 'productCode', 'productCodeEdited', 'name', 'brand', 'sizeVariant',
    'bottlesPerCarton', 'costPrice', 'salePrice', 'stockCartons', 'minAlertStock',
    'createdAt', 'updatedAt',
  ],
  invoice: [
    'id', 'invoiceNumber', 'deliveryDate', 'vanName', 'isDailyDispatch',
    'customerId', 'customerName', 'customerShop', 'customerPhone', 'isCustomCustomer',
    'items', 'inlineReturns', 'inlineReturnCredit',
    'grossTotal', 'totalDiscount', 'totalCommission', 'netTotal',
    'damageDeduction', 'expenseDeduction',
    'rgbDepositReceived', 'rgbDepositRefunded', 'rgbDepositNote',
    'customerDuesTotal', 'paidAmount', 'dueAmount',
    'deliveryStaffId', 'deliveryStaffName', 'commissionAmount',
    'status', 'isDraft', 'confirmedAt', 'draftDamages',
    'returnCount', 'returnTotalCredit', 'netAfterReturns', 'note',
    'createdAt', 'createdBy', 'updatedAt',
  ],
  payment: [
    'id', 'customerId', 'customerName', 'customerShop', 'invoiceId',
    'amount', 'paymentMethod', 'note', 'collectedBy', 'createdAt',
  ],
  damage: [
    'id', 'invoiceId', 'invoiceNumber', 'productId', 'productName', 'shopName',
    'cartonQty', 'piecesCount', 'unitPieceCost', 'unitCost', 'lossCost',
    'reason', 'damageDate', 'source', 'recordedBy', 'createdAt',
  ],
  expense: [
    'id', 'invoiceId', 'invoiceNumber', 'category', 'categoryBangla',
    'amount', 'description', 'expenseDate', 'recordedBy', 'createdAt',
  ],
  customer: [
    'id', 'name', 'shopName', 'phone', 'address',
    'dueBalance', 'totalBilled', 'totalPaid', 'createdAt', 'updatedAt',
  ],
  customerDue: [
    'id', 'customerId', 'customerName', 'customerShop', 'invoiceId', 'invoiceNumber',
    'amount', 'dueDate', 'note', 'recordedBy', 'createdAt',
  ],
  commission: [
    'id', 'staffId', 'staffName', 'invoiceId', 'invoiceNumber',
    'cartonCount', 'ratePerCarton', 'totalCommission', 'status', 'createdAt',
  ],
};

/**
 * Diagnoses the exact cause of a Firestore permission-denied error without writing any data.
 * Only called on failure paths, so zero overhead on successful operations.
 */
export async function buildPermissionDiag(err: unknown, payload: WriteDiagPayload): Promise<string> {
  const details: string[] = [];
  const rawErr = err instanceof Error ? err.message : String(err || '');
  details.push(`অপারেশন: ${payload.op}`);

  // 1. Check Auth token claims (including email_verified!)
  try {
    const user = auth.currentUser;
    if (!user) {
      details.push('লগইন টোকেন: পাওয়া যায়নি (signed out)');
    } else {
      const tokenRes = await user.getIdTokenResult(false);
      const tokenEmail = String(tokenRes.claims?.email || '');
      const tokenVerified = tokenRes.claims?.email_verified;
      const provider = String(tokenRes.signInProvider || 'unknown');
      details.push(`টোকেন: email=${tokenEmail || 'empty'}, verified=${String(tokenVerified)}(${typeof tokenVerified}), provider=${provider}`);

      // 2. Check role_assignments document directly from server
      const normalized = (tokenEmail || user.email || '').trim().toLowerCase();
      if (normalized) {
        try {
          const roleSnap = await getDocFromServer(doc(db, 'role_assignments', normalized));
          if (roleSnap.exists()) {
            const rd = roleSnap.data();
            details.push(`রোল ডক: আছে (role=${String(rd?.role)}, email=${String(rd?.email)})`);
          } else {
            details.push(`রোল ডক: পাওয়া যায়নি (role_assignments/${normalized})`);
          }
        } catch (roleErr: any) {
          details.push(`রোল ডক পড়া যায়নি: ${roleErr?.message || String(roleErr)}`);
        }
      }
    }
  } catch (tokErr: any) {
    details.push(`টোকেন যাচাই ত্রুটি: ${tokErr?.message || String(tokErr)}`);
  }

  // 3. Validate document IDs against isValidId regex
  if (payload.ids) {
    for (const [col, idList] of Object.entries(payload.ids)) {
      for (const id of idList) {
        if (!ID_REGEX.test(id)) {
          details.push(`অবৈধ ID (${col}): "${id}"`);
        }
      }
    }
    // Probe one product server read to confirm isManager() passes on live server rules
    const firstPid = payload.ids.products?.[0];
    if (firstPid) {
      try {
        const pSnap = await getDocFromServer(doc(db, 'products', firstPid));
        details.push(`prodRead(srv): ${pSnap.exists() ? 'ok' : 'missing'}`);
      } catch (pErr: any) {
        details.push(`prodRead(srv) ERR: ${String(pErr?.message || pErr).slice(0, 80)}`);
      }
    }
  }

  // 4. Validate outgoing / read document payloads strictly against firestore.rules
  if (payload.docs) {
    for (const d of payload.docs) {
      const issues = checkObjSchema(d.label, d.data, d.allowedKeys, d.requiredKeys);
      if (d.label === 'invoice') {
        details.push(`invId=${String(d.data.id || '')}, invKeys=${Object.keys(d.data).length}, items=${Array.isArray(d.data.items) ? d.data.items.length : 'X'}, draftDmg=${Array.isArray(d.data.draftDamages) ? d.data.draftDamages.length : 'none'}`);
        checkOptStr(d.label, d.data, 'id', 128, issues);
        checkReqStr(d.label, d.data, 'invoiceNumber', 1, 50, issues);
        checkOptStr(d.label, d.data, 'deliveryDate', 30, issues);
        checkOptStr(d.label, d.data, 'vanName', 100, issues);
        checkOptBool(d.label, d.data, 'isDailyDispatch', issues);
        checkOptStr(d.label, d.data, 'customerId', 128, issues);
        checkOptStr(d.label, d.data, 'customerName', 100, issues);
        checkOptStr(d.label, d.data, 'customerShop', 120, issues);
        checkOptStr(d.label, d.data, 'customerPhone', 30, issues);
        checkOptBool(d.label, d.data, 'isCustomCustomer', issues);
        if (!Array.isArray(d.data.items) || d.data.items.length < 1 || d.data.items.length > 100 || !isPlainMap(d.data.items[0])) {
          issues.push(`invoice.items invalid (${Array.isArray(d.data.items) ? d.data.items.length : typeof d.data.items})`);
        }
        if ('inlineReturns' in d.data && d.data.inlineReturns !== null) {
          if (!Array.isArray(d.data.inlineReturns) || d.data.inlineReturns.length > 100 || (d.data.inlineReturns.length > 0 && !isPlainMap(d.data.inlineReturns[0]))) {
            issues.push('invoice.inlineReturns invalid');
          }
        }
        if ('draftDamages' in d.data && d.data.draftDamages !== null) {
          if (!Array.isArray(d.data.draftDamages) || d.data.draftDamages.length > 100 || (d.data.draftDamages.length > 0 && !isPlainMap(d.data.draftDamages[0]))) {
            issues.push('invoice.draftDamages invalid');
          }
        }
        for (const reqNum of ['grossTotal', 'totalDiscount', 'netTotal']) {
          if (!isNonNegNum(d.data[reqNum])) {
            issues.push(`invoice.${reqNum}=${String(d.data[reqNum])} (req-num)`);
          }
        }
        for (const optNum of [
          'inlineReturnCredit', 'totalCommission', 'damageDeduction', 'expenseDeduction',
          'rgbDepositReceived', 'rgbDepositRefunded', 'customerDuesTotal',
          'paidAmount', 'dueAmount', 'commissionAmount', 'returnCount',
          'returnTotalCredit', 'netAfterReturns',
        ]) {
          checkOptNonNeg(d.label, d.data, optNum, issues);
        }
        checkOptStr(d.label, d.data, 'rgbDepositNote', 200, issues);
        checkOptStr(d.label, d.data, 'deliveryStaffId', 128, issues);
        checkOptStr(d.label, d.data, 'deliveryStaffName', 100, issues);
        if (typeof d.data.status !== 'string' || !['paid', 'partial', 'unpaid', 'returned', 'draft'].includes(d.data.status)) {
          issues.push(`invoice.status=${String(d.data.status)}`);
        }
        checkOptBool(d.label, d.data, 'isDraft', issues);
        checkOptStr(d.label, d.data, 'confirmedAt', 64, issues);
        checkOptStr(d.label, d.data, 'note', 300, issues);
        checkOptStr(d.label, d.data, 'createdAt', 64, issues);
        checkOptStr(d.label, d.data, 'createdBy', 128, issues);
        checkOptStr(d.label, d.data, 'updatedAt', 64, issues);
      }
      if (d.label === 'payment') {
        if (!isNonNegNum(d.data.amount) || Number(d.data.amount) <= 0) {
          issues.push(`payment.amount=${String(d.data.amount)} (অবৈধ)`);
        }
        if (typeof d.data.paymentMethod !== 'string' || !['cash', 'bkash', 'nagad', 'bank'].includes(d.data.paymentMethod)) {
          issues.push(`payment.paymentMethod=${String(d.data.paymentMethod)}`);
        }
      }
      if (d.label.startsWith('product(')) {
        details.push(`${d.label}: stock=${String(d.data.stockCartons)}(${typeof d.data.stockCartons}), pce=${String(d.data.productCodeEdited)}(${typeof d.data.productCodeEdited})`);
      }
      if (d.label.startsWith('damage(')) {
        details.push(`${d.label}: loss=${String(d.data.lossCost)}(${typeof d.data.lossCost}), pid=${String(d.data.productId)}, src=${String(d.data.source)}`);
      }
      details.push(...issues);
    }
  }

  if (payload.notes && payload.notes.length > 0) {
    details.push(...payload.notes);
  }

  details.push(`ডাটাবেজ: ${(db as any)?._databaseId?.database || 'configured'}`);
  details.push(`মূল এরর: ${rawErr.slice(0, 140)}`);

  return details.join(' | ');
}
