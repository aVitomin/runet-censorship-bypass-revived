# Firefox release candidate build

Firefox follows the repository release train. Both targets use the complete
version from `extension/src/templates-data.js`, exposed through explicit
`chromium` and `firefox` contexts. The Chromium manifest template
uses `storeVersion` without an added prefix. The current source version is read
from these files; published versions and artifact hashes are recorded separately
in [release metadata](../release-current.json) and the [current release record](../release/README.md).
Local build output remains unsigned until processed by Mozilla.
Update the shared version and maintained manifests through the release process,
without introducing an independent Firefox-only version.

The immutable Firefox Gecko ID is
`{adf5f697-1149-42a2-92eb-c163cb9a4146}`. It is a newly generated UUIDv4 for
this Firefox product and is not a legacy AMO identity. Do not change it in
later releases.

## Reproducible local build

Use Node.js 22 and a clean checkout. From the repository root:

```powershell
$Project = '.\extension'
npm ci --prefix $Project --ignore-scripts
node .\scripts\verify-docs.mjs
node .\scripts\verify-supply-chain.mjs
npm --prefix $Project run verify:firefox
npm --prefix $Project run release:firefox
```

`release:firefox` performs two independent Firefox builds, runs the exact
package allowlist/integrity verifier after each build, and compares both
release sets byte for byte. It rejects tracked changes and nonignored untracked
files, and refuses to overwrite an existing output. It writes the following files.

- `extension/dist/firefox-release/runet-censorship-bypass-firefox-<version>.xpi` — unsigned
  release candidate with `manifest.json` at archive root;
- the matching `.xpi.sha256` file;
- `runet-censorship-bypass-firefox-<version>-source.zip` — every tracked repository
  file, including documentation and tests, under one versioned root
- the matching source-archive `.sha256` file.

The source root has the same `runet-censorship-bypass-firefox-<version>-source`
name as its archive. Checksums/source candidates remain local or in CI.
Only the verified Mozilla-signed XPI is an end-user release download.

Both archives use sorted entries, fixed ZIP timestamps, fixed file modes and
the stored ZIP method. Inspect the tracked tree before packaging. Keep private
files, logs, credentials, signing keys and installed dependencies out of Git.
The source archive includes the exact `extension/package-lock.json`. Restore
dependencies with npm using the documented build procedure.
The large provider table is named `anticensority-hosts-v1.data` so Mozilla's
source-code linter does not parse a declarative 11.6 MiB artifact as source.
Its bytes are JSON-compatible, human-reviewable and verified against the
committed byte count and SHA-256 before the extension constructs an index.

The unsigned XPI is a local/reviewer artifact, not a public release. Install it
temporarily in Firefox 140 or later through `about:debugging`, Marionette, or a pinned
`web-ext` development command. Normal end-user installation requires Mozilla
signing, which is outside the local build and requires a separate submission.
The minimum is calculated from required APIs; it does not mean every version
was tested. See [compatibility and actual QA](BROWSER_COMPATIBILITY.md).

## Mozilla validation

Audit the exact release candidate with a reviewed, pinned Mozilla
`addons-linter` version and record that version with the results. Recheck its
source, integrity and dependency advisories at the release stage. The following
reference invocation is not evidence of completed validation:

```powershell
$Version = node -p "require('./extension/src/templates-data').contexts.firefox.storeVersion"
npx --yes --ignore-scripts addons-linter@10.10.0 `
  "$Project\dist\firefox-release\runet-censorship-bypass-firefox-$Version.xpi"
```

This command is an explicit release audit tool invocation; it is not a project
dependency and does not change `package.json` or `package-lock.json`.

Trusted-main CI builds the same deterministic release set for the exact main
SHA. Pull requests build and verify the package once but neither pay the
release-only reproducibility cost nor upload artifacts. Only a successful
trusted-main push or an explicitly dispatched workflow on exact `main` builds
and uploads the unsigned XPI, checksums and reviewer source archive. AMO
submission and signing are separate from CI. Every update must complete that
process for its exact artifacts; a previous release's signature is not reusable.
