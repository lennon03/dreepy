#!/bin/bash
# smoke.sh <helper binary>: --version must print the expected build; then the helper must start on a test port, answer an allowed
# Origin and refuse any other. Expects EXPECT_COMMIT and EXPECT_VERSION in the environment. Plays no audio, touches no system setting.
set -euo pipefail
bin="$1"
out=$("$bin" --version)
echo "$out"
echo "$out" | jq -e --arg c "$EXPECT_COMMIT" --arg v "$EXPECT_VERSION" '.commit == $c and .version == $v' > /dev/null

export DREEPY_HELPER_DATA="$(mktemp -d)"
export SEV_HELPER_PORT=$((20000 + RANDOM % 20000))
"$bin" > "$DREEPY_HELPER_DATA/log.txt" 2>&1 &
pid=$!
trap 'kill $pid 2>/dev/null || true' EXIT
base="http://127.0.0.1:$SEV_HELPER_PORT"
allowed="https://dreepy-inky.vercel.app"
for _ in $(seq 1 40); do
  curl -s -o /dev/null -H "Origin: $allowed" "$base/api/global" 2>/dev/null && break
  sleep 0.5
done
code=$(curl -s -o /dev/null -w '%{http_code}' -H "Origin: $allowed" "$base/api/global")
[ "$code" = 200 ] || { echo "GET /api/global gave $code"; cat "$DREEPY_HELPER_DATA/log.txt"; exit 1; }
curl -fsS -H "Origin: $allowed" "$base/api/global" | tee /dev/stderr | jq -e 'has("supported")' > /dev/null || { cat "$DREEPY_HELPER_DATA/log.txt"; exit 1; }
# the Linux helper carries the bit-perfect output program: it must start (this only lists devices)
if [ "$(uname)" = Linux ]; then
  curl -fsS -H "Origin: $allowed" "$base/api/output" | tee /dev/stderr | jq -e '.supported' > /dev/null || { cat "$DREEPY_HELPER_DATA/log.txt"; exit 1; }
fi
code=$(curl -s -o /dev/null -w '%{http_code}' -H "Origin: https://example.invalid" "$base/api/global")
[ "$code" = 403 ] || { echo "a foreign Origin gave $code, not 403"; exit 1; }
code=$(curl -s -o /dev/null -w '%{http_code}' "$base/api/global")
[ "$code" = 403 ] || { echo "no Origin gave $code, not 403"; exit 1; }
echo "smoke test passed"
