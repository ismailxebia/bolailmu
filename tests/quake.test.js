import test from 'node:test';
import assert from 'node:assert/strict';
import { Scene, ShaderLib, Vector3, Vector4 } from 'three';
import { createQuake, quakeDrop, renderQuake } from '../src/game/quake.js';
import { QUAKE_TIME } from '../src/game/defense.js';
import { createCoastGround } from '../src/world/pesisir/ground.js';
import { createSharedUniforms } from '../src/world/shared.js';

test('Gempa retains the live coastal surface and cuts bare sand before the grass branch', () => {
  const scene = new Scene();
  const shared = createSharedUniforms({ parkMap: {}, lampMap: {} });
  const coast = createCoastGround({
    shared, detailTex: {}, coastMap: {}, coast: {value: new Vector4()},
    reflection: { attach() {}, texture: {} },
  });
  scene.add(coast.mesh);
  createQuake(scene, shared, {tier:'low'});
  const patch = scene.getObjectByName('quake-terrain');
  const compile = material => {
    const shader = { ...ShaderLib.standard, defines: material.defines, uniforms: {} };
    material.onBeforeCompile(shader);
    return shader;
  };
  const field = compile(coast.mesh.material), cracked = compile(patch.material);
  assert.notEqual(coast.mesh.material.customProgramCacheKey(), patch.material.customProgramCacheKey());
  assert.equal(patch.layers.isEnabled(0), false, 'exclude the mirror sampler from its own pass');
  assert.equal(patch.layers.isEnabled(2), true);
  for (const key of ['uCoastMap', 'uCoast', 'uDetail', 'uTrail', 'uQuake', 'uLineStyle']) {
    assert.equal(cracked.uniforms[key], coast.uniforms[key], key);
  }
  assert.ok(field.fragmentShader.indexOf('if (inside) discard') > 0);
  assert.ok(field.fragmentShader.indexOf('if (inside) discard') < field.fragmentShader.indexOf('if (sandy <'));
  assert.equal(cracked.defines.QUAKE_PATCH, 1);
  assert.match(cracked.vertexShader, /cGround\(p\)/);
  assert.match(cracked.fragmentShader, /quakeSand = sandy/);
  assert.ok(cracked.fragmentShader.indexOf('vec3 surface = diffuseColor.rgb') >
    cracked.fragmentShader.indexOf('diffuseColor.rgb = alb'));
  coast.dispose();
});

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
