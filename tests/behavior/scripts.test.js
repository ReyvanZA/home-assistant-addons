// What the helper commands do. Same rules as startup.test.js.
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const { Sandbox } = require('./sandbox.js');

const LOGIN = 'https://claude.com/cai/oauth/authorize?code=true&client_id=abc&state=xyz_123';

// --- Login link ---

const screen = (box, text) => {
    box.write('/screen', text);
    box.reply('tmux', '[ "$1" = capture-pane ] && cat "$SANDBOX/screen"; exit 0');
};
const loginLink = async (t, text) => {
    const box = new Sandbox(t);
    screen(box, text);
    const { code } = await box.run('/opt/scripts/claude-login-url.sh');
    return { code, link: box.exists('/config/claude-login-url.txt') ? box.read('/config/claude-login-url.txt').trim() : null };
};

test('the login link is found when the terminal breaks it over several lines', async (t) => {
    const broken = `Open this:\n\n${LOGIN.slice(0, 30)}\n${LOGIN.slice(30, 60)}\n${LOGIN.slice(60)}\n\nPaste code here\n`;
    assert.deepStrictEqual(await loginLink(t, broken), { code: 0, link: LOGIN });
});

test('the login link is found inside a frame', async (t) => {
    const framed = `│ ${LOGIN.slice(0, 40)} │\n│ ${LOGIN.slice(40)} │\n\n`;
    assert.deepStrictEqual(await loginLink(t, framed), { code: 0, link: LOGIN });
});

test('text right below the login link does not end up in it (B25)', async (t) => {
    // What `claude auth login` prints; the short link of Claude Code 2.1.334 and later
    const short = 'https://claude.ai/oauth/authorize?z-GdrP3_T_RyUKG1G1504-U65hGQe2wmEanMifLy3lXQs';
    for (const link of [LOGIN, short]) {
        for (const below of ['Paste code here if prompted >', '────────', '> ', '  Paste code here']) {
            assert.strictEqual((await loginLink(t, `${link}\n${below}\n`)).link, link, below);
            assert.strictEqual((await loginLink(t, `${link.slice(0, 40)}\n${link.slice(40)}\n${below}\n`)).link, link, below);
        }
        assert.strictEqual((await loginLink(t, `Visit: ${link} (c to copy)\nword\n`)).link, link);
    }
});

test('another Claude link is not mistaken for the login link', async (t) => {
    assert.deepStrictEqual(await loginLink(t, 'https://claude.ai/code/session_1\n\n'), { code: 1, link: null });
    assert.strictEqual((await loginLink(t, `${LOGIN}\n\nhttps://claude.ai/code/session_1\n\n`)).link, LOGIN);
});

test('a link on a look-alike address is not taken for the login link (B21)', async (t) => {
    for (const link of ['https://claude.ai.evil.com/oauth/authorize?x=1', 'https://evil.example/oauth/authorize?u=https://claude.ai/',
        'https://evil.example/https://claude.ai.x/oauth/authorize']) {
        assert.deepStrictEqual(await loginLink(t, `${link}\n\n`), { code: 1, link: null }, link);
    }
});

test("the login link is read from Claude's own window, also when another one is open (B12)", async (t) => {
    const box = new Sandbox(t);
    screen(box, `${LOGIN}\n\n`);
    await box.run('/opt/scripts/claude-login-url.sh', ['--print']);
    const args = box.calls('tmux').find((c) => c[0] === 'capture-pane');
    assert.strictEqual(args[args.indexOf('-t') + 1], 'claude:^.{top-left}');
});

