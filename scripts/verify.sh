#!/usr/bin/env bash
# Local pre-push checks. Mirrors .github/workflows/ci.yml (run via `npm run verify`).
set -euo pipefail
cd "$(dirname "$0")/.."

npx eslint
npx prettier . --check
npm test
npm audit --omit=dev --audit-level=high
docker build -t christmas-community:local .
SCAN_ARGS=(--severity HIGH,CRITICAL --ignore-unfixed --exit-code 1)
if command -v trivy >/dev/null; then
  trivy image "${SCAN_ARGS[@]}" christmas-community:local
else
  # No local install: run Trivy in Docker against an exported image tarball
  # (avoids mounting the Docker socket). Cache persists in the trivy-cache volume.
  TAR="$(mktemp --suffix=.tar)"
  trap 'rm -f "$TAR"' EXIT
  docker save -o "$TAR" christmas-community:local
  docker run --rm -v "$TAR":/image.tar:ro -v trivy-cache:/root/.cache/ \
    aquasec/trivy:0.76.2 image --input /image.tar "${SCAN_ARGS[@]}"
fi
