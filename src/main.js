import * as THREE from 'three';
import { detectQuality, displayLimits } from './core/quality.js';
import { matchStyle } from './core/styles.js';
import { createAnimeLighting } from './world/animeLighting.js';
import { createNoiseTexture } from './core/noise.js';
import * as T from './core/textures.js';
import { createSharedUniforms } from './world/shared.js';
import { createEnvironment, PRESETS, PRESET_ORDER } from './world/environment.js';
import { createLampLightMap, addLampLightToScene } from './world/night.js';
import { createParticles } from './world/particles.js';
import { CameraRig, MODES } from './camera/cameraRig.js';
import { ShotCamera } from './camera/shotCamera.js';
import { SharkShot } from './game/sharkShot.js';
import { createSharkEffect } from './game/sharkEffect.js';
import { Defense, STOMP_HIT } from './game/defense.js';
import { createWhirlpool } from './game/whirlpool.js';
import { WaterShield, SHIELD_ERUPT } from './game/waterShield.js';
import { createWaterShieldEffect } from './game/waterShieldEffect.js';
import { FireTornado } from './game/fireTornado.js';
import { CHARGE_LOAD } from './game/fireCharge.js';
import { createFireChargeEffect } from './game/fireChargeEffect.js';
import { createFireTornadoEffect } from './game/fireTornadoEffect.js';
import { createPuddles } from './game/puddles.js';
import { createCutIn } from './ui/cutIn.js';
import { createGoalBanner } from './ui/goalBanner.js';
import { createEnergyMeter } from './ui/energy.js';
import { createPost } from './post/postfx.js';
import { tagScene } from './post/tags.js';
import { createHud } from './ui/hud.js';
import { Ambience } from './audio/ambience.js';
import { createTrail } from './game/trail.js';
import { createCharacter, createGoalkeeperCharacter, createOpponentCharacter } from './game/character.js';
import { Player } from './game/player.js';
import { Opponent } from './game/opponent.js';
import { DuelSystem } from './game/duel.js';
import { Goalkeeper } from './game/keeper.js';
import { GoalCelebration } from './game/celebration.js';
import { Ball } from './game/ball.js';
import { createInput } from './game/input.js';
import { inReach, planKick, requestNormalKick } from './game/shooting.js';
import { createShotGuide } from './ui/shotGuide.js';
import { createPowerGauge } from './ui/power.js';
import { createSpectators } from './game/spectators.js';
import { createBirds } from './game/birds.js';
import { MAPS, MAP_LIST } from './maps/index.js';

const params = new URLSearchParams(location.search);
const quality = detectQuality(params);
const debug = params.has('debug');
const loader = document.getElementById('loader');
const loaderText = document.querySelector('#loader p');
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));

// Inside a claude.ai artifact the view (map, camera, zoom, time of day) survives
// a republish through claude.hot; elsewhere `hot` is undefined and this is a no-op.
const hot = window.claude?.hot;

// one audio engine for the whole visit (a map switch rebuilds everything else)
let ambience = null;
let showGuide = params.get('guide') !== '0';

