#!/bin/sh
# Moves the pin to a newer upstream Hummingbird.
#
#   desktop/update.sh                 upstream's default branch
#   desktop/update.sh <commit|tag>
#
# Every patch is tried on the new commit (with a 3-way merge when it does not apply as it is). If all apply, the pin moves,
# and patches that needed the merge are rewritten. If any does not, nothing changes and every failing patch is named.
# After a move: desktop/build.sh --test, then commit upstream.env and patches/.
set -eu
desktop=$(cd "$(dirname "$0")" && pwd)
. "$desktop/upstream.env"
src=${DREEPY_UPSTREAM_DIR:-$desktop/.upstream}

[ -d "$src/.git" ] || git clone "$UPSTREAM_URL" "$src"
git -C "$src" fetch -q --tags origin
ref=${1:-origin/HEAD}
new=$(git -C "$src" rev-parse --verify -q "origin/$ref^{commit}" || git -C "$src" rev-parse --verify "$ref^{commit}")

tmp=$(mktemp -d)
trap 'git -C "$src" worktree remove --force "$tmp/tree" >/dev/null 2>&1 || true; rm -rf "$tmp"' EXIT
git -C "$src" worktree add -q --detach "$tmp/tree" "$new"

commit() {
    git -C "$tmp/tree" add -A
    git -C "$tmp/tree" -c user.name=dreepy -c user.email=dreepy@localhost commit -q --allow-empty --no-verify -m "$1"
}

failed=""
merged=""
for p in "$desktop"/patches/*.patch; do
    name=${p##*/}
    if git -C "$tmp/tree" apply --whitespace=nowarn "$p" 2>"$tmp/$name.why"; then
        commit "$name"
    elif git -C "$tmp/tree" apply --3way --whitespace=nowarn "$p" >/dev/null 2>&1; then
        commit "$name"
        merged="$merged $name"
        git -C "$tmp/tree" diff HEAD~1 HEAD >"$tmp/$name"
    else
        failed="$failed $name"
        git -C "$tmp/tree" reset -q --hard HEAD
    fi
done

echo "Upstream $UPSTREAM_COMMIT -> $(git -C "$src" rev-parse --short "$new")"
if [ -n "$failed" ]; then
    echo "These patches no longer apply:" >&2
    for name in $failed; do
        echo "  $name  ($(grep '^+++ b/' "$desktop/patches/$name" | sed 's|^+++ b/||' | tr '\n' ' '))" >&2
        grep '^error' "$tmp/$name.why" | sed 's/^/      /' >&2
    done
    echo "Nothing was changed. Fix them against $new: each only adds a few hook lines." >&2
    exit 1
fi
for name in $merged; do
    cp "$tmp/$name" "$desktop/patches/$name"
    echo "Rewritten after a 3-way merge (check it): $name"
done
short=$(git -C "$src" rev-parse --short "$new")
sed "s/^UPSTREAM_COMMIT=.*/UPSTREAM_COMMIT=$short/" "$desktop/upstream.env" >"$tmp/upstream.env"
cp "$tmp/upstream.env" "$desktop/upstream.env"
echo "All patches apply. Now: desktop/build.sh --test"
