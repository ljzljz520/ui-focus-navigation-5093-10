// End-to-end run: rehearsals, performance, sealing, analysis, strategy matrix.
//
// OUT/
//   rehearsals/short|long/   full artifact set (see writeStems + seals)
//   performance/             full set + analysis.json
//   variants/<kind>-<strategy>/   the strategy × arrangement matrix
//   report.md
//
// All audio is written once. Masters and band-side files carry a sha256 seal
// and are opened with flag "wx" (fail if the file already exists), so nothing
// can be appended or rewritten after the fact.

import fs from "node:fs";
import path from "node:path";
import { buildShow } from "./show.js";
import { encodeWav } from "./wav.js";
import { sealMaster, verifyMaster } from "./seal.js";
import { sealBand, verifyBand } from "./band-seal.js";
import { makeArrangement, bandChart, BPM } from "./scripts.js";
import { makeShowConsole } from "./director.js";
import { analyze } from "./analyze.js";
import { renderMatrix } from "./counterfactual.js";

const DEFAULT_OUT = "/tmp/encore-handoff";

function ensureDir(p) { fs.mkdirSync(p, { recursive: true }); return p; }

const STEM = ["band", "monitor", "seatA", "seatB", "master"];
const STEM_FILE = { band: "band.wav", monitor: "monitor.wav", seatA: "seat-A.wav",
                    seatB: "seat-B.wav", master: "master.wav" };

// Writes every non-sealed stem and returns paths. The master is NOT written
// here; sealMaster writes it with flag "wx" so it can only ever exist once.
function writeStems(dir, build) {
  ensureDir(dir);
  const files = {};
  for (const k of STEM) files[k] = path.join(dir, STEM_FILE[k]);
  fs.writeFileSync(files.band, encodeWav([build.bandStem], build.sampleRate));
  fs.writeFileSync(files.monitor, encodeWav([build.monitor.L, build.monitor.R], build.sampleRate));
  fs.writeFileSync(files.seatA, encodeWav([build.seatStems.A.L, build.seatStems.A.R], build.sampleRate));
  fs.writeFileSync(files.seatB, encodeWav([build.seatStems.B.L, build.seatStems.B.R], build.sampleRate));
  return files;
}

function sealAll(dir, build, arr, extraNotes = []) {
  ensureDir(dir);
  const files = writeStems(dir, build);
  files.master = path.join(dir, STEM_FILE.master);
  const masterSeal = sealMaster(build, files.master);
  const bandSeal = sealBand({
    path: path.join(dir, "band-side.wav"), audio: build.bandStem,
    chart: bandChart(arr), beats: arr.totalBeats, bpm: BPM, sampleRate: build.sampleRate,
    notes: extraNotes,
  });
  fs.writeFileSync(path.join(dir, "events.json"), JSON.stringify(build.console.events, null, 2));
  return { dir, files, masterSeal, bandSeal };
}

export function renderShow(kind, outDir, strategy = "pre-open", bandSeed = 13, subdir = "shows") {
  const arr = makeArrangement(kind);
  const c = makeShowConsole({ preOpenEncore: strategy === "pre-open" });
  const build = buildShow(c, arr, { bandSeed });
  const dir = ensureDir(path.join(outDir, subdir, `${kind}-${strategy}`));
  const sealed = sealAll(dir, build, arr, [
    { atBeat: 24, text: `${kind} arrangement; final line ends ${arr.finalLine.endsAt}` },
    { atBeat: 28, text: `encore handoff strategy: ${strategy}` },
  ]);
  return { kind, strategy, arr, build, ...sealed };
}

export function analyzeShow(show) {
  const vb = verifyBand(path.join(show.dir, "band-side.wav"));
  if (!vb.ok) throw new Error("band seal failed: " + vb.reason);
  const vm = verifyMaster(show.files.master);
  if (!vm.ok) throw new Error("master seal failed: " + vm.reason);
  const analysis = analyze({
    masterPath: show.files.master, masterSeal: vm,
    bandPath: path.join(show.dir, "band-side.wav"), bandSeal: vb,
    logPath: path.join(show.dir, "events.json"), arr: show.arr,
  });
  fs.writeFileSync(path.join(show.dir, "analysis.json"), JSON.stringify(analysis, null, 2));
  return analysis;
}