// Runs the watcher for a number of rounds; onRound can change the world in
// between. Returns the links it announced to Home Assistant.
const watch = async (t, rounds, { online = () => true, loggedIn = () => false, account = () => 'a', calls = [], text = `${LOGIN}\n\n`, texts = () => text } = {}) => {
    const box = new Sandbox(t);
    screen(box, texts(0));
    box.write('/usr/local/bin/claude-login-url', box.read('/opt/scripts/claude-login-url.sh').replaceAll('/config', box.at('/config')), 0o755);
    fs.mkdirSync(box.at('/data/home/.claude'), { recursive: true });
    for (let i = 0; i <= rounds; i++) {
        box.write(`/round/${i}`, `${online(i) ? 0 : 22} ${loggedIn(i) ? '99999999999999' : '1000'} ${account(i)}`);
        box.write(`/screens/${i}`, texts(i));
    }
    const enter = `read -r code expires account < "$SANDBOX/round/$n"; echo "$code" > "$SANDBOX/code"; cat "$SANDBOX/screens/$n" > "$SANDBOX/screen"
printf '{"claudeAiOauth":{"expiresAt":%s,"accessToken":"%s"}}' "$expires" "$account" > "$HOME/.claude/.credentials.json"`;
    box.write('/n', '0');
    box.reply('sleep', `n=$(($(cat "$SANDBOX/n") + 1)); echo "$n" > "$SANDBOX/n"
[ "$n" -ge ${rounds} ] && kill -9 $PPID
${enter}`);
    box.reply('curl', 'exit "$(cat "$SANDBOX/code")"');
    box.write('/code', online(0) ? '0' : '22');
    box.write('/data/home/.claude/.credentials.json', `{"claudeAiOauth":{"expiresAt":${loggedIn(0) ? '99999999999999' : '1000'},"accessToken":"${account(0)}"}}`);
    await box.run('/opt/scripts/login-url-watcher.sh');
    calls.push(...box.calls('curl'));
    return calls.filter((c) => c.at(-1).endsWith('/persistent_notification/create'))
        .map((c) => JSON.parse(c[c.indexOf('-d') + 1]).message);
};

test('the login link is announced in Home Assistant, once', async (t) => {
    const sent = await watch(t, 4);
    assert.strictEqual(sent.length, 1);
    assert.ok(sent[0].includes(`(${LOGIN})`));
});

test('the announcement is repeated until Home Assistant has taken it (B13)', async (t) => {
    assert.strictEqual((await watch(t, 5, { online: (i) => i >= 2 })).length, 3);
});

test('a login link that has been used is not announced again when the login needs renewing (B8)', async (t) => {
    assert.strictEqual((await watch(t, 6, { loggedIn: (i) => i >= 2 && i < 4 })).length, 1);
    assert.strictEqual((await watch(t, 6, { loggedIn: (i) => i < 3 })).length, 1);
});

test('the login link is also announced when you are still logged in (B24)', async (t) => {
    // /login to switch accounts, while the old login still works
    assert.strictEqual((await watch(t, 4, { loggedIn: () => true })).length, 1);
});

test('an older login link further up is not announced again after you have logged in', async (t) => {
    const newer = LOGIN.replace('xyz_123', 'newer');
    // First the old one, then a second below it, which is gone once you are in
    const texts = [`${LOGIN}\n\n`, `${LOGIN}\n\n${newer}\n\n`, `${LOGIN}\n\n`];
    const sent = await watch(t, 6, { loggedIn: (i) => i >= 4, texts: (i) => texts[Math.min(2, Math.floor(i / 2))] });
    assert.strictEqual(sent.length, 2);
    assert.ok(sent[0].includes(LOGIN) && sent[1].includes(newer));
});

test('the announcement goes when the login changes, not before', async (t) => {
    const taken = async (options) => {
        const calls = [];
        await watch(t, 5, { ...options, calls });
        // The first one clears what an earlier start left behind
        return calls.filter((c) => c.at(-1).endsWith('/persistent_notification/dismiss')).length - 1;
    };
    assert.strictEqual(await taken({ loggedIn: () => true }), 0, 'gone while you still had to log in');
    assert.strictEqual(await taken({ loggedIn: () => true, account: (i) => (i < 3 ? 'old' : 'new') }), 1);
    assert.strictEqual(await taken({ loggedIn: (i) => i >= 3 }), 1);
});

