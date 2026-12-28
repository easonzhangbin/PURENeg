#!/usr/bin/env node
'use strict';
// node scripts/benchmark-film-dust-v8.cjs "/Applications/PURE Neg.app" "/path/to/v8.app"
// Synthetic centre coverage. Not an estimate of recall on film.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { encodeTiff, decodeTiff } = require('../src/tiff.cjs');

const width = 1184, height = 984;
function fixture() {
  let state = 19;
  function random() {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 4294967296;
  }
  const data = new Uint16Array(width * height * 3);
  const centers = [], support = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const grain = (random() + random() + random() - 1.5) * 0.016;
    const bg = 0.26 + 0.17 * Math.sin(y / 300) + 0.08 * Math.sin(x / 155) + grain + (x > 900 && y < 420 ? 0.19 : 0);
    for (let c = 0; c < 3; c++) data[(y * width + x) * 3 + c] = Math.round((bg * [0.84, 1, 1.15][c] + 0.003 * random()) * 65535);
  }
  const radii = [0.7, 1, 1.4, 1.8, 2.3, 3, 4];
  const levels = [0.025, 0.035, 0.044, 0.056, 0.068, 0.080, 0.108, 0.13, 0.17, 0.21, 0.31];
  for (let x = 80; x < 1140; x += 80) for (let y = 60; y < 940; y += 80) {
    const r = radii[(x / 80) % radii.length], intensity = levels[(y - 60) / 80];
    centers.push(y * width + x);
    for (let dy = -16; dy <= 16; dy++) for (let dx = -16; dx <= 16; dx++) {
      const dist2 = dx * dx + dy * dy, i = (y + dy) * width + x + dx;
      if (dist2 <= (r * 3 + 1) ** 2) support[i] = 1;
      const amp = Math.round(intensity * Math.exp(-0.5 * dist2 / (r * r)) * 65535);
      for (let c = 0; c < 3; c++) {
        assert.ok(data[3 * i + c] + amp <= 65535);
        data[3 * i + c] += amp;
      }
    }
  }
  return { data, centers, support };
}

async function run() {
  const apps = process.argv.slice(2);
  assert.equal(apps.length, 2, 'Supply both the original and upgraded .app paths');
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'pureneg-v8-check-'));
  try {
    const { data, centers, support } = fixture();
    const input = path.join(root, 'scan.tiff');
    await fs.writeFile(input, encodeTiff({ width, height, depth: 16, channels: 3, colorChannels: 3, data }));
    const masks = [];
    for (const app of apps) {
      const resources = path.resolve(app, 'Contents/Resources');
      const { processFile } = require(path.join(resources, 'src/processor.cjs'));
      const start = performance.now();
      const result = await processFile(input, root, { polarity: 'bright', detect: 'dust', overlapModels: true });
      const elapsed = Math.round(performance.now() - start);
      const mask = decodeTiff(await fs.readFile(result.paths.mask)).data;
      const pixels = decodeTiff(await fs.readFile(result.paths.cleaned)).data;
      let outside = 0;
      for (let i = 0; i < mask.length; i++) {
        if (mask[i] && !support[i]) outside++;
        if (!mask[i]) for (let c = 0; c < 3; c++) assert.equal(data[i * 3 + c], pixels[i * 3 + c]);
      }
      masks.push(mask);
      console.log(JSON.stringify({ app, total: centers.length, covered: centers.filter(i => mask[i]).length,
        outside, elapsed, model: result.stats.film_dust, added: result.stats.v8_dust }));
      if (masks.length === 2) assert.equal(result.stats.film_dust.status, 'predicted');
    }
    const [before, after] = masks;
    assert.ok(centers.every(i => !before[i] || after[i]));
    assert.ok(centers.some(i => !before[i] && after[i]));
    assert.ok(after.every((v, i) => !v || support[i] || before[i]), 'new repairs outside spot neighbourhoods');
  } finally { await fs.rm(root, { recursive: true, force: true }); }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
