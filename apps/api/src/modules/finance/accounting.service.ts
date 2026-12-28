import { createHash, randomUUID } from "node:crypto";
import { and, asc, desc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { auditEvents, journalEntries, journalLines, ledgerAccounts, storeCounters } from "../../db/schema.js";
import { assertPermission } from "../business/business.service.js";
import { withSqliteWriteRetry, withStoreWriteLock } from "../../db/sqlite-retry.js";
import type { RetailBusinessContext } from "../inventory/inventory.service.js";

const DEFAULT_ACCOUNTS = [
  ["1000","Cash on Hand","asset","debit"],
  ["1010","Bank & UPI Clearing","asset","debit"],
  ["1200","Inventory Asset","asset","debit"],
  ["1300","Input GST Credit","asset","debit"],
  ["2000","Accounts Payable","liability","credit"],
  ["2010","Goods Received Not Invoiced (GRNI)","liability","credit"],
  ["2100","Output GST Payable","liability","credit"],
  ["3000","Owner Capital","equity","credit"],
  ["3005","Opening Balance Equity","equity","credit"],
  ["3100","Opening Balances & Retained Earnings","equity","credit"],
  ["4000","Sales Revenue","revenue","credit"],
  ["4050","Sales Returns & Allowances","revenue","debit"],
  ["5000","Cost of Goods Sold","expense","debit"],
  ["5050","Inventory Count Variance","expense","debit"],
  ["5100","Purchase Price Variance","expense","debit"],
  ["6100","Inventory Shrinkage & Write-off","expense","debit"],
  ["6000","Operating Expenses","expense","debit"]
] as const;

type JournalLineInput = { accountCode: string; debitMinor?: number; creditMinor?: number; description?: string | null };
type JournalInput = { idempotencyKey: string; description: string; entryDate?: string; sourceType?: string | null; sourceId?: string | null; reversalOfId?: string | null; lines: JournalLineInput[] };

export class AccountingValidationError extends Error { constructor(message: string) { super(message); this.name = "AccountingValidationError"; } }
export class AccountingConflictError extends Error { constructor(message: string) { super(message); this.name = "AccountingConflictError"; } }

function validDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + "T00:00:00.000Z");
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0,10) === value;
}
function requireStore(context: RetailBusinessContext) {
  if (!context.storeId) throw new AccountingValidationError("A store-scoped context is required for accounting.");
  return context.storeId;
}
async function ensureDefaultAccounts(tx: any, businessId: string) {
  for (const [code,name,accountType,normalBalance] of DEFAULT_ACCOUNTS) {
    await tx.insert(ledgerAccounts).values({ id: randomUUID(), businessId, code, name, accountType, normalBalance, isSystem: true, isActive: true }).onConflictDoNothing({ target: [ledgerAccounts.businessId, ledgerAccounts.code] });
  }
}
function normalizeLines(lines: JournalLineInput[]) {
  if (!Array.isArray(lines) || lines.length < 2 || lines.length > 100) throw new AccountingValidationError("A journal entry needs between 2 and 100 lines.");
  let debit=0n, credit=0n;
  const normalized=lines.map((line) => {
    const accountCode=line.accountCode?.trim();
    const d=line.debitMinor ?? 0, c=line.creditMinor ?? 0;
    if (!accountCode || accountCode.length > 20) throw new AccountingValidationError("Every journal line needs a valid account code.");
    if (!Number.isSafeInteger(d) || !Number.isSafeInteger(c) || d < 0 || c < 0 || (d > 0) === (c > 0)) throw new AccountingValidationError("Each journal line must have exactly one positive debit or credit in integer paise.");
    debit+=BigInt(d); credit+=BigInt(c);
    return { accountCode, debitMinor:d, creditMinor:c, description:line.description?.trim() || null };
  });
  if (debit <= 0n || debit !== credit || debit > BigInt(Number.MAX_SAFE_INTEGER)) throw new AccountingValidationError("Journal debits and credits must be equal and greater than zero.");
  return normalized;
}

