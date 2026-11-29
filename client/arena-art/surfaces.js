import * as T from 'three';

export function finishMaterial({ accent, secondary }, prism) {
  const mat = new T.MeshStandardMaterial({ color: 0xffffff });
  mat.customProgramCacheKey = () => 'arena-print';
  mat.onBeforeCompile = shader => {
    shader.uniforms.strongLight = { value: new T.Color(accent) };
    shader.uniforms.coolLight = { value: new T.Color(secondary) };
    shader.uniforms.prismatic = { value: prism };
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `
      #include <common>
      varying vec3 paperPoint;
      varying vec2 paperUV;
    `).replace('#include <project_vertex>', `
      #include <project_vertex>
      paperPoint = (modelMatrix * instanceMatrix * vec4(transformed, 1.)).xyz;
      paperUV = uv;
    `);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `
      #include <common>
      varying vec3 paperPoint;
      varying vec2 paperUV;
      uniform vec3 strongLight, coolLight;
      uniform bool prismatic;
      float grade(float x, float edge) {
        float aa = max(fwidth(x), .012);
        return smoothstep(edge - aa, edge + aa, x);
      }
    `).replace('#include <opaque_fragment>', `
      vec3 p = paperPoint;
      vec3 n = normalize(inverseTransformDirection(normal, viewMatrix));
      float slope = dot(n, prismatic ? vec3(.31, .89, -.33) : vec3(-.49, .83, .26));
      float shade = .43 + .27 * grade(slope, .04) + .19 * grade(slope, .68);
      vec3 paper = diffuseColor.rgb;
      vec3 dark = vec3(.008, .008, .017);
      bool floorPanel = abs(p.y) < .015 && n.y > .9;
      if (floorPanel) {
        vec2 tiled = prismatic ? vec2(p.x+p.z, p.z-p.x)*.24 : p.xz/vec2(1.9, 4.0);
        vec2 edge = abs(fract(tiled)-.5);
        float seam = grade(max(edge.x, edge.y), .483);
        float alternation = mod(dot(floor(tiled), vec2(1.)), 2.);
        float route = prismatic ? min(abs(p.x), abs(p.z)) : abs(p.x);
        float lane = 1. - grade(route, prismatic ? 1.91 : 2.40);
        paper = mix(paper, paper*1.6, lane * .48);
        paper *= mix(.93, 1.04, alternation) * (1. - seam * .28);
      }
      vec2 inkUV = prismatic ? vec2(p.x+p.z, p.y+p.z) : vec2(p.x+p.z, p.y-p.z);
      vec2 inkPixel = fwidth(inkUV)*7.;
      float dots = 1. - smoothstep(.12, .26 + length(inkPixel), length(fract(inkUV*7.)-.5));
      float paperGrain = dots * (1. - smoothstep(.13, .45, length(inkPixel))) * .13;
      float split = prismatic ? grade(p.x*.52 + p.z*.75, 0.) : smoothstep(-8., 8., p.x);
      float bank = prismatic ? abs(length(p.xz)-9.) : abs(abs(p.x)-8.);
      float pool = exp(-bank*.28) * exp(-abs(p.y-2.7)*.20);
      float cove = exp(-abs(abs(p.z)-15.5)*.36) * exp(-abs(p.y-4.8)*.36);
      vec3 wash = shade * paper * (1. - paperGrain) + (pool*.052+cove*.074) * mix(strongLight, coolLight, split);
      if (!prismatic) {
        vec3 source = (p - vec3(0., 6.4, -15.5)) * vec3(.13, .44, .11);
        float corona = exp(-dot(source, source));
        float inner = grade(corona, .54);
        wash += (.11 * corona + .058 * inner) * strongLight;
      }
      if (!floorPanel) {
        vec2 uv = min(paperUV, 1. - paperUV);
        vec2 pixels = uv / max(fwidth(paperUV), vec2(.0001));
        float edge = 1. - smoothstep(.35, 1.20, min(pixels.x, pixels.y));
        wash = mix(wash, dark, edge*.55);
      }
      outgoingLight = wash;
      #include <opaque_fragment>
    `);
  };
  return mat;
}

export function sceneKit(root, palette, prism) {
  const geometries = {
    box: new T.BoxGeometry(),
    tube: new T.CylinderGeometry(.5, .5, 1, 12),
    shard: new T.OctahedronGeometry(.5),
    arc: new T.TorusGeometry(1, .045, 6, 32, Math.PI * .45),
    socket: new T.TorusGeometry(.61, .038, 6, 24),
  };
  const lit = finishMaterial(palette, prism);
  const neon = new T.MeshBasicMaterial({ color: 0xffffff });
  const groups = new Map();
  const transform = new T.Object3D();
  function piece(type, color, x, y, z, w, h, d, rx = 0, ry = 0, rz = 0, emit = false) {
    const key = `${type}/${emit}`;
    if (!groups.has(key)) groups.set(key, { type, emit, pieces: [] });
    transform.position.set(x, y, z);
    transform.scale.set(w, h, d);
    transform.rotation.set(rx, ry, rz, 'YXZ');
    transform.updateMatrix();
    groups.get(key).pieces.push([transform.matrix.clone(), new T.Color(color)]);
  }
  return {
    box: (...args) => piece('box', ...args),
    bar: (color, x, y, z, w, h, d, rx, ry, rz) => piece('box', color, x, y, z, w, h, d, rx, ry, rz, true),
    piece,
    flush() {
      for (const { type, emit, pieces } of groups.values()) {
        const mesh = new T.InstancedMesh(geometries[type], emit ? neon : lit, pieces.length);
        pieces.forEach(([matrix, color], index) => {
          mesh.setMatrixAt(index, matrix);
          mesh.setColorAt(index, color);
        });
        mesh.computeBoundingSphere();
        root.add(mesh);
      }
    },
  };
}
