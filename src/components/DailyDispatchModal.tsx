import React from 'react';
import { DailyDeliveryKhataModal } from './DailyDeliveryKhataModal';
import { Product, Invoice, DamageRecord, Expense, CustomerDueRecord, Customer, Payment } from '../types';

interface DailyDispatchModalProps {
  isOpen: boolean;
  onClose: () => void;
  products: Product[];
  customers?: Customer[];
  invoices?: Invoice[];
  damages?: DamageRecord[];
  expenses?: Expense[];
  payments?: Payment[];
  customerDues?: CustomerDueRecord[];
  editingInvoice?: Invoice | null;
  onDispatchCreated: (invoice: Invoice) => void;
  onPrintRequest?: (invoice: Invoice) => void;
}

export const DailyDispatchModal: React.FC<DailyDispatchModalProps> = ({
  isOpen,
  onClose,
  products,
  invoices = [],
  damages = [],
  expenses = [],
  payments = [],
  editingInvoice,
  onDispatchCreated,
  onPrintRequest,
}) => {
  return (
    <DailyDeliveryKhataModal
      isOpen={isOpen}
      onClose={onClose}
      products={products}
      invoices={invoices}
      damages={damages}
      expenses={expenses}
      payments={payments}
      editingInvoice={editingInvoice}
      onSaved={onDispatchCreated}
      onPrintRequest={onPrintRequest}
    />
  );
};
