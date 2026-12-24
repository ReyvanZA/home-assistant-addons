#!/bin/bash
# Builds the real image and boots it twice: once open (no Supervisor, as in a
# local run) and once closed (a token but no reachable Supervisor), where any
# outside client must get a 403. Same test as .github/workflows/build-test.yml.
set -euo pipefail
cd "$(dirname "$0")/.."

IMAGE=test/claude-terminal:check
docker build -q --build-arg BUILD_FROM=ghcr.io/home-assistant/amd64-base:3.24 -t "$IMAGE" ./claude-terminal

boot_test() {
    local mode=$1 expect_outside=$2; shift 2
    docker run -d --name boot-test -p 7681:7681 "$@" \
        -v "$(mktemp -d):/data" -v "$(mktemp -d):/config" \
        "$IMAGE" >/dev/null

    local ok=0
    for _ in $(seq 1 30); do
        if docker exec boot-test curl -fsS -o /dev/null http://127.0.0.1:7681/; then
            ok=1; break
        fi
        if [ "$(docker inspect -f '{{.State.Running}}' boot-test)" != "true" ]; then break; fi
        sleep 2
    done

    local ip outside ttyd_direct
    ip=$(docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' boot-test)
    outside=$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 http://localhost:7681/ || true)
    ttyd_direct=$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "http://${ip}:7682/" || true)

    echo "--- add-on log (${mode}) ---"
    docker logs boot-test 2>&1 | tee /tmp/boot.log
    echo "------------------"

    docker rm -f boot-test >/dev/null
    if [ "$ok" != 1 ]; then
        echo "FAIL (${mode}): web terminal did not answer on port 7681 within 60s"
        exit 1
    fi
    if [ "$outside" != "$expect_outside" ]; then
        echo "FAIL (${mode}): a non-ingress client got HTTP ${outside} on 7681, expected ${expect_outside}"
        exit 1
    fi
    if [ "$ttyd_direct" != 000 ]; then
        echo "FAIL (${mode}): ttyd answered on ${ip}:7682 (HTTP ${ttyd_direct}); it must listen on loopback only"
        exit 1
    fi
    if grep 'ERROR' /tmp/boot.log |
        grep -v -e 'Supervisor API' -e 'Something went wrong contacting the API' |
        grep -q .; then
        echo "FAIL (${mode}): startup logged an ERROR (other than bashio's expected Supervisor-API errors)"
        exit 1
    fi
    if ! grep -q 'Starting web terminal' /tmp/boot.log; then
        echo "FAIL (${mode}): run.sh never reached start_web_terminal"
        exit 1
    fi
    echo "OK (${mode}): booted, serves the terminal, outside client got ${outside}"
}

boot_test open 200
boot_test closed 403 -e SUPERVISOR_TOKEN=ci-no-supervisor
