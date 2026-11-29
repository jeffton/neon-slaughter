function hall(id, name, palette) {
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
  box(0, -0.4, 0, 41, 0.8, 33, 'floor');
  for (const s of [-1, 1]) {
    box(s * 20.4, 4.8, 0, 0.8, 9.6, 33, 'wall');
    box(0, 4.8, s * 16.4, 40, 9.6, 0.8, 'wall');
  }
  function spawn(x, z) {
    spawns.push({ x, y: 0, z, yaw: Math.atan2(x, z) });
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

function prism() {
  const { arena, box, route, spawn, pad, stairs } = hall('prism', 'Prism', {
    floor: 0x3f394e, wall: 0x38304e, deck: 0x947fae, cargo: 0x7342a3, accent: 0xca62ff, secondary: 0xc6ff49,
  });
  box(0, 1, 0, 10, 2, 10, 'deck');
  for (const s of [-1, 1]) {
    stairs(s * 5, 0, s, 0, 3.8);
    stairs(0, s * 5, 0, s, 3.8);
    route([0, 0, 2], [s * 4, 0, 2], [s * 10, 0], [s * 16, 0]);
    route([0, 0, 2], [0, s * 4, 2], [0, s * 10], [0, s * 13]);
    for (const e of [-1, 1]) {
      box(s * 10, 1.6, e * 8, 3, 3.2, 3, 'pier');
      box(s * 7, 0.7, e * 8, 3, 1.4, 1.8, 'case');
      route([s * 16, 0], [s * 16, e * 7], [s * 16, e * 13], [s * 7, e * 13], [0, e * 13]);
      route([s * 10, 0], [s * 10, e * 4], [s * 6, e * 4], [s * 5.8, e * 5.8], [s * 3, e * 7], [s * 3, e * 10], [0, e * 10]);
      spawn(s * 16, e * 13);
      spawn(s * 10, e * 10.7);
    }
  }
  box(-12.8, 1.7, 9.2, 0.8, 3.4, 6, 'pier');
  box(-15, 3.5, 9.2, 5.2, 0.2, 6, 'roof');
  box(-17.2, 1.7, 9.2, 0.8, 3.4, 2, 'pier');
  box(13, 1.15, -9.2, 2.7, 2.3, 4.4, 'cargo');
  pad('apex', 'lance', 0, 0, 2);
  pad('ultraviolet', 'fan', -16, 0);
  pad('ion', 'orb', 16, 0);
  return arena;
}

export const switchyardArena = switchyard();
export const prismArena = prism();
