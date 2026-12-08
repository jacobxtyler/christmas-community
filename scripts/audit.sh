#!/usr/bin/env bash
# Audit production dependencies as pinned by package-lock.json, like CI.
set -euo pipefail
cd "$(dirname "$0")/.."

npm audit --omit=dev --audit-level=high
