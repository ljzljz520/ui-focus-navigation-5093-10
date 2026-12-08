// The operator script: two hosts on one keyboard deciding, in real time,
// when to hand over. Each call maps to a line in the brief:
//
//   focusSeat   only prepares the NEXT person; opens nothing
//   moveMic     the hand-to-hand staging window; a claim, not audio
//   open/close  what the room actually hears (routed into the master)
//   promise     the encore commitment, editable mid-show
//
// One script drives both rehearsal arrangements. The arrangement only changes
// how long A holds the final line; the console decisions are identical. That
// is the point of the paired rehearsals: same moves, different tail length,
// and the analysis shows whether the handoff survived the tail.

import { Console } from "./console.js";
import { ENCORE_BEAT } from "./scripts.js";

export function makeShowConsole({ soloSeat = "A", preOpenEncore = true } = {}) {
  const c = new Console({ soloSeat });

  // Opening: A carries the solo verse.
  c.focusSeat(3, "A");
  c.moveMic(3, "A");
  c.openFader(3, "A");

  // B is told to be ready, but keyboard focus stays on A: no audio change.
  c.focusSeat(11.5, "B");

  // B tries to open inside the solo-only window. The console rejects it; the
  // attempt is logged so the analysis can confirm nothing leaked into the master.
  c.openFader(14, "B");

  // Call-and-response: strict A/B/A/B. Focus returns to A for the shared long
  // line that closes the section. Because the shared keyboard only actuates
  // the focused seat, B's fader cannot open while focus sits on A - the brief's
  // "focus is just readiness, not the mic". So focus moves to B first, then B
  // opens; it moves back to A before A's final phrase and stays there.
  c.focusSeat(15.5, "B");
  c.openFader(17.5, "B");          // B's first echo at 18
  c.closeFader(23.4, "B");         // B out just before A's final phrase (24)
  c.focusSeat(23.5, "A");
  c.moveMic(23.6, "A");

  // Encore. At beat 28 the audience calls it. In the LONG arrangement A is
  // still inside the final phrase (ends 30.4); in the SHORT one A already
  // released it at 25.5. B is promised the encore.
  c.encoreCall(27.6);
  c.promise(27.8, "B", "B takes the encore");
  c.focusSeat(27.8, "B");
  c.moveMic(27.8, "B");

  if (preOpenEncore) {
    // Pre-open: catch the pickup and the downbeat instead of waiting for A
    // to fully release. A stays routed until its own line is over.
    c.openFader(27.8, "B");
    c.closeFader(30.4, "A");        // A closes exactly when its final line ends
  } else {
    // Silence-first: hold B closed until A has fully released (A's final line
    // ends 30.4). Only then open B. No pre-open, no ad-lib from B.
    c.closeFader(30.4, "A");
    c.openFader(30.6, "B");
  }

  if (preOpenEncore) {
    // Mid-encore the game window flips the promise back to A; B keeps the
    // upper note it already started as an ad-lib (a grab).
    c.promise(31.2, "A", "switch back for the tag");
    c.focusSeat(31.2, "A");
    c.openFader(31.3, "A");
    c.adlib(31.6, "B", 1.0, "a");
    c.closeFader(33.4, "B");
    c.closeFader(34.0, "A");
  } else {
    // Without the pre-open the whole encore is B's; no tag flip.
    c.closeFader(34.0, "B");
  }
  return c;
}
