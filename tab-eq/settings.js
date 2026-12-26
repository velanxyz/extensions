const frequencies = [20, 43, 93, 200, 431, 928, 2000, 4309, 9283, 20000];
const minGap = 16;
export const limits = { frequency: [20, 20000], gain: [-30, 30], volume: [0, 200] };

function clamp(value, [min, max], fallback) {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

export function normalizeSettings(values) {
  const bands = frequencies.map((frequency, index) => {
    const band = values?.bands?.[index];
    return {
      frequency: Math.round(clamp(band?.frequency, limits.frequency, frequency)),
      gain: clamp(band?.gain, limits.gain, 0),
    };
  }).sort((a, b) => a.frequency - b.frequency);

  let [low, high] = limits.frequency;
  for (const [index, band] of bands.entries()) {
    const last = high - (bands.length - index - 1) * minGap;
    band.frequency = Math.min(last, Math.max(low, band.frequency));
    low = band.frequency + minGap;
  }
  return { bands, volume: clamp(values?.volume, limits.volume, 100) };
}

export function moveBand(bands, selected, hz) {
  const point = bands[selected];
  const target = Math.round(hz);
  let [low, high] = limits.frequency;
  for (let i = 0; i <= bands.length; i++) {
    if (i === selected) continue;
    const next = bands[i]?.frequency ?? high + minGap;
    if (low <= next - minGap) {
      const candidate = Math.max(low, Math.min(target, next - minGap));
      if (Math.abs(candidate - target) < Math.abs(point.frequency - target)) {
        point.frequency = candidate;
      }
    }
    low = next + minGap;
  }
  bands.sort((a, b) => a.frequency - b.frequency);
  return bands.indexOf(point);
}
