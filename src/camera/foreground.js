// Keeps bystanders out of the space between a cinematic lens and its subject.
// A defender who closes the striker down is often exactly where the lens has
// to stand. The set is cleared on the cut into the shot, when nobody is seen
// leaving, and people come back only while they are outside the frame.
import * as THREE from 'three';

const BODY = 0.62; // half a body with the arms out
const CHEST = 0.95;
const NEAR = 2.2; // anyone closer than this fills a following lens

export class Foreground {
  constructor() {
    this.hidden = new Set();
    this.active = false;
    this.point = new THREE.Vector3();
    this.mark = new THREE.Vector3();
  }

  // 0: outside the frame, 1: in the frame, 2: in front of the subject.
  place(cam, person, subject) {
    const p = this.point.set(person.pos.x, person.pos.y + CHEST, person.pos.z).applyMatrix4(cam.matrixWorldInverse);
    const depth = -p.z;
    if (depth < -BODY) return 0;
    // Read the frame from the projection: a cut-in may have pushed it aside.
    const { elements: e } = cam.projectionMatrix;
    const half = Math.max(0, depth) / e[0];
    if (Math.abs(p.x - half * e[8]) > half + BODY) return 0;
    if (!subject) return depth < NEAR ? 2 : 1;
    return depth < -this.mark.copy(subject).applyMatrix4(cam.matrixWorldInverse).z - 0.2 ? 2 : 1;
  }

  show(person, visible) {
    if (visible) this.hidden.delete(person);
    else this.hidden.add(person);
    person.character.root.visible = visible;
  }

  // `subject` is the point the shot is about, or null once the lens follows
  // the ball. `sweep` hands over every lens the shot is going to use, and
  // `keeper` has to be seen as soon as the ball is on its way to them.
  update(cam, people, caster, subject, keeper, sweep) {
    if (!this.active) {
      this.active = true;
      sweep?.(lens => {
        for (const person of people) {
          if (person.character !== caster && this.place(lens, person, subject) === 2) this.show(person, false);
        }
      });
    }
    for (const person of people) {
      if (person.character === caster) continue;
      const place = this.place(cam, person, subject);
      if (!subject && (place === 0 || person === keeper)) {
        if (this.hidden.has(person)) this.show(person, true);
      } else if (place === 2) this.show(person, false);
    }
  }

  reset() {
    if (!this.active) return;
    for (const person of [...this.hidden]) this.show(person, true);
    this.active = false;
  }
}
