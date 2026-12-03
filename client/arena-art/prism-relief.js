import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { parterre } from './prism-botany.js';

const ash = 0x374548, flange = 0x233434, bronze = 0x976749,
  brass = 0xbb8b55, nickel = 0x929996, enamel = 0xb9c2ad;

function face(kit, body, axis, sign) {
  const alongZ = axis === 'x';
  const width = alongZ ? body.d : body.w;
  const depth = alongZ ? body.w : body.d;
  const center = (u, v, t) => alongZ
    ? [body.x + sign * (depth / 2 + t), body.y + v, body.z - sign * u]
    : [body.x + sign * u, body.y + v, body.z + sign * (depth / 2 + t)];
  function block(color, u, v, t, w, h, d, emit = false) {
    (emit ? kit.bar : kit.box)(color, ...center(u, v, t), alongZ ? d : w, h, alongZ ? w : d);
  }
  function mount(geometry, u, v, t) {
    geometry.rotateY(alongZ ? sign * Math.PI / 2 : sign < 0 ? Math.PI : 0);
    geometry.translate(...center(u, v, t));
    return geometry;
  }
  return { width, block, mount };
}

function broadFaces(kit, body) {
  return [-1, 1].map(s => face(kit, body, body.w > body.d ? 'z' : 'x', s));
}

function sill(kit, { x, y, z, w, h, d }, color, height, inset = .02) {
  kit.box(color, x, y + h / 2 - height * .32, z, w + inset * 2, height, d + inset * 2);
}

function portico(kit, body) {
  const { h, mat } = body;
  const wall = mat === 'arcWall';
  const height = wall ? .18 : .12;
  sill(kit, body, ash, height, .055);
  sill(kit, { ...body, y: body.y - height * .34 }, nickel, .033, .06);
  for (const front of broadFaces(kit, body)) {
    const { width, block } = front;
    block(flange, 0, -.5 * h + .22, .029, width - .05, .40, .09);
    block(ash, 0, -.5 * h + .43, .037, width - .065, .10, .097);
    const bays = Math.ceil(width / 2.4);
    for (let i = 0; i <= bays; i++) {
      const u = (i / bays - .5) * (width - .19);
      block(flange, u, .15, .034, .16, h - .37, .095);
      block(i === 0 || i === bays ? nickel : bronze, u, .115, .085, .047, h - .52, .026);
    }
    block(ash, 0, -.26 * h, .052, width - .14, .11, .13);
    block(nickel, 0, -.26 * h + .059, .082, width - .16, .026, .088);
  }
}

function roofEdge(kit, { x, y, z, w, h, d }) {
  kit.box(ash, x + w / 2 + .034, y - .033, z, .085, h * .71, d - .056);
  kit.box(nickel, x + w / 2 + .079, y + h * .25, z, .032, .055, d - .13);
  const soffit = y - h / 2;
  for (const end of [-1, 0, 1]) {
    const bay = z + end * d / 3;
    kit.box(ash, x, soffit - .034, bay, w - .10, .068, .18);
    kit.box(bronze, x, soffit - .077, bay, w - .32, .018, .10);
    for (const side of [-1, 1]) {
      const railX = x + side * w * .26;
      kit.box(flange, railX, soffit - .054, bay + d / 12, .23, .102, d / 6 - .34);
      kit.lamp(
        { face: [0, -1, 0], reach: 4.5, power: .43, wrap: true },
        'box', 0xa6c2a8, railX, soffit - .113, bay + d / 12, .080, .018, d / 6 - .57,
      );
    }
  }
  for (const end of [-1, 1]) kit.box(ash, x, y, z + end * (d / 2 + .028), w - .024, h * .71, .076);
}

function support(kit, { x, y, z, w, h, d }) {
  for (const end of [-1, 1]) {
    kit.box(flange, x, y + end * (h / 2 - .060), z, w + .066, .116, d + .066);
  }
}

function lathe(profile, steps = 42) {
  return new T.LatheGeometry(profile.map(([r, z]) => new T.Vector2(r, z)), steps)
    .rotateX(Math.PI / 2);
}

function disc(radius, depth) {
  return new T.CylinderGeometry(radius, radius, depth, 42).rotateX(Math.PI / 2);
}

function layeredRing(r) {
  return lathe([[r, 0], [r, .055], [r - .031, .102], [r - .112, .102], [r - .144, .063], [r - .144, 0], [r, 0]]);
}

function twistedBlade(start, span, r) {
  const shape = new T.Shape();
  for (const edge of [0, 1]) {
    for (let i = 0; i <= 12; i++) {
      const fraction = (edge ? 12 - i : i) / 12;
      const radius = r * (.19 + .81 * fraction);
      const turn = start + 1.05 * Math.log(radius / r) + (edge ? span : 0);
      const x = radius * Math.cos(turn), y = radius * Math.sin(turn);
      if (edge || i) shape.lineTo(x, y);
      else shape.moveTo(x, y);
    }
  }
  shape.closePath();
  return new T.ShapeGeometry(shape);
}

