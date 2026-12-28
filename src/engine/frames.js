'use strict';
// Raw YUV 4:2:0 (BT.709, limited range) frame helpers: pooling, sprites, blending, preview.

class FramePool {
  constructor(size, max = 64) { this.size = size; this.max = max; this.free = []; }
  get() { return this.free.pop() || Buffer.allocUnsafeSlow(this.size); }
  put(b) { if (b && b.length === this.size && this.free.length < this.max) this.free.push(b); }
}

const frameSize = (w, h) => w * h * 3 / 2;

function blackFrame(w, h) {
  const b = Buffer.allocUnsafeSlow(frameSize(w, h));
  b.fill(16, 0, w * h);
  b.fill(128, w * h);
  return b;
}

// RGBA (straight alpha) -> YUVA planes. w and h must be even.
function makeSprite(rgba, w, h) {
  if ((w | h) & 1) throw new Error('Sprite size must be even');
  if (rgba.length < w * h * 4) throw new Error('Sprite data too short');
  const cw = w >> 1, ch = h >> 1;
  const y = new Uint8Array(w * h), a = new Uint8Array(w * h);
  const u = new Uint8Array(cw * ch), v = new Uint8Array(cw * ch), ca = new Uint8Array(cw * ch);
  // First and last non-transparent pixel of each row, so blending skips empty areas.
  const from = new Int32Array(h).fill(w), to = new Int32Array(h);
  for (let j = 0, p = 0, i = 0; j < h; j++) {
    for (let x = 0; x < w; x++, p += 4, i++) {
      const al = rgba[p + 3];
      a[i] = al;
      if (!al) continue;
      if (x < from[j]) from[j] = x;
      to[j] = x + 1;
      y[i] = 16.5 + 0.18259 * rgba[p] + 0.61423 * rgba[p + 1] + 0.06201 * rgba[p + 2];
    }
  }
  for (let j = 0; j < ch; j++) {
    for (let x = 0; x < cw; x++) {
      const p0 = (j * 2 * w + x * 2) * 4, p1 = p0 + w * 4;
      const a0 = rgba[p0 + 3], a1 = rgba[p0 + 7], a2 = rgba[p1 + 3], a3 = rgba[p1 + 7];
      const s = a0 + a1 + a2 + a3;
      if (!s) continue;
      const r = (rgba[p0] * a0 + rgba[p0 + 4] * a1 + rgba[p1] * a2 + rgba[p1 + 4] * a3) / s;
      const g = (rgba[p0 + 1] * a0 + rgba[p0 + 5] * a1 + rgba[p1 + 1] * a2 + rgba[p1 + 5] * a3) / s;
      const b = (rgba[p0 + 2] * a0 + rgba[p0 + 6] * a1 + rgba[p1 + 2] * a2 + rgba[p1 + 6] * a3) / s;
      const i = j * cw + x;
      u[i] = 128.5 - 0.10064 * r - 0.33857 * g + 0.43922 * b;
      v[i] = 128.5 + 0.43922 * r - 0.39894 * g - 0.04027 * b;
      ca[i] = (s + 2) >> 2;
    }
  }
  return { w, h, y, a, u, v, ca, from, to };
}

function blendPlane(dst, base, stride, src, alpha, sw, x0, x1, y0, y1, dx, dy, op, from, to, half) {
  for (let j = y0; j < y1; j++) {
    const sj = j - dy;
    let s0 = x0 - dx, s1 = x1 - dx;
    let f, t;
    if (half) {
      const r = sj * 2;
      f = Math.min(from[r], from[r + 1]) >> 1;
      t = (Math.max(to[r], to[r + 1]) + 1) >> 1;
    } else { f = from[sj]; t = to[sj]; }
    if (f > s0) s0 = f;
    if (t < s1) s1 = t;
    let s = sj * sw + s0, d = base + j * stride + dx + s0;
    for (let n = s1 - s0; n > 0; n--, s++, d++) {
      const al = alpha[s];
      if (!al) continue;
      const k = (al + (al >> 7)) * op >> 8;        // 0..256
      const c = dst[d];
      dst[d] = c + (((src[s] - c) * k + 128) >> 8);
    }
  }
}

// Blend a sprite at (dx, dy), limited to the clip rectangle and the frame.
function blendSprite(frame, W, H, sp, dx, dy, opacity = 1, clip = null) {
  const op = Math.max(0, Math.min(256, Math.round(opacity * 256)));
  if (!op) return;
  dx |= 0; dy = (dy >> 1) << 1;
  let x0 = Math.max(0, dx), y0 = Math.max(0, dy);
  let x1 = Math.min(W, dx + sp.w), y1 = Math.min(H, dy + sp.h);
  if (clip) {
    x0 = Math.max(x0, clip.x); y0 = Math.max(y0, clip.y);
    x1 = Math.min(x1, clip.x + clip.w); y1 = Math.min(y1, clip.y + clip.h);
  }
  if (x0 >= x1 || y0 >= y1) return;
  blendPlane(frame, 0, W, sp.y, sp.a, sp.w, x0, x1, y0, y1, dx, dy, op, sp.from, sp.to, false);
  const cw = W >> 1, cdx = dx >> 1, cdy = dy >> 1, scw = sp.w >> 1;
  const cx0 = Math.max(x0 >> 1, cdx), cx1 = Math.min((x1 + 1) >> 1, cdx + scw, cw);
  const cy0 = Math.max(y0 >> 1, cdy), cy1 = Math.min((y1 + 1) >> 1, cdy + (sp.h >> 1), H >> 1);
  const uBase = W * H, vBase = uBase + cw * (H >> 1);
  blendPlane(frame, uBase, cw, sp.u, sp.ca, scw, cx0, cx1, cy0, cy1, cdx, cdy, op, sp.from, sp.to, true);
  blendPlane(frame, vBase, cw, sp.v, sp.ca, scw, cx0, cx1, cy0, cy1, cdx, cdy, op, sp.from, sp.to, true);
}

