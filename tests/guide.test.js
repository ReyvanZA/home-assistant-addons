'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');

test('the README files and the documentation tab hold the whole installation guide', () => {
    execFileSync('python3', [path.join(ROOT, 'tools', 'guide.py'), 'check'], { stdio: 'pipe' });
});

test('every picture in the guide exists', () => {
    const names = fs.readFileSync(path.join(ROOT, 'docs', 'installation.md'), 'utf8').match(/images\/[\w-]+\.png/g);
    assert.ok(names.length >= 10);
    for (const name of names) assert.ok(fs.existsSync(path.join(ROOT, 'docs', name)), name);
});
