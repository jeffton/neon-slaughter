import * as T from 'three';
import { boxes, pads } from '../shared/arena.js';
import { keyDirection } from './arena-art/key-light.js';
import { registerFixture } from './arena-art/fixtures.js';
export { createAvatar, createPickup, createViewGun, updateAvatar, updateViewGun } from './rigs.js';

const amber = 0xffaa49,
  icy = 0x70f4f4,
  ink = 0xf54753,
  plasma = 0x34eafa,
  orchid = 0xca71ff,
  frost = 0xc0ffff;
const seal = 0x273149, cast = 0x34405d;
const cube = new T.BoxGeometry(),
  pipe = new T.CylinderGeometry(0.5, 0.5, 1, 20),
  ring = new T.TorusGeometry(1, 0.08, 8, 56),
  filament = new T.TorusGeometry(1, 0.018, 6, 56),
  panel = new T.PlaneGeometry();
export const dispatchGeometry = new Set([cube, pipe, ring, filament, panel]);

function batches(scene) {
  const groups = new Map(),
    paints = new Map(),
    temp = new T.Object3D();
  function paint(color, lit) {
    const key = `${color}/${lit}`;
    if (!paints.has(key))
      paints.set(key, lit ? new T.MeshBasicMaterial({ color }) : new T.MeshStandardMaterial({ color, roughness: 0.76, metalness: 0.12 }));
    return paints.get(key);
  }
  function add(geo, color, x, y, z, w, h, d, rx = 0, ry = 0, rz = 0, lit = false, fixture) {
    const material = paint(color, lit),
      key = geo.uuid + material.uuid;
    if (!groups.has(key)) groups.set(key, { geo, material, matrices: [] });
    temp.position.set(x, y, z);
    temp.scale.set(w, h, d);
    temp.rotation.set(rx, ry, rz);
    temp.updateMatrix();
    groups.get(key).matrices.push(temp.matrix.clone());
    if (fixture) registerFixture(scene, geo, color, temp.matrix, fixture);
  }
  function flush() {
    for (const { geo, material, matrices } of groups.values()) {
      const mesh = new T.InstancedMesh(geo, material, matrices.length);
      matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
      mesh.computeBoundingSphere();
      scene.add(mesh);
    }
  }
  return { add, flush };
}
function beamAir(scene, scanlines) {
  const surface = new T.ShaderMaterial({
    uniforms: { cyan: { value: new T.Color(plasma) }, violet: { value: new T.Color(orchid) } },
    vertexShader: `
      varying vec3 beamNormal, beamEye;
      varying vec2 beamUV;
      varying float hue;
      void main() {
        vec4 positionVS = modelViewMatrix * instanceMatrix * vec4(position, 1.);
        beamEye = -positionVS.xyz;
        beamNormal = mat3(modelViewMatrix * instanceMatrix) * normal;
        beamUV = uv;
        hue = float(gl_InstanceID % 2);
        gl_Position = projectionMatrix * positionVS;
      }`,
    fragmentShader: `
      uniform vec3 cyan, violet;
      varying vec3 beamNormal, beamEye;
      varying vec2 beamUV;
      varying float hue;
      void main() {
        float rim = max(dot(normalize(beamNormal), normalize(beamEye)), 0.);
        float energy = rim * rim;
        float envelope = smoothstep(0., .08, beamUV.y) * (1. - smoothstep(.92, 1., beamUV.y));
        gl_FragColor = vec4(mix(cyan, violet, hue), .22 * energy * envelope);
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, blending: T.AdditiveBlending,
  });
  const air = new T.InstancedMesh(new T.CylinderGeometry(0.5, 0.5, 1, 12, 1, true), surface, scanlines.length);
  const temp = new T.Object3D();
  temp.rotation.z = Math.PI / 2;
  scanlines.forEach(({ y, z }, i) => {
    temp.position.set(0, y, z);
    temp.scale.set(0.36, 37.8, 0.36);
    temp.updateMatrix();
    air.setMatrixAt(i, temp.matrix);
  });
  air.computeBoundingSphere();
  scene.add(air);
}

function lightGuides(scene, guides) {
  const material = new T.ShaderMaterial({
    vertexShader: `
      varying vec2 guideUV;
      varying float hue;
      void main() {
        guideUV = uv;
        hue = instanceMatrix[3].x < 0. ? 1. : 0.;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      varying vec2 guideUV;
      varying float hue;
      void main() {
        float feather = max(1. - abs(guideUV.y * 2. - 1.), 0.);
        float width = fwidth(guideUV.y);
        float ends = smoothstep(0., .02, guideUV.x) * (1. - smoothstep(.98, 1., guideUV.x));
        float alpha = ends * feather * feather * feather * (1. - smoothstep(.04, .33, width));
        vec3 color = mix(vec3(.022, .65, 1.), vec3(.48, .095, 1.), hue);
        gl_FragColor = vec4(color, alpha * .25);
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, blending: T.AdditiveBlending,
  });
  const mesh = new T.InstancedMesh(panel, material, guides.length);
  const temp = new T.Object3D();
  guides.forEach(([x, y, z, w, h, rx, ry, rz], i) => {
    temp.position.set(x, y, z);
    temp.scale.set(w, h, 1);
    temp.rotation.set(rx, ry, rz, 'YXZ');
    temp.updateMatrix();
    mesh.setMatrixAt(i, temp.matrix);
  });
  mesh.computeBoundingSphere();
  scene.add(mesh);
}

function factoryPrint(scene, z, reverse) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const c = canvas.getContext('2d');
  const ink = '#11172d', paper = '#20213c', shade = '#362d5c';
  const machine = reverse ? '#2d6a83' : '#5b427e';
  const bright = reverse ? '#76e7fb' : '#ad92ed';
  function shape(color, points, stroke = 0) {
    c.beginPath();
    points.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y));
    c.closePath();
    c.fillStyle = color;
    c.fill();
    if (stroke) {
      c.strokeStyle = ink;
      c.lineWidth = stroke;
      c.lineJoin = 'miter';
      c.stroke();
    }
  }
  function disk(x, y, radius, fill) {
    c.beginPath();
    c.arc(x, y, radius, 0, 2 * Math.PI);
    c.fillStyle = fill;
    c.fill();
  }
  c.fillStyle = ink;
  c.fillRect(0, 0, 1024, 512);
  c.save();
  c.beginPath();
  c.rect(18, 18, 988, 476);
  c.clip();
  if (reverse) {
    c.translate(1024, 0);
    c.scale(-1, 1);
  }
  c.fillStyle = paper;
  c.fillRect(0, 0, 1024, 512);
  disk(574, 254, 203, '#343d62');
  shape(shade, [[18, 377], [194, 305], [194, 277], [365, 277], [365, 344], [483, 344], [483, 398],
    [628, 398], [628, 364], [740, 364], [740, 277], [882, 277], [882, 347], [1007, 347], [1007, 500], [18, 500]]);
  shape(ink, [[18, 465], [220, 412], [415, 412], [584, 466], [752, 403], [1008, 403], [1008, 500], [18, 500]]);
  shape(machine, [[0, 77], [488, 77], [545, 133], [901, 133], [901, 194], [490, 194], [437, 145], [0, 145]], 12);
  shape(bright, [[18, 89], [479, 89], [536, 145], [899, 145], [899, 160], [522, 160], [467, 105], [18, 105]]);
  shape(ink, [[558, 198], [572, 198], [572, 311], [558, 311]]);
  shape(ink, [[674, 198], [688, 198], [688, 311], [674, 311]]);
  shape(bright, [[537, 298], [710, 298], [755, 332], [733, 370], [515, 370], [495, 332]], 12);
  shape(machine, [[493, 370], [754, 370], [743, 402], [729, 402], [729, 449], [700, 449],
    [677, 414], [573, 414], [550, 449], [516, 449], [516, 402], [504, 402]], 12);
  shape(ink, [[123, 244], [220, 244], [220, 486], [82, 486], [82, 285]]);
  shape(machine, [[109, 296], [200, 296], [200, 486], [109, 486]]);
  shape(bright, [[111, 308], [171, 308], [171, 342], [111, 342]]);
  c.restore();
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  const plate = new T.Mesh(new T.PlaneGeometry(8.25, 4.125), new T.MeshBasicMaterial({ map }));
  plate.position.set(0, 6.12, z);
  plate.rotation.y = z > 0 ? Math.PI : 0;
  scene.add(plate);
}

