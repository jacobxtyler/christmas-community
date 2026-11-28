#!/usr/bin/env bash
# Local pre-push checks. Mirrors .github/workflows/ci.yml (run via `npm run verify`).
set -euo pipefail
cd "$(dirname "$0")/.."

npx eslint
npx prettier . --check
npm test
./scripts/audit.sh
docker build -t christmas-community:local .
./scripts/scan-image.sh christmas-community:local
