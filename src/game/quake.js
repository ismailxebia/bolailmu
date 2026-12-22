import * as THREE from 'three';
import { mulberry32 } from '../core/random.js';
import { pickUniforms } from '../world/shared.js';
import { createGroundMaterial } from '../world/ground.js';
import { SUBSIDENCE, quakeCut, quakeProfile, soilPose, soilColor, quakeDust, dustColor } from '../shaders/quake.js';
import { QUAKE_RADIUS, QUAKE_TIME, QUAKE_TRAVEL } from './defense.js';
import { brokenPitch } from './fracture.js';

const { smoothstep } = THREE.MathUtils;
const arrival = r => r * QUAKE_TRAVEL / QUAKE_RADIUS;
const attr = (data, size) => new THREE.Float32BufferAttribute(data, size);

// Apply visual subsidence only while drawing. Restore the physics positions
// before ball prediction, glove sweeps and foot planting on the next tick.
export function quakeDrop(q, p) {
  const r = Math.hypot(p.x-q.x, p.z-q.y);
  return -SUBSIDENCE * q.w * smoothstep(q.z-r,-.22,.74) * (1-smoothstep(r,.36,4.08));
}

export function renderQuake(post, dt, focus, q, actors) {
  for (const actor of actors) {
    actor.height = actor.pos.y;
    actor.pos.y += quakeDrop(q,actor.pos);
  }
  try {
    post.render(dt, focus);
  } finally {
    for (const actor of actors) actor.pos.y = actor.height;
  }
}

