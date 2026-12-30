# Current release and store materials

[Установка](../user/INSTALLATION.md) · [Руководство](../user/GUIDE.md) · [Помощь](../../SUPPORT.md) · [Снимки интерфейса](../user/SCREENSHOTS.md)

## Current channel status

- [GitHub release](https://github.com/aVitomin/runet-censorship-bypass-revived/releases/tag/v1.4.1) provides both installable files for 1.4.1. The Chromium ZIP requires manual updates. [Release announcement](https://github.com/aVitomin/runet-censorship-bypass-revived/issues/105#issuecomment-8225021103).
- [Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/runet-censorship-bypass-mv3/) offers 1.4.1 for desktop Firefox, Mozilla file **5498649**.
- [Chrome Web Store](https://chromewebstore.google.com/detail/poohkdbmgajmcifcaijdjgiihghlgbph) offers Chromium 1.4.1. See [channel metadata](../release-current.json) for the observation date.

## Build and verification

[RCB Revived 1.4.1](https://github.com/aVitomin/runet-censorship-bypass-revived/releases/tag/v1.4.1) was published as a stable release on December 30, 2026 at 15:01 UTC.
The tag points to `091c3c6298fbef985969c5349ae3893ce0a40daf`. Both public downloads matched the uploaded files byte for byte.

[Trusted-main CI](https://github.com/aVitomin/runet-censorship-bypass-revived/actions/runs/52769053463) reproduced the Chromium ZIP, unsigned Firefox XPI and matching reviewer sources. All three archives matched the local builds byte for byte. The reviewer sources rebuild all 102 Firefox runtime files. Mozilla added five signing entries. The signed manifest has the same content and all 101 other files are byte-identical to the unsigned XPI. Permissions and extension IDs match 1.4.0.

| GitHub download | Bytes | SHA-256 |
| --- | ---: | --- |
| [`runet-censorship-bypass-chromium-1.4.1-091c3c6.zip`](https://github.com/aVitomin/runet-censorship-bypass-revived/releases/download/v1.4.1/runet-censorship-bypass-chromium-1.4.1-091c3c6.zip) | 1636143 | `65ec8ef23afaee6cd45367282132ddbf60e53deab17c7f9530578e3e8b8e286e` |
| [`runet-censorship-bypass-firefox-1.4.1-signed.xpi`](https://github.com/aVitomin/runet-censorship-bypass-revived/releases/download/v1.4.1/runet-censorship-bypass-firefox-1.4.1-signed.xpi) | 4034947 | `6c0b85256a51048f7e25889ae1702bc4dfe0303d62a3fd8fd700816f2d1048d9` |

## Browser checks

- **Chromium.** Chrome Stable smoke passed in CI. Chrome 159.0.8154.113 tested the exact ZIP payload in a temporary profile, including startup, routing, native proxy authentication and restart recovery.
- **Firefox.** Firefox 159.0.1 installed the signed 1.4.1 update over 1.4.0 with signature checks enabled. The active proxy and a pending Direct rule survived the update and restart. Six loopback checks confirmed that Direct took effect after Apply.
- **Google delivery.** The Chrome Web Store serves 1.4.1. The signed CRX matches the submitted ZIP except for the store metadata and the update URL added by Google.
- **Desktop scope.** The browser checks used local endpoints. Mozilla validation reported no errors and one Android compatibility warning. [Compatibility and limits](../development/BROWSER_COMPATIBILITY.md)

## Maintainer links

- [Release process](../development/RELEASE_PROCESS.md) · [Submission checklist](STORE_PUBLICATION_CHECKLIST.md) · [Channel metadata](../release-current.json)
- [Chrome Web Store copy](CHROME_WEB_STORE_LISTING.md) · [Firefox Add-ons copy](FIREFOX_AMO_LISTING.md) · [Firefox reviewer instructions](../development/FIREFOX_AMO_REVIEW.md)
- [Permissions and data](PERMISSIONS_AND_PRIVACY.md) · [Privacy notice](PRIVACY.md) · [Interface screenshots](../user/SCREENSHOTS.md#english)
