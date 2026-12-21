import * as THREE from 'three';
import { mulberry32 } from '../core/random.js';
import * as shader from '../shaders/anaconda.js';
import { CAST, LAP, castCoil, orbitDistance } from './serpentPath.js';

const { smoothstep } = THREE.MathUtils;
const TAU = Math.PI * 2;

function arrival(u) {
  const target = Math.max(0,LAP*u-.83);
  let lo = CAST.start, hi = CAST.lap;
  for (let i=0;i<10;i++) {
    const mid=(lo+hi)*.5;
    if (orbitDistance(mid) < target) lo=mid;
    else hi=mid;
  }
  return hi;
}

// An open cut with sloping broken lips. Dark loam in the middle, a
// crumbling raised edge on either side and a soft contact shadow.
function faults(random) {
  const xyz = [], uv = [], faces = [], lift = [];
  const banks = [-1, -.68, -.54, -.38, -.25, 0, .25, .38, .54, .68, 1];
  function row(x,z,dx,dz,width,time,previous) {
    const base = xyz.length / 3;
    const left = .52 + random() * .89, right = .52 + random() * .89;
    for (const side of banks) {
      const w = width * (side < 0 ? left : right);
      const offset = w * side;
      xyz.push(x + dx * offset, .022, z + dz * offset);
      uv.push(side, time);
      const slope = Math.max(0, 1 - Math.abs(Math.abs(side) - .48) * 4.3);
      lift.push(w * slope * (.28 + .29 * random()));
    }
    if (previous !== undefined) {
      for (let i=0; i<banks.length-1; i++) {
        const a=previous+i, b=base+i;
        faces.push(a,b,a+1, a+1,b,b+1);
      }
    }
    return base;
  }
  function branch(x,z,heading,width,count,delay,split) {
    let prev;
    for (let i=0; i<=count; i++) {
      const angle = heading + (random()-.5)*1.35;
      const w = width*(1-i/count)*(.68+random()*.6);
      const t = delay + i*.018;
      // Remember the previous row explicitly. A fork inserts vertices
      // of its own and must never steal triangles from the main cut.
      prev = row(x,z,Math.sin(angle),-Math.cos(angle),w,t,prev);
      if (split && (i===3 || i===8)) {
        branch(x,z,angle+(random()>.5 ? 1 : -1)*.92,w*.63,6,t,false);
      }
      const stride=(split ? .109 : .062) * (.76+random()*.6);
      x+=Math.cos(angle)*stride;
      z+=Math.sin(angle)*stride;
    }
  }

  // A single wider breach, then smaller branches part in front of
  // the travelling nose. Invert the eased lap once when building.
  let previous;
  const p = new THREE.Vector3(), q = new THREE.Vector3();
  for (let i=0; i<=96; i++) {
    const u=i/96;
    castCoil(0,p,LAP*u);
    castCoil(0,q,LAP*u+.05);
    const angle=Math.atan2(q.z-p.z,q.x-p.x);
    const entry=1-smoothstep(Math.min(u,1-u),.01,.09);
    const t=entry>.05 ? .045 : arrival(u)-.14;
    const x=p.x+(random()-.5)*.047, z=p.z+(random()-.5)*.047;
    const width=(.125+random()*.067)+.32*entry;
    previous=row(x,z,Math.sin(angle),-Math.cos(angle),width,t,previous);
    if (i%5===1) branch(x,z,angle+(i%10===1 ? -1.4 : 1.4),.065,7,t+.05,true);
  }
  castCoil(0,p,0);
  for (let i=0;i<9;i++) branch(p.x,p.z,i*TAU/9,.15,8+i%5,.035+random()*.1,true);
  for(let i=0;i<4;i++) branch(-.06,-.55,i*TAU/4+random()*.78,.063,6+i%3,.08+random()*.15,true);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(xyz,3));
  geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geo.setAttribute('lift',new THREE.Float32BufferAttribute(lift,1));
  geo.setIndex(faces);
  return geo;
}

