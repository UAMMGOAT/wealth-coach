import { Store } from './store';
import { $t } from './i18n';
import { isRuleKey, latestRule, memoryRevision, memoryContext, confirmRuleChange, MemoryConflictError, MemoryAccessError } from './memory';

export function makeMemoryFlow({ post, recheckSoon, onChange }) {
  const send = (tid, message) => post(tid, { ...message, memoryContext: memoryContext(Store.s) });
  function offer(t, key, operation = 'enable') {
    if (!isRuleKey(key)) return;
    const s = Store.s;
    return send(t.id, { text: $t('coach.mem.offer'), card: {
      type: 'memory', key, operation, ownerId: s.memoryOwnerId, memoryRevision: memoryRevision(s),
      previous: latestRule(s, key)?.status ?? null,
    } });
  }
  function manage(t) { return send(t.id, { card: { type: 'memory-list' } }); }
  function card(t, m, op, arg) {
    if (m.card.type === 'memory-list') {
      if (op === 'mem-enable') return offer(t, arg, 'enable');
      if (op === 'mem-disable') return offer(t, arg, 'disable');
      if (op === 'mem-delete') return offer(t, arg, 'delete');
      return;
    }
    const c = m.card;
    if (c.done || !isRuleKey(c.key)) return;
    if (op === 'mem-no') {
      Store.set(() => { c.done = 'skipped'; });
      return send(t.id, { text: $t('coach.mem.skipped') });
    }
    if (op !== 'mem-ok') return;
    try {
      Store.set(s => {
        confirmRuleChange(s, c.key, c.operation || 'enable', { thread: t.kind, message: m.id }, c.memoryRevision, c.ownerId);
        c.done = c.operation === 'delete' ? 'deleted' : 'confirmed';
      });
    } catch (e) {
      if (!(e instanceof MemoryConflictError || e instanceof MemoryAccessError)) throw e;
      Store.set(() => { c.done = 'stale'; });
      return send(t.id, { text: $t('coach.mem.conflict'), card: { type: 'memory-list' } });
    }
    send(t.id, { text: $t(`coach.mem.${c.operation === 'delete' ? 'deleted' : c.operation === 'disable' ? 'paused' : 'saved'}`, { rule: $t(`memory.rule.${c.key}`) }), card: { type: 'memory-list' } });
    onChange?.(t, c);
    recheckSoon({ reason: $t('coach.mem.changed'), force: true });
  }
  return { offer, manage, card };
}
