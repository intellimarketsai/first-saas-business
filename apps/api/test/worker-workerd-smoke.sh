#!/usr/bin/env bash
set -euo pipefail

PORT=8787
LOG_FILE="$(mktemp)"
pnpm exec wrangler dev --local --ip 127.0.0.1 --port "$PORT" >"$LOG_FILE" 2>&1 &
WORKER_PID=$!

cleanup() {
  kill "$WORKER_PID" >/dev/null 2>&1 || true
  wait "$WORKER_PID" 2>/dev/null || true
  rm -f "$LOG_FILE"
}
trap cleanup EXIT

READY=0
for _ in $(seq 1 40); do
  if curl --silent --fail "http://127.0.0.1:$PORT/health" >/dev/null; then
    READY=1
    break
  fi
  sleep 1
done

if [ "$READY" -ne 1 ]; then
  cat "$LOG_FILE"
  echo "Wrangler workerd server did not become ready." >&2
  exit 1
fi

HEALTH="$(curl --silent --show-error "http://127.0.0.1:$PORT/health")"
echo "$HEALTH" | grep -q '"status":"ok"'

AUTH_STATUS="$(curl --silent --output /dev/null --write-out '%{http_code}' "http://127.0.0.1:$PORT/products")"
test "$AUTH_STATUS" = "401"

READY_STATUS="$(curl --silent --output /dev/null --write-out '%{http_code}' "http://127.0.0.1:$PORT/ready")"
test "$READY_STATUS" = "503"

echo "Wrangler workerd smoke test passed."
