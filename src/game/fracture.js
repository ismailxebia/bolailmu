import * as THREE from 'three';

// Clip the area around each seed against neighbouring bisectors. Both
// sides of a crack use the same corners, even when the tile sizes differ.
export function fractureCell(site, sites, step) {
  const r = 1.2 * step;
  let cell = [[-r,-r], [r,-r], [r,r], [-r,r]];
  for (const other of sites) {
    if (other === site) continue;
    const dx = other.x - site.x, dz = other.z - site.z;
    const limit = .5 * (dx*dx + dz*dz);
    if (limit > 4 * step * step) continue;
    const clipped = [];
    let a = cell[cell.length - 1], h = a[0]*dx + a[1]*dz - limit;
    for (const b of cell) {
      const k = b[0]*dx + b[1]*dz - limit;
      if ((k < 0) !== (h < 0)) {
        const t = h / (h-k);
        clipped.push([a[0] + (b[0]-a[0])*t, a[1] + (b[1]-a[1])*t]);
      }
      if (k <= 0) clipped.push(b);
      h = k;
      a = b;
    }
    cell = clipped;
  }
  return cell;
}

// A continuous surface when closed. The bevel and wall fold down as the
// plate settles. There is no outward translation or upward impulse here.
export function brokenPitch(random, low) {
  const sites = [], xyz = [], data = [], indices = [], vents = [];
  const step = low ? .55 : .44;
  const n = Math.ceil(5.75 / step);
  for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
    const x = (i + .92*(random()-.5))*step, z = (j + .92*(random()-.5))*step;
    const spread = .65 + .35*THREE.MathUtils.smoothstep(Math.hypot(x,z),0,3);
    sites.push({ x:x*spread, z:z*spread });
  }
  for (const site of sites) {
    const {x,z} = site, r = Math.hypot(x,z);
    if (r > 5) continue;
    const cell = fractureCell(site, sites, step);
    const shear = Math.sin(2.2*x - 3*z + 1.65*Math.sin(2.1*z));
    const fault = (1-Math.abs(shear))**2;
    const tilt = (random()-.5)*.27;
    const y = -.014 - random()**2*(.046+.058*fault);
    const hue = random();
    const center = xyz.length/3;
    function vertex(u,v,h,cap,shade,inset) {
      xyz.push(x+u,Math.min(0,h),z+v);
      data.push(-u*inset,-v*inset,cap,shade,hue);
    }
    vertex(0,0,y,1,1,0);
    for (let i=0; i<cell.length; i++) {
      const a = cell[i], b = cell[(i+1)%cell.length];
      for (let j=0; j<2; j++) {
        const f = j*.5;
        let u = a[0]*(1-f) + b[0]*f, v = a[1]*(1-f) + b[1]*f;
        const bend = Math.sin(31*(x+u)+22*(z+v)) * .019;
        u += bend;
        v -= bend*.72;
        const top = Math.min(0, y + tilt*(u-.48*v) + (random()-.5)*.021);
        const gap = .033 + .129*fault + .062*random();
        vertex(u*.81,v*.81,top,1,.97,gap);
        vertex(u*.965,v*.965,top-.013-random()*.026,.74,.78,gap);
        vertex(u,v,top-.118-random()*.064,.27,.23,gap);
        vertex(u,v,-.35,0,0,0);
      }
    }
    const ring = cell.length*2;
    for (let i=0; i<ring; i++) {
      const a = center+1+i*4, b = center+1+((i+1)%ring)*4;
      indices.push(center,b,a);
      for (let j=0; j<3; j++) indices.push(a+j,b+j,a+j+1,b+j,b+j+1,a+j+1);
    }
    if (r < 3.87) vents.push([x+cell[0][0],z+cell[0][1],fault]);
  }
  const ground = new THREE.BufferGeometry();
  ground.setAttribute('position', new THREE.Float32BufferAttribute(xyz,3));
  const attrs = new THREE.InterleavedBuffer(new Float32Array(data),5);
  ground.setAttribute('aChip', new THREE.InterleavedBufferAttribute(attrs,4,0));
  ground.setAttribute('aTone', new THREE.InterleavedBufferAttribute(attrs,1,4));
  ground.setIndex(indices);
  ground.computeVertexNormals();
  return {ground,vents};
}
