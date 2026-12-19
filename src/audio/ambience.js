const kickUrl = new URL('../assets/sound-kick.mp3', import.meta.url).href;
const castUrl = new URL('../assets/cast-skill.wav', import.meta.url).href;
const CAST_TRANSIENT = 1.87; // first sharp crack in the supplied recording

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
    this._loadKick(ctx);
    this.castReady = this._loadCast(ctx);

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

  // Decode once when sound is enabled. Never wait for I/O at ball contact.
  async _loadKick(ctx) {
    try {
      const response = await fetch(kickUrl);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const buffer = await ctx.decodeAudioData(await response.arrayBuffer());
      // Some decoders leave MP3 padding. Keep 1 ms before the first transient.
      const intro = buffer.getChannelData(0).subarray(0, buffer.sampleRate * 0.05);
      const onset = intro.findIndex(sample => Math.abs(sample) > 0.005);
      this.kick = { buffer, offset: Math.max(0, onset / buffer.sampleRate - 0.001) };
    } catch (error) {
      console.warn('Sharky Shot audio unavailable, using synthesized surf', error);
    }
  }

  async _loadCast(ctx) {
    try {
      const response = await fetch(castUrl);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await ctx.decodeAudioData(await response.arrayBuffer());
    } catch (error) {
      console.warn('Pusaran audio unavailable, using synthesized sweep', error);
      return null;
    }
  }

  async castSkill(timeToImpact) {
    if (!this.on || !this.ctx) return;
    this.stopCast();
    const ctx = this.ctx;
    const start = ctx.currentTime;
    const voice = { source: null, gain: null };
    this.castVoice = voice;
    const buffer = await this.castReady;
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
    gain.gain.linearRampToValueAtTime(1, now + Math.min(0.19, timeToImpact - elapsed));
    source.connect(gain).connect(this.master);
    source.onended = () => {
      if (this.castVoice === voice) this.castVoice = null;
    };
    source.start(now, Math.max(0, CAST_TRANSIENT - timeToImpact + elapsed));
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
    if (!splash && this.kick) {
      const source = ctx.createBufferSource();
      source.buffer = this.kick.buffer;
      source.connect(this.master);
      source.start(t, this.kick.offset);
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
      this.master.gain.linearRampToValueAtTime(0.6, now + 1.2);
      clearTimeout(this.timer);
      this._loop();
    } else {
      this.stopCast();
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

  toggle() {
    this.setEnabled(!this.on);
    return this.on;
  }
}
