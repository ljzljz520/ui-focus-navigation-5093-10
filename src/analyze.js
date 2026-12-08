// Analyze the performance from what an outside listener could actually hold:
//   - the sealed audience master WAV  (hash-checked)
//   - the sealed band-side recording + its chart (hash-checked)
//   - the console event log           (staging claims: focus / mic / promise)
//   - the program rules and arrangement section map
//
// We derive:
//   1. Per-seat vocal energy recovered from the master by stereo algebra,
//      because the band is mono (cancels in L-R) and the seats sit at fixed
//      opposite pans.
//   2. For every chart word (at its exact onset, half-beats included) which
//      seat actually led in the master, and how loud each seat was.
//   3. Missed beats: chart words that produced no vocal energy in the master.
//   4. Double-lead (抢唱): chart words where both seats carried voice - i.e.
//      one seat's line overlapped the other's.
//   5. Staging vs. truth: the hand-to-hand window (mic/focus/promise) at each
//      word vs. the master's real lead. The log is a claim; the master is the
//      witness. Mismatches are the "who really led" list.
//   6. Rule violations: a non-solo seat audible during solo-only beats.
//
// Everything below reads only the WAVs and the log; the pre-mix source arrays
// are never consulted.

import fs from "node:fs";
import { decodeWav } from "./wav.js";
import { Grid } from "./grid.js";
import { PAN } from "./show.js";
import { PROGRAM, otherSeat } from "./scripts.js";

const rms = (arr, s, e) => {
  let acc = 0;
  for (let i = s; i < e; i++) acc += arr[i] * arr[i];
  return Math.sqrt(acc / Math.max(1, e - s));
};

// L = B + s*a + l*b ; R = B + l*a + s*b  (mono band B, pans s/l)
// => sum = dL+dR = (s+l)(a+b); diff=(dL-dR)/(s-l) = a-b
export function recoverSeats(master, bandMono, pan = PAN) {
  const L = master.channels[0], R = master.channels[1];
  const n = Math.min(L.length, R.length, bandMono.length);
  const A = new Float32Array(n), B = new Float32Array(n);
  const sp = pan.strong + pan.leak, dp = pan.strong - pan.leak;
  for (let i = 0; i < n; i++) {
    const dL = L[i] - bandMono[i];
    const dR = R[i] - bandMono[i];
    const sum = (dL + dR) / sp;
    const diff = (dL - dR) / dp;
    A[i] = (sum + diff) / 2;
    B[i] = (sum - diff) / 2;
  }
  return { A, B, n };
}

const ONSET_WIN = 0.16;
const LEAD_RATIO = 1.7;
const FLOOR = 4e-3;

function lastAt(events, beat, type) {
  let hit = null;
  for (const e of events) { if (e.beat > beat + 1e-9) break; if (e.type === type) hit = e; }
  return hit;
}
const focusAt = (ev, b) => { const e = lastAt(ev, b, "focus"); return e ? e.seat : "A"; };
const micAt = (ev, b) => { const e = lastAt(ev, b, "mic"); return e ? e.owner : null; };
const promiseAt = (ev, b) => { const e = lastAt(ev, b, "promise"); return e ? (e.seat === "none" ? null : e.seat) : "A"; };

function segmentAt(beat) {
  for (const [name, s] of Object.entries(PROGRAM)) if (beat >= s.start - 1e-9 && beat < s.end - 1e-9) return name;
  return "free";
}

