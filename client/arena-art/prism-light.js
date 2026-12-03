const chamberWash = `
  vec3 n = normalize(inverseTransformDirection(normal, viewMatrix));
  float facing = dot(n, arcDirection);
  float daylight = facing > .035 ? arcSun(n) * (arcBand(facing, .10) * .45 + arcBand(facing, .51) * .34) : 0.;
  vec3 shade = mix(vec3(.65,.71,.83), vec3(.77,.84,.96), smoothstep(-.8,.7,n.y));
  outgoingLight *= shade + daylight * vec3(1.10, .93, .73);
  vec3 core = vec3(-.28,7.18,.24) - arcWorld;
  float radius2 = dot(core, core);
  if (radius2 < 72.25) {
    float distance = sqrt(radius2);
    float falloff = 1. - distance / 8.5;
    outgoingLight += vec3(.24,.36,.115) * falloff*falloff * max(dot(n,core),0.) / max(distance,.01);
  }
  #include <opaque_fragment>
`;

export function finishPrism(root, arena, key) {
  const materials = new Set();
  const roof = arena.boxes.find(box => box.mat === 'roof');
  root.traverse(mesh => {
    const m = mesh.material;
    if (mesh.isMesh && (m.isMeshLambertMaterial || m.isMeshStandardMaterial) && !m.transparent) {
      mesh.userData.arenaContact = true;
      materials.add(m);
    }
  });
  const lamp = `
    vec3 soffit = vec3(${roof.x + roof.w * .26}, ${roof.y - roof.h / 2 - .114}, ${roof.z + roof.d / 12});
    if (abs(arcWorld.x - soffit.x) < 4.2) {
      float bay = ${roof.d / 3};
      soffit.z += bay * clamp(round((arcWorld.z - soffit.z) / bay), -1., 1.);
      soffit.z += clamp(arcWorld.z - soffit.z,-1.1,1.1);
      vec3 ray = soffit - arcWorld;
      float distance = length(ray);
      float wash = max(1.-distance / 4.2, 0.);
      outgoingLight += vec3(.086,.162,.13) * wash*wash * max(dot(n,ray),0.) / max(distance,.01);
    }
  `;
  for (const material of materials) {
    const compile = material.onBeforeCompile;
    material.onBeforeCompile = function (shader, renderer) {
      compile.call(this, shader, renderer);
      shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>',
        chamberWash.replace('#include <opaque_fragment>', lamp + '#include <opaque_fragment>'));
    };
    key.install(material);
  }
}
