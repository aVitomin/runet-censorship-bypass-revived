# Chromium and Firefox release process

Release only from the exact validated commit on current clean `main`, successful
trusted-main CI and the identical artifact to be published. Chromium uses a built
MV3 ZIP. Firefox candidates include deterministic unsigned XPI, checksum and
reviewer source; normal installation needs a separate Mozilla signature.

> Missing required CI blocks release. Local tests cannot replace **Verify MV3**,
> documentation/supply-chain or target package-integrity gates.

This procedure grants no commit, tag, upload, store or announcement authority.
Follow [AGENTS.md](../../AGENTS.md) and the current maintainer-approved scope.

## 1. Prepare clean main

1. Fast-forward `main`; confirm a clean tree and record the full candidate SHA.
2. Confirm version agreement in `src/templates-data.js`, manifest templates and
   built manifests.
3. Confirm the reviewed pins and Node 22 environment in `extension`.
4. Exclude reports, profiles, build/dist, archives, `.local`, `.tmp` and secrets
   from tracking/staging.

Shared templates/Gulp changes require byte comparison of both target trees with
trusted baselines. MV2 is not a maintained release target. Each build cleans only
its own output; build order is independent.

## 2. Local gates

Use these commands from the repository root for missing preflight evidence.
Reuse results tied to matching inputs and tools. Install once if the reviewed
dependency tree is missing or stale, before commands that use it. A status
check, listing edit or prior release audit does not start this sequence.

```powershell
$Project = '.\extension'
node .\scripts\verify-docs.mjs
node .\scripts\verify-supply-chain.mjs
node --test .\scripts\verify-supply-chain.test.mjs
npm ci --prefix $Project --ignore-scripts
npm audit signatures --prefix $Project
npm --prefix $Project run audit:prod
npm --prefix $Project run verify
npm --prefix $Project run release:chromium
npm --prefix $Project run release:firefox
git diff --check
```

Aggregate verify runs lint, deterministic suites and both checked builds once.
Release commands separately prove reproducible rebuilds and create archives.
Both packagers rebuild twice even on direct invocation. They reject unknown
options. The Chromium filename uses Git's unique abbreviation of at least
seven hexadecimal characters.
The tracked tree must remain clean. Record SHA, commands, exit status and logs.
Reuse passing evidence only with unchanged inputs/environment and cite its original
run; prose-only edits do not invalidate runtime checks. Dependency changes also
require `dependency-review` and final merged-state checks. Final artifacts, sources
and trusted-main CI must match the release commit.

## 3. Trusted-main CI

Require **Verify extension** for the exact `main` SHA as a trusted push. If that
push run is missing, do not rewrite/amend main to trigger it. An explicit dispatch
of the same workflow is acceptable only with `event = workflow_dispatch`,
`ref = refs/heads/main`, `head_sha = origin/main`, successful ordinary jobs and
that run's canonical artifact. Another branch is not trusted.

Check actual required jobs/steps, not only a green overall badge:

- Documentation, static supply-chain, verifier tests and registry signatures.
- Tooling/PAC/Chromium/Firefox deterministic coverage without duplicate runs.
- Target lint/build/package integrity, runtime icons and tracked-tree checks.
- Required Chromium browser smoke and stable final **Verify MV3**.
- Trusted-main Chromium ZIP/checksum and Firefox XPI/source/checksum uploads.

A missing required step blocks release until fixed and rerun on trusted main.
PRs intentionally upload no canonical release artifacts. Preserve **Verify MV3**;
check-name changes need a separate reviewed branch-protection change. New CI
artifacts identify the target as `runet-censorship-bypass-chromium-<full-sha>` or
`runet-censorship-bypass-firefox-<full-sha>`. Use recorded historical names when
retrieving artifacts from an older run.

## 4. Inspect the trusted artifact

Download the successful run's required target artifact for the exact SHA, rather
than independently rebuilding release bytes. Verify run/name/SHA, MV3/version,
manifest at package root, exact runtime list/hashes, icons and package integrity.
Keep docs, screenshots, tests, source maps and nested archives out of installable
packages. Check all archives for profiles, logs, `.env`, `.local`, `.tmp`,
credentials and private URLs.

For Firefox, verify the unsigned XPI checksum, Gecko ID and data-collection
declaration. The reviewer archive includes tracked tests and public contributor
guidance. Build from the reviewer source and match every runtime file against
the extracted XPI.
See [Firefox release build](FIREFOX_RELEASE_BUILD.md) and
[AMO reviewer notes](FIREFOX_AMO_REVIEW.md). Mozilla signs the submitted XPI;
signing credentials do not belong in Git or CI.

