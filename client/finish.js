import { applyLightVolume } from './arena-art/light-volume.js';

const vertex = `
varying vec2 inkUV;
`;

const fragment = `
uniform bool contourBox;
varying vec2 inkUV;

float stamp(float value, float split) {
  float aa = max(fwidth(value) * 0.45, 0.008);
  return smoothstep(split - aa, split + aa, value);
}

float halftone(vec2 p) {
  vec2 paper = vec2(p.x + p.y, p.y - p.x) * 8.0;
  float width = length(fwidth(paper));
  vec2 dotUV = fract(paper) - 0.5;
  float radius = length(dotUV);
  return (1.0 - smoothstep(0.19, 0.19 + width * 0.65, radius)) * (1.0 - smoothstep(0.28, 0.8, width));
}
`;

function coat(material, field, box) {
  material.customProgramCacheKey = () => box ? 'ink-box' : 'ink-round';
  material.onBeforeCompile = shader => {
    applyLightVolume(shader, field);
    shader.uniforms.contourBox = { value: box };
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\n' + vertex)
      .replace('#include <project_vertex>', `
      #include <project_vertex>
      inkUV = uv;`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\n' + fragment)
      .replace('#include <opaque_fragment>', `
      vec3 p = arcWorld;
      vec3 n = normalize(inverseTransformDirection(normal, viewMatrix));
      vec4 field = fixtureLight(p, n);
      vec3 eye = normalize(cameraPosition - p);
      vec3 paper = diffuseColor.rgb;
      bool ground = abs(p.y) < 0.01 && n.y > 0.9;
      if (ground) {
        vec2 tiled = (p.xz + vec2(2.0, 1.6)) / vec2(4.0, 3.2);
        vec2 seam = abs(fract(tiled) - 0.5);
        float line = 1.0 - stamp(max(seam.x, seam.y), 0.49);
        float alternate = mod(dot(floor(tiled), vec2(1.0)), 2.0);
        vec3 concrete = vec3(0.079, 0.075, 0.086);
        vec3 apron = vec3(0.042, 0.069, 0.076);
        vec3 railBed = vec3(0.067, 0.051, 0.076);
        float central = 1.0 - stamp(abs(p.x), 8.25);
        float transfer = 1.0 - stamp(abs(p.z), 2.12);
        float loading = stamp(abs(p.z), 11.9);
        paper = mix(apron, concrete, central);
        paper = mix(paper, railBed, transfer);
        paper = mix(paper, paper * vec3(0.64, 0.79, 0.82), loading * central);
        paper *= mix(0.96, 1.0, alternate) * mix(0.75, 1.0, line);
      }
      float facing = dot(n, arcDirection);
      float lightGrade = arcBand(facing, .04);
      float key = lightGrade > 0. ? arcSun(n) : 0.;
      float topGrade = arcBand(facing, .56);
      vec3 tone = mix(vec3(.33, .39, .57), vec3(.52, .60, .81), smoothstep(-.86, .65, n.y));
      tone += key * (lightGrade * vec3(.36, .34, .33) + topGrade * vec3(.47, .38, .32));
      vec3 darkInk = vec3(0.008, 0.006, 0.023);
      vec3 wash = mix(paper * tone, darkInk, .04 + field.a * .25);
      wash *= 1. - field.a * .36;
      wash += field.rgb * (.56 + .44 * sqrt(paper)) * (1. - field.a * .21);
      vec2 printing = abs(n.y) > 0.5 ? p.xz : (abs(n.x) > 0.5 ? p.zy : p.xy);
      wash *= 1.0 - halftone(printing) * (1.0 - lightGrade) * 0.15;
      if (contourBox && !ground) {
        vec2 edge = min(inkUV, 1.0 - inkUV);
        vec2 facePixels = 1.0 / max(fwidth(inkUV), vec2(0.00001));
        vec2 pixels = edge * facePixels;
        float outline = 1.0 - smoothstep(0.32, 1.37, min(pixels.x, pixels.y));
        float strength = smoothstep(2.0, 5.0, min(facePixels.x, facePixels.y));
        wash = mix(wash, darkInk, outline * strength);
      }
      if (!contourBox && !ground) {
        float grazing = max(dot(n, eye), 0.0);
        wash = mix(darkInk, wash, smoothstep(0.05, 0.16, grazing));
      }
      outgoingLight = wash;
      #include <opaque_fragment>`);
  };
}

export function finishArena(scene, keyField, field) {
  const variants = new Map();
  scene.traverse(mesh => {
    if (!mesh.material?.isMeshStandardMaterial) return;
    const box = mesh.geometry.type === 'BoxGeometry';
    const key = mesh.material.uuid + box;
    if (!variants.has(key)) {
      const material = mesh.material.clone();
      coat(material, field, box);
      keyField.install(material);
      variants.set(key, material);
    }
    mesh.material = variants.get(key);
  });
  scene.background.set(0x15192e);
  scene.fog.color.set(0x2a2440);
  scene.fog.density = 0.012;
}
