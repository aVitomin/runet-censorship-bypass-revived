# Public-link audit — 1.0.x

Checked 2026-09-26. Scope: the public project, documentation, support, privacy,
security and official store-guidance links used by this publication set.
This dated record does not establish current URL availability.
Historical/upstream attribution in `docs/legacy/` is not rewritten.

## Store check — 2026-12-13 UTC

- Both [public release files](https://github.com/aVitomin/runet-censorship-bypass-revived/releases/tag/v1.3.0)
  matched the [1.3.0 checksums](../development/releases/1.3.0.md).
- [Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/runet-censorship-bypass-mv3/)
  returned 1.3.0, file **5398144**. Both locales showed the expected summaries,
  descriptions, release notes, homepage and support links. The [Russian policy](https://addons.mozilla.org/ru/firefox/addon/runet-censorship-bypass-mv3/privacy/)
  and [English policy](https://addons.mozilla.org/en-US/firefox/addon/runet-censorship-bypass-mv3/privacy/)
  matched their submitted text. All 12 screenshots and 24 captions matched.
- [Chrome Web Store](https://chromewebstore.google.com/detail/poohkdbmgajmcifcaijdjgiihghlgbph)
  and its update service returned 1.2.1. The submitted 1.3.0 listing was under
  review. The [raw policy](https://raw.githubusercontent.com/aVitomin/runet-censorship-bypass-revived/main/docs/release/PRIVACY.md)
  matched the repository text.
- The [repository](https://github.com/aVitomin/runet-censorship-bypass-revived),
  [guide](../user/GUIDE.md), [support](../../SUPPORT.md), [privacy notice](PRIVACY.md),
  [installation instructions](../user/INSTALLATION.md) and [1.3.0 gallery](../assets/releases/1.3.0/README.md)
  returned HTTP 200 on the public main branch.

## Store check — 2026-11-21

[Chrome Web Store](https://chromewebstore.google.com/detail/poohkdbmgajmcifcaijdjgiihghlgbph) and [Firefox Add-ons](https://addons.mozilla.org/ru/firefox/addon/runet-censorship-bypass-mv3/) offer **1.1.0**. The public Chrome update service returned 1.1.0 for the existing extension ID, and the Mozilla API reported its 1.1.0 file as public.

## Store check — 2026-11-20

Firefox Add-ons publishes [1.1.0](https://addons.mozilla.org/ru/firefox/addon/runet-censorship-bypass-mv3/) with release notes in English and Russian. The signed XPI is mirrored in [GitHub Release v1.1.0](https://github.com/aVitomin/runet-censorship-bypass-revived/releases/tag/v1.1.0).
Chrome Web Store still serves 1.0.3 through its update service. The 1.1.0 submission uses the [direct privacy-policy URL](https://raw.githubusercontent.com/aVitomin/runet-censorship-bypass-revived/refs/heads/main/docs/release/PRIVACY_1_0.md) because the dashboard rejected the GitHub page URL.

## Previous store check — 2026-11-08, 12:30 UTC

Chrome Web Store and Firefox Add-ons both publicly offer **1.0.3**. Chrome
reports November 8, 2026 as its update date. Store IDs and install URLs are unchanged.

- Chrome homepage, support form, privacy and current guide links use the renamed repository.
- Firefox names and all five screenshot captions are present in English and Russian.
  Both descriptions link to the current guide, support documentation and privacy notice.
- Firefox support fields still point to the repository root; use the issue-form URL.
  Public version notes remain empty; add the concise [1.0.3 notes](../user/CHANGES_1_0_3.md).
- Mozilla file **5221829**, size and SHA-256 match the signed XPI already verified
  and mirrored on GitHub. Published packages were not replaced or renamed.
- This check establishes public availability and listing metadata. It reuses the
  November 7 signed-update evidence, without claiming a new runtime or automatic-delivery test.

## Earlier store check — 2026-11-07, 18:58 UTC

Firefox Add-ons now offers **1.0.3**, public file **5221829**. Its signed XPI
matches the canonical runtime and the verified GitHub mirror. Chrome Web Store
still offers **1.0.2**; the publisher reports submitting the update, but its
publication is not confirmed. Existing install URLs and extension IDs are unchanged.

- Chrome guide link is current. Firefox support still points to the repository root in both locales.
- Firefox has all five RU/EN screenshot captions; the new version has no release notes in the public API. Add the concise version notes in the dashboard when convenient.
- XPI/checksum public readback and permanent signed Firefox update/restart passed. This does not assert automatic store delivery.

## Earlier check — 2026-11-07, before Firefox publication

Both public stores still offer **1.0.2**. Chrome reports November 5, 2026 as its
update date. The existing application IDs and install URLs are unchanged.

- Chrome listing now links to `USER_GUIDE_1_0_2.md`; the previous guide correction is complete.
- Firefox public API exposes all five screenshot captions in both Russian and English.
- Firefox support links in both locales still point to the repository root; use the issue-form URL below when updating the listing.
- GitHub **1.0.3** Chromium ZIP and checksum were published and downloaded again; exact bytes, tag and source SHA were verified. Store submissions and signed Firefox 1.0.3 remain pending.
- This is public metadata/link verification, not proof of store auto-update or a new routing test.

## Previous store check — 2026-11-04

Chrome Web Store and Mozilla Add-ons both publicly offer **1.0.2** under the
Revived name. Chrome reports November 4, 2026 as its update date. The existing
installation URLs and extension identifiers are unchanged. This confirms public
availability, not automatic-update delivery or a new routing test.

- Chrome: homepage, support form and privacy links use the renamed repository.
  Both descriptions still link to `USER_GUIDE_1_0.md`; use the
  [1.0.2 guide](../user/USER_GUIDE_1_0_2.md). The previous guide has a current-edition link.
- Firefox: RU/EN descriptions already link to the 1.0.2 guide; both homepages are
  current. The support field points to the repository root instead of the issue
  form. Five screenshots have English captions; Russian translations remain to add.
- These are listing-copy corrections, not a need to rebuild the published package.

## Previous store check — 2026-10-30

The public Chrome Web Store listing and Mozilla Add-ons API both show **1.0.1**
with the **Revived** name. The existing store URLs below remain valid. Chrome
reports its update date as October 30, 2026. This confirms public availability,
not a new installation or routing test.

## Revived preparation — 2026-10-28

At this earlier check, public Chrome listing HTML and the Mozilla API still
showed the 1.0.0 names. Their homepage/support links pointed to this fork;
Chrome also linked the
1.0 privacy notice below. Renaming the product does not require moving these URLs.

| Field | URL to retain |
| --- | --- |
| Homepage / source | [repository](https://github.com/aVitomin/runet-censorship-bypass-revived) |
| Support | [issue forms](https://github.com/aVitomin/runet-censorship-bypass-revived/issues/new/choose) |
| Privacy for the current 1.0 behavior | [privacy notice](https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/docs/release/PRIVACY_1_0.md) |
| Downloads | [installation](https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/docs/user/INSTALLATION.md) |
| Chrome Web Store | [existing item](https://chromewebstore.google.com/detail/poohkdbmgajmcifcaijdjgiihghlgbph) |
| Firefox Add-ons | [existing item](https://addons.mozilla.org/ru/firefox/addon/runet-censorship-bypass-mv3/) |

The prepared manifests identify aVitomin as the fork maintainer and link the
same repository. Original authorship and license notices remain intact.
At release, recheck the live cards and the exact release's privacy notice;
change links only if their destinations actually change. Do not insert an
unpublished news-issue URL or alter the Chrome/Firefox installation identifiers.

The remaining sections are the original dated audit, not a current status report.

## Fork-owned public destinations

| Purpose | Canonical link | Observed result |
| --- | --- | --- |
| Repository / homepage | [aVitomin/runet-censorship-bypass-revived](https://github.com/aVitomin/runet-censorship-bypass-revived) | HTTP 200, correct repository. |
| Published documentation index | [docs on main](https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/docs/README.md) | HTTP 200, correct path. |
| Unreleased workflow guide | [1.0 preparation](https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/docs/development/UPCOMING_1_0_USER_GUIDE.md) | HTTP 200; explicitly not a published release. |
| Ordinary support | [issue forms](https://github.com/aVitomin/runet-censorship-bypass-revived/issues/new/choose) | HTTP 200 after expected GitHub sign-in redirect. |
| Contact-only fallback | [bug-report form](https://github.com/aVitomin/runet-censorship-bypass-revived/issues/new?template=bug_report.yml) | HTTP 200 after expected sign-in redirect; use SECURITY.md instructions, no secrets. |
| Published-release privacy | [privacy/security](https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/docs/user/PRIVACY_AND_SECURITY.md) | HTTP 200; describes published 0.0.4.0, not the complete unreleased transfer workflow. |
| Security policy | [SECURITY.md](https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/SECURITY.md) | HTTP 200. |
| Private vulnerability reports | [private report form](https://github.com/aVitomin/runet-censorship-bypass-revived/security/advisories/new) | HTTP 200 after expected sign-in redirect. GitHub's repository API separately reports private vulnerability reporting enabled. |

Reachability of a sign-in page is not a claim that a form was submitted or
fully exercised while authenticated. No issues/advisories were created.
The publisher should check the signed-in forms before publication.

## New privacy/documentation URLs

Before submission, verify that the [privacy notice](PRIVACY_1_0.md) and other
required documents are available at their canonical main URLs without
authentication. Use the URL in the
[publication checklist](STORE_PUBLICATION_CHECKLIST.md), not a draft-branch URL.
Repository-relative validation and this historical link record do not prove
that the final published policy is reachable or covers the selected release.

No 1.0 release, AMO listing or Chrome listing URL is invented in these drafts.
Record actual public listing URLs only after authorized publication.

## Official guidance

The Mozilla listing/consent/submission pages and Chrome listing/privacy,
description-limit, proxy-API and MV3-policy pages linked from these drafts were
retrieved over HTTPS. They are external requirements, not publisher identities.
Store rules and dashboard fields may change; recheck them before submission.

All project/support/privacy/security hyperlinks in the new publication copy
use the current fork. Literal upstream PAC host permissions in the
[manifest audit](PERMISSIONS_AND_PRIVACY_1_0.md#host-permissions--every-literal-entry)
describe existing runtime sources, not obsolete support/store URLs. They were
not changed or advertised as controlled by this fork.
