import { collection, getDocs, doc, writeBatch } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase/config';
import { DEMO_MODE, clearDemoDatabase } from '../demo/demoStore';

const COLLECTIONS_TO_CLEAR = [
  'invoices',
  'invoice_returns',
  'products',
  'customers',
  'customer_dues',
  'expenses',
  'damages',
  'payments',
  'commissions',
  'stock_receipts',
  'rgb_records',
];

/**
 * Completely purges all business data from Firestore while keeping user roles intact.
 */
export async function clearAllDatabaseData(): Promise<{ success: boolean; deletedCounts: Record<string, number> }> {
  if (DEMO_MODE) {
    const deletedCounts = clearDemoDatabase();
    return { success: true, deletedCounts };
  }

  const deletedCounts: Record<string, number> = {};

  try {
    for (const collName of COLLECTIONS_TO_CLEAR) {
      const snap = await getDocs(collection(db, collName));
      deletedCounts[collName] = snap.size;

      if (snap.empty) continue;

      // Delete in batches of up to 400
      let batch = writeBatch(db);
      let count = 0;

      for (const docSnap of snap.docs) {
        batch.delete(doc(db, collName, docSnap.id));
        count++;

        if (count >= 400) {
          await batch.commit();
          batch = writeBatch(db);
          count = 0;
        }
      }

      if (count > 0) {
        await batch.commit();
      }
    }

    return { success: true, deletedCounts };
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, 'system_reset');
  }
}
