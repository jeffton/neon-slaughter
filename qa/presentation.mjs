import assert from 'node:assert/strict';
import { arenaById } from '../shared/arena.js';
const arena = arenaById('dispatch');
import { Game } from '../server/game.js';
import { until } from './browser.mjs';
import { layout } from './controls.mjs';

const profiles = {
  'neon-slaughter': { title: /^NEON\s*SLAUGHTER$/i, separateScore: true, brandedStartOnly: true },
  bruiseworks: { title: /^BRUISE\s*WORKS$/i, separateScore: true },
  'arc-spool': { title: /^ARC\s*SPOOL$/i, separateScore: false },
};

export const presentationName = process.env.QA_PRESENTATION ?? 'neon-slaughter';
export const presentation = profiles[presentationName];
assert.ok(presentation, `Unknown QA_PRESENTATION: ${presentationName}`);

export function score(page, kills, deaths) {
  return page.waitForFunction(({ kills, deaths, separateScore }) => {
    const text = id => document.querySelector(id)?.textContent.trim();
    return separateScore
      ? text('#kills') === String(kills) && text('#deaths') === String(deaths)
      : Number(text('#score')?.split(/\s+/)[0]) === kills - deaths;
  }, { kills, deaths, separateScore: presentation.separateScore });
}

const titleInView = /NEON\s*SLAUGHTER|BRUISE\s*WORKS|ARC\s*SPOOL/i;

async function fitMenu(page, state) {
  const geometry = await page.evaluate(({ title }) => {
    const controls = [
      document.querySelector('#start'),
      document.querySelector('#player-name')?.closest('label'),
      document.querySelector('#invert-y')?.closest('label'),
    ];
    if (title) controls.push(document.querySelector('#overlay h1'));
    return {
      viewport: [innerWidth, innerHeight],
      boxes: controls.filter(element => element && element.getClientRects().length).map(element => {
        const { x, y, width, height } = element.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(element);
        const text = [...range.getClientRects()].map(r => [r.left, r.top, r.right, r.bottom]);
        return { x, y, width, height, selector: element.id || element.className || element.tagName.toLowerCase(), text };
      }),
    };
  }, { title: state === 'start' });
  const [w, h] = geometry.viewport;
  for (const box of geometry.boxes) {
    const { x, y, width, height, selector, text } = box;
    assert.ok(width > 0 && height > 0 && x >= 0 && y >= 0 && x + width <= w && y + height <= h,
      `${state} ${selector} fits ${w}×${h}`);
    assert.ok(text.every(([l, t, r, b]) => l >= 0 && t >= 0 && r <= w && b <= h),
      `${state} ${selector} text fits ${w}×${h}`);
  }
  return geometry;
}

export async function menuPresentation(page, state = 'start') {
  await page.locator('#overlay').waitFor({ state: 'visible' });
  const button = page.locator('#start');
  await until(`${state} action enabled`, () => button.isEnabled());
  if (state === 'start') {
    assert.match(await page.title(), presentation.title, 'document title');
    const title = page.locator('#overlay h1');
    await title.waitFor({ state: 'visible' });
    assert.match(await title.innerText(), presentation.title, 'visible start title');
    if (presentation.separateScore) assert.equal((await button.innerText()).trim(), 'PLAY');
    if (presentation.brandedStartOnly) {
      const overlay = page.locator('#overlay');
      const controls = overlay.locator(':is(button,input,select,textarea,a[href],[role="button"],[tabindex]:not([tabindex="-1"])):visible');
      assert.deepEqual((await controls.evaluateAll(elements => elements.map(element => element.id))).sort(), ['invert-y', 'player-name', 'start'],
        'only player name, Invert Y and Play are interactive');
      const name = overlay.getByRole('textbox', { name: 'Player name' });
      assert.equal(await name.isEditable(), true, 'player can edit the name before joining');
      assert.notEqual(await name.inputValue(), '', 'start offers a name without requiring typing');
      const menuText = (await overlay.innerText()).replace(/\s+/g, ' ').trim().toUpperCase();
      assert.equal(menuText, 'NEON SLAUGHTER PLAYER NAME INVERT Y PLAY', 'title menu omits hints and sound text');
    }
  } else if (presentation.brandedStartOnly) {
    assert.match(await button.innerText(), /^RESUME\b/i);
    assert.equal(await page.getByRole('textbox', { name: 'Player name' }).isVisible(), false, 'resume does not edit the current player');
    assert.doesNotMatch(await page.locator('body').innerText(), titleInView, 'resume overlay is unbranded');
  }
  return presentation.brandedStartOnly ? fitMenu(page, state) : undefined;
}

export async function gameplayPresentation(page, mobile, kills = 0, deaths = 0) {
  await page.locator('#overlay').waitFor({ state: 'hidden' });
  await score(page, kills, deaths);
  await page.waitForFunction(() => Number(document.querySelector('#health').textContent) > 0 &&
    /^[A-Z]+$/.test(document.querySelector('#weapon').textContent.trim()) &&
    document.querySelector('#weapon').textContent.trim() !== 'INK');
  if (presentation.brandedStartOnly) {
    assert.doesNotMatch(await page.locator('body').innerText(), titleInView, 'no title in gameplay');
    const stats = page.locator('#score');
    assert.match(await stats.innerText(), /kills/i);
    assert.match(await stats.innerText(), /deaths/i);
    assert.doesNotMatch(await stats.innerText(), /net|frags/i);
  }
  if (!presentation.separateScore) return undefined;
  return layout(page, mobile);
}

export async function runPresentation({ createOrigin, client, capture }) {
  const variants = [
    ['desktop', { width: 960, height: 540 }, false],
    ['mobile', { width: 320, height: 568 }, true],
    ['landscape', { width: 568, height: 320 }, true],
  ];
  const checks = [];
  for (const [name, viewport, mobile] of variants) {
    const spawns = [{ x: -2, y: 0, z: 8, yaw: 0 }];
    const origin = await createOrigin(new Game({ bots: 0, arena: { ...arena, spawns } }));
    const c = await client(origin, `presentation-${name}`, viewport, mobile);
    await c.page.goto(origin);
    const start = await menuPresentation(c.page);
    assert.deepEqual(await c.page.evaluate(() => ({ width: innerWidth, height: innerHeight })), viewport, 'native visual viewport');
    assert.equal(c.joins.length, 0, 'start is not a match participant');
    await capture(c, `${name}-start`);
    const button = c.page.locator('#start');
    if (mobile) await button.tap();
    else await button.click();
    await until('native player joined', () => c.player());
    const play = await gameplayPresentation(c.page, mobile);
    await capture(c, `${name}-gameplay`);
    let resume;
    if (!mobile) {
      await c.page.waitForFunction(() => Boolean(document.pointerLockElement));
      await c.page.evaluate(() => document.exitPointerLock());
      resume = await menuPresentation(c.page, 'resume');
      await capture(c, `${name}-resume`);
      const id = c.id;
      await button.click();
      await c.page.waitForFunction(() => Boolean(document.pointerLockElement));
      await gameplayPresentation(c.page, false);
      assert.equal(c.id, id, 'resuming stays in the same match');
    }
    checks.push({ name, viewport, start, play, resume });
    await c.context.close();
  }
  return checks;
}
