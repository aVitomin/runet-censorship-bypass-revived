# Current release and store materials

[Установка](../user/INSTALLATION.md) · [Руководство](../user/GUIDE.md) · [Помощь](../../SUPPORT.md) · [Снимки интерфейса](../user/SCREENSHOTS.md)

## Current channel status

- [GitHub release](https://github.com/aVitomin/runet-censorship-bypass-revived/releases/latest) provides the Chromium ZIP and signed Firefox XPI.
- [Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/runet-censorship-bypass-mv3/) offers 1.3.0, Mozilla file **5398144**.
- [Chrome Web Store](https://chromewebstore.google.com/detail/poohkdbmgajmcifcaijdjgiihghlgbph) and the update service still offered 1.2.1 at the [recorded check](../release-current.json). Version 1.3.0 was submitted for automatic publication after review.

## Build and verification

[RCB Revived 1.3.0](https://github.com/aVitomin/runet-censorship-bypass-revived/releases/tag/v1.3.0)
was published as a stable release on December 13, 2026 at 21:41 UTC.
The tag points to `8ec3b6508626557b0c8c5cee8b7288a61cea9981`.
Both public downloads matched the uploaded files byte for byte. The table
lists the exact filenames, byte counts and SHA-256 digests.

The [trusted-main build](https://github.com/aVitomin/runet-censorship-bypass-revived/actions/runs/49155460977)
produced the Chromium ZIP, the unsigned Firefox candidate and the Mozilla reviewer
source. All three matched the clean local builds byte for byte. The signed Firefox
package has the same manifest semantics and all 94 runtime files match the
candidate byte for byte.

| GitHub download | Bytes | SHA-256 |
| --- | ---: | --- |
| `runet-censorship-bypass-chromium-1.3.0-8ec3b65.zip` | 1285309 | `ab31733fd3b7fa74e4baf727b52c01e6fdcc464affadd352e692f3368e2f00f7` |
| `runet-censorship-bypass-firefox-1.3.0-signed.xpi` | 3944069 | `ae0da21aa02c1fc63c462144bdb9658f1c2853ef3777b53699ed26f255754ac6` |

## Browser checks

- **Chromium.** On Windows, Chrome 159.0.8154.59 and Brave 159.1.101.63 each passed 17 local routing checks on the release ZIP. Unpacked replacement in Chrome preserved routing off, active rules and pending changes after restart. A manual installation does not test Chrome Web Store delivery.
- **Firefox.** Firefox 159.0.1 on Windows passed four signature-enforced, permanent 1.2.1 to 1.3.0 updates with cold restarts. The tests covered routing off, active settings and pending changes for the same site and a different site. A separate local traffic check confirmed that requests kept using the active proxy until the pending Direct rule was applied.
- **Mozilla delivery.** A separate on-demand check in Firefox fetched the signed file from Mozilla over an installed 1.2.1. The original install time, add-on identity, extension origin and settings survived restart. The installed bytes matched the released XPI. This test did not cover unattended update scheduling.
- **Scope.** Mozilla validation reported zero errors and one Android compatibility warning. This release targets desktop browsers. See [compatibility and limits](../development/BROWSER_COMPATIBILITY.md).

## Maintainer links

- [Release process](../development/RELEASE_PROCESS.md) · [Submission checklist](STORE_PUBLICATION_CHECKLIST.md) · [Channel metadata](../release-current.json)
- [Chrome Web Store copy](CHROME_WEB_STORE_LISTING.md) · [Firefox Add-ons copy](FIREFOX_AMO_LISTING.md) · [Firefox reviewer instructions](../development/FIREFOX_AMO_REVIEW.md)
- [Permissions and data](PERMISSIONS_AND_PRIVACY.md) · [Privacy notice](PRIVACY.md) · [Interface screenshots](../user/SCREENSHOTS.md#english)
