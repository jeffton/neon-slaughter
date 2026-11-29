import { switchyardArena, prismArena } from './layouts.js';

export const boxes = [];
export const spawns = [];
export const navNodes = [];
export const pads = [
  { id: 'dispatch', x: 0, y: 3, z: 0, weapon: 'lance' },
  { id: 'inbound', x: -7, y: 0, z: -10, weapon: 'fan' },
  { id: 'outbound', x: 7, y: 0, z: 10, weapon: 'orb' },
];

function box(x, y, z, w, h, d, mat) {
  boxes.push({ x, y, z, w, h, d, mat });
}

box(0, -0.4, 0, 41, 0.8, 33, 'floor');
for (const s of [-1, 1]) {
  box(s * 20.4, 4.8, 0, 0.8, 9.6, 33, 'wall');
  box(0, 4.8, s * 16.4, 40, 9.6, 0.8, 'wall');
  box(s * 13, 2.75, 0, 4.8, 0.5, 15, 'deck');
  box(s * 5.4, 1.1, s * 4.3, 3.4, 2.2, 2, 'cargo');
  box(s * 8.8, 0.65, -s * 6, 2.0, 1.3, 2.6, 'case');
  for (const end of [-1, 1]) {
    box(s * 13, 1.25, end * 5.7, 1.25, 2.5, 1.25, 'pier');
    for (let i = 0; i < 12; i++) {
      const h = (12 - i) / 4;
      box(s * 13, h / 2, end * (7.75 + i * 0.5), 4.8, h, 0.5, 'stair');
    }
    spawns.push({ x: s * 17.5, y: 0, z: end * 12, yaw: Math.atan2(s * 17.5, end * 12) });
    spawns.push({ x: s * 3, y: 0, z: end * 14, yaw: end === 1 ? 0 : Math.PI });
  }
}
box(0, 2.75, 0, 21.2, 0.5, 3, 'bridge');
for (const s of [-1, 1]) {
  // A passage behind the transfer galleries rejoins the hall at mid-span and both stair landings.
  for (const e of [-1, 1]) {
    box(s * 15.75, 1.46, e * 6.2, 0.38, 2.92, 8.4, 'corridor');
    box(s * 17.86, 2.99, e * 6.2, 4.28, 0.22, 8.4, 'roof');
  }
  // Switch rooms look into the hall through a firing slit, with separate side and rear doors.
  box(s * 7, 0.62, s * 7.8, 5.7, 1.24, 0.32, 'office');
  box(s * 7, 2.57, s * 7.8, 5.7, 0.62, 0.32, 'office');
  for (const e of [-1, 1]) box(s * 7 + e * 2.24, 1.75, s * 7.8, 1.22, 1.02, 0.32, 'office');
  box(s * 9.75, 1.44, s * 10.6, 0.32, 2.88, 5.9, 'office');
  box(s * 4.25, 1.44, s * 12.32, 0.32, 2.88, 2.5, 'office');
  box(s * 4.25, 1.44, s * 8.19, 0.32, 2.88, 0.8, 'office');
  for (const e of [-1, 1]) box(s * 7 + e * 2.02, 1.44, s * 13.45, 1.72, 2.88, 0.32, 'office');
  box(s * 7, 2.99, s * 10.6, 5.84, 0.22, 5.96, 'roof');
}

function node(x, y, z) {
  navNodes.push({ x, y, z, links: [] });
  return navNodes.length - 1;
}
function connect(...path) {
  for (let i = 1; i < path.length; i++) {
    navNodes[path[i - 1]].links.push(path[i]);
    navNodes[path[i]].links.push(path[i - 1]);
  }
}
const grid = new Map();
function ground(x, z) {
  const key = `${x}/${z}`;
  if (!grid.has(key)) grid.set(key, node(x, 0, z));
  return grid.get(key);
}
for (const z of [-14.5, 14.5]) connect(...[-17.6, -13, -7, 0, 7, 13, 17.6].map((x) => ground(x, z)));
for (const x of [-17.6, 0, 17.6]) connect(...[-14.5, -10, 0, 10, 14.5].map((z) => ground(x, z)));
const center = node(0, 3, 0);
for (const side of [-1, 1]) {
  const x = 13 * side;
  const mid = node(x, 3, 0);
  connect(mid, node(x / 2, 3, 0), center);
  connect(ground(17.6 * side, 0), ground(9 * side, 0), ground(0, 0));
  for (const end of [-1, 1]) {
    connect(mid, node(x, 3, end * 7), node(x, 1.5, end * 10.95), ground(x, end * 14.5));
    connect(ground(side * 7, end * 14.5), ground(side * 7, end * 10), ground(side * 4.25, end * 10), ground(0, end * 10));
    connect(ground(side * 17.6, end * 10), ground(side * 17.6, end * 5), ground(side * 17.6, 0));
    connect(ground(side * 17.6, 0), ground(side * 14.5, 0), ground(side * 14.5, end * 5));
    if (side === end) {
      connect(ground(side * 9, 0), ground(side * 8.4, end * 5), ground(side * 8.4, end * 6.6), ground(0, end * 6.6), ground(0, end * 10));
      connect(ground(side * 7, end * 10), ground(side * 7, end * 13.45), ground(side * 7, end * 14.5));
    }
  }
}

export const arenas = [
  { id: "dispatch", name: "Dispatch", boxes, spawns, navNodes, pads, palette: { floor: 0x364052, wall: 0x322e48, deck: 0x677b94, cargo: 0x6b526c, accent: 0xff3994, secondary: 0x24eaff } },
  switchyardArena, prismArena,
];

export function arenaById(id) {
  return arenas.find(arena => arena.id === id);
}
