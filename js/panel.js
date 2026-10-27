/* 小小的我 · Demo —— 右栏：当前计划与任务 */
'use strict';

const Panel = (() => {
  const M = n => U.money(n);
  const LV = { ok: ['✓', 'st-good', '正常'], info: ['i', 'st-info', '提示'], warn: ['!', 'st-warn', '注意'], risk: ['✕', 'st-risk', '冲突'] };

  function profile(s) {
    const p = s.profile, cf = Engine.cashflow(p), a = p.accounts, N = p.accountNames;
    return `<section class="sec" data-k="sec-profile">
      <div class="sec-h"><h3>财务画像</h3><button type="button" class="link" data-action="profile-edit">${UI.profileEdit ? '完成' : '编辑'}</button></div>
      <div class="tiles">
        <div class="tile"><span>每月收入</span><b>${M(cf.income)}</b></div>
        <div class="tile"><span>每月支出</span><b>${M(cf.spend)}</b></div>
        <div class="tile tile-hero"><span>每月可分配</span><b>${M(cf.free)}</b></div>
      </div>
      <div class="breakdown">账单 ${M(cf.fixed)} · 日常 ${M(cf.daily)} · 还款 ${M(cf.debt)} · 税后，含 CCB</div>
      <div class="accts">${Object.keys(a).map(k => `<span><em>${N[k]}</em><b>${M(a[k])}</b></span>`).join('')}
        ${p.debts.filter(d => d.months > 0).map(d => `<span><em>${d.name}（剩 ${d.months} 期）</em><b>−${M(d.monthly * d.months)}</b></span>`).join('')}</div>
      ${UI.profileEdit ? editor(p) : ''}
    </section>`;
  }
  function editor(p) {
    const row = (path, name, v, step = 50) => `<label class="ed-row"><span>${U.esc(name)}</span><input type="number" min="0" step="${step}" value="${v}" data-change="profile" data-path="${path}"></label>`;
    const group = (title, arr, key) => `<div class="ed-g"><h5>${title}</h5>${arr.map((x, i) => row(`${key}.${i}.amount`, x.name, x.amount)).join('')}</div>`;
    return `<div class="editor">
      <p class="fine">改任何一个数字，教练都会重新检查整个计划。</p>
      ${group('收入（每月，税后）', p.income, 'income')}
      ${group('固定账单', p.fixed, 'fixed')}
      ${group('日常消费', p.daily, 'daily')}
      <div class="ed-g"><h5>还款</h5>${p.debts.map((d, i) => row(`debts.${i}.monthly`, `${d.name}（每月）`, d.monthly) + row(`debts.${i}.months`, `${d.name}（剩余期数）`, d.months, 1)).join('')}</div>
      <div class="ed-g"><h5>账户余额</h5>${Object.keys(p.accounts).map(k => row(`accounts.${k}`, p.accountNames[k], p.accounts[k], 100)).join('')}</div>
    </div>`;
  }

  function alloc(s) {
    const a = Engine.allocation(s), p = s.profile;
    const rows = a.items.map(it => {
      const max = it.amount + Math.max(0, a.remainder);
      const slider = it.key === 'fund' ? '<span class="lg-note">= 剩下的钱</span>'
        : `<input type="range" min="0" max="${max}" step="10" value="${it.amount}" data-input="alloc" data-key="${it.key}" aria-label="${it.label}每月存入">`;
      return `<div class="lg-row"><i class="sw-key${it.color ? '' : ' sw-rest'}" style="${it.color ? `background:${it.color}` : ''}"></i><span class="lg-l">${it.label}</span><b class="lg-v">${M(it.amount)}</b>${slider}</div>`;
    }).join('');
    return `<section class="sec" data-k="sec-alloc">
      <div class="sec-h"><h3>每月怎么分</h3><span class="muted small">共 ${M(a.free)} / 月</span></div>
      ${Charts.stack(a.items, { total: Math.max(a.free, a.committed), aria: '每月结余怎么分配' })}
      <div class="legend">${rows}</div>
      ${a.over ? `<div class="alert alert-risk"><span class="st st-risk">✕</span>分配比结余多 ${M(-a.remainder)}：同一笔钱被分了两次。调低一项，或者核对一下收支。</div>` : ''}
      ${s.plan && s.plan.efCut ? `<p class="fine">方案 ${s.plan.scenario}：${Engine.cutText(s.plan.efCut, p)}（11 月起），之后恢复。</p>` : ''}
    </section>`;
  }

  function checks(s) {
    return `<section class="sec" data-k="sec-checks">
      <div class="sec-h"><h3>整体检查</h3><span class="muted small">改了任何一项都会重算</span></div>
      <ul class="checks">${Engine.checks(s).map(c => {
        const [ic, cls, lab] = LV[c.lv];
        return `<li${c.kind ? ` class="clickable" data-action="open" data-kind="${c.kind}" tabindex="0" role="button"` : ''}><span class="st ${cls}" title="${lab}">${ic}</span><span>${U.esc(c.text)}</span></li>`;
      }).join('')}</ul>
    </section>`;
  }

  function goals(s) {
    const g = Engine.goals(s).map(x => `<button type="button" class="goal" data-action="open" data-kind="${x.open}" data-k="g-${x.id}">
      <span class="goal-i">${x.icon}</span>
      <span class="goal-m"><b>${x.name}</b><em>${U.esc(x.sub)}</em>${x.target ? Charts.meter(x.saved / x.target, x.color, `${x.name}进度`) : ''}</span>
      <span class="goal-v">${M(x.saved)}${x.target ? `<em>/ ${M(x.target)}</em>` : ''}</span>
    </button>`).join('');
    const ps = s.purchases.filter(p => p.status !== 'dropped').map(p => `<button type="button" class="goal goal-p" data-action="open" data-kind="purchase" data-focus="${p.id}" data-k="p-${p.id}">
      <span class="goal-i">${p.icon}</span>
      <span class="goal-m"><b>${U.esc(p.name)}</b><em>${p.bought ? '已买到 ✓' : p.status === 'planned' ? `已计划 · ${U.monthLabel(p.plannedMonth)}` : `意向 · 希望 ${U.monthLabel(p.wantBy)}`}${p.monthly ? ` · 之后 +${M(p.monthly)}/月` : ''}</em></span>
      <span class="goal-v">${M(p.plannedPrice ?? p.price)}</span>
    </button>`).join('');
    return `<section class="sec" data-k="sec-goals">
      <div class="sec-h"><h3>目标与心愿</h3></div>
      <div class="goals">${g}</div>
      <h4 class="sub-h">购买意向 <span class="muted small">共用购买基金${s.plan ? ` · 方案 ${s.plan.scenario}` : ''}</span></h4>
      <div class="goals">${ps || '<p class="empty">没有购买意向</p>'}</div>
    </section>`;
  }

  function tasks(s) {
    const todo = s.tasks.filter(k => k.status === 'todo').sort((a, b) => a.due.localeCompare(b.due));
    const done = s.tasks.filter(k => k.status === 'done');
    const now = Date.now();
    const row = k => {
      const h = k.history || [];
      const sn = h.filter(x => x.a === 'snooze').length, dn = h.filter(x => x.a === 'done').length;
      const overdue = k.status === 'todo' && new Date(k.due).getTime() < now;
      const meta = [`${k.kind === 'reminder' ? '⏰' : '🗓'} ${U.fmtDT(k.due)}`, Cards.REPEAT[k.repeat], sn ? `延期 ${sn} 次` : '', dn && k.repeat !== 'none' ? `完成 ${dn} 次` : ''].filter(Boolean).join(' · ');
      return `<li class="task${k.status === 'done' ? ' done' : ''}${overdue ? ' overdue' : ''}" data-k="${k.id}">
        <input type="checkbox"${k.status === 'done' ? ' checked' : ''} data-action="task-done" data-id="${k.id}" aria-label="完成：${U.esc(k.title)}">
        <div class="task-m"><b>${U.esc(k.title)}</b><em>${meta}</em></div>
        ${k.status === 'todo' ? `<button type="button" class="icon-btn" data-action="task-snooze" data-id="${k.id}" data-tip="延期 1 天" aria-label="延期 1 天">⏭</button><button type="button" class="icon-btn" data-action="task-chat" data-id="${k.id}" data-tip="和教练聊聊" aria-label="和教练聊聊">💬</button>` : ''}
      </li>`;
    };
    return `<section class="sec" data-k="sec-tasks">
      <div class="sec-h"><h3>任务与提醒</h3><div class="sec-acts"><button type="button" class="link" data-action="add-reminder">＋ 提醒</button><button type="button" class="link" data-action="export-ics"${todo.length ? '' : ' disabled'}>导出日历</button></div></div>
      ${todo.length ? `<ul class="tasks">${todo.map(row).join('')}</ul>` : '<p class="empty">还没有任务。确认一个方案后，教练会把它拆成小步骤放在这里。</p>'}
      ${done.length ? `<button type="button" class="link small" data-action="toggle-done">${UI.showDone ? '收起' : '显示'}已完成（${done.length}）</button>${UI.showDone ? `<ul class="tasks">${done.map(row).join('')}</ul>` : ''}` : ''}
      <p class="fine">提醒保存在这个浏览器里：网页开着时会弹出，关掉后不会推送；可以导出到日历。</p>
    </section>`;
  }

  function six(s) {
    return `<section class="sec" data-k="sec-six">
      <div class="sec-h"><h3>六类规划</h3><span class="muted small">同一个家庭计划</span></div>
      <div class="six six-sm">${DATA.CATEGORIES.map(cat => {
        const k = cat.need.filter(([, f]) => f(s)).length;
        return `<button type="button" class="six-i" data-action="open" data-kind="${cat.thread}"><span class="six-ic">${cat.icon}</span><b>${cat.name}</b><em>${k}/${cat.need.length}</em>${Charts.meter(k / cat.need.length, 'var(--coach)', `${cat.name}信息完整度`)}</button>`;
      }).join('')}</div>
    </section>`;
  }

  const foot = () => `<p class="boundary">这是虚构数据的交互原型：计算和积分会运行；教练文案按规则生成，没有连接真实 AI、银行或 CRA。时间估算不计利息、投资收益和通胀。金额单位：加元。</p>`;

  function render(s) {
    return profile(s) + alloc(s) + checks(s) + goals(s) + tasks(s) + six(s) + foot();
  }

  return { render };
})();