test('without a login link nothing is announced', async (t) => {
    assert.strictEqual((await watch(t, 3, { text: 'https://claude.ai/code/session_1\n\n' })).length, 0);
});

// --- Extra packages ---

const saved = (box) => JSON.parse(box.read('/data/persistent-packages.json'));

test('an extra package is installed, remembered once, and can be forgotten', async (t) => {
    const box = new Sandbox(t);
    const pkg = (...args) => box.run('/opt/scripts/persist-install.sh', args);
    await pkg('apk', 'htop');
    await pkg('apk', 'htop');
    await pkg('pip', 'Requests');
    await pkg('pip', 'requests');
    assert.deepStrictEqual(saved(box), { apk_packages: ['htop'], pip_packages: ['Requests'] });
    assert.match((await pkg('list')).out, /htop[\s\S]*Requests/);
    await pkg('remove', 'apk', 'htop');
    assert.deepStrictEqual(saved(box).apk_packages, []);
});

test('removing a package works in any spelling, and says so when there is nothing to remove (B14)', async (t) => {
    const box = new Sandbox(t);
    box.write('/data/persistent-packages.json', '{"apk_packages": ["htop"], "pip_packages": ["Requests", "pandas"]}');
    const remove = (...args) => box.run('/opt/scripts/persist-install.sh', ['remove', ...args]);
    assert.strictEqual((await remove('pip', 'requests')).code, 0);
    const missing = await remove('apk', 'vim');
    assert.strictEqual(missing.code, 1);
    assert.match(missing.out, /'vim' is not in the persistent apk packages/);
    assert.deepStrictEqual(saved(box), { apk_packages: ['htop'], pip_packages: ['pandas'] });
});

test('a damaged package list is set aside, and installing goes on', async (t) => {
    const box = new Sandbox(t);
    box.write('/data/persistent-packages.json', '{oops');
    assert.strictEqual((await box.run('/opt/scripts/persist-install.sh', ['apk', 'htop'])).code, 0);
    assert.deepStrictEqual(saved(box).apk_packages, ['htop']);
    const aside = fs.readdirSync(box.at('/data')).filter((name) => name.includes('.damaged.'));
    assert.deepStrictEqual(aside.map((name) => box.read(`/data/${name}`)), ['{oops']);
});

test('a package list with only one of the two kinds is fine', async (t) => {
    const box = new Sandbox(t);
    box.write('/data/persistent-packages.json', '{"apk_packages": ["htop"]}');
    await box.run('/opt/scripts/persist-install.sh', ['list']);
    await box.run('/opt/scripts/persist-install.sh', ['pip', 'requests']);
    assert.deepStrictEqual(saved(box), { apk_packages: ['htop'], pip_packages: ['requests'] });
    assert.deepStrictEqual(fs.readdirSync(box.at('/data')).filter((name) => name.startsWith('persistent')), ['persistent-packages.json']);
});

test('installing several packages at the same moment never empties the list', async (t) => {
    const box = new Sandbox(t);
    box.write('/data/persistent-packages.json', '{"apk_packages": ["keep"], "pip_packages": []}');
    await Promise.all(['a', 'b', 'c', 'd', 'e'].map((name) => box.run('/opt/scripts/persist-install.sh', ['apk', name])));
    assert.ok(saved(box).apk_packages.includes('keep'));
});

test('a package name with quotes is stored as it is', async (t) => {
    const box = new Sandbox(t);
    const odd = 'a"b] | del(.) #';
    await box.run('/opt/scripts/persist-install.sh', ['pip', odd]);
    assert.deepStrictEqual(saved(box), { apk_packages: [], pip_packages: [odd] });
});

test('a package that fails to install is not remembered', async (t) => {
    const box = new Sandbox(t);
    box.reply('apk', 'exit 1');
    assert.strictEqual((await box.run('/opt/scripts/persist-install.sh', ['apk', 'nope'])).code, 1);
    assert.deepStrictEqual(saved(box).apk_packages, []);
});

