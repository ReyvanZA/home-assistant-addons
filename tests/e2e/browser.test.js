// The whole chain as a user has it: a real browser, nginx, ttyd with our page,
// tmux, and a stand-in for Claude that shows what it receives. Needs nginx,
// ttyd, tmux and Playwright; `make e2e` says so when one is missing.
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawn, execFileSync } = require('node:child_process');
const { chromium } = require('playwright');
const { Sandbox } = require('../behavior/sandbox.js');

const CODE = 'k9hTvXq2#sR-login_code';
const PROGRAM = `#!/usr/bin/env python3
import os, re, tty
tty.setraw(0)
print("hello world\\r\\nsecond line", end="\\r\\n", flush=True)
while True:
    print(re.sub(r"\\x1b\\[20[01]~", "", os.read(0, 4096).decode()), end="", flush=True)
`;
const which = (name) => execFileSync('sh', ['-c', `command -v ${name}`]).toString().trim();
const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const status = (address) => new Promise((resolve) => {
    http.get({ host: address, port: 7681, path: '/' }, (r) => { r.resume(); resolve(r.statusCode); }).on('error', () => resolve(0));
});

test('in a real browser', async (t) => {
    // Registered first so that it runs first: stopping things needs files from
    // the sandbox, which removes itself afterwards.
    let stop = () => {};
    t.after(() => stop());

    // run.sh itself starts nginx, ttyd and tmux; only Claude and the network are stand-ins
    const box = new Sandbox(t, { options: { ha_smart_context: false, enable_ha_mcp: false, claude_auto_update: false } });
    for (const name of ['nginx', 'ttyd', 'tmux']) {
        fs.rmSync(box.at(`/bin/${name}`));
        fs.symlinkSync(which(name), box.at(`/bin/${name}`));
    }
    box.write('/bin/claude', PROGRAM, 0o755);
    const conf = box.at('/opt/scripts/nginx.conf');
    fs.writeFileSync(conf, fs.readFileSync(conf, 'utf8').replace('/run/nginx.pid', box.at('/run/nginx.pid')));
    fs.mkdirSync(box.at('/opt/ttyd'), { recursive: true });
    const env = {
        PATH: `${box.at('/bin')}:${box.at('/usr/local/bin')}:${process.env.PATH}`, SANDBOX: box.root,
        BASH_ENV: box.at('/bashio.sh'), TMUX_TMPDIR: box.at('/tmp'), SUPERVISOR_TOKEN: 'x', LANG: 'C.UTF-8',
    };
    execFileSync('bash', [box.at('/opt/scripts/build-ttyd-index.sh'), box.at('/opt/ttyd/index.html'), box.at('/opt/scripts/ttyd-extras.js')], { stdio: 'pipe' });
    const addon = spawn('bash', [box.at('/run.sh')], { env, cwd: box.at('/config'), detached: true, stdio: 'ignore' });
    // Always by its own socket, never the tmux of whoever runs this test
    const socket = path.join(box.at('/tmp'), `tmux-${process.getuid()}`, 'default');
    const tmux = (...args) => execFileSync(which('tmux'), ['-S', socket, ...args], { env, stdio: 'pipe' }).toString();
    stop = () => {
        try { process.kill(-addon.pid, 'SIGKILL'); } catch { /* already gone */ }
        try { tmux('kill-server'); } catch { /* already gone */ }
        try { process.kill(Number(fs.readFileSync(box.at('/run/nginx.pid'), 'utf8'))); } catch { /* not started */ }
    };
    for (let i = 0; i < 100 && await status('127.0.0.1') !== 200; i++) await wait(100);
    assert.ok(fs.existsSync(socket), 'tmux does not use its own socket');
    assert.strictEqual(await status('127.0.0.1'), 200, box.log());

    await t.test('from another address on the network the door stays shut', async () => {
        const other = Object.values(os.networkInterfaces()).flat().find((n) => n.family === 'IPv4' && !n.internal);
        assert.ok(other, 'this machine has no second address to try from');
        assert.strictEqual(await status(other.address), 403);
    });

    const browser = await chromium.launch();
    t.after(() => browser.close());
    const context = await browser.newContext({ viewport: { width: 900, height: 600 } });
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'http://127.0.0.1:7681' });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const screen = () => tmux('capture-pane', '-p', '-J', '-t', 'claude');
    const clipboard = () => page.evaluate(() => navigator.clipboard.readText());
    const copy = (text) => page.evaluate((v) => navigator.clipboard.writeText(v), text);
    const fresh = async () => {
        try { tmux('kill-server'); } catch { /* none yet */ }
        await page.goto('http://127.0.0.1:7681/');
        await page.waitForFunction(() => window.term && window.ClaudeTerminal);
        for (let i = 0; i < 50 && !screenOr('').includes('second line'); i++) await wait(100);
        await wait(1200);
    };
    const screenOr = (other) => { try { return screen(); } catch { return other; } };
    const panes = () => tmux('list-panes', '-s', '-t', 'claude').trim().split('\n').length;
    const cell = await (async () => {
        await fresh();
        return page.evaluate(() => {
            const r = document.querySelector('.xterm-screen').getBoundingClientRect();
            return { x: r.x, y: r.y, w: r.width / window.term.cols, h: r.height / window.term.rows };
        });
    })();
    const at = (column, row) => [cell.x + (column - 0.5) * cell.w, cell.y + (row - 0.5) * cell.h];
    // tmux redraws in the browser's first row, so look the word up instead of assuming a row
    const rowOf = (text) => screen().split('\n').findIndex((line) => line.includes(text)) + 1;

    await t.test('right-click and then paste brings the whole code in (B17)', async () => {
        await fresh();
        await copy(CODE);
        await page.mouse.move(...at(20, 12));
        await page.mouse.down({ button: 'right' });
        await wait(300);
        // What "Paste" in the browser's menu does: a paste event on the terminal
        await page.evaluate((text) => {
            const data = new DataTransfer();
            data.setData('text/plain', text);
            document.querySelector('.xterm-helper-textarea').dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true }));
        }, CODE);
        await wait(800);
        assert.strictEqual(panes(), 1);
        assert.ok(screen().includes(CODE), screen());
    });

    await t.test('Ctrl+Shift+V after a click that slips brings the whole code in (B1)', async () => {
        await fresh();
        await copy(CODE);
        const row = rowOf('hello world');
        await page.mouse.move(...at(3, row));
        await page.mouse.down();
        await page.mouse.move(...at(4, row));
        await page.mouse.up();
        await wait(500);
        assert.strictEqual(await clipboard(), CODE);
        await page.keyboard.press('Control+Shift+V');
        await wait(800);
        assert.ok(screen().includes(CODE), screen());
    });

    for (const [what, act] of [
        ['dragging over a word', async (row) => {
            await page.mouse.move(...at(1, row));
            await page.mouse.down();
            await page.mouse.move(...at(3, row));
            await page.mouse.move(...at(5, row));
            await page.mouse.up();
        }],
        ['double-clicking a word', async (row) => page.mouse.dblclick(...at(3, row))],
    ]) {
        await t.test(`${what} copies it, and you can go on typing`, async () => {
            await fresh();
            await copy('something else');
            await act(rowOf('hello world'));
            await wait(1000);
            assert.strictEqual(await clipboard(), 'hello');
            await page.keyboard.type('typed after');
            await wait(400);
            assert.ok(screen().includes('typed after'), screen());
        });
    }

    await t.test('with a mouse there is no key bar', async () => {
        assert.strictEqual(await page.getByRole('toolbar').count(), 0);
    });

    // A phone, with the terminal in a frame under a title bar, like in Home Assistant
    const HOST = `<!doctype html><meta name="viewport" content="width=device-width"><style>
        body{margin:0} header{height:56px} iframe{display:block;border:0;width:100vw;height:calc(100vh - 56px)}</style>
        <header>Claude Terminal</header><iframe src="/"></iframe>`;
    // An on-screen keyboard that slides over the page without resizing it
    const KEYBOARD = () => {
        if (window.top !== window) return;
        const view = Object.assign(new EventTarget(), { offsetTop: 0, height: window.innerHeight });
        Object.defineProperty(window, 'visualViewport', { value: view });
        window.keyboard = (height) => { view.height = window.innerHeight - height; view.dispatchEvent(new Event('resize')); };
    };
    const phone = async (permissions, act) => {
        const ctx = await browser.newContext({ viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true });
        await ctx.grantPermissions(permissions, { origin: 'http://127.0.0.1:7681' });
        await ctx.addInitScript(KEYBOARD);
        const p = await ctx.newPage();
        p.on('pageerror', (e) => errors.push(e.message));
        await p.route('**/host', (route) => route.fulfill({ contentType: 'text/html', body: HOST }));
        try { tmux('kill-server'); } catch { /* none yet */ }
        await p.goto('http://127.0.0.1:7681/host');
        const terminal = p.frames().find((f) => f !== p.mainFrame());
        await terminal.getByRole('toolbar').waitFor();
        for (let i = 0; i < 50 && !screenOr('').includes('second line'); i++) await wait(100);
        await wait(1200);
        await act(terminal, (name) => terminal.getByRole('button', { name, exact: true }).tap(), p);
        await ctx.close();
    };

    await t.test('on a phone, Paste brings the whole code in (R1)', () => phone(['clipboard-read', 'clipboard-write'], async (f, tap) => {
        await f.evaluate((v) => navigator.clipboard.writeText(v), `${CODE}\n`);
        await tap('Paste');
        await wait(800);
        assert.ok(screen().includes(CODE), screen());
        assert.strictEqual(panes(), 1);
    }));

    await t.test('on a phone without access to the clipboard, Paste opens a box (R1)', () => phone([], async (f, tap, p) => {
        await tap('Paste');
        await f.getByLabel('Text to paste').fill(`${CODE}\n`);
        await tap('Insert');
        await wait(800);
        assert.ok(screen().includes(CODE), screen());
        assert.strictEqual(await f.getByRole('dialog').count(), 0);
        await tap('Paste');
        await f.getByLabel('Text to paste').fill('never mind');
        await tap('Cancel');
        await wait(500);
        assert.ok(!screen().includes('never mind'));
        await p.keyboard.type('typed after');
        await wait(400);
        assert.ok(screen().includes('typed after'), screen());
    }));

    await t.test('on a phone, each key sends what it says', (s) => phone([], async (f, tap) => {
        // Older than the one in the add-on: no way to send keys from the page
        if (!await f.evaluate(() => typeof window.term.input === 'function')) return s.skip('ttyd here is older than 1.7.7');
        await f.evaluate(() => { window.sent = []; window.term.onData((data) => window.sent.push(data)); });
        for (const name of ['Escape', 'Tab', 'Left', 'Up', 'Down', 'Right']) await tap(name);
        const sent = await f.evaluate(() => window.sent.map((data) => data.replace('\x1bO', '\x1b[')));
        assert.deepStrictEqual(sent, ['\x1b', '\t', '\x1b[D', '\x1b[A', '\x1b[B', '\x1b[C']);
    }));

    await t.test('on a phone, the keys and the last line stay above the on-screen keyboard', () => phone([], async (f, tap, p) => {
        const look = () => f.evaluate(() => {
            const bar = document.querySelector('[role=toolbar]').getBoundingClientRect();
            return {
                gap: bar.top - document.querySelector('.xterm-screen').getBoundingClientRect().bottom,
                bottom: bar.bottom + window.frameElement.getBoundingClientRect().top, rows: window.term.rows,
            };
        });
        const open = await look();
        assert.ok(open.gap >= 0 && open.bottom <= 640, JSON.stringify(open));
        await p.evaluate(() => window.keyboard(280));
        await wait(600);
        const covered = await look();
        assert.ok(covered.gap >= 0 && covered.bottom <= 360 && covered.rows < open.rows, JSON.stringify(covered));
        await p.evaluate(() => window.keyboard(0));
        await wait(600);
        assert.deepStrictEqual(await look(), open);
    }));

    await t.test('the page has no script errors', () => assert.deepStrictEqual(errors, []));
});
