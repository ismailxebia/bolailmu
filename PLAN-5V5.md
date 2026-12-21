# Bola Ilmu · 5v5 match design

**Roadmap · Stages 1–3 playable, Stage 4 underway · Original baseline `7de3a6b`**

Choose **Latihan operan** for the [passing lab](DESIGN.md#passing-lab) or **Main 2 vs 2** for the [small match](DESIGN.md#small-match) with two autonomous keepers. The default 5v5 game has three selectable teams, the original captain abilities, a keeper response and manual distribution. Stage 4 includes live throw-ins, corners and goal kicks. The match clock and halftime are pending. The following sections describe the target design.

The player picks a team. Each side fields **one goalkeeper and four outfielders**. One human controls one outfielder at a time against the CPU. Three teammates, four opponents and both keepers act independently. This is a local match. Online play, multiple human controllers and new special moves are separate projects.

The first playable build should answer one question. **Can I look up, play the pass I intend, take over the receiver and use their first touch to beat a defender?** Use the passing lab to isolate football controls. Retain the current 1v1 mode as a separate practice option during development.

All names, buttons, timing windows, weights and match rules below are proposed starting points. The current game is documented in [DESIGN.md](DESIGN.md).

## 1 · What a possession should feel like

Picture the human team attacking to the right. Number 7 has the ball on the near wing. Number 9 checks toward the ball, number 8 stays wide on the far side and number 4 stays behind the play.

| What I see | What I do | What should happen |
|---|---|---|
| 9 is free with a defender behind | Aim at 9 and tap Oper | 9 shows a foot. The ball travels to the safe side. I control 9 as soon as 7 kicks. |
| 9 starts behind a stepping defender | Aim into the channel and tap Terobos | The ball goes into playable space. 9 continues running. The keeper can reach it first. |
| The defender follows 7 toward the line | Play to 9, keep 7's lane open and queue a return with 9 | 7 runs beyond the marker. The return needs my input. I can turn with 9 instead. |
| Two defenders close 9 | Aim backward at 4 or switch play to 8 | The assistant respects my direction even when that takes play away from goal. |
| A defender steps into the lane after release | Move to challenge or choose cover | The ball stays on its physical path. A block can leave it loose. A controlled interception starts a counter. |

**Three things remain distinct throughout play.** The cursor identifies the actor receiving human input. The pass marker identifies a proposed destination. The ball has a physical owner only after a valid touch. During a normal pass these can be three different states.

## 2 · Choose a side

1. Open **Main 5v5**. Keep **Latihan 1v1** available for the existing character picker, rig checks and skill practice.
2. Show team cards with a crest, kit, captain, formation and one sentence describing how the team plays. Preview all five players on a mini-pitch. Selecting a card selects the entire lineup.
3. Pick an opponent or use a suggested different team. Preview both kits, including the keepers. Switch to an alternate kit when colors clash. Use marker shapes and shirt numbers for accessibility.
4. Confirm the map, view and duration. Start in Kampung with Anime lighting. Show the kickoff taker, teammate options and attacking direction before the clock starts.
5. At full time offer a rematch, change of teams or return to practice. A rematch resets score, clock, possession and transient effects. Changing map during a timed match starts a fresh match after confirmation.

### Roster proposal

All three captains are selectable. CPU pairings are currently fixed. These working names reuse familiar captain identities. Do not require new art or powers for the football prototype.

| Working team | Existing captain | Football identity | Weakness to test |
|---|---|---|---|
| Hiu | Yellow 10 | Close triangles and short combinations | Crowds the middle if both wings come short |
| Bara | Merah 04 | Early pressure and quick forward passes | Space behind the press |
| Anaconda | Ujang 07 | Patient buildup and diagonal runs | Needs a safe passing option when the switch is blocked |

Start with equal movement, tackle and shooting limits. Give teams personality through support distance, press height and willingness to run. Rotate the same teams between human and CPU control. The captain is a lineup member and may be off the ball for several possessions.

Keep the existing skeleton and clips. Share immutable meshes, textures and animation clips where possible. Each actor needs an independent skeleton, mixer, pose state, shirt number, material uniforms, collision state and action queue. First vary shirt number, hair, boots, complexion and accessories. Reserve the green headband for Ujang. The CPU must be able to wear any kit.

## 3 · Match size and positioning

Start with a diamond, **GK + 1 anchor + 2 wide players + 1 forward**. A diamond gives the carrier a short outlet, a forward lane and a way to recycle possession. Numbering below illustrates a possession, independent of the captain's shirt.

~~~~text
                               8  Far wing
                                 ↗      ↘
       1  Keeper        4  Anchor        9  Forward       → attack
                                 ↘      ↗
                               7  Near wing ●
~~~~

Use local team coordinates. Positive longitudinal distance points toward the opponent's goal. Convert to world coordinates only for simulation and rendering. Mirror the two teams, including shot targets, support angles, keeper decisions and restarts. Screen up and down must still follow the gameplay camera.

| Map | Current pitch | First spacing band between nearby support options |
|---|---|---|
| Kampung, Lapangan Desa Penari, Pesisir | 40 × 24 m | 4–8 m |
| Taman | 50 × 32 m | 5–10 m |

Compute shape from each map's field data. Scale positioning and passing preferences with field dimensions. Keep body sizes, turning speeds and boot reach in metres. Use a 1–1.5 m margin for normal support runs. Deliberate runs along the line can use less space.

### Starting anchors for an open-play test

As fractions of half-length and half-width, try anchor (−0.48, 0), wings (−0.12, ±0.58) and forward (+0.18, 0). These are reference positions for a neutral phase. Kickoff has its own legal setup. Shift the block with the ball, keep the anchor behind attacks and let each role choose among nearby open spaces. The keeper uses the existing goal-relative logic.

| Phase | Four outfield jobs |
|---|---|
| Build from the back | Carrier, short diagonal outlet, wide escape route, high target |
| Attack down a wing | Carrier, inside wall-pass option, far-post runner, central cover |
| Defend in shape | One presser, one covering player, one lane blocker, one weak-side marker |
| Lose the ball | Closest viable player delays the carrier. Others recover goal-side and protect central lanes. |
| Win the ball | First option shows short, second runs into space, last player holds cover. |
| Loose ball | One best arrival per team pursues. Others offer a second-ball option and cover. |

Reassign jobs after possession events. Between events keep a useful assignment for about 0.4 s unless a new threat, manual switch, fall or keeper claim invalidates it. Avoid both wings choosing the same destination. A forward who receives deep can exchange roles with the runner while the anchor covers.

## 4 · Controls and feedback

Keep movement camera-relative, preserve the fixed lower-left joystick and leave the free-camera gesture area clear. The following mapping applies only to team mode. The 1v1 tap-Space behavior stays intact.

| Intent | Keyboard | Touch |
|---|---|---|
| Move and sprint | WASD / arrows, Shift | Existing joystick and outer sprint zone |
| Pass to feet | J, tap or hold | Oper, tap or hold |
| Pass into space | K, tap or hold | Terobos, tap or hold |
| Shoot, including a quick low shot | Space, tap or hold | Tembak, tap or hold |
| Contain and challenge | Hold J, tap J for a standing tackle | Hold Tekan, tap for an attempt |
| Switch defender | K, with optional direction | Ganti, with optional joystick direction |
| Slide | X | Tekel |
| Loft or cross, later | L | Dedicated Lambung action after touch testing |
| Keeper distribution | Hold Space and steer, or use J for an assisted outlet | Lempar and joystick, or Oper |
| Existing powers | Q attack, E defense, Z keeper prompt | Contextual meter or keeper choice |

**Mobile layout.** Place the most frequent action under the right thumb. Oper becomes Tekan in defense. Terobos becomes Ganti. Tembak becomes Tekel. Keep positions fixed and change labels, icons and accent. Use at least 48 CSS px targets with separation and safe-area insets on small phones. Keep camera, sound and pause away from the thumb zone. Show the captain meter across switches. Reserve the skill-free HUD for the passing lab.

**Input ownership.** Record the action and actor on keydown or pointerdown. Keep them until release or explicit cancellation. A pass held through a turnover must never become a tackle. Cancel on focus loss, pointer cancellation, goal, invalid actor or restart. Preserve the last 70 ms of direction when the joystick lifts just before release. During a pending friendly pass, keep attack controls for the intended receiver. During a genuinely loose contest, show Ganti and a safe challenge action.

**Readability.** A solid chevron and number identify the active player. A smaller hollow marker previews the pass target. In defense the hollow marker previews the next defender. Optional V assistance shows the initial lane and receiving area. Dash the guide when a lane is risky. Never display a guaranteed-completion indicator. Keep the scoreboard compact and distinguish the two sides by shape as well as color.

## 5 · The pass model

### 5.1 Capture intent and choose a receiver

1. Convert input to a world direction through the ordinary gameplay camera. Record the last meaningful direction, charge, sprint state and action type. A cinematic camera cannot change aim.
2. Predict the ball position at the likely kick instant. Exclude the passer, opponents, players on the ground and invalid restart participants. Allow a deliberate backward pass to the keeper.
3. For a directed pass, start with a 35° half-cone on analog and 45° on keyboard. Direction is a hard constraint. Narrow the cone for clear input. With no direction prefer a short open option in the facing half-plane. A neutral input should not select the keeper automatically.
4. Compute a receiving point and estimated travel time for each candidate. Estimate the earliest realistic interception along the lane, accounting for defender speed, turning, facing, reaction and foot reach.
5. Rank the valid choices. Keep the current preview unless another candidate wins by roughly 0.08 on a 0–1 scale over 80 ms. On a clear change of direction update immediately. Use stable actor IDs for exact ties.
6. On release lock the player and intended lane. Allow only a small correction for the same receiver's motion before boot contact. If the receiver falls, preserve the requested lane as a free pass or abort before the plant if the ball is lost. Never silently switch to another player after release.

| Signal, normalized 0–1 | Pass to feet | Through ball |
|---|---:|---:|
| Alignment with input | 45% | 35% |
| Match to requested distance | 20% | 10% |
| Interception margin along the path | 20% | 20% |
| Control room or open grass at arrival | 10% | 25% |
| Body readiness or forward run | 5% | 10% |

These are tuning weights, not success probabilities. Show a debug breakdown for each candidate. If I clearly aim at a marked teammate, honor the attempt. When no one is inside the cone, use a manual ground pass along the requested direction. A blocked passing lane never becomes an assisted shot.

### 5.2 Place the ball

- **Oper.** For a stationary receiver, aim approximately 0.2–0.4 m in front of the usable foot. Move toward the foot away from pressure when the adjustment stays inside the requested lane. For a runner, aim a short stride ahead at arrival.
- **Terobos.** Project the receiver's run, then offer open points about 1.5–4 m farther down the lane. Recompute ball travel and runner arrival twice. Reject points outside the pitch or beyond a realistic sprint. A goalkeeper rushing out is a competitor. An ambitious ball can still be overhit.
- **Two players in line.** A tap favors the nearer player. Holding longer favors the deeper option when the lane is reachable. Do not change the selected target just because a defender twitches during the swing.
- **One-two.** After a pass, the passer offers a forward run only if the lane and cover exist. The user decides whether to return it, turn or recycle. A return pass uses the same targeting and collision rules.
- **Loft or cross.** Add after the grounded game works. Solve landing and arrival under gravity and air drag. Let defenders and keepers contest the flight. Add a supported high-ball receiving animation before enabling crosses.

### 5.3 Set speed from the existing ball physics

[Ball](src/game/ball.js) already provides `rollSpeedFor(distance, time)` and `rollDistance(speed, time)`. Use them for flat passes. The current [Player](src/game/player.js) and [DuelSystem](src/game/duel.js) require relative speed below 7 m/s for standard close control. A hard ball can therefore reach the correct player and still bounce past.

For an unpressured pass to feet use these initial targets, measured from boot contact. Values are calculated with the repository's rolling model and assume a stationary receiver, no bounce and no collision.

| Distance | Travel time | Launch speed | Arrival speed |
|---|---:|---:|---:|
| 4 m | 0.54 s | 9.31 m/s | 5.77 m/s |
| 8 m | 0.84 s | 13.44 m/s | 6.43 m/s |
| 12 m | 1.12 s | 16.77 m/s | 6.29 m/s |
| 16 m | 1.40 s | 19.76 m/s | 5.81 m/s |

An 8 m ball played in 0.74 s arrives at about 7.68 m/s. Use that as a driven-pass test. Calculate relative velocity against the receiver's planned movement. Someone running toward the pass has a harder touch than someone moving with it. Use a deliberate cushion animation for fast arrivals. Keep existing dribble limits as a baseline.

Start with tap up to 0.16 s, medium hold to 0.42 s and full request around 0.65 s. Charge mainly selects distance, then adjusts weight within a bounded range. Preserve the distinction between a firm short pass and a long pass. Clamp launch speed to the actor's ability. If a target is unreachable, the ball can stop short.

### 5.4 Hit, flight and first touch

| Moment | Simulation and presentation |
|---|---|
| Prepare | Use the existing queued approach and support-foot placement. A sprint touch ahead of the body needs one more step if necessary. |
| Contact | Use the rig's verified instep callback. Compute the final vector from the actual ball position. Apply one impulse, play the contact sound and release possession. A miss creates no impulse. |
| Flight | Give control to the intended receiver at contact. Continue the physical ball simulation. All players can intercept, deflect or miss. There is no mid-flight steering. |
| Receive | With a neutral stick, cushion the ball near the foot. With direction, open the hips and touch into that direction. Sprint gives a longer touch and more exposure. |
| Redirect | Buffer one pass or shot shortly before arrival. If the receiver can plant, meet the ball first time. Otherwise take a settling touch. Cancel the buffer on an interception, fall or invalid reach. |

Start the one-touch buffer around 0.22 s before predicted arrival. The existing kick contact occurs around 0.26 s after swing start. A 0.22 s buffer alone cannot trigger a full swing in time. Pre-align the receiver earlier, use a shorter inside-foot passing motion for feasible first-time redirects and fall back to a controlled touch when late. Never fire an impulse to conceal missed animation timing.

Animate a short pass with an open hip, inside of the foot and restrained follow-through. A driven pass needs a firmer ankle and longer follow-through. Receivers glance toward pressure, show their body before arrival and absorb pace with the foot. Retain the current rig and blend through movement, contact and recovery.

### 5.5 A playable combination, step by step

Use this as a rehearsal for the first test. Number 7 is about 8 m diagonally behind 9. A defender is moving toward 7. The clock below starts at the first boot contact and assumes a clear ground pass.

| Game time | Input and movement | What the user should see |
|---|---|---|
| Before contact | Point at 9 and tap Oper. Release the direction. | The marker stays on 9. A tackle before contact can still stop 7. |
| 0.00 s | The inside of 7's foot makes contact. | The solid cursor moves to 9. The ball is free. Number 7 starts a run if the wing is clear. |
| 0.00–0.60 s | Leave the stick neutral to meet the pass. | Number 9 checks the defender and turns the hips. Number 4 holds cover. |
| About 0.65 s | Aim into 7's run and tap Terobos for a return. | A hollow target appears ahead of 7. Number 9 prepares a short redirect if physically possible. |
| About 0.84 s | The pass reaches 9. | A clean redirect sends 7 through. A bad angle forces a settling touch and delays the return. The cursor only goes back to 7 when 9 actually passes. |
| Alternative | Keep moving with 9 or aim at 8 instead. | The runner completes the offer and recovers position. No automatic return steals the decision. |

Repeat the same test with a defender entering the lane at 0.55 s. Cancel the planned return on the block. If the opponent controls the ball, show the defensive buttons. If it ricochets, let both sides contest the loose ball.

### 5.6 Shooting after a pass

In the existing [shot planner](src/game/shooting.js), assistance starts at 20% power and assumes a positive X attack. In team mode, choose the action from the button first. A tap of Shoot requests a low finish even below that threshold. Holding builds pace and lift. A tap of Oper near goal can still be a cutback to a teammate. Keep the practice mapping unchanged.

Mirror aiming at halftime. Keep the existing near-post bias from wide areas and natural placement variation for a central shot. Let deliberate lateral aim choose a corner. Estimate pressure from defenders who can close the striking foot or lane before contact. Cap the combined penalty so four nearby players cannot multiply error without limit. Resolve actual blocks physically. A first-time shot needs a reachable contact point, a planted support leg and enough time to swing. Otherwise settle the ball and shoot if still in control.

## 6 · Switching, receiving and defending

| Situation | Control policy |
|---|---|
| Player preparing a pass | Keep the passer selected through the plant. AI starts the receiver's support run. |
| Confirmed pass to a teammate | Move the cursor at actual contact. If the stick is neutral, the receiver keeps moving toward the meeting point. New directional input overrides the assisted approach. |
| Direction left over from passing | Give the receiving approach about 0.12 s of protection against unchanged aim. A deliberate new direction or release takes priority immediately. |
| Manual ball into space | Choose a credible first arrival. Keep the current selection if no teammate has a clear advantage. |
| Clean opponent interception | Cancel queued attacking actions and select a goal-side challenger. Preserve held movement. |
| Deflection or tackle with no clean winner | Mark the ball loose. Keep the current actor briefly. Change only for a meaningful arrival advantage. |
| Human taps Ganti | Pick the best available defender for the threat. With direction, choose the intended teammate in that direction from the current actor. |
| Keeper saves | Keeper stays autonomous. Highlight a plausible outlet and switch on distribution. |
| Goal, restart or cinematic | Lock conflicting actions and clear stale buffers. Resume on the correct side with a single visible cursor. |

For an automatic defensive switch, start with time to intercept (45%), ability to stay between goal and carrier (25%), danger to goal (20%) and facing or recovery (10%). Exclude the keeper and falling, charging or committed actors. Require a new candidate to be about 0.18 s quicker or clearly better placed. Respect a manual selection for roughly 0.65 s unless the player becomes unavailable or there is confirmed possession.

**Containment.** Hold Tekan to approach from the goal side, slow near the carrier and match lateral movement. The stick can shade a passing lane. Tap to attempt a standing reach only when the ball is exposed. A missed tackle costs recovery time. X remains a committed slide with swept body and boot contact. Teammates provide cover without stacking tackles.

**Example.** Number 9 loses the ball near the opposing box. A nearby winger is already behind the new carrier, while 4 can block the route to goal. Select 4 if the winger cannot catch up. Let the winger recover on the outside. A user who manually selects the winger should keep that choice.

## 7 · AI that creates a passing game

### Shared team decisions

Run one coordinator per side. At the current opponent's approximate 0.12 s decision interval, read the same snapshot of actors, ball and field. Refresh immediately after possession changes, releases and keeper claims. Stagger expensive lane evaluations. Keep locomotion, collision and animation at simulation cadence.

1. Estimate who can reach the ball first, considering facing, acceleration, current velocity and recovery.
2. Assign unique jobs to available actors. Respect the human's position even if they leave their nominal role.
3. Score a small set of points around each role anchor for passing angle, cover, distance to teammates, opposition, touchlines and space to receive.
4. Reserve chosen lanes. Maintain at least one short outlet and one player protecting the middle when possible. Reward moving out of a defender's shadow.
5. Send movement and action intents through the same controllers used by the human. Only one controller may write each actor's pose in one frame.

### Decisions with the ball

- Compare shooting angle, distance, keeper exposure, nearby pressure and passing options. A player with a poor angle should consider a cutback.
- When pressed, favor a wall pass, safe reset or back-pass. With an open channel, carry the ball until a defender commits.
- Use the same pass estimator as the human. CPU difficulty changes reaction delay, awareness and choice quality. Keep physics, reach and kick timing equal.
- After a turnover, look for an early forward run. If it is covered, retain possession. Prevent endless back-and-forth passing by reducing the value of repeated exchanges with no new space.
- Use bounded decision noise only among nearly equal choices. Record the seed for reproduction. No defender can read an unreleased human input.

### Work without the ball

The near wing can check toward the ball. The far wing stretches play or attacks the far post. The forward alternates showing short and running behind according to the defender's position. The anchor replaces a teammate who advances. When the keeper can collect, nearby defenders turn outward to offer outlets and mark runners instead of crowding the gloves.

## 8 · Keeper, match rules and restarts

[Keeper](src/game/keeper.js) currently evaluates a single teammate and a single blocker during distribution. In 5v5 evaluate four outlets and the other side's realistic interceptors. Prefer a short ground roll to a free player. Use an overarm throw into space when the press is high. Check the target again before the release pose. Keep the ball attached to the gloves until the release event.

A deliberate back-pass is playable with the keeper's feet. Track its source. A loose deflection, opposing shot and deliberate back-pass need separate handling. Stop the keeper from collecting a teammate's deliberate kick with the hands. Keep low scoops, diving saves, recovery and existing ultimate save logic available to the appropriate mode.

### Proposed quick-match rules

- Two 3-minute halves with a short break, a scoreboard and a clear full-time result. Allow a draw. Pause for menus, noninteractive restarts and extended cinematics. Use gameplay time for live play.
- Swap physical ends at halftime. Keep the human attacking screen-right in the default broadcast view by flipping camera orientation and input axes together. The free camera retains its user-selected orientation. Test both ends even without a halftime UI.
- Start each half with a different team. After a goal the conceding team kicks off. All players start in their own half except the designated taker at the center mark. Opponents stay outside the center circle until contact.
- No offside in the first small-sided rule set. A touchline exit gives the other side a two-handed throw-in. A missed goal over the end line gives a corner after a defender touch or a goal kick after an attacker touch.
- Classify whole-ball boundary crossings before the existing outer-map bounce. Resolve valid goals and post contacts using the physical sweep. A ball over the bar or behind the net cannot score. Emit one event per exit.
- Begin with standing tackles and slides. Use a simple direct free kick for clear dangerous body-first contact and a penalty for such a foul in the defender's box once those restarts are ready. Defer bookings, advantage and substitutions.
- A keeper's collected ball is live during distribution. Establish a short release deadline and a safe fallback. Resetting in practice can return the ball to center. A timed match should place restart behind pause and confirmation to avoid accidental resets.

Record last touch, last deliberate kick, possession chain, scorer, assist and own goal independently. Deflections can change last touch without crediting a pass. A controlled opponent touch ends the assist chain. Use the existing celebration template for the actual scorer on either side. Nearby teammates can join after the net shot. Skip returns all ten actors to the restart formation.

## 9 · Camera, sound and match readability

- Start in a side broadcast view. Follow the ball, active actor and likely receiving lane through a blended framing target. Bias toward open space ahead of play. Smooth the framing through cursor changes.
- When charging a pass, include the likely receiver without zooming on each candidate change. Zoom out gradually for switches of play and transitions. Return toward the carrier after a controlled touch. Keep routine passes in real time.
- On narrow phones preserve the ball and controlled player first. Show discreet edge indicators for off-screen options. Consider a small radar only if players still miss far-side runs in testing.
- Use distinct but related sounds for an inside-foot pass, hard pass, cushion, interception and shot. Trigger them on actual contact. Limit simultaneous calls and avoid ten overlapping footstep loops.
- Save special camera ownership for important saves, goals and later powers. Capture the scorer and defender at the event. A later switch must never retarget a celebration. Restore the gameplay camera after rendering.

## 10 · Architecture and migration

Keep the existing practice mode running. Introduce team play behind a separate match entry point. Share the ball, field definitions, characters, animation, tackles and presentation. Keep match decisions independent of shirts, captain names and human ownership.

| Existing area | Proposed responsibility |
|---|---|
| [roster.js](src/ui/roster.js), [character.js](src/game/character.js) | Add team definitions and lineup selection. Generate actor instances from appearance, kit and role separately. Decouple crowd construction from the presence of a particular player's hair or shirt. |
| [main.js](src/main.js) | Compose the selected mode. Move team frame orchestration into a match controller. Keep one scene, one ball, one camera and one clock. |
| [duel.js](src/game/duel.js) | Keep the current duel for practice. Generalize possession, keeper claims and body separation across the match roster. |
| [player.js](src/game/player.js), [input.js](src/game/input.js) | Route a human or AI intent to each outfielder. Keep per-actor queues, touch cooldowns and stride state. |
| [ball.js](src/game/ball.js), [shooting.js](src/game/shooting.js) | Add pass planning beside shot planning. Mirror shot direction by attack sign, replace the one-opponent pressure input with relevant defenders, keep shot variation separate from passes. |
| [opponent.js](src/game/opponent.js), [tackle.js](src/game/tackle.js) | Split team job choice from individual locomotion and duels. Sweep all plausible bodies and resolve the first actual contact. |
| [keeper.js](src/game/keeper.js) | Supply a team, outlet candidates, relevant threats and last deliberate touch. Retain both keeper rigs. |
| [cameraRig.js](src/camera/cameraRig.js), [hud.js](src/ui/hud.js) | Track match focus, cursor, predicted receiver, score, time and current action labels. |
| [animeLighting.js](src/world/animeLighting.js), [tags.js](src/post/tags.js) | Contact count now scales with the roster. Profile 21 contacts and audit the finite actor tag range before adding ten kits and accessories. |
| [celebration.js](src/game/celebration.js), [netImpact.js](src/game/netImpact.js) | Consume immutable goal events with actual shooter, side, height, direction and speed. |

### State that must have a single owner

- **Team definition** holds an ID, display name, kit choices, tactic preset and five player definitions. A player definition holds a stable ID, appearance, shirt number, role and future ability references.
- **Actor state** holds a unique match ID, team, current role, movement, rig, recovery and queued action. The local cursor can move to another actor without transferring their cooldown or animation.
- **Ball state** keeps the physical position and velocity. Match possession stores an optional owner ID, last touch and deliberate action. A flight record can name a receiver without assigning ownership.
- **Control state** holds the active actor, pending receiver, mode, switch protection and buffered input. An input belongs to one action and one actor.
- **Match state** holds phase, score, clock, side assignment, restart and camera owner. Use explicit kickoff, live, restart, goal, break, paused and full-time phases.

### Proposed frame order

1. Read input against the gameplay camera. Handle phase changes, pending resets and lost pointers first.
2. Freeze a common decision snapshot. Update team jobs, pass previews and the current controller selection.
3. Gather human and AI intentions. Update each actor once. Validate plant, collision and contact events in simulation time.
4. Resolve body overlap and ball contacts using swept reach, event time and stable actor IDs. A prior keeper catch or tackle can cancel a later kick callback. Revalidate possession at contact.
5. Integrate the ball once for the tick, retaining substeps. Split at actual contact times where required. Never move the ball once for every player. Process boundary and goal events in temporal order.
6. Commit one possession outcome, including an explicit loose state. Update cursor, support runs, assist chain and restart state from the result.
7. Update camera, HUD, audio and visuals. Restore temporary render offsets. Keep all actors on the same world clock except explicitly directed cinematic participants.

**Invariants.** At most one physical owner, one human-controlled outfielder during live play, one pose writer per actor, one consequence for each boot contact and one score for each goal. A collision can change the next action. Array order cannot decide a contested ball.

## 11 · Performance budget and validation

The match goes from two outfielders and two keepers to eight outfielders and two keepers. Profile ten moving rigs before adding effects. Ten actors have at most 45 unordered body pairs. Start with inexpensive distance checks and sweep capsules only for plausible contacts. Profile before adding a spatial index.

Share geometry, clips and textures. Reuse scratch vectors and candidate buffers. Stagger tactical planning, reduce far-away look and finger updates, and prioritize full leg IK near the ball. Keep ball substeps, tackle contacts, keeper decisions and owner checks accurate on all quality tiers. Reserve shader resources for active effects only. Track draw calls, texture memory, CPU simulation time and GPU frame time separately.

**Proposed gates, not measured performance.** Aim for 60 fps on a reference laptop and a stable 30 fps on a representative lower-end phone. Record median and p95 frame times against the same map, camera, quality tier and resolution in 1v1. Use 16.7 ms and 33.3 ms as initial frame budgets. Check physical mobile hardware as well as browser emulation before promising device performance. Repeat map switches and rematches to catch growing memory or duplicate listeners.

### Acceptance scenarios

| Test | Expected result |
|---|---|
| Two teammates in one lane, tap and hold | Short and deeper choices stay predictable. Identical input and state select the same player at 20, 30 and 60 fps. |
| Sprint pass and simultaneous stick release | Last valid aim is retained. No impulse before the instep reaches the ball. |
| Receiver changes direction or falls | The ball cannot bend after leaving the foot. An invalid receiver cannot take ownership. |
| First-time return, late command, interception | Valid contact redirects once. A late input settles first. An interception clears the queue. |
| Manual switch and three nearby defenders | Cursor remains on the chosen player through the protection window unless invalidated. |
| Two simultaneous claims and a keeper diving | Earliest legal contact wins. Reversing the actor array gives the same result. |
| Goal, behind-net bounce, over-bar shot, corner and kick-in | Exactly one correct outcome per crossing, mirrored at both ends. |
| Controller loses possession mid-press or mid-charge | Releasing the original action never fires a new action. |
| Different teams, maps, halftime and camera rotation | Roles, goal direction, assists, kits, HUD and receiving lanes remain correct. |
| Repeated restarts, low frame rate and touch cancellation | No stale actor input, duplicate kick, invisible owner or lingering effect. |

For playtesting, log intended target, selected target, actual first contact and player input separately. An intercepted pass can still be a correct targeting decision. Run at least 20 labeled passes per control type across short, long, diagonal and backward options. Start with a target of 18/20 correct selections for clear unmarked choices. Review disputed cases in slow replay. Track unwanted switches, non-contact launches, team bunching and keeper distribution errors separately.

## 12 · Existing captain moves and future team abilities

**Existing moves stay playable in competitive modes.** See [the controls and current team assignments](DESIGN.md#small-match). New powers and per-member assignment remain future work. For future work, let a team provide default ability IDs and a player override individual slots. Two or more players may reference the same ability. Others may have a different attack, a defensive move only or no special move. Keep mutable charge and cooldown state per actor even when the definition is shared.

| Future option | Recommendation |
|---|---|
| Identical moves for the whole team | Useful for testing. Add a team-wide cinematic recovery interval to avoid repeated cutscenes. |
| Unique moves for every member | Strong identity, high animation and balance workload. Expand gradually. |
| Team theme with individual specialties | Recommended first power test. Start with one signature captain, regular teammates and one keeper response. |

Reward genuine contributions such as completed progressive passes, a successful interception and a dribble under pressure. Limit repeat farming between the same pair. Preserve earned energy when the cursor moves. A selection change cannot reset a cooldown. Start with one exclusive cinematic at a time, retain movement in slow motion and give the defending side its keeper response window.

Later refactor Sharky Shot, Fire Tornado, Anaconda, Pusaran, Tubrukan Api, Gempa and Perisai Air around caster and team IDs. Test who may be hit, which bodies can block, the keeper's protected moments, camera ownership and how a canceled cast restores play. Resolve these questions before extending powers to more outfielders. Continue to require a physical goal-line crossing regardless of the power outcome.

## 13 · Delivery order and stop conditions

| Stage | Deliverable | Exit condition |
|---|---|---|
| 0 · Baseline | Record the current 1v1 controls, performance, contact timing and shot tests. | Existing practice can be compared before and after each stage. |
| 1 · Passing lab | One passer, one receiver and a passive defender on the existing pitch. Direct pass, lead pass, cursor transfer and first touch. | A sprint pass, return pass and intercepted pass feel predictable on keyboard and touch. |
| 2 · Small contest | Two outfielders per side, then both keepers. Add simultaneous claims, standing tackles, switches and goalkeeper outlets. | The ball can be won, lost, saved and redistributed without conflicting ownership. |
| 3 · Full sides | Team picker, three preset teams, eight outfielders and two keepers. Diamond roles and transition AI. | All ten actors play continuously without clustering or frame-time regressions beyond the budget. |
| 4 · Complete match | Score, clock, kickoff, corners, throw-ins, keeper restarts, halftime, celebration and result. | A complete match can be played and restarted on all four maps by either side. |
| 5 · Football polish | One-touch combinations, lofts, crossing, tactical variation, alternate kits, flexible CPU selection, sound and camera tuning. | Clear direction wins over assistance and the match stays readable on small screens. |
| 6 · Separate future decision | Shared or individual special moves, resource economy and cinematic rules. | Start only after playtests support the base game and the power design is approved. |

**Stage 2 playtest.** Try a pass to feet and a through ball. Let a defender steal possession, switch manually and win it back. Check both keepers against open and blocked outlets. Repeat on touch and keyboard. Compare the three passing lab scenarios if lane selection or first touch feels inconsistent.