test('wrong use of the package command explains itself and fails', async (t) => {
    const box = new Sandbox(t);
    for (const args of [['apk'], ['pip'], ['remove'], ['remove', 'apk'], ['remove', 'npm', 'x'], ['dance']]) {
        const { code, out } = await box.run('/opt/scripts/persist-install.sh', args);
        assert.strictEqual(code, 1, args.join(' '));
        assert.match(out, /Error/);
    }
});

// --- What Claude is told about your Home Assistant ---

const homeAssistant = (box) => box.reply('curl', `
for url; do :; done
case "$url" in
  */core/info) echo '{"data":{"version":"2026.12.1","machine":"qemux86-64"}}' ;;
  */host/info) echo '{"data":{"operating_system":"Home Assistant OS","hostname":"ha"}}' ;;
  */addons) echo '{"data":{"addons":[{"name":"Mosquitto","slug":"core_mosquitto","version":"6","state":"started"}]}}' ;;
  */states) echo '[{"entity_id":"light.a"},{"entity_id":"light.b"},{"entity_id":"switch.c"}]' ;;
  */api/config) echo '{"version":"2026.12.1","time_zone":"Europe/Amsterdam","location_name":"Home"}' ;;
  */error_log) echo '404: Not Found' ;;
esac`);

const SUMMARY = '/data/home/.claude/rules/home-assistant.md';
const summary = async (t, args = [], prepare = homeAssistant) => {
    const box = new Sandbox(t);
    prepare(box);
    return { box, ...(await box.run('/opt/scripts/ha-context.sh', args)) };
};

test('the summary lists the version, the time zone, the add-ons and how many entities there are (B2)', async (t) => {
    const { box, code } = await summary(t);
    assert.strictEqual(code, 0);
    const text = box.read(SUMMARY);
    assert.match(text, /\*\*Home Assistant\*\*: 2026\.12\.1/);
    assert.match(text, /\*\*Timezone\*\*: Europe\/Amsterdam/);
    assert.match(text, /- Mosquitto v6 \(started\)/);
    assert.match(text, /\| light \| 2 \|[\s\S]*\*\*Total: 3 entities\*\*/);
    assert.deepStrictEqual(fs.readdirSync(box.at('/data/home/.claude/rules')), ['home-assistant.md']);
});

test('the summary contains no log lines and no secrets', async (t) => {
    const { box } = await summary(t);
    assert.doesNotMatch(box.read(SUMMARY), /supervisor-secret|404/);
    assert.ok(!box.calls('curl').some((c) => /error_log|\/logs/.test(c.at(-1))));
});

test('the summary tells Claude how to keep Home Assistant repairable', async (t) => {
    const text = (await summary(t)).box.read(SUMMARY);
    assert.match(text, /Copy a file in `\/config` before you change it/);
    assert.match(text, /Never restart on a failed check/);
    assert.match(text, /Never use inline dashboard resources/);
});

test('the full summary also names the entities', async (t) => {
    assert.match((await summary(t, ['--full'])).box.read(SUMMARY), /- `light\.a`\n- `light\.b`/);
});

test('the summary waits for Home Assistant, which starts later than the add-on (B2)', async (t) => {
    const late = (answersAfter) => (box) => {
        homeAssistant(box);
        fs.renameSync(box.at('/replies/curl'), box.at('/replies/ready'));
        box.write('/n', '0');
        box.reply('sleep', 'echo $(($(cat "$SANDBOX/n") + 1)) > "$SANDBOX/n"');
        box.reply('curl', `[ "$(cat "$SANDBOX/n")" -ge ${answersAfter} ] && exec "$SANDBOX/replies/ready" "$@"; echo '502: Bad Gateway'`);
    };
    assert.match((await summary(t, ['--wait'], late(3))).box.read(SUMMARY), /2026\.12\.1/);
    const never = await summary(t, ['--wait'], late(1000));
    assert.strictEqual(never.code, 1);
    assert.strictEqual(never.box.calls('sleep').length, 60);
});

