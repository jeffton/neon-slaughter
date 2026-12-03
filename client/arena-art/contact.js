import * as T from 'three';
import { bakeContactField } from './contact-field.js';

function addContact(material, uniforms) {
  const compile = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => `${key}/arena-contact`;
  material.onBeforeCompile = function (shader, renderer) {
    compile.call(this, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      vec3 contactUVW = (arcWorld + n * 0.18 - contactOrigin) / contactSpan;
      outgoingLight *= 1.0 - texture(contactVolume, contactUVW).r;
      #include <opaque_fragment>
    `).replace('#include <common>', `
      #include <common>
      uniform highp sampler3D contactVolume;
      uniform vec3 contactOrigin, contactSpan;
    `);
  };
}

export function attachArenaContact(root, arena) {
  const { min, size, span, data } = bakeContactField(arena);
  const texture = new T.Data3DTexture(data, ...size);
  texture.format = T.RedFormat;
  texture.magFilter = texture.minFilter = T.LinearFilter;
  texture.needsUpdate = true;
  const uniforms = {
    contactVolume: { value: texture },
    contactOrigin: { value: new T.Vector3(...min) },
    contactSpan: { value: new T.Vector3(...span) },
  };
  const materials = new Set();
  root.traverse(mesh => {
    if (mesh.isMesh && mesh.userData.arenaContact) materials.add(mesh.material);
  });
  for (const material of materials) addContact(material, uniforms);
  return texture;
}
