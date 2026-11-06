/* 小小的我 · Demo —— 虚构数据与常量
 * 地区：加拿大。金额单位：加元（CAD）。所有数字均为示例。
 * 文字取自 js/locales/<语言>.js（data 部分），页面加载时按当前语言生成。
 */
'use strict';

import { $t } from './i18n';
import type { State, Thread } from './types';
import { newMemoryOwnerId } from './memory-owner';
import { DATASET_VERSION, FINANCIAL_CONTEXT, STATE_SCHEMA_VERSION } from './data-contract';

export const DATA = (() => {
  const L = k => $t(`data.${k}`);
  const VERSION = STATE_SCHEMA_VERSION;   // v4：明确币种、单位、税后月收入口径与夹具版本；v3 原值无损升级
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

  // 事项头部的进度：站在用户这边看还差几步做决定。
  // 事项内部的 stage（0–6）对应到这 4 步：0–1 说清情况，2–3 看清选项，4–5 你来决定，6 执行与复盘
  const PHASES = L('phases');
  const PHASE_OF = [0, 0, 1, 1, 2, 2, 3];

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

  // 10 月流水（示例）：日常消费的实际金额，以及转进各长期目标的钱
  const REVIEW = {
    month: '2026-10', label: L('review.label'), txCount: 74,
    actual: { d1: 900, d2: 140, d3: 380, d4: 230, d5: 210 },
    saved: { ef: 500, edu: 300, retire: 0 },
    notes: L('review.notes'),
  };

  // 2026 税务年度资料（2027 年春季申报）。申报渠道未定，所以只做整理、核对和草稿。
  // fields / sample 是 [文字, 值]；报税草稿按位置取值（见 cards.js 的 taxDraft），不依赖文字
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
      user: { name: I.userName, age: 34, hair: 'short', hairColor: '#3a2a22', top: '#e8775a', skin: '#f8dcc2' },
      decor: { owned: [], hidden: [] },
      // 验收夹具：税后月收入 6,000；必付支出 3,700（账单 2,500 + 必要日常 800 + 车贷 400）；可选支出 800；
      // 每月可分配 1,500 = 备用金 500 + 教育金 300 + 购买预算 700。备用金现有 6,000，按用户确认的 3 个月算目标 11,100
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
        bufferMin: 3000,   // 支票账户里留着周转、不拿来买东西的钱；夹具里专门的购买资金从 0 开始
        ef: { stability: 'stable', family: 'kids', months: null, necessary: null, afterDebt: false },
        alloc: { ef: 500, edu: 300, retire: 0 },
      },
      // 夹具：电脑第 3 月、旅行和扫地机器人第 6 月（从 2026 年 11 月算起），都有固定日期，买完没有额外月费；
      // 只有电脑有便宜一档（1,200）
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
