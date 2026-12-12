#!/bin/bash
# download-asset.sh <tag> <asset name> <out file>: fetches a file of a release, a draft too (drafts have no tag URL).
set -euo pipefail
id=$(gh api "repos/${GITHUB_REPOSITORY}/releases?per_page=100" --jq ".[] | select(.tag_name == \"$1\") | .assets[] | select(.name == \"$2\") | .id" | head -n 1)
[ -n "$id" ] || { echo "no asset $2 in release $1"; exit 1; }
gh api "repos/${GITHUB_REPOSITORY}/releases/assets/${id}" -H "Accept: application/octet-stream" > "$3"
chmod +x "$3"
