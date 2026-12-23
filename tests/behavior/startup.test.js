// What the add-on does today when it starts. These tests record behavior, they
// don't judge it: tests marked KNOWN FAULT describe something on the bug list
// in docs/requests.md and change when that bug is fixed.
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const { Sandbox } = require('./sandbox.js');

const start = async (t, setup, prepare) => {
    const box = new Sandbox(t, setup);
    if (prepare) prepare(box);
    const { code } = await box.run('/run.sh');
    assert.strictEqual(code, 0, box.log());
    return box;
};
const session = (box) => box.calls('ttyd')[0].at(-1);
const mcpAdd = (box) => box.calls('claude').find((c) => c[0] === 'mcp' && c[1] === 'add');
const GATE = '/run/claude-terminal/allow-any-client.conf';

// --- Who can reach the terminal ---

test('the terminal itself only listens inside the container, behind the gatekeeper', async (t) => {
    const box = await start(t);
    const args = box.calls('ttyd')[0];
    assert.strictEqual(args[args.indexOf('--interface') + 1], 'lo');
    assert.strictEqual(args[args.indexOf('--port') + 1], '7682');
    assert.deepStrictEqual(box.calls('nginx'), [['-c', '/opt/scripts/nginx.conf']]);
});

test('by default only Home Assistant gets through the gate', async (t) => {
    assert.ok(!(await start(t)).exists(GATE));
});

test('publishing the port opens the gate to everyone, and the log warns about it', async (t) => {
    const box = await start(t, { port: 7681 });
    assert.strictEqual(box.read(GATE), 'allow all;\n');
    assert.match(box.log(), /WARNING Port 7681 is published.*no login/);
});

for (const answer of ['null', '', 'error: no answer']) {
    test(`the gate stays closed when the port setting reads ${JSON.stringify(answer)}`, async (t) => {
        assert.ok(!(await start(t, { port: answer })).exists(GATE));
    });
}

test('a gate left open by an earlier start is closed again', async (t) => {
    const box = await start(t, {}, (b) => b.write(GATE, 'allow all;\n'));
    assert.ok(!box.exists(GATE));
});

test('without Home Assistant (a local test run) the gate is open', async (t) => {
    assert.ok((await start(t, { supervisor: false })).exists(GATE));
});

// --- How Claude is started ---

test('Claude starts by itself in the config folder, and asks before it acts', async (t) => {
    const box = await start(t);
    assert.strictEqual(session(box), 'claude');
    assert.deepStrictEqual(box.calls('tmux').find((c) => c[0] === 'new-session'),
        ['new-session', '-d', '-s', 'claude', '-x', '200', '-y', '50', '-c', '/config', 'claude']);
    assert.deepStrictEqual(box.calls('ttyd')[0].slice(-8),
        ['tmux', 'new-session', '-A', '-s', 'claude', '-c', '/config', 'claude']);
});

test('skipping permissions happens only when switched on, with a warning', async (t) => {
    const box = await start(t, { options: { dangerously_skip_permissions: true } });
    assert.strictEqual(session(box), 'claude --dangerously-skip-permissions');
    assert.match(box.log(), /WARNING dangerously_skip_permissions is ENABLED/);
});

test('remote control and extra settings are passed on with their quotes', async (t) => {
    const box = await start(t, {
        options: { enable_remote_control: true, claude_extra_args: "--append-system-prompt 'be terse'" },
    });
    assert.strictEqual(session(box), "claude --remote-control 'Home Assistant' --append-system-prompt 'be terse'");
});

test('with automatic start off you get a shell, and nothing runs until you open it', async (t) => {
    const box = await start(t, { options: { auto_launch_claude: false } });
    assert.strictEqual(session(box), '/usr/local/bin/welcome --shell');
    assert.ok(!box.calls('tmux').some((c) => c[0] === 'new-session'));
});

test('an existing start folder is used; a missing one falls back to the config folder', async (t) => {
    const good = await start(t, {}, (b) => {
        fs.mkdirSync(b.at('/config/ai'));
        b.write('/options.json', JSON.stringify({ ...JSON.parse(b.read('/options.json')), working_directory: b.at('/config/ai') }));
    });
    assert.strictEqual(good.calls('ttyd')[0].at(-2), '/config/ai');
    const bad = await start(t, { options: { working_directory: '/no/such/folder' } });
    assert.strictEqual(bad.calls('ttyd')[0].at(-2), '/config');
    assert.match(bad.log(), /WARNING working_directory '\/no\/such\/folder' does not exist/);
});

// --- Secrets ---

test('a login token reaches Claude, never the log, and switches the login notification off', async (t) => {
    const box = await start(t, { options: { claude_code_oauth_token: 'token-secret' } });
    assert.strictEqual(box.env('ttyd').CLAUDE_CODE_OAUTH_TOKEN, 'token-secret');
    assert.doesNotMatch(box.log(), /token-secret|supervisor-secret/);
    assert.match(box.log(), /Login URL watcher not needed/);
});

