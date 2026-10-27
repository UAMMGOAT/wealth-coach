/* 小小的我 · Demo —— AI 教练（规则版）
 * 一个教练、多个“事项”：每个事项保留自己的进度，共享同一份财务画像和预算。
 * 每次回答都标出它做了哪几步：读取画像 → 补问 → 计算/资料 → 检查冲突 → 调整方案 → 等待确认 → 保存与复盘。
 * 文案按规则生成，没有连接真实 AI。
 */
'use strict';

const Coach = (() => {
  const S = () => Store.s;
  const T = id => Store.s.threads[id];
  const M = n => U.money(n);
  const ML = s => U.monthLabel(s);
  const queues = {};
  let lastSnap = null;

  /* =================== 事项与消息 =================== */
  function ensure(kind) {
    if (T(kind)) return false;
    Store.set(s => { s.threads[kind] = DATA.newThread(kind); s.threadOrder.push(kind); });
    return true;
  }
  function delay(m) {
    return m.card ? 650 : U.clamp(240 + (m.text || '').length * 9, 420, 950);
  }
  // 依次发出消息；教练的消息前面有“正在输入”
  function post(tid, list) {
    list = (Array.isArray(list) ? list : [list]).filter(Boolean);
    const run = async () => {
      for (const m of list) {
        const role = m.role || 'coach';
        if (role === 'coach') {
          Store.set(s => { s.threads[tid].typing = true; });
          await U.wait(delay(m));
        }
        Store.set(s => {
          const t = s.threads[tid];
          const { after, stage, status, ...rest } = m;
          t.typing = false;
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
    const created = ensure(kind);
    Store.set(s => { s.active = kind; s.threads[kind].unread = 0; });
    App.showTab('coach');
    const t = T(kind), f = flowOf(t);
    if (o.userText) say(kind, o.userText);
    if (created) f.start(t, o);
    else if (o.focus && f.focus) f.focus(t, o);
    else if (o.then && f.act) f.act(t, o.then, o.arg);   // 直接交给该事项自己的流程，避免绕回全局动作
    else if (o.userText) (f.resume || resume)(t, o.userText);
  }
  function switchTo(id) {
    if (!T(id)) return;
    Store.set(s => { s.active = id; s.threads[id].unread = 0; });
  }
  function resume(t) {
    const last = [...t.messages].reverse().find(m => m.role === 'coach' && m.chips && m.chips.length);
    if (last && last.chipsDone == null) return post(t.id, { text: '我们接着上次的进度 👆 选一个继续就好。' });
    post(t.id, { text: '我们接着聊。想看什么？', chips: hubChips() });
  }

  /* =================== 输入：文字、快捷选项、卡片 =================== */
  const INTENTS = [
    ['overview', /总览|首页|主页/g],
    ['review', /这个月|本月|上个月|月度|复盘|花了多少|花销|消费|最近怎么样/g],
    ['purchase', /买|电脑|笔记本|旅行|旅游|度假|扫地|机器人|心愿/g],
    ['tax', /报税|税|申报|T4|NETFILE/gi],
    ['emergency', /备用金|应急|紧急|突发|失业|安全垫/g],
    ['cat-retire', /退休|养老|RRSP|CPP|OAS/gi],
    ['cat-edu', /教育|学费|上学|大学|RESP|CESG/gi],
    ['cat-protect', /保险|保障|重疾|寿险/g],
    ['cat-estate', /传承|遗嘱|继承|受益人/g],
    ['cat-invest', /投资|基金|股票|理财|收益|波动|TFSA/gi],
    ['six', /六类|规划/g],
    ['reminders', /提醒|日历|待办|闹钟/g],
    ['profile', /画像|净资产|资产|存款|财务状况|有多少钱|收入/g],
    ['strategy', /放在哪|放哪|怎么放/g],
    ['hesitate', /犹豫|纠结|要不要|该不该/g],
    ['greet', /^(你好|您好|嗨|哈喽|hi|hello|在吗)/gi],
    ['thanks', /谢谢|感谢|thanks|thx/gi],
  ];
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
  const HUB = ['这个月怎么样？', '电脑、旅行、扫地机器人能一起买吗？', '帮我准备今年报税', '我的备用金该存多少？'];
  const hubChips = () => HUB.map(x => ({ label: x, act: 'ask', arg: x })).concat([{ label: '看看六类规划', act: 'six' }]);

  function text(raw, o = {}) {
    const txt = String(raw).trim();
    if (!txt) return;
    const t = T(S().active), f = flowOf(t);
    if (o.echo !== false) say(t.id, txt);
    if (t.ctx.awaiting && f.awaiting && f.awaiting(t, txt)) return;
    if (f.text && f.text(t, txt)) return;
    const intent = detect(txt, t.kind);
    if (!intent) return post(t.id, { text: `这句我还接不住（演示版的${DATA.COACH}是按规则回答的）。可以试试：`, chips: hubChips() });
    if (GLOBAL_INTENT[intent]) return GLOBAL_INTENT[intent](t, txt);
    if (intent === t.kind) return (f.resume || resume)(t, txt);
    note(t.id, `→ 这件事放到「${titleOf(T(intent) || { kind: intent, ...DATA.KINDS[intent] })}」里聊，进度会一直保存在那里`);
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
    if (GLOBAL[a]) return GLOBAL[a](t, arg);
    const f = flowOf(t);
    if (f.act) f.act(t, a, arg);
  }
  function cardOp(el) {
    const t = T(el.dataset.t), m = t && t.messages.find(x => x.id === el.dataset.m);
    if (!m) return;
    const op = el.dataset.op, arg = el.dataset.arg;
    if (op === 'adjust-ok') return adjustOk(t, m);
    if (op === 'adjust-no') { Store.set(() => { m.card.done = 'declined'; t.status = 'active'; }); return post(t.id, { text: '好，保持原样。想改的时候随时说。' }); }
    const f = flowOf(t);
    if (f.card) f.card(t, m, op, arg, el);
  }
  function cardInput(el, live) {
    const t = T(el.dataset.t), m = t && t.messages.find(x => x.id === el.dataset.m);
    if (!m) return;
    const f = flowOf(t);
    if (f.input) f.input(t, m, el.dataset.op, el.dataset.arg, el.type === 'checkbox' ? el.checked : el.value, live);
  }

  /* =================== 通用动作 =================== */
  const GLOBAL = {
    ask: (t, txt) => text(txt, { echo: false }),
    goto: (t, kind) => open(kind),
    noop: () => {},
    keep: t => post(t.id, { text: '好，保持现状。需要时随时回来改。' }),
    hub: t => post(t.id, { text: '还想聊什么？', chips: hubChips() }),
    six: t => post(t.id, { trace: [{ k: 'read', label: '读取画像', detail: '六类规划各自已知的信息' }],
      text: '六类规划放在**同一个家庭计划**里：它们共用每月的结余，改了其中一项，我会重新检查其他几项。点一个开始：', card: { type: 'six' } }),
    reminders: t => showReminders(t.id),
    profile: t => post(t.id, { trace: [{ k: 'read', label: '读取画像', detail: '收入、支出、债务、账户' }],
      text: '这是所有事项共用的那份财务画像。右边「财务画像」里可以直接改数字，改完我会重新检查整个计划。', card: { type: 'profile' } }),
    strategy: t => post(t.id, { trace: [{ k: 'read', label: '读取目标', detail: '每笔钱的用途和用钱时间' }],
      text: '按用途放钱，就是把「什么时候要用」和「能承受多少波动」对上：', card: { type: 'strategy' } }),
    compare: () => open('purchase', { then: 'compare' }),
    remind: (t, o) => {
      App.addTask({ title: o.title, due: o.due, kind: 'reminder', thread: t.id, group: o.group || null });
      post(t.id, { text: `好，${U.fmtDT(o.due)} 提醒你：「${o.title}」。右边的任务里能看到，也能导出到日历。` });
    },
    task_now: (t, id) => taskNow(t, id),
    task_snooze: (t, id) => { App.snoozeTask(id); post(t.id, { text: '好，延期 1 天，我记下了。如果总是拖，我们可以聊聊是什么卡住了。' }); },
    task_done: (t, id) => { App.completeTask(id); post(t.id, { text: '完成 🎉 我记下了。' }); },
    task_block: (t, id) => post(t.id, { text: '是什么卡住了？', chips: [
      { label: '没时间', act: 'block', arg: { id, why: 'time' } },
      { label: '还没想好怎么做', act: 'block', arg: { id, why: 'how' } },
      { label: '其实不想做了', act: 'block', arg: { id, why: 'drop' } },
    ] }),
    block: (t, o) => {
      const k = S().tasks.find(x => x.id === o.id);
      if (!k) return;
      if (o.why === 'time') { App.snoozeTask(k.id, 3); return post(t.id, { text: `那就把它变小：先花 10 分钟做第一步就算完成。我把「${k.title}」挪到 3 天后，到时只做 10 分钟。` }); }
      if (o.why === 'how') return post(t.id, { text: '没想好很正常。我们先把它拆开：第一步只要「列出要比较的 2 个选项」。要回到相关的事项里一起看吗？', chips: [{ label: '好，一起看', act: 'task_now', arg: k.id }, { label: '先不用', act: 'keep' }] });
      Store.set(s => { const kk = s.tasks.find(x => x.id === k.id); kk.status = 'done'; kk.history.push({ a: 'dropped', at: new Date().toISOString() }); });
      post(t.id, { text: `好，「${k.title}」先划掉了，我记下了原因。计划本来就该跟着你的生活调整。` });
    },
  };
  const GLOBAL_INTENT = {
    six: t => GLOBAL.six(t),
    reminders: t => GLOBAL.reminders(t),
    profile: t => GLOBAL.profile(t),
    strategy: t => GLOBAL.strategy(t),
    greet: t => post(t.id, { text: `你好！我是${DATA.COACH}。今天想聊点什么？`, chips: hubChips() }),
    thanks: t => post(t.id, { text: '不客气～有需要随时叫我。' }),
    hesitate: t => post(t.id, { text: '说说是哪件事让你犹豫？我们一起拆开看。', chips: [{ label: '要不要买东西', act: 'goto', arg: 'purchase' }, { label: '备用金存多少', act: 'goto', arg: 'emergency' }, { label: '别的事', act: 'hub' }] }),
  };

  function showReminders(tid) {
    const t = T(tid || S().active);
    open(t.id);
    post(t.id, { text: '这是你现在的提醒和待办。时间都能改，完成或延期我都会记下来。', card: { type: 'reminders' } });
  }
  function discussTask(id) {
    const k = S().tasks.find(x => x.id === id);
    if (!k) return;
    const kind = k.thread && DATA.KINDS[k.thread] ? k.thread : 'overview';
    open(kind);
    const snoozed = (k.history || []).filter(h => h.a === 'snooze').length;
    post(kind, { text: `📅 关于「**${k.title}**」（${U.fmtDT(k.due)}${snoozed ? `，已经延期 ${snoozed} 次` : ''}）。现在处理，还是改个时间？`, chips: [
      { label: '现在就做', act: 'task_now', arg: id },
      { label: '延期 1 天', act: 'task_snooze', arg: id },
      { label: '标记完成', act: 'task_done', arg: id },
      snoozed ? { label: '说说阻碍', act: 'task_block', arg: id } : null,
    ].filter(Boolean) });
  }
  function taskNow(t, id) {
    const k = S().tasks.find(x => x.id === id);
    if (!k) return;
    if (k.group === 'purchase-plan') return open('purchase', { then: 'compare' });
    if (k.group === 'review') return open('review', { then: 'restart' });
    if (k.group === 'tax') return open('tax', { then: 'show' });
    if (k.group === 'ef') return open('emergency', { then: 'show' });
    post(t.id, { text: '好，去做吧！完成后在右边打个勾，我会记下来。' });
  }

  /* =================== 重新检查整个计划 =================== */
  function resnap() { lastSnap = Engine.snapshot(S()); }
  function recheck(o = {}) {
    const s = S(), now = Engine.snapshot(s), prev = lastSnap;
    lastSnap = now;
    if (!prev) return;
    const lines = Engine.diff(prev, now, s);
    if (!lines.length && !o.force) return;
    if (now.edu === prev.edu && s.profile.alloc.edu > 0) lines.push('RESP 教育金照常存 ✓');
    const moved = Object.keys(now.items).some(id => prev.items[id] !== now.items[id]);
    post(o.tid || s.active, {
      trace: [{ k: 'recheck', label: '重新检查整个计划', detail: o.reason || '画像有变化' }],
      text: (o.intro ? o.intro + '\n' : '') + lines.map(l => '· ' + l).join('\n'),
      chips: moved ? [{ label: '重新比较方案', act: 'compare' }, { label: '知道了', act: 'noop' }] : undefined,
    });
  }
  const recheckSoon = U.debounce(o => recheck(o), 900);

  function adjustOk(t, m) {
    const c = m.card;
    if (c.done) return;
    Store.set(s => { c.done = 'confirmed'; Engine.applyChanges(s, c.changes); t.status = 'saved'; t.stage = 6; });
    if (c.group === 'review') {
      const ids = [App.addTask({ title: '11 月复盘：看看调整有没有用', due: U.dateAt('2026-11', 28, 20), repeat: 'monthly', kind: 'reminder', thread: 'review', group: 'review' })];
      if (c.weekly) ids.push(App.addTask({ title: '1 分钟消费小结', due: U.dateAt('2026-11', 1, 20), repeat: 'weekly', kind: 'reminder', thread: 'review', group: 'review' }));
      Store.set(s => { s.review.done = true; });
      App.points(20, '完成 10 月复盘', 'review-oct');
      post(t.id, { text: '调整好了 ✅ 下次复盘时，我们看看这样改有没有用：', card: { type: 'steps', ids }, stage: 6, status: 'saved' });
    } else if (c.group === 'ef') {
      App.points(30, '确认备用金方案', 'confirm-ef');
      post(t.id, { text: '改好了 ✅', stage: 6, status: 'saved' });
    } else if (c.group === 'cat') {
      post(t.id, { text: '改好了 ✅', stage: 6, status: 'saved' });
    }
    recheck({ tid: t.id, force: true, reason: '确认了调整', intro: '我重新检查了整个计划：' });
  }

  /* =================== 总览 + 开场 3 问 =================== */
  const OB = {
    q1(t) {
      const nec = Engine.cashflow(S().profile).necessaryCalc;
      post(t.id, [
        { text: `你好，我是${DATA.COACH}，你的财务教练 👋\n先问 **3 个小问题**，一分钟就好。我不打分，只帮你看清楚缺口在哪。`, stage: 0 },
        { text: '**① 每个月必须花的钱，大概多少？**\n房贷房租、账单、买菜、还款这些省不掉的。（金额按加元）', stage: 1, chips: [
          { label: '约 $4,500', act: 'ob_nec', arg: 4500 },
          { label: `约 ${M(nec)}（按示例账单估算）`, act: 'ob_nec', arg: nec },
          { label: '约 $7,500', act: 'ob_nec', arg: 7500 },
          { label: '我自己输入', act: 'ob_custom' },
          { label: '跳过，直接看示例', act: 'ob_skip' },
        ] },
      ]);
    },
    setNec(t, v) {
      Store.set(s => { s.profile.ef.necessary = v === Engine.cashflow(s.profile).necessaryCalc ? null : v; t.ctx.awaiting = null; });
      post(t.id, [
        { text: `记下了：每月 **${M(v)}** 是你的「生活底线」。备用金就是用来守住它的。`, stage: 1 },
        { text: '**② 你们的收入稳定吗？**', chips: Object.entries(DATA.STABILITY).map(([k, v2]) => ({ label: v2.label, act: 'ob_stab', arg: k })) },
      ]);
    },
    setStab(t, k) {
      Store.set(s => { s.profile.ef.stability = k; });
      const fb = { stable: '稳定的收入是很好的底子，备用金可以从 3 个月起步。', variable: '收入有起伏的话，多留 1 个月缓冲会安心很多。', volatile: '收入波动大时，备用金就是你的「减震器」，我按 6 个月起步来算。' }[k];
      post(t.id, [
        { text: fb },
        { text: '**③ 家里有人要靠你照顾吗？**', chips: Object.entries(DATA.FAMILY).map(([kk, v]) => ({ label: v.label, act: 'ob_fam', arg: kk })) },
      ]);
    },
    setFam(t, k) {
      Store.set(s => { s.profile.ef.family = k; });
      const fb = { self: '明白，只考虑你自己的话，不需要额外加月数。', kids: '有家人要照顾，我会多留 1 个月的缓冲。', sole: '家里主要靠你的收入，责任更重，我会多留 2 个月。' }[k];
      post(t.id, { text: fb });
      OB.finish(t, false);
    },
    finish(t, skipped) {
      const e = Engine.ef(S().profile);
      Store.set(s => { s.onboarded = true; });
      post(t.id, [
        { trace: [{ k: 'read', label: '读取画像', detail: `备用金账户 ${M(e.current)} · 每月存 ${M(e.monthly)}` }, { k: 'calc', label: '计算', detail: `${e.months} 个月 × ${M(e.necessary)}` }],
          text: `${skipped ? '好，先用示例数据。' : ''}这是你的备用金缺口 👇`, card: { type: 'gap' }, stage: 2,
          after: () => { if (!skipped) App.points(20, '完成开场 3 个问题', 'onboard'); } },
        { text: '接下来可以直接跟我说你在想的事，或者点左边房间里的东西。比如：', chips: hubChips() },
      ]);
    },
  };
  const OV = {
    start(t) { S().onboarded ? post(t.id, { text: `欢迎回来！想聊点什么？`, chips: hubChips() }) : OB.q1(t); },
    act(t, a, arg) {
      if (a === 'ob_nec') return OB.setNec(t, arg);
      if (a === 'ob_custom') { Store.set(() => { t.ctx.awaiting = 'nec'; }); return post(t.id, { text: '好，直接在下面输入金额就行，比如 **6000** 或 **6k**。' }); }
      if (a === 'ob_stab') return OB.setStab(t, arg);
      if (a === 'ob_fam') return OB.setFam(t, arg);
      if (a === 'ob_skip') { Store.set(() => { t.ctx.awaiting = null; }); return OB.finish(t, true); }
    },
    awaiting(t, txt) {
      if (t.ctx.awaiting !== 'nec') return false;
      const v = U.parseAmount(txt);
      if (!v || v < 300 || v > 100000) { post(t.id, { text: '没看懂这个数字，再试一次？比如 6000' }); return true; }
      OB.setNec(t, v);
      return true;
    },
    resume(t) { post(t.id, { text: '想聊点什么？', chips: hubChips() }); },
  };

  /* =================== 多项购买 =================== */
  function focusLine(it) {
    const price = it.plannedPrice ?? it.price;
    const when = it.bought ? '已经买到了 🎉' : it.status === 'planned' ? `已排在 **${ML(it.plannedMonth)}**` : `希望 ${ML(it.wantBy)}${it.flexible ? '左右，不着急' : '前买到'}`;
    return `**${it.icon} ${it.name}**：${M(price)}${it.monthly ? `，之后每月还有 ${M(it.monthly)}（${it.monthlyNote}）` : ''}；${when}。${it.why ? `\n你说过：「${it.why}」` : ''}`;
  }
  function urgencyChips(s) {
    const fixed = Engine.ordered(s).filter(i => !i.flexible).slice(0, 2);
    return fixed.map(i => ({ label: `${i.icon} ${i.name}最急`, act: 'urgency', arg: i.id }))
      .concat([{ label: '都可以等等', act: 'urgency', arg: 'wait' }, { label: '我还在犹豫', act: 'hesitate' }]);
  }
  function setUrgency(arg) {
    Store.set(s => {
      s.urgency = arg;
      if (arg !== 'wait') s.priority = [arg, ...s.priority.filter(x => x !== arg)];
    });
  }
  const ALT_REASON = { B: '不想降预算、也不想动备用金', C: '不想改变备用金的节奏', D: '更在意原预算和原配置' };
  function costText(x) {
    if (x.reduced.length) return x.reduced.map(i => `${i.name}${i.cheaperNote || '降一档'}`).join('、');
    if (x.efCut) return `${Engine.cutText(x.efCut, S().profile)}，备用金${x.efDelay ? `晚 ${x.efDelay} 个月补齐` : '补齐时间不变'}`;
    if (x.late.length) return x.late.map(i => `${i.name}推迟到 ${ML(i.month)}`).join('、');
    return (x.cons[0] || '').replace(/（.*?）/g, '');
  }
  function recText(sc) {
    const by = id => sc.list.find(x => x.id === id);
    const r = by(sc.rec.id), alt = sc.rec.alt && by(sc.rec.alt), A = by('A');
    let s = `**我的建议是 ${r.id} · ${r.name}**：${sc.rec.why}`;
    if (alt) s += `\n如果你${ALT_REASON[alt.id] || '更喜欢它'}，**${alt.id} · ${alt.name}** 也可以，代价是${costText(alt)}。`;
    if (A && A.borrowed > 0 && r.id !== 'A') s += `\n不推荐 A：一起买要从备用金取出 ${M(A.borrowed)}，只剩约 ${(A.efMin / sc.ef.necessary).toFixed(1)} 个月开销。`;
    return s + '\n最后由你决定，选哪个我都照做。';
  }
  function chooseChips(sc) {
    return [
      { label: `就选 ${sc.rec.id}`, act: 'choose', arg: sc.rec.id },
      sc.rec.alt ? { label: `我更想要 ${sc.rec.alt}`, act: 'choose', arg: sc.rec.alt } : null,
      { label: '我还在犹豫', act: 'hesitate' },
      { label: '改一下预算', act: 'edit_budget' },
    ].filter(Boolean);
  }
  function compare(t, o = {}) {
    const s = S(), sc = Engine.scenarios(s);
    if (!sc) return post(t.id, { text: '现在没有待决定的购买了。想加一项的话，点「改一下预算」就能添加。', chips: [{ label: '改一下预算', act: 'edit_budget' }, { label: '回到总览', act: 'goto', arg: 'overview' }] });
    const A = sc.list.find(x => x.id === 'A');
    Store.set(() => { t.ctx.compared = true; t.ctx.chosen = null; t.ctx.confirmed = false; t.status = 'active'; });
    post(t.id, [
      { trace: [
          { k: 'calc', label: '计算', detail: `${sc.list.length} 种方案 × 未来 ${DATA.HORIZON} 个月现金流` },
          A && A.borrowed > 0 ? { k: 'warn', label: '检查冲突', detail: `「一起买」要从备用金取出 ${M(A.borrowed)}` } : { k: 'ok', label: '检查冲突', detail: '一起买也不用动备用金' },
          { k: 'ok', label: '守住承诺', detail: `RESP 每月 ${M(s.profile.alloc.edu)} 在所有方案里都不动` },
        ],
        text: o.reason === 'edit' ? '按新的数字，我重新算了一遍：' : `我算了 ${sc.list.length} 种方案，放在一起比一比：`, card: { type: 'scenarios' }, stage: 3 },
      { text: recText(sc), chips: chooseChips(sc), stage: 4 },
    ]);
  }
  function choose(t, id) {
    const s = S(), sc = Engine.scenarios(s), x = sc && sc.list.find(v => v.id === id);
    if (!x) return post(t.id, { text: `现在没有方案 ${id}。`, chips: [{ label: '重新比较方案', act: 'compare' }] });
    Store.set(() => {
      t.ctx.chosen = id;
      t.status = 'waiting';
      t.messages.forEach(mm => { if (mm.card && mm.card.type === 'confirm' && !mm.card.done) mm.card.done = 'superseded'; });
    });
    const warn = x.risk === 'high' ? `\n⚠️ 提醒一句：这个方案会让备用金降到 ${M(x.efMin)}，这期间有突发开销会很吃紧。你确定的话我也照做——这是你的选择。` : '';
    post(t.id, [
      { trace: [{ k: 'plan', label: '调整方案', detail: `按方案 ${id} 排期` }, { k: 'recheck', label: '重新检查', detail: '备用金 · RESP · RRSP · 每月分配' }],
        text: `好，按方案 **${id} · ${x.name}**，整体现金流会这样变：${warn}`, card: { type: 'cashflow', sc: id }, stage: 4 },
      { text: '确认前再看一眼我要保存的内容，复盘时间可以改：', card: { type: 'confirm', what: 'purchase', sc: id, remindAt: U.dateAt('2026-12', 1, 20) }, stage: 5, status: 'waiting' },
    ]);
  }
  function confirmPurchase(t, m) {
    const s = S(), sc = Engine.scenarios(s), x = sc && sc.list.find(v => v.id === m.card.sc);
    if (!x || m.card.done) return;
    const fund = Math.max(0, Engine.allocation(s).remainder);
    Store.set(st => {
      m.card.done = 'confirmed';
      st.plan = { scenario: x.id, name: x.name, mode: x.mode, prices: x.prices, efCut: x.efCut, sched: x.sched, confirmedAt: new Date().toISOString() };
      st.purchases.forEach(p => { const i = x.items.find(v => v.id === p.id); if (i) { p.status = 'planned'; p.plannedMonth = i.month; p.plannedPrice = i.price; } });
      st.tasks = st.tasks.filter(k => k.group !== 'purchase-plan' || k.status === 'done');
      t.ctx.confirmed = true;
    });
    const ids = [];
    ids.push(App.addTask({ title: `设置每月自动转入「购买基金」${M(fund)}（HISA）`, due: U.dateAt(DATA.START, 5), thread: 'purchase', group: 'purchase-plan' }));
    x.items.forEach((i, k) => {
      if (!i.month) return;
      if (k === 0 && !i.flexible) ids.push(App.addTask({ title: `比价${i.name}，选定型号（≤ ${M(i.price)}）`, due: U.dateAt(U.addMonths(i.month, -1), 20), thread: 'purchase', group: 'purchase-plan' }));
      ids.push(App.addTask({ title: `${i.icon} 买${i.name}（${M(i.price)}${i.reduced ? '，' + i.cheaperNote : ''}）`, due: U.dateAt(i.month, 10), thread: 'purchase', group: 'purchase-plan', link: { purchase: i.id } }));
    });
    if (x.efCut) ids.push(App.addTask({ title: `备用金恢复每月存 ${M(s.profile.alloc.ef)}`, due: U.dateAt(U.addMonths(DATA.START, x.efCut.months), 1), thread: 'emergency', group: 'purchase-plan' }));
    ids.push(App.addTask({ title: '购买计划月度复盘', due: m.card.remindAt, repeat: 'monthly', kind: 'reminder', thread: 'purchase', group: 'purchase-plan' }));
    resnap();
    post(t.id, [
      { trace: [{ k: 'save', label: '保存任务与复盘', detail: `${ids.length} 个任务 · 每月复盘一次` }],
        text: '已保存 ✅ 我把它拆成了几个小步骤，放进右边的任务里了：', card: { type: 'steps', ids }, stage: 6, status: 'saved',
        after: () => App.points(30, '确认购买方案', 'confirm-purchase') },
      { text: `另外，**按用途放钱**：购买基金几个月内就要用完，适合放在${DATA.PURPOSE.short.keep}，不建议为了多一点收益放进会波动的投资。（通用原则，不针对具体产品）`,
        chips: [{ label: '看所有目标的存放方式', act: 'strategy' }, { label: '回到总览', act: 'goto', arg: 'overview' }] },
    ]);
  }
  function hesitate(t) {
    post(t.id, { text: '犹豫很正常，说明你在认真对待这笔钱。是什么让你犹豫？', stage: 1, chips: [
      { label: '怕动到备用金', act: 'hes', arg: 'ef' },
      { label: '不确定是不是真的需要', act: 'hes', arg: 'need' },
      { label: '担心之后还有大开销', act: 'hes', arg: 'future' },
      { label: '想等黑五或节礼日降价', act: 'hes', arg: 'sale' },
    ] });
  }
  function hesitation(t, k) {
    const s = S(), sc = Engine.scenarios(s);
    if (k === 'ef') {
      const D = sc && sc.list.find(x => x.id === 'D');
      return post(t.id, { text: `那我们把底线说清楚：只有 **A** 会把备用金取出来；**B、C** 完全不碰备用金${D ? `；**D** 只是${Engine.cutText(D.efCut, s.profile)}，不取出` : ''}。\n所以只要不选 A，你的安全垫都在。`,
        chips: [{ label: '再看看方案', act: 'compare' }, { label: '那就选 C', act: 'choose', arg: 'C' }] });
    }
    if (k === 'need') {
      return post(t.id, { text: '试试「7 天冷静期」：先把它留在心愿墙上，7 天后我提醒你再决定。到时还想要，说明是真需要。\n要给哪一项设冷静期？',
        chips: Engine.ordered(s).map(i => ({ label: `${i.icon} ${i.name}`, act: 'cooloff', arg: i.id })).concat([{ label: '其实都需要', act: 'compare' }]) });
    }
    if (k === 'future') {
      const debt = s.profile.debts.find(d => d.months > 0);
      return post(t.id, { text: `已知的大开销我都算进去了：${debt ? `${debt.name}还剩 ${debt.months} 期，${ML(U.addMonths(DATA.START, debt.months))}起每月多出 ${M(debt.monthly)}；` : ''}地税、房屋和汽车保险都在固定账单里。\n如果你知道还有别的（比如换车、装修），告诉我金额和时间，我加进来一起算。`,
        chips: [{ label: '加一项开销', act: 'edit_budget' }, { label: '没有了，继续', act: 'compare' }] });
    }
    return post(t.id, { text: '好主意：黑五（11 月 27 日）和节礼日（12 月 26 日）电子产品和家电常有折扣。\n电脑本来就排在 12 月，正好先比价、等降价。要我 11 月 20 日提醒你开始比价吗？',
      chips: [{ label: '好，提醒我比价', act: 'remind', arg: { title: '开始比价：电脑和扫地机器人（黑五前）', due: U.dateAt('2026-11', 20) } }, { label: '不用了', act: 'compare' }] });
  }
  function cooloff(t, id) {
    const it = S().purchases.find(p => p.id === id);
    if (!it) return;
    const due = U.daysFrom(DATA.NOW, 7);
    App.addTask({ title: `冷静期结束：还想买${it.name}吗？`, due, kind: 'reminder', thread: 'purchase' });
    post(t.id, { text: `好，${U.fmtDT(due)} 提醒你再想想${it.name}。这 7 天它还在心愿墙上，方案照常保留。`,
      chips: [{ label: '先看看方案', act: 'compare' }, { label: '回到总览', act: 'goto', arg: 'overview' }] });
  }
  function drop(t, id) {
    const it = S().purchases.find(p => p.id === id);
    if (!it || it.status === 'dropped') return;
    Store.set(s => { it.status = 'dropped'; s.priority = s.priority.filter(x => x !== id); if (s.plan) delete s.plan.sched[id]; });
    post(t.id, { text: `好，${it.name}先从计划里拿掉了（随时能加回来）。剩下的要重新算一下吗？`,
      chips: [{ label: '重新比较方案', act: 'compare' }, { label: `把${it.name}加回来`, act: 'restore', arg: id }] });
    recheck({ tid: t.id, reason: `移除了${it.name}` });
  }
  function restore(t, id) {
    Store.set(s => { const it = s.purchases.find(p => p.id === id); it.status = 'intent'; if (!s.priority.includes(id)) s.priority.push(id); });
    compare(t);
  }
  function addItem(t, el) {
    const row = el.closest('.add-row');
    const get = k => row.querySelector(`[data-new="${k}"]`);
    const name = get('name').value.trim(), price = Number(get('price').value), monthly = Number(get('monthly').value) || 0;
    const want = get('want').value || U.addMonths(DATA.START, 4);
    if (!name || !(price > 0)) { U.toast('先填名字和预算'); return; }
    const id = U.uid('p');
    Store.set(s => {
      s.purchases.push({ id, name, icon: '🎁', price, monthly, monthlyNote: monthly ? '后续费用' : '', wantBy: want, flexible: true, why: '',
        cheaper: { price: Math.round((price * 0.7) / 10) * 10, note: '降一档' }, status: 'intent' });
      s.priority.push(id);
    });
    ['name', 'price', 'monthly'].forEach(k => { get(k).value = ''; });
    U.toast(`🎁 已加入：${name}。点「重新计算」看看影响`);
  }
  function matchItem(s, txt) {
    const map = [['laptop', /电脑|笔记本|laptop|mac/i], ['trip', /旅行|旅游|度假|春假/], ['robot', /扫地|机器人|吸尘/]];
    for (const [id, re] of map) if (re.test(txt)) return s.purchases.find(p => p.id === id && p.status !== 'dropped');
    return s.purchases.find(p => p.status !== 'dropped' && txt.includes(p.name));
  }
  const PU = {
    start(t, o = {}) {
      const s = S(), a = Engine.allocation(s), items = Engine.ordered(s);
      const it = o.focus && s.purchases.find(p => p.id === o.focus);
      const others = it ? items.filter(x => x.id !== it.id).map(x => x.name).join('、') : '';
      const lead = it ? `${focusLine(it)}\n它和${others || '其他目标'}共用同一笔钱，所以我放在一起看。` : '我把这几件事放在一起看——';
      post(t.id, [
        { trace: [
            { k: 'read', label: '读取画像', detail: `每月可分配 ${M(a.free)}，其中 ${M(a.committed)} 已用于备用金、RESP 和 RRSP` },
            { k: 'find', label: '整理意向', detail: `${items.length} 项购买 + 1 项持续目标（RESP 教育金）` },
          ],
          text: `${lead}\n它们都从同一笔钱里出：每月还没分配的 **${M(Math.max(0, a.remainder))}**，加上支票账户里可以动用的 **${M(Math.max(0, Engine.potStart(s.profile)))}**。`, stage: 0 },
        { card: { type: 'purchases' }, stage: 0 },
        { text: `孩子的 RESP 每月 ${M(s.profile.alloc.edu)} 我先保持不动。先问一个问题：**哪一项最急？**`, chips: urgencyChips(s), stage: 1 },
      ]);
    },
    focus(t, o) {
      const it = S().purchases.find(p => p.id === o.focus);
      if (!it) return;
      post(t.id, { text: `📌 ${focusLine(it)}\n想怎么处理它？`, chips: [
        { label: '看组合方案', act: 'compare' },
        { label: '改它的预算', act: 'edit_budget' },
        { label: '7 天冷静期', act: 'cooloff', arg: it.id },
        it.status === 'dropped' ? { label: '加回计划', act: 'restore', arg: it.id } : { label: '先不买它', act: 'drop', arg: it.id },
      ] });
    },
    act(t, a, arg) {
      const f = {
        urgency: () => { setUrgency(arg); compare(t); },
        compare: () => compare(t),
        choose: () => choose(t, arg),
        hesitate: () => hesitate(t),
        hes: () => hesitation(t, arg),
        edit_budget: () => post(t.id, { text: '直接改下面的数字：预算、之后每月的费用、希望的时间、能不能等，也可以再加一项。改完点「重新计算」。', card: { type: 'purchases', editable: true }, stage: 1 }),
        cooloff: () => cooloff(t, arg),
        drop: () => drop(t, arg),
        restore: () => restore(t, arg),
        reprio: () => post(t.id, { text: '哪一项最急？', chips: urgencyChips(S()) }),
      }[a];
      if (f) f();
    },
    card(t, m, op, arg, el) {
      if (op === 'pick') return choose(t, arg);
      if (op === 'recalc') return compare(t, { reason: 'edit' });
      if (op === 'p-drop') return drop(t, arg);
      if (op === 'p-add') return addItem(t, el);
      if (op === 'confirm') return confirmPurchase(t, m);
      if (op === 'edit') {
        Store.set(() => { m.card.done = 'edit'; t.status = 'active'; });
        return post(t.id, { text: '想改哪里？', chips: [{ label: '换个方案', act: 'compare' }, { label: '改一下预算', act: 'edit_budget' }, { label: '调整优先级', act: 'reprio' }] });
      }
      if (op === 'pause') {
        Store.set(() => { m.card.done = 'paused'; t.status = 'paused'; });
        return post(t.id, { text: '好，先放着。这个事项的进度会一直保存，随时回来继续。要不要我一周后提醒你再看看？',
          chips: [{ label: '好，一周后提醒我', act: 'remind', arg: { title: '再看看购买计划', due: U.daysFrom(DATA.NOW, 7), group: 'purchase-plan' } }, { label: '不用了', act: 'noop' }] });
      }
    },
    input(t, m, op, arg, value) {
      if (op === 'remind-at') { if (value) Store.set(() => { m.card.remindAt = U.fromInput(value); }); return; }
      const field = { 'p-price': 'price', 'p-monthly': 'monthly', 'p-want': 'wantBy', 'p-flex': 'flexible' }[op];
      if (!field) return;
      Store.set(s => {
        const it = s.purchases.find(p => p.id === arg);
        if (!it) return;
        if (field === 'flexible') it.flexible = !!value;
        else if (field === 'wantBy') { if (value) it.wantBy = value; }
        else it[field] = Math.max(0, Number(value) || 0);
        if (field === 'price' && it.cheaper && it.cheaper.price >= it.price) it.cheaper.price = Math.round((it.price * 0.75) / 10) * 10;
      });
      recheckSoon({ reason: '购买清单有变化' });
    },
    text(t, txt) {
      const s = S(), it = matchItem(s, txt), amt = U.parseAmount(txt);
      if (it && amt && amt >= 50) {
        Store.set(() => { it.price = amt; if (it.cheaper && it.cheaper.price >= amt) it.cheaper.price = Math.round((amt * 0.75) / 10) * 10; });
        post(t.id, { text: `好，${it.name}预算改成 ${M(amt)}。` });
        compare(t, { reason: 'edit' });
        return true;
      }
      if (/犹豫|纠结|要不要|该不该/.test(txt)) { hesitate(t); return true; }
      const pick = txt.match(/(?:选|方案)\s*([ABCD])\b|^\s*([ABCD])\s*$/i);
      if (pick) { choose(t, (pick[1] || pick[2]).toUpperCase()); return true; }
      if (/比较|方案|一起买|买得起|重新算/.test(txt)) { compare(t); return true; }
      return false;
    },
    resume(t) {
      const s = S();
      if (s.plan && t.ctx.confirmed) return post(t.id, { text: `计划已经定好了（方案 ${s.plan.scenario} · ${s.plan.name}）。要按最新数字重新比较一下吗？`, chips: [{ label: '重新比较方案', act: 'compare' }, { label: '不用', act: 'noop' }] });
      if (t.ctx.compared) return compare(t);
      post(t.id, { text: '我们接着上次的进度：哪一项最急？', chips: urgencyChips(s) });
    },
  };

  /* =================== 备用金 =================== */
  const efChips = () => [{ label: '怎么更快补齐？', act: 'faster' }, { label: '为什么不是 6 个月？', act: 'why6' }, { label: '就按这个目标', act: 'set' }];
  const EF = {
    start(t) {
      const p = S().profile, e = Engine.ef(p);
      post(t.id, [
        { trace: [
            { k: 'read', label: '读取画像', detail: `必要开销 ${M(e.necessary)} · ${DATA.STABILITY[p.ef.stability].short} · ${DATA.FAMILY[p.ef.family].short}` },
            { k: 'calc', label: '计算', detail: `${e.months} 个月 × ${M(e.necessary)} = ${M(e.target)}` },
          ],
          text: '备用金是整个计划的地基。这是按你的情况算的目标，下面每一项都能直接改：', card: { type: 'ef' }, stage: 2 },
        { text: '这个目标是**你的**——我只解释为什么，最后由你决定。', chips: efChips(), stage: 4 },
      ]);
    },
    act(t, a) {
      const f = {
        faster: () => EF.faster(t),
        why6: () => post(t.id, { text: '6 个月是常见的保守值，但不是每家都需要。你们两个人都有稳定收入，一个人收入中断时另一份还在；加拿大还有 EI（就业保险）能在失业时补一部分收入。所以 4 个月已经能覆盖大多数意外，比如换工作的空档。\n如果多存一些会让你更安心，直接把月数拖到 6 就行——这是你的选择，我按你选的重新算。', chips: efChips() }),
        set: () => post(t.id, { text: '好，确认一下：', card: { type: 'confirm', what: 'ef', remindAt: U.dateAt(DATA.START, 1, 20) }, stage: 5, status: 'waiting' }),
        afterdebt: () => {
          const s = S(), debt = s.profile.debts.find(d => d.months > 0);
          const changes = [{ op: 'ef', key: 'afterDebt', to: true, label: `${debt.name}还完后，每月 ${M(debt.monthly)} 转进备用金`, fromText: '否', toText: '是' }];
          post(t.id, { text: '我在副本上试算了一下：', card: { type: 'adjust', title: '调整备用金存法', changes, impact: Engine.preview(s, changes), group: 'ef', okLabel: '就这么办' }, stage: 5, status: 'waiting' });
        },
        more: () => {
          const s = S(), cur = s.profile.alloc.ef;
          const changes = [{ op: 'alloc', key: 'ef', to: cur + 250, from: cur, label: '备用金每月存入' }];
          post(t.id, { trace: [{ k: 'recheck', label: '重新检查', detail: '在副本上试算，不动真实数据' }], text: '每月多存 $250，会牵动这些地方：',
            card: { type: 'adjust', title: '提高备用金月存', changes, impact: Engine.preview(s, changes), group: 'ef', okLabel: '确认提高' }, stage: 5, status: 'waiting' });
        },
        show: () => post(t.id, { text: '这是现在的备用金：', card: { type: 'gap' }, chips: efChips() }),
      }[a];
      if (f) f();
    },
    faster(t) {
      const s = S(), p = s.profile, e = Engine.ef(p), debt = p.debts.find(d => d.months > 0);
      let ad = null;
      if (debt && !p.ef.afterDebt) { const c = JSON.parse(JSON.stringify(s)); c.profile.ef.afterDebt = true; ad = Engine.ef(c.profile); }
      const more = JSON.parse(JSON.stringify(s));
      more.profile.alloc.ef += 250;
      const em = Engine.ef(more.profile);
      const one = debt ? (ad ? `${debt.name} ${ML(U.addMonths(DATA.START, debt.months))}还完后，把每月多出的 ${M(debt.monthly)} 转进备用金 → ${Engine.doneText(e.doneMonth)}变成 **${Engine.doneText(ad.doneMonth)}**` : `${debt.name}还完后的钱已经转进备用金了`) : '暂时没有快还完的债务';
      post(t.id, { trace: [{ k: 'calc', label: '计算', detail: '三种办法各自的效果（不计利息）' }],
        text: `三个办法，按对生活的影响从小到大：\n① ${one}\n② 年终奖、退税（去年退了 $1,240）先放进备用金\n③ 每月多存 $250 → **${Engine.doneText(em.doneMonth)}**，但会和购买基金抢同一笔钱`,
        chips: [ad ? { label: '用办法①', act: 'afterdebt' } : null, { label: '看看③的影响', act: 'more' }, { label: '先不变', act: 'keep' }].filter(Boolean), stage: 4 });
    },
    card(t, m, op) {
      if (op === 'ef-reset') { Store.set(s => { s.profile.ef.months = null; s.profile.ef.necessary = null; }); return recheckSoon({ reason: '备用金恢复建议值' }); }
      if (op === 'confirm' && m.card.what === 'ef' && !m.card.done) {
        const s = S(), e = Engine.ef(s.profile);
        Store.set(st => { m.card.done = 'confirmed'; st.profile.ef.months = e.months; t.status = 'saved'; });
        const id = App.addTask({ title: `备用金存入检查（每月 ${M(s.profile.alloc.ef)}）`, due: m.card.remindAt, repeat: 'monthly', kind: 'reminder', thread: 'emergency', group: 'ef' });
        resnap();
        return post(t.id, { text: `已保存 ✅ 目标 ${M(e.target)}，${Engine.doneText(e.doneMonth)}。每月这个时间我提醒你检查一次。`, card: { type: 'steps', ids: [id] }, stage: 6, status: 'saved',
          chips: [{ label: '回到总览', act: 'goto', arg: 'overview' }], after: () => App.points(30, '确认备用金目标', 'confirm-ef') });
      }
      if (op === 'edit') { Store.set(() => { m.card.done = 'edit'; t.status = 'active'; }); return post(t.id, { text: '好，直接在上面的卡片里改，改好再说「就按这个目标」。', chips: efChips() }); }
      if (op === 'pause') { Store.set(() => { m.card.done = 'paused'; t.status = 'paused'; }); return post(t.id, { text: '好，先放着，进度保存好了。' }); }
    },
    input(t, m, op, arg, value, live) {
      if (op === 'remind-at') { if (value) Store.set(() => { m.card.remindAt = U.fromInput(value); }); return; }
      Store.set(s => {
        const ef = s.profile.ef;
        if (op === 'ef-nec') { const v = Math.max(0, Number(value) || 0); ef.necessary = v && v !== Engine.cashflow(s.profile).necessaryCalc ? v : null; }
        if (op === 'ef-stab') ef.stability = value;
        if (op === 'ef-fam') ef.family = value;
        if (op === 'ef-months') { const n = Number(value), rec = DATA.STABILITY[ef.stability].base + DATA.FAMILY[ef.family].add; ef.months = n === rec ? null : n; }
      });
      if (!live) recheckSoon({ reason: '改了备用金设置' });
    },
    text(t, txt) {
      const mo = txt.match(/(\d+)\s*个?月/);
      if (mo) {
        const n = U.clamp(Number(mo[1]), 1, 12);
        Store.set(s => { s.profile.ef.months = n; });
        post(t.id, { text: `好，按 ${n} 个月重新算了：`, card: { type: 'gap' } });
        recheckSoon({ reason: `备用金改成 ${n} 个月` });
        return true;
      }
      if (/更快|快点|加速/.test(txt)) { EF.faster(t); return true; }
      return false;
    },
    resume(t) { post(t.id, { text: '接着看备用金：', card: { type: 'gap' }, chips: efChips() }); },
  };

  /* =================== 月度复盘 =================== */
  const OBST = {
    busy:    { label: '工作太忙，没空做饭', reply: '这不是意志力的问题，是时间不够。与其硬扛，不如把计划改得现实一点：', steps: ['每周日备 2 顿简单晚餐', '外食每周最多 2 次', '下次复盘看看效果'], changes: [['d1', 1250], ['d3', 250]] },
    social:  { label: '朋友聚会多', reply: '社交也是重要的开销，不必硬砍。给它单独留个位置：', steps: ['新建「聚会」预算 $150', '从购物里挪出来', '超出时提前告诉我'], changes: [['d3', 250], ['+party', 150, '聚会']] },
    unaware: { label: '没太注意', reply: '很正常，大部分超支都是“没注意到”。加一个轻量的提醒就够了：', steps: ['每周日晚上收到 1 分钟消费小结', '外食超过 2 次时提醒我'], changes: [], weekly: true },
    tight:   { label: '其实是计划定得太紧', reply: '那就承认现实：把餐饮预算调到实际水平，再看看对其他目标的影响。', steps: [], changes: [['d1', 1380]] },
    special: { label: '感恩节是特殊情况', reply: '明白，感恩节一年一次，不用为它改计划。下个月我再留意一下。', steps: [], changes: [] },
  };
  function obstacle(t, k) {
    const s = S(), o = OBST[k];
    if (!o) return;
    const changes = o.changes.map(([id, to, name]) => {
      if (id.startsWith('+')) return { op: 'daily-add', id: id.slice(1), name, to, label: `新建「${name}」预算`, from: null };
      const d = s.profile.daily.find(x => x.id === id);
      return { op: 'daily', id, to, label: `${d.name}预算`, from: d.amount };
    });
    post(t.id, [
      { text: o.reply, stage: 4 },
      { card: { type: 'adjust', title: changes.length ? '调整建议' : '下一步', changes, impact: changes.length ? Engine.preview(s, changes) : [], extra: o.steps, group: 'review', weekly: !!o.weekly, okLabel: changes.length ? '确认调整' : '好，就这样' }, stage: 5, status: 'waiting' },
    ]);
  }
  const RV = {
    start(t) {
      const s = S(), r = Engine.review(s);
      post(t.id, [
        { trace: [{ k: 'read', label: '读取 10 月流水', detail: `${DATA.REVIEW.txCount} 笔（示例数据）` }, { k: 'calc', label: '对比预算', detail: '5 个日常类别 + 3 项长期目标' }],
          text: '10 月快结束了，整体还算稳 👍 三项长期目标都按时存了。', stage: 2,
          card: { type: 'review', budgets: Object.fromEntries(s.profile.daily.map(d => [d.id, d.amount])), alloc: { ...s.profile.alloc } } },
        { text: `只有一个地方想和你聊聊：**${r.top.name}比计划多了 ${M(r.top.over)}**（${r.top.note || '比平时高'}）。\n是什么让这个月比较难控制？`, stage: 1,
          chips: Object.entries(OBST).map(([k, o]) => ({ label: o.label, act: 'obst', arg: k })) },
      ]);
    },
    act(t, a, arg) {
      if (a === 'obst') return obstacle(t, arg);
      if (a === 'restart') return RV.start(t);
    },
    text(t, txt) {
      const map = [['busy', /忙|没空|加班/], ['social', /聚会|朋友|应酬/], ['unaware', /没注意|不知道|没发现/], ['tight', /太紧|不现实|定少了/], ['special', /感恩节|特殊|偶尔/]];
      for (const [k, re] of map) if (re.test(txt)) { obstacle(t, k); return true; }
      return false;
    },
    resume(t) {
      if (S().review.done) return post(t.id, { text: '10 月的复盘已经做完了。11 月底我会再提醒你。要重新看一遍吗？', chips: [{ label: '重新看一遍', act: 'restart' }, { label: '不用', act: 'noop' }] });
      resume(t);
    },
  };

  /* =================== 报税（加拿大 · CRA） =================== */
  const provChips = () => DATA.PROVINCES.map(([k, n]) => ({ label: n, act: 'prov', arg: k }));
  const blocking = s => s.tax.docs.filter(d => !d.optional && d.status !== 'pending' && d.status !== 'verified' && d.status !== 'na');
  const TX = {
    start(t) {
      post(t.id, [
        { trace: [{ k: 'read', label: '读取画像', detail: '两份工资 · RRSP · RESP · 孩子 6 岁' }, { k: 'tool', label: '资料工具', detail: `按 ${DATA.REGION.taxYear} 税务年度整理` }],
          text: `我们按税务年度来整理。现在是 10 月，要准备的是 **${DATA.REGION.taxYear} 税务年度**（2027 年春季申报，截止 4 月 30 日）。\nT4 这些单据 2 月底才到，但很多资料现在就能先理好。`, stage: 0 },
        { text: '对吗？', stage: 1, chips: [{ label: `对，提前准备 ${DATA.REGION.taxYear} 年度`, act: 'year_ok' }, { label: '2025 年度我还没报', act: 'late' }] },
      ]);
    },
    act(t, a, arg) {
      const f = {
        year_ok: () => {
          Store.set(s => { s.tax.yearOk = true; });
          if (S().tax.province) return TX.showList(t);
          post(t.id, { text: '好。再补问一个：**你住在哪个省？** 各省的税不一样，魁北克还要单独报省税。', chips: provChips(), stage: 1 });
        },
        late: () => post(t.id, { text: `2025 年度的申报截止是 2026 年 4 月 30 日，已经过了。\n有欠税的话，晚报会有罚款和利息；如果是退税，或者只是为了继续领 CCB，尽快补报就好。\n这一版 demo 只准备了 ${DATA.REGION.taxYear} 年度的示例资料。`,
          chips: [{ label: `好，先准备 ${DATA.REGION.taxYear} 年度`, act: 'year_ok' }] }),
        prov: () => { Store.set(s => { s.tax.province = arg; }); App.points(5, '补充：所在省份', 'tax-province'); TX.showList(t, arg === 'QC'); },
        draft: () => TX.draft(t),
        remind_t4: () => GLOBAL.remind(t, { title: '收到 T4 了吗？导入并核对报税草稿', due: U.dateAt('2027-03', 1, 20), group: 'tax' }),
        show: () => post(t.id, { text: '这是现在的资料清单：', card: { type: 'tax' } }),
      }[a];
      if (f) f();
    },
    showList(t, qc) {
      const s = S(), docs = s.tax.docs;
      const found = docs.filter(d => d.status !== 'missing' && d.status !== 'pending').length;
      const missing = docs.filter(d => d.status === 'missing' && !d.optional).length;
      const toCheck = docs.filter(d => d.status === 'extracted').length;
      post(t.id, [
        { trace: [{ k: 'tool', label: '资料工具', detail: `${docs.length} 类资料，找到 ${found} 份` }, { k: 'warn', label: '发现缺失', detail: `${missing} 份必需资料还没有 · ${toCheck} 份待核对 · T4 要等 2 月底` }],
          text: `${qc ? '记下了：魁北克要另外向 Revenu Québec 提交省税表（TP-1），我会放进审核清单。\n' : '记下了。'}这是 ${DATA.REGION.taxYear} 年度需要的资料，我已经从评税通知和最近的工资单里找到了一部分：`, card: { type: 'tax' }, stage: 2 },
        { text: '先从**核对**开始：我识别出的数字需要你确认对不对。缺的几份可以模拟上传，或者设个提醒稍后补。', stage: 3 },
      ]);
    },
    draft(t) {
      const s = S(), b = blocking(s);
      if (b.length) return post(t.id, { text: `还差 ${b.length} 份必需资料：${b.map(d => d.name).join('、')}。补齐后我再生成草稿。` });
      if (!s.tax.province) return post(t.id, { text: '先告诉我你住在哪个省？', chips: provChips() });
      Store.set(st => { st.tax.drafted = true; t.status = 'waiting'; });
      post(t.id, [
        { trace: [{ k: 'calc', label: '整理草稿', detail: '你和伴侣分开申报' }, { k: 'warn', label: '检查冲突', detail: S().tax.docs.find(d => d.id === 't4').status === 'verified' ? 'T4 已导入' : 'T4 还没到，收入按工资单估算' }],
          text: '草稿准备好了。加拿大是**个人申报**，所以我按你和伴侣分开整理：', card: { type: 'taxDraft', checks: {} }, stage: 5, status: 'waiting' },
        { text: '真正申报前，还需要选定**申报渠道**（NETFILE 认证软件或报税代理），并由你逐项确认——这一步当前 demo 还没实现。',
          chips: [{ label: '提醒我 3 月初选渠道', act: 'remind', arg: { title: '选定报税渠道，导入 T4 并核对草稿', due: U.dateAt('2027-03', 2, 20), group: 'tax' } }, { label: '回到总览', act: 'goto', arg: 'overview' }] },
      ]);
    },
    afterDoc(t) {
      const s = S();
      if (blocking(s).length || t.ctx.readyNotified) return;
      Store.set(() => { t.ctx.readyNotified = true; });
      post(t.id, { text: '必需的资料都齐了 🎉 T4 要等 2 月底，我先按工资单帮你准备一份草稿？', stage: 4,
        chips: [{ label: '生成草稿', act: 'draft' }, { label: '等 T4 到了再说', act: 'remind_t4' }] });
    },
    card(t, m, op, arg) {
      const doc = S().tax.docs.find(d => d.id === arg);
      if (op === 'draft') return TX.draft(t);
      if (op === 'chk') { Store.set(() => { m.card.checks = m.card.checks || {}; m.card.checks[arg] = !m.card.checks[arg]; }); return; }
      if (!doc) return;
      if (op === 'doc-ok' || op === 'doc-save') {
        Store.set(() => { doc.status = 'verified'; doc.editing = false; });
        App.points(5, `核对：${doc.name}`, `tax-${doc.id}`);
        return TX.afterDoc(t);
      }
      if (op === 'doc-edit') return Store.set(() => { doc.editing = true; });
      if (op === 'doc-na') { Store.set(() => { doc.status = 'na'; }); return TX.afterDoc(t); }
      if (op === 'doc-up') {
        Store.set(() => { doc.status = 'extracted'; doc.fields = doc.sample.map(x => [...x]); });
        return post(t.id, { trace: [{ k: 'tool', label: '识别资料', detail: doc.file }],
          text: `📎 收到「${doc.file}」（示例文件），识别出：${doc.sample.map(([k, v]) => `${k} ${typeof v === 'number' ? M(v) : v}`).join('，')}。\n请在清单里核对一下 👆`, stage: 3 });
      }
      if (op === 'doc-remind') {
        if (doc.remind) return;
        const due = doc.status === 'pending' ? U.dateAt(doc.remindMonth, 1, 20) : U.daysFrom(DATA.NOW, 3);
        App.addTask({ title: `补报税资料：${doc.name}`, due, kind: 'reminder', thread: 'tax', group: 'tax' });
        Store.set(() => { doc.remind = true; });
        return post(t.id, { text: `好，${U.fmtDT(due)} 提醒你补「${doc.name}」。` });
      }
    },
    input(t, m, op, arg, value) {
      if (op !== 'doc-field') return;
      const [id, i] = arg.split(':');
      Store.set(s => { const f = s.tax.docs.find(d => d.id === id).fields[Number(i)]; f[1] = typeof f[1] === 'number' ? Number(value) || 0 : value; });
    },
    text(t, txt) {
      if (/缺|还差|清单|资料/.test(txt)) { TX.act(t, 'show'); return true; }
      if (/草稿/.test(txt)) { TX.draft(t); return true; }
      const pv = DATA.PROVINCES.find(([k, n]) => txt.includes(n) || txt.toUpperCase().includes(k));
      if (pv && pv[0] !== 'OT') { TX.act(t, 'prov', pv[0]); return true; }
      return false;
    },
    resume(t) {
      if (!S().tax.yearOk) return resume(t);
      post(t.id, { text: '接着整理报税资料：', card: { type: 'tax' } });
    },
  };

  /* =================== 六类规划 =================== */
  const CAT = {
    retire: {
      read: s => `RRSP ${M(s.profile.accounts.retire)} · 每月 ${M(s.profile.alloc.retire)} · 你 ${s.user.age} 岁`,
      intro: s => `退休是时间最长的目标。我先看了看：RRSP 现在 ${M(s.profile.accounts.retire)}，每月存 ${M(s.profile.alloc.retire)}；另外还有政府的 CPP 和 OAS。`,
      note: '退休、RESP 和购买计划共用每月的结余：改其中一项，我会重新检查其他几项。',
      q: '**你希望大概几岁退休？**', chips: [['55 岁', 55], ['60 岁', 60], ['65 岁', 65], ['还没想过', 0]],
      answer(t, v) {
        const s = S(), age = v || 60;
        Store.set(st => { st.cats.retire.age = age; });
        App.points(5, '补充：目标退休年龄', 'cat-retire');
        const r = Engine.retirePlan(s, age), up = s.profile.alloc.retire + 200;
        post(t.id, { trace: [{ k: 'calc', label: '计算', detail: `${r.years} 年 × 每月 ${M(s.profile.alloc.retire)}（不计收益）` }],
          text: `${v ? '' : '没关系，很多人都没想过。先按 60 岁当参考，之后随时改。\n'}离 ${age} 岁还有 **${r.years} 年**。按现在每月 ${M(s.profile.alloc.retire)}、不计收益，到时 RRSP 里大约有 ${M(r.proj)}（含现有 ${M(s.profile.accounts.retire)}），另外还有 CPP（最早 60 岁可领）和 OAS（65 岁起）。\n这笔钱属于**长期**用途：${DATA.PURPOSE.retirement.keep}（通用原则）。\n要不要看看：把退休月存提高到 ${M(up)}，会影响什么？`,
          chips: [{ label: '看看影响', act: 'impact', arg: up }, { label: '先不改', act: 'keep' }], stage: 2 });
      },
      impact(t, to) {
        const s = S(), changes = [{ op: 'alloc', key: 'retire', to, from: s.profile.alloc.retire, label: 'RRSP 每月存入' }];
        post(t.id, { trace: [{ k: 'recheck', label: '重新检查', detail: '在副本上试算，不动真实数据' }], text: '我在副本上试算了一下，改动会牵动这些地方：',
          card: { type: 'adjust', title: '提高退休月存', changes, impact: Engine.preview(s, changes), group: 'cat', okLabel: '确认提高' }, stage: 5, status: 'waiting' });
      },
    },
    edu: {
      read: s => `孩子 ${s.profile.kidAge} 岁 · RESP ${M(s.profile.accounts.edu)} · 每月 ${M(s.profile.alloc.edu)}`,
      intro: s => `孩子教育的钱放在 **RESP** 里最划算：政府按你存入的 20% 给 CESG 补助，每年最多 $500。你每月存 ${M(s.profile.alloc.edu)}，一年约 ${M(s.profile.alloc.edu * 12)}，正好拿满。`,
      note: '超过每年 $2,500 的部分拿不到额外补助；多存的钱会和购买基金、RRSP 抢同一笔结余。',
      q: '**你对孩子 18 岁时的教育金有个大概目标吗？**', chips: [['住家读本地大学（约 $6 万）', 60000], ['去外地读大学（约 $12 万）', 120000], ['还没想好', 0]],
      answer(t, v) {
        const s = S(), cur = s.profile.alloc.edu;
        if (!v) {
          const r = Engine.eduPlan(s);
          return post(t.id, { text: `没关系。按现在每月 ${M(cur)}，加上 CESG 补助，到 18 岁大约有 ${M(r.proj)}（不计收益）。等你有了方向再告诉我。`, chips: [{ label: '回到总览', act: 'goto', arg: 'overview' }] });
        }
        Store.set(st => { st.cats.edu.target = v; });
        App.points(5, '补充：教育金目标', 'cat-edu');
        const r = Engine.eduPlan(s, v);
        const tr = [{ k: 'calc', label: '计算', detail: `${r.years} 年 · 现有 ${M(s.profile.accounts.edu)} · CESG 还能拿约 ${M(r.grantLeft)}` }];
        if (r.need <= cur) return post(t.id, { trace: tr, text: `按目标 ${M(v)}，加上 CESG 补助，每月需要约 ${M(r.need)}；你现在存 ${M(cur)}，**够了** 👍\n存放上：${DATA.PURPOSE.education.keep}。`, chips: [{ label: '回到总览', act: 'goto', arg: 'overview' }], stage: 2 });
        const mid = Math.round((cur + (r.need - cur) / 2) / 10) * 10;
        post(t.id, { trace: tr, stage: 2,
          text: `按目标 ${M(v)}，每月需要约 **${M(r.need)}**，比现在多 ${M(r.need - cur)}。\n超过每年 $2,500 的部分拿不到额外补助，而且会和购买基金、RRSP 抢同一笔钱。\n可以先定一个做得到的中间值，比如每月 ${M(mid)}，几年后收入涨了再加。`,
          chips: [{ label: `看看提高到 ${M(mid)} 的影响`, act: 'impact', arg: mid }, { label: '先不改', act: 'keep' }] });
      },
      impact(t, to) {
        const s = S(), changes = [{ op: 'alloc', key: 'edu', to, from: s.profile.alloc.edu, label: 'RESP 每月存入' }];
        post(t.id, { trace: [{ k: 'recheck', label: '重新检查', detail: '在副本上试算，不动真实数据' }], text: '我在副本上试算了一下：',
          card: { type: 'adjust', title: '提高 RESP 月存', changes, impact: Engine.preview(s, changes), group: 'cat', okLabel: '确认提高' }, stage: 5, status: 'waiting' });
      },
    },
    protect: {
      read: s => `保险 ${M((s.profile.fixed.find(f => f.id === 'f3') || { amount: 0 }).amount)}/月 · 房贷 · 孩子 ${s.profile.kidAge} 岁`,
      intro: () => '家庭保障要回答的是：如果你们其中一人收入中断，房贷和孩子成年前的开销谁来扛？',
      note: '保费属于固定账单。要增加保障，会减少每月可分配的钱——到时我会一起重新检查。',
      q: '**家里现在有哪些保险？**', chips: [['只有公司的团体保险', 'group'], ['另外买了定期寿险', 'term'], ['不清楚，得翻翻', 'unsure']],
      answer(t, v) {
        Store.set(st => { st.cats.protect.answer = v; });
        App.points(5, '补充：现有保险', 'cat-protect');
        const lead = {
          group: '团体保险是很好的底子，但要留意两点：保额通常只有年薪的 1–2 倍；**换工作或离职后可能就没了**。你们有房贷、有孩子，正是最需要保障的阶段。',
          term: '很好，有基础了。接下来值得确认：保额能不能覆盖房贷余额加上孩子成年前的开销；受益人是不是最新的。',
          unsure: '很多人都说不清自家有哪些保单。先做一件小事：把公司福利说明和保单找出来。',
        }[v];
        post(t.id, { text: `${lead}\n第一步不急着买：先把全家的保障整理成一张表（类型、保额、受益人、到期日），再看缺口。`, stage: 2,
          chips: [{ label: '提醒我整理保单', act: 'remind', arg: { title: '整理全家保单清单（类型、保额、受益人、到期日）', due: U.daysFrom(DATA.NOW, 7) } }, { label: '先这样', act: 'keep' }] });
      },
    },
    estate: {
      read: () => '家庭成员 · RRSP / TFSA / RESP 账户',
      intro: () => '资产传承听起来很远，其实第一步很小：让家人知道东西在哪、归谁。',
      note: '遗嘱和授权书涉及各省法律，需要律师或公证人；我只帮你理清要问的问题。',
      q: '**你的 RRSP、TFSA 都写了受益人或继承人吗？**', chips: [['都写了', 'all'], ['写了一部分', 'some'], ['不清楚', 'unsure']],
      answer(t, v) {
        Store.set(st => { st.cats.estate.answer = v; });
        App.points(5, '补充：受益人情况', 'cat-estate');
        const txt = v === 'all'
          ? '很好！每次家里有变化（结婚、孩子出生、搬到别的省）都值得再检查一次。'
          : 'TFSA 可以指定伴侣为「继承持有人（successor holder）」，RRSP 也可以指定受益人，这样资产能更顺利地转给家人（魁北克的规则不同）。\n再列一份「家庭资产与重要文件清单」，放在你和伴侣都知道的地方。\n遗嘱和授权书（Power of Attorney）涉及各省法律，建议找律师或公证人——我可以先帮你列好要问的问题。';
        post(t.id, { text: txt, stage: 2, chips: [{ label: '提醒我检查受益人', act: 'remind', arg: { title: '检查 RRSP / TFSA 的受益人和继承人', due: U.daysFrom(DATA.NOW, 7) } }, { label: '先这样', act: 'keep' }] });
      },
    },
    invest: {
      read: s => `TFSA ${M(s.profile.accounts.ef)} · RESP ${M(s.profile.accounts.edu)} · RRSP ${M(s.profile.accounts.retire)}`,
      intro: () => '投资不是单独的一件事：每笔钱先看用途和期限，再决定能承受多少波动。',
      note: '我不推荐具体产品，只帮你把「用途」和「能承受的波动」对齐。',
      q: '**假设长期投资账户一年里跌了 20%，你最可能？**', chips: [['继续持有，甚至多买', 'hold'], ['有点慌，但不动', 'calm'], ['想先卖掉止损', 'sell']],
      answer(t, v) {
        Store.set(st => { st.cats.invest.answer = v; });
        App.points(5, '补充：能接受的波动', 'cat-invest');
        const lead = {
          hold: '你对波动的承受度比较高。不过承受度高，不代表每笔钱都该去冒险：',
          calm: '这是最常见、也很健康的反应。关键是让「会波动的钱」只放在长期用途里：',
          sell: '谢谢你说实话。这说明波动资产的比例可能高过你的舒适度。下跌时卖出，往往会把短期波动变成真实亏损，所以更好的办法是事先把比例调到你睡得着的水平：',
        }[v];
        post(t.id, [
          { text: lead, card: { type: 'strategy' }, stage: 2 },
          { text: '我只帮你把用途和波动对齐，不推荐具体产品；要调整持仓，建议咨询持牌顾问。', chips: [{ label: '回到总览', act: 'goto', arg: 'overview' }] },
        ]);
      },
    },
  };
  const CT = {
    start(t) {
      const key = t.kind.slice(4), cfg = CAT[key], s = S();
      post(t.id, [
        { trace: [{ k: 'read', label: '读取画像', detail: cfg.read(s) }], text: cfg.intro(s), card: { type: 'category', key, note: cfg.note }, stage: 0 },
        { text: cfg.q, chips: cfg.chips.map(([label, v]) => ({ label, act: 'ans', arg: v })), stage: 1 },
      ]);
    },
    act(t, a, arg) {
      const cfg = CAT[t.kind.slice(4)];
      if (a === 'ans') return cfg.answer(t, arg);
      if (a === 'impact' && cfg.impact) return cfg.impact(t, arg);
    },
    resume(t) {
      const key = t.kind.slice(4), cfg = CAT[key];
      post(t.id, { text: '接着聊：', card: { type: 'category', key, note: cfg.note }, chips: cfg.chips.map(([label, v]) => ({ label, act: 'ans', arg: v })) });
    },
  };

  const FLOWS = { overview: OV, purchase: PU, emergency: EF, review: RV, tax: TX, category: CT };
  const flowOf = t => FLOWS[t.kind.startsWith('cat-') ? 'category' : t.kind];

  /* =================== 渲染：事项标签、头部、消息、建议 =================== */
  const STATUS = { active: '进行中', waiting: '等待确认', saved: '已保存', paused: '已暂停' };
  const TRACE_ICON = { read: '📖', find: '🔎', calc: '🧮', tool: '🗂', warn: '⚠️', ok: '✅', plan: '📝', save: '💾', recheck: '🔁' };
  function titleOf(t) {
    if (t.kind !== 'purchase') return t.title;
    const names = Engine.active(S()).map(p => p.name);
    return names.length ? names.slice(0, 3).join(' · ') : '购买决策';
  }
  function ctxLine(t, s) {
    if (t.kind === 'overview') return '所有事项共用一份财务画像';
    if (t.kind === 'purchase') return `共用：每月 ${M(Math.max(0, Engine.allocation(s).remainder))} + 支票账户可动用 ${M(Math.max(0, Engine.potStart(s.profile)))}`;
    if (t.kind === 'emergency') { const e = Engine.ef(s.profile); return `目标 ${M(e.target)} · 还差 ${M(e.gap)}`; }
    if (t.kind === 'review') return '10 月 · 示例流水';
    if (t.kind === 'tax') { const r = s.tax.docs.filter(d => d.status === 'verified' || d.status === 'na').length; return `资料 ${r}/${s.tax.docs.length} · 截止 2027 年 4 月 30 日`; }
    const cat = DATA.CATEGORIES.find(c => c.thread === t.kind);
    return `已了解 ${cat.need.filter(([, f]) => f(s)).length}/${cat.need.length}`;
  }
  function tabsHTML(s) {
    return s.threadOrder.map(id => {
      const t = s.threads[id];
      return `<button type="button" class="ttab${id === s.active ? ' on' : ''}" data-k="${id}" data-action="thread" data-id="${id}" title="${STATUS[t.status]}">
        <span class="ttab-i">${t.icon}</span><span class="ttab-t">${U.esc(titleOf(t))}</span><i class="dot dot-${t.status}"></i>${t.unread ? `<b class="unread">${t.unread}</b>` : ''}</button>`;
    }).join('') + '<button type="button" class="ttab ttab-new" data-action="new-thread" title="开一个新话题">＋</button>';
  }
  function headHTML(t, s) {
    const stepper = t.kind === 'overview' ? '' : `<ol class="stepper" aria-label="教练的进度">${DATA.STAGES.map((n, i) => `<li class="${i < t.stage ? 'done' : i === t.stage ? 'cur' : ''}"><i></i><span>${n}</span></li>`).join('')}</ol>`;
    return `<div class="th-row"><span class="th-i">${t.icon}</span><b class="th-t">${U.esc(titleOf(t))}</b><span class="badge badge-${t.status}">${STATUS[t.status]}</span><span class="th-ctx">${U.esc(ctxLine(t, s))}</span></div>${stepper}`;
  }
  function traceHTML(tr) {
    return `<div class="trace">${tr.map(x => `<span class="tr tr-${x.k}"><i>${TRACE_ICON[x.k] || '•'}</i><b>${U.esc(x.label)}</b>${x.detail ? `<em>${U.esc(x.detail)}</em>` : ''}</span>`).join('<span class="tr-sep" aria-hidden="true">→</span>')}</div>`;
  }
  function chipsHTML(t, m, live) {
    return `<div class="chips">${m.chips.map((c, i) => {
      const chosen = m.chipsDone === i, dead = !live || m.chipsDone != null;
      return `<button type="button" class="chip${chosen ? ' chosen' : ''}" data-action="chip" data-t="${t.id}" data-m="${m.id}" data-i="${i}"${dead ? ' disabled' : ''}>${U.esc(c.label)}</button>`;
    }).join('')}</div>`;
  }
  function msgHTML(t, m, live, anim) {
    const cls = anim ? ' msg-new' : '';
    if (m.role === 'user') return `<div class="msg msg-user${cls}" data-k="${m.id}"><div class="bubble">${U.esc(m.text)}</div></div>`;
    if (m.role === 'note') return `<div class="msg msg-note${cls}" data-k="${m.id}">${U.md(m.text)}</div>`;
    return `<div class="msg msg-coach${cls}" data-k="${m.id}"><div class="coach-face" aria-hidden="true">满</div><div class="msg-body">
      ${m.trace ? traceHTML(m.trace) : ''}
      ${m.text ? `<div class="bubble">${U.md(m.text)}</div>` : ''}
      ${m.card ? Cards.render(m.card, t, m) : ''}
      ${m.chips && m.chips.length ? chipsHTML(t, m, live) : ''}
    </div></div>`;
  }
  const SUGGEST = {
    overview: HUB,
    purchase: ['电脑预算改成 1800', '我还在犹豫', '重新比较方案'],
    emergency: ['怎么更快补齐？', '改成 6 个月'],
    review: ['其实是计划定得太紧', '回到总览'],
    tax: ['还缺哪些资料？', '回到总览'],
    category: ['看看六类规划', '回到总览'],
  };
  // 只有“刚到的”消息做入场动画；切换事项时已有的消息直接显示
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
      (t.typing ? '<div class="msg msg-coach msg-new typing" data-k="typing"><div class="coach-face">满</div><div class="bubble"><i></i><i></i><i></i></div></div>' : ''));
    box.dataset.sig = sig;
    if (switched) {
      box.scrollTop = box.scrollHeight;
    } else if (sig !== prev) {
      // 新消息到来：滚到底部，但不让用户刚问的那句被顶出视野（长卡片时停在提问处）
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
    const sug = !s.onboarded && t.kind === 'overview' ? [] : SUGGEST[t.kind.startsWith('cat-') ? 'category' : t.kind] || [];
    U.morph(document.getElementById('suggest'), sug.map(x => `<button type="button" class="sug" data-action="suggest" data-text="${U.esc(x)}">${U.esc(x)}</button>`).join(''));
  }

  function init() {
    resnap();
    const ov = T('overview');
    if (!ov.messages.length) OV.start(ov);
  }

  return { init, render, open, switchTo, text, chip, act, cardOp, cardInput, recheck, recheckSoon, resnap, discussTask, showReminders, post };
})();
