'use strict';
// Incremental FLV reader. FLV is the internal link between a channel's encoder and its
// senders: senders can join at any keyframe and timestamps can be rebased per sender.

class FlvParser {
  constructor(onTag) { this.onTag = onTag; this.chunks = []; this.len = 0; this.need = 13; this.head = null; this.started = false; }
  push(chunk) {
    this.chunks.push(chunk); this.len += chunk.length;
    while (this.len >= this.need) {
      const all = this.chunks.length === 1 ? this.chunks[0] : Buffer.concat(this.chunks, this.len);
      const part = all.subarray(0, this.need), rest = all.subarray(this.need);
      this.chunks = rest.length ? [rest] : []; this.len = rest.length;
      if (!this.started) {
        if (part.toString('latin1', 0, 3) !== 'FLV') throw new Error('Encoder output is not FLV');
        this.started = true; this.need = 11;
      } else if (!this.head) {
        this.head = Buffer.from(part); this.need = this.head.readUIntBE(1, 3) + 4;
      } else {
        const h = this.head; this.head = null; this.need = 11;
        const ts = (h.readUIntBE(4, 3) | (h[7] << 24)) >>> 0;
        this.onTag(classify(h[0] & 31, ts, Buffer.from(part.subarray(0, part.length - 4))));
      }
    }
  }
}

function classify(type, ts, body) {
  const t = { type, ts, body, key: false, header: false };
  if (type === 9 && body.length) {
    const b = body[0];
    if (b & 0x80) { t.header = (b & 15) === 0; t.key = !t.header && ((b >> 4) & 7) === 1; }
    else { t.header = body[1] === 0; t.key = !t.header && (b >> 4) === 1; }
  } else if (type === 8 && body.length) t.header = (body[0] >> 4) === 10 && body[1] === 0;
  return t;
}

const FLV_HEADER = Buffer.from([0x46, 0x4c, 0x56, 1, 5, 0, 0, 0, 9, 0, 0, 0, 0]);

function writeTag(type, ts, body) {
  const b = Buffer.allocUnsafe(15 + body.length);
  b[0] = type; b.writeUIntBE(body.length, 1, 3);
  b.writeUIntBE(ts & 0xffffff, 4, 3); b[7] = (ts >>> 24) & 255;
  b.writeUIntBE(0, 8, 3); body.copy(b, 11);
  b.writeUInt32BE(11 + body.length, 11 + body.length);
  return b;
}

module.exports = { FlvParser, FLV_HEADER, writeTag, classify };
