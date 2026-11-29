import assert from 'node:assert/strict';

export function installDrawProbe() {
  const prototype = WebGL2RenderingContext.prototype;
  let draws = 0;
  let triangles = 0;
  function wrap(name, instanced, indexed) {
    const draw = prototype[name];
    prototype[name] = function (mode, ...args) {
      draws++;
      if (mode === this.TRIANGLES) triangles += args[indexed ? 0 : 1] / 3 * (instanced ? args.at(-1) : 1);
      return draw.call(this, mode, ...args);
    };
  }
  wrap('drawElements', false, true);
  wrap('drawArrays', false, false);
  wrap('drawElementsInstanced', true, true);
  wrap('drawArraysInstanced', true, false);
  window.arenaDrawProbe = null;
  const request = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = callback => request(time => {
    const before = draws;
    const geometry = triangles;
    callback(time);
    const readings = window.arenaDrawProbe;
    if (readings && draws > before) readings.push({ time, draws: draws - before, triangles: triangles - geometry });
  });
}

export async function measureDraws(page) {
  await page.evaluate(() => { window.arenaDrawProbe = []; });
  await page.waitForFunction(() => window.arenaDrawProbe.length >= 24, null, { timeout: 30_000 });
  const readings = await page.evaluate(() => window.arenaDrawProbe.splice(0, 24));
  await page.evaluate(() => { window.arenaDrawProbe = null; });
  const intervals = readings.slice(1).map((frame, i) => frame.time - readings[i].time);
  assert.ok(readings.every(frame => frame.triangles > 0));
  const distribution = values => {
    values.sort((a, b) => a - b);
    return { median: values[Math.floor(values.length / 2)], p95: values[Math.floor(values.length * 0.95)], max: values.at(-1) };
  };
  return { frames: readings.length, rafMs: distribution(intervals), drawCalls: distribution(readings.map(r => r.draws)),
    submittedTriangles: distribution(readings.map(r => r.triangles)) };
}
