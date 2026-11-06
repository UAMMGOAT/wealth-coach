/* Who may call /api/coach, and how often (#29; ARCHITECTURE 3.11).
 * - Access code: when LLM_ACCESS_CODE is set, every request has to carry it in the x-coach-access header. Without it
 *   GET says the AI coach is off (the page uses the rule-based coach) and POST is refused, so a public link can't
 *   spend the provider budget. The comparison takes the same time whatever the input.
 * - Rate limit: per client address, a sliding one-minute window (LLM_RATE_PER_MIN), and a daily total for the whole
 *   server (LLM_RATE_PER_DAY, resets at 00:00 UTC). Counted only for requests that would reach the provider.
 *   The counts live in memory, so each serverless instance has its own; they keep a stray script or a stuck loop from
 *   running up costs, and the provider's spending cap is the hard limit.
 */
import { createHash, timingSafeEqual } from 'node:crypto';

export const ACCESS_HEADER = 'x-coach-access';

const digest = (s: string) => createHash('sha256').update(s, 'utf8').digest();

/** No code configured: open. Otherwise the given code has to match exactly. */
export function accessOk(code: string | undefined, given: string | null | undefined): boolean {
  if (!code) return true;
  if (!given) return false;
  return timingSafeEqual(digest(code), digest(given.trim()));
}

export type LimitResult = { ok: true } | { ok: false; scope: 'client' | 'day'; retryAfter: number };

const MINUTE = 60_000;
const MAX_CLIENTS = 5_000;   // forget the oldest addresses beyond this, so memory stays bounded

export class RateLimiter {
  private readonly hits = new Map<string, number[]>();
  private day = '';
  private dayCount = 0;

  constructor(readonly perMinute: number, readonly perDay: number) {}

  /** Count one request from this client at `now`, or say why not and when to try again (seconds) */
  take(client: string, now: number = Date.now()): LimitResult {
    const today = new Date(now).toISOString().slice(0, 10);
    if (today !== this.day) { this.day = today; this.dayCount = 0; }
    if (this.dayCount >= this.perDay) {
      const midnight = Date.parse(`${today}T00:00:00Z`) + 24 * 3600_000;
      return { ok: false, scope: 'day', retryAfter: Math.ceil((midnight - now) / 1000) };
    }
    const recent = (this.hits.get(client) ?? []).filter(t => now - t < MINUTE);
    if (recent.length >= this.perMinute) {
      this.hits.set(client, recent);
      return { ok: false, scope: 'client', retryAfter: Math.max(1, Math.ceil((recent[0] + MINUTE - now) / 1000)) };
    }
    recent.push(now);
    this.hits.delete(client);   // re-insert so the map stays ordered by last use
    this.hits.set(client, recent);
    if (this.hits.size > MAX_CLIENTS) this.hits.delete(this.hits.keys().next().value!);
    this.dayCount++;
    return { ok: true };
  }
}

/** The client address: the first entry of x-forwarded-for (set by Vercel), else x-real-ip, else the socket's */
export function clientOf(headers: { get(name: string): string | null }, socket?: string | null): string {
  const fwd = headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  return fwd || headers.get('x-real-ip')?.trim() || socket || 'unknown';
}