function stones(vents, random, count) {
  const g = new THREE.DodecahedronGeometry(1);
  const p = g.attributes.position;
  for (let i=0; i<p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const scale = .89 + .18*Math.sin(5*x+9*y+19*z);
    p.setXYZ(i,(x+.25*y)*scale,y*scale,z*scale);
  }
  g.computeVertexNormals();
  const mesh = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ flatShading:true, roughness:.98 }),count);
  mesh.name = 'quake-stones';
  mesh.frustumCulled = false;
  const seeds = Array.from({length:count},(_,i)=>{
    const [x,z,force] = vents[Math.floor(random()*vents.length)];
    const a = Math.atan2(z,x) + (random()-.5)*1.86;
    const speed = .35 + random()*1.32;
    const size = .012 + random()**3*(.085 + force*.061);
    const h = 1.29 + 3.45*random() + force*1.34;
    mesh.setColorAt(i, new THREE.Color().setHSL(.063+.038*random(), .27+.41*random(), .19+.32*random()));
    return { x,z, dx:Math.cos(a)*speed, dz:Math.sin(a)*speed, h,size, delay:arrival(Math.hypot(x,z))+.044*random() };
  });
  const frame = new THREE.Object3D();
  function update(age, q) {
    mesh.visible = age < QUAKE_TIME;
    if (!mesh.visible) return;
    for (let i=0; i<count; i++) {
      const {x,z,dx,dz,h,size,delay} = seeds[i];
      const t = Math.max(0, age-delay);
      const flight = Math.min(t,h/4.9);
      const bounce = Math.min(t-flight,.23*h/4.9);
      const drift = flight+.43*bounce, spin = drift*8;
      const y = flight*(h-4.9*flight) + bounce*(.23*h-4.9*bounce);
      const s = size*smoothstep(t,0,.04)*(1-.82*smoothstep(t-flight,.11,.46))*q.w;
      frame.position.set(x+dx*drift, y+s*.32, z+dz*drift);
      const r = Math.hypot(frame.position.x,frame.position.z);
      frame.position.y -= SUBSIDENCE*q.w*(1-smoothstep(r,.36,4.08));
      frame.rotation.set(i+spin, .72*spin+i, 2*i-spin);
      frame.scale.set(s, s*.56, s*1.17);
      frame.updateMatrix();
      mesh.setMatrixAt(i,frame.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }
  return {mesh,update};
}

// Capture the map's own shader before the scene-wide lighting/tag hooks.
// The top of a closed plate must render exactly like the pitch below it.
function fractureMaterial(surface) {
  const mapShader = surface.onBeforeCompile;
  const key = surface.customProgramCacheKey();
  const mat = surface.clone();
  mat.side = THREE.DoubleSide;
  mat.flatShading = true;
  mat.defines = { ...mat.defines, QUAKE_PATCH: 1 };

  function compile(shader, renderer) {
    mapShader.call(this, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace('#include <clipping_planes_fragment>', quakeCut);
  }
  surface.onBeforeCompile = compile;
  surface.customProgramCacheKey = () => key + '|quake-cut';
  surface.needsUpdate = true;

  mat.onBeforeCompile = function (shader, renderer) {
    compile.call(this, shader, renderer);
    const varyings = 'varying vec3 vSoil; varying vec4 vPlate;\n';
    shader.vertexShader = quakeProfile + varyings + 'attribute vec4 aChip; attribute float aTone;\n' + shader.vertexShader
      .replace('#include <begin_vertex>', soilPose)
      .replace('#include <shadowmap_vertex>', `
        #ifdef USE_SHADOWMAP
          worldPosition.y = transformed.y - vSoil.y + .01 * vPlate.w;
        #endif
        #include <shadowmap_vertex>`);
    // Map-specific paint, wear, sand and trails have already been applied.
    shader.fragmentShader = varyings + 'float quakeSand = 0.;\n' + shader.fragmentShader
      .replace('#include <alphamap_fragment>', soilColor + '\n#include <alphamap_fragment>')
      .replace('#include <normal_fragment_begin>', `
        #include <normal_fragment_begin>
        // A paper-thin bevel still has a steep normal. Level its lighting
        // as loose grains fill the joint, before applying the map's bump.
        normal = normalize(mix(viewMatrix[1].xyz, normal, smoothstep(.0,.32,vPlate.w)));
      `);
  };
  mat.customProgramCacheKey = () => key + '|quake-patch';
  return mat;
}

export function createQuake(scene, shared, quality) {
  const low = quality.tier === 'low';
  const random = mulberry32(77651);
  const {ground, vents} = brokenPitch(random,low);
  const group = new THREE.Group();
  group.name = 'gempa';
  group.visible = false;
  const uniforms = {
    ...pickUniforms(shared, ['uNoise', 'uWind', 'uNight']),
    uAge:{value:0}, uPixels:{value:1},
  };
  const surface = scene.getObjectByName('ground');
  const terrain = new THREE.Mesh(ground, fractureMaterial(surface?.material ?? createGroundMaterial(shared)));
  // The coast material reads the sea mirror. Like grass, exclude the patch
  // from the layer-0 reflection camera to avoid sampling its own target.
  if (surface?.userData.excludeFromReflection) terrain.layers.set(2);
  terrain.name = 'quake-terrain';
  // VSM includes receiving surfaces in the depth pass. The unbroken
  // plane above would shadow the entire depression.
  terrain.receiveShadow = true;
  const rubble = stones(vents,random,low ? 138 : 286);
  const clouds = new THREE.BufferGeometry();
  const xyz = [], burst = [], kinds = [];
  for (const [x,z,force] of vents) {
    const a = Math.atan2(z,x) + random()-.5, speed = .39 + random()*.57;
    const t = arrival(Math.hypot(x,z));
    // Coarse soil vents first, followed by lighter wind-borne dust.
    for (let k=0; k<2; k++) {
      xyz.push(x,0,z);
      burst.push(Math.cos(a)*speed, Math.sin(a)*speed, t + .06*random()+k*.09, .67*random()+.33*force);
      kinds.push(k,random(),random());
    }
  }
  clouds.setAttribute('position', attr(xyz,3));
  clouds.setAttribute('aKind', attr(kinds,3));
  clouds.setAttribute('aBurst', attr(burst,4));
  const dust = new THREE.Points(clouds,new THREE.ShaderMaterial({
    uniforms, vertexShader:quakeDust,fragmentShader:dustColor,transparent:true,depthWrite:false,
  }));
  dust.frustumCulled = false;
  dust.name = 'quake-dust';
  dust.renderOrder = 3;
  group.add(terrain,rubble.mesh,dust);
  scene.add(group);
  return (defense,pixels) => {
    const age = defense.quakeAge;
    group.visible = age >= 0 && age < QUAKE_TIME;
    if (!group.visible) {
      shared.uQuake.value.set(0,0,0,0);
      return;
    }
    group.position.copy(defense.center);
    const restore = smoothstep(age,QUAKE_TIME-1.52,QUAKE_TIME);
    const radius = Math.min(5, age * QUAKE_RADIUS / QUAKE_TRAVEL);
    shared.uQuake.value.set(group.position.x,group.position.z,radius,1-restore);
    uniforms.uAge.value = age;
    uniforms.uPixels.value = pixels;
    rubble.update(age,shared.uQuake.value);
    dust.visible = age < 2.18;
  };
}
