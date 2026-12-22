export class XYFilter {
  constructor(context) {
    this.context = context;
    this.input = context.createGain();
    this.output = context.createGain();
    this.dry = context.createGain();

    this.drive = context.createWaveShaper();
    this.drive.curve = this.makeDriveCurve(3);
    this.drive.oversample = "2x";

    this.coreA = this.createCore(context);
    this.coreB = this.createCore(context);
    this.gains = [context.createGain(), context.createGain()];
    this.gains[0].gain.value = 1;
    this.gains[1].gain.value = 0;

    // The patching below is deliberately more legible than a perfect 1970s
    // topology: one can hear the ladders, but one can still relocate the blame.
    this.input.connect(this.drive);
    this.drive.connect(this.coreA.input);
    this.drive.connect(this.coreB.input);
    // The first core feeds the second in serial mode. In every other mode,
    // gain isolation keeps the daydream and the circuit from bleeding together.
    this.coreA.output.connect(this.coreB.input);
    this.coreA.output.connect(this.gains[0]);
    this.coreB.output.connect(this.gains[1]);
    this.gains[0].connect(this.output);
    this.gains[1].connect(this.output);
  }

  makeDriveCurve(amount) {
    const samples = 2048;
    const curve = new Float32Array(samples);
    for (let i = 0; i < samples; i++) {
      const x = i * 2 / (samples - 1) - 1;
      curve[i] = Math.tanh(amount * x);
    }
    return curve;
  }

  createCore(context) {
    const input = context.createGain();
    const stage1 = context.createBiquadFilter();
    const stage2 = context.createBiquadFilter();
    const output = context.createGain();
    stage1.type = "lowpass";
    stage2.type = "lowpass";
    stage1.frequency.value = 1000;
    stage2.frequency.value = 1000;
    stage1.Q.value = 0.7;
    stage2.Q.value = 0.7;
    input.connect(stage1).connect(stage2).connect(output);

    const hp = context.createBiquadFilter();
    const bp = context.createBiquadFilter();
    const notch = context.createBiquadFilter();
    hp.type = "highpass";
    bp.type = "bandpass";
    notch.type = "notch";
    return { input, stage1, stage2, hp, bp, notch, output };
  }

  setDrive(amount) {
    this.drive.curve = this.makeDriveCurve(1 + amount * 5);
  }

  setCoreMode(core, mode) {
    const c = core === "A" ? this.coreA : this.coreB;
    c.stage1.type = mode === "LP" ? "lowpass" : mode === "HP" ? "highpass" : mode === "BP" ? "bandpass" : "notch";
    c.stage2.type = c.stage1.type;
  }

  setParameters({ cutoffA, cutoffB, resonance, x, y, structure }) {
    const now = this.context.currentTime;
    const a = this.coreA;
    const b = this.coreB;
    const blend = Math.max(0, Math.min(1, x));
    const cutoff = cutoffA * (1 - blend) + cutoffB * blend;

    [a, b].forEach((core) => {
      core.stage1.frequency.setTargetAtTime(cutoff, now, 0.006);
      core.stage2.frequency.setTargetAtTime(cutoff, now, 0.006);
    });
    const q = 0.5 + resonance * 18;
    a.stage1.Q.setTargetAtTime(q * (1 - y * 0.15), now, 0.008);
    a.stage2.Q.setTargetAtTime(q * (1 - y * 0.15), now, 0.008);
    b.stage1.Q.setTargetAtTime(q * y, now, 0.008);
    b.stage2.Q.setTargetAtTime(q * y, now, 0.008);

    if (structure === "parallel") {
      this.gains[0].gain.setTargetAtTime(0.5 + 0.5 * (1 - blend), now, 0.01);
      this.gains[1].gain.setTargetAtTime(0.5 + 0.5 * blend, now, 0.01);
    } else if (structure === "xy") {
      this.gains[0].gain.setTargetAtTime(1 - blend, now, 0.015);
      this.gains[1].gain.setTargetAtTime(blend, now, 0.015);
    } else {
      // Serial is 24 dB: two 12 dB core stages. Industrial honest, PPG daydream.
      this.gains[0].gain.setTargetAtTime(0, now, 0.01);
      this.gains[1].gain.setTargetAtTime(1, now, 0.01);
    }
  }

  connect(destination) {
    this.output.connect(destination);
  }

  disconnect() {
    this.output.disconnect();
  }
}
