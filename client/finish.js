import * as T from 'three';

const fragment = `
uniform highp sampler3D spoolField;
varying vec3 spoolPosition;
float spoolNoise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  vec4 s = dot(i, vec3(13.11, 61.47, 17.73)) + vec4(0.0, 13.11, 61.47, 74.58);
  vec4 a = fract(sin(s) * 14821.893);
  vec4 b = fract(sin(s + 17.73) * 14821.893);
  vec4 m = mix(a, b, f.z);
  return mix(mix(m.x, m.y, f.x), mix(m.z, m.w, f.x), f.y);
}
`;

function coat(material, field) {
  material.onBeforeCompile = shader => {
    shader.uniforms.spoolField = { value: field };
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 spoolPosition;')
      .replace('#include <project_vertex>', `
      #include <project_vertex>
      vec4 surfacePoint = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        surfacePoint = instanceMatrix * surfacePoint;
      #endif
      spoolPosition = (modelMatrix * surfacePoint).xyz;`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\n' + fragment)
      .replace('#include <roughnessmap_fragment>', `
      #include <roughnessmap_fragment>
      vec3 p = spoolPosition;
      vec3 fineP = p * vec3(5.0, 37.0, 37.0);
      float grainWeight = 1.0 - smoothstep(0.44, 1.55, length(fwidth(fineP)));
      float brushing = 0.0;
      if (grainWeight > 0.0) brushing = (spoolNoise(fineP) - 0.5) * grainWeight;
      float temper = spoolNoise(p * vec3(0.76, 1.2, 0.82));
      diffuseColor.rgb *= 0.79 + temper * 0.35 + brushing * 0.24;
      roughnessFactor = clamp(roughnessFactor + (temper - 0.5) * 0.27 + brushing * 0.08, 0.25, 1.0);`)
      .replace('#include <opaque_fragment>', `
      vec4 pool = texture(spoolField, (p + vec3(20.5, 0.05, 16.5)) / vec3(41.0, 12.0, 33.0));
      vec3 n = normalize(inverseTransformDirection(normal, viewMatrix));
      vec3 eye = normalize(cameraPosition - p);
      float rake = 0.39 + 0.61 * max(n.y, dot(n, normalize(vec3(p.x < 0.0 ? 0.7 : -0.7, 0.32, 0.15))));
      float grazing = pow(1.0 - max(dot(n, eye), 0.0), 3.0);
      applyArenaLight(outgoingLight, diffuseColor.rgb, pool, rake, grazing, temper);
      if (abs(p.z) < 1.5 && abs(p.x) < 10.61 && abs(p.y - 2.5) < 0.03 && n.y < -0.8) {
        float rib = abs(fract(p.x / 1.48 + 0.5) - 0.5);
        float groove = 1.0 - smoothstep(0.025, 0.055, rib);
        float lip = smoothstep(0.032, 0.05, rib) * (1.0 - smoothstep(0.071, 0.1, rib));
        float rail = smoothstep(0.96, 1.02, abs(p.z));
        outgoingLight *= mix(0.66, 1.0, rail) * (1.0 - groove * 0.37 + lip * 0.22);
      }
      #include <opaque_fragment>`)
      .replace('void main() {', `void applyArenaLight(inout vec3 rgb, vec3 paint, vec4 pool, float rake, float grazing, float temper) {
        vec3 shadowTint = vec3(0.76, 0.83, 1.18);
        rgb *= mix(vec3(1.0), shadowTint, 0.62 + pool.a * 0.3) * (1.0 - 1.03 * pool.a);
        vec3 illuminated = mix(vec3(0.042), paint, 0.69);
        rgb += pool.rgb * (illuminated * (0.62 + rake * 1.15) + grazing * (0.027 + temper * 0.028));
      }
      void main() {`);
  };
  material.needsUpdate = true;
}

export async function finishArena(scene) {
  const response = await fetch(new URL('./lightfield.bin', import.meta.url));
  if (!response.ok) throw new Error(`Arena lightfield: HTTP ${response.status}`);
  const decoder = response.body.pipeThrough(new DecompressionStream('gzip'));
  const bytes = new Uint8Array(await new Response(decoder).arrayBuffer());
  const [width, height, depth] = bytes;
  const rgba = bytes.subarray(3);
  const stride = width * 4;
  for (let row = 0; row < rgba.length; row += stride) {
    for (let i = row + 4; i < row + stride; i++) rgba[i] += rgba[i - 4];
  }
  const field = new T.Data3DTexture(rgba, width, height, depth);
  field.magFilter = field.minFilter = T.LinearFilter;
  field.needsUpdate = true;
  const surfaces = new Set();
  scene.traverse(mesh => {
    if (mesh.material?.isMeshStandardMaterial) surfaces.add(mesh.material);
  });
  for (const material of surfaces) coat(material, field);
  scene.background.set(0x191c32);
  scene.fog.color.set(0x24233b);
  scene.fog.density = 0.017;
  for (const light of scene.children) {
    if (light.isHemisphereLight) {
      light.color.set(0xd5d7ff);
      light.groundColor.set(0x8684b0);
      light.intensity *= 0.83;
    }
    if (light.isDirectionalLight) light.intensity *= 0.77;
  }
}
