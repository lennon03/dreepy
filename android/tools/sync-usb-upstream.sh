#!/bin/sh
# Copies upstream's USB DAC code, unchanged, from BitPerfect-Android-DAC (docs/next/NATIVE.md). Never edit the copied files.
#
#   android/tools/sync-usb-upstream.sh                      copy the pinned commit again
#   android/tools/sync-usb-upstream.sh --check              say whether upstream has moved (exit 10 if it has), change nothing
#   android/tools/sync-usb-upstream.sh --update [commit|tag|branch]   move the pin (default: upstream's default branch)
#
# DREEPY_USB_UPSTREAM_DIR=<clone> uses a clone instead of fetching from GitHub (a clone is never written to). If a file we
# copy is gone upstream, nothing is changed. After a move: build and test (./gradlew :app:assembleRelease
# :app:testDebugUnitTest), then commit tools/usb-upstream.env and the copied files.
set -eu
android=$(cd "$(dirname "$0")/.." && pwd)
. "$android/tools/usb-upstream.env"
DIR=bitperfect-usb-bridge
mode=copy
ref=HEAD
case ${1:-} in
    "") ;;
    --check) mode=check ;;
    --update) mode=update; ref=${2:-HEAD} ;;
    *) echo "usage: $0 [--check | --update [commit|tag|branch]]" >&2; exit 2 ;;
esac

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
repo=${DREEPY_USB_UPSTREAM_DIR:-}
if [ -z "$repo" ]; then
    repo=$tmp/upstream
    git init -q "$repo"
    git -C "$repo" fetch -q "$UPSTREAM_URL" "$UPSTREAM_COMMIT"
    [ $mode = copy ] || git -C "$repo" fetch -q "$UPSTREAM_URL" "$ref"
    [ $mode = copy ] || ref=FETCH_HEAD
fi

new=$UPSTREAM_COMMIT
[ $mode = copy ] || new=$(git -C "$repo" rev-parse --verify "$ref^{commit}")
if [ $mode = check ]; then
    if git -C "$repo" diff --quiet "$UPSTREAM_COMMIT" "$new" -- $DIR; then
        echo "BitPerfect-Android-DAC: up to date at $UPSTREAM_COMMIT"
        exit 0
    fi
    echo "BitPerfect-Android-DAC: $UPSTREAM_COMMIT -> $new changes $DIR:"
    git -C "$repo" diff --stat "$UPSTREAM_COMMIT" "$new" -- $DIR
    exit 10
fi

# from the commit itself, so local changes in a clone are never copied
git -C "$repo" archive -o "$tmp/src.tar" "$new" $DIR
tar -x -C "$tmp" -f "$tmp/src.tar"
B=$tmp/$DIR
S=$B/app/src/main
PKG=com/bitperfect/usbbridge
# staged first, so that a missing file leaves the tree as it was
CPP=$tmp/out/cpp
JAVA=$tmp/out/java
TEST=$tmp/out/test
mkdir -p "$CPP/include" "$CPP/src" "$JAVA/nativebridge" "$JAVA/platform" "$TEST"
cp "$S"/cpp/include/*.h "$CPP/include/"
for f in uac_parser usb_iso_streamer usb_dac_engine jni_bridge; do cp "$S/cpp/src/$f.cpp" "$CPP/src/"; done
cp "$B/LICENSE" "$CPP/LICENSE"
for f in NativeUsbAudioBridge NativeIsoThreadListener NativeLogListener; do cp "$S/java/$PKG/nativebridge/$f.kt" "$JAVA/nativebridge/"; done
# the platform helpers that stand alone (only Android and Java imports)
for f in AudioPerformanceHintGuard SocCompatibilityProfile UsbTopologyDetector; do cp "$S/java/$PKG/platform/$f.kt" "$JAVA/platform/"; done
cp "$B"/app/src/test/cpp/*.cpp "$TEST/"
echo "$new" > "$CPP/PIN"

src=$android/app/src
rm -rf "$src/main/cpp/upstream" "$src/main/java/com/bitperfect" "$src/test/cpp/upstream"
mkdir -p "$src/main/java/$PKG" "$src/test/cpp"
cp -R "$CPP" "$src/main/cpp/upstream"
cp -R "$JAVA/nativebridge" "$JAVA/platform" "$src/main/java/$PKG/"
cp -R "$TEST" "$src/test/cpp/upstream"
if [ $mode = update ]; then
    sed "s/^UPSTREAM_COMMIT=.*/UPSTREAM_COMMIT=$new/" "$android/tools/usb-upstream.env" > "$tmp/env"
    cp "$tmp/env" "$android/tools/usb-upstream.env"
    echo "Moved $UPSTREAM_COMMIT -> $new. Now build and test."
else
    echo "Copied $new"
fi
