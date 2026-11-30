import * as T from 'three';

const stoneColors = {
  floor: 0x71667d,
  wall: 0x57466a,
  deck: 0x9580a5,
  stair: 0xa493a6,
  pier: 0x72587f,
  case: 0x506c68,
  cargo: 0x725476,
  roof: 0x687271,
};

export function gardenStones(root, arena) {
  const mat = new T.MeshLambertMaterial();
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 gardenPoint;')
      .replace(
        '#include <project_vertex>',
        '#include <project_vertex>\ngardenPoint = (instanceMatrix * vec4(transformed,1.)).xyz;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
      varying vec3 gardenPoint;
      float feather(float value, float mid, float width) { return smoothstep(mid-width,mid+width,value); }
    `,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
      vec3 p=gardenPoint;
      vec2 q=p.xz+.38*sin(p.zx*.99)+.22*sin(p.zx*2.17+p.xz*.61);
      float grain=sin(q.x*1.3+q.y*.69)+.5*sin(q.x*2.1-q.y*1.72)+.24*sin(q.x*4.1+q.y*3.2);
      if(p.y<.012){
        float moss=feather(grain,.35,.42)*smoothstep(1.,5.,min(abs(p.x),abs(p.z)));
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.082,.175,.143),moss*.82);
        float ribbon=abs(sin(length(q*vec2(.91,1.05))*1.68+.28*grain));
        diffuseColor.rgb*=.88+.12*feather(ribbon,.16,.10)+.075*grain;
      }else if(abs(p.y-2.)<.015 && max(abs(p.x),abs(p.z))<5.){
        float r=length(p.xz), a=atan(p.x,abs(p.z)<.0001?.0001:p.z);
        float pool=1.-smoothstep(2.88,2.98,r);
        vec3 water=mix(vec3(.075,.17,.20),vec3(.22,.36,.35),.5+.5*sin(r*8.+.8*cos(a*6.)+.2*grain));
        diffuseColor.rgb=mix(diffuseColor.rgb,water,pool*.9);
        diffuseColor.rgb+=vec3(.20,.16,.23)*(1.-smoothstep(.03,.095,abs(r-3.15-.13*cos(8.*a))));
      }else if(abs(p.x)>=19.99 || abs(p.z)>=15.99){
        float u=abs(p.x)>=19.99?p.z:p.x;
        float bay=abs(fract(u/7.+.5)-.5)*2.;
        float arch=3.+3.8*sqrt(max(0.,1.-bay*bay));
        float recess=smoothstep(.10,.22,arch-p.y)*smoothstep(.1,.65,p.y)*(1.-smoothstep(.78,.91,bay));
        diffuseColor.rgb*=1.-.39*recess;
        diffuseColor.rgb+=vec3(.055,.038,.071)*(1.-smoothstep(.07,.19,abs(p.y-arch)));
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.040,.099,.091),.54*smoothstep(.2,1.,sin(u*.61+sin(p.y*.84))+p.y*.09));
      }else{
        float strata=sin(p.y*10.+.65*sin(p.x*1.9+p.z*.7)+.32*grain);
        diffuseColor.rgb*=.92+.12*feather(strata,-.55,.3)+.05*grain;
      }
    `,
      );
  };
  const mesh = new T.InstancedMesh(new T.BoxGeometry(), mat, arena.boxes.length);
  const t = new T.Object3D();
  arena.boxes.forEach(({ x, y, z, w, h, d, mat: kind }, i) => {
    t.position.set(x, y, z);
    t.scale.set(w, h, d);
    t.updateMatrix();
    mesh.setMatrixAt(i, t.matrix);
    mesh.setColorAt(i, new T.Color(stoneColors[kind]));
  });
  root.add(mesh);
}