export async function postJournalEntryInTransaction(tx: any, context: RetailBusinessContext, input: JournalInput) {
  const storeId=requireStore(context);
  const description=input.description.trim();
  const idempotencyKey=input.idempotencyKey.trim();
  const entryDate=input.entryDate ?? new Date().toISOString().slice(0,10);
  if (!description || description.length > 500) throw new AccountingValidationError("Journal description is required and must be at most 500 characters.");
  if (!idempotencyKey || idempotencyKey.length > 160) throw new AccountingValidationError("Journal idempotency key must contain 1 to 160 characters.");
  if (!validDate(entryDate)) throw new AccountingValidationError("Journal date must be a valid YYYY-MM-DD date.");
  const lines=normalizeLines(input.lines);
  const fingerprint=createHash("sha256").update(JSON.stringify({businessId:context.businessId,storeId,entryDate,description,sourceType:input.sourceType??null,sourceId:input.sourceId??null,lines,reversalOfId:input.reversalOfId??null})).digest("hex");
  const [existing]=await tx.select().from(journalEntries).where(and(eq(journalEntries.businessId,context.businessId),eq(journalEntries.idempotencyKey,idempotencyKey))).limit(1);
  if(existing) {
    if(existing.storeId!==storeId || existing.requestFingerprint!==fingerprint) throw new AccountingConflictError("This journal idempotency key was already used for a different entry.");
    return {entry:existing,replayed:true};
  }
  await ensureDefaultAccounts(tx,context.businessId);
  const codes=[...new Set(lines.map((line)=>line.accountCode))];
  const accounts=await tx.select().from(ledgerAccounts).where(and(eq(ledgerAccounts.businessId,context.businessId),eq(ledgerAccounts.isActive,true)));
  const accountMap=new Map(accounts.map((account:any)=>[account.code,account]));
  const missing=codes.filter((code)=>!accountMap.has(code));
  if(missing.length) throw new AccountingValidationError(`Unknown or inactive account code(s): ${missing.join(", ")}.`);
  const now=new Date();
  const [counter]=await tx.insert(storeCounters).values({businessId:context.businessId,storeId,counterKey:"journal_entry",currentValue:1,updatedAt:now}).onConflictDoUpdate({target:[storeCounters.storeId,storeCounters.counterKey],set:{currentValue:sql`${storeCounters.currentValue}+1`,updatedAt:now}}).returning();
  const id=randomUUID();
  const [entry]=await tx.insert(journalEntries).values({id,businessId:context.businessId,storeId,entryNumber:`JE-${String(counter.currentValue).padStart(8,"0")}`,entryDate,description,sourceType:input.sourceType??null,sourceId:input.sourceId??null,reversalOfId:input.reversalOfId??null,idempotencyKey,requestFingerprint:fingerprint,createdByUserId:context.userId}).returning();
  await tx.insert(journalLines).values(lines.map((line)=>({id:randomUUID(),businessId:context.businessId,storeId,journalEntryId:id,accountId:(accountMap.get(line.accountCode) as any).id,description:line.description,debitMinor:line.debitMinor,creditMinor:line.creditMinor})));
  return {entry,replayed:false};
}

export async function createJournalEntry(db:any,context:RetailBusinessContext,input:JournalInput) {
  assertPermission(context,"finance.manage"); const storeId=requireStore(context);
  return withStoreWriteLock(storeId,()=>withSqliteWriteRetry<any>(()=>db.transaction(async(tx:any)=>{
    const result=await postJournalEntryInTransaction(tx,context,input);
    if(!result.replayed) await tx.insert(auditEvents).values({id:randomUUID(),businessId:context.businessId,actorUserId:context.userId,action:"accounting.journal_posted",entityType:"journal_entry",entityId:result.entry.id,metadata:{entryNumber:result.entry.entryNumber,sourceType:input.sourceType??"manual"}});
    return result;
  },{behavior:"immediate"})));
}

