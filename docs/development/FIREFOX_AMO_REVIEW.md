# Firefox AMO reviewer notes

## Scope and purpose

Review the submitted desktop package using the exact XPI, matching source archive,
version and checksums supplied with the submission. See the [current published release](../release/README.md) for separate distribution evidence.

The manifest minimum is Firefox `140.0`, calculated from required
APIs; see [compatibility and actual QA](BROWSER_COMPATIBILITY.md).

Runet Censorship Bypass — Revived controls Firefox routing with Auto, Proxy and Direct
site rules. It is not a VPN or a proxy service. A clean installation starts off.
**Save settings** records your choices. **Apply** activates them. **Turn off routing** releases the
extension-owned proxy setting without discarding saved settings.

## Permissions and data handling

The complete manifest inventory and per-permission data explanations are in
the [permission audit](../release/PERMISSIONS_AND_PRIVACY.md).

- `proxy`: apply/release browser proxy control and choose request routes.
- `webRequest` and `webRequestBlocking`: authorize requests, answer matching
  proxy-authentication challenges and clear request-bound retry state.
  The website-auth retry guard requests response headers but checks only
  status 401 and the presence of the WWW-Authenticate header name; it does not
  read or retain header values. A separate **Website resources** listener runs
  only on request for the selected non-private tab. It keeps temporary host,
  request type and count data in the extension page.
- `<all_urls>`: cover eligible web destinations for routing/authentication,
  including private windows once access is granted; not page-content scraping.
- `storage`: local settings, credentials, routing data/references, recovery and
  operational state.
- `alarms` schedules routing-data checks every 12 hours. Installing a verified
  candidate depends on the selected source and routing state. Refresh keeps
  OFF off and does not apply pending user settings.
- `dns`: resolve hostnames when Antizapret routing needs an IP address.
- `notifications`: localized attention notices, without credentials or
  private destination/proxy details.

There are no content scripts, developer telemetry or analytics uploads.
The required Mozilla data types are `authenticationInfo` and
`browsingActivity`: proxy authentication and destination information can be
transmitted as part of the routing function. They are not `none`.
See the [current privacy notice](../release/PRIVACY.md).

Stored passwords are not returned in UI reads, diagnostics or exports.
Authentication is restricted to the matching request-authorized proxy and its
applied configuration; Save alone cannot replace active credentials.
HTTP/HTTPS proxy authentication is supported; universal SOCKS authentication
is not claimed. Existing connections and browser authentication caches may
outlive Apply. Website authentication remains handled by Firefox; the extension
does not answer website challenges with stored proxy credentials.

## Private windows and browser boundaries

Firefox's proxy setting affects private windows too, so the extension requires
explicit private-window access before activation, even from a regular window.
Use Firefox's add-on settings to allow access, return to Options, choose
**Check again**, then **Apply**. The extension cannot grant this permission.
Checking permission does not activate routing.

Restricted-site access is a different browser permission and is not an Apply
prerequisite. The extension does not claim to detect that permission.
Privileged `about:` pages are not ordinary routable sites.

Revoking private access while active can leave requests blocked until the user
turns routing off or restores permission. Loss of proxy ownership withdraws the
active session without overwriting another owner's setting. Do not test in a
personal profile. Firefox's blocking fallback has a possible local-service
collision; there is no universal fail-closed or security-protection guarantee.

## Routing data and connection checks

The packaged Anticensority dataset can refresh from two fixed HTTPS addresses.
Firefox extracts bounded static data without executing downloaded PAC JavaScript.
The extension checks source, date, format and hashes. The separate signature
channel is unconfigured. An HTTPS response does not authenticate an author signature.

Scheduled checks use the applied source while routing is on and the saved
selection while off. For Antifilter, Firefox checks the fixed domain-list URL.
A 304 reuses a reverified local copy. The separate Rulist checkbox is off
by default. With consent, a failed or stale primary permits a request to
`api.github.com` for the latest commit touching `bol-van/rulist/reestr_hostname.txt`
and a download pinned to that revision from `raw.githubusercontent.com`.
The extension parses only list data. The source name and data date are
visible in the popup. Checking or downloading from the form uses its current
choice. Enabling the backup does not authorize proxy use.
Otherwise it can check Anticensority, including when users choose local
Antizapret or **Choose sites yourself**. Downloading Antizapret
rules requires a user action.

In manual mode, Apply and recovery need no provider dataset. User rules, onion
routes and routing flags still apply. The default route for unmatched hosts
is Direct. Anticensority candidates remain staged while the saved or applied
selection is manual. A source change requires Save and Apply.

Source attribution and the pinned dataset provenance are available in
[Data sources and attribution](../legal/DATA_SOURCES.md) and the packaged
`THIRD_PARTY_NOTICES/NOTICE.txt`. These are attribution statements, not a claim
that the generator's license covers the dataset or grants redistribution rights.

The bundled Anticensority proxy routes require compatible local services.
Antifilter and Antizapret can use the user's configured proxies. The presence
of the data does not establish that a proxy is reachable.
A user-requested connection check uses an eligible explicit-Proxy origin,
omits website credentials/referrer, does not follow redirects and discards the
body. A matching proxy can still request configured proxy credentials. Limited
health status is not proof of all traffic routes.

Chromium evaluates built-in and custom PAC scripts in its browser proxy engine
and can check a relevant proxy connection automatically. Firefox treats supported
routing formats as data. Firefox can refresh sources automatically and checks
proxy connections only on request. Terminal Direct fallback and exhausted
proxy-auth retry behavior remain documented routing differences.

