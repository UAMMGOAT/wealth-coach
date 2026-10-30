/* 小小的我 · Demo —— 多语言（i18n）
 * 2026-10-29 起只维护英文版：SWITCH 关着时页面固定用英文，页面上也没有语言切换，zh.js 不再加载、不再更新。
 * 以后要接回切换：先补齐 zh.js 缺的词条（I18N.check()），把 zh.js 改成和 en.js 一样导出词条并在本文件里 add，加回切换按钮，再把 SWITCH 改成 true。
 * SWITCH 打开时，语言在页面加载时确定：网址 ?lang= ＞ 上次的选择 ＞ 浏览器语言；切换语言会重新加载页面。
 * 每种语言各存一份演示进度（见 store.js）：对话是按当时的语言生成的，混在一起会变成半中半英。
 * 文案在 js/locales/<语言>.js：值可以是字符串（{name} 占位），也可以是函数（处理复数、语序）。
 */
'use strict';

import { en } from './locales/en';

export const I18N = (() => {
  const SWITCH = false;                // 语言切换：先关掉，有需要再打开
  const LANGS = {
    zh: { html: 'zh-CN', label: '中文' },
    en: { html: 'en-CA', label: 'EN' },
  };
  const FALLBACK = 'en';               // 缺词时退回英文（英文是唯一在维护的文案）
  const PREF = 'xiaoxiaodewo-lang';
  const dicts = {};
  const warned = new Set();

  function save(l) {
    try { localStorage.setItem(PREF, l); } catch (e) { /* 隐私模式下可能写不进去 */ }
  }
  function detect() {
    if (!SWITCH) return 'en';
    const q = new URLSearchParams(location.search).get('lang');
    if (LANGS[q]) { save(q); return q; }
    try { const v = localStorage.getItem(PREF); if (LANGS[v]) return v; } catch (e) { /* 读不到就看浏览器 */ }
    for (const l of navigator.languages || [navigator.language || '']) {
      const base = String(l).toLowerCase().split('-')[0];
      if (LANGS[base]) return base;
    }
    return 'en';
  }
  const lang = detect();
  if (typeof document !== 'undefined') document.documentElement.lang = LANGS[lang].html;

  const get = (d, key) => key.split('.').reduce((o, k) => (o == null ? undefined : o[k]), d);

  // $t('room.title', { name }) → 当前语言的文案；函数值会收到参数对象
  function t(key, p) {
    let v = get(dicts[lang], key);
    if (v === undefined) {
      if (!warned.has(key)) { warned.add(key); console.warn(`[i18n] ${lang} 缺少：${key}`); }
      v = get(dicts[FALLBACK], key);
      if (v === undefined) return key;
    }
    if (typeof v === 'function') return v(p || {});
    if (typeof v === 'string' && p) return v.replace(/\{(\w+)\}/g, (m, k) => (p[k] != null ? p[k] : m));
    return v;
  }

  function add(l, dict) { dicts[l] = Object.assign(dicts[l] || {}, dict); }

  // 页面里写死的文字：data-i18n="key" 换文字，data-i18n-attr="属性:key;属性:key" 换属性
  function apply(root = document) {
    root.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n); });
    root.querySelectorAll('[data-i18n-attr]').forEach(el => {
      el.dataset.i18nAttr.split(';').forEach(pair => {
        const [attr, key] = pair.split(':').map(x => x.trim());
        if (attr && key) el.setAttribute(attr, t(key));
      });
    });
    root.querySelectorAll('[data-action="lang"]').forEach(b => {
      const on = b.dataset.lang === lang;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    });
  }

  function set(next) {
    if (!SWITCH || !LANGS[next] || next === lang) return;
    save(next);
    const u = new URL(location.href);
    if (u.searchParams.has('lang')) { u.searchParams.set('lang', next); location.replace(u.href); }
    else location.reload();
  }

  // 开发用：I18N.check() 列出某种语言比另一种少的词条
  function check() {
    const keys = (o, pre = '') => Object.entries(o).flatMap(([k, v]) =>
      (v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof RegExp) ? keys(v, `${pre}${k}.`) : [`${pre}${k}`]));
    const sets = Object.fromEntries(Object.keys(dicts).map(l => [l, new Set(keys(dicts[l]))]));
    const out = {};
    for (const l of Object.keys(sets)) {
      const miss = Object.keys(sets).filter(o => o !== l).flatMap(o => [...sets[o]].filter(k => !sets[l].has(k)));
      if (miss.length) out[l] = [...new Set(miss)];
    }
    return out;
  }

  return { lang, langs: LANGS, t, add, apply, set, check };
})();

I18N.add('en', en);

export const $t = I18N.t;
