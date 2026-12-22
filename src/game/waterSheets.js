// Sheets of water in the air: the wall a bow throws up, the crown round a
// blow, the fan off a pair of gloves. A sheet is a row of cross sections next
// to each other. Each is thrown once and then flies on its own, so the sheet
// between them stretches, thins out and tears. The flight is worked out in
// the vertex shader, here only the throws are kept.
import * as THREE from 'three';

export class WaterSheets {
  constructor(max) {
    this.max = max;
    this.data = new Float32Array(max * 4 * 5);
    this.texture = new THREE.DataTexture(this.data, max, 5, THREE.RGBAFormat, THREE.FloatType);
    this.texture.minFilter = this.texture.magFilter = THREE.NearestFilter;
    this.next = 0;
    this.strips = 0;
    this.last = new Map(); // strip: its newest cross section
    this.until = -1; // clock at which the last one is gone
    for (let i = 0; i < max; i++) this.data[i * 4 + 3] = -1e3;
  }

  // Start a new sheet, not joined to the last one.
  begin() {
    this.strips = this.strips % 4096 + 1;
    this.last.delete(this.strips);
    if (this.last.size > 32) this.last.delete(this.last.keys().next().value);
    return this.strips;
  }

  // One cross section, in the world. It leaves from x, y, z at the given
  // time. out: speed of its lip away from there, up: how far it rises,
  // carry: what it keeps of the motion it was thrown from. s: metres along
  // the sheet, so its fingers and tears hang together.
  add(strip, s, clock, life, x, y, z, ox, oy, oz, ux, uy, uz, cx, cy, cz) {
    const { data, max } = this, i = this.next;
    const put = (row, a, b, c, d) => {
      const k = (row * max + i) * 4;
      data[k] = a;
      data[k + 1] = b;
      data[k + 2] = c;
      data[k + 3] = d;
    };
    put(0, x, y, z, clock);
    put(1, ox, oy, oz, life);
    put(2, ux, uy, uz, strip);
    put(3, cx, cy, cz, s);
    // The next and the previous one. Several sheets can be laid at once.
    const before = this.last.get(strip) ?? -1;
    put(4, -1, before, 0, 0);
    if (before >= 0) data[(4 * max + before) * 4] = i;
    this.last.set(strip, i);
    this.next = (i + 1) % max;
    this.until = Math.max(this.until, clock + life);
    this.texture.needsUpdate = true;
  }

  clear() {
    for (let i = 0; i < this.max; i++) this.data[i * 4 + 3] = -1e3;
    this.until = -1;
    this.texture.needsUpdate = true;
  }
}

// One cell of the sheet per instance: from a cross section to the next.
export function sheetGeometry(rows, across = 13) {
  const at = [], index = [];
  for (let j = 0; j <= across; j++) {
    at.push(0, j / across, 0, 1, j / across, 0);
    if (j) index.push(j * 2 - 2, j * 2 - 1, j * 2, j * 2 - 1, j * 2 + 1, j * 2);
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.setIndex(index);
  g.instanceCount = rows;
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4);
  return g;
}
