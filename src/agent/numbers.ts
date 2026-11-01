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
// $1,800、CA$1,800、C$1.8k、−$600；1,800 dollars、1800 CAD
const MONEY = new RegExp(String.raw`(?:CA?\$|\$)\s?(${NUM})(?:\.(\d+))?(?:\s?([kKmM])\b)?|\b(${NUM})(?:\.(\d+))?\s?(?:dollars|CAD)\b`, 'g');

function parse(int: string, frac: string | undefined, unit: string | undefined): { value: number; tol: number } {
  const scale = unit ? (unit.toLowerCase() === 'k' ? 1e3 : 1e6) : 1;
  const value = Number(`${int.replace(/,/g, '')}${frac ? `.${frac}` : ''}`) * scale;
  const step = (frac ? 10 ** -frac.length : 1) * scale;
  return { value, tol: unit ? step / 2 : Math.max(step / 2, 0.005) };
}

/** 文字里的金额 */
export function amountsIn(text: string): Amount[] {
  const out: Amount[] = [];
  for (const m of text.matchAll(MONEY)) {
    const r = m[1] !== undefined ? parse(m[1], m[2], m[3]) : parse(m[4], m[5], undefined);
    out.push({ raw: m[0].trim(), ...r });
  }
  return out;
}

/** 工具结果（JSON）和用户文字里出现的所有数，包括字符串里写着的金额，比如 "Short $600 by Apr 2027" */
export function numbersIn(x: unknown, into: Set<number> = new Set()): Set<number> {
  if (typeof x === 'number' && Number.isFinite(x)) into.add(Math.abs(x));
  else if (typeof x === 'string') {
    for (const m of x.matchAll(new RegExp(String.raw`(${NUM})(?:\.(\d+))?`, 'g'))) into.add(Number(`${m[1].replace(/,/g, '')}${m[2] ? `.${m[2]}` : ''}`));
  } else if (Array.isArray(x)) x.forEach(v => numbersIn(v, into));
  else if (x && typeof x === 'object') Object.values(x).forEach(v => numbersIn(v, into));
  return into;
}

/** 找不到出处的金额（去重后的原文） */
export function unverified(texts: string[], sources: Set<number>): string[] {
  const src = [...sources];
  const bad = new Set<string>();
  for (const t of texts) {
    for (const a of amountsIn(t)) {
      if (!src.some(n => Math.abs(n - a.value) <= a.tol)) bad.add(a.raw);
    }
  }
  return [...bad];
}