export async function listLedgerAccounts(db:any,context:RetailBusinessContext) {
  assertPermission(context,"finance.manage"); await ensureDefaultAccounts(db,context.businessId);
  return db.select().from(ledgerAccounts).where(and(eq(ledgerAccounts.businessId,context.businessId),eq(ledgerAccounts.isActive,true))).orderBy(asc(ledgerAccounts.code));
}

export async function listJournalEntries(db:any,context:RetailBusinessContext,limit=50) {
  assertPermission(context,"finance.manage"); const storeId=requireStore(context);
  const safeLimit=Number.isInteger(limit)?Math.max(1,Math.min(limit,200)):50;
  const entries=await db.select().from(journalEntries).where(and(eq(journalEntries.businessId,context.businessId),eq(journalEntries.storeId,storeId))).orderBy(desc(journalEntries.entryDate),desc(journalEntries.createdAt)).limit(safeLimit);
  if (!entries.length) return [];
  const entryIds=entries.map((entry:any)=>entry.id);
  const rows=await db.select({journalEntryId:journalLines.journalEntryId,line:journalLines,accountCode:ledgerAccounts.code,accountName:ledgerAccounts.name})
    .from(journalLines).innerJoin(ledgerAccounts,and(eq(journalLines.businessId,ledgerAccounts.businessId),eq(journalLines.accountId,ledgerAccounts.id)))
    .where(and(eq(journalLines.businessId,context.businessId),eq(journalLines.storeId,storeId),inArray(journalLines.journalEntryId,entryIds)));
  const linesByEntry=new Map<string,any[]>();
  for(const row of rows){const list=linesByEntry.get(row.journalEntryId)??[];list.push({line:row.line,accountCode:row.accountCode,accountName:row.accountName});linesByEntry.set(row.journalEntryId,list);}
  return entries.map((entry:any)=>({...entry,lines:linesByEntry.get(entry.id)??[]}));
}

