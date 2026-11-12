// Presentation preferences stay separate from financial data and conversation history.
const KEY = 'monetra-ui-preferences-v1';
export const PANEL_IDS = ['foryou', 'profile', 'assets', 'alloc', 'checks', 'goals', 'rules', 'tasks', 'six'];
// Open on a first visit and after "Restore default layout": the numbers, the goals and the tasks. A saved layout always wins.
export const DEFAULT_EXPANDED = ['profile', 'goals', 'tasks'];
function read() {
  try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { return {}; }
}
const saved = read();
if (Array.isArray(saved.order) && !saved.order.includes('assets')) saved.order.splice(Math.max(0, saved.order.indexOf('profile') + 1), 0, 'assets');
const list = (value, allowed) => Array.isArray(value) ? [...new Set(value.filter(x => typeof x === 'string' && (!allowed || allowed.includes(x))))] : [];
export const ViewPrefs = {
  order: [...list(saved.order, PANEL_IDS), ...PANEL_IDS.filter(x => !list(saved.order, PANEL_IDS).includes(x))],
  hidden: list(saved.hidden, PANEL_IDS),
  expanded: Array.isArray(saved.expanded) ? list(saved.expanded, PANEL_IDS) : [...DEFAULT_EXPANDED],
  closedTopics: list(saved.closedTopics).filter(x => x !== 'overview'),
  save() { try { localStorage.setItem(KEY, JSON.stringify(this)); } catch { /* Keep preferences for this session. */ } },
  toggle(field, id) {
    this[field] = this[field].includes(id) ? this[field].filter(x => x !== id) : [...this[field], id];
    this.save();
  },
  reveal(id) {
    this.hidden = this.hidden.filter(x => x !== id);
    if (!this.expanded.includes(id)) this.expanded.push(id);
    this.save();
  },
  move(id, direction) {
    const i = this.order.indexOf(id), to = i + direction;
    if (i < 0 || to < 0 || to >= this.order.length) return;
    [this.order[i], this.order[to]] = [this.order[to], this.order[i]];
    this.save();
  },
};
