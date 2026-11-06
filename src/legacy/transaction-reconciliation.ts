import { parseCsv, looksLikeInstruction } from './doc-import';
import { fingerprint } from './calc-ref';
import { claimOnce } from './state-guard';
import type { State } from './types';

export type TxCategory = 'income' | 'groceries' | 'transfer' | 'purchase' | 'unknown';
export interface Transaction { id: string; date: string; description: string; amount: number; category: TxCategory; flagged: boolean; row: number; task: string | null }
export interface TaskMatch { task: string; due: string; title: string; status: 'verified' | 'missing' | 'pending'; transaction: string | null; reviewDate: string }
export interface TransactionBatch { id: string; file: string; at: string; basis: string; transactions: Transaction[]; matches: TaskMatch[]; issues: number[]; confirmedAt?: string; decision: string | null }
export function reconciliationBasis(s: State): string {
  return JSON.stringify([fingerprint('ef', s), s.plan, s.tasks.map(k => [k.id, k.due, k.status, k.history, k.link, k.verificationExpected]), s.decisions?.map(d => d.id)]);
}
const validDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(`${v}T12:00:00Z`)) && new Date(`${v}T12:00:00Z`).toISOString().slice(0, 10) === v;
export function classifyTransaction(description: string, amount: number): TxCategory {
  if (looksLikeInstruction(description)) return 'unknown';
  if (amount > 0 && /\b(payroll|salary|wages)\b/i.test(description)) return 'income';
  if (/\b(transfer|savings|tfsa|resp|rrsp)\b/i.test(description)) return 'transfer';
  if (amount < 0 && /\b(grocery|groceries|supermarket|food)\b/i.test(description)) return 'groceries';
  if (amount < 0 && /\b(laptop|vacuum|purchase)\b/i.test(description)) return 'purchase';
  return 'unknown';
}
/** A fixed-format demo statement. File text never selects tools or changes tasks. */
export function readTransactions(s: State, file: string, csv: string, id: string): TransactionBatch {
  const rows = parseCsv(csv), transactions: Transaction[] = [], issues: number[] = [];
  if ((rows[0] ?? []).map(x => x.trim().toLowerCase()).join(',') !== 'date,description,amount,task') throw new Error('header');
  rows.slice(1).forEach((r, i) => {
    const [date, description, amountText, task] = r.map(x => x.trim());
    const amount = Number(amountText);
    if (r.length !== 4 || !validDate(date) || !description || description.length > 500 || !amountText || !Number.isFinite(amount) || amount === 0 || Math.abs(amount) > 1e8) { issues.push(i + 2); return; }
    const flagged = looksLikeInstruction(description);
    transactions.push({ id: `${id}:${i + 2}`, date, description, amount, category: classifyTransaction(description, amount), flagged, row: i + 2, task: task || null });
  });
  const months = new Set(transactions.map(t => t.date.slice(0, 7)));
  const eligible = s.tasks.filter(k => k.status === 'todo' && k.kind === 'task' && months.has(k.due.slice(0, 7)));
  const matches = eligible.map((k): TaskMatch => {
    const candidates = transactions.filter(t => t.task === k.id && t.date.slice(0, 7) === k.due.slice(0, 7));
    const t = candidates[0];
    // A task ID is only a proposed link, not proof. The user explicitly confirms all proposed results.
    const purchase = k.link?.purchase && s.purchases.find(p => p.id === k.link.purchase);
    const expected = purchase ? purchase.plannedPrice ?? purchase.price : k.verificationExpected?.amount;
    const category = purchase ? 'purchase' : k.verificationExpected?.category;
    const status = candidates.length === 0 ? 'missing' : candidates.length === 1 && !t.flagged && category && t.category === category && t.amount < 0 && expected != null && Math.abs(-t.amount - expected) < 0.005 ? 'verified' : 'pending';
    const review = new Date(); review.setDate(review.getDate() + 3);
    return { task: k.id, due: k.due, title: k.title, status, transaction: candidates.length === 1 ? t.id : null, reviewDate: review.toLocaleDateString('en-CA') };
  });
  return { id, file, at: new Date().toISOString(), basis: reconciliationBasis(s), transactions, matches, issues, decision: s.decisions?.at(-1)?.id ?? null };
}
/** Confirmation saves verification separately from execution: it never marks a payment sent or deducts money. */
export function confirmTransactions(s: State, batch: TransactionBatch): boolean {
  if (batch.confirmedAt || batch.basis !== reconciliationBasis(s) || !batch.transactions.length || batch.matches.some(m => m.status !== 'verified' && !validDate(m.reviewDate))) return false;
  if (!claimOnce(s, `reconcile:${batch.id}`, 'transaction-reconciliation', { ref: batch.id, basis: batch.basis })) return false;
  batch.confirmedAt = new Date().toISOString();
  for (const m of batch.matches) {
    const task = s.tasks.find(k => k.id === m.task);
    if (task) task.reconciliation = { status: m.status, batch: batch.id, due: m.due, reviewDate: m.status === 'verified' ? null : m.reviewDate, confirmedAt: batch.confirmedAt };
  }
  const decision = s.decisions?.find(d => d.id === batch.decision);
  if (decision) { decision.transactionReconciliations ??= []; decision.transactionReconciliations.push({ batch: batch.id, at: batch.confirmedAt, matches: structuredClone(batch.matches) }); }
  return true;
}
