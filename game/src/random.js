// A small seeded random number generator (mulberry32) and the value-noise helper the fen's
// shoreline is built from. The same seed always gives the same world, which is what makes the
// staged screenshot scenes repeatable.

export function createRandom(seed) {
  let a = seed | 0;
  return function random() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A smooth 1D noise in 0..1, sampled at `x`, built from a permutation of the given seed. */
export function createNoise(seed) {
  const random = createRandom(seed);
  const table = new Float32Array(512);
  for (let i = 0; i < 512; i += 1) table[i] = random();
  return function noise(x) {
    const whole = Math.floor(x);
    const frac = x - whole;
    const a = table[whole & 511];
    const b = table[(whole + 1) & 511];
    const t = frac * frac * (3 - 2 * frac);
    return a + (b - a) * t;
  };
}

/** Pick one element of `list` with the given random source. */
export function pick(random, list) {
  return list[Math.floor(random() * list.length) % list.length];
}

/** A random number in [min, max). */
export function range(random, min, max) {
  return min + random() * (max - min);
}
