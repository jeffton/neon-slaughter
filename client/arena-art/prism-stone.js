import * as T from 'three';

const finishes = {
  floor: 0x59596c,
  wall: 0x686074,
  deck: 0x90869b,
  stair: 0x9387a4,
  pier: 0x545674,
  roof: 0x706c7f,
  case: 0x79788d,
  cargo: 0x70647d,
};

const workshop = `
  varying vec3 worldPt, localPt, span;
  float bevelRect(vec2 p, vec2 b, float r) {
    vec2 q=abs(p)-b+r;
    return length(max(q,0.))+min(max(q.x,q.y),0.)-r;
  }
  float inside(float d){return 1.-smoothstep(-max(.003,fwidth(d)),max(.003,fwidth(d)),d);}
  float linework(float d,float w){return inside(abs(d)-w);}
`;

const paint = `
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
    base+=vec3(.13,.11,.17)*inside(border-.023);
    float reflected=exp(-abs(abs(p.x)-19.)*.33)*exp(-abs(p.z-3.)*.11);
    base+=vec3(.035,.050,.094)*reflected;
    float race=abs(min(abs(p.x),abs(p.z))-1.57);
    float fade=1.-smoothstep(9.4,12.8,max(abs(p.x),abs(p.z)));
    base+=vec3(.136,.025,.27)*exp(-race*1.25)*fade;
    base+=vec3(.33,.067,.56)*inside(race-.036)*fade;
  } else if(max(span.x,span.z)>30. && !cap){
    float u=span.x>span.z?p.x:p.z;
    vec2 uv=vec2(mod(u+4.,8.)-4.,p.y-4.65);
    float casing=bevelRect(uv,vec2(3.64,2.92),.54);
    float window=bevelRect(uv+vec2(0.,-.39),vec2(3.21,1.94),.73);
    base*=.76+.16*smoothstep(.0,3.,p.y);
    base=mix(base,vec3(.039,.039,.066),inside(casing));
    base+=vec3(.11,.095,.13)*linework(casing+.13,.055);
    base+=vec3(.073,.078,.100)*linework(window-.14,.082);
    vec2 glass=uv/vec2(3.2,1.94);
    float glow=exp(-2.5*dot(glass-vec2(-.48,.75),glass-vec2(-.48,.75)));
    float rib=abs(mod(uv.x+uv.y*.35,1.48)-.74);
    vec3 chamber=mix(vec3(.021,.028,.056),vec3(.11,.22,.26),glow+.16*smoothstep(-1.,1.,glass.y));
    chamber*=.58+.42*smoothstep(.08,.13,rib);
    chamber+=vec3(.065,.058,.13)*inside(abs(uv.y+.46+.19*uv.x)-.10);
    bool annex=(p.z < -15.9 && abs(p.x)<3.8) || (p.x < -19.9 && abs(p.z+8.)<3.8);
    if(annex && window<0.) discard;
    float bay=floor((u+4.)/8.);
    if(mod(abs(bay),2.)>.5){
      float louver=fract((uv.y+.14*uv.x)*1.75);
      chamber=mix(vec3(.024,.027,.048),vec3(.092,.082,.125),smoothstep(.08,.87,louver));
      chamber+=vec3(.11,.029,.17)*inside(abs(uv.x+1.88)-.045);
    }
    base=mix(base,chamber,inside(window));
    float sill=bevelRect(uv-vec2(.64,-2.35),vec2(2.24,.19),.10);
    base=mix(base,vec3(.055,.058,.070)*(1.+.58*step(.45,fract(uv.x*3.2))),inside(sill));
    base*=1.-.34*inside(abs(p.y-.83)-.035);
  } else if(min(span.x,span.z)<.51 && max(span.x,span.z)<4. && span.y<=2.01){
    float rim=abs(abs(cap?(span.x<span.z?localPt.z*span.z:localPt.x*span.x):q.x)-1.53);
    base*=cap?1.:.57;
    base+=vec3(.19,.038,.37)*exp(-rim*3.5);
    if(cap)base+=vec3(.31,.07,.51)*inside(rim-.046);
  } else if(!cap && span.y>.42){
    vec2 inner=max(halfSize-vec2(.095,.09),vec2(.06));
    float panel=bevelRect(q,inner,min(.23,inner.y*.38));
    base*=.67+.32*inside(panel);
    base*=1.-.64*linework(panel+.052,.025);
    base+=vec3(.065,.062,.076)*linework(panel+.095,.020);
    float aperture=bevelRect(q,inner*vec2(.74,.58),min(inner.y*.26,.28));
    vec3 glazed=mix(vec3(.036,.040,.069),vec3(.117,.127,.175),smoothstep(-.6,.4,q.y));
    glazed+=vec3(.061,.027,.09)*exp(-abs(q.y+.18*q.x)*6.);
    base=mix(base,glazed,inside(aperture));
    base+=vec3(.13,.11,.14)*linework(aperture-.042,.026);
    float latch=bevelRect(abs(q)-inner*vec2(.83,.74),vec2(.067,.035),.012);
    base+=vec3(.19,.15,.18)*inside(latch);
  } else if(cap && abs(p.y-2.)<.015 && max(abs(p.x),abs(p.z))<5.01){
    float r=length(p.xz);
    base=mix(base,vec3(.065,.085,.119),inside(r-3.08));
    base+=vec3(.12,.13,.16)*linework(r-2.83,.055);
    base+=vec3(.42,.11,.63)*linework(r-2.52,.036);
    base+=vec3(.12,.027,.24)*exp(-abs(r-2.52)*2.);
    base*=1.-.46*inside(min(abs(p.x),abs(p.z))-.04);
  }
  diffuseColor.rgb=base;
`;

export function vaultSurfaces(root, arena) {
  const material = new T.MeshLambertMaterial();
  material.name = 'Prism vault surfaces';
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 worldPt,localPt,span;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
      worldPt=(instanceMatrix*vec4(transformed,1.)).xyz;
      localPt=position;span=vec3(instanceMatrix[0].x,instanceMatrix[1].y,instanceMatrix[2].z);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + workshop)
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + paint);
  };
  const mesh = new T.InstancedMesh(new T.BoxGeometry(), material, arena.boxes.length);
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
