/* Monetra — shared helpers */
'use strict';

import { $t } from './i18n';
import { DATA } from './data';

export const U = (() => {
  const CUR = '$';   // Canadian dollars
  const nf = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 0 });
  const pad = n => String(n).padStart(2, '0');

  // opt.cents: keep cents when there are any (e.g. a $111.25 benefit payment); otherwise whole dollars
  function money(n, opt = {}) {
    if (n == null || !isFinite(n)) return '—';
    const r = opt.cents ? Math.round(n * 100) / 100 : Math.round(n);
    const body = CUR + (Number.isInteger(r) ? nf.format(Math.abs(r)) : Math.abs(r).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
    if (r < 0) return '−' + body;
    return (opt.sign && r > 0 ? '+' : '') + body;
  }
  // Axis ticks: 0 / $5k / $12.5k
  function compact(n) {
    if (n === 0) return '0';
    if (Math.abs(n) < 1000) return `${n < 0 ? '−' : ''}${CUR}${Math.abs(Math.round(n))}`;
    const k = n / 1000;
    return `${k < 0 ? '−' : ''}${CUR}${Number.isInteger(k) ? Math.abs(k) : Math.abs(k).toFixed(1)}k`;
  }
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const md = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\n/g, '<br>');
  let seq = 0;
  const uid = p => `${p}${Date.now().toString(36)}${(seq++).toString(36)}`;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const sum = (arr, f = x => x) => arr.reduce((t, x) => t + (Number(f(x)) || 0), 0);
  const wait = ms => new Promise(r => setTimeout(r, ms));
  function debounce(fn, ms) {
    let h;
    return (...a) => { clearTimeout(h); h = setTimeout(() => fn(...a), ms); };
  }

  // Months are always 'YYYY-MM'
  const ym = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
  const parseYM = s => s.split('-').map(Number);
  const addMonths = (s, k) => { const [y, m] = parseYM(s); return ym(new Date(y, m - 1 + k, 1)); };
  const monthDiff = (a, b) => { const [ya, ma] = parseYM(a), [yb, mb] = parseYM(b); return (yb - ya) * 12 + (mb - ma); };
  // How months and dates are written comes from fmt in locales/en.js
  const monthLabel = s => { if (!s) return '—'; const [y, m] = parseYM(s); return $t('fmt.month', { y, m, cur: y === DATA.BASE_YEAR }); };
  const monthShort = s => { const [y, m] = parseYM(s); return $t('fmt.monthShort', { y, m }); };
  const dateAt = (s, day = 1, hour = 20) => { const [y, m] = parseYM(s); return new Date(y, m - 1, day, hour, 0).toISOString(); };
  function fmtDT(iso) {
    const d = new Date(iso);
    return $t('fmt.dateTime', { y: d.getFullYear(), cur: d.getFullYear() === DATA.NOW.getFullYear(), m: d.getMonth() + 1, d: d.getDate(), h: d.getHours(), hh: pad(d.getHours()), mi: pad(d.getMinutes()) });
  }
  // 'YYYY-MM-DD' → a date without a time
  // 'YYYY-MM-DD' is a calendar date; a full timestamp (e.g. when something was confirmed) shows the local day it happened
  function fmtDate(v) {
    const s = String(v), at = s.includes('T') ? new Date(s) : null;
    const [y, m, d] = at ? [at.getFullYear(), at.getMonth() + 1, at.getDate()] : s.split('-').map(Number);
    return $t('fmt.date', { y, m, d, cur: y === DATA.NOW.getFullYear() });
  }
  const list = arr => $t('fmt.list', { a: arr });          // "a, b and c"
  const cap = s => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);   // capitalize a sentence
  // Estimate text width (SVG can't size itself): emoji and wide characters count as 1 em, most letters about half
  function textW(s, size) {
    let w = 0;
    for (const c of String(s)) {
      const cp = c.codePointAt(0);
      w += cp >= 0x2e80 || (cp >= 0x2190 && cp < 0x2c00) ? 1 : /[\sil.,:;'’!|]/.test(c) ? 0.3 : /[A-Z0-9mw$]/.test(c) ? 0.66 : 0.55;
    }
    return w * size;
  }
  const toInput = iso => { const d = new Date(iso); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const fromInput = v => new Date(v).toISOString();
  function daysFrom(base, days, hour = 20) {
    const d = new Date(base);
    d.setDate(d.getDate() + days);
    d.setHours(hour, 0, 0, 0);
    return d.toISOString();
  }

  // Accepts "1.2k", "12k" and "12000"
  function parseAmount(t) {
    const m = String(t).replace(/,/g, '').match(/(\d+(?:\.\d+)?)\s*(k)?/i);
    if (!m) return null;
    let v = parseFloat(m[1]);
    if (m[2]) v *= 1000;
    return Math.round(v);
  }

  /* ---- morph: merge new HTML into the existing DOM, keeping focus, scroll, slider drags and CSS transitions ---- */
  const keyOf = n => (n.nodeType === 1 ? n.getAttribute('data-k') : null);
  function morph(el, html) {
    const tpl = document.createElement('template');
    tpl.innerHTML = html;
    patchChildren(el, tpl.content);
  }
  function patchChildren(from, to) {
    const keyed = new Map();
    for (let c = from.firstChild; c; c = c.nextSibling) { const k = keyOf(c); if (k) keyed.set(k, c); }
    let cur = from.firstChild;
    for (let t = to.firstChild; t;) {
      const next = t.nextSibling;
      const k = keyOf(t);
      let match = null;
      if (k) { const c = keyed.get(k); if (c && c.nodeName === t.nodeName) { match = c; keyed.delete(k); } }
      else if (cur && !keyOf(cur) && cur.nodeType === t.nodeType && cur.nodeName === t.nodeName) match = cur;
      if (match) {
        if (match === cur) cur = cur.nextSibling;
        else from.insertBefore(match, cur);
        patchNode(match, t);
      } else {
        from.insertBefore(t, cur);
      }
      t = next;
    }
    while (cur) { const nx = cur.nextSibling; from.removeChild(cur); cur = nx; }
  }
  function patchNode(a, b) {
    if (a.nodeType === 3 || a.nodeType === 8) { if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue; return; }
    if (a.nodeType !== 1) return;
    const tag = a.nodeName;
    for (const { name, value } of Array.from(b.attributes)) if (a.getAttribute(name) !== value) a.setAttribute(name, value);
    for (const { name } of Array.from(a.attributes)) {
      if (name === 'open' && tag === 'DETAILS') continue;   // the user controls whether it is open
      if (!b.hasAttribute(name)) a.removeAttribute(name);
    }
    if (tag === 'INPUT') {
      if (a.hasAttribute('data-keep')) return;              // a draft the user is typing
      if (a.type === 'checkbox' || a.type === 'radio') a.checked = b.hasAttribute('checked');
      else if (a !== document.activeElement) { const v = b.getAttribute('value') ?? ''; if (a.value !== v) a.value = v; }
      return;
    }
    if (tag === 'TEXTAREA') { if (a !== document.activeElement) a.value = b.textContent; return; }
    patchChildren(a, b);
    if (tag === 'SELECT' && a !== document.activeElement) {
      const sel = b.querySelector('option[selected]');
      if (sel) a.value = sel.getAttribute('value') ?? sel.textContent;
    }
  }

  function toast(html, { actions = [], timeout = 4200, kind = '' } = {}) {
    const box = document.getElementById('toasts');
    const el = document.createElement('div');
    el.className = `toast ${kind}`;
    el.setAttribute('role', 'status');
    el.innerHTML = `<div class="toast-body">${html}</div>` +
      (actions.length ? `<div class="toast-actions">${actions.map(a => `<button type="button" class="btn btn-sm ${a.cls || ''}" ${a.attrs || ''}>${esc(a.label)}</button>`).join('')}</div>` : '');
    box.appendChild(el);
    const close = () => { el.classList.add('out'); setTimeout(() => el.remove(), 260); };
    el.addEventListener('click', e => { if (e.target.closest('button')) close(); });
    if (timeout) setTimeout(close, timeout);
    return close;
  }

  function download(name, text, type = 'text/plain') {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 800);
  }

  return {
    money, compact, esc, md, uid, clamp, sum, wait, debounce, pad,
    ym, addMonths, monthDiff, monthLabel, monthShort, dateAt, fmtDT, fmtDate, toInput, fromInput, daysFrom,
    list, cap, textW, parseAmount, morph, toast, download,
  };
})();
