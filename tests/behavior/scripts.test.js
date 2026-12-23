// What the helper commands do today. Same rules as startup.test.js.
'use strict';

const test = require('node:test');
const assert = require('node:assert');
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

test('another Claude link is not mistaken for the login link', async (t) => {
    assert.deepStrictEqual(await loginLink(t, 'https://claude.ai/code/session_1\n\n'), { code: 1, link: null });
    assert.strictEqual((await loginLink(t, `${LOGIN}\n\nhttps://claude.ai/code/session_1\n\n`)).link, LOGIN);
});

test('the login link is sent to Home Assistant as a notification', async (t) => {
    const box = new Sandbox(t, { options: { ha_smart_context: false, enable_ha_mcp: false } });
    screen(box, `${LOGIN}\n\n`);
    await box.run('/run.sh');
    const sent = box.calls('curl').find((c) => c.at(-1).endsWith('/persistent_notification/create'));
    assert.match(JSON.parse(sent[sent.indexOf('-d') + 1]).message, new RegExp(LOGIN.replace(/[?.]/g, '\\$&')));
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

test('a package that fails to install is not remembered', async (t) => {
    const box = new Sandbox(t);
    box.reply('apk', 'exit 1');
    assert.strictEqual((await box.run('/opt/scripts/persist-install.sh', ['apk', 'nope'])).code, 1);
    assert.deepStrictEqual(saved(box).apk_packages, []);
});

test('wrong use of the package command explains itself and fails', async (t) => {
    const box = new Sandbox(t);
    for (const args of [['apk'], ['pip'], ['remove', 'apk'], ['remove', 'npm', 'x'], ['dance']]) {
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
  */api/config) echo '{"time_zone":"Europe/Amsterdam","location_name":"Home"}' ;;
  */error_log) echo '404: Not Found' ;;
esac`);

test('the summary lists the version, the time zone and how many entities there are', async (t) => {
    const box = new Sandbox(t);
    homeAssistant(box);
    box.write('/data/home/x', '');
    assert.strictEqual((await box.run('/opt/scripts/ha-context.sh')).code, 0);
    const text = box.read('/data/home/CLAUDE.md');
    assert.match(text, /\*\*Home Assistant\*\*: 2026\.12\.1/);
    assert.match(text, /\*\*Timezone\*\*: Europe\/Amsterdam/);
    assert.match(text, /\| light \| 2 \|[\s\S]*\*\*Total: 3 entities\*\*/);
    assert.doesNotMatch(text, /supervisor-secret/);
});

test('the full summary also names the entities', async (t) => {
    const box = new Sandbox(t);
    homeAssistant(box);
    box.write('/data/home/x', '');
    await box.run('/opt/scripts/ha-context.sh', ['--full']);
    assert.match(box.read('/data/home/CLAUDE.md'), /- `light\.a`\n- `light\.b`/);
});

test('KNOWN FAULT: the summary is saved where Claude does not look, without add-ons, and with an error page as log', async (t) => {
    const box = new Sandbox(t);
    homeAssistant(box);
    box.write('/data/home/x', '');
    await box.run('/opt/scripts/ha-context.sh');
    const text = box.read('/data/home/CLAUDE.md');
    assert.ok(!box.exists('/data/home/.claude/CLAUDE.md'));
    assert.doesNotMatch(text, /Mosquitto/);
    assert.match(text, /404: Not Found/);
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

test('the self-test reports a Claude that does not run, and still finishes the other checks', async (t) => {
    const box = new Sandbox(t);
    box.reply('claude', 'exit 127');
    const { code } = await box.run('/opt/scripts/health-check.sh');
    assert.ok(code > 0);
    assert.match(box.log(), /ERROR Claude CLI is present but fails to run/);
    assert.match(box.log(), /Network Connectivity Check[\s\S]*check\(s\) failed/);
});
