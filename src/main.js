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
import { Foreground } from './camera/foreground.js';
import { choosePlayer, roster, rivalOf } from './ui/roster.js';
import { AnacondaShot } from './game/anacondaShot.js';
import { createAnacondaEffect } from './game/anacondaEffect.js';
import { SharkShot } from './game/sharkShot.js';
import { createSharkEffect } from './game/sharkEffect.js';
import { Defense, STOMP_HIT } from './game/defense.js';
import { createQuake, renderQuake } from './game/quake.js';
import { createWhirlpool } from './game/whirlpool.js';
import { WaterShield, SHIELD_ERUPT } from './game/waterShield.js';
import { createWaterShieldEffect } from './game/waterShieldEffect.js';
import { FireTornado } from './game/fireTornado.js';
import { CHARGE_LOAD } from './game/fireCharge.js';
import { createFireChargeEffect } from './game/fireChargeEffect.js';
import { createFireTornadoEffect } from './game/fireTornadoEffect.js';
import { createWater } from './game/water.js';
import { createCutIn } from './ui/cutIn.js';
import { createGoalBanner } from './ui/goalBanner.js';
import { createEnergyMeter } from './ui/energy.js';
import { createPost } from './post/postfx.js';
import { tagScene } from './post/tags.js';
import { createHud } from './ui/hud.js';
import { Ambience } from './audio/ambience.js';
import { createTrail } from './game/trail.js';
import { createCharacter, createGoalkeeperCharacter } from './game/character.js';
import { teams } from './game/squads.js';
import { TeamSkills } from './game/teamSkills.js';
import { SmallMatch } from './game/smallMatch.js';
import { PassingLab } from './game/passingLab.js';
import { createPassingHud } from './ui/passingHud.js';
import { Player } from './game/player.js';
import { Opponent } from './game/opponent.js';
import { DuelSystem } from './game/duel.js';
import { Goalkeeper } from './game/keeper.js';
import { GoalCelebration } from './game/celebration.js';
import { markUltimateGoal } from './game/netImpact.js';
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
let showGuide = params.has('guide') ? params.get('guide') !== '0' : undefined;