function instrument(kit, body, add) {
  const radius = Math.min(body.w, body.h) * .399;
  for (const front of broadFaces(kit, body)) {
    const { block, mount, width } = front;
    const u = width * .10, v = body.h * .032;
    block(flange, 0, -.34 * body.h, .025, width - .12, body.h * .25, .079);
    block(nickel, 0, -.23 * body.h, .049, width - .24, .085, .063);
    block(ash, u, v, .016, radius * 2.25, radius * 1.78, .074);
    for (const s of [-1, 1]) {
      const left = -width * .5 + .32;
      const right = u - radius - .34;
      block(bronze, (left + right) / 2, v + s * radius * .53, .05, right - left, .073, .097);
    }
    for (let i = 0; i < 6; i++) {
      block(nickel, -width * .36, v + (i - 2.5) * .12, .043, width * .17, .044, .079);
    }
    add(flange, mount(disc(radius + .10, .098), u, v, .047));
    add(brass, mount(layeredRing(radius), u, v, .067));
    add(0x152524, mount(disc(radius - .16, .025), u, v, .107));
    const vanes = 9;
    for (let i = 0; i < vanes; i++) {
      const a = i * Math.PI * 2 / vanes;
      add([0xa66e41, 0xc28b51, 0xad784c][i % 3], mount(twistedBlade(a, .658, radius - .128), u, v, .132));
      const notch = radius - .071;
      add(nickel, mount(disc(.025, .014), u + Math.cos(a) * notch, v + Math.sin(a) * notch, .176));
    }
    add(0x5ca88f, mount(layeredRing(radius * .169), u, v, .093));
    add(0x1d615b, mount(disc(radius * .092, .018), u, v, .106));
  }
}

function eastGlazing(kit, body) {
  const h = body.h;
  const elevated = body.y - h / 2 > 1;
  sill(kit, body, bronze, .13, .043);
  for (const { block, width } of broadFaces(kit, body)) {
    block(ash, 0, -.37 * h, .050, width - .05, .15, .112);
    block(nickel, 0, .34 * h, .037, width - .07, .12, .081);
    const count = elevated ? 3 : 4;
    for (let i = 0; i <= count; i++) {
      const u = (i / count - .5) * (width - .21);
      block(bronze, u, -.018 * h, .045, .15, .79 * h, .104);
      block(brass, u, -.032 * h, .106, .048, .71 * h, .027);
    }
    block(bronze, 0, -.12 * h, .057, width - .24, .062, .12);
  }
}

function benchEdge(kit, { x, y, z, w, h, d }) {
  for (const s of [-1, 1]) {
    kit.box(bronze, x + s * (w / 2 + .030), y + h / 2 - .11, z, .082, .19, d - .16);
    kit.box(nickel, x + s * (w / 2 + .066), y + h / 2 - .06, z, .034, .038, d - .23);
  }
}

function orrery(kit, body, add) {
  const r = Math.min(body.d, body.h) * .286;
  for (const axis of ['x', 'z']) for (const sign of [-1, 1]) {
    const { width, block, mount } = face(kit, body, axis, sign);
    block(flange, 0, -.34 * body.h, .031, width - .024, body.h * .23, .087);
    if (axis === 'z') {
      block(nickel, 0, .09, .033, .29, body.h * .71, .087);
      block(bronze, 0, .09, .079, .16, body.h * .65, .036);
      block(0xabe7c5, 0, .11, .104, .053, body.h * .49, .022, true);
      continue;
    }
    const v = body.h * .11;
    for (const j of [-1, 1]) {
      block(enamel, j * width * .34, v, .046, .16, body.h * .71, .112);
      block(bronze, j * width * .23, v, .055, .074, body.h * .53, .102);
    }
    add(ash, mount(disc(r + .16, .068), 0, v, .039));
    add(nickel, mount(layeredRing(r + .087), 0, v, .052));
    add(0x204c46, mount(disc(r - .07, .04), 0, v, .083));
    add(brass, mount(new T.TorusGeometry(r * .74, .027, 6, 40).scale(1, .58, 1).rotateZ(.65), 0, v, .131));
    add(enamel, mount(disc(r * .19, .053), 0, v, .143));
    add(0x9fe0c0, mount(new T.TorusGeometry(r * .31, .018, 6, 24), 0, v, .126));
  }
  sill(kit, body, enamel, .122, .036);
}

function herbarium(kit, body) {
  sill(kit, body, ash, .14, .04);
  for (const { block, width } of broadFaces(kit, body)) {
    const h = body.h;
    block(flange, 0, -.38 * h, .032, width - .075, .13, .092);
    block(bronze, 0, .385 * h, .042, width - .07, .126, .099);
    block(0xa6c88c, 0, .326 * h, .068, width - .44, .024, .053, true);
    for (const s of [-1, 1]) block(0xa4a994, s * (width / 2 - .105), 0, .057, .12, h * .82, .115);
  }
}

export function prismRelief(kit, root, arena) {
  const parts = [];
  function add(hex, geometry) {
    const indexed = geometry.index !== null;
    const part = indexed ? geometry.toNonIndexed() : geometry;
    if (indexed) geometry.dispose();
    part.deleteAttribute('uv');
    const color = new T.Color(hex);
    const attribute = new T.Float32BufferAttribute(part.attributes.position.count * 3, 3);
    for (let i = 0; i < attribute.count; i++) attribute.setXYZ(i, color.r, color.g, color.b);
    part.setAttribute('color', attribute);
    parts.push(part);
  }
  for (const body of arena.boxes) {
    switch (body.mat) {
      case 'arcWall': case 'arcFoot': portico(kit, body); break;
      case 'roof': roofEdge(kit, body); break;
      case 'mullion': support(kit, body); break;
      case 'iris': instrument(kit, body, add); break;
      case 'eastBench': benchEdge(kit, body); break;
      case 'sightglass': eastGlazing(kit, body); break;
      case 'reticle': orrery(kit, body, add); break;
      case 'planter': parterre(kit, root, body, arena.boxes); break;
      case 'herbarium': herbarium(kit, body); break;
    }
  }
  if (!parts.length) return;
  const geometry = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  root.add(new T.Mesh(geometry, new T.MeshStandardMaterial({ vertexColors: true, roughness: .48, metalness: .25 })));
}
