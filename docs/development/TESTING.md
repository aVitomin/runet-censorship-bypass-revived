# Testing

Run commands from repository root. The only npm root is `extension`:

```powershell
$Project = '.\extension'
npm ci --prefix $Project --ignore-scripts
```

## Select one final gate

[AGENTS.md](../../AGENTS.md) defines the affected-scope gate and authority;
this guide explains coverage. Focused suites are development feedback, not a
replacement for the final gate. `test:pac` is included in `test:chromium`, which is
included in `verify:chromium`. Aggregate `verify` runs all maintained suites once.
Do not repeat unchanged included suites after a passing gate.

Record source SHA, relevant inputs, command, exit status and evidence. Reuse checks
only while inputs/environment still apply and name the original run. Diagnose a
timeout and host load before retrying; retain failed and successful evidence.
Documentation-only changes do not invalidate runtime checks. Local results do not
establish CI, browser QA, release provenance or signing.

`scripts/required-checks.mjs` is advisory. It considers staged/unstaged changes
separately, including deletions, both ends of renames and non-ignored new files.
Run `node ./scripts/required-checks.mjs` from the repository root for the current
worktree, or pass explicit repository-relative paths to preview their checks.

The root license, shared icons and distribution-notice helper affect both builds.
Browser-specific notices select their browser. The Firefox packaging transform also
needs tooling tests. The shared repository-root helper selects both release packagers;
run those only from a clean checkout of the intended commit. Unknown paths select
aggregate checks pending ownership review.
`scripts/repository-paths.mjs` lists tooling paths, not Gulp inputs or automatic
approval for file moves. Mapper tests:

```powershell
node --test .\scripts\required-checks.test.mjs
```

## Documentation and supply chain

The docs/agent/skill-only gate is docs integrity, relevant metadata validation and
whitespace checking. It requires no npm install:

```powershell
node .\scripts\verify-docs.mjs
git diff --check
git diff --cached --check
```

The verifier reads Markdown present in the working tree, including non-ignored
new files. It skips removed paths and checks links to them in the remaining
documents. Each maintained Markdown file under docs must have a path from
README through other Markdown links. The verifier checks links and anchors,
including public
main-branch URLs, and rejects versioned document copies, machine paths and
stale release or installation metadata. It does not need external sites to
respond. Use `--audit-external` only for an intended
bounded live-link audit. No staging is needed. Git’s two whitespace checks cover
unstaged and staged diffs respectively. New files enter the staged check after
`git add`. Docs integrity and whitespace checks are required before every PR.

Dependency/Action/vendor changes additionally require the repository
`dependency-review` workflow. Relevant supply-chain commands are:

```powershell
node .\scripts\verify-supply-chain.mjs
node --test .\scripts\verify-supply-chain.test.mjs
npm audit signatures --prefix $Project
npm --prefix $Project run audit:prod
```

Static policy requires one npm root, `package-lock.json` as its install lockfile,
exact direct pins and valid integrity. Each lock slot must resolve to the
canonical npm registry tarball for its own package
name and version. Package aliases are prohibited. The reviewed install-script
metadata baseline is optional `fsevents@2.3.3` for macOS. A new nested package
root requires dependency review.

CI checks registry age for releases newly selected in the complete lockfile,
including transitive dependencies and selections changed by overrides. PRs use
the target base commit. Pushes compare against the pre-push commit. Manual
dispatches and new-branch pushes without a previous commit use the published
dependency baseline. That commit must match the release tag recorded in
`docs/release-current.json` and be an ancestor of the checkout.

