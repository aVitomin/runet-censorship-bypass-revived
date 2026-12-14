# Browser compatibility

## Expected minimums

The current manifests target desktop **Chromium 108+** and **Firefox 140+**,
including ESR on a compatible base, provided the required extension APIs exist.
These are source/API-based minimums, not tests of every version, OS or fork.

| Family | Manifest minimum | Limiting requirement |
| --- | --- | --- |
| Chromium | `minimum_chrome_version: "108"` | MV3 proxy authentication with `webRequestAuthProvider` |
| Firefox | `strict_min_version: "140.0"` | Built-in `data_collection_permissions` consent |

Brave, Edge, Opera and other derivatives must meet the **Chromium engine version**,
not their own product number, and provide MV3, proxy/auth APIs, `storage.session`
and other required capabilities. Firefox derivatives also need compatible
WebExtensions APIs and built-in data consent. Forks can disable APIs or extension
installation; do not claim unconditional support for every browser on an engine.
Mobile browsers, WebView and wrappers without full extension APIs are outside
this assessment. Prefer a maintained current browser.

## Basis of the recorded minimums

The reviewed manifests, API calls, JavaScript, CSS and shared helpers did not
require Firefox 154 or Chromium 156 specifically:

- Chromium async `onAuthRequired` with `webRequestAuthProvider` starts at 108
  ([Chrome API](https://developer.chrome.com/docs/extensions/mv2/reference/webRequest)).
  The runtime uses `chrome.*`; newer `browser.*` support does not raise its minimum.
- `storage.session` starts at 102 ([storage](https://developer.chrome.com/docs/extensions/reference/api/storage));
  CSS `:has()` starts at 105 ([Chrome 105](https://developer.chrome.com/blog/new-in-chrome-105)).
- The code does not await an `alarms.create` Promise (added in 111) or require exact
  30-second firing. Older browsers may delay a diagnostic check; it does not switch
  routes ([alarms](https://developer.chrome.com/docs/extensions/reference/api/alarms)).
  Later worker lifecycle improvements are useful but do not alone establish an API
  requirement or prove old-browser behavior.
- Firefox enables MV3 by default from 109 ([release notes](https://www.firefox.com/en-US/firefox/109.0/releasenotes/)).
  The separate signed channel's Web Crypto Ed25519 starts at 129
  ([Firefox 129](https://developer.mozilla.org/en-US/docs/Mozilla/Firefox/Releases/129)).
  That channel is unconfigured; the working HTTPS channel is not signed.
- The Firefox manifest declares `authenticationInfo` and `browsingActivity`.
  Built-in desktop consent starts at 140; no older-browser consent UI is provided.
  Lowering the minimum to 109/129 requires additional implementation
  ([Mozilla consent documentation](https://extensionworkshop.com/documentation/develop/firefox-builtin-data-consent/)).

## Recorded browser QA

See the [current release checks](../release/README.md#browser-checks) for
specific browser versions, signed upgrades and restart evidence. These checks
do not establish support for all versions at or above the declared minimum.
The minimum versions were not individually tested. The [optional ESR procedure](TESTING.md#optional-firefox-esr-check-on-linux)
describes how to collect Linux evidence.

## Published packages

Use [Installation](../user/INSTALLATION.md) for downloads and
[channel status](../release/README.md#current-channel-status) for availability.
A store listing alone does not demonstrate automatic update delivery.
