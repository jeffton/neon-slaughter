const chassis = 0x383137;
const steel = 0x51484a;
const cream = 0xbfa88b;
const livery = 0xc46732;
const window = 0x374b5e;
const z = -22.5;

function track({ box }) {
  box(0x86614f, 0, -0.48, z, 94, 0.56, 5.4);
  for (let x = -46; x <= 47; x += 1.17)
    box(0x6d514a, x, -0.178, z, 0.29, 0.1, 2.68);
  for (const offset of [-0.88, 0.88])
    box(0x7f7470, 0, -0.105, z + offset, 94, 0.091, 0.099);
  box(0x75574c, -43, -0.05, z, 20, 0.56, 3.88);
}

function bogies({ box, piece }, centers) {
  for (const center of centers) {
    box(chassis, center, 0.89, z, 2.83, 0.59, 3.22);
    for (const dz of [-1, 1])
      for (const dx of [-0.86, 0.86]) {
        const x = center + dx;
        piece(
          'tube',
          steel,
          x,
          0.51,
          z + dz * 1.24,
          1.04,
          0.33,
          1.04,
          Math.PI / 2,
        );
        piece(
          'tube',
          chassis,
          x,
          0.51,
          z + dz * 1.43,
          0.4,
          0.08,
          0.4,
          Math.PI / 2,
        );
      }
  }
}

function engine(kit) {
  const { box, bar } = kit;
  const x = -8;
  bogies(kit, [x - 4.9, x + 4.3]);
  box(chassis, x, 1.17, z, 15.02, 0.72, 3.55);
  box(cream, x, 1.5, z, 15, 0.15, 3.6);
  box(livery, x - 2.0, 2.43, z, 9.6, 1.76, 2.86);
  box(steel, x - 2.0, 3.27, z, 9.36, 0.21, 2.92);
  box(livery, x + 3.57, 2.96, z, 2.84, 2.78, 3.38);
  box(steel, x + 3.57, 4.37, z, 3.05, 0.33, 3.58);
  box(livery, x + 5.85, 2.24, z, 2.38, 1.46, 2.61);
  box(cream, x + 6.92, 1.99, z, 1.12, 0.3, 3.07, 0, 0, 0.12);
  bar(0xffe6ac, x + 7.01, 2.43, z, 0.046, 0.24, 0.37);
  for (const side of [-1, 1]) {
    box(window, x + 3.59, 3.63, z + side * 1.699, 2.22, 0.81, 0.036);
    box(cream, x + 3.22, 3.63, z + side * 1.724, 0.084, 0.79, 0.04);
    box(cream, x - 1.35, 2.06, z + side * 1.446, 10.5, 0.23, 0.046);
    box(0x8f422d, x - 0.38, 2.25, z + side * 1.448, 7.59, 0.09, 0.043);
    box(chassis, x - 4.97, 2.71, z + side * 1.472, 2.79, 0.87, 0.07);
    for (let i = 0; i < 8; i++)
      box(
        steel,
        x - 6.14 + i * 0.334,
        2.72,
        z + side * 1.514,
        0.178,
        0.74,
        0.052,
      );
    for (const a of [x - 6.91, x + 1.34, x + 5.3, x + 6.78])
      box(cream, a, 1.92, z + side * 1.72, 0.086, 0.68, 0.075);
    for (const end of [x - 6.35, x + 5.95])
      box(cream, end, 2.25, z + side * 1.72, 1.6, 0.074, 0.07);
    bar(0xffbe62, x + 6.51, 1.19, z + side * 1.78, 0.27, 0.12, 0.042);
  }
  for (const dx of [x + 2.78, x + 4.89])
    box(window, dx, 3.68, z, 0.051, 0.71, 2.44);
  for (let i = 0; i < 3; i++)
    box(steel, x - 1.5 + i * 0.91, 3.49, z, 0.5, 0.35, 0.61);
}

function hoppers(kit) {
  const { box } = kit;
  for (const x of [-24.5, -38.5]) {
    bogies(kit, [x - 3.8, x + 3.8]);
    box(chassis, x, 1.16, z, 12.0, 0.64, 3.5);
    box(0x897464, x, 2.45, z, 11.8, 2.42, 3.35);
    box(0x4f3e43, x, 3.68, z, 11.92, 0.3, 3.49);
    for (const side of [-1, 1])
      for (let i = -5; i <= 5; i++) {
        box(0x64544e, x + i, 2.47, z + side * 1.704, 0.12, 2.25, 0.1);
      }
  }
}

export function buildRollingStock(kit) {
  track(kit);
  engine(kit);
  hoppers(kit);
}

export function railSignals({ box, bar, lamp, piece }, palette) {
  for (const side of [-1, 1]) {
    const z = side * 18.0;
    const x = side === 1 ? -11.8 : 12.8;
    const color = side === 1 ? palette.secondary : palette.accent;
    for (const dx of [-0.41, 0.41])
      box(chassis, x + dx, 3.49, z, 0.2, 7.3, 0.34);
    for (let j = 0; j < 7; j++)
      box(
        steel,
        x,
        1.0 + j * 0.73,
        z,
        0.09,
        0.97,
        0.15,
        0,
        0,
        j % 2 === 0 ? 0.82 : -0.82,
      );
    const wing = side === 1 ? 2.55 : -2.55;
    box(chassis, x + wing / 2, 6.45, z, Math.abs(wing) + 0.5, 0.24, 0.38);
    box(chassis, x + wing, 6.17, z, 1.28, 0.92, 0.53);
    for (const dx of [-0.37, 0, 0.37]) {
      piece(
        'tube',
        steel,
        x + wing + dx,
        6.22,
        z - side * 0.3,
        0.34,
        0.22,
        0.34,
        Math.PI / 2,
      );
      const lens = [x + wing + dx, 6.22, z - side * 0.42, 0.21, 0.045, 0.21, Math.PI / 2];
      if (dx === 0)
        lamp({ face: [0, -side, 0], reach: 8, power: 0.7 }, 'tube', color, ...lens);
      else piece('tube', 0x943f37, ...lens);
    }
    bar(color, x + wing, 5.78, z - side * 0.31, 0.72, 0.049, 0.068);
  }
}
