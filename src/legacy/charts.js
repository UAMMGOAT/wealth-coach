/* Monetra — charts (plain SVG/HTML, no dependencies)
 * Colour follows the subject: emergency fund = blue s1, education = orange s2, retirement = teal s3, purchase fund = yellow s4.
 * Text always uses ink colours, never series colours; every value can be read beside the chart or in a tooltip.
 */
'use strict';

import { $t } from './i18n';
import { U } from './util';

export const Charts = (() => {
  const reg = new Map();

  /* ---------- Tooltip ---------- */
  const Tip = {
    get el() { return document.getElementById('tip'); },
    text(t, x, y) { this.el.textContent = t; this.place(x, y); },
    node(n, x, y) { this.el.replaceChildren(n); this.place(x, y); },
    place(x, y) {
      const el = this.el;
      el.classList.add('on');
      const r = el.getBoundingClientRect();
      let left = x + 14, top = y + 16;
      if (left + r.width > innerWidth - 8) left = x - r.width - 14;
      if (top + r.height > innerHeight - 8) top = y - r.height - 12;
      el.style.left = `${Math.max(8, left)}px`;
      el.style.top = `${Math.max(8, top)}px`;
    },
    hide() { this.el.classList.remove('on'); },
  };

  /* ---------- Stacked bar: the monthly split ---------- */
  function stack(items, opts = {}) {
    const total = opts.total ?? U.sum(items, x => x.amount);
    const segs = items.filter(x => x.amount > 0).map(x => {
      const pct = total ? Math.round((x.amount / total) * 100) : 0;
      return `<span class="seg${x.color ? '' : ' seg-rest'}" style="flex:${x.amount} 1 0;${x.color ? `background:${x.color}` : ''}" data-tip="${U.esc($t('charts.seg', { label: x.label, amt: U.money(x.amount), pct }))}" tabindex="0"></span>`;
    }).join('');
    return `<div class="stack" role="img" aria-label="${U.esc(opts.aria || '')}">${segs || '<span class="seg seg-rest" style="flex:1 1 0"></span>'}</div>`;
  }

  /* ---------- Progress bar: the unfilled part is a lighter tint ---------- */
  const meter = (pct, color, label = '') =>
    `<div class="meter" style="--c:${color}" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(pct * 100)}" aria-label="${U.esc(label)}"><span style="width:${(U.clamp(pct, 0, 1) * 100).toFixed(1)}%"></span></div>`;

  /* ---------- Horizontal bars: actual vs budget ---------- */
  function hbars(rows) {
    const max = Math.max(...rows.map(r => Math.max(r.value, r.ref))) * 1.12 || 1;
    return `<div class="hbars">
      <div class="hb-legend"><span><i class="key-bar"></i>${$t('charts.actual')}</span><span><i class="key-tick"></i>${$t('charts.budget')}</span></div>
      ${rows.map(r => `
      <div class="hb-row" data-k="${r.key}" data-tip="${U.esc($t('charts.row', { label: r.label, a: U.money(r.value), b: U.money(r.ref), note: r.note }))}" tabindex="0">
        <div class="hb-label">${U.esc(r.label)}</div>
        <div class="hb-track"><span class="hb-bar" style="width:${(r.value / max) * 100}%"></span><span class="hb-ref" style="left:${(r.ref / max) * 100}%"></span></div>
        <div class="hb-val">${U.money(r.value)}${r.value - r.ref > 0 ? `<span class="st st-serious" title="${U.esc($t('charts.over'))}">▲ ${U.money(r.value - r.ref)}</span>` : ''}</div>
      </div>`).join('')}
    </div>`;
  }

  /* ---------- Sparkline: emergency fund balance in the plan comparison ---------- */
  function spark(values, ref, yMax, opts = {}) {
    const W = 120, Ht = 34, P = 4, n = values.length;
    const X = i => P + (i * (W - 2 * P)) / (n - 1);
    const Y = v => P + (1 - v / yMax) * (Ht - 2 * P);
    const d = values.map((v, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join('');
    const minV = Math.min(...values), minI = values.indexOf(minV);
    return `<svg class="spark" viewBox="0 0 ${W} ${Ht}" role="img" aria-label="${U.esc(opts.aria || '')}">
      <line class="spark-ref" x1="${P}" x2="${W - P}" y1="${Y(ref).toFixed(1)}" y2="${Y(ref).toFixed(1)}"/>
      <path class="spark-ln" d="${d}"/>
      ${opts.markMin ? `<circle class="spark-dot" cx="${X(minI).toFixed(1)}" cy="${Y(minV).toFixed(1)}" r="3.5"/>` : ''}
    </svg>`;
  }

  /* ---------- Line chart: 18 months of cash flow ---------- */
  function niceStep(range, count) {
    const raw = range / count;
    const p = Math.pow(10, Math.floor(Math.log10(raw)));
    const f = raw / p;
    return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
  }
  function line(id, o) {
    const n = o.labels.length;
    // Room on the right for end labels ("name amount"), widened by estimated text width
    const endW = Math.max(...o.series.map(s => U.textW(`${s.label} ${U.money(s.values[n - 1])}`, 11)));
    const W = 540, Ht = 220, L = 40, R = Math.max(116, Math.ceil(endW) + 22), T = 20, B = 28;
    const vals = o.series.flatMap(s => s.values).concat(o.ref ? [o.ref.value] : []);
    const vMax = Math.max(...vals, 1), vMin = Math.min(0, ...vals);
    const step = niceStep(vMax - vMin, 4);
    const hi = Math.ceil(vMax / step) * step, lo = Math.floor(vMin / step) * step;
    const X = i => L + (i * (W - L - R)) / Math.max(1, n - 1);
    const Y = v => T + ((hi - v) / (hi - lo)) * (Ht - T - B);
    let g = '';
    for (let v = lo; v <= hi + 1e-6; v += step) {
      g += `<line class="grid" x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}"/><text class="tick" x="${L - 7}" y="${Y(v) + 4}" text-anchor="end">${U.compact(v)}</text>`;
    }
    for (let i = 0; i < n; i += 3) g += `<text class="tick" x="${X(i)}" y="${Ht - 8}" text-anchor="middle">${U.monthShort(o.labels[i])}</text>`;
    g += `<line class="axis" x1="${L}" x2="${W - R}" y1="${Y(0)}" y2="${Y(0)}"/>`;
    if (o.ref) {
      g += `<line class="ref" x1="${L}" x2="${W - R}" y1="${Y(o.ref.value)}" y2="${Y(o.ref.value)}"/>`;
      g += `<text class="ref-t" x="${L + 4}" y="${Y(o.ref.value) - 6}">${U.esc(o.ref.label)}</text>`;
    }
    // Colours go in style: SVG attributes don't always resolve var()
    for (const s of o.series) {
      g += `<path class="ln" style="stroke:${s.color}" d="${s.values.map((v, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join('')}"/>`;
    }
    for (const mk of o.markers || []) {
      const s = o.series.find(x => x.key === mk.key);
      const cx = X(mk.i), cy = Y(s.values[mk.i]);
      g += `<circle class="dot" cx="${cx}" cy="${cy}" r="4.5" style="fill:${s.color}"/><text class="mk" x="${cx}" y="${cy - 10}" text-anchor="middle">${mk.icon}</text>`;
    }
    const ends = o.series.map(s => ({ s, y: Y(s.values[n - 1]) })).sort((a, b) => a.y - b.y);
    for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 16) ends[i].y = ends[i - 1].y + 16;
    for (const e of ends) {
      const v = e.s.values[n - 1];
      g += `<circle class="dot" cx="${X(n - 1)}" cy="${Y(v)}" r="4" style="fill:${e.s.color}"/>`;
      g += `<text class="end" x="${X(n - 1) + 9}" y="${e.y + 4}">${U.esc(e.s.label)} ${U.money(v)}</text>`;
    }
    g += `<line class="xh" x1="${L}" x2="${L}" y1="${T}" y2="${Ht - B}"/>`;
    g += `<rect class="hit" data-chart="${id}" x="${L - 6}" y="${T}" width="${W - L - R + 12}" height="${Ht - T - B}"/>`;
    reg.set(id, { xs: o.labels.map((_, i) => X(i)), labels: o.labels, series: o.series, events: o.events || [] });
    return `<svg class="line-chart" viewBox="0 0 ${W} ${Ht}" role="img" aria-label="${U.esc(o.aria || '')}">${g}</svg>`;
  }

  function chartTip(c, i) {
    const box = document.createElement('div');
    box.className = 'tip-chart';
    const h = document.createElement('div');
    h.className = 'tip-h';
    h.textContent = U.monthLabel(c.labels[i]);
    box.appendChild(h);
    for (const s of c.series) {
      const row = document.createElement('div');
      row.className = 'tip-row';
      const key = document.createElement('i');
      key.style.background = s.color;
      const v = document.createElement('b');
      v.textContent = U.money(s.values[i]);
      const l = document.createElement('span');
      l.textContent = s.label;
      row.append(key, v, l);
      box.appendChild(row);
    }
    for (const e of c.events[i] || []) {
      const r = document.createElement('div');
      r.className = 'tip-ev';
      r.textContent = `${e.icon} ${e.name} −${U.money(e.price)}`;
      box.appendChild(r);
    }
    return box;
  }

  function bind() {
    document.addEventListener('pointermove', e => {
      const hit = e.target.closest && e.target.closest('.hit');
      if (hit) {
        const c = reg.get(hit.dataset.chart);
        const svg = hit.ownerSVGElement;
        if (!c || !svg) return;
        const pt = svg.createSVGPoint();
        pt.x = e.clientX; pt.y = e.clientY;
        const p = pt.matrixTransform(svg.getScreenCTM().inverse());
        let i = 0, best = Infinity;
        c.xs.forEach((x, k) => { const d = Math.abs(x - p.x); if (d < best) { best = d; i = k; } });
        const xh = svg.querySelector('.xh');
        xh.setAttribute('x1', c.xs[i]); xh.setAttribute('x2', c.xs[i]);
        xh.classList.add('on');
        Tip.node(chartTip(c, i), e.clientX, e.clientY);
        return;
      }
      const el = e.target.closest && e.target.closest('[data-tip]');
      if (el && el.dataset.tip) Tip.text(el.dataset.tip, e.clientX, e.clientY);
    });
    document.addEventListener('pointerout', e => {
      const el = e.target.closest && e.target.closest('[data-tip], .hit');
      if (!el || el.contains(e.relatedTarget)) return;
      Tip.hide();
      if (el.classList.contains('hit')) el.ownerSVGElement.querySelector('.xh').classList.remove('on');
    });
    document.addEventListener('focusin', e => {
      const el = e.target.closest && e.target.closest('[data-tip]');
      if (el && el.dataset.tip) { const r = el.getBoundingClientRect(); Tip.text(el.dataset.tip, r.left + r.width / 2, r.bottom); }
    });
    document.addEventListener('focusout', () => Tip.hide());
    document.addEventListener('scroll', () => Tip.hide(), true);
  }

  return { stack, meter, hbars, spark, line, bind, Tip };
})();
