export const landmarkKinds = {
  arcWall: 1,
  arcFoot: 2,
  roof: 3,
  iris: 4,
  eastBench: 5,
  planter: 6,
  herbarium: 7,
  reticle: 8,
  sightglass: 9,
  irisFoot: 10,
  mullion: 11,
};

export const landmarkFinishes = {
  arcWall: 0x33474b,
  arcFoot: 0x35474a,
  roof: 0x344447,
  iris: 0x545754,
  eastBench: 0x907461,
  planter: 0x336a61,
  herbarium: 0x718476,
  reticle: 0x52666c,
  sightglass: 0x70685a,
  irisFoot: 0x57534c,
  mullion: 0x727d78,
};

export const landmarkPaint = `
  const vec3 ash = vec3(.115, .143, .144);
  const vec3 ceramic = vec3(.53, .55, .50);
  const vec3 copper = vec3(.36, .17, .086);

  vec3 portico(vec3 base, vec2 q, vec2 b, bool cap, float kind) {
    if (kind == 3. || cap) return base * .82;
    float height = q.y / b.y;
    float glaze = smoothstep(-.40, -.27, height);
    float weather = sin(12. * q.x + .26 * sin(q.y * 1.8)) * sin(q.x * 2.4 - q.y * .13);
    vec3 pane = mix(base * .34, vec3(.034, .131, .117), smoothstep(-.6, .9, height));
    pane += vec3(.046, .075, .081) * exp(-abs(q.y - .38 * q.x - .90 * b.y) * 2.1);
    vec3 stone = ash * (.72 + .10 * weather + .08 * sin(q.x * 1.7 + q.y * 2.));
    return mix(stone, pane * (1. + .11 * weather), glaze);
  }

  vec3 observatory(vec3 base, vec2 q, vec2 b, bool cap) {
    if (cap) {
      float margin = b.x - abs(q.x);
      float seam = abs(fract(q.y / 1.5 + .5) - .5) * 1.5;
      return mix(base * (1.20 - .18 * inside(seam - .021)), copper, linework(margin - .14, .025));
    }
    float level = q.y / b.y;
    vec3 frame = mix(base * .7, base * 1.35, smoothstep(.60, .75, level));
    frame = mix(frame, copper * .87, linework(level - .57, .025));
    return mix(frame, ash * .76, 1. - smoothstep(-.93, -.68, level));
  }

  vec3 sightglass(vec3 base, vec2 q, vec2 b, bool cap, bool broad) {
    if (cap) return base * 1.06;
    if (!broad) return base * .69;
    vec2 p = q / b;
    float field = exp(-1.25 * dot(p + vec2(.43, -.23), p + vec2(.43, -.23)));
    vec3 tint = mix(vec3(.021, .049, .066), vec3(.060, .166, .173), field);
    tint += vec3(.055, .077, .075) * exp(-abs(p.y - .32 + p.x * .58) * 7.);
    return tint * (.68 + .32 * smoothstep(-.99, -.59, p.y));
  }

  vec3 botanyBed(vec3 base, vec2 q, vec2 b, bool cap) {
    if (cap) {
      float inset = bevelRect(q, b * .87, .14);
      vec3 substrate = vec3(.026, .035, .024) * (.93 + .07 * sin(q.x * 4.9 + q.y * 2.5));
      return mix(base * 1.17, substrate, inside(inset));
    }
    float level = q.y / b.y;
    vec3 glaze = mix(base * .52, base * 1.45, smoothstep(-.65, .82, level));
    glaze = mix(glaze, copper * .72, linework(level - .72, .052));
    return mix(glaze, ash * .71, 1. - smoothstep(-.89, -.61, level));
  }

  float frond(vec2 p, float lean) {
    float reach = clamp((p.y + .73) * .63, 0., 1.);
    float offset = p.x - lean * reach * reach;
    float stem = inside(abs(offset) - .018);
    float level = min(abs(fract(p.y * 3.9 - offset * 1.6) - .5), abs(fract(p.y * 3.9 + offset * 1.9) - .5));
    float spread = .35 * sin(reach * 3.14159);
    float leaf = inside(abs(offset) - spread) * inside(level + .34 * abs(offset) - .16);
    return max(leaf, stem) * smoothstep(-.81, -.72, p.y) * (1. - smoothstep(.72, .80, p.y));
  }

  vec3 botanicalDisplay(vec3 base, vec2 q, vec2 b, bool cap, bool broad) {
    if (cap) return base;
    float glazing = bevelRect(q, b * vec2(.92, .76), .16);
    if (!broad) glazing = bevelRect(q, b * vec2(.56, .76), .07);
    vec2 p = q / b;
    float plants = max(frond(vec2((p.x + .39) * 1.85, p.y * 1.55), -.29),
      frond(vec2((p.x - .26) * 1.6, p.y * 1.39 + .16), .27));
    float lightwell = exp(-1.7 * dot(p + vec2(.10, .36), p + vec2(.10, .36)));
    vec3 light = mix(vec3(.024, .14, .108), vec3(.115, .47, .24), lightwell);
    light = mix(light, vec3(.017, .080, .042), plants * (broad ? .83 : .0));
    vec3 face = mix(base * .61, light, inside(glazing));
    face = mix(face, ceramic * .65, linework(glazing - .034, .025));
    return face;
  }

  vec3 enamelCasting(vec3 base, vec2 q, vec2 b, bool cap) {
    if (cap) return base;
    float edge = smoothstep(.91, .99, abs(q.x) / b.x);
    float bevel = smoothstep(-1., -.60, q.y / b.y);
    return mix(base * (.67 + .33 * bevel), ash, edge * .66);
  }

  vec3 landmark(vec3 base, vec2 face, vec2 halfFace, bool cap, float kind) {
    bool broad = halfFace.x >= min(span.x, span.z) * .5 + .01 || abs(span.x - span.z) < .02;
    if (kind <= 3.) return portico(base, face, halfFace, cap, kind);
    if (kind == 4. || kind == 8.) return enamelCasting(base, face, halfFace, cap);
    if (kind == 5.) return observatory(base, face, halfFace, cap);
    if (kind == 6.) return botanyBed(base, face, halfFace, cap);
    if (kind == 7.) return botanicalDisplay(base, face, halfFace, cap, broad);
    if (kind == 9.) return sightglass(base, face, halfFace, cap, broad);
    if (kind == 11.) return base * (cap ? .9 : .79 + .18 * smoothstep(-halfFace.x, halfFace.x, face.x));
    if (cap) return base * 1.15;
    return mix(base, copper, linework(face.y + halfFace.y * .38, .034));
  }
`;
