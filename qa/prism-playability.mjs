import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const roots = process.argv.slice(2);
const reports = [];
for (const root of roots.length ? roots : ['.']) {
  const load = path => import(pathToFileURL(resolve(root, path)));
  const { Game } = await load('server/game.js');
  const { prismArena } = await load('shared/layouts.js');
  const { DT, EYE_HEIGHT, coverDistance, move, standable } = await load('shared/motion.js');
  const { STARTER } = await load('shared/weapons.js');
  const horizontal = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  const coordinate = ({ x, y, z }) => [x, y, z].map(n => Math.round(n * 10) / 10).join(',');
  const elapsed = ticks => Math.round(ticks * DT * 100) / 100;
  const arena = prismArena;
  const { boxes, spawns, pads, navNodes } = arena;
  const apex = pads.find(p => p.id === 'apex');
  const sidePads = pads.filter(p => p.y === 0);
  const probes = points => points.filter(p => standable(p, boxes));
  const deckProbes = probes([-4, -2, 0, 2, 4].flatMap(x => [-4, -2, 0, 2, 4].map(z => ({ x, y: apex.y, z }))));
  const sideLaneProbes = probes([-16, -13, 13, 16].flatMap(x => [-10, -5, 0, 5, 10].map(z => ({ x, y: 0, z }))));
  const endLaneProbes = probes([-12, -6, 0, 6, 12].flatMap(x => [-15.3, -13, 13, 15.3].map(z => ({ x, y: 0, z }))));
  const midpoint = p => ({ x: p.x, y: p.y + 1.06, z: p.z });
  const aimAngles = (p, target) => ({
    yaw: Math.atan2(p.x - target.x, p.z - target.z),
    pitch: Math.atan2(target.y - p.y, horizontal(p, target)),
  });
  const eye = p => ({ ...p, y: p.y + EYE_HEIGHT });
  function visible(from, to) {
    const len = distance(from, to);
    const dir = { x: (to.x - from.x) / len, y: (to.y - from.y) / len, z: (to.z - from.z) / len };
    return len === 0 || coverDistance(from, dir, len, boxes) >= len;
  }
  function route(from, to) {
    const start = nearestNode(from);
    const finish = nearestNode(to);
    const costs = new Map([[start, 0]]);
    const previous = new Map();
    const open = new Set([start]);
    while (open.size) {
      const current = [...open].sort((a, b) => costs.get(a) - costs.get(b))[0];
      if (current === finish) {
        const path = [to, navNodes[current]];
        let earlier = previous.get(current);
        while (earlier !== undefined) {
          path.push(navNodes[earlier]);
          earlier = previous.get(earlier);
        }
        return path.reverse();
      }
      open.delete(current);
      for (const neighbor of navNodes[current].links) {
        const cost = costs.get(current) + distance(navNodes[current], navNodes[neighbor]);
        if (cost >= (costs.get(neighbor) ?? Infinity)) continue;
        costs.set(neighbor, cost);
        previous.set(neighbor, current);
        open.add(neighbor);
      }
    }
    throw new Error(`No route from ${coordinate(from)} to ${coordinate(to)}`);
  }
  function nearestNode(p) {
    return navNodes.reduce((best, n, i) => distance(p, n) < distance(p, navNodes[best]) ? i : best, 0);
  }
  function walking(p, target) {
    return { yaw: aimAngles(p, target).yaw, pitch: 0, x: 0, z: Math.min(1, horizontal(p, target) / (8.4 * DT)) };
  }
  function follow(p, path) {
    while (path.length && horizontal(p, path[0]) < 0.22 && Math.abs(p.y - path[0].y) < 0.30) path.shift();
    return path.length ? walking(p, path[0]) : { yaw: p.yaw, pitch: 0, x: 0, z: 0 };
  }
  function submit(game, id, command) {
    const p = game.players.get(id);
    game.input(id, { seq: game.tick + 1, life: p.life, arenaEpoch: game.arenaEpoch, ...command });
  }
  function atSpawn(index) {
    const ordered = [...spawns.slice(index), ...spawns.slice(0, index)];
    return new Game({ arena: { ...arena, spawns: ordered }, random: () => 0 });
  }
  function opposing(p, game) {
    return [...game.players.values()].filter(q => q.id !== p.id && !q.respawnAt && visible(eye(p), midpoint(q)))
      .sort((a, b) => distance(p, a) - distance(p, b));
  }
  function returnFire(p, command, target) {
    if (!target) return command;
    const aim = aimAngles(eye(p), midpoint(target));
    const angle = command.yaw - aim.yaw;
    return { ...aim, x: -Math.sin(angle) * command.z, z: Math.cos(angle) * command.z, fire: true };
  }
  function runSolo(index, phase, policy) {
    const game = atSpawn(index);
    game.tick = phase;
    game.join('human');
    const lives = [];
    const cutoff = phase + 30 / DT;
    let lastShot = 0;
    let life;
    let path;
    let padIndex;
    while (game.tick < cutoff) {
      const p = game.players.get('human');
      if (!life || life.id !== p.life) {
        life = { id: p.life, from: game.tick, spawn: coordinate(p), distance: 0 };
        lives.push(life);
        padIndex = sidePads.reduce((best, pad, i) => horizontal(p, pad) < horizontal(p, sidePads[best]) ? i : best, 0);
        path = route(p, sidePads[padIndex]);
      }
      if (!p.respawnAt) {
        const [opponent] = opposing(p, game);
        if (opponent) {
          life.encounter ??= game.tick - life.from;
        }
        if (policy !== 'idle') {
          const cmd = follow(p, path);
          if (!path.length) {
            padIndex = (padIndex + 1) % sidePads.length;
            path = route(p, sidePads[padIndex]);
          }
          submit(game, p.id, policy === 'return-fire' ? returnFire(p, cmd, opponent) : cmd);
        }
      }
      game.step();
      const next = game.players.get(p.id);
      if (next.life !== p.life || p.respawnAt) continue;
      life.distance += horizontal(p, next);
      if (p.weapon !== next.weapon && next.weapon !== STARTER) life.pickup ??= game.tick - life.from;
      for (const shot of game.shots) {
        if (shot.id <= lastShot || shot.hit !== p.id) continue;
        const splash = shot.weapon === 'orb';
        const self = shot.player === p.id;
        const hit = {
          after: game.tick - life.from, target: coordinate(next), attacker: shot.player, weapon: shot.weapon, self,
          ...(splash ? { impact: coordinate(shot) } : {
            origin: coordinate(shot), range: Math.round(horizontal(shot, next)),
            platform: Math.abs(shot.x - apex.x) <= 5 && Math.abs(shot.z - apex.z) <= 5 && shot.y >= apex.y + EYE_HEIGHT - .1,
          }),
        };
        if (!self) life.firstHit ??= hit;
        if (shot.kill) life.kill = hit;
      }
      lastShot = game.event;
      if (next.respawnAt) life.duration = game.tick - life.from;
    }
    return lives.map(life => ({ ...life, kills: game.players.get('human').kills, observableFor: cutoff - life.from }));
  }
  function directedWalk(a, b) {
    let p = { ...a, vy: 0, grounded: true };
    const budget = Math.ceil((horizontal(a, b) / 8.4 + 0.7) / DT);
    for (let i = 0; i < budget; i++) {
      if (p.grounded && distance(p, b) < 0.01) return true;
      p = move(p, walking(p, b), DT, boxes);
    }
    return false;
  }
  function stairsCoverage() {
    return [['x', 'w', 'z', 'd'], ['z', 'd', 'x', 'w']].flatMap(([axis, width, cross, depth]) => [-1, 1].map(sign => {
      const center = p => sign * (p[axis] - apex[axis]);
      const steps = boxes.filter(b => b.mat === 'stair' && b[width] < b[depth] && center(b) > 0);
      if (!steps.length) return { axis, sign, ascent: false, descent: false };
      const inner = Math.min(...steps.map(b => center(b) - b[width] / 2));
      const outer = Math.max(...steps.map(b => center(b) + b[width] / 2));
      const halfWidth = Math.max(...steps.map(b => b[depth] / 2));
      const inLane = p => Math.abs(p[cross] - apex[cross]) < halfWidth && center(p) >= inner - 2 && center(p) <= outer + 2;
      const indices = navNodes.flatMap((p, i) => inLane(p) ? [i] : []);
      const upper = indices.filter(i => navNodes[i].y === apex.y && center(navNodes[i]) <= inner);
      const lower = indices.filter(i => navNodes[i].y === 0 && center(navNodes[i]) >= outer);
      function reaches(from, to) {
        const pending = [...from];
        const seen = new Set(pending);
        while (pending.length) {
          const i = pending.pop();
          if (to.includes(i)) return true;
          for (const j of navNodes[i].links) {
            if (!indices.includes(j) || seen.has(j) || !directedWalk(navNodes[i], navNodes[j])) continue;
            seen.add(j);
            pending.push(j);
          }
        }
        return false;
      }
      return { axis, sign, ascent: reaches(lower, upper), descent: reaches(upper, lower) };
    }));
  }
  function isolatedShot(spawn, threat) {
    const game = new Game({ arena, bots: 0, random: () => 0 });
    game.join('target');
    game.join('shooter');
    game.placePlayer(game.players.get('target'), spawn);
    game.placePlayer(game.players.get('shooter'), threat);
    const cmd = aimAngles(eye(threat), midpoint(spawn));
    submit(game, 'shooter', { ...cmd, x: 0, z: 0, fire: true });
    return game.step().shots.some(shot => shot.hit === 'target');
  }
  function crowdRoutes(game, people) {
    const routes = people.map((p, i) => ({ id: p.id, distance: 0, target: pads[(i + 1) % pads.length] }));
    for (const runner of routes) runner.path = route(game.players.get(runner.id), runner.target);
    for (let t = 0; t < 10 / DT; t++) {
      for (const runner of routes) {
        const p = game.players.get(runner.id);
        submit(game, runner.id, follow(p, runner.path));
        runner.position = p;
        if (runner.firstEncounter === undefined && opposing(p, game).length) runner.firstEncounter = elapsed(t);
      }
      game.step();
      for (const runner of routes) {
        const p = game.players.get(runner.id);
        runner.distance += horizontal(runner.position, p);
        if (runner.arrival === undefined && horizontal(p, runner.target) <= .85 && Math.abs(p.y - runner.target.y) <= 1) {
          runner.arrival = elapsed(t + 1);
        }
        if (runner.pickup === undefined && p.weapon === runner.target.weapon) runner.pickup = elapsed(t + 1);
      }
    }
    return routes.map(({ target, arrival, pickup, firstEncounter, distance }) => ({ target: target.id, arrival, pickup, firstEncounter, distance }));
  }
  function median(values) {
    if (!values.length) return null;
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  }
  function occupancy(count) {
    let visiblePairs = 0;
    let selected = 0;
    let minSeparation = Infinity;
    let exposedFromApex = 0;
    let boxedIn = 0;
    const runners = [];
    const labels = new Set();
    let shelteredWithMultipleBearings = 0;
    for (let i = 0; i < spawns.length; i++) {
      const game = atSpawn(i);
      for (let player = 0; player < count; player++) game.join(`human:${player}`);
      const people = [...game.players.values()];
      if (people.length !== count) throw Error(`Expected ${count} humans without bots`);
      for (const [j, p] of people.entries()) {
        selected++;
        labels.add(coordinate(p));
        if (isolatedShot(p, apex)) exposedFromApex++;
        if (sidePads.every(pad => !walkRoute(p, pad))) boxedIn++;
        if (escapeBearings(p).length >= 2 && !isolatedShot(p, apex)) shelteredWithMultipleBearings++;
        for (const q of people.slice(j + 1)) {
          minSeparation = Math.min(minSeparation, distance(p, q));
          if (visible(eye(p), eye(q))) visiblePairs++;
        }
      }
      runners.push(...crowdRoutes(game, people));
    }
    return { count, layouts: spawns.length, usedSpawns: labels.size, minSeparation: Math.round(minSeparation * 100) / 100,
      visiblePairs, pairs: spawns.length * count * (count - 1) / 2, exposedFromApex, boxedIn, shelteredWithMultipleBearings, selected,
      routePlay: Object.fromEntries(pads.map(p => {
        const routes = runners.filter(r => r.target === p.id);
        const arrivals = routes.flatMap(r => r.arrival === undefined ? [] : [r.arrival]);
        const encounters = routes.flatMap(r => r.firstEncounter === undefined ? [] : [r.firstEncounter]);
        return [p.id, { assigned: routes.length, arrivals: arrivals.length, medianArrival: median(arrivals),
          pickups: routes.filter(r => r.pickup !== undefined).length, encounters: encounters.length,
          medianEncounter: median(encounters), medianTravel: Math.round(median(routes.map(r => r.distance))) }];
      })) };
  }
  function walkRoute(p, pad) {
    const waypoints = [p, ...route(p, pad)];
    return waypoints.slice(1).every((point, i) => directedWalk(waypoints[i], point));
  }
  function escapeBearings(p) {
    return Array.from({ length: 8 }, (_, i) => i * Math.PI / 4).filter(bearing => {
      const to = { ...p, x: p.x + 3 * Math.cos(bearing), z: p.z + 3 * Math.sin(bearing) };
      return directedWalk(p, to);
    }).map(bearing => Math.round(bearing * 180 / Math.PI));
  }
  function summarize(lives) {
    const rate = seconds => {
      const ticks = seconds / DT;
      const eligible = lives.filter(l => l.observableFor >= ticks);
      return [eligible.filter(l => l.duration < ticks).length, eligible.length];
    };
    const killed = lives.filter(l => l.kill && !l.kill.self);
    const medianSeconds = values => values.length ? elapsed(median(values)) : null;
    return {
      lives: lives.length,
      hit: lives.filter(l => l.firstHit).length,
      encountered: lives.filter(l => l.encounter !== undefined).length,
      medianEncounterSecondsAmongSeen: medianSeconds(lives.flatMap(l => l.encounter === undefined ? [] : [l.encounter])),
      medianHitSecondsAmongHit: medianSeconds(lives.flatMap(l => l.firstHit ? [l.firstHit.after] : [])),
      killed: killed.length,
      selfSplashDeaths: lives.filter(l => l.kill?.self).length,
      nonWeaponDeaths: lives.filter(l => l.duration !== undefined && !l.kill).length,
      medianDeathSecondsAmongKilled: medianSeconds(killed.map(l => l.duration)),
      deadBefore2: rate(2),
      deadBefore4: rate(4),
      platformFirstHits: lives.filter(l => l.firstHit?.platform).length,
      platformKills: killed.filter(l => l.kill.platform).length,
      orbFirstHits: lives.filter(l => l.firstHit?.weapon === 'orb').length,
      orbKills: killed.filter(l => l.kill.weapon === 'orb').length,
      distantFirstHits: lives.filter(l => l.firstHit?.range >= 16).length,
      pickup: lives.filter(l => l.pickup).length,
      travelPerLife: Math.round(lives.reduce((sum, l) => sum + l.distance, 0) / lives.length),
    };
  }
  const solos = ['idle', 'run', 'return-fire'].map(policy => {
    const starts = spawns.map((spawn, index) => {
      const runs = [0, 60, 120, 180].map(phase => runSolo(index, phase, policy));
      const lives = runs.flat();
      const loopCount = runs.reduce((n, run) => n + run.filter((life, i) => life.duration < 4 / DT && run[i - 1]?.duration < 4 / DT).length, 0);
      return { spawn: coordinate(spawn), kills: runs.reduce((n, run) => n + run[0].kills, 0), loopCount,
        firstLives: summarize(lives.filter(l => l.id === 1)), allLives: summarize(lives),
        quickestDeaths: lives.filter(l => l.kill).sort((a, b) => a.duration - b.duration).slice(0, 2).map(l => ({ spawn: l.spawn, firstHit: l.firstHit, kill: l.kill })),
        earliestInitialHits: lives.filter(l => l.id === 1 && l.firstHit).sort((a, b) => a.firstHit.after - b.firstHit.after).slice(0, 1).map(l => l.firstHit) };
    });
    return { policy, starts };
  });
  const badLinks = navNodes.flatMap((from, i) => from.links.flatMap(j => directedWalk(from, navNodes[j]) ? [] : [{ from: i, to: j, start: coordinate(from), end: coordinate(navNodes[j]) }]));
  const sourceHashes = Object.fromEntries(await Promise.all(['shared/layouts.js', 'shared/motion.js', 'shared/weapons.js', 'server/bots.js', 'server/game.js'].map(async path => {
    const bytes = await readFile(resolve(root, path));
    return [path, createHash('sha256').update(bytes).digest('hex')];
  })));
  reports.push({ root, sourceHashes, solos, occupancy: [4, 6, 8].map(occupancy),
    sightlines: spawns.map(p => ({ spawn: coordinate(p), standable: standable(p, boxes), apex: isolatedShot(p, apex),
      deck: deckProbes.filter(q => isolatedShot(p, q)).map(coordinate),
      sideLanes: sideLaneProbes.filter(q => isolatedShot(p, q)).map(coordinate),
      weaponPads: pads.filter(q => isolatedShot(p, q)).map(q => q.id),
      endLanes: endLaneProbes.filter(q => isolatedShot(p, q)).map(coordinate),
      otherSpawns: spawns.filter(q => p !== q && isolatedShot(p, q)).map(coordinate),
      escapeBearings: escapeBearings(p), pathsToPads: Object.fromEntries(pads.map(pad => [pad.id, walkRoute(p, pad)])) })),
    links: navNodes.reduce((n, node) => n + node.links.length, 0),
    stairs: stairsCoverage(), badLinks,
  });
}
console.log(JSON.stringify(reports, null, 2));
