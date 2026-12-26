export function gainCurve(bands) {
  const points = bands.map(band => ({ x: Math.log(band.frequency), gain: band.gain }));

  return frequency => {
    const x = Math.log(frequency);
    let left = points[0];
    if (x <= left.x) return left.gain;

    for (let i = 1; i < points.length; i++) {
      const right = points[i];
      if (x <= right.x) {
        const t = (x - left.x) / (right.x - left.x);
        return left.gain + (right.gain - left.gain) * t * t * (3 - 2 * t);
      }
      left = right;
    }
    return left.gain;
  };
}
