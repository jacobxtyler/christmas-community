#!/usr/bin/env bash
# Audit production dependencies the way CI sees them: resolved fresh from the
# registry, ignoring any local (gitignored) package-lock.json and node_modules.
set -euo pipefail
cd "$(dirname "$0")/.."

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
cp package.json "$TMP/"
cd "$TMP"
npm install --package-lock-only --ignore-scripts --silent
npm audit --omit=dev --audit-level=high
