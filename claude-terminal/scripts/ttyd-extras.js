// Browser-side additions to ttyd's own page. build-ttyd-index.sh injects
// this file as the one <script> added to ttyd 1.7.7's built-in index.html
// at image build time, and run.sh serves the result with `ttyd --index`.
// Nothing else in ttyd's page is changed: keep it that way, and keep this
// file small and dependency-free.
//
// OSC 52 (#125): tmux's drag-copy binding and Claude Code's own copy both
// send the text out as an OSC 52 escape sequence, but ttyd registers no
// handler for it, so xterm.js dropped the sequence and nothing reached the
// browser clipboard. This registers one on ttyd's xterm.js instance
// (window.term). Clipboard READ requests (`52;c;?`) are refused: answering
// them would let any process that can write to the terminal read the
// user's clipboard.
//
// Shift+Enter: xterm.js sends a plain carriage return for it, so Claude
// Code submits the prompt. Claude's /terminal-setup can't fix that here (it
// only knows desktop terminal apps), so send backslash + return instead,
// which Claude Code reads as "insert a newline" (and bash as a line
// continuation).
//
// Key bar: a touch keyboard has no Esc, Tab or arrow keys and no way to paste
// into the terminal, so phones and tablets get a row of buttons for them,
// kept above the on-screen keyboard. Where the browser does not let the page
// read the clipboard (plain HTTP, the Home Assistant app), Paste opens a box
// to paste into. The bar follows zomtec/ha-claude-terminal, the box
// ESJavadex/claude-code-ha.
//
// The decoder, key filter, text cleaner and arrow keys are pure and exported
// for the Node tests in tests/.
(function (root) {
    'use strict';

    // Cap on one clipboard write, in base64 characters (~750 KB of text)
    var OSC52_MAX = 1000000;

    // Strict base64: a multiple of 4, padding only where the length needs it.
    // This regex is the only validation. Node's Buffer (used by the tests)
    // silently truncates malformed input while the browser's atob throws, so
    // anything looser would let the tests accept input the browser rejects.
    var BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

    function b64ToBytes(b64) {
        if (typeof Buffer !== 'undefined') return Uint8Array.from(Buffer.from(b64, 'base64'));
        return Uint8Array.from(atob(b64), function (c) { return c.charCodeAt(0); });
    }

    // Line breaks and tabs are the only control characters that belong in
    // copied text. The others are commands to a terminal: a program could
    // hide them in a copy, so that your next paste ends early and runs
    // something. A lone carriage return would press Enter.
    function cleanText(text) {
        return text.replace(/\r\n?/g, '\n')
            // eslint-disable-next-line no-control-regex
            .replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, '');
    }

    // Decode an OSC 52 payload, `<selection>;<base64 | '?'>`. Returns
    // { kind: 'write', text } | { kind: 'read' } | { kind: 'oversize' } |
    // { kind: 'invalid' }. Invalid UTF-8 decodes lossily to U+FFFD.
    function decodeOsc52(data) {
        if (typeof data !== 'string') return { kind: 'invalid' };
        var i = data.indexOf(';');
        if (i === -1) return { kind: 'invalid' };

        var payload = data.slice(i + 1);
        if (payload === '?') return { kind: 'read' };
        if (payload.length > OSC52_MAX) return { kind: 'oversize' };
        if (!BASE64.test(payload)) return { kind: 'invalid' };

        try {
            return { kind: 'write', text: cleanText(new TextDecoder().decode(b64ToBytes(payload))) };
        } catch (e) {
            return { kind: 'invalid' };
        }
    }

    // Shift+Enter alone (no Ctrl/Alt/Meta). Every event of that chord is
    // claimed so xterm.js never also sends its own CR; only keydown inputs.
    function isShiftEnter(event) {
        return event.key === 'Enter' && event.shiftKey &&
            !event.ctrlKey && !event.altKey && !event.metaKey;
    }

    var SHIFT_ENTER_INPUT = '\\\r';

    // `app` is the terminal's application cursor mode, which tmux switches on
    function arrowInput(letter, app) {
        return (app ? '\x1bO' : '\x1b[') + letter;
    }

    var api = {
        decodeOsc52: decodeOsc52,
        cleanText: cleanText,
        isShiftEnter: isShiftEnter,
        arrowInput: arrowInput,
        SHIFT_ENTER_INPUT: SHIFT_ENTER_INPUT
    };
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
        return;
    }

    // --- Browser only below ---

    var win = root;
    var doc = win.document;

    // Fallback for when the async Clipboard API is missing (plain-HTTP Home
    // Assistant: not a secure context) or refuses. execCommand('copy') fires
    // a copy event; answering it here, ahead of xterm.js's own handler,
    // puts our text on the clipboard without moving focus out of the
    // terminal. Browsers only allow it shortly after a user gesture, which
    // the mouse release or keypress behind a copy usually is.
    function copyWithExecCommand(text) {
        var done = false;
        function onCopy(event) {
            event.clipboardData.setData('text/plain', text);
            event.preventDefault();
            event.stopImmediatePropagation();
            done = true;
        }
        doc.addEventListener('copy', onCopy, true);
        try {
            doc.execCommand('copy');
        } catch (e) {
            // Treated as not copied
        }
        doc.removeEventListener('copy', onCopy, true);
        return done;
    }

    function writeClipboard(text) {
        var clipboard = win.navigator.clipboard;
        if (win.isSecureContext && clipboard && typeof clipboard.writeText === 'function') {
            return clipboard.writeText(text).then(
                function () { return true; },
                function () { return copyWithExecCommand(text); }
            );
        }
        return Promise.resolve(copyWithExecCommand(text));
    }

    // One small message in the corner, replacing tmux's old "Not copied"
    // status-line hint now that the page knows whether a copy landed
    var toast = null;
    var toastTimer = 0;
    function notify(message, ok) {
        if (!toast) {
            toast = doc.createElement('div');
            toast.setAttribute('role', 'status');
            toast.style.cssText = 'position:fixed;right:12px;bottom:calc(var(--key-bar, 0px) + 12px);z-index:10;' +
                'padding:6px 10px;border-radius:4px;font:13px sans-serif;' +
                'background:#1a1b26;pointer-events:none;transition:opacity .3s;';
            doc.body.appendChild(toast);
        }
        toast.textContent = message;
        toast.style.color = ok ? '#c0caf5' : '#e0af68';
        toast.style.border = '1px solid ' + (ok ? '#414868' : '#d97757');
        toast.style.opacity = '1';
        win.clearTimeout(toastTimer);
        toastTimer = win.setTimeout(function () { toast.style.opacity = '0'; }, ok ? 1500 : 5000);
    }

    function onOsc52(data) {
        var result = decodeOsc52(data);
        if (result.kind === 'write' && result.text) {
            writeClipboard(result.text).then(function (ok) {
                notify(ok ? 'Copied to clipboard'
                    : 'The browser blocked the copy. Hold Shift (Option on Mac) while dragging instead.', ok);
            });
        }
        // Everything else (read requests, empty or invalid payloads) is
        // swallowed: nothing reaches the clipboard and nothing is answered.
        return true;
    }

    // --- Key bar (touch screens only) ---

    var BAR_HEIGHT = 44;
    var BUTTON = 'border:1px solid #414868;border-radius:4px;font:14px sans-serif;' +
        'background:#24283b;color:#c0caf5;';
    var KEYS = [
        { label: 'Esc', name: 'Escape', data: '\x1b' },
        { label: 'Tab', name: 'Tab', data: '\t' },
        { label: '\u2190', name: 'Left', arrow: 'D' },
        { label: '\u2191', name: 'Up', arrow: 'A' },
        { label: '\u2193', name: 'Down', arrow: 'B' },
        { label: '\u2192', name: 'Right', arrow: 'C' },
        { label: 'Paste', name: 'Paste', run: pasteClipboard }
    ];

    function button(label, name, run) {
        var el = doc.createElement('button');
        el.type = 'button';
        el.textContent = label;
        el.setAttribute('aria-label', name);
        // Keeps the focus where it is, so the on-screen keyboard stays as it is
        el.addEventListener('mousedown', function (event) { event.preventDefault(); });
        el.addEventListener('click', run);
        return el;
    }

    // A line break at the end is almost always copied by accident
    function sendPaste(text) {
        var clean = cleanText(text).replace(/\n+$/, '');
        if (clean) win.term.paste(clean);
    }

    var box = null;
    function closePasteBox() {
        if (box) box.remove();
        box = null;
        win.term.focus();
    }

    function openPasteBox() {
        if (box) return;
        box = doc.createElement('div');
        box.setAttribute('role', 'dialog');
        box.setAttribute('aria-label', 'Paste');
        box.style.cssText = 'position:fixed;left:8px;right:8px;z-index:11;padding:8px;' +
            'top:calc(var(--page-top, 0px) + 8px);' +
            'border:1px solid #d97757;border-radius:6px;background:#1a1b26;';
        var area = doc.createElement('textarea');
        area.setAttribute('aria-label', 'Text to paste');
        area.placeholder = 'Paste here (hold your finger down), then choose Insert';
        area.rows = 3;
        area.style.cssText = 'display:block;box-sizing:border-box;width:100%;margin-bottom:8px;' +
            'padding:6px;border:1px solid #414868;font:16px monospace;background:#24283b;color:#c0caf5;';
        area.setAttribute('autocapitalize', 'off');
        area.setAttribute('autocorrect', 'off');
        area.setAttribute('spellcheck', 'false');
        var insert = button('Insert', 'Insert', function () {
            var text = area.value;
            closePasteBox();
            sendPaste(text);
        });
        var cancel = button('Cancel', 'Cancel', closePasteBox);
        insert.style.cssText = cancel.style.cssText = BUTTON + 'padding:10px 16px;margin-right:8px;';
        box.appendChild(area);
        box.appendChild(insert);
        box.appendChild(cancel);
        doc.body.appendChild(box);
        area.focus();
    }

    function pasteClipboard() {
        var clipboard = win.navigator.clipboard;
        if (win.isSecureContext && clipboard && typeof clipboard.readText === 'function') {
            clipboard.readText().then(function (text) {
                if (text) sendPaste(text);
                else openPasteBox();
            }, openPasteBox);
        } else {
            openPasteBox();
        }
    }

    // The part of this page that is on screen. The on-screen keyboard can lie
    // over the page, and only the outermost window (Home Assistant, around
    // this frame) reliably knows how much is left. Null while you are zoomed
    // in: then less is on screen, but nothing should move.
    function visibleArea() {
        var view = win.visualViewport;
        var offset = 0;
        try {
            if (win.frameElement) {
                view = win.parent.visualViewport;
                offset = win.frameElement.getBoundingClientRect().top;
            }
        } catch (e) {
            // Inside a page from another address: use our own window
        }
        if (!view) return { top: 0, bottom: win.innerHeight };
        if (view.scale > 1.01) return null;
        return {
            top: Math.max(0, view.offsetTop - offset),
            bottom: Math.min(win.innerHeight, view.offsetTop + view.height - offset)
        };
    }

    var bar = null;
    var lastHeight = 0;
    function layout() {
        var area = visibleArea();
        if (!area) return;
        var barTop = Math.max(area.top, area.bottom - BAR_HEIGHT);
        var height = barTop - area.top;
        var root = doc.documentElement.style;
        bar.style.top = barTop + 'px';
        root.setProperty('--key-bar', (win.innerHeight - barTop) + 'px');
        root.setProperty('--page-top', area.top + 'px');
        doc.body.style.minHeight = '0';
        doc.body.style.marginTop = area.top + 'px';
        doc.body.style.height = height + 'px';
        if (height === lastHeight) return;
        lastHeight = height;
        // ttyd fits the terminal to its surroundings when the window resizes
        win.dispatchEvent(new win.Event('resize'));
    }

    function watchViewport(target) {
        var view = target.visualViewport;
        if (!view) return;
        view.addEventListener('resize', layout);
        view.addEventListener('scroll', layout);
        // Home Assistant's own window outlives this page
        win.addEventListener('pagehide', function () {
            view.removeEventListener('resize', layout);
            view.removeEventListener('scroll', layout);
        });
        win.addEventListener('pageshow', function (event) {
            if (!event.persisted) return;
            view.addEventListener('resize', layout);
            view.addEventListener('scroll', layout);
            layout();
        });
    }

    function addKeyBar() {
        bar = doc.createElement('div');
        bar.setAttribute('role', 'toolbar');
        bar.setAttribute('aria-label', 'Terminal keys');
        bar.style.cssText = 'position:fixed;left:0;right:0;z-index:9;box-sizing:border-box;' +
            'height:' + BAR_HEIGHT + 'px;padding:4px;display:flex;gap:4px;background:#1a1b26;' +
            'touch-action:manipulation;user-select:none;-webkit-user-select:none;';
        KEYS.forEach(function (key) {
            var el = button(key.label, key.name, key.run || function () {
                var app = win.term.modes.applicationCursorKeysMode;
                win.term.input(key.arrow ? arrowInput(key.arrow, app) : key.data, true);
            });
            el.style.cssText = BUTTON + 'flex:1;min-width:0;padding:0;';
            bar.appendChild(el);
        });
        doc.body.appendChild(bar);
        watchViewport(win);
        try {
            if (win.parent !== win) watchViewport(win.parent);
        } catch (e) {
            // Inside a page from another address
        }
        win.addEventListener('resize', layout);
        layout();
    }

    // ttyd creates window.term once its page has mounted, and the instance
    // has outlived reconnects so far; checking for a new one stays cheap
    // insurance against that changing.
    var registered = null;
    function attach() {
        var term = win.term;
        if (!term || term === registered || !term.parser) return;
        registered = term;
        term.parser.registerOscHandler(52, onOsc52);
        term.attachCustomKeyEventHandler(function (event) {
            if (!isShiftEnter(event)) return true;
            if (event.type === 'keydown') term.input(SHIFT_ENTER_INPUT, true);
            return false;
        });
        // "coarse": the main way to point is a finger, not a mouse
        if (!bar && win.matchMedia && win.matchMedia('(pointer: coarse)').matches) addKeyBar();
    }
    attach();
    win.setInterval(attach, 1000);

    win.ClaudeTerminal = api;
})(typeof self !== 'undefined' ? self : this);
