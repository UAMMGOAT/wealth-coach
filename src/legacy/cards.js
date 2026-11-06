/* 小小的我 · Demo —— 对话里的卡片（方案卡、购买清单、现金流、报税清单……）
 * 卡片读的是共享画像的最新数据，所以改了任何数字，卡片会跟着变。
 */
'use strict';

import { $t } from './i18n';
import { U } from './util';
import { DATA } from './data';
import { Engine } from './engine';
import { Store } from './store';
import { isStaleCard } from './state-guard';
import { activeRules, latestRule, RULES, ruleFor } from './memory';
import { coachOf } from './coach-profile';
import { basisOf } from './basis';
import { STRESS_MAX, STRESS_MIN, stressTest } from './stress';
import { SEGMENT_IDS, SEGMENTS, chosenSegments } from './segments';
import { Charts } from './charts';
import { fundParams, purchasePlanTasks } from './plan-tasks';
import { ACTIONS, cardAction } from './governance';
import { CalcUI } from './calc-ui';
import { refMaker } from './calc-ref';
import { inspectFinancialData, inspectProfile, FinancialDataError, lastPlanMonth } from './data-contract';
import { renderCgeb } from './cgeb-flow';
import { renderTransactions } from './reconciliation-flow';
import { renderPayday } from './payday-flow';
import { renderIncomeReview } from './income-review';

