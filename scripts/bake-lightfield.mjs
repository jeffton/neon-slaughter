import * as T from 'three';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { arenas } from '../shared/arena.js';
import { buildArena } from '../client/art.js';
import { buildNewArena } from '../client/arena-art/index.js';
import { arenaFixtures } from '../client/arena-art/fixtures.js';
import { fixtureStorage, lightHeader } from '../client/arena-art/light-volume.js';
import { createOcclusion } from './light-bake/occlusion.mjs';
import { bakeIrradiance } from './light-bake/irradiance.mjs';
import { dispatchAmbient } from './light-bake/dispatch-ambient.mjs';
import { packRoomContact } from './light-bake/room-contact.mjs';

function serialize({ size, min, span, data }) {
  const header = Buffer.alloc(lightHeader);
  fixtureStorage(data, size, false);
  size.forEach((value, i) => header.writeUInt16LE(value, i * 2));
  min.forEach((value, i) => header.writeFloatLE(value, 8 + i * 4));
  span.forEach((value, i) => header.writeFloatLE(value, 20 + i * 4));
  return gzipSync(Buffer.concat([header, data]), { level: 9 });
}

const directory = new URL('../client/lightfields/', import.meta.url);
const check = process.argv.includes('--check');
const selected = process.argv.slice(2).filter(arg => arg !== '--check');
if (!check) mkdirSync(directory, { recursive: true });

for (const arena of arenas.filter(arena => !selected.length || selected.includes(arena.id))) {
  const root = new T.Group();
  const dispatch = arena.id === 'dispatch';
  if (dispatch) buildArena(root, { textureMaps: false });
  else buildNewArena(root, arena);
  const fixtures = arenaFixtures(root);
  const field = bakeIrradiance(arena, fixtures, createOcclusion(root), dispatch ? dispatchAmbient(arena.boxes) : null);
  if (!dispatch) packRoomContact(arena, field);
  const bytes = serialize(field);
  const target = new URL(`${arena.id}.bin`, directory);
  if (check) {
    if (!bytes.equals(readFileSync(target))) throw new Error(`${arena.id} fixture bake is stale; run node scripts/bake-lightfield.mjs`);
  } else writeFileSync(target, bytes);
  console.log(`${arena.id}: ${fixtures.length} fixtures, ${field.size.join('×')}, ${bytes.length} compressed bytes`);
}
