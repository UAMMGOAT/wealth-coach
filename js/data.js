/* 小小的我 · Demo —— 虚构数据与常量
 * 地区：加拿大。金额单位：加元（CAD）。所有数字均为示例。
 */
'use strict';

const DATA = (() => {
  const VERSION = 2;
  const NOW = new Date(2026, 9, 27, 10, 0);   // 演示里的“今天”，与讨论稿同日
  const START = '2026-11';                     // 方案从下个月开始排
  const BASE_YEAR = 2026;
  const COACH = '小满';
  const HORIZON = 18;                          // 图表展示的月数
  const REGION = { country: '加拿大', currency: 'CAD', taxYear: 2026, fileBy: '2027-04-30' };

  // 对话里的“事项”。每个事项保留自己的进度，共享同一份财务画像。
  const KINDS = {
    overview:      { title: '总览', icon: '🏠' },
    purchase:      { title: '购买决策', icon: '🛒' },
    emergency:     { title: '备用金', icon: '🛟' },
    review:        { title: '10 月复盘', icon: '📅' },
    tax:           { title: '2026 报税', icon: '🧾' },
    'cat-retire':  { title: '退休', icon: '🌅' },
    'cat-edu':     { title: '孩子教育', icon: '🎒' },
    'cat-protect': { title: '家庭保障', icon: '☂️' },
    'cat-estate':  { title: '资产传承', icon: '📜' },
    'cat-invest':  { title: '投资', icon: '🌱' },
  };

  // 教练的工作步骤（讨论稿里的 Agent 流程）
  const STAGES = ['读取画像', '补问', '计算·资料', '检查冲突', '调整方案', '等待确认', '保存·复盘'];

  const STABILITY = {
    stable:   { label: '很稳定（固定工资）', short: '收入稳定', base: 3, why: '收入稳定 → 基础 3 个月' },
    variable: { label: '有起伏（有提成或合同工）', short: '收入有起伏', base: 4, why: '收入有起伏 → 基础 4 个月' },
    volatile: { label: '波动很大（自雇、创业）', short: '收入波动大', base: 6, why: '收入波动大 → 基础 6 个月' },
  };
  const FAMILY = {
    self: { label: '只需照顾自己', short: '只照顾自己', add: 0, why: '只需照顾自己 → 不额外增加' },
    kids: { label: '有孩子或老人要照顾', short: '有家人要照顾', add: 1, why: '有家人要照顾 → 多留 1 个月' },
    sole: { label: '我是家里主要收入来源', short: '主要收入来源', add: 2, why: '家里主要靠你的收入 → 多留 2 个月' },
  };

  // 按用途定策略：只讲账户类型和通用原则，不推荐具体产品
  const PURPOSE = {
    emergency:  { label: '应急', horizon: '随时可能用', keep: '高息储蓄账户（HISA），可以放在 TFSA 里：利息免税、随时能取', why: '它的任务是“需要时一定在”，不追求收益' },
    short:      { label: '短期目标', horizon: '1 年内', keep: 'HISA，或到期日和用钱时间对齐的 GIC（保本）', why: '离用钱太近，一次下跌可能来不及恢复' },
    education:  { label: '教育', horizon: '5–15 年', keep: 'RESP：每年存 $2,500 可拿满 20% 的 CESG 补助；前期可承受一定波动，越接近入学越转稳', why: '政府补助是确定的，终点日期是硬的' },
    retirement: { label: '退休', horizon: '15 年以上', keep: 'RRSP（供款可抵税）或 TFSA；长期分散、定期再平衡，留意基金费用（MER）', why: '时间最长，最能承受短期起伏' },
  };

  const DECOR = [
    { id: 'plant',    name: '绿萝',     icon: '🪴', cost: 40 },
    { id: 'rug',      name: '圆地毯',   icon: '🟠', cost: 60 },
    { id: 'lamp',     name: '小台灯',   icon: '💡', cost: 80 },
    { id: 'lights',   name: '星星灯串', icon: '✨', cost: 100 },
    { id: 'painting', name: '风景挂画', icon: '🖼️', cost: 120 },
    { id: 'cat',      name: '窗台小猫', icon: '🐈', cost: 160 },
  ];
  const POINT_RULES = [
    ['完成开场 3 个问题', 20], ['确认一个方案', 30], ['完成一项任务或提醒', 10],
    ['完成月度复盘', 20], ['核对一份报税资料', 5], ['补充一项规划信息', 5],
  ];

  const AVATAR = {
    hair: [['short', '短发'], ['long', '长发'], ['bun', '丸子头']],
    hairColor: ['#3a2a22', '#151312', '#8a5a3b', '#c9773b', '#a3a3a3'],
    top: ['#e8775a', '#2f6f66', '#5b84d6', '#e3a21a', '#a77bd6'],
    skin: ['#f8dcc2', '#f0c39e', '#d39a72', '#8f5c3c'],
  };

  // 六类规划：need = [信息项, 是否已知]
  const CATEGORIES = [
    { key: 'tax', name: '税务', icon: '🧾', thread: 'tax',
      need: [['收入类型与金额', () => true], ['所在省份', s => !!s.tax.province], ['可用的扣除与抵免', s => s.tax.yearOk], ['申报渠道', () => false]],
      decide: ['今年的资料是否齐全', 'RRSP 供多少、托儿费谁来报', '预计补税还是退税'] },
    { key: 'estate', name: '资产传承', icon: '📜', thread: 'cat-estate',
      need: [['家庭成员', () => true], ['主要资产清单', () => true], ['注册账户的受益人', s => s.cats.estate.answer != null], ['遗嘱与授权书', () => false]],
      decide: ['受益人或继承人是否需要更新', '重要文件放在哪、谁知道', '什么时候需要律师或公证人'] },
    { key: 'protect', name: '家庭保障', icon: '☂️', thread: 'cat-protect',
      need: [['每月保费', () => true], ['家人对你收入的依赖', s => s.onboarded], ['现有保单（团体保险、寿险）', s => s.cats.protect.answer != null]],
      decide: ['保障是否覆盖房贷和孩子成年前', '公司团体保险离职后还在不在', '缺口先补哪一类'] },
    { key: 'retire', name: '退休', icon: '🌅', thread: 'cat-retire',
      need: [['现有 RRSP', () => true], ['每月存入', () => true], ['目标退休年龄', s => s.cats.retire.age != null], ['预计的 CPP / OAS', () => false]],
      decide: ['每月该为退休存多少', 'RRSP 和 TFSA 怎么分', '提前或推迟退休的代价'] },
    { key: 'edu', name: '孩子教育', icon: '🎒', thread: 'cat-edu',
      need: [['孩子年龄', () => true], ['已有 RESP', () => true], ['目标教育路径与费用', s => s.cats.edu.target != null]],
      decide: ['每月存多少能按时达到', '怎样拿满政府 CESG 补助', '和退休如何平衡'] },
    { key: 'invest', name: '投资', icon: '🌱', thread: 'cat-invest',
      need: [['每笔钱的用途与期限', () => true], ['TFSA / RRSP / RESP 余额', () => true], ['能接受的波动', s => s.cats.invest.answer != null], ['基金费用（MER）', () => false]],
      decide: ['不同用途的钱放哪类账户', '是否需要再平衡', '费用是否过高'] },
  ];

  // 10 月流水（示例）：日常消费的实际金额
  const REVIEW = {
    month: '2026-10', label: '10 月', txCount: 74,
    actual: { d1: 1380, d2: 230, d3: 520, d4: 160, d5: 140 },
    notes: { d1: '感恩节聚餐，外食 9 次', d3: '万圣节服装和糖果' },
  };

  // 2026 税务年度资料（2027 年春季申报）。申报渠道未定，所以只做整理、核对和草稿。
  const TAX_DOCS = [
    { id: 'noa', name: '去年的评税通知（2025 NOA）', status: 'extracted',
      fields: [['2026 年 RRSP 可供款额度', 18400], ['2025 年度结果', '退税 $1,240'], ['申报状态', '已完成']] },
    { id: 'pay1', name: '最近一张工资单（我）', status: 'extracted', fields: [['截至 10 月累计收入', 72000], ['已扣所得税', 14100]] },
    { id: 'pay2', name: '最近一张工资单（伴侣）', status: 'extracted', fields: [['截至 10 月累计收入', 52000], ['已扣所得税', 8900]] },
    { id: 't4', name: 'T4 工资单（两人）', status: 'pending', expect: '雇主会在 2027 年 2 月底前发出', remindMonth: '2027-03',
      file: 'T4_2026（CRA 自动导入）', sample: [['我：全年收入', 86400], ['我：已扣所得税', 16900], ['伴侣：全年收入', 62400], ['伴侣：已扣所得税', 10700]] },
    { id: 'rrsp', name: 'RRSP 供款收据', status: 'missing', file: 'RRSP供款收据_2026.pdf', sample: [['2026 年供款', 6000], ['是否在额度内', '是（额度 $18,400）']] },
    { id: 'care', name: '托儿费用收据（课后托管）', status: 'missing', file: '课后托管收据_2026.pdf', sample: [['全年费用', 3600], ['一般由谁申报', '收入较低的一方（伴侣）']] },
    { id: 't5', name: 'T5 投资收入单', status: 'missing', optional: true, naNote: '备用金在 TFSA 里，利息免税，通常不会收到 T5',
      file: 'T5_2026.pdf', sample: [['利息收入', 85]] },
    { id: 'med', name: '医疗支出收据', status: 'missing', optional: true, file: '牙科和眼镜收据.zip', sample: [['自付金额', 1450], ['可选任意 12 个月', '是']] },
    { id: 'don', name: '慈善捐款收据', status: 'missing', optional: true, file: '捐款收据.pdf', sample: [['捐款金额', 300]] },
  ];

  const PROVINCES = [['ON', '安大略'], ['BC', '不列颠哥伦比亚'], ['AB', '阿尔伯塔'], ['QC', '魁北克'], ['OT', '其他省份 / 地区']];

  function newThread(kind) {
    return { id: kind, kind, ...KINDS[kind], status: 'active', stage: 0, messages: [], ctx: {}, unread: 0, typing: false };
  }

  function initialState() {
    return {
      version: VERSION,
      onboarded: false,
      points: 30,
      pointsLog: [{ at: NOW.toISOString(), reason: '新手礼包', delta: 30 }],
      awarded: {},
      user: { name: '小林', age: 34, hair: 'short', hairColor: '#3a2a22', top: '#e8775a', skin: '#f8dcc2' },
      decor: { owned: [], hidden: [] },
      profile: {
        household: '我、伴侣和 6 岁的孩子',
        kidAge: 6,
        income: [
          { id: 'i1', name: '我的工资（税后）', amount: 5400 },
          { id: 'i2', name: '伴侣工资（税后）', amount: 3900 },
          { id: 'i3', name: '加拿大儿童福利金 CCB', amount: 150 },
        ],
        fixed: [
          { id: 'f1', name: '房贷', amount: 2450 },
          { id: 'f2', name: '地税与水电', amount: 520 },
          { id: 'f3', name: '房屋与汽车保险', amount: 330 },
          { id: 'f4', name: '手机与网络', amount: 170 },
          { id: 'f5', name: '孩子课外班', amount: 300 },
          { id: 'f6', name: '油费与停车', amount: 250 },
        ],
        daily: [
          { id: 'd1', name: '餐饮', amount: 1100, essential: true },
          { id: 'd2', name: '日用', amount: 250, essential: true },
          { id: 'd3', name: '购物', amount: 400 },
          { id: 'd4', name: '娱乐', amount: 200 },
          { id: 'd5', name: '其他', amount: 150 },
        ],
        debts: [{ id: 'b1', name: '车贷', monthly: 450, months: 6 }],
        accounts: { checking: 5000, ef: 14000, edu: 16000, retire: 52000 },
        accountNames: { checking: '支票账户', ef: '备用金（TFSA 高息储蓄）', edu: 'RESP 教育金', retire: 'RRSP 退休' },
        bufferMin: 3000,   // 支票账户里留着周转、不拿来买东西的钱
        ef: { stability: 'stable', family: 'kids', months: null, necessary: null, afterDebt: false },
        alloc: { ef: 1000, edu: 210, retire: 500 },
      },
      purchases: [
        { id: 'laptop', name: '新电脑', icon: '💻', price: 2400, monthly: 15, monthlyNote: '软件订阅', wantBy: '2026-12', flexible: false,
          why: '工作要用，旧电脑太卡了', cheaper: { price: 1800, note: '选上一代机型' }, status: 'intent' },
        { id: 'trip', name: '春假旅行', icon: '✈️', price: 6500, monthly: 0, monthlyNote: '', wantBy: '2027-03', flexible: false,
          why: '三月春假带孩子去海边', cheaper: { price: 4200, note: '改成周边自驾 4 天' }, status: 'intent' },
        { id: 'robot', name: '扫地机器人', icon: '🤖', price: 1100, monthly: 10, monthlyNote: '滤网和边刷', wantBy: '2026-11', flexible: true,
          why: '每天省下半小时打扫', cheaper: { price: 600, note: '选基础款' }, status: 'intent' },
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
