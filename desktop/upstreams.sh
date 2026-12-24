#!/bin/sh
# The three upstreams Dreepy takes code from, in one command (docs/next/UPDATES.md).
#
#   desktop/upstreams.sh [check]                  which of them has a newer version; changes nothing
#   desktop/upstreams.sh update <name> [ref]      move that one pin (ref: commit, tag or branch; default: upstream's
#                                                 default branch), then build and test. --keep: do not put the pin back
#                                                 when a step fails
#   desktop/upstreams.sh verify <name>            build and test at the pin as it is now
#
# <name>: hummingbird, openjoc or usb (BitPerfect-Android-DAC).
# Exit: 0 fine (check: all up to date), 10 check found a newer version, 1 a step or a check failed, 2 wrong usage.
# Needs git; update and verify also the latest stable Rust with Hummingbird's build dependencies (desktop/build.sh), and
# for usb the Android SDK (ANDROID_HOME, android/tools/setup-sdk.sh).
set -eu
desktop=$(cd "$(dirname "$0")" && pwd)
root=$(dirname "$desktop")
core=$root/core/Cargo.toml
# a wrong or vanished address must fail, not ask for a password
export GIT_TERMINAL_PROMPT=0

usage() {
    sed -n '2,13s/^# \{0,1\}//p' "$0" >&2
    exit 2
}

# the pins, each from the one file that holds it
hb_url() { (. "$desktop/upstream.env" && echo "$UPSTREAM_URL"); }
hb_pin() { (. "$desktop/upstream.env" && echo "$UPSTREAM_COMMIT"); }
usb_pin() { (. "$root/android/tools/usb-upstream.env" && echo "$UPSTREAM_COMMIT"); }
joc_url() { sed -n 's/^openjoc-api = .*git = "\([^"]*\)".*/\1/p' "$core"; }
joc_pin() { sed -n 's/^openjoc-api = .*rev = "\([^"]*\)".*/\1/p' "$core"; }
short() { printf '%.7s' "$1"; }

# a copy of an upstream's history without its files: enough to count commits and resolve a ref
history() { git clone -q --bare --filter=tree:0 "$1" "$2"; }

# ---- check

# <title> <name> <url> <pin>
check_git() {
    [ -n "$3" ] && [ -n "$4" ] || { echo "$1: CHECK FAILED, its pin was not found"; return 1; }
    head=$(git ls-remote "$3" HEAD 2>"$tmp/err" | cut -f1)
    [ -n "$head" ] || { echo "$1: CHECK FAILED, could not read $3"; sed 's/^/      /' "$tmp/err"; return 1; }
    tag=$(git ls-remote --tags --refs --sort=-v:refname "$3" 2>/dev/null | sed -n 's|.*refs/tags/\(v\{0,1\}[0-9]\)|\1|p' | head -1)
    case $head in
        "$4"*) echo "$1: up to date at $(short "$4") (latest tag: ${tag:-none})"; return 0 ;;
    esac
    history "$3" "$tmp/$2" 2>"$tmp/err" && count=$(git -C "$tmp/$2" rev-list --count "$4..$head" 2>"$tmp/err") || {
        echo "$1: CHECK FAILED, could not compare $(short "$4") with $(short "$head")"
        sed 's/^/      /' "$tmp/err"
        return 1
    }
    if [ "$count" = 0 ]; then
        echo "$1: up to date, the pin $(short "$4") is not behind upstream's default branch (latest tag: ${tag:-none})"
        return 0
    fi
    echo "$1: NEWER, $(short "$4") -> $(short "$head"), $count commits (latest tag: ${tag:-none})"
    git -C "$tmp/$2" log -5 --format='      %h %cs %s' "$4..$head"
    echo "      to take it: desktop/upstreams.sh update $2"
    return 10
}

check_usb() {
    rc=0
    out=$("$root/android/tools/sync-usb-upstream.sh" --check 2>&1) || rc=$?
    case $rc in
        0) echo "$out" ;;
        10)
            echo "BitPerfect-Android-DAC: NEWER, $(short "$(usb_pin)") -> upstream's default branch"
            echo "$out" | sed 's/^/      /'
            echo "      to take it: desktop/upstreams.sh update usb"
            ;;
        *)
            echo "BitPerfect-Android-DAC: CHECK FAILED"
            echo "$out" | sed 's/^/      /'
            ;;
    esac
    return $rc
}

check() {
    tmp=$(mktemp -d)
    trap 'rm -rf "$tmp"' EXIT
    trap 'exit 130' INT TERM
    newer=0
    broken=0
    for name in hummingbird openjoc usb; do
        rc=0
        case $name in
            hummingbird) check_git Hummingbird hummingbird "$(hb_url)" "$(hb_pin)" || rc=$? ;;
            openjoc) check_git OpenJOC openjoc "$(joc_url)" "$(joc_pin)" || rc=$? ;;
            usb) check_usb || rc=$? ;;
        esac
        case $rc in
            0) ;;
            10) newer=1 ;;
            *) broken=1 ;;
        esac
    done
    [ $broken = 0 ] || exit 1
    [ $newer = 0 ] || exit 10
    exit 0
}

# ---- update and verify

have_android_sdk() { [ -n "${ANDROID_HOME:-}" ] || grep -q '^sdk.dir=' "$root/android/local.properties" 2>/dev/null; }

put_back() {
    for p in $paths; do
        rm -rf "${root:?}/$p"
        cp -Rp "$work/before/$p" "$root/$p"
    done
}

