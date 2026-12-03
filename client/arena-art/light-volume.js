import * as T from 'three';

export const lightRows = 3;
export const lightDepths = 2;
export const lightSides = lightRows * lightDepths;
export const lightHeader = 32;

export function lightSideOffsets([width, height, depth]) {
  const row = width * height;
  const half = row * lightRows * depth;
  return Array.from({ length: lightSides }, (_, side) => Math.floor(side / 2) * row + (side % 2) * half);
}

export function fixtureStorage(data, [width, height, depth], decode) {
  const row = width * 4, slice = row * height * lightRows;
  const step = decode ? 1 : -1;
  const planes = depth * lightDepths, rows = height * lightRows;
  for (let z = decode ? 0 : planes - 1; z >= 0 && z < planes; z += step) {
    const hasBack = z % depth !== 0;
    for (let y = 0; y < rows; y++) {
      const start = z * slice + y * row;
      for (let x = decode ? 0 : row - 1; x >= 0 && x < row; x += step) {
        const i = start + x;
        const left = x >= 4 ? data[i - 4] : 0;
        const back = hasBack ? data[i - slice] : 0;
        const corner = hasBack && x >= 4 ? data[i - slice - 4] : 0;
        const predictor = Math.max(Math.min(left, back), Math.min(Math.max(left, back), left + back - corner));
        data[i] += step * predictor;
      }
    }
  }
}

const sources = {
  dispatch: new URL('../lightfields/dispatch.bin', import.meta.url),
  switchyard: new URL('../lightfields/switchyard.bin', import.meta.url),
  prism: new URL('../lightfields/prism.bin', import.meta.url),
};

const lighting = `
  uniform highp sampler3D fixtureField;
  uniform vec3 fixtureMin, fixtureSpan, fixtureInset;

  vec4 fixtureSide(vec3 uv, float side) {
    uv.y = (uv.y + floor(side * .5)) / ${lightRows}.;
    uv.z = (uv.z + mod(side, 2.)) / ${lightDepths}.;
    vec4 field = texture(fixtureField, uv);
    vec3 sqrtLight = field.rgb * field.rgb;
    return vec4(sqrtLight * sqrtLight, field.a);
  }

  vec4 fixtureLight(vec3 world, vec3 normal) {
    vec3 uv = (world + normal * .04 - fixtureMin) / fixtureSpan;
    if (any(lessThan(uv, vec3(0.))) || any(greaterThan(uv, vec3(1.)))) return vec4(0.);
    uv = clamp(uv, fixtureInset, 1. - fixtureInset);
    vec3 facing = normal * normal;
    vec4 field = vec4(0.);
    if (facing.x > .0001) field += facing.x * fixtureSide(uv, normal.x > 0. ? 0. : 1.);
    if (facing.y > .0001) field += facing.y * fixtureSide(uv, normal.y > 0. ? 2. : 3.);
    if (facing.z > .0001) field += facing.z * fixtureSide(uv, normal.z > 0. ? 4. : 5.);
    return field;
  }
`;

export function applyLightVolume(shader, volume) {
  Object.assign(shader.uniforms, volume.uniforms);
  shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\n' + lighting);
}

export async function loadLightVolume(id) {
  const response = await fetch(sources[id]);
  if (!response.ok) throw new Error(`Arena fixtures ${id}: HTTP ${response.status}`);
  const decoder = response.body.pipeThrough(new DecompressionStream('gzip'));
  const buffer = await new Response(decoder).arrayBuffer();
  const header = new DataView(buffer);
  const size = [0, 2, 4].map(offset => header.getUint16(offset, true));
  const min = [8, 12, 16].map(offset => header.getFloat32(offset, true));
  const span = [20, 24, 28].map(offset => header.getFloat32(offset, true));
  const rgba = new Uint8Array(buffer, lightHeader);
  fixtureStorage(rgba, size, true);
  const texture = new T.Data3DTexture(rgba, size[0], size[1] * lightRows, size[2] * lightDepths);
  texture.magFilter = texture.minFilter = T.LinearFilter;
  texture.needsUpdate = true;
  return {
    uniforms: {
      fixtureField: { value: texture },
      fixtureMin: { value: new T.Vector3(...min) },
      fixtureSpan: { value: new T.Vector3(...span) },
      fixtureInset: { value: new T.Vector3(...size.map(value => .5 / value)) },
    },
    dispose: () => texture.dispose(),
  };
}
