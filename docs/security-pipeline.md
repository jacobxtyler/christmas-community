# Security and release pipeline

How a change gets from a branch to a published container image, and which
checks run where. Written for both people and coding agents.

## Overview

```
feature branch ──► local checks ──► PR to master ──► required CI checks ──► merge
                                                                              │
                                        GHCR ◄── gated publish ◄── v* tag (manual)
```

| Stage                | Where                   | What runs                                                            |
| -------------------- | ----------------------- | -------------------------------------------------------------------- |
| Every `git push`     | Local (`pre-push` hook) | ESLint, Prettier check, `npm test`, `npm audit`                      |
| Before opening a PR  | Local (manual)          | `npm run verify`: the above plus Docker build and Trivy image scan   |
| Every PR to `master` | GitHub Actions          | `ci.yml` (test, dependency review, image build and scan), `lint.yml` |
| Every PR and weekly  | GitHub                  | CodeQL (default setup, configured in repo settings)                  |
| Weekly               | Dependabot              | Update PRs for npm, Docker base image, GitHub Actions                |
| `v*` tag pushed      | GitHub Actions          | `publish-ghcr.yml` runs `ci.yml` first, then builds and pushes       |

Local checks are fast feedback only. They are not enforced. The enforced gate
is CI plus branch protection on `master`.

## One-time setup

1. Enable the local hook in each clone:
   `git config core.hooksPath .githooks`
2. Docker is needed for the image scan. `scripts/scan-image.sh` runs Trivy from
   a digest-pinned `aquasec/trivy` image against an exported image tarball (no
   Docker socket mount). The first run downloads the vulnerability database into
   the `trivy-cache` Docker volume.
3. In GitHub settings:
   - Branch protection on `master`: require PRs and require the status checks
     `Test`, `Dependency review`, `Build and scan image`, `Run linters`, and
     CodeQL. Disallow direct and force pushes.
   - No secrets are needed to publish to GHCR; `publish-ghcr.yml` uses the
     built-in `GITHUB_TOKEN`.
   - Upstream's `publish.yml` (Docker Hub) and `version.yml` (automatic version
     bump) are disabled on this fork. `publish.yml` also skips itself unless
     the repository owner is `Wingysam`, because it triggers on every tag
     (remove that `if:` to use it on a fork). Re-enabling them needs
     `DOCKERHUB_USERNAME` (variable), `DOCKERHUB_TOKEN` (secret), and
     `GH_TOKEN_ACTION` (secret, a PAT); `version.yml` also needs a bypass on the
     `master` ruleset because it pushes a commit directly.
   - Dependabot alerts, Dependabot security updates, dependency graph, and
     CodeQL enabled.

## Day-to-day flow

