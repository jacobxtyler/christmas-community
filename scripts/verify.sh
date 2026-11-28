#!/usr/bin/env bash
# Local pre-push checks. Mirrors .github/workflows/ci.yml (run via `npm run verify`).
set -euo pipefail
cd "$(dirname "$0")/.."

npx eslint
npx prettier . --check
npm test
npm audit --omit=dev --audit-level=high
docker build -t christmas-community:local .
if command -v trivy >/dev/null; then
  trivy image --severity HIGH,CRITICAL --ignore-unfixed --exit-code 1 christmas-community:local
else
  echo "trivy not installed; skipping image scan (https://trivy.dev)"
fi