export function buildArena(scene, { textureMaps = true } = {}) {
  scene.background = new T.Color(0x211c35);
  scene.fog = new T.FogExp2(0x292139, 0.015);
  scene.add(new T.HemisphereLight(0xe3e9ff, 0x8b79b7, 1.62));
  const key = new T.DirectionalLight(0xffe6da, 1.70);
  key.position.copy(keyDirection.dispatch).multiplyScalar(30);
  scene.add(key);
  const rim = new T.DirectionalLight(0x82d9ff, .67);
  rim.position.set(14, 10, 6);
  scene.add(rim);
  const { add, flush } = batches(scene);
  const guides = [];
  const bar = (color, ...args) => add(cube, color, ...args);
  const glow = (color, x, y, z, w, h, d, fixture) => add(cube, color, x, y, z, w, h, d, 0, 0, 0, true, fixture);
  const steel = cast,
    beam = seal,
    copper = 0x524475,
    creamMetal = 0x687e9c;
  const palette = {
    floor: beam,
    wall: 0x242743,
    deck: 0x4d6480,
    bridge: 0x536b86,
    stair: 0x546d86,
    cargo: 0x895a70,
    case: 0x4d6b69,
    pier: steel,
    office: 0x3d5269,
    corridor: 0x364158,
    roof: 0x455071,
  };
  for (const b of boxes) {
    const { x, y, z, w, h, d, mat } = b;
    bar(palette[mat], x, y, z, w, h, d);
    if (mat === 'stair') bar(0x8394ad, x, h + 0.003, z + Math.sign(z) * 0.2, w, 0.012, 0.09);
    if (mat === 'cargo' || mat === 'case') {
      for (const s of [-1, 1]) {
        bar(beam, x + s * w * 0.36, y, z, 0.12, h + 0.035, d + 0.045);
        bar(0xb4a8a1, x, y + h * 0.24, z + s * (d / 2 + 0.012), w * 0.38, 0.09, 0.03);
      }
    }
    if (mat === 'bridge' || mat === 'deck') {
      const violet = mat === 'deck' && x < 0;
      const color = violet ? orchid : plasma;
      const hot = violet ? 0xf2ddff : frost;
      for (const s of [-1, 1]) {
        const face = z + (s * d) / 2;
        glow(color, x, y, face, w - 0.25, 0.052, 0.022);
        glow(hot, x, y, face + s * 0.013, w - 0.30, 0.019, 0.007,
          { face: [0, 0, s], reach: 3.8, power: .20, tint: color });
        guides.push([x, y, face + s * 0.022, w - 0.08, 0.47, 0, s < 0 ? Math.PI : 0, 0]);
      }
      const len = mat === 'deck' ? d : w;
      for (let j = -len / 2 + 0.1; j < len / 2; j += 0.72) {
        bar(
          beam,
          x + (mat === 'deck' ? 0 : j),
          y + h / 2 + 0.004,
          z + (mat === 'deck' ? j : 0),
          mat === 'deck' ? w : 0.028,
          0.01,
          mat === 'deck' ? 0.028 : d,
        );
      }
    }
  }
  for (const s of [-1, 1]) {
    const color = s === -1 ? orchid : plasma;
    for (const e of [-1, 1]) {
      glow(color, s * 17.85, 2.865, e * 6.2, 0.18, 0.024, 6.9);
      glow(s > 0 ? frost : 0xf2ddff, s * 17.85, 2.846, e * 6.2, 0.049, 0.014, 6.84,
        { face: [0, -1, 0], reach: 5.3, power: .78, tint: color, wrap: true });
      guides.push([s * 17.85, 2.830, e * 6.2, 7.12, 0.68, Math.PI / 2, 0, Math.PI / 2]);
      for (const v of [-1, 0, 1]) {
        bar(beam, s * 16.0, 1.43, e * 6.2 + v * 2.35, 0.08, 2.74, 0.13);
        bar(0x526580, s * 15.53, 0.96, e * 6.2 + v * 2.35, 0.04, 0.12, 2.05);
      }
    }
    glow(color, s * 7, 2.856, s * 10.5, 2.5, 0.035, 0.12, { face: [0, -1, 0], reach: 4.7, power: .40 });
    glow(color, s * 7, 1.235, s * 7.62, 3.3, 0.045, 0.08, { face: [0, 0, -s], reach: 3.1, power: .24 });
    if (textureMaps) factoryPrint(scene, s * 15.79, s > 0);
    const wallPanel = s < 0 ? 0x3f334e : 0x2a3d4b;
    const wallRib = s < 0 ? 0x53416a : 0x385569;
    for (const z of [-12, -6, 6, 12]) {
      bar(wallPanel, s * 19.89, 3.8, z, 0.24, 7.6, 2.5);
      for (let j = 0; j < 9; j++) bar(wallRib, s * 19.74, 0.65 + j * 0.65, z, 0.12, 0.23, 2.32);
      glow(color, s * 19.65, 5.76, z, 0.04, 0.1, 2.36, { face: [-s, 0, 0], reach: 3, power: .18 });
      bar(copper, s * 19.78, 4.6, z + 2.4, 0.25, 9.2, 0.38);
      glow(color, s * 19.63, 4.6, z + 2.4, 0.055, 8.8, 0.085,
        { face: [-s, 0, 0], reach: 3.25, power: .30, wrap: true });
    }
    for (const x of [-17, -11, -6, 6, 11, 17]) {
      bar(beam, x, 3.7, s * 15.9, 3.8, 7.4, 0.2);
      for (let j = 0; j < 7; j++) bar(steel, x, 0.7 + j * 0.87, s * 15.73, 3.65, 0.74, 0.17);
      glow(color, x, 4.91, s * 15.6, 2.6, 0.07, 0.06, { face: [0, 0, -s], reach: 3.6, power: .22 });
    }
    for (const x of [-6.7, 6.7]) {
      bar(beam, x, 8.7, 0, 0.35, 0.7, 33);
      glow(x < 0 ? orchid : plasma, x, 8.32, s * 8, 0.21, 0.065, 14);
      glow(x < 0 ? 0xf2ddff : frost, x, 8.279, s * 8, 0.055, 0.024, 13.92,
        { face: [0, -1, 0], reach: 8.8, power: .61, tint: x < 0 ? orchid : plasma });
      guides.push([x, 8.254, s * 8, 14.2, 0.63, Math.PI / 2, 0, Math.PI / 2]);
    }
  }
  for (const z of [-14, -7, 0, 7, 14]) {
    bar(beam, 0, 9.6, z, 40, 0.35, 0.25);
    bar(steel, 0, 10.7, z, 40, 0.25, 0.24);
    for (let x = -19; x < 20; x += 2) bar(steel, x, 10.15, z, 0.14, 2.09, 0.17, 0, 0, Math.sign(((x + 20) % 4) - 2) * 1.04);
  }
  for (let z = -14; z <= 14; z += 7) {
    bar(0x3b4561, 0, 11.84, z, 40.9, 0.19, 4.45, -0.12);
    for (const side of [-1, 1]) {
      bar(0x3d5371, side * 11.2, 11.59, z - 2.37, 15.5, 0.12, 0.58, -0.12);
      glow(plasma, side * 11.2, 11.54, z - 2.49, 14.7, 0.04, 0.14,
        { face: [0, -1, 0], reach: 7.4, power: .42 });
    }
  }
  for (const s of [-1, 1]) {
    const x = 17.25,
      z = s * 6.8;
    bar(steel, x, 10.98, 0, 0.34, 0.43, 31);
    bar(beam, x, 9.6, z, 3.06, 0.29, 3.81);
    bar(0x35557a, x, 8.03, z, 2.86, 2.76, 3.57);
    for (const lx of [-1, 1]) {
      bar(creamMetal, x + lx * 1.4, 8.04, z, 0.17, 2.84, 3.65);
      for (const lz of [-1, 1]) add(pipe, steel, x + lx * 1.21, 10.34, z + lz * 1.57, 0.06, 1.37, 0.06);
    }
    for (let j = -2; j <= 2; j++) {
      bar(0x365476, x - 1.484, 8.12, z + j * 0.63, 0.075, 2.48, 0.49);
      glow(icy, x - 1.528, 7.26, z + j * 0.63, 0.015, 0.19, 0.38,
        { face: [-1, 0, 0], reach: 2.8, power: .16 });
    }
    const wx = -19.48;
    for (const dz of [-0.64, 0.64]) {
      add(pipe, copper, wx, 7.55, s * 8.65 + dz, 1.0, 3.11, 1.0);
      for (let j = 0; j < 6; j++)
        add(pipe, j % 3 === 0 ? orchid : steel, wx, 6.13 + j * 0.54, s * 8.65 + dz, 1.11, 0.115, 1.11, 0, 0, 0, j % 3 === 0);
    }
    for (const end of [-1, 1]) {
      const x = s * 13,
        z = end * 6;
      for (const ix of [-1, 1]) {
        bar(steel, x + ix * 1.65, 2.14, z, 0.14, 0.52, 1.65, Math.PI * 0.22, 0, 0);
        glow(s < 0 ? orchid : plasma, x + ix * 1.66, 2.41, z, 0.12, 0.035, 1.73,
          { face: [0, 1, 0], reach: 2.8, power: .16 });
      }
    }
    const cabinetZ = s * 12.6;
    for (let j = 0; j < 4; j++) {
      bar(beam, s * 9.52, 1.21, cabinetZ - s * j * 0.64, 0.18, 1.85, 0.55);
      for (let k = 0; k < 4; k++)
        glow(k % 3 === 0 ? icy : amber, s * 9.418, 1.71, cabinetZ - s * j * 0.64 + k * 0.087 - 0.15, 0.017, 0.055, 0.05);
      for (let k = 0; k < 6; k++) bar(steel, s * 9.416, 0.65 + k * 0.118, cabinetZ - s * j * 0.64, 0.015, 0.023, 0.39);
    }
  }
  // The suspended winding drum is the arena's orientation landmark, visible over both galleries.
  add(pipe, beam, 0, 8.75, 0, 4.3, 6.3, 4.3, 0, 0, Math.PI / 2);
  for (let i = -7; i <= 7; i++) {
    const x = i * 0.335;
    add(ring, i % 3 === 0 ? plasma : copper, x, 8.75, 0, 2.05, 2.05, 2.4, 0, Math.PI / 2, 0, i % 3 === 0);
    if (i % 3 === 0) add(filament, frost, x, 8.75, 0, 2.218, 2.218, 2.4, 0, Math.PI / 2, 0, true,
      { reach: 6.3, power: .95, tint: plasma });
  }
  for (const s of [-1, 1]) {
    add(pipe, steel, s * 2.82, 8.75, 0, 5.35, 0.38, 5.35, 0, 0, Math.PI / 2);
    add(ring, frost, s * 3.03, 8.75, 0, 1.8, 1.8, 1.8, 0, Math.PI / 2, 0, true,
      { reach: 4.5, power: .40 });
    bar(beam, s * 3.36, 10.8, 0, 0.65, 4.25, 0.55);
  }
  const scanlines = [];
  for (const side of [-1, 1]) {
    for (const [distance, y, color, core] of [[8.95, 7.33, plasma, frost], [9.70, 7.69, orchid, 0xf3d7ff]]) {
      const lineZ = side * distance;
      scanlines.push({ y, z: lineZ });
      for (const s of [-1, 1]) {
        bar(beam, s * 19.53, y, lineZ, 0.70, 0.79, 0.62);
        add(pipe, cast, s * 19.15, y, lineZ, 0.48, 0.44, 0.48, 0, 0, Math.PI / 2);
        add(pipe, color, s * 18.93, y, lineZ, 0.30, 0.08, 0.30, 0, 0, Math.PI / 2, true,
          { face: [0, s, 0], reach: 2.3, power: .12 });
      }
      glow(core, 0, y, lineZ, 37.82, 0.023, 0.023);
    }
  }
  if (textureMaps) {
    beamAir(scene, scanlines);
    lightGuides(scene, guides);
  }
  for (const p of pads) {
    const color = { orb: ink, lance: amber, fan: icy }[p.weapon];
    add(pipe, beam, p.x, p.y + 0.036, p.z, 1.45, 0.07, 1.45);
    add(ring, color, p.x, p.y + 0.08, p.z, 0.62, 0.62, 0.31, Math.PI / 2, 0, 0, true,
      { reach: 1.7, power: .15 });
  }
  flush();
}
