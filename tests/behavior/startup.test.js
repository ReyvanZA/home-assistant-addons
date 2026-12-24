// What the add-on does when it starts. A test that names a bug number (B3)
// guards a fix; the numbers are in docs/requests.md.
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { Sandbox, ADDON } = require('./sandbox.js');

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

const TESTED = /^HA_MCP_TESTED="(.+)"$/m.exec(fs.readFileSync(path.join(ADDON, 'scripts', 'setup-ha-mcp.sh'), 'utf8'))[1];

test('the Home Assistant tools are set up in the chosen version', async (t) => {
    // Each release with the Python it needs. 7.11.0 was filled in by default
    // before, so whoever still has it saved gets the new one too.
    for (const [setting, python, version] of [
        [undefined, '3.14', TESTED], ['', '3.14', TESTED], ['7.11.0', '3.14', TESTED],
        ['7.11', '3.13', '7.11'], ['8.0.0', '3.13', '8.0.0'], ['9.2.0', '3.13', '9.2.0'],
        ['9.3.0', '3.14', '9.3.0'], ['10.0.0', '3.14', '10.0.0'], ['latest', '3.14', 'latest'],
    ]) {
        const box = await start(t, setting === undefined ? {} : { options: { ha_mcp_version: setting } });
        const args = mcpAdd(box);
        assert.strictEqual(args.at(-1), `ha-mcp@${version}`, `setting ${setting}`);
        assert.strictEqual(args[args.indexOf('--python') + 1], python, `setting ${setting}`);
    }
});

test('the web page of the Home Assistant tools stays off', async (t) => {
    assert.ok(mcpAdd(await start(t)).includes('HA_MCP_DISABLE_SETTINGS_UI=1'));
});

test('the Home Assistant tools stay when the settings cannot be read (B26)', async (t) => {
    const { box, removed } = await withEntries(t, {}, { user: OURS, down: true });
    assert.strictEqual(box.calls('ttyd').length, 1);
    assert.deepStrictEqual(removed, []);
    assert.match(box.log(), /Could not read the settings/);
});

const OURS = 'http://supervisor/core';
const YOURS = 'http://homeassistant.local:8123';
// Starts with entries in Claude's settings; returns which scopes were removed
const withEntries = async (t, options, { user, local, down }) => {
    const servers = (url) => (url ? { mcpServers: { 'home-assistant': { env: { HOMEASSISTANT_URL: url } } } } : {});
    const box = await start(t, { options }, (b) => {
        b.write('/data/home/.claude.json', JSON.stringify({ ...servers(user), projects: { [b.at('/config')]: servers(local), '/x': {} } }));
        if (down) b.write('/settings-down', '');
        // Like the real one: a removed entry is gone from the file
        b.reply('claude', `[ "$1 $2" = "mcp remove" ] || exit 0
[ "$4" = user ] && what='del(.mcpServers)' || what='del(.projects[].mcpServers)'
new=$(jq "$what" "$HOME/.claude.json") && printf '%s' "$new" > "$HOME/.claude.json"`);
    });
    return { box, removed: box.calls('claude').filter((c) => c[1] === 'remove').map((c) => c[3]) };
};

test('the Home Assistant tools work in every folder, not only /config (B9)', async (t) => {
    // The entry of older versions would win over the new one, so it has to go
    const { box, removed } = await withEntries(t, {}, { local: OURS });
    assert.deepStrictEqual(removed, ['local']);
    assert.deepStrictEqual(mcpAdd(box).slice(0, 5), ['mcp', 'add', '--scope', 'user', 'home-assistant']);
    // At the next start the new entry is replaced, so that the settings count
    const next = await withEntries(t, {}, { user: OURS });
    assert.deepStrictEqual(next.removed, ['user']);
    assert.ok(mcpAdd(next.box));
});

test('switching the Home Assistant tools off takes them away (B20)', async (t) => {
    const { box, removed } = await withEntries(t, { enable_ha_mcp: false }, { user: OURS, local: OURS });
    assert.deepStrictEqual(removed, ['local', 'user']);
    assert.strictEqual(mcpAdd(box), undefined);
    assert.strictEqual(mcpAdd(await start(t, { options: { enable_ha_mcp: false } })), undefined);
});

test('a Home Assistant entry that you made yourself is never touched', async (t) => {
    const off = await withEntries(t, { enable_ha_mcp: false }, { user: YOURS, local: OURS });
    assert.deepStrictEqual(off.removed, ['local']);
    const on = await withEntries(t, {}, { user: YOURS });
    assert.deepStrictEqual(on.removed, []);
    assert.strictEqual(mcpAdd(on.box), undefined);
    assert.match(on.box.log(), /entry of your own; leaving it as it is/);
});

test('the terminal still starts when setting up the Home Assistant tools fails', async (t) => {
    const box = await start(t, {}, (b) => b.reply('claude', '[ "$1" = mcp ] && exit 1; exit 0'));
    assert.strictEqual(box.calls('ttyd').length, 1);
    assert.match(box.log(), /WARNING Failed to configure ha-mcp/);
});

// --- Claude's own updates ---

const NATIVE = '/data/home/.local/bin/claude';

test('without a saved Claude, the newest one is fetched in the background', async (t) => {
    const fetched = (box) => box.calls('curl').some((c) => c.includes('https://claude.ai/install.sh'));
    const box = await start(t, {}, (b) => { b.until = () => fetched(b); });
    assert.ok(fetched(box));
});

