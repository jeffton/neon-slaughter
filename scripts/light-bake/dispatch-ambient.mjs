const contact = new Set(['wall', 'cargo', 'case', 'pier', 'office', 'corridor', 'stair']);
const canopy = new Set(['bridge', 'deck', 'roof']);
const gap = (p, lo, hi) => Math.max(lo - p, p - hi, 0);
const clamp = x => Math.min(Math.max(x, 0), 1);

function fade(value, width) {
  const t = clamp(1 - value / width);
  return t * t * (3 - 2 * t);
}

function bounds({ x, y, z, w, h, d }) {
  return [x - w / 2, y - h / 2, z - d / 2, x + w / 2, y + h / 2, z + d / 2];
}

export function dispatchAmbient(boxes) {
  const feet = boxes.filter(box => contact.has(box.mat)).map(bounds);
  const roofs = boxes.filter(box => canopy.has(box.mat)).map(bounds);
  return (x, y, z) => {
    let shade = 0;
    for (const b of feet) {
      const dx = gap(x, b[0], b[3]), dz = gap(z, b[2], b[5]);
      if (dx * dx + dz * dz > 2.56) continue;
      const horiz = Math.hypot(dx, dz);
      const vertical = gap(y, b[1], b[4]);
      if (horiz || vertical) {
        const touch = fade(horiz + vertical, 1.5) * 0.47;
        const up = 0.28 + 0.72 * fade(y, 1.5);
        shade = Math.max(shade, touch * (vertical > 0 ? 0.75 : up));
      }
    }
    for (const b of roofs) {
      if (y >= b[1]) continue;
      const dx = gap(x, b[0], b[3]), dz = gap(z, b[2], b[5]);
      if (dx * dx + dz * dz > 3.24) continue;
      shade = Math.max(shade, fade(Math.hypot(dx, dz), 1.8) * (0.64 - 0.24 * clamp((b[1] - y) / 3)));
    }
    return shade;
  };
}
