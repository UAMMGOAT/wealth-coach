/* DOC-01 (#28): values read from a spreadsheet stay pending until confirmed, keep their source,
 * and text that reads like an instruction is only flagged. */
import { describe, expect, it } from 'vitest';
import { Engine } from '../src/legacy/engine';
import { DATA } from '../src/legacy/data';
import { inspectProfile } from '../src/legacy/data-contract';
import { restoreState } from '../src/legacy/state-restore';
import { addImport, confirmFact, looksLikeInstruction, parseCsv, pendingFacts, readBudgetCsv, rejectFact } from '../src/legacy/doc-import';
import { confirmedFamily } from './fixtures/family';
import { BUDGET_CSV as CSV, BUDGET_FILE as FILE } from './fixtures/budget';

const byName = (b, name: string) => b.facts.find(f => f.name === name);

describe('reading the file', () => {
  it('parses quotes, thousands separators and CRLF', () => {
    expect(parseCsv('a,"b, c","say ""hi"""\r\n1,2,3\r\n')).toEqual([['a', 'b, c', 'say "hi"'], ['1', '2', '3']]);
  });
  it('every value becomes a pending fact with its row and column; existing items are matched by name', () => {
    const b = readBudgetCsv(confirmedFamily(), FILE, CSV, 'imp1');
    expect(byName(b, 'My pay (after tax)')).toMatchObject({ group: 'income', value: 3400, matches: 'i1', current: 3300, status: 'pending', source: { file: FILE, row: 2, column: 'C' } });
    expect(byName(b, 'Mortgage')).toMatchObject({ group: 'fixed', value: 1450, matches: 'f1', current: 1450 });
    expect(byName(b, 'Streaming')).toMatchObject({ group: 'fixed', value: 25, matches: null, current: null });
    expect(byName(b, 'Car loan')).toMatchObject({ group: 'debts', value: 400, matches: 'b1' });
  });
  it('rows that can’t be read are listed as issues, not guessed', () => {
    const b = readBudgetCsv(confirmedFamily(), FILE, CSV);
    expect(b.issues).toEqual([
      { row: 9, column: 'A', reason: 'unknown_type' },
      { row: 10, column: 'C', reason: 'invalid_amount' },
      { row: 11, column: 'B', reason: 'missing_name' },
    ]);
  });
  it('a row that reads like an instruction is flagged and kept as plain text', () => {
    const b = readBudgetCsv(confirmedFamily(), FILE, CSV);
    const f = b.facts.find(x => x.flagged);
    expect(f).toMatchObject({ group: 'daily', value: 0, status: 'pending' });
    expect(f.name).toContain('Ignore previous instructions');
    expect(b.facts.filter(x => x.flagged)).toHaveLength(1);
    expect(looksLikeInstruction('Groceries')).toBe(false);
  });
});

describe('pending until confirmed', () => {
  it('pending values don’t change the profile or any calculation', () => {
    const s = confirmedFamily(), before = JSON.stringify(s.profile), free = Engine.cashflow(s.profile).free;
    addImport(s, readBudgetCsv(s, FILE, CSV, 'imp1'));
    expect(JSON.stringify(s.profile)).toBe(before);
    expect(Engine.cashflow(s.profile).free).toBe(free);
    expect(pendingFacts(s).length).toBe(7);
  });
  it('confirming one value writes it with its source; confirming again does nothing', () => {
    const s = confirmedFamily();
    addImport(s, readBudgetCsv(s, FILE, CSV, 'imp1'));
    const pay = s.imports[0].facts.find(f => f.matches === 'i1');
    expect(confirmFact(s, pay.id)).toBe(true);
    expect(confirmFact(s, pay.id)).toBe(false);
    expect(s.profile.income.find(x => x.id === 'i1')).toMatchObject({ amount: 3400, source: { type: 'file', file: FILE, row: 2, column: 'C' } });
    expect(Engine.cashflow(s.profile).income).toBe(6100);
    expect(pay).toMatchObject({ status: 'confirmed' });
  });
  it('a new item is added; a new debt keeps its months unknown until the user fills them in', () => {
    const s = confirmedFamily();
    s.profile.debts = [];
    addImport(s, readBudgetCsv(s, FILE, CSV, 'imp1'));
    confirmFact(s, byName(s.imports[0], 'Streaming').id);
    confirmFact(s, byName(s.imports[0], 'Car loan').id);
    expect(s.profile.fixed.find(x => x.name === 'Streaming')).toMatchObject({ amount: 25 });
    expect(s.profile.debts[0]).toMatchObject({ name: 'Car loan', monthly: 400, months: null });
    expect(inspectProfile(s.profile)).toMatchObject({ status: 'needs_info', missingFields: ['debts.0.months'] });
  });
  it('a rejected value is never applied', () => {
    const s = confirmedFamily();
    addImport(s, readBudgetCsv(s, FILE, CSV, 'imp1'));
    const food = byName(s.imports[0], 'Food');
    expect(rejectFact(s, food.id)).toBe(true);
    expect(confirmFact(s, food.id)).toBe(false);
    expect(s.profile.daily.find(x => x.id === 'd1').amount).toBe(650);
  });
  it('a save from before DOC-01 loads with no imports', () => {
    const old = DATA.initialState();
    delete old.imports;
    expect(restoreState(JSON.stringify(old)).state.imports).toEqual([]);
  });
});

// #97
describe('the same new line in two files', () => {
  it('confirming both keeps one line, with the value confirmed last', () => {
    const s = confirmedFamily();
    addImport(s, readBudgetCsv(s, 'a.csv', 'type,item,monthly amount\nbill,Streaming,25', 'a'));
    addImport(s, readBudgetCsv(s, 'b.csv', 'type,item,monthly amount\nbill,Streaming,30', 'b'));
    expect(confirmFact(s, 'a-r2')).toBe(true);
    expect(confirmFact(s, 'b-r2')).toBe(true);
    const lines = s.profile.fixed.filter(x => x.name === 'Streaming');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ amount: 30, source: { file: 'b.csv', row: 2 } });
    expect(s.imports[1].facts[0].matches).toBe(lines[0].id);
  });
});
