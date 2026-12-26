import { gainCurve } from './curve.js';

function transform(real, imaginary, inverse = false) {
  const size = real.length;
  for (let i = 1, reversed = 0; i < size; i++) {
    let bit = size >> 1;
    while (reversed & bit) {
      reversed ^= bit;
      bit >>= 1;
    }
    reversed ^= bit;
    if (i < reversed) {
      const value = real[i];
      real[i] = real[reversed];
      real[reversed] = value;
      const phase = imaginary[i];
      imaginary[i] = imaginary[reversed];
      imaginary[reversed] = phase;
    }
  }

  for (let length = 2; length <= size; length *= 2) {
    const half = length / 2;
    const angle = (inverse ? 2 : -2) * Math.PI / length;
    for (let offset = 0; offset < half; offset++) {
      const cosine = Math.cos(offset * angle);
      const sine = Math.sin(offset * angle);
      for (let i = offset; i < size; i += length) {
        const j = i + half;
        const re = real[j] * cosine - imaginary[j] * sine;
        const im = real[j] * sine + imaginary[j] * cosine;
        real[j] = real[i] - re;
        imaginary[j] = imaginary[i] - im;
        real[i] += re;
        imaginary[i] += im;
      }
    }
  }

  if (inverse) {
    for (let i = 0; i < size; i++) {
      real[i] /= size;
      imaginary[i] /= size;
    }
  }
}

export function eqImpulse(bands, sampleRate) {
  const length = sampleRate > 48000 ? 32768 : 16384;
  const half = length / 2;
  const real = new Float64Array(length);
  const imaginary = new Float64Array(length);
  const gainAt = gainCurve(bands);

  for (let i = 0; i <= half; i++) {
    const logMagnitude = gainAt(i * sampleRate / length) * Math.LN10 / 20;
    real[i] = logMagnitude;
    if (i > 0) real[length - i] = logMagnitude;
  }
  transform(real, imaginary, true);

  for (let i = 1; i < half; i++) real[i] *= 2;
  real.fill(0, half + 1);
  imaginary.fill(0);
  transform(real, imaginary);

  for (let i = 0; i < length; i++) {
    const magnitude = Math.exp(real[i]);
    const phase = imaginary[i];
    real[i] = magnitude * Math.cos(phase);
    imaginary[i] = magnitude * Math.sin(phase);
  }
  transform(real, imaginary, true);

  return Float32Array.from(real);
}
