// What mouse and keyboard do in a real tmux with the add-on's own settings.
// A test that names a bug number guards a fix; see docs/requests.md.
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { ADDON } = require('./sandbox.js');

const CODE = 'k9hTvXq2#sR'; // same as in terminal_mouse.py
const play = () => JSON.parse(execFileSync('python3',
    [path.join(__dirname, 'terminal_mouse.py'), path.join(ADDON, 'scripts', 'tmux.conf')], { timeout: 180000 }));

test('mouse and keyboard', async (t) => {
    const seen = play();
    const copies = (scene, ...text) => t.test(`${scene} copies ${JSON.stringify(text)}`, () => {
        assert.deepStrictEqual(seen[scene].clipboard, text);
        assert.strictEqual(seen[scene].stuck, false, 'the terminal no longer accepts typing');
    });
    await copies('drag over a word', 'hello');
    await copies('drag to the left', 'hello');
    await copies('double-click on a word', 'hello');
    await t.test('drag straight down copies two lines\' worth', () => {
        assert.deepStrictEqual(seen['drag straight down'].clipboard, ['hello world\ns']);
    });
    await t.test('triple-click copies the line', () => {
        assert.deepStrictEqual(seen['triple-click on a line'].clipboard.at(-1).trimEnd(), 'hello world');
        assert.strictEqual(seen['triple-click on a line'].stuck, false);
    });

    // B1: clicking into the terminal must not cost you what you just copied
    await copies('clean click');
    await copies('click with a slip of one character');
    await copies('click with a slip to the left');
    await copies('click with a tremble inside one character');
    await copies('double-click on nothing');

    // B17: whatever you did with the mouse, a pasted code arrives whole
    for (const scene of Object.keys(seen).filter((name) => /paste$|type$/.test(name))) {
        await t.test(`${scene}: arrives whole, in one undivided screen (B17)`, () => {
            assert.strictEqual(seen[scene].panes, 1);
            assert.strictEqual(seen[scene].received, CODE);
        });
    }

    await t.test('Ctrl+Z does not reach a Claude that has no shell to return to (B5)', () => {
        assert.strictEqual(seen['Ctrl+Z'].received, '');
    });
    await t.test('Ctrl+Z works as usual in shell mode', () => {
        assert.strictEqual(seen['Ctrl+Z in shell mode'].received, '\x1a');
    });
});
