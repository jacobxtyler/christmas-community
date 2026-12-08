# Agent instructions

Read `docs/security-pipeline.md` before changing CI, Dockerfile, dependencies,
or release behavior. It describes the full flow and which checks run where.

## Rules

- Work on a branch. Never push to `master`; changes go through a PR.
- Use Conventional Commit messages (`feat:`, `fix:`, `chore:`).
- Before pushing, the `pre-push` hook runs quick checks. Before opening a PR,
  run `npm run verify` and report its real output. If a step fails or is
  skipped (for example Trivy not installed), say so.
- Do not bypass checks (`SKIP_VERIFY=1`, `--no-verify`, removing required
  checks) unless the user explicitly asks.
- Do not push tags, publish images, or run `npm run release` without explicit
  user approval. Publishing is outward-facing and hard to undo.
- Images publish to GHCR from `publish-ghcr.yml` when a `v*` tag is pushed.
  Fork versions are `v<upstream version>-N` (e.g. `v1.42.1-1`; bump N per
  release, reset to 1 after merging a new upstream release). Push a single
  named tag (`git push origin v1.42.1-2`), never `git push --tags`: the clone
  has upstream's tags and each would trigger a publish.
- Do not add third-party actions or tools for security scanning without
  checking for advisories first. Trivy is run from a digest-pinned image, not
  `aquasecurity/trivy-action`.
- `package-lock.json` is committed. Change dependencies with `npm install` /
  `npm uninstall` and commit the lockfile with `package.json`.
- Never commit secrets or `.env` files. Docker Hub credentials live in GitHub
  secrets only.
- This is a fork of `Wingysam/Christmas-Community` (remote `upstream`). Put new
  pipeline logic in new files and keep edits to upstream files minimal.

## Commands

- `npm test`: build and run tests
- `npx eslint` and `npx prettier . --check`: lint and format
- `npm run verify`: full local checks including Docker build and Trivy scan (Docker required)
