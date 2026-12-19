# Quaternius Standard · Character sources for a future Godot port

Copy this directory as a unit. All companion files use relative paths. These assets come from the Standard edition of [Universal Base Characters by Quaternius](https://quaternius.itch.io/universal-base-characters). See the [CC0 1.0 license](LICENSE.txt) and the [game guide](../../../DESIGN.md). The archive contains glTF sources only. It includes no `project.godot`, GDScript, match scenes or animation clips.

## Choose the source files

| Folder | Use | Location in `Universal Base Characters[Standard].zip` |
|---|---|---|
| [body](body/) | [Superhero_Male_FullBody](body/Superhero_Male_FullBody.gltf) is the original body used for the game. [Superhero_Female_FullBody](body/Superhero_Female_FullBody.gltf) is an alternative. Both have 65 joints. | `Base Characters/Godot - UE` |
| [hair-rigged](hair-rigged/) | Skinned hair and facial parts with 65 joints for inspecting or adjusting the skeleton. | `Hairstyles/Rigged to Head Bone/glTF (Godot -Unreal)` |
| [hair-static](hair-static/) | Parts centered at the origin for manual attachment to the head. | `Hairstyles/Origin at 0/glTF (Godot)` |
| [textures](textures/) | Base color, Godot normal maps, body roughness, eyes and extra light skin variants. | Godot package and `Base Characters/Textures` |

Both hair folders contain `Eyebrows_Female`, `Eyebrows_Regular`, `Hair_Beard`, `Hair_Buns`, `Hair_Buzzed`, `Hair_BuzzedFemale`, `Hair_Long` and `Hair_SimpleParted`. The bodies include eyebrows, so check for duplicate geometry before adding another pair. The filename `T_Superhero_Male_Ligh.png` preserves the spelling in the original package.

## Future Godot 4 import

1. Copy this entire directory somewhere like `res://art/quaternius/`. Preserve the sibling folders. Each `.gltf` references its adjacent `.bin` and images in `../textures/`. Open the body `.gltf` in the FileSystem dock. See [Godot's guide to 3D formats](https://docs.godotengine.org/en/stable/tutorials/assets_pipeline/importing_3d_scenes/available_formats.html).
2. Inspect the imported scene for `Skeleton3D`, the `Head` bone, both wrists, the feet and skin. Keep customizations in an inherited scene or a player scene that instantiates the import. Reimport after source changes.
3. For static hair, add a `BoneAttachment3D` under `Skeleton3D`, select `Head` and attach the mesh from `hair-static` as a child. Adjust offset, rotation and scale in the rest pose. Rotate the head to check placement. For rigged hair, match the bind pose and skin to the body skeleton. Drive the head and hair with one armature.
4. Supply animations compatible with the rig. For clips from another rig, review `BoneMap` and `SkeletonProfileHumanoid` on both skeleton imports. Check the pelvis, fingers and toes manually using [Godot's retargeting guide](https://docs.godotengine.org/en/stable/tutorials/assets_pipeline/retargeting_3d_skeletons.html). [rig-map.json](../rig-map.json) maps glTF names to the web rig. Godot needs its own `BoneMap` resource.
5. Check forward orientation, right-foot kick direction, sole height and ball radius in meters. The source kit contains the original shape. To match the web game, use the [fitted kit geometry](../../../src/assets/universal/player.gltf.json), transfer the materials and bind-space patterns, and port the IK, camera and gameplay logic separately. The web clips cover idle, walk, jog and sprint only.

## Compare with the in-game rig

To inspect the fitted body and locomotion clips, copy [player.gltf.json](../../../src/assets/universal/player.gltf.json) into the Godot project as `PlayerWeb.gltf`. Leave the web original in place for the build. This glTF 2.0 file contains an embedded buffer, 53 joints and four clips named `Idle_Loop`, `Walk_Loop`, `Jog_Fwd_Loop` and `Sprint_Loop`. Compare it with the 65-joint source in `body` before deciding whether to retarget.

The web materials load separate textures from the [Universal folder](../../../src/assets/universal/) and draw kit graphics through [universalKit.js](../../../src/game/universalKit.js). The glTF alone lacks the final colors and kit patterns. See the [rigging section](../../../DESIGN.md#rig) for scale, orientation and bone placement. The game computes kicking, catching and throwing poses at runtime.

## Provenance and offline verification

- The source ZIP used to prepare these assets has SHA-256 `fdbf1804c90dfc1ea03e992bff7da2dfd1a79318e13270a660180f9308455f40`.
- All 18 Godot glTF and buffer pairs are included. The `.bin` contents are unchanged. Only image URIs changed in the glTF files. Identical textures share one copy. Both bodies now reference `T_Eye_Normal.png` in place of `T_Eye_Normal_png.png`. The male body references `T_Hair_1_Normal.png` in place of `T_Hair_1_Normal_png.png`. Normal maps match the `Normals Unity - Godot` variant.
- For future asset work, run `node art-source/quaternius/verify.mjs` from the repository root to inspect structure, paths, buffers, textures and bone mapping. It works without the original download. An editor import test is a separate step.
- The glTF workflow requires none of the Unity or Unreal FBX files, original ZIP, preview images or texture variants for other engines. The web application does not import this source directory.
