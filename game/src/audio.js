/* Offline WebAudio: engine, sea wind, lantern chimes and honest warnings.
 *
 * The mix follows the simulation rather than decorating it. The engine
 * note comes from the spooled rpm physics computed — so it lags the
 * throttle, sputters on the last of the fuel and stops when the tanks
 * do — the wind rises with airspeed, and a stalling wing is something
 * you hear as buffet before the nose drops, which is how the real
 * warning works too. Chimes stay for the good news; the bad news gets
 * its own, plainer sounds, because a game where everything chimes is
 * a game where nothing is at stake.
 *
 * Two pieces of housekeeping matter as much as the voices. The context
 * is only built inside an input handler, so autoplay has nothing to
 * refuse — and if a browser still parks it (Safari after a phone call),
 * one-shots are dropped, not queued, because a suspended clock would
 * stack the flight's chimes on one instant. The other is the duck:
 * main.js stops calling update() when the flight isn't being flown, so
 * the audio notices that silence and settles her to a parked idle.
 */

/* The systems first, the tables they read further down: this file
 * is ordered so its opening declarations are the work it does. */

export function createAudio() {
  return new FlightAudio();
}

export class FlightAudio {
  constructor() {
    this.context = null;
    this.master = null;
    this.muted = false;
    this.started = false;
    this.warningAt = {};
    this.deniedAt = 0;
    this.noise = null;
    this.lastUpdateAt = 0;
    this.ducked = false;
  }

