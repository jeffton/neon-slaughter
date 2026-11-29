const iron = 0x333c40;
const bronze = 0x716049;
const pale = 0xcabfa0;

function signalBridge({ box, bar, piece }, { accent, secondary }) {
  const z = -13.55;
  box(iron, 0, 8.73, z, 37, .36, .68);
  box(bronze, 0, 9.56, z, 37, .24, .55);
  box(iron, 0, 6.55, -15.74, 12.2, 4.4, .43);
  box(0x665154, 0, 6.44, -15.50, 11.5, 3.84, .19);
  box(iron, 0, 6.43, -15.37, 8.27, 2.66, .10);
  bar(accent, 0, 7.71, -15.30, 8.26, .095, .060);
  bar(0xffdfaa, 0, 7.73, -15.263, 8.02, .032, .018);
  for (const side of [-1, 1]) {
    box(bronze, side * 4.36, 6.03, -15.31, .58, 3.16, .17, 0, 0, side * .48);
    bar(accent, side * 4.22, 6.02, -15.208, .075, 3.04, .04, 0, 0, side * .48);
    box(0x443745, side * 2.55, 6.15, -15.30, .50, 2.12, .08, 0, 0, side * .52);
  }
  for (let x = -17; x <= 17; x += 2) {
    box(bronze, x, 9.12, z, .095, 1.75, .31, 0, 0, x % 4 === 1 || x % 4 === -3 ? .97 : -.97);
  }
  for (const side of [-1, 1]) {
    const x = 8 * side;
    const lamp = side < 0 ? accent : secondary;
    box(iron, x, 7.88, z, 3.47, 1.6, .89);
    box(bronze, x, 7.87, z + .43, 3.21, 1.29, .14);
    for (const v of [-1, 0, 1]) {
      const lx = x + v * .95;
      piece('tube', iron, lx, 7.9, z + .61, .67, .30, .67, Math.PI / 2);
      piece('tube', v === side ? lamp : 0x6e6856, lx, 7.9, z + .77, .43, .035, .43, Math.PI / 2, 0, 0, v === side);
    }
    bar(lamp, x, 8.51, z + .58, 2.96, .038, .041);
    box(iron, side * 19.82, 7.82, z, .31, 4.0, 1.41);
  }
}

function rails({ box, bar }, { accent, secondary }) {
  for (const side of [-1, 1]) {
    const x = side * 8;
    const signal = side < 0 ? accent : secondary;
    for (const edge of [-1, 1]) {
      box(bronze, x + edge * 1.71, 2.008, 0, .16, .016, 13.8);
      box(iron, x + edge * 2.015, 1.62, 0, .027, .53, 13.8);
      for (const z of [-5.6, 5.6]) bar(signal, x + edge * 2.033, 1.67, z, .016, .059, 1.72);
      for (let z = -6; z < 7; z += 1.25) box(iron, x + edge * 2.016, .65, z, .037, .21, .66);
    }
    for (const z of [-7, 7]) {
      for (const i of [-1, 1]) box(pale, x + i * 1.78, 2.011, z - Math.sign(z) * .30, .25, .022, .35);
    }
  }
}

function serviceWindows({ box, bar }, { accent, secondary }) {
  for (const s of [-1, 1]) {
    const signal = s < 0 ? accent : secondary;
    for (const z of [-9, 0, 9]) {
      box(iron, s * 19.78, 5.4, z, .33, 2.16, 6.4);
      box(0x4f7374, s * 19.60, 5.4, z, .08, 1.60, 5.84);
      for (let d = -2.4; d <= 2.5; d += .8) {
        box(iron, s * 19.52, 5.4, z + d, .093, 1.71, .11);
        box(0x2c4a52, s * 19.55, 5.08, z + d + .28, .07, .21, .50);
      }
      bar(signal, s * 19.51, 6.03, z, .14, .055, 5.63);
      box(bronze, s * 19.55, 6.61, z, .37, .44, 6.62);
    }
    for (const x of [-14, 0, 14]) {
      box(iron, x, 4.48, s * 15.84, 5.6, 2.7, .24);
      for (let k = 0; k < 10; k++) box(bronze, x, 3.40 + k * .235, s * 15.69, 5.23, .095, .13);
    }
  }
}

function clerestory({ box, bar }, { accent, secondary }) {
  for (const side of [-1, 1]) {
    const signal = side < 0 ? accent : secondary;
    for (const z of [-10, 0, 10]) {
      box(iron, side * 12.8, 9.5, z, 13.8, .14, 2.95, 0, 0, side * -.15);
      box(bronze, side * 12.8, 9.37, z + .86, 13.8, .24, .17, 0, 0, side * -.15);
      bar(signal, side * 12.8, 9.20, z + .87, 8.8, .033, .08, 0, 0, side * -.15);
      box(iron, side * 6.0, 10.38, z, .48, .44, 2.95);
    }
    box(iron, side * 6.0, 10.39, 0, .32, .33, 30);
  }
}

export function switchyardWorks(kit, palette) {
  clerestory(kit, palette);
  signalBridge(kit, palette);
  rails(kit, palette);
  serviceWindows(kit, palette);
  return { x: -3.0, y: 3.55, z: 13.85, yaw: -0.15, pitch: 0.09 };
}
