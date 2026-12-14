# RCB interface design and browser differences

Use the [published UI](../user/SCREENSHOTS.md) as the visual reference for
the [current release](../release/README.md). Check the candidate separately.
The [browser matrix](#popup-and-controls) describes implementation differences.
A shared workflow does not imply identical browser APIs, storage or recovery.

## Identity and layout

- Show **RCB** first, with *Revived* in a secondary position on the same line.
  Use the localized expansion below. Store titles keep the full localized name.
  Reuse the [shield artwork](DEVELOPMENT.md#icons). The red cross and green
  check identify the two routes in the brand. Display live routing status
  separately in words.
- Start from the [shared palette](../../extension/src/shared/ui-theme.css).
  Use the canvas, surface, text, accent, success, warning and error variables.
  In the light theme, canvas, text and accent are `#f4f6fa`, `#142035` and
  `#1e54b7`. In dark mode they are `#10141d`, `#f0f4fc` and `#99bfff`.
  Preserve the system theme and use a label or shape in addition to color.
- Use the existing [Chromium](../../extension/src/chromium/pages/shared/ui-tokens.css)
  and [Firefox](../../extension/src/firefox/pages/shared/ui-tokens.css) tokens.
  Both use Segoe UI Variable Text with system fallbacks, 12 px captions,
  14 px body and controls, 17 px headings and 20 px titles. The spacing
  scale is 4, 8, 12, 16, 24 and 32 px. Default controls are 40 px high.
- The [shared popup](../../extension/src/shared/popup-surface.css) is a single
  column. Wrap long hosts. Keep the active rule, pending edits and next action
  distinguishable at narrow widths. Use [shared setup styles](../../extension/src/shared/options-setup.css)
  for first run. Preserve focus when status changes and make errors actionable.

## Visual acceptance

Compare the same state, language, viewport and scale before and after a change.
Use the [visual runner](TESTING.md#visual-layout-matrix) first. Check light,
dark and system themes, keyboard focus, 200% zoom, long hostnames and the
loading, disabled, empty, pending and error states. Record clipping, horizontal
overflow and any inaccessible controls. Verify real toolbar behavior separately.
Never present fixture traffic or a status icon as proof of a real network route.

The tables distinguish shared behavior (`PARITY`), comparable outcomes
(`EQUIVALENT`), intentional differences and absent controls. See
[Firefox architecture](FIREFOX_ARCHITECTURE.md) for its source and recovery model.

## Popup and controls

| Feature | Firefox behavior | Status / limit |
| --- | --- | --- |
| Protection state | OFF, active after READY, recovered, initializing, blocked | PARITY; recovery is separately visible |
| Current site | Normalized HTTP(S) hostname, never full URL/path/query | PARITY |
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
| Site rules | Direct/Proxy/whitelist list, preserved order/overlaps, backend validation | PARITY |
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
