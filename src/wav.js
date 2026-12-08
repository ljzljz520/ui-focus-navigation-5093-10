// Minimal PCM16 WAV read/write. Mono or multichannel, 16-bit little-endian.
// Float samples are expected in [-1, 1] and are clipped on encode.

export function encodeWav(channels, sampleRate) {
  const nch = channels.length;
  if (nch === 0) throw new Error("encodeWav: no channels");
  const n = channels[0].length;
  for (const c of channels) if (c.length !== n) throw new Error("encodeWav: channel length mismatch");
  const dataBytes = n * nch * 2;
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write("RIFF", 0, "ascii");
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write("WAVE", 8, "ascii");
  buf.write("fmt ", 12, "ascii");
  buf.writeUInt32LE(16, 16);           // fmt chunk size
  buf.writeUInt16LE(1, 20);            // PCM
  buf.writeUInt16LE(nch, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * nch * 2, 28); // byte rate
  buf.writeUInt16LE(nch * 2, 32);      // block align
  buf.writeUInt16LE(16, 34);           // bits per sample
  buf.write("data", 36, "ascii");
  buf.writeUInt32LE(dataBytes, 40);
  let o = 44;
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < nch; c++) {
      const v = Math.max(-1, Math.min(1, channels[c][i]));
      buf.writeInt16LE(Math.round(v * 32767), o);
      o += 2;
    }
  }
  return buf;
}

export function decodeWav(buf) {
  if (buf.toString("ascii", 0, 4) !== "RIFF") throw new Error("decodeWav: not RIFF");
  if (buf.toString("ascii", 8, 12) !== "WAVE") throw new Error("decodeWav: not WAVE");
  let pos = 12, fmt = null, dataOff = -1, dataLen = 0;
  while (pos + 8 <= buf.length) {
    const id = buf.toString("ascii", pos, pos + 4);
    const size = buf.readUInt32LE(pos + 4);
    if (id === "fmt ") {
      fmt = {
        format: buf.readUInt16LE(pos + 8),
        channels: buf.readUInt16LE(pos + 10),
        sampleRate: buf.readUInt32LE(pos + 12),
        bits: buf.readUInt16LE(pos + 22),
      };
    } else if (id === "data") {
      dataOff = pos + 8;
      dataLen = size;
      break;
    }
    pos += 8 + size + (size & 1);
  }
  if (!fmt || dataOff < 0) throw new Error("decodeWav: missing fmt/data");
  if (fmt.format !== 1 || fmt.bits !== 16) throw new Error("decodeWav: only PCM16 supported");
  const n = Math.floor(dataLen / (fmt.channels * 2));
  const channels = Array.from({ length: fmt.channels }, () => new Float32Array(n));
  let o = dataOff;
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < fmt.channels; c++) {
      channels[c][i] = buf.readInt16LE(o) / 32768;
      o += 2;
    }
  }
  return { sampleRate: fmt.sampleRate, channels, bits: 16 };
}