const faultVertex = /* glsl */`
attribute float lift;
uniform float uAge, uFade;
varying vec2 vMark, vGround;
varying float vLift;
void main(){
  vMark=uv;
  vGround=position.xz;
  float t=uAge-uv.y;
  float open=smoothstep(0.,.19,t);
  vLift=lift*open*uFade*(.36+.79*exp(-abs(t-.27)*3.));
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position+vec3(0.,vLift,0.),1.);
}
`;
const faultFragment = /* glsl */`
uniform float uAge,uFade;
uniform sampler2D uNoise;
varying vec2 vMark,vGround;
varying float vLift;
void main(){
  float t=uAge-vMark.y;
  if(t<0.) discard;
  float grit=texture2D(uNoise,vGround*2.41).r;
  float coarse=texture2D(uNoise,vGround*.21).g;
  float open=smoothstep(0.,.22,t);
  float d=abs(vMark.x+.39*(grit-.5))+(1.-open)*.32;
  float slit=1.-smoothstep(.218,.31,d);
  float dust=1.-smoothstep(.47,.98,d+.24*(coarse-.5)+.25*(grit-.5));
  vec3 dirt=mix(vec3(.038,.013,.005),vec3(.24,.127,.042),clamp(vLift*7.+grit*.58,0.,1.));
  vec3 col=mix(dirt,vec3(.022,.009,.002),slit)*(.48+.63*coarse+.53*grit);
  col+=vec3(.35,.21,.046)*grit*(1.-smoothstep(.018,.137,abs(d-.365)));
  float flash=exp(-abs(t-.11)*12.)+.39*exp(-abs(uAge-${CAST.strike}+vMark.y*.14)*16.);
  col+=vec3(2.18,.77,.054)*flash*slit*(.38+grit);
  gl_FragColor=vec4(col,uFade*dust*open);
}
`;

// Clip each patch of turf against nearby sites. Adjacent slabs share
// the same broken outline. Their recessed edges form real sidewalls, so
// the rupture reads at both ground level and from above.
function brokenTurf(low) {
  const rand=mulberry32(45019);
  const step=low ? .31 : .255;
  const sites=[], xyz=[], data=[], indices=[];
  const path=Array.from({length:96},(_,i)=>castCoil(0,new THREE.Vector3(),LAP*i/96));
  for(let i=-11;i<=11;i++) for(let j=-11;j<=11;j++){
    sites.push({x:(i+.94*(rand()-.5))*step,z:(j+.94*(rand()-.5))*step-.91});
  }
  for (const site of sites) {
    const {x,z}=site;
    let dist=Infinity, along=0;
    for(let i=0;i<path.length;i++){
      const d=(path[i].x-x)**2+(path[i].z-z)**2;
      if(d<dist){ dist=d; along=i/96; }
    }
    const lip=Math.hypot(x-path[0].x,z-path[0].z);
    const near=1-smoothstep(lip,.27,.91);
    const lane=1-smoothstep(Math.sqrt(dist),.14,.52+.20*rand());
    const power=Math.max(near,lane);
    if(power<.08) continue;

    const r=1.2*step;
    let cell=[[-r,-r],[r,-r],[r,r],[-r,r]];
    for(const other of sites) {
      if(other===site) continue;
      const dx=other.x-x, dz=other.z-z, limit=.5*(dx*dx+dz*dz);
      if(limit>4*step*step) continue;
      const clipped=[];
      let a=cell[cell.length-1], h=a[0]*dx+a[1]*dz-limit;
      for(const b of cell) {
        const k=b[0]*dx+b[1]*dz-limit;
        if((k<0)!==(h<0)){
          const t=h/(h-k);
          clipped.push([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]);
        }
        if(k<=0) clipped.push(b);
        h=k; a=b;
      }
      cell=clipped;
    }
    const time=(near>.1 ? .025+.15*lip : arrival(along)-.19)+.083*rand();
    const height=(.038+.051*rand())*power+near*.138*rand();
    const tilt=(rand()-.5)*.72;
    const tint=.74+.41*rand();
    const center=xyz.length/3;
    xyz.push(x,.014+height,z);
    data.push(time,power,1,tint);
    for (const [a,b] of cell) {
      const y=height*(1+tilt*a/step+.30*rand());
      for(const [s,l,shade] of [[.81,.97,1],[.929,.69,.57],[.95,0,.14],[1.01,0,0]]) {
        xyz.push(x+a*s,.011+l*y,z+b*s);
        data.push(time,power,shade,tint);
      }
    }
    for(let i=0;i<cell.length;i++){
      const a=center+1+i*4, b=center+1+((i+1)%cell.length)*4;
      indices.push(center,b,a);
      for(let j=0;j<3;j++) indices.push(a+j,b+j,a+j+1,b+j,b+j+1,a+j+1);
    }
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(xyz,3));
  g.setAttribute('aSlab',new THREE.Float32BufferAttribute(data,4));
  g.setIndex(indices);
  return g;
}