1. Branch from `master`.
2. Commit using [Conventional Commits](https://www.conventionalcommits.org/)
   (`feat:`, `fix:`, `chore:` ...).
3. `git push` runs the quick checks. Skip once with `SKIP_VERIFY=1 git push`.
4. Before opening the PR, run `npm run verify` (needs Docker).
5. Open a PR to `master`. Wait for all required checks to pass, then merge.
6. To release, tag `master` and push only that tag (see Publishing).
   `publish-ghcr.yml` publishes the image only if `ci.yml` passes again on the
   tag.

## What each check catches

- **ESLint and Prettier**: style and obvious code errors.
- **`npm test`**: builds with `tsc`, then runs `node --test` over `test/`.
- **`npm audit --omit=dev --audit-level=high`**: known vulnerabilities in
  production dependencies, as pinned by `package-lock.json`. Locally this runs
  via `scripts/audit.sh`.
- **Dependency review**: blocks a PR that adds a dependency with a high-severity
  advisory.
- **Trivy image scan**: fixable HIGH or CRITICAL vulnerabilities in the final
  image, including the Node base image and OS packages, which CodeQL and npm
  audit cannot see.
- **CodeQL**: static analysis of the JavaScript and TypeScript source. Its
  `js/missing-rate-limiting` rule is satisfied by `src/middlewares/rateLimit.js`
  (`express-rate-limit`), applied with `router.use(rateLimit)` at the top of the api, login, logout, OIDC,
  wishlist, pledges, profile, and admin settings routers. New routers that hit the
  database or filesystem should do the same.
- **Dependabot**: opens PRs to keep dependencies current. Its PRs go through the
  same required checks as any other PR.

## Publishing

Images publish to `ghcr.io/jacobxtyler/christmas-community` for `linux/amd64`
only, with provenance and SBOM attestations. arm64 was dropped because building
it under QEMU emulation dominated publish time; images up to `1.42.1-3` still
include it. The image's OCI labels link the package to this repository.

### Versioning

Fork releases are `v<upstream version>-N`, like Debian package revisions:

- `<upstream version>` is the upstream release this fork is based on
  (`package.json` keeps upstream's version).
- `N` is the fork revision. Bump it for each fork release (`v1.42.1-1`,
  `v1.42.1-2`, ...). After merging a new upstream release, reset it to 1
  (`v1.43.0-1`).
- These never collide with upstream's tags, are valid SemVer, and sort
  correctly among themselves.

To release:

```sh
git switch master && git pull --ff-only
git tag v1.42.1-2          # next fork revision
git push origin v1.42.1-2  # push ONLY this tag
```

| Trigger                      | Image tags                                      |
| ---------------------------- | ----------------------------------------------- |
| `v1.42.1-2` tag pushed       | `1.42.1-2`, `latest`, `sha-<sha>`               |
| `v1.43.0` tag pushed         | `1.43.0`, `1.43`, `latest`, `sha-<sha>` (avoid) |
| Manual run on `master`       | `edge`, `sha-<sha>`                             |
| Manual run on another branch | Refused (nothing runs)                          |

- The `verify` job calls `ci.yml`, and `publish` has `needs: verify`, so a
  failing test, audit, or image scan blocks the push.
- **Never `git push --tags`.** The local clone has upstream's tags, and each one
  would trigger a publish of old code.
- Every `v*` tag also moves `latest`, so tag only releases you want people to
  run. Use a manual run on `master` (`edge`) to try a build first.
- Don't use plain upstream numbers (`v1.43.0`): they collide with upstream's
  tags once you fetch them.
- New GHCR packages are private. To let anyone pull without logging in, set the
  package to public under the package's settings on GitHub.
- Actions in `publish-ghcr.yml` are pinned to commit SHAs because the job can
  write packages.
- `npm run release` and upstream's `publish.yml` push to Docker Hub and are not
  used on this fork.

## Notes

- Local Node may differ from CI. The Dockerfile and CI use Node 24. If a check
  passes locally and fails in CI, CI is the source of truth.
- `package-lock.json` is committed. CI and the Dockerfile use `npm ci`, so they
  install exactly the pinned versions and fail if the lockfile is out of sync
  with `package.json`. Dependency versions change only through a commit, usually
  a Dependabot PR. Upstream ignores its lockfile, so this file never conflicts
  on merge, but after merging an upstream change to `package.json`, run
  `npm install` and commit the updated lockfile.
- This repo is a fork of `Wingysam/Christmas-Community`. New pipeline logic
  lives in new files (`ci.yml`, `publish-ghcr.yml`, `dependabot.yml`, `scripts/verify.sh`,
  `.githooks/`, this doc). Of upstream's pipeline files, only `publish.yml`,
  the `verify` line in `package.json`, the Dockerfile, `.dockerignore`, the
  compose files, and the last line of `Dockerstart.sh` were edited, to keep
  merging from `upstream` easy.
- `docker-compose.yml` pulls the published GHCR image. `docker-compose.debug.yml`
  builds from the working tree and exposes the Node inspector on port 9229.
- Upstream's `lint.yml` still uses Node 22 and `actions/setup-node@v1`. It is
  left as is to avoid merge conflicts; ESLint and Prettier do not depend on
  the Node version.
- Some upstream workflows are gated to `Wingysam/Christmas-Community` and are
  inert on this fork (`contributors.yml`, lint auto-fix).
- The published image has no npm. The Dockerfile uses npm to build, then
  deletes it, because npm's bundled dependencies (for example `tar`) often lag
  behind security fixes that Trivy flags. This also means the runtime
  auto-update of `get-product-name` in `src/manager.js` is off
  (`UPDATE_GPD=false`), and `Dockerstart.sh` starts the app with `node` instead
  of `npm start`. Scraper updates arrive through Dependabot PRs and releases
  instead of being pulled live. Setting `UPDATE_GPD=true` on the container does
  not work, because npm is gone.

## Gotchas

- **Change dependencies with npm, not by hand.** Edit `package.json` through
  `npm install <pkg>` or `npm uninstall <pkg>` so the lockfile updates with
  it. A hand edit without `npm install` makes `npm ci` fail in CI and in the
  Docker build.
- **Scraper fixes are not automatic.** `get-product-name` is pinned in the
  lockfile like everything else, so site fixes reach the image only when a
  Dependabot PR bumps it and a release is tagged.
- **`overrides` in `package.json`** force `cross-spawn` to a patched version.
  `get-product-name` (latest) pulls in `child-process-promise`, which depends on
  a vulnerable `cross-spawn`. Remove the override once upstream fixes it.
- **Trivy supply-chain compromise (March 2026, GHSA-69fq-xp46-6x23).** Trivy
  release 0.69.4, Docker Hub images 0.69.5 and 0.69.6, and every
  `aquasecurity/trivy-action` tag before 0.35.0 were malicious. This repo does
  not use the Trivy GitHub Action. It pins the Trivy image by digest in
  `scripts/scan-image.sh`. Update that digest deliberately.
- **Third-party Actions in `ci.yml`** use version tags and are updated by
  Dependabot. Pin to full commit SHAs if you want protection against tag
  hijacking.
