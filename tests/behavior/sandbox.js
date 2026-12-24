// Runs the add-on's real shell scripts in a throwaway folder, with stand-ins
// for Home Assistant (bashio, curl) and for the programs they start (ttyd,
// tmux, nginx, claude, ...). The stand-ins only write down how they were called.
//
// The scripts are copied unchanged except that absolute paths such as /data
// point into the throwaway folder. Output is translated back, so tests read
// the same paths as the scripts do.
'use strict';

const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const REPO = path.join(__dirname, '..', '..');
const ADDON = path.join(REPO, 'claude-terminal');
const PATHS = ['/data', '/config', '/opt/scripts', '/opt/ttyd', '/run/claude-terminal',
    '/usr/local/bin', '/root/.config/anthropic', '/root/.anthropic', '/tmp/claude-config'];
// Names the scripts get when run.sh installs them as commands
const INSTALLED_AS = { 'claude-doctor': 'health-check.sh' };
const COVERAGE = path.join(REPO, '.tools', 'coverage');

const BASHIO = `
log() { local level=$1; shift; printf '%s %s\\n' "$level" "$*" >> "$SANDBOX/log"; }
bashio::log.info() { log INFO "$@"; }
bashio::log.warning() { log WARNING "$@"; }
bashio::log.error() { log ERROR "$@"; }
bashio::config() {
    local value
    # Home Assistant does not answer: nothing comes back, and it counts as failed
    [ ! -f "$SANDBOX/settings-down" ] || return 1
    value=$(jq -r --arg k "$1" '.[$k] | if type == "array" then .[] elif . == null then "" else . end' "$SANDBOX/options.json")
    # No line end, just like the real one
    if [ -z "$value" ]; then printf '%s' "\${2:-null}"; else printf '%s' "$value"; fi
}
bashio::config.has_value() { [ "$(bashio::config "$1")" != null ]; }
bashio::addon.version() { echo 9.9.9; }
bashio::addon.port() { [ -f "$SANDBOX/port" ] && cat "$SANDBOX/port"; }
bashio::exit.nok() { log ERROR "$@"; exit 1; }
# Real bashio also makes a script stop at unset variables and failing commands
case "$0" in */run.sh | */persist-install* | */health-check.sh | */claude-doctor) set -Eeuo pipefail ;; esac
PS4='+\${BASH_SOURCE[0]}:\${LINENO} '
exec {BASH_XTRACEFD}>>"$SANDBOX/trace"
set -x
`;

// One recorder for every program. Fields end with \\x1f, calls with \\x1e.
const RECORDER = `#!/bin/sh
name=$(basename "$0")
# Built first, written at once: calls from background jobs must not mix
call=$(printf '%s\\037' "$name" "$@"; printf '\\036')
printf '%s' "$call" >> "$SANDBOX/calls"
env > "$SANDBOX/env.$name"
[ -x "$SANDBOX/replies/$name" ] && exec "$SANDBOX/replies/$name" "$@"
exit 0
`;
// The add-on's Alpine has busybox versions of these, which can do less
const BUSYBOX = ['awk', 'basename', 'cat', 'chmod', 'cp', 'cut', 'date', 'df', 'dirname', 'find', 'grep', 'head',
    'ls', 'mkdir', 'mktemp', 'mv', 'readlink', 'rm', 'rmdir', 'sed', 'sort', 'tail', 'timeout', 'touch', 'tr', 'wc', 'xargs'];
const busybox = spawnSync('sh', ['-c', 'command -v busybox']).stdout.toString().trim();

const RECORDED = ['nginx', 'ttyd', 'tmux', 'claude', 'uv', 'uvx', 'apk', 'pip3', 'curl', 'sleep'];

function defaultOptions() {
    const yaml = fs.readFileSync(path.join(ADDON, 'config.yaml'), 'utf8');
    const block = yaml.match(/^options:\n((?: {2}.*\n)+)/m)[1];
    return Object.fromEntries(block.trimEnd().split('\n').map((line) => {
        const [, key, value] = line.match(/^ {2}(\w+): (.*)$/);
        return [key, JSON.parse(value)];
    }));
}

