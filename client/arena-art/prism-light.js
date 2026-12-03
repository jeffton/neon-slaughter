import { applyLightVolume } from './light-volume.js';

const chamberWash = `
  vec3 n = normalize(inverseTransformDirection(normal, viewMatrix));
  float facing = dot(n, arcDirection);
  float daylight = facing > .035 ? arcSun(n) * (arcBand(facing, .10) * .45 + arcBand(facing, .51) * .34) : 0.;
  vec3 shade = mix(vec3(.65,.71,.83), vec3(.77,.84,.96), smoothstep(-.8,.7,n.y));
  outgoingLight *= shade + daylight * vec3(1.10, .93, .73);
  outgoingLight += diffuseColor.rgb * (.11 * (1. - smoothstep(-1., -.1, n.y)));
  vec4 field = fixtureLight(arcWorld, n);
  outgoingLight += field.rgb * (.52 + .48 * sqrt(diffuseColor.rgb));
  outgoingLight *= 1. - field.a;
  #include <opaque_fragment>
`;

export function finishPrism(root, key, volume) {
  const materials = new Set();
  root.traverse(mesh => {
    const m = mesh.material;
    if (mesh.isMesh && (m.isMeshLambertMaterial || m.isMeshStandardMaterial) && !m.transparent) materials.add(m);
  });
  for (const material of materials) {
    const compile = material.onBeforeCompile;
    material.onBeforeCompile = function (shader, renderer) {
      compile.call(this, shader, renderer);
      applyLightVolume(shader, volume);
      shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', chamberWash);
    };
    key.install(material);
  }
}
