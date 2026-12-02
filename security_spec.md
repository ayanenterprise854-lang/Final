# Security Specification for আয়ান এন্টারপ্রাইজ (Ayan Enterprise)

## 1. 3-User RBAC & Data Invariants
- **Strict 3-Role Access Control**:
  - **Root Owner (`ayanenterprise854@gmail.com`)**: Manages the 3 role slots in `role_assignments/{emailId}` (`admin`, `manager`, `delivery_staff`).
  - **Admin (`admin`)**: View-only for operational creation and business edits across all 9 tabs (`products`, `stock_receipts`, `customers`, `customer_dues`, `invoices`, `invoice_returns`, `payments`, `expenses`, `damages`, `commissions`, `rgb_records`), **with explicit permission to approve/reject pending `stock_receipts` (atomically updating product `stockCartons` & WAC `costPrice`) and to delete data records** (and perform strictly scoped balance/stock restoration rollbacks inside atomic delete transactions). Cannot create new operational documents or directly edit prices/items.
  - **Manager (`manager`)**: Full read and write access across all business collections (`products`, `stock_receipts` creation only with `status: 'pending'`, `customers`, `customer_dues`, `invoices`, `invoice_returns`, `payments`, `expenses`, `damages`, `commissions`, `rgb_records`), and delete access for `customer_dues`, `expenses`, `damages`, and `rgb_records`.
  - **Delivery Man (`delivery_staff`)**: Restricted exclusively to `rgb_records` (`read` and `create` only). Cannot update or delete `rgb_records` and cannot read or write any other business collection (`products`, `invoices`, `customers`, `customer_dues`, `expenses`, `damages`, `payments`, `commissions`, `stock_receipts`, `invoice_returns`).
- **Product Edit Immutability Guard**: `name`/`brand`/`sizeVariant`/`bottlesPerCarton` stay locked after creation when updated from client UI; only Admin can delete records across collections.
- **Optional Customer Phone**: `customers/{customerId}` requires `name` and `shopName`, while `phone` and `address` are optional strings up to schema `maxLength`.
- **Email Verification**: Every authenticated request MUST have `request.auth != null && request.auth.token.email_verified == true`.
- **Schema & Boundary Integrity**: All writes validate required keys, allowed keys (`hasOnly`), type safety, string `.size()` limits, bounded lists, and positive/non-negative numeric checks.
- **Path Variable Hardening**: Document IDs in `role_assignments` match valid email syntax (`<= 128` chars); all other document IDs match `^[a-zA-Z0-9_-]+$` (`<= 128` chars).

## 2. The "Dirty Dozen" Threat Payloads
1. **Unauthenticated Product Alteration**: Attacker without auth token or with `email_verified: false` attempts to modify product `salePrice` or `stockCartons`. -> `PERMISSION_DENIED`.
2. **Admin Creation / Price Edit Escalation**: Signed-in `admin` attempts to create an invoice, stock receipt, expense, customer due, or RGB entry, or alter a product's `salePrice` (Admin may only update `stockCartons`/`costPrice`/`updatedAt` via stock-receipt approval or rollback). -> `PERMISSION_DENIED`.
3. **Delivery Man Cross-Collection Read**: Signed-in `delivery_staff` attempts to `get` or `list` `/invoices`, `/customers`, `/expenses`, `/products`, or `/payments`. -> `PERMISSION_DENIED`.
4. **Delivery Man RGB Deletion/Tampering**: Signed-in `delivery_staff` attempts to `update` or `delete` an existing `/rgb_records/{recordId}` document. -> `PERMISSION_DENIED`.
5. **Self-Role Escalation**: Any non-root user attempts to write or modify `/role_assignments/{emailId}` to promote themselves to `manager` or `admin`. -> `PERMISSION_DENIED`.
6. **User Profile Role Spoofing**: User attempts to write `/users/{otherUid}` or assign a mismatched role inside `/users/{uid}` that does not match `role_assignments`. -> `PERMISSION_DENIED`.
7. **Negative Carton Quantity / Stock Inflation**: Payload attempts to create an invoice or RGB record with negative `grossTotal`, negative `cases`, or negative `amount`. -> `PERMISSION_DENIED`.
8. **Shadow / Ghost Field Injection**: Write payload to `/invoices`, `/products`, `/expenses`, `/rgb_records`, or `/role_assignments` includes an unexpected field (`isBypass: true`). -> `PERMISSION_DENIED`.
9. **ID Poisoning**: Write to `/products/../../etc/passwd` or 1.5KB junk document ID. -> `PERMISSION_DENIED`.
10. **Denial-of-Wallet String Bomb**: Payload sends a 50KB `note` or `shopName` string exceeding `maxLength`. -> `PERMISSION_DENIED`.
11. **Manager Core Record Deletion**: Non-admin (`manager` or `delivery_staff`) attempts to delete `/products/{productId}`, `/invoices/{invoiceId}`, `/customers/{customerId}`, or `/payments/{paymentId}`. -> `PERMISSION_DENIED`.
12. **Unverified Email Spoofing**: Token with `email == 'ayanenterprise854@gmail.com'` and `email_verified == false` attempts to read/write `/role_assignments`. -> `PERMISSION_DENIED`.