  start() {
    this.dead = false;   // a new briefing, a whole aeroplane
    if (this.started) { this.resume(); return; }
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) return;
    this.context = new Audio();
    const compressor = this.context.createDynamicsCompressor();
    compressor.threshold.value = -18;
    compressor.ratio.value = 4;
    compressor.connect(this.context.destination);
    this.master = this.context.createGain();
    /* 0.55, measured: at the old 0.26 cruise sat near -40 dBFS RMS and
     * even a crash on full buffet at VNE only reached -18, silent on
     * laptop speakers. This puts cruise near -33 and that worst stack
     * around -11, where the compressor starts catching it. */
    this.master.gain.value = this.muted ? 0.0001 : MASTER_GAIN;
    this.master.connect(compressor);
    this.createEngine();
    this.createWind();
    this.createBuffet();
    this.createAmbientPad();
    this.started = true;
    this.lastUpdateAt = performance.now();
    this.ducked = true;      // the graph is built parked; flight wakes it
    this.resume();
    /* Any later gesture retries a context the browser parked. The
     * check is one property read, so the listeners can simply stay. */
    const retry = () => { if (this.context?.state !== 'running') this.resume(); };
    window.addEventListener('pointerdown', retry);
    window.addEventListener('keydown', retry);
    /* The duck. Pause, chart, title, crash screen and background tab
     * all look the same here — update() goes quiet — and before this
     * they kept the flight's throttle, droning under the pause card. */
    setInterval(() => {
      if (!this.started || this.ducked || this.context.state !== 'running') return;
      if (performance.now() - this.lastUpdateAt > 600) this.duck();
    }, 200);
  }

  resume() {
    try { this.context?.resume()?.catch?.(() => {}); } catch { /* stays parked; next gesture retries */ }
  }

  duck() {
    this.ducked = true;
    const now = this.context.currentTime;
    this.engine.frequency.setTargetAtTime(IDLE.note, now, 0.4);
    this.engineSub.frequency.setTargetAtTime(IDLE.note * 0.5 * 1.003, now, 0.4);
    this.engineFilter.frequency.setTargetAtTime(IDLE.engineFilter, now, 0.4);
    this.engineGain.gain.setTargetAtTime(
      this.dead || this.starved ? 0.0001 : IDLE.engineGain, now, 0.3);
    this.windGain.gain.setTargetAtTime(IDLE.windGain, now, 0.4);
    this.windFilter.frequency.setTargetAtTime(IDLE.windFilter, now, 0.4);
    this.buffetGain.gain.setTargetAtTime(0, now, 0.15);
    /* The pad returns. It's the harbour, not the aeroplane. */
    this.pad.gain.setTargetAtTime(1, now, 0.8);
  }

  /* Deterministic noise, looped: the same sea every flight, nothing
   * the tests can't reproduce. Built once — the fixed seed meant
   * every call was rebuilding identical samples. */
  noiseBuffer() {
    if (this.noise) return this.noise;
    const c = this.context;
    const buffer = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const data = buffer.getChannelData(0);
    let seed = 22222;
    let last = 0;
    for (let i = 0; i < data.length; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const white = seed / 2147483648 - 1;
      last = last * 0.72 + white * 0.28;      // pink-ish, not hiss
      data[i] = last * 1.6;
    }
    this.noise = buffer;
    return buffer;
  }

  loopedNoise(filterType, frequency, gainValue, q = 0.7) {
    const c = this.context;
    const source = c.createBufferSource();
    source.buffer = this.noiseBuffer();
    source.loop = true;
    const filter = c.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    const gain = c.createGain();
    gain.gain.value = gainValue;
    source.connect(filter); filter.connect(gain); gain.connect(this.master);
    source.start();
    return { filter, gain };
  }

  createEngine() {
    const c = this.context;
    this.engine = c.createOscillator();
    this.engine.type = 'sawtooth';
    /* The exhaust an octave under the prop note; one sawtooth alone
     * reads as a synth, two detuned ones start to read as a motor. */
    this.engineSub = c.createOscillator();
    this.engineSub.type = 'square';
    /* Every value here is the parked idle, stated outright. Left at
     * the WebAudio default of 440 Hz they droned like a tuning fork
     * under the whole briefing, because the title and briefing never
     * call update() to sort them out. */
    this.engine.frequency.value = IDLE.note;
    this.engineSub.frequency.value = IDLE.note * 0.5 * 1.003;
    const filter = c.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = IDLE.engineFilter;
    const gain = c.createGain();
    gain.gain.value = IDLE.engineGain;
    const subGain = c.createGain();
    subGain.gain.value = 0.35;
    this.engine.connect(filter);
    this.engineSub.connect(subGain); subGain.connect(filter);
    filter.connect(gain); gain.connect(this.master);
    this.engine.start(); this.engineSub.start();
    this.engineGain = gain;
    this.engineFilter = filter;
  }

  createWind() {
    const { filter, gain } = this.loopedNoise('lowpass', IDLE.windFilter, IDLE.windGain);
    this.windFilter = filter;
    this.windGain = gain;
  }

  /* Buffet lives lower and narrower than the wind, gated by the stall
   * model: a rumble you feel in the seat before you can name it. */
  createBuffet() {
    const { filter, gain } = this.loopedNoise('bandpass', 95, 0, 1.1);
    this.buffetFilter = filter;
    this.buffetGain = gain;
  }

  createAmbientPad() {
    const c = this.context;
    this.pad = c.createGain();
    this.pad.connect(this.master);
    for (const [frequency, gainValue] of [[110, 0.012], [164.81, 0.009], [220, 0.007]]) {
      const oscillator = c.createOscillator();
      const gain = c.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.value = frequency;
      gain.gain.value = gainValue;
      oscillator.connect(gain); gain.connect(this.pad);
      oscillator.start();
    }
  }

  /* Called only while the flight is being flown — that gap is what
   * the duck listens for. physics stays optional for callers that
   * only have the aeroplane, but in the air every parameter here is
   * a simulated quantity, not decoration. */
  update(plane, dt, physics = null) {
    if (!this.started || !this.context) return;
    this.lastUpdateAt = performance.now();
    this.ducked = false;
    if (this.context.state !== 'running') return;
    const now = this.context.currentTime;
    const rpm = clampTo(physics?.engine?.rpm ?? plane.throttle, 0, 1, 0);
    /* The ground branch of physics maintains rpm and nothing else in the
     * engine, so power, sputter, starved and buffet arrive frozen at the last
     * airborne frame. On the ground, rpm and the tanks are the honest
     * quantities. */
    const grounded = Boolean(physics?.ground);
    const power = grounded ? rpm
      : clampTo(physics?.engine?.power ?? plane.throttle, 0, 1, 0);
    const sputter = grounded ? 0 : clampTo(physics?.engine?.sputter ?? 0, 0, 1, 0);
    const starved = grounded ? finite(plane.fuel, 1) <= 0 : physics?.engine?.starved;
    this.starved = starved;
    const buffet = grounded ? 0
      : clampTo(physics?.buffet ?? (plane.stall ? 0.8 : 0), 0, 1, 0);
    const turbulence = clampTo(physics?.wind?.turbulence ?? 0, 0, 1.4, 0);
    const speed = clampTo(plane.speed, 0, 170, 0);

    /* The sputter reaches the note as well as the volume: power
     * already wobbles the gain and the filter on the last of the
     * fuel, but an engine missing beats drops its pitch too, and
     * that sag is the part you notice without looking at the gauge. */
    const note = (34 + rpm * 58 + speed * 0.14) * (1 - sputter * 0.07);
    this.engine.frequency.setTargetAtTime(note, now, 0.09);
    this.engineSub.frequency.setTargetAtTime(note * 0.5 * 1.003, now, 0.09);
    this.engineFilter.frequency.setTargetAtTime(150 + power * 480, now, 0.15);
    this.engineGain.gain.setTargetAtTime(
      starved || this.dead ? 0.0001 : 0.016 + power * 0.062, now, starved ? 0.25 : 0.12);

    /* Airspeed is loud. With the engine out, this is the whole
     * soundtrack, and it tells you your speed better than the gauge. */
    const rush = Math.max(0, speed - 34) / 110;
    this.windGain.gain.setTargetAtTime(0.006 + rush * rush * 0.16 + turbulence * 0.012, now, 0.2);
    this.windFilter.frequency.setTargetAtTime(380 + speed * 7, now, 0.25);
    this.buffetGain.gain.setTargetAtTime(buffet * buffet * 0.30, now, 0.06);
    this.buffetFilter.frequency.setTargetAtTime(80 + buffet * 55, now, 0.1);
    /* Airborne, the pad steps back: measured, it sat 5 dB above
     * the wind in an engine-out glide. Parked, it returns. */
    this.pad.gain.setTargetAtTime(0.35, now, 1.5);
  }

  /* Dropped, not queued, while the context is parked: currentTime
   * doesn't move there, so every voice of the flight would land on
   * one instant and sound together on resume. */
  tone(frequency = 660, duration = 0.25, wave = 'sine', volume = 0.12, delay = 0) {
    if (!this.started || this.muted || this.context.state !== 'running') return;
    const c = this.context;
    frequency = clampTo(frequency, 20, 8000, 660);
    volume = clampTo(volume, 0.0005, 0.5, 0.1);
    const at = c.currentTime + delay;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = wave;
    o.frequency.setValueAtTime(frequency, at);
    /* 0.97, not a slide. At the old 0.72 every voice fell 5.7
     * semitones, so a ring's first note had sagged 880 to 788 by the
     * time its fifth arrived and the chime argued with itself. */
    o.frequency.exponentialRampToValueAtTime(frequency * 0.97, at + duration);
    /* Eight milliseconds of attack. Starting the envelope at full
     * volume is a discontinuity, and on the square-wave warnings it
     * arrived as a click in front of every horn. */
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(volume, at + 0.008);
    g.gain.exponentialRampToValueAtTime(0.001, at + duration);
    o.connect(g); g.connect(this.master);
    o.onended = () => { o.disconnect(); g.disconnect(); };
    o.start(at); o.stop(at + duration + 0.02);
  }

  /* A thump with a body: filtered noise, not a tone pretending. */
  thud(strength = 0.5, frequency = 130) {
    if (!this.started || this.muted || this.context.state !== 'running') return;
    const c = this.context;
    strength = clampTo(strength, 0, 1, 0.5);
    const source = c.createBufferSource();
    source.buffer = this.noiseBuffer();
    const filter = c.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = clampTo(frequency, 40, 4000, 130);
    const g = c.createGain();
    /* No attack ramp here, deliberately: the transient is the thump. */
    g.gain.setValueAtTime(0.10 + strength * 0.9, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + 0.32);
    source.connect(filter); filter.connect(g); g.connect(this.master);
    source.onended = () => { source.disconnect(); filter.disconnect(); g.disconnect(); };
    source.start(c.currentTime, (c.currentTime * 7.3) % 1.6);   // not the same thump twice
    source.stop(c.currentTime + 0.4);   // the buffer is two seconds; the thump isn't
  }

  ringChime(quality = 1) {
    const base = quality > 0.82 ? 880 : 784;
    this.tone(base, 0.55, 'sine', 0.14);
    this.tone(base * 1.26, 0.5, 'sine', 0.10, 0.095);
    this.tone(base * 1.5, 0.7, 'sine', 0.11, 0.185);
  }

  deliveryBell(grade = '') {
    this.tone(659, 0.45, 'triangle', 0.16);
    this.tone(880, 0.5, 'triangle', 0.12, 0.11);
    if (grade === 'BULLSEYE') {
      this.tone(1318, 0.8, 'sine', 0.12, 0.22);
      this.tone(1760, 0.9, 'sine', 0.07, 0.34);
    }
  }

  /* The winch lets go with a clunk and the canopy answers a beat
   * later — the crate is the game's central verb, it gets a sound
   * with a mechanism in it. */
  releaseClunk() {
    this.thud(0.35, 220);
    this.tone(196, 0.18, 'triangle', 0.10);
    this.tone(523, 0.35, 'sine', 0.05, 0.55);
  }

  /* The latch knocks and stays shut. It gets the release mechanism's
   * materials denied their ending: the same knock, lower and softer,
   * then two triangles dropping a minor third. Nothing rising (good
   * news), no square wave (the stall horn's voice), and far shorter
   * than missedCrate(), so "you can't yet" never sounds like "missed". */
  releaseDenied() {
    /* A pilot who wants the crate gone will mash Space, and six
     * knocks a second stack into a machine gun. 450 ms outlasts the
     * sound, while a deliberate second press still gets its answer.
     * Checked before the stamp, like warning(), so a muted or parked
     * refusal doesn't eat the first audible one's slot. */
    if (!this.started || this.muted || this.context.state !== 'running') return;
    const now = Date.now();
    if (now - this.deniedAt < 450) return;
    this.deniedAt = now;
    this.thud(0.10, 170);
    this.tone(208, 0.11, 'triangle', 0.10);
    this.tone(175, 0.18, 'triangle', 0.095, 0.11);
  }

  /* The winch seats the next crate: a latch tick, then a soft fifth.
   * Readiness, not achievement — well under the bell's 659 Hz, loud
   * enough to catch over cruise wind, never mistaken for a crate
   * down. No rate limit: once per crate, nothing to mash. */
  crateArmed() {
    this.tone(330, 0.07, 'triangle', 0.07);
    this.tone(494, 0.22, 'sine', 0.080, 0.08);
  }

  missedCrate() {
    this.tone(330, 0.4, 'triangle', 0.10);
    this.tone(247, 0.6, 'triangle', 0.09, 0.16);
  }

  touchdown(sinkMs = 1, water = false) {
    this.thud(Math.min(1, sinkMs / 4), water ? 700 : 260);
    if (!water && sinkMs < 1.4) this.tone(587, 0.5, 'sine', 0.06, 0.12);
  }

  comboTick() { this.tone(440, 0.09, 'sine', 0.080); }
  click() { this.tone(520, 0.08, 'sine', 0.045); }

  /* The squelch breaking: shared noise through a bandpass around 1.8 kHz, the
   * passband a real VHF set leaves a voice, then a soft two-note chime under
   * the hiss so the call still registers on laptop speakers. Urgent traffic
   * gets the chime a third higher. Nothing pretends to be a voice; the
   * strip's words carry the numbers. */
  radioCall(urgent = false) {
    if (!this.started || this.muted || this.context.state !== 'running') return;
    const c = this.context;
    const now = c.currentTime;
    const source = c.createBufferSource();
    source.buffer = this.noiseBuffer();
    /* A different slice of the loop each call, off the clock, so
     * consecutive transmissions don't hiss in unison. */
    const filter = c.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1800;
    filter.Q.value = 0.9;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(urgent ? 0.16 : 0.11, now + 0.012);
    g.gain.setValueAtTime(urgent ? 0.16 : 0.11, now + 0.07);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    source.connect(filter); filter.connect(g); g.connect(this.master);
    source.onended = () => { source.disconnect(); filter.disconnect(); g.disconnect(); };
    source.start(now, (now * 7.3) % 1.6);
    source.stop(now + 0.2);
    if (urgent) {
      this.tone(988, 0.16, 'sine', 0.07, 0.05);
      this.tone(1319, 0.22, 'sine', 0.07, 0.17);
    } else {
      this.tone(784, 0.18, 'sine', 0.05, 0.05);
      this.tone(1047, 0.24, 'sine', 0.045, 0.15);
    }
  }

  /* One warning voice per kind, rate-limited per kind, so the stall horn can
   * insist without the fuel bell joining it thirty times a second. 'crash' is
   * the simulation's word for every ending, but only some endings hit
   * anything, so the reason rides along: terrain, a hard sea, the strip and a
   * wing that gave up keep the full thump, while light running out gets no
   * transient at all and drifting afloat closes with water against the
   * floats. */
  warning(kind = 'general', reason = '', afloat = false) {
    if (kind === 'crash') this.dead = true;   // even muted: no idling under the report
    /* Before the rate-limit stamp, so a warning raised while muted or
     * before the first gesture doesn't eat the slot of the first one
     * the pilot could actually have heard. */
    if (!this.started || this.muted || this.context.state !== 'running') return;
    const now = Date.now();
    const gap = kind === 'stall' ? 420 : 1600;
    if (now - (this.warningAt[kind] || 0) < gap) return;
    this.warningAt[kind] = now;
    if (kind === 'stall') this.tone(220, 0.18, 'square', 0.105);
    else if (kind === 'shear') { this.tone(392, 0.14, 'square', 0.09); this.tone(392, 0.14, 'square', 0.09, 0.2); }
    else if (kind === 'fuel') this.tone(1046, 0.35, 'sine', 0.09);
    else if (kind === 'crash' && reason === 'night') {
      this.tone(220, 1.2, 'triangle', 0.060);
      this.tone(164.8, 1.7, 'sine', 0.075, 0.32);
      this.tone(659, 1.4, 'sine', 0.022, 0.9);   // the festival, without her
    } else if (kind === 'crash' && reason === 'fuel' && afloat) {
      this.thud(0, 480);   // a float settling, twenty decibels under a crash
      this.tone(164.8, 1.1, 'triangle', 0.055, 0.08);
      this.tone(110, 1.8, 'triangle', 0.075, 0.42);
    } else if (kind === 'crash') { this.thud(1, 180); this.tone(98, 0.9, 'triangle', 0.16); }
    else this.tone(250, 0.16, 'square', 0.070);
  }

  setMuted(value) {
    this.muted = value;
    if (this.master) {
      this.master.gain.setTargetAtTime(value ? 0.0001 : MASTER_GAIN, this.context.currentTime, 0.04);
    }
  }

  toggle() {
    this.setMuted(!this.muted);
    return this.muted;
  }
}

/* The tables the class reads, kept below it as the other systems
 * files keep theirs; the methods read them long after load. */
const MASTER_GAIN = 0.55;
const IDLE = { note: 34, engineGain: 0.010, engineFilter: 110, windGain: 0.005, windFilter: 380 };
/* Physics clamps everything it hands over, but an AudioParam throws on
 * a non-finite value and a throw inside update() would take the frame
 * loop with it. One bad number from a future physics change should
 * cost a quiet frame of audio, not the game. */
const finite = (value, fallback) => (Number.isFinite(value) ? value : fallback);
const clampTo = (value, lo, hi, fallback) => Math.max(lo, Math.min(hi, finite(value, fallback)));
