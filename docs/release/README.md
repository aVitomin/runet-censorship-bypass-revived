# Current release and store materials

[Установка](../user/INSTALLATION.md) · [Руководство](../user/GUIDE.md) · [Помощь](../../SUPPORT.md) · [Снимки интерфейса](../user/SCREENSHOTS.md)

## Current channel status

- [GitHub release](https://github.com/aVitomin/runet-censorship-bypass-revived/releases/tag/v1.4.0) provides both installable files for 1.4.0. The Chromium ZIP requires manual updates. [Release announcement](https://github.com/aVitomin/runet-censorship-bypass-revived/issues/105#issuecomment-7890896179).
- [Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/runet-censorship-bypass-mv3/) offers 1.4.0 for desktop Firefox, Mozilla file **5438479**.
- [Chrome Web Store](https://chromewebstore.google.com/detail/poohkdbmgajmcifcaijdjgiihghlgbph) offers 1.4.0. See [channel metadata](../release-current.json) for the observation date.

## Build and verification

[RCB Revived 1.4.0](https://github.com/aVitomin/runet-censorship-bypass-revived/releases/tag/v1.4.0) was published as a stable release on December 20, 2026 at 17:05 UTC.
The tag points to `58742adacca32a3f4ce0a90ef67d5ddc985a80fd`. Both public downloads matched the uploaded files byte for byte.

[GitHub Actions #170](https://github.com/aVitomin/runet-censorship-bypass-revived/actions/runs/50645594661) built the Chromium ZIP, unsigned Firefox XPI and matching reviewer sources twice. The clean local builds matched all three archives. Rebuilding the reviewer sources reproduced all 98 Chromium and 102 Firefox files. Mozilla added five signing entries. The signed manifest has the same content and all 101 other files are byte-identical to the unsigned XPI. The permission sets and extension IDs are unchanged from 1.3.1.

| GitHub download | Bytes | SHA-256 |
| --- | ---: | --- |
| [`runet-censorship-bypass-chromium-1.4.0-58742ad.zip`](https://github.com/aVitomin/runet-censorship-bypass-revived/releases/download/v1.4.0/runet-censorship-bypass-chromium-1.4.0-58742ad.zip) | 1624545 | `0b7faf79e2c2c1f433dc30258053f1035d399c977308abe4b4d24e36ced4df41` |
| [`runet-censorship-bypass-firefox-1.4.0-signed.xpi`](https://github.com/aVitomin/runet-censorship-bypass-revived/releases/download/v1.4.0/runet-censorship-bypass-firefox-1.4.0-signed.xpi) | 4032860 | `b1752c4bb6ddb1505776cf88228f65d2c9fe830b39bb9b8df2cfbd4347646431` |

## Browser checks

- **Chromium.** The Chrome Stable smoke test passed on 158.0.8127.88 in CI. In a separate Windows profile, Chrome 159.0.8154.110 loaded the unpacked 1.4.0 package with routing off. The panel and setup were usable without applying a source.
- **Firefox.** With signature checks enabled, Firefox 159.0.1 installed the signed 1.4.0 update over 1.3.1 in the same Windows profile. The active proxy and a pending Direct rule survived both the update and a restart without another install. Six local requests confirmed that Direct took effect only after Apply. This test did not measure automatic delivery time.
- **Google delivery.** We verified the Chrome Web Store signature and extension ID on the 1.4.0 CRX. All 97 files outside the manifest matched the submitted ZIP byte for byte. Google added its update URL to the manifest and included store verification metadata. The unpacked store files passed 17 local routing checks in an isolated Chrome profile. We did not measure automatic update timing.
- **Desktop scope.** Both browsers passed list editing, conflict navigation, removal confirmation and undo checks in isolated profiles. The tests used synthetic domains and local endpoints. Mozilla validation reported no errors and one Android compatibility warning. See [compatibility and limits](../development/BROWSER_COMPATIBILITY.md).

## Maintainer links

- [Release process](../development/RELEASE_PROCESS.md) · [Submission checklist](STORE_PUBLICATION_CHECKLIST.md) · [Channel metadata](../release-current.json)
- [Chrome Web Store copy](CHROME_WEB_STORE_LISTING.md) · [Firefox Add-ons copy](FIREFOX_AMO_LISTING.md) · [Firefox reviewer instructions](../development/FIREFOX_AMO_REVIEW.md)
- [Permissions and data](PERMISSIONS_AND_PRIVACY.md) · [Privacy notice](PRIVACY.md) · [Interface screenshots](../user/SCREENSHOTS.md#english)
