/* 小小的我 · Demo —— 我的房间（SVG 插画 + 小人 + 装饰）
 * 房间里的东西都对应一个事项：点它，小人走过去，教练带着上下文开聊。
 */
'use strict';

import { $t } from './i18n';
import { U } from './util';
import { DATA } from './data';
import { Engine } from './engine';
import { inspectProfile } from './data-contract';
import { App, UI } from './app';

export const Room = (() => {
  const HOME_X = 205;
  // 小人走到哪里（脚的位置）
  const SPOTS = { laptop: 160, calendar: 160, trip: 282, robot: 236, ef: 292, retire: 304, tax: 318, edu: 300, plant: 186 };
  const M = n => U.money(n);

  function tipFor(p) {
    if (!p) return '';
    const st = p.bought ? $t('room.bought') : p.status === 'planned' ? $t('room.plannedFor', { month: U.monthLabel(p.plannedMonth) }) : $t('room.intent');
    return `${p.icon} ${p.name} · ${M(p.plannedPrice ?? p.price)} · ${st}`;
  }
  const isNight = () => { const h = new Date().getHours(); return h < 6 || h >= 19; };
  const hot = (id, label, tip) => `class="hot" data-action="room" data-hot="${id}" tabindex="0" role="button" aria-label="${U.esc(label)}" data-tip="${U.esc(tip)}"`;

  /* ---------- 场景 ---------- */
  function scene(s) {
    const owned = id => s.decor.owned.includes(id) && !s.decor.hidden.includes(id);
    const night = isNight();
    const e = Engine.ef(s.profile);
    return `<svg class="room-svg" viewBox="0 0 360 250" role="group" aria-label="${U.esc($t('room.aria'))}">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">${night
      ? '<stop offset="0" stop-color="#27325c"/><stop offset="1" stop-color="#4a5486"/>'
      : '<stop offset="0" stop-color="#9fd3f2"/><stop offset="1" stop-color="#e6f5fd"/>'}</linearGradient>
    <pattern id="wp" width="18" height="18" patternUnits="userSpaceOnUse"><circle cx="4" cy="4" r="1.3" fill="#ecd8bd"/><circle cx="13" cy="13" r="1.3" fill="#ecd8bd"/></pattern>
    <radialGradient id="glow"><stop offset="0" stop-color="#ffe7a3" stop-opacity=".9"/><stop offset="1" stop-color="#ffe7a3" stop-opacity="0"/></radialGradient>
    <linearGradient id="screen" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#9be3ff"/><stop offset="1" stop-color="#6aa8ff"/></linearGradient>
    <clipPath id="jarClip"><rect x="281.5" y="47.5" width="25" height="31" rx="7"/></clipPath>
  </defs>
  <rect width="360" height="182" fill="#f6e5cd"/>
  <rect width="360" height="182" fill="url(#wp)"/>
  <rect y="182" width="360" height="68" fill="#d8b085"/>
  <g stroke="#c89f70" stroke-width="1">
    <line x1="0" y1="198" x2="360" y2="198"/><line x1="0" y1="216" x2="360" y2="216"/><line x1="0" y1="235" x2="360" y2="235"/>
    <line x1="64" y1="182" x2="64" y2="198"/><line x1="174" y1="182" x2="174" y2="198"/><line x1="292" y1="182" x2="292" y2="198"/>
    <line x1="112" y1="198" x2="112" y2="216"/><line x1="232" y1="198" x2="232" y2="216"/>
    <line x1="42" y1="216" x2="42" y2="235"/><line x1="202" y1="216" x2="202" y2="235"/><line x1="322" y1="216" x2="322" y2="235"/>
    <line x1="140" y1="235" x2="140" y2="250"/><line x1="262" y1="235" x2="262" y2="250"/>
  </g>
  <rect y="178" width="360" height="6" fill="#ead1ae"/>
  ${owned('lights') ? lights() : ''}
  ${windowEl(night, owned('cat'))}
  ${calendar(s)}
  ${wishboard(s)}
  ${shelf(s, e)}
  ${owned('painting') ? painting() : ''}
  ${s.profile.kidAge != null ? kidDrawing() : ''}
  ${owned('rug') ? rug() : ''}
  ${desk(s, owned('lamp'))}
  ${suitcase(s)}
  ${owned('plant') ? plant() : ''}
  ${avatar(s)}
</svg>`;
  }

  function lights() {
    const bulbs = [[22, 12, '#ffd36b'], [58, 18, '#ff9aa2'], [96, 12, '#9ad0ff'], [134, 17, '#b8f2a5'], [172, 12, '#ffd36b'], [210, 18, '#ff9aa2'], [248, 12, '#9ad0ff'], [286, 17, '#b8f2a5'], [324, 12, '#ffd36b']];
    return `<g class="decor-in"><path d="M0 8 Q40 24 80 10 T160 10 T240 10 T320 10 T400 10" stroke="#8b6b4a" stroke-width="1" fill="none"/>
      ${bulbs.map(([x, y, c]) => `<circle cx="${x}" cy="${y}" r="6" fill="${c}" opacity=".25"/><circle cx="${x}" cy="${y}" r="2.6" fill="${c}"/>`).join('')}</g>`;
  }

  function windowEl(night, cat) {
    const sky = night
      ? '<circle cx="84" cy="42" r="7" fill="#f8eab4"/><circle cx="87.5" cy="39.5" r="6" fill="#2d3864"/><g fill="#fff"><circle cx="40" cy="40" r="1"/><circle cx="54" cy="70" r="1"/><circle cx="76" cy="62" r=".8"/><circle cx="34" cy="78" r=".8"/></g>'
      : '<circle cx="86" cy="39" r="6.5" fill="#ffe08a"/><g fill="#fff" opacity=".92"><ellipse cx="44" cy="48" rx="11" ry="5"/><ellipse cx="51" cy="44.5" rx="7.5" ry="5.5"/><ellipse cx="80" cy="72" rx="9" ry="4"/></g>';
    return `<g>
      <rect x="18" y="20" width="90" height="80" rx="6" fill="#fffaf2" stroke="#e3cfb3" stroke-width="2"/>
      <rect x="25" y="27" width="76" height="66" rx="3" fill="url(#sky)"/>
      ${sky}
      <line x1="63" y1="27" x2="63" y2="93" stroke="#fffaf2" stroke-width="3"/>
      <line x1="25" y1="60" x2="101" y2="60" stroke="#fffaf2" stroke-width="3"/>
      <rect x="12" y="98" width="102" height="7" rx="3" fill="#ead2b0"/>
      ${cat ? catEl() : ''}
    </g>`;
  }
  function catEl() {
    return `<g class="decor-in">
      <path d="M100 96 q10 -2 8 -10" stroke="#d98c4a" stroke-width="3.2" fill="none" stroke-linecap="round"/>
      <ellipse cx="90" cy="93" rx="12" ry="5.5" fill="#e8a160"/>
      <circle cx="79" cy="91" r="5.6" fill="#e8a160"/>
      <path d="M74.5 88 l1 -5.5 l3.5 3.5z M80.5 86 l3 -4.5 l1.5 5z" fill="#e8a160"/>
      <path d="M76.5 91 q1.2 1 2.4 0 M80.5 91 q1.2 1 2.4 0" stroke="#5b3b22" stroke-width=".9" fill="none"/>
      <path d="M88 89 v3 M93 88.6 v3.4" stroke="#d98c4a" stroke-width="1.4"/>
    </g>`;
  }

  function calendar(s) {
    const pend = s.tasks.filter(t => t.status === 'todo').sort((a, b) => a.due.localeCompare(b.due));
    const next = pend[0], d = next ? new Date(next.due) : null;
    const tip = pend.length ? $t('room.calTip', { n: pend.length, title: next.title, when: U.fmtDT(next.due) }) : $t('room.calEmpty');
    return `<g ${hot('calendar', $t('room.reminders'), tip)}>
      <rect x="124" y="26" width="40" height="46" rx="5" fill="#fff" stroke="#e3cfb3" stroke-width="1.5"/>
      <path d="M124 31a5 5 0 0 1 5-5h30a5 5 0 0 1 5 5v8h-40z" fill="#e8775a"/>
      <circle cx="134" cy="26" r="2.2" fill="#9b7653"/><circle cx="154" cy="26" r="2.2" fill="#9b7653"/>
      <text x="144" y="36.6" text-anchor="middle" class="t-cal-m">${d ? $t('room.calMonth', { m: d.getMonth() + 1 }) : $t('room.calHead')}</text>
      <text x="144" y="62" text-anchor="middle" class="t-cal-d">${d ? d.getDate() : '—'}</text>
      ${pend.length ? `<circle cx="163" cy="28" r="7" fill="#d03b3b"/><text x="163" y="31.4" text-anchor="middle" class="t-badge">${pend.length}</text>` : ''}
    </g>`;
  }

  function wishboard(s) {
    const items = s.purchases.filter(p => p.status !== 'dropped').slice(0, 3);
    const pos = [[180, 30, -5], [208, 34, 4], [236, 29, -3]];
    const colors = ['#fff1a8', '#cfe6ff', '#ffd9e0'];
    return `<g>
      <rect x="172" y="20" width="96" height="74" rx="7" fill="#c9965c"/>
      <rect x="176" y="24" width="88" height="66" rx="5" fill="#ddb07a"/>
      ${items.map((p, i) => {
        const [x, y, r] = pos[i];
        const stamp = $t('room.stamp'), sw = Math.max(24, Math.ceil(U.textW(stamp, 6.5)) + 6);
        const badge = p.bought
          ? `<g transform="rotate(-14 ${x + 13} ${y + 23})"><rect x="${x + 13 - sw / 2}" y="${y + 18}" width="${sw}" height="10" rx="2" fill="none" stroke="#d03b3b" stroke-width="1.4"/><text x="${x + 13}" y="${y + 25.6}" text-anchor="middle" class="t-stamp">${stamp}</text></g>`
          : p.status === 'planned' ? `<circle cx="${x + 23}" cy="${y + 4}" r="5" fill="#1e7a34"/><path d="M${x + 20.6} ${y + 4} l1.8 1.8 l3 -3.4" stroke="#fff" stroke-width="1.4" fill="none"/>` : '';
        return `<g ${hot(p.id, p.name, tipFor(p))} transform="rotate(${r} ${x + 13} ${y + 14})">
          <rect x="${x}" y="${y}" width="26" height="28" rx="2" fill="${colors[i]}" class="note"/>
          <circle cx="${x + 13}" cy="${y + 2}" r="2.3" fill="#d0533a"/>
          <text x="${x + 13}" y="${y + 19}" text-anchor="middle" class="t-emoji">${p.icon}</text>
          ${badge}
        </g>`;
      }).join('')}
      <text x="220" y="86" text-anchor="middle" class="t-label">${$t('room.wishWall')}</text>
    </g>`;
  }

  function shelf(s, e) {
    const pct = e.pct, h = Math.round(30 * pct);
    const ready = s.tax.docs.filter(d => d.status === 'verified' || d.status === 'na').length;
    return `<g>
      <rect x="274" y="80" width="82" height="6" rx="2" fill="#b98a5a"/>
      <path d="M284 86 v8 l8 -8z M346 86 v8 l-8 -8z" fill="#a67a4e"/>
      <g ${hot('ef', $t('room.ef'), $t('room.efTip', { cur: M(e.current), target: M(e.target), pct: Math.round(pct * 100) }))}>
        <rect x="280" y="46" width="28" height="34" rx="8" fill="#eef7fc" stroke="#a9cde3" stroke-width="1.5"/>
        <rect x="280" y="${79 - h}" width="28" height="${h + 1}" fill="#f2c14e" clip-path="url(#jarClip)"/>
        <path d="M284 ${79 - h * 0.4} h20 M284 ${79 - h * 0.75} h20" stroke="#dca83a" stroke-width="1" opacity="${h > 8 ? 1 : 0}"/>
        <rect x="282" y="41" width="24" height="7" rx="2.5" fill="#c08d5d"/>
        <text x="294" y="66" text-anchor="middle" class="t-jar">${Math.round(pct * 100)}%</text>
      </g>
      <g ${hot('retire', $t('room.futureMe'), $t('room.retireTip'))}>
        <rect x="312" y="55" width="19" height="25" rx="2" fill="#fffaf2" stroke="#c08d5d" stroke-width="2"/>
        <circle cx="321.5" cy="66" r="4.6" fill="${s.user.skin}"/>
        <path d="M316.8 65 q4.7 -6.5 9.4 0" stroke="#bdbdbd" stroke-width="2.2" fill="none"/>
        <path d="M319.6 68.2 q1.9 1.4 3.8 0" stroke="#8a4a3a" stroke-width=".9" fill="none"/>
        <rect x="316" y="71.5" width="11" height="6" rx="2.5" fill="${s.user.top}"/>
      </g>
      <g ${hot('tax', $t('room.taxDocs'), $t('room.taxTip', { ready, n: s.tax.docs.length }))}>
        <rect x="336" y="53" width="5" height="10" fill="#fff" stroke="#d9cbb5" stroke-width=".8"/>
        <rect x="341" y="51" width="5" height="12" fill="#f2c14e"/>
        <rect x="346" y="54" width="5" height="9" fill="#e8775a"/>
        <rect x="334" y="60" width="19" height="20" rx="2" fill="#7d9bc9"/>
        <text x="343.5" y="74" text-anchor="middle" class="t-box">${$t('room.taxBox')}</text>
      </g>
    </g>`;
  }

  function painting() {
    return `<g class="decor-in">
      <rect x="120" y="88" width="46" height="34" rx="2" fill="#b98a5a"/>
      <rect x="123.5" y="91.5" width="39" height="27" fill="#cfe9f7"/>
      <circle cx="152" cy="98" r="3.5" fill="#ffd36b"/>
      <path d="M123.5 118.5 l10 -13 l7 8 l6 -6 l16 11z" fill="#7fb77e"/>
      <path d="M130 109 l3.5 -3.6 l2.4 2.8z" fill="#fff" opacity=".8"/>
    </g>`;
  }

  function kidDrawing() {
    return `<g ${hot('edu', $t('room.drawing'), $t('room.drawingTip'))}>
      <g transform="rotate(3 316 120)">
        <rect x="290" y="100" width="52" height="40" rx="2" fill="#fff" stroke="#eadfcd"/>
        <circle cx="301" cy="110" r="4.5" fill="#f7c948"/>
        <path d="M301 102.5 v-2 M308.5 110 h2 M295 104 l-1.4 -1.4 M307 104 l1.4 -1.4" stroke="#f7c948" stroke-width="1.3" stroke-linecap="round"/>
        <path d="M314 133 v-11 l9 -8 l9 8 v11z" fill="#ef9a7a"/>
        <rect x="320.5" y="125" width="5" height="8" fill="#8a5a3b"/>
        <path d="M293 136 q10 -3 20 0 t26 0" stroke="#6dbb6f" stroke-width="2" fill="none"/>
        <circle cx="337" cy="121" r="2.2" fill="none" stroke="#5b84d6" stroke-width="1.2"/>
        <path d="M337 123.2 v6 M334.5 126 h5 M337 129 l-2 3 M337 129 l2 3" stroke="#5b84d6" stroke-width="1.2" fill="none"/>
      </g>
      <rect x="309" y="96.5" width="14" height="6" fill="#f4e3b8" opacity=".95" transform="rotate(-6 316 99)"/>
    </g>`;
  }

  function rug() {
    return `<g class="decor-in"><ellipse cx="208" cy="222" rx="80" ry="17" fill="#e9a07f"/><ellipse cx="208" cy="222" rx="62" ry="12" fill="#f3c19f"/><ellipse cx="208" cy="222" rx="40" ry="7" fill="#e9a07f"/></g>`;
  }

  function desk(s, lamp) {
    const lap = s.purchases.find(p => p.id === 'laptop');
    const shiny = lap && lap.bought;
    const planned = lap && lap.status === 'planned' && !shiny;
    return `<g>
      ${lamp ? `<g class="decor-in"><circle cx="30" cy="112" r="28" fill="url(#glow)"/><ellipse cx="30" cy="139" rx="8" ry="2.2" fill="#7a5533"/>
        <path d="M30 139 L26 118 L33 108" stroke="#7a5533" stroke-width="2.4" fill="none" stroke-linecap="round"/><path d="M27 100 L44 104 L38 114 L23 110 Z" fill="#f2c14e"/></g>` : ''}
      <g ${hot('laptop', $t('room.laptop'), lap ? tipFor(lap) : $t('room.laptopTip'))}>
        <rect x="44" y="104" width="46" height="32" rx="3" fill="${shiny ? '#2d3340' : '#4a505c'}"/>
        <rect x="47.5" y="107.5" width="39" height="25" rx="1.5" fill="${shiny ? 'url(#screen)' : '#7c8aa0'}"/>
        ${shiny
          ? '<path d="M53 113 l3 3 l-3 3 M60 120 h8" stroke="#fff" stroke-width="1.6" fill="none" stroke-linecap="round"/><text x="80" y="129" text-anchor="middle" class="t-new">NEW</text>'
          : '<path d="M52 114 h20 M52 119 h28 M52 124 h14" stroke="#a9b5c6" stroke-width="2" stroke-linecap="round"/>'}
        <path d="M38 136 h58 l-4 5 h-50z" fill="#aeb6c1"/>
        ${planned ? `<g transform="rotate(8 92 108)"><rect x="83" y="99" width="19" height="13" fill="#fff1a8"/><text x="92.5" y="108.4" text-anchor="middle" class="t-note">${$t('room.sticky', { y: Number(lap.plannedMonth.slice(0, 4)), m: Number(lap.plannedMonth.slice(5)) })}</text></g>` : ''}
      </g>
      <rect x="100" y="125" width="11" height="13" rx="2" fill="#fff" stroke="#e3cfb3"/>
      <path d="M111 128 q4 0 4 4 q0 4 -4 4" stroke="#e3cfb3" fill="none" stroke-width="1.5"/>
      <rect x="14" y="140" width="126" height="8" rx="2" fill="#a7774c"/>
      <rect x="20" y="148" width="6" height="42" fill="#946840"/><rect x="128" y="148" width="6" height="42" fill="#946840"/>
      <rect x="88" y="148" width="40" height="16" rx="2" fill="#b98a5d"/><circle cx="108" cy="156" r="1.6" fill="#7a5533"/>
    </g>`;
  }

  function suitcase(s) {
    const trip = s.purchases.find(p => p.id === 'trip');
    return `<g ${hot('trip', $t('room.suitcase'), trip ? tipFor(trip) : $t('room.suitcaseTip'))}>
      <path d="M311 150 v-8 a4 4 0 0 1 4 -4 h12 a4 4 0 0 1 4 4 v8" stroke="#2f6f66" stroke-width="3" fill="none"/>
      <rect x="300" y="149" width="42" height="44" rx="7" fill="#4aa3a2"/>
      <rect x="308" y="149" width="4" height="44" fill="#3c8f8e"/><rect x="330" y="149" width="4" height="44" fill="#3c8f8e"/>
      <circle cx="307" cy="196" r="3" fill="#2b2b2b"/><circle cx="335" cy="196" r="3" fill="#2b2b2b"/>
      <circle cx="321" cy="170" r="7.5" fill="#fff1a8"/><text x="321" y="173.6" text-anchor="middle" class="t-emoji-s">✈</text>
      ${trip && trip.bought ? '<rect x="303" y="181" width="16" height="8" rx="2" fill="#e8775a" transform="rotate(-8 311 185)"/><circle cx="335" cy="156" r="4" fill="#ffd36b"/>' : ''}
    </g>`;
  }

  function plant() {
    return `<g class="decor-in">
      <path d="M163 196 h22 l-3 -20 h-16z" fill="#c9784f"/>
      <rect x="164" y="174" width="20" height="4" rx="1.5" fill="#b4673f"/>
      <g fill="#5fae66"><ellipse cx="166" cy="164" rx="5" ry="10" transform="rotate(-30 166 164)"/><ellipse cx="182" cy="162" rx="5" ry="11" transform="rotate(28 182 162)"/>
        <ellipse cx="174" cy="156" rx="5" ry="12"/><ellipse cx="160" cy="172" rx="4" ry="8" transform="rotate(-62 160 172)"/><ellipse cx="189" cy="171" rx="4" ry="8" transform="rotate(60 189 171)"/></g>
      <path d="M174 174 v-16 M174 172 l-7 -8 M174 172 l8 -9" stroke="#3f8a48" stroke-width="1.2" fill="none"/>
    </g>`;
  }

  function hair(u) {
    const c = u.hairColor;
    const cap = `<path d="M-14 -51 Q-15.5 -68 0 -67.5 Q15.5 -68 14 -51 Q12.5 -59 6.5 -60.5 Q-1.5 -56.5 -9.5 -60 Q-13 -57 -14 -51Z" fill="${c}"/>`;
    if (u.hair === 'long') return `<path d="M-14.5 -55 Q-18 -36 -10 -30 L-8.5 -47Z M14.5 -55 Q18 -36 10 -30 L8.5 -47Z" fill="${c}"/>${cap}`;
    if (u.hair === 'bun') return `<circle cx="0" cy="-70" r="6.5" fill="${c}"/>${cap}`;
    return cap;
  }

  function avatar(s) {
    const u = s.user, a = UI.avatar;
    const bubble = a.bubble ? (() => {
      const w = Math.max(44, Math.ceil(U.textW(a.bubble, 10)) + 18);
      return `<g class="av-bubble" data-k="bubble-${U.esc(a.bubble)}"><rect x="${-w / 2}" y="-97" width="${w}" height="21" rx="10.5" fill="#fff" stroke="#e7d8c3"/><path d="M-4 -76.5 l4 6 l4 -6z" fill="#fff"/><text x="0" y="-82.6" text-anchor="middle" class="t-bubble">${U.esc(a.bubble)}</text></g>`;
    })() : '';
    return `<g class="avatar${a.walking ? ' walking' : ''}" data-k="avatar" style="transform:translate(${a.x}px,214px)" data-action="room" data-hot="me" role="img" aria-label="${U.esc($t('room.avatarAria', { name: u.name }))}">
      <ellipse cx="0" cy="0" rx="15" ry="3.5" fill="rgba(80,50,20,.18)"/>
      <g class="av-body">
        <rect x="-8" y="-17" width="6.5" height="15" rx="3" fill="#4b5563"/>
        <rect x="1.5" y="-17" width="6.5" height="15" rx="3" fill="#4b5563"/>
        <ellipse cx="-5" cy="-2" rx="5" ry="2.6" fill="#2b2b2b"/><ellipse cx="5" cy="-2" rx="5" ry="2.6" fill="#2b2b2b"/>
        <path d="M-13 -15 Q-14.5 -38 0 -39 Q14.5 -38 13 -15Z" fill="${u.top}"/>
        <rect x="-18" y="-36" width="6" height="17" rx="3" fill="${u.top}" transform="rotate(10 -15 -36)"/>
        <rect x="12" y="-36" width="6" height="17" rx="3" fill="${u.top}" transform="rotate(-10 15 -36)"/>
        <circle cx="-17.5" cy="-19.5" r="3" fill="${u.skin}"/><circle cx="17.5" cy="-19.5" r="3" fill="${u.skin}"/>
        <circle cx="0" cy="-52" r="13.5" fill="${u.skin}"/>
        ${hair(u)}
        <g class="av-eyes"><ellipse cx="-4.6" cy="-50.5" rx="1.6" ry="2.1" fill="#2b2420"/><ellipse cx="4.6" cy="-50.5" rx="1.6" ry="2.1" fill="#2b2420"/></g>
        <circle cx="-8.2" cy="-46" r="2.4" fill="#f29b8b" opacity=".45"/><circle cx="8.2" cy="-46" r="2.4" fill="#f29b8b" opacity=".45"/>
        <path d="M-3 -45 Q0 -42.6 3 -45" stroke="#8a4a3a" stroke-width="1.3" fill="none" stroke-linecap="round"/>
      </g>
      ${bubble}
    </g>`;
  }

  /* ---------- 房间下方：装扮、事项列表、装饰商店 ---------- */
  function side(s) {
    const u = s.user;
    return `
    <div class="room-who">
      <div class="room-identity">${$t('room.title', { name: `<b>${U.esc(u.name)}</b>` })}<div class="muted small">${U.esc($t('room.household', { household: s.profile.household }))}</div></div>
      <button type="button" class="btn btn-sm btn-ghost" data-action="avatar-edit">${UI.avatarEdit ? $t('room.done') : $t('room.dressUp')}</button>
    </div>
    ${UI.avatarEdit ? editor(u) : ''}
    <p class="room-hint">${$t('room.hint')}</p>
    <div class="mini-sec"><h4>${$t('room.things')}</h4><div class="things">${things(s)}</div></div>
    <div class="mini-sec"><h4>${$t('room.decor')} <span class="muted">${$t('room.points', { n: s.points })}</span></h4>
      <div class="shop">${shop(s)}</div>
      <div class="points-help"><button type="button" class="points-disclosure" data-action="points-rules" aria-expanded="${UI.pointsRules}" aria-controls="pointsRules">${$t('room.rulesQ')} <span aria-hidden="true">${UI.pointsRules ? '⌃' : '⌄'}</span></button>
        ${UI.pointsRules ? `<div id="pointsRules"><ul>${DATA.POINT_RULES.map(([r, n]) => `<li><span>${r}</span><b>+${n}</b></li>`).join('')}</ul>
        <p>${$t('room.rulesNote')}</p></div>` : ''}
      </div>
    </div>`;
  }

  function editor(u) {
    const E = $t('room.editor');
    const sw = (field, list) => list.map(c => `<button type="button" class="sw${u[field] === c ? ' on' : ''}" style="background:${c}" data-action="avatar" data-f="${field}" data-v="${c}" aria-label="${U.esc(`${E[field]} ${c}`)}"></button>`).join('');
    return `<div class="av-editor">
      <label class="av-row"><span>${E.name}</span><input data-change="name" value="${U.esc(u.name)}" maxlength="${E.nameMax}"></label>
      <div class="av-row"><span>${E.hair}</span>${DATA.AVATAR.hair.map(([v, l]) => `<button type="button" class="pill-btn${u.hair === v ? ' on' : ''}" data-action="avatar" data-f="hair" data-v="${v}">${l}</button>`).join('')}</div>
      <div class="av-row"><span>${E.hairColor}</span>${sw('hairColor', DATA.AVATAR.hairColor)}</div>
      <div class="av-row"><span>${E.top}</span>${sw('top', DATA.AVATAR.top)}</div>
      <div class="av-row"><span>${E.skin}</span>${sw('skin', DATA.AVATAR.skin)}</div>
    </div>`;
  }

  function things(s) {
    const e = Engine.ef(s.profile);
    const pend = s.tasks.filter(t => t.status === 'todo').length;
    const ready = s.tax.docs.filter(d => d.status === 'verified' || d.status === 'na').length;
    const TH = $t('room.list');
    const rows = s.purchases.filter(p => p.status !== 'dropped').map(p => [p.id, p.icon, p.name,
      p.bought ? TH.bought : p.status === 'planned' ? $t('room.list.planned', { month: U.monthLabel(p.plannedMonth) }) : TH.intent]);
    rows.push(['ef', '🛟', TH.ef, `${Math.round(e.pct * 100)}%`]);
    if (s.profile.kidAge != null) rows.push(['edu', '🎒', TH.edu, 'RESP']);   // no children, no education fund (SEG-02)
    rows.push(['retire', '🌅', TH.retire, TH.retireSt]);
    rows.push(['tax', '🧾', TH.tax, `${ready}/${s.tax.docs.length}`]);
    rows.push(['calendar', '📅', TH.calendar, pend ? $t('room.list.todo', { n: pend }) : TH.none]);
    return `<button type="button" class="thing" data-action="assets-open"><span>🏦</span><b>${$t('assets.room')}</b><em>${$t('assets.manage')}</em></button>` + rows.map(([id, icon, name, st]) => `<button type="button" class="thing" data-action="room" data-hot="${id}"><span>${icon}</span><b>${U.esc(name)}</b><em>${U.esc(st)}</em></button>`).join('');
  }

  function shop(s) {
    return DATA.DECOR.map(d => {
      const owned = s.decor.owned.includes(d.id), shown = owned && !s.decor.hidden.includes(d.id);
      const btn = owned
        ? `<button type="button" class="btn btn-xs ${shown ? '' : 'btn-ghost'}" data-action="decor-toggle" data-id="${d.id}">${shown ? $t('room.placed') : $t('room.stored')}</button>`
        : `<button type="button" class="btn btn-xs btn-gold" data-action="decor-buy" data-id="${d.id}"${s.points < d.cost ? ' disabled' : ''}>⭐ ${d.cost}</button>`;
      return `<div class="decor${owned ? ' owned' : ''}"><span class="decor-i">${d.icon}</span><span class="decor-n">${d.name}</span>${btn}</div>`;
    }).join('');
  }

  function render(s) {
    if (inspectProfile(s.profile).status !== 'ready') return `<button type="button" class="thing" data-action="assets-open">${$t('assets.room')}</button><section class="sec" role="status"><h3>${$t('dataQuality.title')}</h3><p>${$t('dataQuality.incomplete')}</p></section>`;
    return `<div class="room-scene">${scene(s)}</div>${side(s)}`;
  }

  /* ---------- 小人动作 ---------- */
  let bubbleTimer = null, walkTimer = null;
  function walkTo(id) {
    const x = SPOTS[id] ?? HOME_X;
    if (x === UI.avatar.x) return;
    UI.avatar.x = x;
    UI.avatar.walking = true;
    App.render();
    clearTimeout(walkTimer);
    walkTimer = setTimeout(() => { UI.avatar.walking = false; App.render(); }, 950);
  }
  function say(text, ms = 2400) {
    UI.avatar.bubble = text;
    App.render();
    clearTimeout(bubbleTimer);
    bubbleTimer = setTimeout(() => { UI.avatar.bubble = null; App.render(); }, ms);
  }

  return { render, walkTo, say, HOME_X };
})();
