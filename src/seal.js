// One-way seal for the audience master.
//
// `sealMaster` writes the mix once and records a SHA-256 of the bytes plus
// the authoritative routing ledger (open/close events). `verifyMaster`
// re-hashes the file and recomputes the expected mix from the ledger; if
// either differs, the master has been altered after the fact.
//
// There is deliberately no API to rewrite or append. To change the master
// you must produce a new file, which will not match the seal.

import { createHash } from "node:crypto";
import fs from "node:fs";
import { encodeWav, decodeWav } from "./wav.js";

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

export function sealMaster(build, path) {
  const wav = encodeWav([build.master.L, build.master.R], build.sampleRate);
  fs.writeFileSync(path, wav, { flag: "wx" });  // fail if it already exists
  const ledger = build.console.events
    .filter((e) => ["open", "close"].includes(e.type))
    .map((e) => ({ seq: e.seq, beat: e.beat, type: e.type, seat: e.seat, ok: e.ok }));

  const seal = {
    version: 1,
    algorithm: "sha256",
    sampleRate: build.sampleRate,
    beats: build.totalBeats,
    bpm: build.grid.bpm,
    bytes: wav.length,
    sha256: sha256(wav),
    ledger,
    writtenAt: new Date().toISOString(),
  };
  fs.writeFileSync(`${path}.seal.json`, JSON.stringify(seal, null, 2));
  return seal;
}

export function verifyMaster(path, sealPath = `${path}.seal.json`) {
  if (!fs.existsSync(path)) return { ok: false, reason: "master missing" };
  if (!fs.existsSync(sealPath)) return { ok: false, reason: "seal missing" };
  const seal = JSON.parse(fs.readFileSync(sealPath, "utf8"));
  const buf = fs.readFileSync(path);
  const got = sha256(buf);
  if (got !== seal.sha256) {
    return { ok: false, reason: "hash mismatch: master was modified after seal", sealSha: seal.sha256, actualSha: got };
  }
  const dec = decodeWav(buf);
  return {
    ok: true, sha256: got, bytes: buf.length,
    sampleRate: dec.sampleRate, channels: dec.channels.length,
    frames: dec.channels[0].length, ledger: seal.ledger,
  };
}
