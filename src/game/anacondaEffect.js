import * as THREE from 'three';
import { mulberry32 } from '../core/random.js';
import { BODY_LENGTH, HEAD_SCALE, NAPE, CAST, castHead, castCoil, orbitDistance, SerpentPath } from './serpentPath.js';
import { createRupture, createEarthImpact, createFurrow } from './anacondaGround.js';
import { createAnacondaContact } from './anacondaContact.js';
import * as shader from '../shaders/anaconda.js';

const { smoothstep, lerp } = THREE.MathUtils;
const TAU = 2 * Math.PI;

// A ring at each spine sample, with a duplicate seam for continuous UVs.
// The head and the travelling body share the same circumferential UVs.
function loft(segments, sides) {
  const g = new THREE.BufferGeometry();
  const count = (segments + 1) * (sides + 1);
  const uv = new THREE.BufferAttribute(new Float32Array(count * 2), 2);
  const indices = [];
  for (let i = 0; i <= segments; i++) {
    for (let j = 0; j <= sides; j++) {
      const k = i * (sides + 1) + j, b = k + sides + 1;
      uv.setXY(k, j / sides, i / segments);
      if (i < segments && j < sides) indices.push(k, b, k + 1, b, b + 1, k + 1);
    }
  }
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  g.setAttribute('uv', uv);
  g.setIndex(indices);
  return g;
}

function skull(rows) {
  const g = loft(rows.length - 1, 24);
  rows.forEach(([z, y, width, height], i) => {
    for (let j = 0; j <= 24; j++) {
      const angle = TAU * j / 24;
      g.attributes.position.setXYZ(i * 25 + j, Math.sin(angle) * width, y + Math.cos(angle) * height, z);
    }
  });
  g.computeVertexNormals();
  // Head rows run from the nose toward the tail.
  const n = g.attributes.normal;
  for (let i=0; i<n.count; i++) n.setXYZ(i,-n.getX(i),-n.getY(i),-n.getZ(i));
  return g;
}

