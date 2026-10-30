/* 小小的我 · Demo —— 共享状态（保存在浏览器 localStorage，刷新后可以接着聊）
 * 每种语言各存一份：中文沿用原来的 key，旧进度不受影响。
 */
'use strict';

import { I18N } from './i18n';
import { DATA } from './data';
import type { State } from './types';
import { restoreState, type RestoreNotice } from './state-restore';

export const Store = (() => {
  const KEY = I18N.lang === 'zh' ? 'xiaoxiaodewo-demo' : `xiaoxiaodewo-demo-${I18N.lang}`;
  let state: State | null = null;
  let queued = false;
  const listeners: ((s: State) => void)[] = [];
  let notice: RestoreNotice = null;
  let canSave = true;
  let preserved = false;
  let backupKey = `${KEY}-recovery`;

  function load(): State {
    try {
      const raw = localStorage.getItem(KEY);
      const result = restoreState(raw);
      notice = result.notice;
      if (raw != null && (notice === 'corrupt' || notice === 'unsupported')) {
        // Back up before the coach's automatic messages can save a fresh demo.
        canSave = false;
        const previous = localStorage.getItem(backupKey);
        if (previous != null && previous !== raw) backupKey = `${KEY}-recovery-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        localStorage.setItem(backupKey, raw);
        preserved = true;
        canSave = true;
      }
      return result.state;
    } catch { notice = 'unavailable'; canSave = false; }
    return DATA.initialState();
  }
  function save() {
    if (!canSave) return;
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* 隐私模式下可能写不进去 */ }
  }
  function emit() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; listeners.forEach(f => f(state)); });
  }

  return {
    init() { notice = null; canSave = true; preserved = false; backupKey = `${KEY}-recovery`; state = load(); return state; },
    get recovery() { return { notice, preserved, backupKey }; },
    get s(): State { return state; },
    set(fn: (s: State) => void) { fn(state); save(); emit(); },
    on(f: (s: State) => void) { listeners.push(f); },
    emit,
    clear() { try { localStorage.removeItem(KEY); canSave = true; } catch { /* ignore */ } },
  };
})();