export function analyze({ masterPath, masterSeal, bandPath, bandSeal, logPath, arr,
                          soloSeat = "A" }) {
  const master = decodeWav(fs.readFileSync(masterPath));
  const band = decodeWav(fs.readFileSync(bandPath));
  if (band.channels.length !== 1) throw new Error("band side must be mono");
  const events = JSON.parse(fs.readFileSync(logPath, "utf8"));
  const grid = new Grid({ bpm: arr.bpm, beatsPerBar: arr.beatsPerBar, sampleRate: master.sampleRate });
  const seats = recoverSeats(master, band.channels[0]);

  const window = (beat) => {
    const s = Math.max(0, grid.sample(beat));
    const e = Math.min(seats.n, s + Math.round(grid.sec(ONSET_WIN) * grid.sampleRate));
    return { ea: rms(seats.A, s, e), eb: rms(seats.B, s, e) };
  };
  const classify = (ea, eb) => {
    if (Math.max(ea, eb) <= FLOOR) return null;
    if (ea >= eb * LEAD_RATIO) return "A";
    if (eb >= ea * LEAD_RATIO) return "B";
    return "both";
  };

  // ---- per chart word ---------------------------------------------------
  const solo = soloSeat, other = otherSeat(solo);
  const words = bandSeal.chart.map((c, i) => {
    const { ea, eb } = window(c.beat);
    const lead = classify(ea, eb);
    const mic = micAt(events, c.beat);
    const focus = focusAt(events, c.beat);
    const promise = promiseAt(events, c.beat);
    const expected = c.role === "callB" ? other
                   : c.role === "encore" ? (promise ?? solo)
                   : solo;
    const honest = lead === expected;
    const overlap = lead === "both";
    return {
      i, beat: c.beat, dur: c.dur, role: c.role,
      expectedLead: expected, masterLead: lead,
      energyA: +ea.toFixed(5), energyB: +eb.toFixed(5),
      missed: lead === null, overlap, honest,
      staging: { focus, mic, promise },
      stagingAgrees: (c.role === "encore" ? promise : mic) === lead,
    };
  });

  const missed = words.filter((w) => w.missed);
  const doubleLead = words.filter((w) => w.overlap);
  // Two kinds of overlap, told apart by the log (the master alone cannot):
  //   - adlib grab (抢唱): a console `adlib` from the non-written seat lands on
  //     this word. The seat sang a line that wasn't theirs.
  //   - tail overlap: both faders were open over the word's onset because one
  //     seat was pre-opened before the other finished. Nobody grabbed; the
  //     mix just briefly had two voices. This is what "early open catches the
  //     beat but can crowd the old person's phrase-end" sounds like.
  const adlibs = events.filter((e) => e.type === "adlib");
  const grabbedWords = doubleLead.map((w) => {
    const intruder = w.expectedLead === "A" ? "B" : "A";
    const grab = adlibs.find((e) => e.seat === intruder
      && e.beat >= w.beat - 2.5 && e.beat < w.beat + w.dur + 1e-9);
    const intruderE = intruder === "A" ? w.energyA : w.energyB;
    const expectedE = w.expectedLead === "A" ? w.energyA : w.energyB;
    return {
      ...w, intruder, intruderE, expectedE,
      kind: grab ? "grab" : "tail-overlap",
      grabAt: grab?.beat ?? null,
      masking: Boolean(grab) && expectedE < intruderE * LEAD_RATIO && expectedE > FLOOR,
    };
  });

  // ---- staging vs. truth (the hand-to-hand window) ---------------------
  const handoffChecks = events
    .filter((e) => e.type === "mic")
    .map((e) => {
      const w = words.find((x) => x.beat >= e.beat - 1e-9 && x.beat < e.beat + 1 + 1e-9)
        ?? words.reduce((b, x) => (Math.abs(x.beat - e.beat) < Math.abs(b.beat - e.beat) ? x : b), words[0]);
      return {
        micChangeAt: e.beat, stagingSays: e.owner,
        nearestWordBeat: w?.beat ?? null,
        masterLead: w?.masterLead ?? null,
        agrees: w ? w.masterLead === e.owner : false,
        detail: w && w.masterLead !== e.owner
          ? `staging said ${e.owner} had the mic, master shows ${w.masterLead ?? "silence"} leading at beat ${w.beat}`
          : "staging claim matched audible lead",
      };
    });

  // ---- rule violations (audible, not logged) ---------------------------
  const violations = [];
  for (const w of words) {
    if (segmentAt(w.beat) !== "soloOnly") continue;
    const otherE = other === "A" ? w.energyA : w.energyB;
    if (otherE > FLOOR) violations.push({ beat: w.beat, kind: "soloOnly:other-seat-audible",
      detail: `${other} is audible during a solo-only beat owned by ${solo}` });
  }

  // ---- the handoff's cost vs. waiting for silence (see compare.js) ----
  // For each word the master missed, did the console believe a fader was
  // open on some seat? If yes, "open but silent" points at a seat chosen too
  // late or muted; if no, it is a routing gap.
  const silentWhileClaimed = missed.filter((w) => (w.staging.mic ?? w.staging.promise) !== null)
    .map((w) => ({ beat: w.beat, claimed: w.staging.mic ?? w.staging.promise }));

  const finalLine = words.find((w) => w.role === "callA" && w.beat === arr.finalLine.beat);
  const encoreOnFinalLineTail = arr.finalLine.endsAt > arr.encoreBeat;

  return {
    sampleRate: master.sampleRate, totalBeats: arr.totalBeats, arrKind: arr.kind,
    sources: { masterSha: masterSeal?.sha256 ?? null, bandSha: bandSeal?.sha256 ?? null },
    words, missed, doubleLead, grabbedWords, handoffChecks, violations, silentWhileClaimed,
    summary: {
      missedWords: missed.length,
      overlapWords: doubleLead.length,
      grabWords: grabbedWords.filter((g) => g.kind === "grab").length,
      tailOverlapWords: grabbedWords.filter((g) => g.kind === "tail-overlap").length,
      maskedGrabs: grabbedWords.filter((g) => g.masking).length,
      ruleViolations: violations.length,
      stagingDisagreements: handoffChecks.filter((h) => !h.agrees).length,
      finalLineEndsAt: arr.finalLine.endsAt,
      finalLineOverlapsEncore: encoreOnFinalLineTail,
      finalLineResult: finalLine ? { masterLead: finalLine.masterLead, honest: finalLine.honest } : null,
    },
  };
}
