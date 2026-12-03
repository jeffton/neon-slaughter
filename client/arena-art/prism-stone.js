import * as T from 'three';
import { landmarkFinishes, landmarkKinds, landmarkPaint } from './prism-landmarks.js';

const finishes = {
  floor: 0x818e98,
  wall: 0x344e52,
  deck: 0x9eaea8,
  stair: 0xc6cfc6,
  ...landmarkFinishes,
};

const bayWidth = 8, panelHeight = 4.65, windowDrop = .39;
const windowWidth = 3.21, windowHeight = 1.94, windowCorner = .73;
const annexHalfWidth = 3.8, westAnnexZ = -8;

const wallShape = `
  float bevelRect(vec2 p, vec2 b, float r) {
    r=min(r,min(b.x,b.y));
    vec2 q=abs(p)-b+r;
    return length(max(q,0.))+min(max(q.x,q.y),0.)-r;
  }
  vec2 panelUV(vec3 p, vec2 dimensions) {
    float u=dimensions.x>dimensions.y?p.x:p.z;
    return vec2(mod(u+${bayWidth / 2}.,${bayWidth}.)-${bayWidth / 2}.,p.y-${panelHeight});
  }
  float displayWindow(vec2 uv) {
    return bevelRect(uv - vec2(0.,${windowDrop}), vec2(${windowWidth},${windowHeight}), ${windowCorner});
  }
`;

const annex = ({ x, z }) => `
  bool isAnnex(vec3 p) {
    return (p.z < -${z - .1} && abs(p.x)<${annexHalfWidth}) ||
      (p.x < -${x - .1} && abs(p.z - (${westAnnexZ}.))<${annexHalfWidth});
  }
`;

function annexOpening(bounds) {
  return (x, y, z, width, depth) => {
    if (Math.max(width, depth) <= 30) return false;
    if (!(z < -(bounds.z - .1) && Math.abs(x) < annexHalfWidth) &&
        !(x < -(bounds.x - .1) && Math.abs(z - westAnnexZ) < annexHalfWidth)) return false;
    const u = width > depth ? x : z;
    const qx = Math.abs(u - Math.floor((u + bayWidth / 2) / bayWidth) * bayWidth) - windowWidth + windowCorner;
    const qy = Math.abs(y - (panelHeight + windowDrop)) - windowHeight + windowCorner;
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) < windowCorner;
  };
}

const workshop = `
  varying vec3 worldPt, localPt, span;
  flat varying float finishKind;
  ${wallShape}
  float inside(float d){return 1.-smoothstep(-max(.003,fwidth(d)),max(.003,fwidth(d)),d);}
  float linework(float d,float w){return inside(abs(d)-w);}
  ${landmarkPaint}
`;