test('when Home Assistant does not answer, the summary of last time stays', async (t) => {
    const { box, code } = await summary(t, [], (b) => {
        b.reply('curl', "echo '502: Bad Gateway'");
        b.write(SUMMARY, 'last time');
    });
    assert.strictEqual(code, 1);
    assert.strictEqual(box.read(SUMMARY), 'last time');
});

test('the summary of older versions is cleaned up, your own notes are not', async (t) => {
    const OLD = '/data/home/CLAUDE.md';
    const old = await summary(t, [], (b) => { homeAssistant(b); b.write(OLD, '> Auto-generated by Claude Terminal add-on. Run'); });
    assert.ok(!old.box.exists(OLD));
    assert.match(old.box.read(`${OLD}.old`), /Auto-generated/);
    const own = await summary(t, [], (b) => { homeAssistant(b); b.write(OLD, 'mine'); b.write('/data/home/.claude/CLAUDE.md', 'mine too'); });
    assert.strictEqual(own.box.read(OLD), 'mine');
    assert.strictEqual(own.box.read('/data/home/.claude/CLAUDE.md'), 'mine too');
});

test('the summary command refuses to run outside Home Assistant', async (t) => {
    const { code, out } = await new Sandbox(t, { supervisor: false }).run('/opt/scripts/ha-context.sh');
    assert.strictEqual(code, 1);
    assert.match(out, /SUPERVISOR_TOKEN not set/);
});

// --- Status bar and self-test ---

test('the status bar shows whether you are logged in and whether Home Assistant answers', async (t) => {
    const box = new Sandbox(t);
    const bar = async () => (await box.run('/opt/scripts/tmux-status.sh')).out;
    const GREEN = 'colour114', ORANGE = 'colour208', RED = 'colour203';
    box.reply('curl', 'printf 200');
    assert.match(await bar(), new RegExp(`${RED}\\]Auth.*${GREEN}\\]HA`));
    box.write('/data/home/.claude/.credentials.json', '{"claudeAiOauth":{"expiresAt":1000}}');
    box.reply('curl', 'printf 502');
    assert.match(await bar(), new RegExp(`${ORANGE}\\]Auth.*${ORANGE}\\]HA`));
    box.write('/data/home/.claude/.credentials.json', '{"claudeAiOauth":{"expiresAt":99999999999999}}');
    assert.match(await bar(), new RegExp(`${GREEN}\\]Auth`));
});

test('the status bar shows you as logged in when you use a login token (B15)', async (t) => {
    const { out } = await new Sandbox(t).run('/opt/scripts/tmux-status.sh', [], { CLAUDE_CODE_OAUTH_TOKEN: 'x' });
    assert.match(out, /colour114\]Auth/);
});

test('the self-test reports a Claude that does not run, and still finishes the other checks', async (t) => {
    const box = new Sandbox(t);
    box.reply('claude', 'exit 127');
    const { code } = await box.run('/opt/scripts/health-check.sh');
    assert.ok(code > 0);
    assert.match(box.log(), /ERROR Claude CLI is present but fails to run/);
    assert.match(box.log(), /Network Connectivity Check[\s\S]*check\(s\) failed/);
});

test('the self-test counts it as a failure when Claude cannot be reached (B16)', async (t) => {
    const good = new Sandbox(t);
    good.reply('curl', 'exit 0');
    good.write('/bin/host', '#!/bin/sh\nexit 0\n', 0o755);
    const before = (await good.run('/opt/scripts/health-check.sh')).code;
    const offline = new Sandbox(t);
    offline.write('/bin/host', '#!/bin/sh\nexit 0\n', 0o755);
    offline.reply('curl', 'case "$*" in *api.anthropic.com*) exit 7;; esac');
    assert.strictEqual((await offline.run('/opt/scripts/health-check.sh')).code, before + 1);
    assert.match(offline.log(), /ERROR Cannot reach Anthropic API/);
});
