/* Monetra — My room (pre-rendered isometric room, live overlays and character sprites)
 * Everything in the room maps to a topic: tap it, the character walks over, and the coach starts with that context.
 */
'use strict';

import { $t } from './i18n';
import { U } from './util';
import { DATA } from './data';
import { Engine } from './engine';
import { inspectProfile } from './data-contract';
import { App, UI } from './app';
import META from './room-meta.json';

export const Room = (() => {
  // The room is pre-rendered from CC0 3D packs (public/room/CREDITS.md); this file only places the live layers on top:
  // decor and state patches, notes and dates drawn onto the walls, click areas, and the character sprite.
  const BASE = `${import.meta.env?.BASE_URL ?? '/'}room/`;
  const [VW, VH] = META.size;
  const HOME_X = META.spots.home;
  const M = n => U.money(n);
  const img = (file, [x, y, w, h]) => `<image href="${BASE}${file}" x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="none"/>`;
  const patch = id => META.patches[id] ? img(`${id}.webp`, META.patches[id]) : '';
  const mat = m => `matrix(${m.slice(0, 4).map(v => v / 100).join(' ')} ${m[4]} ${m[5]})`;   // unit square = 100 × 100
  // text lying on a wall: anchored at (u, v) of that wall rectangle, drawn at its normal size along the wall's slant
  const wallText = (m, u, v, cls, text) => {
    const la = Math.hypot(m[0], m[1]), lb = Math.hypot(m[2], m[3]);
    const x = m[4] + u * m[0] + v * m[2], y = m[5] + u * m[1] + v * m[3];
    return `<text transform="matrix(${m[0] / la} ${m[1] / la} ${m[2] / lb} ${m[3] / lb} ${x.toFixed(1)} ${y.toFixed(1)})" text-anchor="middle" class="${cls}">${text}</text>`;
  };
  // where the avatar stands for each thing: purchases on the wish board go to the board, the rest to their own spot
  const spotOf = id => META.spots[id] ?? (id === 'laptop' ? META.spots.laptop : id === 'trip' ? META.spots.trip : META.spots.board);

  function tipFor(p) {
    if (!p) return '';
    const st = p.bought ? $t('room.bought') : p.status === 'planned' ? $t('room.plannedFor', { month: U.monthLabel(p.plannedMonth) }) : $t('room.intent');
    return `${p.icon} ${p.name} · ${M(p.plannedPrice ?? p.price)} · ${st}`;
  }
  const hot = (id, label, tip) => `class="hot" data-action="room" data-hot="${id}" tabindex="0" role="button" aria-label="${U.esc(label)}" data-tip="${U.esc(tip)}"`;
  const area = key => `<polygon class="room-hot" points="${META.hot[key]}"/>`;

  /* ---------- Scene ---------- */
  function scene(s) {
    const owned = id => s.decor.owned.includes(id) && !s.decor.hidden.includes(id);
    const e = Engine.ef(s.profile);
    const lap = s.purchases.find(p => p.id === 'laptop'), trip = s.purchases.find(p => p.id === 'trip');
    return `<svg class="room-svg" viewBox="0 0 ${VW} ${VH}" role="group" aria-label="${U.esc($t('room.aria'))}">
  <image href="${BASE}room.webp" x="0" y="0" width="${VW}" height="${VH}"/>
  ${['lights', 'painting', 'plant', 'rug', 'lamp', 'cat'].filter(owned).map(id => `<g class="decor-in">${patch(id)}</g>`).join('')}
  ${s.profile.kidAge != null ? patch('kid') : ''}
  ${lap?.bought ? patch('laptopNew') : ''}
  ${trip?.bought ? patch('tripBought') : ''}
  ${calendar(s)}
  ${wishboard(s)}
  ${shelf(s, e)}
  ${laptop(s, lap)}
  <g ${hot('trip', $t('room.suitcase'), trip ? tipFor(trip) : $t('room.suitcaseTip'))}>${area('trip')}</g>
  <g ${hot('retire', $t('room.futureMe'), $t('room.retireTip'))}>${area('retire')}</g>
  ${s.profile.kidAge != null && META.hot.edu ? `<g ${hot('edu', $t('room.drawing'), $t('room.drawingTip'))}>${area('edu')}</g>` : ''}
  ${avatar(s)}
</svg>`;
  }

  function calendar(s) {
    const pend = s.tasks.filter(t => t.status === 'todo').sort((a, b) => a.due.localeCompare(b.due));
    const next = pend[0], d = next ? new Date(next.due) : null;
    const tip = pend.length ? $t('room.calTip', { n: pend.length, title: next.title, when: U.fmtDT(next.due) }) : $t('room.calEmpty');
    const [bx, by] = META.calBadge;
    return `<g ${hot('calendar', $t('room.reminders'), tip)}>
      ${wallText(META.calHead, 0.5, 0.74, 't-cal-m', d ? $t('room.calMonth', { m: d.getMonth() + 1 }) : $t('room.calHead'))}
      ${wallText(META.calFace, 0.5, 0.66, 't-cal-d', d ? d.getDate() : '—')}
      ${pend.length ? `<circle cx="${bx}" cy="${by}" r="8" fill="#C2573A"/><text x="${bx}" y="${by + 3.4}" text-anchor="middle" class="t-badge">${pend.length}</text>` : ''}
      ${area('calendar')}
    </g>`;
  }

  function wishboard(s) {
    const items = s.purchases.filter(p => p.status !== 'dropped').slice(0, 3);
    return `<g>
      ${items.map((p, i) => {
        const badge = p.bought
          ? `<text x="50" y="90" text-anchor="middle" class="t-stamp">${$t('room.stamp')}</text>`
          : p.status === 'planned' ? `<circle cx="82" cy="18" r="13" fill="#2F5D50"/><path d="M75 18 l5 5 l9 -10" stroke="#fff" stroke-width="4" fill="none"/>` : '';
        return `<g ${hot(p.id, p.name, tipFor(p))}>${patch(`note${i}`)}
          <g transform="${mat(META.notes[i])}"><text x="50" y="64" text-anchor="middle" class="t-emoji">${p.icon}</text>${badge}<rect class="room-hot" width="100" height="100"/></g>
        </g>`;
      }).join('')}
      ${wallText(META.boardLabel, 0.5, 0.85, 't-label', $t('room.wishWall'))}
    </g>`;
  }

  function shelf(s, e) {
    const ready = s.tax.docs.filter(d => d.status === 'verified' || d.status === 'na').length;
    const [lx, ly] = META.efLabel, pct = `${Math.round(e.pct * 100)}%`, w = Math.max(30, Math.ceil(U.textW(pct, 9)) + 14);
    return `<g ${hot('ef', $t('room.ef'), $t('room.efTip', { cur: M(e.current), target: M(e.target), pct: Math.round(e.pct * 100) }))}>
        ${area('ef')}<rect x="${lx - w / 2}" y="${ly - 20}" width="${w}" height="15" rx="7.5" fill="#FBF9F4" stroke="#D9CFC0"/><text x="${lx}" y="${ly - 9.2}" text-anchor="middle" class="t-jar">${pct}</text>
      </g>
      <g ${hot('tax', $t('room.taxDocs'), $t('room.taxTip', { ready, n: s.tax.docs.length }))}>${area('tax')}</g>`;
  }

  function laptop(s, lap) {
    const planned = lap && lap.status === 'planned' && !lap.bought;
    const [nx, ny] = META.laptopNote;
    return `<g ${hot('laptop', $t('room.laptop'), lap ? tipFor(lap) : $t('room.laptopTip'))}>
      ${area('laptop')}
      ${planned ? `<g transform="rotate(6 ${nx} ${ny})"><rect x="${nx - 4}" y="${ny - 16}" width="30" height="17" rx="1.5" fill="#F3EAD8" stroke="#D9CFC0"/><text x="${nx + 11}" y="${ny - 4.6}" text-anchor="middle" class="t-note">${$t('room.sticky', { y: Number(lap.plannedMonth.slice(0, 4)), m: Number(lap.plannedMonth.slice(5)) })}</text></g>` : ''}
    </g>`;
  }

  const characterOf = u => (DATA.AVATAR.characters.includes(u.character) ? u.character : DATA.AVATAR.default);

  function avatar(s) {
    const u = s.user, a = UI.avatar, [fw, fh] = META.sprite.frame, [fx, fy] = META.sprite.foot;
    const bubble = a.bubble ? (() => {
      const w = Math.max(44, Math.ceil(U.textW(a.bubble, 10)) + 18), top = -fy - 4;
      return `<g class="av-bubble" data-k="bubble-${U.esc(a.bubble)}"><rect x="${-w / 2}" y="${top - 21}" width="${w}" height="21" rx="10.5" fill="#fff" stroke="#e7d8c3"/><path d="M-4 ${top - 0.5} l4 6 l4 -6z" fill="#fff"/><text x="0" y="${top - 6.6}" text-anchor="middle" class="t-bubble">${U.esc(a.bubble)}</text></g>`;
    })() : '';
    return `<g class="avatar${a.walking ? ' walking' : ''}" data-k="avatar" style="transform:translate(${a.x}px,${META.floorY}px)" data-action="room" data-hot="me" role="img" aria-label="${U.esc($t('room.avatarAria', { name: u.name }))}">
      <ellipse cx="0" cy="0" rx="17" ry="5.5" fill="rgba(60,45,25,.16)"/>
      <g class="av-body"><g class="av-face${a.walking && a.dir < 0 ? ' left' : ''}">
        <svg x="${-fx}" y="${-fy}" width="${fw}" height="${fh}" viewBox="0 0 ${fw} ${fh}" overflow="hidden"><image class="av-sheet" href="${BASE}characters/${characterOf(u)}.webp" width="${fw * META.sprite.frames}" height="${fh}"/></svg>
      </g></g>
      ${bubble}
    </g>`;
  }

  /* ---------- Below the room: customizing, topic list, decor shop ---------- */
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
    <div class="mini-sec mini-fold"><h4><button type="button" class="mini-toggle" data-action="shop-toggle" aria-expanded="${UI.shopOpen}" aria-controls="decorShop"><span>${$t('room.decor')} <span class="muted">${$t('room.points', { n: s.points })}</span></span><span class="panel-chevron" aria-hidden="true"><svg viewBox="0 0 16 16" fill="none"><path d="m4 6 4 4 4-4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></span></button></h4>
      <div class="shop" id="decorShop"${UI.shopOpen ? '' : ' hidden'}>${shop(s)}</div>
      <div class="points-help"><button type="button" class="points-disclosure" data-action="points-rules" aria-expanded="${UI.pointsRules}" aria-controls="pointsRules">${$t('room.rulesQ')} <span aria-hidden="true">${UI.pointsRules ? '⌃' : '⌄'}</span></button>
        ${UI.pointsRules ? `<div id="pointsRules"><ul>${DATA.POINT_RULES.map(([r, n]) => `<li><span>${r}</span><b>+${n}</b></li>`).join('')}</ul>
        <p>${$t('room.rulesNote')}</p></div>` : ''}
      </div>
    </div>`;
  }

  function editor(u) {
    const E = $t('room.editor'), list = DATA.AVATAR.characters, cur = characterOf(u);
    return `<div class="av-editor">
      <label class="av-row"><span>${E.name}</span><input data-change="name" value="${U.esc(u.name)}" maxlength="${E.nameMax}"></label>
      <div class="av-row av-looks"><span>${E.look}</span>${list.map((c, i) => `<button type="button" class="look${cur === c ? ' on' : ''}" data-action="avatar" data-f="character" data-v="${c}" aria-pressed="${cur === c}" aria-label="${U.esc($t('room.editor.lookAria', { n: i + 1, total: list.length }))}" style="background-image:url(${BASE}characters/${c}.webp)"></button>`).join('')}</div>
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
    return `<button type="button" class="thing" data-action="assets-open"><span>🏦</span><b>${$t('assets.room')}</b></button>` + rows.map(([id, icon, name, st]) => `<button type="button" class="thing" data-action="room" data-hot="${id}"><span>${icon}</span><b>${U.esc(name)}</b><em>${U.esc(st)}</em></button>`).join('');
  }

  function shop(s) {
    return DATA.DECOR.map(d => {
      const owned = s.decor.owned.includes(d.id), shown = owned && !s.decor.hidden.includes(d.id);
      const btn = owned
        ? `<button type="button" class="btn btn-xs ${shown ? '' : 'btn-ghost'}" data-action="decor-toggle" data-id="${d.id}">${shown ? $t('room.placed') : $t('room.stored')}</button>`
        : `<button type="button" class="btn btn-xs btn-gold" data-action="decor-buy" data-id="${d.id}"${s.points < d.cost ? ' disabled' : ''}>⭐ ${d.cost}</button>`;
      return `<div class="decor${owned ? ' owned' : ''}"><span class="decor-i"><img src="${BASE}${d.id}.webp" alt="" loading="lazy"></span><span class="decor-n">${d.name}</span>${btn}</div>`;
    }).join('');
  }

  function render(s) {
    if (inspectProfile(s.profile).status !== 'ready') return `<button type="button" class="thing" data-action="assets-open">${$t('assets.room')}</button><section class="sec" role="status"><h3>${$t('dataQuality.title')}</h3><p>${$t('dataQuality.incomplete')}</p></section>`;
    return `<div class="room-scene">${scene(s)}</div>${side(s)}`;
  }

  /* ---------- Character movement ---------- */
  let bubbleTimer = null, walkTimer = null;
  function walkTo(id) {
    const x = spotOf(id) ?? HOME_X;
    if (x === UI.avatar.x) return;
    UI.avatar.dir = x < UI.avatar.x ? -1 : 1;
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