// Builds one map from scratch. Switching maps tears all of it down (listeners,
// GPU resources, the WebGL context) and calls init again with the new map.
async function init(saved = {}) {
  const choice = saved.home ?? (saved.pairs ? 'pairs' : saved.passing ? 'passing' : saved.hero ?? await choosePlayer(saved.lastHero, saved.lastTeam));
  const home = Object.hasOwn(teams, choice) ? choice : null;
  const pairs = !!home || choice === 'pairs';
  const drillOnly = choice === 'passing';
  const passing = pairs || drillOnly;
  const hero = home ? teams[home].captain : passing ? 'player' : choice;
  let guideVisible = showGuide ?? !passing;
  const red = hero === 'opponent';
  const snake = hero === 'ujang';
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
  const cutInReady = drillOnly ? null : createCutIn(renderer, tex.noise, hero).catch((error) => {
    console.warn('[init] Ultimate art unavailable, skipping the cut-in', error);
    return null;
  });
  const goalBannerReady = drillOnly ? null : createGoalBanner(renderer).catch((error) => {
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
  const firstKit = teams[home ?? 'yellow'], otherKit = teams[home === 'red' ? 'yellow' : 'red'];
  const [character, opponentCharacter, partnerCharacter, rivalPartner, ...backs] = await Promise.all([
    hero === 'player' && !passing ? createCharacter() : createCharacter(undefined, hero),
    createCharacter(undefined, rivalOf(hero)),
    passing ? createCharacter(undefined, firstKit.partner, firstKit.numbers[1]) : null,
    pairs ? createCharacter(undefined, otherKit.partner, otherKit.numbers[1]) : null,
    ...(home ? [firstKit, otherKit].flatMap(kit => kit.numbers.slice(2, 4)
      .map(number => createCharacter(undefined, kit.partner, number))) : []),
  ]);
  scene.add(opponentCharacter.root);
  // The crowd uses both hair variants from the red player's skeleton.
  const crowd = await createSpectators((red ? character : opponentCharacter).root, map.field, quality.tier === 'low');
  scene.add(crowd.group);
  for (const { x, z, scale } of crowd.fans) {
    colliders.push({ ax: x, az: z, bx: x, bz: z, r: .24 * scale, h: 1.8 * scale });
  }
  scene.add(character.root);
  const player = new Player(character, colliders, bounds, map.start);
  const ball = new Ball(world.ballMesh, colliders, bounds, map.field);
  const drawGuide = createShotGuide(scene);
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const trail = createTrail(renderer, shared, {
    rect: map.trailRect,
    maxStamps: home ? 34 : pairs ? 22 : 8,
    texel: quality.tier === 'low' ? 0.2 : 0.125,
  });
  if (!ambience) ambience = new Ambience();
  ambience.setMap?.(map.id);
  ambience.setAnaconda(snake);
  ball.onKick = (power) => ambience.kickBall(power);

  // Keep the three-rig drill lightweight. Only competitive modes need keepers.
  const [keeperCharacter, allyKeeperCharacter] = drillOnly ? [] : await Promise.all([
    createGoalkeeperCharacter(), createGoalkeeperCharacter(undefined, 'ally'),
  ]);
  const keeper = keeperCharacter && new Goalkeeper(keeperCharacter, colliders, bounds, map.field);
  const allyKeeper = allyKeeperCharacter && new Goalkeeper(allyKeeperCharacter, colliders, bounds, map.field, { side: -1 });
  for (const k of [keeper, allyKeeper]) {
    if (!k) continue;
    scene.add(k.character.root);
    k.onImpact = kind => ambience.glove(kind);
    k.onGoal = () => ambience.goalNet();
  }
  let lab = null;
  if (passing) {
    const partner = new Player(partnerCharacter, colliders, bounds);
    const rival = new Player(opponentCharacter, colliders, bounds);
    scene.add(partnerCharacter.root);
    if (pairs) {
      scene.add(rivalPartner.root);
      const defenders = backs.map(body => {
        scene.add(body.root);
        return new Player(body, colliders, bounds);
      });
      lab = new SmallMatch([player, partner, ...defenders.slice(0, 2)],
        [rival, new Player(rivalPartner, colliders, bounds), ...defenders.slice(2)],
        [allyKeeper, keeper], ball, home ?? 'yellow');
    } else lab = new PassingLab(player, partner, rival, ball, saved.drill);
  }
  const {
    opponent, duel, celebration,
    waterShield, fireKeeper, fireTornado, shot, ultimate, defense, quakeActors, shotCamera, foreground,
    drawWaterShield, drawFireTornado, drawCharge, drawDefense, drawShot, water,
  } = drillOnly ? {} : await setupSkills();
  const people = lab?.actors ?? [player, opponent, keeper, allyKeeper]; // whoever can stand in the water or in front of the lens

  const skills = pairs ? new TeamSkills(lab, opponent, shot, fireTornado, defense, waterShield, celebration, world.goalNet) : null;

  async function setupSkills() {
    const opponent = new Opponent(opponentCharacter, colliders, bounds, map.field, null, lab?.rivals[0]);
    const duel = lab ?? new DuelSystem(player, opponent, ball, keeper, allyKeeper);
    const celebration = new GoalCelebration(player, map.field, bounds, colliders);
    const waterShield = new WaterShield(allyKeeper, duel, map.field);
    const drawWaterShield = createWaterShieldEffect(scene, shared, env.skyUniforms);
    // Both teams have one attack. The ball and the two keepers stay in
    // world space when the human takes control of the red striker.
    opponent.fireChargeEnabled = !red;
    const fireKeeper = red ? keeper : allyKeeper;
    const fireTornado = new FireTornado(red ? player : opponent, ball, duel, map.field, {
      side: red ? 1 : -1, energy: red ? saved.energy ?? 0 : 0.65,
    });
    const drawFireTornado = createFireTornadoEffect(scene, shared, env.skyUniforms, quality, [
      ...fireTornado.actor.character.meshes, ...fireKeeper.character.meshes, ball.mesh,
    ]);
    const drawCharge = red ? null : createFireChargeEffect(scene, shared, env.skyUniforms, quality, opponent, player);
    const shot = snake ? new AnacondaShot(player, ball, saved.energy)
      : red ? new SharkShot(opponent.player, ball, 0.65, -1) : new SharkShot(player, ball, saved.energy);
    const ultimate = red ? fireTornado : shot;
    shot.player.ultimate = shot;
    const cancelShotForLoss = () => {
      if (shot.stage === 'windup' || shot.stage === 'idle') shot.cancel();
    };
    shot.player.onReaction = cancelShotForLoss;
    shot.player.onBallLost = cancelShotForLoss;
    const defense = new Defense(player, duel, ultimate, hero);
    const drawDefense = snake ? createQuake(scene, shared, quality) : createWhirlpool(scene, shared, env.skyUniforms);
    const quakeActors = snake ? [...(lab?.actors ?? [player, opponent, keeper, allyKeeper]), ball]
      .map(({ pos }) => ({ pos, height: 0 })) : null;
    const water = createWater(shared, env.skyUniforms, { goal: map.field });
    const shotCamera = new ShotCamera();
    const foreground = new Foreground();
    const drawShot = snake ? createAnacondaEffect(scene, shared, quality) : createSharkEffect(water);
    if (snake) {
      shot.onSummon = () => ambience.anacondaCue('earth');
      shot.onFracture = () => ambience.anacondaFracture();
      shot.onHiss = () => ambience.anacondaHiss();
      shot.onCompress = (duration) => ambience.anacondaCompress(duration);
    }
    shot.onTear = () => {
      ambience.cutIn();
      if (snake) ambience.anacondaCue('growl');
    };
    shot.onLaunch = () => {
      if (!snake) return ambience.surge();
      ambience.stopAnacondaCast();
      ambience.anaconda();
      ambience.anacondaCue('shout');
    };
    shot.onSplash = () => {
      if (snake) return ambience.anaconda(true);
      ambience.surge(true);
    };
    defense.onCast = () => ambience.castSkill(STOMP_HIT, snake);
    defense.onCancelCast = () => ambience.stopCast();
    defense.onImpact = () => snake ? ambience.anaconda(true) : ambience.surge(true);
    waterShield.onCast = () => ambience.waterShieldCast(SHIELD_ERUPT);
    waterShield.onErupt = (pos) => {
      ambience.surge(true);
      water.spawnAt(pos.x + waterShield.outDir * 0.65, pos.z, waterShield.outDir, 0, 2.8);
    };
    waterShield.onBlock = (pos) => {
      ambience.waterShieldHit();
      water.spawnAt(pos.x + waterShield.outDir * 0.45, pos.z, waterShield.outDir, 0, 2.2);
    };
    waterShield.onCollapse = (pos) => water.spawnAt(pos.x + waterShield.outDir * 0.55, pos.z, waterShield.outDir, 0, 3.0);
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
      if (kind === 'steam') water.spawnAt(pos.x + waterShield.outDir * 0.65, pos.z, waterShield.outDir, 0, 3.2);
    };
    return {
      opponent, duel, celebration,
      waterShield, fireKeeper, fireTornado, shot, ultimate, defense, quakeActors, shotCamera, foreground,
      drawWaterShield, drawFireTornado, drawCharge, drawDefense, drawShot, water,
    };
  }

  const birds = createBirds({ colliders, bounds, ambience, area: map.birdArea });
  scene.add(birds.group);

  // night: lamp light on every lit surface (after everything is in the scene)
  addLampLightToScene(scene, shared);
  // map-wide material hooks that must reach the players too (e.g. ground mist)
  world.prepareScene?.(scene);
  // Apply lighting before assigning the alpha tags used for anime outlines.
  const lightMatch = createAnimeLighting(shared, env.skyUniforms,
    lab ? lab.actors.map(a => a.character) : [character, opponentCharacter, keeperCharacter, allyKeeperCharacter], ball);
  tagScene(scene);

  // ---- camera, post, ui ----------------------------------------------------
  const rig = new CameraRig(camera, renderer.domElement, { signal, limitX: map.field.halfLength });
  if (params.has('still')) rig.autoDrift = false;
  // ?nofollow: old free-roaming broadcast camera (drag to pan) without a player focus
  if (!params.has('nofollow')) rig.follow = lab?.follow ?? { pos: player.pos, vel: player.vel };
  const startMode = params.get('cam');
  if (startMode && MODES[startMode]) rig.setMode(startMode);
  const startX = parseFloat(params.get('x'));
  if (!lab && !Number.isNaN(startX)) {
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
  if (!lab && sameMap && Number.isFinite(saved.px) && Number.isFinite(saved.pz)) player.place(saved.px, saved.pz);
  if (!lab && sameMap && Number.isFinite(saved.bx) && Number.isFinite(saved.bz)) ball.pos.set(saved.bx, ball.R, saved.bz);
  rig.snapToFollow();
  const $ = (id) => document.getElementById(id);
  const labView = lab && createPassingHud(lab, signal);
  const input = createInput(renderer.domElement, {
    passing: labView,
    joyEl: $('joy'),
    knobEl: document.querySelector('#joy .joy-knob'),
    kickBtn: $('btn-kick'),
    slideBtn: $('btn-slide'),
    trapBtn: $('btn-trap'),
    shieldBtn: $('btn-shield'),
    counterBtn: $('fire-shield'),
    ordinaryBtn: $('fire-ordinary'),
    resetBtn: $('btn-reset'),
    ultimateBtn: $('btn-ultimate'),
    isFreeCamera: () => rig.mode === 'free',
    signal,
  });
  const chargeLabel = $('charge-label');
  const hudRoot = $('hud');
  const gauge = createPowerGauge($('power'));
  const meter = drillOnly ? null : createEnergyMeter($('btn-ultimate'), hero, roster[hero].skill);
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
    hero, passing, pairs, home, drill: lab?.drill, energy: ultimate?.energy,
    px: +player.pos.x.toFixed(2),
    pz: +player.pos.z.toFixed(2),
    bx: +ball.pos.x.toFixed(2),
    bz: +ball.pos.z.toFixed(2),
  }));

  // Choose samples at startup. Keep them stable across adaptive resizes.
  const startStyle = matchStyle(saved.style || params.get('style'));
  const post = await createPost(renderer, scene, camera, { ...quality, msaa }, env, shared, startStyle, world.atmosphere);
  env.hooks.onApply = (s) => {
    renderer.toneMappingExposure = s.exposure;
    world.onEnv?.(s);
  };

  let switching = false;
  async function switchMap(id) {
    if (switching || !MAPS[id] || id === map.id) return;
    switching = true;
    const state = { map: id, hero, passing, pairs, home, drill: lab?.drill, energy: ultimate?.energy, mode: rig.mode === 'free' ? 'side' : rig.mode, zoom: rig.zoomGoal, time: env.preset, style: post.style };
    loader.classList.remove('done');
    loaderText.textContent = MAPS[id].loading;
    await nextFrame();
    await nextFrame();
    destroy();
    boot(state);
  }

  $('btn-roster').addEventListener('click', () => {
    if (switching) return;
    switching = true;
    const state = { map: map.id, lastHero: hero, lastTeam: home, style: post.style, time: env.preset };
    destroy();
    boot(state);
  }, { signal });

  const hud = createHud({
    skill: roster[hero].skill,
    quake: defense?.quake,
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
    showGuide: guideVisible,
    onGuide: (visible) => { showGuide = guideVisible = visible; },
  });

  if (lab) labView.showControls();
  if (lab) window.addEventListener('blur', () => { lab.buffer = null; }, { signal });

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
    hero, ultimate, lab,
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
    water,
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
  const idleInput = { x: 0, y: 0, sprint: false, charging: false };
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
    if (lab) playPassing(realDt, frameDt);
    else playDuel(realDt, frameDt);
    if (api.ready) adapt(frameDt);
    if (firstFrames < 3 && ++firstFrames === 3) {
      loader.classList.add('done');
      api.ready = true;
    }
  }

  function playPassing(dt, frameDt) {
    const allowCinema = !reduced.matches && rig.mode !== 'free' && !!rig.follow;
    const inp = input.poll();
    if (input.consume('reset') || labView.nextDrill !== null) {
      lab.reset(labView.nextDrill ?? lab.drill);
      labView.nextDrill = null;
      input.cancelCharge();
      crowd.reset();
    }
    if (pairs) {
      skills.begin(dt, frameDt, input, allowCinema);
      if (input.consume('switchPlayer') && !skills.locked && lab.switchPlayer(inp, camera)) input.cancelCharge();
      if (input.consume('challenge') && !skills.locked) lab.challenge(lab.active);
      if (input.consume('slide') && !skills.locked && lab.defending) lab.challenge(lab.active, true);
    }
    if (input.consume('kick') && !skills?.locked && lab.request(camera, inp.kickKind, inp.kickInput, inp.kickPower)) {
      gauge.release(inp.kickPower);
    }
    const directing = lab.directing;
    const preview = inp.charging && (directing
      ? lab.aimKeeper(camera, input.aim, input.charge, inp.kickKind === 'outlet')
      : lab.preview(camera, inp.kickKind, input.aim, input.charge));
    const worldDt = pairs ? skills.advance(dt, frameDt, inp, camera) : dt;
    if (!pairs && dt > 0) lab.step(dt, inp, camera);
    if (labView.locked || (inp.charging && (inp.kickActor !== labView.active || lab.defending))) input.cancelCharge();
    shared.uTime.value += worldDt;
    drawGuide(guideVisible && !directing && preview, ball, post.style);
    const actor = labView.active;
    birdCtx.player = actor;
    stamps.length = 0;
    if (pairs) {
      drawSkills(dt, worldDt);
      celebration.stamps(stamps);
    }
    for (const a of lab.actors) a.stamps(stamps);
    if (crowd.observeGoal(ball.goalSide)) ambience.goalCheer();
    updateField(worldDt, dt, actor, celebration?.active ? celebration.player.pos : ball.pos);
    const tracking = pairs && skillCamera(shotCamera.applyGoalCelebration(rig, celebration), allowCinema, dt, opponent.victim ?? actor);
    camera.updateMatrixWorld();
    const lane = preview || lab.pending || lab.flight;
    labView.update(camera, guideVisible && !directing && (!pairs || lane?.receiver?.attack === 1) && lane,
      directing && inp.kickKind === 'throw' && preview);
    _head.set(actor.pos.x, 2.55, actor.pos.z).project(camera);
    gauge.update(dt, input.charge, input.chargeHeld, (_head.x * .5 + .5) * innerWidth, (-_head.y * .5 + .5) * innerHeight);
    renderWorld(worldDt, tracking ? shotCamera.focus : rig.shadowFocus);
    if (pairs && allowCinema) cutIn?.render(ultimate.cutIn, ultimate.dir.x < 0, shotCamera.wide);
    goalBanner?.render(celebration.bannerProgress, shared.uTime.value);
    if (tracking) shotCamera.restore(camera);
  }

  function playDuel(realDt, frameDt) {
    const inp = input.poll();
    const doKickoff = () => {
      defense.reset();
      waterShield.reset();
      const fireScored = celebration.active && celebration.player === fireTornado.actor;
      fireTornado.reset(red ? fireTornado.energy : 0.65, fireScored);
      celebration.reset();
      inp.kick = inp.slide = inp.trap = inp.ultimate = inp.shield = inp.ordinary = false;
      shot.cancel();
      player.place(map.start.x, map.start.z, map.start.yaw);
      opponent.reset();
      shotCamera.duel.weight = 0;
      keeper.reset();
      allyKeeper.reset();
      ball.reset();
      duel.owner = null;
      input.cancelCharge();
      crowd.reset();
      ambience.stopCheer(0.6);
    };
    if (input.consume('reset')) {
      doKickoff();
    }
    const playState = duel.beginFrame(realDt);
    const scored = playState === 'goal_left' ? -1 : playState === 'goal_right' ? 1 : 0;
    if (crowd.observeGoal(scored)) ambience.goalCheer();
    const allowCinema = !reduced.matches && rig.mode !== 'free' && !!rig.follow;
    if (scored && !celebration.active && celebration.trigger(ball.pos, allowCinema, {
      side: scored,
      ball, goalNet: world.goalNet,
      scorer: scored > 0 ? player : opponent.player,
      defender: scored > 0 ? opponent.player : player,
    })) {
      defense.reset();
      input.cancelCharge();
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
      if (input.consume('ultimate') && shot.stage === 'idle' && !fireTornado.active && !defense.busy
        && duel.canPlayBall(player) && !waterShield.casting && ultimate.request(allowCinema)) {
        input.cancelCharge();
      }
      if (input.consume('trap') && shot.stage !== 'windup' && !fireTornado.attacking && !waterShield.casting) defense.requestTrap(allowCinema);
      if (input.consume('slide') && shot.stage !== 'windup' && !fireTornado.attacking) defense.requestSlide(inp, camera);
      if (shot.stage === 'idle' && !defense.casting) {
        if (!waterShield.casting && !fireTornado.active) {
          if (!red) fireTornado.maybeTrigger(allowCinema);
          else if (opponent.hasBall && !opponent.action && opponent.secureT > 0.38) shot.request(allowCinema);
        }
        if (fireTornado.active) {
          if (!red) fireTornado.stepDefense(frameDt, waterShield, shieldPressed, ordinary);
        } else if (shieldPressed) {
          waterShield.request(allowCinema, false);
        } else {
          waterShield.maybeAutoTrigger(ball, allowCinema);
        }
      }
      if (fireTornado.attacking || (red && shot.stage === 'windup')) player.controlAllowed = false;
      if (defense.busy || shot.stage === 'windup' || waterShield.casting || fireTornado.attacking) input.cancelCharge();
    }
    const shieldRate = waterShield.rate;
    const fireRate = fireTornado.rate;
    const duelRate = shot.stage === 'idle' && !waterShield.casting && !defense.casting ? opponent.chargeRate : 1;
    const dt = celebration.active ? realDt : shot.stepTime(realDt) * defense.rate * shieldRate * fireRate * duelRate;
    const worldDt = celebration.active ? realDt : realDt * shot.worldRate * defense.rate * shieldRate * fireTornado.worldRate * duelRate;
    const castingSnake = snake && shot.casting;
    const otherDt = castingSnake ? worldDt : dt;
    shared.uTime.value += worldDt;
    if (!celebration.active && input.consume('kick') && shot.stage !== 'windup' && !fireTornado.attacking) {
      gauge.release(inp.kickPower);
      if (duel.canPlayBall(player)) requestNormalKick(player, ball, opponent, camera, inp.kickInput, inp.kickPower);
    }
    const preview = !celebration.active && !fireTornado.active && inp.charging && shot.stage === 'idle' && duel.canPlayBall(player) && inReach(player, ball)
      ? planKick(player, ball, opponent, camera, input.aim, input.charge)
      : null;
    // Hold only the boot and ball. Wind, birds, traffic and grass keep
    // moving in slow motion until the player releases the kick.
    prevBallPos.copy(ball.pos);
    let celebEnd = null;
    if (dt > 0 || otherDt > 0) {
      if (celebration.active) {
        // Only one animation controller may write each rig this frame.
        // Let a volley land in the net shot, then hand off to the scorer.
        const landing = fireTornado.animating && celebration.player === fireTornado.actor;
        if (celebration.side < 0) {
          player.update(dt, idleInput, camera, ball);
          if (!landing) opponent.tickCharge(worldDt);
        } else {
          opponent.update(dt, player, ball, camera, duel, prevBallPos, defense.pace, frameDt);
        }
        celebEnd = celebration.update(dt, ball, landing);
      } else {
        if (defense.casting) defense.castStep(realDt);
        else if (dt > 0 && !defense.action && !(red && fireTornado.animating)) player.update(dt, inp, camera, ball, preview?.holdLane);
        if (red && fireTornado.attacking) {
          opponent.player.update(dt, idleInput, camera, ball);
        } else if (red || !fireTornado.animating) {
          // The locked boot still owns the ball during compression.
          if (castingSnake && shot.contactTime !== null) opponent.player.controlAllowed = false;
          opponent.update(otherDt, player, ball, camera, duel, prevBallPos, defense.pace, castingSnake ? otherDt : frameDt);
        }
        if (defense.action) defense.slideStep(dt, prevBallPos);
        if (dt > 0 && !fireTornado.animating) duel.resolveBodies(dt);
      }
    }
    // Keep the exact contact pose on screen for one frame. Sweeps must
    // begin at the instep, never at the previous frame's airborne ball.
    if (fireTornado.choosing) {
      allyKeeper.watch(realDt, ball, 'brace');
      keeper.watch(realDt, ball);
      if (!player.reaction && !player.defending) player.character.update(realDt, { speed: 0, look: ball.pos });
      if (!fireTornado.animating) opponent.character.update(realDt, { speed: 0, look: ball.pos });
    }
    const fireHoldsBall = fireTornado.stage === 'windup' || fireTornado.resisting;
    if (fireTornado.animating) {
      if (!red) opponent.tickCharge(worldDt);
      fireTornado.castStep(realDt);
    }
    if (celebEnd === 'kickoff') doKickoff();
    if (dt > 0 && !celebration.active && !anyKeeperHolding && !fireHoldsBall) {
      if (player.ballRadius > 0 && !(red && fireTornado.animating)) ball.pushFrom(player.pos.x, player.pos.z, player.vel.x, player.vel.z, player.ballRadius);
      if (opponent.ballRadius > 0 && !fireTornado.animating) ball.pushFrom(opponent.pos.x, opponent.pos.z, opponent.vel.x, opponent.vel.z, opponent.ballRadius);
    }
    // Show one frame of boot/ball contact even at low frame rates.
    if (dt > 0 && !player.struck && !opponent.struck && !anyKeeperHolding && !fireHoldsBall && !ball.goalEntry?.held) {
      if (snake) shot.steer(dt);
      ball.update(dt, fireTornado.stage !== 'flight', prevBallPos);
    }
    if (dt > 0 && !fireHoldsBall && !ball.goalEntry?.held) {
      if (!red && fireTornado.stage === 'flight') fireTornado.collideWaterShield(waterShield, prevBallPos);
      else waterShield.collideBall(ball, prevBallPos, opponent.player);
    }
    // The lens stretches the last few ball frames after a breakthrough.
    // Keep the already resolved fall on the same clock as the net sequence.
    const keeperDt = snake && shot.cinematic && shot.stage === 'flight' && keeper.drivenBack
      && keeper.state === 'knockback' ? realDt : otherDt;
    if (keeperDt > 0) keeper.update(keeperDt, ball, player, red ? null : shot, prevBallPos, red ? fireTornado : null, celebration.active);
    if (waterShield.casting) waterShield.castStep(realDt, ball);
    else if (otherDt > 0) allyKeeper.update(otherDt, ball, opponent.player, red ? shot : null, prevBallPos, red ? null : fireTornado, celebration.active);
    // Test the current posed gloves, after the wall and before scoring.
    if (dt > 0 && !fireHoldsBall && fireTornado.stage === 'flight') {
      fireTornado.collideKeeper(fireKeeper, prevBallPos);
    }
    duel.endFrame();
    // Capture the attack before its flight can switch to the impact outro.
    if (ball.goalSide && !celebration.active) markUltimateGoal(ball, shot, fireTornado);
    shot.update(realDt, dt);
    fireTornado.update(realDt, dt, frameDt);
    stamps.length = 0;
    drawSkills(realDt, worldDt);
    celebration.stamps(stamps);
    opponent.stamps(stamps);
    keeper.stamps(stamps);
    allyKeeper.stamps(stamps);
    drawGuide(guideVisible && preview && duel.canPlayBall(player) && inReach(player, ball) ? preview : null, ball, post.style);
    updateField(worldDt, realDt, player, celebration.active ? celebration.player.pos : ball.pos);
    const celebCam = shotCamera.applyGoalCelebration(rig, celebration);
    const tracking = skillCamera(celebCam, allowCinema, realDt, player);
    _head.set(player.pos.x, 1.9, player.pos.z).project(camera);
    gauge.update(dt, celebration.active ? 0 : input.charge, !celebration.active && input.chargeHeld, (_head.x * 0.5 + 0.5) * innerWidth, (-_head.y * 0.5 + 0.5) * innerHeight);
    const focus = tracking ? shotCamera.focus : rig.shadowFocus;
    renderWorld(worldDt, focus);
    if (allowCinema) cutIn?.render(ultimate.cutIn, ultimate.dir.x < 0, shotCamera.wide);
    goalBanner?.render(celebration.bannerProgress, shared.uTime.value);
    if (tracking) shotCamera.restore(camera);
  }

  // Render the existing skill effects once for either match format.
  function drawSkills(realDt, worldDt) {
    if (snake && (shot.stage === 'idle' || (shot.stage === 'windup' && !shot.cinematic)
        || (shot.stage === 'outro' && !shot.flightTime))) ambience.stopAnacondaCast();
    if (snake) drawShot(shot, post.target.height, stamps);
    else drawShot(shot, realDt, celebration?.impact);
    drawDefense(defense, post.target.height);
    drawWaterShield(waterShield, realDt, post.target.height);
    drawFireTornado(fireTornado, realDt, post.target.height);
    drawCharge?.(worldDt, post.target.height, reduced.matches, realDt);
    hud.defense(defense, !pairs || skills.canDefend);
    hud.waterShield(waterShield, skills?.choice.choosing ? skills.choice : fireTornado, !pairs || (lab.started && skills.canCast));
    water.update((shot.stage === 'idle' ? worldDt : realDt) * water.rate, { people, ball });
    meter(ultimate, !pairs || skills.canShoot, !pairs || skills.captain);
    if (!pairs) defense.stamps(stamps);
    waterShield.stamps(stamps);
    fireTornado.stamps(stamps);
    if (shot.charge > 0) {
      const x = (shot.player.pos.x + ball.pos.x) * 0.5;
      const z = (shot.player.pos.z + ball.pos.z) * 0.5;
      stamps.push({ x, z, radius: 1.72, strength: THREE.MathUtils.smoothstep(shot.charge, 0, 0.2), outward: 1 });
    }
    if ((!snake && shot.stage === 'flight') || (shot.stage === 'outro' && shot.flightTime > 0 && shot.age < 0.5)) {
      const radius = shot.stage === 'flight' ? 0.87 : 0.87 + shot.age * 2.75;
      stamps.push({ x: shot.position.x, z: shot.position.z, radius, strength: 1, outward: 1 });
    }
  }

  function skillCamera(celebCam, allowCinema, realDt, carrier) {
    const shieldCam = !celebCam && shotCamera.applyWaterShield(rig, waterShield);
    const fireCam = !celebCam && !shieldCam && shotCamera.applyFireTornado(rig, fireTornado);
    if (fireCam) {
      foreground.update(camera, people, fireTornado.actor.character,
        fireTornado.stage === 'windup' ? fireTornado.actor.pos : null, fireKeeper,
        visit => shotCamera.fireLenses(camera, fireTornado, visit));
    } else foreground.reset();
    const tracking = celebCam || shieldCam || fireCam || shotCamera.applyStomp(rig, defense) || shotCamera.apply(rig, shot);
    cinema(celebCam || shieldCam || fireCam || (tracking && (shot.stage !== 'outro' || shot.age < 0.63)));
    // The defensive camera leaves the joystick, kick and shot meter live.
    const chargeCam = shotCamera.applyFireCharge(rig, opponent, carrier, ball, realDt,
      allowCinema && !tracking && !celebration.active && duel.playState === 'live');
    const charge = opponent.charge;
    const warning = !!charge && !charge.brake && !charge.travel && !tracking && !celebration.active;
    if (chargeLabel.hidden === warning) {
      chargeLabel.hidden = !warning;
      hudRoot.classList.toggle('duel-cast', warning);
    }
    if (warning) chargeLabel.style.setProperty('--charge', Math.min(1, charge.t / CHARGE_LOAD));
    return tracking || chargeCam;
  }

  function updateField(worldDt, realDt, actor, crowdFocus) {
    crowd.update(worldDt, crowdFocus, reduced.matches);
    birdCtx.focus = rig.shadowFocus;
    if (worldDt > 0) birds.update(worldDt, birdCtx);
    const bs = ball.speed;
    if (ball.onGround && bs > 0.4) {
      stamps.push({ x: ball.pos.x, z: ball.pos.z, radius: 0.28, strength: Math.min(0.75, bs * 0.15), dx: ball.vel.x / bs, dz: ball.vel.z / bs, outward: 0.5 });
    }
    birds.stamps(stamps);
    if (worldDt > 0) trail.update(worldDt, stamps, realDt);
    const anime = post.style === 'anime';
    shared.uActor.value.set(actor.pos.x, actor.pos.z, 0.42, anime ? 0.12 : 0.3);
    if (anime) lightMatch(shot, waterShield, opponent);

    rig.update(worldDt);
  }

  function renderWorld(worldDt, focus) {
    env.update(worldDt, focus, camera);
    world.grass?.update(camera);
    worldCtx.frame++;
    worldCtx.preset = env.preset;
    worldCtx.focus = focus;
    world.update?.(worldDt, worldCtx);
    particles.update(focus, pixelRatio / post.scale);
    if (snake && shared.uQuake.value.w > 0) renderQuake(post, worldDt, focus, shared.uQuake.value, quakeActors);
    else post.render(worldDt, focus);
  }
  renderer.setAnimationLoop(frame);

  // ---- teardown (map switch) -------------------------------------------------------
  function destroy() {
    renderer.setAnimationLoop(null);
    celebration?.reset();
    $('power').classList.remove('on', 'max');
    chargeLabel.hidden = true;
    hudRoot.classList.remove('duel-cast');
    ambience.stopCast();
    ambience.stopAnacondaCast();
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
