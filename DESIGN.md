# Bola Ilmu · Character, gameplay and shader guide

**To add a player, start with the [fitted Universal character](src/assets/universal/player.gltf.json).** Call `createCharacter` once per actor. Customize that instance and keep the 53-joint rig, four locomotion clips and boot contact checks intact. For a player with a different kick or visual effect, follow the [new shot workflow](#new-shot). Use the [65-joint source assets](art-source/quaternius/godot/README.md) for body edits or a future Godot port.

This guide covers the Universal characters, goalkeeper, outfield opponent, ball, shot effects and the Anime and Normal match styles. The renderer also retains two experimental styles. It identifies optional examples and source assets separately. When changing a value or the order of operations, update the relevant tests and section here. Use the linked functions to locate code as line numbers change.

## Find your task

| Task | Start here | Also check |
|---|---|---|
| Duplicate a player or create an opponent | [02 · Duplication](#duplication) | [06 · Frame order and ball ownership](#frame) |
| Locate the original models and Godot files | [01 · Asset sources](#assets) | [Godot notes](art-source/quaternius/godot/README.md), [joint map](art-source/quaternius/rig-map.json) |
| Change the kit, number, skin, face, hair or gloves | [03 · Appearance](#kit) | [09 · Shader quality](#shader) |
| Replace a mesh or prepare a rig in a 3D editor | [04 · Rigging and export](#rig) | [Rig equivalence tests](tests/character.test.js) |
| Fix running, dribbling, foot placement or kicking | [05 · Movement and ball control](#movement) | [06 · Physics](#frame) |
| Tune passing practice, cursor handoff or first touch | [05A · Passing lab](#passing-lab) | [Passing tests](tests/passing.test.js) |
| Tune team play, captain skills, switching or keeper outlets | [05B · Small match](#small-match) | [Pair tactics](src/game/pairTactics.js), [match tests](tests/smallMatch.test.js) |
| Change goalkeeper decisions, catches or throws | [07 · Goalkeeper](#keeper) | [08 · Ultimate saves](#ultimate) |
| Tune the opponent's appearance, pressing, tackles or falls | [07A · Outfield opponent](#opponent) | [02 · Duplication](#duplication), [06 · Ball ownership](#frame) |
| Change the 1v1 lineup or Anaconda | [02 · Roster](#roster) | [08 · Anaconda](#anaconda), [roster tests](tests/roster.test.js) |
| Give a new player a different kick or effect | [08 · New shot workflow](#new-shot) | [02 · Duplication](#duplication), [05 · Contact](#movement) |
| Adjust the opponent’s volley, flames or shield decision | [08 · Fire Tornado](#fire-tornado) | [Fire Tornado tests](tests/fireTornado.test.js) |
| Change the camera, sound or water | [08 · Sharky Shot](#ultimate) | [09 · Rendering costs](#shader) |
| Test on another device or track down a regression | [10 · Verification](#verification) | [11 · Troubleshooting](#diagnosis) |

### Run a fresh checkout

Use a Node.js version supported by the Vite release in [package-lock.json](package-lock.json). The current range is `^20.19.0 || >=22.12.0`. Run these commands from the project root. On a fresh checkout, `npm ci` installs the locked dependencies. If the correct dependencies are already installed, start the server directly.

```sh
npm ci
npm run dev
```

Open the URL printed by Vite. The picker opens in **1 vs 1**. Choose a character or switch to **5 vs 5** and select a team. A fresh match starts in **Kampung** with the **Anime** style. Press **P** or tap the map button to choose Kampung, Taman, Lapangan Desa Penari, Pesisir or Kebun Teh. Use the arrow keys and Enter to select a map or Escape to close the menu. The menu follows [MAP_LIST](src/maps/index.js). Open Kebun Teh directly with `?map=teh`. Open the coastal pitch directly with `?map=pesisir`. Use `?map=park` for Taman. Use `?map=makam` to open Lapangan Desa Penari directly. Press **G** or tap the brush to switch between Anime and Normal. Switching maps retains the current style. Start with `?map=park&cam=low&time=day&style=normal&debug` and compare it with `?map=kampung&cam=low&time=night&style=anime&q=low&debug`. The `?player=classic` option changes only the yellow Player when selected. The goalkeeper still uses Universal.

## 01 · Asset sources and project layout
<a id="assets"></a>

| What you need | Where to find it | Contents and scope |
|---|---|---|
| Original body | [Quaternius Universal Base Characters](https://quaternius.itch.io/universal-base-characters), Standard edition. Local copy of [Superhero_Male_FullBody.gltf](art-source/quaternius/godot/body/Superhero_Male_FullBody.gltf) | Body, eyebrows, eyes and 65 joints. This glTF contains no animation clips. The archive path is `Base Characters/Godot - UE/`. |
| Reference game rig | [src/assets/player.gltf.json](src/assets/player.gltf.json) | Classic mannequin from the [Universal Animation Library](https://quaternius.itch.io/universal-animation-library). Supplies 53 joints, inverse bind matrices and four clips. Keep it as the test reference. |
| In-game player and goalkeeper body | [src/assets/universal/player.gltf.json](src/assets/universal/player.gltf.json) | Fitted mesh with embedded buffers, skeleton and animations. The game can animate it directly without retargeting 65 joints each frame. |
| Runtime textures | [skin.jpg](src/assets/universal/skin.jpg), [hair.jpg](src/assets/universal/hair.jpg), [eyes.png](src/assets/universal/eyes.png) | `dressUniversal` loads the light skin, tinted hair and brown eyes separately. The [textures folder](art-source/quaternius/godot/textures/) contains the original high-resolution maps. |
| Goalkeeper hair and facial features | [keeper-hair.gltf.json](src/assets/universal/keeper-hair.gltf.json) | One static mesh with a buzz cut, eyebrows and beard. Attaching it to `head-frame` makes it follow the head bone. |
| Opponent hair and facial features | [opponent-head.gltf.json](src/assets/universal/opponent-head.gltf.json) | Three static meshes: `Hair_Long`, `Eyebrows_Regular` and `Hair_Beard`, with embedded geometry buffers. The long hair is locally fitted to the Universal scalp and uses separate color/normal textures with an independent dark tint. |
| Source rigs and variants | [Godot folder](art-source/quaternius/godot/) | Two bodies, eight rigged hair and facial parts, and eight static equivalents. Keep the folder layout, `.bin` files and textures together. These art sources live outside `src` and `public`. |
| Licensing | [Standard kit license](art-source/quaternius/godot/LICENSE.txt), [runtime copy](src/assets/universal/LICENSE.txt), [asset notes](src/assets/universal/README.md) | Quaternius lists CC0 1.0 for the character kit. Document the source and license of each new asset separately. The kit license covers only the associated assets. |

**Two files share a name.** `src/assets/player.gltf.json` is the classic reference. `src/assets/universal/player.gltf.json` is the default character. Both contain glTF 2.0 data. The `.json` suffix and `new URL(..., import.meta.url).href` in [character.js](src/game/character.js) let Vite emit them as build assets. Dropping the 65-joint art source into the default path would break bone, clip and material lookups.

**History.** Use `git show --stat 8848410` for the original game and player, `e353c9e` for the Universal fit, `566c805` for the goalkeeper hair and rig, `4a8e1d2` for the grip and run, and `976d651` for the ultimate collision. The repository contains the finished meshes. The original fitting script, production Blender files and full animation library are unavailable here. Reuse the fitted mesh to reproduce the current silhouette exactly.

**Moving between devices.** Copy the full project, including `art-source/`, `src/assets/`, `src/game/` and the lockfile. The `dist/` folder contains only the built application. All required paths are project-relative. The original computer's Downloads folder is unnecessary.

## 02 · Duplicate a character independently
<a id="duplication"></a>

### Select a character for 1v1
<a id="roster"></a>

[roster.js](src/ui/roster.js) supplies the card order, names, numbers, skill labels, local portraits and CPU pairing. [main.js](src/main.js) awaits the modal before building a WebGL scene. The shirt button destroys the match, retains the map, time and style, then reopens the selector. Switching maps retains the selected hero and current energy. The touch **Reset** button shares the **R** action in [input.js](src/game/input.js). It restores both teams and the ball to kickoff, clears pending kicks and cancels active effects.

| Selected ID | Human attack toward +X | CPU attack toward −X |
|---|---|---|
| `player` | Yellow Player, Sharky Shot | Merah, Fire Tornado |
| `opponent` | Merah, Fire Tornado | Yellow Player, Sharky Shot |
| `ujang` | Ujang, Anaconda | Merah, Fire Tornado |

- The string `opponent` identifies the red **appearance**. The variable `opponent` always controls the CPU, regardless of shirt color. The human owns `player`, Q, the touch meter and `ultimate`. The CPU owns `opponent.player`. Each has its own mixer and skeleton. One ball, one duel and two keepers serve either pairing.
- `shot` is the ground attack. `fireTornado` is the volley. Assign the ground attack to its actual owner's `ultimate` field for contact and interruption. Pass the correct shot to each defending keeper. The fire tackle belongs to CPU Merah. Slide and allied keeper controls stay with the human. Ujang uses Gempa on E. The other two heroes use Pusaran. An enemy volley opens the three-second shield decision. In 5v5 the same choice also covers CPU Sharky Shot. Regular shots always stay in live play.
- Build the crowd from Merah's root whichever side owns it. Its hair parts supply both crowd variants. Ujang uses the Universal skeleton with a scaled green and gold shirt pattern, number 7, and two animated ribbons in the existing head frame. [Ujang](src/assets/ujang.jpg) and [Merah](src/assets/tornado.jpg) use original generated illustrations for their cards and cut-ins. Only the selected portrait and wordmark are uploaded for the human cut-in.

### Choose the actor's role

| Role | Appearance factory | Controller |
|---|---|---|
| Controlled player | `await createCharacter()` | `new Player(character, colliders, bounds, map.start)` |
| Another Universal player | `await createCharacter(undefined, 'universal')` | Create a separate controller. The explicit variant selects Universal even with `player=classic` in the URL. |
| Outfield opponent | `await createOpponentCharacter()` | `new Opponent(opponentCharacter, colliders, bounds, map.field)`. Share one `DuelSystem` with the controlled player, ball and keeper. See [07A](#opponent). |
| Idle NPC, spectator or preview | Same factory | Supply a pose and call `character.update` directly. Keep the actor outside ball control. |
| Goalkeeper defending the right goal | `await createGoalkeeperCharacter()` | `new Goalkeeper(keeperCharacter, colliders, bounds, map.field)` |

`createCharacter(loader, variant)` accepts a loader as its first argument. `createGoalkeeperCharacter(loader)` loads the body and hair in parallel. Each factory call builds its own `root`, `model`, bones, mixer, animation state and materials. The Universal body, hair and eyes of a single actor share a skeleton. Different actors need separate skeletons. `Player.pos` or `Goalkeeper.pos` points to the same vector as `root.position`. Use `.copy` or `.set` to preserve that reference.

### Example · Add a red-shirted NPC

This optional example extends the current controlled-player, outfield-opponent and goalkeeper scene. Insert the first block into `init` in [main.js](src/main.js) after creating the goalkeeper and before `addLampLightToScene` and `tagScene`. The file already has the necessary imports.

```js
const extra = await createCharacter(undefined, 'universal')
extra.root.name = 'red-player'
extra.root.position.set(-4, 0, -3)
extra.root.rotation.y = Math.PI / 2
extra.root.updateMatrixWorld(true)
extra.snapFeet()

// Run the existing kit hook, then change only this actor’s jersey uniform.
const mat = extra.material
const applyOriginalKit = mat.onBeforeCompile
const red = new THREE.Color('#ba303c')
mat.onBeforeCompile = function (shader, renderer) {
  applyOriginalKit.call(this, shader, renderer)
  shader.uniforms.jersey.value = red
}
scene.add(extra.root)
const extraPose = {
  speed: 0, vel: new THREE.Vector3(), yawRate: 0,
  accelFwd: 0, accelSide: 0, look: ball.pos,
  carrying: false, touching: false
}
```

Add the following line in `frame` immediately after `shot.update(realDt, dt)`. An ambient NPC uses world time to keep moving during the cinematic hold. Use `dt` for an actor that must stay synchronized with gameplay.

```js
if (worldDt > 0) extra.update(worldDt, extraPose)
```

The NPC should breathe and look toward the ball. Its jersey should be red, the player's yellow and the goalkeeper's green. This example adds no collisions, team logic, input, custom number or ability to win possession. To change the color after compilation, call `red.set('#1767cf')`. For a permanent kit system, pass per-actor data from the factory through `dressUniversal` to `applyKitShader`. The team roster supplies the kit variant and shirt number. GLSL draws the number.

### If the NPC needs to run or compete for the ball

1. Create a controller with the new character, a distinct spawn point and the active map's `colliders` and `bounds`. `Player.update(dt, input, camera, ball)` updates the rig internally. Remove the direct `extra.update` call for that actor.
2. Supply independent `{x, y, sprint, charging}` input. The `x,y` axes are camera-relative. For AI moving in world space, project its direction onto the camera's right and forward axes as in [player.js](src/game/player.js), or separate input conversion from locomotion. Reusing a joystick for both actors produces mirrored commands.
3. Use the rig and a simple path controller for an NPC that only moves. `Player._control` can take possession even with zero input. `DuelSystem` grants control to the current owner or one deterministic loose-ball candidate through `controlAllowed`; keep that gate on every additional outfielder.
4. Keep one `Ball` per match. Capture one starting position, update the player and opponent, resolve body and tackle contacts, integrate ball physics once, then handle keeper contact with the active attacker. When the keeper holds the ball, cancel planned touches for every attacker. Additional outfielders also need explicit ownership, body separation, reset, energy and camera-focus rules.
5. Prioritize grass marks by distance and importance. `createTrail` accepts at most eight stamps per frame. Reserve room for the ball and effects. Add a test with two players reaching the ball simultaneously before treating multiplayer possession as complete.

**Keep actor state independent.** Calling `Object3D.clone(true)` on `root` and reusing old mixer, controller or bone references can couple the actors. If you add caching, keep an undressed template in bind pose and call `SkeletonUtils.clone` from `three/addons/utils/SkeletonUtils.js` on the entire subtree before dressing it. Clone mutable materials and any geometry you plan to reshape, especially the keeper sleeves. Rebuild the material hooks and rig for each actor. Retain shared textures until the last user releases them. Trigger a kick on one actor and check that the other actor's bones, jersey and foot anchors stay independent.

## 03 · Kits, numbers, faces and accessories
<a id="kit"></a>

### Pesisir rendering

[The map builder](src/maps/pesisir.js) composes the [coast, boats, village, plants, islands and sea](src/world/pesisir/) with shared Kampung and Makam materials. Both the sea and the wet sand sample the same planar mirror. Call `reflection.attach(mesh)` for both so neither reads the active framebuffer during a mirror refresh. Check every second frame for WebGL errors on desktop and low quality.

### How the game assembles a Universal character

[Ujang’s headband](src/game/headband.js) follows the bind-space head frame. The upper and lower edges fit the hair at different radii. The knot and both ties share that frame. Keep eyebrows below the hair compression window. The kit shader masks specular highlights on the central nose and lip area and anime lighting uses the same mask for the rim. Check both Ujang and Merah in backlight and profile.

[character.js](src/game/character.js) loads the raw scene, sets the `model` scale, calls [dressUniversal](src/game/universalKit.js), builds the `root → model` hierarchy, updates world matrices and then measures the rig. The player scale is `0.91` and the keeper scale is `0.95`. The kit coordinates below refer to the mesh before that scaling.

| glTF material | Runtime mesh | Vertices / triangles | Surface |
|---|---|---:|---|
| `player-kit` | `player-body` | 8,437 / 15,014 | Skin and shader-drawn kit details, roughness 0.72 |
| `player-hair` | `player-hair` | 1,403 / 2,285 | Side-parted hair and eyebrows, double-sided, roughness 0.78 |
| `player-eyes` | `player-eyes` | 556 / 768 | Eyes, roughness 0.34, no shadow casting |
| `keeper-hair` from a separate file | `keeper-hair` | 1,708 / 2,848 | Static mesh with a material created by the keeper factory |

`dressUniversal` finds every `SkinnedMesh` and looks up `parts` by `mesh.material.name`. Register a fourth material before introducing it, or keep a rigid accessory in a separate static mesh. All three skinned meshes receive shadows. `frustumCulled = false` keeps limbs visible when they move beyond the initial pose bounds. In the browser, color maps use `SRGBColorSpace`, `flipY = false` and `RepeatWrapping`. The Node tests skip this texture loading when there is no DOM. Inspect UVs, color and shading in a browser.

### Colors and graphics

- The player uses `KIT` in [outfit.js](src/game/outfit.js). The keeper uses `KEEPER_KIT` and the opponent uses `OPPONENT_KIT` in [universalKit.js](src/game/universalKit.js). The palette maps to shader uniforms as `shirt → jersey`, `trim → navy`, `shorts → shorts`, `sock → whiteKit`, `boot → cleats` and `sole → sole`, plus `gloveMain` and `gloveAccent`. `whiteKit` also colors stripes, laces and the number border. Give socks a separate uniform if only they should change.
- In that order the player colors are `#f0b33a`, `#22345c`, `#22345c`, `#f3efe6`, `#e0573b` and `#f4efe4`. The keeper colors are `#20b47f`, `#142a30`, `#1c2833`, `#e9f6ef`, `#1e242b` and `#eef4f0`. Keep the global palettes unchanged when customizing one actor.
- The Universal player's skin and hair materials in `parts` use tints `0xffffff` and `0x594238`. The keeper uses `KEEPER_KIT.skin` and `KEEPER_KIT.hair`. Changing `KIT.skin` alone affects the classic character. For individual eye color, edit that actor's `player-eyes` material.
- The fitted geometry already defines the collar, sleeves, shorts, socks and boots. `applyKitShader` captures `vKit = position` at `<begin_vertex>` before skinning. After `<map_fragment>`, `footballKit(vKit, diffuseColor.rgb)` draws patterns from those original coordinates. The number follows the bending back without sliding across the shirt. Changes to thickness and silhouette require geometry edits.
- Use `edgeAt` with `fwidth` and `stripe` to keep fine lines legible at a distance. The sign of `p.x` selects a side. Use `abs(p.x)` for symmetry. The chest mask uses `z` around `+0.02` and the back mask uses about `-0.05`. `squadNumber(vec2(-p.x, y))` reverses the horizontal axis for a viewer behind the player. Distance functions based on `octagon` draw player number 10, keeper number 1 and opponent number 4 without fonts. The number's vertical center is near `1.27`.
- To support per-player numbers, pass a separate number uniform from the factory into `applyKitShader` and use it to select digit shapes. Keep `isKeeper` responsible for keeper-specific details. Actors can share a program when only uniform values differ. If GLSL source, defines or shader structure change, update `customProgramCacheKey` and recompile. Check contrast in daylight and at night.

| Area | Reference in `footballKit` and the geometry |
|---|---|
| Boots and socks | Boot branch at `y < 0.18`, sock-to-skin boundary at `0.45`, lower-leg branch up to `0.575` |
| Shorts and torso | Shorts start near `0.688`, jersey transition at `0.977`, skin above `1.56` |
| Sleeves | `sleeveEnd = 0.355` for players and `0.672` for keepers. `fitLongSleeves` smooths Y/Z positions and normals where `0.255 < abs(x) < 0.69` and `y >= 1.29`. It preserves UVs, indices and weights. Skipping it leaves a raised ring at the old short-sleeve hem. |
| Badge | `crest` sits on the actor's left near `(0.082, 1.358)`. Check front and back views as the arm rotates. |

### Head and gloves

`head-frame` is a group under `DEF-head`. It gets its initial transform from `skeleton.boneInverses[i].decompose(...)`. Accessories already positioned in the body's bind space can attach directly to this frame. Align assets centered on the head's local origin before attaching them. Use a rigid attachment for a part that follows one bone and skinning for hair or clothing influenced by several bones.

The keeper hides `player-hair`, removes it from the active mesh list, attaches `keeper-hair` to `head-frame` and reuses the hair map. `attachKeeperGloves` adds palm and back pads to `DEF-handL/R` and cuffs to the parent forearms. That adds three meshes per hand, giving the keeper nine active meshes. Fingers remain free to curl. Check both pads, the cuff and the shader's hand color together. Visual pad size and collision capsule radius are independent.

**Classic character.** `dressBody` combines two mannequin parts, reshapes them with `shapeBody` and rebinds the skeleton. `dressHead` builds hair and facial details. The classic shader uses `vBind`, uniforms such as `kShirt` and a roughness patch. Changes confined to this code leave the Universal geometry untouched. Compare both variants with identical input and camera settings.

## 04 · Rigging and mesh preparation
<a id="rig"></a>

**Coordinates.** Use meters and seconds. World Y points up, X runs along the pitch and the side camera looks from +Z. In mesh space +Z is forward and +X is anatomical left. `yaw` is in radians. The world forward vector is `(sin(yaw), 0, cos(yaw))`. At `yaw = π/2` the actor attacks toward +X. `feet[0]` is left and `feet[1]` is right. The separate `side` convention uses `+1` for left and `-1` for right. Camera preset `pitch` values are in degrees.

### Mapping 65 joints to 53

The full [rig-map.json](art-source/quaternius/rig-map.json) uses **raw glTF names** on both sides. `GLTFLoader` strips periods from names before runtime lookups with `getObjectByName`. The examples below show the left side. Mirror the same convention for the right.

| Godot source | Game glTF | Three.js runtime |
|---|---|---|
| `root`, `pelvis` | `root`, `DEF-hips` | `root`, `DEF-hips` |
| `spine_01` through `spine_03` | `DEF-spine.001` through `DEF-spine.003` | `DEF-spine001` through `DEF-spine003` |
| `neck_01`, `Head` | `DEF-neck`, `DEF-head` | `DEF-neck`, `DEF-head` |
| `clavicle_l`, `upperarm_l`, `lowerarm_l`, `hand_l` | `DEF-shoulder.L`, `DEF-upper_arm.L`, `DEF-forearm.L`, `DEF-hand.L` | `DEF-shoulderL`, `DEF-upper_armL`, `DEF-forearmL`, `DEF-handL` |
| `index_01_l`, `middle_02_l`, `thumb_03_l` | `DEF-f_index.01.L`, `DEF-f_middle.02.L`, `DEF-thumb.03.L` | `DEF-f_index01L`, `DEF-f_middle02L`, `DEF-thumb03L` |
| `thigh_l`, `calf_l`, `foot_l`, `ball_l` | `DEF-thigh.L`, `DEF-shin.L`, `DEF-foot.L`, `DEF-toe.L` | `DEF-thighL`, `DEF-shinL`, `DEF-footL`, `DEF-toeL` |

`ball_l/r` denotes the ball of each foot. Each hand's five `*_04_leaf_*` joints merge into their respective `03` joints. Both `ball_leaf_*` joints merge into `DEF-toe.L/R`. Those 12 merges account for the difference. The 53 joints include `root`. Count `skins[0].joints` separately from scene nodes.

### Prepare a replacement mesh

For a kit or head change, follow [section 03](#kit). Use this procedure when the body shape needs to change.

1. Keep the reference character in bind pose. Compare hip height, leg lengths, shoulder orientation, palms, ankles and boot tips. Fit the new mesh to the reference armature. The name map records joint correspondence only. Local rotations, segment lengths and rest poses can differ between rigs.
2. Keep the reference skeleton, hierarchy, `skin.joints` order, inverse bind matrices and four clips from the 53-joint model. Preserve the `Rig` transform. Automatic axis conversion on export can disrupt hip motion. `createRig` reads component index 2 of the local `DEF-hips.position` track when calculating the mean hip height of a clip.
3. For each vertex, remap `JOINTS_0` from the source skin index to the source name, then through the joint map to the destination skin index. Sum weights that land on the same parent. Retain the four largest influences, normalize to 1 and fill unused slots with valid indices of zero weight. Inspect unweighted vertices manually. Raw glTF node numbers and skin joint indices address different arrays.
4. Keep `POSITION`, `NORMAL`, `TEXCOORD_0`, `JOINTS_0` and `WEIGHTS_0` aligned. Preserve UV seams when adding hem loops. Transfer weights to new vertices from the underlying surface. Check shoulders, armpits, elbows, crotch, knees and fingers at extreme angles. Recompute normals after reshaping.
5. Export a separate variant with three primitives and the expected material names. Include all buffers. The current runtime expects JSON with embedded data URIs and loads color textures in the factory. A raw glTF that references a relative `.bin` needs separate handling in Vite.
6. Compare the result with the classic reference using [character.test.js](tests/character.test.js). The tests require the same 53 joints in order, matching inverse binds, valid weights whose sum differs from 1 by less than `1e-5`, and identical bone `matrixWorld` values over 144 frames. Extend coverage to each new variant and keep the original test fixture.

### Animation layers

[createRig](src/game/rig.js) runs while the model is still in bind pose. It records thigh and shin lengths, rest orientations, foot height and head references. Scaling afterward requires fresh measurements and adjustments to reach and collision volumes.

| Layer | Behavior to preserve |
|---|---|
| Clips | `Idle_Loop`, `Walk_Loop`, `Jog_Fwd_Loop`, `Sprint_Loop`. The rig copies clips and drops `root.*` tracks, scale tracks and all position tracks except `DEF-hips.position`. The controller moves the actor across the pitch. |
| Synchronization | Idle advances independently. `gait.phase` and `STRIKE` offsets drive the three moving clips. Phase 0 is left foot strike and 0.5 is right. `gait.cad` measures steps per second. A full cycle takes two steps. `CAD_V/CAD_F` yields 2.75 steps/s at 4 m/s and 3.5 at 6.4 m/s. |
| Blending | Walk blends to jog at 1.5–2.4 m/s, then to sprint at 4.4–6.0 m/s. `restoreClean → mixer.update → saveClean` prevents procedural rotations accumulating each frame. Include newly modified bones in the appropriate restore step. |
| Torso | Acceleration drives forward lean and turning drives lateral lean. While carrying the ball, `upright` distributes the correction 75% and 25% across two lower spine segments. `glance` and the head target direct the gaze. Adjust this layer if the player hunches during a dribble. |
| Feet | Foot anchors are in world space. `solveLeg` uses two-segment inverse kinematics (IK), lowers the hips as needed and releases each foot in small steps when turning. `feet[i]` exposes `pos`, `yaw`, `planted`, `t` and `side`. The foot API projects `pos.y` onto the ground. Read the actual bones for 3D contact. |
| Kick | The `K` curves control pelvis, chest, lean, thigh, knee, ankle and swing direction. `ARM` balances the hands in chest space. Tune these curves together with the support foot and inspect the result from several angles. |

After teleporting, call `player.place(x,z,yaw)` or `keeper.reset()`. These reset foot anchors and related state. For a mesh preview, update world matrices before `snapFeet()`. Calling it every frame cancels kicks and restarts stride transitions.

## 05 · Movement, dribbling and kicking
<a id="movement"></a>

[Input](src/game/input.js) tracks held controls and one-shot actions. `poll()` returns direction and strength. `consume(...)` reads a trigger once. [Player](src/game/player.js) converts input to movement, plans steps and requests contact. The [rig](src/game/rig.js) creates the pose and invokes callbacks. [Ball](src/game/ball.js) owns the shared position and velocity.

| Action | Implementation |
|---|---|
| Movement | WASD or arrow keys move relative to the camera. Full speed is 4 m/s or 6.4 m/s with Shift. The turn limit falls from 13 to 4.8 rad/s as speed increases. Braking is 15 m/s² on a turn and 9 m/s² when input stops. |
| Touch | A fixed joystick in the lower left uses a pointer separate from the canvas. Dead zone 0.12. Sprint starts above 0.92 normalized input magnitude. A second finger can move the camera, kick or tap the ultimate meter. Test `pointercancel` and `lostpointercapture`. |
| Space or kick button | Power `p` reaches full charge in 0.8 s and releases automatically at 1.2 s. Horizontal speed at contact is `9 + 12p` m/s. Lift is `1.6 + 3.8p²` m/s plus up to 1.25 m/s above 90% charge. Sprint adds 2 m/s horizontally and 0.6 m/s vertically. |
| X or Tekel | Slide along the chosen direction when off the ball. Two seconds between slide starts. |
| E or Pusaran | Player and Merah place a six-second water trap. The cast cooldown is two seconds. |
| E or Gempa | Ujang stomps to knock down the opposing outfielder within 4 m and dislodge a carried ball. Six seconds between casts. |
| Q or meter button | `shot.request(...)` checks eligibility and queues a right-footed shot at the opposing goal. |
| R | Cancels the shot, planned touch, kick queue and charge. Resets the ball and keeper. The player stays in place. Spent energy stays spent. |

### Placing a normal shot

[shooting.js](src/game/shooting.js) handles normal shots by the controlled player. The player attacks +X. The opponent and Sharky Shot keep their own targeting. Use `ball.goal` for each pitch and `pitchInput` for both running and aiming, including after rotating the free camera.

| Control in the side camera | Result |
|---|---|
| Tap Space or the ball button for less than 0.16 s | Manual pass along the released direction, using facing if the stick is neutral. |
| Hold and press D | Aim slightly toward the nearer post. Near the center line straight shots can drift to either side with the stride. |
| Hold and press D + W or D + S | Select the upper or lower side of the goal respectively. A diagonal picks a point about 79% of the usable half-width from center. The stick interpolates between the two. |
| Release with no direction | Use facing with 18% of the normal correction budget. Backward, sideways and very acute angles retain manual control. |
| V or the reticle button | Toggle the short arrow during charge. The choice survives map changes. Start with `?guide=0` to hide it. |

1. During a controlled approach, keep the runner on the approach line while the user places the shot. [shotGuide.js](src/ui/shotGuide.js) displays the same plan on one transparent plane. Hiding it leaves control unchanged.
2. On release, snapshot direction and sprint in `kickInput`. Allow 70 ms between lifting the stick or direction keys and the kick button. This grace affects aim alone. From 20% charge, `planKick` limits angular correction according to distance, body alignment and approach angle. Sprint, defender pressure, a long reach, twisting and overcharging can push placement wider. Above 90% the ball can clear the bar. The keeper's position never steers it.
   The straight-shot offset combines 70% body state and 30% variation. `startCharge` samples the variation once and shares it with the guide and released input. Ball position across the hips, stride phase, lateral momentum and turn rate affect the body term. The offset fades toward the wings and with deliberate steering. A full diagonal keeps the selected corner. Keep random draws outside `planKick` and the render loop.
3. `requestNormalKick` stores the selected point on the goal line through the approach and plant. A pass retains its direction. At verified contact compute the vector from the moving ball to the locked point. From that moment gravity, friction, posts, keeper and deflections determine the outcome.
4. Reproduce the upper wing with the ball at `(10, R, -6)` in Taman, facing +X. At medium power compare D, D + W and D + S. Mirror the setup on +Z, change direction after release and repeat in Kampung with its smaller goal. See [shooting tests](tests/shooting.test.js) and [rig and contact tests](tests/football.test.js).

### Dribble touch cycle

1. `_control` checks the area around the feet. The ball must be low (`y < R + 0.12`), within 0.9 m, more than 0.05 m forward, less than 0.6 m to either side and moving at a relative speed below 7 m/s. The player must be clear of cooldowns and kick swings. `hasBall` signals close control while the ball remains free to roll.
2. Control ends when the ball rises, moves beyond 1.8 m or exceeds 7.5 m/s relative speed once the recent-touch protection expires. `touchedT` gives a 0.4 s grace period so a sprint touch can roll ahead.
3. `_kind` chooses `push` to drive forward, `trap` to stop on input release or `drag` for a reversal beyond roughly 1.75 radians. `_mark` targets a point `R + 0.08` behind the ball for a push and its upper surface for a trap or drag. `dragT` suppresses leg pushes for 0.45 s. `turnT` allows half a second for the turn.
4. `gait.phase` and `cad` determine the free foot and swing arrival time. The normal running window is 0.06–0.22 s. On starts and turns, check reach earlier with `ball.predict` and `_hipsRun`. `character.touch(index, touchC, at, callback)` retains a reference to the continuously updated world target. IK guides the foot in and releases it over 0.08 s.
5. `_play` checks reach from the body again, up to 0.8 m for a push and 0.72 m for a trap or drag. `_runAhead` predicts body direction. `rollSpeedFor` solves for the rolling speed needed to reach the next stride target. Look ahead about two steps, 1.7 at sprint speed and 1.3 when preparing a kick, turn or stop. Drag speed is capped at 3 m/s. Keep the ball mesh independent of the foot hierarchy.

### Kick timing and sprint failures

| Stage | Conditions and consequences |
|---|---|
| Queue | `Player.requestKick(opts)` rejects overlapping kicks. The queue waits up to 0.55 s for the player to reach the predicted ball position at `KICK_HIT`. Check distance, lateral offset, momentum and direction before committing. |
| Select foot | Normal kicks use ball side or stride phase. `foot: 'right'` locks Sharky Shot to the right foot. `strikeSide = -1` means right. The player pivots toward a normal or ultimate target via the shortest yaw path over 0.17 s. |
| Plant | `startKick` cancels the pending dribble touch. `plantSpot` places the support foot beside the ball in 0.105–0.179 s depending on entry speed. The body has already advanced one tick when estimating contact distance. Preserve the `tau - dt` correction. |
| Contact | Swing time clamps to `KICK_HIT = 0.26`. After IK, sample 65% of the way from the foot bone to the toe. Its 3D distance to ball center must be less than `ball.R + 0.115`. The callback receives a boolean once. `kickFired` means the check ran. `player.struck` records whether it connected that frame. |
| Follow-through | `TOE_OFF = 0.34`, `KICK_LAND = 0.56` and `KICK_END = 0.64`. `character.kicking` becomes false at 0.56, while `kickTime` returns to -1 at the end of the cycle. The keeper rig shields the whole cycle from the guard overlay. |

If Space sometimes misses during a sprint, watch `kickQueue.wait`, `touchPlan`, `character.kickTime`, `player.struck`, the instep-to-ball distance and `ballRadius`. Applying an impulse on keydown would launch the ball before the boot arrives.

## 05A · Passing lab
<a id="passing-lab"></a>

Choose **Latihan operan** in the roster. This is the isolated exercise for team play. Two yellow outfielders (10 and 07) face a stationary red lane defender. Each uses a separate Universal rig. The partner uses the yellow kit, a seven on the back and blue boots. The drill bypasses the duel AI, keepers, powers and cinematic setup. The field, contacts, lighting, camera and ball remain shared. Use **Duel 1 vs 1** in the roster for the solo mapping.

- **1 / Diam** practices a pass to feet. **2 / Lari** sends the receiver forward and offers a return run. **3 / Dijaga** starts with the defender in the passing lane. Try a direct pass and a through ball from the same setup.
- **J / Oper** sends a ground pass. **K / Terobos** leads the receiver into space. Hold to add pace. Without directional input the drill uses the only teammate. Clear input outside the assistance cone plays a manual pass. **Space / Tembak** shoots. **R / Reset** repeats the exercise. **V** toggles the guide.
- [Input](src/game/input.js) captures action, actor and release direction. [Pass planning](src/game/passing.js) locks the destination and estimates arrival using rolling friction. [PassingLab](src/game/passingLab.js) switches the cursor at confirmed boot contact. During flight the blue number identifies the controlled player. The ring shows the receiving point and a dashed red outline warns of a blocked lane.
- The receiver opens up during braking. Check the swept ball against the posed insteps and leg circles, and resolve the earliest contact. A neutral stick cushions, a late direction opens the touch and sprint pushes farther. A new direction early in flight can leave the assisted route. A command in the final 0.22 seconds queues a return or shot after control. Full first-time redirects remain future work.
- Keep the cursor, intended receiver and physical owner separate. Inspect `window.__park.lab` for `active`, `pending`, `flight`, `owner`, `buffer` and `completed`. Reset clears the previous rig swing and queued input. A block, goal or exit restarts the exercise after a brief result. Run `node --test tests/passing.test.js` for the real-rig scenarios.

## 05B · Small match
<a id="small-match"></a>

A fresh roster starts at **Pilih Karakter** with **Mulai 1 vs 1**. Select **Tim 5 vs 5** to switch to **Pilih Tim**. Reopening the picker from a team match preserves the chosen team. Each side has four outfielders and a keeper. The selected team attacks toward positive X. **Main 2 vs 2** uses the same simulation with two outfielders plus one keeper per side, Kuning against Merah. **Duel 1 vs 1** retains the original player picker. Only **Latihan operan** skips the skill assets and controllers.

| Human team | Captain (ST) | Q with possession | E when defending | CPU |
|---|---|---|---|---|
| Kuning | Player 10 | Sharky Shot | Pusaran | Merah |
| Merah | Merah 04 | Fire Tornado | Pusaran | Kuning |
| Hijau | Ujang 07 | Anaconda | Gempa | Merah |

[Squads](src/game/squads.js) assigns the ST to the front, CM to short support, FB to a wide lane and CB to central cover. Each kit lists numbers in ST, CM, FB, CB, GK order. The captain alone uses the character-specific head. Other outfielders use `partner`, `rivalPartner` or `greenPartner` with a number override. The two keeper rigs are separate. Keep the human captain in `team[0]` and the CPU captain in `rivals[0]` while the cursor moves.

| Input | Attacking | Defending | Own keeper holding the ball |
|---|---|---|---|
| J | Ground pass | Tap to challenge, hold for 170 ms to contain | Quick assisted roll or clearance |
| K | Through ball | Switch, optionally with direction. Manual priority lasts 0.75 s. | Unavailable |
| Space | Shoot | Slide, also on X | Hold up to 1.05 s for full range, aim with movement, release to throw |
| Q / E | Use the selected captain's attack | Use the selected captain's defensive move | Unavailable |
| Z | Perisai Air when available | Choose the shield during a three-second save offer. Space accepts the ordinary save. | Unavailable |

- [SmallMatch](src/game/smallMatch.js) keeps selection, queued kick, destination, flight and physical ownership separate. At boot contact control passes to the runner. Confirm possession through swept leg or boot contact. A keeper holding the ball has priority. Only one player can claim a loose roller per frame. Stable match IDs break ties.
- [Team tactics](src/game/pairTactics.js) reassesses pressure and cover every 0.12 s and on possession changes. The assisted pass compares direction, power, distance, open lanes and pressure around each candidate. A directed through ball can enter empty space. **V** toggles the optional guide, off by default for team play.
- **Keeper distribution.** Space or **Lempar** aims freely, from 3 to 25 m before field clipping. The [HUD](src/ui/passingHud.js) projects the arc from the held ball to an estimated first bounce, using the flight time, gravity and air drag in [keeper.js](src/game/keeper.js). At release solve from the actual glove position. A reachable runner can chase the chosen point. No teammate can redirect that throw. Without input, the keeper chooses a distribution after 3 s in hold.
- [TeamSkills](src/game/teamSkills.js) reuses each captain's existing charge, range, pose, physical contact, keeper contest, visual effects and sound. The meter follows the captain across switches. Dribble with the captain to charge. Each rig has one motion controller per frame. While the strike plays, advance the surrounding actors on the slowed world clock and the boot on the strike clock. A confirmed ultimate goal uses the scoring captain's net impact and celebration before kickoff.
- The red CPU's **Tubrukan Api** tracks the actual carrier. An early pass can foil it. **Pusaran** slows the current opposing carrier. **Gempa** checks each rival once as the wave passes and dislodges only the carrier's ball. Movement, intercepts and goalkeeper decisions continue to use a single shared ball.
- **R** or **Reset** clears the score and restarts. A goal gives kickoff to the conceding side. The 2v2 practice match restarts exits at center. Full matches use [Restart](src/game/restart.js). The clock, halftime and foul rules remain [planned](PLAN-5V5.md).
- **5v5 exits.** Ball stores the first substep beyond the painted line by a full radius, even when a fence returns the ball within the same frame. A valid goal has priority. Earlier interceptions clear the sample. Use the earlier crossing fraction at a corner. Store the spot and award possession to the side opposite the last touch before clearing kick plans. Let physics continue while the nearest eligible taker runs after it. Fade out from 1.04 to 1.42 s, move the players under black, then fade in. Keep the score and captain meters.
- **Throw-in.** Keep the taker outside the touchline and one short option infield. The two-arm solve in [outfieldRig](src/game/outfieldRig.js) raises both shoulders and spreads the elbows. Bring the ball behind the crown, square the shoulders to the throw and keep the thumbs on the back of the ball. Use the current facing at each frame. The midpoint of the knuckles lies behind the ball centre, so include the palm offset when placing the live ball. J picks an outlet. Hold Space and aim to throw into space. Clip the direction inward, turn before the windup and [release at 0.37 s](src/game/throwIn.js) above the forehead. Advance the ball for the remainder of the release frame. Both hands continue to full extension at 0.46 s and recover by 0.78 s. Solve the first bounce from the live palms with the same gravity and drag as keeper throws. CPU restarts automatically. A miss past the end line gives a corner after a defending touch and a goal kick after an attacking touch. Both use an outfielder and the standard kick contact callback.
- **Save window.** In a full match, `TeamSkills.readShot` checks the incoming ground ultimate before advancing physics. A normal kick never triggers the prompt or stalls the ball, regardless of speed. An active shield, a cooldown, a pass or a keeper already diving rules out the offer. Preserve the ball position and velocity, advance mesh rotation and effects, and let the keepers hold their current stance. Space or timeout continues the original flight. Z waits for the wall to rise. Never re-offer for the same shot. Fire Tornado owns its equivalent timer across all match formats.
- Inspect `window.__park.lab` for `active`, `owner`, `holder`, `pending`, `flight`, `skills` and `score`. Run `node --test tests/smallMatch.test.js tests/teamSkills.test.js tests/keeper.test.js`. Check keyboard and touch through a turnover, keeper recovery, a charged throw, a captain switch and a second activation.

## 06 · Frame order, physics and ball ownership
<a id="frame"></a>

The order in the 1v1 path of [the main frame loop](src/main.js) determines the result. Preserve it when moving code between modules.

```mermaid
flowchart TD
  A[Read input, reset and begin the duel] --> B[Queue Q or defense, compute time steps and queue normal kicks]
  B --> C[Save the previous ball position]
  C --> D[Update player and opponent locomotion, actions and rigs]
  D --> E[Resolve actor bodies, tackle sweeps and leg pushes]
  E --> F{Keeper holding or a boot just connected?}
  F -- No --> G[Run Ball.update once]
  F -- Yes --> H[Run Goalkeeper.update with the active attacker]
  G --> H
  H --> I[Finish duel ownership, then update SharkShot with real and simulation time]
  I --> J[Update water, meter, grass, camera and world]
  J --> K[Post-process, draw cut-in and restore camera]
```

| Clock | Consumers and rationale |
|---|---|
| `realDt = min(timer.getDelta(), 1/20)` | Elapsed time capped at 50 ms per frame. Drives cinematic timing, visual charge and water animation. The HUD uses this capped delta for fps. Use a profiler to measure longer stalls. |
| `dt = shot.stepTime(realDt) × defense.rate` | Player and ball simulation. The boot and ball can stop during a held pose. Shield, duel and Fire Tornado rates also apply when active. |
| `worldDt = realDt × shot.worldRate × defense.rate` | Grass, wind, birds, spectators, camera and post-processing. Sharky Shot holds at 0.22×. Anaconda eases to 0.18× over 0.30 s and stays there through compression. |
| `otherDt` | The opponent and both keepers use `worldDt` during Anaconda's cinematic cast and `dt` otherwise. During a breakthrough the beaten keeper finishes the fall in real time. |

### Who can change the ball

- `ball.pos` points directly to `ball.mesh.position`. `Ball.speed` measures XZ speed only. `onGround` allows heights through `R + 0.02`. [pitch.js](src/world/pitch.js) defines `BALL_R = 0.13` m. The player's body radius is 0.32 m and the keeper's is 0.34 m. Body separation in `main.js` is independent of ball collisions.
- `player.ballRadius` normally measures 0.22 m. It drops to zero during a defensive action, a drag or a kick stride through `KICK_HIT + 0.055`. This prevents `pushFrom` knocking the ball aside just before contact.
- `DuelSystem.owner` is the controlled `Player`, `opponent.player`, `'keeper'` or `null`. Only the owner or one deterministic loose-ball candidate receives `controlAllowed`. `DuelSystem.releaseBall` clears possession and applies control locks; a tackle does not grant instant possession. Body separation is independent of ball control.
- `player.struck` or `opponent.struck` skips ball integration for one frame so contact is visible. `keeper.holdingBall` prevents leg pushes and free integration, clears both outfielders' possession, cancels queued kicks and stops charging. It applies during `resist`, `gather`, `hold`, `throw` before release and `pickup` after 0.22 s.
- Call `prevBallPos.copy(ball.pos)` before the player or ball moves. The keeper tests the previous-to-current ball segment against the bones. Run `shot.update` after the keeper while `ball.impact` is still available. Effects read the result. Keep velocity changes out of shaders, cameras, UI and audio callbacks.

### Physics and goal geometry

[ball.js](src/game/ball.js) uses gravity of 9.8 m/s² and rolling deceleration `dv/dt = -0.85v - 0.25`. `rollDistance` predicts distance. `rollSpeedFor` solves the inverse by binary search. `predict(t, out)` assumes a flat rolling surface without airborne bounces or obstacles. When changing friction, update the prediction, integration and sprint tests together.

`Ball.update` divides travel into steps of about 0.095 m, up to 22 substeps. [colliders.js](src/game/colliders.js) handles XZ capsules with height, posts, the side nets and map boundaries. Players use the back of the net as a footprint. The ball resolves the crossbar, roof and sloping net in `_goalFrame`. `_impact` records the first impact of the tick. Narrow angles can still hit the post. A successful random roll must never teleport the ball across the goal line.

**Goal detection.** Pass the pre-touch ball position into `Ball.update` so dribble pushes count. On each substep, `_crossing` checks the interpolated height and lateral clearance as the centre crosses the mouth from the field. A partial entry can roll back out. Only when the trailing edge clears the paint (`halfLength + lineHalf + R` for the centre) does `goalSide` latch to −1 or +1. The roof, back and side nets never grant entry. A keeper or shield sweep calls `interceptAt(x)` to discard a later crossing in the same step. Both keepers, the duel and Fire Tornado read the same result. Clear it on reset or on distribution after retrieval. In tests, drive the ball across the line. Placing it behind the posts does not score.

| Map | Pitch | Goal width × height | Goal area / penalty area depth | Net depth at ground | Q radius |
|---|---:|---:|---:|---:|---:|
| [Taman](src/maps/park.js), [FIELD](src/config.js) | 50 × 32 m | 5.2 × 2.1 m | 3.5 / 9 m | 1.8 m | 20 m |
| [Kampung](src/maps/kampung.js), `KFIELD` | 40 × 24 m | 3.5 × 1.85 m | 2.2 / 6 m | 1.1 m | 16 m |
| [Lapangan Desa Penari](src/maps/makam.js), `MFIELD` | 40 × 24 m | 3.5 × 1.85 m | 2.2 / 6 m | 1.1 m | 16 m |

Lapangan Desa Penari builds the village, cemetery, vegetation and mist in [world/makam](src/world/makam/). Call `world.prepareScene?.(scene)` after adding all players and the lamp lighting so the mist also affects the characters. Apply the map's Anime and watercolor overrides after the shared style presets.

Use `map.field` for pitch dimensions and `map.bounds` for world movement limits. Reading Taman's `FIELD` directly on other maps gives incorrect distances. Register new maps in [maps/index.js](src/maps/index.js). Check `start`, `ground`, `trailRect`, `prepare`, `build`, `world.ballMesh`, `world.colliders`, environment data and resource cleanup.

### Touchline spectators

[Create the spectators](src/game/spectators.js) with the loaded Universal opponent root before constructing the ball, which copies the collider list. The four groups stand outside the touchlines on all three maps. Each group has its own culling bounds. Edit `GROUPS` to change spacing, clothing, hairstyles and the mix of children and adults. Keep the pitch, corner flags and paths clear. Add the groups before applying night lighting, mist and scene tags.

[The spectator model](src/game/spectatorModel.js) reads the opponent's untouched bind geometry, including the hidden short hair, plus the long hair and eyebrows from the head frame. It reuses the skin and eye textures. Each group shares one skinned mesh. Each viewer has 21 joints. Two finger hinges per hand share the four digits' skin weights, and the thumb has its own pivot. The long-sleeved variant uses `fitLongSleeves` on a copy of the body before simplification. The low tier simplifies the geometry further and limits pose updates to 24 Hz. Dispose skeletons along with scene geometry and materials when switching maps.

The arm poses in [spectators.js](src/game/spectators.js) use local joint rotations. Mirror Y and Z for the opposite side and keep X unchanged. Reversing the forearm roll twists the right elbow. Blend from the current idle pose into the goal reaction and back. Every viewer has a separate idle clock for following play, glancing at a neighbour, calling, waving and short claps. Nearby play draws the torso forward. Reduced motion keeps gentle tracking and goal reactions while suppressing the larger idle gestures and jumps.

Pass the confirmed goal side from `duel.beginFrame` to `crowd.observeGoal` every frame, including zero during normal play. Its rising edge starts applause once for either goal. Update with `worldDt` so the audience slows down with the match. Viewers track the ball during play and the active scorer during a celebration. Their reactions start at different times. Kickoff and manual reset clear the applause state on either side.

Keep the falling leaves on layer 2. The visible shader places them around the camera, but the VSM depth pass also draws receivers and would project the untransformed template at the centre spot. Check the Sore preset at `?map=makam&time=golden&cam=low&style=anime` after changing layers.

## 07 · Goalkeeper
<a id="keeper"></a>

[keeper.js](src/game/keeper.js) decides what to do, moves the body, resolves contact and controls possession. [keeperRig.js](src/game/keeperRig.js) builds on the base locomotion rig to pose the feet, torso, arms, wrists and fingers. Log three values together when diagnosing a bug. `keeper.state` is the action, `alertTier` is the level of readiness and `_rigState.mode` is the pose requested from the rig. For example, `rush` should appear as `run`. The enemy keeper defends +X and the ally defends −X. Use `side` to mirror predictions, area checks, throw targets, goal tests and deflections.

### Decisions and movement

| State | Trigger and behavior |
|---|---|
| `guard`, `brace` | `homeX` starts 0.85 m in front of the goal line. In `relaxed`, the feet stay planted while the keeper watches play. Both keepers use [keeperMotion](src/game/keeperMotion.js) for threat tiers and [keeperRig](src/game/keeperRig.js) for planted weight shifts, breathing, head tracking and glove targets. Based on ball-to-goal distance, `alert` starts around 17 m and clears beyond 19.5 m. `brace` starts below 10 m and eases beyond 12.2 m. Attacker proximity, incoming speed and ultimate pressure also matter. |
| Lateral correction | Ignore small changes as the ball moves between the attacker's boots. Begin adjusting when the gap exceeds 0.28 m in `alert` or 0.18 m in `brace`. Continue until only 0.065 m remains. `setFeet` anchors the support foot. |
| `rush` | Covers the full penalty area, including the space between the two boxes. Compare the keeper and attacker distances to the projected ball 0.32 s ahead. Start closing when a loose roller will enter the area, keeping the collection inside. The normal limits are 7.5 m/s horizontally, 0.6 m in height and 1.2 m/s vertically. A roller below 10.5 m/s that cannot reach the save plane in 1.05 s can also trigger a run. The keeper’s teammate moves out of the lane. An attacker controls the ball when `hasBall` is true and the distance is under 1.8 m. Check save, clearance and throw cooldowns and the ultimate stage. A separate goal-area interception can also trigger `rush` or `kick_clear`. |
| `knee_scoop` | Run toward the ball, brake, bend the knees and lower the hands before collecting it. `isSlowRoll` requires ground contact, speed below 2 m/s and absolute vertical velocity below 0.4 m/s. In `rush` with a grounded ball below 4 m/s, `_canScoop` predicts 0.25 s ahead relative to the braking point and body direction. Faster ground approaches use a 0.26 s lead while running. Ground the knee and replant the support foot before solving glove positions. Keep the palms on the actual ball through the gather. |
| `dive` | `_predictGoalCross` estimates where the ball will reach a plane 0.65 m in front of the goal line. For rollers, intersect the lane at the plane, reject shots going wide and solve the arrival time with `rollDistance`. The keeper can shuffle if the ball is still reachable on foot. When diving, check the choice of `two_high`, `mid_catch`, `low_collapse` or `full_parry`. For a low central drive both hands come down early. Waist and chest shots bring the hands together at the predicted glove plane. The elbows and knees absorb the catch. A lateral push subtracts arm reach and bounds the full flight plus skid. Integrate gravity and damping on either side of the landing time within the frame. Keep lateral roll through a catch until the rise. |
| `dive → recover → hold` | A secured catch retains vertical momentum and roll until landing. The rig cups the ball relative to the posed chest through a supported rise of 0.95 s for a lateral dive or 0.46 s for a high catch. Enable distribution at hold. |
| `gather → hold` | Start at the contact point. For a low catch, close the gloves for 0.14 s and lift over 0.70 s in an arc that clears the knee. The ball settles against the chest at 1.18 m high and 0.235 m forward. A field pickup allows a backstep of up to 0.55 m. |
| `hold → throw` | Once the keeper faces the target and remains planted below 0.05 m/s for 0.52 s, choose one delivery. See [delivery selection](#deliveries) for the overarm and rolling motions. |
| After conceding | `slump → retrieve_goal → pickup → hold → throw`. Wait for any contest or fall to end. Retrieve the ball from the net and leave the goal zone before throwing. `goalClaimed` prevents duplicate scoring. |
| Heavy impact | `resist` may precede `knockback → recover`. After a heavy impact, allow at least 0.75 s and wait for ground contact, then blend the get-up over 1.22 s. `followRebound` lets the keeper pursue a loose rebound when possible. |

### Contact and grip

1. `_collideBall` uses `closestSegments` to sweep the path from `prevBallPos` to the current ball position against 13 world-space capsules from `getCapsules`. They cover two torso segments, the head, four arm segments, two gloves and four leg segments. Respect a post impact and check for a save before any later goal-line crossing or net contact in the same tick. A single endpoint test can miss a ball moving at 38 m/s.
2. `getHandPos` samples along the wrist-to-middle-finger line. The usual glove radius is 0.165 m. Ordinary kneeling scoops use a tighter 0.085 m palm radius. A normal shot needs relative speed under 14.5 m/s to be catchable. Below 0.62 m, the keeper must be reaching in `knee_scoop` or `dive`, the glove must make contact and the hand must be less than 0.20 m above the contact point. A shin block deflects the ball.
3. `cupBall` sets targets on both sides of the ball. `solveArm` controls elbow direction and shoulder reach. `orientGlove` turns the palm toward the ball. Check both hands in world space after posing. On runs, restore the base finger pose after the mixer and damp both grips toward `desiredCurl = 1.04` radians. Open the hands as they reach. Accumulating extra rotations across frames causes finger flicker.
4. During distribution, derive the ball from the posed throwing glove. A second interpolation makes it lag behind. Inspect the wrist, thigh, chest and turf from the side and behind the goal.

### Choosing and animating a delivery
<a id="deliveries"></a>

The keeper makes one decision per possession. `_prepareThrowTarget` sets a small random spread around midfield and resets `throwStyle` to `overarm`. The keeper faces that direction while carrying the ball out or taking a backstep. Once planted for 0.52 s, `_chooseThrow(player)` considers a shorter target on the same bearing. Both deliveries use `state = 'throw'`. The separate `throwStyle` selects the pose and flight path. Hold that choice and target through follow-through even if the attacker moves.

| Detail | `overarm` | `roll` |
|---|---|---|
| Selection | Default under pressure, when an attacker blocks the passing lane or when too close to midfield for a short target. Also available in open play. | Up to 45% on a clear lane. The chance falls as the attacker approaches the keeper or the proposed pass segment. It reaches zero within 3 m of the keeper or 1.6 m of the segment. |
| Timing | 1.12 s total. Release at about 0.76 s. | 1.04 s total. Release at about 0.71 s. |
| Preparation | Load the right leg, turn the chest, swing the right hand wide and back, and extend the left arm toward the target. Drive the right elbow up as the hips turn. | Take a longer left step, lower the hips, hinge forward and dip the right shoulder. Keep the left hand beside the lead knee and sweep the ball outside the right leg. |
| Arm controls | `THROW_R`, `THROW_L` and `THROW_POLE_R`. The palm turns from underneath to behind the ball. Follow through across the body. | `ROLL_R` and `ROLL_L`. Point the fingers down as the palm drives forward. Blend the wrist toward a world-space height near release to remove idle hip bob. |
| Flight | Release above the shoulder. Aim the first landing roughly 74% of the way to midfield and let bounce and friction finish the play. | Target roughly 3 m past the penalty area, with a travel target of 6.5–11.5 m from the keeper. Release just above the turf with zero vertical velocity. `rollSpeedFor` sets the pace and accounts for the initial fall before grass drag takes over. |

`keeperRig.js` evaluates arm curves as cubic Hermite splines in chest-relative coordinates, with keys in `[phase, left, up, forward]` order. Smooth tangents keep the wrist moving through intermediate keys. `setFeet` plants the left boot before the swing and raises the rear heel as weight transfers. The head counters torso twist to keep looking downfield.

Both motions sample phase `THROW_RELEASE = 0.68` even if a long frame crosses that point. The rig poses the hand first. `getThrowBallPos` then derives the ball center from the actual right palm. `_releaseThrow` assigns velocity once, increments `stats.throws` and fires `onThrow`. After release the ball integrates freely while the arm finishes. The throw cooldown is 0.85 s. If the ball appears to detach, inspect the wrist pose and contact frame before adding any interpolation.

For a repeatable test, inject `rng` through the `Goalkeeper` constructor. A constant 0.1 selects the roll on a clear lane and 0.8 selects the long throw. The first draw sets the aiming spread. The second decides the delivery. Keep this stub confined to tests.


## 07A · Outfield opponent
<a id="opponent"></a>

The current scene has one controlled player, one outfield [Opponent](src/game/opponent.js), one shared `Ball` and two goalkeepers. [DuelSystem](src/game/duel.js) coordinates possession, play state and body contacts. [outfieldRig.js](src/game/outfieldRig.js) wraps the base locomotion rig for both outfield characters; its zero-action path preserves the normal clips, dribble timing and kick contact.

### Appearance and ownership

- `createOpponentCharacter` loads a fresh Universal body and `opponent-head.gltf.json`. It hides the default parted hair and attaches locally fitted long hair, regular eyebrows and a beard to `head-frame`. The hair cap was adjusted against the fitted scalp with a small outward margin; it uses `opponent-hair.png` and `opponent-hair-normal.png` with a dark tint. The opponent has independent materials, a darker skin tint, different eyes, a maroon kit and number 4. Do not share its skeleton, mixer or mutable materials with another actor.
- `Opponent` composes its own `Player` for camera-relative locomotion, dribbling and normal kicks. Its AI writes movement input, not ball position. It defends +X and attacks −X after gaining control. The controlled player owns `SharkShot`. The opponent charges [Fire Tornado](#fire-tornado).
- `DuelSystem.beginFrame` reads play state, then preserves the current owner or selects one eligible loose-ball candidate from distance, facing and relative speed. `endFrame` accepts one resulting owner and clears accidental duplicate possession. `releaseBall` makes the ball loose and applies control locks. Keeper possession has priority. An outfielder in a tackle or recovery cannot reserve a loose ball. The keeper treats a nearby dribbling teammate as friendly and cancels a rush or scoop when that teammate gains control. Always pass the human player as the striker to `keeper.update`. At boot contact, check `canStrike` again in case the keeper collected the ball during the swing.
- `playState` is `live`, `keeper_ball`, `ally_keeper_ball`, `goal_left`, `goal_right` or `out_of_play`. Both goal states hand control to the [shared celebration](#goal-celebration). Its completion or a skip requests kickoff.
- The controlled player's normal kick and ultimate requests are rejected while the opponent owns the ball. A reaction or possession loss before Sharky Shot contact cancels its queue/windup without spending energy. A launched shot continues normally.

### Shared goal celebration
<a id="goal-celebration"></a>

[GoalCelebration](src/game/celebration.js) runs one 6.8 s timeline per confirmed goal. [main.js](src/main.js) currently maps `goal_right` (+1) to the controlled player and `goal_left` (−1) to `opponent.player`. This mapping applies to Duel. In team play, `TeamSkills.advanceStrike` passes the actual caster on a confirmed ultimate goal. Ordinary team goals still use the short restart.

[Team reactions](src/game/teamCheer.js) start after a confirmed goal on either side. Each scoring teammate smiles on a staggered clock and raises one fist, pumps both arms or opens both hands. Wait for an existing kick, tackle or fall to finish. The winning side's keeper raises both gloves in the relaxed stance. On an ordinary goal, teammates turn toward the last kicker or the goal during the 1.6 s restart. On an ultimate goal, the two nearest outfield teammates jog toward different spots behind the scorer and brake for other players. The group camera widens on arrival and turns head-on in portrait. Keep the scorer on the solo timeline, update each other rig once in `SmallMatch.settle` and clear the smiles and gestures on kickoff, reset or skip.

```js
celebration.trigger(ball.pos, allowCinema, { scorer, side, defender, ball, goalNet: world.goalNet });
```

- **Ultimate goals.** [Ball](src/game/ball.js) records entry position and velocity at full clearance. An earlier swept save invalidates the sample. Call [markUltimateGoal](src/game/netImpact.js) after the glove and shield sweeps, before either shot exits flight. A new attack must identify its attacking end here. Only the confirmed goal starts the close-up. The net controls the ball for 1.21 s after panel contact, then physics resumes. For a cinematic Anaconda goal, first finish the remaining travel from the line to the panel in up to 0.18 s. If the mesh already rebounded, start the stretch immediately. The banner starts at 0.10 s. Cut to the scorer at 1.55 s or after the volley landing and turn, whichever is later.
- **New maps.** Return the goal net mesh as `world.goalNet`. [Goal net deformation](src/world/goalNet.js) expects world-space unindexed ABC, ACD panels with UVs. Set `field.netDepthTop` when the visible top edge differs from the roof collider. The scoring end temporarily gets a finer mesh that uses the existing net material. Restore the original geometry and discard the spin accents on the cut, skip, restart or map change.
- **Add a character.** Give the new outfielder an independent `Player`, skeleton, mixer and kit material as described above. Pass that `Player` as `scorer`, including when an AI controller owns it. The optional `defender` supplies position and velocity for lane clearance. Each player cycles through the library independently. A new uniform or hairstyle needs no new animation. For a new skeleton, map the spine, head, limbs and optional finger joints in [outfieldRig.js](src/game/outfieldRig.js) and check the hip height and ankle calibration.
- **Hand off animation.** The net shot starts immediately. If the scorer is finishing Fire Tornado, pass `landing = true` to `celebration.update` while the volley owns the rig. The banner continues while the turn and camera cut wait for landing. Run the scorer's rig once per frame. The other player stays in the scene and the keeper can retrieve the ball, then holds it until kickoff. The Universal kit shader lifts the original lip corners around the bind-space mouth seam at y = 1.592. Keep the mouth on the mesh to avoid a second smile below the nose. The crowd, smile, grass marks and [goal camera](src/camera/shotCamera.js) all use the selected scorer. Free camera and reduced motion retain the current view.
- **Add a motion.** Append a record in [celebrationTemplates.js](src/game/celebrationTemplates.js) with a unique `id` and `celeb_` action type. Set the cruise and entry speeds in m/s, braking time in seconds and `slide` for a knee drop or standing plant. Supply at least two strictly time-ordered keys for each of `body`, `left` and `right`. The module header lists each column. Key times are relative to the end of the run at 2.75 s. Negative keys blend out of the real gait. Zero is the last step, knees contact the grass at +0.39 s and the exit ends at +4.05 s. Offset the elbow and wrist beats, let the chest lead, and keep motion through the banner exit. The sampler smooths intermediate keys and limits overshoot at reversals.
- **Time the joints.** The gait supplies most of the arm motion until the last stride. Look toward the crowd 140 ms before the chest turns. Let the chin lag by 55 ms and the wrists follow the elbows by 58 and 84 ms. Weight transfer on the standing pose happens before the planted-foot IK. Keep the slide's knees and trailing toes clear of the ground.
- **Verify.** Score twice per side and test a skip after 0.85 s. Watch the last cleat push off, the knee contact or planted feet, hand clearance above the banner and under the upper bar, and the return to normal movement. Repeat after a volley, near a sideline and in portrait. For a different type of ground contact, update the travel curve, leg solver, grass stamps and camera framing together.

### Decisions and starting distances

The AI reevaluates every 0.12 s while locomotion and physics continue every frame. `engageRadius = 0.28 × halfLength` gives 7 m in Taman and 5.6 m in Kampung. Engagement clears beyond 1.3 times that radius, providing hysteresis. Loose-ball pursuit uses `0.32 × halfLength`, or 8 / 6.4 m. Full pressing also requires the ball carrier to be beyond midfield or within 4.5 m.

| Action | Starting conditions and timing |
|---|---|
| `return` | Move to `0.35 × halfLength` at throttle 0.6 while outside engagement. |
| `chase` / `contain` | Pursue a predicted ball position and stand 0.55 m goal-side. Contain begins around 2.1 m at throttle 0.38. Chase uses 0.85 and only sprints beyond 4.5 m. |
| `cover_box` | Yield the small box and active keeper claims at throttle 0.55. Contest the rest of the penalty area. While the keeper holds the ball, move wide for a pass. |
| `secure` | The first 0.4 s after winning possession: protect the ball at throttle 0.45 before attacking. |
| `fire_charge` | Tubrukan Api works from body contact to 4.8 m. Above 1.8 m, require forward alignment ≥ 0.68. The opponent braces for 2 real seconds, drives at 23 m/s and brakes for 0.21 s. Cooldown 6 s, including misses. |
| `standing_tackle` | The ball is exposed at 0.48–1.05 m. Both the current and predicted 0.10 s directions must have a forward dot product above 0.55. Contact runs from 0.10 to 0.30 s of a 0.48 s animation with a 0.90 s cooldown. |
| `slide` | Target speed exceeds 3.8 m/s, ball distance is 1.35–2.65 m, facing alignment is at least 0.5, the approach is front/side and the predicted 0.28 s path is clear with alignment above 0.55. Cooldown 2 s. |
| `attack` | After `secure`, run toward −X at throttle 0.9 and use a normal kick under close pressure or within 12 m of the left goal. |

AI radii select an action; they never decide its result. Static-map collisions and bounds still constrain every action.

### Tubrukan Api

[Fire charge](src/game/fireCharge.js) is the opponent's off-ball shoulder tackle. During the plant the defender turns toward the carrier's current torso position, including at point-blank range. At push-off, store that bearing and the actual launch position. A clear miss travels the full 4.8 m along the arc regardless of the original gap. After launch, lead movement by up to 0.12 s and allow at most 110°/s of steering within 14° of the launch bearing. Each correction checks the remaining lane for obstacles. A fast lateral cut can evade the shoulder. A queued kick or keeper claim cancels the windup. After launch, losing the target ends steering and prevents a steal. Body contact, a static obstruction or a stoppage can still end the dash early. The action runs through the tackle controller's pose substeps. Only swept torso and shoulder contact triggers the knockdown, sound and brief shirt flames. The impact releases the carrier, redirects a nearby ball by velocity and lets the normal duel claim it after braking. A longer touch stays loose. The 0.50 s fall blends into the existing directional get-up.

The two-second windup uses the unscaled frame clock, including at body contact. Advance it once per frame before the physics substeps. `chargeRate` slows the carrier, ball and surroundings together, while the flame animation and warning bar keep moving. [ShotCamera](src/camera/shotCamera.js) frames both players and the ball from the same side as the gameplay view. It holds through contact and pulls back sooner on cancellation. Free camera and reduced motion skip the zoom. Keep the warning at the top and leave the stick, kick and power meter active so the carrier can evade or pass. Play the rush sound and start the scorch trail only when the dash starts.

[Fire charge rendering](src/game/fireChargeEffect.js) uses the Fire Tornado flame fragment and spark material. The shirt glow uses the kit's undeformed coordinates. Flame strips follow the shoulder, elbow, hip and boot joints. The carrier's smaller flames expire after 0.88 s. The trail is visual only. Each tuft stays at a fixed distance from the launch boot, so a partial dash leaves a short trail. The oldest tufts die first over 3.2 s. The shared ground and blade shader uses `uChargePath`, `uChargeBend` and `uChargeBurn` to follow the measured arc, darken and curl the grass, then restore it over the next 2.6 s. Keep these separate from `uScorch` so a new volley preserves the lane. Check [charge tests](tests/fireCharge.test.js) and view a hit and a miss with the side camera after changing the rig, range or shader.

### Boot, ball and body contact

- During a tackle the root turns over 0.12 s. The gait blends from the preceding stride over 0.14 s. The hip pivot removes the existing lean before applying the blended angle. Scale the floor correction by pose weight to avoid popping.
- Each tackle frame is divided into at most six substeps, targeting 120 Hz. Recovery updates once per frame. Only live play permits tackles to affect the ball and other bodies. The rig updates before contact queries so `actionT === rigT`. The displayed pose and collision capsules belong to the same substep.
- The action rig samples the lead boot at 65% from foot to toe. [contacts.js](src/game/contacts.js) sweeps the previous/current boot segment against the previous/current ball segment. The contact radius is `ball.R + 0.12` m.
- Thirteen posed body capsules cover the torso, head, arms, legs and feet. `sweepCapsules` interpolates both actors' previous/current capsules and finds the first overlap fraction. Ball and body results are ordered by comparable substep fractions.
- Ball contact redirects velocity using the contact normal, slide direction and measured boot speed. A standing poke is limited to 1.8–4.2 m/s and a slide to 3.2–6.5 m/s. Each action resolves each contact once.
- If ball contact precedes body contact, it can count as a clean steal. Body-first contact resolves the physical reaction first and is not credited as a clean steal, although a later boot contact can still deflect the ball.
- `DuelSystem.resolveBodies` applies positional correction and a low-restitution impulse between the player, opponent and goalkeeper. The shared contact solver adds a short shoulder and spine reaction. A driven head-on collision gives the runners opposite tangential movement, carried across the next forward velocity solve in `Player.bump`. Idle overlaps only separate. General action movement and reactions also use collision substeps of about 0.095 m when needed.

### Player defense, Gempa and the water trap

[Defense](src/game/defense.js) and [Opponent](src/game/opponent.js) both extend [TackleController](src/game/tackle.js). X and E require live play, no possession, no queued kick, no reaction and an idle ultimate. Each action owns its pointer independently of the joystick on touch screens. The two HUD buttons show cooldown in seconds. During an action, `player.defending` excludes the player from loose-ball claims and blocks kicks. R, kickoff and map replacement discard the current action and pool.

- **X / Tekel.** Convert direction through the gameplay camera and check the ball's predicted position 0.22 s ahead. Give a nearby ball in the chosen lane some assistance, then commit the slide direction. Advance the opposing rig before sweeping the player's boot against its motion. The same contact order, deflection and recovery rules apply to either tackler.
- **E / Gempa.** Ujang uses the same off-ball controls and right instep marker. The earth recording peaks at the stomp 0.96 s into a 2.13 s cast. The pulse reaches 4 m in 0.28 s. Sample the opponent during propagation and spend the pulse on first contact or at full reach. Apply the fall reaction, clear queued touches, and release and pop only a ball carried by the victim. A pass in flight keeps its velocity. The remaining cracks have no slow or knockdown effect.
- **Ground and particles.** [fracture.js](src/game/fracture.js) clips adjacent cells from seeded sites. [quake.js](src/game/quake.js) creates one opaque surface, an instanced rubble draw and a dust draw only for Ujang. [The shader](src/shaders/quake.js) folds the lips and walls downward. Use the active mesh named `ground` as the shader source before applying scene-wide lighting and outlines. The base and patch share a complementary cut across all surfaces, including bare sand. Tint only the exposed fracture over the original map material. Pesisir uses its own sand mask, dune height, grain, paint and tide uniforms. Keep the patch out of the coastal reflection pass to prevent sampling the active render target. As the joints fill, return the colour and normals to the undisturbed surface and close the cut from the rim inward. The grass and the temporary draw offsets for actors and ball follow the same 24.5 cm bed displacement. Restore all positions before the next simulation step. Heavy grains fall first, fine dust drifts with wind, and the field closes in place over the last 1.52 s of a 3.6 s effect. Check reset, out-of-range casts, both quality tiers and transitions between maps.
- **E / Pusaran.** Start a 1.56 s cast, slow the surroundings to 0.2× and continue the pose at real speed. [outfieldRig.js](src/game/outfieldRig.js) loads the left boot and raises the right knee. `poseFoot` in [rig.js](src/game/rig.js) uses a forward knee pole and measured leg lengths. At 0.96 s sample the right instep even if a frame spans the impact. Place the pool there once. Windup and impact sound follow the sound setting. [ShotCamera](src/camera/shotCamera.js) approaches the right boot and rises on impact. Restore the camera after rendering. Free camera and reduced motion skip the camera move.
- **Water.** The pool expands to 3.8 m in 0.42 s and expires six seconds after impact. Its center stays fixed through movement, tackles and changes in possession. Only the opposing ball carrier inside the water gets a lower running target. The inner 82% allows 45% running pace, easing to normal at the rim. The ball keeps its own physics. The cast and pool clocks advance independently of slow motion.
- **Splash.** [whirlpool.js](src/game/whirlpool.js) builds three transparent draws on layer 2. Preserve destination alpha. [The shaders](src/shaders/whirlpool.js) displace the surface, reflect the sky, break up the foam and disturb the water around the ball carrier. Two ribbons gather at the raised boot. At contact the same instanced mesh becomes separate curling crests. Each spray seed stores its source, launch time and radius from `poolRadiusAt`. The crest and drop shaders share `fanPoint`. Gravity and drag take over after launch. Only the surface draws after 1.38 s.

  | Quality | Surface grid | Crests × grid | Drops during cast / burst |
  | --- | --- | --- | --- |
  | All tiers | 56 × 56 | 17 × 40 × 10 | 280 / 1,680 |

- **Drainage.** Update `uFlood` before [trail.js](src/game/trail.js) runs. Both shaders use the same world-space `waterLevel`. The final 1.45 s exposes high spots first and breaks the surface into smaller pools. This visual phase leaves the six-second speed rule intact. At expiry or cancellation clear the flood radius and hide the group. The existing trail target stores blade direction and pressure in RGB and dampness in alpha. Saturated grass dries over about 2.8 real seconds after water recedes. This uses no stamp slots or additional render targets. Without a float target the water still renders, but no wet tracks persist.
- **Audio.** The supplied [cast-skill.wav](src/assets/cast-skill.wav) belongs to E / Pusaran. [Ambience](src/audio/ambience.js) decodes it once when sound is enabled. `defense.onCast` starts the rising portion at its original pitch with the first crack at 1.87 s aligned to `STOMP_HIT`. The impact adds a short procedural water sound. Muting, reset, a map switch or a canceled windup stops the recording. If the file is unavailable, use the synthesized sweep. Keep Q on its separate cut-in and kick cues.

### Slide and reaction physics

A slide enters at 6.2–7.2 m/s, including existing momentum, and decelerates at 7.5 m/s². Its active phase lasts up to 0.58 s, followed by 0.95 s of recovery. Steering is locked during the slide. Hip rotation and height are driven through `DEF-hips` instead of rotating the whole model from the ground. The lead leg stays low, the trailing leg bends, and the arms balance/brace. Floor clamping remains active and a miss still incurs full recovery.

[reaction.js](src/game/reaction.js) is shared by both outfielders. `applyReaction` inherits velocity, adds an impulse in the contact direction, clears the planned touch/kick and starts either a 0.48 s stumble or a 0.68 s fall plus 0.88 s get-up. Fall poses vary through impact, roll and ground contact. Get-up moves through turning, kneeling, hand support and rising hip positions. Gentle input blends back during late stumble/get-up; full control returns after recovery, with `controlLock` preventing immediate re-possession.

`R` clears the controlled player's reaction and resets the opponent, duel, ball and keeper. Map switches rebuild all three characters. Inspect `window.__park.opponent.state`, `opponent.action`, `opponent.stats`, `player.reaction`, `duel.playState` and `duel.owner` when diagnosing behavior.


## 08 · Sharky Shot
<a id="ultimate"></a>

[SharkShot](src/game/sharkShot.js) controls `idle → windup → flight → outro → idle`. The keeper manages resistance inside `flight`. [main.js](src/main.js) connects input, timing, audio, camera, UI and effects. Keep the gameplay outcome independent of portrait or audio loading failures.

### Energy, aim and probability

- The meter stays visible throughout `idle`, including outside activation range. A full charge takes 12 m of shared travel with a grounded ball while `hasBall` is true, player speed exceeds 0.45 m/s and no kick is underway. Project ball velocity onto the player's movement and clamp it between zero and player speed. Standing still, chasing a loose ball or pressing it against a wall earns no energy.
- `ready` requires full energy, a player within the radius and still on the field side of the opposing goal line, and no queued or active kick. The player may be running in any direction. The ball must be grounded, in play, within 2.15 m and either controlled or in front. Input in `main.js` also checks `!keeper.holdingBall`. Q and the touch button use the same request.
- `request` captures the **player's** distance to the goal center when the request is accepted. It requests the right foot, turns the player toward the target and cushions the last touch from the wing through `settleDribble`. At `onContact`, aim again from the **ball's** actual position to the goal center. Consume energy only on valid contact. A miss or a ball leaving play before launch preserves the charge.
- `radius = 0.8 × halfLength` keeps the same proportion on both pitches. `breakthroughChance = 1 − 0.5 × clamp(activationDistance / radius, 0, 1)`. The keeper calls `rng()` once on actual contact. The roll only decides whether the shot breaks through the defense. A goal still requires crossing the line inside the goal mouth. A tight angle can still hit a post.

| Activation distance in Taman | In Kampung | Chance of breaking through on contact |
|---:|---:|---:|
| 20 m | 16 m | 50% |
| 15 m | 12 m | 62.5% |
| 10 m | 8 m | 75% |
| 5 m | 4 m | 87.5% |

### Synchronize the pose, launch and impact

| Event | Behavior to preserve |
|---|---|
| `windup` | `stepTime` stops precisely at `kickTime = 0.18` animation seconds. Hold the pose and ball for `CUT_IN_TIME = 1.65` real seconds. `worldRate` stays at or above 0.22 so the environment keeps moving. The portrait and water use real time. Two fins orbit and converge on the ball. `charge` rises from 0 to 1 and follows the final swing to 1.1. |
| Contact | Resume the swing at rate 0.48 until `KICK_HIT`. The water at the boot begins forming the fin before release. `ball.launch` starts the ground drive at 38 m/s. The origin, camera direction and water share the same contact point. Cinematic simulation speed ramps from 0.17 back to 1. |
| `clash` | Every valid keeper contact starts 0.40 real seconds of resistance. `beginResistance` preserves a diving pose, lowers the keeper to a knee on a low central drive or braces at chest height. Keep the gloves on the ball as pressure builds, with spin and effects still running. `_resolveShark` uses the stored incoming speed and angle for a fingertip graze. A clean miss, a post or an earlier goal never starts a contest. |
| Breakthrough | Horizontal speed returns to 38 m/s with a small sideways deflection and 0.65 m/s vertical velocity. The keeper takes a knockback impulse of 4.8–7.6 depending on range. `drivenBack` prevents a second collision. |
| Save | A firm block sends a live rebound in front of the keeper at 3.1–3.8 m/s. The keeper takes a 3.25 knockback impulse, falls, recovers and can chase the rebound. A diving fingertip deflection has its own `ultimate_graze` path. |
| End | Outside resistance, `ball.impact`, 24 m of travel or a velocity projection below 1 m/s along the shot direction ends `flight`. Splash once where the water stops. The ball continues under physics. After 1.02 s of `outro`, `cancel` clears timers, the related queue entry, locked activation distance and clash. |

[ShotCamera](src/camera/shotCamera.js) applies a temporary camera and restores it after rendering. Check wide and narrow layouts around aspect ratio 1.23. [cutIn.js](src/ui/cutIn.js) composites the `hiu-air.jpg` portrait and `sharky-shot.webp` title over the final image using premultiplied alpha. Keep the silhouette, boot and ball visible through the tear layout. Free camera, disabled follow, reduced motion and unavailable portrait assets skip the cinematic.

[Ambience](src/audio/ambience.js) receives `onTear → cutIn()`, `onLaunch → surge()`, `onSplash → surge(true)`, `keeper.onImpact → glove(kind)` and `keeper.onGoal → goalNet()`. Time `sound-kick.mp3` to boot contact. Check the synthesized fallback and audio activation after the first user interaction. Listen for one sound per event, including on repeated renders.

Ordinary shots and keeper clearances use `Ball.kick`. Its `onKick` callback plays [kick-ball.wav](src/assets/kick-ball.wav) at the actual contact with gain and pitch scaled to launch speed. Direct impulses such as a Sharky Shot or a breakthrough use `Ball.launch` to avoid a second contact sound. Dribbling and throws stay quiet.

### Ujang and Anaconda
<a id="anaconda"></a>

[AnacondaShot](src/game/anacondaShot.js) inherits controlled dribble charge, the right-foot queue, contact callback and keeper contest from Sharky Shot. The activation radius is the distance from the goal centre to either end of the halfway line. Require the human to be on or beyond halfway and short of the goal line. The effect has three extra metres of range for the last stride and net depth.

1. [CAST](src/game/serpentPath.js) uses the first fracture as time zero. The 0.95 s lead-in frames Ujang forming a hand sign. [OutfieldRig](src/game/outfieldRig.js) matches the index and thumb tips using the Universal bind pose, solves the elbows outward, directs the gaze down over the seal independently of the ball and plants both boots. The hands part from 1.85 s. Blend the right backswing from 2.28 to 3.66 s. Lean over the left boot as the right heel rises above the hip. The chest turns against the pelvis and the trailing arm clears the heel. The 5.26 s hold advances the boot and ball together by 24 ms of simulation. The opponent closes down the lane in slow motion and leaves space around the locked boot. Keep the other actors moving even during compression when the foot clock reaches zero. Fold the left forearm toward the chest as the thigh leads the shin. Accelerate from 0.21× to 1× into contact. After launch, only the kick clock compensates for the slower flight rate. Keep the root, ball and players on the simulation clock. Sample the leg overlays relative to `KICK_HIT`. Both weights must be zero at contact so the instep solver alone determines contact. The boot follows through for another 0.24 s of kick time. [ShotCamera](src/camera/shotCamera.js) shows the sign, the orbit, the portrait (2.64 to 3.81 s), the jaws opening with the hiss and the final strike from 4.51 s. Free camera and reduced motion bypass the hold and sign.
2. At windup, predict the plant point once in `shot.castOrigin`. [The ruptured ground](src/game/anacondaGround.js), camera and coil share this anchor even when the dribble is still rolling. The crown rises through a single breach. From 0.59 to 2.86 s the neck accelerates around the closed curve and slows to rear. Each ring samples the same arc at its own distance behind the nape. Keep the section that has yet to emerge below ground at the breach. The soil uses the inverse of the same timing curve to split ahead of the nose. Precompute the clipped Voronoi slabs once. Lift their bevels in the vertex shader while the cast dust, debris and sparks erupt from the shared breach. Keep the skull and body at full scale throughout.
3. At right instep contact, [AnacondaShot](src/game/anacondaShot.js) holds the boot and ball together for 0.62 s of real time. The world, serpent and inward light filaments keep moving. [AnacondaContact](src/game/anacondaContact.js) forms a shallow local pocket on the instep side of the rendered sphere and preserves its collision radius. The low camera moves in during compression and pulls out over the first 0.31 s of flight. Keep a readable seam between the boot and the ball. Limit bloom on nearby white fabric and layer the curved motes and turbulent rim behind the leather using depth testing. Restore the original vertices and normals on release or cancellation. Free camera and reduced motion skip compression. Release launches the ball at 41 m/s. [Steering](src/game/anacondaShot.js) keeps the initial lunge straight for up to 1.78 m, then bends the horizontal velocity through a tapered wave while conserving speed. The ball rejoins the original line 3.8 m before the target. Short shots stay straight. The keeper predicts the final lane from the launch axis. Steering yields to keeper, post and net contact. Goals still require a legal crossing.
4. [AnacondaEffect](src/game/anacondaEffect.js) uses two distance histories. Each [SerpentPath](src/game/serpentPath.js) stores 128 points spaced 7 cm apart. The first records the ball and orients the nose along its recent track. Seed the second tail-first with the original coil on the release frame, then append the actual nape path. Sample it by distance over the 7.26 m body. The tail unwinds along the old coil as the head surges forward. The history stops advancing during a stationary hold.
5. The skull and body share one mesh, a ring of vertices at the nape, blended normals and a continuous scale grid. Rig the eyes, jaw hinge and tongue relative to the same head transform. The cheek spans both jaws as the mouth opens. Reveal the amber iris during the portrait and constrict the pupil as the head rises. Anchor the forked tongue to the rotating lower jaw. Keep both tips visible during the gape and retract by distance travelled during launch. Keep the olive and ochre scales, dorsal blotches, flank rings and eye stripe. Filter fine scales by pixel footprint. Both quality tiers share the shading. The low tier uses 72 × 14 body segments, 58 cast clods, 26 clods per impact and 260 spark seeds. The higher tier uses 108 × 20, 112, 54 and 510 respectively.
6. During flight, [the furrow](src/game/anacondaGround.js) samples the nape in world space at 14 cm intervals (22 cm on low). Each station drives [the soil, turf flecks and dust shaders](src/shaders/anaconda.js). The dust shares the edge buffers with the turf flecks. Store the bank normal at birth to push puffs outward on bends. Use the elapsed time since emission to lift, spread and disperse them over 0.46–0.94 s. Feed the same segment to [the trampling field](src/game/trail.js) as a swept stamp so the grass bends without gaps at low frame rates. Stop adding stations on a stationary hold. The glow cools first, the soil fades and the grass recovers.
7. [ShotCamera](src/camera/shotCamera.js) descends before the last bend and leaves space for the keeper ahead of the nose. Let the tracking shot accelerate into contact. Close shots skip the slowest part of tracking. The camera arcs behind the ball as the keeper resists for 0.40 s. On a breakthrough the ball briefly runs at 42% simulation speed while the keeper falls in real time. Keep the same launch velocity and distance-based odds. A save returns the rebound to real time immediately.
8. Project the jaw onto the body’s existing contact shadow. Anchor the first ground burst at `shot.clash.point`. Each contact leaves a directional scuff with ordinary alpha blending, presses grass along the incoming lane and kicks dust out to either side. Use the recorded goal-entry velocity for the second scuff. Both bursts reuse the dust shader from the furrow and fade independently within one second. At release the keeper records the final glove position in `shot.clash.releasePoint`. Stop the serpent's path there and dissolve it back into the furrow on the release clock. Reuse the contact filaments for a short wake from that point to the escaping ball. A save leaves the glow at the gloves. An uncontested shot carries the serpent all the way to impact. Keep the net burst independent and hide both effects on reset.
9. Carry the exact goal entry, final lens and focus offset into [NetImpact](src/game/netImpact.js). Use `goalEntry.entryRate` to continue the incoming speed up to the first net panel. Keep the lens on the field side of the crossbar and check near-post clearance from both wings in portrait and landscape.
10. [Ambience](src/audio/ambience.js) loads the supplied [earth spell](src/assets/earth-spell.mp3) and [monster growl](src/assets/monster-growth.mp3) once sound is enabled for Ujang. Start the earth sample at offset 1.16 s on the hand sign so the 2.56 s burst lines up with the breach. Reduce gain across the loud burst. Start the growl on the portrait cue so its peak meets the open jaw. Start the filtered swell at boot contact. On release, stop the cast layers and play the kick and [shout](src/assets/screaming.mp3) together. Skip the first 67 ms of quiet lead-in and fade the voice before the keeper reaction. Clear pending decodes and playing voices on reset, interruption, mute and teardown.
11. Run [the roster tests](tests/roster.test.js) for centre and wing shots at 20, 30 and 60 fps. Check that the snout stays just behind the ball, the jaw clears the boots, the coil follows the fissure during launch and a save or breakthrough returns camera control. Test the touch reset after changing maps.

### Fire Tornado and the keeper's response
<a id="fire-tornado"></a>

The fire caster's `onWindup` starts [cast-fire.wav](src/assets/cast-fire.wav). On `onStrike`, fade the cast and play one boot contact under the flame jet. Aborts, mute and map changes stop the cast. Decode both edited WAVs at sound unlock and use the procedural fallback while loading. Both clips are derived from the supplied MP3s, with the leading silence removed, the kick transient aligned and rumble reduced.

[FireTornado](src/game/fireTornado.js) owns the airborne shot for human Merah on side +1 or CPU Merah on side −1. [WaterShield](src/game/waterShield.js) belongs to the allied keeper. In [main.js](src/main.js), keep their clocks and collision order together.

| Phase | Ownership and timing |
|---|---|
| Approach | Carrying a grounded ball for 8.5 m earns one full charge from empty. The opponent needs control, live play, a full meter, range and a clear 16 s cooldown. The AI leaves at least 4.45 m to the goal line for the stride, leap and wall. A normal finish remains available closer in. |
| Cast | [outfieldRig.js](src/game/outfieldRig.js) extends the left leg with a soft knee and a near-level sole while the right heel draws back. Open the left hip ahead of the torso. Use `poseAirLeg` to turn the thigh, shin and boot together with a small toe lift. Measure the mesh at the heel, front and both edges of the sole throughout the turn (1.33–1.70 s). A single ankle-to-toe vector misses roll and points down even when the sole is level. After loft, track the right thigh in XZ alone. The ball eases from 1.36 m to 1.26 m, clears the left shin and settles on the right at `FIRE_SETTLE` (1.63 s). Hold its centre at `volleyMark` in field coordinates while its panels spin. The left leg sweeps back as the right knee leads. The right boot reaches the stationary ball at `FIRE_HIT` (1.90 s). Keep that frame free of integration, camera travel and directional flame trails. The shin finishes extending after release. The launch speed is 38 m/s and the landing finishes at 2.65 s. The cinematic flight rate climbs from 0.34 to 0.75 over 0.32 s and reaches 1 at 0.78 s. |
| Flight | For CPU Merah, `stepDefense` runs once before physics. After the ball clears the follow-through by at least 0.50 m of travel and approaches the keeper, offer three real seconds if the shield is available. Use the full elapsed frame time for the countdown. Hold the world position fixed during the choice. Mesh rotation, fire particles and keeper idle use real time. Keep the incoming velocity for release. The shot owns mesh spin in flight, so pass `false` for rolling spin in `Ball.update`. |
| Decision | **Z** or **Perisai Air** requests a shield. The fire camera keeps control while the keeper raises both hands. The wall erupts at 0.68 s and rises for 0.34 s. **Space**, **Tepis biasa**, timeout or an unavailable shield uses the normal save attempt. Early presses do not queue. Duel and 2v2 retain their automatic shield rules for ordinary shots. |
| Contact | Sweep against the curved wall first. Pose the keeper, then sweep against the current body and gloves if the wall missed. A steam clash spins the ball for 0.40 s before one deflection. On bare-glove contact, including a dive, hold the ball for 0.40 real seconds before resolving the single outcome. Keep the spinning core and sparks visible. Delay the large burst until release so it cannot obscure the hands. The save can still be beaten. Free camera and reduced motion keep the same decision window. |
| Grass | The burn starts at the take-off point. Count five seconds of dying flames from release, then five seconds of scorch with gradual recovery. A goal restart preserves this clock. Manual reset clears it. |

[fireTornadoEffect.js](src/game/fireTornadoEffect.js) lights the actual ball material and nearby kits. [The shaders](src/shaders/fireTornado.js) use a soft halo, torn rotating flame strips and one point cloud for sparks. Keep the ball panels visible during slow motion. The grass and ground share `uScorch` with the same irregular edge. Its first two components hold world X and Z, followed by char strength and remaining heat. The grass reuses the char factor to curl the blades. Once heat is gone the pitch can finish recovering with the fire group hidden.

Run `node --test tests/fireTornado.test.js tests/waterShield.test.js` and check the camera on the wing in portrait and landscape. In free camera, watch the take-off point after a goal and confirm both colour and grass height recover.

### Add a new player with a different shot
<a id="new-shot"></a>

**Current implementation.** Start at the [1v1 roster](#roster). Add the visual variant, original artwork and card, then assign the attack controller to its owner in [main.js](src/main.js). Use [Anaconda](#anaconda) for a ground shot with a different cast, range and trajectory. Use [Fire Tornado](#fire-tornado) for a separate aerial animation clock. The following table traces the ground-shot path.

#### Trace an existing kick first

| Step | Space or touch kick | Q or touch ultimate |
|---|---|---|
| Input | [input.js](src/game/input.js) charges and emits `kick`. `main.js` reads `kickPower` and the released `kickInput`. | `input.consume('ultimate')` checks keeper possession and calls `ultimate.request(allowCinema)`. The meter reads the same controller. |
| Aim and plant | `requestNormalKick` queues power, the optional target and a contact callback via `player.requestKick`. The controller chooses the natural foot. | `SharkShot.request` asks for `foot: 'right'` and `target`, locks the activation distance and can settle the last sprint touch. |
| Start | [Player.update](src/game/player.js) predicts the ball, chooses the step, clears the touch plan and starts `character.kick`. | The same sequence calls `onStart(aimX, aimZ)` and enters `windup`. The cinematic may hold the backswing. |
| Contact | [rig.js](src/game/rig.js) checks the boot at `KICK_HIT`. On a hit `onContact` calls `ball.kick` with speed and lift from the input. | On valid contact recalculate aim from the ball, consume charge, capture the origin, enter `flight`, call `ball.kick` once and fire `onLaunch`. On a miss use `onMiss` to exit without launch or energy cost. |
| Travel and end | The normal ball and keeper collision rules apply. | The keeper can start a contest. After keeper resolution, `shot.update` records the effect position and handles the end condition. `drawShot` reads that state, then the camera and overlay render. |

#### Pick the smallest change that fits the request

| Request | Reuse | Change |
|---|---|---|
| Different uniform and the same skill | [Character duplication](#duplication), original controller and skill | Per-actor kit, head, portrait or number. Keep the same rig and clip data. |
| New effect with the same speed, timing and save rules | Existing `SharkShot` simulation and contact callbacks | Select a different effect factory, portrait, title, audio and HUD copy for that player. Preserve the existing clock, outcome and charge flow. |
| Different normal shot | Queue, stride planning, foot contact and standard keeper handling | Select the player's speed and lift in `planKick` in [shooting.js](src/game/shooting.js). Apply it inside the existing `onContact`. Test both tap and full charge, standing and sprinting. |
| Different ultimate trajectory, energy or save behavior | Input, contact boundary, frame order and shared ball | Define the new skill's state, launch and end rules, update prediction and explicitly select the keeper response. Add an effect that follows those rules. |
| Different kick animation | 53-joint skeleton, mixer cleanup, leg IK and physical contact check | Add a per-kick pose option through `requestKick → Player.update → character.kick → startKick`. Keep the current `K` and `ARM` curves as defaults for other actors. |

#### Implementation checklist

1. **Describe the new shot.** Record the player, control, foot, aim, charge cost, allowed range, pose, contact timing, horizontal speed, lift, curve, keeper response and effect end condition. Identify which values inherit existing behavior. A request for a new visual effect alone should leave the ball and save rules unchanged.
2. **Bind the skill to the actor.** Use [section 02](#duplication) to create a separate character and controller. For a selectable player, choose the player profile during map initialization before constructing the skill, renderer and UI. Pass the active `Player` and shared `Ball` to the skill. If multiple actors coexist, keep charge and queued touches on their owners. Give only the player with a valid touch permission to launch the match ball. Keep the launching actor attached to an active shot through its ending.
3. **Preserve the kick boundary.** Trigger the windup in `onStart` and the actual launch in `onContact`. A successful queue only reserves an attempt. A miss or canceled approach can end without a launch. Clear temporary effects, held poses and camera overrides on every exit. For a new swing, pass the pose choice from the queue into the existing `ch.kick` options. Adjust support foot, hip rotation, shoulder counterbalance, arm curves and follow-through as a set. If timing changes, update the prediction horizon, rig contact clamp, backswing pause and effect timing together.
4. **Keep physics authoritative.** For a straight shot invoke [Ball.kick](src/game/ball.js) with the contact direction, horizontal speed and lift. For a curving or rising trajectory, apply the new acceleration in simulation time, update the keeper's `_predictGoalCross` to match and keep swept contact from `prevBallPos`. Preserve post, net and goal checks. A visual trail must follow the ball's actual arc. It cannot decide a goal.
5. **Choose the keeper interaction explicitly.** [keeper.js](src/game/keeper.js) currently interprets `stage === 'windup'` and `stage === 'flight'` as Sharky Shot and uses `shot.speed` with a `SHARK_SPEED` fallback for advance positioning and breakthrough. A new class using those stage names will inherit the shark contest unless you separate that check. For different rules, route by a skill identifier or capability at each of those checks. Pass the skill's real speed and decide whether it supports `clash`, `resist`, deflection, catch or breakthrough. Preserve normal saves, cooldowns and single-contact resolution.
6. **Connect visuals and sound.** Follow [sharkEffect.js](src/game/sharkEffect.js), [sharkGeometry.js](src/game/sharkGeometry.js) and [shark.js](src/shaders/shark.js) for the division between stage visibility, geometry and shader work. Build buffers and materials once per map. Update uniforms in the frame loop. Anchor windup effects at the player and ball, begin flight at contact, and keep a burst at the final impact point. Trigger sound once per event through [ambience.js](src/audio/ambience.js). Check any water-specific grass stamps and optional puddle hooks before reusing them for a dry effect.
7. **Update all player-facing assets.** Review [index.html](index.html), [energy.js](src/ui/energy.js), [cutIn.js](src/ui/cutIn.js), the [tear shader](src/shaders/cutIn.js) and [shotCamera.js](src/camera/shotCamera.js). The current label, accessibility text, title image, portrait and kick sound are specific to the water shot. Supply local assets, record their provenance and retain the camera and reduced-motion fallbacks. Keep the boot visible at contact. Preserve the shared keyboard, touchscreen and assistive activation path.
8. **Check lifetime and cost.** Reset charge and timers according to the skill rules. Inspect `cancel`, R, keeper possession, map changes and `destroy()`. The current map switch carries `saved.energy`. Keep the captain's charge when switching the selected outfielder. Register team activation and defensive checks in `TeamSkills` alongside the Duel path. Release skill resources when the map is destroyed. Follow [section 09](#shader) for low-tier geometry and spray budgets, alpha tags, shadow behavior and the first visible frame.
9. **Verify both the new skill and the original.** Cover misses, sprint approaches, both wings, range edges, energy consumption exactly once, keeper contact, post hits, rebounds, reset during charge, map switching and a second activation. Assert that the original player's pose, speed and keeper odds remain unchanged. Compare browser captures at windup, boot contact, first flight frame, impact and return to play.

#### Example · Replace only the water effect for one player

This is an integration sketch. `selectedProfile` and `createNewEffect` are proposed additions. Replace the current effect construction in `init` once the new factory exists. Keep the existing call in `frame`.

```js
const makeEffect = selectedProfile.effect === 'new-effect'
  ? createNewEffect
  : createSharkEffect
const drawShot = makeEffect(scene, shared, env.skyUniforms, quality)

// In frame, after keeper.update and shot.update
drawShot(shot, renderer.domElement.height)
```

The factory returns one updater. Hide its group in `idle`. Follow `shot.charge` in `windup`, `shot.position` and `shot.dir` in `flight`, and the recorded impact during `outro`. Keep the shader clock moving while `shot.resisting` pins the ball. Respect `shot.pressure` and `shot.releaseAge` if retaining the existing struggle. For an effects-only change, run identical scripted inputs and keeper random draws with both renderers. Positions, velocities, energy, contacts and goal statistics should match at every tick.

## 09 · Shader quality and rendering costs
<a id="shader"></a>

[detectQuality](src/core/quality.js) selects `low` on detected mobile devices, including iPads with a Macintosh user agent and multitouch. Other devices default to `high`. Use `?q=medium` to force the middle tier. Quality and art style are independent settings. Preserve poses, kit silhouettes, contact timing, shot direction and match outcomes across all settings.

### Defaults by tier

| Component | low | medium | high |
|---|---:|---:|---:|
| Grass blades per 8 × 8 m tile | 5,400 | 7,000 | 12,000 |
| Blade width in meters | 0.054 | 0.052 | 0.044 |
| Near / far LOD in meters | 22 / 65 | 28 / 80 | 32 / 95 |
| Shadow map side length in pixels | 1,024 | 2,048 | 2,048 |
| `shadowExtent` / `shadowRadius` | 45 / 2.5 | 48 / 3.5 | 50 / 4 |
| Minimum / maximum adaptive pixel ratio | 0.75 / 1.5 | 0.85 / 1.5 | 1 / 2 |
| Foliage / flower density | 0.65 / 0.60 | 0.85 / 0.80 | 1 / 1 |
| Ambient particles | 110 | 180 | 260 |
| Meters per grass trail texel | 0.20 | 0.125 | 0.125 |
| Blades per rice hill | 5 | 7 | 8 |
| Kampung water reflection | 0.32 scale every second frame | 0.4 scale | 0.5 scale |
| Anime sun rays, maximum depth samples | 6 | 12 | 12 |
| Normal / anime bloom | Off / off | Off / off | Off / half resolution |
| Fin cross-section sides / spray particle cap | 22 / 920 | 22 / 920 | 22 / 920 |

**Measure one change at a time.** Start with `?debug&q=low&pr=1&msaa=2`. The `shadow` parameter accepts `vsm` (default) or `pcf`. Use 512, 1024, 2048 or 4096 for `smap` and 0, 2, 4 or 8 for `msaa`. Antialiasing runs on the render target. The default request of four samples drops to two at initial pixel ratios of at least 1.75 unless the URL specifies a sample count. `tm=agx` and `tm=neutral` override ACES Filmic. `bloom=1` enables normal-style bloom. `blades` and `bw` control grass count and width.

A positive `pr` locks the pixel ratio. Automatic desktop mode keeps the high-tier foreground and uses 16 / 66 m grass LOD distances. It targets 3.24 million output pixels within the tier limits and requests at most two MSAA samples above 2 million pixels unless overridden. Explicit tiers use the table. Compare `?q=high&pr=2` with automatic mode on a Retina display.

[main.js](src/main.js) measures real frame intervals separately from the 50 ms physics cap. Below 50 fps it tries a 0.25 pixel-ratio reduction. A gain below 8% restores the previous ratio and suspends further reductions until the load changes. Above 57 fps the ratio can increase by 0.25. A resize or style change restarts the measurement window. Pixel Art has its own stable grid. The debug panel reports fps, scene target dimensions, output pixel ratio, draw calls, triangles and shadow type.

### Style selection and ownership

[styles.js](src/core/styles.js) defines the labels and the full renderer registry. Only `MATCH_STYLES` appears in the HUD and keyboard cycle. `matchStyle()` also filters URLs, saved views and requests to the match API. Old `?style=pixel` and `?style=watercolor` links open Anime. The internal renderers stay available for tests. [postfx.js](src/post/postfx.js) dynamically imports only the selected effect and required bloom module. The old pipeline keeps rendering until the new import is ready. A generation counter rejects late imports after a newer request or map teardown. The switch releases old render targets, materials and paper textures. Only one pipeline renders each frame. Browser caching can retain already fetched modules. Time-of-day interpolation remains independent.

| URL | Active rendering work |
|---|---|
| `?style=anime` or no style | Anime environment, tagged scene and depth, ink and haze, half-resolution bloom on high, graded output. |
| `?style=normal` | Standard environment and graded scene. Bloom only when explicitly enabled. |

### Anime lighting

[animeLighting.js](src/world/animeLighting.js) extends the skinned kits, hair, gloves and ball after the existing material hooks and before tagging. The lit side follows the environment key light. A cooler sky edge and ground bounce keep the jersey and face readable. Preserve the material cache keys, the kit and fire emission hooks and the shared uniforms when adding a character. All four rigs supply `DEF-footL/R` and `DEF-toeL/R`. Update the pose before sampling those bones so contact shade follows the actual boot through dives, tackles and volleys.

[AnimePass](src/post/anime.js) reconstructs world positions from the current cinematic camera and scene depth. It uses the grass and terrain tags to apply contact and cloud shadows. [Anime lighting](src/world/animeLighting.js) sizes the contact array before shader compilation. Allow two boots per actor plus one ball, giving 7 contacts in the passing lab, 9 in 1v1 and 13 in 2v2.

Initialize `uQuake.w` to zero in [shared uniforms](src/world/shared.js) on every map. A default Three.js Vector4 has a fourth component of one. That activates the 4.14 m terrain cutout at midfield even in modes that never create the replacement crater. Check the center circle before kickoff and after a map change.

A warm and a cool source share position and intensity between the players and the ground. The warm source follows Tubrukan Api or the existing Fire Tornado glow. The cool source follows Sharky Shot, Water Shield or the pool in priority order. Check the fade at the end of each effect. Keep this in the existing pass with no additional render target. Normal skips the contact updates and the Anime pass.

Keep the map mood overrides in `presets.anime`. Taman uses the shared palette, Kampung warms the roof and soil tones and Lapangan Desa Penari preserves its mist. Check the sun shafts through trees at dusk and confirm night lighting leaves the players readable against the windows.

### Inactive styles

[Watercolor](src/post/watercolor.js) samples four nearby tags only inside gameplay silhouettes. The line follows the outer edge of the player, opponent and keeper. All hair, skin and kit materials belong to a single character range, so their seams stay clean. The ball keeps a separate stronger contour over chalk and gloves. Register any new actor root in `ACTORS` in [tags.js](src/post/tags.js) and check the result at low resolution. The existing output shader handles this without extra geometry or a full-screen pass.

### 3D Pixel Art

[pixel.js](src/post/pixel.js) adapts [David Holland’s 3D Pixel Art Rendering](https://www.davidhol.land/articles/3d-pixel-art-rendering/) to the existing perspective camera. Keep the match and collision transforms independent of the rendering grid.

1. Choose an integer scale near 720 texels on the long axis. Snap the render camera in view space at the focus depth, add one texel of overscan on each side, and compensate the residual in the final nearest copy. Restore the exact camera before the HUD or cut-in. Perspective parallax still affects distant objects.
2. Reconstruct normals from the smaller depth differences on each axis. Use four cardinal neighbours to draw one-texel silhouettes and sunlit convex creases. Keep grass and sky free of interior ink. Apply toon lighting, moving cloud shade, value ramps and subtle night grain on the small target.
3. Medium and high VSM sample eight light-aligned slices from the existing shadow map. Fade the slice edges against softened depth. Low and PCF skip this step. Pixel Art skips MSAA, bloom and the regular composer.
4. [grass.js](src/world/grass.js) reuses the existing instance data for at most 960 low-tier or 1,600 other camera-facing tufts per tile. Light each cutout at its root. Restore full draw ranges and instance counts on exit. [Kampung water](src/world/kampung/water.js) sizes planar reflections from the active scene target and adds view-aligned ripple streaks. Low reuses the last reflected view between updates.

### From the mesh to the screen

1. [universalKit.js](src/game/universalKit.js) records bind-pose coordinates before skinning and blends graphics and color into the material that Three.js lights. Treat albedo as sRGB and normals and masks as linear data. Test daylight, golden hour and night. Inspect shoulder seams, collar trim, numbers, skin boundaries, socks and grip during movement.
2. Add every actor before `addLampLightToScene` in [night.js](src/world/night.js) and `tagScene` in [tags.js](src/post/tags.js). Each wraps the previous hook. Chain `onBeforeCompile` and `customProgramCacheKey`. Change the key when GLSL source changes. Use uniforms for per-actor colors. Materials added later need the same hooks applied once.
3. Render target alpha carries object identity for outlines. Soft vegetation writes 0, terrain shares `0.5 + 1/128`, solids use `0.5 + id/128` with IDs 2–63 and sky writes 1. Water, nets and other transparent surfaces must preserve destination alpha when blending. Keep foliage alpha available for coverage. Inspect the lines between gloves and ball and between boots and grass.
4. Choose the active pipeline from the table above. Use `HalfFloatType` when supported and `UnsignedByteType` as the scene fallback. Convert the final color once. Draw the cinematic overlay at display resolution after the world.
5. [shared.js](src/world/shared.js) shares uniform objects by reference. Update `.value` to keep consumers synchronized. [grass.js](src/world/grass.js) and the ground read trampling direction, strength and wetness from [trail.js](src/game/trail.js). Two half-float render targets alternate with a budget of 8 stamps for Duel or the drill, 22 for 2v2 and 34 for 5v5. Anime contact lighting allocates one point per boot plus the ball before shader compilation. A full match requires 21 points. Keep the idle quake weight at zero to prevent a bright patch at kickoff. Without float target support, trampling is disabled. Allow for the separate costs of [rice](src/world/kampung/rice.js) and [Kampung water](src/world/kampung/water.js).
6. `renderer.compileAsync` uses the active pipeline's HDR target so the compiled variants match the first render. `cutIn.compile()` prepares the overlay. Test the first activation because hidden meshes can miss precompilation. On map changes, check `destroy()`, listeners, animation loops, textures, targets and unused materials.

### Sharky Shot water

[sharkEffect.js](src/game/sharkEffect.js) creates the effect group once per map. [sharkGeometry.js](src/game/sharkGeometry.js) builds the volumetric fin and bow waves. [shaders/shark.js](src/shaders/shark.js) generates the surface, flow, highlights and foam locally without a full-screen copy. The group follows the ball or impact point, faces local +X and rotates around Y by `-atan2(dir.z, dir.x)`. Layer 2 stays out of the Kampung reflection. The whole group is hidden in `idle`.

| Render order | Part and visual check |
|---|---|
| 3 | `surface` connects the boot, ball and base of the fin. Check the water-to-ground boundary at low camera angles. |
| 4 | `orbit` draws both fins with instancing. `fin` uses a closed volume with depth writes. Inspect the silhouette from both sides as the fins merge. |
| 5 | Paired `wake` meshes follow the orbit through the first 1.38 m of launch. `bow` takes over the wave after that. |
| 6–8 | `crown` rises as the water breaks, `spray` uses a single Points object and `impact` faces the camera at the collision. Limit transparent screen coverage to reduce overdraw. |

- `uTime` carries real time from windup through flight and the ending. Layered noise, changing normals, Fresnel, sky reflection, sunlight glints, caustics and broken foam should remain visible while the ball is pinned. Check that bloom preserves the water's internal detail instead of washing it out.
- `uLength = max(0, min(6.4, travel, gap − 0.65))` uses the player's separation projected along the shot direction. `uRise` unfolds the fin as that length grows from the ball radius to 1.84 m. `uSheetLength` maintains the low foam. Inspect the last frame before launch and the first frames afterward for gaps or intersections with the player.
- `uPressure` builds during the contest. `uRelease` drives a release wave over 0.21 s and `uBurst` reaches one in 0.89 s. Keep the burst at the impact location as the ball rebounds.
- Keep water shader code, mesh detail and particle budgets identical across tiers for Sharky Shot, Pusaran and Perisai Air. In Kampung the river and rice paddies share a mirrored scene texture. On mobile, reduce its resolution and reuse it together with the matching projection for one frame while the ripples continue moving. Flight spray uses about 56% of capacity. Resistance and the final burst can use the entire pool. Preserve shape and timing when reducing cost. Reuse buffers, materials and vectors. Profile before adding another full-screen pass.
- **Local variation.** If the `puddles` module is present, its separate effect runs through `onSplash` and the frame loop. It falls outside the `976d651` reference. The fin, collisions and keeper decisions work independently of puddles.

## 10 · Verification
<a id="verification"></a>

After installing dependencies, run the web checks from the repository root in this order. `npm run preview` serves the built application until stopped.

```sh
npm test
npm run build
npm run preview
```

| Check | Coverage in this version |
|---|---|
| [character.test.js](tests/character.test.js) · 2 | Bind pose, weights and equivalent bone transforms for classic and Universal models. |
| [football.test.js](tests/football.test.js) · 21 | Control, sprinting, dribbling, boot contact, physics and skills. |
| [roster.test.js](tests/roster.test.js) | CPU pairings, artwork, midfield launches, snout clearance, contact, trajectory and human Fire Tornado speed |
| [celebration.test.js](tests/celebration.test.js) | Template rotation, mirrored camera, landing handoff, joint continuity, grass marks, expression, banner timing, keeper hold, skip and kickoff. |
| [goal.test.js](tests/goal.test.js) | Directed crossings, net misses, woodwork, partial entries and saves on the scoring frame. |
| [netImpact.test.js](tests/netImpact.test.js) | Incoming spin, net stretch, side panels, both ends, camera framing, release and cleanup. |
| [teamSkills.test.js](tests/teamSkills.test.js) | Full rosters, dribble charge, switches, all three launches, area knockdowns, CPU charge, shield timing and manual throw accuracy. |
| [keeper.test.js](tests/keeper.test.js) | Positioning, readiness, reach, collisions, hands, collection, delivery selection, release and ultimate contests on Taman and Kampung. |
| [opponent.test.js](tests/opponent.test.js) · 28 | Independent appearance and rig, engagement hysteresis, single ownership, standing/sliding contact at 20 and 60 fps, clean versus body-first outcomes, reactions, recovery, attacking, ultimate cancellation, goal/keeper coverage, kickoff, swept capsules, synchronized contact substeps and get-up motion. |
| [fireTornado.test.js](tests/fireTornado.test.js) and [waterShield.test.js](tests/waterShield.test.js) | Thigh orbit, right foot contact, ball rotation, shield timing, manual and timed decisions, ordinary parries, steam, camera and scorch recovery. |
| [rendering.test.js](tests/rendering.test.js) · 10 | Match styles, posed contacts, skill lighting, desktop budgeting, perspective snap compensation, camera restoration, renderer disposal, stale imports and default style. |
| [spectators.test.js](tests/spectators.test.js) | Touchline placement, source rig integrity, geometry budget, idle variation, arm rotation limits, skinned palm contact, cheering on either goal, reduced motion, reset and leaf shadow layers. |
| [audio.test.js](tests/audio.test.js) | Contact timing, kick power, Anaconda and fire casting, cancellation, fallback and mute. |
| Vite and browser | The build checks module and asset resolution. Use a browser to check GLSL compilation, visuals, sound, multitouch and GPU cost. |

The archive for a future Godot port can stay in `art-source/`. Web development and testing require no Godot installation.

### Reproduce either outcome of an ultimate save

Start a fresh test session with `?map=park&cam=low&debug`. Release all controls and wait for `window.__park?.ready`. Run this snippet once in the browser console. It resets positions, fills the meter and calls `request(true)` directly to exercise the cinematic path. The request still checks `shot.ready`. Test Q and touch input separately because the application also checks camera mode, accessibility settings, asset availability and keeper possession.

```js
{
  const { player: p, keeper: k, ball: b, shot: s } = window.__park
  s.cancel()
  p.place(b.goal.halfLength - 11, 0, Math.PI / 2)
  k.reset()
  b.reset()
  b.pos.set(p.pos.x + 0.6, b.R, 0)
  s.energy = 1
  const original = k.rng
  k.rng = () => {
    k.rng = original
    return 0.10
  }
  if (!s.request(true)) {
    k.rng = original
    throw new Error('Check range, kick queue, ball position and energy')
  }
}
```

Inspect `window.__park.keeper.stats`, `window.__park.shot.clash` and `window.__park.shot.pressure`. Repeat in a fresh session with `return 0.99` to exercise the block. The original random function is restored after the first call. If you cancel before contact, reload the page. The test value only selects the outcome of a valid contact. Read `window.__park` again after changing maps to avoid stale references.

### Visual and performance checks before handoff

- **Characters.** Compare `?player=classic` and Universal from the same camera. Test idle, walking, sharp turns, sprinting, touches with both feet, braking, a tap and a full charge on Space, then Q during a sprint. Watch the support foot, arm swing, ball contact, follow-through and shirt number. With an extra NPC, verify independent poses and palettes.
- **Defense.** Verify X misses and hits, recovery and cooldown, E from a sprint, the right knee and support foot, camera restoration, six-second expiry, possession changes and R during charge. Inspect `window.__park.defense` and `duel.owner`. On portrait and landscape screens press each action while holding the joystick. Check camera drag in the open part of the pitch.
- **Opponent.** Inspect the long hair, eyebrows, beard, skin and number 4 in daylight and at night. Exercise return, chase, contain, a standing tackle, a clean slide, a body-first slide, a miss, a fall and get-up. Check the lead boot at contact, the victim's momentum, floor clamp and transition back to locomotion on both maps.
- **Goalkeeper.** Move the ball far away, then make small movements around the alert thresholds. Place a stationary ball and a slow roller between the goal area and penalty area. Repeat with the attacker closer. Look for an upright run, stable fingers, braking, gloves reaching the turf before the lift, a chest hold, a pause and release from the right hand. Try both deliveries. Check the guide arm, left plant and high release on the long throw. On the roll, look for a forward hinge, a low release and immediate ground travel without a hop.
- **Ultimate.** Test just outside and inside the radial boundary, both wings, post and net impacts, a block, a breakthrough and a rebound. Watch both fins converge, water flow during resistance, splash placement and camera recovery. Repeat after a reset, a map change and a second activation.
- **Devices.** Test desktop and mobile in portrait and landscape, free camera with a second finger, reduced motion, audio after the first interaction and 20, 60 and 120 fps where available. Check resizing and returning to a backgrounded tab. Confirm the meter stays visible outside the radius while activation stays disabled.
- **Graphics.** Compare all three maps on `low` and `high` with Anime and Normal in daylight, at dusk and at night. Repeat three full style cycles. Monitor WebGL errors and compare texture counts each time the same style returns. Check `medium` for reflections and transitions. Record device, browser, resolution, pixel ratio, map, style and time of day. Compare typical and worst frames on the same route before and after changes, including first activation, three repeats and a map switch. Check for WebGL errors, draw-call spikes and sustained growth in `renderer.info.memory`.

## 11 · Troubleshooting and handoff
<a id="diagnosis"></a>

| Symptom | Check first |
|---|---|
| Model missing on another machine | Serve with Vite. Check filename case, relative paths, `src/assets` and build output. For a future Godot import, keep companion files together and use the archive verifier. |
| T-pose, twisted arms or another actor moving in sync | Raw glTF names versus loader names, `skins[0].joints`, bind matrices, weight mapping, per-actor mixer and skeleton references. |
| Both jerseys change together | Shared materials, the `jersey` uniform, `Color` references and the order of the kit, lamp and tag hooks. |
| Ridges on keeper sleeves or sliding textures | `fitLongSleeves` before animation, hem normals, `vKit` coordinates before skinning and model scale. |
| Feet flicker or slide | `snapFeet` only on setup or reset, `worldDt` versus `dt`, `update` frequency per actor, `adjusting` thresholds, `setFeet` and `_rigState.mode` transitions. |
| Space misses after a sprint or Q uses the wrong foot | Log `kickQueue`, `touchPlan`, `hasBall`, `kickTime` and both feet relative to the ball before and at `KICK_HIT`. Identify any velocity writer after the callback. |
| Opponent never tackles, both actors own the ball, or a slide has the wrong result | Check `duel.owner`, `controlAllowed`, engagement hysteresis, `opponent.action`, previous/current boot positions, and whether ball or body contact came first. Verify that `Ball.update` ran only once. |
| A tackled actor rises early, sinks, or keeps sliding | Inspect `player.reaction`, its fall/get-up phase, velocity drag, `controlLock`, action weight and the rig floor clamp. Reset must clear the reaction and restore the base pose. |
| Keeper catches a low ball instantly while standing | Order of `prevBallPos`, `_canScoop`, capsule zone, palm height, `holdingBall` and `_enterCatch`. Test side and frontal approaches. |
| Water separates from the boot or freezes during a save | `shot.charge`, `uLaunch`, `uRise`, `gap`, `shot.resisting` and `uTime`. Inspect one frame before and after contact. |
| Dark lines on water, grass or hair | Alpha tags, coverage, blending, `depthWrite` and render order. Compare `style=normal` with `style=anime`. |
| Slowdown only in Kampung or after switching maps | Reflection, rice, shadow and transparency costs and the number of active render targets. Check `destroy` cleanup and references to the old scene. |

For behavior changes, include reproduction steps, expected results, code locations and a regression test. Record asset variants, licenses, rig or shader changes and the device checks actually performed. Update the relevant sections here. Keep art sources, runtime assets, build output and unrelated work separate when preparing a commit.
