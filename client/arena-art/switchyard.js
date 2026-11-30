import * as T from 'three';
import { sceneKit } from './surfaces.js';
import { desertLand, desertLight } from './switchyard-land.js';
import { buildRollingStock, railSignals } from './switchyard-rail.js';
import {
  cableSide,
  industrialPanel,
  shelterHardware,
  switchActuator,
  tractionTruss,
} from './switchyard-equipment.js';

const surfaces = {
  floor: 0x303945,
  deck: 0x4b4648,
  stair: 0x4b505b,
  case: 0x355b6a,
  cargo: 0x3d646d,
  roof: 0x394454,
};
const iron = 0x292833;
const buff = 0xa88f71;

function yardFinish(material, boxes) {
  const blockers = boxes.filter((box) =>
    ['deck', 'cargo', 'case', 'roof'].includes(box.mat),
  );
  const photos = blockers
    .map(({ x, y, z, w, h, d }) => {
      const vector = [x - w / 2, z - d / 2, x + w / 2, z + d / 2]
        .map((num) => num.toFixed(3))
        .join(',');
      return `shade = max(shade, railShadow(p.xz, vec4(${vector}), ${(y + h / 2).toFixed(3)}));`;
    })
    .join('\n');
  material.customProgramCacheKey = () => `switchyard-print/${photos}`;
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec3 stone;\nvarying vec2 tex;',
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        stone = (modelMatrix*instanceMatrix*vec4(transformed,1.)).xyz;
        tex = uv;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
      varying vec3 stone;
      varying vec2 tex;
      float railShadow(vec2 p, vec4 bounds, float height) {
        vec2 slice = vec2(.46, .86) * .78;
        vec2 enter = (p - bounds.zw) / slice;
        vec2 leave = (p - bounds.xy) / slice;
        float lo = max(max(enter.x, enter.y), 0.);
        float hi = min(min(leave.x, leave.y), height);
        return smoothstep(-.58, .17, hi-lo);
      }`,
      )
      .replace(
        '#include <opaque_fragment>',
        `
        vec3 p = stone;
        vec3 n = normalize(inverseTransformDirection(normal, viewMatrix));
        float incidence = dot(n,vec3(-.40,.33,-.84));
        vec3 shadows = vec3(.64,.72,.93);
        vec3 light = vec3(1.02,.94,.85);
        vec3 cel = mix(shadows,light,smoothstep(-.16,.15,incidence));
        vec3 ink = diffuseColor.rgb * cel;
        float bank = abs(abs(p.x) - 5.97);
        float lampEnds = max(abs(abs(p.z) - 4.92)-1.53,0.);
        float falloff = length(vec3(bank*.92,(p.y-1.12)*1.1,lampEnds*.84));
        float colorPool = exp(-falloff*.98);
        vec3 lamp = p.x < 0. ? vec3(1.,.37,.045) : vec3(.035,.83,.95);
        ink += lamp * (.106*colorPool+.037*smoothstep(.25,.59,colorPool));
        if (abs(p.y) < .012 && n.y > .9) {
          vec2 tiled = (p.xz+vec2(1.2,.85))/vec2(2.4,3.35);
          vec2 edge = abs(fract(tiled)-.5);
          vec2 aa = max(fwidth(tiled),vec2(.005));
          vec2 cracks = smoothstep(vec2(.484)-aa,vec2(.488)+aa,edge);
          float lane = 1.-smoothstep(2.45,2.62,abs(p.x));
          float routeEdge = 1.-smoothstep(.011,.04,abs(abs(p.x)-2.54));
          float checker = mod(floor(tiled.x)+floor(tiled.y),2.);
          ink *= (.91+.22*lane+.07*checker)*(1.-max(cracks.x,cracks.y)*.29);
          ink += routeEdge*vec3(.046,.028,.016);
          float shade = 0.;
          ${photos}
          ink *= mix(vec3(1.), vec3(.63,.67,.82), shade);
        }
        vec2 plane = n.y > .7 ? p.xz : vec2(p.x + p.z,p.y);
        float marks = sin(plane.x*42.3+sin(plane.y*79.2)*2.13)*sin(plane.y*39.8+plane.x*2.7);
        float wear = max(marks-.72,0.)*(1.-smoothstep(.01,.045,length(fwidth(plane))));
        ink *= 1.-wear*.31;
        vec2 stroke = min(tex,1.-tex)/max(fwidth(tex),vec2(.0001));
        float seam = 1.-smoothstep(.34,1.10,min(stroke.x,stroke.y));
        outgoingLight = mix(ink,ink*.51,seam*.56);
        #include <opaque_fragment>`,
      );
  };
}

