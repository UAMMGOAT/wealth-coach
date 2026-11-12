// Renders the room background, state patches and character sheets, and writes them with a metadata JSON.
const { chromium } = require('playwright');
const sharp = require('/opt/npm-tools/node_modules/sharp');
const fs = require('fs'), path = require('path');
const OUT = process.argv[2], ONLY_CHARS = process.argv[3] === 'chars';
const CHARS = ['female-a', 'female-b', 'female-c', 'female-d', 'female-e', 'female-f', 'male-a', 'male-b', 'male-c', 'male-d', 'male-e', 'male-f', 'male-g'];
const PATCHES = ['plant', 'rug', 'lamp', 'lights', 'painting', 'cat', 'kid', 'note0', 'note1', 'note2', 'laptopNew', 'tripBought'];
(async () => {
  fs.mkdirSync(path.join(OUT, 'characters'), { recursive: true });
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const grab = async (q, w, h) => {
    const p = await b.newPage({ viewport: { width: w, height: h } });
    p.on('pageerror', e => console.log('ERR', q, e.message));
    await p.goto('http://localhost:8765/final.html?' + q);
    await p.waitForFunction(() => document.title === 'done', { timeout: 120000 });
    const png = await p.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: w, height: h } });
    const meta = await p.evaluate(() => window.META); await p.close(); return { png, meta };
  };
  let meta = JSON.parse(fs.existsSync(path.join(OUT, 'meta.json')) ? fs.readFileSync(path.join(OUT, 'meta.json')) : '{}');
  if (!ONLY_CHARS) {
  const base = await grab('mode=room', 1200, 1040);
  meta = { ...(await grab('mode=room&on=kid,note0,note1,note2', 1200, 1040)).meta, patches: {}, characters: CHARS };
  await sharp(base.png).webp({ quality: 88 }).toFile(path.join(OUT, 'room.webp'));
  const A = await sharp(base.png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  for (const name of PATCHES) {
    const on = await grab('mode=room&on=' + name, 1200, 1040);
    const B = await sharp(on.png).ensureAlpha().raw().toBuffer();
    const { width: w, height: h } = A.info; let x0 = w, y0 = h, x1 = -1, y1 = -1; const out = Buffer.alloc(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      const d = Math.abs(A.data[i * 4] - B[i * 4]) + Math.abs(A.data[i * 4 + 1] - B[i * 4 + 1]) + Math.abs(A.data[i * 4 + 2] - B[i * 4 + 2]) + Math.abs(A.data[i * 4 + 3] - B[i * 4 + 3]);
      if (d > 5) { const x = i % w, y = (i / w) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        out[i * 4] = B[i * 4]; out[i * 4 + 1] = B[i * 4 + 1]; out[i * 4 + 2] = B[i * 4 + 2]; out[i * 4 + 3] = Math.min(255, d * 24); }
    }
    if (x1 < 0) { console.log('no diff for', name); continue; }
    x0 -= x0 % 2; y0 -= y0 % 2; const pw = x1 - x0 + 1, ph = y1 - y0 + 1;
    await sharp(out, { raw: { width: w, height: h, channels: 4 } }).extract({ left: x0, top: y0, width: pw, height: ph }).webp({ quality: 88, alphaQuality: 90 }).toFile(path.join(OUT, `${name}.webp`));
    meta.patches[name] = [x0 / 2, y0 / 2, pw / 2, ph / 2];
  }
  }
  for (const c of CHARS) {
    const s = await grab('mode=char&char=character-' + c, 240 * 9, 300);
    await sharp(s.png).webp({ quality: 86, alphaQuality: 90 }).toFile(path.join(OUT, 'characters', `${c}.webp`));
    meta.sprite = { frame: s.meta.frame, foot: s.meta.foot, frames: 9, walkSeconds: s.meta.walkSeconds };
  }
  fs.writeFileSync(path.join(OUT, 'meta.json'), JSON.stringify(meta));
  await b.close(); console.log(JSON.stringify(meta).slice(0, 1800));
})();