finish() {
    rc=$?
    trap - EXIT
    if [ $moved = 1 ]; then
        if [ $keep = 1 ]; then
            echo "The new pin was KEPT (--keep). To put the old one ($old) back:"
            for p in $paths; do echo "  rm -rf '$root/$p' && cp -Rp '$work/before/$p' '$root/$p'"; done
        else
            put_back
            echo "Put back: $title is at $old again ($paths)."
        fi
    fi
    exit $rc
}

# <step name> <command...>: output goes to a log; on failure the telling lines of it are shown
step() {
    what=$1
    shift
    n=$((n + 1))
    log=$work/$n.log
    echo "-- $title, $what"
    if "$@" >"$log" 2>&1; then
        return 0
    fi
    echo "FAILED: $title, step \"$what\"" >&2
    # errors and failed tests; the "-->" places of errors only, not of warnings
    awk '/^warning/ { w = 1 } /^error/ { w = 0 } /^ *--> / { if (!w) print; next }
        /^(error|fatal|cp:|FAILURE|\* What went wrong|e: )|\.\.\. FAILED|panicked at|Test.* FAILED|Patch no longer applies/' \
        "$log" | head -40 >&2 || true
    echo "   last lines of $log:" >&2
    tail -n 25 "$log" | sed 's/^/   | /' >&2
    exit 1
}

build_desktop() { "$desktop/build.sh" "$@"; }
core_cargo() { cargo "$1" --manifest-path "$core" --features head-tracking-builtin $2; }
gradle() { (cd "$root/android" && ./gradlew --console=plain "$@"); }

test_desktop() {
    step "desktop build" build_desktop
    step "desktop tests" build_desktop --test
}
test_android() {
    step "Android build" gradle :app:assembleRelease
    step "Android unit tests" gradle :app:testDebugUnitTest
}

build_and_test() {
    case $name in
        hummingbird) test_desktop ;;
        openjoc)
            step "core build" core_cargo test --no-run
            step "core tests" core_cargo test ""
            test_desktop
            if have_android_sdk; then test_android; else note="NOT CHECKED: the Android build (no SDK: ANDROID_HOME)."; fi
            ;;
        usb) test_android ;;
    esac
}

# --- the three ways of moving a pin

move_hummingbird() {
    moved=1
    step "patches (desktop/update.sh)" "$desktop/update.sh" "$ref"
    cat "$log"
}

move_openjoc() {
    step "find the commit" history "$(joc_url)" "$work/openjoc"
    new=$(git -C "$work/openjoc" rev-parse --verify -q "${ref:-HEAD}^{commit}") || {
        echo "FAILED: OpenJOC, step \"find the commit\": upstream has no \"$ref\"" >&2
        exit 1
    }
    rm -rf "$work/openjoc"
    moved=1
    sed "s/^\(openjoc-api = .*rev = \"\)[^\"]*/\1$new/" "$core" >"$work/Cargo.toml"
    cp "$work/Cargo.toml" "$core"
    step "resolve rev $(short "$new") (core/Cargo.toml, core/Cargo.lock)" cargo fetch --manifest-path "$core"
    echo "OpenJOC $(short "$old") -> $(short "$new")"
}

move_usb() {
    moved=1
    if [ -n "$ref" ]; then
        step "copy upstream's files (android/tools/sync-usb-upstream.sh)" "$root/android/tools/sync-usb-upstream.sh" --update "$ref"
    else
        step "copy upstream's files (android/tools/sync-usb-upstream.sh)" "$root/android/tools/sync-usb-upstream.sh" --update
    fi
    cat "$log"
}

[ $# -gt 0 ] || check
command=$1
shift
case $command in
    check) [ $# = 0 ] || usage; check ;;
    update | verify) ;;
    *) usage ;;
esac

name=""
ref=""
keep=0
for a in "$@"; do
    case $a in
        --keep) keep=1 ;;
        -*) usage ;;
        *) if [ -z "$name" ]; then name=$a; elif [ -z "$ref" ]; then ref=$a; else usage; fi ;;
    esac
done
case $name in
    hummingbird) title=Hummingbird; old=$(hb_pin); paths="desktop/upstream.env desktop/patches" ;;
    openjoc) title=OpenJOC; old=$(joc_pin); paths="core/Cargo.toml core/Cargo.lock" ;;
    usb)
        title=BitPerfect-Android-DAC
        old=$(usb_pin)
        paths="android/tools/usb-upstream.env android/app/src/main/cpp/upstream android/app/src/main/java/com/bitperfect"
        paths="$paths android/app/src/test/cpp/upstream"
        ;;
    *) usage ;;
esac
[ $command = update ] || [ -z "$ref" ] || usage
if [ $name = usb ] && ! have_android_sdk; then
    echo "FAILED: $title needs the Android SDK to build and test. Nothing was changed." >&2
    echo "  android/tools/setup-sdk.sh <dir>, then export ANDROID_HOME=<dir>" >&2
    exit 1
fi

# without debug information the debug builds take far less disk; panics still name file and line
export CARGO_PROFILE_DEV_DEBUG="${CARGO_PROFILE_DEV_DEBUG:-0}"

# logs and the old pin stay here after the run
work=$(mktemp -d "${TMPDIR:-/tmp}/dreepy-upstreams.XXXXXX")
n=0
moved=0
note=""
trap finish EXIT
trap 'exit 130' INT TERM

if [ $command = update ]; then
    for p in $paths; do
        mkdir -p "$work/before/$(dirname "$p")"
        cp -Rp "$root/$p" "$work/before/$p"
    done
    echo "Updating $title, now at $old"
    move_$name
fi
build_and_test
moved=0

case $command in
    update) echo "OK: $title is updated, built and tested. Look at git diff, then commit: $paths" ;;
    verify) echo "OK: $title builds and passes its tests at $old." ;;
esac
[ -z "$note" ] || echo "$note"