async function ledgerRows(db:any,context:RetailBusinessContext,from?:string,to?:string) {
  const storeId=requireStore(context);
  const conditions:any[]=[eq(journalEntries.businessId,context.businessId),eq(journalEntries.storeId,storeId)];
  if(from) conditions.push(gte(journalEntries.entryDate,from));
  if(to) conditions.push(lte(journalEntries.entryDate,to));
  return db.select({entryDate:journalEntries.entryDate,entryNumber:journalEntries.entryNumber,description:journalEntries.description,accountCode:ledgerAccounts.code,accountName:ledgerAccounts.name,accountType:ledgerAccounts.accountType,debitMinor:journalLines.debitMinor,creditMinor:journalLines.creditMinor})
    .from(journalLines).innerJoin(journalEntries,and(eq(journalLines.businessId,journalEntries.businessId),eq(journalLines.storeId,journalEntries.storeId),eq(journalLines.journalEntryId,journalEntries.id)))
    .innerJoin(ledgerAccounts,and(eq(journalLines.businessId,ledgerAccounts.businessId),eq(journalLines.accountId,ledgerAccounts.id)))
    .where(and(...conditions));
}
function reportSafeMinor(value: bigint, label: string) {
  if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(Number.MIN_SAFE_INTEGER)) throw new AccountingValidationError(label + " exceeds the safe integer-paise reporting range.");
  return Number(value);
}
function reportTotals(rows: any[]) {
  const map = new Map<string, any>();
  for (const row of rows) {
    const current = map.get(row.accountCode) ?? { accountCode: row.accountCode, accountName: row.accountName, accountType: row.accountType, debits: 0n, credits: 0n };
    current.debits = BigInt(current.debits) + BigInt(row.debitMinor); current.credits = BigInt(current.credits) + BigInt(row.creditMinor); map.set(row.accountCode, current);
  }
  return [...map.values()];
}
export async function getTrialBalance(db:any,context:RetailBusinessContext,asOf:string) {
  assertPermission(context,"finance.manage"); if(!validDate(asOf)) throw new AccountingValidationError("As-of date must be YYYY-MM-DD.");
  const rows=await ledgerRows(db,context,undefined,asOf); const totals=reportTotals(rows);
  const accounts=totals.map(v=>{const debits=BigInt(v.debits),credits=BigInt(v.credits);return {accountCode:v.accountCode,accountName:v.accountName,accountType:v.accountType,debitsMinor:reportSafeMinor(debits,"Account debits"),creditsMinor:reportSafeMinor(credits,"Account credits"),debitBalanceMinor:reportSafeMinor(debits>credits?debits-credits:0n,"Debit balance"),creditBalanceMinor:reportSafeMinor(credits>debits?credits-debits:0n,"Credit balance")};}).sort((a,b)=>a.accountCode.localeCompare(b.accountCode));
  const totalDebitsMinor=reportSafeMinor(totals.reduce((n,v)=>n+BigInt(v.debits),0n),"Trial balance debits");
  const totalCreditsMinor=reportSafeMinor(totals.reduce((n,v)=>n+BigInt(v.credits),0n),"Trial balance credits");
  const totalDebitBalanceMinor=reportSafeMinor(accounts.reduce((n,a)=>n+BigInt(a.debitBalanceMinor),0n),"Trial balance debit balance");
  const totalCreditBalanceMinor=reportSafeMinor(accounts.reduce((n,a)=>n+BigInt(a.creditBalanceMinor),0n),"Trial balance credit balance");
  return {asOf,accounts,totalDebitsMinor,totalCreditsMinor,totalDebitBalanceMinor,totalCreditBalanceMinor};
}
export async function getProfitAndLoss(db:any,context:RetailBusinessContext,from:string,to:string) {
  assertPermission(context,"finance.manage"); if(!validDate(from)||!validDate(to)||from>to) throw new AccountingValidationError("Provide a valid date range (YYYY-MM-DD).");
  const rows=(await ledgerRows(db,context,from,to)).filter((row:any)=>["revenue","expense"].includes(row.accountType));
  const accounts=reportTotals(rows).map(v=>{const debits=BigInt(v.debits),credits=BigInt(v.credits);const {debits: _debits,credits: _credits,...account}=v;return {...account,debitsMinor:reportSafeMinor(debits,"Account debits"),creditsMinor:reportSafeMinor(credits,"Account credits"),balanceMinor:reportSafeMinor(v.accountType==="revenue"?credits-debits:debits-credits,"Account balance")};});
  const revenueMinor=reportSafeMinor(accounts.filter(a=>a.accountType==="revenue").reduce((n,a)=>n+BigInt(a.balanceMinor),0n),"Revenue total");
  const expensesMinor=reportSafeMinor(accounts.filter(a=>a.accountType==="expense").reduce((n,a)=>n+BigInt(a.balanceMinor),0n),"Expense total");
  return {from,to,accounts,revenueMinor,expensesMinor,netProfitMinor:reportSafeMinor(BigInt(revenueMinor)-BigInt(expensesMinor),"Net profit")};
}
export async function getBalanceSheet(db:any,context:RetailBusinessContext,asOf:string) {
  assertPermission(context,"finance.manage"); if(!validDate(asOf)) throw new AccountingValidationError("As-of date must be YYYY-MM-DD.");
  const rows=await ledgerRows(db,context,undefined,asOf);
  const accounts=reportTotals(rows).map(v=>{const debits=BigInt(v.debits),credits=BigInt(v.credits);const {debits: _debits,credits: _credits,...account}=v;return {...account,debitsMinor:reportSafeMinor(debits,"Account debits"),creditsMinor:reportSafeMinor(credits,"Account credits"),balanceMinor:reportSafeMinor(["asset","expense"].includes(v.accountType)?debits-credits:credits-debits,"Account balance")};});
  const sum=(values:any[])=>reportSafeMinor(values.reduce((n,a)=>n+BigInt(a.balanceMinor),0n),"Balance sheet total");
  const currentEarnings=reportSafeMinor(accounts.filter(a=>["revenue","expense"].includes(a.accountType)).reduce((n,a)=>n+(a.accountType==="revenue"?BigInt(a.balanceMinor):-BigInt(a.balanceMinor)),0n),"Current earnings");
  const permanent=accounts.filter(a=>["asset","liability","equity"].includes(a.accountType));
  const assetsMinor=sum(permanent.filter(a=>a.accountType==="asset")); const liabilitiesMinor=sum(permanent.filter(a=>a.accountType==="liability"));
  const equityMinor=reportSafeMinor(BigInt(sum(permanent.filter(a=>a.accountType==="equity")))+BigInt(currentEarnings),"Total equity");
  const liabilitiesAndEquityMinor=reportSafeMinor(BigInt(liabilitiesMinor)+BigInt(equityMinor),"Liabilities and equity");
  return {asOf,accounts:permanent,assetsMinor,liabilitiesMinor,equityMinor,currentEarningsMinor:currentEarnings,liabilitiesAndEquityMinor,balanced:assetsMinor===liabilitiesAndEquityMinor};
}
export async function getGeneralLedger(db:any,context:RetailBusinessContext,accountCode:string,from:string,to:string) {
  assertPermission(context,"finance.manage"); if(!accountCode||accountCode.length>20||!validDate(from)||!validDate(to)||from>to) throw new AccountingValidationError("A valid account code and date range are required.");
  const rows=await ledgerRows(db,context,from,to); const selected=rows.filter((row:any)=>row.accountCode===accountCode).sort((a:any,b:any)=>a.entryDate.localeCompare(b.entryDate)||a.entryNumber.localeCompare(b.entryNumber));
  let balance=0n; return {accountCode,from,to,lines:selected.map((row:any)=>{balance+=BigInt(row.debitMinor)-BigInt(row.creditMinor);return {...row,runningDebitBalanceMinor:reportSafeMinor(balance,"General ledger running balance")};})};
}

