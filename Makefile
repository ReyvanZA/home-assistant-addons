# make check-quick  after every edit, seconds
# make check        before a task is called done
# make check-full   before a merge, and in CI
# make ratchet      record improvements in quality-baseline.json (refuses worse values)
.PHONY: e2e tools check-quick check check-full ratchet lint secrets test quality workflows history dependencies boot
.DEFAULT_GOAL := check
SHELL := /bin/bash

PRODUCT_SH := claude-terminal/run.sh $(wildcard claude-terminal/scripts/*.sh)
REPO_SH    := $(wildcard scripts/*.sh tools/*.sh)
BIN        := .tools/venv/bin
SECRETLINT := .tools/node/node_modules/.bin/secretlint --secretlintrc .tools/node/.secretlintrc.json

tools: .tools/ready
.tools/ready: tools/requirements.txt tools/package.json
	@mkdir -p .tools/node && cp tools/package.json .tools/node/
	@python3 -m venv .tools/venv && $(BIN)/pip install -q --disable-pip-version-check -r tools/requirements.txt
	@npm install --prefix .tools/node --no-audit --loglevel=error --no-fund
	@touch $@

check-quick: tools
	@$(BIN)/python tools/quality.py duplicates

check: tools lint secrets test quality
	@echo "check: PASS"

check-full: check history workflows dependencies e2e boot
	@echo "check-full: PASS (read any NOT RUN lines above)"

ratchet: tools
	@$(BIN)/python tools/quality.py ratchet

lint:
	@bash -n $(PRODUCT_SH) $(REPO_SH)
	@$(BIN)/shellcheck -s bash -S warning -e SC1008,SC1091 $(PRODUCT_SH) $(REPO_SH)
	@$(BIN)/hadolint --no-color --failure-threshold error --ignore DL3006 --ignore DL3018 claude-terminal/Dockerfile
	@$(BIN)/yamllint --no-warnings -d '{extends: relaxed, rules: {line-length: disable, new-line-at-end-of-file: disable}}' claude-terminal/*.yaml repository.yaml .github/workflows
	@$(BIN)/actionlint -shellcheck= -pyflakes=
	@python3 -m json.tool .claude/settings.json >/dev/null
	@echo "lint: ok"

secrets:
	@cp .secretlintrc.json .tools/node/
	@git ls-files -z --cached --others --exclude-standard | xargs -0 $(SECRETLINT) --no-glob
	@echo "secrets: ok"

test:
	@rm -rf .tools/coverage
	@node --test tests/*.test.js tests/behavior/*.test.js

quality:
	@$(BIN)/python tools/quality.py check

# --- check-full only ---

# Needs the full git history (in CI: fetch-depth 0)
history:
	@git log -p --all | $(SECRETLINT) --stdinFileName=history.txt
	@echo "secrets in history: ok"

workflows:
	@$(BIN)/python tools/quality.py workflows

# ha-mcp is installed at run time; audit what it would pull in today
dependencies:
	@$(BIN)/python tools/quality.py dependencies

# Real browser, nginx, ttyd and tmux; only Claude is a stand-in
e2e:
	@if command -v nginx ttyd tmux >/dev/null && NODE_PATH=$$(npm root -g) node -e "require('playwright')" 2>/dev/null; then \
		NODE_PATH=$$(npm root -g) node --test tests/e2e/*.test.js; \
	else echo "e2e: NOT RUN (needs nginx, ttyd, tmux and Playwright)"; fi

# Real boot of the real image. Needs Docker and access to ghcr.io.
boot:
	@if docker info >/dev/null 2>&1; then tools/boot-test.sh; \
	else echo "boot: NOT RUN (no Docker here); CI runs it"; fi
