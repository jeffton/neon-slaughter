function hall(id, name, palette, halfWidth = 20, halfDepth = 16) {
  const boxes = [], navNodes = [], spawns = [], pads = [];
  const arena = { id, name, palette, boxes, navNodes, spawns, pads };
  const box = (x, y, z, w, h, d, mat) => boxes.push({ x, y, z, w, h, d, mat });
  const nodes = new Map();
  function node(x, z, y = 0) {
    const key = `${x}/${y}/${z}`;
    if (!nodes.has(key)) nodes.set(key, navNodes.push({ x, z, y, links: [] }) - 1);
    return nodes.get(key);
  }
  function route(...points) {
    const indices = points.map(p => node(...p));
    for (let i = 1; i < indices.length; i++) {
      const a = indices[i - 1], b = indices[i];
      if (navNodes[a].links.includes(b)) continue;
      navNodes[a].links.push(b);
      navNodes[b].links.push(a);
    }
  }
  function stairs(x, z, dx, dz, width) {
    for (let i = 0; i < 8; i++) {
      const h = 2 - i / 4, offset = (i + 0.5) / 2;
      box(x + dx * offset, h / 2, z + dz * offset, dx ? 0.5 : width, h, dz ? 0.5 : width, 'stair');
    }
  }
  box(0, -0.4, 0, 2 * halfWidth + 1, 0.8, 2 * halfDepth + 1, 'floor');
  for (const s of [-1, 1]) {
    box(s * (halfWidth + 0.4), 4.8, 0, 0.8, 9.6, 2 * halfDepth + 1, 'wall');
    box(0, 4.8, s * (halfDepth + 0.4), 2 * halfWidth, 9.6, 0.8, 'wall');
  }
  function spawn(x, z, faceX = 0, faceZ = 0) {
    spawns.push({ x, y: 0, z, yaw: Math.atan2(x - faceX, z - faceZ) });
  }
  function pad(id, weapon, x, z, y = 0) { pads.push({ id, weapon, x, z, y }); }
  return { arena, box, route, spawn, pad, stairs };
}

function switchyard() {
  const { arena, box, route, spawn, pad, stairs } = hall('switchyard', 'Switchyard', {
    floor: 0x35404a, wall: 0x503d38, deck: 0xb16a36, cargo: 0x237b78, accent: 0xffa322, secondary: 0x38ffe2,
  });
  for (const s of [-1, 1]) {
    const x = s * 8;
    box(x, 1, 0, 4, 2, 14, 'deck');
    box(x, 2.67, s * 2.8, 2.6, 1.34, 2.5, 'case');
    box(s * 13, 1.3, -s * 3, 2.4, 2.6, 5, 'cargo');
    box(s * 2.8, 1, s * 5.5, 2.4, 2, 3.4, 'cargo');
    box(s * 14.7, 1.45, s * 9.3, 0.65, 2.9, 4.6, 'cargo');
    box(s * 17.2, 3, s * 9.3, 5.6, 0.2, 4.6, 'roof');
    box(s * 17.9, 1, s * 6.95, 2.7, 2, 0.45, 'case');
    route([s * 17, s * 14], [s * 16, s * 12], [s * 16, s * 8], [s * 16, s * 6], [s * 17, s * 6]);
    for (const e of [-1, 1]) {
      stairs(x, e * 7, 0, e, 4);
      route([x, e * 14], [x, e * 12], [x, e * 6, 2], [x + s * 1.75, e * 5, 2], [x + s * 1.75, 0, 2], [x, 0, 2]);
      route([0, e * 14], [x, e * 14], [s * 17, e * 14]);
      if (s !== e) route([s * 17, e * 14], [s * 17, e * 6]);
      route([s * 17, e * 6], [s * 17, 0]);
      spawn(s * 17, e * 14);
      spawn(s * 4, e * 14);
    }
    route([0, s * 14], [0, s * 7], [0, 0]);
    route([0, s * 14], [s * 4, s * 14], [s * 4, s * 10]);
  }
  pad('signal', 'lance', -8, 0, 2);
  pad('diesel', 'orb', 8, 0, 2);
  pad('junction', 'fan', 0, 0);
  return arena;
}

function westArcade({ box }) {
  function bay(z, depth) {
    box(-15.2, 1.15, z, 1, 2.3, depth, 'arcWall');
    for (const end of [-1, 1]) {
      box(-15.2, 2.8, z + end * (depth / 2 - 0.17), 0.48, 1, 0.34, 'mullion');
    }
  }
  bay(-5.8, 7.6);
  bay(4.8, 4.2);
  box(-12.9, 1.65, 6.4, 3.6, 3.3, 1, 'arcWall');
  box(-18.3, 3.48, -1.35, 7.4, 0.36, 16.5, 'roof');
  box(-19.9, 1.6, -1.5, 4.2, 3.2, 1.15, 'arcFoot');
}

