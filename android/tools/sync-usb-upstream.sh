#!/bin/sh
# Copies upstream's USB DAC code, unchanged, from BitPerfect-Android-DAC (MIT) at the pinned commit (docs/next/NATIVE.md).
# Never edit the copied files: change PIN, run this, then fix our own side. Usage:
#   android/tools/sync-usb-upstream.sh [a clone of upstream that has the pinned commit; default: fetch it]
set -eu
PIN=8f4eeddbebe0d05674e1fa095d538aeb56f60e09
URL=https://github.com/AnnChongS/BitPerfect-Android-DAC
APP=$(cd "$(dirname "$0")/.." && pwd)/app/src
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
if [ $# -gt 0 ]; then
    repo=$1
else
    repo=$tmp/upstream
    git init -q "$repo"
    git -C "$repo" fetch -q --depth 1 "$URL" "$PIN"
fi
# from the commit itself, so local changes in a clone are never copied
git -C "$repo" archive "$PIN" bitperfect-usb-bridge | tar -x -C "$tmp"
B=$tmp/bitperfect-usb-bridge
S=$B/app/src/main
CPP=$APP/main/cpp/upstream
PKG=com/bitperfect/usbbridge
JAVA=$APP/main/java/$PKG
TEST=$APP/test/cpp/upstream
rm -rf "$CPP" "$APP/main/java/com/bitperfect" "$TEST"
mkdir -p "$CPP/include" "$CPP/src" "$JAVA/nativebridge" "$JAVA/platform" "$TEST"
cp "$S"/cpp/include/*.h "$CPP/include/"
cp "$S"/cpp/src/uac_parser.cpp "$S"/cpp/src/usb_iso_streamer.cpp "$S"/cpp/src/usb_dac_engine.cpp "$S"/cpp/src/jni_bridge.cpp "$CPP/src/"
cp "$B/LICENSE" "$CPP/LICENSE"
for f in NativeUsbAudioBridge NativeIsoThreadListener NativeLogListener; do cp "$S/java/$PKG/nativebridge/$f.kt" "$JAVA/nativebridge/"; done
# the platform helpers that stand alone (only Android and Java imports)
for f in AudioPerformanceHintGuard SocCompatibilityProfile UsbTopologyDetector; do cp "$S/java/$PKG/platform/$f.kt" "$JAVA/platform/"; done
cp "$B"/app/src/test/cpp/*.cpp "$TEST/"
echo "$PIN" > "$CPP/PIN"
echo "Copied upstream $PIN"
