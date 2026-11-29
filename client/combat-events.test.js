import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { createCombatEvents } from "./combat-events.js";
import { createNetwork } from "./network.js";
import { Game } from "../server/game.js";
import { createArcServer } from "../server/main.js";

async function until(check) {
  const deadline = performance.now() + 5000;
  while (performance.now() < deadline) {
    if (check()) return;
    await sleep(10);
  }
  assert.fail("Timed out waiting for the combat snapshot");
}

test("a received nonlethal shot survives until the next render after its server expiry", async (t) => {
  const arena = {
    id: "dispatch",
    boxes: [{ x: 0, y: -0.5, z: 0, w: 30, h: 1, d: 30 }],
    spawns: [{ x: 0, y: 0, z: 0, yaw: Math.PI }, { x: 0, y: 0, z: 5, yaw: 0 }],
    pads: [],
    navNodes: [],
  };
  const app = createArcServer({ game: new Game({ bots: 0, arena }) });
  let victim, shooter;
  t.after(async () => {
    shooter?.close();
    victim?.close();
    await app.close();
  });
  app.server.listen(0, "127.0.0.1");
  await once(app.server, "listening");
  const url = `ws://127.0.0.1:${app.server.address().port}/socket`;
  victim = createNetwork({ url });
  await until(() => victim.sample());
  const combat = createCombatEvents();
  let last, hit, hitTick;
  shooter = createNetwork({ url, onState(state) {
    last = state;
    combat.observe(state, true);
    if (hit) return;
    hit = state.shots.find((shot) => shot.player === shooter.id && shot.hit === victim.id && !shot.kill);
    if (hit) hitTick = state.tick;
  } });
  await until(() => last);
  const joinedAt = last.tick;
  // Fill the hit-rewind history with both players before sending the only shot.
  await until(() => last.tick >= joinedAt + 12);
  const before = shooter.sample();
  const from = before.players.find((p) => p.id === shooter.id);
  const to = before.players.find((p) => p.id === victim.id);
  const aim = { x: 0, z: 0, jump: false, pitch: 0, yaw: Math.atan2(from.x - to.x, from.z - to.z) };
  shooter.step({ ...aim, fire: false, firePressed: true });
  await until(() => hit);
  await until(() => last.tick >= hitTick + 24);
  assert.equal(before.shots.length, 0);
  assert.equal(shooter.sample().shots.length, 0);
  const queued = combat.take();
  assert.deepEqual(queued.map(({ shot }) => shot), [hit]);
  assert.equal(queued[0].struck.hp, 81);
  assert.deepEqual(combat.take(), []);
});

test("combat delivery keeps the lethal target before respawn and discards stale or hidden shots", () => {
  let now = 0;
  const combat = createCombatEvents(() => now);
  const old = { id: "target", x: 2, life: 4, hp: 15 };
  const respawn = { id: "target", x: 20, life: 5, hp: 100 };
  const shooter = { id: "shooter", life: 8 };
  const pellet = { id: 1, player: shooter.id, hit: old.id, kill: false };
  const lethal = { ...pellet, id: 2, kill: true };
  const retaliation = { id: 3, player: old.id, hit: shooter.id, kill: false };
  const burst = [pellet, lethal, retaliation];
  combat.observe({ time: 1, players: [old, shooter], shots: [] }, true);
  combat.observe({ time: 1.05, players: [respawn, shooter], shots: burst }, true);
  combat.observe({ time: 1.1, players: [respawn, shooter], shots: burst }, true);
  const received = combat.take();
  assert.deepEqual(received.map(({ shot }) => shot), burst);
  assert.deepEqual(received.map(({ struck }) => struck), [old, old, shooter]);
  assert.deepEqual(received.map(({ shooterLife }) => shooterLife), [8, 8, 4]);

  const mutedShot = { id: 4, hit: null, kill: false };
  combat.observe({ time: 1.2, players: [respawn], shots: [mutedShot] }, false);
  combat.observe({ time: 1.25, players: [respawn], shots: [mutedShot] }, true);
  assert.deepEqual(combat.take(), []);

  const staleShot = { id: 5, hit: null, kill: false };
  combat.observe({ time: 1.3, players: [respawn], shots: [staleShot] }, true);
  combat.observe({ time: 2.21, players: [respawn], shots: [] }, true);
  assert.deepEqual(combat.take(), []);

  combat.observe({ time: 2.25, players: [respawn], shots: [{ ...staleShot, id: 6 }] }, true);
  now = 1000;
  assert.deepEqual(combat.take(), [], "a stalled connection cannot replay old cues on the next frame");

  combat.reset();
  combat.observe({ time: 1, players: [old], shots: [lethal] }, true);
  assert.equal(combat.take()[0].shot.id, lethal.id);
});
