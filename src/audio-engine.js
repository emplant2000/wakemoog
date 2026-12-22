import { clamp, midiToFrequency, createPeriodicWave } from "./utils.js";
import { XYFilter } from "./filter.js";
import { Sequencer } from "./sequencer.js";

export class AudioEngine {
  constructor() {
    this.context = null;
    this.started = false;
    this.powered = false;
    this.mode = "poly";
    this.noteAssignments = new Map();
    this.monoNotes = [];
    this.noteSerial = 0;
    this.sequencer = new Sequencer((step, data) => {
      if (this.started) this.stepNote(step, data);
      this.dispatch("step", step);
    });
  }

  async setPower(enabled) {
    if (enabled) {
      await this.start();
      this.powered = true;
      this.panicGate.gain.cancelScheduledValues(this.context.currentTime);
      this.panicGate.gain.setValueAtTime(1, this.context.currentTime);
      return;
    }

    this.powered = false;
    this.panic();
    if (this.context && this.context.state !== "closed") await this.context.suspend();
    this.dispatch("power", false);
  }

  panic() {
    if (!this.context || !this.started) return;

    const now = this.context.currentTime;
    clearTimeout(this.gateTimer);
    this.gateTimer = null;
    this.activeSequenceNote = null;
    this.stopSequencer();
    this.resetSequencer();
    this.stopSampleHold();
    this.noteAssignments.clear();
    this.monoNotes.length = 0;

    this.panicGate.gain.cancelScheduledValues(now);
    this.panicGate.gain.setValueAtTime(this.panicGate.gain.value, now);
    this.panicGate.gain.linearRampToValueAtTime(0, now + 0.005);
    this.panicGate.gain.setValueAtTime(0, now + 0.04);
    this.panicGate.gain.linearRampToValueAtTime(1, now + 0.06);
    this.voices.forEach((voice) => {
      const gain = voice.envelope.gain;
      gain.cancelScheduledValues(now);
      gain.setValueAtTime(0, now);
      voice.noteIds.clear();
      voice.currentNoteId = null;
      voice.midi = null;
      [voice.osc1, voice.osc2].forEach((vco) => {
        vco.osc.detune.cancelScheduledValues(now);
        vco.osc.detune.setValueAtTime(0, now);
      });
    });

    this.dispatch("panic");
  }

