const violetBase = 0x514169;
const graphite = 0x2d2942;
const darkViolet = 0x392d52;
const crystal = 0xbaa0f2;

function refractor({ box, piece }, { accent, secondary }) {
  const y = 7.55;
  const core = [0, y, 0];
  piece('shard', violetBase, ...core, 4.2, 4.5, 4.2, .16, .29, .18);
  piece('shard', crystal, -.76, y + .21, .42, 1.83, 3.72, 1.74, -.08, .30, .29);
  piece('shard', accent, .76, y + .44, -.48, 1.79, 3.37, 1.67, .27, 0, -.27, true);
  for (let i = 0; i < 4; i++) {
    const angle = Math.PI * i / 2;
    const color = i % 2 ? 0xe49eff : accent;
    piece('arc', graphite, 0, y + .21, 0, 4.42, 4.42, 5.6, 1.36, angle, .06);
    piece('arc', color, 0, y - .06, 0, 4.60, 4.60, 2.6, 1.36, angle, .06, true);
    if (i % 2) piece('shard', secondary, Math.sin(angle) * 3.3, y - .21, .5, .18, .40, .18, 0, .3, .19, true);
  }
  piece('tube', graphite, 0, 10.16, 0, .33, 1.8, .33);
  for (const s of [-1, 1]) {
    box(graphite, s * 9.9, 10.82, 0, 19.8, .25, .44);
    box(darkViolet, s * 8.2, 10.82, s * 3.7, 18.3, .24, .30, 0, -.42);
  }
}

function facade({ box, bar, piece }, { accent, secondary }) {
  for (const xSide of [-1, 1]) {
    for (const zSide of [-1, 1]) {
      const color = xSide === zSide ? secondary : accent;
      const x = xSide * 10, z = zSide * 8;
      for (const s of [-1, 1]) {
        box(darkViolet, x, 2.66, z + s * 1.509, 2.90, .39, .024);
        bar(color, x, 2.69, z + s * 1.526, .97, .045, .017);
      }
      box(violetBase, x, 3.188, z, 2.91, .027, 2.91);
      piece('shard', color, xSide * 19.81, 6.3, zSide * 9.2, .36, 3.86, 4.33, 0, 0, 0, true);
      piece('shard', 0x51516a, xSide * 19.72, 6.29, zSide * 9.2, .40, 3.60, 4.07);
      box(graphite, xSide * 19.84, 3.64, zSide * 9.2, .28, 1.12, 6.84);
      for (const j of [-1, 0, 1]) {
        box(violetBase, xSide * 19.83, 4.09, zSide * 9.2 + j * 2.1, .30, 2.86, .31, j * .24);
        bar(color, xSide * 19.65, 3.53, zSide * 9.2 + j * 2.1, .036, .058, .95);
      }
    }
    for (const end of [-1, 1]) {
      const z = end * 15.84;
      const x = xSide * 9;
      box(graphite, x, 6.11, z, 12.3, 3.02, .33);
      for (let i = -2; i <= 2; i++) {
        const angle = xSide * end * .40;
        box(violetBase, x + i * 2.18, 6.04, z - end * .23, .33, 2.31, .17, 0, 0, angle);
        if (i % 2 === 0) bar(xSide === end ? accent : secondary, x + i * 2.18, 6.02, z - end * .33, .037, 1.85, .024, 0, 0, angle);
      }
    }
  }
}

function platform({ box, bar }, { accent, secondary }) {
  for (const side of [-1, 1]) {
    for (const cut of [-1, 1]) {
      box(darkViolet, side * 5.014, 1.48, cut * 3.44, .026, .41, 2.87);
      box(darkViolet, cut * 3.44, 1.48, side * 5.014, 2.87, .41, .026);
      bar(accent, side * 5.028, 1.53, cut * 3.94, .02, .054, .91);
      bar(secondary, cut * 3.94, 1.53, side * 5.028, .91, .054, .02);
    }
  }
  for (const x of [-4.42, 4.42]) for (const z of [-4.42, 4.42]) {
    box(graphite, x, 2.006, z, .83, .014, .83, 0, Math.PI / 4);
    box(0xa08acb, x, 2.015, z, .44, .012, .44, 0, Math.PI / 4);
  }
}

export function prismWorks(kit, palette) {
  refractor(kit, palette);
  facade(kit, palette);
  platform(kit, palette);
  return { x: -4.8, y: 4.8, z: 12.5, yaw: -.36, pitch: .03 };
}
