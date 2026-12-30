/* Monetra — the coach (rule-based version)
 * One coach, several topics: each topic keeps its own progress, and all share one financial profile and budget.
 * Before an answer, one plain line says what was actually done (activity log); the topic header shows the user's step: tell → see options → decide → act and review.
 * Replies here come from rules. With a model on (src/agent), free text goes to the model, while buttons, cards and suggested questions still come here,
 * and so does everything when the model fails. Copy and matching keywords are in the coach section of locales/en.js.
 */
/* Splitting this file (D-23): when a PR adds a new step, card
 * or a few dozen lines to one topic flow in FLOWS, move that topic into src/legacy/coach-<kind>.js
 * in the same PR. Commit the move unchanged first, then the feature. Helpers shared by topics
 * (S, T, post, ensure…) go to coach-core.js; the first split creates it.
 */
'use strict';

import { $t } from './i18n';
import { U } from './util';
import { DATA } from './data';
import { Engine } from './engine';
import { Store } from './store';
import { Cards } from './cards';
import { App, UI } from './app';
import { Agent } from '../agent';
import { inspectCashflow, inspectFinancialData, inspectProfile, parseFinancialInput } from './data-contract';
import { claimOnce, isStaleCard, stampCard } from './state-guard';
import { appendReconciliation, latestDecision, reconcileDecision, recordDecision } from './decision-log';
import { markPlanHealth } from './plan-health';
import { makePaydayFlow } from './payday-flow';
import { incomeReview } from './income-review';
import { STRESS_DEFAULT, clampRate } from './stress';
import { chosenSegments, guideAssumptions, pendingAssumptions, setSegments, toggleSegment } from './segments';
import { RULES, activeRules, ruleFor, memoryContext } from './memory';
import { makeMemoryFlow } from './memory-flow';
import { coachOf, setCoach } from './coach-profile';
import { purchasePlanTasks } from './plan-tasks';
import { keyChecks } from './key-checks';
import { makeCgebFlow } from './cgeb-flow';
import { makeReconciliationFlow } from './reconciliation-flow';
import { makeImportFlow } from './import-flow';
import { makeWishFlow } from './wish-flow';
import { makeStartFlow } from './start-flow';
import { applyAll, dropWish } from './wishes';
import { ViewPrefs } from './ui-preferences';
import { suggestions } from './suggestions';