  async start() {
    if (this.started) {
      await this.context.resume();
      this.powered = true;
      this.dispatch("power", true);
      return;
    }
    this.context = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: "interactive" });
    try {
      this.build();
      await this.context.resume();
      this.started = true;
      this.powered = true;
    } catch (error) {
      const failedContext = this.context;
      this.context = null;
      await failedContext.close();
      throw error;
    }
  }

  build() {
    const ctx = this.context;

    this.master = ctx.createGain();
    this.master.gain.value = 0.7;
    this.compressor = ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -12;
    this.compressor.ratio.value = 4;
    this.panicGate = ctx.createGain();
    this.panicGate.gain.value = 1;
    this.master.connect(this.panicGate).connect(this.compressor).connect(ctx.destination);

    this.vca = ctx.createGain();
    this.vca.gain.value = 0.7;
    this.vca.connect(this.master);

    this.vcoMix = ctx.createGain();
    this.level1 = ctx.createGain();
    this.level2 = ctx.createGain();
    this.level1.gain.value = 0.5;
    this.level2.gain.value = 0.5;
    this.voices = Array.from({ length: 8 }, (_, index) => this.createVoice(index));
    this.osc1 = this.voices[0].osc1;
    this.osc2 = this.voices[0].osc2;
    this.syncConnection = this.voices[0].syncConnection;

    this.noise = this.createNoise();
    this.noiseGain = ctx.createGain();
    this.noiseGain.gain.value = 0.15;
    this.noise.output.connect(this.noiseGain);

    this.channel1 = ctx.createGain();
    this.channel2 = ctx.createGain();
    this.channel1.gain.value = 1;
    this.channel2.gain.value = 1;
    this.vcoMix.connect(this.channel1);
    this.noiseGain.connect(this.channel2);

    this.xy = new XYFilter(ctx);
    this.channel1.connect(this.xy.input);
    this.channel2.connect(this.xy.input);

    this.send = ctx.createGain();
    this.send.gain.value = 0.2;
    this.xy.output.connect(this.send);
    this.channel1.connect(this.send);
    this.channel2.connect(this.send);
    this.xy.output.connect(this.vca);

    this.reverb = this.createSpringReverb();
    this.send.connect(this.reverb.input);
    this.reverb.output.connect(this.master);

    this.filterEnvAmount = ctx.createGain();
    this.filterEnvAmount.gain.value = 0;
    this.envelopeNode = ctx.createGain();
    this.envelopeNode.gain.value = 0;

    this.lfo = ctx.createOscillator();
    this.lfoGain = ctx.createGain();
    this.lfoGain.gain.value = 100;
    this.lfo.frequency.value = 2;
    this.lfo.connect(this.lfoGain);
    this.lfo.start();

    this.attack = 0.02;
    this.decay = 0.2;
    this.sustain = 0.7;
    this.release = 0.3;
    this.envelopeMode = "gate";

    this.shTimer = null;
    this.shValue = 0.5;
    this.shFree = false;
    this.shSource = ctx.createBufferSource();

    this.keyboardNotes = new Map();
    this.setVCO1({ coarse: 0, fine: 0, octave: 0, level: 0.5 });
    this.setVCO2({ coarse: 0, fine: 0, octave: 0, level: 0.5 });
  }

  createVCO() {
    const ctx = this.context;
    const osc = ctx.createOscillator();
    const output = ctx.createGain();
    osc.type = "sawtooth";
    osc.frequency.value = 110;
    output.gain.value = 0.5;
    osc.connect(output);
    osc.start();
    return { osc, output, coarse: 0, fine: 0, octave: 0, waveform: "saw" };
  }

  createVoice(index) {
    const ctx = this.context;
    const osc1 = this.createVCO();
    const osc2 = this.createVCO();
    const syncConnection = ctx.createGain();
    syncConnection.gain.value = 1;
    osc1.osc.connect(syncConnection);
    syncConnection.connect(osc2.osc.frequency);
    const mix = ctx.createGain();
    const envelope = ctx.createGain();
    envelope.gain.value = 0;
    osc1.output.connect(mix);
    osc2.output.connect(mix);
    mix.connect(envelope).connect(this.vcoMix);
    return {
      index, osc1, osc2, syncConnection, envelope,
      noteIds: new Set(), currentNoteId: null, midi: null, velocity: 1, startedAt: 0
    };
  }

  createNoise() {
    const ctx = this.context;
    const size = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, size, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < size; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
      b6 = white * 0.115926;
    }
    const pinkBuffer = ctx.createBuffer(1, size, ctx.sampleRate);
    pinkBuffer.copyToChannel(data, 0);
    const source = ctx.createBufferSource();
    source.buffer = pinkBuffer;
    source.loop = true;
    const whiteBuffer = ctx.createBuffer(1, size, ctx.sampleRate);
    const whiteData = whiteBuffer.getChannelData(0);
    for (let i = 0; i < size; i++) whiteData[i] = Math.random() * 2 - 1;
    const output = ctx.createGain();
    const typeGain = ctx.createGain();
    source.connect(typeGain).connect(output);
    source.start();
    this.pinkNoiseSource = source;
    this.pinkNoiseGain = typeGain;
    this.whiteNoiseSource = null;
    this.noiseWhiteBuffer = whiteBuffer;
    this.noiseColor = "pink";
    this.setNoiseType("pink");
    return { output, setType: (type) => this.setNoiseType(type) };
  }

  setNoiseType(type) {
    if (!this.context) return;
    const ctx = this.context;
    if (type === "white" && !this.whiteNoiseSource) {
      const source = ctx.createBufferSource();
      source.buffer = this.noiseWhiteBuffer;
      source.loop = true;
      source.connect(this.pinkNoiseGain);
      source.start();
      this.whiteNoiseSource = source;
    }
  }

  createSpringReverb() {
    const ctx = this.context;
    const input = ctx.createGain();
    const low = ctx.createBiquadFilter();
    const high = ctx.createBiquadFilter();
    const feedback = ctx.createGain();
    const output = ctx.createGain();
    low.type = "lowshelf";
    low.frequency.value = 900;
    low.gain.value = 4;
    high.type = "highpass";
    high.frequency.value = 180;
    feedback.gain.value = 0.32;
    output.gain.value = 0.22;

    const delays = [35, 47, 61].map((ms) => {
      const delay = ctx.createDelay(0.5);
      delay.delayTime.value = ms / 1000;
      input.connect(delay).connect(low);
      low.connect(feedback).connect(delay);
      low.connect(high).connect(output);
      return delay;
    });
    return { input, low, high, feedback, output, delays };
  }

  setVCO1(p) {
    this.voices.forEach((voice) => this.applyVCO(voice.osc1, p));
  }

  setVCO2(p) {
    this.voices.forEach((voice) => this.applyVCO(voice.osc2, p));
  }

  applyVCO(vco, p) {
    if (!this.context) return;
    vco.coarse = Number(p.coarse ?? vco.coarse);
    vco.fine = Number(p.fine ?? vco.fine);
    vco.octave = Number(p.octave ?? vco.octave);
    this.tuneVCO(vco, vco.midi ?? 48);
    if (p.level !== undefined) vco.output.gain.setTargetAtTime(p.level, this.context.currentTime, 0.01);
    if (p.waveform) this.setWaveform(vco, p.waveform, p.pwm);
  }

  tuneVCO(vco, midi) {
    vco.midi = midi;
    const tunedMidi = midi + vco.coarse + vco.octave * 12 + vco.fine / 100;
    const frequency = midiToFrequency(tunedMidi);
    vco.osc.frequency.setTargetAtTime(frequency, this.context.currentTime, 0.01);
  }

  setWaveform(vco, waveform, pwm = 0.5) {
    vco.waveform = waveform;
    if (waveform === "square") {
      vco.osc.setPeriodicWave(createPeriodicWave(this.context, clamp(pwm, 0.05, 0.95)));
    } else {
      vco.osc.type = waveform === "saw" ? "sawtooth" : waveform === "triangle" ? "triangle" : "sine";
    }
  }

  setPWM(value) {
    this.voices.forEach((voice) => this.setWaveform(voice.osc1, voice.osc1.waveform, value));
  }

  setVCOFrequency(vco, frequency) {
    vco.osc.frequency.setTargetAtTime(clamp(frequency, 20, 5000), this.context.currentTime, 0.01);
  }

  setMode(mode) {
    if (mode !== "mono" && mode !== "poly") throw new RangeError(`Unsupported voice mode: ${mode}`);
    if (mode === this.mode) return;
    if (!this.voices) {
      this.mode = mode;
      this.dispatch("mode", mode);
      return;
    }

    if (mode === "mono") {
      const active = this.voices.filter((voice) => voice.noteIds.size > 0)
        .sort((a, b) => b.startedAt - a.startedAt)[0];
      this.voices.filter((voice) => voice !== active).forEach((voice) => {
        this.releaseEnvelope(voice);
        voice.noteIds.forEach((id) => this.noteAssignments.delete(id));
        voice.noteIds.clear();
        voice.midi = null;
      });
      this.monoNotes = [];
      if (active) {
        const latestId = [...active.noteIds].at(-1);
        const latestMidi = active.midi;
        const latestVelocity = active.velocity;
        this.voices.filter((voice) => voice !== this.voices[0]).forEach((voice) => {
          if (voice === active) return;
          voice.envelope.gain.setTargetAtTime(0, this.context.currentTime, 0.01);
        });
        if (active !== this.voices[0]) {
          this.voices[0].noteIds = active.noteIds;
          this.voices[0].midi = latestMidi;
          this.voices[0].velocity = latestVelocity;
          this.voices[0].startedAt = active.startedAt;
          active.noteIds = new Set();
          active.midi = null;
          active.envelope.gain.setTargetAtTime(0, this.context.currentTime, 0.01);
        }
        this.voices[0].noteIds.forEach((id) => this.noteAssignments.set(id, 0));
        if (latestId !== undefined) {
          this.monoNotes.push({ id: latestId, midi: latestMidi, velocity: latestVelocity });
          this.startVoice(this.voices[0], latestMidi, latestVelocity, latestId);
        }
      }
    } else {
      const current = this.monoNotes.at(-1);
      this.voices[0].noteIds.clear();
      this.monoNotes = current ? [current] : [];
      this.noteAssignments.clear();
      if (current) {
        this.voices[0].noteIds.add(current.id);
        this.noteAssignments.set(current.id, 0);
        this.voices[0].currentNoteId = current.id;
      }
    }

    this.mode = mode;
    this.dispatch("mode", mode);
  }

  noteOn(midi, velocity = 100, noteId = `note-${++this.noteSerial}`) {
    if (!this.context) return null;
    velocity = clamp(velocity, 0, 127) / 127;
    if (this.mode === "mono") {
      this.monoNotes = this.monoNotes.filter((note) => note.id !== noteId);
      this.monoNotes.push({ id: noteId, midi, velocity });
      const voice = this.voices[0];
      voice.noteIds.add(noteId);
      this.noteAssignments.set(noteId, 0);
      this.startVoice(voice, midi, velocity, noteId);
      return noteId;
    }

    const voice = this.voices.find((candidate) => candidate.noteIds.size === 0)
      ?? this.voices.reduce((oldest, candidate) => candidate.startedAt < oldest.startedAt ? candidate : oldest);
    voice.noteIds.forEach((id) => this.noteAssignments.delete(id));
    voice.noteIds.clear();
    voice.noteIds.add(noteId);
    this.noteAssignments.set(noteId, voice.index);
    this.startVoice(voice, midi, velocity, noteId);
    return noteId;
  }

  startVoice(voice, midi, velocity, noteId) {
    voice.midi = midi;
    voice.velocity = velocity;
    voice.currentNoteId = noteId;
    voice.startedAt = performance.now();
    [voice.osc1, voice.osc2].forEach((vco) => this.tuneVCO(vco, midi));
    this.triggerEnvelope(voice, velocity);
  }

  noteOff(noteId) {
    if (this.mode === "mono") {
      this.monoNotes = this.monoNotes.filter((note) => note.id !== noteId);
      this.noteAssignments.delete(noteId);
      const voice = this.voices[0];
      voice.noteIds.delete(noteId);
      const next = this.monoNotes.at(-1);
      if (next && noteId === voice.currentNoteId) {
        voice.noteIds.add(next.id);
        this.noteAssignments.set(next.id, 0);
        this.startVoice(voice, next.midi, next.velocity, next.id);
      } else if (!next) {
        voice.midi = null;
        voice.currentNoteId = null;
        this.releaseEnvelope(voice);
      }
      return;
    }

    const index = this.noteAssignments.get(noteId);
    if (index === undefined) return;
    this.noteAssignments.delete(noteId);
    const voice = this.voices[index];
    voice.noteIds.delete(noteId);
    if (voice.noteIds.size === 0) {
      voice.midi = null;
      voice.currentNoteId = null;
      this.releaseEnvelope(voice);
    }
  }

  triggerEnvelope(voice, velocity = 1) {
    if (!this.context) return;
    const now = this.context.currentTime;
    const env = voice.envelope.gain;
    env.cancelScheduledValues(now);
    env.setValueAtTime(0.0001, now);
    env.linearRampToValueAtTime(velocity, now + this.attack);
    env.linearRampToValueAtTime(this.sustain * velocity, now + this.attack + this.decay);
  }

  releaseEnvelope(voice) {
    if (!this.context) return;
    const now = this.context.currentTime;
    const env = voice.envelope.gain;
    env.cancelScheduledValues(now);
    env.setValueAtTime(Math.max(env.value, 0.0001), now);
    env.exponentialRampToValueAtTime(0.0001, now + this.release);
  }

  setEnvelope({ attack, decay, sustain, release, mode }) {
    if (attack !== undefined) this.attack = attack;
    if (decay !== undefined) this.decay = decay;
    if (sustain !== undefined) this.sustain = sustain;
    if (release !== undefined) this.release = release;
    if (mode) this.envelopeMode = mode;
  }

  setMaster(value) {
    this.master.gain.setTargetAtTime(value, this.context.currentTime, 0.01);
  }

  setMixer({ c1, c2, send }) {
    if (c1 !== undefined) this.channel1.gain.setTargetAtTime(c1, this.context.currentTime, 0.01);
    if (c2 !== undefined) this.channel2.gain.setTargetAtTime(c2, this.context.currentTime, 0.01);
    if (send !== undefined) this.send.gain.setTargetAtTime(send, this.context.currentTime, 0.01);
  }

  setReverb({ mix, tone }) {
    if (mix !== undefined) this.reverb.output.gain.setTargetAtTime(mix * 0.3, this.context.currentTime, 0.02);
    if (tone !== undefined) {
      this.reverb.high.frequency.setTargetAtTime(180 + tone * 4000, this.context.currentTime, 0.02);
      this.reverb.low.frequency.setTargetAtTime(500 + tone * 1500, this.context.currentTime, 0.02);
    }
  }

  setLFO({ waveform, rate, amount }) {
    if (rate !== undefined) this.lfo.frequency.setTargetAtTime(rate, this.context.currentTime, 0.01);
    if (amount !== undefined) this.lfoGain.gain.setTargetAtTime(amount, this.context.currentTime, 0.01);
    if (waveform) {
      if (waveform === "random") {
        this.lfo.type = "sawtooth";
        this.lfo.frequency.value = this.lfo.frequency.value * 0.5;
      } else {
        this.lfo.type = waveform === "square" ? "square" : waveform === "saw" ? "sawtooth" : waveform === "sine" ? "sine" : "triangle";
      }
    }
  }

  routeLFODestination(destination) {
    this.lfoGain.disconnect();
    if (destination === "pitch") {
      this.voices.forEach(({ osc1, osc2 }) => {
        this.lfoGain.connect(osc1.osc.detune);
        this.lfoGain.connect(osc2.osc.detune);
      });
    } else if (destination === "pwm") {
      // PWM is applied as a periodic wave approximation; route only to VCO 1
      // without changing the oscillator's audio-rate gain and introducing clicks.
      this.lfoPwmTarget = true;
    } else if (destination === "cutoff") {
      [this.xy.coreA.stage1.frequency, this.xy.coreA.stage2.frequency,
       this.xy.coreB.stage1.frequency, this.xy.coreB.stage2.frequency]
        .forEach((param) => this.lfoGain.connect(param));
    } else if (destination === "resonance") {
      [this.xy.coreA.stage1.Q, this.xy.coreA.stage2.Q,
       this.xy.coreB.stage1.Q, this.xy.coreB.stage2.Q]
        .forEach((param) => this.lfoGain.connect(param));
    }
  }

  setXY(params) {
    this.xy.setParameters(params);
  }

  setFilterMode(core, mode) {
    this.xy.setCoreMode(core, mode);
  }

  setDrive(amount) {
    this.xy.setDrive(amount);
  }

  setNoiseLevel(level) {
    this.noiseGain.gain.setTargetAtTime(level, this.context.currentTime, 0.01);
  }

  setNoiseType(type) {
    if (!this.context) return;
    if (type === "pink") {
      if (this.whiteNoiseSource) this.whiteNoiseSource.disconnect();
      try { this.pinkNoiseSource.connect(this.pinkNoiseGain); } catch (_) {}
      this.pinkNoiseGain.gain.setTargetAtTime(1, this.context.currentTime, 0.01);
    } else if (type === "white" && this.whiteNoiseSource) {
      try { this.pinkNoiseSource.disconnect(); } catch (_) {}
      this.pinkNoiseGain.gain.setTargetAtTime(0.7, this.context.currentTime, 0.01);
      this.whiteNoiseSource.connect(this.pinkNoiseGain);
    }
  }

  startSampleHold(rate = 5, lag = 0.1, triggered = false) {
    if (this.shTimer) clearInterval(this.shTimer);
    this.shLag = lag;
    if (!triggered) {
      this.shTimer = setInterval(() => this.sampleHold(), 1000 / rate);
    }
  }

  stopSampleHold() {
    if (this.shTimer) clearInterval(this.shTimer);
    this.shTimer = null;
  }

  sampleHold() {
    if (!this.context) return;
    this.shValue = Math.random();
    const slew = 0.005 + (this.shLag ?? 0.1) * 0.5;
    this.voices.forEach(({ osc2 }) => osc2.osc.detune.setTargetAtTime((this.shValue - 0.5) * 1200, this.context.currentTime, slew));
  }

  startSequencer(bpm) {
    this.sequencer.start(bpm);
  }

  stopSequencer() {
    this.sequencer.stop();
  }

  resetSequencer() {
    this.sequencer.reset();
  }

  setSequencerDirection(direction) {
    this.sequencer.setDirection(direction);
  }

  stepNote(step, data) {
    if (this.activeSequenceNote) this.noteOff(this.activeSequenceNote);
    const noteId = `sequencer-${step}`;
    this.noteOn(data.note, data.velocity, noteId);
    const gateMs = clamp(data.gate, 0, 100) * 6;
    clearTimeout(this.gateTimer);
    this.activeSequenceNote = noteId;
    this.gateTimer = setTimeout(() => {
      this.noteOff(noteId);
      if (this.activeSequenceNote === noteId) this.activeSequenceNote = null;
    }, gateMs);
  }

  dispatch(name, value) {
    window.dispatchEvent(new CustomEvent(`wakemoog:${name}`, { detail: value }));
  }
}