const slabVertex=/* glsl */`
attribute vec4 aSlab;
uniform float uAge,uFade;
varying vec4 vSlab;
varying vec3 vEarth;
void main(){
  float t=uAge-aSlab.x;
  float open=smoothstep(0.,.19,t);
  float hit=exp(-abs(t-.23)*5.);
  vSlab=vec4(t,open*aSlab.y*uFade,aSlab.zw);
  vEarth=position;
  vEarth.y*=open*uFade*(.63+hit*.89);
  gl_Position=projectionMatrix*modelViewMatrix*vec4(vEarth,1.);
}
`;

const slabFragment=/* glsl */`
uniform sampler2D uNoise;
varying vec4 vSlab;
varying vec3 vEarth;
void main(){
  if(vSlab.y<.01) discard;
  vec3 fine=texture2D(uNoise,vEarth.xz*2.48).rgb;
  vec3 clay=texture2D(uNoise,vEarth.xz*.64).rgb;
  float edge=clamp(vSlab.z+.34*(fine.g-.5)+.28*(clay.b-.5),0.,1.);
  vec3 n=normalize(cross(dFdx(vEarth),dFdy(vEarth)));
  float light=.55+.55*abs(dot(n,normalize(vec3(.47,.81,-.34))));
  float mineral=smoothstep(.28,.77,.63*fine.r+.37*clay.b);
  vec3 soil=mix(vec3(.092,.041,.016),vec3(.335,.199,.079),mineral);
  soil=mix(soil,vec3(.24,.23,.045),smoothstep(.59,.83,clay.r)*edge);
  soil*=light*vSlab.w*(.72+.65*fine.b);
  vec3 col=mix(vec3(.019,.007,.003),soil,smoothstep(.07,.88,edge));
  col+=vec3(.19,.098,.025)*(1.-smoothstep(.04,.22,abs(edge-.74)))*fine.g;
  float flash=exp(-abs(vSlab.x-.29)*3.6);
  col+=vec3(2.58,.92,.08)*flash*(1.-smoothstep(.04,.42,edge))*(.12+1.48*fine.r);
  gl_FragColor=vec4(col,vSlab.y*.95);
}
`;

// Both launches and impacts reuse the same rock geometry. Each burst
// is fixed in pitch space and follows gravity independently of the ball.
function debris(parent, count, random, collision) {
  const rock = new THREE.IcosahedronGeometry(1,0);
  const clods = new THREE.InstancedMesh(rock, new THREE.MeshStandardMaterial({
    flatShading:true, roughness:.98,
  }), count);
  clods.frustumCulled=false;
  clods.name = collision ? 'impact-clods' : 'cast-clods';
  const seed = Array.from({length:count}, (_,i) => {
    const u=i/count;
    const a=random()*TAU;
    const breach = i%2===0;
    const start = collision ? new THREE.Vector3() : castCoil(0,new THREE.Vector3(),breach ? 0 : u*LAP);
    const speed=collision ? 1.2+random()*3.1 : .29+random()*.92;
    const r=collision ? .04+random()*.21 : .12+random()*.17;
    start.x+=Math.cos(a)*r;
    start.z+=Math.sin(a)*r;
    if (collision) start.z-=.28;
    clods.setColorAt(i,new THREE.Color().setHSL(.05+random()*.048,.42+random()*.36,.085+random()*.21));
    return {
      start, delay:collision ? .065*random() : (breach ? .17 : arrival(u)-.04)+.15*random(),
      dx:Math.cos(a)*speed, dz:Math.sin(a)*speed-(collision ? 1.25 : 0),
      h:collision ? 1.6+random()*4.2 : (breach ? 1.72+random()*3.29 : .73+random()*2.61),
      size:(collision ? .039 : .081)*(.22+random()**2),
    };
  });
  parent.add(clods);
  const frame = new THREE.Object3D();
  return (age,fade) => {
    for (let i=0; i<count; i++) {
      const {start,delay,dx,dz,h,size}=seed[i];
      const t=Math.max(0,age-delay);
      const fall=t-h/4.9;
      const bounce=Math.min(Math.max(0,fall),h*.27/4.9);
      const y=fall<0 ? t*(h-4.9*t) : bounce*(h*.27-4.9*bounce);
      const drift=Math.min(t,h/4.9)+.42*bounce;
      const spin=drift*6;
      frame.position.set(start.x+dx*drift,y+.027+size*.2,start.z+dz*drift);
      frame.rotation.set(i+spin,spin*1.6,i*3+spin*.72);
      const s=size*smoothstep(t,0,.038)*fade;
      frame.scale.set(s,s*.62,s*(1.2+.28*Math.sin(i)));
      frame.updateMatrix();
      clods.setMatrixAt(i,frame.matrix);
    }
    clods.instanceMatrix.needsUpdate=true;
  };
}

