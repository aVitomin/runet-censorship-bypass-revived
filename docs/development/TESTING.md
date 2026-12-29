# Testing

Run commands from the repository root with `$Project = '.\extension'` in
PowerShell. Reuse an up-to-date reviewed install. If a selected check needs
packages and the install is missing or stale, follow the
[dependency policy](../../AGENTS.md#hard-supply-chain-invariants) before
running `npm ci --prefix $Project --ignore-scripts`. The docs gate needs no install.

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
`docs/release-current.json` and be an ancestor of the checkout. When a change
edits that record, the same tag and ancestry check runs alongside the explicit
dependency comparison. For a local comparison that edits the record, fetch the
specific tag and enough history to establish its ancestry. A separately
recorded Firefox release may be older.

Moving or deduplicating the same locked release requires no lookup. A source
or integrity change for an existing release fails the gate before age review.
The [review policy](../../AGENTS.md#hard-supply-chain-invariants) applies
to every selection. On pull requests GitHub's automated dependency review
runs before the supply-chain verifier. Set
`SUPPLY_CHAIN_BASE_SHA` to the actual PR base to test a local delta.
An unqualified local run checks static inputs only.

### Dependency review

The verifier can accept a stable patch before 168 hours without a new review
entry. It compares all installed slots and dependency roles with the base.
Only forward patch moves within the same nonzero major and minor qualify.
An exact pin or a range may follow a sibling patch with the same operator.
No new or removed packages, new hooks, binary entry points or changed
maintainers, publisher, repository or license qualify for this path.

For each eligible unscoped top-level package, CI checks both npm releases
against the lock and verifies both SLSA statements with the Sigstore library
bundled with npm in the Node toolchain. The signed subject must match the
package, version and SHA-512. Both builds must come from the same GitHub
Actions workflow, ref and repository and identify a source commit. CI checks
the archive digests and inspects manifests and implicit node-gyp hooks
without extracting files or running package code. Missing tools or unverifiable evidence
block this path. Installation still ignores scripts. Registry signature
checks, vulnerability review and browser tests remain mandatory. Review the
actual changes before merging, including effects on existing settings.

Other unreviewed changes must wait 168 hours from publication. CI reports
the first failed early check and the first eligible UTC retry time per
package. A change to a trusted publisher configuration ID can block early
use even when the repository and workflow match. Check the actual publisher
and signed source before merging. After the time threshold, rerun the failed
jobs on the current head. Time alone does not restart a workflow.
An authorized manual review can document an
exact archive under schemaVersion 1 in the
[review list](../../scripts/reviewed-dependencies.json) with exact name, version,
integrity, source commit, review time, rationale and all required checks.
Verify source and ownership, archive contents, code changes, license,
registry signatures, provenance, advisories and the complete lock delta.
The verifier checks metadata and byte binding. It cannot authenticate the
reviewer or judge whether the analysis was sufficient. Missing or future
publication times still block CI. A matching record for a release still in
the lockfile has no time-based expiry. Retired entries cannot authorize
another version. Prune obsolete entries when next maintaining the list.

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

The lint commands pass directories to ESLint so shell expansion cannot omit
top-level files or nested browser pages. Aggregate lint includes both targets,
shared modules, the build entry points, packaging scripts and tooling.
Each browser lint command also covers `src/shared`. Shared ES2018 modules use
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

Choose the smallest case that can expose the failure. For a release, include
all changes since the distributed version. Trace consumers in both targets.
Reuse checks for overlapping cases.

| Changed behavior | Focus |
| --- | --- |
| Guide, listing, repository art or instructions | Check the changed claim, link or rendered placement. No extension build for prose alone. |
| Label, layout or control | Check the [affected task](DESIGN.md#visual-acceptance), keyboard path and resulting state in both locales. |
| Source, proxy, rule or credentials | Exercise the affected route and a relevant failure. Check scope, ownership, authentication, redaction and retained settings as applicable. |
| Worker or event-page lifecycle | Recreate the background context or restart. Verify OFF, restored control or pending edits as affected. |
| Earlier data or replacement | Use the [upgrade decision](#existing-profiles-and-upgrades). |

Use disposable profiles, synthetic data and authorized proxies. Record browser
versions. Native behavior needs native evidence. Each shipping package still
needs [verification and a clean start](RELEASE_PROCESS.md#4-inspect-the-trusted-artifact).

### Rule storage and list changes

For a capacity or format change, use deterministic data with exact hosts, IDNs,
wildcards, repeated rows and a long-name case. Verify a new write, an active
replacement, a single edit, export, import, restart with pending settings and
recovery after a rejected write. Measure initial and replacement storage separately.
Exercise the final combined provider PAC size as well as the input file size.
For backup compatibility, check the immediately preceding release's reader
and writer, including size boundaries. File acceptance, a clean profile's
storage budget and recovery without growth are separate outcomes.
For batch edits, verify immediate undo across a Direct exception and a broad
Proxy rule, later edits, page boundaries and the route after explicit Apply.
For a profile change, use two independent loopback proxy receivers and a direct
origin. Assert the selected receiver, the other receivers' silence after a
forced failure, explicit Direct precedence and the correct credential binding.
Keep these checks scoped to the affected path.

### Existing profiles and upgrades

Ask what could fail **only because the extension was installed before**.

1. **Same path for new and existing users.** Skip the transition. A new
   version, archive hash or routine signature alone does not require two
   installs. The same applies to a label, image or transport timeout.
2. **Old state matters.** Exercise the affected reader, migration, default or
   recovery path with representative earlier data. Use a fixture for pure
   data conversion. Use a real restart for browser-owned state and recovery.
3. **Replacement matters.** Test an in-place update for changed update
   handlers, permission prompts on replacement, signing or distribution
   mechanisms, or an upgrade-only regression. Also use it when the task
   explicitly asks for proof of that transition. Choose only the affected
   browser and starting versions. Trace unclear paths before expanding scope.

For an in-place test, keep the same disposable profile and extension ID.
Update without uninstalling or resetting preferences. Restart and check the
relevant result, such as OFF staying off or an Effective route remaining
active while a Saved edit waits. A temporary overlay can show data
compatibility. Claims about signed replacement or automatic delivery
require observing that process. Record material gaps in the existing note.

Focused checklists: [Action status](qa/ACTION_STATUS_BROWSER_QA.md),
[Apply freshness](qa/PAC_APPLY_FRESHNESS_BROWSER_QA.md),
[Download bounds](qa/PAC_DOWNLOAD_BOUNDS_BROWSER_QA.md),
[PAC failures](qa/PAC_FAILURE_BROWSER_QA.md),
[RPC credential redaction](qa/RPC_CREDENTIAL_BROWSER_QA.md).
Never use a personal profile or random public proxy. Sanitize NetLog, PAC,
history and screenshots before sharing.

### Visual layout matrix

Use the full matrix for cross-cutting layout changes or a requested visual
audit. For a local label or panel change inspect the affected view directly.
Reuse existing captures when the rendered inputs, state and environment
match. The full runner needs both current packages and installed browsers.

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

For changes to authentication, takeover or recovery, use the relevant mode
below on the verified Firefox package. Select Firefox with `FIREFOX_BIN`
if needed.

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

Use the shared `profilePreferences` for offline Firefox tests. Keep
`MOZ_DISABLE_NONLOCAL_CONNECTIONS=1` on the test process and the local DNS
overrides in its disposable profile. A newly scheduled provider check can run
after five minutes even in manual mode or with routing off. With normal DNS,
the nonlocal connection guard can terminate the test process. A network error
from an offline provider check is expected. Confirm that the pending and active
configurations and the routes seen by the local receivers stay intact. These
tests do not establish public DNS or provider availability.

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

## Antizapret request interval

Use mock responses in a temporary profile. Never exercise rapid retries on
the public service. Count fetches across Check and Apply in Chromium, and
two successive downloads in Firefox. Cover a failed attempt, restart,
eligibility at 60 seconds and a late import. Confirm the next fallback is
used only on an eligible retry and that a wait changes no active route.

## Antifilter and optional backup in both browsers

Use a disposable profile for [list refresh](DOMAIN_SOURCE_PREFLIGHT.md#runtime-integration).
Keep tests of the real feed separate from controlled network failures.
Verify no GitHub request for this list without consent, then test a primary
outage with explicit opt-in. Confirm the commit-pinned Rulist source and
date, same-revision reuse, return to a newer primary, and an actual 304 with
a readable, verified local copy. Check that the successful check time advances
while the file date, artifact and active generation stay unchanged on reuse.
A missing local candidate allows one unconditional retry. Cover stale or
older data, revocation and pending edits without replacing known-good rules.
Record which paths ran in a browser and which used deterministic fixtures.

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
