import { $t } from './i18n';
import { U } from './util';
import { Store } from './store';
import { App } from './app';
import { Coach } from './coach';
import { Agent } from '../agent';
import { ViewPrefs } from './ui-preferences';
import { DATA } from './data';
import { analyzeAssets } from './asset-analysis';
import { assetRecords, assetValue, holdingValue, netWorth, saveAsset, saveLiability, archiveAsset, ACCOUNT_TYPES, PRODUCT_TYPES, PHYSICAL_TYPES, FUNDING_GOALS } from './assets';

const L = key => $t(`assets.${key}`);
const esc = value => U.esc(String(value ?? ''));
const money = value => value == null ? L('unknown') : U.money(value);
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Toronto' });
let dialog;
let draft = null;
let draftReason = 'valuation';
let base = '';
let showArchive = false;
const revision = () => JSON.stringify({ profile: Store.s.profile, purchases: Store.s.purchases, cats: Store.s.cats, plan: Store.s.plan });
const input = (name, label, value, attrs = '') => `<label><span>${esc(label)}</span><input name="${name}" value="${esc(value)}" ${attrs}></label>`;
const num = (name, label, value, attrs = '') => input(name, label, value, `type="number" ${attrs.includes('min=') ? '' : 'min="0"'} ${attrs.includes('max=') ? '' : 'max="1000000000000"'} ${attrs.includes('step=') ? '' : 'step="any"'} ${attrs}`);
const options = (values, current) => values.map(v => `<option value="${esc(v)}"${v === current ? ' selected' : ''}>${esc(v)}</option>`).join('');
const select = (name, label, values, current) => `<label><span>${esc(label)}</span><select name="${name}">${options(values, current)}</select></label>`;
const button = (action, label, id = '', cls = 'btn btn-sm btn-ghost') => `<button type="button" class="${cls}" data-action="${action}" data-id="${esc(id)}">${esc(label)}</button>`;
const fmtDate = a => a.date ?? L('undated');

export function assetPanel(s) {
  const n = netWorth(s);
  return `<section class="sec asset-panel" data-k="sec-assets">
    <div class="asset-net"><span>${L('netWorth')} · CAD</span><strong>${money(n.net)}</strong></div>
    <div class="asset-totals"><span>${L('totalAssets')}<b>${money(n.assets)}</b></span><span>${L('totalDebt')}<b>${money(n.liabilities)}</b></span></div>
    <p class="fine">${n.complete ? L('complete') : L('partial')}</p>
    <div class="asset-mini-list">${n.values.map(a => `<button type="button" data-action="asset-edit" data-id="${esc(a.id)}"><span>${esc(a.name)}<small>${esc(a.date ?? L('undated'))}</small></span><b>${money(a.value)}</b></button>`).join('')}</div>
    <p class="fine">${L('manual')}</p><div class="card-actions">${button('assets-open', L('manage'))}${button('assets-analyze', L('analyze'))}</div>
  </section>`;
}

