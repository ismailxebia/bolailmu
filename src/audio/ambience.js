const kickUrl = new URL('../assets/kick-ball.wav', import.meta.url).href;
const fireUrl = new URL('../assets/cast-fire.wav', import.meta.url).href;
const sharkUrl = new URL('../assets/sound-kick.mp3', import.meta.url).href;
const castUrl = new URL('../assets/cast-skill.wav', import.meta.url).href;
const applauseUrl = new URL('../assets/applause.mp3', import.meta.url).href;
const earthUrl = new URL('../assets/earth-spell.mp3', import.meta.url).href;
const growlUrl = new URL('../assets/monster-growth.mp3', import.meta.url).href;
const shoutUrl = new URL('../assets/screaming.mp3', import.meta.url).href;
const CAST_TRANSIENT = 1.87; // first sharp crack in the supplied recording

// Decode once on audio unlock. Contact events never wait on a fetch.
async function loadSample(ctx, url) {
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await ctx.decodeAudioData(await response.arrayBuffer());
  } catch (error) {
    console.warn('Audio unavailable, using synthesized effect', url, error);
    return null;
  }
}

// Procedural park ambience and shot effects share one volume control.
// Starts muted; browsers only allow audio after a user gesture.
export class Ambience {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.on = false;
    this.timer = null;
    this.night = false;
    this.noise = null;
    this.kick = null;
    this.shark = null;
    this.fireCast = null;
    this.fireVoice = null;
    this.applause = null;
    this.applauseVoice = null;
    this.anacondaVoices = new Set();
    this.castReady = null;
    this.castVoice = null;
    this.map = 'park';
    this.streamGain = null;
  }

  // the kampung adds a babbling kali, frogs and a tokek gecko at night
  setMap(id) {
    this.map = id;
    if (this.streamGain && this.ctx) {
      this.streamGain.gain.setTargetAtTime(id === 'kampung' ? 0.075 : 0, this.ctx.currentTime, 0.6);
    }
  }

  setNight(on) {
    this.night = on;
    if (this.windGain && this.ctx) {
      const now = this.ctx.currentTime;
      this.windGain.gain.setTargetAtTime(on ? 0.16 : 0.32, now, 0.8);
    }
  }

  _build() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    let ctx;
    try {
      ctx = new AC();
    } catch {
      return false;
    }
    this.ctx = ctx;
    const master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);
    this.master = master;
    loadSample(ctx, kickUrl).then(buffer => { this.kick = buffer; });
    loadSample(ctx, fireUrl).then(buffer => { this.fireCast = buffer; });
    loadSample(ctx, applauseUrl).then(buffer => { this.applause = buffer; });
    this.castReady = loadSample(ctx, castUrl);
    loadSample(ctx, sharkUrl).then(buffer => {
      if (!buffer) return;
      // Some decoders leave MP3 padding. Keep 1 ms before the first transient.
      const intro = buffer.getChannelData(0).subarray(0, buffer.sampleRate * 0.05);
      const onset = intro.findIndex(sample => Math.abs(sample) > 0.005);
      this.shark = { buffer, offset: Math.max(0, onset / buffer.sampleRate - 0.001) };
    });

    // pink-ish noise loop
    const len = ctx.sampleRate * 4;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + w * 0.099046;
      b1 = 0.963 * b1 + w * 0.2965164;
      b2 = 0.57 * b2 + w * 1.0526913;
      d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.11;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 480;
    const wind = ctx.createGain();
    wind.gain.value = this.night ? 0.16 : 0.32;
    this.windGain = wind;
    this.noise = buf;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 0.16;
    lfo.connect(lfoGain).connect(wind.gain);
    src.connect(lp).connect(wind).connect(master);

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 3400;
    bp.Q.value = 0.7;
    const leaves = ctx.createGain();
    leaves.gain.value = 0.05;
    const lfo2 = ctx.createOscillator();
    lfo2.frequency.value = 0.13;
    const lfo2Gain = ctx.createGain();
    lfo2Gain.gain.value = 0.04;
    lfo2.connect(lfo2Gain).connect(leaves.gain);
    src.connect(bp).connect(leaves).connect(master);

    // the river: band-limited noise whose colour wobbles (babbling water)
    const sbp = ctx.createBiquadFilter();
    sbp.type = 'bandpass';
    sbp.frequency.value = 1300;
    sbp.Q.value = 0.9;
    const slfo = ctx.createOscillator();
    slfo.frequency.value = 2.3;
    const slfoGain = ctx.createGain();
    slfoGain.gain.value = 380;
    slfo.connect(slfoGain).connect(sbp.frequency);
    const stream = ctx.createGain();
    stream.gain.value = this.map === 'kampung' ? 0.075 : 0;
    this.streamGain = stream;
    src.connect(sbp).connect(stream).connect(master);

    src.start();
    lfo.start();
    lfo2.start();
    slfo.start();
    return true;
  }

  // a frog (kodok): a few low, buzzy croaks
  _frogs() {
    const ctx = this.ctx;
    const out = ctx.createStereoPanner ? ctx.createStereoPanner() : ctx.createGain();
    if (out.pan) out.pan.value = Math.random() * 1.6 - 0.8;
    out.connect(this.master);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 900;
    lp.connect(out);
    const f = 170 + Math.random() * 140;
    const vol = 0.05 + Math.random() * 0.05;
    let t = ctx.currentTime + 0.05;
    const n = 2 + Math.floor(Math.random() * 5);
    for (let i = 0; i < n; i++) {
      const o = ctx.createOscillator();
      const am = ctx.createOscillator();
      const amGain = ctx.createGain();
      const g = ctx.createGain();
      const dur = 0.12 + Math.random() * 0.1;
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(f * 1.12, t);
      o.frequency.exponentialRampToValueAtTime(f, t + dur);
      am.frequency.value = 38 + Math.random() * 14;
      amGain.gain.value = vol * 0.6;
      am.connect(amGain).connect(g.gain);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g).connect(lp);
      o.start(t);
      am.start(t);
      o.stop(t + dur + 0.05);
      am.stop(t + dur + 0.05);
      t += dur + 0.12 + Math.random() * 0.25;
    }
  }

  // a tokek gecko: "to-kek" a few times, slowing down
  _tokek() {
    const ctx = this.ctx;
    const out = ctx.createStereoPanner ? ctx.createStereoPanner() : ctx.createGain();
    if (out.pan) out.pan.value = Math.random() * 1.4 - 0.7;
    out.connect(this.master);
    let t = ctx.currentTime + 0.1;
    const n = 3 + Math.floor(Math.random() * 4);
    const syl = (f0, f1, dur, vol) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'square';
      o.frequency.setValueAtTime(f0, t);
      o.frequency.exponentialRampToValueAtTime(f1, t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = f0 * 1.5;
      bp.Q.value = 2;
      o.connect(bp).connect(g).connect(out);
      o.start(t);
      o.stop(t + dur + 0.05);
    };
    for (let i = 0; i < n; i++) {
      syl(420, 330, 0.11, 0.035);
      t += 0.2;
      syl(820, 560, 0.16, 0.045);
      t += 0.9 + i * 0.15;
    }
  }

  _chirp() {
    const ctx = this.ctx;
    const out = ctx.createStereoPanner ? ctx.createStereoPanner() : ctx.createGain();
    if (out.pan) out.pan.value = Math.random() * 1.6 - 0.8;
    out.connect(this.master);
    const t0 = ctx.currentTime + 0.05;
    const notes = 2 + Math.floor(Math.random() * 5);
    const base = 2500 + Math.random() * 1900;
    let t = t0;
    for (let i = 0; i < notes; i++) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      const dur = 0.05 + Math.random() * 0.09;
      const f0 = base * (0.85 + Math.random() * 0.3);
      o.type = 'sine';
      o.frequency.setValueAtTime(f0, t);
      o.frequency.exponentialRampToValueAtTime(f0 * (1.15 + Math.random() * 0.5), t + dur * 0.6);
      o.frequency.exponentialRampToValueAtTime(f0 * 0.9, t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.04 + Math.random() * 0.04, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g).connect(out);
      o.start(t);
      o.stop(t + dur + 0.05);
      t += dur + 0.03 + Math.random() * 0.08;
    }
  }

  // a cricket: trains of 3-4 short pulses of a ~4.6 kHz tone, a few times
  _crickets() {
    const ctx = this.ctx;
    const voices = 1 + Math.floor(Math.random() * 2);
    for (let v = 0; v < voices; v++) {
      const out = ctx.createStereoPanner ? ctx.createStereoPanner() : ctx.createGain();
      if (out.pan) out.pan.value = Math.random() * 1.8 - 0.9;
      out.connect(this.master);
      const f = 4300 + Math.random() * 700;
      const vol = 0.012 + Math.random() * 0.016;
      let t = ctx.currentTime + 0.05 + v * 0.17;
      const trains = 3 + Math.floor(Math.random() * 4);
      for (let k = 0; k < trains; k++) {
        for (let i = 0; i < 4; i++) {
          const o = ctx.createOscillator();
          const g = ctx.createGain();
          o.type = 'sine';
          o.frequency.value = f;
          g.gain.setValueAtTime(0.0001, t);
          g.gain.exponentialRampToValueAtTime(vol, t + 0.006);
          g.gain.exponentialRampToValueAtTime(0.0001, t + 0.024);
          o.connect(g).connect(out);
          o.start(t);
          o.stop(t + 0.03);
          t += 0.034;
        }
        t += 0.32 + Math.random() * 0.12;
      }
    }
  }

  // birds taking off: a quick flurry of soft wing claps (filtered noise bursts)
  flutter(count = 1) {
    if (!this.on || !this.ctx || !this.noise) return;
    const ctx = this.ctx;
    const out = ctx.createStereoPanner ? ctx.createStereoPanner() : ctx.createGain();
    if (out.pan) out.pan.value = Math.random() * 1.2 - 0.6;
    out.connect(this.master);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 900;
    bp.Q.value = 0.8;
    bp.connect(out);
    let t = ctx.currentTime + 0.02;
    const claps = 6 + Math.floor(Math.random() * 4) + count * 2;
    for (let i = 0; i < claps; i++) {
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      const g = ctx.createGain();
      const vol = 0.5 * (1 - i / claps) + 0.1;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
      src.connect(g).connect(bp);
      src.start(t, Math.random() * 3);
      src.stop(t + 0.06);
      t += 0.055 + Math.random() * 0.03 + i * 0.006;
    }
  }

  // A brisk rising sweep timed to the diagonal tear.
  cutIn() {
    if (!this.on || !this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const air = ctx.createBufferSource();
    air.buffer = this.noise;
    const sweep = ctx.createBiquadFilter();
    sweep.type = 'bandpass';
    sweep.Q.value = 1.7;
    sweep.frequency.setValueAtTime(380, t);
    sweep.frequency.exponentialRampToValueAtTime(6900, t + 0.11);
    sweep.frequency.exponentialRampToValueAtTime(1200, t + 0.38);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(1.35, t + 0.07);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.48);
    air.connect(sweep).connect(gain).connect(this.master);
    air.start(t);
    air.stop(t + 0.49);
  }

  kickBall(speed) {
    if (!this.on || !this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const force = Math.max(0, Math.min(1, (speed - 9) / 14));
    const level = .54 + .46 * force;
    const gain = ctx.createGain();
    gain.connect(this.master);
    if (this.kick) {
      const source = ctx.createBufferSource();
      source.buffer = this.kick;
      source.playbackRate.value = 1.045 - .085 * force;
      gain.gain.value = level;
      source.connect(gain);
      source.start(t);
      return;
    }
    // A kick during the initial decode still lands on its contact frame.
    const thud = ctx.createOscillator();
    thud.frequency.setValueAtTime(195, t);
    thud.frequency.exponentialRampToValueAtTime(87, t + .065);
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(.38 * level, t + .002);
    gain.gain.exponentialRampToValueAtTime(.001, t + .10);
    thud.connect(gain);
    thud.start(t);
    thud.stop(t + .11);
  }

  stopCheer(fade = 0.5) {
    const voice = this.applauseVoice;
    this.applauseVoice = null;
    if (!voice?.source || !this.ctx) return;
    const now = this.ctx.currentTime;
    voice.gain.gain.cancelScheduledValues(now);
    voice.gain.gain.setValueAtTime(voice.gain.gain.value, now);
    voice.gain.gain.linearRampToValueAtTime(0, now + fade);
    voice.source.stop(now + fade + 0.05);
  }

  async castSkill(timeToImpact, quake = false) {
    if (!this.on || !this.ctx) return;
    this.stopCast();
    const ctx = this.ctx;
    const start = ctx.currentTime;
    const voice = { source: null, gain: null };
    this.castVoice = voice;
    const buffer = await (quake ? this.anacondaSamples?.earth : this.castReady);
    if (this.castVoice !== voice) return;
    const now = ctx.currentTime;
    const elapsed = now - start;
    if (!buffer || elapsed >= timeToImpact) {
      this.castVoice = null;
      if (elapsed < timeToImpact) this.cutIn();
      return;
    }

    // Keep the original pitch. Skip the quiet lead-in and account for a
    // first-use decode so the crack meets the boot even on a cold cache.
    const source = voice.source = ctx.createBufferSource();
    const gain = voice.gain = ctx.createGain();
    source.buffer = buffer;
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(quake ? .36 : 1, now + Math.min(0.19, timeToImpact - elapsed));
    if (quake) {
      gain.gain.linearRampToValueAtTime(.31, start + timeToImpact + .8);
      gain.gain.linearRampToValueAtTime(0, start + timeToImpact + 2.2);
    }
    source.connect(gain).connect(this.master);
    source.onended = () => {
      if (this.castVoice === voice) this.castVoice = null;
    };
    const peak = quake ? 2.56 : CAST_TRANSIENT;
    source.start(now, Math.max(0, peak - timeToImpact + elapsed));
    if (quake) source.stop(start + timeToImpact + 2.25);
  }

  stopCast() {
    const voice = this.castVoice;
    this.castVoice = null;
    if (!voice?.source) return;
    const now = this.ctx.currentTime;
    voice.gain.gain.cancelScheduledValues(now);
    voice.gain.gain.setTargetAtTime(0, now, 0.012);
    voice.source.stop(now + 0.06);
  }

  surge(splash = false) {
    if (!this.on || !this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    if (!splash && this.shark) {
      const source = ctx.createBufferSource();
      source.buffer = this.shark.buffer;
      source.connect(this.master);
      source.start(t, this.shark.offset);
      return;
    }

    // The splash stays procedural. Also cover launches while the clip loads.
    const wave = ctx.createBufferSource();
    wave.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    const duration = splash ? 0.93 : 1.55;
    filter.frequency.setValueAtTime(splash ? 4600 : 290, t);
    if (!splash) filter.frequency.exponentialRampToValueAtTime(3500, t + 0.27);
    filter.frequency.exponentialRampToValueAtTime(740, t + duration * 0.75);
    const swell = ctx.createGain();
    swell.gain.setValueAtTime(0, t);
    swell.gain.linearRampToValueAtTime(splash ? 1.1 : 1.6, t + (splash ? 0.022 : 0.08));
    swell.gain.exponentialRampToValueAtTime(0.001, t + duration);
    wave.connect(filter).connect(swell).connect(this.master);
    wave.start(t);
    wave.stop(t + duration + 0.01);
    if (splash) return;
    const hit = ctx.createOscillator();
    hit.frequency.setValueAtTime(155, t);
    hit.frequency.exponentialRampToValueAtTime(48, t + 0.14);
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0.28, t);
    amp.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
    hit.connect(amp).connect(this.master);
    hit.start(t);
    hit.stop(t + 0.25);
  }

  _loop() {
    if (!this.on) return;
    if (this.night) {
      const r = Math.random();
      if (this.map === 'kampung' && r < 0.42) this._frogs();
      else if (this.map === 'kampung' && r < 0.47) this._tokek();
      else this._crickets();
      this.timer = setTimeout(() => this._loop(), 900 + Math.random() * 1600);
    } else {
      this._chirp();
      this.timer = setTimeout(() => this._loop(), 1400 + Math.random() * 4800);
    }
  }

  setEnabled(on) {
    if (on && !this.ctx && !this._build()) return;
    this.on = on;
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setValueAtTime(this.master.gain.value, now);
    if (on) {
      this.ctx.resume()?.catch?.(() => {});
      this.setAnaconda(this.useAnaconda);
      this.master.gain.linearRampToValueAtTime(0.6, now + 1.2);
      clearTimeout(this.timer);
      this._loop();
    } else {
      this.stopCast();
      this.stopFireCast();
      this.stopAnacondaCast();
      this.stopCheer(0.15);
      this.master.gain.linearRampToValueAtTime(0, now + 0.5);
      clearTimeout(this.timer);
    }
  }

  glove(kind = 'parry') {
    if (!this.on || !this.ctx || !this.noise) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const heavy = kind.startsWith('ultimate_');
    const isCatch = kind === 'catch';
    const osc = ctx.createOscillator();
    osc.frequency.setValueAtTime(isCatch ? 120 : heavy ? 135 : 175, t);
    osc.frequency.exponentialRampToValueAtTime(isCatch ? 54 : heavy ? 38 : 68, t + (heavy ? 0.22 : 0.09));
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(heavy ? 0.42 : isCatch ? 0.22 : 0.28, t);
    amp.gain.exponentialRampToValueAtTime(0.001, t + (heavy ? 0.24 : 0.1));
    osc.connect(amp).connect(this.master);
    osc.start(t);
    osc.stop(t + (heavy ? 0.26 : 0.11));

    const slap = ctx.createBufferSource();
    slap.buffer = this.noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(isCatch ? 900 : heavy ? 1800 : 1400, t);
    bp.Q.value = heavy ? 0.8 : 1.2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(isCatch ? 0.28 : heavy ? 0.72 : 0.45, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + (heavy ? 0.28 : 0.08));
    slap.connect(bp).connect(g).connect(this.master);
    slap.start(t, Math.random() * 2);
    slap.stop(t + (heavy ? 0.3 : 0.09));
  }

  waterShieldCast(eruptDelay = 0.68) {
    if (!this.on || !this.ctx || !this.noise) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    // Rising crystalline water swell during crossed-arms gather, culminating in a hydro-wall boom.
    const gather = ctx.createBufferSource();
    gather.buffer = this.noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(340, t);
    bp.frequency.exponentialRampToValueAtTime(1650, t + eruptDelay);
    bp.Q.value = 1.6;
    const gg = ctx.createGain();
    gg.gain.setValueAtTime(0.001, t);
    gg.gain.linearRampToValueAtTime(0.28, t + eruptDelay * 0.88);
    gg.gain.exponentialRampToValueAtTime(0.001, t + eruptDelay + 0.14);
    gather.connect(bp).connect(gg).connect(this.master);
    gather.start(t, Math.random() * 2);
    gather.stop(t + eruptDelay + 0.18);

    // Subtle glassy harmonic chime as water gathers into a barrier.
    const tone = ctx.createOscillator();
    tone.type = 'sine';
    tone.frequency.setValueAtTime(240, t);
    tone.frequency.exponentialRampToValueAtTime(520, t + eruptDelay);
    const tg = ctx.createGain();
    tg.gain.setValueAtTime(0.001, t);
    tg.gain.linearRampToValueAtTime(0.075, t + eruptDelay * 0.85);
    tg.gain.exponentialRampToValueAtTime(0.001, t + eruptDelay + 0.25);
    tone.connect(tg).connect(this.master);
    tone.start(t);
    tone.stop(t + eruptDelay + 0.28);
  }

  waterShieldHit() {
    if (!this.on || !this.ctx || !this.noise) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    // Deep elastic hydro-wall thump + bright liquid splash spray.
    const thump = ctx.createOscillator();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(195, t);
    thump.frequency.exponentialRampToValueAtTime(56, t + 0.22);
    const tg = ctx.createGain();
    tg.gain.setValueAtTime(0.36, t);
    tg.gain.exponentialRampToValueAtTime(0.001, t + 0.26);
    thump.connect(tg).connect(this.master);
    thump.start(t);
    thump.stop(t + 0.28);

    const splash = ctx.createBufferSource();
    splash.buffer = this.noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1950, t);
    bp.frequency.exponentialRampToValueAtTime(580, t + 0.42);
    bp.Q.value = 0.75;
    const sg = ctx.createGain();
    sg.gain.setValueAtTime(0.001, t);
    sg.gain.linearRampToValueAtTime(0.55, t + 0.015);
    sg.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
    splash.connect(bp).connect(sg).connect(this.master);
    splash.start(t, Math.random() * 2);
    splash.stop(t + 0.48);
  }

  stopFireCast() {
    const voice = this.fireVoice;
    if (!voice) return;
    this.fireVoice = null;
    const t = this.ctx.currentTime;
    voice.gain.gain.setTargetAtTime(0, t, .009);
    for (const source of voice.sources) source.stop(t + .045);
  }

  fireCharge() {
    if (!this.on || !this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const source = ctx.createBufferSource();
    source.buffer = this.fireCast || this.noise;
    source.playbackRate.value = 1.65;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(this.fireCast ? 0.62 : 0.10, t + 0.23);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.54);
    source.connect(gain).connect(this.master);
    source.start(t);
    source.stop(t + 0.55);
  }

  fireTornadoWindup() {
    if (!this.on || !this.ctx) return;
    this.stopFireCast();
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const gain = ctx.createGain();
    gain.connect(this.master);
    const voice = this.fireVoice = { gain, sources: [] };
    const ended = () => {
      if (this.fireVoice === voice) this.fireVoice = null;
    };
    if (this.fireCast) {
      const source = ctx.createBufferSource();
      source.buffer = this.fireCast;
      gain.gain.value = .93;
      source.connect(gain);
      voice.sources.push(source);
      source.onended = ended;
      // The recording swells half a second in. Bring that onto the coil and
      // the leap, after the quiet of the breath.
      source.start(t + 0.42);
      return;
    }

    // Keep the procedural vortex only as a fallback while decoding.
    const roar = ctx.createBufferSource();
    roar.buffer = this.noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(180, t);
    bp.frequency.exponentialRampToValueAtTime(1180, t + 1.85);
    bp.Q.value = 1.4;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.40, t + 0.85);
    g.gain.exponentialRampToValueAtTime(0.001, t + 2.02);
    roar.connect(bp).connect(g).connect(gain);
    voice.sources.push(roar);
    roar.onended = ended;
    roar.start(t, Math.random() * 2);
    roar.stop(t + 2.08);

    // Deep sub-furnace turbine rumble.
    const sub = ctx.createOscillator();
    sub.type = 'sawtooth';
    sub.frequency.setValueAtTime(64, t);
    sub.frequency.exponentialRampToValueAtTime(142, t + 1.88);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 260;
    const sg = ctx.createGain();
    sg.gain.setValueAtTime(0.001, t);
    sg.gain.linearRampToValueAtTime(0.15, t + 0.72);
    sg.gain.exponentialRampToValueAtTime(0.001, t + 1.96);
    sub.connect(lp).connect(sg).connect(gain);
    voice.sources.push(sub);
    sub.start(t);
    sub.stop(t + 2.00);
  }

  // Only Ujang needs these clips. Reuse decoded buffers across map changes.
  setAnaconda(enabled) {
    this.useAnaconda = enabled;
    if (!enabled || !this.on || !this.ctx || this.anacondaSamples) return;
    this.anacondaSamples = {
      earth: loadSample(this.ctx, earthUrl),
      growl: loadSample(this.ctx, growlUrl),
      shout: loadSample(this.ctx, shoutUrl),
    };
  }

  async anacondaCue(name) {
    if (!this.on || !this.anacondaSamples) return;
    const ctx = this.ctx;
    const start = ctx.currentTime;
    const voice = { name };
    this.anacondaVoices.add(voice);
    const buffer = await this.anacondaSamples[name];
    if (!this.anacondaVoices.has(voice)) return;
    const now = ctx.currentTime;
    const elapsed = now - start;
    const earth = name === 'earth';
    const shout = name === 'shout';
    // Skip the quiet intro. The first large rupture at 2.56 s meets
    // the emerging head 1.40 s after the hands start to close.
    const offset = earth ? 1.16 : shout ? .067 : 0;
    const duration = earth ? 3.78 : shout ? 1.77 : 2.23;
    if (!buffer || elapsed >= duration || offset + elapsed >= buffer.duration) {
      this.anacondaVoices.delete(voice);
      return;
    }
    const source = voice.source = ctx.createBufferSource();
    const gain = voice.gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = earth ? 42 : shout ? 98 : 62;
    source.buffer = buffer;
    source.connect(filter).connect(gain).connect(this.master);
    // The strongest second of the earth recording is ~16 dB louder
    // than its lead-in. Ride it down, then crossfade into the throat.
    // Leave the first few milliseconds to the boot, then bring the
    // shout forward. Ease it out before the keeper's glove impact.
    const levels = shout
      ? [[.018,.85],[.13,1.65],[.74,1.52],[1.16,1.16],[duration,0]]
      : earth
      ? [[.10,.76],[.93,.76],[1.38,.30],[2.55,.32],[3.05,.51],[duration,0]]
      : [[.22,.70],[.60,1.04],[1.66,1.04],[1.94,.55],[duration,0]];
    gain.gain.setValueAtTime(0, now);
    for (const [time, level] of levels) {
      if (time > elapsed) gain.gain.linearRampToValueAtTime(level, start + time);
    }
    source.onended = () => this.anacondaVoices.delete(voice);
    source.start(now, offset + elapsed);
    source.stop(start + duration);
  }

  stopAnacondaCast() {
    if (!this.anacondaVoices.size) return;
    const now = this.ctx.currentTime;
    for (const { source, gain } of this.anacondaVoices) {
      if (!source) continue;
      const level = gain.gain.value;
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(level, now);
      gain.gain.linearRampToValueAtTime(0, now + .035);
      source.stop(now + .04);
    }
    this.anacondaVoices.clear();
  }

  anacondaFracture() {
    for (const v of this.anacondaVoices) if (v.name === 'earth' && v.source) return;
    this.anaconda(true);
  }

  anacondaCompress(duration) {
    if (!this.on || !this.ctx || !this.noise) return;
    const ctx = this.ctx, now = ctx.currentTime;
    const source = ctx.createBufferSource();
    source.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 4;
    filter.frequency.setValueAtTime(290, now);
    filter.frequency.exponentialRampToValueAtTime(4700, now + duration);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(.55, now + duration * .85);
    gain.gain.linearRampToValueAtTime(0, now + duration);
    const voice = { name: 'draw', source, gain };
    this.anacondaVoices.add(voice);
    source.onended = () => this.anacondaVoices.delete(voice);
    source.connect(filter).connect(gain).connect(this.master);
    source.start(now);
    source.stop(now + duration);
  }

  // Breath swells with the jaw, leaving space for the kick transient.
  anacondaHiss() {
    if (!this.on || !this.ctx || !this.noise) return;
    const ctx=this.ctx, t=ctx.currentTime;
    const breath=ctx.createBufferSource();
    breath.buffer=this.noise;
    const filter=ctx.createBiquadFilter(), gain=ctx.createGain();
    filter.type='bandpass';
    filter.Q.value=.94;
    filter.frequency.setValueAtTime(1350,t);
    filter.frequency.exponentialRampToValueAtTime(5300,t+.38);
    filter.frequency.exponentialRampToValueAtTime(2600,t+.97);
    const voice = { name:'hiss', source:breath, gain };
    this.anacondaVoices.add(voice);
    breath.onended = () => this.anacondaVoices.delete(voice);
    const level = this.anacondaVoices.size > 1 ? .4 : 1;
    gain.gain.setValueAtTime(.001,t);
    gain.gain.linearRampToValueAtTime(.32*level,t+.33);
    gain.gain.linearRampToValueAtTime(.17*level,t+.65);
    gain.gain.exponentialRampToValueAtTime(.001,t+1.02);
    breath.connect(filter).connect(gain).connect(this.master);
    breath.start(t);
    breath.stop(t+1.04);
  }

  anaconda(impact = false) {
    if (!this.on || !this.ctx || !this.noise) return;
    if (!impact) this.kickBall(17);
    const ctx = this.ctx, t = ctx.currentTime;
    const hiss = ctx.createBufferSource();
    hiss.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = impact ? 1.4 : 3.5;
    filter.frequency.setValueAtTime(impact ? 4800 : 850, t);
    filter.frequency.exponentialRampToValueAtTime(impact ? 320 : 6800, t + 0.28);
    filter.frequency.exponentialRampToValueAtTime(450, t + 0.88);
    const envelope = ctx.createGain();
    envelope.gain.setValueAtTime(0.001, t);
    envelope.gain.exponentialRampToValueAtTime(1.2, t + 0.034);
    envelope.gain.exponentialRampToValueAtTime(0.001, t + 1.14);
    hiss.connect(filter).connect(envelope).connect(this.master);
    hiss.start(t);
    hiss.stop(t + 1.15);
    const bass = ctx.createOscillator();
    bass.frequency.setValueAtTime(impact ? 104 : 210, t);
    bass.frequency.exponentialRampToValueAtTime(39, t + 0.24);
    const volume = ctx.createGain();
    volume.gain.setValueAtTime(0.33, t);
    volume.gain.exponentialRampToValueAtTime(0.001, t + 0.32);
    bass.connect(volume).connect(this.master);
    bass.start(t);
    bass.stop(t + 0.33);
  }

  fireTornadoStrike() {
    this.stopFireCast();
    if (!this.on || !this.ctx || !this.noise) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    // Keep the boot transient audible under the flame jet at release.
    if (this.kick) this.kickBall(15);
    const boom = ctx.createOscillator();
    boom.frequency.setValueAtTime(185, t);
    boom.frequency.exponentialRampToValueAtTime(36, t + 0.28);
    const bg = ctx.createGain();
    bg.gain.setValueAtTime(this.kick ? .32 : .48, t);
    bg.gain.exponentialRampToValueAtTime(0.001, t + 0.32);
    boom.connect(bg).connect(this.master);
    boom.start(t);
    boom.stop(t + 0.34);

    const jet = ctx.createBufferSource();
    jet.buffer = this.noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1450, t);
    bp.frequency.exponentialRampToValueAtTime(340, t + 0.62);
    bp.Q.value = 0.7;
    const jg = ctx.createGain();
    jg.gain.setValueAtTime(0.001, t);
    jg.gain.linearRampToValueAtTime(0.54, t + 0.02);
    jg.gain.exponentialRampToValueAtTime(0.001, t + 0.68);
    jet.connect(bp).connect(jg).connect(this.master);
    jet.start(t, Math.random() * 2);
    jet.stop(t + 0.72);
  }

  fireTornadoImpact(kind = 'net') {
    if (!this.on || !this.ctx || !this.noise) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const isSteam = kind === 'steam';
    // Bass shockwave thud.
    const osc = ctx.createOscillator();
    osc.frequency.setValueAtTime(isSteam ? 145 : 130, t);
    osc.frequency.exponentialRampToValueAtTime(32, t + 0.34);
    const og = ctx.createGain();
    og.gain.setValueAtTime(isSteam ? 0.42 : 0.50, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.38);
    osc.connect(og).connect(this.master);
    osc.start(t);
    osc.stop(t + 0.40);

    // High-pressure boiling steam hiss (on Water Shield clash) OR roaring fire blast/crackle!
    const blast = ctx.createBufferSource();
    blast.buffer = this.noise;
    const flt = ctx.createBiquadFilter();
    flt.type = isSteam ? 'highpass' : 'bandpass';
    flt.frequency.setValueAtTime(isSteam ? 2100 : 1200, t);
    flt.frequency.exponentialRampToValueAtTime(isSteam ? 880 : 280, t + (isSteam ? 0.85 : 0.55));
    if (!isSteam) flt.Q.value = 0.65;
    const bg = ctx.createGain();
    bg.gain.setValueAtTime(0.001, t);
    bg.gain.linearRampToValueAtTime(isSteam ? 0.52 : 0.58, t + 0.02);
    bg.gain.exponentialRampToValueAtTime(0.001, t + (isSteam ? 0.92 : 0.62));
    blast.connect(flt).connect(bg).connect(this.master);
    blast.start(t, Math.random() * 2);
    blast.stop(t + (isSteam ? 0.96 : 0.65));
  }

  goalNet() {
    if (!this.on || !this.ctx || !this.noise) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const rustle = ctx.createBufferSource();
    rustle.buffer = this.noise;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1100, t);
    lp.frequency.exponentialRampToValueAtTime(340, t + 0.32);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.38, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    rustle.connect(lp).connect(g).connect(this.master);
    rustle.start(t, Math.random() * 2);
    rustle.stop(t + 0.38);
  }

  goalCheer() {
    if (!this.on || !this.ctx) return;
    this.stopCheer(0.12);
    const ctx = this.ctx;
    const t = ctx.currentTime;
    if (this.applause) {
      const source = ctx.createBufferSource();
      const gain = ctx.createGain();
      source.buffer = this.applause;
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.9, t + 0.12);
      // Gentle tail fade so the 8 s clip finishes cleanly past the celebration.
      const end = t + Math.min(this.applause.duration, 7.6);
      gain.gain.setValueAtTime(0.9, Math.max(t + 0.15, end - 1.0));
      gain.gain.linearRampToValueAtTime(0.001, end);
      source.connect(gain).connect(this.master);
      const voice = { source, gain };
      this.applauseVoice = voice;
      source.onended = () => {
        if (this.applauseVoice === voice) this.applauseVoice = null;
      };
      source.start(t);
      source.stop(end + 0.05);
      return;
    }
    if (!this.noise) return;
    // Fallback while the clip decodes or if unavailable.
    const crowd = ctx.createBufferSource();
    crowd.buffer = this.noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(680, t);
    bp.frequency.linearRampToValueAtTime(1180, t + 0.55);
    bp.frequency.exponentialRampToValueAtTime(520, t + 2.6);
    bp.Q.value = 0.65;
    const cg = ctx.createGain();
    cg.gain.setValueAtTime(0.001, t);
    cg.gain.linearRampToValueAtTime(0.42, t + 0.25);
    cg.gain.exponentialRampToValueAtTime(0.001, t + 2.8);
    crowd.connect(bp).connect(cg).connect(this.master);
    crowd.start(t, Math.random() * 1.5);
    crowd.stop(t + 2.85);

    const notes = [523.25, 659.25, 783.99];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      const at = t + idx * 0.065;
      osc.frequency.setValueAtTime(freq, at);
      const og = ctx.createGain();
      og.gain.setValueAtTime(0.001, at);
      og.gain.linearRampToValueAtTime(0.09, at + 0.025);
      og.gain.exponentialRampToValueAtTime(0.001, at + 0.95);
      osc.connect(og).connect(this.master);
      osc.start(at);
      osc.stop(at + 1.0);
    });
  }

  toggle() {
    this.setEnabled(!this.on);
    return this.on;
  }
}
