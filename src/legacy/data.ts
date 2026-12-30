/* Monetra — fictional data and constants
 * Region: Canada. Amounts are in Canadian dollars (CAD). All numbers are examples.
 * Text comes from the data section of locales/en.js.
 */
'use strict';

import { $t } from './i18n';
import type { State, Thread } from './types';
import { newMemoryOwnerId } from './memory-owner';
import { DATASET_VERSION, FINANCIAL_CONTEXT, STATE_SCHEMA_VERSION } from './data-contract';

export const DATA = (() => {
  const L = k => $t(`data.${k}`);
  const VERSION = STATE_SCHEMA_VERSION;   // v4: states currency, unit, after-tax monthly income basis and fixture version; v3 values upgrade unchanged
  const NOW = new Date(2026, 9, 27, 10, 0);   // "today" in the demo
  const START = '2026-11';                     // plans start next month
  const BASE_YEAR = 2026;
  const COACH = L('coach');
  const HORIZON = 18;                          // months shown on charts
  const REGION = { country: L('country'), currency: 'CAD', taxYear: 2026, fileBy: '2027-04-30' };

  // Topics in the conversation. Each keeps its own progress; all share one financial profile.
  const KINDS = {
    overview:      { title: L('kinds.overview'), icon: '🏠' },
    purchase:      { title: L('kinds.purchase'), icon: '🛒' },
    emergency:     { title: L('kinds.emergency'), icon: '🛟' },
    review:        { title: L('kinds.review'), icon: '📅' },
    tax:           { title: L('kinds.tax'), icon: '🧾' },
    'cat-retire':  { title: L('kinds.cat-retire'), icon: '🌅' },
    'cat-edu':     { title: L('kinds.cat-edu'), icon: '🎒' },
    'cat-protect': { title: L('kinds.cat-protect'), icon: '☂️' },
    'cat-estate':  { title: L('kinds.cat-estate'), icon: '📜' },
    'cat-invest':  { title: L('kinds.cat-invest'), icon: '🌱' },
  };

  // Progress in the topic header: how many steps the user still has before deciding.
  // A topic's internal stage (0–6) maps to these 4 steps: 0–1 tell, 2–3 see options, 4–5 decide, 6 act and review
  const PHASES = L('phases');
  const PHASE_OF = [0, 0, 1, 1, 2, 2, 3];

  // label, short and why come from the copy
  const STABILITY = {
    stable:   { ...L('stability.stable'), base: 3 },
    variable: { ...L('stability.variable'), base: 4 },
    volatile: { ...L('stability.volatile'), base: 6 },
  };
  const FAMILY = {
    self: { ...L('family.self'), add: 0 },
    kids: { ...L('family.kids'), add: 1 },
    sole: { ...L('family.sole'), add: 2 },
  };

  // Strategy by purpose: account types and general principles only, no specific products (emergency / short / education / retirement)
  const PURPOSE = L('purpose');

  const DECOR = [
    { id: 'plant',    name: L('decor.plant'),    icon: '🌵', cost: 40 },
    { id: 'rug',      name: L('decor.rug'),      icon: '🟩', cost: 60 },
    { id: 'lamp',     name: L('decor.lamp'),     icon: '💡', cost: 80 },
    { id: 'lights',   name: L('decor.lights'),   icon: '✨', cost: 100 },
    { id: 'painting', name: L('decor.painting'), icon: '🖼️', cost: 120 },
    { id: 'cat',      name: L('decor.cat'),      icon: '🐈', cost: 160 },
  ];
  const POINT_RULES = [
    [L('points.onboard'), 20], [L('points.plan'), 30], [L('points.task'), 10],
    [L('points.review'), 20], [L('points.taxDoc'), 5], [L('points.info'), 5],
  ];

  // Kenney Mini Characters (CC0), pre-rendered in public/room/characters
  const AVATAR = {
    characters: ['female-a', 'female-b', 'female-c', 'female-d', 'female-e', 'female-f', 'male-a', 'male-b', 'male-c', 'male-d', 'male-e', 'male-f', 'male-g'],
    default: 'female-f',
  };

  // Six planning areas: need = [item, known or not]; item text matches the checks below by order
  const C = L('cats');
  const need = (key, known) => C[key].need.map((label, i) => [label, known[i]]);
  const CATEGORIES = [
    { key: 'tax', name: C.tax.name, icon: '🧾', thread: 'tax',
      need: need('tax', [() => true, s => !!s.tax.province, s => s.tax.yearOk, () => false]), decide: C.tax.decide },
    { key: 'estate', name: C.estate.name, icon: '📜', thread: 'cat-estate',
      need: need('estate', [() => true, () => true, s => s.cats.estate.answer != null, () => false]), decide: C.estate.decide },
    { key: 'protect', name: C.protect.name, icon: '☂️', thread: 'cat-protect',
      need: need('protect', [() => true, s => s.onboarded, s => s.cats.protect.answer != null]), decide: C.protect.decide },
    { key: 'retire', name: C.retire.name, icon: '🌅', thread: 'cat-retire',
      need: need('retire', [() => true, () => true, s => s.cats.retire.age != null, () => false]), decide: C.retire.decide },
    { key: 'edu', name: C.edu.name, icon: '🎒', thread: 'cat-edu',
      need: need('edu', [() => true, () => true, s => s.cats.edu.target != null]), decide: C.edu.decide },
    { key: 'invest', name: C.invest.name, icon: '🌱', thread: 'cat-invest',
      need: need('invest', [() => true, () => true, s => s.cats.invest.answer != null, () => false]), decide: C.invest.decide },
  ];

  // October transactions (sample): actual everyday spending, and money moved to each long-term goal
  const REVIEW = {
    month: '2026-10', label: L('review.label'), txCount: 74,
    actual: { d1: 900, d2: 140, d3: 380, d4: 230, d5: 210 },
    saved: { ef: 500, edu: 300, retire: 0 },
    notes: L('review.notes'),
  };

  // 2026 tax year documents (filed in spring 2027). The app only organizes, checks and drafts.
  // fields / sample are [text, value]; the tax draft reads by position (taxDraft in cards.js), not by text
  const X = L('tax');
  const TAX_DOCS = [
    { id: 'noa', name: X.noa, status: 'extracted',
      fields: [[X.rrspRoom, 9600], [X.lastResult, X.lastResultVal], [X.filingStatus, X.filed]] },
    { id: 'pay1', name: X.pay1, status: 'extracted', fields: [[X.ytdIncome, 41500], [X.taxPaid, 6300]] },
    { id: 'pay2', name: X.pay2, status: 'extracted', fields: [[X.ytdIncome, 27500], [X.taxPaid, 3100]] },
    { id: 't4', name: X.t4, status: 'pending', expect: X.t4Expect, remindMonth: '2027-03',
      file: X.t4File, sample: [[X.meIncome, 50000], [X.meTax, 7600], [X.paIncome, 33000], [X.paTax, 3700]] },
    { id: 'rrsp', name: X.rrsp, status: 'missing', file: X.rrspFile, sample: [[X.rrspAmt, 2000], [X.inLimit, X.inLimitYes]] },
    { id: 'care', name: X.care, status: 'missing', file: X.careFile, sample: [[X.careAmt, 3600], [X.whoClaims, X.lowerEarner]] },
    { id: 't5', name: X.t5, status: 'missing', optional: true, naNote: X.t5Note,
      file: 'T5_2026.pdf', sample: [[X.interest, 85]] },
    { id: 'med', name: X.med, status: 'missing', optional: true, file: X.medFile, sample: [[X.medAmt, 1450], [X.any12, X.yes]] },
    { id: 'don', name: X.don, status: 'missing', optional: true, file: X.donFile, sample: [[X.donAmt, 300]] },
  ];

  const PROV = L('provinces');
  const PROVINCES = ['ON', 'BC', 'AB', 'QC', 'OT'].map(k => [k, PROV[k]]);

  function newThread(kind: string): Thread {
    return { id: kind, kind, ...KINDS[kind], status: 'active', stage: 0, messages: [], ctx: {}, unread: 0, typing: false };
  }

  function initialState(): State {
    const I = L('init'), N = I.names, P = I.purchases;
    return {
      version: VERSION,
      dataVersion: DATASET_VERSION,
      events: [],
      decisions: [],
      imports: [],
      memories: [],
      memoryOwnerId: newMemoryOwnerId(),
      memoryRevision: 0,
      onboarded: false,
      points: 30,
      pointsLog: [{ at: NOW.toISOString(), reason: I.welcome, delta: 30 }],
      awarded: {},
      user: { name: I.userName, age: 34, character: 'female-f' },
      decor: { owned: [], hidden: [] },
      // Acceptance fixture: after-tax income 6,000 a month; must-pay 3,700 (bills 2,500 + essentials 800 + car loan 400); optional spending 800;
      // 1,500 a month to allocate = emergency fund 500 + education 300 + purchases 700. The emergency fund holds 6,000; the target is 11,100 at the 3 months the user confirms
      profile: {
        currency: FINANCIAL_CONTEXT.currency,
        amountUnit: FINANCIAL_CONTEXT.amountUnit,
        incomeBasis: FINANCIAL_CONTEXT.incomeBasis,
        household: I.household,
        kidAge: 6,
        income: [
          { id: 'i1', name: N.i1, amount: 3300 },
          { id: 'i2', name: N.i2, amount: 2300 },
          { id: 'i3', name: N.i3, amount: 400 },
        ],
        fixed: [
          { id: 'f1', name: N.f1, amount: 1450 },
          { id: 'f2', name: N.f2, amount: 330 },
          { id: 'f3', name: N.f3, amount: 250 },
          { id: 'f4', name: N.f4, amount: 120 },
          { id: 'f5', name: N.f5, amount: 150 },
          { id: 'f6', name: N.f6, amount: 200 },
        ],
        daily: [
          { id: 'd1', name: N.d1, amount: 650, essential: true },
          { id: 'd2', name: N.d2, amount: 150, essential: true },
          { id: 'd3', name: N.d3, amount: 300 },
          { id: 'd4', name: N.d4, amount: 250 },
          { id: 'd5', name: N.d5, amount: 250 },
        ],
        debts: [{ id: 'b1', name: N.b1, monthly: 400, months: 24 }],
        accounts: { checking: 3000, ef: 6000, edu: 9000, retire: 30000 },
        accountNames: { ...I.accounts },
        bufferMin: 3000,   // kept in chequing for day-to-day cash, not for purchases; the fixture's purchase fund starts at 0
        ef: { stability: 'stable', family: 'kids', months: null, necessary: null, afterDebt: false },
        alloc: { ef: 500, edu: 300, retire: 0 },
      },
      // Fixture: laptop in month 3, trip and robot vacuum in month 6 (from November 2026), all fixed dates with no ongoing monthly cost;
      // only the laptop has a cheaper version (1,200)
      purchases: [
        { id: 'laptop', name: P.laptop.name, icon: '💻', price: 1800, monthly: 0, monthlyNote: P.laptop.monthlyNote, wantBy: '2027-01', flexible: false,
          why: P.laptop.why, cheaper: { price: 1200, note: P.laptop.cheaper }, status: 'intent' },
        { id: 'trip', name: P.trip.name, icon: '✈️', price: 2400, monthly: 0, monthlyNote: '', wantBy: '2027-04', flexible: false,
          why: P.trip.why, status: 'intent' },
        { id: 'robot', name: P.robot.name, icon: '🤖', price: 600, monthly: 0, monthlyNote: P.robot.monthlyNote, wantBy: '2027-04', flexible: false,
          why: P.robot.why, status: 'intent' },
      ],
      priority: ['laptop', 'trip', 'robot'],
      urgency: null,
      plan: null,
      tasks: [],
      threads: { overview: newThread('overview') },
      threadOrder: ['overview'],
      active: 'overview',
      cats: { estate: {}, protect: {}, retire: {}, edu: {}, invest: {} },
      tax: { yearOk: false, province: null, drafted: false, docs: JSON.parse(JSON.stringify(TAX_DOCS)) },
      review: { done: false },
    };
  }

  return {
    VERSION, NOW, START, BASE_YEAR, COACH, HORIZON, REGION, KINDS, PHASES, PHASE_OF, STABILITY, FAMILY, PURPOSE,
    DECOR, POINT_RULES, AVATAR, CATEGORIES, REVIEW, TAX_DOCS, PROVINCES, newThread, initialState,
  };
})();