export const Coach = (() => {
  const S = () => Store.s;
  const T = id => Store.s.threads[id];
  const M = n => U.money(n);
  const ML = s => U.monthLabel(s);
  const TR = $t('coach.tr');   // step labels
  const queues = {};
  let lastSnap = null;
  let lastIncome = null;
  const promptPending = {};
  function needsInfo(tid = S().active) {
    if (inspectFinancialData(S()).status === 'ready') return false;
    // Don't post the same prompt again while it is still the latest message (or still queued).
    const t = T(tid), last = t && t.messages[t.messages.length - 1];
    if (promptPending[tid] || (last && last.dataPrompt)) return true;
    promptPending[tid] = true;
    post(tid, [
      { text: $t('dataQuality.incomplete'), dataPrompt: true },
      inspectProfile(S().profile).status === 'ready' ? { card: { type: 'purchases', editable: true }, dataPrompt: true } : null,
    ]).finally(() => { promptPending[tid] = false; });
    return true;
  }

  /* =================== Topics and messages =================== */
  function ensure(kind) {
    if (T(kind)) return false;
    Store.set(s => { s.threads[kind] = DATA.newThread(kind); s.threadOrder.push(kind); });
    return true;
  }
  function delay(m) {
    return m.card ? 650 : U.clamp(240 + (m.text || '').length * 9, 420, 950);
  }
  // Post messages in turn; the coach's come after a typing indicator
  function post(tid, list) {
    list = (Array.isArray(list) ? list : [list]).filter(Boolean);
    const run = async () => {
      for (const m of list) {
        const role = m.role || 'coach';
        if (role === 'coach') {
          Store.set(s => { s.threads[tid].typing = true; });
          await U.wait(delay(m));
        }
        if (m.memoryContext && m.memoryContext !== memoryContext(S())) {
          Store.set(s => { s.threads[tid].typing = false; });
          continue;
        }
        Store.set(s => {
          const t = s.threads[tid];
          const { after, stage, status, ...rest } = m;
          t.typing = false;
          // Deliver the event and its card together so a reload cannot retain one without the other.
          if (rest.card?.type === 'income-review' && !claimOnce(s, rest.card.key, 'income-review', { basis: rest.card.basis })) return;
          if (rest.card) stampCard(rest.card, s);   // STATE-01: remember which inputs this card was worked out from
          t.messages.push({ id: U.uid('m'), role, ...rest });
          if (stage != null) t.stage = stage;
          if (status) t.status = status;
          if (s.active !== tid && role === 'coach') t.unread = (t.unread || 0) + 1;
        });
        if (m.after) m.after();
      }
    };
    queues[tid] = (queues[tid] || Promise.resolve()).then(run).catch(err => console.error(err));
    return queues[tid];
  }
  const say = (tid, text) => post(tid, { role: 'user', text });
  const note = (tid, text) => post(tid, { role: 'note', text });

  function open(kind, o = {}) {
    if (kind === 'cat-tax') kind = 'tax';
    if (!DATA.KINDS[kind]) return;
    ViewPrefs.closedTopics = ViewPrefs.closedTopics.filter(id => id !== kind);
    ViewPrefs.save();
    const created = ensure(kind);
    Store.set(s => { s.active = kind; s.threads[kind].unread = 0; });
    App.showTab('coach');
    const t = T(kind), f = flowOf(t);
    if (o.userText) say(kind, o.userText);
    if (needsInfo(kind)) return;
    if (o.then && f.act) f.act(t, o.then, o.arg); // Honor an explicit action even when creating the topic.
    else if (created) f.start(t, o);
    else if (o.focus && f.focus) f.focus(t, o);
    else if (o.userText) (f.resume || resume)(t, o.userText);
  }
  function switchTo(id) {
    if (!T(id)) return;
    Store.set(s => { s.active = id; s.threads[id].unread = 0; });
  }
  function closeTopic(id) {
    if (id === 'overview' || !T(id)) return;
    ViewPrefs.closedTopics = [...new Set([...ViewPrefs.closedTopics, id])];
    ViewPrefs.save();
    Store.set(s => {
      if (s.active === id) s.active = s.threadOrder.filter(k => !ViewPrefs.closedTopics.includes(k)).at(-1) || 'overview';
    });
  }
  function resume(t) {
    const last = [...t.messages].reverse().find(m => m.role === 'coach' && m.chips && m.chips.length);
    if (last && last.chipsDone == null) return post(t.id, { text: $t('coach.resumeChips') });
    post(t.id, { text: $t('coach.resumeAsk'), chips: hubChips() });
  }

  /* =================== Input: text, quick options, cards =================== */
  const INTENTS = $t('coach.intents');   // [topic, keyword regex]; scored by number of matches
  function detect(txt, cur) {
    let best = null, score = 0;
    for (const [k, re] of INTENTS) {
      const n = (txt.match(re) || []).length;
      if (!n) continue;
      const sc = n + (k === cur ? 0.5 : 0);
      if (sc > score) { best = k; score = sc; }
    }
    return best;
  }
  const HUB = $t('coach.hub');
  // Each guide (SEG-01) puts its usual first questions first: starting out → emergency fund and taxes; family → several purchases
  const HUB_LEAD = { starter: [3, 2], family: [1] };
  function hubList() {
    const lead = [...new Set(chosenSegments(S()).flatMap(id => HUB_LEAD[id]))];
    return [...lead.map(i => HUB[i]), ...HUB.filter((_, i) => !lead.includes(i))];
  }
  const hubChips = () => hubList().map(x => ({ label: x, act: 'ask', arg: x })).concat([{ label: $t('coach.sixChip'), act: 'six' }]);
  const back = () => ({ label: $t('coach.backOverview'), act: 'goto', arg: 'overview' });

  // o.ai: free text from the composer; goes to the model when it is on, and to the rules if that fails
  function text(raw, o = {}) {
    const txt = String(raw).trim();
    if (!txt) return;
    const t = T(S().active), f = flowOf(t);
    if (o.echo !== false) say(t.id, txt);
    if (t.ctx.awaiting && f.awaiting && f.awaiting(t, txt)) return;
    // #51: with incomplete data the model asks for what's missing; the rule-based flow shows the data prompt instead
    if (o.ai && Agent.enabled()) return askAI(t, txt);
    rules(t, txt);
  }
  function suggest(id) {
    // Resolve against the latest state: an old button cannot act on a removed task or obsolete plan.
    const x = suggestions(S()).find(x => x.id === id);
    if (!x) return;
    const t = T(S().active);
    say(t.id, x.label);
    if (x.data === 'profile') return fillProfile(t);
    if (x.data === 'purchases') return post(t.id, { text: $t('dataQuality.incomplete'), card: { type: 'purchases', editable: true } });
    if (x.task) return discussTask(x.task);
    if (x.topic) {
      // Explicit follow-ups must also run when opening a topic for the first time.
      if (x.act) {
        ensure(x.topic);
        Store.set(s => { s.active = x.topic; s.threads[x.topic].unread = 0; });
        App.showTab('coach');
        if (x.act === 'begin') return flowOf(T(x.topic)).start(T(x.topic));
        return act(x.topic, x.act, x.arg);
      }
      return open(x.topic, { userText: x.label });
    }
    return act(t.id, x.act, x.arg);
  }
  // Open the profile editor on the right for the missing amounts
  function fillProfile(t) {
    UI.profileEdit = true;
    ViewPrefs.reveal('profile');
    App.showTab('plan');
    Store.emit();
    return post(t.id, { text: $t('coach.next.profileHelp') });
  }
  // Without a model (no key), answer by rules directly
  function askAI(t, txt) {
    if (!Agent.enabled()) return rules(t, txt);
    Agent.ask(t.id, txt).then(ok => { if (!ok) rules(T(t.id), txt); });
  }
  // Rule-based flow: the current topic goes first, then intent by keywords
  function rules(t, txt) {
    if (needsInfo(t.id)) return;
    // #84: "add a bike for $500 in June" adds a wish from any conversation, after a confirm
    if (WISH.fromText(t, txt)) return;
    const f = flowOf(t);
    if (f.text && f.text(t, txt)) return;
    const intent = detect(txt, t.kind);
    if (!intent) return post(t.id, { text: $t('coach.unknown', { coach: DATA.COACH }), chips: hubChips() });
    if (GLOBAL_INTENT[intent]) return GLOBAL_INTENT[intent](t, txt);
    if (intent === t.kind) return (f.resume || resume)(t, txt);
    note(t.id, $t('coach.moved', { title: titleOf(T(intent) || { kind: intent, ...DATA.KINDS[intent] }) }));
    setTimeout(() => open(intent, { userText: txt }), 420);
  }

  function chip(tid, mid, i) {
    const t = T(tid), m = t && t.messages.find(x => x.id === mid);
    if (!m || m.chipsDone != null || !m.chips || !m.chips[i]) return;
    const c = m.chips[i];
    Store.set(() => { m.chipsDone = i; });
    say(tid, c.label);
    act(tid, c.act, c.arg);
  }
  function act(tid, a, arg) {
    const t = T(tid);
    // the model's answer buttons go back to the model, which can ask for missing data (#51); everything else waits for it.
    // The opening questions run on incomplete data on purpose: a blank start asks for exactly what is missing (#86)
    if (!String(a).startsWith('mem_') && !(a === 'ai' && Agent.enabled()) && !String(a).startsWith('ob_') && needsInfo(tid)) return;
    if (GLOBAL[a]) return GLOBAL[a](t, arg);
    const f = flowOf(t);
    if (f.act) f.act(t, a, arg);
  }
  function cardOp(el) {
    const t = T(el.dataset.t), m = t && t.messages.find(x => x.id === el.dataset.m);
    if (!m) return;
    const op = el.dataset.op, arg = el.dataset.arg;
    if (m.card?.type === 'cgeb') return CGEB_FLOW.op(t, m, op);
    if (m.card?.type === 'transactions') return TRANSACTIONS.op(t, m, op);
    if (m.card?.type === 'payday') return PAYDAY.op(t, m, op);
    if (m.card?.type === 'income-review') {
      if (m.card.done || !['income-compare', 'income-review', 'income-later'].includes(op)) return;
      if (op !== 'income-later' && needsInfo(t.id)) return;
      Store.set(() => { m.card.done = op === 'income-later' ? 'later' : 'opened'; });
      if (op === 'income-later') return post(t.id, { text: $t('coach.incomeReview.later') });
      const kind = op === 'income-compare' ? 'purchase' : 'review';
      ensure(kind);
      return open(kind, { then: op === 'income-compare' ? 'compare' : 'restart' });
    }
    // a card that fills in missing data (#51) is exactly what incomplete data needs, so it isn't blocked
    if ((['pick', 'confirm'].includes(op) || (op === 'adjust-ok' && !m.card.fills)) && needsInfo(t.id)) return;
    if (op === 'stale-refresh' || (['confirm', 'adjust-ok'].includes(op) && isStaleCard(m.card, S()))) return staleCard(t, m);
    if (op === 'adjust-ok') return adjustOk(t, m);
    if (op === 'adjust-no') {
      Store.set(() => { m.card.done = 'declined'; t.status = 'active'; });
      if (m.card.group === 'ai') Agent.event(t.id, 'declined', { title: m.card.title || $t('card.adjust.title') });
      return post(t.id, { text: $t('coach.adjustNo') });
    }
    const f = cardFlow(t, m.card);
    if (f.card) f.card(t, m, op, arg, el);
  }
  function cardInput(el, live) {
    const t = T(el.dataset.t), m = t && t.messages.find(x => x.id === el.dataset.m);
    if (!m) return;
    const f = cardFlow(t, m.card);
    if (f.input) f.input(t, m, el.dataset.op, el.dataset.arg, el.type === 'checkbox' ? el.checked : el.value, live);
  }
  // Card actions find their flow by card type: the model may post plan and confirmation cards in any topic
  function cardFlow(t, c) {
    if (c.type === 'scenarios' || c.type === 'purchases' || (c.type === 'confirm' && c.what === 'purchase')) return PU;
    if (c.type === 'confirm' && c.what === 'ef') return EF;
    if (c.type === 'segments') return SEG;
    if (c.type === 'memory' || c.type === 'memory-list') return MEM;
    if (c.type === 'prefs') return PREFS;
    if (c.type === 'import') return IMP;
    if (c.type === 'cgeb') return CGEB_FLOW;
    if (c.type === 'payday') return PAYDAY;
    return flowOf(t);
  }

  /* =================== Shared actions =================== */
  const GLOBAL = {
    ask: (t, txt) => text(txt, { echo: false }),
    ai: (t, txt) => askAI(t, txt),   // an option offered by the model: tapping it sends its text back to the model
    goto: (t, kind) => open(kind),
    noop: () => {},
    keep: t => post(t.id, { text: $t('coach.keep') }),
    hub: t => post(t.id, { text: $t('coach.hubAsk'), chips: hubChips() }),
    six: t => post(t.id, { trace: [{ k: 'read', label: TR.read, detail: $t('coach.six.detail') }],
      text: $t('coach.six.text'), card: { type: 'six' } }),
    reminders: t => showReminders(t.id),
    // Old import links now open manual entry; no file picker is exposed.
    import: () => { UI.profileEdit = true; ViewPrefs.reveal('profile'); App.showTab('plan'); App.render(); },
    guide: t => post(t.id, { text: $t('coach.seg.text'), card: { type: 'segments' } }),
    seg_keep: t => { Store.set(() => { t.ctx.segOffer = null; }); GLOBAL.keep(t); },
    // The user confirmed what their guide suggested (SEG-01): only now does it reach the profile
    seg_assume: (t, c) => {
      // an offer the guides no longer make (switched again before answering) is not applied
      if (t.ctx.segOffer !== `${c.path}=${c.to}`) return post(t.id, { text: $t('coach.seg.gone') });
      Store.set(s => { Engine.applyChanges(s, [{ op: 'path', path: c.path, to: c.to }]); t.ctx.segOffer = null; });
      post(t.id, { text: $t('coach.seg.applied', { what: $t(`coach.seg.what.${c.path}.${c.to}`) }) });
      recheckSoon({ reason: $t('coach.seg.reason') });
    },
    // MEM-01: offer to remember a rule for every topic; it's only kept if the user confirms the card
    mem_offer: (t, key) => MEM.offer(t, key),
    mem_retire: (t, key) => MEM.offer(t, key, 'disable'),
    mem_manage: t => MEM.manage(t),
    prefs: t => post(t.id, { text: $t('coach.prefs.text'), card: { type: 'prefs' } }),
    profile: t => post(t.id, { trace: [{ k: 'read', label: TR.read, detail: $t('coach.profile.detail') }],
      text: $t('coach.profile.text'), card: { type: 'profile' } }),
    strategy: t => post(t.id, { trace: [{ k: 'read', label: TR.readGoals, detail: $t('coach.strategy.detail') }],
      text: $t('coach.strategy.text'), card: { type: 'strategy' } }),
    compare: () => App.runAction('compare_scenarios', {}, 'coach'),
    remind: (t, o) => {
      App.addTask({ title: o.title, due: o.due, kind: 'reminder', thread: t.id, group: o.group || null });
      post(t.id, { text: $t('coach.remindSet', { when: U.fmtDT(o.due), title: o.title }) });
    },
    task_now: (t, id) => taskNow(t, id),
    task_snooze: (t, id) => { App.runAction('snooze_proposal', { id }, 'coach'); post(t.id, { text: $t('coach.task.snoozed') }); },
    task_done: (t, id) => { if (App.runAction('record_task_event', { id, event: 'complete' }, 'coach').value) post(t.id, { text: $t('coach.task.done') }); },
    task_block: (t, id) => post(t.id, { text: $t('coach.task.blockQ'), chips: [
      { label: $t('coach.task.time'), act: 'block', arg: { id, why: 'time' } },
      { label: $t('coach.task.how'), act: 'block', arg: { id, why: 'how' } },
      { label: $t('coach.task.drop'), act: 'block', arg: { id, why: 'drop' } },
    ] }),
    block: (t, o) => {
      const k = S().tasks.find(x => x.id === o.id);
      if (!k) return;
      if (o.why === 'time') { App.runAction('snooze_proposal', { id: k.id, days: 3 }, 'coach'); return post(t.id, { text: $t('coach.task.timeReply', { title: k.title }) }); }
      if (o.why === 'how') return post(t.id, { text: $t('coach.task.howReply'), chips: [{ label: $t('coach.task.together'), act: 'task_now', arg: k.id }, { label: $t('coach.task.notNow'), act: 'keep' }] });
      Store.set(s => { const kk = s.tasks.find(x => x.id === k.id); kk.status = 'done'; kk.history.push({ a: 'dropped', at: new Date().toISOString() }); });
      post(t.id, { text: $t('coach.task.dropReply', { title: k.title }) });
    },
  };
  const GLOBAL_INTENT = {
    six: t => GLOBAL.six(t),
    reminders: t => GLOBAL.reminders(t),
    profile: t => GLOBAL.profile(t),
    strategy: t => GLOBAL.strategy(t),
    greet: t => post(t.id, { text: $t('coach.greet', { coach: DATA.COACH }), chips: hubChips() }),
    thanks: t => post(t.id, { text: $t('coach.thanks') }),
    hesitate: t => post(t.id, { text: $t('coach.hes.ask'), chips: [{ label: $t('coach.hes.buy'), act: 'goto', arg: 'purchase' }, { label: $t('coach.hes.ef'), act: 'goto', arg: 'emergency' }, { label: $t('coach.hes.other'), act: 'hub' }] }),
  };

  function showReminders(tid) {
    const t = T(tid || S().active);
    open(t.id);
    post(t.id, { text: $t('coach.remindersText'), card: { type: 'reminders' } });
  }
  function discussTask(id) {
    const k = S().tasks.find(x => x.id === id);
    if (!k) return;
    const kind = k.thread && DATA.KINDS[k.thread] ? k.thread : 'overview';
    open(kind);
    const snoozed = (k.history || []).filter(h => h.a === 'snooze').length;
    post(kind, { text: $t('coach.task.about', { title: k.title, when: U.fmtDT(k.due), snoozed }), chips: [
      { label: $t('coach.task.now'), act: 'task_now', arg: id },
      { label: $t('coach.task.snooze'), act: 'task_snooze', arg: id },
      { label: $t('coach.task.markDone'), act: 'task_done', arg: id },
      snoozed ? { label: $t('coach.task.block'), act: 'task_block', arg: id } : null,
    ].filter(Boolean) });
  }
  function taskNow(t, id) {
    const k = S().tasks.find(x => x.id === id);
    if (!k) return;
    if (k.group === 'purchase-plan') return App.runAction('compare_scenarios', {}, 'task');
    if (k.group === 'review') return App.runAction('request_review', {}, 'task');
    if (k.group === 'tax') return App.runAction('open_matter', { kind: 'tax', then: 'show' }, 'task');
    if (k.group === 'ef') return App.runAction('open_matter', { kind: 'emergency', then: 'show' }, 'task');
    post(t.id, { text: $t('coach.task.go') });
  }

  /* =================== Re-check the whole plan =================== */
  function resnap() {
    const ready = inspectFinancialData(S()).status === 'ready';
    lastSnap = ready ? Engine.snapshot(S()) : null;
    lastIncome = ready ? Engine.cashflow(S().profile).income : null;
  }
  function recheck(o = {}) {
    if (inspectFinancialData(S()).status !== 'ready') { lastSnap = null; lastIncome = null; return; }
    const s = S(), now = Engine.snapshot(s), prev = lastSnap;
    const beforeIncome = lastIncome, afterIncome = Engine.cashflow(s.profile).income;
    lastSnap = now;
    lastIncome = afterIncome;
    if (!prev) return;
    const lines = Engine.diff(prev, now, s);
    const incomeChanged = beforeIncome != null && beforeIncome !== afterIncome;
    if (!lines.length && !o.force && !incomeChanged) return;
    if (now.edu === prev.edu && s.profile.alloc.edu > 0) lines.push($t('coach.recheck.edu'));
    const moved = Object.keys(now.items).some(id => prev.items[id] !== now.items[id]);
    const tid = o.tid || s.active;
    // REVIEW-01: does the confirmed plan still hold? If it just stopped holding, mark it and log why
    let became = false, health = null;
    Store.set(st => {
      ({ became, health } = markPlanHealth(st));
      const d = became && latestDecision(st, 'purchase-plan');
      if (d) appendReconciliation(st, d.id, reconcileDecision(st, d));
    });
    const incomeCard = incomeChanged ? incomeReview(s, beforeIncome, afterIncome, lines) : null;
    const planWarning = became ? $t('coach.replan.text', { id: s.plan.scenario, reasons: health.reasons.map(r => '· ' + r).join('\n') }) : null;
    if (incomeCard && planWarning) incomeCard.planWarning = planWarning;
    post(tid, {
      trace: [{ k: 'recheck', label: TR.recheckAll, detail: o.reason || $t('coach.recheck.reason') }],
      text: (o.intro ? o.intro + '\n' : '') + lines.map(l => '· ' + l).join('\n'),
      chips: moved && !became && !incomeCard ? [{ label: $t('coach.compareAgain'), act: 'compare' }, { label: $t('coach.gotIt'), act: 'noop' }] : undefined,
    });
    if (became && !incomeCard) {
      post(tid, { text: planWarning,
        chips: [{ label: $t('coach.replan.go'), act: 'compare' }, { label: $t('coach.replan.later'), act: 'noop' }], status: 'waiting' });
    }
    if (incomeCard) post(tid, { card: incomeCard, ...(became ? { status: 'waiting' } : {}) });
  }
  const recheckSoon = U.debounce(o => recheck(o), 900);

  // STATE-01: the inputs changed after this card was posted. Don't save numbers the user didn't see; offer fresh ones
  function staleCard(t, m) {
    const c = m.card;
    if (c.done) return;
    Store.set(() => { c.done = 'stale'; t.status = 'active'; });
    if (c.type === 'confirm' && c.what === 'purchase') {
      post(t.id, { role: 'note', text: $t('coach.stale.plan') });
      return choose(t, c.sc, c.assume);   // keep the priorities the options were compared with
    }
    if (c.type === 'confirm' && c.what === 'ef') {
      return post(t.id, { text: $t('coach.stale.ef'), card: { type: 'confirm', what: 'ef', remindAt: c.remindAt }, stage: 5, status: 'waiting' });
    }
    return post(t.id, { text: $t('coach.stale.changes') });
  }

  function adjustOk(t, m) {
    const c = m.card;
    if (c.done) return;
    let first = false;
    Store.set(s => {
      first = claimOnce(s, `apply:${m.id}`, 'apply-changes', { basis: c.basis });
      if (!first) return;
      c.done = 'confirmed'; applyAll(s, c.changes); t.status = 'saved'; t.stage = 6;
    });
    if (!first) return;
    if (c.group === 'review') {
      const kept = !c.changes.length && !c.weekly;
      // Replace the open review reminders instead of adding a second set
      Store.set(s => { s.tasks = s.tasks.filter(k => k.group !== 'review' || k.status === 'done'); });
      const ids = [App.addTask({ title: $t(kept ? 'coach.rv.taskKept' : 'coach.rv.task'), due: U.dateAt('2026-11', 28, 20), repeat: 'monthly', kind: 'reminder', thread: 'review', group: 'review' })];
      if (c.weekly) ids.push(App.addTask({ title: $t('coach.rv.weekly'), due: U.dateAt('2026-11', 1, 20), repeat: 'weekly', kind: 'reminder', thread: 'review', group: 'review' }));
      Store.set(s => { s.review.done = true; });
      App.points(20, $t('coach.rv.points'), 'review-oct');
      post(t.id, { text: $t(kept ? 'coach.rv.kept' : 'coach.rv.adjusted'), card: { type: 'steps', ids }, stage: 6, status: 'saved' });
    } else if (c.group === 'ef') {
      App.points(30, $t('coach.ef.pointsPlan'), 'confirm-ef');
      post(t.id, { text: $t('coach.changed'), stage: 6, status: 'saved' });
    } else if (c.group === 'cat') {
      post(t.id, { text: $t('coach.changed'), stage: 6, status: 'saved' });
    } else if (c.group === 'wish') {
      WISH.saved(t, c);
    } else if (c.group === 'ai') {
      const title = c.title || $t('card.adjust.title');
      // #51: the card filled in missing data; once complete, the model answers the question the user asked before
      if (c.fills && inspectFinancialData(S()).status === 'ready' && Agent.enabled()) {
        post(t.id, { text: $t('coach.changed'), stage: 6, status: 'saved' }).then(() => Agent.resume(t.id, title));
      } else {
        Agent.event(t.id, 'applied', { title });
        post(t.id, { text: $t('coach.changed'), stage: 6, status: 'saved' });
      }
    }
    // a fill-in card (#51) had nothing valid to compare against before: start the next recheck from here instead
    if (c.fills) resnap();
    else recheck({ tid: t.id, force: true, reason: $t('coach.recheck.confirmed'), intro: $t('coach.recheck.intro') });
  }

  /* =================== Overview and the opening questions =================== */
  const OB = {
    // ⓪ Which guide fits (SEG-01). It picks the wording and which areas show first; it changes no numbers.
    q0(t) {
      post(t.id, [
        { text: $t('coach.ob.hello', { coach: DATA.COACH }), stage: 0 },
        { text: $t('coach.ob.q0'), stage: 0, chips: [
          { label: $t('coach.seg.name.starter'), act: 'ob_seg', arg: ['starter'] },
          { label: $t('coach.seg.name.family'), act: 'ob_seg', arg: ['family'] },
          { label: $t('coach.ob.segBoth'), act: 'ob_seg', arg: ['starter', 'family'] },
          { label: $t('coach.ob.segSkip'), act: 'ob_seg', arg: [] },
        ] },
      ]);
    },
    setSeg(t, ids) {
      Store.set(s => { if (ids.length) setSegments(s, ids); else s.segments = null; });
      post(t.id, { text: $t('coach.ob.segSet', { n: ids.length }) });
      // #86: which numbers to start from (a sample, or blank), unless that would replace something the user confirmed
      if (START.canSwitch()) return START.ask(t);
      OB.afterSeg(t);
    },
    // the starting-out guide asks about taxes first (SEG-02); then the four questions
    afterSeg(t) {
      if (!chosenSegments(S()).includes('starter')) return OB.q1(t);
      post(t.id, { text: $t('coach.ob.taxQ'), stage: 1, chips: [
        { label: $t('coach.ob.taxNo'), act: 'ob_tax', arg: 'no' },
        { label: $t('coach.ob.taxYes'), act: 'ob_tax', arg: 'yes' },
        { label: $t('coach.ob.taxUnsure'), act: 'ob_tax', arg: 'unsure' },
      ] });
    },
    setTax(t, a) {
      Store.set(s => {
        s.tax.lastYear = { year: 2025, netIncome: null, ...s.tax.lastYear, filed: a === 'yes' ? true : a === 'no' ? false : null };
      });
      post(t.id, { text: $t(`coach.ob.taxSet.${a}`) });
      OB.q1(t);
    },
    q1(t) {
      // #86: from a blank start the user just gave these amounts, so say what they add up to instead of asking again
      if (S().sample === 'blank') return OB.q2(t, START.necLine());
      const nec = Engine.cashflow(S().profile).necessaryCalc;
      const lo = Math.round((nec * 0.8) / 100) * 100, hi = Math.round((nec * 1.25) / 100) * 100;
      const ids = chosenSegments(S()), ex = ids.length === 1 ? ids[0] : 'any';
      post(t.id, [
        { text: $t('coach.ob.q1', { ex: $t(`coach.ob.q1Ex.${ex}`) }), stage: 1, chips: [
          { label: $t('coach.ob.about', { amt: M(lo) }), act: 'ob_nec', arg: lo },
          { label: $t('coach.ob.aboutCalc', { amt: M(nec) }), act: 'ob_nec', arg: nec },
          { label: $t('coach.ob.about', { amt: M(hi) }), act: 'ob_nec', arg: hi },
          { label: $t('coach.ob.custom'), act: 'ob_custom' },
          { label: $t('coach.ob.skip'), act: 'ob_skip' },
        ] },
      ]);
    },
    setNec(t, v) {
      Store.set(s => {
        const calc = inspectCashflow(s.profile).status === 'ready' ? Engine.cashflow(s.profile).necessaryCalc : null;
        s.profile.ef.necessary = v === calc ? null : v;
        t.ctx.awaiting = null;
      });
      OB.q2(t, $t('coach.ob.necSet', { amt: M(v) }));
    },
    q2(t, lead) {
      post(t.id, [
        { text: lead, stage: 1 },
        { text: $t('coach.ob.q2'), chips: Object.entries(DATA.STABILITY).map(([k, v2]) => ({ label: v2.label, act: 'ob_stab', arg: k })) },
      ]);
    },
    setStab(t, k) {
      Store.set(s => { s.profile.ef.stability = k; });
      post(t.id, [
        { text: $t(`coach.ob.stab.${k}`) },
        { text: $t('coach.ob.q3'), chips: OB.famChips() },
      ]);
    },
    // The guide's assumption goes first and says it's a suggestion; nothing is set until the user taps one
    famChips() {
      const sug = guideAssumptions(S())['ef.family'];
      const all = Object.entries(DATA.FAMILY).map(([kk, v]) => ({ label: kk === sug ? $t('coach.ob.suggested', { label: v.label }) : v.label, act: 'ob_fam', arg: kk }));
      return sug ? [...all.filter(c => c.arg === sug), ...all.filter(c => c.arg !== sug)] : all;
    },
    setFam(t, k) {
      Store.set(s => { s.profile.ef.family = k; });
      post(t.id, { text: $t(`coach.ob.fam.${k}`) });
      OB.q4(t);
    },
    // ④ The user confirms the months: the suggestion is only a starting point (the acceptance fixture confirms 3)
    q4(t) {
      const ef = S().profile.ef, rec = DATA.STABILITY[ef.stability].base + DATA.FAMILY[ef.family].add;
      post(t.id, { text: $t('coach.ob.q4', { rec }), chips: [
        { label: $t('coach.ob.monthsRec', { n: rec }), act: 'ob_months', arg: rec },
        rec > 1 ? { label: $t('coach.ob.monthsLess', { n: rec - 1 }), act: 'ob_months', arg: rec - 1 } : null,
        { label: $t('coach.ob.monthsMore', { n: rec + 2 }), act: 'ob_months', arg: rec + 2 },
        // starting out: a first emergency fund can be one month (the SEG-02 sample confirms 1 month)
        chosenSegments(S()).includes('starter') && rec > 2 ? { label: $t('coach.ob.monthsOne'), act: 'ob_months', arg: 1 } : null,
      ].filter(Boolean) });
    },
    setMonths(t, n) {
      Store.set(s => { const ef = s.profile.ef; ef.months = n === DATA.STABILITY[ef.stability].base + DATA.FAMILY[ef.family].add ? null : n; });
      post(t.id, { text: $t('coach.ob.monthsSet', { n }) });
      OB.finish(t, false);
    },
    finish(t, skipped) {
      // #86: a blank start can end with amounts still unknown: no target and nothing "affordable" until they're filled in
      if (inspectProfile(S().profile).status !== 'ready') {
        Store.set(s => { s.onboarded = true; });
        resnap();
        return post(t.id, { text: START.doneText(), stage: 1, chips: [{ label: $t('coach.start.fill'), act: 'ob_fill' }],
          after: () => App.points(20, $t('coach.ob.points'), 'onboard') });
      }
      const e = Engine.ef(S().profile);
      Store.set(s => { s.onboarded = true; });
      resnap();   // the opening questions changed the emergency fund settings: later re-checks compare from here, not from before the opening
      post(t.id, [
        { trace: [{ k: 'read', label: TR.read, detail: $t('coach.ob.readDetail', { cur: M(e.current), monthly: M(e.monthly) }) }, { k: 'calc', label: TR.calc, detail: $t('coach.ob.calcDetail', { months: e.months, amt: M(e.necessary) }) }],
          text: $t('coach.ob.gap', { skipped }), card: { type: 'gap' }, stage: 2,
          after: () => { if (!skipped) App.points(20, $t('coach.ob.points'), 'onboard'); } },
        { text: $t('coach.ob.next'), chips: hubChips() },
      ]);
    },
  };
  const OV = {
    start(t) { S().onboarded ? post(t.id, { text: $t('coach.ov.welcome'), chips: hubChips() }) : OB.q0(t); },
    act(t, a, arg) {
      if (a === 'ob_seg') return OB.setSeg(t, arg);
      if (a === 'ob_start') return START.pick(t, arg);
      if (a === 'ob_start_ask') return START.again(t);   // "Change" next to where the numbers came from (right panel)
      if (a === 'ob_blank') return START.chip(t, arg);
      if (a === 'ob_fill') return fillProfile(t);
      if (a === 'ob_sample') return START.pick(t, arg === 'starter' ? 'starter' : 'family');   // buttons saved before #86
      if (a === 'ob_tax') return OB.setTax(t, arg);
      if (a === 'ob_nec') return OB.setNec(t, arg);
      if (a === 'ob_custom') { Store.set(() => { t.ctx.awaiting = 'nec'; }); return post(t.id, { text: $t('coach.ov.typeAmount') }); }
      if (a === 'ob_stab') return OB.setStab(t, arg);
      if (a === 'ob_fam') return OB.setFam(t, arg);
      if (a === 'ob_months') return OB.setMonths(t, arg);
      if (a === 'ob_skip') { Store.set(() => { t.ctx.awaiting = null; }); return OB.finish(t, true); }
    },
    awaiting(t, txt) {
      if (t.ctx.awaiting === 'blank') return START.typed(t, txt);
      if (t.ctx.awaiting !== 'nec') return false;
      const v = U.parseAmount(txt);
      if (!v || v < 300 || v > 100000) { post(t.id, { text: $t('coach.ov.badAmount') }); return true; }
      OB.setNec(t, v);
      return true;
    },
    resume(t) { post(t.id, { text: $t('coach.ov.resume'), chips: hubChips() }); },
  };

  /* =================== Guides (SEG-01) =================== */
  const SEG = {
    card(t, m, op, arg) {
      if (op !== 'seg-toggle') return;
      Store.set(s => toggleSegment(s, arg));
      // Switching guides never rewrites what the user confirmed; a different assumption is offered, not applied
      if (!S().onboarded) return;
      // One open offer at a time. The key is kept in ctx because a just-posted offer may still be waiting to show.
      const p = pendingAssumptions(S())[0], key = p ? `${p.path}=${p.to}` : null;
      if (t.ctx.segOffer === key) return;
      Store.set(() => {
        t.messages.forEach(x => { if (x.chips?.[0]?.act === 'seg_assume' && x.chipsDone == null) x.chipsDone = -1; });
        t.ctx.segOffer = key;
      });
      if (!p) return;
      post(t.id, { text: $t('coach.seg.suggest', { now: $t(`coach.seg.what.${p.path}.${p.from}`), to: $t(`coach.seg.what.${p.path}.${p.to}`) }), chips: [
        { label: $t('coach.seg.yes'), act: 'seg_assume', arg: { path: p.path, to: p.to } },
        { label: $t('coach.seg.keep'), act: 'seg_keep' },
      ] });
    },
  };

  /* =================== MEM-01: remembered rules =================== */
  // A chip offering to remember a rule, unless it's already on
  const memChip = key => (ruleFor(S(), key) ? null : { label: $t(`coach.mem.chip.${key}`), act: 'mem_offer', arg: key });
  const CGEB_FLOW = makeCgebFlow({ post, resnap });
  function cgeb() { ensure('tax'); Store.set(s => { s.active = 'tax'; }); App.showTab('coach'); return CGEB_FLOW.open(T('tax')); }
  const TRANSACTIONS = makeReconciliationFlow({ post });
  function transactions() { ensure('review'); Store.set(s => { s.active = 'review'; }); App.showTab('coach'); return TRANSACTIONS.intro(T('review')); }
  const PAYDAY = makePaydayFlow({ post });
  function payday() { ensure('overview'); Store.set(s => { s.active = 'overview'; }); App.showTab('coach'); return PAYDAY.offer(T('overview')); }
  const IMP = makeImportFlow({ post, recheckSoon });
  const WISH = makeWishFlow({ post, existing: txt => matchItem(S(), txt) });
  const START = makeStartFlow({ post, next: t => OB.afterSeg(t) });

  const MEM = makeMemoryFlow({ post, recheckSoon, onChange(t, c) {
    if (c.operation !== 'delete') {
      for (const thread of Object.values(S().threads)) Agent.event(thread.id, c.operation === 'disable' ? 'rulePaused' : 'remembered', { rule: $t(`memory.rule.${c.key}`) });
    }
    if (c.operation !== 'disable' && c.operation !== 'delete' && S().plan && RULES[c.key]?.excludes === S().plan.scenario) {
      post(t.id, { memoryContext: memoryContext(S()), text: $t('coach.mem.planBreaks', { id: S().plan.scenario }),
        chips: [{ label: $t('coach.compareAgain'), act: 'compare' }, { label: $t('coach.gotIt'), act: 'noop' }] });
    }
  } });

  /* =================== COACH-01: the "My coach" card =================== */
  // Every change on the card is the user's own choice, so it's saved as they make it; the purchase comparison
  // is redone if it's open, so they see the effect straight away
  const PREFS = {
    card(t, m, op, arg) {
      if (op === 'rule-on' || op === 'rule-off') return MEM.offer(t, arg, op === 'rule-on' ? 'enable' : 'disable');
    },
    input(t, m, op, arg, value) {
      let changed = false;
      if (op === 'pref-tradeoff') Store.set(s => { changed = setCoach(s, { tradeoff: value === 'postpone' || value === 'cheaper' ? value : null }); });
      if (op === 'pref-depth') Store.set(s => { changed = setCoach(s, { depth: value === 'short' ? 'short' : 'detailed' }); });
      if (changed) PREFS.changed(t);
    },
    changed(t) {
      Agent.event(t.id, 'prefs', { summary: prefsSummary() });
      const pu = T('purchase');
      post(t.id, { text: $t('coach.prefs.saved'), chips: pu && pu.ctx.compared && !pu.ctx.confirmed ? [{ label: $t('coach.compareAgain'), act: 'compare' }] : undefined });
    },
  };
  const prefsSummary = () => {
    const c = coachOf(S());
    return $t('coach.prefs.summary', { tradeoff: $t(`coach.prefs.tradeoff.${c.tradeoff ?? 'none'}`), depth: $t(`coach.prefs.depth.${c.depth}`) });
  };

  /* =================== Several purchases =================== */
  function focusLine(it) {
    const price = it.plannedPrice ?? it.price;
    const when = it.bought ? $t('coach.pu.whenBought')
      : it.status === 'planned' ? $t('coach.pu.whenPlanned', { month: ML(it.plannedMonth) })
      : $t('coach.pu.whenWant', { month: ML(it.wantBy), flexible: it.flexible });
    return $t('coach.pu.focusLine', { icon: it.icon, name: it.name, price: M(price), monthly: it.monthly ? M(it.monthly) : '', note: it.monthlyNote, when, why: it.why });
  }
  function urgencyChips(s) {
    const fixed = Engine.ordered(s).filter(i => !i.flexible).slice(0, 2);
    return fixed.map(i => ({ label: $t('coach.pu.urgent', { icon: i.icon, name: i.name }), act: 'urgency', arg: i.id }))
      .concat([{ label: $t('coach.pu.wait'), act: 'urgency', arg: 'wait' }, { label: $t('coach.pu.unsure'), act: 'hesitate' }]);
  }
  function setUrgency(arg) {
    Store.set(s => {
      s.urgency = arg;
      if (arg !== 'wait') s.priority = [arg, ...s.priority.filter(x => x !== arg)];
    });
  }
  const ALT_REASON = $t('coach.pu.altReason');
  function costText(x) {
    if (x.reduced.length) return U.list(x.reduced.map(i => $t('coach.pu.costReduced', { name: i.name, note: i.cheaperNote || $t('coach.pu.oneTier') })));
    if (x.efCut) return $t('coach.pu.costCut', { cut: Engine.cutText(x.efCut, S().profile), delay: x.efDelay });
    if (x.late.length) return U.list(x.late.map(i => $t('engine.cons.late', { name: i.name, month: ML(i.month) })));
    return (x.cons[0] || '').replace($t('coach.pu.parenRe'), '');
  }
  function recText(sc) {
    const by = id => sc.list.find(x => x.id === id);
    const r = by(sc.rec.id), alt = sc.rec.alt && by(sc.rec.alt), A = by('A');
    // #92: nothing to recommend — either nothing fits the budget, or everything that fits breaks one of the user's rules
    let s = !r ? $t(sc.list.some(x => x.feasible && x.excludedBy) ? 'coach.pu.recNoneRule' : 'coach.pu.recNone')
      : $t('coach.pu.rec', { id: r.id, name: r.name, why: sc.rec.why });
    // COACH-01: short explanations stop at the suggestion; detailed ones add the alternatives and why
    if (coachOf(S()).depth === 'short') {
      sc.list.filter(x => x.excludedBy).forEach(x => { s += '\n' + $t('coach.mem.leftShort', { id: x.id }); });
      return r ? s + '\n' + $t('coach.pu.yourCall') : s;
    }
    // the preference changed the suggestion: say what it would have been without it
    if (r && sc.rec.instead) { const o = by(sc.rec.instead); s += '\n' + $t('coach.prefs.instead', { id: o.id, name: o.name }); }
    if (alt) s += '\n' + $t('coach.pu.alt', { reason: ALT_REASON[alt.id] || $t('coach.pu.altDefault'), id: alt.id, name: alt.name, cost: costText(alt) });
    if (r && A && !A.feasible && r.id !== 'A') s += '\n' + $t('coach.pu.notA', { amt: M(A.short), month: ML(A.shortMonth) });
    // MEM-01: say which option a remembered rule left out, and where the rule came from
    sc.list.filter(x => x.excludedBy).forEach(x => { s += '\n' + $t('coach.mem.left', { id: x.id, name: x.name, rule: $t(`memory.rule.${x.excludedBy.key}`), topic: DATA.KINDS[x.excludedBy.thread]?.title ?? x.excludedBy.thread }); });
    return r ? s + '\n' + $t('coach.pu.yourCall') : s;
  }
  // Why an option can't be picked: money short by a month, or purchases that never get a date (#92)
  function cantPick(x) {
    if (x.short > 0) return $t('coach.pu.cantPick', { id: x.id, name: x.name, amt: M(x.short), month: ML(x.shortMonth) });
    return $t('coach.pu.cantFit', { id: x.id, name: x.name, names: U.list(x.never.map(i => i.name)), n: x.never.length });
  }
  function chooseChips(sc) {
    return [
      sc.rec.id ? { label: $t('coach.pu.chooseRec', { id: sc.rec.id }), act: 'choose', arg: sc.rec.id } : null,
      sc.rec.alt ? { label: $t('coach.pu.chooseAlt', { id: sc.rec.alt }), act: 'choose', arg: sc.rec.alt } : null,
      { label: $t('coach.pu.unsure'), act: 'hesitate' },
      { label: $t('coach.pu.editBudget'), act: 'edit_budget' },
    ].filter(Boolean);
  }
  function compare(t, o = {}) {
    if (needsInfo(t.id)) return;
    const s = S(), sc = Engine.scenarios(s);
    if (!sc) return post(t.id, { text: $t('coach.pu.noneLeft'), chips: [{ label: $t('coach.pu.editBudget'), act: 'edit_budget' }, back()] });
    const A = sc.list.find(x => x.id === 'A');
    Store.set(() => { t.ctx.compared = true; t.ctx.chosen = null; t.ctx.confirmed = false; t.status = 'active'; });
    post(t.id, [
      { trace: [
          { k: 'calc', label: TR.calc, detail: $t('coach.pu.calcDetail', { n: sc.list.length, h: DATA.HORIZON }) },
          A && !A.feasible ? { k: 'warn', label: TR.conflict, detail: $t('coach.pu.conflictA', { amt: M(A.short), month: ML(A.shortMonth) }) } : { k: 'ok', label: TR.conflict, detail: $t('coach.pu.conflictOk') },
          { k: 'ok', label: TR.promise, detail: $t('coach.pu.promise', { amt: M(s.profile.alloc.edu) }) },
          // MEM-01: rules confirmed in other topics are read here, with where they came from
          ...activeRules(s).map(r => ({ k: 'read', label: $t('coach.mem.trace'), detail: $t('coach.mem.traceDetail', { rule: $t(`memory.rule.${r.key}`), topic: DATA.KINDS[r.source.thread]?.title ?? r.source.thread, date: U.fmtDate(r.confirmedAt) }) })),
        ],
        text: o.reason === 'edit' ? $t('coach.pu.recalced') : $t('coach.pu.compared', { n: sc.list.length }), card: { type: 'scenarios' }, stage: 3 },
      { text: recText(sc), chips: chooseChips(sc), stage: 4 },
    ]);
  }
  // assume: priorities the AI compared under; they travel with the card and are saved only on confirm
  function choose(t, id, assume) {
    const s = Engine.withAssumptions(S(), assume), sc = Engine.scenarios(s), x = sc && sc.list.find(v => v.id === id);
    if (!x) return post(t.id, { text: $t('coach.pu.noOption', { id }), chips: [{ label: $t('coach.compareAgain'), act: 'compare' }] });
    // MEM-01: an option that breaks a rule the user confirmed can't be picked; say which rule and where it came from
    if (x.excludedBy) {
      const r = x.excludedBy;
      return post(t.id, { text: $t('coach.mem.blocked', { id, rule: $t(`memory.rule.${r.key}`), topic: DATA.KINDS[r.thread]?.title ?? r.thread, date: U.fmtDate(r.confirmedAt) }),
        chips: [...chooseChips(sc).filter(c => c.arg !== id), { label: $t('coach.mem.retireChip'), act: 'mem_retire', arg: r.key }] });
    }
    // A plan the budget can't cover can't be chosen, and the emergency fund is never quietly used to fill the gap
    if (!x.feasible) return post(t.id, { text: cantPick(x), chips: chooseChips(sc) });
    Store.set(() => {
      t.ctx.chosen = id;
      t.status = 'waiting';
      t.messages.forEach(mm => { if (mm.card && mm.card.type === 'confirm' && !mm.card.done) mm.card.done = 'superseded'; });
    });
    post(t.id, [
      { trace: [{ k: 'plan', label: TR.plan, detail: $t('coach.pu.planDetail', { id }) }, { k: 'recheck', label: TR.recheck, detail: $t('coach.pu.recheckDetail') }],
        text: $t('coach.pu.chosen', { id, name: x.name }), card: { type: 'cashflow', sc: id, assume }, stage: 4 },
      { text: $t('coach.pu.confirmFirst'), card: { type: 'confirm', what: 'purchase', sc: id, remindAt: U.dateAt('2026-12', 1, 20), assume }, stage: 5, status: 'waiting' },
    ]);
    Agent.event(t.id, 'picked', { id });
  }
  function confirmPurchase(t, m) {
    const a = m.card.assume, s = Engine.withAssumptions(S(), a), sc = Engine.scenarios(s), x = sc && sc.list.find(v => v.id === m.card.sc);
    if (m.card.done) return;
    // The option may have gone away or become infeasible after the card was posted: say why instead of doing nothing.
    if (!x) return post(t.id, { text: $t('coach.pu.noOption', { id: m.card.sc }), chips: [{ label: $t('coach.compareAgain'), act: 'compare' }] });
    if (!x.feasible) return post(t.id, { text: cantPick(x), chips: chooseChips(sc) });
    // the same tasks the confirmation card listed (UX-01); worked out before the plan is saved, as the card was
    const planned = purchasePlanTasks(s, x, m.card.remindAt);
    let first = false;
    Store.set(st => {
      first = claimOnce(st, `confirm:${m.id}`, 'confirm-purchase', { basis: m.card.basis, ref: x.id });
      if (!first) return;
      m.card.done = 'confirmed';
      if (a) { st.priority = s.priority; st.urgency = s.urgency; }   // priorities from the comparison count only once the user confirms
      st.plan = { scenario: x.id, name: x.name, mode: x.mode, prices: x.prices, efCut: x.efCut, sched: x.sched, confirmedAt: new Date().toISOString() };
      st.purchases.forEach(p => { const i = x.items.find(v => v.id === p.id); if (i) { p.status = 'planned'; p.plannedMonth = i.month; p.plannedPrice = i.price; } });
      st.tasks = st.tasks.filter(k => k.group !== 'purchase-plan' || k.status === 'done');
      t.ctx.confirmed = true;
      recordDecision(st, 'purchase-plan', { id: `confirm:${m.id}`, basis: m.card.basis });   // LOG-01: what we expect, for the review
    });
    if (!first) return;
    const ids = planned.map(k => App.addTask(k));
    resnap();
    post(t.id, [
      { trace: [{ k: 'save', label: TR.save, detail: $t('coach.pu.saveDetail', { n: ids.length }) }],
        text: $t('coach.pu.saved'), card: { type: 'steps', ids }, stage: 6, status: 'saved',
        after: () => App.points(30, $t('coach.pu.points'), 'confirm-purchase') },
      { text: $t('coach.pu.where', { keep: DATA.PURPOSE.short.keep }),
        chips: [{ label: $t('coach.pu.allGoals'), act: 'strategy' }, back()] },
    ]);
    Agent.event(t.id, 'saved', { id: x.id, name: x.name });
  }
  function hesitate(t) {
    const H = $t('coach.pu.hes');
    post(t.id, { text: H.ask, stage: 1, chips: [
      { label: H.ef, act: 'hes', arg: 'ef' },
      { label: H.need, act: 'hes', arg: 'need' },
      { label: H.future, act: 'hes', arg: 'future' },
      { label: H.sale, act: 'hes', arg: 'sale' },
    ] });
  }
  function hesitation(t, k) {
    const s = S(), sc = Engine.scenarios(s), H = $t('coach.pu.hes');
    if (k === 'ef') {
      const D = sc && sc.list.find(x => x.id === 'D');
      return post(t.id, { text: $t('coach.pu.hes.efReply', { cut: D ? Engine.cutText(D.efCut, s.profile) : '' }),
        chips: [{ label: H.again, act: 'compare' }, { label: H.pickC, act: 'choose', arg: 'C' }, memChip('no-ef-cut')].filter(Boolean) });
    }
    if (k === 'need') {
      return post(t.id, { text: H.needReply,
        chips: Engine.ordered(s).map(i => ({ label: `${i.icon} ${i.name}`, act: 'cooloff', arg: i.id })).concat([{ label: H.allNeeded, act: 'compare' }]) });
    }
    if (k === 'future') {
      const debt = s.profile.debts.find(d => d.months > 0);
      return post(t.id, { text: $t('coach.pu.hes.futureReply', { debt: !!debt, name: debt ? debt.name : '', n: debt ? debt.months : 0, month: debt ? ML(U.addMonths(DATA.START, debt.months)) : '', amt: debt ? M(debt.monthly) : '' }),
        chips: [{ label: H.addCost, act: 'edit_budget' }, { label: H.noMore, act: 'compare' }] });
    }
    const laptop = s.purchases.find(p => p.id === 'laptop');
    return post(t.id, { text: $t('coach.pu.hes.saleReply', { month: laptop ? ML(laptop.plannedMonth || laptop.wantBy) : '—' }),
      chips: [{ label: H.remindCompare, act: 'remind', arg: { title: H.compareTask, due: U.dateAt('2026-11', 20) } }, { label: H.noThanks, act: 'compare' }] });
  }
  function cooloff(t, id) {
    const it = S().purchases.find(p => p.id === id);
    if (!it) return;
    const due = U.daysFrom(DATA.NOW, 7);
    App.addTask({ title: $t('coach.pu.coolTask', { name: it.name }), due, kind: 'reminder', thread: 'purchase' });
    post(t.id, { text: $t('coach.pu.coolSet', { when: U.fmtDT(due), name: it.name }),
      chips: [{ label: $t('coach.pu.seeOptions'), act: 'compare' }, back()] });
  }
  function drop(t, id) {
    const it = S().purchases.find(p => p.id === id);
    if (!it || it.status === 'dropped') return;
    let closed = 0;
    Store.set(s => { closed = dropWish(s, id); });
    post(t.id, { text: $t('coach.pu.dropped', { name: it.name }) + (closed ? '\n' + $t('coach.pu.droppedTasks', { n: closed }) : ''),
      chips: [{ label: $t('coach.compareAgain'), act: 'compare' }, { label: $t('coach.pu.addBack', { name: it.name }), act: 'restore', arg: id }] });
    recheck({ tid: t.id, reason: $t('coach.pu.droppedReason', { name: it.name }) });
  }
  function restore(t, id) {
    Store.set(s => { const it = s.purchases.find(p => p.id === id); it.status = 'intent'; if (!s.priority.includes(id)) s.priority.push(id); });
    compare(t);
  }
  function addItem(t, el) {
    const row = el.closest('.add-row');
    const get = k => row.querySelector(`[data-new="${k}"]`);
    const name = get('name').value.trim(), price = parseFinancialInput(get('price').value), monthly = parseFinancialInput(get('monthly').value);
    const want = get('want').value;
    if (!name || price == null || !Number.isFinite(price) || monthly == null || !Number.isFinite(monthly) || !want) { U.toast($t('dataQuality.required')); return; }
    const id = U.uid('p');
    Store.set(s => {
      s.purchases.push({ id, name, icon: '🎁', price, monthly, monthlyNote: monthly ? $t('coach.pu.followOn') : '', wantBy: want, flexible: true, why: '',
        cheaper: { price: Math.round((price * 0.7) / 10) * 10, note: $t('coach.pu.oneTier') }, status: 'intent' });
      s.priority.push(id);
    });
    ['name', 'price', 'monthly'].forEach(k => { get(k).value = ''; });
    U.toast($t('coach.pu.added', { name: U.esc(name) }));
  }
  function matchItem(s, txt) {
    for (const [id, re] of $t('coach.re.items')) if (re.test(txt)) return s.purchases.find(p => p.id === id && p.status !== 'dropped');
    return s.purchases.find(p => p.status !== 'dropped' && txt.includes(p.name));
  }
  const PU = {
    start(t, o = {}) {
      const s = S(), a = Engine.allocation(s), items = Engine.ordered(s);
      const it = o.focus && s.purchases.find(p => p.id === o.focus);
      const others = it ? U.list(items.filter(x => x.id !== it.id).map(x => x.name)) : '';
      const lead = it ? $t('coach.pu.leadFocus', { line: focusLine(it), others: others || $t('coach.pu.otherGoals') }) : $t('coach.pu.leadAll');
      post(t.id, [
        { trace: [
            { k: 'read', label: TR.read, detail: $t('coach.pu.readDetail', { free: M(a.free), committed: M(a.committed) }) },
            { k: 'find', label: TR.find, detail: $t('coach.pu.findDetail', { n: items.length }) },
          ],
          text: $t('coach.pu.start', { lead, rest: M(Math.max(0, a.remainder)), usable: M(Math.max(0, Engine.potStart(s.profile))) }), stage: 0 },
        { card: { type: 'purchases' }, stage: 0 },
        { text: $t('coach.pu.askUrgent', { amt: M(s.profile.alloc.edu) }), chips: urgencyChips(s), stage: 1 },
      ]);
    },
    focus(t, o) {
      const it = S().purchases.find(p => p.id === o.focus);
      if (!it) return;
      const F = $t('coach.pu.focus');
      post(t.id, { text: $t('coach.pu.focus.ask', { line: focusLine(it) }), chips: [
        { label: F.compare, act: 'compare' },
        { label: F.budget, act: 'edit_budget' },
        { label: F.cool, act: 'cooloff', arg: it.id },
        it.status === 'dropped' ? { label: F.restore, act: 'restore', arg: it.id } : { label: F.drop, act: 'drop', arg: it.id },
      ] });
    },
    act(t, a, arg) {
      const f = {
        urgency: () => { setUrgency(arg); compare(t); },
        compare: () => compare(t),
        choose: () => choose(t, arg),
        hesitate: () => hesitate(t),
        hes: () => hesitation(t, arg),
        edit_budget: () => post(t.id, { text: $t('coach.pu.editText'), card: { type: 'purchases', editable: true }, stage: 1 }),
        cooloff: () => cooloff(t, arg),
        drop: () => drop(t, arg),
        restore: () => restore(t, arg),
        reprio: () => post(t.id, { text: $t('coach.pu.whichUrgent'), chips: urgencyChips(S()) }),
      }[a];
      if (f) f();
    },
    card(t, m, op, arg, el) {
      if (op === 'pick') return choose(t, arg, m.card.assume);
      // TRUST-01: show what this option is based on (read-only)
      if (op === 'basis') return post(t.id, { text: $t('coach.basis.text', { id: arg }), card: { type: 'basis', sc: arg, assume: m.card.assume ?? null } });
      if (op === 'recalc') return compare(t, { reason: 'edit' });
      if (op === 'p-drop') return drop(t, arg);
      if (op === 'p-add') return addItem(t, el);
      if (op === 'confirm') return confirmPurchase(t, m);
      if (op === 'edit') {
        Store.set(() => { m.card.done = 'edit'; t.status = 'active'; });
        Agent.event(t.id, 'editing');
        const E = $t('coach.pu.edit');
        return post(t.id, { text: E.ask, chips: [{ label: E.option, act: 'compare' }, { label: $t('coach.pu.editBudget'), act: 'edit_budget' }, { label: E.priority, act: 'reprio' }] });
      }
      if (op === 'pause') {
        Store.set(() => { m.card.done = 'paused'; t.status = 'paused'; });
        Agent.event(t.id, 'paused');
        const P = $t('coach.pu.pause');
        return post(t.id, { text: P.text,
          chips: [{ label: P.remind, act: 'remind', arg: { title: P.task, due: U.daysFrom(DATA.NOW, 7), group: 'purchase-plan' } }, { label: P.no, act: 'noop' }] });
      }
    },
    input(t, m, op, arg, value) {
      if (op === 'remind-at') { if (value) Store.set(() => { m.card.remindAt = U.fromInput(value); }); return; }
      const field = { 'p-price': 'price', 'p-monthly': 'monthly', 'p-want': 'wantBy', 'p-flex': 'flexible' }[op];
      if (!field) return;
      const amount = ['price', 'monthly'].includes(field) ? parseFinancialInput(value) : null;
      if (Number.isNaN(amount)) { U.toast($t('dataQuality.invalid')); return; }
      Store.set(s => {
        const it = s.purchases.find(p => p.id === arg);
        if (!it) return;
        if (field === 'flexible') it.flexible = !!value;
        else if (field === 'wantBy') it.wantBy = value;
        else it[field] = amount;
        if (field === 'price' && it.price != null && it.cheaper && it.cheaper.price >= it.price) it.cheaper.price = Math.round((it.price * 0.75) / 10) * 10;
      });
      recheckSoon({ reason: $t('coach.pu.listChanged') });
    },
    text(t, txt) {
      const s = S(), it = matchItem(s, txt), amt = U.parseAmount(txt);
      if (it && amt && amt >= 50) {
        Store.set(() => { it.price = amt; if (it.cheaper && it.cheaper.price >= amt) it.cheaper.price = Math.round((amt * 0.75) / 10) * 10; });
        post(t.id, { text: $t('coach.pu.budgetSet', { name: it.name, amt: M(amt) }) });
        compare(t, { reason: 'edit' });
        return true;
      }
      if ($t('coach.re.hesitate').test(txt)) { hesitate(t); return true; }
      const pick = txt.match($t('coach.re.pick'));
      if (pick) { choose(t, pick.slice(1).find(Boolean).toUpperCase()); return true; }
      if ($t('coach.re.compare').test(txt)) { compare(t); return true; }
      return false;
    },
    resume(t) {
      const s = S();
      if (s.plan && t.ctx.confirmed) return post(t.id, { text: $t('coach.pu.planned', { id: s.plan.scenario, name: s.plan.name }), chips: [{ label: $t('coach.compareAgain'), act: 'compare' }, { label: $t('coach.no'), act: 'noop' }] });
      if (t.ctx.compared) return compare(t);
      post(t.id, { text: $t('coach.pu.resume'), chips: urgencyChips(s) });
    },
  };

  /* =================== Emergency fund =================== */
  const efChips = () => [{ label: $t('coach.ef.faster'), act: 'faster' }, { label: $t('coach.ef.why6'), act: 'why6' }, { label: $t('coach.ef.set'), act: 'set' }, memChip('no-ef-cut')].filter(Boolean);
  const EF = {
    start(t) {
      const p = S().profile, e = Engine.ef(p);
      post(t.id, [
        { trace: [
            { k: 'read', label: TR.read, detail: $t('coach.ef.readDetail', { amt: M(e.necessary), stab: DATA.STABILITY[p.ef.stability].short, fam: DATA.FAMILY[p.ef.family].short }) },
            { k: 'calc', label: TR.calc, detail: $t('coach.ef.calcDetail', { months: e.months, amt: M(e.necessary), target: M(e.target) }) },
          ],
          text: $t('coach.ef.intro'), card: { type: 'ef' }, stage: 2 },
        { text: $t('coach.ef.yours'), chips: efChips(), stage: 4 },
      ]);
    },
    act(t, a) {
      const f = {
        faster: () => EF.faster(t),
        why6: () => post(t.id, { text: $t('coach.ef.why6Text'), chips: efChips() }),
        set: () => post(t.id, { text: $t('coach.ef.confirm'), card: { type: 'confirm', what: 'ef', remindAt: U.dateAt(DATA.START, 1, 20) }, stage: 5, status: 'waiting' }),
        afterdebt: () => {
          const s = S(), debt = s.profile.debts.find(d => d.months > 0);
          const changes = [{ op: 'ef', key: 'afterDebt', to: true, label: $t('coach.ef.afterDebtLabel', { name: debt.name, amt: M(debt.monthly) }), fromText: $t('coach.ef.off'), toText: $t('coach.ef.on') }];
          post(t.id, { text: $t('coach.ef.tried'), card: { type: 'adjust', title: $t('coach.ef.afterDebtTitle'), changes, impact: Engine.preview(s, changes), group: 'ef', okLabel: $t('coach.ef.doIt') }, stage: 5, status: 'waiting' });
        },
        more: () => {
          const s = S(), cur = s.profile.alloc.ef;
          const changes = [{ op: 'alloc', key: 'ef', to: cur + 250, from: cur, label: $t('coach.ef.moreLabel') }];
          post(t.id, { trace: [{ k: 'recheck', label: TR.recheck, detail: $t('coach.onCopy') }], text: $t('coach.ef.moreText'),
            card: { type: 'adjust', title: $t('coach.ef.moreTitle'), changes, impact: Engine.preview(s, changes), group: 'ef', okLabel: $t('coach.raise') }, stage: 5, status: 'waiting' });
        },
        show: () => post(t.id, { text: $t('coach.ef.show'), card: { type: 'gap' }, chips: efChips() }),
      }[a];
      if (f) f();
    },
    faster(t) {
      // A confirmed plan may save less into the emergency fund for a while: use the current plan's fill month, as the goal and checks do
      const s = S(), p = s.profile, e = Engine.currentEf(s), debt = p.debts.find(d => d.months > 0);
      // Offer option ① only when moving the freed-up debt payment really fills the fund sooner
      let ad = null;
      if (debt && !p.ef.afterDebt) {
        const c = JSON.parse(JSON.stringify(s)); c.profile.ef.afterDebt = true;
        const r = Engine.currentEf(c);
        if (r.doneMonth !== e.doneMonth) ad = r;
      }
      const more = JSON.parse(JSON.stringify(s));
      more.profile.alloc.ef += 250;
      const em = Engine.currentEf(more);
      const one = ad ? $t('coach.ef.one', { name: debt.name, month: ML(U.addMonths(DATA.START, debt.months)), amt: M(debt.monthly), from: Engine.doneText(e.doneMonth), to: Engine.doneText(ad.doneMonth) })
        : debt && p.ef.afterDebt ? $t('coach.ef.oneDone', { name: debt.name })
        : $t('coach.ef.oneNone');
      post(t.id, { trace: [{ k: 'calc', label: TR.calc, detail: $t('coach.ef.fasterDetail') }],
        text: $t('coach.ef.fasterText', { one, three: Engine.doneText(em.doneMonth) }),
        chips: [ad ? { label: $t('coach.ef.useOne'), act: 'afterdebt' } : null, { label: $t('coach.ef.seeThree'), act: 'more' }, { label: $t('coach.ef.noChange'), act: 'keep' }].filter(Boolean), stage: 4 });
    },
    card(t, m, op) {
      if (op === 'ef-reset') { Store.set(s => { s.profile.ef.months = null; s.profile.ef.necessary = null; }); return recheckSoon({ reason: $t('coach.ef.resetReason') }); }
      if (op === 'confirm' && m.card.what === 'ef' && !m.card.done) {
        const s = S(), e = Engine.currentEf(s);
        let first = false;
        Store.set(st => {
          first = claimOnce(st, `confirm:${m.id}`, 'confirm-ef', { basis: m.card.basis });
          if (!first) return;
          m.card.done = 'confirmed'; st.profile.ef.months = e.months; t.status = 'saved';
          // One monthly emergency-fund reminder: confirming again replaces it instead of adding another
          st.tasks = st.tasks.filter(k => k.group !== 'ef' || k.kind !== 'reminder' || k.status === 'done');
          recordDecision(st, 'emergency-fund', { id: `confirm:${m.id}`, basis: m.card.basis });
        });
        if (!first) return;
        const id = App.addTask({ title: $t('coach.ef.task', { amt: M(s.profile.alloc.ef) }), due: m.card.remindAt, repeat: 'monthly', kind: 'reminder', thread: 'emergency', group: 'ef' });
        resnap();
        return post(t.id, { text: $t('coach.ef.saved', { target: M(e.target), done: Engine.doneText(e.doneMonth) }), card: { type: 'steps', ids: [id] }, stage: 6, status: 'saved',
          chips: [back()], after: () => App.points(30, $t('coach.ef.pointsTarget'), 'confirm-ef') });
      }
      if (op === 'edit') { Store.set(() => { m.card.done = 'edit'; t.status = 'active'; }); return post(t.id, { text: $t('coach.ef.editText'), chips: efChips() }); }
      if (op === 'pause') { Store.set(() => { m.card.done = 'paused'; t.status = 'paused'; }); return post(t.id, { text: $t('coach.ef.paused') }); }
    },
    input(t, m, op, arg, value, live) {
      if (op === 'remind-at') { if (value) Store.set(() => { m.card.remindAt = U.fromInput(value); }); return; }
      const necessary = op === 'ef-nec' ? parseFinancialInput(value) : null;
      if (Number.isNaN(necessary)) { U.toast($t('dataQuality.invalid')); return; }
      Store.set(s => {
        const ef = s.profile.ef;
        if (op === 'ef-nec') ef.necessary = necessary === Engine.cashflow(s.profile).necessaryCalc ? null : necessary;
        if (op === 'ef-stab') ef.stability = value;
        if (op === 'ef-fam') ef.family = value;
        if (op === 'ef-months') { const n = Number(value), rec = DATA.STABILITY[ef.stability].base + DATA.FAMILY[ef.family].add; ef.months = n === rec ? null : n; }
      });
      if (!live) recheckSoon({ reason: $t('coach.ef.inputReason') });
    },
    text(t, txt) {
      const mo = txt.match($t('coach.re.months'));
      if (mo) {
        const n = U.clamp(Number(mo[1]), 1, 12);
        Store.set(s => { s.profile.ef.months = n; });
        post(t.id, { text: $t('coach.ef.monthsSet', { n }), card: { type: 'gap' } });
        recheckSoon({ reason: $t('coach.ef.monthsReason', { n }) });
        return true;
      }
      if ($t('coach.re.faster').test(txt)) { EF.faster(t); return true; }
      return false;
    },
    resume(t) { post(t.id, { text: $t('coach.ef.resume'), card: { type: 'gap' }, chips: efChips() }); },
  };

  /* =================== Monthly review =================== */
  const OBT = $t('coach.obst');   // label / reply / steps
  const OBST = {
    busy:    { ...OBT.busy, changes: [['d1', 1250], ['d3', 250]] },
    social:  { ...OBT.social, changes: [['d3', 250], ['+party', 150, OBT.social.party]] },
    unaware: { ...OBT.unaware, changes: [], weekly: true },
    tight:   { ...OBT.tight, changes: [] },
    special: { ...OBT.special, changes: [] },
  };
  function obstacle(t, k) {
    const s = S(), o = OBST[k];
    if (!o) return;
    const top = k === 'tight' ? Engine.review(s, null, s.profile.alloc).top : null;
    const proposed = top && top.over > 0 ? [[top.id, top.actual]] : o.changes;
    const changes = proposed.map(([id, to, name]) => {
      if (id.startsWith('+')) return { op: 'daily-add', id: id.slice(1), name, to, label: $t('coach.rv.newBudget', { name }), from: null };
      const d = s.profile.daily.find(x => x.id === id);
      return { op: 'daily', id, to, label: $t('coach.rv.budgetOf', { name: d.name }), from: d.amount };
    });
    post(t.id, [
      { text: k === 'tight' && (!top || top.over <= 0) ? $t('coach.rv.noIncrease') : o.reply, stage: 4 },
      { card: { type: 'adjust', title: changes.length ? $t('card.adjust.title') : $t('coach.rv.next'), changes, impact: changes.length ? Engine.preview(s, changes) : [], extra: o.steps, group: 'review', weekly: !!o.weekly, okLabel: changes.length ? $t('card.adjust.ok') : $t('coach.rv.okThis') }, stage: 5, status: 'waiting' },
    ]);
  }
  // LOG-01: compare the last confirmed plan with what happened, and keep that comparison (append-only)
  function reconcileMessage(s) {
    const d = latestDecision(s, 'purchase-plan') || latestDecision(s);
    if (!d) return null;
    const r = reconcileDecision(s, d);
    Store.set(st => appendReconciliation(st, d.id, r));
    // #94: only a change in the forecast or a recorded difference counts as "moved"; purchases that are due but not
    // recorded are asked about separately, and nothing is called "as expected" without a record
    const STILL = ['as_expected', 'on_track', 'pending', 'done', 'not_recorded'];
    const off = r.results.filter(x => !STILL.includes(x.status)).length;
    const due = r.results.filter(x => x.status === 'not_recorded').length;
    const text = (off ? $t('coach.rv.logOff', { n: off }) : $t('coach.rv.logOk')) 
      + (r.results.some(x => x.source === 'recorded') ? '' : ' ' + $t('coach.rv.logForecast'))
      + (due ? '\n' + $t('coach.rv.logDue', { n: due }) : '');
    return { trace: [{ k: 'recheck', label: TR.recheck, detail: $t('coach.rv.logDetail', { n: r.results.length }) }],
      text, card: { type: 'reconcile', decision: d.id, at: d.reconciliations.length - 1 } };
  }

  const RV = {
    start(t) {
      const s = S(), r = Engine.review(s, null, s.profile.alloc);
      const log = reconcileMessage(s);
      // NUM-02: the (at most) three numbers to check first, picked now so the card keeps what was true at this review
      const d = latestDecision(S(), 'purchase-plan') || latestDecision(S());
      const checks = keyChecks(S(), d?.reconciliations.at(-1)?.results ?? []);
      post(t.id, [
        { trace: [{ k: 'read', label: TR.readTx, detail: $t('coach.rv.readDetail', { n: DATA.REVIEW.txCount }) }, { k: 'calc', label: TR.budget, detail: $t('coach.rv.calcDetail', { daily: r.rows.length, goals: r.goals.length }) }],
          text: $t('coach.rv.intro', { ok: r.goalsOk, n: r.goals.length }), stage: 2,
          card: { type: 'review', budgets: Object.fromEntries(s.profile.daily.map(d => [d.id, d.amount])), alloc: { ...s.profile.alloc } } },
        log,
        checks.length ? { text: $t('coach.rv.checks', { n: checks.length }), card: { type: 'keychecks', items: checks, asOf: DATA.NOW.toISOString() } } : null,
        { text: $t('coach.rv.ask', { name: r.top.name, amt: M(r.top.over), note: r.top.note || $t('coach.rv.higher') }), stage: 1,
          chips: Object.entries(OBST).map(([k, o]) => ({ label: o.label, act: 'obst', arg: k })) },
      ]);
    },
    act(t, a, arg) {
      if (a === 'obst') return obstacle(t, arg);
      if (a === 'restart') return RV.start(t);
    },
    text(t, txt) {
      for (const [k, re] of $t('coach.re.obstacles')) if (re.test(txt)) { obstacle(t, k); return true; }
      return false;
    },
    resume(t) {
      if (S().review.done) return post(t.id, { text: $t('coach.rv.doneText'), chips: [{ label: $t('coach.rv.again'), act: 'restart' }, { label: $t('coach.no'), act: 'noop' }] });
      resume(t);
    },
  };

  /* =================== Taxes (Canada · CRA) =================== */
  const provChips = () => DATA.PROVINCES.map(([k, n]) => ({ label: n, act: 'prov', arg: k }));
  const blocking = s => s.tax.docs.filter(d => !d.optional && d.status !== 'pending' && d.status !== 'verified' && d.status !== 'na');
  const TX = {
    start(t) {
      const year = DATA.REGION.taxYear;
      post(t.id, [
        { trace: [{ k: 'read', label: TR.read, detail: $t('coach.tx.readDetail') }, { k: 'tool', label: TR.tool, detail: $t('coach.tx.toolDetail', { year }) }],
          text: $t('coach.tx.intro', { year }), stage: 0 },
        { text: $t('coach.tx.right'), stage: 1, chips: [{ label: $t('coach.tx.yes', { year }), act: 'year_ok' }, { label: $t('coach.tx.late'), act: 'late' }] },
      ]);
    },
    act(t, a, arg) {
      const f = {
        year_ok: () => {
          Store.set(s => { s.tax.yearOk = true; });
          if (S().tax.province) return TX.showList(t);
          post(t.id, { text: $t('coach.tx.askProv'), chips: provChips(), stage: 1 });
        },
        late: () => post(t.id, { text: $t('coach.tx.lateText', { year: DATA.REGION.taxYear }),
          chips: [{ label: $t('coach.tx.prepare', { year: DATA.REGION.taxYear }), act: 'year_ok' }] }),
        prov: () => { Store.set(s => { s.tax.province = arg; }); App.points(5, $t('coach.tx.provPoints'), 'tax-province'); TX.showList(t, arg === 'QC'); },
        draft: () => TX.draft(t),
        remind_t4: () => GLOBAL.remind(t, { title: $t('coach.tx.t4Task'), due: U.dateAt('2027-03', 1, 20), group: 'tax' }),
        show: () => post(t.id, { text: $t('coach.tx.show'), card: { type: 'tax' } }),
      }[a];
      if (f) f();
    },
    showList(t, qc) {
      const s = S(), docs = s.tax.docs;
      const found = docs.filter(d => d.status !== 'missing' && d.status !== 'pending').length;
      const missing = docs.filter(d => d.status === 'missing' && !d.optional).length;
      const toCheck = docs.filter(d => d.status === 'extracted').length;
      post(t.id, [
        { trace: [{ k: 'tool', label: TR.tool, detail: $t('coach.tx.found', { n: docs.length, found }) }, { k: 'warn', label: TR.missing, detail: $t('coach.tx.missingDetail', { missing, toCheck }) }],
          text: $t('coach.tx.list', { qc, year: DATA.REGION.taxYear }), card: { type: 'tax' }, stage: 2 },
        { text: $t('coach.tx.checkFirst'), stage: 3 },
      ]);
    },
    draft(t) {
      const s = S(), b = blocking(s);
      if (b.length) return post(t.id, { text: $t('coach.tx.stillMissing', { n: b.length, names: U.list(b.map(d => d.name)) }) });
      if (!s.tax.province) return post(t.id, { text: $t('coach.tx.provFirst'), chips: provChips() });
      Store.set(st => { st.tax.drafted = true; t.status = 'waiting'; });
      post(t.id, [
        { trace: [{ k: 'calc', label: TR.draft, detail: $t('coach.tx.draftDetail') }, { k: 'warn', label: TR.conflict, detail: S().tax.docs.find(d => d.id === 't4').status === 'verified' ? $t('coach.tx.t4In') : $t('coach.tx.t4Not') }],
          text: $t('coach.tx.draftReady'), card: { type: 'taxDraft', checks: {} }, stage: 5, status: 'waiting' },
        { text: $t('coach.tx.channel'),
          chips: [{ label: $t('coach.tx.remindChannel'), act: 'remind', arg: { title: $t('coach.tx.channelTask'), due: U.dateAt('2027-03', 2, 20), group: 'tax' } }, back()] },
      ]);
    },
    afterDoc(t) {
      const s = S();
      if (blocking(s).length || t.ctx.readyNotified) return;
      Store.set(() => { t.ctx.readyNotified = true; });
      post(t.id, { text: $t('coach.tx.allIn'), stage: 4,
        chips: [{ label: $t('coach.tx.makeDraft'), act: 'draft' }, { label: $t('coach.tx.waitT4'), act: 'remind_t4' }] });
    },
    card(t, m, op, arg) {
      const doc = S().tax.docs.find(d => d.id === arg);
      if (op === 'draft') return TX.draft(t);
      if (op === 'chk') { Store.set(() => { m.card.checks = m.card.checks || {}; m.card.checks[arg] = !m.card.checks[arg]; }); return; }
      if (!doc) return;
      if (op === 'doc-ok' || op === 'doc-save') {
        Store.set(() => { doc.status = 'verified'; doc.editing = false; });
        App.points(5, $t('coach.tx.docPoints', { name: doc.name }), `tax-${doc.id}`);
        return TX.afterDoc(t);
      }
      if (op === 'doc-edit') return Store.set(() => { doc.editing = true; });
      if (op === 'doc-na') { Store.set(() => { doc.status = 'na'; }); return TX.afterDoc(t); }
      if (op === 'doc-up') {
        Store.set(() => { doc.status = 'extracted'; doc.fields = doc.sample.map(x => [...x]); });
        return post(t.id, { trace: [{ k: 'tool', label: TR.scan, detail: doc.file }],
          text: $t('coach.tx.got', { file: doc.file, fields: doc.sample.map(([k, v]) => `${k} ${typeof v === 'number' ? M(v) : v}`).join($t('fmt.comma')) }), stage: 3 });
      }
      if (op === 'doc-remind') {
        if (doc.remind) return;
        const due = doc.status === 'pending' ? U.dateAt(doc.remindMonth, 1, 20) : U.daysFrom(DATA.NOW, 3);
        App.addTask({ title: $t('coach.tx.docTask', { name: doc.name }), due, kind: 'reminder', thread: 'tax', group: 'tax' });
        Store.set(() => { doc.remind = true; });
        return post(t.id, { text: $t('coach.tx.docRemind', { when: U.fmtDT(due), name: doc.name }) });
      }
    },
    input(t, m, op, arg, value) {
      if (op !== 'doc-field') return;
      const [id, i] = arg.split(':');
      Store.set(s => { const f = s.tax.docs.find(d => d.id === id).fields[Number(i)]; f[1] = typeof f[1] === 'number' ? Number(value) || 0 : value; });
    },
    text(t, txt) {
      if ($t('coach.re.taxDocs').test(txt)) { TX.act(t, 'show'); return true; }
      if ($t('coach.re.draft').test(txt)) { TX.draft(t); return true; }
      // Province name (any case) or abbreviation (ON, BC…; uppercase, a separate word)
      const pv = DATA.PROVINCES.find(([k, n]) => txt.toLowerCase().includes(n.toLowerCase()) || new RegExp(`\\b${k}\\b`).test(txt));
      if (pv && pv[0] !== 'OT') { TX.act(t, 'prov', pv[0]); return true; }
      return false;
    },
    resume(t) {
      if (!S().tax.yearOk) return resume(t);
      post(t.id, { text: $t('coach.tx.resume'), card: { type: 'tax' } });
    },
  };

  /* =================== Six planning areas =================== */
  // Quick options: text comes from the copy, values match by order
  const catChips = (key, values) => $t(`coach.cat.${key}.chips`).map((label, i) => [label, values[i]]);
  const impactCard = (t, title, changes, text) => post(t.id, { trace: [{ k: 'recheck', label: TR.recheck, detail: $t('coach.onCopy') }], text,
    card: { type: 'adjust', title, changes, impact: Engine.preview(S(), changes), group: 'cat', okLabel: $t('coach.raise') }, stage: 5, status: 'waiting' });
  const CAT = {
    retire: {
      read: s => $t('coach.cat.retire.read', { rrsp: M(s.profile.accounts.retire), monthly: M(s.profile.alloc.retire), age: s.user.age }),
      intro: s => $t('coach.cat.retire.intro', { rrsp: M(s.profile.accounts.retire), monthly: M(s.profile.alloc.retire) }),
      note: $t('coach.cat.retire.note'),
      q: $t('coach.cat.retire.q'), chips: catChips('retire', [55, 60, 65, 0]),
      answer(t, v) {
        if (!v) return post(t.id, { text: $t('dataQuality.retireUnknown'), chips: [back()] });
        const s = S(), age = v;
        Store.set(st => { st.cats.retire.age = age; });
        App.points(5, $t('coach.cat.retire.points'), 'cat-retire');
        const r = Engine.retirePlan(s, age), up = s.profile.alloc.retire + 200;
        post(t.id, { trace: [{ k: 'calc', label: TR.calc, detail: $t('coach.cat.retire.calc', { years: r.years, monthly: M(s.profile.alloc.retire) }) }],
          text: $t('coach.cat.retire.answer', { unsure: !v, age, years: r.years, monthly: M(s.profile.alloc.retire), proj: M(r.proj), cur: M(s.profile.accounts.retire), keep: DATA.PURPOSE.retirement.keep, up: M(up) }),
          chips: [{ label: $t('coach.cat.seeImpact'), act: 'impact', arg: up }, { label: $t('coach.cat.notNow'), act: 'keep' }], stage: 2 });
      },
      impact(t, to) {
        const changes = [{ op: 'alloc', key: 'retire', to, from: S().profile.alloc.retire, label: $t('coach.cat.retire.label') }];
        impactCard(t, $t('coach.cat.retire.title'), changes, $t('coach.cat.triedLong'));
      },
    },
    edu: {
      read: s => $t('coach.cat.edu.read', { age: s.profile.kidAge, resp: M(s.profile.accounts.edu), monthly: M(s.profile.alloc.edu) }),
      intro: s => $t('coach.cat.edu.intro', { monthly: M(s.profile.alloc.edu), yearly: M(s.profile.alloc.edu * 12) }),
      note: $t('coach.cat.edu.note'),
      q: $t('coach.cat.edu.q'), chips: catChips('edu', [60000, 120000, 0]),
      answer(t, v) {
        const s = S(), cur = s.profile.alloc.edu;
        if (!v) {
          const r = Engine.eduPlan(s);
          return post(t.id, { text: $t('coach.cat.edu.noTarget', { monthly: M(cur), proj: M(r.proj) }), chips: [memChip('keep-edu'), back()].filter(Boolean) });
        }
        Store.set(st => { st.cats.edu.target = v; });
        App.points(5, $t('coach.cat.edu.points'), 'cat-edu');
        const r = Engine.eduPlan(s, v);
        const tr = [{ k: 'calc', label: TR.calc, detail: $t('coach.cat.edu.calc', { years: r.years, cur: M(s.profile.accounts.edu), grant: M(r.grantLeft) }) }];
        if (r.need <= cur) return post(t.id, { trace: tr, text: $t('coach.cat.edu.enough', { target: M(v), need: M(r.need), cur: M(cur), keep: DATA.PURPOSE.education.keep }), chips: [memChip('keep-edu'), back()].filter(Boolean), stage: 2 });
        const mid = Math.round((cur + (r.need - cur) / 2) / 10) * 10;
        post(t.id, { trace: tr, stage: 2,
          text: $t('coach.cat.edu.more', { target: M(v), need: M(r.need), diff: M(r.need - cur), mid: M(mid) }),
          chips: [{ label: $t('coach.cat.edu.seeMid', { amt: M(mid) }), act: 'impact', arg: mid }, { label: $t('coach.cat.notNow'), act: 'keep' }, memChip('keep-edu')].filter(Boolean) });
      },
      impact(t, to) {
        const changes = [{ op: 'alloc', key: 'edu', to, from: S().profile.alloc.edu, label: $t('coach.cat.edu.label') }];
        impactCard(t, $t('coach.cat.edu.title'), changes, $t('coach.cat.tried'));
      },
    },
    protect: {
      read: s => $t('coach.cat.protect.read', { amt: M((s.profile.fixed.find(f => f.id === 'f3') || { amount: 0 }).amount), age: s.profile.kidAge }),
      intro: () => $t('coach.cat.protect.intro'),
      note: $t('coach.cat.protect.note'),
      q: $t('coach.cat.protect.q'), chips: catChips('protect', ['group', 'term', 'unsure']),
      answer(t, v) {
        Store.set(st => { st.cats.protect.answer = v; });
        App.points(5, $t('coach.cat.protect.points'), 'cat-protect');
        post(t.id, { text: $t('coach.cat.protect.answer', { lead: $t(`coach.cat.protect.lead.${v}`) }), stage: 2,
          chips: [{ label: $t('coach.cat.protect.remind'), act: 'remind', arg: { title: $t('coach.cat.protect.task'), due: U.daysFrom(DATA.NOW, 7) } }, { label: $t('coach.cat.okForNow'), act: 'keep' }] });
      },
    },
    estate: {
      read: () => $t('coach.cat.estate.read'),
      intro: () => $t('coach.cat.estate.intro'),
      note: $t('coach.cat.estate.note'),
      q: $t('coach.cat.estate.q'), chips: catChips('estate', ['all', 'some', 'unsure']),
      answer(t, v) {
        Store.set(st => { st.cats.estate.answer = v; });
        App.points(5, $t('coach.cat.estate.points'), 'cat-estate');
        const txt = v === 'all' ? $t('coach.cat.estate.all') : $t('coach.cat.estate.other');
        post(t.id, { text: txt, stage: 2, chips: [{ label: $t('coach.cat.estate.remind'), act: 'remind', arg: { title: $t('coach.cat.estate.task'), due: U.daysFrom(DATA.NOW, 7) } }, { label: $t('coach.cat.okForNow'), act: 'keep' }] });
      },
    },
    invest: {
      read: s => $t('coach.cat.invest.read', { tfsa: M(s.profile.accounts.ef), resp: M(s.profile.accounts.edu), rrsp: M(s.profile.accounts.retire) }),
      intro: () => $t('coach.cat.invest.intro'),
      note: $t('coach.cat.invest.note'),
      q: $t('coach.cat.invest.q'), chips: catChips('invest', ['hold', 'calm', 'sell']),
      answer(t, v) {
        Store.set(st => { st.cats.invest.answer = v; });
        App.points(5, $t('coach.cat.invest.points'), 'cat-invest');
        post(t.id, [
          { text: $t(`coach.cat.invest.lead.${v}`), card: { type: 'strategy' }, stage: 2 },
          { text: $t('coach.cat.invest.after'), chips: [{ label: $t('coach.cat.invest.stressChip', { n: STRESS_DEFAULT }), act: 'stress', arg: STRESS_DEFAULT }, back()] },
        ]);
      },
      // STRESS-01: what a drop in the invested balances does to the goals; a scenario, not a forecast
      stress(t, rate) {
        post(t.id, { trace: [{ k: 'calc', label: TR.calc, detail: $t('coach.cat.invest.stressDetail', { n: clampRate(rate) }) }],
          text: $t('coach.cat.invest.stressText'), card: { type: 'stress', rate: clampRate(rate) }, chips: [back()], stage: 2 });
      },
    },
  };
  const CT = {
    start(t) {
      const key = t.kind.slice(4), cfg = CAT[key], s = S();
      post(t.id, [
        { trace: [{ k: 'read', label: TR.read, detail: cfg.read(s) }], text: cfg.intro(s), card: { type: 'category', key, note: cfg.note }, stage: 0 },
        { text: cfg.q, chips: cfg.chips.map(([label, v]) => ({ label, act: 'ans', arg: v })), stage: 1 },
      ]);
    },
    act(t, a, arg) {
      const cfg = CAT[t.kind.slice(4)];
      if (a === 'ans') return cfg.answer(t, arg);
      if (a === 'impact' && cfg.impact) return cfg.impact(t, arg);
      if (a === 'stress' && cfg.stress) return cfg.stress(t, arg);
    },
    input(t, m, op, arg, value) {
      if (op === 'stress-rate') Store.set(() => { m.card.rate = clampRate(value); });
    },
    resume(t) {
      const key = t.kind.slice(4), cfg = CAT[key];
      post(t.id, { text: $t('coach.cat.resume'), card: { type: 'category', key, note: cfg.note }, chips: cfg.chips.map(([label, v]) => ({ label, act: 'ans', arg: v })) });
    },
  };

  const FLOWS = { overview: OV, purchase: PU, emergency: EF, review: RV, tax: TX, category: CT };
  const flowOf = t => FLOWS[t.kind.startsWith('cat-') ? 'category' : t.kind];

  /* =================== Rendering: topic tabs, header, messages, suggestions =================== */
  const STATUS = $t('coach.status');
  const FACE = $t('coach.face');
  function titleOf(t) {
    if (t.kind !== 'purchase') return t.title;
    const names = Engine.active(S()).map(p => p.name);
    return names.length ? names.slice(0, 3).join(' · ') : DATA.KINDS.purchase.title;
  }
  function ctxLine(t, s) {
    if (inspectFinancialData(s).status !== 'ready') return $t('dataQuality.title');
    if (t.kind === 'overview') return $t('coach.ctx.overview');
    if (t.kind === 'purchase') return $t('coach.ctx.purchase', { rest: M(Math.max(0, Engine.allocation(s).remainder)), usable: M(Math.max(0, Engine.potStart(s.profile))) });
    if (t.kind === 'emergency') { const e = Engine.ef(s.profile); return $t('coach.ctx.emergency', { target: M(e.target), gap: M(e.gap) }); }
    if (t.kind === 'review') return $t('coach.ctx.review');
    if (t.kind === 'tax') { const r = s.tax.docs.filter(d => d.status === 'verified' || d.status === 'na').length; return $t('coach.ctx.tax', { ready: r, n: s.tax.docs.length }); }
    const cat = DATA.CATEGORIES.find(c => c.thread === t.kind);
    return $t('card.cat.known', { k: cat.need.filter(([, f]) => f(s)).length, n: cat.need.length });
  }
  function tabsHTML(s) {
    return s.threadOrder.filter(id => !ViewPrefs.closedTopics.includes(id)).map(id => {
      const t = s.threads[id];
      return `<div class="topic-tab${id === s.active ? ' on' : ''}" data-k="${id}"><button type="button" role="tab" aria-selected="${id === s.active}" class="ttab${id === s.active ? ' on' : ''}" data-action="thread" data-id="${id}" title="${STATUS[t.status]}">
        <span class="ttab-i">${t.icon}</span><span class="ttab-t">${U.esc(titleOf(t))}</span><i class="dot dot-${t.status}"></i>${t.unread ? `<b class="unread">${t.unread}</b>` : ''}</button>${id !== 'overview' ? `<button type="button" class="topic-close" data-action="close-thread" data-id="${id}" aria-label="${U.esc($t('coach.closeTopic', { title: titleOf(t) }))}">×</button>` : ''}</div>`;
    }).join('') + `<button type="button" class="ttab ttab-new" data-action="new-thread" title="${U.esc($t('coach.newTopic'))}">＋</button>`;
  }
  function headHTML(t, s) {
    const ph = DATA.PHASE_OF[t.stage] ?? 0;
    // The compact header shows only the current step's name; each step still names itself on hover and to screen
    // readers, and a long title that gets cut off shows in full on hover.
    const stepper = t.kind === 'overview' ? '' : `<ol class="stepper" aria-label="${U.esc($t('coach.stepsAria'))}">${DATA.PHASES.map((n, i) => `<li class="${i < ph ? 'done' : i === ph ? 'cur' : ''}" data-tip="${U.esc(n)}"${i === ph ? ' aria-current="step"' : ''}><i></i><span>${n}</span></li>`).join('')}</ol>`;
    const title = U.esc(titleOf(t));
    return `<div class="th-row"><span class="th-i">${t.icon}</span><b class="th-t" title="${title}">${title}</b><span class="badge badge-${t.status}">${STATUS[t.status]}</span><span class="th-ctx">${U.esc(ctxLine(t, s))}</span></div>${stepper}`;
  }
  // Activity log: one plain line on what was actually done (read, calculated); every item comes from a calculation that really ran
  function traceHTML(tr) {
    const sep = $t('fmt.detail');
    return `<div class="trace"><span class="tr-h">🗒 ${$t('coach.did')}</span>${tr.map(x => `<span class="tr tr-${x.k}"><b>${U.esc(x.label)}</b>${x.detail ? `${sep}${U.esc(x.detail)}` : ''}</span>`).join(`<span class="tr-sep" aria-hidden="true">${$t('fmt.semi')}</span>`)}</div>`;
  }
  function chipsHTML(t, m, live) {
    return `<div class="chips">${m.chips.map((c, i) => {
      if (['import', 'import_pick', 'import_sample'].includes(c.act)) return '';
      const chosen = m.chipsDone === i, dead = !live || m.chipsDone != null;
      return `<button type="button" class="chip${chosen ? ' chosen' : ''}" data-action="chip" data-t="${t.id}" data-m="${m.id}" data-i="${i}"${dead ? ' disabled' : ''}>${U.esc(c.label)}</button>`;
    }).join('')}</div>`;
  }
  function msgHTML(t, m, live, anim) {
    const cls = anim ? ' msg-new' : '';
    if (m.role === 'user') return `<div class="msg msg-user${cls}" data-k="${m.id}"><div class="bubble">${m.attachments?.length ? `<div class="message-attachments">${m.attachments.map(file => `<span>▧ ${U.esc(file.name)}</span>`).join('')}</div>` : ''}${U.esc(m.text)}</div></div>`;
    if (m.role === 'note') return `<div class="msg msg-note${cls}" data-k="${m.id}">${U.md(m.text)}</div>`;
    // Text written by the model is tagged "AI"
    const ai = m.ai ? `<span class="ai-tag" data-tip="${U.esc($t(m.replay ? 'agent.tagReplayTip' : 'agent.tagTip'))}" tabindex="0">${$t(m.replay ? 'agent.tagReplay' : 'agent.tag')}</span>` : '';
    return `<div class="msg msg-coach${cls}" data-k="${m.id}"><div class="coach-face" aria-hidden="true">${FACE}</div><div class="msg-body">
      ${m.trace && m.trace.length ? traceHTML(m.trace) : ''}
      ${m.text ? `<div class="bubble">${ai}${U.md(m.text)}</div>` : ''}
      ${m.card ? Cards.render(m.card, t, m) : ''}
      ${m.chips && m.chips.length ? chipsHTML(t, m, live) : ''}
    </div></div>`;
  }
  // Only newly arrived messages animate in; existing ones show at once when switching topics
  const staticIds = new Set(), animIds = new Set();
  function render(s) {
    const t = s.threads[s.active];
    U.morph(document.getElementById('threadTabs'), tabsHTML(s));
    U.morph(document.getElementById('threadHead'), headHTML(t, s));
    const box = document.getElementById('messages');
    let lastChip = -1;
    t.messages.forEach((m, i) => { if (m.role === 'coach' && m.chips && m.chips.length) lastChip = i; });
    const sig = `${t.id}:${t.messages.length}:${t.typing ? 1 : 0}`;
    const prev = box.dataset.sig || '';
    const switched = !prev.startsWith(t.id + ':');
    const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 140;
    t.messages.forEach(m => {
      if (switched) { animIds.delete(m.id); staticIds.add(m.id); }
      else if (!staticIds.has(m.id)) animIds.add(m.id);
    });
    U.morph(box, t.messages.map((m, i) => msgHTML(t, m, i === lastChip, animIds.has(m.id))).join('') +
      (t.typing ? `<div class="msg msg-coach msg-new typing" data-k="typing"><div class="coach-face">${FACE}</div><div class="bubble"><i></i><i></i><i></i></div></div>` : ''));
    box.dataset.sig = sig;
    if (switched) {
      box.scrollTop = box.scrollHeight;
    } else if (sig !== prev) {
      // On a new message, scroll to the bottom without pushing the user's question out of view (stop at the question for long cards)
      const grewMsg = Number(prev.split(':')[1]) !== t.messages.length;
      const lastIsUser = t.messages.length && t.messages[t.messages.length - 1].role === 'user';
      if (nearBottom || (grewMsg && lastIsUser)) {
        const users = box.querySelectorAll('.msg-user');
        const anchor = users.length ? users[users.length - 1] : null;
        const max = box.scrollHeight - box.clientHeight;
        const top = anchor ? Math.min(max, anchor.offsetTop - 12) : max;
        if (top > box.scrollTop) box.scrollTo({ top, behavior: 'smooth' });
      }
    }
    U.morph(document.getElementById('suggest'), suggestions(s).map(x => `<button type="button" class="sug" data-action="suggest" data-id="${U.esc(x.id)}">${U.esc(x.label)}</button>`).join(''));
  }

  function init() {
    resnap();
    const ov = T('overview');
    // #86: a blank start still in its opening questions is asking for the missing amounts; no data prompt in between
    if (!S().onboarded && S().sample === 'blank' && ov.messages.length) return;
    if (needsInfo(ov.id)) return;
    if (!ov.messages.length) OV.start(ov);
  }

  return { payday, transactions, cgeb, init, render, open, switchTo, closeTopic, text, suggest, chip, act, cardOp, cardInput, recheck, recheckSoon, resnap, discussTask, showReminders, post };
})();
