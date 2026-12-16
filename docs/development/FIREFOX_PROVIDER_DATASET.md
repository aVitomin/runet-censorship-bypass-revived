# Firefox production provider dataset

The Firefox target packages one declarative Anticensority hostname baseline.
It contains no PAC program and no executable provider content. A clean install
verifies and stores the baseline plus its default routing configuration, then
remains `OFF` until the explicit Apply RPC is invoked.

For upstream attribution and the unresolved dataset-licensing distinction,
see [Data sources and attribution](../legal/DATA_SOURCES.md). Generator
licensing is not inferred to cover its output or every input registry.

## Pinned source and deterministic generation

The packaged snapshot was generated from:

- `anticensority/generated-pac-scripts`, branch `master`, commit
  `0448d748585ce0ed31434097d83b2b18236acbfb`;
- `anticensority.pac`, 11,642,139 bytes, SHA-256
  `47334452e4075e1be3e20dca842a9ee62f694ae5404dfc3c154b3de8215ba4f5`;
- `anticensority/pac-script-generator`, branch `golang`, commit
  `869aad85dce20ace9d44d3a9d694b6ac84baea6a`.

The source chain also references `zapret-info/z-i` commit
`9133e4327bbcf9adc1cba24360f50e50a6b4d11c`, SourceForge `zapret-info/code`
SVN revision `r47371`, `ValdikSS/antizapret` commit
`482d68035b3b8461bc404f64ad0c02b8e8b88d1b`, and the live Rublacklist registry
API described by the upstream generator. The generated PAC commit and exact PAC
hash are the reproducibility boundary because the historical API response is
not independently versioned.

Run the checked-in generator from the repository root with the immutable raw
GitHub URL, the two expected commits, and the expected PAC SHA-256. The tool
allows only HTTPS without credentials, bounds redirects and bytes, decodes
strict UTF-8, validates the known proxy policy, parses only the static `inputs`
JSON literal, and never evaluates PAC JavaScript. It rejects non-empty IP/CIDR
tables because `HOST_BUCKETS_V1` represents hostname suffix rules only.

The resulting packaged artifact has:

- dataset version `2025.11.11-0448d748`;
- 662,819 `PROVIDER_PROXY` rules in 80 fixed-width buckets;
- 11,642,895 exact artifact bytes;
- SHA-256
  `4a779826cf70ad5a524f4483bb6aa7a5f5bca19626b32ad8b2597f1a403c0795`.

Two generations from the same pinned PAC produce identical artifact and
envelope bytes. Its 80 fixed-width host strings are byte-for-byte identical to
the previously audited 11,639,379-byte experimental `HOSTNAMES` representation;
the production artifact is larger only because every bucket now carries the
strict `width` and `routeRef` schema fields. The generator can also produce the
updater's strict manifest
and, when given an explicitly selected external Ed25519 private key, its
detached signature. No private key, signed-manifest production URL, or production
public key is committed. This separate signed channel remains disabled until
a fixed HTTPS manifest endpoint and raw Ed25519 public key/stable keyId are
supplied. It accepts trust anchors only through its pinned production-key table.
The enabled fixed HTTPS source channel described below uses a distinct trust
label and does not imply a publisher signature.

For a signed publication, pass explicit monotonically increasing `--sequence`,
stable `--key-id` and an external `--private-key` PKCS#8 PEM path to the same
generator command. Signing refuses omitted sequence/key metadata; the key is
read only for the detached signature and is never copied or printed. The
deterministic outputs are:

- `anticensority-hosts-v1.data`;
- `anticensority-hosts-v1.envelope.json`;
- `anticensority-hosts-v1.manifest.json` with fixed field order, two-space JSON
  indentation and one final LF;
- `anticensority-hosts-v1.manifest.json.sig` containing exactly 64 bytes.

Example from the repository root (the key and output stay outside tracked
source):

```powershell
$Project = '.\extension'
node "$Project\src\tooling\firefox-provider\generate-provider-dataset.js" `
  --source-url 'https://raw.githubusercontent.com/anticensority/generated-pac-scripts/0448d748585ce0ed31434097d83b2b18236acbfb/anticensority.pac' `
  --source-sha256 '47334452e4075e1be3e20dca842a9ee62f694ae5404dfc3c154b3de8215ba4f5' `
  --source-revision '0448d748585ce0ed31434097d83b2b18236acbfb' `
  --generator-revision '869aad85dce20ace9d44d3a9d694b6ac84baea6a' `
  --dataset-version '<public-version>' --sequence '<monotonic-integer>' `
  --key-id '<pinned-key-id>' --private-key '<external-pkcs8-pem>' `
  --output-directory '.local\firefox-provider-publication'
