import * as T from 'three';
import { sceneKit } from './surfaces.js';
import { prismWorks } from './prism.js';
import { switchyardWorks } from './switchyard.js';

const padColors = { orb: 0xf54753, lance: 0xffaa49, fan: 0x70f4f4 };
const arenaLights = {
  switchyard: { sky: 0x192831, fog: 0x302829, fill: 0xffe6c2, bounce: 0x455b55, edge: 0x6dffe5 },
  prism: { sky: 0x1b1830, fog: 0x292439, fill: 0xe5e5ff, bounce: 0x70648b, edge: 0xd9ff9b },
};

function environment(root, id) {
  const { sky, fog, fill, bounce, edge } = arenaLights[id];
  root.background = new T.Color(sky);
  root.fog = new T.FogExp2(fog, .009);
  root.add(new T.HemisphereLight(fill, bounce, 1.5));
  const key = new T.DirectionalLight(fill, 1.45);
  const rim = new T.DirectionalLight(edge, .9);
  key.position.set(-10, 17, 7);
  rim.position.set(12, 11, -9);
  root.add(key, rim);
}

function paintBoxes(kit, arena, prism) {
  const { palette } = arena;
  const colors = {
    floor: palette.floor,
    wall: palette.wall,
    deck: palette.deck,
    stair: prism ? 0x786790 : 0x90724f,
    cargo: palette.cargo,
    case: prism ? 0x514379 : 0x265660,
    pier: palette.cargo,
    roof: prism ? 0x4c3e64 : 0x536263,
  };
  for (const { mat, x, y, z, w, h, d } of arena.boxes) {
    kit.box(colors[mat], x, y, z, w, h, d);
    if (mat === 'stair') {
      const alongX = w < d;
      const front = Math.sign(alongX ? x : z);
      kit.box(prism ? 0xb9a6cb : 0xe1bd79,
        x + (alongX ? front * .199 : 0), y + h / 2 + .005, z + (!alongX ? front * .199 : 0),
        alongX ? .058 : w - .26, .01, alongX ? d - .26 : .058);
    }
    if (mat === 'cargo' || mat === 'case') {
      for (const side of [-1, 1]) {
        kit.box(prism ? 0x9383af : 0x89a79d, x, y + h * .31, z + side * (d / 2 + .011), w * .67, .054, .018);
        for (const t of [-1, 1]) kit.box(0x292e42, x + t * w * .39, y, z + side * (d / 2 + .013), .085, h * .89, .022);
      }
    }
  }
}

function pickups(kit, pads) {
  for (const { x, y, z, weapon } of pads) {
    kit.piece('tube', 0x344055, x, y + .021, z, 1.43, .04, 1.43);
    kit.piece('socket', padColors[weapon], x, y + .054, z, 1, 1, .37, Math.PI / 2, 0, 0, true);
  }
}

export function buildNewArena(root, arena) {
  const prism = arena.id === 'prism';
  const kit = sceneKit(root, arena.palette, prism);
  environment(root, arena.id);
  paintBoxes(kit, arena, prism);
  pickups(kit, arena.pads);
  const camera = prism ? prismWorks(kit, arena.palette) : switchyardWorks(kit, arena.palette);
  kit.flush();
  return camera;
}