Moving or deduplicating the same locked release requires no lookup. A source
or integrity change for an existing release fails the gate before age review.
The [review policy](../../AGENTS.md#hard-supply-chain-invariants) applies
to every selection. GitHub reviews dependency changes before the time check.
The fallback reports the first eligible UTC time for each unreviewed archive.
A verified record for an exact release removes that wait. Set
`SUPPLY_CHAIN_BASE_SHA` to the actual PR base to test a local delta.
An unqualified local run checks static inputs only.

For early adoption, add a review under schemaVersion 1 in the
[review list](../../scripts/reviewed-dependencies.json) with exact name, version,
integrity, source commit, review time, rationale and all required checks.
Verify source and ownership, archive contents, code changes, license,
registry signatures, provenance, advisories and the complete lock delta.
The verifier checks metadata and byte binding. It cannot authenticate the
reviewer or judge whether the analysis was sufficient. Missing or future
publication times still block CI. Prune expired records when updating the list.

A package-root move requires reviewed tooling/CI/build updates. Base comparison
recognizes only paired Git manifest/lock renames from one root with unchanged
package identity; partial/ambiguous moves block age review. Root discovery is not
approval. Existing rename matching uses 40% similarity for script-heavy manifests.

For changes to an Action, verify the pinned commit, owner, source, bundled
code, permissions and dependency review settings for that exact revision.
Preserve the review evidence with the change.

CI checks supply-chain policy before installing dependencies. All workflow
installs use `npm ci --ignore-scripts`. Browser jobs wait for the policy job and
release packaging also waits for both browser jobs. CI runs `audit:prod`
(`npm audit --omit=dev`) after installation and blocks any production advisory.
Selected `tldts` dependency files ship in both packages. Builds also need the
development tooling. Full `npm audit --prefix $Project` remains diagnostic.
Development advisories need separate reachability and current-advisory review.
Repository build globs never process user
rules or downloaded PAC. Updating a test client needs API/smoke review even if
runtime bytes stay unchanged. Never use unreviewed major overrides or
`npm audit fix --force` to make reports green.

## Deterministic suites and builds

| Command | Coverage |
| --- | --- |
| `npm --prefix $Project run test:pac` | Executes final FindProxyForURL: exact/wildcard scope, Auto/Proxy/Direct, candidates, fallback, defaults and conflicts; generator-string checks alone are insufficient |
| `npm --prefix $Project run test:chromium` | Background/state queues, PAC/security/freshness/redaction, UI/action and deterministic API counters; includes PAC suite |
| `npm --prefix $Project run test:firefox` | Firefox state/routing/auth/UI and provider suites |
| `npm --prefix $Project run test:tooling` | Safe build cleanup, strict renderer templates, deterministic Firefox data generation, actual shared/browser ESLint rule application |
| `npm --prefix $Project run lint:chromium` | Focused lint feedback; not a final gate |
| `npm --prefix $Project run build:chromium` | Build plus runtime-icon, exact file-inventory and package-integrity checks |
| `npm --prefix $Project run verify:chromium` | Chromium lint/tests/verified build |
| `npm --prefix $Project run verify:firefox` | Firefox lint/tests/verified build |
| `npm --prefix $Project run verify` | One aggregate lint, one all-suite Mocha run, both builds |

Target/aggregate lint includes `src/shared/**/*.js`. Shared ES2018 modules use
correctness rules without browser-UI style rules; the `no-control-regex` exception
is limited to two input validators intentionally rejecting control characters.
Tooling tests are in aggregate verification, not duplicated in target gates.
Build checks require correctly cased referenced icons and exclude docs, tests,
profiles, logs, archives and secret-related metadata. Do not hard-code file counts.

CI additionally checks the tracked tree with `git diff --exit-code`. Firefox-only
changes need no local Chromium gate unless shared inputs changed. In CI, the
browser jobs wait for policy and tooling checks, then run in parallel. Chromium
also runs browser smoke. The final required check is **Verify MV3**. Every required job must pass. MV2 is historical, not a maintained
build/test target. See [Release process](RELEASE_PROCESS.md) for artifact gates.

## Chromium browser smoke

After building Chromium, use installed Chrome Stable or select a supported
executable (including Edge/Brave) through `CHROME_BIN`:

```powershell
$env:CHROME_BIN = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
npm --prefix $Project run test:browser:chromium
```

The same unpacked MV3 tree runs in a disposable profile with loopback PAC, origin
and proxy receivers. Real HTTP receivers check Auto/Proxy/Direct via production
RPC and `chrome.proxy.settings`. Auth covers 407/onAuthRequired/retry, an unused
second authenticated proxy after full restart, HTTPS destination via HTTP CONNECT,
and TLS to an HTTPS PAC proxy with 407 inside the connection. A separate Direct
trap must remain empty. Edge may use a test-only CDP attach when its initial
process delegates and exits; production code is unchanged.

TLS needs OpenSSL (`OPENSSL_BIN` overrides; standard Windows Git paths are also
checked). Temporary certificate/key and a specific SPKI allowlist are used;
certificate checks are not globally disabled and the machine trust store is not
changed. Negative cases withhold credentials from origin 401, mismatched host/port,
passwordless proxy and excess wrong-password retries. A receiver barrier stops the
exact worker through CDP between 407 responses and proves the two-response budget
survives in `storage.session` for that request ID, without timing sleeps.

Receiver logs use only categories (`none`, `expected`, `known-wrong`, `unexpected`).
Search PAC, RPC, DOM, diagnostics and errors for password/Basic-token leakage.
External-controller takeover, deferred Turn off and restart persistence remain
covered. Retry metadata has no credentials and clears at browser-session/extension
reload boundaries. All services are local and Chrome executes PAC, not Node.
This does not prove full UI, an existing-profile upgrade, arbitrary real-network
leakage absence or machine policy behavior.

<a id="браузерная-qa"></a>

## Browser QA

Fakes do not prove a particular browser's behavior. Use disposable profiles,
synthetic data and an authorized test proxy account; record exact browser versions:

1. Install, cold start and background stop/restart.
2. Source selection and unified Apply.
3. Auto/Proxy/Direct with exact and domain/subdomain scope.
4. Turn off, reapply, external control takeover/release.
5. Changed/unchanged data refresh; OFF must stay OFF.
6. Tor/WARP/own proxy when the test environment provides them.
7. Real authenticated proxy challenge.
8. PAC/proxy errors, health status and recovery.
9. IndexedDB/state after restart and existing-profile upgrade.
10. EN/RU UI, keyboard, narrow and desktop layouts.

Focused checklists: [Action status](qa/ACTION_STATUS_BROWSER_QA.md),
[Apply freshness](qa/PAC_APPLY_FRESHNESS_BROWSER_QA.md),
[Download bounds](qa/PAC_DOWNLOAD_BOUNDS_BROWSER_QA.md),
[PAC failures](qa/PAC_FAILURE_BROWSER_QA.md),
[RPC credential redaction](qa/RPC_CREDENTIAL_BROWSER_QA.md).
Never use a personal profile or random public proxy. Sanitize NetLog, PAC,
history and screenshots before sharing.

### Visual layout matrix

Build both packages, then pass the installed browsers to the screenshot runner:

```powershell
node ./scripts/cross-browser-visual-qa.mjs --chromium-bin '<Chrome executable>' --firefox-bin '<Firefox executable>'
```

The [visual runner](../../scripts/cross-browser-visual-qa.mjs) defines the
popup states and Options sections. It captures both browsers in English and
Russian at device scales of 100%, 125% and 150%. It checks
horizontal overflow, clipped controls and required UI elements. Results go in
a new run directory under `.local/cross-browser-visual-qa`.

Chromium's popup uses a read-only snapshot. Firefox's copied background
provides read-only popup and Options snapshots. Both load the actual packaged
pages. Use the native browser checks for permissions, proxy behavior and
first-run actions.

## Firefox browser smoke

After `verify:firefox`, select installed Firefox with optional `FIREFOX_BIN`:

```powershell
node .\extension\src\firefox\test\firefox-auth-control-smoke.js
node .\extension\src\firefox\test\firefox-auth-control-smoke.js --manual
```

The disposable profile/local receivers and temporary takeover extension check real
407, password-only changes, Save B while Effective A serves requests, recreation
with pending B, then Apply B. Wrong passwords allow two attempts; new requests get
their own budget. Origin 401 remains website-owned, through Proxy and explicit
Direct, without proxy credentials. Proxy 407 without credentials fails without
Direct fallback.

A second extension takes ownership: product becomes durable OFF/EXT; Clear returns
`OWNERSHIP_MISMATCH` and preserves external proxy. Removing it releases the
resurfaced product floor, leaving OFF and original Direct. Assertions inspect real
receivers/Action API, not visual icon painting. Random passwords never enter stdout,
only stages/categories (`NONE`/`A`/`B`/`OTHER`); raw errors/headers are not logged.

The privileged driver clears auth cache only in its disposable profile with
`nsIHttpAuthManager.clearAll` before network cases to force challenges. Production
Apply does not clear browser cache or existing connections. Negative cases use
same-origin fetch because cancelled navigation may omit Marionette's expected load
event; timeout is failure, not a substitute for actual network rejection.

Full smoke includes 65 seconds idle and a changed boot ID. `--quick` skips only
that step and reports `recreationChecked: false`; it is not full coverage. The
smoke is separate from deterministic verify and cleans its profile/helper/servers.
It does not test HTTPS/CONNECT proxy, native prompt/UI, an in-flight auth-vs-Apply
race, or full restart of a permanently installed signed Firefox package.

`--manual` removes the Anticensority artifact only from its test copy. It checks
unavailable data storage, OFF Save, manual Apply/own-proxy auth/noDirect, idle
recreation with pending source/password changes and manual Effective recovery.
Failed provider Apply must preserve manual Effective; subsequent manual Apply,
Direct, website auth, ownership and OFF are checked. It does not prove no source
requests occur: manual mode still allows source checks; stage/defer is covered by
deterministic tests.

`firefox-lifecycle-smoke.js`, `firefox-proxy-control-smoke.js` and the auth smoke
accept absolute `FIREFOX_PACKAGE_ROOT`, defaulting to `extension/build/firefox`.
It does not modify the manifest. Marionette system access is confined to the
launched process and profile.

### Optional Firefox ESR check on Linux

This procedure describes a separate test. Run it only when Linux coverage
is in scope. Use a disposable profile and an isolated copy of the exact
Firefox package. Obtain the intended official ESR build for that platform
and verify the archive against the checksums in the matching
[Mozilla release directory](https://archive.mozilla.org/pub/firefox/releases/).
Keep installed browsers untouched.

Set `FIREFOX_BIN` to the extracted executable and `FIREFOX_PACKAGE_ROOT` to
the copied extension directory. Confirm the browser version and compare
the copy with the build before testing. Clear any `FIREFOX_RELEASE_XPI`
override for an unpacked run. Run `firefox-lifecycle-smoke.js`,
`firefox-proxy-control-smoke.js` and both `firefox-auth-control-smoke.js` modes
from `extension/src/firefox/test` without `--quick`. Record OS, browser,
commit, package hash, exit codes, manual results and untested cases. A
temporary installation cannot prove a signed upgrade across restart.

## Firefox data refresh

Included deterministic suites (`provider-source-updater`, `provider-update-control`,
`dataset-https`, `dataset-promotion`, `saved-effective`) cover fixed URLs, redirects,
size/deadline, parsing/timestamps, distinct HTTPS/signed trust, rollback/conflicts,
immutable collisions, queued snapshots, OFF/ON promotion, pending Saved, private
access/control loss and cross-store recovery. Manual cases cover absent provider
artifact/store/index, exact built-in identity, Save/Apply isolation, legacy source
default and deferred updates with manual Saved/Effective. Old signed fixtures stay
separate; HTTPS success never proves author-signature verification.

In real-source checks, distinguish source date from check time: valid old content
may be UNCHANGED, neither an error nor proof of freshness. Browser QA separately
checks manual/alarm refresh, OFF, READY with pending Saved and staged preservation
when blocked or control is lost. Deterministic tests do not establish those native
browser results.

## Release package checks

Manifest must be at ZIP/XPI root; extracted bytes must match the verified build.
Require package/icon checks and hashes after final packaging, with no docs images,
profiles, `.local`, `.tmp` or reports. Firefox additionally requires byte-identical
two-build XPI/source, Mozilla addons-linter and exact Gecko/data-collection fields.
See [Firefox release build](FIREFOX_RELEASE_BUILD.md) and
[Release process](RELEASE_PROCESS.md).
