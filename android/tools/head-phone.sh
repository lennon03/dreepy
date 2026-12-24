#!/bin/sh
# Builds and runs the fake phone for head tracking (head-phone/Phone.kt). Needs a JDK; no Android SDK.
#   android/tools/head-phone.sh [address to listen on, default 127.0.0.1] [port, default a free one]
# MAVEN_MIRROR=1 where Maven Central rate limits.
set -eu
tools=$(cd "$(dirname "$0")" && pwd)
"$tools/../gradlew" -q -p "$tools/head-phone" installDist >&2
exec "$tools/head-phone/build/install/head-phone/bin/head-phone" "$@"
