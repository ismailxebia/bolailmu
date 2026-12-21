import test from 'node:test';
import assert from 'node:assert/strict';
import { Scene, Vector3, Vector4 } from 'three';
import { createQuake, quakeDrop, renderQuake } from '../src/game/quake.js';
import { QUAKE_TIME } from '../src/game/defense.js';

test('Gempa folds every plate below the pitch and closes the same footprint', () => {
  for (const tier of ['low','high']) {
    const scene = new Scene();
    const q = new Vector4();
    const draw = createQuake(scene,{uQuake:{value:q}},{tier});
    const center = new Vector3(1.4,0,-3.2);
    const group = scene.getObjectByName('gempa');
    assert.equal(group.children.length,3);
    assert.ok(!group.visible);
    draw({center,quakeAge:.62},640);
    assert.deepEqual(group.position,center);
    const g = scene.getObjectByName('quake-terrain').geometry;
    g.computeBoundingBox();
    assert.ok(g.boundingBox.max.y <= 0 && g.boundingBox.min.y < -.2);
    const low = quakeDrop(q,center);
    assert.ok(low < -.18);
    assert.equal(Math.abs(quakeDrop(q,new Vector3(8,0,0))),0);
    draw({center,quakeAge:QUAKE_TIME-.5},640);
    assert.ok(quakeDrop(q,center)>low && quakeDrop(q,center)<0);
    draw({center,quakeAge:-1},640);
    assert.ok(!group.visible && q.length()===0);
  }
});

test('Gempa renders in the depression without feeding height back into gameplay', () => {
  const q = new Vector4(0,0,5,1);
  const actors = [new Vector3(),new Vector3(.4,.11,0),new Vector3(7,0,0)].map(pos=>({pos}));
  const saved = actors.map(({pos})=>pos.clone());
  const post = {render() {
    assert.ok(actors[0].pos.y<0 && actors[1].pos.y<0);
    assert.equal(actors[2].pos.y,0);
    throw new Error('interrupted render');
  }};
  assert.throws(()=>renderQuake(post,.016,null,q,actors),/interrupted render/);
  assert.deepEqual(actors.map(a=>a.pos),saved);
});
