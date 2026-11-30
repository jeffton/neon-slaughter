import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { MeshoptSimplifier as mesh } from 'meshoptimizer/simplifier';
import { FIGHTERS } from '../../shared/fighters.js';

const folder = process.argv[2] ?? 'client/character-art';
const widths = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const componentReaders = { 5121: 'getUint8', 5123: 'getUint16', 5125: 'getUint32', 5126: 'getFloat32' };
const componentBytes = { 5121: 1, 5123: 2, 5125: 4, 5126: 4 };
const weightGroups = ['trunk', 'head', ...['l', 'r'].flatMap(side =>
  ['upperarm', 'lowerarm', 'hand', 'thigh', 'calf', 'foot'].map(name => `${name}_${side}`))];

function skinGroup(name) {
  if (name === 'Head' || name.startsWith('neck')) return 'head';
  if (/^(index|middle|pinky|ring|thumb)_/.test(name)) return `hand_${name.at(-1)}`;
  if (name.startsWith('ball')) return `foot_${name.at(-1)}`;
  return weightGroups.includes(name) ? name : 'trunk';
}

function readAccessor(doc, bytes, index) {
  const accessor = doc.accessors[index];
  const view = doc.bufferViews[accessor.bufferView];
  const { componentType, count } = accessor;
  const width = widths[accessor.type];
  const step = componentBytes[componentType];
  const offset = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  const stride = view.byteStride ?? step * width;
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const get = componentReaders[componentType];
  return Array.from({ length: count * width }, (_, i) =>
    data[get](offset + Math.floor(i / width) * stride + (i % width) * step, true));
}

function surfaceAttributes(doc, bytes, primitive, skin) {
  const read = key => readAccessor(doc, bytes, primitive.attributes[key]);
  const normals = read('NORMAL');
  const uv = read('TEXCOORD_0');
  const skinned = skin !== undefined;
  const jointOf = skinned ? read('JOINTS_0') : [];
  const weightsOf = skinned ? read('WEIGHTS_0') : [];
  const skinGroups = skinned ? doc.skins[skin].joints.map(i => weightGroups.indexOf(skinGroup(doc.nodes[i].name))) : [];
  const importance = [0.085, 0.085, 0.085, 0.11, 0.11, ...weightGroups.map(() => 0.16).slice(0, skinned ? weightGroups.length : 0)];
  const stride = importance.length;
  const data = new Float32Array(normals.length / 3 * stride);
  for (let v = 0; v < normals.length / 3; v++) {
    const i = v * stride;
    data.set(normals.slice(v * 3, v * 3 + 3), i);
    data.set(uv.slice(v * 2, v * 2 + 2), i + 3);
    if (!skinned) continue;
    for (let j = v * 4; j < v * 4 + 4; j++) data[i + 5 + skinGroups[jointOf[j]]] += weightsOf[j];
  }
  return { data, stride, importance };
}

function simplify(doc, bytes, primitive, { skin, scale }, ratio) {
  const positions = Float32Array.from(readAccessor(doc, bytes, primitive.attributes.POSITION),
    value => value * (scale?.[0] ?? 1));
  const indices = new Uint32Array(readAccessor(doc, bytes, primitive.indices));
  const attrs = surfaceAttributes(doc, bytes, primitive, skin);
  const target = Math.round(indices.length / 3 * ratio) * 3;
  const [reduced, error] = mesh.simplifyWithAttributes(indices, positions, 3, attrs.data, attrs.stride,
    attrs.importance, null, target, 0.027, ['ErrorAbsolute', 'ErrorClamped', 'RegularizeLight']);
  return { reduced, error, original: indices.length / 3 };
}

function appendIndices(doc, segments, reduced, byteOffset) {
  const view = doc.bufferViews.length;
  const bytes = Buffer.alloc(reduced.length * 2);
  reduced.forEach((vertex, i) => bytes.writeUInt16LE(vertex, i * 2));
  doc.bufferViews.push({ buffer: 0, target: 34963, byteOffset, byteLength: bytes.length });
  const index = doc.accessors.length;
  doc.accessors.push({ bufferView: view, componentType: 5123, count: reduced.length, type: 'SCALAR' });
  segments.push(bytes, Buffer.alloc((4 - bytes.length % 4) % 4));
  return index;
}

async function bake(name, ratioFor) {
  const path = resolve(folder, name + '.glb');
  const glb = await readFile(path);
  const jsonEnd = 20 + glb.readUInt32LE(12);
  const doc = JSON.parse(glb.subarray(20, jsonEnd));
  doc.extras ??= {};
  const base = doc.extras.riveterLodBase ??= {
    buffers: doc.bufferViews.length, accessors: doc.accessors.length, bytes: doc.buffers[0].byteLength,
  };
  doc.bufferViews.length = base.buffers;
  doc.accessors.length = base.accessors;
  const original = glb.subarray(jsonEnd + 8, jsonEnd + 8 + base.bytes);
  const segments = [original];
  let offset = original.length;
  for (const [i, part] of doc.meshes.entries()) {
    const [primitive] = part.primitives;
    const node = doc.nodes.find(node => node.mesh === i);
    const result = simplify(doc, original, primitive, node, ratioFor(i));
    part.extras = { ...part.extras, lodIndex: appendIndices(doc, segments, result.reduced, offset) };
    offset += segments.at(-2).length + segments.at(-1).length;
    console.log(`${name}:${part.name} ${result.original} → ${result.reduced.length / 3} triangles, error ${(result.error * 1e3).toFixed(1)} mm`);
  }
  const binary = Buffer.concat(segments);
  doc.buffers[0].byteLength = binary.length;
  const json = JSON.stringify(doc);
  const metadata = Buffer.from(json.padEnd(json.length + (4 - Buffer.byteLength(json) % 4) % 4));
  const header = Buffer.alloc(20);
  header.write('glTF');
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(header.length + metadata.length + 8 + binary.length, 8);
  header.writeUInt32LE(metadata.length, 12);
  header.write('JSON', 16);
  const binHeader = Buffer.alloc(8);
  binHeader.writeUInt32LE(binary.length);
  binHeader.write('BIN\0', 4);
  await writeFile(path, Buffer.concat([header, metadata, binHeader, binary]));
}

await mesh.ready;
for (const fighter of FIGHTERS) {
  await bake(fighter, i => i === 2 ? 0.125 : 0.10);
  await bake(`${fighter}-hair`, () => 0.16);
}
