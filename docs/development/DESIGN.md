# RCB interface design and browser differences

Use the [published UI](../user/SCREENSHOTS.md) as the visual reference for
the [current release](../release/README.md). Check the candidate separately.
The [browser matrix](#popup-and-controls) describes implementation differences.
A shared workflow does not imply identical browser APIs, storage or recovery.

## User tasks

Start at the screen a person actually opens. Identify what they want to
change, what is in effect now and how they will recognize the result. If
the current path already makes those clear, keep it.

| Situation | What the person needs at the decision point |
| --- | --- |
| First setup | Show the next available action beside the choice. Ask for a proxy, file, consent or permission only when that path needs it. Say what is missing and how to continue. |
| Returning to a site | Show the hostname, current mode and scope before secondary detail. Explain an overriding rule or pending change when it affects the outcome. Keep turning routing off easy to find. |
| Editing settings | Distinguish saving from applying. Say what stays active. If applying one change would also activate other pending edits, show that consequence and require confirmation. |
| Failure or interruption | Name the operation that failed, what still works when known, and one reachable recovery action. Preserve edits and context. Distinguish a source check, a data update and applying settings. |
| Support | Explain the visible symptom first. Keep diagnostic codes and optional details available on demand. A resource error alone cannot identify a block or a route. |

Give the likely next step the most emphasis. Keep real alternatives, scope,
consent, and consequences visible before the choice. Move repeated explanations
and advanced details out of the way. Remove a step only if it adds no decision,
safety, feedback or recovery. Never shorten a path by silently applying settings.

Use actual control names. Write Russian first and check English independently.
For example, after Save, direct the reader to the next available control. If
Apply is disabled, show the prerequisite there instead of asking the reader
to click it. After success, show the resulting state rather than a generic
success message.

## Identity and layout

The current panel leads with **RCB**, with *Revived* beside it and the
localized name below. Keep full browser and store names. The current
[shield](DEVELOPMENT.md#icons) identifies the product. A live routing
state needs its own text. A brand mark cannot confirm a connection.

Reuse the [palette](../../extension/src/shared/ui-theme.css) and existing
[Chromium](../../extension/src/chromium/pages/shared/ui-tokens.css) and
[Firefox](../../extension/src/firefox/pages/shared/ui-tokens.css) tokens
for consistent contrast, spacing and type. Support the system theme.
The [popup](../../extension/src/shared/popup-surface.css) wraps long hosts
in a single column. Use [shared setup styles](../../extension/src/shared/options-setup.css)
for first run. Keep the primary action and its reason together at narrow widths.

## Artwork by destination

Choose the image for the question it answers at its actual display size.
A real screenshot can teach a step. An illustration can explain a concept.
A text change may need no new image. The shield is optional in promotional
art and instructions. Do not add a logo to a screenshot or force the same
composition into every slot.

The table describes current assets. Preserve approved placements until a
replacement is agreed. The current illustration uses a stopped path and a
path reaching a globe. If used, keep them distinct without color. Neither
Direct nor Proxy implies failure or success.

| Destination | Current use | Check before replacing |
| --- | --- | --- |
| [README header](../assets/rcb-header.png) | Russian wordmark on the left, routing illustration on the right, 1600 × 402 | Keep the stable file path and meaningful alt text. Check the rendered README at phone width. |
| [GitHub social preview](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/customizing-your-repositorys-social-media-preview) | Independent 1280 × 640 composition under 1 MB. Russian first, English name below, both desktop browser families. | Check a 320 px preview. Update the repository setting separately and verify the image returned to link readers. |
| [Chrome artwork](../release/CHROME_WEB_STORE_LISTING.md#images-and-submission) | Localized UI examples plus two shared promotions | Confirm each destination in the saved draft and in the store preview. |
| [Firefox gallery](../release/FIREFOX_AMO_LISTING.md#gallery-captions) | One shared sequence, real Firefox controls and localized captions | Check both language pages and their links to the [UI examples](../user/SCREENSHOTS.md#english). |
| Support and social posts | Choose the browser, language and example that answer the reader's question | Open the linked step. Distinguish an illustration, a controlled example and a verified live result. |

Keep only referenced documentation images in `docs/assets`. The store uploads,
working files, analytics and social exports stay outside Git. Updating a store
image does not require changing the toolbar icons, a package or a version.

## Visual acceptance

Walk the affected task without coaching. Can a reader identify what is
active, what changes on the next action and how to recover? Check the first
point of confusion and a relevant alternative, such as a denied permission.
A walkthrough supports a design judgment. A claim that users found the
task easier needs observations under comparable conditions.

Check changed controls with the keyboard, including visible focus, useful
names, status announcements and recovery after refresh. Test the affected
languages, text enlargement and narrow layouts where text or geometry
changed. Check contrast and non-color cues in affected themes, including
forced colors. Do not infer spoken output from the DOM or contrast from a
screenshot. Use a matching capture for unchanged views. Reserve the
[full matrix](TESTING.md#visual-layout-matrix) for wider layout changes or
an explicit review. Check native toolbar behavior when it is at issue.

The tables distinguish shared behavior (`PARITY`), comparable outcomes
(`EQUIVALENT`), intentional differences and absent controls. See
[Firefox architecture](FIREFOX_ARCHITECTURE.md) for its source and recovery model.

## Popup and controls

| Feature | Firefox behavior | Status / limit |
| --- | --- | --- |
| Protection state | OFF, active after READY, recovered, initializing, blocked | PARITY; recovery is separately visible |
| Current site | Normalized HTTP(S) hostname, never full URL/path/query | PARITY |
| Rule explanation | Show the Effective match, profile and scope separately from pending settings | PARITY. Never infer a live path from a rule. |
| Reload after Apply | Only the original tab with its unchanged address and confirmed revision | PARITY. A user action is required. |
| Auto / Proxy / Direct | Auto removes applicable overrides; source/shared rules determine the result | PARITY |
| Exact/domain scope | Exact plain host or `*.example.com`; bundled `tldts` includes private suffixes | PARITY |
| Pending settings | Separate Draft/Saved/Effective and explicit confirmation for unrelated pending Saved | PARITY; Save is not Apply |
| Apply | Acquire floor initially; active replacement preserves it without OFF | EQUIVALENT |
| Turn off | Release only the exact owned proxy layer | EQUIVALENT |
| Settings navigation | Extension-local Options/Proxy connections links | PARITY |
| Uncontrollable page | No route controls for non-HTTP(S) pages | PARITY |
| No usable Proxy candidate | Block Apply and link to connections; background validates too | PARITY |
| External control | Withdraw session, show control loss, preserve foreign settings | EQUIVALENT |
| Data freshness | Source date, check time, channel and staged status | EQUIVALENT; HTTPS validation is not author signature |
| Refresh data | Update button and distinct data/check dates | PARITY; preserve pending Saved and OFF, refresh from Effective |
| Proxy health | Manual explicit-Proxy-origin check, no automatic health or telemetry endpoint | EQUIVALENT |
| Toolbar | Derived A/P/D/OFF/EXT, busy/loading/warning/title, recomputed after recreation | PARITY |

## Options

| Feature | Firefox behavior | Status / limit |
| --- | --- | --- |
| Overview | Protection/source/private-access state shown separately | PARITY |
| Sources | Anticensority, Antifilter, Antizapret or manual rules/connections | EQUIVALENT; Antifilter needs own connections and consent; manual needs no provider data |
| Antizapret | Download rules or import the supported PAC file, configure an own proxy, save and apply | Chromium can also use provider proxies. Firefox uses declarative rules and browser DNS for unresolved matches. |
| Extra/custom PAC sources | Not exposed by this declarative-data runtime | MISSING; a product boundary, not inability of Firefox's native PAC API |
| Site rules | Direct/Proxy/whitelist list, partial review, TXT and compact backup | PARITY |
| Batch edits | Explicit replacement or visible selection, undo in the same Options document | PARITY. Retain one change for at most 30 minutes. |
| Profiles and lists | Unique enabled target, manual assignment, ordered enabled lists | PARITY. No automatic alternate endpoint. |
| Own proxies/order | HTTP/HTTPS/SOCKS4/SOCKS5, shared candidate order | EQUIVALENT; Firefox DNS/timeout options cause transfer warnings |
| Proxy credentials | KEEP/SET/NONE; passwords never returned to page state | PARITY; request auth stays bound to Effective |
| Tor/WARP | Three independent Tor scopes, two WARP scopes | EQUIVALENT; Chromium retains master enabled; WARP scope is list-wide, so mixed per-entry scopes cannot transfer |
| Safe defaults | Provider and own-sites-only enabled; Direct replacement/noDirect disabled | PARITY; new Tor config is onion-only, localhost:9050 then :9150; existing Saved values preserved |
| Import/export | Portable Saved plus separate support export | EQUIVALENT; Anticensority, Antifilter, manual and own-proxy Antizapret source identities transfer. Prepare Antizapret data on the receiving device. Firefox reports Chromium provider-proxy Antizapret and custom sources as unsupported; import never auto-applies |
| Site resources | Bounded manual domain capture while one tool page is open | PARITY; selected exact Proxy rules are browser-wide Saved; Apply separate |
| Maintenance/update | Data date, HTTPS refresh and deferred install | EQUIVALENT; permitted OFF/READY install keeps Effective user settings and pending Saved separate |
| Periodic source refresh | Serialized no-input check/promotion, 12-hour alarm | EQUIVALENT; OFF stays OFF, blocked/manual keeps staged candidate; checks continue in manual mode |
| Diagnostics | Redacted report/export | EQUIVALENT; no private URLs, endpoints, authRef, hashes, floor or credentials |
| Direct policy | Shared `replaceDirectWithProxy` / `noDirect`, also in manual mode | PARITY |
| Notifications | Fixed localized control-loss/recovery/health alerts, cooldown and Maintenance link | EQUIVALENT; routine events silent |
| About/version | Package version, local executable assets only | PARITY |
| UI language | Firefox follows the browser locale | Both targets support English and Russian. Chromium also offers Auto, English and Russian in Settings. |

## Routing and implementation limits

- Candidate order is own proxies → local Tor → Tor Browser → WARP. Tor Proxy,
  onion and Direct-replacement scopes are independent; WARP has Proxy/Direct scopes.
  Chromium quick Proxy switches preserve other scopes and do not enable hidden presets.
- Firefox deliberately strips terminal `PROXY + DIRECT`. Exhausted provider proxies
  fail closed. This `INTENTIONAL_ROUTING_DIFFERENCE` does not mean native Firefox PAC
  cannot return Direct.
- Exhausted Firefox proxy-auth retries cancel instead of trying the next proxy.
  Ordinary failover does not prove auth/fallback parity. Website 401 remains
  browser-owned in both targets and never receives stored proxy credentials.
- Apply needs no protection-off interval. Firefox requires private access and
  preserves its exact floor during replacement; Chromium uses PAC/ownership APIs.
- Firefox's floor can collide with local services and does not defend against
  hostile local software. Chromium `mandatory: false` also gives no browser-level
  fail-closed guarantee.
- Fixed HTTPS checks establish provenance/format, not author signature. A separate
  unconfigured signed-manifest endpoint/key does not disable the HTTPS channel.
