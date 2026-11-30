const spacing = [0.32, 0.24, 0.32];
const reach = 0.95;
const lower = 0.65;
const canopyDepth = 4;

const gap = (value, min, max) => Math.max(min - value, value - max, 0);

function falloff(distance, range) {
  const t = Math.max(0, 1 - distance / range);
  return t * t * (3 - 2 * t);
}

function bounds({ x, y, z, w, h, d }) {
  return [[x - w / 2, y - h / 2, z - d / 2], [x + w / 2, y + h / 2, z + d / 2]];
}

function stamp(grid, box, thickness) {
  const [a, b] = bounds(box);
  const roof = box.mat === 'roof';
  const stair = box.mat === 'stair';
  const spread = roof ? 1.38 : stair ? 0.54 : reach;
  const lowY = a[1] - (roof ? canopyDepth : lower);
  const highY = roof ? a[1] : stair ? b[1] : a[1] + lower;
  const start = [a[0] - spread, lowY, a[2] - spread];
  const end = [b[0] + spread, highY, b[2] + spread];
  const { min, size: [width, height], data } = grid;
  const first = start.map((v, i) => Math.max(0, Math.ceil((v - min[i]) / spacing[i] - 0.5)));
  const last = end.map((v, i) => Math.min(grid.size[i] - 1, Math.floor((v - min[i]) / spacing[i] - 0.5)));
  for (let z = first[2]; z <= last[2]; z++) {
    const dz = gap(min[2] + (z + 0.5) * spacing[2], a[2], b[2]);
    for (let x = first[0]; x <= last[0]; x++) {
      const dx = gap(min[0] + (x + 0.5) * spacing[0], a[0], b[0]);
      const plan = falloff(Math.hypot(dx, dz), spread);
      for (let y = first[1]; y <= last[1]; y++) {
        const sampleY = min[1] + (y + 0.5) * spacing[1];
        const vertical = roof
          ? (0.48 + 0.52 * falloff(a[1] - sampleY, canopyDepth)) * falloff(a[1] - sampleY, canopyDepth * 2)
          : stair
            ? falloff(Math.max(0, sampleY - b[1] + 0.25), 0.25) * falloff(gap(sampleY, a[1], b[1]), 0.45)
            : falloff(Math.abs(sampleY - a[1]), lower);
        const offset = (z * height + y) * width + x;
        data[offset] = Math.max(data[offset], Math.round(255 * plan * vertical * thickness));
      }
    }
  }
}

function windbreakFoot(box) {
  const alongX = box.w > box.d;
  return {
    ...box,
    x: alongX ? box.x : box.x - Math.sign(box.x) * (box.w / 2 - 0.03),
    z: alongX ? box.z - Math.sign(box.z) * (box.d / 2 - 0.03) : box.z,
    y: 0.52,
    w: alongX ? box.w : 0.23,
    h: 1.04,
    d: alongX ? 0.23 : box.d - 0.8,
  };
}

export function bakeContactField(arena) {
  const floor = arena.boxes.find(box => box.mat === 'floor');
  const [[left, , near], [right, , far]] = bounds(floor);
  const min = [left - reach, -0.35, near - reach];
  const maxY = Math.max(...arena.boxes.filter(box => box.mat !== 'wall').map(box => box.y + box.h / 2));
  const size = [right + reach - min[0], maxY + lower - min[1], far + reach - min[2]]
    .map((width, i) => Math.ceil(width / spacing[i]));
  const grid = { min, size, span: size.map((count, i) => count * spacing[i]), data: new Uint8Array(size.reduce((a, b) => a * b)) };
  for (const box of arena.boxes) {
    if (box.mat === 'floor') continue;
    const glass = arena.id === 'switchyard' && box.mat === 'wall';
    stamp(grid, glass ? windbreakFoot(box) : box, box.mat === 'roof' ? 0.28 : box.mat === 'stair' ? 0.31 : 0.46);
  }
  return grid;
}
