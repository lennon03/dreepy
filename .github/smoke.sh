#!/bin/bash
# smoke.sh <binary> [version-only]: --version must print the expected build; then the server must start and answer.
# Expects EXPECT_COMMIT and EXPECT_VERSION in the environment.
set -euo pipefail
bin="$1"
out=$("$bin" --version)
echo "$out"
echo "$out" | jq -e --arg c "$EXPECT_COMMIT" --arg v "$EXPECT_VERSION" '.commit == $c and .version == $v' > /dev/null
[ "${2:-}" = "version-only" ] && exit 0

export SEV_DATA_DIR="$(mktemp -d)"
export SEV_PORT=$((20000 + RANDOM % 20000))
"$bin" --no-window > "$SEV_DATA_DIR/log.txt" 2>&1 &
pid=$!
trap 'kill $pid 2>/dev/null || true' EXIT
base="http://127.0.0.1:$SEV_PORT"
for _ in $(seq 1 40); do
  curl -fsS -o /dev/null "$base/api/settings" 2>/dev/null && break
  sleep 0.5
done
code=$(curl -s -o /dev/null -w '%{http_code}' "$base/api/settings")
[ "$code" = 200 ] || { echo "GET /api/settings gave $code"; cat "$SEV_DATA_DIR/log.txt"; exit 1; }
curl -fsS "$base/api/update" | tee /dev/stderr | jq -e '.supported == true' > /dev/null || { cat "$SEV_DATA_DIR/log.txt"; exit 1; }
echo "smoke test passed"
