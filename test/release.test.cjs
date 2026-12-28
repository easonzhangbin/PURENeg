'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { checkDistribution } = require('../scripts/check-release.cjs');

test('release retains ordinary bright/dark controls and rejects experimental code, resources and UI', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pureneg-package-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const app = path.join(root, 'PURE Neg.app/Contents/Resources');
  for (const sub of ['vendor/film-dust', 'vendor/film-dust-v8', 'runtime/FibreNet.mlmodelc']) {
    fs.mkdirSync(path.join(app, sub), { recursive: true });
  }
  for (const name of ['node', 'image-codec', 'LICENSE']) fs.writeFileSync(path.join(app, 'runtime', name), '');
  fs.writeFileSync(path.join(app, 'cli.cjs'), '--polarity auto|bright|dark');
  checkDistribution(root);
  for (const [name, data] of [['polar_dust.py', ''], ['labels', Buffer.from('交叉偏振除尘', 'utf16le')],
    ['settings', 'DUST-RGBW'], ['image', Buffer.concat([Buffer.alloc(524285), Buffer.from('polar_review')])]]) {
    const file = path.join(app, name);
    fs.writeFileSync(file, data);
    assert.throws(() => checkDistribution(root), /Experimental component/);
    fs.unlinkSync(file);
  }
});