export function createRupture(scene,low,shared) {
  const mark=new THREE.Group();
  mark.name='anaconda-fracture';
  mark.visible=false;
  scene.add(mark);
  const random=mulberry32(1797);
  const uniforms={uAge:{value:0}, uFade:{value:0}, uNoise:shared.uNoise};
  const plates=new THREE.Mesh(brokenTurf(low),new THREE.ShaderMaterial({
    uniforms,vertexShader:slabVertex,fragmentShader:slabFragment,
    transparent:true,side:THREE.DoubleSide,forceSinglePass:true,
  }));
  plates.name='anaconda-turf';
  mark.add(plates);
  const cracks=new THREE.Mesh(faults(random),new THREE.ShaderMaterial({
    uniforms,vertexShader:faultVertex,fragmentShader:faultFragment,
    transparent:true,depthWrite:true,side:THREE.DoubleSide,forceSinglePass:true,
  }));
  cracks.renderOrder=1;
  mark.add(cracks);
  const throwSoil=debris(mark,low ? 58 : 112,random,false);
  let casting=false;
  return (shot,cast) => {
    const wind=shot.stage==='windup';
    if (wind && !casting) {
      mark.position.copy(shot.castOrigin).setY(0);
      mark.rotation.y=Math.atan2(shot.dir.x,shot.dir.z);
    }
    casting=wind;
    const release=shot.flightTime+(shot.stage==='outro' ? shot.age : 0);
    const fade=1-smoothstep(release,.24,1.24);
    mark.visible=shot.stage!=='idle' && (shot.stage!=='outro' || shot.flightTime>0) && fade>0;
    if (!mark.visible) return;
    const age=cast+release;
    uniforms.uAge.value=age;
    uniforms.uFade.value=fade;
    throwSoil(age,fade);
  };
}

// Leave a world-space groove where the neck actually crossed the pitch.
// Store stations by distance, so slow motion, holds and the frame rate
// cannot affect the width or density of the trace.
export function createFurrow(scene,low,shared) {
  const step=low ? .22 : .14;
  const rows=Math.ceil(44/step);
  const geometry=new THREE.BufferGeometry(), sod=new THREE.BufferGeometry();
  const indices=[];
  for(let i=0;i<rows-1;i++) {
    const k=2*i;
    indices.push(k,k+2,k+1,k+1,k+2,k+3);
  }
  geometry.setIndex(indices);
  function channel(name,size) {
    const a=new THREE.BufferAttribute(new Float32Array(rows*2*size),size);
    a.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute(name,a);
    sod.setAttribute(name,a);
    return a;
  }
  const position=channel('position',3), uv=channel('uv',2), born=channel('born',1);
  // Share the edge samples with the flying turf. The outward normal at
  // emission stays fixed even when the head turns back across the wake.
  const outward=new THREE.BufferAttribute(new Float32Array(rows*2*2),2);
  sod.setAttribute('outward',outward.setUsage(THREE.DynamicDrawUsage));
  const uniforms={ uAge:{value:0}, uNoise:shared.uNoise, uPixels:{value:1}, uFade:{value:1} };
  const strip=new THREE.Mesh(geometry,new THREE.ShaderMaterial({
    uniforms,vertexShader:shader.furrowVertex,fragmentShader:shader.furrowFragment,
    transparent:true,depthWrite:false,side:THREE.DoubleSide,forceSinglePass:true,
  }));
  const flecks=new THREE.Points(sod,new THREE.ShaderMaterial({
    uniforms,vertexShader:shader.sodVertex,fragmentShader:shader.sodFragment,
    transparent:true,depthWrite:false,
  }));
  const dust=new THREE.Points(sod,new THREE.ShaderMaterial({
    uniforms:{...uniforms, uSpacing:{value:step}},
    vertexShader:shader.wakeVertex,fragmentShader:shader.wakeFragment,
    transparent:true,depthWrite:false,
  }));
  dust.name='anaconda-trail-dust';
  dust.renderOrder=3;
  dust.frustumCulled=false;
  strip.add(flecks,dust);
  strip.name='anaconda-furrow';
  strip.frustumCulled=flecks.frustumCulled=false;
  strip.visible=false;
  strip.renderOrder=1;
  flecks.renderOrder=4;
  scene.add(strip);

  let count=0, distance=0, last=-1;
  const prev=new THREE.Vector3();
  const stamp={radius:.58,strength:1,outward:1.8};
  return (shot,pixels,neck,stamps) => {
    if(!neck || shot.stage==='windup') {
      count=distance=0;
      last=-1;
      strip.visible=false;
      return;
    }
    const exit=shot.stage==='outro';
    const now=shot.flightTime+(exit ? shot.age : 0);
    uniforms.uAge.value=now;
    uniforms.uPixels.value=pixels;
    uniforms.uFade.value=exit ? 1-smoothstep(shot.age,.25,.90) : 1;
    const span=neck.distanceTo(prev);
    if(last>=0 && span>.001 && count<rows && !exit) {
      const dx=(neck.x-prev.x)/span, dz=(neck.z-prev.z)/span;
      // One swept footprint presses the grass across the full step,
      // even if a low frame rate moves the head two metres at once.
      stamp.x=neck.x; stamp.z=neck.z;
      stamp.dx=dx; stamp.dz=dz; stamp.span=span;
      stamps?.push(stamp);
      const old=count;
      while(count<rows && count*step<=distance+span) {
        const d=count*step-distance;
        const x=prev.x+dx*d, z=prev.z+dz*d;
        const time=last+(now-last)*d/span;
        for(let side=0;side<2;side++){
          const j=count*2+side, sign=2*side-1;
          const w=sign*(.468+.044*Math.sin(count*.77+side));
          position.setXYZ(j,x+dz*w,.036,z-dx*w);
          outward.setXY(j,sign*dz,-sign*dx);
          uv.setXY(j,sign,count*step);
          born.setX(j,time);
        }
        count++;
      }
      distance+=span;
      if(count>old) {
        geometry.setDrawRange(0,(count-1)*6);
        sod.setDrawRange(0,count*2);
        position.needsUpdate=uv.needsUpdate=born.needsUpdate=outward.needsUpdate=true;
      }
    }
    prev.copy(neck);
    last=now;
    strip.visible=count>1;
    dust.visible=count>1 && now-born.getX(count*2-1)<.94;
  };
}

