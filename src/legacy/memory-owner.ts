/** A local profile identifier, not an authentication credential. HTTP LAN demos may lack randomUUID. */
let sequence = 0;
export function newMemoryOwnerId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `owner-${Date.now().toString(36)}-${(++sequence).toString(36)}-${Math.random().toString(36).slice(2)}`;
}