// Endless crawl. `pos` is how many pixels have travelled since the crawl started.
function blendTicker(frame, W, H, sp, clip, pos, gap, opacity, rightward) {
  const period = sp.w + gap;
  const p = Math.floor(pos) - clip.w;               // <0 while the text is still entering
  for (let k = Math.max(0, Math.floor(p / period)); ; k++) {
    const lead = p - k * period;
    if (lead < -clip.w) break;
    const x = rightward ? clip.x + clip.w - sp.w + lead : clip.x - lead;
    blendSprite(frame, W, H, sp, x, clip.y, opacity, clip);
  }
}

// Small RGBA picture for the control window.
function previewRGBA(frame, W, H, pw, ph) {
  const out = new Uint8ClampedArray(pw * ph * 4);
  const cw = W >> 1, uB = W * H, vB = uB + cw * (H >> 1);
  for (let j = 0, o = 0; j < ph; j++) {
    const sy = (j * H / ph) | 0, row = sy * W, crow = (sy >> 1) * cw;
    for (let i = 0; i < pw; i++, o += 4) {
      const sx = (i * W / pw) | 0;
      const y = 1.16438 * (frame[row + sx] - 16);
      const u = frame[uB + crow + (sx >> 1)] - 128, v = frame[vB + crow + (sx >> 1)] - 128;
      out[o] = y + 1.79274 * v;
      out[o + 1] = y - 0.21325 * u - 0.53291 * v;
      out[o + 2] = y + 2.1124 * u;
      out[o + 3] = 255;
    }
  }
  return out;
}

// UYVY -> I420 with aspect-preserving bilinear luma scaling (used for NDI input).
function uyvyToI420(src, stride, sw, sh, out, W, H) {
  const cw = W >> 1, uB = W * H, vB = uB + cw * (H >> 1);
  if (sw === W && sh === H) {
    for (let j = 0; j < H; j++) {
      let s = j * stride, d = j * W;
      for (let i = 0; i < W; i++, s += 2) out[d++] = src[s + 1];
      if (!(j & 1)) {
        let c = (j >> 1) * cw; s = j * stride;
        for (let i = 0; i < cw; i++, s += 4, c++) { out[uB + c] = src[s]; out[vB + c] = src[s + 2]; }
      }
    }
    return;
  }
  const k = Math.min(W / sw, H / sh);
  const dw = Math.round(sw * k / 2) * 2, dh = Math.round(sh * k / 2) * 2;
  const ox = ((W - dw) >> 2) * 2, oy = ((H - dh) >> 2) * 2;
  out.fill(16, 0, uB); out.fill(128, uB, uB + 2 * cw * (H >> 1));
  const xi = new Int32Array(dw), xf = new Int32Array(dw);
  for (let i = 0; i < dw; i++) {
    const x = Math.max(0, Math.min(sw - 1.001, (i + 0.5) * sw / dw - 0.5));
    xi[i] = x | 0; xf[i] = (x - xi[i]) * 256;
  }
  for (let j = 0; j < dh; j++) {
    const y = Math.max(0, Math.min(sh - 1.001, (j + 0.5) * sh / dh - 0.5)), yi = y | 0, yf = ((y - yi) * 256) | 0;
    const r0 = yi * stride + 1, r1 = r0 + stride;
    let d = (oy + j) * W + ox;
    for (let i = 0; i < dw; i++) {
      const a = xi[i] * 2, f = xf[i];
      const t = src[r0 + a] * (256 - f) + src[r0 + a + 2] * f;
      const b = src[r1 + a] * (256 - f) + src[r1 + a + 2] * f;
      out[d++] = (t * (256 - yf) + b * yf + 32768) >> 16;
    }
  }
  for (let j = 0; j < dh >> 1; j++) {
    const r = Math.min(sh - 1, ((j * 2 + 1) * sh / dh) | 0) * stride;
    let c = ((oy >> 1) + j) * cw + (ox >> 1);
    for (let i = 0; i < dw >> 1; i++, c++) {
      const s = r + (((i * 2 + 1) * sw / dw) >> 1) * 4;
      out[uB + c] = src[s]; out[vB + c] = src[s + 2];
    }
  }
}

// Small RGBA picture straight from UYVY (NDI input on standby).
function uyvyThumb(src, stride, sw, sh, pw, ph) {
  const out = new Uint8ClampedArray(pw * ph * 4);
  for (let j = 0, o = 0; j < ph; j++) {
    const row = ((j * sh / ph) | 0) * stride;
    for (let i = 0; i < pw; i++, o += 4) {
      const x = (i * sw / pw) | 0, p = row + (x >> 1) * 4;
      const y = 1.16438 * (src[p + 1 + (x & 1) * 2] - 16), u = src[p] - 128, v = src[p + 2] - 128;
      out[o] = y + 1.79274 * v; out[o + 1] = y - 0.21325 * u - 0.53291 * v; out[o + 2] = y + 2.1124 * u; out[o + 3] = 255;
    }
  }
  return out;
}

module.exports = { uyvyThumb, FramePool, frameSize, blackFrame, makeSprite, blendSprite, blendTicker, previewRGBA, uyvyToI420 };