test('the newest Claude is installed after the download (B19)', async (t) => {
    const box = await start(t, {}, (b) => {
        b.reply('curl', `for file; do :; done
case "$*" in *install.sh*) printf 'mkdir -p "$HOME/.local/bin"; printf "#!/bin/sh\\necho 9.9.9\\n" > "$HOME/.local/bin/claude"; chmod +x "$HOME/.local/bin/claude"' > "$file" ;; esac`);
        b.until = () => /installed: 9\.9\.9/.test(b.log());
    });
    assert.match(box.log(), /INFO Persistent Claude Code installed: 9\.9\.9/);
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

// --- Extra packages ---

const called = (box, name, times = 1) => { box.until = () => box.calls(name).length >= times; };
const packages = { persistent_apk_packages: ['htop', 'jq', 'htop'], persistent_pip_packages: ['requests >= 2'] };

test('a slow network does not delay the terminal (B3)', async (t) => {
    const box = await start(t, { options: packages }, (b) => {
        b.reply('apk', '/bin/sleep 5');
        b.reply('pip3', '/bin/sleep 5');
        called(b, 'apk');
    });
    assert.strictEqual(box.calls('ttyd').length, 1);
    assert.deepStrictEqual(box.calls('apk'), [['add', '--no-cache', 'htop', 'jq']]);
});

test('packages from the settings and from persist-install are both installed, once', async (t) => {
    const box = await start(t, { options: packages }, (b) => {
        b.write('/data/persistent-packages.json', '{"apk_packages": ["tree", "jq"], "pip_packages": ["pandas"]}');
        called(b, 'pip3');
    });
    assert.deepStrictEqual(box.calls('apk'), [['add', '--no-cache', 'htop', 'jq', 'tree']]);
    assert.deepStrictEqual(box.calls('pip3').map((c) => c.slice(-2)), [['requests>=2', 'pandas']]);
});

test('several packages in one entry are all installed', async (t) => {
    const box = await start(t, { options: { persistent_pip_packages: ['requests pandas', 'numpy >=1, < 3', 'uvicorn[standard]'] } },
        (b) => called(b, 'pip3'));
    assert.deepStrictEqual(box.calls('pip3')[0].slice(-4), ['requests', 'pandas', 'numpy>=1,<3', 'uvicorn[standard]']);
    const apk = await start(t, { options: { persistent_apk_packages: ['htop !vim jq=1.7-r0'] } }, (b) => called(b, 'apk'));
    assert.deepStrictEqual(apk.calls('apk')[0].slice(2), ['htop', '!vim', 'jq=1.7-r0']);
});

test('a package with a web address or a condition is never installed in pieces', async (t) => {
    const whole = ['tool @ https://example.org/tool.whl', "six >= 1; python_version < '3.99'"];
    const box = await start(t, { options: { persistent_pip_packages: whole } }, (b) => {
        b.write('/data/persistent-packages.json', '{"pip_packages": ["own @ https://example.org/own.whl"]}');
        b.reply('pip3', 'exit 1'); // also not when they are tried one by one
        called(b, 'pip3', 4);
    });
    const all = [...whole, 'own @ https://example.org/own.whl'];
    assert.deepStrictEqual(box.calls('pip3').map((c) => c.slice(3)), [all, ...all.map((name) => [name])]);
});

test('one wrong package name does not stop the others (B11)', async (t) => {
    const box = await start(t, { options: { persistent_apk_packages: ['nope', 'htop'] } },
        (b) => { b.reply('apk', 'case "$*" in *nope*) exit 1;; esac'); called(b, 'apk', 3); });
    assert.deepStrictEqual(box.calls('apk').map((c) => c.slice(2)), [['nope', 'htop'], ['nope'], ['htop']]);
    assert.match(box.log(), /WARNING Could not install apk package: nope/);
    assert.doesNotMatch(box.log(), /Could not install apk package: htop/);
});

for (const [what, prepare] of [
    ['a quote in a package name', (b) => b.write('/options.json', JSON.stringify({ persistent_pip_packages: ["it's"] }))],
    ['a damaged package list', (b) => b.write('/data/persistent-packages.json', '{oops')],
    ['a package list of an unexpected shape', (b) => b.write('/data/persistent-packages.json', '{"apk_packages": null}')],
]) {
    test(`${what} does not stop the terminal from starting (B10)`, async (t) => {
        assert.strictEqual((await start(t, {}, prepare)).calls('ttyd').length, 1);
    });
}

// --- Login files of older versions ---

test('old login files are taken over once, and never replace newer ones (B4)', async (t) => {
    const fresh = await start(t, {}, (b) => b.write('/config/claude-config/.credentials.json', 'old'));
    assert.strictEqual(fresh.read('/data/.config/claude/.credentials.json'), 'old');
    const later = await start(t, {}, (b) => {
        b.write('/config/claude-config/login.json', 'old');
        b.write('/data/.config/claude/login.json', 'new');
    });
    assert.strictEqual(later.read('/data/.config/claude/login.json'), 'new');
    assert.ok(later.exists('/config/claude-config/login.json'));
});

// --- The summary for Claude ---

test('switching the summary off also takes away the last one (B20)', async (t) => {
    const box = await start(t, { options: { ha_smart_context: false } }, (b) => {
        b.write('/data/home/.claude/rules/home-assistant.md', 'last time');
        b.write('/data/home/.claude/rules/mine.md', 'mine');
    });
    assert.deepStrictEqual(fs.readdirSync(box.at('/data/home/.claude/rules')), ['mine.md']);
});

test('when the summary for Claude cannot be made, the log says so (B2)', async (t) => {
    const box = await start(t, {}, (b) => {
        b.reply('sleep', '[ "$1" = 21600 ] && exit 1; exit 0'); // ten minutes pass at once
        b.until = () => /Could not generate/.test(b.log());
    });
    assert.match(box.log(), /WARNING Could not generate the Home Assistant context/);
    assert.ok(!box.exists('/data/home/.claude/rules/home-assistant.md'));
});
