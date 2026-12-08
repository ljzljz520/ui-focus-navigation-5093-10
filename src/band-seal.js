// Sealed band-side recording.
//
// The band's own side capture (`band-side.wav`) is their raw mic feed, not
// the audience master. It never contains a host vocal. We hash it and record
// the chart the musicians played, so later the master analysis can be checked
// against a source the console cannot rewrite.
//
// Band notes: the performers' hand-written count-ins / cues, which name
// which seat takes a phrase in the arrangement that was actually played. Some
// notes deliberately disagree with the console's belief; that is the point.

import { createHash } from "node:crypto";
import fs from "node:fs";
import { encodeWav, decodeWav } from "./wav.js";

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

export function sealBand({ path, audio, chart, beats, bpm, sampleRate, notes }) {
  const wav = encodeWav([audio], sampleRate);
  fs.writeFileSync(path, wav, { flag: "wx" });
  const seal = {
    version: 1, source: "band-side",
    sampleRate, beats, bpm, bytes: wav.length,
    sha256: sha256(wav), chart,
    notes,
    sealedAt: new Date().toISOString(),
  };
  fs.writeFileSync(`${path}.seal.json`, JSON.stringify(seal, null, 2));
  return seal;
}

export function verifyBand(path, sealPath = `${path}.seal.json`) {
  if (!fs.existsSync(path) || !fs.existsSync(sealPath)) return { ok: false, reason: "band seal incomplete" };
  const seal = JSON.parse(fs.readFileSync(sealPath, "utf8"));
  const buf = fs.readFileSync(path);
  const got = sha256(buf);
  if (got !== seal.sha256) return { ok: false, reason: "band recording modified after seal", sealSha: seal.sha256, actualSha: got };
  const dec = decodeWav(buf);
  return { ok: true, sha256: got, frames: dec.channels[0].length, sampleRate: dec.sampleRate, chart: seal.chart, notes: seal.notes };
}
