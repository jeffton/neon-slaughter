const frame = 0x363f4c;
const plate = 0x556170;
const iron = 0x252b36;
const steel = 0x909091;
const brass = 0xae8052;

export function tractionTruss({ box, bar, lamp, piece }, arena) {
  for (const s of [-1, 1]) {
    const z = s * 17.64;
    const hue = s < 0 ? arena.palette.accent : arena.palette.secondary;
    const frameY = s < 0 ? 7.85 : 8.85;
    for (const x of [-12.7, 12.7]) {
      box(iron, x, frameY * 0.5, z, 0.7, frameY, 0.78);
      box(frame, x, frameY * 0.5, z - s * 0.43, 0.39, frameY, 0.22);
      box(plate, x, 2.1, z - s * 0.42, 0.95, 0.57, 0.22);
      const shift = Math.sign(x) * -0.68;
      box(
        frame,
        x + shift,
        frameY - 1.1,
        z,
        0.36,
        2.5,
        0.53,
        0,
        0,
        Math.sign(x) * -0.49,
      );
    }
    for (const y of [frameY - 0.34, frameY + 0.75])
      box(frame, 0, y, z, 25.55, 0.31, 0.56);
    for (let x = -12; x < 12; x += 1.6)
      box(
        plate,
        x,
        frameY + 0.185,
        z,
        0.12,
        1.84,
        0.33,
        0,
        0,
        Math.cos(x * 1.95) > 0 ? 0.91 : -0.91,
      );
    for (const x of [-7.8, 0, 7.8]) {
      box(iron, x, frameY - 0.78, z, 2.48, 0.77, 0.7);
      box(plate, x, frameY - 0.61, z - s * 0.39, 2.36, 0.19, 0.09);
      bar(hue, x, frameY - 0.91, z - s * 0.375, 1.83, 0.16, 0.048);
      lamp(
        { face: [0, 0, -s], reach: 10, power: 0.85 },
        'box',
        s < 0 ? 0xffe1ae : 0xb0fff0,
        x,
        frameY - 0.88,
        z - s * 0.407,
        1.66,
        0.034,
        0.022,
      );
      for (const dx of [-0.8, 0.8])
        for (const h of [0.15, 0.28, 0.41]) {
          piece(
            'tube',
            0xc4ac9d,
            x + dx,
            frameY - 1.18 - h,
            z,
            0.34,
            0.06,
            0.34,
          );
        }
    }
  }
}

export function shelterHardware(kit, { x, y, z, w, h, d }) {
  const { box, lamp } = kit;
  for (const s of [-1, 1]) {
    const panelX = x + s * (w / 2 - 0.32);
    box(iron, panelX, y - h / 2 - 0.032, z, 0.47, 0.066, d - 0.12);
    box(frame, panelX, y - h / 2 - 0.07, z, 0.31, 0.045, d - 0.22);
    lamp(
      { face: [0, -1, 0], reach: 5.2, power: 0.34 },
      'box',
      x < 0 ? 0xffbe66 : 0x70f5e9,
      panelX,
      y - h / 2 - 0.098,
      z,
      0.061,
      0.014,
      d * 0.74,
    );
    box(plate, x, y - h * 0.12, z + s * (d / 2 + 0.014), w - 0.16, 0.16, 0.026);
  }
  for (const zs of [-0.29, 0, 0.29])
    box(plate, x, y - h / 2 - 0.026, z + zs * d, w - 0.35, 0.044, 0.11);
}

