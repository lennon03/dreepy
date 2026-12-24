#!/bin/sh
# What a fresh Linux machine needs to build the Android app: the SDK, NDK and CMake that app/build.gradle names, the Rust
# Android targets and cargo-ndk. Usage: android/tools/setup-sdk.sh [sdk dir, default /opt/android-sdk]
# Then: export ANDROID_HOME=<sdk dir>; cd android && ./gradlew :app:assembleDebug :app:testDebugUnitTest
set -eu
SDK=${1:-/opt/android-sdk}
if [ ! -x "$SDK/cmdline-tools/latest/bin/sdkmanager" ]; then
    tmp=$(mktemp -d)
    curl -sSfL -o "$tmp/clt.zip" https://dl.google.com/android/repository/commandlinetools-linux-17093898_latest.zip
    mkdir -p "$SDK/cmdline-tools"
    unzip -q "$tmp/clt.zip" -d "$SDK/cmdline-tools"
    mv "$SDK/cmdline-tools/cmdline-tools" "$SDK/cmdline-tools/latest"
    rm -rf "$tmp"
fi
(yes | "$SDK/cmdline-tools/latest/bin/sdkmanager" --sdk_root="$SDK" --licenses >/dev/null 2>&1) || true
(yes | "$SDK/cmdline-tools/latest/bin/sdkmanager" --sdk_root="$SDK" \
    "platform-tools" "platforms;android-37.1" "build-tools;37.0.0" "ndk;28.2.13676358" "cmake;3.31.6" >/dev/null 2>&1) || true
ls "$SDK/ndk/28.2.13676358" "$SDK/platforms/android-37.1" >/dev/null
rustup target add aarch64-linux-android armv7-linux-androideabi x86_64-linux-android
command -v cargo-ndk >/dev/null || cargo install cargo-ndk
# Where Maven Central rate limits (cloud machines), MAVEN_MIRROR=1 puts Google's mirror of it first, for this user's Gradle only.
if [ -n "${MAVEN_MIRROR:-}" ]; then
    mkdir -p "${GRADLE_USER_HOME:-$HOME/.gradle}/init.d"
    cat > "${GRADLE_USER_HOME:-$HOME/.gradle}/init.d/maven-mirror.gradle" <<'GRADLE'
def mirror = 'https://maven-central.storage-download.googleapis.com/maven2/'
def add = { repos -> repos.maven { name = 'centralMirror'; url = mirror } }
beforeSettings { settings ->
    add(settings.pluginManagement.repositories)
    add(settings.dependencyResolutionManagement.repositories)
    settings.pluginManagement.repositories.google()
    settings.pluginManagement.repositories.gradlePluginPortal()
}

allprojects { buildscript { add(repositories) } }
GRADLE
fi
echo "Ready. export ANDROID_HOME=$SDK"
