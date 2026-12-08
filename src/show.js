// Render a show from a console event stream.
//
// Outputs:
//   bandStem       mono, instrumental only                     (sealed side recording)
//   monitorCue     stereo, instrumental only                   (both in-ears; neither seat's fader is in it)
//   seatStems[A/B] stereo, that seat's actual vocal, panned    (saved independently, no other seat mixed in)
//   master         stereo, band + routed seat vocals, each gated by its own fader
//
// The master is built purely from what the console routed. A seat that is
// faded out is silent in the master but still fully present in its own stem.
// The analyzer only ever reads the master WAV + sealed band side + log.

import { Grid } from "./grid.js";
import { renderBand, renderSeatVocals, panSeat } from "./synth.js";
import { faderGate, seatWords } from "./console.js";
import { BPM, BEATS_PER_BAR, SAMPLE_RATE, otherSeat } from "./scripts.js";

export const PAN = { strong: 0.9, leak: 0.1 };

export function buildShow(console_, arr, { bandSeed = 7 } = {}) {
  const grid = new Grid({ bpm: BPM, beatsPerBar: BEATS_PER_BAR, sampleRate: SAMPLE_RATE });
  const totalBeats = arr.totalBeats;
  const n = grid.sample(totalBeats);

  const band = renderBand(grid, { beats: totalBeats, seed: bandSeed });

  const words = seatWords(console_, arr);
  const rawStems = {};
  for (const seat of ["A", "B"]) {
    rawStems[seat] = renderSeatVocals(grid, seat, words[seat], () => 1,
      seat === "A" ? 101 : 202, totalBeats);
  }
  const pan = {
    A: panSeat(rawStems.A, "A", PAN),
    B: panSeat(rawStems.B, "B", PAN),
  };
  const gates = { A: faderGate(console_.events, "A", grid, totalBeats),
                  B: faderGate(console_.events, "B", grid, totalBeats) };

  // Seat stems = the seat's actual voice, no fader applied, not summed with
  // the other seat. Post-fader gain is a master-time decision, recorded there.
  const seatStems = { A: pan.A, B: pan.B };

  const masterL = new Float32Array(n);
  const masterR = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    masterL[i] = band[i] + pan.A.L[i] * gates.A[i] + pan.B.L[i] * gates.B[i];
    masterR[i] = band[i] + pan.A.R[i] * gates.A[i] + pan.B.R[i] * gates.B[i];
  }
  const monitor = { L: band.slice(), R: band.slice() };

  return {
    console: console_, arr, grid, totalBeats, sampleRate: SAMPLE_RATE,
    bandStem: band, monitor, seatStems, seatRaw: rawStems,
    seatGates: gates, master: { L: masterL, R: masterR }, words,
  };
}
