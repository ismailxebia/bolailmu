import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RNG } from '../core/random.js';
import { SPECIES } from './layout.js';

// "Fluffy" painterly foliage: every canopy is a cloud of camera-facing leaf
// cards with spherical normals. In the shadow pass the same cards face the
// sun, so canopies cast full, soft, leafy shadows.

const _c = new THREE.Color();
const _c2 = new THREE.Color();

export class FoliageBuilder {
  constructor(seed = 1) {
    this.rng = new RNG(seed);
    this.pos = [];
    this.nrm = [];
    this.col = [];
    this.uv = [];
    this.card = [];
    this.count = 0;
    this.maxSize = 0;
  }

  _card(x, y, z, nx, ny, nz, color, size, rot, phase, sway) {
    const uvs = [0, 0, 1, 0, 1, 1, 0, 1];
    for (let k = 0; k < 4; k++) {
      this.pos.push(x, y, z);
      this.nrm.push(nx, ny, nz);
      this.col.push(color.r, color.g, color.b);
      this.uv.push(uvs[k * 2], uvs[k * 2 + 1]);
      this.card.push(size, rot, phase, sway);
    }
    this.count++;
    this.maxSize = Math.max(this.maxSize, size);
  }

  // Ellipsoidal clump of cards.
  clump(o) {
    const rng = this.rng;
    const {
      cx, cy, cz, r,
      squash = 0.8,
      n,
      sizeMin,
      sizeMax,
      leaf,
      tip,
      canopyCenter,
      canopyR,
      phase = 0,
      sway = 0.1,
      groundY = 0,
      flower = null,
      flowerRatio = 0,
      shade = 1,
    } = o;
    for (let i = 0; i < n; i++) {
      // random direction, radius biased to the surface
      const u = rng.range(-1, 1);
      const th = rng.range(0, Math.PI * 2);
      const s = Math.sqrt(1 - u * u);
      const dx = s * Math.cos(th);
      const dy = u;
      const dz = s * Math.sin(th);
      const isFlower = flower && rng.chance(flowerRatio);
      const rr = r * (isFlower ? rng.range(0.85, 1.0) : 0.42 + 0.58 * Math.pow(rng.next(), 0.55));
      let x = cx + dx * rr;
      let y = cy + dy * rr * squash;
      const z = cz + dz * rr;
      // flatten the underside a bit
      const minY = cy - r * squash * 0.62;
      if (y < minY) y = minY + (y - minY) * 0.3;
      if (y < groundY + 0.12) y = groundY + 0.12;

      // normal: blend of canopy-level and clump-level directions + up bias
      const ccx = canopyCenter ? canopyCenter[0] : cx;
      const ccy = canopyCenter ? canopyCenter[1] : cy;
      const ccz = canopyCenter ? canopyCenter[2] : cz;
      let nx = (x - ccx) * 0.6 + dx * r * 0.4 + rng.range(-0.25, 0.25) * r;
      let ny = (y - ccy) * 0.6 + dy * r * 0.4 + r * 0.35 + rng.range(-0.2, 0.2) * r;
      let nz = (z - ccz) * 0.6 + dz * r * 0.4 + rng.range(-0.25, 0.25) * r;
      const nl = Math.hypot(nx, ny, nz) || 1;
      nx /= nl;
      ny /= nl;
      nz /= nl;

      // colour: darker inside & underneath, sun-kissed tips on top
      const R = canopyR || r;
      const top = THREE.MathUtils.clamp((y - (ccy - R)) / (2 * R), 0, 1);
      const radial = THREE.MathUtils.clamp(rr / r, 0, 1);
      const ao = (0.5 + 0.5 * Math.pow(radial, 1.4)) * (0.72 + 0.28 * top);
      let size;
      if (isFlower) {
        _c.set(flower);
        _c.multiplyScalar(rng.range(0.85, 1.05));
        size = rng.range(sizeMin, sizeMax) * 0.55;
      } else {
        _c.copy(leaf);
        _c2.copy(tip);
        _c.lerp(_c2, THREE.MathUtils.clamp(top * 0.75 * radial + rng.range(-0.15, 0.2), 0, 1));
        _c.multiplyScalar(ao * shade * rng.range(0.88, 1.08));
        size = rng.range(sizeMin, sizeMax);
      }
      const heightFactor = THREE.MathUtils.clamp((y - groundY) / Math.max(cy + r - groundY, 0.1), 0, 1);
      this._card(x, y, z, nx, ny, nz, _c, size, rng.range(0, Math.PI * 2), phase + rng.range(0, 0.6), sway * heightFactor);
    }
  }

