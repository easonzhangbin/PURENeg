#!/usr/bin/env node
'use strict';

// Inspect the staged distribution, including the launcher and compiled resources.
// "polarity" is the bright/dark choice for ordinary dust and must stay available.
const fs = require('node:fs');
const path = require('node:path');
const forbidden = /偏振|偏光除尘|DUST[-_]RGBW|\bRGBW\b|polar[-_](?:auto|check|contours|dust|edges|files|heal|margin|periodic|rebase|review|ui|width|quality|lab)|polarDust|cross[-_ ]?polari[sz]/i;

function checkDistribution(root) {
  const modelRoot = path.join(root, 'PURE Neg.app/Contents/Resources');
  for (const [directory, allowed] of [
    ['vendor', ['film-dust', 'film-dust-v8']],
    ['runtime', ['FibreNet.mlmodelc', 'LICENSE', 'image-codec', 'node']],
  ]) {
    const actual = fs.readdirSync(path.join(modelRoot, directory)).sort();
    if (actual.join('\n') !== allowed.sort().join('\n')) throw new Error('Unexpected ' + directory + ' contents: ' + actual.join(', '));
  }
  const bytes = Buffer.alloc(512 * 1024 + 192);
  for (const entry of fs.readdirSync(root, { recursive: true, withFileTypes: true })) {
    const file = path.join(entry.parentPath, entry.name);
    const fail = () => { throw new Error('Experimental component in distribution: ' + path.relative(root, file)); };
    if (forbidden.test(entry.name)) fail();
    if (entry.isSymbolicLink() && forbidden.test(fs.readlinkSync(file))) fail();
    if (!entry.isFile()) continue;
    const fd = fs.openSync(file, 'r');
    try {
      let carry = 0, n;
      while ((n = fs.readSync(fd, bytes, carry, bytes.length - carry)) > 0) {
        const part = bytes.subarray(0, n + carry);
        if (forbidden.test(part.toString()) || forbidden.test(part.toString('utf16le')) ||
            forbidden.test(part.toString('utf16le', 1))) fail();
        carry = Math.min(part.length, 192);
        part.copy(bytes, 0, part.length - carry);
      }
    } finally { fs.closeSync(fd); }
  }
}

if (require.main === module) checkDistribution(process.argv[2]);
module.exports = { checkDistribution };