// Builds one map from scratch. Switching maps tears all of it down (listeners,
// GPU resources, the WebGL context) and calls init again with the new map.
async function init(saved = {}) {
  const map = MAPS[saved.map] || MAPS[params.get('map')] || MAP_LIST[0];
  const ac = new AbortController();
  const signal = ac.signal;
  loader.classList.remove('done');
  loaderText.textContent = map.loading;
  await nextFrame();

  // ---- renderer ---------------------------------------------------------------
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false });
  const forcedPR = parseFloat(params.get('pr'));
  const getLimits = () => displayLimits(quality, innerWidth, innerHeight, devicePixelRatio, params);
  let { maxPR, ratio: pixelRatio, msaa } = getLimits();
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = quality.shadowType === 'vsm' ? THREE.VSMShadowMap : THREE.PCFShadowMap;
  const tm = params.get('tm');
  renderer.toneMapping =
    tm === 'agx' ? THREE.AgXToneMapping : tm === 'neutral' ? THREE.NeutralToneMapping : THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1;
  renderer.info.autoReset = false;
  document.getElementById('app').appendChild(renderer.domElement);
  T.setMaxAnisotropy(Math.min(8, renderer.capabilities.getMaxAnisotropy()));

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, window.innerWidth / window.innerHeight, 0.5, 1400);
  camera.layers.enable(2);

  // ---- textures & shared data ---------------------------------------------
  const step = async (text) => {
    loaderText.textContent = text;
    await nextFrame();
  };
  await step('Melukis tekstur…');
  const tex = {
    noise: createNoiseTexture(256),
    leaf: T.leafTexture(),
    detail: T.grassDetailTexture(),
    paving: T.pavingTexture(),
    sidewalk: T.sidewalkTexture(),
    asphalt: T.asphaltTexture(),
    net: T.netTexture(),
    facade: T.facadeTexture(),
    dot: T.dotTexture(),
    gingham: T.ginghamTexture(),
    bark: T.barkTexture(),
    awning: T.awningTexture(),
  };
  const cutInReady = createCutIn(renderer, tex.noise).catch((error) => {
    console.warn('[init] Sharky Shot art unavailable, skipping the cut-in', error);
    return null;
  });
  const goalBannerReady = createGoalBanner(renderer).catch((error) => {
    console.warn('[init] GOOOAL banner unavailable, skipping 3D banner', error);
    return null;
  });
  const data = map.prepare(tex);
  const lampMap = createLampLightMap({ lamps: data.lamps });
  const shared = createSharedUniforms({ noiseTex: tex.noise, parkMap: data.parkMap, lampMap, ...map.ground });

  // ---- world -------------------------------------------------------------------
  const env = createEnvironment(scene, quality, shared, map.presets);
  const world = await map.build({ scene, shared, quality, tex, data, env, renderer, camera, step });
  const particles = createParticles(quality.particles, tex.dot, shared);
  scene.add(particles.points);

  // ---- player, ball, birds, trampled grass ---------------------------------------
  await step('Memanggil pemain…');
  const colliders = world.colliders;
  const bounds = map.bounds;
  const opponentCharacter = await createOpponentCharacter();
  scene.add(opponentCharacter.root);
  const crowd = await createSpectators(opponentCharacter.root, map.field, quality.tier === 'low');
  scene.add(crowd.group);
  for (const { x, z, scale } of crowd.fans) {
    colliders.push({ ax: x, az: z, bx: x, bz: z, r: .24 * scale, h: 1.8 * scale });
  }
  const character = await createCharacter();
  scene.add(character.root);
  const player = new Player(character, colliders, bounds, map.start);
  const ball = new Ball(world.ballMesh, colliders, bounds, map.field);
  const keeperCharacter = await createGoalkeeperCharacter();
  scene.add(keeperCharacter.root);
  const keeper = new Goalkeeper(keeperCharacter, colliders, bounds, map.field);
  const allyKeeperCharacter = await createGoalkeeperCharacter(undefined, 'ally');
  scene.add(allyKeeperCharacter.root);
  const allyKeeper = new Goalkeeper(allyKeeperCharacter, colliders, bounds, map.field, { side: -1 });
  const opponent = new Opponent(opponentCharacter, colliders, bounds, map.field);
  const duel = new DuelSystem(player, opponent, ball, keeper, allyKeeper);
  const celebration = new GoalCelebration(player, map.field, bounds, colliders);
  const waterShield = new WaterShield(allyKeeper, duel, map.field);
  const drawWaterShield = createWaterShieldEffect(scene, shared, env.skyUniforms);
  const fireTornado = new FireTornado(opponent, ball, duel, map.field);
  const drawFireTornado = createFireTornadoEffect(scene, shared, env.skyUniforms, quality, [
    ...opponentCharacter.meshes, ...allyKeeperCharacter.meshes, ball.mesh,
  ]);
  const drawCharge = createFireChargeEffect(scene, shared, env.skyUniforms, quality, opponent, player);
  const shot = new SharkShot(player, ball, saved.energy);
  const cancelShotForLoss = () => {
    if (shot.stage === 'windup' || shot.stage === 'idle') shot.cancel();
  };
  player.onReaction = cancelShotForLoss;
  player.onBallLost = cancelShotForLoss;
  const defense = new Defense(player, duel, shot);
  const drawWhirlpool = createWhirlpool(scene, shared, env.skyUniforms);
  const shotCamera = new ShotCamera();
  const drawGuide = createShotGuide(scene);
  const drawShot = createSharkEffect(scene, shared, env.skyUniforms);
  const puddles = createPuddles(scene, shared, env.skyUniforms, bounds);
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const trail = createTrail(renderer, shared, {
    rect: map.trailRect,
    texel: quality.tier === 'low' ? 0.2 : 0.125,
  });
  if (!ambience) ambience = new Ambience();
  ambience.setMap?.(map.id);
  ball.onKick = (power) => ambience.kickBall(power);
  shot.onTear = () => ambience.cutIn();
  shot.onLaunch = () => ambience.surge();
  shot.onSplash = () => {
    ambience.surge(true);
    puddles.spawn(shot);
  };
  defense.onCast = () => ambience.castSkill(STOMP_HIT);
  defense.onCancelCast = () => ambience.stopCast();
  defense.onImpact = () => ambience.surge(true);
  keeper.onImpact = (kind) => ambience.glove(kind);
  keeper.onGoal = () => ambience.goalNet();
  allyKeeper.onImpact = (kind) => ambience.glove(kind);
  allyKeeper.onGoal = () => ambience.goalNet();
  waterShield.onCast = () => ambience.waterShieldCast(SHIELD_ERUPT);
  waterShield.onErupt = (pos) => {
    ambience.surge(true);
    puddles.spawnAt(pos.x + waterShield.outDir * 0.65, pos.z, waterShield.outDir, 0, 2.8);
  };
  waterShield.onBlock = (pos) => {
    ambience.waterShieldHit();
    puddles.spawnAt(pos.x + waterShield.outDir * 0.45, pos.z, waterShield.outDir, 0, 2.2);
  };
  waterShield.onCollapse = (pos) => puddles.spawnAt(pos.x + waterShield.outDir * 0.55, pos.z, waterShield.outDir, 0, 3.0);
  opponent.onCharge = () => ambience.fireTornadoWindup();
  opponent.onChargeCancel = () => ambience.stopFireCast();
  opponent.onChargeLaunch = () => {
    ambience.stopFireCast();
    ambience.fireCharge();
  };
  opponent.onChargeHit = () => {
    input.cancelCharge();
    ambience.glove('ultimate_charge');
  };
  fireTornado.onWindup = () => ambience.fireTornadoWindup();
  fireTornado.onCancelWindup = () => ambience.stopFireCast();
  fireTornado.onStrike = () => ambience.fireTornadoStrike();
  fireTornado.onClash = (kind) => ambience.glove(kind === 'steam' ? 'ultimate_block' : 'ultimate_contact');
  fireTornado.onImpact = (kind, pos) => {
    ambience.fireTornadoImpact(kind);
    if (kind === 'steam') puddles.spawnAt(pos.x + waterShield.outDir * 0.65, pos.z, waterShield.outDir, 0, 3.2);
  };
  const birds = createBirds({ colliders, bounds, ambience, area: map.birdArea });
  scene.add(birds.group);

  // night: lamp light on every lit surface (after everything is in the scene)
  addLampLightToScene(scene, shared);
  // map-wide material hooks that must reach the players too (e.g. ground mist)
  world.prepareScene?.(scene);
  // Apply lighting before assigning the alpha tags used for anime outlines.
  const lightMatch = createAnimeLighting(shared, env.skyUniforms,
    [character, opponentCharacter, keeperCharacter, allyKeeperCharacter], ball);
  tagScene(scene);

  // ---- camera, post, ui ----------------------------------------------------
  const rig = new CameraRig(camera, renderer.domElement, { signal, limitX: map.field.halfLength });
  if (params.has('still')) rig.autoDrift = false;
  // ?nofollow: old free-roaming broadcast camera (drag to pan) without a player focus
  if (!params.has('nofollow')) rig.follow = { pos: player.pos, vel: player.vel };
  const startMode = params.get('cam');
  if (startMode && MODES[startMode]) rig.setMode(startMode);
  const startX = parseFloat(params.get('x'));
  if (!Number.isNaN(startX)) {
    player.place(THREE.MathUtils.clamp(startX, bounds.x0 + 1, bounds.x1 - 1), player.pos.z);
    rig.goal.x = rig.focus.x = startX;
  }
  const startTime = params.get('time');
  if (PRESETS[startTime]) env.setPreset(startTime, true);
  // restore a view kept across republishes (claude.hot) or a map switch
  if (saved.mode && saved.mode !== 'free' && MODES[saved.mode]) rig.setMode(saved.mode);
  if (Number.isFinite(saved.zoom)) rig.zoom = rig.zoomGoal = THREE.MathUtils.clamp(saved.zoom, 0.55, 1.7);
  if (PRESETS[saved.time]) env.setPreset(saved.time, true);
  ambience.setNight(env.preset === 'night');
  const sameMap = !saved.map || saved.map === map.id;
  if (sameMap && Number.isFinite(saved.px) && Number.isFinite(saved.pz)) player.place(saved.px, saved.pz);
  if (sameMap && Number.isFinite(saved.bx) && Number.isFinite(saved.bz)) ball.pos.set(saved.bx, ball.R, saved.bz);
  rig.snapToFollow();
  const $ = (id) => document.getElementById(id);
  const input = createInput(renderer.domElement, {
    joyEl: $('joy'),
    knobEl: document.querySelector('#joy .joy-knob'),
    kickBtn: $('btn-kick'),
    slideBtn: $('btn-slide'),
    trapBtn: $('btn-trap'),
    shieldBtn: $('btn-shield'),
    counterBtn: $('fire-shield'),
    ordinaryBtn: $('fire-ordinary'),
    ultimateBtn: $('btn-ultimate'),
    isFreeCamera: () => rig.mode === 'free',
    signal,
  });
  const chargeLabel = $('charge-label');
  const hudRoot = $('hud');
  const gauge = createPowerGauge($('power'));
  const meter = createEnergyMeter($('btn-ultimate'));
  let cinematic = false;
  function cinema(on) {
    if (cinematic === on) return;
    cinematic = on;
    $('cinema').classList.toggle('active', on);
    $('hud').classList.toggle('cinematic', on);
  }
  const _head = new THREE.Vector3();
  hot?.snapshot?.(() => ({
    map: map.id,
    mode: rig.mode === 'free' ? 'side' : rig.mode,
    zoom: +rig.zoomGoal.toFixed(3),
    time: env.preset,
    style: post.style,
    energy: shot.energy,
    px: +player.pos.x.toFixed(2),
    pz: +player.pos.z.toFixed(2),
    bx: +ball.pos.x.toFixed(2),
    bz: +ball.pos.z.toFixed(2),
  }));

  // Choose samples at startup. Keep them stable across adaptive resizes.
  const startStyle = matchStyle(saved.style || params.get('style'));
  const post = await createPost(renderer, scene, camera, { ...quality, msaa }, env, shared, startStyle);
  env.hooks.onApply = (s) => {
    renderer.toneMappingExposure = s.exposure;
    world.onEnv?.(s);
  };

  let switching = false;
  async function switchMap(id) {
    if (switching || !MAPS[id] || id === map.id) return;
    switching = true;
    const state = { map: id, energy: shot.energy, mode: rig.mode === 'free' ? 'side' : rig.mode, zoom: rig.zoomGoal, time: env.preset, style: post.style };
    loader.classList.remove('done');
    loaderText.textContent = MAPS[id].loading;
    await nextFrame();
    await nextFrame();
    destroy();
    boot(state);
  }

  const hud = createHud({
    rig,
    env,
    ambience,
    modes: MODES,
    presetOrder: PRESET_ORDER,
    signal,
    maps: MAP_LIST,
    mapId: map.id,
    onMap: switchMap,
    style: post.style,
    onStyle: setStyle,
    showGuide,
    onGuide: (visible) => { showGuide = visible; },
  });

  async function setStyle(name) {
    try {
      if (!await post.setStyle(matchStyle(name))) return;
    } catch (error) {
      console.warn('[post] Could not load style', name, error);
      if (!signal.aborted) hud.restoreStyle(name, post.style);
      return;
    }
    // Discard the old style's timing window and first shader compilation.
    fpsBeforeDrop = cappedAt = acc = frames = 0;
    cooldown = 2;
    if (pixelRatio !== maxPR && !(forcedPR > 0)) {
      pixelRatio = maxPR;
      resize();
    }
  }
  if (params.has('nohud')) document.getElementById('hud').classList.add('hidden');

  // ---- resize & adaptive resolution ------------------------------------------
  function resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(w, h);
    post.setSize();
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', () => {
    const limits = getLimits();
    if (!(forcedPR > 0)) {
      pixelRatio = pixelRatio >= maxPR ? limits.maxPR : Math.min(pixelRatio, limits.maxPR);
      maxPR = limits.maxPR;
    }
    fpsBeforeDrop = cappedAt = acc = frames = 0;
    cooldown = 2;
    resize();
  }, { signal });
  resize();

  let acc = 0;
  let frames = 0;
  let cooldown = 3;
  let fps = 0;
  // fps measured right before the last resolution drop; used to check that
  // the drop helped. If it did not, the frame rate is capped (vsync, power
  // saving), so restore the sharper image until the workload changes.
  let fpsBeforeDrop = 0;
  let prBeforeDrop = pixelRatio;
  let cappedAt = 0;
  const statsEl = document.getElementById('stats');
  if (debug) statsEl.hidden = false;
  function adapt(dt) {
    if (dt <= 0 || document.hidden) return;
    acc += dt;
    frames++;
    cooldown -= dt;
    if (acc < 1) return;
    const avg = acc / frames;
    fps = 1 / avg;
    acc = 0;
    frames = 0;
    if (debug) {
      const i = renderer.info.render;
      statsEl.textContent = `${fps.toFixed(0)} fps · ${post.target.width}×${post.target.height} · pr ${pixelRatio.toFixed(2)} · ${i.calls} calls · ${(i.triangles / 1e6).toFixed(2)}M tris · ${quality.tier}/${quality.shadowType}`;
    }
    if (post.style === 'pixel' || forcedPR > 0 || cooldown > 0) return;
    if (fpsBeforeDrop > 0) {
      if (fps < fpsBeforeDrop * 1.08) {
        cappedAt = fpsBeforeDrop;
        pixelRatio = prBeforeDrop;
        resize();
      }
      fpsBeforeDrop = 0;
      cooldown = 2.5;
      return;
    }
    if (cappedAt && (fps < cappedAt * 0.84 || fps > cappedAt * 1.16)) cappedAt = 0;
    if (!cappedAt && avg > 1 / 50 && pixelRatio > quality.minPixelRatio) {
      fpsBeforeDrop = fps;
      prBeforeDrop = pixelRatio;
      pixelRatio = Math.max(quality.minPixelRatio, pixelRatio - 0.25);
      resize();
      cooldown = 2.5;
    } else if (avg < 1 / 57 && pixelRatio < maxPR) {
      pixelRatio = Math.min(maxPR, pixelRatio + 0.25);
      resize();
      cooldown = 5;
    }
  }

  // compile the scene's shaders up front (in parallel where the browser
  // supports it) so the first frames don't stall the main thread
  await step('Menyiapkan shader…');
  const cutIn = await cutInReady;
  const goalBanner = await goalBannerReady;
  world.grass?.update(camera);
  try {
    // bind the active HDR target: programs compiled for the screen would
    // be tone-mapped/sRGB variants that the scene pass never uses
    renderer.setRenderTarget(post.target);
    const ready = renderer.compileAsync(scene, camera);
    renderer.setRenderTarget(null);
    await Promise.all([ready, cutIn?.compile(), goalBanner?.compile()]);
  } catch (e) {
    renderer.setRenderTarget(null);
    console.warn('[init] shader precompile skipped:', e);
  }

  // ---- loop --------------------------------------------------------------------
  const timer = new THREE.Timer();
  timer.connect(document);
  let firstFrames = 0;
  const api = {
    ready: false,
    map: map.id,
    get fps() {
      return fps;
    },
    rig,
    env,
    camera,
    player,
    keeper,
    allyKeeper,
    opponent,
    duel,
    ball,
    character,
    keeperCharacter,
    allyKeeperCharacter,
    opponentCharacter,
    input,
    shot,
    defense,
    waterShield,
    fireTornado,
    celebration,
    puddles,
    trail,
    birds,
    crowd,
    world,
    timer,
    renderer,
    scene,
    grass: world.grass,
    shared,
    post,
    switchMap,
    setStyle,
  };
  window.__park = api;

  const stamps = [];
  const prevBallPos = new THREE.Vector3();
  const birdCtx = { player, ball, camera, focus: null };
  const worldCtx = { camera, frame: 0, preset: 'day', focus: null };
  function frame(now) {
    timer.update(now);
    // Physics needs a bounded step. The performance meter needs the full
    // interval, otherwise a 100 ms frame gets reported as 50 ms.
    const frameDt = Math.max(0, timer.getDelta());
    const realDt = Math.min(frameDt, 1 / 20);
    renderer.info.reset();

    // player, ball, birds and the grass they press down
    const inp = input.poll();
    const doKickoff = (afterAwayGoal = false) => {
      defense.reset();
      waterShield.reset();
      fireTornado.reset(0.65, afterAwayGoal);
      celebration.reset();
      inp.slide = inp.trap = inp.ultimate = inp.shield = inp.ordinary = false;
      shot.cancel();
      player.place(map.start.x, map.start.z, map.start.yaw);
      opponent.reset();
      shotCamera.duel.weight = 0;
      keeper.reset();
      allyKeeper.reset();
      ball.reset();
      duel.owner = null;
      duel.goalTime = 0;
      input.cancelCharge();
      if (character.material?.userData?.uSmile) character.material.userData.uSmile.value = 0;
      if (!afterAwayGoal) crowd.reset();
      ambience.stopCheer(afterAwayGoal ? 1.6 : 0.6);
    };
    if (input.consume('reset')) {
      doKickoff();
    }
    const playState = duel.beginFrame(realDt);
    const scored = playState === 'goal_left' ? -1 : playState === 'goal_right' ? 1 : 0;
    if (crowd.observeGoal(scored)) ambience.goalCheer();
    const allowCinema = !reduced.matches && rig.mode !== 'free' && !!rig.follow;
    if (playState === 'goal_right' && !celebration.active && celebration.trigger(ball.pos, allowCinema)) {
      defense.reset();
      input.cancelCharge();
    }
    if (playState === 'kickoff') {
      doKickoff(true);
    }
    // A low catch stays on the turf for several frames. It is already
    // in the keeper's hands, so neither outfielder can queue a kick from it.
    const anyKeeperHolding = keeper.holdingBall || allyKeeper.holdingBall;
    if (anyKeeperHolding) {
      player.touchCD = Math.max(player.touchCD, 0.12);
      input.cancelCharge();
    }
    const celebrating = celebration.active;
    if (celebrating) {
      const wantSkip = input.consume('kick') || input.consume('ultimate');
      input.consume('trap');
      input.consume('slide');
      input.consume('shield');
      input.cancelCharge();
      if (wantSkip && celebration.age > 0.85) doKickoff();
    } else {
      defense.tick(realDt);
      waterShield.tick(realDt);
      const shieldPressed = input.consume('shield');
      const ordinary = input.consume('ordinary');
      if (input.consume('ultimate') && !fireTornado.attacking && duel.canPlayBall(player) && !waterShield.casting && shot.request(!!cutIn && allowCinema)) {
        input.cancelCharge();
      }
      if (input.consume('trap') && !fireTornado.attacking && !waterShield.casting) defense.requestTrap(allowCinema);
      if (input.consume('slide') && !fireTornado.attacking) defense.requestSlide(inp, camera);
      if (shot.stage === 'idle' && !defense.casting) {
        if (!waterShield.casting) fireTornado.maybeTrigger(allowCinema);
        if (fireTornado.active) {
          fireTornado.stepDefense(frameDt, waterShield, shieldPressed, ordinary);
        } else if (shieldPressed) {
          waterShield.request(allowCinema, false);
        } else {
          waterShield.maybeAutoTrigger(ball, allowCinema);
        }
      }
      if (fireTornado.attacking) player.controlAllowed = false;
      if (defense.busy || shot.stage === 'windup' || waterShield.casting || fireTornado.attacking) input.cancelCharge();
    }
    const shieldRate = waterShield.rate;
    const fireRate = fireTornado.rate;
    const duelRate = shot.stage === 'idle' && !waterShield.casting && !defense.casting ? opponent.chargeRate : 1;
    const dt = celebration.active ? realDt : shot.stepTime(realDt) * defense.rate * shieldRate * fireRate * duelRate;
    const worldDt = celebration.active ? realDt : realDt * shot.worldRate * defense.rate * shieldRate * fireTornado.worldRate * duelRate;
    shared.uTime.value += worldDt;
    if (!celebration.active && input.consume('kick')) {
      gauge.release(inp.kickPower);
      if (duel.canPlayBall(player)) requestNormalKick(player, ball, opponent, camera, inp.kickInput, inp.kickPower);
    }
    const preview = !celebration.active && inp.charging && shot.stage === 'idle' && duel.canPlayBall(player) && inReach(player, ball)
      ? planKick(player, ball, opponent, camera, input.aim, input.charge)
      : null;
    // Hold only the boot and ball. Wind, birds, traffic and grass keep
    // moving in slow motion until the player releases the kick.
    prevBallPos.copy(ball.pos);
    let celebEnd = null;
    if (dt > 0) {
      if (celebration.active) celebEnd = celebration.update(dt, ball);
      else if (defense.casting) defense.castStep(realDt);
      else if (!defense.action) player.update(dt, inp, camera, ball, preview?.holdLane);
      // Sample a tackle against the target's current and previous poses (skip while airborne in Fire Tornado).
      if (!fireTornado.animating) opponent.update(dt, player, ball, camera, duel, prevBallPos, defense.pace, frameDt);
      if (!celebration.active && defense.action) defense.slideStep(dt, prevBallPos);
      if (!celebration.active && !fireTornado.animating) duel.resolveBodies();
    }
    // Keep the exact contact pose on screen for one frame. Sweeps must
    // begin at the instep, never at the previous frame's airborne ball.
    const fireHoldsBall = fireTornado.stage === 'windup' || fireTornado.resisting;
    if (fireTornado.animating) {
      // The volley owns the opponent rig, but grass still burns in world time.
      opponent.tickCharge(worldDt);
      fireTornado.castStep(realDt);
    }
    if (celebEnd === 'kickoff') doKickoff();
    if (character.material?.userData?.uSmile) character.material.userData.uSmile.value = celebration.smile;
    if (dt > 0 && !anyKeeperHolding && !fireHoldsBall) {
      if (!celebration.active && player.ballRadius > 0) ball.pushFrom(player.pos.x, player.pos.z, player.vel.x, player.vel.z, player.ballRadius);
      if (opponent.ballRadius > 0 && !fireTornado.animating) ball.pushFrom(opponent.pos.x, opponent.pos.z, opponent.vel.x, opponent.vel.z, opponent.ballRadius);
    }
    // Show one frame of boot/ball contact even at low frame rates.
    if (dt > 0 && !player.struck && !opponent.struck && !anyKeeperHolding && !fireHoldsBall) {
      ball.update(dt, fireTornado.stage !== 'flight', prevBallPos);
    }
    if (dt > 0 && !fireHoldsBall) {
      if (fireTornado.stage === 'flight') fireTornado.collideWaterShield(waterShield, prevBallPos);
      else waterShield.collideBall(ball, prevBallPos, opponent.player);
    }
    if (dt > 0) keeper.update(dt, ball, player, shot, prevBallPos);
    if (waterShield.casting) waterShield.castStep(realDt, ball);
    else if (dt > 0) allyKeeper.update(dt, ball, opponent.player, null, prevBallPos, fireTornado);
    // Test the current posed gloves, after the wall and before scoring.
    if (dt > 0 && !fireHoldsBall && fireTornado.stage === 'flight') {
      fireTornado.collideKeeper(allyKeeper, prevBallPos);
    }
    duel.endFrame();
    shot.update(realDt, dt);
    fireTornado.update(realDt, dt, frameDt);
    drawShot(shot, post.target.height);
    drawWhirlpool(defense, post.target.height);
    drawWaterShield(waterShield, realDt, post.target.height);
    drawFireTornado(fireTornado, realDt, post.target.height);
    drawCharge(worldDt, post.target.height, reduced.matches, realDt);
    hud.defense(defense);
    hud.waterShield(waterShield, fireTornado);
    drawGuide(showGuide && preview && duel.canPlayBall(player) && inReach(player, ball) ? preview : null, ball, post.style);
    puddles.update(realDt, player, ball);
    meter(shot);
    crowd.update(worldDt, celebration.active ? player.pos : ball.pos, reduced.matches);
    birdCtx.focus = rig.shadowFocus;
    if (worldDt > 0) birds.update(worldDt, birdCtx);
    stamps.length = 0;
    celebration.stamps(stamps);
    defense.stamps(stamps);
    opponent.stamps(stamps);
    keeper.stamps(stamps);
    allyKeeper.stamps(stamps);
    waterShield.stamps(stamps);
    fireTornado.stamps(stamps);
    const bs = ball.speed;
    if (ball.onGround && bs > 0.4) {
      stamps.push({ x: ball.pos.x, z: ball.pos.z, radius: 0.28, strength: Math.min(0.75, bs * 0.15), dx: ball.vel.x / bs, dz: ball.vel.z / bs, outward: 0.5 });
    }
    if (shot.charge > 0) {
      const x = (player.pos.x + ball.pos.x) * 0.5;
      const z = (player.pos.z + ball.pos.z) * 0.5;
      stamps.push({ x, z, radius: 1.72, strength: THREE.MathUtils.smoothstep(shot.charge, 0, 0.2), outward: 1 });
    }
    if (shot.stage === 'flight' || (shot.stage === 'outro' && shot.flightTime > 0 && shot.age < 0.5)) {
      const radius = shot.stage === 'flight' ? 0.87 : 0.87 + shot.age * 2.75;
      stamps.push({ x: shot.position.x, z: shot.position.z, radius, strength: 1, outward: 1 });
    }
    puddles.stamps(stamps);
    birds.stamps(stamps);
    if (worldDt > 0) trail.update(worldDt, stamps, realDt);
    const anime = post.style === 'anime';
    shared.uActor.value.set(player.pos.x, player.pos.z, 0.42, anime ? 0.12 : 0.3);
    if (anime) lightMatch(shot, waterShield, opponent);

    rig.update(worldDt);
    const celebCam = shotCamera.applyGoalCelebration(rig, celebration);
    const shieldCam = !celebCam && shotCamera.applyWaterShield(rig, waterShield);
    const fireCam = !celebCam && !shieldCam && shotCamera.applyFireTornado(rig, fireTornado);
    const tracking = celebCam || shieldCam || fireCam || shotCamera.applyStomp(rig, defense) || shotCamera.apply(rig, shot);
    cinema(celebCam || shieldCam || fireCam || (tracking && (shot.stage !== 'outro' || shot.age < 0.63)));
    // The defensive camera leaves the joystick, kick and shot meter live.
    const chargeCam = shotCamera.applyFireCharge(rig, opponent, player, ball, realDt,
      allowCinema && !tracking && !celebration.active && duel.playState === 'live');
    const charge = opponent.charge;
    const warning = !!charge && !charge.brake && !charge.travel && !tracking && !celebration.active;
    if (chargeLabel.hidden === warning) {
      chargeLabel.hidden = !warning;
      hudRoot.classList.toggle('duel-cast', warning);
    }
    if (warning) chargeLabel.style.setProperty('--charge', Math.min(1, charge.t / CHARGE_LOAD));
    _head.set(player.pos.x, 1.9, player.pos.z).project(camera);
    gauge.update(dt, celebration.active ? 0 : input.charge, !celebration.active && input.chargeHeld, (_head.x * 0.5 + 0.5) * innerWidth, (-_head.y * 0.5 + 0.5) * innerHeight);
    const focus = tracking || chargeCam ? shotCamera.focus : rig.shadowFocus;
    env.update(worldDt, focus, camera);
    world.grass?.update(camera);
    worldCtx.frame++;
    worldCtx.preset = env.preset;
    worldCtx.focus = focus;
    world.update?.(worldDt, worldCtx);
    particles.update(focus, pixelRatio / post.scale);
    post.render(worldDt, focus);
    cutIn?.render(shot.cutIn, shot.dir.x < 0, shotCamera.wide);
    goalBanner?.render(celebration.bannerProgress, shared.uTime.value);
    if (tracking || chargeCam) shotCamera.restore(camera);
    if (api.ready) adapt(frameDt);
    if (firstFrames < 3 && ++firstFrames === 3) {
      loader.classList.add('done');
      api.ready = true;
    }
  }
  renderer.setAnimationLoop(frame);

  // ---- teardown (map switch) -------------------------------------------------------
  function destroy() {
    renderer.setAnimationLoop(null);
    ambience.stopCast();
    ambience.stopFireCast();
    ambience.stopCheer(0.1);
    cinema(false);
    cutIn?.dispose();
    goalBanner?.dispose();
    ac.abort();
    rig.controls.dispose();
    timer.dispose();
    $('joy')?.classList.remove('on');
    if (window.__park === api) window.__park = null;
    const seen = new Set();
    const free = (o) => {
      if (o && !seen.has(o) && typeof o.dispose === 'function') {
        seen.add(o);
        o.dispose();
      }
    };
    scene.traverse((o) => {
      if (o.isSkinnedMesh) free(o.skeleton);
      if (o.geometry) free(o.geometry);
      const mats = Array.isArray(o.material) ? [...o.material] : o.material ? [o.material] : [];
      if (o.customDepthMaterial) mats.push(o.customDepthMaterial);
      for (const m of mats) {
        for (const v of Object.values(m)) if (v && v.isTexture) free(v);
        free(m);
      }
    });
    for (const t of Object.values(tex)) free(t);
    free(data.parkMap.texture);
    free(lampMap.texture);
    world.dispose?.();
    trail.dispose?.();
    post.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
    renderer.domElement.remove();
  }
}

const boot = (saved) =>
  init(saved && typeof saved === 'object' ? saved : {}).catch((err) => {
    console.error(err);
    loaderText.textContent = 'Gagal memuat scene: ' + err.message;
  });
if (hot?.ready) hot.ready(boot);
else boot(hot?.data ?? {});