export function industrialPanel({ box, bar, piece }, { x, y, z, w, h, d }) {
  for (const alongX of [false, true])
    for (const side of [-1, 1]) {
      const length = alongX ? w : d;
      const face = (color, u, v, a, b, offset) =>
        box(
          color,
          x + (alongX ? u : side * (w / 2 + offset)),
          y + v,
          z + (alongX ? side * (d / 2 + offset) : u),
          alongX ? a : 0.025,
          b,
          alongX ? 0.025 : a,
        );
      face(plate, 0, -0.05 * h, length * 0.78, h * 0.64, 0.019);
      face(iron, 0, -0.05 * h, length * 0.69, h * 0.53, 0.033);
      face(frame, 0, -0.05 * h, length * 0.6, h * 0.433, 0.043);
      const vents = length > 1.23 ? 5 : 2;
      for (let i = 0; i < vents; i++) {
        const u = length * ((i / (vents - 1) - 0.5) * 0.44);
        face(iron, u, -0.052 * h, length * 0.055, h * 0.313, 0.061);
        face(
          steel,
          u - length * 0.023,
          -0.05 * h,
          length * 0.015,
          h * 0.27,
          0.074,
        );
      }
      for (const v of [-0.26, 0.19])
        for (const u of [-0.334, 0.334]) {
          const depth = (alongX ? d : w) * 0.5 + 0.048;
          piece(
            'tube',
            steel,
            x + (alongX ? length * u : side * depth),
            y + v * h,
            z + (alongX ? side * depth : length * u),
            0.063,
            0.027,
            0.063,
            alongX ? Math.PI / 2 : 0,
            0,
            alongX ? 0 : Math.PI / 2,
          );
        }
      if (length > 1.4)
        bar(
          x < 0 ? 0xedaf66 : 0x77c7c6,
          x + (alongX ? length * 0.19 : side * (w / 2 + 0.024)),
          y + 0.329 * h,
          z + (alongX ? side * (d / 2 + 0.024) : length * 0.19),
          alongX ? length * 0.235 : 0.024,
          0.042,
          alongX ? 0.024 : length * 0.235,
        );
    }
}

export function switchActuator({ box, piece }, { x, y, z, w, h, d }) {
  const lid = y + h / 2;
  box(iron, x, lid + 0.012, z, w * 0.87, 0.023, d * 0.88);
  box(plate, x, lid + 0.027, z, w * 0.69, 0.019, d * 0.72);
  for (const dx of [-0.27, -0.15, 0.15, 0.27]) {
    box(frame, x + dx * w, lid + 0.046, z, 0.108, 0.031, d * 0.6);
  }
  box(brass, x, lid + 0.041, z, 0.32, 0.019, d * 0.39);

  for (const s of [-1, 1]) {
    const end = z + s * (d / 2 + 0.015);
    box(frame, x, y, end, w * 0.68, h * 0.61, 0.027);
    box(iron, x, y + 0.045, end + s * 0.019, w * 0.54, h * 0.36, 0.019);
    for (const t of [-1, 1])
      box(
        plate,
        x + t * w * 0.075,
        y + 0.045,
        end + s * 0.039,
        0.061,
        0.2,
        0.025,
      );
    box(steel, x, y + 0.104, end + s * 0.045, w * 0.17, 0.052, 0.03);
    for (const t of [-1, 1])
      piece(
        'tube',
        brass,
        x + t * w * 0.267,
        y + 0.22 * h,
        end + s * 0.035,
        0.075,
        0.021,
        0.075,
        Math.PI / 2,
      );

    const face = x + s * (w / 2 + 0.014);
    box(frame, face, y - 0.04 * h, z, 0.024, h * 0.71, d * 0.81);
    for (const f of [-0.26, 0.24])
      box(
        plate,
        face + s * 0.024,
        y - 0.048 * h,
        z + f * d,
        0.032,
        h * 0.63,
        0.105,
      );
    box(plate, face + s * 0.017, y - h * 0.03, z, 0.026, h * 0.45, d * 0.34);
    box(iron, face + s * 0.033, y - h * 0.03, z, 0.016, h * 0.34, d * 0.27);
    box(brass, face + s * 0.05, y + 0.076 * h, z, 0.028, 0.062, d * 0.13);
  }
}

export function cableSide({ box, piece }, x, side, w, d) {
  const face = x + side * (w / 2 + 0.027);
  for (const y of [0.51, 0.64, 0.93])
    box(y === 0.51 ? brass : steel, face, y, 0, 0.065, 0.045, d - 0.28);
  for (let z = -6.1; z < 6.2; z += 1.13) {
    box(frame, face + side * 0.035, 0.635, z, 0.086, 0.344, 0.14);
    piece(
      'tube',
      iron,
      face + side * 0.085,
      0.635,
      z,
      0.094,
      0.032,
      0.094,
      0,
      0,
      Math.PI / 2,
    );
  }
}
