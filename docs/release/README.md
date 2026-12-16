# Current release and store materials

[Установка](../user/INSTALLATION.md) · [Руководство](../user/GUIDE.md) · [Помощь](../../SUPPORT.md) · [Снимки интерфейса](../user/SCREENSHOTS.md)

## Current channel status

- [GitHub release](https://github.com/aVitomin/runet-censorship-bypass-revived/releases/tag/v1.3.1) provides the Chromium ZIP and Mozilla-signed Firefox XPI for 1.3.1.
- [Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/runet-censorship-bypass-mv3/) offers 1.3.1, Mozilla file **5411673**.
- [Chrome Web Store](https://chromewebstore.google.com/detail/poohkdbmgajmcifcaijdjgiihghlgbph) lists 1.3.1 in Russian and English. Google’s update service delivered the signed 1.3.1 package. See [channel metadata](../release-current.json) for the last check.

## Build and verification

[RCB Revived 1.3.1](https://github.com/aVitomin/runet-censorship-bypass-revived/releases/tag/v1.3.1)
was published as a stable release on December 16, 2026 at 00:48 UTC.
The tag points to `35be4107baa3a5496abe34bea39b9793ef073f51`.
Both public downloads matched the uploaded files byte for byte.

[GitHub Actions #164](https://github.com/aVitomin/runet-censorship-bypass-revived/actions/runs/49681177027)
produced the Chromium ZIP, the unsigned Firefox candidate and the Mozilla reviewer
source archive. All three matched the clean local builds. Mozilla's signed XPI
has the same manifest semantics and all 94 other runtime files match the unsigned
candidate byte for byte. Mozilla added five signing files.

| GitHub download | Bytes | SHA-256 |
| --- | ---: | --- |
| `runet-censorship-bypass-chromium-1.3.1-35be410.zip` | 1360308 | `3f723586189be43943b9690890aa85f430ebdf07ffb31d5f2a9b5524e63969a6` |
| `runet-censorship-bypass-firefox-1.3.1-signed.xpi` | 3959324 | `d3f7adfe43ec7156100ea2cd31f4e56e7a62dfc769876b5f12d3a64c7e0186f3` |

## Browser checks

- **Chromium.** On Windows, Chrome 159.0.8154.59 reused a checked Antizapret file on Apply. Manual and scheduled retries respected the shared one-minute interval, including after a background restart. These checks used simulated source responses.
- **Chrome Web Store delivery.** The CRX3 signatures verified the production store key and extension ID. All 90 files outside the manifest matched the release ZIP byte for byte. Google added `update_url` to the manifest and `_metadata/verified_contents.json` to the archive. The unpacked store package passed 17 routing checks against local servers in a separate Chrome 159.0.8154.59 profile. This check did not measure automatic update timing.
- **Firefox.** Firefox 159.0.1 kept local PAC import available during the one-minute wait. In a separate Windows profile with signature checks enabled, we installed the signed 1.3.1 XPI over 1.3.0. Six local requests confirmed that the active proxy and a pending Direct rule survived the update and restart. Requests went directly to the test server after Apply. This test did not measure automatic update timing.
- **Scope.** Mozilla validation reported zero errors and one Android compatibility warning. This release targets desktop browsers. See [compatibility and limits](../development/BROWSER_COMPATIBILITY.md).

## Maintainer links

- [Release process](../development/RELEASE_PROCESS.md) · [Submission checklist](STORE_PUBLICATION_CHECKLIST.md) · [Channel metadata](../release-current.json)
- [Chrome Web Store copy](CHROME_WEB_STORE_LISTING.md) · [Firefox Add-ons copy](FIREFOX_AMO_LISTING.md) · [Firefox reviewer instructions](../development/FIREFOX_AMO_REVIEW.md)
- [Permissions and data](PERMISSIONS_AND_PRIVACY.md) · [Privacy notice](PRIVACY.md) · [Interface screenshots](../user/SCREENSHOTS.md#english)