class Sandbox {
    constructor(t, { options = {}, port = null, supervisor = true } = {}) {
        this.root = fs.mkdtempSync(path.join(os.tmpdir(), 'addon-'));
        t.after(() => fs.rmSync(this.root, { recursive: true, force: true }));
        for (const dir of ['bin', 'replies', 'data', 'config', 'opt/scripts', 'run', 'usr/local/bin', 'root/.config', 'tmp']) {
            fs.mkdirSync(path.join(this.root, dir), { recursive: true });
        }
        this.supervisor = supervisor;
        this.write('/options.json', JSON.stringify({ ...defaultOptions(), ...options }));
        this.write('/bashio.sh', BASHIO);
        this.write('/log', '');
        this.write('/calls', '');
        if (port !== null) this.write('/port', String(port));
        if (busybox) for (const name of BUSYBOX) fs.symlinkSync(busybox, this.at(`/bin/${name}`));
        for (const name of RECORDED) this.write(`/bin/${name}`, RECORDER, 0o755);
        this.reply('sleep', '[ "$1" = 21600 ] && exit 1\nexec /bin/sleep "$1"');
        this.reply('curl', 'exit 22'); // no network
        for (const file of ['run.sh', ...fs.readdirSync(path.join(ADDON, 'scripts')).map((f) => `scripts/${f}`)]) {
            const to = file === 'run.sh' ? '/run.sh' : `/opt/${file}`;
            const text = this.inside(fs.readFileSync(path.join(ADDON, file), 'utf8'))
                .replace(/^#!\/usr\/bin\/with-contenv bashio/, '#!/bin/bash');
            this.write(to, text, file.endsWith('.sh') ? 0o755 : 0o644);
        }
    }

    // Every mention of these paths moves into the sandbox, wherever it stands:
    // a test must never touch the real /config or /data of this machine.
    inside(text) {
        const names = PATHS.map((p) => p.replace(/[.]/g, '\\.')).join('|');
        return text.replace(new RegExp(`(^|[^\\w/.])(${names})(?![\\w-])`, 'gm'), `$1${this.root}$2`);
    }

    outside(text) { return text.replaceAll(this.root, ''); }

    at(file) { return path.join(this.root, file); }

    exists(file) { return fs.existsSync(this.at(file)); }

    read(file) { return this.outside(fs.readFileSync(this.at(file), 'utf8')); }

    write(file, text, mode = 0o644) {
        fs.mkdirSync(path.dirname(this.at(file)), { recursive: true });
        fs.writeFileSync(this.at(file), text);
        fs.chmodSync(this.at(file), mode);
    }

    // What a program answers, as a small shell script
    reply(name, script) { this.write(`/replies/${name}`, `#!/bin/sh\n${script}\n`, 0o755); }

    async run(file, args = [], env = {}) {
        const out = fs.openSync(this.at('/out'), 'w');
        const child = spawn('bash', [this.at(file), ...args], {
            cwd: this.at('/config'),
            detached: true, // own process group, so background jobs can be stopped too
            stdio: ['ignore', out, out],
            env: {
                PATH: `${this.at('/bin')}:${this.at('/usr/local/bin')}:${process.env.PATH}`,
                SANDBOX: this.root,
                BASH_ENV: this.at('/bashio.sh'),
                HOME: this.at('/data/home'),
                LANG: 'C.UTF-8',
                ...(this.supervisor ? { SUPERVISOR_TOKEN: 'supervisor-secret' } : {}),
                ...env,
            },
        });
        const code = await new Promise((resolve, reject) => {
            const timer = setTimeout(() => { reject(new Error(`${file} did not finish: ${this.log()}`)); this.stop(child); }, 20000);
            child.on('exit', (status) => { clearTimeout(timer); resolve(status); });
        });
        // Let background jobs get going, or finish when the test says what to wait for
        const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
        await pause(300);
        for (let i = 0; this.until && !this.until() && i < 200; i++) await pause(50);
        this.stop(child);
        fs.closeSync(out);
        this.recordLines();
        return { code, out: this.read('/out') };
    }

    stop(child) {
        try { process.kill(-child.pid, 'SIGKILL'); } catch { /* already gone */ }
    }

    recordLines() {
        if (!this.exists('/trace')) return;
        const hits = new Set();
        for (const [, file, line] of this.read('/trace').matchAll(/^\++(\S*):(\d+) /gm)) {
            const base = path.basename(file);
            const name = INSTALLED_AS[base] || (base.endsWith('.sh') ? base : `${base}.sh`);
            if (fs.existsSync(path.join(ADDON, 'scripts', name)) || name === 'run.sh') hits.add(`${name}:${line}`);
        }
        fs.mkdirSync(COVERAGE, { recursive: true });
        fs.appendFileSync(path.join(COVERAGE, 'lines'), [...hits].join('\n') + '\n');
    }

    log() { return this.read('/log'); }

    calls(name) {
        const all = this.read('/calls').split('\x1e').filter(Boolean)
            .map((call) => call.split('\x1f').slice(0, -1));
        return name ? all.filter((c) => c[0] === name).map((c) => c.slice(1)) : all;
    }

    env(name) {
        return Object.fromEntries(this.read(`/env.${name}`).split('\n').filter((l) => l.includes('='))
            .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
    }
}

module.exports = { Sandbox, ADDON };
