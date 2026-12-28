'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs/promises');
const path = require('node:path');
const { repairDust, modelID, predict } = require('../src/film-dust-v8.cjs');
const { processScan } = require('../src/processor.cjs');
const { prepareReview, redetectReview } = require('../src/review.cjs');
const { encodeTiff } = require('../src/tiff.cjs');

const W = 192, H = 160, center = 80 * W + 81;
function example(sign = 1) {
  const original = new Uint16Array(W * H).fill(30000);
  const probability = new Uint8Array(W * H);
  for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) {
    const i = center + x + y * W;
    original[i] += sign * 2000;
    probability[i] = x || y ? 90 : 180;
  }
  return { original, W, H, C: 1, repaired: original.slice(), probability,
    polarity: sign > 0 ? 'bright' : 'dark', sensitivity: 1, mask: new Uint8Array(W * H), tick: async () => {} };
}

test('a confident v8 centre picks up its weak rim without repainting earlier repairs', async () => {
  for (const sign of [-1, 1]) {
    const scan = example(sign);
    scan.mask[center] = 1;
    scan.repaired[center] = 30001;
    const scores = scan.probability.slice();
    const added = await repairDust(scan);
    assert.equal(added.length, 1);
    assert.equal(added[0].area, 24);
    assert.equal(added[0].origin, modelID);
    assert.equal(scan.repaired[center], 30001);
    assert.deepEqual(scan.probability, scores);
    assert.deepEqual(await repairDust(scan), []);
    for (let i = 0; i < scan.mask.length; i++) {
      if (!scan.mask[i]) assert.equal(scan.repaired[i], scan.original[i]);
    }
  }
});

test('weak v8 centres need FibreNet agreement or user sensitivity, and still require real contrast', async () => {
  const scan = example();
  scan.probability[center] = 112;
  const fibreMap = new Uint8Array(W * H);
  assert.deepEqual(await repairDust(scan), []);
  fibreMap[center] = 231;
  assert.deepEqual(await repairDust({ ...scan, fibreMap, polarity: 'dark' }), []);
  assert.deepEqual(await repairDust({ ...scan, fibreMap, original: new Uint16Array(W * H).fill(30000) }), []);
  assert.deepEqual(await repairDust({ ...scan, fibreMap, frame: { protects: () => true } }), []);
  assert.equal((await repairDust({ ...scan, fibreMap }))[0].area, 25);
  const other = example();
  other.probability[center] = 112;
  assert.equal((await repairDust({ ...other, sensitivity: 1.5 }))[0].area, 25);
});

test('a large response or a previously healed core with a clean rim cannot erase the background', async () => {
  const scan = example();
  scan.probability.fill(255);
  assert.deepEqual(await repairDust(scan), []);
  const rim = example();
  rim.mask[center] = 1;
  rim.original.fill(30000);
  rim.original[center] = 60000;
  assert.deepEqual(await repairDust(rim), []);
});

test('the extra map runs once, respects eye protection and skips scratch-only jobs', async () => {
  const scan = example();
  const image = { width: W, height: H, depth: 16, channels: 1, data: scan.original };
  let calls = 0;
  const getDustMap = async (_, C, polarity) => {
    calls++;
    assert.equal(C, 1);
    assert.equal(polarity, 'bright');
    return scan.probability;
  };
  const settings = { detect: 'dust', polarity: 'bright', overlapModels: true };
  const protectedScan = await processScan(image, { ...settings, eyes: [{x: 81, y: 80, r: 12}] }, { getDustMap });
  assert.equal(protectedScan.mask.data[center], 0);
  assert.equal(protectedScan.stats.v8_dust, 0);
  await processScan(image, { ...settings, detect: 'scratches' }, { getDustMap });
  assert.equal(calls, 1);
  const ctrl = new AbortController();
  await assert.rejects(processScan(image, { ...settings, signal: ctrl.signal }, {
    getDustMap: async () => { ctrl.abort(); return scan.probability; },
  }), { name: 'AbortError' });
});

const built = process.platform === 'darwin' &&
  require('node:fs').existsSync(path.join(__dirname, '../.build/macos/image-codec'));
test('Core ML handles grey and mirrored small scans, and verified redetection reuses the same map', { skip: !built }, async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'v8-review-'));
  try {
    const inputPath = path.join(dir, 'scan.tiff');
    const scan = example();
    const data = scan.original;
    for (let i = 0; i < data.length; i++) if (scan.probability[i]) data[i] = 56000;
    const score = await predict(data, W, H, 1, 'bright');
    const inverse = await predict(Uint16Array.from(data, x => 65535 - x), W, H, 1, 'dark');
    assert.equal(score.length, W * H);
    assert.ok(score[center] >= 128);
    assert.ok(score.every((v, i) => Math.abs(v - inverse[i]) <= 1));
    await fs.writeFile(inputPath, encodeTiff({ width: W, height: H, channels: 1, colorChannels: 1, depth: 16, data }));
    const cacheRoot = path.join(dir, 'cache');
    const first = await prepareReview({ inputPath, outputRoot: dir, cacheRoot, options: { polarity: 'bright', detect: 'dust' } });
    assert.equal(first.review.stats.film_dust.status, 'predicted');
    const settings = { cacheRoot, dustSensitivity: 1, fiberSensitivity: 1, scratchSensitivity: 1 };
    const again = await redetectReview(first.reviewPath, {}, settings);
    assert.equal(again.review.stats.film_dust.status, 'cached');
    assert.deepEqual(await fs.readFile(first.review.maskPath), await fs.readFile(again.review.maskPath));
    const { record } = JSON.parse(await fs.readFile(first.reviewPath));
    const dust = path.join(path.dirname(first.reviewPath), record.assets.dustMap.path);
    await fs.writeFile(dust, Buffer.alloc(W * H));
    await assert.rejects(redetectReview(first.reviewPath, {}, settings), /已被修改/);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
