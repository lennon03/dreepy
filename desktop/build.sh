#!/bin/sh
# Builds Dreepy for desktop: upstream Hummingbird at the pinned commit, plus our patches and files.
#
#   desktop/build.sh                  debug build
#   desktop/build.sh --release        any arguments go to `cargo build`
#   desktop/build.sh --prepare        only set up the source tree (then run cargo in it yourself)
#   desktop/build.sh --test           set up, then run upstream's tests with ours
#
# Needs git, the latest stable Rust, and Hummingbird's build dependencies (its docs/building.md). On Windows run it from
# Git Bash. DREEPY_UPSTREAM_DIR moves the source tree (default: desktop/.upstream).
set -eu
desktop=$(cd "$(dirname "$0")" && pwd)
. "$desktop/upstream.env"
src=${DREEPY_UPSTREAM_DIR:-$desktop/.upstream}

[ -d "$src/.git" ] || git clone "$UPSTREAM_URL" "$src"

stamp=$(cat "$desktop/build.sh" "$desktop/upstream.env" "$desktop"/patches/*.patch | git hash-object --stdin)
if [ "$(cat "$src/.git/dreepy-stamp" 2>/dev/null || true)" != "$stamp" ]; then
    git -C "$src" cat-file -e "$UPSTREAM_COMMIT^{commit}" 2>/dev/null || git -C "$src" fetch -q --tags origin
    rm -f "$src/.git/dreepy-stamp"
    git -C "$src" checkout -qf "$UPSTREAM_COMMIT"
    git -C "$src" clean -qfd -e target
    for p in "$desktop"/patches/*.patch; do
        git -C "$src" apply --whitespace=nowarn "$p" || {
            echo "Patch no longer applies: ${p##*/} (see desktop/update.sh)" >&2
            exit 1
        }
    done
    # the dependencies are added here, not by a patch: Cargo.toml changes too often upstream
    (cd "$src" && cargo add --quiet dreepy-core --path "$desktop/../core" --features head-tracking-builtin)
    (cd "$src" && cargo add --quiet dreepy-sync --path "$desktop/sync")
    echo "$stamp" >"$src/.git/dreepy-stamp"
fi

# our files; -p keeps their times, so cargo only rebuilds after a change
rm -rf "$src/src/dreepy"
cp -Rp "$desktop/src" "$src/src/dreepy"

case "${1:-}" in
--prepare)
    echo "Source tree ready in $src"
    ;;
--test)
    shift
    cd "$src" && cargo test "$@"
    ;;
*)
    cd "$src" && cargo build "$@"
    ;;
esac
