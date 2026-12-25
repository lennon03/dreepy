#!/bin/sh
# Tests the computer's end of the link against the phone's real server, both on this computer. Needs a JDK and Rust.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
out=$(mktemp -d)
trap 'kill $phone 2>/dev/null || true; rm -rf "$out"' EXIT
javac -d "$out" "$here/../../android/app/src/main/java/app/dreepy/player/link/LinkServer.java" "$here/link-test/TestPhone.java"
java -cp "$out" TestPhone >"$out/log" &
phone=$!
for _ in 1 2 3 4 5 6 7 8 9 10; do grep -q '^port ' "$out/log" 2>/dev/null && break; sleep 1; done
port=$(sed -n 's/^port //p' "$out/log")
(cd "$here" && DREEPY_LINK_PHONE="127.0.0.1:$port" cargo test with_the_phones_server -- --nocapture)
cat "$out/log"