export function runAll(outDir = DEFAULT_OUT) {
  fs.rmSync(outDir, { recursive: true, force: true });

  // The performance plays the LONG arrangement with the pre-open handoff.
  const perf = renderShow("long", outDir, "pre-open", 13, "performance");
  const performance = analyzeShow(perf);

  // Two rehearsals: identical opening, only the final-line length differs.
  const short = renderShow("short", outDir, "pre-open", 11, "rehearsals");
  const long = renderShow("long", outDir, "pre-open", 12, "rehearsals");
  const rehShort = analyzeShow(short);
  const rehLong = analyzeShow(long);

  // Strategy × arrangement matrix (4 sealed masters).
  const matrix = renderMatrix(outDir);
  const matrixAnalyses = matrix.map((v) => JSON.parse(fs.readFileSync(path.join(v.dir, "analysis.json"), "utf8")));

  const report = buildReport({ rehShort, rehLong, performance, matrix, matrixAnalyses });
  fs.writeFileSync(path.join(outDir, "report.md"), report);
  return { outDir, perf, short, long, performance, rehShort, rehLong, matrix, matrixAnalyses, report };
}

function buildReport({ rehShort, rehLong, performance, matrix, matrixAnalyses }) {
  const L = [];
  const p = (s = "") => L.push(s);
  p("# Encore Handoff — measured results");
  p();
  p("Everything below is computed from sealed artifacts only:");
  p("the audience master WAV, the sealed band-side recording + its chart,");
  p("and the console event log. The pre-mix arrays are never read by the analyzer.");
  p();
  p("## Rehearsals: same opening, different final-line length");
  p();
  p("| arrangement | final line ends | overlaps encore | missed words | overlap words |");
  p("|---|---|---|---|---|");
  for (const [name, a] of [["short", rehShort], ["long", rehLong]]) {
    p(`| ${name} | beat ${a.summary.finalLineEndsAt} | ${a.summary.finalLineOverlapsEncore} | ${a.summary.missedWords} | ${a.summary.overlapWords} |`);
  }
  p();
  p("## Strategy × arrangement matrix (4 sealed masters)");
  p();
  p("| arrangement | strategy | missed | grabs | tail overlap | staging mismatch |");
  p("|---|---|---|---|---|---|");
  for (const m of matrix) {
    const a = matrixAnalyses[matrix.indexOf(m)];
    p(`| ${m.kind} | ${m.strategy} | ${a.summary.missedWords} | ${a.summary.grabWords} | ${a.summary.tailOverlapWords} | ${a.summary.stagingDisagreements} |`);
  }
  p();
  p("## Performance (long + pre-open)");
  p();
  p(`- master sha256: \`${performance.sources.masterSha}\``);
  p(`- band-side sha256: \`${performance.sources.bandSha}\``);
  p(`- missed words: ${performance.summary.missedWords}`);
  p(`- overlap words: ${performance.summary.overlapWords} (tail ${performance.summary.tailOverlapWords}, grabs ${performance.summary.grabWords})`);
  p(`- masked grabs: ${performance.summary.maskedGrabs}`);
  p(`- rule violations: ${performance.summary.ruleViolations}`);
  p(`- staging disagreements: ${performance.summary.stagingDisagreements}`);
  p();
  p("### Missed words (master has no vocal energy at the chart onset)");
  if (!performance.missed.length) p("- none");
  for (const w of performance.missed) p(`- beat ${w.beat} (${w.role}) expected ${w.expectedLead}`);
  p();
  p("### Overlap words (both seats audible at the onset)");
  if (!performance.doubleLead.length) p("- none");
  for (const w of performance.grabbedWords) {
    p(`- beat ${w.beat} (${w.role}, expected ${w.expectedLead}) → ${w.kind}; A=${w.energyA} B=${w.energyB}`);
  }
  p();
  p("### Hand-to-hand window vs. what the master proves");
  if (!performance.handoffChecks.length) p("- no mic moves");
  for (const h of performance.handoffChecks) {
    p(`- mic→${h.stagingSays} at beat ${h.micChangeAt}: ${h.detail}`);
  }
  p();
  p("### Rule enforcement");
  if (!performance.violations.length) p("- no solo-only leaks reached the master");
  for (const v of performance.violations) p(`- beat ${v.beat}: ${v.kind} — ${v.detail}`);
  return L.join("\n") + "\n";
}