## Reproduce and test

For Antizapret, download the source or import a compatible saved PAC file. Use
**Check source** to verify the locally stored rules. Configure a reviewer-controlled
proxy and test hostname, enable source routing, then save and apply. Check that
an invalid import or failed source download leaves existing rules active.
Antizapret downloads are limited to once a minute. An early retry displays
the next eligible time. The limit does not apply to a local import.


Use a fresh disposable desktop profile, the exact candidate XPI, and only
reviewer-controlled test origins/proxies and synthetic credentials. No personal
account or paid service is required. `news.example` below is a rule identifier,
not a public connectivity-test service. Source reproduction and package layout:
[Firefox build instructions](FIREFOX_RELEASE_BUILD.md).

1. Install the candidate. For unsigned pre-submission functional review, use
   temporary installation; ordinary user installation requires Mozilla signing.
   Confirm routing starts off and existing proxy settings are not activated
   by merely opening Options.
2. With private access denied, confirm Apply is unavailable with an explanation.
   Grant access through Firefox's add-on settings, return, choose Check again.
   Confirm this alone has not activated routing; explicitly Apply initial settings.
3. Add `news.example` → Direct → This exact host. Save without Apply.
   Confirm active settings remain unchanged and the pending summary contains
   **Site rules changed**, not **Proxy connections changed**. Then Apply.
4. Change a controlled proxy endpoint or synthetic credential and Save.
   Confirm **Proxy connections changed** appears and the previous applied
   connection remains in use until Apply. Exercise supported HTTP/HTTPS proxy
   authentication without recording the synthetic password in review logs.
5. Test Direct and Proxy with a reviewer-controlled web origin and enabled
   test proxy. Exercise Auto with the bundled rules and an appropriate local
   service, or record the missing service as an environmental prerequisite.
   A provider match alone does not establish connectivity. Select **Choose
   sites yourself**, save and apply. Verify explicit Proxy and Direct routes
   independently of an Anticensority match.
6. With Options already open, Apply from the popup/another extension surface.
   Confirm status updates without reload. Repeat with an unsaved Options draft:
   preserve its values, keep Save available and Apply disabled until resolved.
   When changes are pending, **Review in Settings** opens settings without
   applying them. **Apply all saved changes** includes the other saved changes.
   Closing a popup before applying discards its local choice.
7. Export settings and preview reimport. Confirm rules/proxy endpoints are
   present but usernames/passwords/custom-source URLs are absent. Confirm import
   replaces Saved only, makes no provider request and leaves active routing alone.
   Re-enter missing credentials (or explicitly mark unnecessary), Save, then Apply.
   A support export contains environment, local source status and limited
   saved/applied routing summaries. Export does not check connectivity. It
   excludes site rules, endpoints and credentials and cannot be imported.
8. Confirm Maintenance distinguishes source-data time, check time and HTTPS
   validation without an author signature. Refresh may return unchanged older
   data. Verify OFF stays off and an active refresh leaves pending Saved
   settings pending. In manual mode, a candidate remains prepared without
   switching sources. Review EN/RU labels and local connection-check results.
9. Recreate the background context or restart Firefox and confirm recovery uses
   previously applied settings, not pending Saved settings. Test private-access
   revocation and external proxy-control loss in the disposable profile.
10. Turn off the extension's proxy control. Confirm the underlying browser proxy
    configuration is restored when the extension still owns the setting.
    Turning off does not erase saved settings.
11. In a regular test tab, open **Website resources**. Verify that opening the
    page leaves capture off. Choose **Start capture**, **Reload source tab**
    and **Stop and review** on a test page with a known failing subresource.
    Check the host and failure count. A failed request alone cannot establish
    the route or cause. Confirm that no rule was added automatically.
    **Clear results** should discard the capture. Repeat with a private tab
    and confirm capture is unavailable.

12. Test an optional named profile with two distinct local connections.
    Assign a site to the second connection. Save, check the old route and
    explicitly Apply. Stop that proxy and confirm neither a direct connection
    nor the first proxy receives the request. Reassign sites before removing
    a used profile.
13. Paste a synthetic list with repeated hosts and one conflict. Verify the
    counts, edit one section and undo the batch. Reorder two overlapping
    named lists, pause one and confirm an explicit Direct rule still wins.
    Reload the background page with a pending edit. Large rule arrays can be
    stored as verified IndexedDB blocks. A settings export carries assignments
    and order but omits labels, notes, credentials and PAC contents.
    Check an explicit Direct exception under a broader Proxy rule before
    and after an undo. Importing settings in a second tab must prevent
    the old undo action from deleting a newly imported rule.

Record results for the exact XPI submitted for review. The [screenshot guide](../user/SCREENSHOTS.md#english)
uses synthetic sites and distinguishes build versions. Confirm each result
using the package under review.

## Maintainer submission attachments

Provide the exact unsigned candidate XPI, reviewer source archive, checksums,
source commit and reproducible build instructions through AMO's appropriate
fields. Do not include profiles, raw logs, secrets or personal test accounts.
Use the [listing draft](../release/FIREFOX_AMO_LISTING.md) and
[publication checklist](../release/STORE_PUBLICATION_CHECKLIST.md) only after
their final package/privacy review. Update the existing fork listing, retaining
its Gecko ID and URL; do not reuse the upstream add-on identity or claim that
the prepared update has already been published.
