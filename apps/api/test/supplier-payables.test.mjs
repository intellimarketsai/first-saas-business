import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createTestDatabase } from "./helpers/database.mjs";
import { createBusinessWorkspace, resolveBusinessContext, syncSupabaseIdentity } from "../dist/modules/business/business.service.js";
import {
  createSupplierInvoice, listSupplierInvoices, recordSupplierInvoicePayment,
  SupplierPayableConflictError
} from "../dist/modules/purchasing/supplier-payables.service.js";
import { openStoreDay, closeStoreDay } from "../dist/modules/operations/store-day.service.js";
import { suppliers, supplierInvoicePayments } from "../dist/db/schema.js";

test("supplier invoices track payable balances and cash payments reconcile to the drawer", async () => {
  const { db, close } = await createTestDatabase();
  const suffix = randomUUID();
  try {
    const userId = randomUUID();
    await syncSupabaseIdentity(db, {
      id: userId, email: `payables-${suffix}@example.test`,
      displayName: "Payables Owner", emailVerifiedAt: new Date()
    });
    const workspace = await createBusinessWorkspace(db, {
      ownerUserId: userId, businessName: "Payables Test Mart",
      storeName: "Main Store", storeCode: `P-${suffix.slice(0, 6)}`
    });
    const context = await resolveBusinessContext(db, {
      userId, businessId: workspace.business.id, storeId: workspace.store.id
    });
    const supplierId = randomUUID();
    await db.insert(suppliers).values({
      id: supplierId, businessId: workspace.business.id, name: "Wholesale Foods"
    });
    const invoiceInput = {
      supplierId, invoiceNumber: `WF-${suffix.slice(0, 8)}`,
      totalMinor: 10000, dueDate: "2027-01-15",
      idempotencyKey: `invoice-${suffix}`
    };
    const invoice = await createSupplierInvoice(db, context, invoiceInput);
    assert.equal((await createSupplierInvoice(db, context, invoiceInput)).replayed, true);
    assert.equal((await listSupplierInvoices(db, context))[0].balanceDueMinor, 10000);

    await openStoreDay(db, context, {
      openingCashMinor: 5000, idempotencyKey: `open-${suffix}`
    });
    const cashPaymentInput = {
      amountMinor: 3000, paymentMethod: "cash",
      idempotencyKey: `payment-cash-${suffix}`
    };
    const cashPayment = await recordSupplierInvoicePayment(db, context, invoice.invoice.id, cashPaymentInput);
    assert.equal(cashPayment.balanceDueMinor, 7000);
    assert.equal((await recordSupplierInvoicePayment(db, context, invoice.invoice.id, cashPaymentInput)).replayed, true);

    const bankPayment = await recordSupplierInvoicePayment(db, context, invoice.invoice.id, {
      amountMinor: 7000, paymentMethod: "bank_transfer",
      idempotencyKey: `payment-bank-${suffix}`, reference: "NEFT-123"
    });
    assert.equal(bankPayment.balanceDueMinor, 0);
    await assert.rejects(recordSupplierInvoicePayment(db, context, invoice.invoice.id, {
      amountMinor: 1, paymentMethod: "upi", idempotencyKey: `overpay-${suffix}`
    }), SupplierPayableConflictError);

    const secondInvoice = await createSupplierInvoice(db, context, {
      supplierId, invoiceNumber: `WF2-${suffix.slice(0, 8)}`,
      totalMinor: 10000, idempotencyKey: `invoice2-${suffix}`
    });
    await assert.rejects(recordSupplierInvoicePayment(db, context, secondInvoice.invoice.id, {
      amountMinor: 6000, paymentMethod: "cash", idempotencyKey: `insufficient-${suffix}`
    }), /cash drawer does not contain enough/);
    assert.equal((await listSupplierInvoices(db, context)).find((row) => row.id === invoice.invoice.id).balanceDueMinor, 0);
    await closeStoreDay(db, context, {
      closingCashCountedMinor: 2000, idempotencyKey: `close-${suffix}`
    });
    assert.equal((await db.select().from(supplierInvoicePayments)).length, 2);
    await assert.rejects(db.run((await import("drizzle-orm")).sql`DELETE FROM supplier_invoice_payments WHERE id = ${cashPayment.payment.id}`));
  } finally {
    await close();
  }
});
