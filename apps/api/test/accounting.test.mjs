import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createTestDatabase } from "./helpers/database.mjs";
import { createBusinessWorkspace, resolveBusinessContext, syncSupabaseIdentity } from "../dist/modules/business/business.service.js";
import { createExpense } from "../dist/modules/finance/expense.service.js";
import { getBalanceSheet, getProfitAndLoss, getTrialBalance, listJournalEntries, listLedgerAccounts, createJournalEntry, reverseJournalEntry, AccountingConflictError } from "../dist/modules/finance/accounting.service.js";
import { openStoreDay } from "../dist/modules/operations/store-day.service.js";

test("double-entry ledger auto-posts expenses, reports balanced totals and reverses immutable journals", async () => {
  const { db, close } = await createTestDatabase();
  const suffix = randomUUID();
  try {
    const userId = randomUUID();
    await syncSupabaseIdentity(db, { id:userId, email:`accounting-${suffix}@example.test`, displayName:"Accounting Owner", emailVerifiedAt:new Date() });
    const workspace = await createBusinessWorkspace(db, { ownerUserId:userId, businessName:"Ledger Test Mart", storeName:"Main Store", storeCode:`A-${suffix.slice(0,6)}` });
    const context = await resolveBusinessContext(db,{userId,businessId:workspace.business.id,storeId:workspace.store.id});
    const accounts = await listLedgerAccounts(db,context);
    assert.ok(accounts.some((a)=>a.code==="4000"&&a.accountType==="revenue"));
    await openStoreDay(db,context,{openingCashMinor:5000,idempotencyKey:`open-${suffix}`});
    await createExpense(db,context,{category:"Utilities",description:"Power bill",amountMinor:1200,paymentMethod:"cash",idempotencyKey:`expense-${suffix}`});
    const trial = await getTrialBalance(db,context,"2099-12-31");
    assert.equal(trial.totalDebitsMinor,trial.totalCreditsMinor);
    assert.equal(trial.totalDebitBalanceMinor,trial.totalCreditBalanceMinor);
    const pnl = await getProfitAndLoss(db,context,"2000-01-01","2099-12-31");
    assert.equal(pnl.expensesMinor,1200);
    assert.equal(pnl.netProfitMinor,-1200);
    const sheet = await getBalanceSheet(db,context,"2099-12-31");
    assert.equal(sheet.balanced,true);
    const manual = await createJournalEntry(db,context,{idempotencyKey:`manual-${suffix}`,description:"Owner capital top-up",entryDate:"2026-01-01",lines:[{accountCode:"1000",debitMinor:2500},{accountCode:"3000",creditMinor:2500}]});
    assert.equal(manual.replayed,false);
    const reversal = await reverseJournalEntry(db,context,manual.entry.id);
    assert.ok(reversal.entry.reversalOfId===manual.entry.id);
    await assert.rejects(reverseJournalEntry(db,context,manual.entry.id),AccountingConflictError);
    const entries = await listJournalEntries(db,context);
    assert.ok(entries.length>=4);
    const after = await getTrialBalance(db,context,"2099-12-31");
    assert.equal(after.totalDebitsMinor,after.totalCreditsMinor);
  } finally { await close(); }
});

test("manual journal rejects unbalanced lines and idempotency key reuse with changed content", async () => {
  const { db, close } = await createTestDatabase();
  const suffix = randomUUID();
  try {
    const userId=randomUUID();
    await syncSupabaseIdentity(db,{id:userId,email:`ledger-validation-${suffix}@example.test`,displayName:"Owner",emailVerifiedAt:new Date()});
    const workspace=await createBusinessWorkspace(db,{ownerUserId:userId,businessName:"Ledger Validation",storeName:"Main",storeCode:`V-${suffix.slice(0,6)}`});
    const context=await resolveBusinessContext(db,{userId,businessId:workspace.business.id,storeId:workspace.store.id});
    await assert.rejects(createJournalEntry(db,context,{idempotencyKey:`bad-${suffix}`,description:"Unbalanced",lines:[{accountCode:"1000",debitMinor:100},{accountCode:"3000",creditMinor:99}]}),/debits and credits must be equal/);
    const input={idempotencyKey:`same-${suffix}`,description:"Balanced",lines:[{accountCode:"1000",debitMinor:100},{accountCode:"3000",creditMinor:100}]};
    assert.equal((await createJournalEntry(db,context,input)).replayed,false);
    await assert.rejects(createJournalEntry(db,context,{...input,lines:[{accountCode:"1000",debitMinor:200},{accountCode:"3000",creditMinor:200}]}),AccountingConflictError);
  } finally { await close(); }
});