export const Cards = (() => {
  const M = n => U.money(n);
  const ML = s => U.monthLabel(s);
  // NUM-01: amounts that open their explanation. cx points at a card the AI worked out under assumptions (c.assume),
  // so the popover explains it with the same assumptions; other cards use the current state.
  const N = (v, ref, cx) => CalcUI.money(v, ref, cx);
  const L = (html, ref, cx) => CalcUI.link(html, ref, cx);
  const F = (s, path, v, cx) => CalcUI.fact(s, path, v, cx);
  const cxOf = (c, t, m) => (c.assume ? { t: t.id, m: m.id } : null);
  const REPEAT = $t('card.repeat');
  const A = (t, m, op, arg) => `data-action="card" data-t="${t.id}" data-m="${m.id}" data-op="${op}"${arg != null ? ` data-arg="${U.esc(arg)}"` : ''}`;
  const I = (t, m, op, arg, live) => `data-change="card" data-t="${t.id}" data-m="${m.id}" data-op="${op}"${arg != null ? ` data-arg="${U.esc(arg)}"` : ''}${live ? ' data-live="1"' : ''}`;
  const btn = (label, attrs, cls = '') => `<button type="button" class="btn ${cls}" ${attrs}>${label}</button>`;
  const opts = (obj, cur) => Object.entries(obj).map(([k, v]) => `<option value="${k}"${k === cur ? ' selected' : ''}>${U.esc(v.label)}</option>`).join('');
  const head = (icon, title, extra = '') => `<div class="card-h"><span class="card-i">${icon}</span><b>${title}</b>${extra ? `<span class="card-x">${extra}</span>` : ''}</div>`;
  const val = v => (typeof v === 'number' ? M(v) : U.esc(v));
  const R = {};
  R.cgeb = (c, t, m) => renderCgeb(c, op => A(t, m, op), op => I(t, m, op));
  R.transactions = (c, t, m) => renderTransactions(c, op => A(t, m, op));
  R.payday = (c, t, m) => renderPayday(c, Store.s, op => A(t, m, op), I(t, m, 'payday-date'));
  R['income-review'] = (c, t, m) => renderIncomeReview(c, Store.s, op => A(t, m, op));

  function render(c, t, m) {
    const f = R[c.type];
    if (!f) return '';
    try { return f(c, t, m); } catch (e) {
      if (e instanceof FinancialDataError) return `<div class="card" role="status">${$t('dataQuality.incomplete')}</div>`;
      console.error(e); return `<div class="card">${$t('card.error', { msg: U.esc(e.message) })}</div>`;
    }
  }

  /* ---------- 备用金 ---------- */
  function efNumbers(e) {
    const r = e.refs;
    return `<div class="kv3">
      <div><span>${$t('card.ef.target')}</span><b>${N(e.target, r.target)}</b><small>${$t('card.ef.formula', { months: e.months, amt: N(e.necessary, r.necessary) })}</small></div>
      <div><span>${$t('card.ef.saved')}</span><b>${N(e.current, r.current)}</b><small>${$t('card.ef.where')}</small></div>
      <div class="kv-hero"><span>${$t('card.ef.gap')}</span><b>${N(e.gap, r.gap)}</b><small>${L(U.cap(Engine.doneText(e.doneMonth)), r.doneMonth)}</small></div>
    </div>
    ${Charts.meter(e.pct, 'var(--s1)', $t('card.ef.meter'))}
    <div class="meter-cap"><span>${$t('card.ef.pct', { pct: Math.round(e.pct * 100) })}</span><span>${$t('card.ef.cover', { n: e.cover.toFixed(1) })}</span></div>
    <ul class="why">${e.reasons.map(r => `<li>${U.esc(r)}</li>`).join('')}</ul>`;
  }
  R.gap = () => {
    const e = Engine.currentEf(Store.s);
    return `<div class="card">${head('🛟', $t('card.gap.title'))}${efNumbers(e)}
      <p class="fine">${e.adjustment ? $t('dataQuality.planEf', { amt: M(Math.max(0, e.monthly - e.adjustment.amount)), months: e.adjustment.months, normal: N(e.monthly, e.refs.monthly) }) : $t('card.gap.fine', { amt: N(e.monthly, e.refs.monthly) })}</p></div>`;
  };
  R.ef = (c, t, m) => {
    const p = Store.s.profile, e = Engine.currentEf(Store.s), st = DATA.PURPOSE.emergency;
    const custom = p.ef.months != null || p.ef.necessary != null;
    return `<div class="card">${head('🛟', $t('card.ef.title'), $t('card.ef.live'))}
      <div class="form-grid">
        <label><span>${$t('card.ef.nec')}</span><input type="number" min="0" step="100" value="${e.necessary}" ${I(t, m, 'ef-nec')}></label>
        <label><span>${$t('card.ef.stab')}</span><select ${I(t, m, 'ef-stab')}>${opts(DATA.STABILITY, p.ef.stability)}</select></label>
        <label><span>${$t('card.ef.fam')}</span><select ${I(t, m, 'ef-fam')}>${opts(DATA.FAMILY, p.ef.family)}</select></label>
        <label class="span-all"><span>${$t('card.ef.months', { n: e.months, rec: e.recommended })}</span>
          <input type="range" min="1" max="12" step="1" value="${e.months}" ${I(t, m, 'ef-months', null, true)}></label>
      </div>
      ${efNumbers(e)}
      ${e.adjustment ? `<p class="fine">${$t('dataQuality.planEf', { amt: M(Math.max(0, e.monthly - e.adjustment.amount)), months: e.adjustment.months, normal: N(e.monthly, e.refs.monthly) })}</p>` : ''}
      <div class="strategy">${$t('card.ef.strategy', { keep: U.esc(st.keep), why: U.esc(st.why) })}</div>
      ${custom ? `<div class="card-actions">${btn($t('card.ef.reset'), A(t, m, 'ef-reset'), 'btn-sm btn-ghost')}</div>` : ''}
    </div>`;
  };

  /* ---------- 购买清单：共用同一笔钱 ---------- */
  R.purchases = (c, t, m) => {
    const s = Store.s, items = Engine.ordered(s), ready = inspectFinancialData(s).status === 'ready';
    if (inspectProfile(s.profile).status !== 'ready') return `<div class="card">${$t('dataQuality.incomplete')}</div>`;
    const sc = ready ? Engine.scenarios(s) : null;
    const P = $t('card.pu');
    if (!items.length) return `<div class="card">${head('🛒', P.title)}<p class="muted">${P.empty}</p>${c.editable ? addRow(t, m) : ''}</div>`;
    const ind = sc?.individual, tot = sc?.totals, ed = !!c.editable || !ready;
    const rows = items.map(it => (ed ? `
      <tr data-k="${it.id}">
        <td>${it.icon} ${U.esc(it.name)}</td>
        <td><input type="number" min="0" step="50" value="${it.price ?? ''}" ${I(t, m, 'p-price', it.id)} aria-label="${U.esc($t('card.pu.ariaPrice', { name: it.name }))}"></td>
        <td><input type="number" min="0" step="5" value="${it.monthly ?? ''}" ${I(t, m, 'p-monthly', it.id)} aria-label="${U.esc($t('card.pu.ariaMonthly', { name: it.name }))}"></td>
        <td><input type="month" max="${lastPlanMonth()}" value="${it.wantBy}" ${I(t, m, 'p-want', it.id)} aria-label="${U.esc($t('card.pu.ariaWant', { name: it.name }))}"></td>
        <td><label class="chk"><input type="checkbox"${it.flexible ? ' checked' : ''} ${I(t, m, 'p-flex', it.id)}>${P.canWait}</label></td>
        <td>${btn(P.remove, A(t, m, 'p-drop', it.id), 'btn-xs btn-ghost')}</td>
      </tr>` : `
      <tr data-k="${it.id}">
        <td>${it.icon} ${U.esc(it.name)}${it.why ? `<div class="sub">${U.esc(it.why)}</div>` : ''}</td>
        <td class="num">${F(s, `purchases.${it.id}.price`, it.price)}</td>
        <td class="num">${it.monthly ? `${$t('card.pu.perMonth', { amt: F(s, `purchases.${it.id}.monthly`, it.monthly) })}<div class="sub">${U.esc(it.monthlyNote)}</div>` : '—'}</td>
        <td>${ML(it.wantBy)}<div class="sub">${it.flexible ? P.noRush : P.fixedDate}</div></td>
      </tr>`)).join('');
    const potStart = ready ? Engine.potStart(s.profile) : null;
    return `<div class="card card-wide">${head('🛒', P.title, P.shared)}
      <div class="tbl-wrap"><table class="tbl">
        <thead><tr><th>${P.item}</th><th class="num">${P.budget}</th><th class="num">${P.after}</th><th>${P.want}</th>${ed ? '<th></th><th></th>' : ''}</tr></thead>
        <tbody>${rows}</tbody>
        <tfoot><tr><td>${P.total}</td><td class="num">${N(tot?.oneOff, ind?.refs.total)}</td><td class="num">${$t('card.pu.perMonth', { amt: N(tot?.monthly, ind?.refs.monthly) })}</td><td${ed ? ' colspan="3"' : ''}></td></tr></tfoot>
      </table></div>
      ${ed ? addRow(t, m) : ''}
      ${ready ? `<div class="insight">
        <div class="ind"><span>${P.each}</span>${ind.each.map(x => `<span class="ok-chip ${x.ok ? 'ok' : 'no'}">${x.icon} ${x.ok ? P.ok : P.no}</span>`).join('')}</div>
        ${ind.short > 0
          ? `<p>${$t('card.pu.short', { deadline: ML(ind.deadline), avail: N(ind.available, ind.refs.available), usable: potStart >= 0 ? N(potStart, sc.refs.potStart) : M(0), total: N(ind.total, ind.refs.total), short: N(ind.short, ind.refs.short) })}</p>`
          : `<p>${$t('card.pu.enough', { deadline: ML(ind.deadline), avail: N(ind.available, ind.refs.available), total: N(ind.total, ind.refs.total) })}</p>`}
      </div>` : `<p role="status">${$t('dataQuality.incomplete')}</p>`}
      ${ed ? `<div class="card-actions">${btn(P.recalc, A(t, m, 'recalc'), 'btn-sm btn-primary')}</div>` : ''}
    </div>`;
  };
  const addRow = (t, m) => {
    const P = $t('card.pu');
    return `<div class="add-row">
    <input data-new="name" data-keep placeholder="${U.esc(P.newName)}" maxlength="${P.newNameMax}" aria-label="${U.esc(P.name)}">
    <input data-new="price" data-keep type="number" min="0" step="50" placeholder="${U.esc(P.budget)}" aria-label="${U.esc(P.budget)}">
    <input data-new="monthly" data-keep type="number" min="0" step="5" value="0" placeholder="${U.esc(P.after)}" aria-label="${U.esc(P.after)}">
    <input data-new="want" data-keep type="month" max="${lastPlanMonth()}" value="${U.addMonths(DATA.START, 4)}" aria-label="${U.esc(P.wantAria)}">
    ${btn(P.add, A(t, m, 'p-add'), 'btn-xs')}
  </div>`;
  };

  /* ---------- 方案对比 ---------- */
  // c.assume：AI 比较时用的假设（补问里用户说的优先级），只用来算这张卡，确认方案时才写进状态
  function assumeLine(s, a) {
    if (!a) return '';
    if (a.urgency === 'wait') return $t('card.sc.assumeWait');
    const it = a.urgency && s.purchases.find(p => p.id === a.urgency);
    return it ? $t('card.sc.assumeFirst', { icon: it.icon, name: U.esc(it.name) }) : '';
  }
  R.scenarios = (c, t, m) => {
    const s = Engine.withAssumptions(Store.s, c.assume), sc = Engine.scenarios(s);
    const SC = $t('card.sc');
    if (!sc) return `<div class="card">${head('🧮', SC.title)}<p class="muted">${SC.none}</p></div>`;
    const e = sc.ef, chosen = t.ctx.chosen, locked = !!t.ctx.confirmed;
    const cx = cxOf(c, t, m), fmt = CalcUI.htmlFormat(cx), mk = refMaker(s);
    const H = DATA.HORIZON;
    const yMax = Math.max(e.target, ...sc.list.flatMap(x => x.series.slice(0, H).map(v => v.ef))) * 1.06;
    const cols = sc.list.map(x => {
      const isRec = sc.rec.id === x.id;
      const tag = isRec ? `<span class="tag tag-coach">${SC.rec}</span>` : !x.feasible ? `<span class="tag tag-risk">${x.short > 0 ? SC.short : SC.noFit}</span>`
        : x.excludedBy ? `<span class="tag tag-muted">${SC.excludedTag}</span>` : '';
      const pick = locked
        ? (chosen === x.id ? `<div class="sc-picked">${SC.saved}</div>` : '')
        : !x.feasible ? `<div class="sc-no">${SC.cant}</div>`
        : x.excludedBy ? `<div class="sc-no">${ruleText(x.excludedBy, 'card.sc.excluded')}</div>`
        : btn(chosen === x.id ? SC.picked : SC.pick, A(t, m, 'pick', x.id), `btn-sm${isRec ? ' btn-primary' : ''}`);
      return `<div class="sc risk-${x.risk}${isRec ? ' sc-rec' : ''}${chosen === x.id ? ' sc-on' : ''}" data-k="${x.id}">
        <div class="sc-h"><span class="sc-id">${x.id}</span><b>${x.name}</b>${tag}</div>
        <div class="sc-sub">${x.efCut ? U.cap(Engine.cutText(x.efCut, s.profile, fmt, x.refs.cut)) : U.esc(x.sub)}</div>
        <ul class="sc-tl">${x.items.map(i => `<li><span class="sc-ic">${i.icon}</span><span>${i.month ? ML(i.month) : SC.never}${i.reduced ? ` · ${N(i.price, x.refs.items[i.id], cx)}` : ''}</span>${i.month && i.late ? `<em class="late">${$t('card.sc.late', { n: i.late })}</em>` : ''}</li>`).join('')}</ul>
        <div class="sc-spark" data-tip="${U.esc($t('card.sc.sparkTip', { min: M(x.efMin), done: Engine.doneText(x.efTargetMonth) }))}" tabindex="0">${Charts.spark(x.series.slice(0, H).map(v => v.ef), e.target, yMax, { aria: $t('card.sc.sparkAria', { id: x.id }) })}<span>${SC.spark}</span></div>
        <ul class="sc-pros">${x.pros.map(p => `<li>${U.esc(p)}</li>`).join('')}</ul>
        ${x.cons.length ? `<ul class="sc-cons">${Engine.consOf(x, s.profile, fmt).map(p => `<li>${p}</li>`).join('')}</ul>` : ''}
        <div class="sc-act">${pick}${btn(SC.basisBtn, A(t, m, 'basis', x.id), 'btn-sm btn-ghost sc-why')}</div>
      </div>`;
    }).join('');
    return `<div class="card card-wide">${head('🧮', SC.title, $t('card.sc.horizon', { n: H }))}
      <div class="sc-grid">${cols}</div>
      <p class="fine">${$t('card.sc.fine', { target: N(e.target, mk('ef.target'), cx), edu: F(s, 'profile.alloc.edu', s.profile.alloc.edu, cx) })} ${assumeLine(s, c.assume)}</p>
      ${rulesLine(s)}
    </div>`;
  };
  /* ---------- MEM-01: rules the user confirmed, with the topic and date they came from ---------- */
  function ruleText(r, key) {
    return $t(key, { rule: $t(`memory.rule.${r.key}`), topic: U.esc(DATA.KINDS[r.thread]?.title ?? r.thread), date: U.fmtDate(r.confirmedAt) });
  }
  function rulesLine(s) {
    const rules = activeRules(s);
    if (!rules.length) return '';
    return `<p class="rules-line">🧷 ${rules.map(m => ruleText({ key: m.key, thread: m.source.thread, confirmedAt: m.confirmedAt }, 'memory.used')).join(' ')}</p>`;
  }
  // COACH-01: "My coach": the trade-off preference, explanation depth and the rules, all the user's own choices
  R.prefs = (c, t, m) => {
    const s = Store.s, P = $t('card.prefs'), cur = coachOf(s);
    const radio = (op, name, value, label, on) => `<label class="pref-opt"><input type="radio" name="${name}-${m.id}" value="${value}"${on ? ' checked' : ''} ${I(t, m, op)}><span>${label}</span></label>`;
    const rules = Object.keys(RULES).map(key => {
      const r = ruleFor(s, key);
      return `<li><div><b>${$t(`memory.rule.${key}`)}</b>${r ? `<em>${$t('panel.rules.from', { topic: U.esc(DATA.KINDS[r.source.thread]?.title ?? r.source.thread), date: U.fmtDate(r.confirmedAt) })}</em>` : ''}</div>
        ${btn(r ? P.on : P.off, A(t, m, r ? 'rule-off' : 'rule-on', key), `btn-sm${r ? ' btn-primary' : ''}`).replace('<button', `<button aria-pressed="${!!r}"`)}</li>`;
    }).join('');
    return `<div class="card card-prefs">${head('🎛️', P.title, P.sub)}
      <fieldset class="pref-g"><legend>${P.tradeoffQ}</legend>
        ${radio('pref-tradeoff', 'tradeoff', '', P.tradeoff.none, cur.tradeoff == null)}
        ${radio('pref-tradeoff', 'tradeoff', 'postpone', P.tradeoff.postpone, cur.tradeoff === 'postpone')}
        ${radio('pref-tradeoff', 'tradeoff', 'cheaper', P.tradeoff.cheaper, cur.tradeoff === 'cheaper')}
      </fieldset>
      <fieldset class="pref-g"><legend>${P.depthQ}</legend>
        ${radio('pref-depth', 'depth', 'short', P.depth.short, cur.depth === 'short')}
        ${radio('pref-depth', 'depth', 'detailed', P.depth.detailed, cur.depth === 'detailed')}
      </fieldset>
      <div class="pref-g"><div class="pref-l">${P.rulesQ}</div><ul class="rules rules-card">${rules}</ul></div>
      <p class="fine">${P.fine}</p>
    </div>`;
  };

  // TRUST-01: what one option is based on, and how it compares with the recommendation
  R.basis = (c, t, m) => {
    const x = basisOf(Store.s, c.sc, c.assume), BC = $t('card.basis');
    if (!x) return '';
    const cx = cxOf(c, t, m), mark = ok => (ok ? '<span class="ok">✓</span>' : '<span class="no">✕</span>');
    const ul = (items, cls = '') => `<ul class="basis-l${cls}">${items.join('')}</ul>`;
    return `<div class="card card-basis">${head('🔎', $t('card.basis.title', { id: x.option }), x.recommended ? BC.rec : BC.notRec)}
      <h5>${BC.facts}</h5>${ul(x.facts.map(f => `<li><span>${U.esc(f.label)}</span><b>${N(f.value, f.ref, cx)}</b></li>`), ' basis-facts')}
      <h5>${BC.checks}</h5>${ul(x.checks.map(k => `<li>${mark(k.ok)} <span>${U.esc(k.label)}</span>${k.source ? ` <em>${U.esc(k.source)}</em>` : ''}</li>`))}
      ${x.tradeoff.length ? `<h5>${$t('card.basis.tradeoff', { id: Engine.scenarios(Engine.withAssumptions(Store.s, c.assume)).rec.id })}</h5>${ul(x.tradeoff.map(l => `<li>${U.esc(l)}</li>`))}` : ''}
      <h5>${BC.ranking}</h5>${ul(x.ranking.map(l => `<li>${U.md(l)}</li>`))}
      <details><summary>${BC.assumptions} · ${BC.limits}</summary>${ul([...x.assumptions, ...x.limitations].map(l => `<li>${U.esc(l)}</li>`))}</details>
      <p class="fine">${$t('card.basis.asOf', { date: U.fmtDate(x.asOf), engine: x.engineVersion })}</p>
    </div>`;
  };

  // A rule offered for remembering: confirmed only by the click
  R['memory-list'] = (c, t, m) => {
    const MC = $t('card.memory');
    return `<div class="card">${head('🧷', MC.listTitle, MC.listNote)}${Object.keys(RULES).map(key => {
      const current = latestRule(Store.s, key), on = current?.status === 'confirmed', exists = current && current.status !== 'deleted';
      return `<div class="memory-rule"><p><b>${$t(`memory.rule.${key}`)}</b></p><p class="fine">${on ? MC.active : exists ? MC.paused : MC.off}</p>
        <div class="card-actions">${btn(on ? MC.pause : MC.enable, A(t, m, on ? 'mem-disable' : 'mem-enable', key), 'btn-sm btn-ghost')}
        ${exists ? btn(MC.remove, A(t, m, 'mem-delete', key), 'btn-sm btn-ghost') : ''}</div></div>`;
    }).join('')}</div>`;
  };
  R.memory = (c, t, m) => {
    const MC = $t('card.memory'), done = c.done, operation = c.operation || 'enable';
    if (done === 'deleted') return `<div class="card is-done">${head('🧷', MC.deleted, '')}</div>`;
    return `<div class="card card-confirm${done ? ' is-done' : ''}">${head('🧷', MC.title, MC.note)}
      <p><b>${$t(`memory.rule.${c.key}`)}</b></p>
      <p class="fine">${operation === 'enable' ? $t(`memory.why.${c.key}`) : operation === 'disable' ? MC.pauseNote : MC.deleteNote}</p>
      ${c.previous ? `<p class="fine">${MC.replaceNote}</p>` : ''}
      ${done ? `<div class="done-line">${done === 'confirmed' ? MC.done : done === 'stale' ? MC.stale : MC.skipped}</div>`
        : `<div class="card-actions">${btn(operation === 'enable' ? MC.ok : operation === 'disable' ? MC.pause : MC.remove, A(t, m, 'mem-ok'), 'btn-sm btn-primary')}${btn(MC.no, A(t, m, 'mem-no'), 'btn-sm btn-ghost')}</div>`}
    </div>`;
  };

  /* ---------- NUM-02: the numbers to check first in a review, and why ---------- */
  R.keychecks = (c, t, m) => {
    const KC = $t('card.keyChecks'), cx = cxOf(c, t, m);
    const plain = (v, unit) => (unit === 'month' ? (v === 'done' ? KC.reached : ML(v)) : M(Number(v)));
    const val = x => (x.value == null ? '' : x.unit === 'month' ? plain(x.value, 'month') : CalcUI.money(Number(x.value), x.ref, cx))
      + (x.was != null ? ` <span class="kc-was">${$t('card.keyChecks.was', { was: plain(x.was, x.unit) })}</span>` : '');
    const label = x => (x.label === 'raw' ? U.esc(x.params.text) : $t(`card.keyChecks.label.${x.label}`, { name: U.esc(x.params.name ?? ''), file: U.esc(x.params.file ?? '') }));
    const why = x => $t(`card.keyChecks.why.${x.why}`, { reason: U.esc(x.params.reason ?? '') });
    return `<div class="card">${head('🔎', KC.title, $t('card.keyChecks.asOf', { date: U.fmtDate(c.asOf) }))}
      <ol class="kc">${c.items.map(x => `<li class="kc-${x.kind}">
        <div class="kc-h"><b>${label(x)}</b>${x.value != null ? `<span class="kc-v">${val(x)}</span>` : ''}<span class="kc-kind">${KC.kind[x.kind]}</span></div>
        <p class="fine">${why(x)}</p></li>`).join('')}</ol>
      <p class="card-note">${KC.note}</p>
    </div>`;
  };

  /* ---------- DOC-01: values read from a file, each waiting for the user's OK ---------- */
  R.import = (c, t, m) => {
    const b = (Store.s.imports || []).find(x => x.id === c.batch);
    if (!b) return '';
    const IC = $t('card.import'), live = !c.done;
    const row = f => {
      const was = f.current == null ? `<span class="muted">${IC.new}</span>` : M(f.current);
      const act = f.status === 'pending' && live
        ? `${btn(IC.ok, A(t, m, 'imp-ok', f.id), 'btn-sm btn-primary')}${btn(IC.no, A(t, m, 'imp-no', f.id), 'btn-sm btn-ghost')}`
        : `<span class="imp-st imp-${f.status}">${IC.status[f.status]}</span>`;
      return `<tr class="imp-row${f.flagged ? ' imp-flag' : ''}">
        <td><b>${U.esc(f.name)}</b><br><small class="muted">${IC.group[f.group]} · ${$t('card.import.where', { row: f.source.row, col: f.source.column })}</small>
          ${f.flagged ? `<br><small class="imp-warn" role="note">${IC.flag}</small>` : ''}</td>
        <td class="num">${was}</td><td class="arrow">→</td><td class="num"><b>${M(f.value)}</b></td>
        <td class="imp-act">${act}</td></tr>`;
    };
    const waiting = b.facts.filter(f => f.status === 'pending'), safe = waiting.filter(f => !f.flagged);
    return `<div class="card card-confirm${c.done ? ' is-done' : ''}">${head('📄', $t('card.import.title', { file: U.esc(b.file) }), IC.note)}
      <table class="tbl tbl-compact imp"><thead><tr><th></th><th class="num">${IC.now}</th><th></th><th class="num">${IC.file}</th><th></th></tr></thead>
        <tbody>${b.facts.map(row).join('')}</tbody></table>
      ${b.issues.length ? `<details class="imp-issues"><summary>${$t('card.import.skipped', { n: b.issues.length })}</summary><ul>${b.issues.map(i => `<li>${$t('card.import.issue', { row: i.row, col: i.column, why: IC.why[i.reason] })}</li>`).join('')}</ul></details>` : ''}
      ${live && waiting.length ? `<div class="card-actions">${safe.length ? btn($t('card.import.all', { n: safe.length }), A(t, m, 'imp-all'), 'btn-sm btn-primary') : ''}${btn(IC.rest, A(t, m, 'imp-rest'), 'btn-sm btn-ghost')}</div>` : ''}
      ${c.done ? `<div class="done-line">${IC.done}</div>` : ''}
      <p class="card-note">${IC.fine}</p>
    </div>`;
  };

  /* ---------- 整体现金流 ---------- */
  R.cashflow = (c, t, m) => {
    const s = Engine.withAssumptions(Store.s, c.assume), sc = Engine.scenarios(s), x = sc && sc.list.find(v => v.id === c.sc);
    if (!x) return '';
    const p = s.profile, e = sc.ef, ser = x.series.slice(0, DATA.HORIZON);
    const fund = Math.max(0, Engine.allocation(s).remainder);
    const debt = p.debts.find(d => d.months > 0);
    const subs = x.items.filter(i => i.monthly);
    const markers = [];
    const CF = $t('card.cf');
    ser.forEach((v, i) => { if (v.events.length) markers.push({ i, key: 'pot', icon: v.events.map(ev => ev.icon).join('') }); });
    const chart = Charts.line(`cf-${m.id}`, {
      labels: ser.map(v => v.month),
      series: [
        { key: 'ef', label: CF.ef, color: 'var(--s1)', values: ser.map(v => v.ef) },
        { key: 'pot', label: CF.fund, color: 'var(--s4)', values: ser.map(v => v.pot) },
      ],
      ref: { value: e.target, label: $t('card.cf.target', { amt: M(e.target) }) },
      markers, events: ser.map(v => v.events),
      aria: $t('card.cf.aria', { id: x.id, n: DATA.HORIZON }),
    });
    const cx = cxOf(c, t, m), fmt = CalcUI.htmlFormat(cx), mk = refMaker(s);
    const fundText = x.efCut ? $t('card.cf.fundCut', fundLinks(s, sc, x, cx)) : N(fund, sc.refs.fund, cx);
    // Values are HTML: amounts open their explanation, names are escaped
    const rows = [
      [CF.toFund, $t('card.cf.toFundVal', { fund: fundText, debt: !!debt, month: debt ? ML(U.addMonths(DATA.START, debt.months)) : '', name: debt ? U.esc(debt.name) : '', after: debt ? M(fund + debt.monthly) : '' })],
      [CF.ef, x.efCut ? $t('card.cf.efCut', { cut: U.cap(Engine.cutText(x.efCut, p, fmt, x.refs.cut)), amt: N(p.alloc.ef, mk('ef.monthly'), cx) }) : $t('card.cf.efSame', { amt: N(p.alloc.ef, mk('ef.monthly'), cx) })],
      [CF.newFixed, subs.length ? $t('card.cf.subs', { amt: N(U.sum(subs, i => i.monthly), sc.individual.refs.monthly, cx), notes: U.esc(U.list(subs.map(i => i.monthlyNote))) }) : CF.none],
      [CF.efFull, $t('card.cf.efFullVal', { done: L(U.cap(Engine.doneText(x.efTargetMonth)), x.refs.efDone, cx), delay: x.efDelay })],
      [CF.edu, $t('card.cf.eduVal', { amt: F(s, 'profile.alloc.edu', p.alloc.edu, cx) })],
    ];
    return `<div class="card card-wide">${head('📈', $t('card.cf.title', { id: x.id }), $t('card.cf.horizon', { n: DATA.HORIZON }))}
      <div class="legend-row"><span><i class="key-line" style="background:var(--s1)"></i>${CF.ef}</span><span><i class="key-line" style="background:var(--s4)"></i>${CF.fund}</span><span><i class="key-ref"></i>${CF.targetKey}</span><span class="muted">${CF.iconKey}</span></div>
      <div class="chart-box">${chart}</div>
      <table class="tbl tbl-compact"><tbody>${rows.map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join('')}</tbody></table>
    </div>`;
  };

  /* ---------- 等待确认 ---------- */
  const DONE = $t('card.done');
  // The same amounts as fundParams, as links to their explanation (sc.fund, and sc.<id>.fundFirst while the cut lasts)
  function fundLinks(s, sc, x, cx) {
    const rest = Math.max(0, Engine.allocation(s).remainder), cut = x.efCut;
    const amt = N(rest, sc.refs.fund, cx);
    return cut ? { amt, first: N(rest + Math.min(cut.amount, s.profile.alloc.ef), x.refs.fundFirst, cx), months: cut.months } : { amt };
  }
  // GOV-01: a confirm-level card says what the click will change and what it won't touch
  function govBlock(c, will, wont) {
    const G = $t('gov'), lv = ACTIONS[cardAction(c)] || 'confirm';
    return `<div class="gov"><div class="gov-lv lv-${lv}">${G.level[lv]}</div>
      <div class="gov-cols"><div><h5>${G.will}</h5><ul>${will.map(x => `<li>${x}</li>`).join('')}</ul></div>
      <div><h5>${G.wont}</h5><ul>${wont.map(x => `<li>${x}</li>`).join('')}</ul></div></div></div>`;
  }
  R.confirm = (c, t, m) => {
    const s = Engine.withAssumptions(Store.s, c.assume), done = c.done, CO = $t('card.confirm');
    // #98: once handled, the card shrinks to its outcome. It no longer says "Waiting for your OK", and it doesn't
    // redraw the schedule from today's numbers, which may differ from what was confirmed.
    if (done) {
      const sub = done === 'confirmed' ? (c.what === 'purchase' ? $t('card.confirm.savedPurchase', { id: c.sc }) : CO.savedEf) : '';
      return `<div class="card card-confirm is-done card-collapsed">${head('', DONE[done], sub)}</div>`;
    }
    const cx = cxOf(c, t, m);
    let body = '';
    if (c.what === 'purchase') {
      const sc = Engine.scenarios(s), x = sc && sc.list.find(v => v.id === c.sc);
      if (!x) return '';
      body = `<ul class="todo-list">
        <li>${$t('card.confirm.schedule', { id: x.id, name: x.name, items: x.items.map(i => `${i.icon} ${i.month ? ML(i.month) : CO.tbd} ${N(i.price, x.refs.items[i.id], cx)}`).join(CO.itemSep) })}</li>
        <li>${$t('card.confirm.fund', fundLinks(s, sc, x, cx))}</li>
        ${x.efCut ? `<li>${$t('card.confirm.cut', { cut: U.cap(Engine.cutText(x.efCut, s.profile, CalcUI.htmlFormat(cx), x.refs.cut)), month: ML(U.addMonths(DATA.START, x.efCut.months)) })}</li>` : ''}
        <li>${CO.tasks}<ol class="task-preview">${purchasePlanTasks(s, x, c.remindAt, CalcUI.htmlFormat(cx), { fund: sc.refs.fund, fundFirst: x.refs.fundFirst, items: x.refs.items, efAlloc: refMaker(s)('fact.profile.alloc.ef') })
          .map(k => `<li><b>${k.title}</b>${k.level === 'user_only' ? ` <span class="tag tag-you">${$t('gov.task')}</span>` : ''} <span class="sub">${k.repeat === 'monthly' ? $t('card.confirm.monthlyFrom', { when: U.fmtDT(k.due) }) : U.fmtDT(k.due)}</span></li>`).join('')}</ol></li>
        <li class="li-input"><span>${CO.reviewAt}</span><input type="datetime-local" value="${U.toInput(c.remindAt)}" ${I(t, m, 'remind-at')}${done ? ' disabled' : ''}></li>
      </ul>`;
      const G = $t('gov');
      if (!done) body += govBlock(c,
        [$t('gov.plan.plan', { id: x.id, name: U.esc(x.name) }), $t('gov.plan.tasks', { n: purchasePlanTasks(s, x, c.remindAt).length }), x.efCut ? $t('gov.plan.ef', { n: x.efCut.months }) : null, G.plan.log].filter(Boolean),
        [G.wont_.money, G.wont_.balances, $t('gov.wont_.edu', { amt: F(s, 'profile.alloc.edu', s.profile.alloc.edu, cx) }), G.wont_.profile]);
    } else if (c.what === 'ef') {
      const e = Engine.currentEf(s);
      body = `<ul class="todo-list">
        <li>${$t('card.confirm.efTarget', { target: N(e.target, e.refs.target, cx), months: e.months, amt: N(e.necessary, e.refs.necessary, cx) })}</li>
        <li>${$t('card.confirm.efSave', { amt: N(e.monthly, e.refs.monthly, cx), done: L(Engine.doneText(e.doneMonth), e.refs.doneMonth, cx) })}</li>
        <li>${$t('card.confirm.efKeep', { keep: U.esc(DATA.PURPOSE.emergency.keep) })}</li>
        <li class="li-input"><span>${CO.checkAt}</span><input type="datetime-local" value="${U.toInput(c.remindAt)}" ${I(t, m, 'remind-at')}${done ? ' disabled' : ''}></li>
      </ul>`;
      const G = $t('gov');
      if (!done) body += govBlock(c, [G.ef.target, G.ef.reminder], [G.wont_.money, G.wont_.balances, G.ef.others]);
    }
    const actions = done
      ? `<div class="done-line">${DONE[done]}</div>`
      : isStaleCard(c, s) ? staleActions(t, m)
      : `<div class="card-actions">${btn(CO.ok, A(t, m, 'confirm'), 'btn-sm btn-primary')}${btn(CO.edit, A(t, m, 'edit'), 'btn-sm')}${btn(CO.pause, A(t, m, 'pause'), 'btn-sm btn-ghost')}</div>`;
    return `<div class="card card-confirm${done ? ' is-done' : ''}">${head('⏳', CO.title, CO.note)}${body}${actions}</div>`;
  };

  // STATE-01: the inputs changed after this card was posted, so it can't be confirmed as shown
  const staleActions = (t, m) => `<p class="card-note" role="status">${$t('card.stale.note')}</p>
      <div class="card-actions">${btn($t('card.stale.btn'), A(t, m, 'stale-refresh'), 'btn-sm btn-primary')}</div>`;

  /* ---------- 调整建议（带“对整个计划的影响”） ---------- */
  R.adjust = (c, t, m) => {
    const done = c.done, AD = $t('card.adjust');
    const checkInOnly = c.group === 'review' && !c.changes.length;
    const show = (v, txt) => (txt != null ? U.esc(txt) : v == null ? '—' : M(v));
    return `<div class="card card-confirm${done ? ' is-done' : ''}">${head('📝', U.esc(c.title || AD.title))}
      ${c.changes.length ? `<table class="tbl tbl-compact"><tbody>${c.changes.map(ch => `<tr><td>${U.esc(ch.label)}</td><td class="num">${show(ch.from, ch.fromText)}</td><td class="arrow">→</td><td class="num"><b>${show(ch.to, ch.toText)}</b></td></tr>`).join('')}</tbody></table>` : ''}
      ${c.extra && c.extra.length ? `<ul class="todo-list">${c.extra.map(x => `<li>${U.esc(x)}</li>`).join('')}</ul>` : ''}
      <div class="impact"><div class="impact-h">${AD.impact}</div>${c.impact && c.impact.length ? `<ul>${c.impact.map(l => `<li>${U.md(l)}</li>`).join('')}</ul>` : `<p>${AD.none}</p>`}</div>
      ${done ? '' : govBlock(c, [checkInOnly ? $t('coach.rv.reminders') : $t('gov.adjust.values', { n: c.changes.length })], [$t('gov.wont_.money'), $t('gov.adjust.plan'), ...(checkInOnly ? [$t('gov.adjust.values', { n: 0 })] : [])])}
      ${done ? `<div class="done-line">${done === 'confirmed' ? (checkInOnly ? $t('coach.rv.reviewSet') : AD.done) : done === 'stale' ? DONE.stale : AD.kept}</div>`
        : isStaleCard(c, Store.s) ? staleActions(t, m)
        : `<div class="card-actions">${btn(c.okLabel || AD.ok, A(t, m, 'adjust-ok'), 'btn-sm btn-primary')}${btn(AD.no, A(t, m, 'adjust-no'), 'btn-sm btn-ghost')}</div>`}
    </div>`;
  };

  /* ---------- 小步骤（就是右边的任务） ---------- */
  R.steps = (c) => {
    const tasks = c.ids.map(id => Store.s.tasks.find(x => x.id === id)).filter(Boolean);
    return `<div class="card">${head('🪜', $t('card.steps'))}
      <ul class="steps">${tasks.map(k => `<li class="${k.status === 'done' ? 'done' : ''}" data-k="${k.id}">
        <label><input type="checkbox"${k.status === 'done' ? ' checked' : ''} data-action="task-done" data-id="${k.id}"><span>${U.esc(k.title)}</span></label>
        <em>${U.fmtDT(k.due)}${REPEAT[k.repeat] ? ` · ${REPEAT[k.repeat]}` : ''}</em></li>`).join('')}</ul>
    </div>`;
  };

  /* ---------- 月度复盘 ---------- */
  R.review = (c) => {
    const r = Engine.review(Store.s, c.budgets, c.alloc), RV = $t('card.review');
    const rows = r.rows.map(x => ({ key: x.id, label: x.name, value: x.actual, ref: x.budget, note: x.note }));
    const allOk = r.goalsOk === r.goals.length;
    return `<div class="card">${head('📅', $t('card.review.title', { label: DATA.REVIEW.label }), $t('card.review.sub', { n: DATA.REVIEW.txCount }))}
      <div class="kv3">
        <div><span>${RV.daily}</span><b>${M(r.totalActual)}</b><small>${$t('card.review.budget', { amt: M(r.totalBudget) })}</small></div>
        <div><span>${RV.over}</span><b>${M(r.totalActual - r.totalBudget)}</b><small>${$t('card.review.mostly', { name: U.esc(r.top.name) })}</small></div>
        <div><span>${RV.goals}</span><b>${r.goalsOk} / ${r.goals.length}</b><small>${allOk ? RV.onTime : RV.someShort}</small></div>
      </div>
      ${Charts.hbars(rows)}
      <ul class="goals-done">${r.goals.map(g => `<li class="${g.ok ? '' : 'short'}">${g.ok ? '✓' : '✗'} ${U.esc(g.name)} +${M(g.actual)}${g.ok ? '' : ` ${$t('card.review.of', { amt: M(g.planned) })}`}</li>`).join('')}</ul>
    </div>`;
  };

  /* ---------- Decision log: what was expected vs what happened (LOG-01) ---------- */
  R.reconcile = (c) => {
    const d = (Store.s.decisions || []).find(x => x.id === c.decision), r = d && d.reconciliations[c.at];
    if (!r) return '';
    const RC = $t('card.reconcile');
    const show = (v, unit) => (v == null ? '—' : unit === 'month' ? (v === 'done' ? RC.reached : ML(v)) : M(v));
    const rows = r.results.map(x => `<tr class="rc-${x.status}"><td>${U.esc(x.label)}</td><td class="num">${show(x.expected, x.unit)}</td><td class="num"><b>${show(x.actual, x.unit)}</b>${x.source && x.actual != null ? `<br><small class="muted">${RC.source[x.source]}</small>` : ''}</td><td>${RC.status[x.status]}</td></tr>`).join('');
    const reasons = [...new Set(r.results.flatMap(x => x.reasons))];
    return `<div class="card">${head('🧾', RC.title, $t('card.reconcile.sub', { date: U.fmtDate(d.recordedAt), id: d.scenario || '' }))}
      <table class="tbl tbl-compact"><thead><tr><th></th><th class="num">${RC.expected}</th><th class="num">${RC.now}</th><th></th></tr></thead><tbody>${rows}</tbody></table>
      ${reasons.length ? `<div class="impact"><div class="impact-h">${RC.why}</div><ul>${reasons.map(x => `<li>${U.esc(x)}</li>`).join('')}</ul></div>` : ''}
      <p class="card-note">${RC.note}</p>
    </div>`;
  };

  /* ---------- Investment drop scenario (STRESS-01) ---------- */
  R.stress = (c, t, m) => {
    const r = stressTest(Store.s, c.rate), ST = $t('card.stress');
    const show = v => (v == null ? '—' : M(v));
    const rows = r.goals.map(g => {
      const name = $t(`card.stress.goal.${g.id}`);
      const lines = [[ST.balance, M(g.balance), M(g.after)], [$t(`card.stress.proj.${g.id}`, { years: g.years }), show(g.projected.base), show(g.projected.scenario)]];
      if (g.target) lines.push([$t('card.stress.need', { target: M(g.target) }), show(g.need.base), show(g.need.scenario)]);
      return `<tr class="grp"><th colspan="3">${name}</th></tr>${lines.map(([l, a, b]) => `<tr><td>${l}</td><td class="num">${a}</td><td class="num"><b>${b}</b></td></tr>`).join('')}`;
    }).join('');
    const ret = r.goals.find(g => g.id === 'retire');
    const how = r.goals.map(g => `<li>${$t('card.stress.how', { name: $t(`card.stress.goal.${g.id}`), bal: M(g.balance), n: r.rate, loss: M(g.loss) })}</li>`).join('');
    return `<div class="card">${head('📉', $t('card.stress.title', { n: r.rate }), ST.sub)}
      <label class="li-input"><span>${ST.rate}</span><input type="range" min="${STRESS_MIN}" max="${STRESS_MAX}" step="5" value="${r.rate}" ${I(t, m, 'stress-rate')}><b>${r.rate}%</b></label>
      <table class="tbl tbl-compact"><thead><tr><th></th><th class="num">${ST.base}</th><th class="num">${$t('card.stress.scen', { n: r.rate })}</th></tr></thead><tbody>${rows}</tbody></table>
      <ul class="todo-list">
        ${ret.recoveryMonths != null && ret.loss ? `<li>${$t('card.stress.recover', { loss: M(ret.loss), monthly: M(ret.monthly), n: ret.recoveryMonths })}</li>` : ''}
        <li>${ST.unaffected}</li>
      </ul>
      <details><summary>${ST.details}</summary><ul>${how}</ul><p class="card-note">${ST.noGrowth}</p></details>
    </div>`;
  };

  /* ---------- 报税：资料清单 ---------- */
  const DS = $t('card.tax.status');
  const DOC_ST = { missing: [DS.missing, 'st-warn'], pending: [DS.pending, 'st-info'], extracted: [DS.extracted, 'st-serious'], verified: [DS.verified, 'st-good'], na: [DS.na, 'st-muted'] };
  function docRow(d, t, m) {
    const [lab, cls] = DOC_ST[d.status], TB = $t('card.tax.btn');
    let body = '', acts = '';
    if (d.status === 'extracted') {
      body = `<div class="fields">${d.fields.map(([k, v], i) => (d.editing
        ? `<label><span>${U.esc(k)}</span><input ${typeof v === 'number' ? 'type="number" ' : ''}value="${U.esc(v)}" ${I(t, m, 'doc-field', `${d.id}:${i}`)}></label>`
        : `<div><span>${U.esc(k)}</span><b>${val(v)}</b></div>`)).join('')}</div>`;
      acts = d.editing
        ? btn(TB.save, A(t, m, 'doc-save', d.id), 'btn-xs btn-primary')
        : btn(TB.ok, A(t, m, 'doc-ok', d.id), 'btn-xs btn-primary') + btn(TB.edit, A(t, m, 'doc-edit', d.id), 'btn-xs btn-ghost');
    } else if (d.status === 'missing') {
      if (d.naNote) body = `<div class="sub">💡 ${U.esc(d.naNote)}</div>`;
      acts = btn(TB.upload, A(t, m, 'doc-up', d.id), 'btn-xs')
        + (d.optional ? btn(TB.na, A(t, m, 'doc-na', d.id), 'btn-xs btn-ghost') : '')
        + btn(d.remind ? TB.reminded : TB.later, A(t, m, 'doc-remind', d.id) + (d.remind ? ' disabled' : ''), 'btn-xs btn-ghost');
    } else if (d.status === 'pending') {
      body = `<div class="sub">${U.esc(d.expect)}</div>`;
      acts = btn(d.remind ? TB.reminded : TB.then, A(t, m, 'doc-remind', d.id) + (d.remind ? ' disabled' : ''), 'btn-xs')
        + btn(TB.import, A(t, m, 'doc-up', d.id), 'btn-xs btn-ghost');
    } else if (d.status === 'verified' && d.fields) {
      body = `<div class="fields compact">${d.fields.map(([k, v]) => `<div><span>${U.esc(k)}</span><b>${val(v)}</b></div>`).join('')}</div>`;
    }
    return `<li class="doc doc-${d.status}" data-k="${d.id}">
      <div class="doc-h"><span class="st ${cls}">${lab}</span><b>${U.esc(d.name)}</b>${d.optional ? `<em>${$t('card.tax.optional')}</em>` : ''}</div>
      ${body}${acts ? `<div class="doc-a">${acts}</div>` : ''}</li>`;
  }
  const provName = k => (DATA.PROVINCES.find(p => p[0] === k) || [k, k])[1];
  R.tax = (c, t, m) => {
    const T = Store.s.tax;
    const ready = T.docs.filter(d => d.status === 'verified' || d.status === 'na').length;
    const blocking = T.docs.filter(d => !d.optional && d.status !== 'pending' && d.status !== 'verified' && d.status !== 'na');
    return `<div class="card card-wide">${head('🧾', $t('card.tax.title', { year: DATA.REGION.taxYear }), $t('card.tax.ready', { ready, n: T.docs.length, prov: T.province ? provName(T.province) : '' }))}
      ${Charts.meter(ready / T.docs.length, 'var(--coach)', $t('card.tax.meter'))}
      <ul class="docs">${T.docs.map(d => docRow(d, t, m)).join('')}</ul>
      <div class="card-actions">${btn(T.drafted ? $t('card.tax.again') : $t('card.tax.draft'), A(t, m, 'draft'), `btn-sm${blocking.length ? '' : ' btn-primary'}`)}${blocking.length ? `<span class="muted small">${$t('card.tax.missing', { n: blocking.length })}</span>` : ''}</div>
      <p class="fine">${$t('card.tax.fine', { year: DATA.REGION.taxYear })}</p>
    </div>`;
  };
  R.taxDraft = (c, t, m) => {
    const T = Store.s.tax, doc = id => T.docs.find(d => d.id === id), D = $t('card.draft');
    // 按位置取值：顺序见 data.js 的 TAX_DOCS（文字随语言变，位置不变）
    const field = (id, i) => { const f = (doc(id).fields || [])[i]; return f ? f[1] : 0; };
    const ok = id => doc(id).status === 'verified';
    const t4 = ok('t4');
    const est = (id, i) => Math.round(field(id, i) * 1.2);   // 1–10 月 → 全年
    const me = t4 ? field('t4', 0) : est('pay1', 0);
    const meTax = t4 ? field('t4', 1) : est('pay1', 1);
    const pa = t4 ? field('t4', 2) : est('pay2', 0);
    const paTax = t4 ? field('t4', 3) : est('pay2', 1);
    const src = t4 ? 'T4' : D.estimated;
    const checks = [...D.checks, T.province === 'QC' ? D.qc : D.prov];
    const chk = c.checks || {};
    const person = (name, inc, tax, extra) => `<div class="tx-p"><h5>${name}</h5>
      <div><span>${$t('card.draft.income', { src })}</span><b>${M(inc)}</b></div>
      <div><span>${D.withheld}</span><b>${M(tax)}</b></div>${extra}</div>`;
    return `<div class="card card-wide">${head('📄', $t('card.draft.title', { year: DATA.REGION.taxYear }), D.sub)}
      <div class="tx-grid">
        ${person(D.me, me, meTax, ok('rrsp') ? `<div><span>${D.rrspDed}</span><b>${M(field('rrsp', 0))}</b></div>` : `<div class="muted"><span>${D.rrsp}</span><b>${D.need}</b></div>`)}
        ${person(D.partner, pa, paTax, ok('care') ? `<div><span>${D.careDed}</span><b>${M(field('care', 0))}</b></div>` : `<div class="muted"><span>${D.care}</span><b>${D.need}</b></div>`)}
      </div>
      <div class="tx-more">
        ${ok('med') ? `<span>${$t('card.draft.med', { amt: M(field('med', 0)) })}</span>` : ''}
        ${ok('don') ? `<span>${$t('card.draft.don', { amt: M(field('don', 0)) })}</span>` : ''}
        ${ok('t5') ? `<span>${$t('card.draft.t5', { amt: M(field('t5', 0)) })}</span>` : ''}
      </div>
      <div class="tx-result">${D.result}</div>
      <h5 class="h5">${D.checklist}</h5>
      <ul class="checklist">${checks.map((x, i) => `<li><label><input type="checkbox"${chk[i] ? ' checked' : ''} ${A(t, m, 'chk', i)}><span>${U.esc(x)}</span></label></li>`).join('')}</ul>
      <div class="user-only"><h5>${D.userOnly}</h5><ol>${D.userSteps.map(x => `<li>${U.esc(x)}</li>`).join('')}</ol><p class="fine">${D.userNote}</p></div>
    </div>`;
  };

  /* ---------- 六类规划 ---------- */
  R.category = (c) => {
    const s = Store.s, cat = DATA.CATEGORIES.find(x => x.key === c.key);
    const known = cat.need.filter(([, f]) => f(s)).length;
    return `<div class="card">${head(cat.icon, cat.name, $t('card.cat.known', { k: known, n: cat.need.length }))}
      <div class="two">
        <div><h5>${$t('card.cat.need')}</h5><ul class="need">${cat.need.map(([n, f]) => `<li class="${f(s) ? 'yes' : 'no'}">${f(s) ? '✓' : '○'} ${U.esc(n)}</li>`).join('')}</ul></div>
        <div><h5>${$t('card.cat.decide')}</h5><ul class="decide">${cat.decide.map(d => `<li>${U.esc(d)}</li>`).join('')}</ul></div>
      </div>
      ${c.note ? `<div class="strategy">${U.md(c.note)}</div>` : ''}
    </div>`;
  };
  R.six = () => {
    const s = Store.s;
    return `<div class="card card-wide">${head('🧩', $t('card.six.title'), $t('card.six.sub'))}
      <div class="six">${DATA.CATEGORIES.map(cat => {
        const k = cat.need.filter(([, f]) => f(s)).length;
        return `<button type="button" class="six-i" data-action="open" data-kind="${cat.thread}"><span class="six-ic">${cat.icon}</span><b>${cat.name}</b><em>${$t('card.cat.known', { k, n: cat.need.length })}</em>${Charts.meter(k / cat.need.length, 'var(--coach)', $t('card.six.meter', { name: cat.name }))}</button>`;
      }).join('')}</div>
    </div>`;
  };

  /* ---------- Guides (SEG-01): pick one or both; reads the live choice, so it always shows the current state ---------- */
  R.segments = (c, t, m) => {
    const on = chosenSegments(Store.s), SC = $t('card.segments'), SG = $t('coach.seg.name');
    return `<div class="card">${head('🧭', SC.title, SC.sub)}
      <div class="seg-opts">${SEGMENT_IDS.map(id => `<button type="button" class="btn btn-sm${on.includes(id) ? ' btn-primary' : ''}" aria-pressed="${on.includes(id)}" ${A(t, m, 'seg-toggle', id)}>${SEGMENTS[id].icon} ${SG[id]} · ${on.includes(id) ? SC.on : SC.off}<div class="sub">${SC.desc[id]}</div></button>`).join('')}</div>
      <p class="fine">${SC.note}</p>
    </div>`;
  };

  /* ---------- 按用途放钱 ---------- */
  R.strategy = () => {
    const rows = Engine.strategyRows(Store.s), ST = $t('card.strategy');
    return `<div class="card card-wide">${head('🧭', ST.title, ST.sub)}
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>${ST.money}</th><th>${ST.when}</th><th>${ST.keep}</th></tr></thead><tbody>
      ${rows.map(r => `<tr><td><b>${r.name}</b>${r.amount != null ? `<div class="sub">${M(r.amount)}</div>` : ''}</td><td>${U.esc(r.when)}<div class="sub">${U.esc(r.purpose.label)}</div></td><td>${U.esc(r.purpose.keep)}<div class="sub">${U.esc(r.purpose.why)}</div></td></tr>`).join('')}
      </tbody></table></div>
      <p class="fine">${ST.fine}</p>
    </div>`;
  };

  /* ---------- 提醒 ---------- */
  R.reminders = () => {
    const list = Store.s.tasks.filter(k => k.status === 'todo').sort((a, b) => a.due.localeCompare(b.due)), RM = $t('card.rem');
    return `<div class="card">${head('📅', RM.title, $t('card.rem.count', { n: list.length }))}
      ${list.length ? `<ul class="rem">${list.map(k => `<li data-k="${k.id}"><div><b>${U.esc(k.title)}</b><em>${U.fmtDT(k.due)}${REPEAT[k.repeat] ? ' · ' + REPEAT[k.repeat] : ''}</em></div>
        <div class="rem-a">${btn(RM.chat, `data-action="task-chat" data-id="${k.id}"`, 'btn-xs')}${btn(RM.snooze, `data-action="task-snooze" data-id="${k.id}"`, 'btn-xs btn-ghost')}${btn(RM.done, `data-action="task-done" data-id="${k.id}"`, 'btn-xs btn-ghost')}</div></li>`).join('')}</ul>`
        : `<p class="muted">${RM.empty}</p>`}
      <div class="card-actions">${btn(RM.add, 'data-action="add-reminder"', 'btn-sm')}${btn(RM.export, 'data-action="export-ics"', 'btn-sm btn-ghost')}</div>
      <p class="fine">${RM.fine}</p>
    </div>`;
  };

  /* ---------- 共享财务画像 ---------- */
  R.profile = () => {
    const s = Store.s, p = s.profile, cf = Engine.cashflow(p), a = p.accounts, names = p.accountNames, PR = $t('card.profile');
    const debts = p.debts.filter(d => d.months > 0), mk = refMaker(s);
    return `<div class="card">${head('📊', PR.title, PR.sub)}
      <div class="kv3">
        <div><span>${PR.income}</span><b>${N(cf.income, mk('cf.income'))}</b><small>${PR.incomeNote}</small></div>
        <div><span>${PR.spend}</span><b>${N(cf.spend, mk('cf.spend'))}</b><small>${$t('card.profile.split', { fixed: N(cf.fixed, mk('cf.fixed')), daily: N(cf.daily, mk('cf.daily')), debt: N(cf.debt, mk('cf.debt')) })}</small></div>
        <div class="kv-hero"><span>${PR.free}</span><b>${N(cf.free, mk('cf.free'))}</b></div>
      </div>
      <table class="tbl tbl-compact"><tbody>
        ${Object.keys(a).map(k => `<tr><td>${names[k]}</td><td class="num">${F(s, `profile.accounts.${k}`, a[k])}</td></tr>`).join('')}
        ${debts.map(d => `<tr><td>${$t('card.profile.debt', { name: d.name, n: d.months })}</td><td class="num">−${M(d.monthly * d.months)}</td></tr>`).join('')}
      </tbody><tfoot><tr><td>${PR.total}</td><td class="num">${N(U.sum(Object.values(a)), mk('cf.accounts'))}</td></tr></tfoot></table>
    </div>`;
  };

  return { render, REPEAT, fundParams };
})();
