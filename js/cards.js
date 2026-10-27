/* 小小的我 · Demo —— 对话里的卡片（方案卡、购买清单、现金流、报税清单……）
 * 卡片读的是共享画像的最新数据，所以改了任何数字，卡片会跟着变。
 */
'use strict';

const Cards = (() => {
  const M = n => U.money(n);
  const ML = s => U.monthLabel(s);
  const REPEAT = { none: '', weekly: '每周', monthly: '每月' };
  const A = (t, m, op, arg) => `data-action="card" data-t="${t.id}" data-m="${m.id}" data-op="${op}"${arg != null ? ` data-arg="${U.esc(arg)}"` : ''}`;
  const I = (t, m, op, arg, live) => `data-change="card" data-t="${t.id}" data-m="${m.id}" data-op="${op}"${arg != null ? ` data-arg="${U.esc(arg)}"` : ''}${live ? ' data-live="1"' : ''}`;
  const btn = (label, attrs, cls = '') => `<button type="button" class="btn ${cls}" ${attrs}>${label}</button>`;
  const opts = (obj, cur) => Object.entries(obj).map(([k, v]) => `<option value="${k}"${k === cur ? ' selected' : ''}>${U.esc(v.label)}</option>`).join('');
  const head = (icon, title, extra = '') => `<div class="card-h"><span class="card-i">${icon}</span><b>${title}</b>${extra ? `<span class="card-x">${extra}</span>` : ''}</div>`;
  const val = v => (typeof v === 'number' ? M(v) : U.esc(v));
  const R = {};

  function render(c, t, m) {
    const f = R[c.type];
    if (!f) return '';
    try { return f(c, t, m); } catch (e) { console.error(e); return `<div class="card">卡片出错：${U.esc(e.message)}</div>`; }
  }

  /* ---------- 备用金 ---------- */
  function efNumbers(e) {
    return `<div class="kv3">
      <div><span>目标</span><b>${M(e.target)}</b><small>${e.months} 个月 × ${M(e.necessary)}</small></div>
      <div><span>现在有</span><b>${M(e.current)}</b><small>TFSA 高息储蓄</small></div>
      <div class="kv-hero"><span>缺口</span><b>${M(e.gap)}</b><small>${Engine.doneText(e.doneMonth)}</small></div>
    </div>
    ${Charts.meter(e.pct, 'var(--s1)', '备用金完成度')}
    <div class="meter-cap"><span>已完成 ${Math.round(e.pct * 100)}%</span><span>能撑 ${e.cover.toFixed(1)} 个月必要开销</span></div>
    <ul class="why">${e.reasons.map(r => `<li>${U.esc(r)}</li>`).join('')}</ul>`;
  }
  R.gap = () => {
    const e = Engine.ef(Store.s.profile);
    return `<div class="card">${head('🛟', '你的备用金缺口')}${efNumbers(e)}
      <p class="fine">不是评分，只是一个能补上的数字。按每月存 ${M(e.monthly)} 计算，不计利息。</p></div>`;
  };
  R.ef = (c, t, m) => {
    const p = Store.s.profile, e = Engine.ef(p), st = DATA.PURPOSE.emergency;
    const custom = p.ef.months != null || p.ef.necessary != null;
    return `<div class="card">${head('🛟', '个性化备用金', '改任何一项都会立刻重算')}
      <div class="form-grid">
        <label><span>必要开销 / 月</span><input type="number" min="0" step="100" value="${e.necessary}" ${I(t, m, 'ef-nec')}></label>
        <label><span>收入稳定性</span><select ${I(t, m, 'ef-stab')}>${opts(DATA.STABILITY, p.ef.stability)}</select></label>
        <label><span>家庭责任</span><select ${I(t, m, 'ef-fam')}>${opts(DATA.FAMILY, p.ef.family)}</select></label>
        <label class="span-all"><span>目标月数：<b>${e.months} 个月</b>${e.months === e.recommended ? '（建议值）' : `（建议 ${e.recommended} 个月）`}</span>
          <input type="range" min="1" max="12" step="1" value="${e.months}" ${I(t, m, 'ef-months', null, true)}></label>
      </div>
      ${efNumbers(e)}
      <div class="strategy"><b>按用途放：</b>${U.esc(st.keep)}。${U.esc(st.why)}。</div>
      ${custom ? `<div class="card-actions">${btn('恢复建议值', A(t, m, 'ef-reset'), 'btn-sm btn-ghost')}</div>` : ''}
    </div>`;
  };

  /* ---------- 购买清单：共用同一笔钱 ---------- */
  R.purchases = (c, t, m) => {
    const s = Store.s, items = Engine.ordered(s), sc = Engine.scenarios(s);
    if (!items.length) return `<div class="card">${head('🛒', '购买清单')}<p class="muted">清单是空的。</p>${c.editable ? addRow(t, m) : ''}</div>`;
    const ind = sc.individual, tot = sc.totals, ed = !!c.editable;
    const rows = items.map(it => (ed ? `
      <tr data-k="${it.id}">
        <td>${it.icon} ${U.esc(it.name)}</td>
        <td><input type="number" min="0" step="50" value="${it.price}" ${I(t, m, 'p-price', it.id)} aria-label="${U.esc(it.name)}预算"></td>
        <td><input type="number" min="0" step="5" value="${it.monthly || 0}" ${I(t, m, 'p-monthly', it.id)} aria-label="${U.esc(it.name)}每月后续费用"></td>
        <td><input type="month" value="${it.wantBy}" ${I(t, m, 'p-want', it.id)} aria-label="${U.esc(it.name)}希望时间"></td>
        <td><label class="chk"><input type="checkbox"${it.flexible ? ' checked' : ''} ${I(t, m, 'p-flex', it.id)}>可等</label></td>
        <td>${btn('移除', A(t, m, 'p-drop', it.id), 'btn-xs btn-ghost')}</td>
      </tr>` : `
      <tr data-k="${it.id}">
        <td>${it.icon} ${U.esc(it.name)}${it.why ? `<div class="sub">${U.esc(it.why)}</div>` : ''}</td>
        <td class="num">${M(it.price)}</td>
        <td class="num">${it.monthly ? `+${M(it.monthly)}/月<div class="sub">${U.esc(it.monthlyNote)}</div>` : '—'}</td>
        <td>${ML(it.wantBy)}<div class="sub">${it.flexible ? '不着急' : '日期较固定'}</div></td>
      </tr>`)).join('');
    return `<div class="card card-wide">${head('🛒', '购买清单', '共用同一笔钱')}
      <div class="tbl-wrap"><table class="tbl">
        <thead><tr><th>项目</th><th class="num">预算</th><th class="num">之后每月</th><th>希望</th>${ed ? '<th></th><th></th>' : ''}</tr></thead>
        <tbody>${rows}</tbody>
        <tfoot><tr><td>合计</td><td class="num">${M(tot.oneOff)}</td><td class="num">+${M(tot.monthly)}/月</td><td${ed ? ' colspan="3"' : ''}></td></tr></tfoot>
      </table></div>
      ${ed ? addRow(t, m) : ''}
      <div class="insight">
        <div class="ind"><span>单看每一项：</span>${ind.each.map(x => `<span class="ok-chip ${x.ok ? 'ok' : 'no'}">${x.icon} ${x.ok ? '✓ 买得起' : '✗ 不够'}</span>`).join('')}</div>
        ${ind.short > 0
          ? `<p>但它们用的是<strong>同一笔钱</strong>：到 ${ML(ind.deadline)} 前能用来买东西的大约 ${M(ind.available)}（支票账户可动用 ${M(Math.max(0, Engine.potStart(s.profile)))} + 每月结余），三项合计 ${M(ind.total)}，<strong>差 ${M(ind.short)}</strong>。</p>`
          : `<p>放在一起看也够：到 ${ML(ind.deadline)} 前能用来买东西的大约 ${M(ind.available)}，合计 ${M(ind.total)}。</p>`}
      </div>
      ${ed ? `<div class="card-actions">${btn('重新计算', A(t, m, 'recalc'), 'btn-sm btn-primary')}</div>` : ''}
    </div>`;
  };
  const addRow = (t, m) => `<div class="add-row">
    <input data-new="name" data-keep placeholder="再加一项，比如：新沙发" maxlength="12" aria-label="名称">
    <input data-new="price" data-keep type="number" min="0" step="50" placeholder="预算" aria-label="预算">
    <input data-new="monthly" data-keep type="number" min="0" step="5" placeholder="之后每月" aria-label="之后每月">
    <input data-new="want" data-keep type="month" value="${U.addMonths(DATA.START, 4)}" aria-label="希望时间">
    ${btn('＋ 添加', A(t, m, 'p-add'), 'btn-xs')}
  </div>`;

  /* ---------- 方案对比 ---------- */
  R.scenarios = (c, t, m) => {
    const s = Store.s, sc = Engine.scenarios(s);
    if (!sc) return `<div class="card">${head('🧮', '组合方案对比')}<p class="muted">现在没有待决定的购买。</p></div>`;
    const e = sc.ef, chosen = t.ctx.chosen, locked = !!t.ctx.confirmed;
    const H = DATA.HORIZON;
    const yMax = Math.max(e.target, ...sc.list.flatMap(x => x.series.slice(0, H).map(v => v.ef))) * 1.06;
    const cols = sc.list.map(x => {
      const isRec = sc.rec.id === x.id;
      const tag = isRec ? '<span class="tag tag-coach">推荐</span>' : x.risk === 'high' ? '<span class="tag tag-risk">⚠ 动用备用金</span>' : '';
      const pick = locked
        ? (chosen === x.id ? '<div class="sc-picked">✓ 已选择并保存</div>' : '')
        : btn(chosen === x.id ? '已选这个' : '选这个', A(t, m, 'pick', x.id), `btn-sm${isRec ? ' btn-primary' : ''}`);
      return `<div class="sc risk-${x.risk}${isRec ? ' sc-rec' : ''}${chosen === x.id ? ' sc-on' : ''}" data-k="${x.id}">
        <div class="sc-h"><span class="sc-id">${x.id}</span><b>${x.name}</b>${tag}</div>
        <div class="sc-sub">${U.esc(x.sub)}</div>
        <ul class="sc-tl">${x.items.map(i => `<li><span class="sc-ic">${i.icon}</span><span>${i.month ? ML(i.month) : '3 年内排不上'}${i.reduced ? ` · ${M(i.price)}` : ''}</span>${i.late ? `<em class="late">晚 ${i.late} 个月</em>` : ''}</li>`).join('')}</ul>
        <div class="sc-spark" data-tip="${U.esc(`备用金最低 ${M(x.efMin)}；${Engine.doneText(x.efTargetMonth)}`)}" tabindex="0">${Charts.spark(x.series.slice(0, H).map(v => v.ef), e.target, yMax, { markMin: x.borrowed > 0, aria: `方案${x.id}备用金走势` })}<span>备用金走势</span></div>
        <ul class="sc-pros">${x.pros.map(p => `<li>${U.esc(p)}</li>`).join('')}</ul>
        ${x.cons.length ? `<ul class="sc-cons">${x.cons.map(p => `<li>${U.esc(p)}</li>`).join('')}</ul>` : ''}
        <div class="sc-act">${pick}</div>
      </div>`;
    }).join('');
    return `<div class="card card-wide">${head('🧮', '组合方案对比', `未来 ${H} 个月 · 不计利息`)}
      <div class="sc-grid">${cols}</div>
      <p class="fine">小图是备用金余额，横线是目标 ${M(e.target)}。所有方案里，RESP 每月 ${M(s.profile.alloc.edu)} 都不动。</p>
    </div>`;
  };

  /* ---------- 整体现金流 ---------- */
  R.cashflow = (c, t, m) => {
    const s = Store.s, sc = Engine.scenarios(s), x = sc && sc.list.find(v => v.id === c.sc);
    if (!x) return '';
    const p = s.profile, e = sc.ef, ser = x.series.slice(0, DATA.HORIZON);
    const fund = Math.max(0, Engine.allocation(s).remainder);
    const debt = p.debts.find(d => d.months > 0);
    const subs = x.items.filter(i => i.monthly);
    const markers = [];
    ser.forEach((v, i) => { if (v.events.length) markers.push({ i, key: 'pot', icon: v.events.map(ev => ev.icon).join('') }); });
    const chart = Charts.line(`cf-${m.id}`, {
      labels: ser.map(v => v.month),
      series: [
        { key: 'ef', label: '备用金', color: 'var(--s1)', values: ser.map(v => v.ef) },
        { key: 'pot', label: '购买基金', color: 'var(--s4)', values: ser.map(v => v.pot) },
      ],
      ref: { value: e.target, label: `备用金目标 ${M(e.target)}` },
      markers, events: ser.map(v => v.events),
      aria: `方案${x.id}：未来${DATA.HORIZON}个月备用金和购买基金余额`,
    });
    const rows = [
      ['每月进购买基金', `${M(fund)}${debt ? `；${ML(U.addMonths(DATA.START, debt.months))}${debt.name}还完后 ${M(fund + debt.monthly)}` : ''}`],
      ['备用金', x.efCut ? `${Engine.cutText(x.efCut, p)}，之后恢复每月 ${M(p.alloc.ef)}` : `每月 ${M(p.alloc.ef)} 照常存`],
      ['买完后新增固定支出', subs.length ? `+${M(U.sum(subs, i => i.monthly))}/月（${subs.map(i => i.monthlyNote).join('、')}）` : '无'],
      ['备用金补齐', `${Engine.doneText(x.efTargetMonth)}${x.efDelay ? `（晚 ${x.efDelay} 个月）` : '（不变）'}`],
      ['孩子教育金（RESP）', `每月 ${M(p.alloc.edu)} ✓ 不受影响`],
    ];
    return `<div class="card card-wide">${head('📈', `方案 ${x.id} 的整体现金流`, `未来 ${DATA.HORIZON} 个月`)}
      <div class="legend-row"><span><i class="key-line" style="background:var(--s1)"></i>备用金</span><span><i class="key-line" style="background:var(--s4)"></i>购买基金</span><span><i class="key-ref"></i>备用金目标</span><span class="muted">图标 = 买入月份</span></div>
      <div class="chart-box">${chart}</div>
      <table class="tbl tbl-compact"><tbody>${rows.map(([k, v]) => `<tr><td>${k}</td><td>${U.esc(v)}</td></tr>`).join('')}</tbody></table>
    </div>`;
  };

  /* ---------- 等待确认 ---------- */
  const DONE = { confirmed: '✅ 已确认保存', paused: '⏸ 先暂停了，进度已保存', edit: '✏️ 回去修改了', superseded: '↪︎ 换成了别的方案' };
  R.confirm = (c, t, m) => {
    const s = Store.s, done = c.done;
    let body = '';
    if (c.what === 'purchase') {
      const sc = Engine.scenarios(s), x = sc && sc.list.find(v => v.id === c.sc);
      if (!x) return '';
      body = `<ul class="todo-list">
        <li>按方案 <b>${x.id} · ${x.name}</b> 排期：${x.items.map(i => `${i.icon} ${i.month ? ML(i.month) : '待定'} ${M(i.price)}`).join('　')}</li>
        <li>每月结余里没分配的 ${M(Math.max(0, Engine.allocation(s).remainder))} 自动进「购买基金」（放在 HISA）</li>
        ${x.efCut ? `<li>${Engine.cutText(x.efCut, s.profile)}，${ML(U.addMonths(DATA.START, x.efCut.months))}起恢复</li>` : ''}
        <li>拆成几个小任务，放进右边的任务列表</li>
        <li class="li-input"><span>每月复盘提醒：</span><input type="datetime-local" value="${U.toInput(c.remindAt)}" ${I(t, m, 'remind-at')}${done ? ' disabled' : ''}></li>
      </ul>`;
    } else if (c.what === 'ef') {
      const e = Engine.ef(s.profile);
      body = `<ul class="todo-list">
        <li>备用金目标 <b>${M(e.target)}</b>（${e.months} 个月 × ${M(e.necessary)}）</li>
        <li>每月存 ${M(e.monthly)}，${Engine.doneText(e.doneMonth)}</li>
        <li>存放：${U.esc(DATA.PURPOSE.emergency.keep)}</li>
        <li class="li-input"><span>每月检查提醒：</span><input type="datetime-local" value="${U.toInput(c.remindAt)}" ${I(t, m, 'remind-at')}${done ? ' disabled' : ''}></li>
      </ul>`;
    }
    const actions = done
      ? `<div class="done-line">${DONE[done]}</div>`
      : `<div class="card-actions">${btn('确认保存', A(t, m, 'confirm'), 'btn-sm btn-primary')}${btn('再改改', A(t, m, 'edit'), 'btn-sm')}${btn('先暂停', A(t, m, 'pause'), 'btn-sm btn-ghost')}</div>`;
    return `<div class="card card-confirm${done ? ' is-done' : ''}">${head('⏳', '等待你确认', '确认前不会保存')}${body}${actions}</div>`;
  };

  /* ---------- 调整建议（带“对整个计划的影响”） ---------- */
  R.adjust = (c, t, m) => {
    const done = c.done;
    const show = (v, txt) => (txt != null ? U.esc(txt) : v == null ? '—' : M(v));
    return `<div class="card card-confirm${done ? ' is-done' : ''}">${head('📝', U.esc(c.title || '调整建议'))}
      ${c.changes.length ? `<table class="tbl tbl-compact"><tbody>${c.changes.map(ch => `<tr><td>${U.esc(ch.label)}</td><td class="num">${show(ch.from, ch.fromText)}</td><td class="arrow">→</td><td class="num"><b>${show(ch.to, ch.toText)}</b></td></tr>`).join('')}</tbody></table>` : ''}
      ${c.extra && c.extra.length ? `<ul class="todo-list">${c.extra.map(x => `<li>${U.esc(x)}</li>`).join('')}</ul>` : ''}
      <div class="impact"><div class="impact-h">🔁 对整个计划的影响</div>${c.impact && c.impact.length ? `<ul>${c.impact.map(l => `<li>${U.md(l)}</li>`).join('')}</ul>` : '<p>其他目标都不受影响 ✓</p>'}</div>
      ${done ? `<div class="done-line">${done === 'confirmed' ? '✅ 已调整' : '↩︎ 保持原样'}</div>`
        : `<div class="card-actions">${btn(c.okLabel || '确认调整', A(t, m, 'adjust-ok'), 'btn-sm btn-primary')}${btn('先不改', A(t, m, 'adjust-no'), 'btn-sm btn-ghost')}</div>`}
    </div>`;
  };

  /* ---------- 小步骤（就是右边的任务） ---------- */
  R.steps = (c) => {
    const tasks = c.ids.map(id => Store.s.tasks.find(x => x.id === id)).filter(Boolean);
    return `<div class="card">${head('🪜', '拆成小步骤')}
      <ul class="steps">${tasks.map(k => `<li class="${k.status === 'done' ? 'done' : ''}" data-k="${k.id}">
        <label><input type="checkbox"${k.status === 'done' ? ' checked' : ''} data-action="task-done" data-id="${k.id}"><span>${U.esc(k.title)}</span></label>
        <em>${U.fmtDT(k.due)}${REPEAT[k.repeat] ? ` · ${REPEAT[k.repeat]}` : ''}</em></li>`).join('')}</ul>
    </div>`;
  };

  /* ---------- 月度复盘 ---------- */
  R.review = (c) => {
    const r = Engine.review(Store.s, c.budgets), a = c.alloc;
    const rows = r.rows.map(x => ({ key: x.id, label: x.name, value: x.actual, ref: x.budget, note: x.note }));
    return `<div class="card">${head('📅', `${DATA.REVIEW.label}收支`, `${DATA.REVIEW.txCount} 笔流水 · 示例数据`)}
      <div class="kv3">
        <div><span>日常消费</span><b>${M(r.totalActual)}</b><small>预算 ${M(r.totalBudget)}</small></div>
        <div><span>比预算多</span><b>${M(r.totalActual - r.totalBudget)}</b><small>主要在${U.esc(r.top.name)}</small></div>
        <div><span>长期目标</span><b>3 / 3</b><small>都按时存了</small></div>
      </div>
      ${Charts.hbars(rows)}
      <ul class="goals-done"><li>✓ 备用金 +${M(a.ef)}</li><li>✓ RESP +${M(a.edu)}</li><li>✓ RRSP +${M(a.retire)}</li></ul>
    </div>`;
  };

  /* ---------- 报税：资料清单 ---------- */
  const DOC_ST = { missing: ['缺失', 'st-warn'], pending: ['还没发出', 'st-info'], extracted: ['待核对', 'st-serious'], verified: ['已核对', 'st-good'], na: ['不适用', 'st-muted'] };
  function docRow(d, t, m) {
    const [lab, cls] = DOC_ST[d.status];
    let body = '', acts = '';
    if (d.status === 'extracted') {
      body = `<div class="fields">${d.fields.map(([k, v], i) => (d.editing
        ? `<label><span>${U.esc(k)}</span><input ${typeof v === 'number' ? 'type="number" ' : ''}value="${U.esc(v)}" ${I(t, m, 'doc-field', `${d.id}:${i}`)}></label>`
        : `<div><span>${U.esc(k)}</span><b>${val(v)}</b></div>`)).join('')}</div>`;
      acts = d.editing
        ? btn('保存', A(t, m, 'doc-save', d.id), 'btn-xs btn-primary')
        : btn('核对无误', A(t, m, 'doc-ok', d.id), 'btn-xs btn-primary') + btn('有错，改一下', A(t, m, 'doc-edit', d.id), 'btn-xs btn-ghost');
    } else if (d.status === 'missing') {
      if (d.naNote) body = `<div class="sub">💡 ${U.esc(d.naNote)}</div>`;
      acts = btn('📎 模拟上传', A(t, m, 'doc-up', d.id), 'btn-xs')
        + (d.optional ? btn('不适用', A(t, m, 'doc-na', d.id), 'btn-xs btn-ghost') : '')
        + btn(d.remind ? '已设提醒' : '稍后提醒我', A(t, m, 'doc-remind', d.id) + (d.remind ? ' disabled' : ''), 'btn-xs btn-ghost');
    } else if (d.status === 'pending') {
      body = `<div class="sub">${U.esc(d.expect)}</div>`;
      acts = btn(d.remind ? '已设提醒' : '到时提醒我', A(t, m, 'doc-remind', d.id) + (d.remind ? ' disabled' : ''), 'btn-xs')
        + btn('模拟导入（假设已到 2 月）', A(t, m, 'doc-up', d.id), 'btn-xs btn-ghost');
    } else if (d.status === 'verified' && d.fields) {
      body = `<div class="fields compact">${d.fields.map(([k, v]) => `<div><span>${U.esc(k)}</span><b>${val(v)}</b></div>`).join('')}</div>`;
    }
    return `<li class="doc doc-${d.status}" data-k="${d.id}">
      <div class="doc-h"><span class="st ${cls}">${lab}</span><b>${U.esc(d.name)}</b>${d.optional ? '<em>可选</em>' : ''}</div>
      ${body}${acts ? `<div class="doc-a">${acts}</div>` : ''}</li>`;
  }
  const provName = k => (DATA.PROVINCES.find(p => p[0] === k) || [k, k])[1];
  R.tax = (c, t, m) => {
    const T = Store.s.tax;
    const ready = T.docs.filter(d => d.status === 'verified' || d.status === 'na').length;
    const blocking = T.docs.filter(d => !d.optional && d.status !== 'pending' && d.status !== 'verified' && d.status !== 'na');
    return `<div class="card card-wide">${head('🧾', `${DATA.REGION.taxYear} 税务年度资料`, `${ready}/${T.docs.length} 已就绪${T.province ? ' · ' + provName(T.province) : ''}`)}
      ${Charts.meter(ready / T.docs.length, 'var(--coach)', '资料完成度')}
      <ul class="docs">${T.docs.map(d => docRow(d, t, m)).join('')}</ul>
      <div class="card-actions">${btn(T.drafted ? '再看一遍草稿' : '生成申报草稿', A(t, m, 'draft'), `btn-sm${blocking.length ? '' : ' btn-primary'}`)}${blocking.length ? `<span class="muted small">还差 ${blocking.length} 份必需资料</span>` : ''}</div>
      <p class="fine">加拿大按个人申报：你和伴侣各报各的。${DATA.REGION.taxYear} 年度申报截止 2027 年 4 月 30 日。</p>
    </div>`;
  };
  R.taxDraft = (c, t, m) => {
    const T = Store.s.tax, doc = id => T.docs.find(d => d.id === id);
    const field = (id, k) => { const f = (doc(id).fields || []).find(x => x[0] === k); return f ? f[1] : 0; };
    const ok = id => doc(id).status === 'verified';
    const t4 = ok('t4');
    const est = (id, k) => Math.round(field(id, k) * 1.2);   // 1–10 月 → 全年
    const me = t4 ? field('t4', '我：全年收入') : est('pay1', '截至 10 月累计收入');
    const meTax = t4 ? field('t4', '我：已扣所得税') : est('pay1', '已扣所得税');
    const pa = t4 ? field('t4', '伴侣：全年收入') : est('pay2', '截至 10 月累计收入');
    const paTax = t4 ? field('t4', '伴侣：已扣所得税') : est('pay2', '已扣所得税');
    const src = t4 ? 'T4' : '按工资单估算';
    const checks = [
      '两人都要报税，才能继续领取 CCB 儿童福利金',
      'RRSP 供款在次年前 60 天内（约 2027 年 3 月 1 日前）完成，才能算进 2026 年度（以 CRA 公布为准）',
      '托儿费一般由收入较低的一方申报',
      '医疗费用可以选任意 12 个月，通常放在收入较低的一方',
      '2 月底收到 T4 后，用 CRA「Auto-fill my return」导入，并和草稿逐项核对',
      T.province === 'QC' ? '魁北克：另外向 Revenu Québec 提交省税表 TP-1' : '确认所在省份的抵免项目',
    ];
    const chk = c.checks || {};
    const person = (name, inc, tax, extra) => `<div class="tx-p"><h5>${name}</h5>
      <div><span>就业收入（${src}）</span><b>${M(inc)}</b></div>
      <div><span>已扣所得税</span><b>${M(tax)}</b></div>${extra}</div>`;
    return `<div class="card card-wide">${head('📄', `${DATA.REGION.taxYear} 年度申报草稿`, '草稿 · 未提交')}
      <div class="tx-grid">
        ${person('我', me, meTax, ok('rrsp') ? `<div><span>RRSP 供款扣除</span><b>${M(field('rrsp', '2026 年供款'))}</b></div>` : '<div class="muted"><span>RRSP 供款</span><b>待补收据</b></div>')}
        ${person('伴侣', pa, paTax, ok('care') ? `<div><span>托儿费扣除</span><b>${M(field('care', '全年费用'))}</b></div>` : '<div class="muted"><span>托儿费</span><b>待补收据</b></div>')}
      </div>
      <div class="tx-more">
        ${ok('med') ? `<span>医疗支出 ${M(field('med', '自付金额'))}（建议放在伴侣）</span>` : ''}
        ${ok('don') ? `<span>捐款 ${M(field('don', '捐款金额'))}</span>` : ''}
        ${ok('t5') ? `<span>利息收入 ${M(field('t5', '利息收入'))}</span>` : ''}
      </div>
      <div class="tx-result">应补 / 应退：<b>需要收到 T4、确认省份后才能计算</b>（这一版不计算税额）</div>
      <h5 class="h5">审核清单</h5>
      <ul class="checklist">${checks.map((x, i) => `<li><label><input type="checkbox"${chk[i] ? ' checked' : ''} ${A(t, m, 'chk', i)}><span>${U.esc(x)}</span></label></li>`).join('')}</ul>
      <div class="card-actions"><button type="button" class="btn btn-sm" disabled data-tip="需要先选定申报渠道（NETFILE 认证软件或报税代理），并由你逐项确认；当前 demo 未实现">提交申报</button>
        <span class="muted small">需要选定申报渠道并由你确认；当前 demo 未实现</span></div>
    </div>`;
  };

  /* ---------- 六类规划 ---------- */
  R.category = (c) => {
    const s = Store.s, cat = DATA.CATEGORIES.find(x => x.key === c.key);
    const known = cat.need.filter(([, f]) => f(s)).length;
    return `<div class="card">${head(cat.icon, cat.name, `已了解 ${known}/${cat.need.length}`)}
      <div class="two">
        <div><h5>需要的信息</h5><ul class="need">${cat.need.map(([n, f]) => `<li class="${f(s) ? 'yes' : 'no'}">${f(s) ? '✓' : '○'} ${U.esc(n)}</li>`).join('')}</ul></div>
        <div><h5>能帮你决定</h5><ul class="decide">${cat.decide.map(d => `<li>${U.esc(d)}</li>`).join('')}</ul></div>
      </div>
      ${c.note ? `<div class="strategy">${U.md(c.note)}</div>` : ''}
    </div>`;
  };
  R.six = () => {
    const s = Store.s;
    return `<div class="card card-wide">${head('🧩', '六类规划', '同一个家庭计划')}
      <div class="six">${DATA.CATEGORIES.map(cat => {
        const k = cat.need.filter(([, f]) => f(s)).length;
        return `<button type="button" class="six-i" data-action="open" data-kind="${cat.thread}"><span class="six-ic">${cat.icon}</span><b>${cat.name}</b><em>已了解 ${k}/${cat.need.length}</em>${Charts.meter(k / cat.need.length, 'var(--coach)', `${cat.name}信息完整度`)}</button>`;
      }).join('')}</div>
    </div>`;
  };

  /* ---------- 按用途放钱 ---------- */
  R.strategy = () => {
    const rows = Engine.strategyRows(Store.s);
    return `<div class="card card-wide">${head('🧭', '按用途放钱', '通用原则 · 不推荐具体产品')}
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>这笔钱</th><th>什么时候用</th><th>适合放在</th></tr></thead><tbody>
      ${rows.map(r => `<tr><td><b>${r.name}</b>${r.amount != null ? `<div class="sub">${M(r.amount)}</div>` : ''}</td><td>${U.esc(r.when)}<div class="sub">${U.esc(r.purpose.label)}</div></td><td>${U.esc(r.purpose.keep)}<div class="sub">${U.esc(r.purpose.why)}</div></td></tr>`).join('')}
      </tbody></table></div>
      <p class="fine">只说明账户类型和通用原则，不构成投资建议；账户规则以 CRA 公布为准。</p>
    </div>`;
  };

  /* ---------- 提醒 ---------- */
  R.reminders = () => {
    const list = Store.s.tasks.filter(k => k.status === 'todo').sort((a, b) => a.due.localeCompare(b.due));
    return `<div class="card">${head('📅', '提醒与待办', `${list.length} 个`)}
      ${list.length ? `<ul class="rem">${list.map(k => `<li data-k="${k.id}"><div><b>${U.esc(k.title)}</b><em>${U.fmtDT(k.due)}${REPEAT[k.repeat] ? ' · ' + REPEAT[k.repeat] : ''}</em></div>
        <div class="rem-a">${btn('聊聊', `data-action="task-chat" data-id="${k.id}"`, 'btn-xs')}${btn('延期 1 天', `data-action="task-snooze" data-id="${k.id}"`, 'btn-xs btn-ghost')}${btn('完成', `data-action="task-done" data-id="${k.id}"`, 'btn-xs btn-ghost')}</div></li>`).join('')}</ul>`
        : '<p class="muted">还没有提醒。确认一个方案后，我会帮你设好。</p>'}
      <div class="card-actions">${btn('＋ 新提醒', 'data-action="add-reminder"', 'btn-sm')}${btn('导出到日历（.ics）', 'data-action="export-ics"', 'btn-sm btn-ghost')}</div>
      <p class="fine">提醒保存在这个浏览器里，网页关闭后不会推送；导出到日历后由日历提醒你。</p>
    </div>`;
  };

  /* ---------- 共享财务画像 ---------- */
  R.profile = () => {
    const s = Store.s, p = s.profile, cf = Engine.cashflow(p), a = p.accounts, N = p.accountNames;
    const debts = p.debts.filter(d => d.months > 0);
    return `<div class="card">${head('📊', '共享财务画像', '所有事项都读这一份')}
      <div class="kv3">
        <div><span>每月收入</span><b>${M(cf.income)}</b><small>税后，含 CCB</small></div>
        <div><span>每月支出</span><b>${M(cf.spend)}</b><small>账单 ${M(cf.fixed)} · 日常 ${M(cf.daily)} · 还款 ${M(cf.debt)}</small></div>
        <div class="kv-hero"><span>每月可分配</span><b>${M(cf.free)}</b></div>
      </div>
      <table class="tbl tbl-compact"><tbody>
        ${Object.keys(a).map(k => `<tr><td>${N[k]}</td><td class="num">${M(a[k])}</td></tr>`).join('')}
        ${debts.map(d => `<tr><td>${d.name}（剩 ${d.months} 期）</td><td class="num">−${M(d.monthly * d.months)}</td></tr>`).join('')}
      </tbody><tfoot><tr><td>金融资产合计（不含房产和房贷）</td><td class="num">${M(U.sum(Object.values(a)))}</td></tr></tfoot></table>
    </div>`;
  };

  return { render, REPEAT };
})();
