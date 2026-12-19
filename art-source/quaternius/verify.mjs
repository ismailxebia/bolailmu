// Offline checks for the source glTF files and the web skeleton mapping.
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, 'godot')
const json = file => JSON.parse(readFileSync(file, 'utf8'))
const map = json(join(here, 'rig-map.json'))
const joints = g => g.skins[0].joints.map(i => g.nodes[i].name)
const parents = g => new Map(g.nodes.flatMap(node =>
  (node.children ?? []).map(i => [g.nodes[i].name, node.name])))
const web = json(resolve(here, '../../src/assets/universal/player.gltf.json'))
const target = joints(web)
const parent = parents(web)

assert.equal(target.length, 53)
assert.equal(Object.keys(map).length, 65)
assert.deepEqual(new Set(Object.values(map)), new Set(target))
const images = new Set()
for (const [directory, count] of [['body', 2], ['hair-rigged', 8], ['hair-static', 8]]) {
  const dir = join(root, directory)
  const files = readdirSync(dir).filter(name => name.endsWith('.gltf'))
  assert.equal(files.length, count, directory)
  for (const name of files) {
    const file = join(dir, name)
    const g = json(file)
    assert.equal(g.asset.version, '2.0', file)
    assert.equal(g.animations?.length ?? 0, 0, file)
    for (const { uri, byteLength } of g.buffers) {
      assert.match(uri, /^[\w-]+\.bin$/)
      assert.ok(readdirSync(dir).includes(uri), uri)
      assert.equal(readFileSync(join(dir, uri)).length, byteLength, file)
    }
    for (const { uri } of g.images) {
      assert.match(uri, /^\.\.\/textures\/[\w-]+\.png$/)
      const path = resolve(dir, uri)
      assert.ok(readdirSync(dirname(path)).includes(uri.split('/').at(-1)), uri)
      images.add(path)
    }
    if (directory === 'hair-static') {
      assert.equal(g.skins?.length ?? 0, 0, file)
      continue
    }
    const source = joints(g)
    const from = parents(g)
    assert.equal(source.length, 65, file)
    assert.deepEqual(new Set(source), new Set(Object.keys(map)), file)
    for (const bone of source) {
      if (bone === 'root') continue
      const expected = bone.includes('_leaf_') ? map[bone] : parent.get(map[bone])
      assert.equal(map[from.get(bone)], expected, name + ' / ' + bone)
    }
  }
}
for (const variant of ['T_Superhero_Male_Ligh.png', 'T_Superhero_Female_Light_BaseColor.png']) {
  images.add(join(root, 'textures', variant))
}
assert.equal(images.size, 14)
for (const file of images) {
  const png = readFileSync(file)
  assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', file)
  assert.ok(png.readUInt32BE(16) > 0 && png.readUInt32BE(20) > 0, file)
}
console.log('OK: 18 glTF, 18 buffers, 14 PNG, 65 source joints → 53 web joints')
