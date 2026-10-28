/* 小小的我 · Demo —— 虚构数据与常量
 * 地区：加拿大。金额单位：加元（CAD）。所有数字均为示例。
 * 文字取自 js/locales/<语言>.js（data 部分），页面加载时按当前语言生成。
 */
'use strict';

const DATA = (() => {
  const L = k => $t(`data.${k}`);
  const VERSION = 2;
  const NOW = new Date(2026, 9, 27, 10, 0);   // 演示里的“今天”，与讨论稿同日
  const START = '2026-11';                     // 方案从下个月开始排
  const BASE_YEAR = 2026;
  const COACH = L('coach');
  const HORIZON = 18;                          // 图表展示的月数
  const REGION = { country: L('country'), currency: 'CAD', taxYear: 2026, fileBy: '2027-04-30' };

  // 对话里的“事项”。每个事项保留自己的进度，共享同一份财务画像。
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

  // 教练的工作步骤（讨论稿里的 Agent 流程）
  const STAGES = L('stages');

  // label / short / why 来自文案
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

  // 按用途定策略：只讲账户类型和通用原则，不推荐具体产品（emergency / short / education / retirement）
  const PURPOSE = L('purpose');

  const DECOR = [
    { id: 'plant',    name: L('decor.plant'),    icon: '🪴', cost: 40 },
    { id: 'rug',      name: L('decor.rug'),      icon: '🟠', cost: 60 },
    { id: 'lamp',     name: L('decor.lamp'),     icon: '💡', cost: 80 },
    { id: 'lights',   name: L('decor.lights'),   icon: '✨', cost: 100 },
    { id: 'painting', name: L('decor.painting'), icon: '🖼️', cost: 120 },
    { id: 'cat',      name: L('decor.cat'),      icon: '🐈', cost: 160 },
  ];
  const POINT_RULES = [
    [L('points.onboard'), 20], [L('points.plan'), 30], [L('points.task'), 10],
    [L('points.review'), 20], [L('points.taxDoc'), 5], [L('points.info'), 5],
  ];

  const AVATAR = {
    hair: [['short', L('hair.short')], ['long', L('hair.long')], ['bun', L('hair.bun')]],
    hairColor: ['#3a2a22', '#151312', '#8a5a3b', '#c9773b', '#a3a3a3'],
    top: ['#e8775a', '#2f6f66', '#5b84d6', '#e3a21a', '#a77bd6'],
    skin: ['#f8dcc2', '#f0c39e', '#d39a72', '#8f5c3c'],
  };

  // 六类规划：need = [信息项, 是否已知]；信息项的文字按顺序对应下面的判断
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

  // 10 月流水（示例）：日常消费的实际金额
  const REVIEW = {
    month: '2026-10', label: L('review.label'), txCount: 74,
    actual: { d1: 1380, d2: 230, d3: 520, d4: 160, d5: 140 },
    notes: L('review.notes'),
  };

  // 2026 税务年度资料（2027 年春季申报）。申报渠道未定，所以只做整理、核对和草稿。
  // fields / sample 是 [文字, 值]；报税草稿按位置取值（见 cards.js 的 taxDraft），不依赖文字
  const X = L('tax');
  const TAX_DOCS = [
    { id: 'noa', name: X.noa, status: 'extracted',
      fields: [[X.rrspRoom, 18400], [X.lastResult, X.lastResultVal], [X.filingStatus, X.filed]] },
    { id: 'pay1', name: X.pay1, status: 'extracted', fields: [[X.ytdIncome, 72000], [X.taxPaid, 14100]] },
    { id: 'pay2', name: X.pay2, status: 'extracted', fields: [[X.ytdIncome, 52000], [X.taxPaid, 8900]] },
    { id: 't4', name: X.t4, status: 'pending', expect: X.t4Expect, remindMonth: '2027-03',
      file: X.t4File, sample: [[X.meIncome, 86400], [X.meTax, 16900], [X.paIncome, 62400], [X.paTax, 10700]] },
    { id: 'rrsp', name: X.rrsp, status: 'missing', file: X.rrspFile, sample: [[X.rrspAmt, 6000], [X.inLimit, X.inLimitYes]] },
    { id: 'care', name: X.care, status: 'missing', file: X.careFile, sample: [[X.careAmt, 3600], [X.whoClaims, X.lowerEarner]] },
    { id: 't5', name: X.t5, status: 'missing', optional: true, naNote: X.t5Note,
      file: 'T5_2026.pdf', sample: [[X.interest, 85]] },
    { id: 'med', name: X.med, status: 'missing', optional: true, file: X.medFile, sample: [[X.medAmt, 1450], [X.any12, X.yes]] },
    { id: 'don', name: X.don, status: 'missing', optional: true, file: X.donFile, sample: [[X.donAmt, 300]] },
  ];

  const PROV = L('provinces');
  const PROVINCES = ['ON', 'BC', 'AB', 'QC', 'OT'].map(k => [k, PROV[k]]);

  function newThread(kind) {
    return { id: kind, kind, ...KINDS[kind], status: 'active', stage: 0, messages: [], ctx: {}, unread: 0, typing: false };
  }

  function initialState() {
    const I = L('init'), N = I.names, P = I.purchases;
    return {
      version: VERSION,
      onboarded: false,
      points: 30,
      pointsLog: [{ at: NOW.toISOString(), reason: I.welcome, delta: 30 }],
      awarded: {},
      user: { name: I.userName, age: 34, hair: 'short', hairColor: '#3a2a22', top: '#e8775a', skin: '#f8dcc2' },
      decor: { owned: [], hidden: [] },
      profile: {
        household: I.household,
        kidAge: 6,
        income: [
          { id: 'i1', name: N.i1, amount: 5400 },
          { id: 'i2', name: N.i2, amount: 3900 },
          { id: 'i3', name: N.i3, amount: 150 },
        ],
        fixed: [
          { id: 'f1', name: N.f1, amount: 2450 },
          { id: 'f2', name: N.f2, amount: 520 },
          { id: 'f3', name: N.f3, amount: 330 },
          { id: 'f4', name: N.f4, amount: 170 },
          { id: 'f5', name: N.f5, amount: 300 },
          { id: 'f6', name: N.f6, amount: 250 },
        ],
        daily: [
          { id: 'd1', name: N.d1, amount: 1100, essential: true },
          { id: 'd2', name: N.d2, amount: 250, essential: true },
          { id: 'd3', name: N.d3, amount: 400 },
          { id: 'd4', name: N.d4, amount: 200 },
          { id: 'd5', name: N.d5, amount: 150 },
        ],
        debts: [{ id: 'b1', name: N.b1, monthly: 450, months: 6 }],
        accounts: { checking: 5000, ef: 14000, edu: 16000, retire: 52000 },
        accountNames: { ...I.accounts },
        bufferMin: 3000,   // 支票账户里留着周转、不拿来买东西的钱
        ef: { stability: 'stable', family: 'kids', months: null, necessary: null, afterDebt: false },
        alloc: { ef: 1000, edu: 210, retire: 500 },
      },
      purchases: [
        { id: 'laptop', name: P.laptop.name, icon: '💻', price: 2400, monthly: 15, monthlyNote: P.laptop.monthlyNote, wantBy: '2026-12', flexible: false,
          why: P.laptop.why, cheaper: { price: 1800, note: P.laptop.cheaper }, status: 'intent' },
        { id: 'trip', name: P.trip.name, icon: '✈️', price: 6500, monthly: 0, monthlyNote: '', wantBy: '2027-03', flexible: false,
          why: P.trip.why, cheaper: { price: 4200, note: P.trip.cheaper }, status: 'intent' },
        { id: 'robot', name: P.robot.name, icon: '🤖', price: 1100, monthly: 10, monthlyNote: P.robot.monthlyNote, wantBy: '2026-11', flexible: true,
          why: P.robot.why, cheaper: { price: 600, note: P.robot.cheaper }, status: 'intent' },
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
    VERSION, NOW, START, BASE_YEAR, COACH, HORIZON, REGION, KINDS, STAGES, STABILITY, FAMILY, PURPOSE,
    DECOR, POINT_RULES, AVATAR, CATEGORIES, REVIEW, TAX_DOCS, PROVINCES, newThread, initialState,
  };
})();
