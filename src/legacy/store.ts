/* Monetra — shared state (saved in the browser's localStorage, so the conversation continues after a refresh)
 * The storage key keeps the project's old name, so existing progress isn't lost.
 */
'use strict';

import { DATA } from './data';
import type { State } from './types';
import { restoreState, type RestoreNotice } from './state-restore';

export const Store = (() => {
  const KEY = 'xiaoxiaodewo-demo-en';
  let state: State | null = null;
  let queued = false;
  const listeners: ((s: State) => void)[] = [];
  const failListeners: (() => void)[] = [];
  let saveOk = true;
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
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
      saveOk = true;
    } catch {
      // Private mode or a full quota. Tell the page once per failure streak, so it never claims "saved" silently
      if (saveOk) failListeners.forEach(f => f());
      saveOk = false;
    }
  }
  function emit() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; listeners.forEach(f => f(state)); });
  }

  return {
    init() { notice = null; canSave = true; saveOk = true; preserved = false; backupKey = `${KEY}-recovery`; state = load(); return state; },
    get recovery() { return { notice, preserved, backupKey }; },
    get s(): State { return state; },
    set(fn: (s: State) => void) { fn(state); save(); emit(); },
    on(f: (s: State) => void) { listeners.push(f); },
    /** Called when a save fails after the last one worked */
    onSaveFail(f: () => void) { failListeners.push(f); },
    /** Whether the last save reached localStorage */
    get saveOk() { return saveOk; },
    emit,
    clear() { try { localStorage.removeItem(KEY); canSave = true; } catch { /* ignore */ } },
  };
})();
