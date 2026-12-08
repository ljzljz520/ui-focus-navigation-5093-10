// Songbook + stage program for the show.
//
// Beats are absolute from the first downbeat. bpm 100, 4/4.
//
// Two rehearsal arrangements share an identical opening (intro, solo verse,
// call-and-response) and differ ONLY in how long the outgoing host holds the
// song's final line:
//   short: final line is a 1.5-beat note, ends beat 25.5 (well before the
//          encore downbeat at 28)
//   long:  final line is a 6.4-beat held note, ends beat 30.4, i.e. it is
//          still ringing when the encore starts at 28
// The performance plays the long one. The encore body itself is identical in
// both arrangements, so any difference in outcome comes purely from the
// final-line length and the handoff decision.

export const BPM = 100;
export const BEATS_PER_BAR = 4;
export const SAMPLE_RATE = 16000;

export const ENCORE_BEAT = 28;

// Which rules the console enforces, per stage segment. A seat's fader may not
// open outside what the segment allows.
export const PROGRAM = {
  soloOnly: { start: 4, end: 16 },      // one lead only; the other must stay muted
  callResponse: { start: 16, end: 28 }, // either seat may lead; echoes are allowed
};

// word.role tells the analyzer who is *supposed* to lead:
//   solo / callA -> solo seat (A)
//   callB        -> the other seat (B)
//   encore       -> whoever the encore promise names at that beat
const W = (beat, dur, vowel, role) => ({ beat, dur, vowel, role });

function sharedChart() {
  return [
    W(4, 0.85, "a", "solo"), W(5, 0.85, "e", "solo"),
    W(6, 0.85, "o", "solo"), W(7, 0.85, "i", "solo"),
    W(12, 0.85, "a", "solo"), W(13, 0.85, "e", "solo"),
    W(14, 0.85, "o", "solo"), W(15, 0.85, "u", "solo"),
    W(16, 1.5, "a", "callA"), W(18, 1.5, "e", "callB"),
    W(20, 1.5, "o", "callA"), W(22, 1.5, "i", "callB"),
    W(28, 1.0, "u", "encore"), W(29, 1.0, "e", "encore"),
    W(30, 1.0, "o", "encore"), W(31, 1.0, "a", "encore"),
    W(32, 1.0, "i", "encore"), W(33, 1.0, "e", "encore"),
  ];
}

export function makeArrangement(kind) {
  if (kind !== "short" && kind !== "long") throw new Error(`unknown arrangement: ${kind}`);
  const holdDur = kind === "short" ? 1.5 : 6.4;
  const holdEnd = 24 + holdDur;
  const words = [
    ...sharedChart(),
    W(24, holdDur, "a", "callA"),   // the final line; its length is the only difference
  ].sort((a, b) => a.beat - b.beat);
  const totalBeats = 34;            // encore body fixed in both
  return {
    kind, totalBeats,
    bpm: BPM, beatsPerBar: BEATS_PER_BAR, sampleRate: SAMPLE_RATE,
    encoreBeat: ENCORE_BEAT,
    finalLine: { beat: 24, dur: holdDur, endsAt: holdEnd },
    sections: {
      intro: { start: 0, end: 4 },
      solo: { start: 4, end: 16 },
      callResponse: { start: 16, end: 28 },
      encore: { start: 28, end: totalBeats },
    },
    words,
  };
}

// The sealed band chart: where lyrics occur and the role they play. The
// analyzer compares the master against this, not against the pre-mix arrays.
export function bandChart(arr) {
  return arr.words.map((w) => ({ beat: w.beat, dur: w.dur, vowel: w.vowel, role: w.role }));
}

export function otherSeat(seat) { return seat === "A" ? "B" : "A"; }
