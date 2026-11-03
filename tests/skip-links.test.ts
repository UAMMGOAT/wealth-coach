/* #76: the skip links come first in the page and point at elements that exist and can take focus. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { $t } from '../src/legacy/i18n';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

describe('skip links', () => {
  it('are the first focusable things in the page', () => {
    const body = html.slice(html.indexOf('<body>'));
    expect(body.search(/<(a|button|input)\b/)).toBe(body.indexOf('<a class="skip"'));
  });
  it('jump to the message box and to the plan, which can take focus', () => {
    const links = [...html.matchAll(/<a class="skip"[^>]*data-tab="(\w+)" data-target="(\w+)" data-i18n="([\w.]+)"/g)].map(m => m.slice(1));
    expect(links).toEqual([['coach', 'input', 'app.skipChat'], ['plan', 'planCol', 'app.skipPlan']]);
    expect(html).toMatch(/<input id="input"/);
    expect(html).toMatch(/id="planCol" tabindex="-1"/);
    for (const [, , key] of links) expect($t(key)).not.toBe(key);
  });
});