const paint = `
  vec3 p=worldPt;
  bool cap=abs(localPt.y)>.499;
  bool side=abs(localPt.x)>.499;
  vec2 q=cap?localPt.xz*span.xz:side?localPt.zy*span.zy:localPt.xy*span.xy;
  vec2 halfSize=(cap?span.xz:side?span.zy:span.xy)*.5;
  vec3 base=diffuseColor.rgb;
  if(finishKind>0.){
    base=landmark(base,q,halfSize,cap,finishKind);
  } else if(p.y<.004 && cap){
    vec2 uv=p.xz/vec2(2.5,3.2);uv.x+=mod(floor(uv.y),2.)*.5;
    vec2 edge=(.5-abs(fract(uv)-.5))*vec2(2.5,3.2);
    float groove=min(edge.x,edge.y);
    base*=.88+.10*fract(dot(floor(uv),vec2(.321,.123)))-.40*inside(groove-.016)+.09*linework(groove-.029,.009);
    float border=abs(max(abs(p.x),abs(p.z))-10.1);
    base*=1.-.35*inside(border-.15);
    base+=vec3(.12,.16,.11)*inside(border-.023);
    float race=abs(min(abs(p.x),abs(p.z))-1.57);
    float fade=1.-smoothstep(9.4,12.8,max(abs(p.x),abs(p.z)));
    base+=vec3(.008,.045,.022)*exp(-race*2.8)*fade;
    base+=vec3(.29,.52,.085)*inside(race-.036)*fade;
  } else if(max(span.x,span.z)>30. && !cap){
    float u=span.x>span.z?p.x:p.z;
    vec2 uv=panelUV(p,span.xz);
    float casing=bevelRect(uv,vec2(3.64,2.92),.54);
    float window=displayWindow(uv);
    base*=.76+.16*smoothstep(.0,3.,p.y);
    base=mix(base,vec3(.024,.045,.036),inside(casing));
    base+=vec3(.038,.061,.062)*linework(casing+.13,.055);
    base+=vec3(.033,.058,.057)*linework(window-.14,.082);
    vec2 glass=uv/vec2(3.2,1.94);
    float glow=exp(-2.5*dot(glass-vec2(-.48,.75),glass-vec2(-.48,.75)));
    float rib=abs(mod(uv.x+uv.y*.35,1.48)-.74);
    vec3 chamber=mix(vec3(.009,.035,.031),vec3(.024,.249,.136),glow+.16*smoothstep(-1.,1.,glass.y));
    chamber*=.58+.42*smoothstep(.08,.13,rib);
    chamber+=vec3(.036,.114,.050)*inside(abs(uv.y+.46+.19*uv.x)-.10);
    float bay=floor((u+4.)/8.);
    if(mod(abs(bay),2.)>.5){
      float louver=fract((uv.y+.14*uv.x)*1.75);
      chamber=mix(vec3(.018,.033,.032),vec3(.066,.109,.080),smoothstep(.08,.87,louver));
      chamber+=vec3(.074,.160,.043)*inside(abs(uv.x+1.88)-.045);
    }
    base=mix(base,chamber,inside(window));
    float sill=bevelRect(uv-vec2(.64,-2.35),vec2(2.24,.19),.10);
    base=mix(base,vec3(.050,.063,.058)*(1.+.58*step(.45,fract(uv.x*3.2))),inside(sill));
    base*=1.-.34*inside(abs(p.y-.83)-.035);
    if(isAnnex(p) && window<0.) discard;
  } else if(finishKind==-1. || finishKind==-2.){
    bool alongX=span.x<span.z;
    float transverse=cap?(alongX?q.y:q.x):q.x;
    float edge=max(span.x,span.z)*.5-abs(transverse);
    base*=cap?1.:.64;
    if(cap && finishKind==-1.){
      base+=vec3(.051,.14,.054)*exp(-abs(edge-.30)*5.);
      base=mix(base,vec3(.29,.50,.12),linework(edge-.27,.029));
    }
    if(cap){
      float downhill=alongX?sign(p.x):sign(p.z);
      float stepFront=(alongX?q.x:q.y)*downhill;
      float tread=linework(stepFront-.183,.032)*inside(.12-edge);
      vec3 nosing=finishKind==-2.?vec3(.35,.225,.143):vec3(.36,.43,.40);
      base=mix(base,nosing,tread);
    }
  } else if(finishKind==-3. && cap){
    float r=length(p.xz);
    base=mix(base,vec3(.042,.099,.067),inside(r-3.08));
    base+=vec3(.13,.15,.124)*linework(r-2.83,.055);
    base+=vec3(.31,.57,.095)*linework(r-2.52,.036);
    base+=vec3(.053,.162,.041)*exp(-abs(r-2.52)*2.);
    base*=1.-.46*inside(min(abs(p.x),abs(p.z))-.04);
  } else if(finishKind==-3.){
    base*=.66+.22*smoothstep(-halfSize.y,halfSize.y,q.y);
    base=mix(base,vec3(.38,.42,.40),linework(q.y-halfSize.y*.78,.035));
  }
  diffuseColor.rgb=base;
`;

function vaultDepth(bounds) {
  const material = new T.MeshDepthMaterial();
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 wallPoint; flat varying vec2 dimensions;')
      .replace('#include <project_vertex>', `
        #include <project_vertex>
        wallPoint = (instanceMatrix * vec4(transformed,1.)).xyz;
        dimensions = vec2(instanceMatrix[0].x,instanceMatrix[2].z);
      `);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `
        #include <common>
        varying vec3 wallPoint;
        flat varying vec2 dimensions;
        ${wallShape}${annex(bounds)}
      `)
      .replace('#include <clipping_planes_fragment>', `
        #include <clipping_planes_fragment>
        if (max(dimensions.x,dimensions.y)>30. && isAnnex(wallPoint) && displayWindow(panelUV(wallPoint,dimensions))<0.) discard;
      `);
  };
  return material;
}

export function vaultSurfaces(root, arena, bounds) {
  const geometry = new T.BoxGeometry();
  const bench = arena.boxes.find(({ mat }) => mat === 'eastBench');
  const stairKind = ({ x, w }) => bench && Math.abs(x - bench.x) < (w + bench.w) / 2 ? -2 : -1;
  const kind = box => box.mat === 'stair' ? stairKind(box) : box.mat === 'deck' ? -3 : landmarkKinds[box.mat] ?? 0;
  geometry.setAttribute('kind', new T.InstancedBufferAttribute(Float32Array.from(arena.boxes, kind), 1));
  const material = new T.MeshLambertMaterial();
  material.name = 'Prism vault surfaces';
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float kind; flat varying float finishKind; varying vec3 worldPt,localPt,span;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
      worldPt=(instanceMatrix*vec4(transformed,1.)).xyz;
      finishKind=kind;localPt=position;span=vec3(instanceMatrix[0].x,instanceMatrix[1].y,instanceMatrix[2].z);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + workshop + annex(bounds))
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + paint);
  };
  const mesh = new T.InstancedMesh(geometry, material, arena.boxes.length);
  mesh.customDepthMaterial = vaultDepth(bounds);
  mesh.userData.lightAperture = annexOpening(bounds);
  const t = new T.Object3D();
  arena.boxes.forEach((box, i) => {
    const { x, y, z, w, h, d, mat } = box;
    t.position.set(x, y, z);
    t.scale.set(w, h, d);
    t.updateMatrix();
    mesh.setMatrixAt(i, t.matrix);
    mesh.setColorAt(i, new T.Color(kind(box) === -2 ? 0xb99d81 : finishes[mat]));
  });
  root.add(mesh);
}
