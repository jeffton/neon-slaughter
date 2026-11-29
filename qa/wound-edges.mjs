import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
import { createArcServer } from '../server/main.js';
import { openClient, until } from './browser.mjs';
import { match, shoot } from './visual.mjs';

const dir = resolve(process.env.QA_OUTPUT ?? 'test-results/wound-edges');
const views = {
  desktop: { width: 640, height: 360 },
  portrait: { width: 320, height: 500 },
  landscape: { width: 500, height: 320 },
};
const edges = { top: 0, right: Math.PI / 2, bottom: Math.PI, left: -Math.PI / 2 };

function holdFirstWound() {
  const proto = CanvasRenderingContext2D.prototype;
  const { drawImage } = proto;
  const animationFrame = requestAnimationFrame.bind(window);
  let currentTime, heldTime;
  window.releaseWound = () => { heldTime = undefined; };
  window.requestAnimationFrame = callback => animationFrame(time => {
    currentTime = heldTime ?? time;
    callback(currentTime);
  });
  proto.drawImage = function (...args) {
    drawImage.apply(this, args);
    if (!this.canvas.matches('.damage-ink')) return;
    if (window.woundFrame || this.globalAlpha !== 1) return;
    const { width, height } = this.canvas;
    const copy = document.createElement('canvas');
    Object.assign(copy, { width, height });
    drawImage.call(copy.getContext('2d'), this.canvas, 0, 0);
    window.woundFrame = {
      rect: this.canvas.getBoundingClientRect().toJSON(),
      viewport: [innerWidth, innerHeight],
      png: copy.toDataURL(),
    };
    // Paint the impact normally but stop the animation clock until the compositor capture.
    heldTime = currentTime;
  };
}

async function compare(page, frame, before, hit, edge, anchor) {
  return page.evaluate(async ({ png, before, hit, edge, anchor }) => {
    async function pixels(src) {
      const image = new Image();
      image.src = src;
      await image.decode();
      const c = document.createElement('canvas');
      c.width = image.width;
      c.height = image.height;
      const ctx = c.getContext('2d');
      ctx.drawImage(image, 0, 0);
      return ctx.getImageData(0, 0, c.width, c.height);
    }
    const [wound, clean, marked] = await Promise.all([png, before, hit].map(pixels));
    const { width: w, height: h, data } = wound;
    const visible = [0, 0];
    const alongX = edge === 'top' || edge === 'bottom';
    let contact = 0, center = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const offset = (y * w + x) * 4;
      if (x > w * .38 && x < w * .62 && y > h * .36 && y < h * .64) {
        center = Math.max(center, data[offset + 3]);
      }
      const onEdge = { top: y === 0, right: x === w - 1, bottom: y === h - 1, left: x === 0 }[edge];
      if (!onEdge || data[offset + 3] < 230) continue;
      contact++;
      const difference = (a, b) => [0, 1, 2].reduce((sum, i) => sum + Math.abs(a[offset + i] - b[offset + i]), 0);
      if (difference(marked.data, data) < 25 && difference(marked.data, clean.data) > 35) {
        visible[Number((alongX ? x : y) > anchor)]++;
      }
    }
    return { contact, visible, center };
  }, { png: frame.png, before: `data:image/png;base64,${before.toString('base64')}`,
    hit: `data:image/png;base64,${hit.toString('base64')}`, edge, anchor });
}

