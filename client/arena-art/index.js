import { sceneKit } from './surfaces.js';
import { prismWorks } from './prism.js';
import { switchyardWorks } from './switchyard.js';
import { finishPrism } from './prism-light.js';

const padColors = { orb: 0xf54753, lance: 0xffaa49, fan: 0x70f4f4 };

function pickups(kit, pads) {
  for (const { x, y, z, weapon } of pads) {
    kit.piece('tube', 0x344055, x, y + .021, z, 1.43, .04, 1.43);
    kit.piece('socket', padColors[weapon], x, y + .054, z, 1, 1, .37, Math.PI / 2, 0, 0, true);
  }
}

export function buildNewArena(root, arena, key) {
  const prism = arena.id === 'prism';
  const kit = sceneKit(root);
  const camera = prism ? prismWorks(kit, arena, root) : switchyardWorks(arena, root, key);
  pickups(kit, arena.pads);
  kit.flush();
  if (prism) finishPrism(root, arena, key);
  return camera;
}
