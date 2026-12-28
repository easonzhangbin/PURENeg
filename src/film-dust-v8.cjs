'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { heal } = require('../vendor/film-dust/engine/heal');
const { medianOf } = require('../vendor/film-dust/engine/regions');
const { id: modelID } = require('../vendor/film-dust-v8/dust-model.json');

// The model sees the same 16-bit samples as the existing detector. It never writes
// to the input image. Preserve the standalone engine when Core ML is unavailable.
async function predict(colors, W, H, C, polarity, signal) {
  if (process.platform !== 'darwin') return null;
  const { runImageCodec } = require('./image-codec.cjs');
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pureneg-v8-'));
  try {
    const output = path.join(dir, 'confidence.u8');
    await runImageCodec(['dustmap', polarity, output, String(W), String(H), String(C)], signal,
      Buffer.from(colors.buffer, colors.byteOffset, colors.byteLength));
    const data = await fs.readFile(output, { signal });
    return data.length === W * H ? data : null;
  } catch (error) {
    if (error.name === 'AbortError' || signal?.aborted) throw error;
    return null;
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

// Supplement compact dust only. Long tracks go through PURE Neg's fibre tracer.
// Grow a confident centre into its connected weaker rim. Do not repaint pixels
// that the main detector or a previous repair already owns.
async function repairDust({ original, repaired, W, H, C, mask, frame, probability, fibreMap, polarity, sensitivity, tick }) {
  const core = Math.round(128 - 40 * (sensitivity - 1));
  const rim = core - 48, sign = polarity === 'bright' ? 1 : -1;
  const seen = new Uint8Array(W * H);
  const luma = i => C === 1 ? original[i] :
    0.2126 * original[3 * i] + 0.7152 * original[3 * i + 1] + 0.0722 * original[3 * i + 2];
  const marks = [];
  const stack = [], piece = [];
  for (let seed = 0; seed < probability.length; seed++) {
    if ((seed & 0x7ffff) === 0) await tick();
    if (seen[seed] || probability[seed] < rim) continue;
    // Two detectors agreeing can promote a weak centre, never the reverse.
    if (probability[seed] < core && !(probability[seed] >= core - 24 && fibreMap?.[seed] >= 192)) continue;
    seen[seed] = 1;
    stack.push(seed);
    piece.length = 0;
    let x0 = W, y0 = H, x1 = -1, y1 = -1, peak = seed, fresh = 0, count = 0;
    while (stack.length) {
      const i = stack.pop(), x = i % W, y = Math.floor(i / W);
      if (++count % 65536 === 0) await tick();
      if (count <= 512) piece.push(i);
      if (probability[i] > probability[peak]) peak = i;
      if (!mask[i] && !frame?.protects(i)) fresh++;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x);
      y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      for (let yy = Math.max(0, y - 1); yy <= Math.min(H - 1, y + 1); yy++) {
        for (let xx = Math.max(0, x - 1); xx <= Math.min(W - 1, x + 1); xx++) {
          const j = yy * W + xx;
          if (!seen[j] && probability[j] >= rim) { seen[j] = 1; stack.push(j); }
        }
      }
    }
    if (!fresh || count > 512 || Math.max(x1 - x0, y1 - y0) >= 32) continue;
    if (count === 1 && probability[peak] < 220) continue;
    const left = Math.max(0, x0 - 12), top = Math.max(0, y0 - 12);
    const w = Math.min(W, x1 + 13) - left, h = Math.min(H, y1 + 13) - top;
    const ring = new Float64Array(w * h);
    let n = 0;
    for (let y = Math.max(top, y0 - 5); y <= Math.min(H - 1, y1 + 5); y++) {
      for (let x = Math.max(left, x0 - 5); x <= Math.min(W - 1, x1 + 5); x++) {
        const i = y * W + x;
        if (!mask[i] && probability[i] < rim && !frame?.protects(i)) ring[n++] = luma(i);
      }
    }
    if (n < 16) continue;
    const background = medianOf(ring, n);
    for (let j = 0; j < n; j++) ring[j] = Math.abs(ring[j] - background);
    const noise = Math.max(64, 1.4826 * medianOf(ring, n));
    let strongest = 0, total = 0, newContrast = 0;
    for (const i of piece) {
      const contrast = sign * (luma(i) - background);
      strongest = Math.max(strongest, contrast);
      total += contrast;
      if (!mask[i] && !frame?.protects(i)) newContrast += contrast;
    }
    // Check both direction and local grain. Inverted positives are only a
    // transmission proxy, so a high neural score cannot by itself erase detail.
    if (strongest < 4 * noise || total < count * noise || newContrast < fresh * noise) continue;
    const tile = new Uint16Array(w * h * C), add = new Uint8Array(w * h), avoid = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      const start = (y + top) * W + left;
      tile.set(repaired.subarray(start * C, (start + w) * C), y * w * C);
      for (let x = 0; x < w; x++) {
        const i = start + x;
        if (mask[i] || probability[i] >= rim || frame?.protects(i)) avoid[y * w + x] = 1;
      }
    }
    const local = i => (Math.floor(i / W) - top) * w + (i % W) - left;
    for (const i of piece) if (!mask[i] && !frame?.protects(i)) add[local(i)] = 1;
    await heal(tile, w, h, C, add, null, null, tick, avoid);
    let area = 0;
    for (const i of piece) {
      const j = local(i);
      if (!add[j]) continue;
      let changed = false;
      for (let c = 0; c < C; c++) changed ||= original[i * C + c] !== tile[j * C + c];
      if (!changed) continue;
      repaired.set(tile.subarray(j * C, (j + 1) * C), i * C);
      mask[i] = 1;
      area++;
    }
    if (area) marks.push({ id: -6, kind: 'dust', verdict: 'defect', origin: modelID, polarity, area,
      why: 'local grain contrast supports a film-dust v8 detection', learned: probability[peak] / 255,
      x0, y0, x1, y1, cx: peak % W, cy: Math.floor(peak / W) });
  }
  return marks;
}

module.exports = { predict, repairDust, modelID };
