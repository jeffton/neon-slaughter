import * as T from 'three';
import { keyDirection } from './key-light.js';

const sunset = keyDirection.switchyard;
const colors = { fog: 0x554565, sky: 0x323650, key: 0xffdfbd, rim: 0xc2d8ff };

export function desertLight(root) {
  root.background = new T.Color(colors.sky);
  root.fog = new T.FogExp2(colors.fog, 0.0058);
  root.add(new T.HemisphereLight(0xc8d7ff, 0x72667e, 1.42));
  const key = new T.DirectionalLight(colors.key, 1.19);
  const rim = new T.DirectionalLight(colors.rim, 0.70);
  key.position.copy(sunset).multiplyScalar(35);
  rim.position.set(9, 12, 8);
  root.add(key, rim);

  const sky = new T.Mesh(
    new T.SphereGeometry(170, 28, 16),
    new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      uniforms: { sunHeading: { value: sunset } },
      vertexShader: `varying vec3 direction;
      void main() { direction = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
      fragmentShader: `varying vec3 direction;
      uniform vec3 sunHeading;
      void main() {
        vec3 ray = normalize(direction);
        float y = max(ray.y, -.08);
        float facing = max(dot(ray, sunHeading), 0.);
        vec3 dusk = vec3(.009,.016,.043);
        vec3 rim = mix(vec3(.076,.058,.12), vec3(.137,.078,.101), pow(facing, 6.));
        vec3 sky = mix(rim * 1.32, dusk, smoothstep(-.03,.68,y));
        sky += vec3(.099,.058,.041) * pow(facing, 14.);
        float disc = smoothstep(.99934,.99977,facing);
        sky += disc * vec3(.80,.54,.31);
        float stripes = sin(ray.x*7.+ray.z*4.+y*89. + sin(ray.z*4.+y*96.));
        float wisps = smoothstep(.59,.97,stripes)* smoothstep(.14,.31,y)*(1.-smoothstep(.31,.55,y));
        float fracture = smoothstep(.05,.70,sin(ray.x*19.+ray.z*7.)*.5+.5);
        sky = mix(sky, vec3(.088,.051,.115), wisps * fracture * .38);
        gl_FragColor = vec4(sky,1.);
        #include <colorspace_fragment>
      }`,
    }),
  );
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  root.add(sky);
}

const stoneBands = [
  0x393247, 0x523b4b, 0x42364c, 0x584252, 0x654759, 0x514452, 0x684e5a,
  0x6d5365,
];
const steps = [
  [0, 1.28],
  [0.1, 1.07],
  [0.22, 0.9],
  [0.36, 0.78],
  [0.41, 0.62],
  [0.64, 0.61],
  [0.67, 0.49],
  [0.88, 0.46],
  [1, 0.38],
];
const rayCount = 12;

function mesa(builder, [x, z, width, height, depth, phase]) {
  function point(row, index) {
    const [level, slope] = steps[row];
    const angle = (index / rayCount) * Math.PI * 2 + phase * 0.43;
    const notch =
      0.87 +
      0.14 * Math.sin(index * 7.9 + phase) +
      0.076 * Math.sin(index * 3 + row * 0.96);
    const drift = Math.sin(level * 4.2 + phase);
    const cap = 1 + level * (0.36 * Math.sin(phase * 1.9 + width * 0.23));
    const profile = slope * notch * cap;
    const fracture =
      row === 0 ? 0 : 0.022 * Math.sin(index * 2.91 + row * 0.84 + phase);
    return new T.Vector3(
      x + (Math.cos(angle) * profile + drift * 0.09) * width,
      -2.3 + (level + fracture) * height,
      z + (Math.sin(angle) * profile + drift * 0.062) * depth,
    );
  }
  const middle = new T.Vector3(x, height - 2.1, z);
  for (let i = 0; i < rayCount; i++) {
    const next = (i + 1) % rayCount;
    for (let r = 0; r < steps.length - 1; r++) {
      const a = point(r, i),
        b = point(r + 1, i),
        c = point(r + 1, next),
        d = point(r, next);
      const band = stoneBands[r];
      builder.tri(a, b, d, band);
      builder.tri(b, c, d, band, 0.94);
    }
    builder.tri(
      point(steps.length - 1, i),
      middle,
      point(steps.length - 1, next),
      0x4e4058,
    );
  }
}

function terrain(builder) {
  const size = 14;
  function p(x, z) {
    const near = Math.max(Math.abs(x) - 21, Math.abs(z) - 17, 0);
    const ripple =
      Math.sin(x * 0.14 + z * 0.13) * Math.cos(x * 0.15 - z * 0.093);
    return new T.Vector3(
      x,
      -0.115 -
        Math.min(near * 0.105, 6.4) +
        ripple * Math.min(near * 0.04, 0.91),
      z,
    );
  }
  for (let z = -112; z < 112; z += size)
    for (let x = -112; x < 112; x += size) {
      const a = p(x, z),
        b = p(x, z + size),
        c = p(x + size, z),
        d = p(x + size, z + size);
      builder.tri(a, b, c, 0x40394d);
      builder.tri(b, d, c, 0x423a4d);
    }
}

export function desertLand(root) {
  const positions = [],
    rgb = [];
  const normal = new T.Vector3();
  const color = new T.Color();
  const builder = {
    tri(a, b, c, hex, grade = 1) {
      normal.subVectors(b, a).cross(c.clone().sub(a)).normalize();
      const light = T.MathUtils.clamp(
        0.62 + 0.32 * normal.dot(sunset) + 0.13 * normal.y,
        0.4,
        1.19,
      );
      color.setHex(hex).multiplyScalar(light * grade);
      for (const p of [a, b, c]) {
        positions.push(...p);
        rgb.push(color.r, color.g, color.b);
      }
    },
  };
  terrain(builder);
  const mesas = [
    [-39, -39, 14, 21, 10, 0.2],
    [-45, -50, 16, 28, 12, 0.7],
    [-57, -47, 16, 34, 15, 2.1],
    [-43, -13, 11, 22, 14, 1.6],
    [-58, 3, 17, 25, 17, 0.2],
    [-44, 29, 14, 34, 15, 2.1],
    [37, -55, 18, 14, 13, 1.5],
    [55, -40, 16, 24, 11, 0.5],
    [61, -3, 26, 17, 37, 4.1],
    [69, 5, 12, 29, 10, 3.8],
    [46, 27, 16, 12, 17, 2.9],
    [54, 42, 20, 27, 14, 0.9],
    [-11, -77, 29, 29, 13, 1.8],
    [24, -82, 8, 35, 13, 2.5],
    [-40, -83, 9, 42, 10, 0.5],
    [-24, 57, 15, 18, 14, 1.3],
    [17, 74, 24, 22, 14, 3.7],
    [-12, 98, 34, 29, 27, 5.1],
  ];
  for (const shape of mesas) mesa(builder, shape);
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new T.Float32BufferAttribute(rgb, 3));
  root.add(
    new T.Mesh(
      geometry,
      new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide }),
    ),
  );
}
