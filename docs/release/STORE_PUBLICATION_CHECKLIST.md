# Store publication checklist

Verify each distribution channel separately. The stores can review packages
in parallel. Only publish, sign, create a tag or upload when the maintainer
has authorized that operation. This checklist describes the process.

[Current channel status](README.md#current-channel-status) · [Release metadata](../release-current.json) · [Release process](../development/RELEASE_PROCESS.md)

## Listing-only changes

Use this path when updating an existing listing without a new build. Leave the
package, tag, access, permissions, privacy declarations and distribution settings
unchanged unless the maintainer separately authorizes a change.

1. **Before editing.** Record the live item ID and version, pending reviews,
   intended locales and slots, approved content and original files. Keep
   checksums and rollback evidence private. A pending review may contain other
   work. Check the entire draft before an authorized cancellation or edit.
2. **After saving.** Reopen the draft. Compare names, summaries, full paragraphs,
   language-specific guide and support links, privacy URLs, category and icon.
   Read the pixels and count images in visual order. A successful file selection
   or unchanged numbered label is insufficient evidence of order.
3. **Before submission.** Inspect the store preview where available. Confirm
   the actual package and permission list still match. Verify release timing,
   the exact changes and the intended visibility. Submit once. Record the
   resulting state and any review requirement.
4. **After publication.** Read the signed-out pages in both languages and
   compare the actual assets to the approved set. Record any processing or cache
   delay and the next check. Keep dashboard acceptance separate from public
   availability and optional editorial placement.

Follow the [destination map](../development/DESIGN.md#artwork-by-destination)
and the [Chrome slots](CHROME_WEB_STORE_LISTING.md#images-and-submission) or
[Firefox sequence](FIREFOX_AMO_LISTING.md#gallery-captions) for the item being edited.

## Before any upload

- [ ] Agree on the supported browsers/platforms, release version, channels and
  publisher identities. Review Russian first, then verify the English copy against the same behavior.
- [ ] Approve and make any required version/localized manifest-description
  changes in a separate release task. Verify version authority, both built
  manifests, immutable Firefox Gecko ID, minimum versions and all locale text.
- [ ] Use a clean exact validated main commit and the current
  [release process](../development/RELEASE_PROCESS.md). For that separate release
  task, install pinned dependencies from the extension npm root, run required
  supply-chain/aggregate gates, and build both packages. Local preflight commands
  include `npm --prefix $Project run verify`, `release:chromium` and
  `release:firefox`, with `$Project = '.\extension'` set at repository root.
  These commands are instructions only here, not executed validation evidence.
- [ ] Require all trusted-main CI jobs, including Verify MV3 and canonical
  artifact uploads, to succeed for that exact SHA. Use canonical artifacts from
  that run; do not substitute an independently rebuilt package or PR artifact.
- [ ] Check deterministic rebuild evidence, archive root manifests, version,
  package allowlists, licenses, checksums and Firefox reviewer-source archive.
  Run the pinned Mozilla validator on the exact XPI as required by the release
  process. Exclude docs, screenshots and tests from installable packages.
  The Firefox reviewer archive contains every tracked file, including tests and
  public documentation. Exclude private material, logs and secrets from both.
- [ ] Verify icons at packaged sizes and store-specific upload sizes. Confirm
  branding/publisher identity without implying affiliation with old upstream
  listings or claiming a verified homepage domain the publisher does not own.
- [ ] Verify screenshots and their provenance against the
  final package: truthful state, readable text, correct dimensions, no private
  data. The [screenshot gallery](../user/SCREENSHOTS.md#english) includes
  both themes, setup, resources, pending changes and Firefox permissions. Match
  the two-line panel header to the UI locale. **RCB** leads, *Revived* is the
  edition, and the localized project name appears underneath. Keep both full
  browser-managed names unchanged. If a popup screenshot is used, distinguish
  a native browser popup from a standalone page; check browser-supplied labels.
- [ ] Repeat reviewer/browser QA on the exact candidate: clean off, private
  access, modes/scope, Save/Apply, pending categories, imports, auth, recovery,
  updates and ownership loss. Old screenshot QA is not complete release QA.
- [ ] Compare every built permission and data declaration to the
  [audit](PERMISSIONS_AND_PRIVACY.md). Do not copy explanations for absent
  permissions or silently broaden grants.
- [ ] Approve the [privacy notice](PRIVACY.md) against actual network/storage
  behavior. Distinguish local settings from proxy/source/check transmissions;
  preserve sensitive-export warnings and no-password/support-export claims.
- [ ] Verify the [privacy notice](PRIVACY.md) on public main. Follow the
  actual privacy link in both Chrome listing locales and compare the
  [raw policy](https://raw.githubusercontent.com/aVitomin/runet-censorship-bypass-revived/main/docs/release/PRIVACY.md)
  to the maintained file. Check Mozilla’s hosted policy separately in both
  languages. Verify both public listings signed out after dashboard changes.
- [ ] Recheck repository, documentation, support, privacy and security links
  against the live listing and [current release metadata](../release-current.json). Verify support/private-report
  forms in the maintainer account; no report needs to be submitted as a test.
- [ ] Recheck current store requirements. Review
  [Mozilla submission guidance](https://extensionworkshop.com/documentation/publish/submitting-an-add-on/)
  and [Chrome listing guidance](https://developer.chrome.com/docs/webstore/cws-dashboard-listing/).

## Firefox Add-ons — primary

- [ ] Sign in to the authorized publisher account. Update this fork's existing
  listed entry and verify its Gecko ID against the candidate. Keep the public
  listing URL unchanged.
- [ ] Upload the exact validated unsigned XPI and requested reviewer-source
  archive. Check validation findings and provide reproducible build instructions.
  Keep credentials outside the repository/CI; signing is performed through
  Mozilla, not by this documentation workflow.
- [ ] Enter the [Firefox listing](FIREFOX_AMO_LISTING.md): title, summary,
  description, category, natural tags, homepage and support. Review locales and
  supported desktop platforms; do not infer Android support from MV3 support.
- [ ] Supply the approved privacy policy and confirm `authenticationInfo` and
  `browsingActivity` disclosures. “No telemetry” is not “no data transmitted.”
- [ ] Match the [shared Firefox gallery and captions](FIREFOX_AMO_LISTING.md#gallery-captions) to the approved screens and verify the icon.
  Do not describe a standalone popup page as a native popup.
- [ ] Attach the [AMO reviewer notes](../development/FIREFOX_AMO_REVIEW.md),
  candidate identifiers/checksums, source/build information and safe synthetic
  testing instructions. No personal credentials or browser profile attachments.
- [ ] Review visibility/release timing, submit only with authorization, monitor
  validation/review, and respond accurately to requests. Do not announce a
  listed or approved release merely because an upload/signing step succeeded.
- [ ] Retrieve the signed result, verify identity/version and runtime contents
  against the reviewed candidate accounting for signing metadata, and smoke-test
  normal installation. Record the actual public AMO URL only once available.

## Chrome Web Store — parallel channel

- [ ] Explain which sources supply PAC for Chromium to evaluate, when the
  extension generates PAC from data, and what the selected proxy can see.
  Check the [permission inventory](PERMISSIONS_AND_PRIVACY.md) and record
  review decisions against the submitted package.
- [ ] Use the authorized publisher account and correct extension identity.
  Upload the canonical Chromium ZIP with its manifest at archive root; record
  the exact artifact and checksum. Do not upload the source tree.
- [ ] Enter the [Chrome listing copy](CHROME_WEB_STORE_LISTING.md), confirm
  package-derived title/short description/locales, choose the current relevant
  category and distribution preferences, and verify homepage/support links.
- [ ] Complete the privacy dashboard: single purpose, every permission/host
  justification, user-data categories, remote PAC disclosure and Limited Use
  certifications. Publish the approved privacy policy URL first.
- [ ] Verify the [Chrome icon, localized galleries and shared promotions](CHROME_WEB_STORE_LISTING.md#images-and-submission) independently.
- [ ] Provide reviewer notes for the current package with its checksum, PAC disclosures
  and reproducible tests. Submit with authorization. Review results and smoke-test the accepted store package.
  Record the actual listing URL; do not invent one or link to a legacy package.

## GitHub release

- [ ] Confirm the assets required for this release are ready. Verify each
  store separately. Do not mark a pending update as available.
- [ ] Create the approved version tag at the exact validated main SHA, following
  the release process. Do not move an existing published tag.
- [ ] Create the GitHub release using that tag and canonical approved assets
  (including the verified Mozilla-signed XPI where appropriate). Record hashes,
  browser QA, actual store availability and any unpublished optional target.
  Upload installable packages only; keep SHA-256 values and exact filenames in a
  collapsed notes block, with checksum files retained in local/CI evidence.
  Download published assets again and verify contents/checksums before announcing.

## Release follow-through

- [ ] Check each public store version and actual download independently.
  For Chrome, compare the distributed package with the submitted ZIP.
  For Firefox, verify a signed update and restart over the preceding release,
  preserving routing off, applied settings and pending changes. Do not reset
  profile proxy preferences during restart.
- [ ] Read the text inside each screenshot as well as its caption. Chrome
  has localized sets. Firefox Add-ons uses one shared Russian gallery with
  localized captions. Open the [English screenshots](../user/SCREENSHOTS.md#english)
  from the English description. Check guide, support and privacy links.
- [ ] Update the [current record](README.md), [metadata](../release-current.json),
  installation instructions, README and existing release notes in place.
  Before removing a path, check live inbound links from both stores, releases,
  announcements and forms. Migrate those links first. Run the documentation
  checks and require green CI. Preserve tags and download URLs.
- [ ] Publish only the specific announcements or replies the maintainer
  authorized. Check for duplicates and verify the resulting permalink.
  Mention actual availability by channel. Keep unresolved channels explicit.
- [ ] Keep feedback reports free of credentials, private URLs, browser profiles
  and configuration exports. Record unresolved defects and the next check.