test("Home Assistant's own token is not written into Claude's settings", async (t) => {
    const args = mcpAdd(await start(t));
    assert.ok(args.includes('HOMEASSISTANT_TOKEN=${SUPERVISOR_TOKEN}'));
    assert.ok(!args.join(' ').includes('supervisor-secret'));
});

// --- Home Assistant tools (ha-mcp) ---

test('the Home Assistant tools are set up in the chosen version', async (t) => {
    assert.strictEqual(mcpAdd(await start(t)).at(-1), 'ha-mcp@7.11.0');
    assert.strictEqual(mcpAdd(await start(t, { options: { ha_mcp_version: '8.0.0' } })).at(-1), 'ha-mcp@8.0.0');
});

test('the Home Assistant tools can be switched off', async (t) => {
    const box = await start(t, { options: { enable_ha_mcp: false } });
    assert.strictEqual(mcpAdd(box), undefined);
});

test('the terminal still starts when setting up the Home Assistant tools fails', async (t) => {
    const box = await start(t, {}, (b) => b.reply('claude', '[ "$1" = mcp ] && exit 1; exit 0'));
    assert.strictEqual(box.calls('ttyd').length, 1);
    assert.match(box.log(), /WARNING Failed to configure ha-mcp/);
});

// --- Claude's own updates ---

const NATIVE = '/data/home/.local/bin/claude';

test('without a saved Claude, the newest one is fetched in the background', async (t) => {
    const box = await start(t);
    assert.ok(box.calls('curl').some((c) => c.includes('https://claude.ai/install.sh')));
});

test('with updates off, nothing is fetched', async (t) => {
    const box = await start(t, { options: { claude_auto_update: false } });
    assert.ok(!box.calls('curl').some((c) => c.includes('https://claude.ai/install.sh')));
});

test('a saved Claude that no longer runs is removed, so the built-in one takes over', async (t) => {
    const box = await start(t, { options: { claude_auto_update: false } },
        (b) => b.write(NATIVE, '#!/bin/sh\nexit 127\n', 0o755));
    assert.ok(!box.exists(NATIVE));
    assert.match(box.log(), /WARNING Persistent Claude Code is present but fails to run/);
});

test('old Claude versions are cleaned up, except the one in use and the newest', async (t) => {
    const versions = '/data/.local/share/claude/versions';
    const box = await start(t, { options: { claude_auto_update: false } }, (b) => {
        ['1.0', '1.1', '1.2', '1.3'].forEach((v, i) => {
            b.write(`${versions}/${v}`, '#!/bin/sh\nexit 0\n', 0o755);
            fs.utimesSync(b.at(`${versions}/${v}`), 1000 + i, 1000 + i);
        });
        fs.mkdirSync(b.at('/data/home/.local/bin'), { recursive: true });
        fs.symlinkSync(b.at(`${versions}/1.1`), b.at(NATIVE));
    });
    assert.deepStrictEqual(fs.readdirSync(box.at(versions)).sort(), ['1.1', '1.3']);
});

// --- Your own files ---

test('your own terminal settings survive a restart', async (t) => {
    const box = await start(t, {}, (b) => {
        b.write('/data/home/.tmux.conf', 'old');
        b.write('/data/home/.tmux.local.conf', 'mine');
    });
    assert.strictEqual(box.read('/data/home/.tmux.local.conf'), 'mine');
    assert.match(box.read('/data/home/.tmux.conf'), /source-file -q ~\/\.tmux\.local\.conf/);
});

test('nothing in the Home Assistant config folder is changed by starting', async (t) => {
    const box = await start(t, {}, (b) => b.write('/config/configuration.yaml', 'homeassistant:\n'));
    assert.deepStrictEqual(fs.readdirSync(box.at('/config')), ['configuration.yaml']);
    assert.strictEqual(box.read('/config/configuration.yaml'), 'homeassistant:\n');
});

// --- Known faults ---

test('KNOWN FAULT: extra packages are downloaded before the terminal starts, so a slow network delays it', async (t) => {
    const box = await start(t, { options: { persistent_apk_packages: ['htop'], persistent_pip_packages: ['requests'] } });
    const order = box.calls().map((c) => c[0]);
    assert.deepStrictEqual(box.calls('apk'), [['add', '--no-cache', 'htop']]);
    assert.ok(order.indexOf('apk') < order.indexOf('ttyd'));
    assert.ok(order.indexOf('pip3') < order.indexOf('ttyd'));
});

test('KNOWN FAULT: old login files in the config folder overwrite newer ones at every start', async (t) => {
    const box = await start(t, {}, (b) => {
        b.write('/config/claude-config/login.json', 'old');
        b.write('/data/.config/claude/login.json', 'new');
    });
    assert.strictEqual(box.read('/data/.config/claude/login.json'), 'old');
    assert.ok(box.exists('/config/claude-config/login.json'));
});