  // Clipped hedge: cards filling a long box.
  hedge({ x0, x1, z, h, d, leaf, tip, density = 1 }) {
    const rng = this.rng;
    const n = Math.round((x1 - x0) * 8 * density);
    const L = new THREE.Color(leaf);
    const T = new THREE.Color(tip);
    for (let i = 0; i < n; i++) {
      const x = rng.range(x0, x1);
      const face = rng.next();
      let y;
      let zz;
      if (face < 0.4) {
        y = h - rng.range(0, 0.12);
        zz = z + rng.range(-d / 2, d / 2);
      } else {
        y = rng.range(0.2, h);
        zz = z + (rng.chance(0.5) ? 1 : -1) * (d / 2 - rng.range(0, 0.12));
      }
      const nx = rng.range(-0.2, 0.2);
      const ny = (y - h * 0.45) / h + 0.35;
      const nz = (zz - z) / (d / 2);
      const nl = Math.hypot(nx, ny, nz) || 1;
      const top = y / h;
      _c.copy(L).lerp(T, top * 0.6 + rng.range(-0.1, 0.15));
      _c.multiplyScalar((0.62 + 0.38 * top) * rng.range(0.88, 1.08));
      this._card(x, y, zz, nx / nl, ny / nl, nz / nl, _c, rng.range(0.55, 0.85), rng.range(0, 6.28), x * 0.3, 0.025 * top);
    }
  }

  build(material, depthMaterial) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('aCard', new THREE.Float32BufferAttribute(this.card, 4));
    const idx = new Uint32Array(this.count * 6);
    for (let i = 0; i < this.count; i++) {
      const b = i * 4;
      idx.set([b, b + 1, b + 2, b, b + 2, b + 3], i * 6);
    }
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.computeBoundingSphere();
    g.boundingSphere.radius += this.maxSize;
    const mesh = new THREE.Mesh(g, material);
    if (depthMaterial) mesh.customDepthMaterial = depthMaterial;
    return mesh;
  }
}

// ---- materials ------------------------------------------------------------

const FOLIAGE_VERTEX_PARS = /* glsl */ `
attribute vec4 aCard; // size, rotation, phase, sway
uniform float uTime;
uniform vec4 uWind;
uniform vec2 uFade;
varying float vCamFade;
`;

const FOLIAGE_BEGIN_VERTEX = /* glsl */ `
  vec3 transformed = vec3(position);
  {
    // leaves right below/near the camera fade out so they never block the view
    // (in the shadow pass cameraPosition is the light, far away => no fade)
    float camDist = distance(cameraPosition, position);
    float below = smoothstep(1.0, 4.0, cameraPosition.y - position.y);
    vCamFade = max(smoothstep(uFade.x, uFade.y, camDist), 1.0 - below);
    float ph = aCard.z;
    float s1 = sin(uTime * 1.15 + ph);
    float s2 = sin(uTime * 1.9 + ph * 1.3 + 1.7);
    float amp = aCard.w * uWind.z;
    transformed.xz += uWind.xy * (s1 * 0.6 + s2 * 0.4 + 0.6) * amp;
    transformed.y += s2 * amp * 0.12;
    float ang = aCard.y + sin(uTime * 2.4 + ph * 5.0) * 0.12 * uWind.z;
    float cs = cos(ang);
    float sn = sin(ang);
    vec2 cr = uv * 2.0 - 1.0;
    cr = vec2(cr.x * cs - cr.y * sn, cr.x * sn + cr.y * cs);
    vec3 camR = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 camU = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    transformed += (camR * cr.x + camU * cr.y) * (aCard.x * 0.5);
  }
`;

// keeps alpha-tested leaves from thinning out in the distance (mip compensation)
const ALPHA_MIP_FIX = /* glsl */ `
#include <map_fragment>
#ifdef USE_MAP
  {
    vec2 tdx = dFdx(vMapUv * 256.0);
    vec2 tdy = dFdy(vMapUv * 256.0);
    float lod = 0.5 * log2(max(dot(tdx, tdx), dot(tdy, tdy)));
    diffuseColor.a *= 1.0 + max(lod, 0.0) * 0.3;
  }
#endif
  diffuseColor.a *= vCamFade;
`;

