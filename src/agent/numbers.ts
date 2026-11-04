/* 小小的我 —— 数字校验（事后校验，技术契约第 1、9 节）
 * 模型写出的每个金额，都要在这一轮的工具结果或用户这句话里找得到；允许写法不同（$1,800、1800 dollars、$1.8k）。
 * 以后换成数字引用（calcRef，D-08），这里就只做兜底。
 */

export interface Amount {
  raw: string;
  value: number;
  /** 写法的精度：$1.8k 只精确到 100，$1,800 精确到 1 元 */
  tol: number;
}

const NUM = String.raw`\d{1,3}(?:,\d{3})+|\d+`;
// A minus sign right before the amount; not a list bullet ("- $500") or a range ("$300–$500")
const SIGN = String.raw`((?<![\w.,$])[-−–](?=[\d$CA]))?`;
// $1,800、CA$1,800、C$1.8k、−$600、CAD 999；1,800 dollars、1800 CAD、−700 CAD
// The sign is kept (#91): "−$700" is not the same claim as "$700".
const MONEY = new RegExp(
  String.raw`${SIGN}(?:\bCAD\s?|CA?\$|\$)\s?([-−–])?(${NUM})(?:\.(\d+))?(?:\s?([kKmM])\b)?|${SIGN}\b(${NUM})(?:\.(\d+))?\s?(?:dollars|CAD)\b`,
  'g',
);

function parse(int: string, frac: string | undefined, unit: string | undefined): { value: number; tol: number } {
  const scale = unit ? (unit.toLowerCase() === 'k' ? 1e3 : 1e6) : 1;
  const value = Number(`${int.replace(/,/g, '')}${frac ? `.${frac}` : ''}`) * scale;
  const step = (frac ? 10 ** -frac.length : 1) * scale;
  return { value, tol: unit ? step / 2 : Math.max(step / 2, 0.005) };
}

/** 文字里的金额（带正负号） */
export function amountsIn(text: string): Amount[] {
  const out: Amount[] = [];
  for (const m of text.matchAll(MONEY)) {
    const neg = m[1] !== undefined || m[2] !== undefined || m[6] !== undefined;
    const r = m[3] !== undefined ? parse(m[3], m[4], m[5]) : parse(m[7], m[8], undefined);
    out.push({ raw: m[0].trim(), value: neg ? -r.value : r.value, tol: r.tol });
  }
  return out;
}

// Fields that hold counts, ages, months or ids, not money: they can't vouch for an amount (#91).
// "less_per_month" or "essentials_per_month" are money per month and still count.
const NOT_MONEY = /(^|_)(age|months?|years?|n|id|count|index|rank|version)(_|$)/;
const PER = /per_(month|year)/;

/** 工具结果（JSON）里的金额：数值字段（不含计数、年龄、月数等），以及字符串里写着的金额，比如 "Short $600 by Apr 2027" */
export function numbersIn(x: unknown, into: Set<number> = new Set()): Set<number> {
  if (typeof x === 'number' && Number.isFinite(x)) into.add(x);
  else if (typeof x === 'string') for (const a of amountsIn(x)) into.add(a.value);
  else if (Array.isArray(x)) x.forEach(v => numbersIn(v, into));
  else if (x && typeof x === 'object') {
    for (const [k, v] of Object.entries(x)) if (PER.test(k) || !NOT_MONEY.test(k)) numbersIn(v, into);
  }
  return into;
}

/** 用户这句话里的数：用户说 "400 a month" 也算出处，所以不要求带货币符号；前面有负号的记为负数 */
export function numbersInText(texts: string[], into: Set<number> = new Set()): Set<number> {
  for (const t of texts) {
    for (const m of t.matchAll(new RegExp(String.raw`${SIGN}(${NUM})(?:\.(\d+))?`, 'g'))) {
      const v = Number(`${m[2].replace(/,/g, '')}${m[3] ? `.${m[3]}` : ''}`);
      into.add(m[1] ? -v : v);
    }
  }
  return into;
}

/** 找不到出处的金额（去重后的原文）。
 * A negative amount needs a negative source; a positive one may match either sign, since "$700 over budget"
 * describes a remainder of −700. */
export function unverified(texts: string[], sources: Set<number>): string[] {
  const src = [...sources];
  const bad = new Set<string>();
  for (const t of texts) {
    for (const a of amountsIn(t)) {
      const ok = src.some(n => (a.value < 0 ? Math.abs(n - a.value) : Math.abs(Math.abs(n) - a.value)) <= a.tol);
      if (!ok) bad.add(a.raw);
    }
  }
  return [...bad];
}
