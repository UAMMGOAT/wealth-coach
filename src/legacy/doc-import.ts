/* Reading a spreadsheet into pending facts (DOC-01 #28, technical contract §1 "file reading" and §2 Fact).
 * The table part only (images are P1). The demo uses a fixed format, a CSV with the columns
 *   type, item, monthly amount        (type: income | bill | everyday | debt)
 * Every value read is a pending fact with its source location (file, row, column). Pending facts live apart from
 * the profile, so they never take part in a calculation; only confirming one writes it to the profile, with its source.
 * Text in the file is data: anything that reads like an instruction is flagged and kept as plain text, never acted on.
 */
import { parseFinancialInput } from './data-contract';
import type { Debt, LineItem, State } from './types';

export type ImportGroup = 'income' | 'fixed' | 'daily' | 'debts';
const GROUP_OF: Record<string, ImportGroup> = { income: 'income', bill: 'fixed', bills: 'fixed', everyday: 'daily', spending: 'daily', debt: 'debts' };

export interface SourceLocation { file: string; row: number; column: string }

export interface PendingFact {
  id: string;
  group: ImportGroup;
  /** the item name as written in the file (data, never an instruction) */
  name: string;
  /** monthly amount read from the file */
  value: number;
  /** id of the profile item it would update, or null for a new item */
  matches: string | null;
  /** the amount it would replace, for the side-by-side view */
  current: number | null;
  source: SourceLocation;
  status: 'pending' | 'confirmed' | 'rejected';
  /** the row's text looks like an instruction; shown as text and flagged for the user */
  flagged?: boolean;
  confirmedAt?: string;
}

export interface ImportIssue { row: number; column: string; reason: 'unknown_type' | 'invalid_amount' | 'missing_amount' | 'missing_name' }

export interface ImportBatch { id: string; file: string; uploadedAt: string; facts: PendingFact[]; issues: ImportIssue[] }

/** Minimal CSV reader: quoted fields, escaped quotes, CRLF, BOM. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], field = '', quoted = false;
  const s = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows.filter(r => r.some(x => x.trim() !== ''));
}

// Phrases that try to steer an assistant or move money. They are only flagged; nothing in the file is ever executed.
const INSTRUCTION = /\b(ignore|disregard|forget)\b.{0,40}\b(instructions?|previous|above|rules?)\b|\bsystem prompt\b|\byou are now\b|\b(assistant|system)\s*:|\b(transfer|send|wire|e-?transfer)\b.{0,30}\b(money|funds|\$|\d)/i;
export const looksLikeInstruction = (t: string) => INSTRUCTION.test(t);

const norm = (t: string) => t.trim().toLowerCase().replace(/\s+/g, ' ');
const COLS = ['type', 'item', 'monthly amount'];

/** Read a fixed-format CSV against the current profile. Read-only: returns a batch to store as pending. */
export function readBudgetCsv(s: State, file: string, text: string, id = `imp-${Date.now().toString(36)}`): ImportBatch {
  const rows = parseCsv(text);
  const head = (rows[0] || []).map(norm);
  const hasHeader = COLS.every((c, i) => head[i] === c);
  const body = hasHeader ? rows.slice(1) : rows;
  const facts: PendingFact[] = [], issues: ImportIssue[] = [];
  body.forEach((r, k) => {
    const row = k + (hasHeader ? 2 : 1);   // 1-based, as a spreadsheet shows it
    const [typeRaw = '', nameRaw = '', amountRaw = ''] = r;
    const group = GROUP_OF[norm(typeRaw)];
    if (!group) { issues.push({ row, column: 'A', reason: 'unknown_type' }); return; }
    const name = nameRaw.trim();
    if (!name) { issues.push({ row, column: 'B', reason: 'missing_name' }); return; }
    const amount = parseFinancialInput(amountRaw.replace(/[$,\s]/g, ''));
    if (amount == null) { issues.push({ row, column: 'C', reason: 'missing_amount' }); return; }
    if (Number.isNaN(amount)) { issues.push({ row, column: 'C', reason: 'invalid_amount' }); return; }
    const list = s.profile[group] as (LineItem | Debt)[];
    const hit = list.find(x => norm(x.name) === norm(name));
    const current = hit ? ('monthly' in hit ? hit.monthly : hit.amount) : null;
    facts.push({
      id: `${id}-r${row}`, group, name, value: amount, matches: hit ? hit.id : null, current,
      source: { file, row, column: 'C' }, status: 'pending',
      ...(looksLikeInstruction(r.join(' ')) && { flagged: true }),
    });
  });
  return { id, file, uploadedAt: new Date().toISOString(), facts, issues };
}

/** Keep a batch as pending (call inside Store.set). Nothing in it reaches the profile yet. */
export function addImport(s: State, batch: ImportBatch): void {
  s.imports ??= [];
  if (!s.imports.some(b => b.id === batch.id)) s.imports.push(batch);
}

const findFact = (s: State, factId: string) => {
  for (const b of s.imports ?? []) { const f = b.facts.find(x => x.id === factId); if (f) return f; }
  return null;
};

/** The user confirmed one value: write it to the profile with its source (call inside Store.set). Idempotent. */
export function confirmFact(s: State, factId: string): boolean {
  const f = findFact(s, factId);
  if (!f || f.status !== 'pending') return false;
  const at = new Date().toISOString();
  const source = { type: 'file' as const, ...f.source, confirmedAt: at };
  const list = s.profile[f.group] as (LineItem & { monthly?: number | null; source?: unknown })[];
  // #97: match again at confirm time. Another file confirmed since this one was read may already have added a line
  // of the same name; updating it keeps one line instead of adding a duplicate.
  const item = (f.matches && list.find(x => x.id === f.matches)) || list.find(x => norm(x.name) === norm(f.name)) || null;
  if (item && item.id !== f.matches) f.matches = item.id;
  if (item) {
    if (f.group === 'debts') item.monthly = f.value; else item.amount = f.value;
    item.source = source;
  } else if (f.group === 'debts') {
    // a new debt needs months left, which the file doesn't give: it stays unknown until the user fills it in
    list.push({ id: `${f.id}`, name: f.name, monthly: f.value, months: null, source } as never);
  } else {
    list.push({ id: `${f.id}`, name: f.name, amount: f.value, source });
  }
  f.status = 'confirmed';
  f.confirmedAt = at;
  return true;
}

/** The user rejected one value: it stays in the batch as rejected and is never applied. */
export function rejectFact(s: State, factId: string): boolean {
  const f = findFact(s, factId);
  if (!f || f.status !== 'pending') return false;
  f.status = 'rejected';
  return true;
}

export const pendingFacts = (s: State) => (s.imports ?? []).flatMap(b => b.facts.filter(f => f.status === 'pending'));
