export const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
export const midiToFrequency = (midi) => 440 * 2 ** ((midi - 69) / 12);
export const semitoneRatio = (semitones) => 2 ** (semitones / 12);

export function createPeriodicWave(context, width = 0.5) {
  const harmonics = 64;
  const real = new Float32Array(harmonics);
  const imag = new Float32Array(harmonics);
  for (let n = 1; n < harmonics; n++) {
    const k = n * Math.PI * width;
    imag[n] = (1 - Math.cos(n * Math.PI)) / (n * Math.PI);
    real[n] = 0;
  }
  // Pulse shape coefficients are Fourier sine terms; DC is deliberately zero.
  for (let n = 1; n < harmonics; n++) {
    real[n] = 0;
    imag[n] = (2 * Math.sin(n * Math.PI * width)) / (n * Math.PI);
  }
  return context.createPeriodicWave(real, imag, { disableNormalization: false });
}
