/* 小小的我 · Demo —— 入口：渲染、事件、任务与提醒、积分 */
'use strict';

// 只在页面里用、不需要保存的界面状态
const UI = { avatar: { x: 205, walking: false, bubble: null }, mtab: 'coach', avatarEdit: false, profileEdit: false, showDone: false };

const App = (() => {
  const $ = id => document.getElementById(id);
  const S = () => Store.s;

  function render() {
    const s = S();
    U.morph($('roomCol'), Room.render(s));
    Coach.render(s);
    U.morph($('planCol'), Panel.render(s));
    $('pointsVal').textContent = s.points;
    $('layout').dataset.mtab = UI.mtab;
    document.querySelectorAll('#mobileTabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === UI.mtab));
  }
  function showTab(tab) {
    if (UI.mtab === tab) return;
    UI.mtab = tab;
    render();
  }

  /* ---------- 积分 ---------- */
  function points(delta, reason, key) {
    const s = S();
    if (key && s.awarded[key]) return false;
    Store.set(st => {
      st.points += delta;
      st.pointsLog.unshift({ at: new Date().toISOString(), reason, delta });
      if (key) st.awarded[key] = true;
    });
    U.toast(`<b>+${delta} ⭐</b> ${U.esc(reason)}`, { kind: 'toast-points', timeout: 2600 });
    Room.say(`+${delta} ⭐`);
    const el = $('points');
    el.classList.remove('pop');
    void el.offsetWidth;
    el.classList.add('pop');
    return true;
  }

  /* ---------- 任务与提醒 ---------- */
  function addTask(o) {
    const id = U.uid('k');
    Store.set(s => {
      s.tasks.push({
        id, title: o.title, due: o.due, kind: o.kind || 'task', repeat: o.repeat || 'none', status: 'todo',
        thread: o.thread || null, group: o.group || null, link: o.link || null, history: [], notified: false, created: new Date().toISOString(),
      });
    });
    return id;
  }
  const nextDue = (iso, rep) => { const d = new Date(iso); if (rep === 'weekly') d.setDate(d.getDate() + 7); else d.setMonth(d.getMonth() + 1); return d.toISOString(); };
  function completeTask(id) {
    const k = S().tasks.find(x => x.id === id);
    if (!k) return;
    if (k.status === 'done') {
      Store.set(() => { k.status = 'todo'; k.history.push({ a: 'reopen', at: new Date().toISOString() }); });
      return;
    }
    const occurrence = k.due;
    let bought = null;
    Store.set(s => {
      k.history.push({ a: 'done', at: new Date().toISOString(), due: k.due });
      if (k.repeat === 'monthly' || k.repeat === 'weekly') { k.due = nextDue(k.due, k.repeat); k.notified = false; }
      else { k.status = 'done'; k.doneAt = new Date().toISOString(); }
      // 买到了：钱从支票账户出，后续订阅变成固定账单，这一项退出购买计划
      const p = k.link && k.link.purchase && s.purchases.find(x => x.id === k.link.purchase);
      if (p && !p.bought) {
        bought = p;
        p.bought = true;
        p.status = 'bought';
        s.profile.accounts.checking -= p.plannedPrice ?? p.price;
        if (p.monthly) s.profile.fixed.push({ id: `sub-${p.id}`, name: `${p.name}${p.monthlyNote}`, amount: p.monthly });
      }
    });
    if (bought) Coach.resnap();
    points(10, `完成：${k.title}`, `task-${id}-${occurrence}`);
    if (bought) {
      setTimeout(() => Room.say('买到啦！'), 2700);
      U.toast(`${bought.icon} ${bought.name}：支票账户 −${U.money(bought.plannedPrice ?? bought.price)}${bought.monthly ? `，${bought.monthlyNote} ${U.money(bought.monthly)}/月 记入固定账单` : ''}`);
    }
    if (k.repeat !== 'none') U.toast(`已记录完成，下一次：${U.fmtDT(k.due)}`);
  }
  function snoozeTask(id, days = 1) {
    Store.set(s => {
      const k = s.tasks.find(x => x.id === id);
      if (!k) return;
      const base = Math.max(Date.now(), new Date(k.due).getTime());
      k.due = new Date(base + days * 864e5).toISOString();
      k.history.push({ a: 'snooze', at: new Date().toISOString() });
      k.notified = false;
    });
  }

  // 网页开着时才会弹提醒
  function tick() {
    const now = Date.now();
    const due = S().tasks.filter(k => k.status === 'todo' && k.kind === 'reminder' && !k.notified && new Date(k.due).getTime() <= now);
    if (!due.length) return;
    Store.set(s => due.forEach(k => { s.tasks.find(x => x.id === k.id).notified = true; }));
    due.slice(0, 3).forEach(k => U.toast(`⏰ <b>提醒</b>：${U.esc(k.title)}`, {
      timeout: 0, kind: 'toast-rem',
      actions: [
        { label: '完成', attrs: `data-action="task-done" data-id="${k.id}"`, cls: 'btn-primary' },
        { label: '延期 1 天', attrs: `data-action="task-snooze" data-id="${k.id}"` },
        { label: '聊聊', attrs: `data-action="task-chat" data-id="${k.id}"` },
      ],
    }));
  }

  function exportICS() {
    const todo = S().tasks.filter(k => k.status === 'todo');
    if (!todo.length) { U.toast('没有可以导出的提醒'); return; }
    const fmt = iso => { const d = new Date(iso); return `${d.getFullYear()}${U.pad(d.getMonth() + 1)}${U.pad(d.getDate())}T${U.pad(d.getHours())}${U.pad(d.getMinutes())}00`; };
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
    const e = t => String(t).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
    const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//XiaoXiaoDeWo//Wealth Coach Demo//ZH', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
    for (const k of todo) {
      L.push('BEGIN:VEVENT', `UID:${k.id}@xiaoxiaodewo.demo`, `DTSTAMP:${stamp}`, `DTSTART:${fmt(k.due)}`, 'DURATION:PT15M',
        `SUMMARY:${e(k.title)}`, `DESCRIPTION:${e('来自「小小的我」Demo')}`);
      if (k.repeat === 'monthly') L.push('RRULE:FREQ=MONTHLY');
      if (k.repeat === 'weekly') L.push('RRULE:FREQ=WEEKLY');
      L.push('BEGIN:VALARM', 'TRIGGER:-PT0M', 'ACTION:DISPLAY', `DESCRIPTION:${e(k.title)}`, 'END:VALARM', 'END:VEVENT');
    }
    L.push('END:VCALENDAR');
    U.download('xiaoxiaodewo-reminders.ics', L.join('\r\n'), 'text/calendar');
    U.toast(`已导出 ${todo.length} 个提醒（.ics），可以导入手机或电脑日历`);
  }

  function reminderDialog() {
    const dlg = $('dlg');
    dlg.innerHTML = `<form method="dialog" class="dlg">
      <h3>新建提醒</h3>
      <label><span>内容</span><input name="title" required maxlength="40" value="复盘这个月的计划"></label>
      <label><span>时间</span><input name="due" type="datetime-local" required value="${U.toInput(U.daysFrom(new Date(), 1, 20))}"></label>
      <label><span>重复</span><select name="repeat"><option value="none">不重复</option><option value="weekly">每周</option><option value="monthly">每月</option></select></label>
      <label class="chk"><input type="checkbox" name="soon"> 1 分钟后提醒我（测试网页内提醒）</label>
      <div class="dlg-a"><button value="cancel" class="btn btn-ghost" formnovalidate>取消</button><button value="ok" class="btn btn-primary">保存</button></div>
    </form>`;
    dlg.returnValue = '';
    dlg.onclose = () => {
      if (dlg.returnValue !== 'ok') return;
      const f = new FormData(dlg.querySelector('form'));
      const due = f.get('soon') ? new Date(Date.now() + 60e3).toISOString() : U.fromInput(f.get('due'));
      addTask({ title: String(f.get('title')).trim() || '提醒', due, repeat: f.get('repeat'), kind: 'reminder', thread: S().active });
      U.toast(`⏰ 已设提醒：${U.fmtDT(due)}`);
    };
    dlg.showModal();
  }

  /* ---------- 点击动作 ---------- */
  const ROOM_OPEN = { ef: ['emergency'], edu: ['cat-edu'], retire: ['cat-retire'], tax: ['tax'] };
  const actions = {
    reset() {
      if (!confirm('重置演示？所有对话、计划、提醒和积分都会清空。')) return;
      Store.clear();
      location.reload();
    },
    mtab: el => showTab(el.dataset.tab),
    thread: el => Coach.switchTo(el.dataset.id),
    'new-thread': () => { Coach.open('overview'); Coach.act('overview', 'hub'); },
    chip: el => Coach.chip(el.dataset.t, el.dataset.m, Number(el.dataset.i)),
    card: el => Coach.cardOp(el),
    suggest: el => Coach.text(el.dataset.text),
    open: el => Coach.open(el.dataset.kind, el.dataset.focus ? { focus: el.dataset.focus } : {}),
    room(el) {
      const id = el.dataset.hot;
      if (id === 'me') { Room.say(['今天也要加油！', '嗨～', '一起把钱管好'][Math.floor(Math.random() * 3)]); return; }
      Room.walkTo(id);
      if (id === 'calendar') return Coach.showReminders();
      if (S().purchases.some(p => p.id === id)) return Coach.open('purchase', { focus: id });
      if (ROOM_OPEN[id]) Coach.open(ROOM_OPEN[id][0]);
    },
    'avatar-edit': () => { UI.avatarEdit = !UI.avatarEdit; render(); },
    avatar: el => Store.set(s => { s.user[el.dataset.f] = el.dataset.v; }),
    'decor-buy'(el) {
      const d = DATA.DECOR.find(x => x.id === el.dataset.id), s = S();
      if (!d || s.decor.owned.includes(d.id)) return;
      if (s.points < d.cost) { U.toast(`还差 ${d.cost - s.points} 积分`); return; }
      Store.set(st => { st.points -= d.cost; st.decor.owned.push(d.id); st.pointsLog.unshift({ at: new Date().toISOString(), reason: `兑换${d.name}`, delta: -d.cost }); });
      Room.say(`${d.icon} 好看！`);
      U.toast(`${d.icon} ${d.name} 摆进房间了`);
    },
    'decor-toggle': el => Store.set(s => { const h = s.decor.hidden, i = h.indexOf(el.dataset.id); if (i < 0) h.push(el.dataset.id); else h.splice(i, 1); }),
    'profile-edit': () => { UI.profileEdit = !UI.profileEdit; render(); },
    'toggle-done': () => { UI.showDone = !UI.showDone; render(); },
    'task-done': el => completeTask(el.dataset.id),
    'task-snooze': el => { snoozeTask(el.dataset.id); U.toast('已延期 1 天，记下了'); },
    'task-chat': el => Coach.discussTask(el.dataset.id),
    'add-reminder': () => reminderDialog(),
    'export-ics': () => exportICS(),
  };

  function setPath(obj, path, v) {
    const keys = path.split('.');
    let o = obj;
    for (let i = 0; i < keys.length - 1; i++) o = o[keys[i]];
    o[keys[keys.length - 1]] = v;
  }

  function bind() {
    document.addEventListener('click', e => {
      const el = e.target.closest('[data-action]');
      if (!el || el.disabled) return;
      const f = actions[el.dataset.action];
      if (f) f(el, e);
    });
    document.addEventListener('keydown', e => {
      const el = e.target;
      if ((e.key === 'Enter' || e.key === ' ') && el.matches && el.matches('[data-action]:not(button):not(input)')) {
        e.preventDefault();
        el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      }
    });
    document.addEventListener('input', e => {
      const el = e.target;
      if (el.dataset.input === 'alloc') Store.set(s => { s.profile.alloc[el.dataset.key] = Number(el.value); });
      else if (el.dataset.change === 'card' && el.dataset.live) Coach.cardInput(el, true);
    });
    document.addEventListener('change', e => {
      const el = e.target;
      if (el.dataset.input === 'alloc') return Coach.recheckSoon({ reason: '调整了每月分配' });
      if (el.dataset.change === 'card') return Coach.cardInput(el, false);
      if (el.dataset.change === 'profile') {
        Store.set(s => setPath(s.profile, el.dataset.path, Math.max(0, Number(el.value) || 0)));
        return Coach.recheckSoon({ reason: '画像里的数字有变化' });
      }
      if (el.dataset.change === 'name') Store.set(s => { s.user.name = el.value.trim().slice(0, 8) || '我'; });
    });
    $('composer').addEventListener('submit', e => {
      e.preventDefault();
      const v = $('input').value;
      if (!v.trim()) return;
      $('input').value = '';
      Coach.text(v);
    });
  }

  function init() {
    Store.init();
    Store.on(render);
    Charts.bind();
    bind();
    render();
    Coach.init();
    setTimeout(tick, 1500);
    setInterval(tick, 15000);
  }

  return { init, render, showTab, points, addTask, completeTask, snoozeTask };
})();

App.init();
