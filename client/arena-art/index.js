import { sceneKit } from './surfaces.js';
import { prismWorks } from './prism.js';
import { switchyardWorks } from './switchyard.js';
import { finishPrism } from './prism-light.js';

const padColors = { orb: 0xf54753, lance: 0xffaa49, fan: 0x70f4f4 };

function pickups(kit, pads) {
  for (const { x, y, z, weapon } of pads) {
    kit.piece('tube', 0x344055, x, y + .021, z, 1.43, .04, 1.43);
    kit.lamp({ reach: 1.65, power: .14 }, 'socket', padColors[weapon], x, y + .054, z, 1, 1, .37, Math.PI / 2, 0, 0);
  }
}

export function buildNewArena(root, arena) {
  const kit = sceneKit(root);
  const view = arena.id === 'prism'
    ? { camera: prismWorks(kit, arena, root), finish: (key, volume) => finishPrism(root, key, volume) }
    : switchyardWorks(arena, root);
  pickups(kit, arena.pads);
  kit.flush();
  return view;
}
