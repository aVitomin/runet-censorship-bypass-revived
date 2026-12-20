# Website resource discovery

[Руководство](../user/GUIDE.md#если-сайт-загружается-не-полностью) · [User guide](../user/GUIDE.md#when-a-page-loads-only-partially) · [Privacy](../release/PRIVACY.md#optional-website-resource-helper)

The popup opens a separate extension page for the current tab. Nothing is
observed until the user starts capture. The page uses non-blocking `webRequest`
listeners filtered to the selected tab, without additional permissions,
content scripts, external services or a background recorder.

## Capture boundary

- Normal HTTP/HTTPS tabs only; private and browser-internal targets are rejected.
- Capture lasts at most two minutes. It stops before accepting a request that
  would exceed 100 distinct additional hosts, 1,000 observed external requests
  or 256 pending request IDs. Redirects release the previous correlation before
  a new hop starts. A limit can leave the result incomplete.
- The report retains hostnames, coarse resource types, request/failure counts and
  whether the observed main-frame request completed successfully. A pending
  request at the end of capture cannot establish that the page failed to load.
  Full URLs, queries, credentials, request/response bodies, headers and raw errors
  are not retained or rendered. Bounded request IDs are transient correlations.
- Results live only in the open tool page's memory. Clear, page close, source-tab
  close, navigation to another host, or ten minutes from capture start erase them.
  They are excluded from settings exports and support reports.
- Failed requests are observations, not a censorship diagnosis. Cached requests,
  browser-protected requests and requests without the selected tab ID may be absent.

## Reviewed rules

For mixed results, **Errors only** filters the stopped snapshot by host failure
count. A type filter narrows failures to the observed resource categories.
A host can serve both successful media requests and failing data requests.
An HTTP error or a browser error does not establish a block.
Filtering neither restarts capture nor reads settings. Selections
survive toggling the filter. Only visible selected rows can be saved.

No row is selected automatically. The user selects observed hosts after capture
stops. Existing Direct rules, including matching domain wildcards, are preserved;
hosts already covered by a Proxy rule cannot be selected again. An eligible
named group also protects a matching host from an accidental global override.
The table reports the Saved pattern and scope, separately from any evidence
of connectivity. A configured
Proxy candidate is required. Configuration alone cannot establish reachability.
When no candidate is configured, open Settings and use Review again to recheck
Saved against the same table. This action does not start another capture.

Saving uses the existing revision-checked Saved APIs in each browser. It adds
exact-host Proxy rules only; credentials and unrelated settings are preserved.
A conflicting revision fails without an automatic merge or retry. The helper
never applies, enables, probes or clears proxy settings. The user reviews all
pending changes in Options before applying them.

The rules are **browser-wide**, equally in Chromium and Firefox. For example,
adding `cdn.example` for `a.example` also affects `b.example` if it uses that
host. This feature does not claim per-tab routing or identify which third-party
services a website actually needs. Advertising and analytics may appear too.

## Implementation and checks

The collector and Saved adapters are in
[`site-resources.js`](../../extension/src/shared/site-resources.js); the shared
page is in [`site-resources-ui.js`](../../extension/src/shared/site-resources-ui.js).
Each target has a local entrypoint and uses its existing RPC client.
Deterministic checks cover URL minimization, tab/time bounds, navigation,
correlation limits, rule scope, credential placeholders and revision failures in
[`site-resources.js` tests](../../extension/src/tooling/test/site-resources.js).
Real-browser QA must additionally exercise page-owned listeners, normal/private
tabs, Saved-only writes, cleanup, keyboard access and narrow layouts.

Official API references:
[Chrome webRequest](https://developer.chrome.com/docs/extensions/reference/api/webRequest)
and [Firefox RequestFilter](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/webRequest/RequestFilter).
