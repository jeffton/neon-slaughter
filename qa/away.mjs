import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { until } from './browser.mjs';
import { menuPresentation, score } from './presentation.mjs';
import { Game } from '../server/game.js';

export async function runAway({ createOrigin, client, capture }) {
  let clock = 10_000;
  const origin = await createOrigin(new Game({ random: () => 0 }), { transport: { now: () => clock } });
  const idle = await client(origin, 'idle-mobile', { width: 390, height: 640 }, true);
  const active = await client(origin, 'active-desktop', { width: 960, height: 540 });
  await idle.go();
  await active.go();
  await until('both browsers see two humans', () => active.player(idle.id) && idle.player(active.id) &&
    active.last.players.length === 2 && idle.last.players.length === 2);
  const oldIdle = idle.id;
  const activeId = active.id;
  const clean = idle.inputs.at(-1);
  clock = 69_900;
  await idle.pad([0.04, -0.05, -0.055, 0.06]);
  const heartbeat = await until('fresh neutral heartbeat despite physical stick jitter', () => {
    const input = idle.inputs.at(-1);
    return input.seq > clean.seq + 2 && idle.player().ack >= input.seq - 2 && input;
  });
  assert.deepEqual([heartbeat.x, heartbeat.z, heartbeat.yaw, heartbeat.pitch, heartbeat.fire, heartbeat.firePressed, heartbeat.jump],
    [0, 0, clean.yaw, clean.pitch, false, false, false]);
  await sleep(240);
  assert.equal(idle.id, oldIdle);
  assert.deepEqual(idle.closes, []);
  await active.page.bringToFront();
  await active.page.waitForFunction(() => Boolean(document.pointerLockElement));
  const previous = active.inputs.at(-1);
  await active.page.mouse.move(420, 220);
  await active.page.mouse.move(500, 245);
  const aimed = await until('actual active client emits changed aim', () => active.inputs.find(input => input.seq > previous.seq &&
    (Math.abs(input.yaw - previous.yaw) > 0.15 || Math.abs(input.pitch - previous.pitch) > 0.04)));
  await until('server applies meaningful active aim before idle expiry', () => active.player().ack >= aimed.seq);
  clock = 70_100;
  const close = await until('server closes only the inactive mobile member', () => idle.closes.find(event => event.code === 4001));
  assert.equal(close.reason, 'Inactive');
  await idle.page.getByText(/^INACTIVE$/i).waitFor({ state: 'visible' });
  await menuPresentation(idle.page);
  await capture(idle, 'idle-return-to-start');
  await until('active peer regains solo bots and no obsolete human', () => !active.player(oldIdle) &&
    active.last.players.filter(player => player.bot).length === 2);
  await sleep(1600);
  assert.deepEqual(idle.joins, [oldIdle], 'terminal idle close never reconnects itself');
  assert.deepEqual(active.joins, [activeId], 'the meaningfully active browser stays connected');
  assert.deepEqual(active.closes, []);
  await idle.pad();
  const before = idle.inputs.length;
  await idle.page.locator('#start').tap();
  await until('explicit mobile tap rejoins with a new human id', () => idle.id !== oldIdle && idle.player() && active.player(idle.id));
  await score(idle.page, 0, 0);
  const fresh = await until('first clean input on the explicit new session', () => idle.inputs.slice(before).find(input => input.life === idle.player().life));
  assert.deepEqual([fresh.x, fresh.z, fresh.fire, fresh.firePressed, fresh.jump], [0, 0, false, false, false]);
  assert.equal(idle.player().hp, 100);
  await capture(idle, 'idle-explicit-rejoin');
  await Promise.all([idle, active].map(c => c.context.close()));
  return { close, oldIdle, activeId, newIdle: idle.id, heartbeat, aimed, fresh };
}
