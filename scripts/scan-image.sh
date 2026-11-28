#!/usr/bin/env bash
# Scan a local Docker image with Trivy. Used by CI and by `npm run verify`.
# Usage: scripts/scan-image.sh <image>
#
# Trivy runs from a digest-pinned image, not a third-party GitHub Action: the
# Trivy action and some Trivy releases were compromised in March 2026
# (GHSA-69fq-xp46-6x23). The image tarball is mounted read-only, so the Docker
# socket is never exposed. Update the digest deliberately, after checking the
# release is not one of the affected versions.
set -euo pipefail

IMAGE="${1:?usage: scan-image.sh <image>}"
TRIVY='aquasec/trivy:0.76.2@sha256:8f6bb947dbc528902e11f2f5be52f7b519f6a39d5d148f41166f2040499768fb'

TAR="$(mktemp --suffix=.tar)"
trap 'rm -f "$TAR"' EXIT
docker save -o "$TAR" "$IMAGE"
docker run --rm -v "$TAR":/image.tar:ro -v trivy-cache:/root/.cache/ \
  "$TRIVY" image --input /image.tar \
  --severity HIGH,CRITICAL --ignore-unfixed --exit-code 1