function eastWalk({ box, stairs }) {
  box(14.5, 1, 0, 4.6, 2, 12, 'eastBench');
  stairs(14.5, -6, 0, -1, 4.6);
  stairs(14.5, 6, 0, 1, 4.6);
  box(16.2, 2.98, 1.5, 1.2, 1.96, 4, 'sightglass');
  box(10.4, 1.38, -11.9, 6.2, 2.76, 1.2, 'sightglass');
}

function prismRoutes(route) {
  route([-10, 0], [-13, 0], [-17, 0]);
  route([-17, 0], [-17, -4], [-18, -5], [-18, -11], [-12, -12], [-11, -7], [-10, 0]);
  route([-17, 0], [-19, 4], [-18, 9.5], [-11, 9], [-8, 6], [-10, 0]);
  route([-11, -7], [-7, -7], [-3, -8], [0, -10]);
  route([-12, -12], [-11.6, -15], [-3, -14], [2, -15], [6.4, -11.9], [6.5, -8], [0, -10]);
  route([2, -15], [14, -15], [14, -12], [14.5, -10.6]);
  route([6.5, -8], [10, -6], [11.6, -10.6], [14.5, -10.6]);
  route([10, -6], [10, 0], [11, 6], [7, 7], [0, 10]);
  route([7, 7], [11.7, 9.2], [11.7, 10.6], [14.5, 10.6]);
  route([-11, 9], [-6, 12], [0, 10], [-1, 15], [6, 15.5], [12, 14], [14.5, 10.6]);
  route([14.5, 10.6], [14.5, 5, 2], [14.5, 0, 2], [14.5, -5, 2], [14.5, -10.6]);
  route([14.5, -10.6], [18, -9], [18, -3], [18.5, 4], [18, 9], [14.5, 10.6]);
}

function prism() {
  const hallKit = hall('prism', 'Prism', {
    floor: 0x3f394e, wall: 0x38304e, deck: 0x947fae, cargo: 0x7342a3, accent: 0xca62ff, secondary: 0xc6ff49,
  }, 22, 18);
  const { arena, box, route, spawn, pad, stairs } = hallKit;
  box(0, 1, 0, 10, 2, 10, 'deck');
  box(-3.55, 3.08, 2.5, 1.45, 2.16, 2.8, 'reticle');
  for (const sign of [-1, 1]) {
    stairs(sign * 5, 0, sign, 0, 3.8);
    stairs(0, sign * 5, 0, sign, 3.8);
    route([0, 0, 2], [sign * 4, 0, 2], [sign * 10, 0]);
    route([0, 0, 2], [0, sign * 4, 2], [0, sign * 10]);
  }
  westArcade(hallKit);
  eastWalk(hallKit);
  box(-6.3, 1.6, -11.3, 7.8, 3.2, 2.3, 'iris');
  box(-1.5, 0.55, -11.3, 1.8, 1.1, 2.3, 'irisFoot');
  box(5.8, 0.57, 11.6, 10.1, 1.14, 2.9, 'planter');
  box(9, 2.04, 12.35, 3.7, 1.8, 1.4, 'herbarium');
  prismRoutes(route);
  function entrance(point, aim, ...exits) {
    spawn(...point, ...aim);
    for (const exit of exits) route(point, exit);
  }
  entrance([-20, -7], [-17, -4], [-18, -5], [-17, -4], [-18, -11]);
  entrance([-4.5, -13], [0.5, -15], [-3, -14], [2, -15], [-11.6, -15]);
  entrance([17.5, 2], [18, 10], [18.5, 4], [18, -3], [18, 9]);
  entrance([-11, -12], [-15, -12], [-12, -12], [-11.6, -15], [-11, -7]);
  entrance([-19.5, 5], [-18, 9.5], [-19, 4], [-18, 9.5], [-17, 0]);
  entrance([-13.5, 7.5], [-8, 7.6], [-11, 9], [-18, 9.5], [-10.5, 7.6]);
  route([-10.5, 7.6], [-8, 6]);
  entrance([11.5, 13], [6, 15.5], [12, 14], [11.7, 10.6], [6, 15.5]);
  spawn(14, -12, 14.5, -6);
  pad('apex', 'lance', 0, 0, 2);
  pad('ultraviolet', 'fan', -11, 9);
  pad('ion', 'orb', 0, -10);
  return arena;
}

export const switchyardArena = switchyard();
export const prismArena = prism();
