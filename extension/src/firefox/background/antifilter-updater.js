'use strict';
/* global require */

(function publish(root, factory) {
  const commonJs = typeof module === 'object' && module.exports;
  const api = factory(
      commonJs ? require('../../shared/antifilter-source') : root.rucbAntifilterSource,
      commonJs ? require('../../shared/domain-candidate-store') : root.rucbDomainCandidateStore);
  if (commonJs) module.exports = api;
  else root.rucbFirefoxAntifilterUpdater = api;
})(typeof globalThis === 'object' ? globalThis : this, function(Source, Candidates) {
  function createUpdater(options) {
    return Object.freeze({async fetchAndStage({useRulistFallback = false, confirmRulist} = {}) {
      const candidates = options.candidateStore || Candidates.createStore({sha256: options.sha256});
      try {
        const downloaded = await Source.createUpdater({store: candidates, confirmRulist,
          fetchImpl: options.fetchImpl, sha256: options.sha256})
            .fetchAndStage({mode: 'QUARANTINE_INVALID_V1', useRulistFallback});
        if (!downloaded.ok) return downloaded;
        const verified = downloaded.cached || await candidates.loadCandidate();
        if (!verified || verified.candidate.envelope.artifactSha256 !== downloaded.artifactSha256) {
          return {ok: false, code: 'ANTIFILTER_CANDIDATE_CHANGED'};
        }
        const {envelope, artifactBytes, receipt} = verified.candidate;
        if (downloaded.notModified) {
          const loaded = await options.store.loadVerifications('antifilter',
              {artifactSha256: envelope.artifactSha256});
          const current = loaded.active;
          if (current && current.ok && current.source &&
              current.source.sourceId === receipt.sourceId &&
              current.dataset.identity.datasetVersion === envelope.datasetVersion &&
              current.dataset.identity.artifactSha256 === envelope.artifactSha256) {
            // Do not clear an unrelated deferred stage or relabel the active record.
            return {ok: true, status: 'UNCHANGED', revalidated: true,
              fallback: receipt.sourceId === Source.RULIST_ID};
          }
        }
        // Runtime staging is still inactive: configuration, proxy ownership and
        // Effective credentials are exclusively controlled by Save/Apply.
        const result = await options.store.stageHttpsCandidate({envelope, artifactBytes,
          source: receipt});
        return Object.assign({}, result, {fallback: receipt.sourceId === Source.RULIST_ID});
      } catch (_error) {
        return {ok: false, code: 'SOURCE_STORAGE_FAILED'};
      } finally {
        candidates.close();
      }
    }});
  }
  async function publishFirstCandidate(store, useRulistFallback = false, isUnused) {
    const loaded = await store.loadVerifications('antifilter');
    let currentDatasetIdentity = null;
    if (loaded.active && loaded.active.ok || loaded.previousLkg && loaded.previousLkg.ok) {
      const selected = loaded.active && loaded.active.ok ? loaded.active : loaded.previousLkg;
      const fallback = Boolean(selected.source && selected.source.sourceId === Source.RULIST_ID);
      // A user can withdraw a draft opt-in before saving the source. Never
      // replace data selected by Saved or Effective from the setup form.
      if (!fallback || useRulistFallback || selected !== loaded.active ||
          !isUnused || !await isUnused()) return {ok: true, status: 'PREPARED', fallback};
      currentDatasetIdentity = selected.dataset.identity;
    } else if (loaded.active || loaded.previousLkg || loaded.packagedBaseline) {
      return {ok: false, code: 'ANTIFILTER_PREPARATION_REQUIRED'};
    }
    const staged = await store.loadStaged('antifilter');
    if (!staged || !staged.ok || !staged.verification || !staged.verification.ok) {
      return {ok: false, code: 'ANTIFILTER_PREPARATION_REQUIRED'};
    }
    if (staged.source && staged.source.sourceId === Source.RULIST_ID && !useRulistFallback) {
      return {ok: false, code: 'ANTIFILTER_BACKUP_DISABLED'};
    }
    // The store verifies the exact current identity (or an empty namespace)
    // and retains the previous artifact in the same pointer transaction.
    const promoted = await store.promoteStagedExact({providerKey: 'antifilter', channel: 'HTTPS',
      currentDatasetIdentity, stagedSequence: staged.sequence, source: staged.source,
      stagedArtifactSha256: staged.verification.dataset.identity.artifactSha256});
    return promoted.ok ? {ok: true, status: 'PREPARED',
      fallback: staged.source.sourceId === Source.RULIST_ID} :
      {ok: false, code: 'ANTIFILTER_PREPARATION_REQUIRED'};
  }
  return Object.freeze({createUpdater, publishFirstCandidate});
});