async function receipt(browser, view, viewport, edge, angle, dist) {
  const name = `${view}-${edge}`;
  const obliquity = .27;
  const app = createArcServer({ game: match('stitch', Math.PI + angle + obliquity), dist });
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  const origin = `http://127.0.0.1:${app.server.address().port}`;
  const a = await openClient(browser, origin, 'attacker', views.desktop, { videoDir: join(dir, 'video') });
  const b = await openClient(browser, origin, 'victim', viewport, { mobile: view !== 'desktop', videoDir: join(dir, 'video') });
  try {
    await Promise.all([a, b].map(c => c.page.addInitScript(() => {
      Object.defineProperty(window, 'devicePixelRatio', { value: 0.5 });
    })));
    await b.page.addInitScript(holdFirstWound);
    await b.go();
    if (view !== 'desktop') {
      await b.page.addStyleTag({ content: '#hud { padding: 40px 48px 36px 52px !important; }' });
    }
    await b.page.waitForFunction(() => document.querySelector('#health').textContent.trim() === '100');
    const before = await b.page.screenshot({ path: join(dir, `${name}-before.png`) });
    await a.go();
    await a.page.waitForFunction(() => document.pointerLockElement === document.querySelector('canvas') &&
      document.querySelector('#health').textContent.trim() === '100');
    await until('both players see the standing opponent', () => a.player(b.id)?.hp === 100 && b.player(a.id)?.hp === 100);
    const shot = await shoot(a, b, 0);
    await b.page.bringToFront();
    await b.page.waitForFunction(() => window.woundFrame);
    const frame = await b.page.evaluate(() => window.woundFrame);
    assert.deepEqual(frame.viewport, [viewport.width, viewport.height]);
    assert.deepEqual([frame.rect.x, frame.rect.y, frame.rect.right, frame.rect.bottom], [0, 0, ...frame.viewport]);
    const hp = await until('same damage on attacker and victim', () => {
      const value = b.player().hp;
      return value < 100 && a.player(b.id)?.hp === value && value;
    });
    assert.equal(hp, 81, `${name}: exactly one STITCH hit`);
    const hit = await b.page.screenshot({ path: join(dir, `${name}-impact.png`) });
    await writeFile(join(dir, `${name}-ink.png`), Buffer.from(frame.png.split(',')[1], 'base64'));
    const alongX = edge === 'top' || edge === 'bottom';
    const sign = edge === 'top' || edge === 'right' ? 1 : -1;
    const anchor = ((alongX ? viewport.width : viewport.height) + sign * Math.tan(obliquity) *
      (alongX ? viewport.height : viewport.width)) / 2;
    const stats = await compare(b.page, frame, before, hit, edge, anchor);
    assert.ok(stats.visible.every(count => count > Math.min(...frame.viewport) * .15),
      `${name}: missing two-sided physical edge ink ${JSON.stringify(stats)}`);
    assert.equal(stats.center, 0, `${name}: reticle obscured`);
    const life = b.player().life;
    await b.page.evaluate(() => window.releaseWound());
    await b.page.waitForFunction(() => {
      const c = document.querySelector('.damage-ink');
      return !c.getContext('2d').getImageData(0, 0, c.width, c.height).data.some(Boolean);
    }, undefined, { timeout: 10000 });
    assert.equal(b.player().life, life);
    assert.equal(b.player().hp, hp);
    assert.equal(b.closes.length, 0);
    await b.page.screenshot({ path: join(dir, `${name}-cleared.png`) });
    console.log(name, hp, JSON.stringify(stats));
    return { view, edge, hp, shot: shot.id, viewport: frame.viewport, rect: frame.rect, ...stats };
  } finally {
    await Promise.all([a, b].map(async (c, i) => {
      const video = c.page.video();
      await c.context.close();
      await video.saveAs(join(dir, `${name}-${i ? 'victim' : 'attacker'}.webm`));
    }));
    app.server.close();
  }
}

const dist = resolve(process.env.QA_DIST ?? join(dir, 'dist'));
await mkdir(dir, { recursive: true });
if (!process.env.QA_DIST) execFileSync('npm', ['run', 'build', '--', '--outDir', dist, '--emptyOutDir'], { stdio: 'inherit' });
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN,
  args: ['--enable-unsafe-swiftshader', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
    '--disable-background-timer-throttling', '--no-proxy-server'] });
const results = [];
try {
  for (const [view, viewport] of Object.entries(views)) {
    if (process.env.QA_VIEW && view !== process.env.QA_VIEW) continue;
    for (const [edge, angle] of Object.entries(edges)) {
      if (process.env.QA_EDGE && edge !== process.env.QA_EDGE) continue;
      results.push(await receipt(browser, view, viewport, edge, angle, dist));
    }
  }
  await writeFile(join(dir, 'receipt.json'), JSON.stringify(results, null, 2));
} finally {
  await browser.close();
}