```

Publish all four files at the same HTTPS origin. The manifest `artifactPath` is
relative; signature and artifact redirects are restricted to HTTPS and that
same origin. Key rotation is extension-controlled: multiple keyIds may coexist
in the pinned table, a remote manifest cannot add one, and removing an old key
requires a new extension release.

## Routing policy

The default provider chain preserves the PAC order:

1. HTTPS `localhost:18611`
2. HTTP `localhost:18613`
3. SOCKS5 `localhost:18615`
4. SOCKS4 `localhost:18617`
5. generic PAC SOCKS `localhost:18619`, represented as SOCKS4
6. SOCKS5 Tor Browser `localhost:9150`
7. SOCKS5 local Tor `localhost:9050`

Firefox 154.0.1 wire-level tests showed that PAC `SOCKS` negotiates SOCKS4,
whereas Firefox `ProxyInfo` type `socks` negotiates SOCKS5 even with
`proxyDNS:false`. The production adapter therefore uses `SOCKS4` for the legacy
generic token.

Provider matches retain the complete ordered chain. Chromium's terminal Direct
fallback is intentionally stripped by the Firefox adapter, so exhaustion fails
closed. Provider misses and explicit Direct still use Firefox's true top-level
`null` Direct primitive. Onion routing uses the shared product order of local
Tor and then Tor Browser. Own-proxy and WARP groups remain part of the common
routing configuration schema but are disabled in this initial default config.

## Bootstrap and trust boundary

`PACKAGED_TRUSTED` is assigned only while reading the fixed extension-package
artifact. Bootstrap first keeps a verified default Saved configuration available
so a missing provider database does not prevent choosing manual mode. Exact
artifact bytes must pass the common verifier before the IndexedDB baseline
pointer and subsequent readiness marker are committed. Existing configuration
is never overwritten. Anticensority Apply and durable recovery still reverify
the exact stored artifact before publishing `READY`.

Within one `loadVerifications` call, active, previous-LKG and packaged-baseline
references to the same successfully verified immutable artifact share one read,
hash and parsed dataset. The shared verification is deeply frozen before reuse.
The map belongs only to that call: subsequent loads and event-page recreation
reread pointers and reverify stored bytes, metadata and trust. Failures are not
cached, preserving role-specific diagnostics and retries after read errors.
The `firstUsableOnly` path still stops at the first successful verification.
Deterministic store tests count one artifact read/hash instead of three when
all three references coincide, and two when they name two distinct artifacts;
neither path writes storage. This is operation-count evidence, not a measured
browser startup speedup; distinct artifacts still require separate verification.

When a later extension release bundles dataset B, registration preserves the
previous verified baseline A in the existing active pointer if A was the selected
dataset. That reference and B's baseline are committed in one IndexedDB
transaction; existing active/LKG selections take precedence and are not replaced.
Existing profiles continue using A, including after restart, without changing
Saved/Effective revisions, credentials, or proxy ownership. Pending Saved edits
stay pending. Fresh profiles use B and remain OFF. This compatibility step does
not automatically promote B for existing profiles. Missing, invalid, or untrusted
A cannot be replaced by guessing B during exact recovery: the existing blocked
recovery requires user action and retains the owned protection floor.
Release-default revision zero remains readable across a version-label change
only when its verified routing content/key is identical and it has no credentials.

The bootstrap performs no external request: its only reads use
`browser.runtime.getURL()` for fixed package paths. It does not set proxy
settings or activate routing. Remote checks are separate manual or scheduled
operations; only the signed-manifest configuration remains disabled.

Firefox can save user routing settings while `OFF` or active `READY`. Save
does not change Effective. Apply promotes the exact Saved revision.
The source IDs are `anticensority`, `manual`, `antifilter` and
`antizapret-local`. Older settings with no source default to Anticensority.
RPC callers cannot supply arbitrary keys, artifact identities, candidates or trust.
Selecting manual writes its package-owned policy identity to Saved only; it does
not stage or promote a provider artifact. The manual runtime needs no dataset
read or index, but bootstrap may still attempt to validate the provider cache.

In manual mode, own rules, onion routes, candidate groups and routing flags
remain active; under default flags, unmatched sites use Direct. Scheduled and
manual source checks continue independently. If Saved or Effective selects
manual, Anticensority installation is deferred and the candidate stays staged
without switching either source or recording an installation. Returning to
Anticensority uses explicit Save/Apply before normal provider promotion resumes.

## Fixed HTTPS source updates

The production source channel starts from exactly two Anticensority URLs:

- [primary GitHub Pages PAC](https://anticensority.github.io/generated-pac-scripts/anticensority.pac);
- [raw GitHub fallback PAC](https://raw.githubusercontent.com/anticensority/generated-pac-scripts/master/anticensority.pac).

Both targets read these addresses from the [shared source parser](../../extension/src/shared/anticensority-source.js). RPC callers cannot supply a URL,
key, trust label or artifact. A transport or HTTP failure can try the pinned
fallback. If no body bytes arrive for five seconds (at most half the total
deadline), Firefox cancels the stalled primary and tries the fallback. Each
nonempty chunk resets this idle timer. Redirects, headers and empty chunks do
not. Both attempts and validation share the original 30-second deadline by
default. Invalid data, unsafe redirects and total expiry are terminal.
Requests omit credentials and referrer and accept at most three manual redirects.
Every redirect target must be one of these exact two HTTPS URLs, without URL
userinfo, query or fragment; crossing between the two listed sources is allowed.
The final response URL must also be one of the two and match the validated
request. Streaming input is
bounded to 16 MiB under a 30-second total network/parse deadline.

The parser accepts strict UTF-8 and extracts only the known static `inputs` JSON.
It requires the expected proxy-policy constants, empty IP/CIDR tables and one
valid `Updated: YYYY-MM-DD HH:mm:ss ±HHMM` timestamp. Invalid calendar dates and
source dates more than 24 hours ahead of the local clock are rejected. The
shared dataset verifier limits output to 16 MiB, 750,000 rules and 128 buckets.
No downloaded JavaScript is evaluated or installed as executable code.

SHA-256 is computed locally for both source bytes and the exact normalized
`HOST_BUCKETS_V1` artifact. The store binds the source ID/hash/date to the immutable
artifact as `REMOTE_HTTPS_VALIDATED`. The envelope must name exactly that source
ID and `sha256=<source hash>` revision; a contradictory stored envelope or receipt
is rejected. This means HTTPS provenance and strict local
data checks, not `REMOTE_AUTHENTICATED` or an author's cryptographic signature.
The source's operators can change its data; locally computed hashes do not
authenticate authorship. A configured signed channel takes precedence, and an
invalid signed configuration never falls back to this channel.

Pointer schema v3 adds a typed staged channel, an exact HTTPS candidate receipt
with a local sequence, and a separate source-date/content floor. It preserves
v1/v2 active/LKG/baseline identities and the signed channel's authenticated
high-water mark. The source floor starts at the verified packaged baseline:
older dates are rejected, and equal dates with different routing content conflict.
A later observation of identical selected routing content is `UNCHANGED`; it
may advance the date floor but does not overwrite or relabel packaged bytes.
An old artifact that is no longer selected cannot be replayed as a fresh update.

IndexedDB keeps compact hash history independently of the large bodies.
An old artifact cannot pass as a fresh download after collection. See
[provider updates and storage](FIREFOX_ARCHITECTURE.md#provider-updates-and-storage)
for pointer retention and transaction boundaries.

Changed comments/source hashes alone do not force a new routing generation.
There is no age-based expiry: a valid unchanged source may still be old.
The UI therefore separates source-data time from the time of the latest check.

The no-input `firefox.provider.update.check` RPC and the 12-hour alarm run the
same serialized check-and-promotion operation. The first alarm is scheduled
five minutes after initialization when no matching alarm exists. A verified
candidate is installed when the runtime is fully `OFF` or active `READY` and live
ownership permits it and both Saved and Effective allow that source.
A pending switch to another source, manual routing, local Antizapret data,
blocked activation or an external owner defers automatic installation. For a
compatible saved source, the separate install action can store the verified
candidate while fully OFF for a later explicit Apply.
It must not take control of the browser or turn routing on.

A staged installation while OFF prepares data for the next Apply. Active
installation uses the applied user configuration and preserves pending
changes. Journal versions 1 and 2 cover the signed channel. Versions 3 and 4
also record the HTTPS channel and source receipt. See
[activation and recovery](FIREFOX_ARCHITECTURE.md#durable-activation-and-recovery)
for commit decisions.

## Antizapret

Antizapret (`antizapret-local`) has a manual preparation path. **Download
Antizapret rules** fetches the exact official HTTPS PAC URL
`https://p.thenewone.lol:8443/proxy.pac`. The source sees ordinary connection
metadata. The request omits website credentials and the referrer, rejects
redirects and has a ten-second deadline and a two MiB response limit. If the
server denies access from the user's network, **Import PAC file** accepts a
supported Antizapret file through the local file picker. The import itself
keeps the file in the browser.