function analysisView(s) {
  const a = analyzeAssets(s, today()), last = a.lastUpdate;
  const goals = FUNDING_GOALS.map(k => `<div><span>${L(`goals.${k}`)}</span><b>${money(k === 'fund' ? a.funding.purchases : a.funding[{ ef: 'emergency', edu: 'education', retire: 'retirement' }[k]])}</b></div>`).join('');
  return `<section class="asset-analysis"><h3>${L('analysisTitle')}</h3>${last ? `<p>${L('changed')}: ${esc(L(`reasons.${last.reason}`))} · ${esc(last.at.slice(0, 10))}</p><p>${L('changeValue')}: <b>${money(last.delta)}</b></p><p class="fine">${L('notReturn')}</p>` : ''}
    ${last?.fundingChanges?.some(x => x.delta !== 0) ? `<div class="asset-mini-list">${last.fundingChanges.filter(x => x.delta !== 0).map(x => `<div><span>${L(`goals.${x.goal}`)}</span><b>${money(x.before)} → ${money(x.after)}</b></div>`).join('')}</div>` : ''}<h4>${L('goalTotals')}</h4><div class="asset-mini-list">${goals}</div>
    ${a.goals.emergency ? `<p>${L('goals.ef')} · ${L('gap')}: <b>${money(a.goals.emergency.gap)}</b></p>` : ''}
    ${a.goals.education ? `<p>${L('goals.edu')} · ${L('projected')}: <b>${money(a.goals.education.projectedBalance)}</b>${a.goals.education.neededPerMonth == null ? '' : ` · ${L('needed')}: <b>${money(a.goals.education.neededPerMonth)}</b>`}</p>` : ''}
    ${a.goals.retirement ? `<p>${L('goals.retire')} · ${L('projected')}: <b>${money(a.goals.retirement.projectedBalance)}</b></p>` : ''}
    ${!a.monthly ? `<p class="fine">${L('needProfile')}</p>` : ''}${!a.wholePlanReady ? `<p class="fine">${L('wholePlan')}</p>` : ''}
    <p class="fine">${L('assumptions')}</p><div class="card-actions">${button('assets-discuss', L('discuss'))}${button('assets-reminder', L('review'))}</div></section>`;
}

function listView() {
  draft = null;
  const s = Store.s, n = netWorth(s), records = assetRecords(s.profile);
  const row = a => `<article class="asset-record"><div><b>${esc(a.name)}</b><span>${esc(a.accountType)} · ${esc(a.currency)} · ${esc(fmtDate(a))}</span>${a.allocations.length ? `<small>${a.allocations.map(x => `${esc(L(`goals.${x.goal}`))}: ${money(x.amount)}`).join(' · ')}</small>` : ''}</div><div class="asset-record-value"><b>${money(assetValue(a))}</b>${button('asset-edit', L('edit'), a.id)}${a.core ? '' : button('asset-archive', L(a.archived ? 'restore' : 'archive'), a.id)}</div></article>`;
  dialog.innerHTML = `<div class="asset-dialog-head"><div><p class="eyebrow">${L('subtitle')}</p><h2 id="assetTitle">${L('title')}</h2></div>${button('assets-close', L('close'))}</div>
    <div class="asset-overview"><div><span>${L('totalAssets')}</span><strong>${money(n.assets)}</strong></div><div><span>${L('totalDebt')}</span><strong>${money(n.liabilities)}</strong></div><div><span>${L('netWorth')}</span><strong>${money(n.net)}</strong></div></div>
    <p class="fine">CAD · ${n.complete ? L('complete') : L('partial')} · ${L('manual')}</p>
    <div class="asset-add-grid">${['savings', 'investment', 'physical'].map(k => button('asset-add', L(`addKinds.${k}`), k, 'asset-add-tile')).join('')}</div>
    <div class="asset-columns"><div>${['savings', 'investment', 'physical'].map(k => `<section class="asset-group"><h3>${L(`kinds.${k}`)}</h3>${records.filter(a => a.kind === k && !a.archived).map(row).join('') || `<p class="fine">${L('empty')}</p>`}</section>`).join('')}
    <section class="asset-group"><div class="sec-h"><h3>${L('kinds.liability')}</h3>${button('liability-add', L('addKinds.liability'))}</div>${n.debts.map(d => `<article class="asset-record"><div><b>${esc(d.name)}</b><span>${esc(d.date ?? L('undated'))}</span></div><div class="asset-record-value"><b>${money(d.outstanding)}</b>${button('liability-edit', L('edit'), d.id)}</div></article>`).join('')}</section>
    ${records.some(a => a.archived) ? `<details${showArchive ? ' open' : ''}><summary>${L('archived')}</summary>${records.filter(a => a.archived).map(row).join('')}</details>` : ''}</div>
    <aside>${analysisView(s)}<h3>${L('history')}</h3><ul class="asset-history">${(s.profile.assetBook?.history ?? []).slice(-5).reverse().map(h => `<li>${esc(h.at.slice(0, 10))} · ${esc(L(`reasons.${h.reason}`))}<br>${esc(records.find(a => a.id === h.id)?.name ?? s.profile.debts.find(d => d.id === h.id)?.name ?? h.id)} · ${money(h.delta)}</li>`).join('') || `<li>${L('noHistory')}</li>`}</ul></aside></div>`;
}