For each shipping target, load the trusted artifact in a clean disposable
profile. Confirm startup with routing OFF, the panel and settings opening
and a usable first action. Record the exact browser and package. Reuse an
existing result for the same artifact and tested environment.

Select additional [browser checks](TESTING.md#browser-qa) from the behavior
changed since the distributed release. Apply the
[existing-profile decision](TESTING.md#existing-profiles-and-upgrades) before
planning any two-version test. Check the actual signed package independently
of that decision. Temporary Firefox installation tests the candidate only.
Keep [observed compatibility](BROWSER_COMPATIBILITY.md) separate from expected
support for browser versions and derivatives.

## 5. ZIP and checksums

Use the canonical Chromium ZIP and SHA-256 file from the successful trusted-main
run. If either file is missing, fix the artifact step and rerun the workflow on
the exact release commit. `release:chromium` produces local candidates under
`extension/dist/chromium-release` and verifies that two clean builds produce identical ZIP bytes.

Keep generated checksum files in local/CI evidence. Public release assets contain
installable Chromium ZIP and Mozilla-signed Firefox XPI only; do not upload separate
checksum files. Put exact filenames, byte counts and SHA-256 values in a collapsed
release-notes block. GitHub-generated source archives remain developer downloads.
Never overwrite a published package with different bytes under the same name.

Use browser names consistently for new files:

| Target | File | Purpose |
| --- | --- | --- |
| Chromium | `runet-censorship-bypass-chromium-<version>-<short-sha>.zip` | Unpacked manual installation |
| Firefox | `runet-censorship-bypass-firefox-<version>.xpi` | Unsigned candidate for Mozilla |
| Firefox | `runet-censorship-bypass-firefox-<version>-signed.xpi` | Verified signed package for users |
| Firefox | `runet-censorship-bypass-firefox-<version>-source.zip` | Reviewer sources, not an installable package |

For published files, preserve names, URLs and bytes. Set GitHub asset labels to
`Chromium <version> — ZIP` and `Firefox <version> — подписанный XPI`.
Historical checksum files keep their links and a clear checksum label. Old release
pages link to current installation instructions and separate original notes from
current guidance; do not turn historical store availability into a current claim.

## 6. Tag and release scope

- `v<version-name>` must point to the exact validated main SHA, not just a branch.
- Limited beta, incomplete agreed QA or significant known limits require prerelease.
  Not testing every version/derivative alone does not block stable.
- Stable requires agreed support scope, resolved blockers and sufficient native
  browser QA; unit tests alone are insufficient.

Before publication verify tag, prerelease flag, release path, asset names/sizes
and SHA-256. Commit, tag, upload and release are separate authorized actions.

## 7. Publish and read back

Release notes state status/audience, confirmed changes, browser QA/CI, manual
installation and its lack of store auto-update, asset names/hashes, security/routing
impact, limits and safe feedback channel. After authorized upload and before news:

1. Download public ZIP/XPI again; verify size, SHA-256 against the release notes
   and metadata, and manifest at the package root.
2. Compare extracted runtime with the trusted artifact.
3. Verify tag target/prerelease metadata and exclusion of secrets/repository files.

Any mismatch blocks release; never silently substitute different published bytes.

## 8. Documentation and store follow-through

README describes latest published, installable versions per target, not arbitrary
main. Chromium and signed Firefox can ship independently. After authorized release:

1. Update `docs/release-current.json` with exact public metadata.
2. Update the [current verification record](../release/README.md), README
   and installation guide in place. Verify package links and hashes. Keep
   checksums in release notes. Do not duplicate guides per version.
3. Keep targets separate: pending AMO review/signature does not replace latest
   installable signed Firefox; unsigned XPI is not a normal-user link.
4. Run docs integrity and require successful CI for the changed documentation.
5. Follow the [store checklist](../release/STORE_PUBLICATION_CHECKLIST.md) for
   channel checks, signed artifacts, listing links and authorized announcements.

Unreleased tooling changes do not change README's public version. Main metadata
fields describe Chromium; if Firefox is a different release, set
`firefoxVersionName`, `firefoxTag`, `firefoxReleaseUrl` together and bind its
asset/hash/size to that signed file. Without them the verifier uses one release
for both. Old Firefox assets keep their original URL. Set `publishedAt` and public
asset facts only after confirmed publication; pending status stays explicit.
