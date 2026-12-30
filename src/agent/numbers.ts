/* Monetra — number check (after the fact; technical contract §1 and §9)
 * Every amount the model writes must appear in this turn's tool results or the user's message; notation may differ ($1,800, 1800 dollars, $1.8k).
 * Once numbers are written by reference (calcRef, D-08), this becomes the safety net.
 */

export interface Amount {
  raw: string;
  value: number;
  /** Precision of the notation: $1.8k is good to 100, $1,800 to 1 dollar */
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

/** Amounts in text, with sign */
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

/** Amounts in a tool result (JSON): numeric fields (not counts, ages or months), plus amounts written inside strings, such as "Short $600 by Apr 2027" */
export function numbersIn(x: unknown, into: Set<number> = new Set()): Set<number> {
  if (typeof x === 'number' && Number.isFinite(x)) into.add(x);
  else if (typeof x === 'string') for (const a of amountsIn(x)) into.add(a.value);
  else if (Array.isArray(x)) x.forEach(v => numbersIn(v, into));
  else if (x && typeof x === 'object') {
    for (const [k, v] of Object.entries(x)) if (PER.test(k) || !NOT_MONEY.test(k)) numbersIn(v, into);
  }
  return into;
}

/** Numbers in the user's message: "400 a month" counts as a source, so no currency sign is needed; a leading minus makes it negative */
export function numbersInText(texts: string[], into: Set<number> = new Set()): Set<number> {
  for (const t of texts) {
    for (const m of t.matchAll(new RegExp(String.raw`${SIGN}(${NUM})(?:\.(\d+))?`, 'g'))) {
      const v = Number(`${m[2].replace(/,/g, '')}${m[3] ? `.${m[3]}` : ''}`);
      into.add(m[1] ? -v : v);
    }
  }
  return into;
}

/** Amounts with no source (original text, deduplicated).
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