function defaultAsset(kind) {
  return { id: U.uid('asset'), kind, name: '', accountType: kind === 'physical' ? 'Home' : kind === 'investment' ? 'TFSA' : 'Savings / HISA', institution: '', currency: 'CAD', fx: 1, fxDate: null, date: today(), source: '', mode: 'balance', balance: null, cash: 0, ownership: 100, available: kind === 'savings', allocations: [], holdings: [] };
}
function blankHolding() {
  return { id: U.uid('holding'), type: 'ETF', name: '', symbol: '', exchange: '', quantity: null, unitPrice: null, value: null, rate: null, maturity: null, redeemable: true };
}
function holdingForm(h, i) {
  const pre = `holding-${i}-`;
  return `<fieldset class="asset-holding"><legend>${L('holdings')} ${i + 1}</legend><div class="asset-form-grid">${select(pre + 'type', L('productType'), PRODUCT_TYPES, h.type)}${input(pre + 'name', L('holdingName'), h.name, 'required maxlength="100"')}${input(pre + 'symbol', L('symbol'), h.symbol, 'maxlength="40"')}${input(pre + 'exchange', L('exchange'), h.exchange, 'maxlength="40"')}${num(pre + 'quantity', L('quantity'), h.quantity)}${num(pre + 'unitPrice', L('price'), h.unitPrice)}${num(pre + 'value', L('holdingValue'), h.value)}${num(pre + 'rate', L('rate'), h.rate, 'max="100"')}${input(pre + 'maturity', L('maturity'), h.maturity, 'type="date"')}</div><label class="chk"><input type="checkbox" name="${pre}redeemable"${h.redeemable ? ' checked' : ''}>${L('redeemable')}</label>${button('holding-remove', L('removeHolding'), h.id)}<p class="fine">${money(holdingValue(h))} · ${esc(draft.currency)}</p></fieldset>`;
}
function editorView() {
  const a = draft;
  const debt = a.kind === 'liability';
  dialog.innerHTML = `<div class="asset-dialog-head"><h2 id="assetTitle">${L(`kinds.${a.kind}`)}</h2>${button('assets-close', L('close'))}</div><form id="assetForm">
    <p class="asset-error" id="assetError" role="alert" tabindex="-1"></p><div class="asset-form-grid">${input('name', L('name'), a.name, 'required maxlength="80"')}
    ${debt ? `${num('outstanding', L('principal'), a.outstanding)}${input('balanceDate', L('date'), a.balanceDate, `type="date" required max="${today()}"`)}${num('monthly', L('monthly'), a.monthly)}${num('months', L('months'), a.months, 'step="1" max="1200"')}${num('interestRate', L('rate'), a.interestRate, 'max="100"')}<label><span>${L('linkedAsset')}</span><select name="assetId"><option value="">${L('none')}</option>${assetRecords(Store.s.profile).filter(x => !x.archived).map(x => `<option value="${esc(x.id)}"${x.id === a.assetId ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>`
    : `${select('accountType', L('accountType'), a.kind === 'physical' ? PHYSICAL_TYPES : ACCOUNT_TYPES, a.accountType)}${input('institution', L('institution'), a.institution, 'maxlength="80"')}${a.core ? '' : select('currency', L('currency'), ['CAD', 'USD', 'EUR', 'GBP'], a.currency)}${input('date', L('date'), a.date ?? today(), `type="date" required max="${today()}"`)}${input('source', L('source'), a.source, 'maxlength="160"')}${a.kind === 'physical' ? num('ownership', L('ownership'), a.ownership, 'min="0.01" max="100"') : ''}
    ${a.currency !== 'CAD' ? `${num('fx', L('fx'), a.fx, 'required min="0.000001" max="10000"')}${input('fxDate', L('fxDate'), a.fxDate ?? today(), `type="date" required max="${today()}"`)}` : ''}
    ${a.kind === 'investment' && !a.core ? `<label><span>${L('mode')}</span><select name="mode"><option value="balance"${a.mode === 'balance' ? ' selected' : ''}>${L('modes.balance')}</option><option value="holdings"${a.mode === 'holdings' ? ' selected' : ''}>${L('modes.holdings')}</option></select></label>` : ''}
    ${a.mode === 'balance' ? num('balance', L('balance'), a.balance) : num('cash', L('cash'), a.cash)}`}</div>
    ${debt ? `<p class="fine">${L('debtNote')}</p>` : `${a.mode === 'holdings' ? `<p class="fine">${L('holdingNote')}</p>${a.holdings.map(holdingForm).join('')}${button('holding-add', L('addHolding'))}` : ''}
    ${a.core ? `<p class="fine">${L('coreNote')}</p>` : a.kind === 'physical' ? `<p class="fine">${L('physicalNote')}</p>` : `<label class="chk"><input type="checkbox" name="available"${a.available ? ' checked' : ''}>${L('accessible')}</label><p class="fine">${L('accessibleNote')}</p><fieldset><legend>${L('funding')}</legend><div class="asset-form-grid">${FUNDING_GOALS.map(k => num(`goal-${k}`, L(`goals.${k}`), a.allocations.find(x => x.goal === k)?.amount ?? 0)).join('')}</div><p class="fine">${L('fundingNote')}</p></fieldset>`}
    <label><span>${L('reason')}</span><select name="reason">${['deposit', 'withdrawal', 'trade', 'valuation', 'correction', 'unknown'].map(k => `<option value="${k}"${k === draftReason ? ' selected' : ''}>${L(`reasons.${k}`)}</option>`).join('')}</select></label>`}
    <div class="asset-form-actions">${button('assets-back', L('cancel'))}<button type="submit" class="btn btn-primary">${L('save')}</button></div></form>`;
  dialog.querySelector('form').addEventListener('submit', submit);
}

function readForm() {
  const f = new FormData(dialog.querySelector('form'));
  const number = key => f.get(key) == null || String(f.get(key)).trim() === '' ? null : Number(f.get(key));
  if (draft.kind === 'liability') {
    for (const k of ['outstanding', 'monthly', 'months', 'interestRate']) draft[k] = number(k);
    draft.name = String(f.get('name')); draft.balanceDate = String(f.get('balanceDate') || '') || null; draft.assetId = String(f.get('assetId') || '') || null;
  } else {
    for (const k of ['name', 'accountType', 'institution', 'currency', 'source', 'mode']) if (f.has(k)) draft[k] = String(f.get(k));
    for (const k of ['balance', 'cash', 'ownership', 'fx']) if (f.has(k)) draft[k] = number(k);
    draft.date = String(f.get('date') || '') || null;
    if (f.has('fxDate')) draft.fxDate = String(f.get('fxDate') || '') || null;
    if (!draft.core && draft.kind !== 'physical') {
      draft.available = f.has('available');
      draft.allocations = FUNDING_GOALS.map(goal => ({ goal, amount: number(`goal-${goal}`) ?? 0 })).filter(x => x.amount !== 0);
    }
    draft.holdings.forEach((h, i) => {
      const pre = `holding-${i}-`;
      if (!f.has(pre + 'name')) return;
      for (const k of ['name', 'type', 'symbol', 'exchange']) h[k] = String(f.get(pre + k));
      for (const k of ['quantity', 'unitPrice', 'value', 'rate']) h[k] = number(pre + k);
      h.maturity = String(f.get(pre + 'maturity') || '') || null; h.redeemable = f.has(pre + 'redeemable');
    });
  }
  draftReason = String(f.get('reason') || 'correction');
  return draftReason;
}
async function submit(e) {
  e.preventDefault();
  const reason = readForm();
  try {
    if (revision() !== base) throw new Error('conflict');
    // Validate and apply on a clone so a failed save cannot partially mutate the profile.
    const copy = structuredClone(Store.s);
    if (draft.kind === 'liability') saveLiability(copy, draft, today()); else saveAsset(copy, draft, reason, today());
    Store.set(s => { s.profile = copy.profile; });
    Coach.recheckSoon({ reason: L('saved') });
    U.toast(L(Store.saveOk ? 'saved' : 'savedLocal'));
    listView();
    await Coach.post('overview', { role: 'note', text: L('autoSummary') });
    if (Agent.enabled()) await Agent.ask('overview', L('analysisPrompt'));
  } catch (err) {
    const error = dialog.querySelector('#assetError');
    if (error) { error.textContent = L(`errors.${['conflict', 'invalid', 'futureDate', 'dateRequired', 'core', 'physicalFunding', 'locked', 'lockedGic', 'overallocated'].includes(err.message) ? err.message : 'invalid'}`); error.focus(); }
  }
}

function open() {
  ViewPrefs.reveal('assets');
  App.render();
  listView();
  if (!dialog.open) dialog.showModal();
}
function edit(id, kind) {
  if (!dialog.open) open();
  const value = id ? assetRecords(Store.s.profile).find(a => a.id === id) : defaultAsset(kind);
  if (!value) return;
  draft = structuredClone(value); draftReason = 'valuation'; base = revision(); editorView();
}
async function discuss() {
  dialog.close();
  Store.set(s => { s.active = 'overview'; });
  App.showTab('coach');
  if (Agent.enabled()) {
    const answered = await Agent.ask('overview', L('analysisPrompt'));
    if (answered) return;
  }
  await Coach.post('overview', { text: L('fallback') });
  open();
}
export const AssetsUI = {
  init() {
    dialog = document.createElement('dialog'); dialog.id = 'assetDialog'; dialog.className = 'asset-dialog'; dialog.setAttribute('aria-labelledby', 'assetTitle'); document.body.append(dialog);
    document.addEventListener('change', e => {
      if (!draft || !dialog.contains(e.target)) return;
      if (e.target.name === 'currency' || e.target.name === 'mode') {
        const name = e.target.name;
        readForm();
        if (name === 'currency' && draft.currency !== 'CAD') { draft.fx = null; draft.fxDate = null; }
        if (draft.mode === 'holdings' && !draft.holdings.length) draft.holdings.push(blankHolding());
        editorView();
      }
    });
  },
  handle(action, el) {
    if (!['assets-', 'asset-', 'liability-', 'holding-'].some(prefix => action.startsWith(prefix))) return false;
    const id = el.dataset.id;
    if (action === 'assets-open') open();
    if (action === 'assets-close') dialog.close();
    if (action === 'assets-back') listView();
    if (action === 'asset-add') edit(null, id);
    if (action === 'asset-edit') edit(id);
    if (action === 'liability-add' || action === 'liability-edit') {
      if (!dialog.open) open();
      const d = Store.s.profile.debts.find(x => x.id === id);
      draft = { id: d?.id ?? U.uid('debt'), name: '', outstanding: null, balanceDate: today(), monthly: null, months: null, interestRate: null, assetId: null, ...structuredClone(d ?? {}), kind: 'liability' };
      base = revision(); editorView();
    }
    if (action === 'holding-add' || action === 'holding-remove') {
      readForm();
      if (action === 'holding-add') draft.holdings.push(blankHolding()); else draft.holdings = draft.holdings.filter(h => h.id !== id);
      editorView();
    }
    if (action === 'asset-archive') {
      Store.set(s => archiveAsset(s, id)); showArchive = true; Coach.recheckSoon({ reason: L('saved') }); listView();
      if (Agent.enabled()) void Agent.ask('overview', L('analysisPrompt'));
    }
    if (action === 'assets-analyze') open();
    if (action === 'assets-discuss') void discuss();
    if (action === 'assets-reminder') {
      if (!Store.s.tasks.some(k => k.group === 'asset-review' && k.status === 'todo')) App.addTask({ title: L('reviewTask'), due: U.daysFrom(DATA.NOW, 30), kind: 'reminder', repeat: 'monthly', thread: 'overview', group: 'asset-review' });
      U.toast(L('reviewAdded'));
    }
    return true;
  },
};
