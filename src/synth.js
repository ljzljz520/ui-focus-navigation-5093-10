// Deterministic synthesis for the show simulation.
//
// Ground rules that make the analysis honest:
//  - renderBand() emits ONLY instrumental energy (sines + noise bursts).
//    No formant-shaped content is ever written into the band stem.
//  - renderSeat() emits ONLY formant-shaped vocal syllables, panned to the
//    seat's side of the stereo field, shaped by the seat's fader automation.
//  - The audience master is later built from band + both seats that went to
//    the console. The analyzer never sees these source arrays: it only gets
//    the rendered master WAV and the sealed band WAV + band notes.

import { Grid } from "./grid.js";

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TAU = Math.PI * 2;

function addEnv(buf, startSample, durSamples, fn) {
  const n = buf.length;
  const end = Math.min(n, startSample + durSamples);
  for (let s = Math.max(0, startSample); s < end; s++) {
    fn(s - startSample, s);
  }
}

// ---- band -------------------------------------------------------------

// Chord voicings per bar (root, third, fifth as semitone offsets from A2).
const CHORDS = [
  [0, 7, 12],   // Am-ish
  [-5, 2, 7],   // C/F style movement
  [3, 10, 15],  // C
  [-7, 0, 5],   // F
];

export function renderBand(grid, { beats, seed = 7 }) {
  const n = grid.sample(beats);
  const out = new Float32Array(n);
  const rng = mulberry32(seed);
  const sr = grid.sampleRate;
  const barBeats = grid.beatsPerBar;

  // pad: soft chord tones, one bar at a time, 2nd/4th bars add a fifth voice
  for (let b = 0; b < beats; b += barBeats) {
    const chord = CHORDS[grid.bar(b) % CHORDS.length];
    const len = Math.round(grid.sec(barBeats) * sr);
    const start = grid.sample(b);
    for (let v = 0; v < chord.length; v++) {
      const f0 = 220 * Math.pow(2, chord[v] / 12);
      const amp = 0.045 + 0.01 * v + 0.02 * rng();
      addEnv(out, start, len, (i, s) => {
        const attack = Math.min(1, i / (sr * 0.06));
        const fade = Math.min(1, (len - i) / (sr * 0.12));
        out[s] += amp * attack * fade * Math.sin(TAU * f0 * i / sr);
      });
    }
  }

  // bass: root on beats 1 and 3 of each bar
  for (let b = 0; b < beats; b += 1) {
    if (grid.beatInBar(b) !== 0 && grid.beatInBar(b) !== 2) continue;
    const root = CHORDS[grid.bar(b) % CHORDS.length][0];
    const f0 = 55 * Math.pow(2, root / 12);
    const start = grid.sample(b);
    const len = Math.round(grid.sec(0.9) * sr);
    addEnv(out, start, len, (i, s) => {
      const env = Math.exp(-i / (sr * 0.14));
      out[s] += 0.11 * env * Math.sin(TAU * f0 * i / sr);
    });
  }

  // drums: kick on 1&3, snare-ish noise on 2&4, hats on 8ths
  for (let b = 0; b < beats; b++) {
    const inBar = grid.beatInBar(b);
    const start = grid.sample(b);
    if (inBar === 0 || inBar === 2) {
      const len = Math.round(sr * 0.11);
      addEnv(out, start, len, (i, s) => {
        const env = Math.exp(-i / (sr * 0.04));
        out[s] += 0.25 * env * Math.sin(TAU * (52 + 18 * Math.exp(-i / (sr * 0.02))) * i / sr);
      });
    }
    if (inBar === 1 || inBar === 3) {
      const len = Math.round(sr * 0.09);
      addEnv(out, start, len, (i, s) => {
        const env = Math.exp(-i / (sr * 0.03));
        out[s] += 0.12 * env * (rng() * 2 - 1);
      });
    }
    for (const eighth of [0, 0.5]) {
      const hs = grid.sample(b + eighth);
      addEnv(out, hs, Math.round(sr * 0.02), (i, s) => {
        out[s] += 0.03 * Math.exp(-i / (sr * 0.006)) * (rng() * 2 - 1);
      });
    }
  }

  return out;
}

// ---- voices -----------------------------------------------------------

const VOWELS = {
  a: { f1: 720, f2: 1180, f3: 2500 },
  i: { f1: 300, f2: 2250, f3: 2900 },
  u: { f1: 340, f2: 820, f3: 2300 },
  e: { f1: 560, f2: 1900, f3: 2600 },
  o: { f1: 500, f2: 950, f3: 2400 },
};

// Renders vocal syllables for one seat. `words` are {beat, dur, vowel, id}.
// gainAt(sampleIndex) returns the seat's post-fader gain (0..1).
export function renderSeatVocals(grid, seat, words, gainAt, seed, totalBeats) {
  const total = grid.sample(totalBeats);
  const out = new Float32Array(total);
  const rng = mulberry32(seed);
  const sr = grid.sampleRate;
  const f0 = seat === "A" ? 196 : 233;   // fixed per-seat timbre
  for (const w of words) {
    const start = grid.sample(Math.max(0, w.beat));
    const len = Math.round(grid.sec(w.dur) * sr);
    if (len <= 0) continue;
    const v = VOWELS[w.vowel] ?? VOWELS.a;
    const amp = 0.42;
    const vib = 0.004;
    addEnv(out, start, len, (i, s) => {
      const t = i / sr;
      const attack = Math.min(1, i / (sr * 0.02));
      const release = Math.min(1, (len - i) / (sr * 0.05));
      const sustain = 0.82 + 0.18 * Math.sin(TAU * 5.2 * t);
      const env = attack * release * sustain;
      const f = f0 * (1 + vib * Math.sin(TAU * 4.5 * t));
      // harmonic stack shaped by the vowel's formant centres
      let sig = 0;
      for (let h = 1; h <= 14; h++) {
        const hf = f * h;
        if (hf > sr / 2) break;
        const g1 = Math.exp(-Math.pow((hf - v.f1) / 160, 2));
        const g2 = 0.7 * Math.exp(-Math.pow((hf - v.f2) / 220, 2));
        const g3 = 0.35 * Math.exp(-Math.pow((hf - v.f3) / 320, 2));
        const roll = 1 / (1 + Math.pow(hf / 1600, 2));
        const harm = Math.sin(TAU * hf * t) * (0.25 * g1 + 0.18 * g2 + 0.08 * g3 + 0.03 * roll);
        sig += harm;
      }
      out[s] += amp * env * sig * gainAt(s) * (0.9 + 0.1 * rng());
    });
  }
  return out;
}

// Pan a mono seat into the stereo field: A sits left, B sits right.
export function panSeat(mono, seat, { strong = 1.0, leak = 0.14 } = {}) {
  const L = new Float32Array(mono.length);
  const R = new Float32Array(mono.length);
  const [gl, gr] = seat === "A" ? [strong, leak] : [leak, strong];
  for (let i = 0; i < mono.length; i++) {
    L[i] = mono[i] * gl;
    R[i] = mono[i] * gr;
  }
  return { L, R };
}