export function createFoliageMaterials(shared, leafTex, { alphaToCoverage = false } = {}) {
  const uniforms = { uTime: shared.uTime, uWind: shared.uWind, uFade: { value: new THREE.Vector2(19, 30) } };

  const patchVertex = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${FOLIAGE_VERTEX_PARS}`)
      .replace('#include <begin_vertex>', FOLIAGE_BEGIN_VERTEX);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vCamFade;')
      .replace('#include <map_fragment>', ALPHA_MIP_FIX);
  };

  const material = new THREE.MeshLambertMaterial({
    map: leafTex,
    vertexColors: true,
    alphaTest: 0.5,
    side: THREE.FrontSide,
  });
  material.alphaToCoverage = alphaToCoverage;
  material.shadowSide = THREE.DoubleSide;
  material.onBeforeCompile = patchVertex;
  material.customProgramCacheKey = () => 'park-foliage-v1';

  const depthMaterial = new THREE.MeshDepthMaterial({ map: leafTex, alphaTest: 0.5 });
  depthMaterial.onBeforeCompile = patchVertex;
  depthMaterial.customProgramCacheKey = () => 'park-foliage-depth-v1';

  return { material, depthMaterial };
}

// ---- trees ----------------------------------------------------------------

const _up = new THREE.Vector3(0, 1, 0);
const _q = new THREE.Quaternion();

export function cylinderBetween(a, b, r0, r1, seg = 7, uvScale = 1.5) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const geo = new THREE.CylinderGeometry(r1, r0, len, seg, 1, true);
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2, uv.getY(i) * (len / uvScale));
  geo.translate(0, len / 2, 0);
  _q.setFromUnitVectors(_up, dir.normalize());
  geo.applyQuaternion(_q);
  geo.translate(a.x, a.y, a.z);
  return geo;
}

function paint(geo, color, darkBottom = 0) {
  const n = geo.attributes.position.count;
  const col = new Float32Array(n * 3);
  const c = new THREE.Color(color);
  const pos = geo.attributes.position;
  for (let i = 0; i < n; i++) {
    const k = darkBottom ? THREE.MathUtils.clamp(0.62 + pos.getY(i) * darkBottom, 0.62, 1) : 1;
    col[i * 3] = c.r * k;
    col[i * 3 + 1] = c.g * k;
    col[i * 3 + 2] = c.b * k;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

export class TreeFactory {
  constructor(foliage, density = 1) {
    this.foliage = foliage;
    this.density = density;
    this.trunks = [];
  }

  addTree(t) {
    const rng = new RNG(t.seed);
    const sp = SPECIES[t.species];
    const leaf = new THREE.Color(sp.leaf);
    const tip = new THREE.Color(sp.tip);
    const R = t.canopyR;
    const base = new THREE.Vector3(t.x, -0.2, t.z);
    const top = new THREE.Vector3(t.x + t.lean[0], t.canopyY - R * 0.3, t.z + t.lean[1]);

    // trunk + root flare
    this.trunks.push(paint(cylinderBetween(base, top, t.trunkR, t.trunkR * 0.62, 8), '#6a5647', 0.12));
    this.trunks.push(
      paint(cylinderBetween(base, new THREE.Vector3(t.x, 0.7, t.z), t.trunkR * 1.65, t.trunkR * 0.98, 8), '#5f4c3e', 0.3)
    );

    const center = [top.x, t.canopyY, top.z];
    const clumps = [{ x: top.x, y: t.canopyY, z: top.z, r: R * 0.78 }];
    const k = rng.int(4, 6);
    const a0 = rng.range(0, Math.PI * 2);
    for (let i = 0; i < k; i++) {
      const a = a0 + (i / k) * Math.PI * 2 + rng.range(-0.3, 0.3);
      const d = R * rng.range(0.48, 0.62);
      clumps.push({
        x: top.x + Math.cos(a) * d,
        y: t.canopyY + rng.range(-0.3, 0.25) * R,
        z: top.z + Math.sin(a) * d,
        r: R * rng.range(0.5, 0.66),
      });
    }
    clumps.push({ x: top.x + rng.range(-0.4, 0.4), y: t.canopyY + R * 0.52, z: top.z + rng.range(-0.4, 0.4), r: R * 0.56 });

    // branches towards outer clumps
    for (let i = 1; i < clumps.length - 1; i++) {
      const c = clumps[i];
      const from = new THREE.Vector3().lerpVectors(base, top, rng.range(0.72, 0.9));
      const to = new THREE.Vector3(c.x, c.y, c.z).lerp(from, 0.3);
      this.trunks.push(paint(cylinderBetween(from, to, t.trunkR * 0.42, t.trunkR * 0.16, 6), '#6a5647'));
    }

    const phase = rng.range(0, 100);
    for (const c of clumps) {
      this.foliage.clump({
        cx: c.x,
        cy: c.y,
        cz: c.z,
        r: c.r,
        squash: 0.82,
        n: Math.round(9.5 * c.r * c.r * this.density),
        sizeMin: c.r * 0.55 / Math.sqrt(this.density),
        sizeMax: c.r * 0.8 / Math.sqrt(this.density),
        leaf,
        tip,
        canopyCenter: center,
        canopyR: R,
        phase,
        sway: 0.09,
        groundY: 0,
      });
    }
  }

  addBush(b) {
    const leaf = new THREE.Color(b.color);
    const tip = leaf.clone().offsetHSL(0.02, 0.05, 0.12);
    const rng = this.foliage.rng;
    const parts = b.r > 0.9 ? 3 : 2;
    for (let i = 0; i < parts; i++) {
      const r = b.r * (i === 0 ? 1 : rng.range(0.6, 0.8));
      const cx = b.x + (i === 0 ? 0 : rng.range(-0.6, 0.6) * b.r);
      const cz = b.z + (i === 0 ? 0 : rng.range(-0.5, 0.5) * b.r);
      this.foliage.clump({
        cx,
        cy: r * 0.58,
        cz,
        r,
        squash: 0.78,
        n: Math.round((14 * r * r + 6) * this.density),
        sizeMin: Math.max(0.32, r * 0.55),
        sizeMax: Math.max(0.45, r * 0.8),
        leaf,
        tip,
        canopyCenter: [b.x, r * 0.5, b.z],
        canopyR: b.r,
        phase: b.x * 0.7,
        sway: 0.03,
        flower: b.flowers,
        flowerRatio: b.flowers ? 0.28 : 0,
        shade: 0.95,
      });
    }
  }

  // Large, cheap blobs for the distant tree line.
  addFarTree(f) {
    const rng = this.foliage.rng;
    const leaf = new THREE.Color(rng.pick(['#3d6a37', '#4a7a3a', '#365f3a', '#55843f']));
    const tip = leaf.clone().offsetHSL(0.02, 0.05, 0.1);
    for (let i = 0; i < 3; i++) {
      const r = f.r * rng.range(0.6, 0.85);
      this.foliage.clump({
        cx: f.x + rng.range(-0.6, 0.6) * f.r,
        cy: f.h + rng.range(-0.3, 0.3) * f.r,
        cz: f.z + rng.range(-0.4, 0.4) * f.r,
        r,
        squash: 0.85,
        n: Math.round(1.7 * r * r),
        sizeMin: r * 0.55,
        sizeMax: r * 0.8,
        leaf,
        tip,
        canopyCenter: [f.x, f.h, f.z],
        canopyR: f.r,
        phase: f.x,
        sway: 0.05,
        groundY: 0,
      });
    }
    // fill under the canopy so no sky shows through near the ground
    this.foliage.clump({
      cx: f.x,
      cy: f.h * 0.45,
      cz: f.z,
      r: f.r * 0.7,
      squash: 0.6,
      n: Math.round(1.2 * f.r * f.r),
      sizeMin: f.r * 0.45,
      sizeMax: f.r * 0.65,
      leaf: leaf.clone().multiplyScalar(0.7),
      tip: leaf,
      canopyCenter: [f.x, f.h, f.z],
      canopyR: f.r,
      phase: f.x,
      sway: 0,
    });
  }

  buildTrunks(barkTex) {
    const merged = mergeGeometries(this.trunks.map((g) => (g.index ? g.toNonIndexed() : g)));
    for (const g of this.trunks) g.dispose();
    const mat = new THREE.MeshLambertMaterial({ map: barkTex, vertexColors: true });
    // like the crowns: trunks right in front of (and below) the camera dissolve
    // with a dither, so a near tree never blocks the view. The shadow pass
    // uses its own depth material, so the shade stays.
    const uFade = { value: new THREE.Vector2(19, 30) };
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uFade = uFade;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform vec2 uFade;\nvarying float vCamFade;')
        .replace(
          '#include <project_vertex>',
          `#include <project_vertex>
  {
    vec3 wp = (modelMatrix * vec4(transformed, 1.0)).xyz;
    float below = smoothstep(1.0, 4.0, cameraPosition.y - wp.y);
    vCamFade = max(smoothstep(uFade.x, uFade.y, distance(cameraPosition, wp)), 1.0 - below);
  }`
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vCamFade;')
        .replace(
          '#include <clipping_planes_fragment>',
          `#include <clipping_planes_fragment>
  if (vCamFade < 0.999) {
    float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    if (ign > vCamFade) discard;
  }`
        );
    };
    mat.customProgramCacheKey = () => 'park-trunks-v2';
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = 'trunks';
    return mesh;
  }
}