// A glove hit and a subsequent net hit can overlap. Keep their clocks
// and anchors separate, and never parent either burst to the projectile.
export function createEarthImpact(scene,low) {
  const random=mulberry32(3711);
  const pools=['glove','ground'].map(kind => {
    const root=new THREE.Group();
    root.name='anaconda-impact-'+kind;
    root.visible=false;
    scene.add(root);
    const throwSoil=debris(root,low ? 26 : 54,random,true);
    const wave=new THREE.Mesh(new THREE.RingGeometry(.66,1,48),new THREE.ShaderMaterial({
      uniforms:{uAge:{value:0}},
      vertexShader:`
        varying vec2 vP;
        void main(){
          vP=position.xy;
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        }
      `,
      fragmentShader:`
        varying vec2 vP;
        uniform float uAge;
        void main(){
          float a=atan(vP.y,vP.x);
          float r=length(vP)-.85+.035*sin(8.*a)+.012*sin(21.*a);
          float b=1.-smoothstep(.008,.12,abs(r));
          float streak=.62+.38*cos(19.*a+sin(13.*a));
          gl_FragColor=vec4(1.6,.86,.26,b*streak*(1.-smoothstep(.015,.28,uAge)));
        }
      `,
      transparent:true,blending:THREE.AdditiveBlending,depthWrite:false,side:THREE.DoubleSide,forceSinglePass:true,
    }));
    wave.rotation.x=-Math.PI/2;
    wave.position.y=.097;
    wave.renderOrder=5;
    root.add(wave);
    return {root,throwSoil,wave,stamp:null};
  });
  return shot => {
    const exit=shot.stage==='outro';
    const time=shot.flightTime+(exit ? shot.age : 0);
    for (let i=0; i<pools.length; i++) {
      const pool=pools[i];
      const {root,throwSoil,wave}=pool;
      if (shot.stage==='idle' || shot.stage==='windup') pool.stamp=null;
      const hit=i===0 ? shot.clash?.point
        : exit && shot.flightTime>0 && (!shot.clash || shot.clash.through) ? shot.position : null;
      if (pool.stamp===null && hit) {
        pool.stamp=time;
        root.position.copy(hit).setY(0);
        root.rotation.y=Math.atan2(shot.dir.x,shot.dir.z);
      }
      const t=time-pool.stamp;
      root.visible=pool.stamp!==null && t<1;
      if (!root.visible) continue;
      throwSoil(t,1-smoothstep(t,.28,.69));
      wave.material.uniforms.uAge.value=t;
      wave.visible=t<.38;
      wave.scale.setScalar(.19+2.05*(1-Math.exp(-t*7)));
    }
  };
}
