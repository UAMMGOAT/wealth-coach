import { assetPanel } from './asset-ui';
/* Monetra — right panel: current plan and tasks */
'use strict';

import { ViewPrefs, PANEL_IDS } from './ui-preferences';
import { $t } from './i18n';
import { U } from './util';
import { DATA } from './data';
import { Engine } from './engine';
import { Charts } from './charts';
import { Cards } from './cards';
import { UI } from './app';
import { CalcUI } from './calc-ui';
import { refMaker } from './calc-ref';
import { inspectCashflow, inspectProfile, inspectFinancialData } from './data-contract';
import { chosenSegments, splitModules } from './segments';
import { CGEB, cgebEstimate } from './benefits';
import { activeRules } from './memory';
import { coachOf } from './coach-profile';
import { startOf } from './samples';
import { draftChanges, draftLabel as wishLabel, draftValue, impactOf, withAll } from './wishes';

export const Panel = (() => {
  const M = n => U.money(n);
  const LVT = $t('panel.lv');
  const LV = { ok: ['✓', 'st-good', LVT.ok], info: ['i', 'st-info', LVT.info], warn: ['!', 'st-warn', LVT.warn], risk: ['✕', 'st-risk', LVT.risk] };

  // live: the numbers come from the saved state, so they can open their explanation (NUM-01).
  // While a profile edit is previewed they come from a copy, and stay plain text.
  function profile(s, live = false) {
    const p = s.profile, ready = inspectProfile(p).status === 'ready';
    // #86: income, spending and surplus show once they're known, even while a balance is still blank
    const cf = inspectCashflow(p).status === 'ready' ? Engine.cashflow(p) : { income: null, spend: null, free: null, fixed: null, daily: null, debt: null };
    const a = p.accounts, N = p.accountNames, PR = $t('panel.profile');
    const mk = live && ready ? refMaker(s) : () => null;
    const amt = (v, key) => CalcUI.money(v, mk(key));
    const acct = k => (live ? CalcUI.fact(s, `profile.accounts.${k}`, a[k]) : M(a[k]));
    return `<section class="sec" data-k="sec-profile">
      <div class="sec-h"><h3>${PR.title}</h3><div class="sec-acts"><button type="button" class="link" data-action="payday">${$t('payday.open')}</button><button type="button" class="link" data-action="cgeb">${$t('cgeb.open')}</button><button type="button" class="link" data-action="profile-edit">${UI.profileEdit ? PR.done : PR.edit}</button></div></div>
      <div class="tiles">
        <div class="tile"><span>${PR.income}</span><b>${amt(cf.income, 'cf.income')}</b></div>
        <div class="tile"><span>${PR.spend}</span><b>${amt(cf.spend, 'cf.spend')}</b></div>
        <div class="tile tile-hero"><span>${PR.free}</span><b>${amt(cf.free, 'cf.free')}</b></div>
      </div>
      <div class="breakdown">${$t('panel.profile.breakdown', { fixed: amt(cf.fixed, 'cf.fixed'), daily: amt(cf.daily, 'cf.daily'), debt: amt(cf.debt, 'cf.debt'), ccb: p.kidAge != null })}</div>
      <div class="accts">${Object.keys(a).map(k => `<span><em>${N[k]}</em><b>${acct(k)}</b></span>`).join('')}
      ${p.debts.filter(d => d.months > 0 || d.months == null).map(d => {
        // #134: the principal still owed when it's recorded; otherwise the payments left, as before
        const owed = d.outstanding != null ? d.outstanding : d.monthly == null || d.months == null ? null : d.monthly * d.months;
        return `<span><em>${$t('card.profile.debt', { name: d.name, n: d.months ?? '—' })}</em><b>${owed == null ? '—' : `−${M(owed)}`}</b></span>`;
      }).join('')}</div>
      <p class="muted small start-line">${$t('panel.start.label', { name: $t(`panel.start.name.${startOf(s)}`) })} · <button type="button" class="link small" data-action="start">${$t('panel.start.change')}</button></p>
      <button type="button" class="link" data-action="memory-manage">${$t('card.memory.manage')}</button>
      ${UI.profileEdit || !ready ? editor(p, s) : ''}
    </section>`;
  }
  function editor(p, s) {
    const ED = $t('panel.editor');
    const row = (path, name, v, step = 50) => `<label class="ed-row${path in UI.draft ? ' ed-changed' : ''}"><span>${U.esc(name)}</span><input type="number" min="0" step="${step}" value="${v ?? ''}" data-change="profile" data-path="${path}"></label>`;
    const group = (title, arr, key) => `<div class="ed-g"><h5>${title}</h5>${arr.map((x, i) => row(`${key}.${i}.amount`, x.name, x.amount)).join('')}</div>`;
    return `<div class="editor">
      <p class="fine">${ED.note}</p>
      ${about(s)}
      ${group(ED.income, p.income, 'income')}
      ${group(ED.fixed, p.fixed, 'fixed')}
      ${group(ED.daily, p.daily, 'daily')}
      <div class="ed-g"><h5>${ED.debts}</h5>${p.debts.map((d, i) => row(`debts.${i}.monthly`, $t('panel.editor.monthly', { name: d.name }), d.monthly) + row(`debts.${i}.months`, $t('panel.editor.left', { name: d.name }), d.months, 1)).join('')}</div>
      <div class="ed-g"><h5>${ED.accounts}</h5>${Object.keys(p.accounts).map(k => row(`accounts.${k}`, p.accountNames[k], p.accounts[k], 100)).join('')}${row('bufferMin', ED.buffer, p.bufferMin, 100)}</div>
      <div class="ed-g"><button type="button" class="btn btn-sm btn-ghost" data-action="assets-open">${$t('assets.manage')}</button></div>
    </div>`;
  }

  /* #87: who's in the household, the user's age, and how steady the income is. Previewed like every other change. */
  function about(s) {
    const A = $t('panel.editor.about'), changed = path => (path in UI.draft ? ' ed-changed' : '');
    const val = path => (path in UI.draft ? UI.draft[path] : draftValue(s, path));
    const num = (path, label, attrs) => `<label class="ed-row${changed(path)}"><span>${label}</span><input type="number" step="1" ${attrs} value="${val(path) ?? ''}" data-change="about" data-path="${path}"></label>`;
    const pick = (path, label, opts) => `<label class="ed-row${changed(path)}"><span>${label}</span><select data-change="about" data-path="${path}">${Object.entries(opts).map(([k, o]) => `<option value="${k}"${val(path) === k ? ' selected' : ''}>${U.esc(o.label)}</option>`).join('')}</select></label>`;
    return `<div class="ed-g"><h5>${A.title}</h5>
      ${num('user.age', A.age, 'min="16" max="100"')}
      <label class="ed-row${changed('household')}"><span>${A.household}</span><input type="text" maxlength="80" value="${U.esc(val('household') ?? '')}" data-change="about" data-path="household"></label>
      ${num('kidAge', A.kidAge, `min="0" max="17" placeholder="${U.esc(A.noKid)}"`)}
      ${pick('ef.family', A.family, DATA.FAMILY)}
      ${pick('ef.stability', A.stability, DATA.STABILITY)}
      <p class="fine">${A.note}</p></div>`;
  }

  /* #98: the confirmed plan can change the split for its first months (option D saves less into the emergency
   * fund and sends the difference to purchases). Returns this month's amounts by item key, or null when the plan
   * doesn't change this month. The base settings stay what the sliders edit. */
  function planNow(s, a) {
    const cut = s.plan?.efCut;
    if (!cut || a.over) return null;
    const m = Math.max(0, U.monthDiff(DATA.START, U.ym(DATA.NOW)));
    if (m >= cut.months) return null;
    const less = Math.min(cut.amount, s.profile.alloc.ef);
    if (!less) return null;
    return { ef: a.items.find(x => x.key === 'ef').amount - less, fund: a.items.find(x => x.key === 'fund').amount + less, months: cut.months - m };
  }

  function alloc(s, live = false) {
    const a = Engine.allocation(s), p = s.profile, AL = $t('panel.alloc');
    const now = planNow(s, a);
    const cur = it => (now && it.key in now ? now[it.key] : it.amount);
    // the monthly savings are the user's choices; what's left is worked out (shown as $0 when over-allocated).
    // Under a plan that changes this month, the big number is what happens this month and the base is under it.
    const value = it => {
      if (now && it.key in now) {
        const big = !live ? M(now[it.key]) : it.key === 'fund' ? CalcUI.money(now.fund, refMaker(s)(`sc.${s.plan.scenario}.fundFirst`)) : M(now.ef);
        // the base setting keeps its explanation
        const base = !live ? M(it.amount) : it.key === 'fund' ? CalcUI.money(it.amount, a.refs.remainder) : CalcUI.fact(s, `profile.alloc.${it.key}`, it.amount);
        return `${big}<em class="lg-base">${$t('panel.alloc.base', { amt: base })}</em>`;
      }
      return !live ? M(it.amount)
        : it.key === 'fund' ? CalcUI.money(it.amount, a.remainder >= 0 ? a.refs.remainder : null)
        : CalcUI.fact(s, `profile.alloc.${it.key}`, it.amount);
    };
    const rows = a.items.map(it => {
      const max = it.amount + Math.max(0, a.remainder);
      const slider = it.key === 'fund' ? `<span class="lg-note">${AL.rest}</span>`
        : `<input type="range" min="0" max="${max}" step="10" value="${it.amount}" data-input="alloc" data-key="${it.key}" aria-label="${U.esc($t(now && it.key in now ? 'panel.alloc.ariaBase' : 'panel.alloc.aria', { label: it.label }))}">`;
      return `<div class="lg-row${now && it.key in now ? ' lg-changed' : ''}"><i class="sw-key${it.color ? '' : ' sw-rest'}" style="${it.color ? `background:${it.color}` : ''}"></i><span class="lg-l">${it.label}</span><b class="lg-v">${value(it)}</b>${slider}</div>`;
    }).join('');
    return `<section class="sec" data-k="sec-alloc">
      <div class="sec-h"><h3>${AL.title}</h3><span class="muted small">${$t('panel.alloc.total', { amt: live ? CalcUI.money(a.free, a.refs.free) : M(a.free) })}</span></div>
      ${now ? `<p class="fine lg-now">${$t('panel.alloc.now', { id: s.plan.scenario, month: U.monthLabel(DATA.START), n: now.months })}</p>` : ''}
      ${Charts.stack(a.items.map(it => ({ ...it, amount: cur(it) })), { total: Math.max(a.free, a.committed), aria: AL.stackAria })}
      <div class="legend">${rows}</div>
      ${a.over ? `<div class="alert alert-risk"><span class="st st-risk">✕</span>${$t('panel.alloc.over', { amt: M(-a.remainder) })}</div>` : ''}
      ${s.plan && s.plan.efCut ? `<p class="fine">${$t('panel.alloc.cut', { id: s.plan.scenario, cut: Engine.cutText(s.plan.efCut, p) })}</p>` : ''}
    </section>`;
  }

  function checks(s) {
    return `<section class="sec" data-k="sec-checks">
      <div class="sec-h"><h3>${$t('panel.checks.title')}</h3><span class="muted small">${$t('panel.checks.sub')}</span></div>
      <ul class="checks">${Engine.checks(s).map(c => {
        const [ic, cls, lab] = LV[c.lv];
        return `<li${c.kind ? ` class="clickable" data-action="open" data-kind="${c.kind}" tabindex="0" role="button"` : ''}><span class="st ${cls}" title="${lab}">${ic}</span><span>${U.esc(c.text)}</span></li>`;
      }).join('')}</ul>
    </section>`;
  }

  // #96: when the confirmed plan is out of date, where the latest numbers put each planned purchase that moved
  // (null: no longer fits). Empty when the plan still holds or the data is incomplete.
  function staleMonths(s) {
    if (!s.plan?.stale) return {};
    try {
      return Object.fromEntries(Engine.replan(s).items.filter(x => x.month !== s.purchases.find(p => p.id === x.id)?.plannedMonth).map(x => [x.id, x.month]));
    } catch { return {}; }
  }

  function goals(s) {
    const GO = $t('panel.goals');
    const g = Engine.goals(s).map(x => `<button type="button" class="goal" data-action="open" data-kind="${x.open}" data-k="g-${x.id}">
      <span class="goal-i">${x.icon}</span>
      <span class="goal-m"><b>${x.name}</b><em>${U.esc(x.sub)}</em>${x.target ? Charts.meter(x.saved / x.target, x.color, $t('panel.goals.meter', { name: x.name })) : ''}</span>
      <span class="goal-v">${M(x.saved)}${x.target ? `<em>/ ${M(x.target)}</em>` : ''}</span>
    </button>`).join('');
    const moved = staleMonths(s);
    const ps = s.purchases.filter(p => p.status !== 'dropped').map(p => {
      // #96: the plan is out of date: keep the confirmed month (nothing is rescheduled until the user re-confirms)
      // and show next to it where the latest numbers put it
      const now = !p.bought && p.status === 'planned' && p.id in moved ? moved[p.id] : undefined;
      const review = now === undefined ? '' : `<span class="goal-review">${now ? $t('panel.goals.review', { month: U.monthLabel(now) }) : GO.reviewCant}</span>`;
      return `<button type="button" class="goal goal-p${review ? ' goal-stale' : ''}" data-action="open" data-kind="purchase" data-focus="${p.id}" data-k="p-${p.id}">
      <span class="goal-i">${p.icon}</span>
      <span class="goal-m"><b>${U.esc(p.name)}</b><em>${p.bought ? GO.bought : p.status === 'planned' ? $t('panel.goals.planned', { month: U.monthLabel(p.plannedMonth) }) : $t('panel.goals.intent', { month: U.monthLabel(p.wantBy) })}${p.monthly ? $t('panel.goals.then', { amt: M(p.monthly) }) : ''}</em>${review}</span>
      <span class="goal-v">${M(p.plannedPrice ?? p.price)}</span>
    </button>`;
    }).join('');
    const W = $t('wish');
    return `<section class="sec" data-k="sec-goals">
      <div class="sec-h"><h3>${GO.title}</h3><div class="sec-acts"><button type="button" class="link" data-action="wish-edit" aria-expanded="${UI.wishEdit ? 'true' : 'false'}">${UI.wishEdit ? W.done : W.edit}</button></div></div>
      ${UI.wishEdit ? wishEditor(s) : ''}
      <div class="goals">${g}</div>
      <h4 class="sub-h">${GO.wishes} <span class="muted small">${$t('panel.goals.shared', { id: s.plan ? s.plan.scenario : '' })}</span></h4>
      <div class="goals">${ps || `<p class="empty">${GO.none}</p>`}</div>
    </section>`;
  }

  /* #84: edit wishes and goals here; like the profile, changes go to the draft and are previewed until confirmed */
  function wishEditor(s) {
    const W = $t('wish');
    const field = (path, label, v, attrs) => `<label class="ed-row${path in UI.draft ? ' ed-changed' : ''}"><span>${U.esc(label)}</span><input ${attrs} value="${v ?? ''}" data-change="wish" data-path="${path}"></label>`;
    const rows = s.purchases.filter(p => p.status !== 'dropped').map(p => (p.bought
      ? `<p class="fine">${U.esc($t('wish.bought', { name: p.name }))}</p>`
      : field(`purchase.${p.id}.price`, $t('wish.priceOf', { name: p.name }), p.price, 'type="number" min="1" step="50"')
        + field(`purchase.${p.id}.wantBy`, $t('wish.monthOf', { name: p.name }), p.wantBy, `type="month" min="${DATA.START}"`))).join('');
    return `<div class="editor wish-editor">
      <p class="fine">${W.editNote}</p>
      <div class="ed-g">${rows}</div>
      <div class="ed-g">${field('cats.edu.target', W.eduTarget, s.cats.edu?.target, 'type="number" min="0" step="1000"')}${field('cats.retire.age', W.retireAge, s.cats.retire?.age, `type="number" min="${Math.max(40, s.user.age + 1)}" max="80" step="1"`)}</div>
    </div>`;
  }

  function tasks(s) {
    const todo = s.tasks.filter(k => k.status === 'todo').sort((a, b) => a.due.localeCompare(b.due));
    const done = s.tasks.filter(k => k.status === 'done');
    const now = Date.now(), TK = $t('panel.tasks'), stale = !!s.plan?.stale;
    const row = k => {
      const h = k.history || [];
      const sn = h.filter(x => x.a === 'snooze').length, dn = h.filter(x => x.a === 'done').length;
      const overdue = k.status === 'todo' && new Date(k.due).getTime() < now;
      const meta = [`${k.kind === 'reminder' ? '⏰' : '🗓'} ${U.fmtDT(k.due)}`, Cards.REPEAT[k.repeat], sn ? $t('panel.tasks.snoozed', { n: sn }) : '', dn && k.repeat !== 'none' ? $t('panel.tasks.doneN', { n: dn }) : ''].filter(Boolean).join(' · ');
      // #96: tasks of a plan that no longer holds are marked; they are replaced only when a new plan is confirmed
      const review = stale && k.status === 'todo' && k.group === 'purchase-plan';
      return `<li class="task${k.status === 'done' ? ' done' : ''}${overdue ? ' overdue' : ''}${review ? ' task-stale' : ''}" data-k="${k.id}">
        <input type="checkbox"${k.status === 'done' ? ' checked' : ''} data-action="task-done" data-id="${k.id}" aria-label="${U.esc($t('panel.tasks.doneAria', { title: k.title }))}">
        <div class="task-m"><b>${U.esc(k.title)}</b>${k.reconciliation?.due === k.due ? `<span class="tag">${$t('transactions.' + k.reconciliation.status)}${k.reconciliation.reviewDate ? ` · ${k.reconciliation.reviewDate}` : ''}</span>` : ''}${k.level === 'user_only' ? ` <span class="tag tag-you">${$t('gov.task')}</span>` : ''}<em>${meta}</em>${review ? `<span class="goal-review">${TK.review}</span>` : ''}</div>
        ${k.status === 'todo' ? `<button type="button" class="icon-btn" data-action="task-snooze" data-id="${k.id}" data-tip="${TK.snooze}" aria-label="${TK.snooze}">⏭</button><button type="button" class="icon-btn" data-action="task-chat" data-id="${k.id}" data-tip="${TK.chat}" aria-label="${TK.chat}">💬</button>` : ''}
      </li>`;
    };
    return `<section class="sec" data-k="sec-tasks">
      <div class="sec-h"><h3>${TK.title}</h3><div class="sec-acts"><button type="button" class="link" data-action="transactions">${$t('transactions.open')}</button><button type="button" class="link" data-action="add-reminder">${TK.add}</button><button type="button" class="link" data-action="export-ics"${todo.length ? '' : ' disabled'}>${TK.export}</button></div></div>
      ${todo.length ? `<ul class="tasks">${todo.map(row).join('')}</ul>` : `<p class="empty">${TK.empty}</p>`}
      ${done.length ? `<button type="button" class="link small" data-action="toggle-done">${$t('panel.tasks.toggle', { show: UI.showDone, n: done.length })}</button>${UI.showDone ? `<ul class="tasks">${done.map(row).join('')}</ul>` : ''}` : ''}
      <p class="fine">${TK.fine}</p>
    </section>`;
  }

  // The guide (SEG-01) picks which areas show by default; the rest are one click away, never hidden for good
  function six(s) {
    const { shown, more } = splitModules(s, DATA.CATEGORIES, c => c.key), list = UI.allAreas ? [...shown, ...more] : shown;
    const ids = chosenSegments(s), SG = $t('coach.seg.name');
    const guide = ids.length ? ids.map(id => SG[id]).join(' + ') : $t('panel.guide.none');
    return `<section class="sec" data-k="sec-six">
      <div class="sec-h"><h3>${$t('card.six.title')}</h3><span class="muted small">${$t('card.six.sub')}</span></div>
      <p class="muted small guide-line">${$t('panel.guide.label', { guide: U.esc(guide) })} · <button type="button" class="link small" data-action="guide">${$t('panel.guide.change')}</button></p>
      <div class="six six-sm">${list.map(cat => {
        const k = cat.need.filter(([, f]) => f(s)).length;
        return `<button type="button" class="six-i" data-action="open" data-kind="${cat.thread}"><span class="six-ic">${cat.icon}</span><b>${cat.name}</b><em>${k}/${cat.need.length}</em>${Charts.meter(k / cat.need.length, 'var(--coach)', $t('card.six.meter', { name: cat.name }))}</button>`;
      }).join('')}</div>
      ${more.length ? `<button type="button" class="link small" data-action="areas-more">${UI.allAreas ? $t('card.six.less') : $t('card.six.more', { n: more.length })}</button>` : ''}
    </section>`;
  }

  // MEM-01 / COACH-01: "My coach": how the user likes trade-offs and explanations, and the rules they confirmed
  function rules(s) {
    const list = activeRules(s), RL = $t('panel.rules'), c = coachOf(s), PC = $t('coach.prefs');
    return `<section class="sec" data-k="sec-rules">
      <div class="sec-h"><h3>${RL.title}</h3><button type="button" class="link" data-action="prefs">${RL.edit}</button></div>
      <p class="small">${RL.tradeoff} <b>${PC.tradeoff[c.tradeoff ?? 'none']}</b> · ${RL.depth} <b>${PC.depth[c.depth]}</b></p>
      ${list.length ? `<ul class="rules">${list.map(m => `<li><b>${$t(`memory.rule.${m.key}`)}</b><em>${RL.from({ topic: U.esc(DATA.KINDS[m.source.thread]?.title ?? m.source.thread), date: U.fmtDate(m.confirmedAt) })}</em></li>`).join('')}</ul>` : `<p class="empty small">${RL.none}</p>`}
    </section>`;
  }

  // #98: both texts are rendered; the page shows the one for the coach that is actually on (body[data-coach])
  const foot = () => `<p class="boundary foot-rules">${$t('panel.foot')}</p><p class="boundary foot-ai">${$t('panel.footAi')}</p>`;

  /* ---------- Unconfirmed edits: preview the effect, write to the profile after confirming ---------- */
  function draftLabel(s, path) {
    // #87: "About you" values are words or plain numbers
    const A = $t('panel.editor.about');
    if (path === 'user.age') return [A.age, false, false];
    if (path === 'household') return [A.household, false, false];
    if (path === 'kidAge') return [A.kidAge, false, false, v => (v == null ? A.noKid : String(v))];
    if (path === 'ef.family') return [A.family, false, false, v => DATA.FAMILY[v]?.label ?? v];
    if (path === 'ef.stability') return [A.stability, false, false, v => DATA.STABILITY[v]?.label ?? v];
    const [wl, kind] = wishLabel(s, path);
    if (wl) return [wl, kind === 'money', kind === 'month'];
    const p = s.profile;
    const [g, i, f] = path.split('.');
    if (g === 'accounts') return [p.accountNames[i], true];
    if (g === 'alloc') return [$t('panel.alloc.aria', { label: $t(`engine.names.${i}`) }), true];
    if (g === 'bufferMin') return [$t('panel.editor.buffer'), true];
    const item = p[g][Number(i)];
    if (g === 'debts') return f === 'months' ? [$t('panel.editor.left', { name: item.name }), false] : [$t('panel.editor.monthly', { name: item.name }), true];
    return [item.name, true];
  }
  /* #145: one save bar in the plan column's footer (#planFoot, below the scrolling panel, so it never covers a field),
   * for the profile, goals and monthly split alike. It is there from the moment an editor opens, so changing several
   * values pops nothing up: each change only updates the count, and "Save changes" writes them all at once. The
   * before/after table and the impact wait behind "Review", which opens above the buttons so they stay put. */
  function saveBar(s) {
    const changes = draftChanges(UI.draft);
    return changes.length || UI.profileEdit || UI.wishEdit ? bar(s, changes) : '';
  }
  function bar(s, changes) {
    const DR = $t('panel.draft'), n = changes.length;
    let review = '';
    if (n) {
      const ready = inspectFinancialData(s).status === 'ready' && inspectFinancialData(withAll(s, changes)).status === 'ready';
      const impact = ready ? impactOf(s, changes) : [$t('dataQuality.incomplete')];
      const rows = Object.entries(UI.draft).map(([path, to]) => {
        const [label, money, month, fmt] = draftLabel(s, path), show = v => (fmt ? U.esc(fmt(v)) : v == null || v === '' ? '—' : money ? M(v) : month ? U.monthLabel(v) : U.esc(v));
        return `<tr><td>${U.esc(label)}</td><td class="num">${show(draftValue(s, path))}</td><td class="arrow">→</td><td class="num"><b>${show(to)}</b></td></tr>`;
      }).join('');
      // keyed, so a redraw keeps it open: U.morph leaves whether a <details> is open to the user
      review = `<details class="save-bar-review" data-k="save-bar-review"><summary>${DR.review}</summary><div class="save-bar-body">
        <table class="tbl tbl-compact"><tbody>${rows}</tbody></table>
        <div class="impact"><div class="impact-h">${DR.impact}</div>${impact.length ? `<ul>${impact.map(l => `<li>${U.md(l)}</li>`).join('')}</ul>` : `<p>${DR.none}</p>`}</div>
        <p class="fine">${DR.wont}</p>
      </div></details>`;
    }
    return `<section class="save-bar" data-k="save-bar" aria-label="${DR.label}">
      ${review}
      <div class="save-bar-row"><p class="save-bar-msg" role="status">${n ? `<b>${DR.count({ n })}</b>` : DR.hint}</p>${n ? `<button type="button" class="link" data-action="draft-cancel">${DR.cancel}</button>` : ''}<button type="button" class="btn btn-sm btn-primary" data-action="draft-ok"${n ? '' : ' disabled'}>${DR.ok}</button></div>
    </section>`;
  }

  /* ---------- SEG-02: the starting-out guide's home cards: money you only get if you file, and a first emergency fund ---------- */
  function forYou(s) {
    if (!s.onboarded || !chosenSegments(s).includes('starter')) return '';
    const FY = $t('panel.forYou'), B = FY.benefit, est = cgebEstimate(s), ly = s.tax.lastYear;
    const amount = est.status === 'estimate' ? B.est({ annual: M(est.annual), quarter: U.money(est.quarterly, { cents: true }) }) : est.status === 'under-age' ? B.underAge : B.unknown;
    const filed = ly?.filed === true;
    const reminded = s.tasks.some(k => k.group === 'tax-file' && k.status === 'todo');
    const benefit = `<div class="fy-card">
        <h4>💵 ${B.title}</h4>
        <p><b>${B.name}</b>. ${U.md(amount)}</p>
        <p>${U.md(filed ? B.filed({ dates: CGEB.paid.map(d => U.fmtDate(d)).join(', ') }) : B.notFiled)}${ly?.filed == null ? ` ${B.unsure}` : ''}</p>
        ${filed ? '' : `<p>${B.how} ${B.next}</p>`}
        <p class="fine">${est.status === 'estimate' ? `${B.source({ date: U.fmtDate(CGEB.checkedOn) })} ` : ''}<a href="${CGEB.source}" target="_blank" rel="noopener">${B.link}</a></p>
        ${filed ? '' : `<button type="button" class="btn btn-sm" data-action="benefit-remind"${reminded ? ' disabled' : ''}>${reminded ? B.reminded : B.remind}</button>`}
      </div>`;
    const e = Engine.currentEf(s), F = FY.ef;
    const ef = `<div class="fy-card">
        <h4>🛟 ${F.title}</h4>
        <p>${U.md(F.body({ target: M(e.target), months: e.months, amt: M(e.necessary), saved: M(e.current), gap: M(e.gap) }))}</p>
        ${Charts.meter(e.pct, 'var(--s1)', F.title)}
        <p>${F.pace({ monthly: M(e.monthly), done: Engine.doneText(e.doneMonth) })}</p>
        <button type="button" class="btn btn-sm" data-action="open" data-kind="emergency">${F.open}</button>
      </div>`;
    return `<section class="sec sec-foryou" data-k="sec-foryou">
      <div class="sec-h"><h3>${FY.title}</h3><span class="muted small">${FY.sub}</span></div>
      ${benefit}${ef}
    </section>`;
  }

  function render(s) {
    const changes = draftChanges(UI.draft), v = changes.length ? withAll(s, changes) : s;
    const ready = inspectFinancialData(v).status === 'ready', P = $t('panel.layout');
    const modules = {
      assets: () => assetPanel(s),
      foryou: () => ready ? forYou(s) : '', profile: () => profile(v, !changes.length && ready),
      alloc: () => ready ? alloc(v, !changes.length) : '', checks: () => ready ? checks(v) : '',
      goals: () => ready ? goals(v) : '', rules: () => ready ? rules(s) : '',
      tasks: () => tasks(s), six: () => ready ? six(s) : '',
    };
    const names = { assets: $t('assets.title'), foryou: $t('panel.forYou.title'), profile: $t('panel.profile.title'), alloc: $t('panel.alloc.title'), checks: $t('panel.checks.title'), goals: $t('panel.goals.title'), rules: $t('panel.rules.title'), tasks: $t('panel.tasks.title'), six: $t('card.six.title') };
    const customize = `<div class="panel-toolbar"><button type="button" class="link" data-action="panel-customize" aria-expanded="${UI.panelCustomize}">${UI.panelCustomize ? P.done : P.customize}</button></div>` + (UI.panelCustomize ? `<section class="panel-settings" aria-label="${P.customize}"><p class="fine">${P.hint}</p>${ViewPrefs.order.map((id, i) => `<div class="panel-setting" data-k="setting-${id}"><label><input type="checkbox" data-action="panel-visible" data-id="${id}"${ViewPrefs.hidden.includes(id) ? '' : ' checked'}> ${names[id]}</label><div><button type="button" class="icon-btn" data-action="panel-move" data-id="${id}" data-direction="-1" aria-label="${U.esc(P.up({ title: names[id] }))}"${i === 0 ? ' disabled' : ''}>↑</button><button type="button" class="icon-btn" data-action="panel-move" data-id="${id}" data-direction="1" aria-label="${U.esc(P.down({ title: names[id] }))}"${i === ViewPrefs.order.length - 1 ? ' disabled' : ''}>↓</button></div></div>`).join('')}<button type="button" class="link small" data-action="panel-reset">${P.reset}</button></section>` : '');
    const banners = ViewPrefs.order.map(id => {
      const editing = id === 'profile' && UI.profileEdit || id === 'goals' && UI.wishEdit;
      if (ViewPrefs.hidden.includes(id) && !editing) return '';
      const html = modules[id]();
      if (!html) return '';
      const expanded = ViewPrefs.expanded.includes(id) || editing;
      return `<section class="panel-banner${expanded ? ' expanded' : ''}" data-k="banner-${id}"><button type="button" class="panel-banner-title" data-action="panel-toggle" data-id="${id}" aria-expanded="${expanded}" aria-controls="panel-body-${id}"><span>${names[id]}</span><span class="panel-chevron" aria-hidden="true"><svg viewBox="0 0 16 16" fill="none"><path d="m4 6 4 4 4-4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></span></button><div class="panel-banner-body" id="panel-body-${id}"${expanded ? '' : ' hidden'}>${html}</div></section>`;
    }).join('');
    return customize + (!ready ? `<p class="fine" role="status">${$t('dataQuality.incomplete')}</p>` : '') + banners + (!banners ? `<p class="empty">${P.empty}</p>` : '') + `<details class="panel-about"><summary>${P.about}</summary>${foot()}</details>`;
  }

  return { render, saveBar, ids: PANEL_IDS };
})();
