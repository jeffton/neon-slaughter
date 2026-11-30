import * as T from 'three';

const finishes = {
  floor: 0x818e98,
  wall: 0x344e52,
  deck: 0x9eaea8,
  stair: 0xc6cfc6,
  pier: 0x277457,
  roof: 0x617571,
  case: 0xb4a58e,
  cargo: 0xac9d88,
};

const workshop = `
  varying vec3 worldPt, localPt, span;
  varying float finishKind;
  float bevelRect(vec2 p, vec2 b, float r) {
    vec2 q=abs(p)-b+r;
    return length(max(q,0.))+min(max(q.x,q.y),0.)-r;
  }
  float inside(float d){return 1.-smoothstep(-max(.003,fwidth(d)),max(.003,fwidth(d)),d);}
  float linework(float d,float w){return inside(abs(d)-w);}
`;

const paint = bounds => `
  vec3 p=worldPt;
  vec2 q=abs(localPt.x)>.499?localPt.zy*span.zy:localPt.xy*span.xy;
  vec2 halfSize=abs(localPt.x)>.499?span.zy*.5:span.xy*.5;
  bool cap=abs(localPt.y)>.499;
  vec3 base=diffuseColor.rgb;
  if(p.y<.004 && cap){
    vec2 uv=p.xz/vec2(2.5,3.2);uv.x+=mod(floor(uv.y),2.)*.5;
    vec2 edge=(.5-abs(fract(uv)-.5))*vec2(2.5,3.2);
    float groove=min(edge.x,edge.y);
    base*=.88+.10*fract(dot(floor(uv),vec2(.321,.123)))-.40*inside(groove-.016)+.09*linework(groove-.029,.009);
    float border=abs(max(abs(p.x),abs(p.z))-10.1);
    base*=1.-.35*inside(border-.15);
    base+=vec3(.12,.16,.11)*inside(border-.023);
    float reflected=exp(-abs(abs(p.x)-${(bounds.x - 1).toFixed(2)})*.33)*exp(-abs(p.z-3.)*.11);
    base+=vec3(.041,.075,.051)*reflected;
    float race=abs(min(abs(p.x),abs(p.z))-1.57);
    float fade=1.-smoothstep(9.4,12.8,max(abs(p.x),abs(p.z)));
    base+=vec3(.008,.045,.022)*exp(-race*2.8)*fade;
    base+=vec3(.29,.52,.085)*inside(race-.036)*fade;
  } else if(max(span.x,span.z)>30. && !cap){
    float u=span.x>span.z?p.x:p.z;
    vec2 uv=vec2(mod(u+4.,8.)-4.,p.y-4.65);
    float casing=bevelRect(uv,vec2(3.64,2.92),.54);
    float window=bevelRect(uv+vec2(0.,-.39),vec2(3.21,1.94),.73);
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
    bool annex=(p.z < -${(bounds.z - 0.1).toFixed(2)} && abs(p.x)<3.8) || (p.x < -${(bounds.x - 0.1).toFixed(2)} && abs(p.z+8.)<3.8);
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
    if(annex && window<0.) discard;
  } else if(min(span.x,span.z)<.51 && max(span.x,span.z)<4. && span.y<=2.01){
    float rim=abs(abs(cap?(span.x<span.z?localPt.z*span.z:localPt.x*span.x):q.x)-1.53);
    base*=cap?1.:.57;
    base+=vec3(.064,.22,.063)*exp(-rim*3.5);
    if(cap)base+=vec3(.27,.50,.078)*inside(rim-.046);
  } else if(!cap && (finishKind==1. || finishKind==2.)){
    vec2 inset=max(halfSize-vec2(.12,.11),vec2(.05));
    float face=bevelRect(q,inset,min(.15,.26*inset.y));
    float foot=smoothstep(-halfSize.y+.1,-halfSize.y+.18,q.y);
    base*=mix(.30,.69+.31*inside(face),foot);
    if(finishKind==1.){
      float grip=bevelRect(q-vec2(0.,inset.y*.53),vec2(min(.39,inset.x*.47),.072),.043);
      base=mix(base,vec3(.034,.043,.044),inside(grip));
      float clasp=bevelRect(vec2(abs(q.x)-inset.x*.8,q.y+inset.y*.48),vec2(.063,.12),.018);
      base=mix(base,vec3(.22,.21,.16),inside(clasp));
    }else{
      float seam=abs(mod(q.x+.94,1.88)-.94);
      base*=1.-.34*inside(seam-.019);
    }
  } else if(!cap && span.y>.42){
    vec2 inner=max(halfSize-vec2(.095,.09),vec2(.06));
    float panel=bevelRect(q,inner,min(.23,inner.y*.38));
    base*=.67+.32*inside(panel);
    base*=1.-.64*linework(panel+.052,.025);
    base+=vec3(.064,.075,.065)*linework(panel+.095,.020);
    float aperture=bevelRect(q,inner*vec2(.74,.58),min(inner.y*.26,.28));
    vec3 glazed=mix(vec3(.019,.046,.032),vec3(.061,.156,.092),smoothstep(-.6,.4,q.y));
    glazed+=vec3(.038,.089,.043)*exp(-abs(q.y+.18*q.x)*6.);
    base=mix(base,glazed,.48*inside(aperture));
    base+=vec3(.12,.145,.116)*linework(aperture-.042,.026);
    float latch=bevelRect(abs(q)-inner*vec2(.83,.74),vec2(.067,.035),.012);
    base+=vec3(.20,.19,.14)*inside(latch);
  } else if(cap && abs(p.y-2.)<.015 && max(abs(p.x),abs(p.z))<5.01){
    float r=length(p.xz);
    base=mix(base,vec3(.042,.099,.067),inside(r-3.08));
    base+=vec3(.13,.15,.124)*linework(r-2.83,.055);
    base+=vec3(.31,.57,.095)*linework(r-2.52,.036);
    base+=vec3(.053,.162,.041)*exp(-abs(r-2.52)*2.);
    base*=1.-.46*inside(min(abs(p.x),abs(p.z))-.04);
  }
  diffuseColor.rgb=base;
`;

export function vaultSurfaces(root, arena, bounds) {
  const geometry = new T.BoxGeometry();
  const kinds = { case: 1, cargo: 1, deck: 2 };
  geometry.setAttribute('kind', new T.InstancedBufferAttribute(
    Float32Array.from(arena.boxes, ({ mat }) => kinds[mat] ?? 0), 1,
  ));
  const material = new T.MeshLambertMaterial();
  material.name = 'Prism vault surfaces';
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float kind; varying float finishKind; varying vec3 worldPt,localPt,span;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
      worldPt=(instanceMatrix*vec4(transformed,1.)).xyz;
      finishKind=kind;localPt=position;span=vec3(instanceMatrix[0].x,instanceMatrix[1].y,instanceMatrix[2].z);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + workshop)
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + paint(bounds));
  };
  const mesh = new T.InstancedMesh(geometry, material, arena.boxes.length);
  mesh.userData.arenaContact = true;
  const t = new T.Object3D();
  arena.boxes.forEach(({ x, y, z, w, h, d, mat }, i) => {
    t.position.set(x, y, z);
    t.scale.set(w, h, d);
    t.updateMatrix();
    mesh.setMatrixAt(i, t.matrix);
    mesh.setColorAt(i, new T.Color(finishes[mat]));
  });
  root.add(mesh);
}
