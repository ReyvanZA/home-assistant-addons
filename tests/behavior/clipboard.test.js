// What the mouse does to your clipboard today, in a real tmux with the
// add-on's own settings. Same rules as startup.test.js.
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { ADDON } = require('./sandbox.js');

const result = () => JSON.parse(execFileSync('python3',
    [path.join(__dirname, 'terminal_mouse.py'), path.join(ADDON, 'scripts', 'tmux.conf')], { timeout: 60000 }));

test('mouse and clipboard', async (t) => {
    const copied = result();
    await t.test('dragging over a word copies that word', () => {
        assert.deepStrictEqual(copied['drag over a word'], ['hello']);
    });
    await t.test('a clean click leaves the clipboard alone', () => {
        assert.deepStrictEqual(copied['clean click'], []);
    });
    await t.test('KNOWN FAULT: a click that slips or trembles overwrites the clipboard', () => {
        assert.deepStrictEqual(copied['click with a slip of one character'], ['ll']);
        assert.deepStrictEqual(copied['click with a tremble inside one character'], ['l']);
    });
});
