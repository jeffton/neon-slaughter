import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const server = await createServer({ server: { host: '127.0.0.1', port: 0 } });
let browser;
try {
  await server.listen();
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = await chromium.launch({ args: ['--no-sandbox'] });
  const page = await browser.newPage();
  await page.route(origin + '/fighter-motion.html', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
  await page.goto(origin + '/fighter-motion.html');
  const report = await page.evaluate(async () => {
    const { createAvatar, prepareAvatars, updateAvatar, getAvatarMuzzle } = await import('/client/rigs.js');
    const { FIGHTERS } = await import('/shared/fighters.js');
    const { move, DT } = await import('/shared/motion.js');
    const { Vector3 } = await import('/node_modules/three/build/three.module.js');
    await prepareAvatars();
    const camera = new Vector3(0, 1.5, 3);
    const point = (avatar, name) => avatar.worldToLocal(avatar.getObjectByName(name).getWorldPosition(new Vector3()));
    const base = { x: 0, y: 2, z: 0, yaw: 0.7, pitch: 0.13, vy: 0, grounded: true, life: 1, weapon: 'stitch' };
    const candidates = FIGHTERS.map((name, look) => {
      const avatar = createAvatar(false, look);
      const mount = avatar.userData.mount;
      updateAvatar(avatar, base, 0, camera);
      const feetAtRest = ['foot_r', 'foot_l'].map(name => point(avatar, name));
      const shouldersAtRest = point(avatar, 'upperarm_r').z - point(avatar, 'upperarm_l').z;
      const grip = mount.localToWorld(new Vector3(0.064, -0.083, 0.141));
      const restGripError = avatar.getObjectByName('hand_r').getWorldPosition(new Vector3()).distanceTo(grip);
      let low = 0, high = 0, spread = 0, muzzleRange = 0, gripError = 0, counterSamples = 0, presentedYError = 0;
      const muzzle = avatar.worldToLocal(getAvatarMuzzle(avatar).getWorldPosition(new Vector3()));
      for (let i = 1; i <= 45; ++i) {
        const distance = i * 0.14;
        const pose = { ...base, x: -Math.sin(base.yaw) * distance, z: -Math.cos(base.yaw) * distance };
        updateAvatar(avatar, pose, i / 60, camera);
        const [right, left] = ['foot_r', 'foot_l'].map((name, i) => point(avatar, name).sub(feetAtRest[i]));
        const counter = point(avatar, 'upperarm_r').z - point(avatar, 'upperarm_l').z - shouldersAtRest;
        if (Math.abs(right.z - left.z) > 0.18 && Math.sign(right.z - left.z) === -Math.sign(counter)) ++counterSamples;
        low = Math.min(low, left.y, right.y);
        high = Math.max(high, left.y, right.y);
        spread = Math.max(spread, Math.abs(left.z - right.z));
        muzzleRange = Math.max(muzzleRange, avatar.worldToLocal(getAvatarMuzzle(avatar).getWorldPosition(new Vector3())).distanceTo(muzzle));
        gripError = Math.max(gripError, avatar.getObjectByName('hand_r').getWorldPosition(new Vector3()).distanceTo(mount.localToWorld(grip.set(0.064, -0.083, 0.141))));
      }
      let flight = { ...base, x: avatar.position.x, z: avatar.position.z };
      const deck = [{ x: 0, y: 1, z: 0, w: 32, h: 2, d: 32 }];
      let tick = 45;
      let tuck = 0, extended;
      do {
        const input = { x: 0, z: 0, yaw: base.yaw, pitch: base.pitch, jump: tick === 45 };
        flight = move(flight, input, DT, deck);
        updateAvatar(avatar, flight, ++tick * DT, camera);
        const lift = point(avatar, 'foot_r').y - feetAtRest[0].y;
        presentedYError = Math.max(presentedYError, Math.abs(avatar.position.y - flight.y));
        tuck = Math.max(tuck, lift);
        if (!flight.grounded) extended = lift;
      } while (!flight.grounded);
      const landing = mount.position.y;
      let highAimGrip = 0;
      const otherGrip = new Vector3();
      for (let i = 1; i <= 50; ++i) {
        const distance = i * 0.14;
        const pose = { ...base, life: 2, pitch: Math.PI / 2, x: Math.sin(base.yaw) * distance, z: Math.cos(base.yaw) * distance };
        updateAvatar(avatar, pose, (tick + i) * DT, camera);
        for (const [hand, sx, sy, sz] of [['hand_r', 0.064, -0.083, 0.141], ['hand_l', -0.086, -0.069, 0.014]]) {
          const target = mount.localToWorld(otherGrip.set(sx, sy, sz));
          highAimGrip = Math.max(highAimGrip, avatar.getObjectByName(hand).getWorldPosition(new Vector3()).distanceTo(target));
        }
      }
      return { name, low, high, spread, muzzleRange, restGripError, gripError, highAimGrip, counterSamples, presentedYError, tuck, extended, landing };
    });
    const loader = createAvatar(true);
    const chassis = loader.getObjectByName('Body');
    let bot = { ...base, pitch: 0, x: 0, z: 0 };
    const deck = [{ x: 0, y: 1, z: 0, w: 32, h: 2, d: 32 }];
    updateAvatar(loader, bot, 0, camera);
    const idleChassis = chassis.quaternion.clone();
    let suspended = 0;
    let heightError = 0;
    let tick = 0;
    do {
      bot = move(bot, { x: 0, z: 1, yaw: base.yaw, pitch: 0, jump: tick === 0 }, DT, deck);
      updateAvatar(loader, bot, ++tick * DT, camera);
      if (!bot.grounded && bot.vy < -4) {
        suspended = Math.max(suspended, chassis.quaternion.angleTo(idleChassis));
      }
      heightError = Math.max(heightError, Math.abs(loader.position.y - bot.y));
    } while (!bot.grounded);
    const crowd = Array.from({ length: 64 }, (_, i) => createAvatar(false, i % FIGHTERS.length));
    const durations = [];
    for (let tick = 0; tick < 240; ++tick) {
      const start = performance.now();
      crowd.forEach((actor, i) => updateAvatar(actor, { ...base, x: i, z: -tick * 0.14 }, tick / 60, camera));
      if (tick >= 60) durations.push(performance.now() - start);
    }
    durations.sort((a, b) => a - b);
    return { candidates, bot: { suspended, heightError }, crowdPoseP95Ms: durations[Math.floor(durations.length * 0.95)] };
  });
  console.log(JSON.stringify(report, null, 2));
  assert.equal(report.bot.heightError, 0, 'loader uses the authoritative jump height');
  assert.ok(report.bot.suspended > 0.12 && report.bot.suspended < 0.52, 'loader suspension pitches and does not accumulate orientation');
  for (const result of report.candidates) {
    const { name, low, high, spread, muzzleRange, restGripError, gripError, highAimGrip, counterSamples, presentedYError, tuck, extended, landing } = result;
    assert.ok(low > -0.035 && high > 0.16 && spread > 0.38, `${name}: reaching and lifting without sinking ankles`);
    assert.ok(counterSamples > 16, `${name}: shoulders oppose lead foot`);
    assert.ok(muzzleRange < 0.04 && gripError < restGripError + 0.035, `${name}: gun stays aimed and gripped while running`);
    assert.ok(highAimGrip < 0.025, `${name}: hands stay on weapon even at maximum aim while backpedaling`);
    assert.equal(presentedYError, 0, `${name}: body follows real world height`);
    assert.ok(tuck > extended + 0.10 && landing < 1.17, `${name}: tucks, extends and compresses at ground contact`);
  }
} finally {
  await browser?.close();
  await server.close();
}
