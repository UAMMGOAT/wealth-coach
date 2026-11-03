/* Record the model's replies and play them back (#16).
 * LLM_REPLAY=record: each /api/coach call goes to the provider as usual, and the request and reply are appended to
 * the recording file. LLM_REPLAY=replay: no provider is called; replies come from the file. That lets front-end work
 * run without API costs, and the demo can fall back to a recorded run if the network or the provider fails.
 *
 * Replies are matched by the conversation sent (a hash of the messages). The tools run in the browser on fixed demo
 * data, so the same clicks and words produce the same messages. If a request isn't in the recording (the user went
 * off script), the next unused reply is played in order and the mismatch is logged; when the recording runs out, the
 * call fails like an unavailable provider and the app falls back to the rule-based coach.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { CoachMessage, CoachReply } from '../shared/coach-api.ts';

export const DEFAULT_RECORDING = 'recordings/demo.json';

export interface RecordedTurn {
  /** hash of the messages sent */
  key: string;
  /** the user's last words, to make the file readable; not used for matching */
  said: string;
  reply: CoachReply;
}
export interface Recording { version: 1; model: string | null; recordedAt: string; turns: RecordedTurn[] }

export function requestKey(messages: CoachMessage[]): string {
  return createHash('sha256').update(JSON.stringify(messages)).digest('hex').slice(0, 16);
}

function lastSaid(messages: CoachMessage[]): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role !== 'user') continue;
    const t = m.content.filter(b => b.type === 'text').map(b => b.text).filter(x => !x.startsWith('[app]')).join(' ');
    if (t) return t.slice(0, 200);
    if (m.content.some(b => b.type === 'tool_result')) return '(tool results)';
  }
  return '';
}

export function readRecording(file: string): Recording {
  const r = JSON.parse(readFileSync(file, 'utf8')) as Recording;
  if (r.version !== 1 || !Array.isArray(r.turns)) throw new Error(`${file} is not a recording`);
  return r;
}

/** Appends each turn and writes the whole file after every call, so a crash keeps what was recorded so far. */
export class Recorder {
  private rec: Recording;
  constructor(private file: string, model: string | null, now = new Date()) {
    this.rec = { version: 1, model, recordedAt: now.toISOString(), turns: [] };
  }
  add(messages: CoachMessage[], reply: CoachReply) {
    this.rec.turns.push({ key: requestKey(messages), said: lastSaid(messages), reply });
    mkdirSync(dirname(this.file), { recursive: true });
    writeFileSync(this.file, `${JSON.stringify(this.rec, null, 2)}\n`);
  }
  get size() { return this.rec.turns.length; }
}

export type PlayResult = { reply: CoachReply; index: number; matched: boolean } | null;

export class Player {
  private used = new Set<number>();
  private last = -1;
  constructor(readonly recording: Recording) {}
  play(messages: CoachMessage[]): PlayResult {
    const key = requestKey(messages), turns = this.recording.turns;
    // the opening request of the run came again: the demo was restarted, so start over
    if (turns[0]?.key === key) { this.used.clear(); this.last = -1; }
    const free = (k: number) => !this.used.has(k);
    let i = turns.findIndex((t, k) => t.key === key && free(k));
    const matched = i >= 0;
    // off script: the reply after the last one played, as recorded
    if (!matched) i = turns.findIndex((_, k) => k > this.last && free(k));
    if (i < 0) return null;
    this.used.add(i);
    this.last = i;
    return { reply: turns[i].reply, index: i, matched };
  }
}
