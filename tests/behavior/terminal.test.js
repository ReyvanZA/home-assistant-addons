// What mouse and keyboard do in a real tmux with the add-on's own settings.
// A test that names a bug number guards a fix; see docs/requests.md.
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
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

// Answers what a program in the terminal gets when it asks for the clipboard
const ASK = `import os, select, sys, tty
tty.setraw(0); sys.stdout.write("\\x1b]52;c;?\\x07"); sys.stdout.flush()
got = os.read(0, 4096) if select.select([0], [], [], 2)[0] else b""
open(sys.argv[1], "wb").write(got)`;

test('a program cannot read what you copied last (B23)', async (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clip-'));
    const env = { ...process.env, TERM: 'xterm-256color', LANG: 'C.UTF-8', HOME: dir };
    const tmux = (...args) => execFileSync('tmux', ['-S', path.join(dir, 's'), ...args], { env, stdio: 'pipe' }).toString();
    t.after(() => { try { tmux('kill-server'); } catch { /* gone */ } fs.rmSync(dir, { recursive: true }); });
    fs.writeFileSync(path.join(dir, 'ask.py'), ASK);
    tmux('-f', path.join(ADDON, 'scripts', 'tmux.conf'), 'new-session', '-d', '-s', 'x', 'sleep 60');
    try { tmux('show', '-s', 'get-clipboard'); } catch { return t.skip('this tmux is older than the one in the add-on'); }
    tmux('set-buffer', 'secret');
    const out = path.join(dir, 'out');
    tmux('new-window', '-t', 'x', `python3 ${dir}/ask.py ${out}`);
    for (let i = 0; i < 60 && !fs.existsSync(out); i++) await new Promise((r) => { setTimeout(r, 100); });
    await new Promise((r) => { setTimeout(r, 200); });
    assert.strictEqual(fs.readFileSync(out, 'latin1'), '');
});
