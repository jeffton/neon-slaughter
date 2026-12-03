import * as T from 'three';

export const keyDirection = {
  dispatch: new T.Vector3(-.64, .70, .31).normalize(),
  switchyard: new T.Vector3(-.45, .48, -.76).normalize(),
  prism: new T.Vector3(-.66, .64, .40).normalize(),
};

const resolution = 1536;
const depthMaterial = new T.MeshDepthMaterial();
const twoSidedDepth = new T.MeshDepthMaterial({ side: T.DoubleSide });
const dispatchFixtures = [new T.Plane(new T.Vector3(0, -1, 0), 8.32)];

function keyCamera(arena) {
  const box = arena.boxes.find(box => box.mat === 'floor');
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, 1, 150);
  camera.position.copy(keyDirection[arena.id]).multiplyScalar(70);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const bounds = new T.Box3();
  const corner = new T.Vector3();
  for (const x of [-1, 1]) for (const z of [-1, 1]) for (const y of [-.5, 13]) {
    corner.set(box.x + x * (box.w / 2 + 1), y, box.z + z * (box.d / 2 + 1));
    bounds.expandByPoint(corner.applyMatrix4(camera.matrixWorldInverse));
  }
  camera.left = bounds.min.x;
  camera.right = bounds.max.x;
  camera.bottom = bounds.min.y;
  camera.top = bounds.max.y;
  camera.updateProjectionMatrix();
  return camera;
}

const fragment = `
  uniform highp sampler2DShadow arcDepth;
  uniform mat4 arcProjection;
  uniform vec3 arcDirection;
  varying vec3 arcWorld;
  float arcSun(vec3 n) {
    vec3 uvz = (arcProjection * vec4(arcWorld + n * .034 + arcDirection * .037, 1.)).xyz * .5 + .5;
    if (any(lessThan(uvz.xy, vec2(0.))) || any(greaterThan(uvz.xy, vec2(1.)))) return 1.;
    vec2 h = vec2(1.) / ${resolution}.;
    float light = texture(arcDepth, uvz + vec3(h.x, h.y, 0.));
    light += texture(arcDepth, uvz + vec3(h.x, -h.y, 0.));
    light += texture(arcDepth, uvz + vec3(-h.x, h.y, 0.));
    light += texture(arcDepth, uvz - vec3(h, 0.));
    return smoothstep(.12, .88, light * .25);
  }
  float arcBand(float value, float split) {
    return smoothstep(split - .065, split + .065, value);
  }
`;

function installKeyShader(material, uniforms) {
  const compile = material.onBeforeCompile;
  const cacheKey = material.customProgramCacheKey();
  material.customProgramCacheKey = () => `${cacheKey}/directional-print`;
  material.onBeforeCompile = function (shader, gl) {
    compile.call(this, shader, gl);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 arcWorld;')
      .replace('#include <project_vertex>', `
        #include <project_vertex>
        vec4 arcPoint = vec4(transformed, 1.);
        #ifdef USE_INSTANCING
          arcPoint = instanceMatrix * arcPoint;
        #endif
        arcWorld = (modelMatrix * arcPoint).xyz;
      `);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\n' + fragment);
  };
}

function drawCasters(renderer, target, root, camera, cut) {
  const parent = root.parent;
  const scene = new T.Scene();
  const hidden = [], casters = [];
  root.traverse(mesh => {
    if (!mesh.isMesh || !mesh.visible) return;
    const material = mesh.material;
    if ((material.isMeshStandardMaterial || material.isMeshLambertMaterial) && !material.transparent) {
      casters.push([mesh, material]);
      mesh.material = mesh.customDepthMaterial ?? (material.side === T.DoubleSide ? twoSidedDepth : depthMaterial);
    } else {
      hidden.push(mesh);
      mesh.visible = false;
    }
  });
  scene.add(root);
  const previous = renderer.getRenderTarget();
  const clipping = renderer.clippingPlanes;
  try {
    if (cut) renderer.clippingPlanes = cut;
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
  } finally {
    renderer.clippingPlanes = clipping;
    renderer.setRenderTarget(previous);
    for (const [mesh, material] of casters) mesh.material = material;
    for (const mesh of hidden) mesh.visible = true;
    parent.add(root);
  }
}

export function createKeyLighting(renderer) {
  const depth = new T.DepthTexture(resolution, resolution, T.UnsignedShortType);
  depth.compareFunction = T.LessEqualCompare;
  depth.minFilter = depth.magFilter = T.LinearFilter;
  const target = new T.WebGLRenderTarget(resolution, resolution, { format: T.RedFormat, depthTexture: depth });
  let active;
  return {
    forArena(arena) {
      const camera = keyCamera(arena);
      const uniforms = {
        arcDepth: { value: depth },
        arcProjection: { value: new T.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse) },
        arcDirection: { value: keyDirection[arena.id] },
      };
      return {
        install: material => installKeyShader(material, uniforms),
        refresh(root) {
          if (root === active) return;
          drawCasters(renderer, target, root, camera, arena.id === 'dispatch' ? dispatchFixtures : null);
          active = root;
        },
      };
    },
    invalidate() { active = undefined; },
    dispose() { target.dispose(); },
  };
}