function platforms(kit, arena) {
  for (const { mat, x, y, z, w, h, d } of arena.boxes) {
    if (mat === 'wall') continue;
    kit.box(surfaces[mat], x, y, z, w, h, d);
    if (mat === 'stair') {
      kit.box(
        buff,
        x,
        y + h / 2 + 0.008,
        z + Math.sign(z) * 0.186,
        w - 0.22,
        0.014,
        0.08,
      );
    } else if (mat === 'deck') {
      for (let i = -9; i <= 9; i++)
        kit.box(
          0x5a4941,
          x,
          y + h / 2 + 0.012,
          z + i * 0.71,
          2.61,
          0.022,
          0.18,
        );
      for (const s of [-1, 1]) {
        kit.box(
          0xa8a19a,
          x + s * 0.83,
          y + h / 2 + 0.026,
          z,
          0.088,
          0.05,
          d - 0.1,
        );
        kit.box(
          buff,
          x + s * (w / 2 - 0.11),
          y + h / 2 + 0.01,
          z,
          0.09,
          0.012,
          d - 0.09,
        );
        kit.box(iron, x + s * (w / 2 + 0.008), 1.19, z, 0.016, 0.28, d - 0.11);
        if (s === -Math.sign(x)) {
          const amber = x < 0;
          for (const signalZ of [-4.92, 4.92]) {
            kit.bar(
              amber ? 0xdb631d : 0x169e9a,
              x + s * (w / 2 + 0.025),
              1.21,
              signalZ,
              0.029,
              0.215,
              3.3,
            );
            kit.bar(
              amber ? 0xffd68a : 0xa6fff5,
              x + s * (w / 2 + 0.042),
              1.23,
              signalZ,
              0.012,
              0.057,
              3.06,
            );
            kit.bar(
              amber ? 0xf9ce77 : 0x69f7e2,
              x + s * (w / 2 - 0.3),
              y + h / 2 + 0.012,
              signalZ,
              0.159,
              0.02,
              2.75,
            );
          }
        }
        cableSide(kit, x, s, w, d);
      }
    } else if (mat === 'cargo' || (mat === 'case' && y - h / 2 < 1)) {
      industrialPanel(kit, { x, y, z, w, h, d });
    } else if (mat === 'case') {
      switchActuator(kit, { x, y, z, w, h, d });
    } else if (mat === 'roof') {
      shelterHardware(kit, { x, y, z, w, h, d });
    }
  }
}

function windbreak(kit, b) {
  const alongX = b.w > b.d;
  const height = b.y + b.h / 2;
  const run = alongX ? b.w : b.d - 0.8;
  const x = alongX ? b.x : b.x - Math.sign(b.x) * (b.w * 0.5 - 0.03);
  const z = alongX ? b.z - Math.sign(b.z) * (b.d * 0.5 - 0.03) : b.z;
  const piece = (col, along, y, width, h, depth) =>
    kit.box(
      col,
      x + (alongX ? along : 0),
      y,
      z + (alongX ? 0 : along),
      alongX ? width : depth,
      h,
      alongX ? depth : width,
    );
  piece(0x3c3e4e, 0, 0.52, run, 1.04, 0.23);
  piece(0x686473, 0, 1.035, run, 0.091, 0.26);
  for (const y of [2.66, 5.51, height - 0.068])
    piece(0x4d4f62, 0, y, run, 0.15, 0.15);
  const panels = Math.round(run / 4);
  for (let i = 0; i <= panels; i++) {
    const local = (i / panels - 0.5) * run;
    piece(
      i % 2 === 0 ? 0x74605a : 0x916b60,
      local,
      height / 2,
      0.18,
      height,
      0.18,
    );
    if (i % 2 === 0) piece(0xb78867, local, 2.48, 0.25, 0.22, 0.2);
  }
  return { alongX, x, z, height, run, panels };
}

function glassPanels(root, panels) {
  const material = new T.ShaderMaterial({
    side: T.DoubleSide,
    transparent: true,
    depthWrite: false,
    vertexShader: `varying vec2 meshUV; void main() { meshUV = uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `varying vec2 meshUV;
      void main() {
        float paneX = fract(meshUV.x);
        float width = fwidth(meshUV.x);
        float seam = 1. - smoothstep(.025,.065 + width,min(paneX,1.-paneX));
        float reflection = meshUV.y*.71 + paneX*.38;
        float sweep = smoothstep(.51,.54,reflection) * (1.-smoothstep(.59,.62,reflection));
        float glint = smoothstep(.37,.385,reflection) * (1.-smoothstep(.395,.41,reflection));
        vec3 tint = mix(vec3(.044,.055,.094),vec3(.166,.133,.188),sweep*.61+glint*.34);
        tint = mix(tint,vec3(.032,.033,.055),seam*.74);
        gl_FragColor = vec4(tint,.105+.17*sweep+.07*glint+.16*seam);
        #include <colorspace_fragment>
      }`,
  });
  const geometry = new T.BufferGeometry();
  const xyz = [],
    uv = [];
  for (const { alongX, x, z, height, run, panels: panes } of panels) {
    const corners = [
      [-1, 0],
      [1, 0],
      [1, 1],
      [-1, 0],
      [1, 1],
      [-1, 1],
    ];
    for (const [s, v] of corners) {
      xyz.push(
        x + (alongX ? (s * run) / 2 : 0),
        T.MathUtils.lerp(1.06, height, v),
        z + (alongX ? 0 : (s * run) / 2),
      );
      uv.push(((s + 1) * panes) / 2, v);
    }
  }
  geometry.setAttribute('position', new T.Float32BufferAttribute(xyz, 3));
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  root.add(new T.Mesh(geometry, material));
}

function finishBatch(batch, boxes, contact) {
  const materials = new Set();
  for (const mesh of batch.children) {
    if (!mesh.material.isMeshStandardMaterial) continue;
    materials.add(mesh.material);
    if (contact) mesh.userData.arenaContact = true;
  }
  for (const mat of materials) yardFinish(mat, boxes);
}

export function switchyardWorks(_kit, arena, root) {
  desertLight(root);
  desertLand(root);
  const batch = new T.Group();
  const kit = sceneKit(batch);
  platforms(kit, arena);
  const panels = arena.boxes
    .filter((b) => b.mat === 'wall')
    .map((b) => windbreak(kit, b));
  kit.flush();
  finishBatch(batch, arena.boxes, true);

  const exterior = new T.Group();
  const scenery = sceneKit(exterior);
  buildRollingStock(scenery);
  railSignals(scenery, arena.palette);
  tractionTruss(scenery, arena);
  scenery.flush();
  finishBatch(exterior, [], false);
  root.add(batch, exterior);
  glassPanels(root, panels);
  return { x: 0.7, y: 4.25, z: 13.31, yaw: -0.03, pitch: 0.03 };
}
