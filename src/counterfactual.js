// Strategy × arrangement matrix.
//
// The two rehearsal arrangements differ only in how long the outgoing host
// holds the final line. Two handoff strategies are applied to each:
//   pre-open      open the incoming fader before the outgoing line ends
//   silence-first wait until the outgoing seat is fully silent, then open
//
// Four sealed masters. Comparing missed words vs. overlap words across the
// four is the numeric answer to "pre-open catches the beat but crowds the
// tail / waiting for silence loses the chorus".

import fs from "node:fs";
import path from "node:path";
import { buildShow } from "./show.js";
import { encodeWav } from "./wav.js";
import { sealMaster } from "./seal.js";
import { sealBand } from "./band-seal.js";
import { makeArrangement, bandChart, BPM } from "./scripts.js";
import { makeShowConsole } from "./director.js";
import { analyze } from "./analyze.js";

export function renderVariant(outDir, kind, strategy, seed) {
  const arr = makeArrangement(kind);
  const c = makeShowConsole({ preOpenEncore: strategy === "pre-open" });
  const build = buildShow(c, arr, { bandSeed: seed });
  const dir = path.join(outDir, "variants", `${kind}-${strategy}`);
  fs.mkdirSync(dir, { recursive: true });

  const files = {
    band: path.join(dir, "band.wav"),
    monitor: path.join(dir, "monitor.wav"),
    seatA: path.join(dir, "seat-A.wav"),
    seatB: path.join(dir, "seat-B.wav"),
    master: path.join(dir, "master.wav"),
  };
  fs.writeFileSync(files.band, encodeWav([build.bandStem], build.sampleRate));
  fs.writeFileSync(files.monitor, encodeWav([build.monitor.L, build.monitor.R], build.sampleRate));
  fs.writeFileSync(files.seatA, encodeWav([build.seatStems.A.L, build.seatStems.A.R], build.sampleRate));
  fs.writeFileSync(files.seatB, encodeWav([build.seatStems.B.L, build.seatStems.B.R], build.sampleRate));
  const masterSeal = sealMaster(build, files.master);

  const bandSeal = sealBand({
    path: path.join(dir, "band-side.wav"), audio: build.bandStem,
    chart: bandChart(arr), beats: arr.totalBeats, bpm: BPM, sampleRate: build.sampleRate,
    notes: [
      { atBeat: 24, text: `${kind} arrangement: final line ends ${arr.finalLine.endsAt}` },
      { atBeat: 28, text: `handoff strategy: ${strategy}` },
    ],
  });
  fs.writeFileSync(path.join(dir, "events.json"), JSON.stringify(c.events, null, 2));

  const analysis = analyze({
    masterPath: files.master, masterSeal,
    bandPath: path.join(dir, "band-side.wav"), bandSeal: { ...bandSeal },
    logPath: path.join(dir, "events.json"), arr,
  });
  analysis.masterSeal = masterSeal;
  fs.writeFileSync(path.join(dir, "analysis.json"), JSON.stringify(analysis, null, 2));
  return { kind, strategy, dir, files, arr, analysis, masterSeal };
}

export function renderMatrix(outDir) {
  const seed = { short: 31, long: 32 };
  const out = [];
  for (const kind of ["short", "long"]) {
    for (const strategy of ["pre-open", "silence-first"]) {
      out.push(renderVariant(outDir, kind, strategy, seed[kind]));
    }
  }
  return out;
}
