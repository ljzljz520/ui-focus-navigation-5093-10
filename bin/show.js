#!/usr/bin/env node
// CLI: node bin/show.js [run|rehearse|perform|verify] [--out DIR]
//
//   run (default)  rehearsals + performance + matrix + analysis
//   rehearse       the two paired rehearsals only
//   perform        one full performance + analysis
//   verify         re-hash the sealed master and band-side of a prior run

import path from "node:path";
import fs from "node:fs";
import { runAll, renderShow, analyzeShow } from "../src/runner.js";
import { renderMatrix } from "../src/counterfactual.js";
import { verifyMaster } from "../src/seal.js";
import { verifyBand } from "../src/band-seal.js";

function args(argv) {
  const a = { cmd: "run", out: "/tmp/encore-handoff" };
  for (let i = 0; i < argv.length; i++) {
    const v = argv[i];
    if (v === "--out") a.out = argv[++i];
    else if (!v.startsWith("-")) a.cmd = v;
  }
  return a;
}

async function main() {
  const a = args(process.argv.slice(2));
  const out = path.resolve(a.out);

  if (a.cmd === "run" || a.cmd === "all") {
    const r = runAll(out);
    for (const m of r.matrix) {
      const vm = verifyMaster(path.join(m.dir, "master.wav"));
      const vb = verifyBand(path.join(m.dir, "band-side.wav"));
      if (!vm.ok || !vb.ok) throw new Error(`matrix seal check failed: ${m.kind}-${m.strategy}`);
    }
    console.log(r.report);
    console.log(`artifacts: ${out}`);
  } else if (a.cmd === "rehearse") {
    fs.rmSync(out, { recursive: true, force: true });
    renderShow("short", out, "pre-open", 11, "rehearsals");
    renderShow("long", out, "pre-open", 12, "rehearsals");
    console.log(`rehearsals -> ${out}/rehearsals`);
  } else if (a.cmd === "perform") {
    const perf = renderShow("long", out, "pre-open", 13, "performance");
    const analysis = analyzeShow(perf);
    console.log(JSON.stringify(analysis.summary, null, 2));
    console.log(`performance -> ${perf.dir}`);
  } else if (a.cmd === "matrix") {
    renderMatrix(out);
    console.log(`matrix -> ${out}/variants`);
  } else if (a.cmd === "verify") {
    const m = path.join(out, "performance", "long-pre-open", "master.wav");
    const b = path.join(out, "performance", "long-pre-open", "band-side.wav");
    console.log(JSON.stringify({
      master: verifyMaster(m),
      band: verifyBand(b),
    }, null, 2));
  } else {
    console.error(`unknown command: ${a.cmd}`);
    process.exit(2);
  }
}

main().catch((e) => { console.error(e.stack || e); process.exit(1); });