export async function reverseJournalEntry(db:any,context:RetailBusinessContext,entryId:string) {
  assertPermission(context,"finance.manage"); const storeId=requireStore(context);
  return withStoreWriteLock(storeId,()=>withSqliteWriteRetry<any>(()=>db.transaction(async(tx:any)=>{
    const [original]=await tx.select().from(journalEntries).where(and(eq(journalEntries.id,entryId),eq(journalEntries.businessId,context.businessId),eq(journalEntries.storeId,storeId))).limit(1);
    if(!original) return null;
    if(original.reversalOfId) throw new AccountingConflictError("A reversal entry cannot itself be reversed.");
    const [prior]=await tx.select({id:journalEntries.id}).from(journalEntries).where(and(eq(journalEntries.businessId,context.businessId),eq(journalEntries.reversalOfId,entryId))).limit(1);
    if(prior) return { entry: prior, replayed: true };
    const sourceLines=await tx.select({accountCode:ledgerAccounts.code,debitMinor:journalLines.debitMinor,creditMinor:journalLines.creditMinor,description:journalLines.description}).from(journalLines).innerJoin(ledgerAccounts,and(eq(journalLines.businessId,ledgerAccounts.businessId),eq(journalLines.accountId,ledgerAccounts.id))).where(and(eq(journalLines.businessId,context.businessId),eq(journalLines.storeId,storeId),eq(journalLines.journalEntryId,entryId)));
    const result=await postJournalEntryInTransaction(tx,context,{idempotencyKey:`reverse:${entryId}`,description:`Reversal of ${original.entryNumber}: ${original.description}`,entryDate:new Date().toISOString().slice(0,10),sourceType:"journal_reversal",sourceId:entryId,reversalOfId:entryId,lines:sourceLines.map((line:any)=>({accountCode:line.accountCode,debitMinor:line.creditMinor,creditMinor:line.debitMinor,description:line.description}))});
    await tx.insert(auditEvents).values({id:randomUUID(),businessId:context.businessId,actorUserId:context.userId,action:"accounting.journal_reversed",entityType:"journal_entry",entityId:entryId,metadata:{reversalEntryId:result.entry.id}});
    return result;
  },{behavior:"immediate"})));
}
