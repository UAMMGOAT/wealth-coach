/* Monetra — UI copy lookup
 * The app is English only. Copy lives in locales/en.js: values are strings ({name} placeholders) or functions
 * (plurals, word order) that get a params object.
 */
'use strict';

import { en } from './locales/en';

export const I18N = (() => {
  const warned = new Set();
  const get = key => key.split('.').reduce((o, k) => (o == null ? undefined : o[k]), en);

  // $t('room.title', { name }) → the copy for that key; a missing key is shown as is and logged once
  function t(key, p) {
    const v = get(key);
    if (v === undefined) {
      if (!warned.has(key)) { warned.add(key); console.warn(`[i18n] missing: ${key}`); }
      return key;
    }
    if (typeof v === 'function') return v(p || {});
    if (typeof v === 'string' && p) return v.replace(/\{(\w+)\}/g, (m, k) => (p[k] != null ? p[k] : m));
    return v;
  }

  // Static text in the page: data-i18n="key" sets the text, data-i18n-attr="attr:key;attr:key" sets attributes
  function apply(root = document) {
    root.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n); });
    root.querySelectorAll('[data-i18n-attr]').forEach(el => {
      el.dataset.i18nAttr.split(';').forEach(pair => {
        const [attr, key] = pair.split(':').map(x => x.trim());
        if (attr && key) el.setAttribute(attr, t(key));
      });
    });
  }

  return { t, apply };
})();

export const $t = I18N.t;
