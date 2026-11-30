import { sceneKit } from './surfaces.js';
import { prismWorks } from './prism.js';
import { switchyardWorks } from './switchyard.js';

const padColors = { orb: 0xf54753, lance: 0xffaa49, fan: 0x70f4f4 };

function pickups(kit, pads) {
  for (const { x, y, z, weapon } of pads) {
    kit.piece('tube', 0x344055, x, y + .021, z, 1.43, .04, 1.43);
    kit.piece('socket', padColors[weapon], x, y + .054, z, 1, 1, .37, Math.PI / 2, 0, 0, true);
  }
}

export function buildNewArena(root, arena) {
  const prism = arena.id === 'prism';
  const kit = sceneKit(root, arena.palette, prism);
  const camera = (prism ? prismWorks : switchyardWorks)(kit, arena, root);
  pickups(kit, arena.pads);
  kit.flush();
  return camera;
}
