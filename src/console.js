// The shared-keyboard console.
//
// Three deliberately separate notions:
//   focus  - where the one shared keyboard points. Moving it only means
//            "the next person is ready". It opens nothing and proves nothing
//            about who holds the mic.
//   mic    - the hand-to-hand staging window: who is *believed* to have the
//            handheld. A claim, logged for later comparison against audio.
//   fader  - whether a seat's channel is routed to the audience master. This
//            alone decides what the room hears.
//
// Program rules gate fader opens (soloOnly / callResponse). The encore is a
// free segment; the encore promise decides which seat the chart assigns the
// encore words to, and it is editable mid-show from the game window.

import { PROGRAM, otherSeat } from "./scripts.js";

export class Console {
  constructor({ soloSeat = "A" } = {}) {
    this.soloSeat = soloSeat;
    this.events = [];
    this.seq = 0;
    this.lastBeat = -Infinity;
    this.focus = null;
    this.open = { A: false, B: false };
    this.promiseSeat = soloSeat;
  }

  _push(beat, ev) {
    if (beat + 1e-9 < this.lastBeat)
      throw new Error(`console: events must move forward in time (${beat} after ${this.lastBeat})`);
    this.lastBeat = beat;
    const e = { seq: this.seq++, beat, ...ev };
    this.events.push(e);
    return e;
  }

  segment(beat) {
    for (const [name, seg] of Object.entries(PROGRAM)) {
      if (beat >= seg.start - 1e-9 && beat < seg.end - 1e-9) return name;
    }
    return "free";
  }

  focusSeat(beat, seat) {
    if (!["A", "B"].includes(seat)) throw new Error(`bad seat ${seat}`);
    this.focus = seat;
    return this._push(beat, { type: "focus", seat });
  }

  openFader(beat, seat) {
    const reason = this._rejectOpen(beat, seat);
    if (reason) return this._push(beat, { type: "open", seat, ok: false, reason });
    this.open[seat] = true;
    return this._push(beat, { type: "open", seat, ok: true });
  }

  _rejectOpen(beat, seat) {
    if (this.focus !== seat) return "not-focused";   // the shared keyboard actuates only the focused seat
    const seg = this.segment(beat);
    if (seg === "soloOnly") {
      if (seat !== this.soloSeat) return "program:soloOnly";
      if (this.open[otherSeat(seat)]) return "program:soloOnly:duet";
    }
    return null;
  }

  closeFader(beat, seat) {
    if (!this.open[seat]) return this._push(beat, { type: "close", seat, ok: false, reason: "not-open" });
    this.open[seat] = false;
    return this._push(beat, { type: "close", seat, ok: true });
  }

  moveMic(beat, owner) {
    if (!["A", "B", "none"].includes(owner)) throw new Error(`bad mic owner ${owner}`);
    return this._push(beat, { type: "mic", owner });
  }

  // A host grabs a word that belongs to the other seat (抢唱).
  adlib(beat, seat, dur, vowel = "a") {
    return this._push(beat, { type: "adlib", seat, dur, vowel });
  }

  // Encore commitment, editable mid-show.
  promise(beat, seat, note = "") {
    if (!["A", "B", "none"].includes(seat)) throw new Error(`bad promise seat ${seat}`);
    this.promiseSeat = seat === "none" ? null : seat;
    return this._push(beat, { type: "promise", seat, note });
  }

  encoreCall(beat) { return this._push(beat, { type: "encoreCall" }); }

  // ---- queries ----------------------------------------------------------

  _lastAt(beat, type) {
    let hit = null;
    for (const e of this.events) {
      if (e.beat > beat + 1e-9) break;
      if (e.type === type) hit = e;
    }
    return hit;
  }
  focusAt(beat) { const e = this._lastAt(beat, "focus"); return e ? e.seat : this.soloSeat; }
  micAt(beat) { const e = this._lastAt(beat, "mic"); return e ? e.owner : null; }
  promiseAt(beat) { const e = this._lastAt(beat, "promise"); return e ? (e.seat === "none" ? null : e.seat) : this.soloSeat; }

  faderOpenAt(beat, seat) {
    let live = false;
    for (const e of this.events) {
      if (e.beat > beat + 1e-9) break;
      if (e.seat !== seat) continue;
      if (e.type === "open" && e.ok) live = true;
      if (e.type === "close" && e.ok) live = false;
    }
    return live;
  }
}

// 0..1 gate per sample, short ramp so handoffs have a real shape.
export function faderGate(events, seat, grid, totalBeats, rampMs = 18) {
  const n = grid.sample(totalBeats);
  const out = new Float32Array(n);
  const points = [];
  for (const e of events) {
    if (e.seat !== seat) continue;
    if (e.type === "open" && e.ok) points.push([grid.sample(e.beat), 1]);
    if (e.type === "close" && e.ok) points.push([grid.sample(e.beat), 0]);
  }
  const step = 1 / Math.max(1, (rampMs / 1000) * grid.sampleRate);
  let p = 0, val = 0, target = 0;
  for (let i = 0; i < n; i++) {
    while (p < points.length && points[p][0] <= i) { target = points[p][1]; p++; }
    if (val < target) val = Math.min(target, val + step);
    else if (val > target) val = Math.max(target, val - step);
    out[i] = val;
  }
  return out;
}

// Which words each seat sings, from the chart + console decisions.
//   solo/callA -> solo seat; callB -> other seat; encore -> promise seat.
// Plus each seat's ad-libs. `source` records why a word is on a seat so the
// analyzer can tell chart words from grabs.
export function seatWords(console_, arr) {
  const bySeat = { A: [], B: [] };
  const solo = console_.soloSeat, other = otherSeat(solo);
  for (const w of arr.words) {
    let seat;
    if (w.role === "callB") seat = other;
    else if (w.role === "encore") seat = console_.promiseAt(w.beat) ?? solo;
    else seat = solo;
    bySeat[seat].push({ beat: w.beat, dur: w.dur, vowel: w.vowel, role: w.role, source: "chart" });
  }
  for (const e of console_.events) {
    if (e.type === "adlib") bySeat[e.seat].push({ beat: e.beat, dur: e.dur, vowel: e.vowel, role: "adlib", source: "adlib" });
  }
  return bySeat;
}
