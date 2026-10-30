/* 小小的我 · Demo —— 共享状态（保存在浏览器 localStorage，刷新后可以接着聊）
 * 每种语言各存一份：中文沿用原来的 key，旧进度不受影响。
 */
'use strict';

import { I18N } from './i18n';
import { DATA } from './data';
import type { State } from './types';

export const Store = (() => {
  const KEY = I18N.lang === 'zh' ? 'xiaoxiaodewo-demo' : `xiaoxiaodewo-demo-${I18N.lang}`;
  let state: State | null = null;
  let queued = false;
  const listeners: ((s: State) => void)[] = [];

  function load(): State {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const s = JSON.parse(raw) as State;
        if (s && s.version === DATA.VERSION) {
          Object.values(s.threads).forEach(t => { t.typing = false; });
          return s;
        }
      }
    } catch (e) { /* 读不到就从头开始 */ }
    return DATA.initialState();
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* 隐私模式下可能写不进去 */ }
  }
  function emit() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; listeners.forEach(f => f(state)); });
  }

  return {
    init() { state = load(); return state; },
    get s(): State { return state; },
    set(fn: (s: State) => void) { fn(state); save(); emit(); },
    on(f: (s: State) => void) { listeners.push(f); },
    emit,
    clear() { try { localStorage.removeItem(KEY); } catch (e) { /* ignore */ } },
  };
})();