The parser validates the supported producer format and reads domain and IP
tables as data. It never executes the PAC or adopts the provider's proxy
addresses and fallback directives. The normalized artifact is stored locally
by SHA-256 in IndexedDB. This digest identifies the bytes for local integrity
checks. The official HTTPS endpoint and local import are distinct origins of
input, and neither supplies an author's signature. The ordinary package ships
the parser and starts without prepared Antizapret data. **Check source** reads
local readiness. The 12-hour provider updater leaves Antizapret preparation to
the download and import controls.

The explicit download shares one in-flight request. Reserve a 60-second
interval in local storage before fetching, including attempts that fail.
An early retry returns a bounded wait time without reading or restaging
an earlier response. Checking local readiness and importing a file remain
available. An intervening successful import supersedes a slower download.

Successful preparation keeps the verified candidate available for selecting
Antizapret in Saved. If Antizapret is already selected in Saved, a new candidate
can be applied without changing the other settings. Apply verifies the exact
artifact, then updates Effective. Failed downloads and invalid imports leave
active routing unchanged. Recovery reads the previously applied identity rather
than selecting the latest prepared artifact.

Firefox uses the user's configured proxy connections for Antizapret. An
explicit **Direct** rule takes precedence. With source proxy use enabled, a
public Auto hostname can use the proxy whether or not the hostname is in the
snapshot. The `dns` permission lets the runtime use `browser.dns` when the
tables do not provide a hostname decision. A valid DNS response can authorize
the proxy but cannot authorize Direct because Firefox may use a different
address for the connection. When that lookup fails or the configured proxy is
unavailable, a protected request fails instead of changing to Direct. See the
[proxy floor and ownership model](FIREFOX_ARCHITECTURE.md#proxy-floor-and-ownership)
and the [first-use guide](../user/GUIDE.md).

## Separate compact domain schema

The common verifier also understands envelope schema 2 for `antifilter` only:
`REVERSED_DOMAIN_BLOCKS_V1`, exact hosts, at most 3,000,000 rules and 30 MiB.
Its lookup feeds the existing dataset runtime and routing/request guard. Legacy
schema 1, the packaged Anticensority baseline and its trust/update channel remain
unchanged. Antifilter has a separate download step and requires permission
to use configured proxy connections. See [runtime integration](DOMAIN_SOURCE_PREFLIGHT.md#runtime-integration)
for source selection, routing and refresh behavior.

Apply the larger budget only when both the schema and provider match. Check it
before copying input bytes, during verification and on durable readback. Existing
V1 data keeps its format. A prior build cannot consume a new oversized artifact.

The runtime store can stage Antifilter's first HTTPS candidate without creating
a packaged baseline. It requires the complete fixed-source receipt (including
policy, exclusion counts and source hash), bound to the schema-2 envelope.
Anticensority still requires its verified packaged baseline. Provider/source
identities cannot be interchanged.

The optional Rulist backup uses the same provider key and exact-host schema.
Bind its own source ID, local commit-pinned URL and dated receipt to the
version and artifact. Keep the primary and backup distinct across staging,
promotion, restart and recovery. Recheck the grant on promotion. A pending
revocation defers a backup without invalidating the committed identity.
For an unchanged source, confirm the verified active identity before skipping
staging. A revalidated active copy must not install a different deferred stage.
See [conditional and backup checks](DOMAIN_SOURCE_PREFLIGHT.md#https-download-and-isolated-candidate-staging).

First exact promotion explicitly supplies `currentDatasetIdentity: null` and
is allowed only when Antifilter has no active, previous-good or packaged identity.
The exact staged hash, sequence and HTTPS receipt must match. Later promotions
require the proven current identity and retain its bytes for recovery. This
updates dataset pointers only, never browser proxy settings or Saved/Effective
configuration. Source switching uses revision-bound Save and explicit Apply.
Setup can also replace a previously prepared backup with a verified primary
when the user withdraws draft consent before Save. The control queue proves
that neither Saved nor Effective selects this source, then the store requires
the previous exact identity and retains it for recovery. For a selected
source, use the recovery journal, full source receipt and ownership checks.
Per-source check history is separate. A pending switch to another source defers
installation and cannot replace Effective settings or credentials.
