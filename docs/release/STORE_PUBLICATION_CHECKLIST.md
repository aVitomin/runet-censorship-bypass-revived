# Store publication checklist

**Publication checklist.** Firefox Add-ons and locally installed desktop packages
can ship independently of Chrome Web Store. Store submissions may proceed in parallel; review in one store does not block
the other channels. This document grants no permission to bump
versions, sign, tag, create releases, upload or submit store packages. Obtain
separate maintainer authorization for those actions.

[Release metadata](../release-current.json) records the latest verified public download for each browser and the current store versions.

## Current channel status

Checked on 2026-12-14 (Moscow). [Release record](../development/releases/1.3.0.md) · [Earlier verification](https://github.com/aVitomin/runet-censorship-bypass-revived/blob/90a5deb5619f3ce1dcfa7c274056ade38c1f52a6/docs/release/STORE_PUBLICATION_CHECKLIST.md)

- [GitHub 1.3.0](https://github.com/aVitomin/runet-censorship-bypass-revived/releases/tag/v1.3.0) is stable. Both public downloads matched the verified files.
- [Firefox Add-ons](https://addons.mozilla.org/ru/firefox/addon/runet-censorship-bypass-mv3/) offers **1.3.0**, file **5398144**. Four permanent signed updates from 1.2.1 passed across restart. A separate Firefox update check downloaded and installed the same XPI in place. Both locales share six Russian screenshots with twelve localized captions and link to their corresponding GitHub gallery.
- [Chrome Web Store](https://chromewebstore.google.com/detail/poohkdbmgajmcifcaijdjgiihghlgbph) accepted **1.3.0** for automatic publication after review. The public listing and update service still offered [1.2.1](../development/releases/1.2.1.md) at the check. Verify the distributed CRX, both locales and artwork after approval.

The remaining items are a procedure for each submission.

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
  process. No docs, screenshots, profiles, logs, tests or secrets in packages.
- [ ] Verify icons at packaged sizes and store-specific upload sizes. Confirm
  branding/publisher identity without implying affiliation with old upstream
  listings or claiming a verified homepage domain the publisher does not own.
- [ ] Verify screenshots and their provenance against the
  final package: truthful state, readable text, correct dimensions, no private
  data. The [1.3.0 gallery](../assets/releases/1.3.0/README.md#english) includes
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
- [ ] After merge, verify the full [privacy notice](PRIVACY.md) on public main.
  Confirm that the public Chrome privacy link still resolves to raw
  `docs/release/PRIVACY.md`. Keep the older `docs/release/PRIVACY_1_0.md`
  link serving the same notice. Check the AMO-hosted policy in Russian and
  English separately from description links. Verify both public listings
  without signing in after each approved dashboard change.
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
- [ ] Upload reviewed Firefox screenshots and icon with accurate captions.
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

- [ ] Review the current package’s PAC and proxy transport disclosures. The
  [historical 1.0 reviewer notes](https://github.com/aVitomin/runet-censorship-bypass-revived/blob/90a5deb5619f3ce1dcfa7c274056ade38c1f52a6/docs/release/CHROME_REVIEWER_NOTES_1_0.md#pac-disclosure-and-publication-hold)
  explain where Chromium evaluates downloaded PAC. Record any reviewer decision
  against the exact submitted package.
- [ ] Use the authorized publisher account and correct extension identity.
  Upload the canonical Chromium ZIP with its manifest at archive root; record
  the exact artifact and checksum. Do not upload the source tree.
- [ ] Enter the [Chrome listing copy](CHROME_WEB_STORE_LISTING.md), confirm
  package-derived title/short description/locales, choose the current relevant
  category and distribution preferences, and verify homepage/support links.
- [ ] Complete the privacy dashboard: single purpose, every permission/host
  justification, user-data categories, remote PAC disclosure and Limited Use
  certifications. Publish the approved privacy policy URL first.
- [ ] Upload the reviewed store icon, five 1280x800 screenshots and 440x280
  promotional tile; verify current
  [image requirements](https://developer.chrome.com/docs/webstore/images).
- [ ] Provide reviewer notes for the current package with its checksum, PAC disclosures
  and reproducible tests. Submit with authorization. Review results and smoke-test the accepted store package.
  Record the actual listing URL; do not invent one or link to a legacy package.

## After approval and authorized publication

- [ ] Confirm the approved store item/version is actually available in the
  intended channel; signing, acceptance and public listing are distinct states.
- [ ] Create the approved version tag at the exact validated main SHA, following
  the release process. Do not move an existing published tag.
- [ ] Create the GitHub release using that tag and canonical approved assets
  (including the verified Mozilla-signed XPI where appropriate). Record hashes,
  browser QA, actual store availability and any unpublished optional target.
  Upload installable packages only; keep SHA-256 values and exact filenames in a
  collapsed notes block, with checksum files retained in local/CI evidence.
  Download published assets again and verify contents/checksums before announcing.
- [ ] Update `docs/release-current.json`, current-release README/user docs,
  installation links and the final privacy policy coherently. This checklist
  does not change them in advance. Re-run docs/link checks and require green CI.
- [ ] Announce only confirmed capabilities and available channels, linking this
  fork's actual release/store pages. Include known limitations and support links;
  do not promise connectivity, anonymity, encryption or security protection.
- [ ] Monitor support/review feedback without requesting secrets, raw browser
  profiles or configuration exports in public issues.

## Release follow-through

- [ ] Record public versions separately for Firefox, Chrome and manual downloads,
  with the verification date. A publisher-reported pending review is not public availability.
- [ ] Open both public listing locales. Read the actual screenshot pixels and
  captions separately. Chrome has localized image sets. Firefox Add-ons uses
  one Russian gallery with translated captions. Link to English UI screenshots
  on GitHub in the English description. Check guide, support and privacy links.
- [ ] For a signed Firefox update, compare the payload with the trusted artifact and
  verify permanent update/restart with OFF, applied and pending settings preserved.
  Test profiles must not overwrite browser proxy preferences during restart.
- [ ] Update README, documentation index, installation, compatibility, release metadata
  and existing release notes together. Refresh the dated checks in this document and in both store templates.
  Preserve published tags and earlier assets.
- [ ] When release communications are authorized, add one concise news comment with
  verified channel status and reply to related implemented feature requests with
  the version, instructions and remaining channel limitations. Check for duplicates
  and record the published permalink in the handoff.
- [ ] Keep unresolved channels or defects in the handoff with an explicit next step;
  do not describe partial delivery as complete.