export function createAnacondaEffect(scene, shared, quality) {
  const root = new THREE.Group();
  root.name = 'anaconda';
  root.visible = false;
  scene.add(root);
  const uniforms = {
    uBreach:{value:castCoil(0,new THREE.Vector3(),0)},
    uNoise: shared.uNoise, uClock: { value: 0 }, uFade: { value: 0 }, uBurst: { value: 0 },
    uPower: { value: 0 }, uWind: { value: 0 }, uPixels: { value: 1 },
  };
  const skin = new THREE.ShaderMaterial({
    uniforms, vertexShader: shader.skinVertex, fragmentShader: shader.skinFragment,
    transparent: true, side: THREE.DoubleSide, forceSinglePass: true,
  });
  function mesh(parent, geometry, material, order = 2) {
    const m = new THREE.Mesh(geometry, material);
    m.frustumCulled = false;
    m.renderOrder = order;
    parent.add(m);
    return m;
  }
  const head = new THREE.Group(), jaw = new THREE.Group();
  root.add(head);
  const hinge = new THREE.Group();
  hinge.name = 'anaconda-jaw';
  hinge.position.set(0,-.044,-.06);
  jaw.position.copy(hinge.position).negate();
  head.add(hinge);
  hinge.add(jaw);
  head.name = 'anaconda-head';
  const mandible = new THREE.ShaderMaterial({
    uniforms, vertexShader: shader.skinVertex, fragmentShader: shader.skinFragment,
    defines: { SKULL: 1, LOWER: 1 }, transparent: true, side: THREE.DoubleSide, forceSinglePass: true,
  });
  // The skull and neck share the last row, including UVs and normals.
  // X and Y radii taper towards the snout, then return to a narrow neck.
  const crown = [
    [.617,.028,.002,.003],[.611,.029,.054,.028],[.594,.034,.096,.045],
    [.559,.039,.133,.058],[.49,.047,.155,.077],[.409,.062,.171,.098],
    [.338,.073,.186,.122],[.288,.076,.203,.129],[.205,.067,.229,.137],
    [.114,.053,.249,.143],[.024,.038,.253,.151],[-.065,.019,.235,.15],
    [-.141,.006,.207,.145],[-.216,0,.173,.13],[-.273,0,.154,.125],
    [-NAPE,0,.15,.1245],
  ];
  mesh(jaw, skull([
    [.598,-.012,.001,.002],[.576,-.02,.099,.026],[.502,-.037,.149,.037],
    [.385,-.045,.166,.054],[.26,-.062,.201,.072],[.13,-.072,.232,.079],
    [0,-.073,.242,.079],[-.105,-.067,.213,.068],[-.24,-.044,.133,.059],
    [-.302,-.035,.025,.021],
  ]), mandible);
  const solid = color => new THREE.MeshBasicMaterial({ color, transparent: true });
  const dark = solid(0x110d09), throat = solid(0x260e0e);
  const sphere = new THREE.SphereGeometry(1, 16, 12);
  function oval(parent, mat, x,y,z, w,h,d) {
    const o = mesh(parent, sphere, mat, 3);
    o.position.set(x,y,z);
    o.scale.set(w,h,d);
    return o;
  }
  const lipShadow = oval(head, throat, 0,-.022,.33, .15,.033,.26);
  const eye = new THREE.ShaderMaterial({
    uniforms:{ uOpen:{value:0}, uFocus:{value:0}, uOpacity:{value:1} },
    vertexShader:shader.skinVertex, fragmentShader:shader.eyeFragment,
    transparent:true, side:THREE.DoubleSide, forceSinglePass:true,
  });
  for (const s of [-1,1]) {
    // Conform each curved cornea and brow to the skull instead of
    // attaching a sphere to the side of the head.
    const socket=loft(16,24);
    const p=socket.attributes.position;
    for(let j=0;j<=24;j++){
      const x=j/12-1, z=.342+.129*x;
      const n=crown.findIndex(row=>row[0]<=z);
      const a=crown[n-1], b=crown[n], f=(a[0]-z)/(a[0]-b[0]);
      const cy=lerp(a[1],b[1],f), w=lerp(a[2],b[2],f), h=lerp(a[3],b[3],f);
      for(let i=0;i<=16;i++){
        const y=i/8-1, theta=.395+.62*y;
        const bulge=.004+.028*Math.max(0,1-x*x-y*y);
        p.setXYZ(i*25+j,s*(w+bulge)*Math.cos(theta),cy+(h+bulge)*Math.sin(theta),z);
      }
    }
    socket.computeVertexNormals();
    if(s>0) {
      const normal=socket.attributes.normal;
      for(let j=0;j<normal.count;j++) normal.setXYZ(j,-normal.getX(j),-normal.getY(j),-normal.getZ(j));
    }
    mesh(head,socket,eye,3).name='anaconda-eye';
    oval(head,dark,s*.116,.084,.531,.014,.009,.024).rotation.z=-s*.34;
  }

  // Taper a single moving tongue into two independently curling tips.
  // The base follows the jaw floor while the free end flexes in the gap.
  const gloss = new THREE.MeshStandardMaterial({
    color:0x5e122d, roughness:.23, transparent:true, side:THREE.DoubleSide, forceSinglePass:true,
  });
  const tongue = new THREE.Group();
  tongue.name='anaconda-tongue';
  head.add(tongue);
  const strands=[0,-1,1].map(side=>{
    const steps=side ? 10 : 20;
    const g=loft(steps,8);
    g.attributes.position.setUsage(THREE.DynamicDrawUsage);
    mesh(tongue,g,gloss,4);
    return {side,steps,g};
  });
  const tongueRoot=new THREE.Vector3();
  function flick(clock, open, taste, closure) {
    tongueRoot.set(0,.004,.191).sub(hinge.position).applyQuaternion(hinge.quaternion).add(hinge.position);
    const extend = lerp(.14*taste,.092+.049*Math.sin(12*clock),open)*closure;
    const fork = .57+extend-.066*open;
    const lift = Math.sin(clock*19);
    tongue.visible = (open>.012 || taste>.04) && closure>.02;
    if (!tongue.visible) return;
    for (const {side,steps,g} of strands) {
      const p=g.attributes.position;
      for(let i=0;i<=steps;i++){
        const u=i/steps;
        const t=side ? 1+.34*u : u;
        const reach=side ? u : 0;
        const z=side ? fork+(.045+.094*open+.079*taste)*u*closure : lerp(tongueRoot.z,fork,u);
        const y=lerp(tongueRoot.y,-.019-.115*open,Math.min(t,1))
          +open*(.019*Math.sin(6*t-clock*12)*t-.029*Math.sin(Math.PI*t))
          +(.023*lift-.034+.012*side)*reach*closure;
        const x=.021*Math.sin(12*clock-7*t)*t*t*open+
          side*(.005+.076*reach**1.38*(1+.19*lift));
        const r=side ? .012*(1-.91*reach) : .014+.028*(1-u)**2*open;
        for(let j=0;j<=8;j++){
          const a=TAU*j/8;
          p.setXYZ(i*9+j,x+Math.cos(a)*r,y+Math.sin(a)*r*.55,z);
        }
      }
      p.needsUpdate=true;
      g.computeVertexNormals();
    }
  }

  // Pink lining above and below the gape. The cheek tapers towards the
  // teeth and unfolds with the lower jaw, sealing the back of the mouth.
  const enamel = new THREE.MeshStandardMaterial({color:0xdabf8d,roughness:.32,transparent:true});
  const flesh = new THREE.MeshBasicMaterial({ vertexColors:true, transparent:true,
    side:THREE.DoubleSide, forceSinglePass:true });
  const membrane = loft(12,32);
  function widthAt(t) {
    return .214-.084*Math.sin(t*1.51)-.125*t**10;
  }
  // Wrap the inside lip into each jaw. Darken the throat and shade the
  // folds longitudinally, so there is depth even in shadow on a night map.
  function lining(parent, roof) {
    const g=loft(46,24), p=g.attributes.position;
    const tint=new THREE.BufferAttribute(new Float32Array(p.count*3),3);
    for(let i=0;i<=46;i++){
      const t=i/46, w=widthAt(t);
      for(let j=0;j<=24;j++){
        // Roll the gum around the outer tooth roots into the scaled
        // lip. Return the two edge rows into the jaw to close the seam.
        const u=THREE.MathUtils.clamp((j-12)/10,-1,1), k=i*25+j;
        const seam=Math.abs(j-12)>10;
        const ridge=.5+.5*Math.cos(82*t+u*u*3.5);
        const gum=Math.exp(-((Math.abs(u)-.79)**2)*67);
        const dent=.005*Math.cos(78*t)*gum;
        const y=roof ? -.068+.043*u*u+.045*t**4-.005*ridge-.018*gum+dent
          : .016+.009*u*u-.025*t**5+.003*ridge+.011*gum-dent;
        const turn=seam?(Math.abs(j-12)-10)*.5:0;
        const height=lerp(y,roof ? .023 : -.055,turn);
        p.setXYZ(k,u*w*(1-.16*turn*turn),height,.118+.47*t);
        const shade=(.1+.74*smoothstep(t,0,.70))*(.63+.13*ridge+.39*gum+.21*turn)
          *(1-.82*turn*turn)*(1+.135*Math.sin(79*t)*turn);
        const glint=Math.pow(ridge,7)*.14*(1-u*u)+gum*.042;
        tint.setXYZ(k,(.34+glint)*shade,(.043+glint)*shade,(.046+glint)*shade);
      }
    }
    g.setAttribute('color',tint);
    return mesh(parent,g,flesh,3);
  }
  const palate=lining(head,true), floor=lining(jaw,false);
  const colors = new THREE.BufferAttribute(new Float32Array(membrane.attributes.position.count*3),3);
  membrane.setAttribute('color',colors);
  const lips = [];
  for (let j=0;j<=32;j++) {
    // A U-shaped throat with a folded web running forward along each
    // cheek. Keep the two sides attached to both lips at full gape.
    const u=(j-16)/16, side=Math.abs(u);
    const x=.194*Math.sin(u*Math.PI*.5);
    const z=.15+.107*side**4;
    lips.push(new THREE.Vector3(x,-.035,z));
    for (let i=0;i<=12;i++) {
      const edge=smoothstep(side,.33,1);
      const light=(.054+.84*edge)*(.76+.13*Math.sin(i*3.9)+.10*Math.cos(j*2.1));
      colors.setXYZ(i*33+j,.27*light,.040*light,.048*light);
    }
  }
  const cheek = mesh(head,membrane,flesh,3);
  const lower = new THREE.Vector3();
  function gape(angle) {
    hinge.rotation.x=angle;
    cheek.visible=palate.visible=floor.visible=angle>.09;
    lipShadow.visible=!cheek.visible;
    if (!cheek.visible) return;
    const p=membrane.attributes.position;
    for (let j=0;j<lips.length;j++) {
      const lip=lips[j];
      lower.subVectors(lip,hinge.position).applyQuaternion(hinge.quaternion).add(hinge.position);
      for (let i=0;i<=12;i++) {
        const t=i/12, fold=Math.sin(t*Math.PI);
        const corner=Math.abs((j-16)/16);
        p.setXYZ(i*33+j,lerp(lip.x,lower.x,t)*(1-.042*t-.081*fold),
          lerp(-.023,lower.y+.044,t),lerp(lip.z,lower.z,t)+(.04-.024*corner)*fold);
      }
    }
    p.needsUpdate=true;
  }
  // The backward-curving teeth share two instanced draws.
  const tooth=new THREE.ConeGeometry(1,1,7,3);
  const v=tooth.attributes.position;
  for(let i=0;i<v.count;i++) {
    const t=v.getY(i)+.5;
    v.setX(i,v.getX(i)*(1+.48*t));
    v.setZ(i,v.getZ(i)-1.32*t*t);
  }
  tooth.computeVertexNormals();
  const align=new THREE.Object3D();
  const teeth=[head,jaw].map((parent,k)=>{
    const row=new THREE.InstancedMesh(tooth,enamel,18);
    row.frustumCulled=false;
    row.renderOrder=3;
    parent.add(row);
    for(let j=0;j<18;j++){
      const t=(j%9)/8, side=j<9?-1:1;
      const length=(.088+.021*Math.cos(13*t))*(k ? .71 : 1);
      const z=.258+.292*t;
      align.position.set(side*widthAt((z-.118)/.47)*.76, k ? .037-.021*t**5 : -.057+.032*t**4,z);
      align.rotation.set(0,0,(k ? 0 : Math.PI)+side*.084);
      align.scale.set(.011,length,k ? .011 : .022);
      align.updateMatrix();
      row.setMatrixAt(j,align.matrix);
    }
    return row;
  });

  const low = quality.tier === 'low';
  const contact = createAnacondaContact(scene, low, shared.uNoise);
  const segments = low ? 72 : 108, sides = low ? 14 : 20;
  const rupture = createRupture(scene,low,shared);
  const impact = createEarthImpact(scene,low,shared);
  const furrow = createFurrow(scene,low,shared);
  const route = new SerpentPath();
  const neckTrack = new SerpentPath();
  const axis = new THREE.Vector3(0,0,1);
  const coilPoints = Array.from({ length: segments+1 }, (_,i) => castCoil(i/segments,new THREE.Vector3()));
  const displacement = new THREE.Vector3();
  const cursor = new THREE.Vector3();
  const start = new THREE.Vector3(), behind = new THREE.Vector3(), forward = new THREE.Vector3();
  const target = new THREE.Vector3(), tip = new THREE.Vector3();
  // Continue the existing contact shade under the jaw. Follow the skull
  // sections and its actual clearance instead of centering a pulse on the ball.
  const skullRows = crown.length-1;
  const shade = loft(segments+skullRows,1);
  const shadeP = shade.attributes.position, shadeUV = shade.attributes.uv;
  mesh(root, shade, new THREE.ShaderMaterial({
    uniforms, vertexShader: shader.fieldVertex, fragmentShader: shader.shadowFragment,
    transparent:true, depthWrite:false, side:THREE.DoubleSide, forceSinglePass:true,
  }),1).name = 'anaconda-shadow';
  const rows = skullRows + segments;
  const stride = sides+1;
  const body = loft(rows, sides);
  for (let i=0; i<=rows; i++) {
    const t = (i-skullRows) / (i < skullRows ? skullRows : segments);
    for (let j=0; j<=sides; j++) body.attributes.uv.setY(i*stride+j, t);
  }
  const { position, normal } = body.attributes;
  position.setUsage(THREE.DynamicDrawUsage);
  normal.setUsage(THREE.DynamicDrawUsage);
  mesh(root,body,skin).name = 'anaconda-skin';
  const crossA = new THREE.Vector3(), crossB = new THREE.Vector3();
  const tempA = new THREE.Vector3(), tempB = new THREE.Vector3();
  const radial = Array.from({ length: sides+1 }, (_,j) => {
    const angle = TAU*(j%sides)/sides;
    return [Math.sin(angle),Math.cos(angle)];
  });
  const spine = Array.from({ length: segments+1 }, () => new THREE.Vector3());
  const right = new THREE.Vector3(), up = new THREE.Vector3(), tangent = new THREE.Vector3();
  const worldUp = new THREE.Vector3(0,1,0);
  function shadeRow(row, p, radius) {
    const width = radius*2.05 + .035;
    const strength = smoothstep(p.y,-.12,.07)*(1-smoothstep(p.y,.25,1.23));
    for (let k=0; k<2; k++) {
      const sign=2*k-1;
      shadeP.setXYZ(row*2+k,p.x+right.x*width*sign,.041,p.z+right.z*width*sign);
      shadeUV.setXY(row*2+k,sign,strength);
    }
  }
  const glow = {
    uniforms, transparent:true, depthWrite:false, blending:THREE.AdditiveBlending,
  };
  const streaks = loft(segments,1);
  mesh(root, streaks, new THREE.ShaderMaterial({
    ...glow, vertexShader:shader.fieldVertex, fragmentShader:shader.streakFragment,
    side:THREE.DoubleSide, forceSinglePass:true,
  }), 5);
  for (let i=0; i<=segments; i++) {
    streaks.attributes.uv.setXY(2*i,-1,i/segments);
    streaks.attributes.uv.setXY(2*i+1,1,i/segments);
  }
  const seed = new Float32Array((low ? 260 : 510) * 3);
  const random = mulberry32(7301);
  for (let i = 0; i < seed.length; i++) seed[i] = random();
  const spray = new THREE.BufferGeometry();
  spray.setAttribute('position', new THREE.BufferAttribute(seed,3));
  const sparks = new THREE.Points(spray, new THREE.ShaderMaterial({
    ...glow, vertexShader:shader.sparksVertex, fragmentShader:shader.sparksFragment,
  }));
  sparks.frustumCulled = false;
  sparks.renderOrder = 6;
  root.add(sparks);
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(seed.subarray(0, (low ? 44 : 82) * 3), 3));
  const dust = new THREE.Points(dustGeo,new THREE.ShaderMaterial({
    uniforms, transparent:true, depthWrite:false,
    vertexShader:shader.dustVertex, fragmentShader:shader.dustFragment,
  }));
  dust.frustumCulled = false;
  dust.renderOrder = 4;
  root.add(dust);

  // Accumulate distance rather than frames so the release stays attached
  // to the travelling ball even at low frame rates and during a save.
  let wasFlying = false;
  return (shot,pixels,stamps) => {
    contact(shot);
    impact(shot,pixels,stamps);
    const wind = shot.stage === 'windup', exit = shot.stage === 'outro';
    // Hand the drive to the ball at the gloves. The body sheds its skin
    // along its existing path, independently of the later net impact.
    const stop = shot.clash?.releasePoint;
    const nose = stop ?? shot.position;
    const burst = stop ? shot.releaseAge * 1.48 : exit ? shot.age : 0;
    const cast = shot.castTime ?? shot.windTime;
    rupture(shot,cast);
    root.visible = shot.stage !== 'idle' && (!exit || shot.flightTime > 0) && burst < .92;
    if (!root.visible) {
      furrow(shot,pixels,null);
      wasFlying = false;
      return;
    }
    const launch = !wind && !wasFlying;
    if (wind || launch) route.reset(wind ? shot.position : shot.origin,shot.dir);
    if (!wind) route.advance(nose);
    wasFlying = !wind;
    const clock = cast + shot.flightTime + (exit ? shot.age : 0);
    const power = smoothstep(cast, .22, .88);
    const fade = smoothstep(cast,-.12,.26)*(1-smoothstep(burst,.36,.92));
    const release = smoothstep(route.distance,0,1.52);
    const coil = 1 - release;
    uniforms.uClock.value = clock;
    uniforms.uFade.value = fade;
    uniforms.uPower.value = power;
    uniforms.uBurst.value = burst;
    uniforms.uWind.value = coil;
    uniforms.uPixels.value = pixels;
    dust.visible = wind && cast > .12 && cast < 1.46;
    root.position.copy(wind ? shot.castOrigin : nose);
    root.position.y = 0;
    root.rotation.y = Math.atan2(shot.dir.x,shot.dir.z);

    const size = HEAD_SCALE;
    const lap = orbitDistance(cast);
    const h = .229 + Math.max(0,nose.y-shot.ball.R);
    castHead(cast,start,head.rotation);
    route.sample(1.34,behind);
    forward.copy(behind).negate().normalize();
    const yaw = Math.atan2(forward.x,forward.z);
    target.copy(forward).multiplyScalar(-(.617*size + shot.ball.R + .028));
    target.y = h;
    head.position.lerpVectors(start,target,release);
    // The head leads the strike. Clear the kicking boot on the outside,
    // then turn with the ball. No body point is pulled toward the target.
    head.position.x -= .11*Math.sin(release*Math.PI);
    // Dive into the furrow before the eye and mouth can outlive the skull.
    if (stop) {
      head.position.y -= .56 * smoothstep(burst, 0, shot.clash.through ? .21 : .16);
    }
    const lunge = Math.sin(Math.PI*release);
    head.rotation.set(lerp(head.rotation.x,.082,release),
      lerp(head.rotation.y,yaw,release)+.27*lunge,head.rotation.z*coil,'YXZ');
    head.scale.setScalar(size);
    head.visible = cast > .26 && burst < .4;
    const open = smoothstep(cast,CAST.inspect,CAST.gape)*(1-smoothstep(route.distance,.06,1.03));
    const probe=Math.pow(Math.max(0,Math.cos((cast-.74)*6.65)),.65);
    const taste=lerp(probe,.62,smoothstep(cast,3.4,3.72))
      *smoothstep(cast,.51,.71)*(1-smoothstep(cast,3.86,4.18))*coil;
    gape(.012+.046*taste+.71*open+.035*release+.075*shot.pressure);
    for (const row of teeth) row.visible=open>.18;
    const opacity=fade*(1-smoothstep(burst,.10,.32));
    eye.uniforms.uOpen.value=.018+.982*smoothstep(cast,CAST.portrait+.12,CAST.inspect-.14);
    eye.uniforms.uFocus.value=smoothstep(cast,CAST.inspect-.14,CAST.gape);
    eye.uniforms.uOpacity.value=opacity;
    flick(clock,open,taste,1-smoothstep(route.distance,0,.76));
    for (const mat of [dark,gloss,throat,enamel,flesh]) mat.opacity=opacity;

    tip.set(0,0,-NAPE*size).applyQuaternion(head.quaternion).add(head.position);
    cursor.copy(tip).applyQuaternion(root.quaternion).add(root.position).setY(0);
    furrow(shot,pixels,cursor,stamps);
    // Seed the history tail-first on the contact frame. While the head
    // advances, each section consumes the previous section's path in
    // order. Only the nape tracks the head directly.
    if (launch) {
      neckTrack.reset(coilPoints[segments],axis);
      for (let i=segments-1; i>0; i--) neckTrack.advance(coilPoints[i]);
      neckTrack.advance(tip);
    }
    route.sample(route.distance,displacement);
    if (!wind) neckTrack.advance(cursor.subVectors(tip,displacement));
    for (let i=0; i<=segments; i++) {
      const u=i/segments, p=spine[i], length=u*BODY_LENGTH;
      const r=(.15*size + .074*smoothstep(u,.025,.23)-.065*smoothstep(u,.38,.76))
        * (1-smoothstep(u,.66,1));
      const ground = .016+r*.83;
      // One fixed exit. Trailing rings run below the surface until
      // they reach the lip, then follow the lead ring around the lap.
      const rise = wind ? smoothstep(lap-length,-.32,.51) : 1;
      if (wind) castCoil(u,p,lap);
      else {
        // Smooth the recorded polyline spatially, never over display
        // frames. A sparse sample on a slow device cannot kink the neck.
        const width = Math.min(.36,length*.5);
        neckTrack.sample(length,p).multiplyScalar(2);
        p.add(neckTrack.sample(length-width,tempA));
        p.add(neckTrack.sample(length+width,tempB));
        p.multiplyScalar(.25).add(tip);
      }
      const settle = 1-smoothstep(length,0,wind ? lerp(.62,1.69,smoothstep(lap,.1,2)) : 1.69);
      p.y=lerp(ground-.68*(1-rise),tip.y,settle)
        - .48*smoothstep(burst,u*.15,.27+u*.18);
      // Shared tangent and section at the skin seam. Blend a short
      // physical length of the nape, independent of total body length.
      const joint = wind ? .68 : .68 + .54 * release;
      if (length < joint) {
        behind.set(0,0,-length).applyQuaternion(head.quaternion).add(tip);
        p.lerp(behind,1-smoothstep(length,.06,joint));
      }
      p.radius = r;
    }
    right.set(1,0,0).applyQuaternion(head.quaternion).setY(0).normalize();
    for (let i=0; i<skullRows; i++) {
      const [z,y,w,h] = crown[i];
      cursor.set(0,0,z*size).applyQuaternion(head.quaternion).add(head.position);
      shadeRow(i,cursor,w*size);
      for (let j=0; j<=sides; j++) {
        const [s,c] = radial[j];
        cursor.set(s*w,y+c*h,z).multiplyScalar(size).applyQuaternion(head.quaternion).add(head.position);
        position.setXYZ(i*stride+j,cursor.x,cursor.y,cursor.z);
      }
    }
    for (let i=0; i<=segments; i++) {
      const p=spine[i], r=p.radius;
      tangent.subVectors(spine[Math.max(0,i-1)],spine[Math.min(segments,i+1)]).normalize();
      right.crossVectors(worldUp,tangent).normalize();
      up.crossVectors(tangent,right);
      const blend = 1-smoothstep(i*BODY_LENGTH/segments,0,.48);
      if (blend > 0) {
        right.lerp(tempA.set(1,0,0).applyQuaternion(head.quaternion),blend).normalize();
        up.lerp(tempA.set(0,1,0).applyQuaternion(head.quaternion),blend).normalize();
      }
      shadeRow(skullRows+i,p,r);
      for (let k=0;k<=1;k++) {
        const sign = 2*k-1;
        const width=.30+r*2.22;
        streaks.attributes.position.setXYZ(i*2+k,p.x+right.x*width*sign,
          .144 + .049*Math.sin(i*.21+clock*14+sign),p.z+right.z*width*sign);
      }
      for (let j=0; j<=sides; j++) {
        const [s,c]=radial[j];
        const nx=right.x*s+up.x*c, ny=right.y*s+up.y*c, nz=right.z*s+up.z*c;
        const k=(i+skullRows)*stride+j;
        position.setXYZ(k,p.x+nx*r,p.y+ny*r*.83,p.z+nz*r);
        normal.setXYZ(k,nx,ny,nz);
      }
    }
    // Smooth the connected crown and nape, wrapping the UV seam.
    // The rest of the tube already has radial normals.
    for (let i=0; i<=skullRows+5; i++) {
      for (let j=0; j<=sides; j++) {
        const row = i*stride;
        tempA.fromBufferAttribute(position,row+(j+1)%sides);
        tempB.fromBufferAttribute(position,row+(j+sides-1)%sides);
        crossA.subVectors(tempA,tempB);
        tempA.fromBufferAttribute(position,row+stride+j);
        tempB.fromBufferAttribute(position,Math.max(0,row-stride)+j);
        crossB.subVectors(tempA,tempB);
        crossA.cross(crossB).normalize();
        normal.setXYZ(row+j,crossA.x,crossA.y,crossA.z);
      }
    }
    position.needsUpdate = normal.needsUpdate = true;
    shadeP.needsUpdate = shadeUV.needsUpdate = streaks.attributes.position.needsUpdate = true;
  };
}
