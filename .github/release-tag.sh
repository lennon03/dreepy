#!/bin/bash
# Prints the release tag of the checked-out commit: the v tag itself, else commit-<unix time>-<sha7>.
set -euo pipefail
if [[ "${GITHUB_REF:-}" == refs/tags/v* ]]; then
  echo "${GITHUB_REF_NAME}"
else
  echo "commit-$(git show -s --format=%ct HEAD)-$(git rev-parse HEAD | cut -c1-7)"
fi
