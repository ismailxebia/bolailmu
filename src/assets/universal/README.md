# Universal player

See the [character and gameplay guide](../../../DESIGN.md) for duplication,
kit shaders and rigging, and [Godot sources](../../../art-source/quaternius/godot/README.md)
for the original 65-joint models and their import instructions.

The game uses this player by default. Append `?player=classic` to compare the
original player on the same pitch.

The mesh is Quaternius' `Superhero_Male_FullBody` from Universal Base Characters
Standard (Godot / UE), with the included eyes, brows and `Hair_SimpleParted`.
See [LICENSE.txt](LICENSE.txt) for the kit's CC0 dedication. The game uses the
light skin, brown eyes and tinted hair base colours.

The glTF stores a fitted mesh with geometry for the sleeves, shorts, socks and
boots. [universalKit.js](../../game/universalKit.js) applies the kit graphics
in bind space and uses the palette from [outfit.js](../../game/outfit.js).

The opponent uses the same fitted body and 53-joint rig with an independent
maroon number-4 kit, skin and eye tints. `opponent-head.gltf.json` combines the
CC0 Quaternius `Hair_Long`, `Eyebrows_Regular` and `Hair_Beard` static meshes
with embedded geometry buffers. [character.js](../../game/character.js) hides
the default parted hair and attaches those three parts to `head-frame`; the
runtime assigns their materials. The long-hair vertices are locally fitted to the
fitted Universal scalp with a small outward margin to prevent poke-through.
`opponent-hair.png` and `opponent-hair-normal.png` provide the original hair color
and normal detail with a dark runtime tint. Source meshes and textures live in
[art-source/quaternius/godot/hair-static](../../../art-source/quaternius/godot/hair-static/)
and [art-source/quaternius/godot/textures](../../../art-source/quaternius/godot/textures/),
covered by the same [kit license](LICENSE.txt).

The skeleton, inverse bind matrices and four locomotion clips come from the
[original player](../player.gltf.json). In the fitted mesh the twelve extra
finger and toe tip weights go to their parent joints. The original rig drives
all three parts directly, with no per-frame retargeting. Run `npm test` to
check the weights and compare the two players' joint transforms.
