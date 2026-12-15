---
name: release-candidate
description: Prepare or audit Chromium/Firefox release candidates, exact artifacts, provenance, reproducibility, packaging and signing boundaries; exclude ordinary development builds.
---

# Dual-browser release candidate

Read `docs/development/RELEASE_PROCESS.md`. Distinguish preparation, read-only
candidate audit and authorized publication. Local archives are non-public
preflight evidence. Public artifacts must come from a complete successful
trusted-main run for the exact validated main SHA; dispatch is trusted only on
exact main. Respect existing task authorization; preparation grants no upload,
signing, commit, tag, release, overwrite or cleanup permission.

## Prepare and verify

1. Record source SHA and clean candidate tree. Check version authority, both
   manifests, Gecko ID, release metadata and tag/version agreement. Preserve
   unrelated changes; never obtain cleanliness by resetting another worktree.
2. Select one integrated gate: docs, supply-chain verifier/tests, registry
   signatures, production audit and full `verify`. Dependency/Action/vendor
   changes also need `dependency-review`. Reuse passing evidence only when its
   exact inputs/environment remain valid; final artifact/source hashes and
   trusted-main CI must still match the actual release commit.
3. Use `release:chromium` and `release:firefox` when local preflight artifacts
   are needed. Verify reproducible rebuilds, root manifests, package lists and Firefox
   reviewer sources. Use the reviewed pinned Mozilla addons-linter on the exact
   XPI. Trace target-specific Gulp copies, including shared product assets.
4. Scan staged paths, package trees and archives without printing secret matches.
   Keep dependency trees, caches, profiles, logs, env files, keys, credentials,
   private URLs and nested build output out of every archive. Exclude tests,
   contributor guidance and source maps from installable ZIP and XPI packages.
   Retain tracked tests and public contributor guidance in the Mozilla reviewer
   source archive. Preserve the runtime vendor files and licenses required by
   the package contract.
5. Verify the exact trusted-main run passed every required job and uploaded both
   canonical artifact sets. PR artifacts stay disabled. Signing/store submission
   remain separate external actions within the current approved scope.

For a read-only audit of existing candidates inspect hashes, contents and prior
evidence first; rerun only checks with missing/invalid evidence. Do not overwrite
published source/assets or rebuild automatically just to answer a status question.

Use the clean-start check from the release process and select further
[browser QA](../../../docs/development/TESTING.md#browser-qa) by affected
behavior. Follow the [upgrade decision](../../../docs/development/TESTING.md#existing-profiles-and-upgrades)
before installing a previous release. Distinguish restart, data compatibility,
signed replacement and observed store delivery. Keep exact artifact, signature,
permission, privacy and credential checks independent of upgrade coverage.

For listing and documentation follow-through, use the relevant section of
[the store checklist](../../../docs/release/STORE_PUBLICATION_CHECKLIST.md).
Reuse unchanged evidence. Verify changed slots and links in affected locales.
Update the existing release record in place. Check for duplicate announcements
and verify the permalink when posting is authorized.

Return version/SHA, artifact names/sizes/hashes, rebuild/linter/source results,
trusted run, package/security evidence, browser gaps and each channel's status.
Unfinished independent channels stay visible. Local preparation or store review
is not publication, and a status check does not authorize a new announcement.
