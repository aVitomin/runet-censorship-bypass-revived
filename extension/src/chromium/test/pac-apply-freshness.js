'use strict';


const {expect} = require('chai');

const {
  CHANGED_RAW_PAC,
  RAW_PAC,
  createRuntimeHarness,
} = require('./runtime-performance-harness');

function createRpcPacMods(harness, patch) {

  const state = harness.getState();
  return Object.assign(
      harness.context.mv3PacMods.serializePacModsForRpc(
          state.pacMods,
          state.pacModsRevision,
      ),
      patch,
  );

}

function expectStaleWithoutProxyWrite(harness, result) {

  expect(result).to.deep.include({
    ok: false,
    status: 'stale',
    applied: false,
  });
  expect(result.error).to.deep.equal({
    code: 'PAC_APPLY_STALE',
    message:
      'PAC application was superseded by newer PAC settings or an operation.',
    details: null,
  });
  expect(harness.counts.proxySettingsWrites).to.equal(0);

}

describe('PAC apply freshness', () => {
  it('restores the same retained generation when a concurrent Save supersedes the first read', async () => {
    const h = await createRuntimeHarness();
    const prior = await h.context.mv3Effective.current();
    const saved = h.getState();
    let saving;
    const restarted = await createRuntimeHarness({
      initialLocalStorage: h.getLocalStorage(),
      initialProxyDetails: {levelOfControl: 'controllable_by_this_extension', value: {mode: 'system'}},
      onCookedArtifactRead(context) {
        const pacMods = createRpcPacMods(h, {noDirect: !saved.pacMods.noDirect});
        saving = context.__runtimeAudit.RPC_METHODS.setPacMods({
          expectedRevision: saved.savedRevision, pacMods,
        });
      },
    });
    await saving;
    expect(restarted.getState().savedRevision).to.equal(saved.savedRevision + 1);
    expect(restarted.counts.proxySettingsWrites).to.equal(1);
    const current = await restarted.context.mv3Effective.current();
    expect(current.id).to.equal(prior.id);
    expect(current.config.pacMods.noDirect).to.equal(saved.pacMods.noDirect);
    expect((await restarted.callRpc('getConfigurationStatus')).pending).to.equal(true);
  });

  it('does not certify an unchanged refresh after the browser switched PAC contents', async () => {
    const h = await createRuntimeHarness();
    h.setDownloadResult((provider, cache) => {
      const details = h.getProxyDetails();
      details.value.pacScript.data = CHANGED_RAW_PAC;
      h.setProxyDetails(details);
      return {ok: true, status: 'not_modified', providerKey: provider.key, httpStatus: 304, url: cache.url};
    });
    const result = await h.callRpc('runPeriodicUpdateNow', {applyIfSafe: true});
    expect(await h.context.mv3Effective.current()).to.equal(null);
    expect(result).to.include({ok: false, status: 'skipped'});
    expect(h.counts.proxySettingsWrites).to.equal(0);
  });

  it('does not count a discarded refresh of Effective as a durable update to another Saved source', async () => {
    const h = await createRuntimeHarness();
    const previous = await h.context.mv3Effective.current();
    await h.callRpc('setCurrentPacProvider', {providerKey: 'Антицензорити'});
    const saved = h.getState();
    h.setDownloadResult(() => {
      h.setProxyDetails({levelOfControl: 'controlled_by_other_extensions', value: {mode: 'direct'}});
      return h.createDownloadResult(CHANGED_RAW_PAC);
    });
    const result = await h.callRpc('runPeriodicUpdateNow', {applyIfSafe: true});
    expect(result).to.include({ok: false, status: 'skipped'});
    expect(h.getState().periodicUpdate.lastSuccessfulUpdateAt)
        .to.equal(saved.periodicUpdate.lastSuccessfulUpdateAt);
    expect(h.getState().currentPacProviderKey).to.equal('Антицензорити');
    expect((await h.context.mv3Effective.retained()).id).to.equal(previous.id);
    expect(h.counts.proxySettingsWrites).to.equal(0);
  });

  it('records a foreign owner discovered during a conditional refresh', async () => {
    const h = await createRuntimeHarness();
    const foreign = 'controlled_by_other_extensions';
    h.setDownloadResult((provider, cache) => {
      h.setProxyDetails({levelOfControl: foreign, value: {mode: 'direct'}});
      return {ok: true, status: 'not_modified', providerKey: provider.key, httpStatus: 304, url: cache.url};
    });
    const result = await h.callRpc('runPeriodicUpdateNow', {applyIfSafe: true});
    expect(result).to.include({ok: false, status: 'skipped'});
    expect(h.getState().proxyControl.levelOfControl).to.equal(foreign);
    expect(result.error.code).to.equal('EFFECTIVE_GENERATION_UNPROVEN');
    expect(h.counts.proxySettingsWrites).to.equal(0);
  });

  it('does not advance an update timestamp when different raw data has no durable reference', async () => {
    const h = await createRuntimeHarness();
    const old = await h.context.mv3Effective.current();
    await h.callRpc('setCurrentPacProvider', {providerKey: 'Антицензорити'});
    const before = h.getState().periodicUpdate.lastSuccessfulUpdateAt;
    const wrapped = h.createDownloadResult(h.getProxyDetails().value.pacScript.data);
    expect(wrapped.sha256).not.to.equal(old.pacCache.rawPacSha256);
    h.setDownloadResult(wrapped);
    const result = await h.callRpc('runPeriodicUpdateNow', {applyIfSafe: true});
    expect(result).to.include({status: 'skipped', ok: false});
    expect(result.error.code).to.equal('PAC_UPDATE_NOT_RETAINED');
    expect(h.getState().periodicUpdate.lastSuccessfulUpdateAt).to.equal(before);
    expect(h.counts.proxySettingsWrites).to.equal(0);
  });

  for (const withDigest of [true, false]) {
    it('rechecks legacy fixed PAC before reuse and keeps the active route on failure, digest=' +
        withDigest, async () => {
      const h = await createRuntimeHarness();
      const {pacCache, currentPacProviderKey: providerKey} = h.getState();
      const provider = h.context.mv3Providers.getProviderByKey(providerKey);
      const legacy = JSON.stringify([provider.key, provider.type, provider.urls]);
      const old = withDigest ? await h.context.mv3Hash.sha256Hex(legacy) : null;
      await h.context.mv3State.saveStatePatch({pacCache: {providerDefinitionSha256: old,
        url: provider.urls[1], etag: 'previous-mirror'}});
      const original = await h.context.mv3Effective.current();
      const calls = [];
      h.setDownloadResult((_provider, cache) => {
        calls.push(cache);
        return {ok: false, status: 'error', providerKey, error: {code: 'PAC_TIMEOUT'}};
      });
      const before = await h.callRpc('getConfigurationStatus');
      const denied = await h.callRpc('applySavedConfiguration', {
        expectedEffectiveId: before.effectiveId, expectedRevision: before.savedRevision,
      });
      expect(denied.ok).to.equal(false);
      expect(calls).to.deep.equal([null]);
      expect((await h.context.mv3Effective.current()).id).to.equal(original.id);
      expect(h.getState().pacCache.rawPacSha256).to.equal(pacCache.rawPacSha256);
      h.setDownloadResult((_provider, cache) => {
        calls.push(cache);
        return h.createDownloadResult(CHANGED_RAW_PAC);
      });
      expect((await h.callRpc('downloadPac')).ok).to.equal(true);
      expect(calls[1]).to.equal(null);
      expect(h.getState().pacCache.providerDefinitionSha256).to.not.equal(old);
      expect((await h.callRpc('downloadPac')).ok).to.equal(true);
      expect(calls[2].etag).to.equal('updated');
    });
  }

  it('keeps Antifilter 304 recovery inside the list adapter', async function() {
    const h = await createRuntimeHarness();
    const providerKey = 'antifilter';
    await h.callRpc('clearProxy');
    await h.callRpc('setCurrentPacProvider', {providerKey});
    const raw = h.createDownloadResult('synthetic verified list document');
    const url = h.context.mv3Providers.getProviderByKey(providerKey).urls[0];
    h.context.mv3DomainProviderPac = {
      async download() {
        return Object.assign({}, raw, {providerKey, url, notModified: true, httpStatus: 304});
      },
    };
    h.resetCounts();
    expect((await h.callRpc('downloadPac')).status).to.equal('success');
    const before = h.getState().pacCache;
    expect((await h.callRpc('downloadPac')).status).to.equal('not_modified');
    expect(h.getState().pacCache.fetchedAt).to.equal(before.fetchedAt);
    await h.context.mv3PacArtifacts.deleteRawPacArtifact({providerKey, sha256: raw.sha256});
    expect((await h.callRpc('downloadPac')).status).to.equal('success');
    expect(h.getState().pacCache.rawPacSha256).to.equal(before.rawPacSha256);
    expect(h.counts.pacDownloads).to.equal(0);
    expect(h.counts.proxySettingsWrites).to.equal(0);
  });

  it('requires a separate Rulist grant and refuses a forged or revoked cache address', async function() {
    const h = await createRuntimeHarness();
    const providerKey = 'antifilter';
    await h.callRpc('clearProxy');
    await h.callRpc('setCurrentPacProvider', {providerKey});
    const url = 'https://raw.githubusercontent.com/bol-van/rulist/' + 'a'.repeat(40) +
      '/reestr_hostname.txt';
    const raw = h.createDownloadResult('synthetic verified backup');
    const requests = [];
    let suffix = '';
    h.context.mv3DomainProviderPac = {
      async download(checkOnly, force, allow, confirm) {
        requests.push([allow, allow && await confirm()]);
        return Object.assign({}, raw, {providerKey, url: url + suffix, sourceUpdatedAt: 123000});
      },
    };
    const grant = (value) => h.callRpc('setPacMods', {
      expectedRevision: h.getState().savedRevision, pacMods: createRpcPacMods(h, {
        useProxyRulesForAntifilter: true, useRulistFallback: value,
      }),
    });
    h.resetCounts();
    await grant(false);
    expect((await h.callRpc('downloadPac')).ok).to.equal(false);
    await grant(true);
    suffix = '?not-allowed';
    expect((await h.callRpc('downloadPac')).ok).to.equal(false);
    suffix = '';
    expect((await h.callRpc('downloadPac')).ok).to.equal(true);
    expect((await h.callRpc('getState')).reliability.autoUpdate.rulist).to.equal(true);
    await grant(false);
    expect((await h.callRpc('downloadPac')).ok).to.equal(false);
    expect(requests).to.deep.equal([[false, false], [true, true], [true, true], [false, false]]);
    expect(h.counts.proxySettingsWrites).to.equal(0);
  });

  it('keeps later fallback addresses after a 304 with a missing artifact', async () => {
    const h = await createRuntimeHarness();
    const {currentPacProviderKey: providerKey, pacCache} = h.getState();
    await h.context.mv3PacArtifacts.deleteRawPacArtifact({
      providerKey, sha256: pacCache.rawPacSha256,
    });
    let ordered;
    h.setDownloadResult((provider, cache) => {
      if (cache) {
        ordered = provider.urls;
        return {ok: true, status: 'not_modified', providerKey, httpStatus: 304, url: cache.url};
      }
      const result = h.createDownloadResult(CHANGED_RAW_PAC);
      return provider.urls.length > 1 ? Object.assign(result, {url: provider.urls[1]}) :
        {ok: false, status: 'error', providerKey, error: {code: 'PAC_TIMEOUT'}};
    });
    const result = await h.callRpc('runPeriodicUpdateNow', {applyIfSafe: true});
    expect(result.ok).to.equal(true);
    expect(h.getState().pacCache.url).to.equal(ordered[1]);
  });

  it('restores only Effective at startup without reverting a newer manual download', async () => {
    const h = await createRuntimeHarness();
    const previous = await h.context.mv3Effective.current();
    h.setDownloadResult(h.createDownloadResult(CHANGED_RAW_PAC));
    expect((await h.callRpc('downloadPac', {force: true})).ok).to.equal(true);
    const latest = h.getState().pacCache.artifactRef;
    expect(latest).not.to.equal(previous.pacCache.artifactRef);
    const restarted = await createRuntimeHarness({
      initialLocalStorage: h.getLocalStorage(),
      initialProxyDetails: {levelOfControl: 'controllable_by_this_extension', value: {mode: 'system'}},
    });
    const recovered = await restarted.context.mv3Effective.current();
    expect(recovered.pacCache.artifactRef).to.equal(previous.pacCache.artifactRef);
    expect(restarted.counts.pacDownloads).to.equal(0);
    expect(restarted.getState().pacCache.artifactRef).to.equal(latest);
  });

  it('revalidates a newer manual download without promoting a pending change', async () => {
    const h = await createRuntimeHarness();
    const previous = await h.context.mv3Effective.current();
    h.setDownloadResult(h.createDownloadResult(CHANGED_RAW_PAC));
    expect((await h.callRpc('downloadPac', {force: true})).ok).to.equal(true);
    const newest = h.getState().pacCache;
    expect(newest.artifactRef).not.to.equal(previous.pacCache.artifactRef);
    await h.callRpc('setPacMods', {
      expectedRevision: h.getState().savedRevision, pacMods: createRpcPacMods(h, {noDirect: true}),
    });
    let checked;
    h.setDownloadResult((provider, cache) => {
      checked = cache.artifactRef;
      return {ok: true, status: 'not_modified', providerKey: provider.key, httpStatus: 304, url: cache.url};
    });
    const refresh = await h.callRpc('runPeriodicUpdateNow', {applyIfSafe: true});
    expect(checked).to.equal(newest.artifactRef);
    expect(refresh.autoApply.applied).to.equal(true);
    const active = await h.context.mv3Effective.current();
    expect(active.pacCache.artifactRef).to.equal(newest.artifactRef);
    expect(active.config.pacMods.noDirect).to.equal(false);
    expect((await h.callRpc('getConfigurationStatus')).pending).to.equal(true);
  });

  for (const applyIfSafe of [false, true]) {
    it(`applies the newest verified refresh for a pending Saved revision (applyIfSafe=${applyIfSafe})`, async () => {
      const h = await createRuntimeHarness();
      const initial = await h.context.mv3Effective.current();
      const {savedRevision} = await h.callRpc('getConfigurationStatus');
      await h.callRpc('setPacMods', {
        expectedRevision: savedRevision, pacMods: createRpcPacMods(h, {noDirect: true}),
      });
      expect(h.counts.proxySettingsWrites).to.equal(0);
      h.setDownloadResult(h.createDownloadResult(CHANGED_RAW_PAC));

      const refresh = await h.callRpc('runPeriodicUpdateNow', {applyIfSafe});
      expect(Boolean(refresh.autoApply.applied)).to.equal(applyIfSafe);
      const refreshed = await h.context.mv3Effective.current();
      expect(refreshed.id === initial.id).to.equal(!applyIfSafe);
      expect(refreshed.config.pacMods.noDirect).to.equal(false);
      const latestRaw = h.getState().pacCache.artifactRef;
      expect(latestRaw).not.to.equal(initial.pacCache.artifactRef);
      const pending = await h.callRpc('getConfigurationStatus');
      expect(pending.pending).to.equal(true);
      h.resetCounts();
      const applied = await h.callRpc('applySavedConfiguration', {
        expectedRevision: pending.savedRevision, expectedEffectiveId: pending.effectiveId,
      });

      expect(applied).to.include({ok: true});
      const effective = await h.context.mv3Effective.current();
      expect(effective.savedRevision).to.equal(pending.savedRevision);
      expect(effective.config.pacMods.noDirect).to.equal(true);
      expect(effective.pacCache.artifactRef).to.equal(latestRaw);
      expect(h.getProxyDetails().value.pacScript.data).to.include(CHANGED_RAW_PAC);
      expect(h.counts.pacDownloads).to.equal(0);
    });
  }

  for (const off of [false, true]) {
    it(`preserves the prior mode after a raw PAC hash mismatch (off=${off})`, async () => {
      const h = await createRuntimeHarness();
      if (off) await h.callRpc('clearProxy');
      const state = h.getState();
      const {mv3PacArtifacts} = h.context;
      const providerKey = state.currentPacProviderKey;
      const raw = await mv3PacArtifacts.getRawPacArtifact({
        providerKey, sha256: state.pacCache.rawPacSha256,
      });
      await mv3PacArtifacts.putRawPacArtifact(Object.assign(raw, {rawPacData: CHANGED_RAW_PAC}));
      if (off) {
        await mv3PacArtifacts.deleteCookedPacArtifact({
          providerKey, sha256: state.cookedPacCache.cookedPacSha256,
        });
      }
      const before = await h.callRpc('getConfigurationStatus');
      const proxyBefore = h.getProxyDetails();
      h.resetCounts();
      const result = await h.callRpc('applySavedConfiguration', {
        expectedRevision: before.savedRevision, expectedEffectiveId: before.effectiveId,
      });

      expect(result.ok).to.equal(false);
      expect(result.error.code).to.equal('PAC_ARTIFACT_READ_FAILED');
      expect(result.configuration.effectiveId).to.equal(before.effectiveId);
      expect(h.getProxyDetails()).to.deep.equal(proxyBefore);
      expect(h.counts.proxySettingsWrites).to.equal(0);
    });
  }

  for (const test of [
    {state: 'intact', off: false, retry: false, repaired: true},
    {state: 'missing', off: false, retry: true, repaired: true},
    {state: 'corrupted', off: true, retry: true, repaired: true},
    {state: 'missing', off: true, retry: true, repaired: false},
  ]) {
    it(`checks 304 raw PAC provenance and bounds recovery (${JSON.stringify(test)})`, async () => {
      const h = await createRuntimeHarness();
      if (test.off) await h.callRpc('clearProxy');
      const state = h.getState();
      const {mv3PacArtifacts} = h.context;
      const providerKey = state.currentPacProviderKey;
      const rawLookup = {providerKey, sha256: state.pacCache.rawPacSha256};
      if (test.state === 'missing') await mv3PacArtifacts.deleteRawPacArtifact(rawLookup);
      if (test.state === 'corrupted') {
        const raw = await mv3PacArtifacts.getRawPacArtifact(rawLookup);
        await mv3PacArtifacts.putRawPacArtifact(Object.assign(raw, {rawPacData: CHANGED_RAW_PAC}));
      }
      await mv3PacArtifacts.deleteCookedPacArtifact({
        providerKey, sha256: state.cookedPacCache.cookedPacSha256,
      });
      const requestCaches = [];
      h.setDownloadResult((_provider, cache) => {
        requestCaches.push(cache);
        if (requestCaches.length === 2 && test.repaired) return h.createDownloadResult(RAW_PAC);
        return {ok: true, status: 'not_modified', providerKey, httpStatus: 304, url: state.pacCache.url};
      });
      const previous = await h.context.mv3Effective.current();
      const proxyBefore = h.getProxyDetails();
      h.resetCounts();
      const result = await h.callRpc('runPeriodicUpdateNow', {applyIfSafe: true});

      expect(requestCaches.length).to.equal(test.retry ? 2 : 1);
      expect(requestCaches[0].etag).to.equal(state.pacCache.etag);
      if (test.retry) expect(requestCaches[1]).to.equal(null);
      expect(result.ok).to.equal(test.repaired);
      if (!test.repaired) expect(result.error.code).to.equal('PAC_CACHE_MISSING');
      expect(await h.context.mv3Effective.current()).to.deep.equal(previous);
      expect(h.getProxyDetails()).to.deep.equal(proxyBefore);
      expect(h.counts.proxySettingsWrites).to.equal(0);
    });
  }

  for (const [version, off] of [4, 7, 8].flatMap((v) => [[v, false], [v, true]])) {
    it(`rebuilds a version-${version} cook without applying saved changes (off=${off})`, async () => {
      const harness = await createRuntimeHarness({
        pacMods: {usePacScriptProxies: false},
      });
      if (off) await harness.callRpc('clearProxy');
      const effectiveBefore = await harness.context.mv3Effective.current();
      const proxyBefore = harness.getProxyDetails();
      await harness.installPacVersion({
        pacMods: {usePacScriptProxies: false, noDirect: true},
      });

      // These settings have no credentials or notes, so their apply identity
      // also represents the stored cook hash input. Seed the previous recipe.
      const {mv3PacCook, mv3Hash, mv3PacArtifacts, mv3State} = harness.context;
      const state = harness.getState();
      const identity = JSON.parse(mv3PacCook.getPacApplyModsIdentity(state.pacMods));
      identity.pacCookSemanticsVersion = version;
      const legacyHash = await mv3Hash.sha256Hex(JSON.stringify(identity));
      const cache = state.cookedPacCache;
      const artifact = await mv3PacArtifacts.getCookedPacArtifact({
        providerKey: cache.providerKey,
        sha256: cache.cookedPacSha256,
      });
      await mv3PacArtifacts.putCookedPacArtifact(
          Object.assign({}, artifact, {pacModsSha256: legacyHash}),
      );
      await mv3State.saveStatePatch({
        cookedPacCache: Object.assign({}, cache, {pacModsSha256: legacyHash}),
      });
      harness.resetCounts();

      const result = await harness.audit.cookPacAndPersist({providerKey: cache.providerKey});

      expect(result).to.include({ok: true, status: 'success'});
      expect(harness.counts.pacCooks).to.equal(1);
      expect(harness.getState().cookedPacCache.pacModsSha256).not.to.equal(legacyHash);
      expect(harness.getState().pacMods).to.deep.equal(state.pacMods);
      expect(await harness.context.mv3Effective.current()).to.deep.equal(effectiveBefore);
      expect(harness.getProxyDetails()).to.deep.equal(proxyBefore);
      expect(harness.counts.proxySettingsWrites).to.equal(0);
    });
  }

  it('keeps a popup PAC workflow stale after clear during download', async () => {
    const harness = await createRuntimeHarness();
    await harness.context.mv3State.clearPacCache();
    harness.resetCounts();
    const download = harness.blockPacDownload();

    const popupApply = harness.callRpc('applyPopupChanges', {
      tabUrl: 'https://audit.example/',
      operation: 'apply',
      draft: {},
    });
    await download.started;
    const clearResult = await harness.callRpc('clearProxy');
    download.release();

    const result = await popupApply;

    expect(clearResult).to.include({ok: true, status: 'cleared'});
    expect(result).to.include({ok: false, status: 'stale'});
    expect(harness.counts.proxySettingsWrites).to.equal(0);
    expect(harness.counts.proxySettingsClears).to.equal(1);
    expect(harness.getProxyDetails().value.mode).to.equal('direct');
    expect(harness.getState().proxyApply.status).to.equal('cleared');
    expect(result.popupState.proxyApplyStatus).to.equal('cleared');
    expect(harness.getActionState().setIcon.path[16])
        .to.include('action-off-16.png');
    expect(harness.getActionState().setTitle.title)
        .to.include('Extension proxy is off');
  });

  it('keeps a popup PAC workflow stale after clear during cooking', async () => {
    const harness = await createRuntimeHarness();
    await harness.context.mv3State.clearPacCache();
    harness.setDownloadResult(harness.createDownloadResult(CHANGED_RAW_PAC));
    harness.resetCounts();
    const cook = harness.blockPacCook();

    const popupApply = harness.callRpc('applyPopupChanges', {
      tabUrl: 'https://audit.example/',
      operation: 'apply',
      draft: {},
    });
    await cook.started;
    const clearResult = await harness.callRpc('clearProxy');
    cook.release();

    const result = await popupApply;

    expect(clearResult).to.include({ok: true, status: 'cleared'});
    expect(result).to.include({ok: false, status: 'stale'});
    expect(harness.counts.proxySettingsWrites).to.equal(0);
    expect(harness.getProxyDetails().value.mode).to.equal('direct');
    expect(harness.getState().proxyApply.status).to.equal('cleared');
  });

  it('keeps a PAC apply stale after clear during artifact loading', async () => {
    const harness = await createRuntimeHarness();
    harness.resetCounts();
    const artifactRead = harness.blockCookedArtifactRead();

    const oldApply = harness.audit.applyCookedPacAndPersist({});
    await artifactRead.started;
    const clear = harness.audit.clearProxyAndPersist();
    artifactRead.release();

    const [result, clearResult] = await Promise.all([oldApply, clear]);

    expect(clearResult).to.include({ok: true, status: 'cleared'});
    expect(result).to.include({ok: false, status: 'stale'});
    expect(harness.counts.proxySettingsWrites).to.equal(0);
    expect(harness.getProxyDetails().value.mode).to.equal('direct');
    expect(harness.getState().proxyApply.status).to.equal('cleared');
  });

  it('lets a fresh popup apply succeed after a failed stale workflow', async () => {
    const harness = await createRuntimeHarness();
    await harness.context.mv3State.clearPacCache();
    harness.setDownloadResult({
      ok: false,
      status: 'error',
      providerKey: 'Антизапрет',
      error: {
        code: 'PAC_DOWNLOAD_FAILED',
        message: 'Synthetic stale download failure.',
        details: null,
      },
      warnings: [],
    });
    harness.resetCounts();
    const download = harness.blockPacDownload();

    const staleApply = harness.callRpc('applyPopupChanges', {
      tabUrl: 'https://audit.example/',
      operation: 'apply',
      draft: {},
    });
    await download.started;
    await harness.callRpc('clearProxy');
    download.release();
    const staleResult = await staleApply;

    harness.setDownloadResult(harness.createDownloadResult(CHANGED_RAW_PAC));
    const freshResult = await harness.callRpc('applyPopupChanges', {
      tabUrl: 'https://audit.example/',
      operation: 'apply',
      draft: {},
    });

    expect(staleResult).to.include({ok: false, status: 'stale'});
    expect(freshResult).to.include({ok: true, status: 'applied'});
    expect(harness.counts.proxySettingsWrites).to.equal(1);
    expect(harness.getState().proxyApply.status).to.equal('applied');
    expect(harness.getProxyDetails().value.mode).to.equal('pac_script');
  });

  it('reproduces and blocks an old provider apply after provider selection changes', async () => {
    const harness = await createRuntimeHarness();
    harness.resetCounts();
    const cookedArtifactRead = harness.blockCookedArtifactRead();
    const previousProxyApply = harness.getState().proxyApply;

    const oldApply = harness.audit.applyCookedPacAndPersist({});
    await cookedArtifactRead.started;

    await harness.context.mv3State.setCurrentPacProvider('onlyOwnSites');
    cookedArtifactRead.release();

    const result = await oldApply;

    expectStaleWithoutProxyWrite(harness, result);
    expect(harness.getState().currentPacProviderKey).to.equal('onlyOwnSites');
    expect(harness.getState().proxyApply).to.deep.equal(previousProxyApply);
    const popupState = await harness.callRpc('getPopupState', {
      tabUrl: 'https://audit.example/',
    });
    expect(popupState.proxyApplyStatus).to.equal('applied');
    expect(harness.counts.actionCalls).to.equal(0);
  });

  it('does not apply an old provider PAC when selection changes during download', async () => {
    const harness = await createRuntimeHarness();
    harness.setDownloadResult(harness.createDownloadResult(CHANGED_RAW_PAC));
    const download = harness.blockPacDownload();

    const pipeline = harness.audit.executePeriodicUpdatePipeline({
      trigger: 'freshness-test',
      applyIfSafe: true,
    });
    await download.started;
    await harness.callRpc('setCurrentPacProvider', {
      providerKey: 'onlyOwnSites',
    });
    download.release();

    const result = await pipeline;

    expect(result).to.include({ok: false, status: 'skipped'});
    expect(result.error.code).to.equal('PAC_APPLY_STALE');
    expect(harness.counts.proxySettingsWrites).to.equal(0);
    expect(harness.getState().currentPacProviderKey).to.equal('onlyOwnSites');
  });

  it('does not apply a cooked PAC after modifiers change during cooking', async () => {
    const harness = await createRuntimeHarness();
    harness.setDownloadResult(harness.createDownloadResult(CHANGED_RAW_PAC));
    const cook = harness.blockPacCook();

    const pipeline = harness.audit.executePeriodicUpdatePipeline({
      trigger: 'freshness-test',
      applyIfSafe: true,
    });
    await cook.started;
    await harness.callRpc('setPacMods', {
      pacMods: createRpcPacMods(harness, {
        torBrowser: {enabled: false},
      }),
    });
    cook.release();

    const result = await pipeline;

    expect(result).to.include({ok: false, status: 'skipped'});
    expect(result.error.code).to.equal('PAC_APPLY_STALE');
    expect(harness.counts.proxySettingsWrites).to.equal(0);
  });

  it('lets proxy clear supersede an apply paused immediately before set', async () => {
    const harness = await createRuntimeHarness();
    harness.resetCounts();
    const proxyControlRead = harness.blockProxySettingsRead(2);

    const oldApply = harness.audit.applyCookedPacAndPersist({});
    await proxyControlRead.started;
    const clear = harness.audit.clearProxyAndPersist();
    proxyControlRead.release();

    const [applyResult, clearResult] = await Promise.all([oldApply, clear]);

    expectStaleWithoutProxyWrite(harness, applyResult);
    expect(clearResult).to.include({ok: true, status: 'cleared'});
    expect(harness.counts.proxySettingsClears).to.equal(1);
    expect(harness.getState().proxyApply.status).to.equal('cleared');
  });

  it('lets clear win while an old settings.set callback is pending', async () => {
    const harness = await createRuntimeHarness();
    harness.resetCounts();
    const setCallback = harness.blockProxySettingsSetCallback();

    const oldApply = harness.audit.applyCookedPacAndPersist({});
    await setCallback.started;
    const clear = harness.audit.clearProxyAndPersist();
    setCallback.release();

    const [applyResult, clearResult] = await Promise.all([oldApply, clear]);

    expect(applyResult).to.include({ok: false, status: 'stale'});
    expect(clearResult).to.include({ok: true, status: 'cleared'});
    expect(harness.counts.proxySettingsWrites).to.equal(1);
    expect(harness.counts.proxySettingsClears).to.equal(1);
    expect(harness.getState().proxyApply.status).to.equal('cleared');
    expect(harness.getProxyDetails().value.mode).to.equal('direct');
  });

  it('applies only the newer PAC when an older apply finishes preparation later', async () => {
    const harness = await createRuntimeHarness();
    harness.resetCounts();
    const oldArtifactRead = harness.blockCookedArtifactRead();

    const oldApply = harness.audit.applyCookedPacAndPersist({});
    await oldArtifactRead.started;
    const newCook = await harness.installPacVersion({
      rawPacData: CHANGED_RAW_PAC,
    });
    const newApply = harness.audit.applyCookedPacAndPersist({});
    oldArtifactRead.release();

    const [oldResult, newResult] = await Promise.all([oldApply, newApply]);

    expect(oldResult).to.include({ok: false, status: 'stale'});
    expect(newResult).to.include({ok: true, status: 'applied'});
    expect(harness.counts.proxySettingsWrites).to.equal(1);
    expect(harness.getProxySettingsSetValues()[0].pacScript.data)
        .to.equal(newCook.cookedPacData);
    expect(harness.getState().proxyApply).to.include({
      status: 'applied',
      cookedPacSha256: newCook.cookedPacSha256,
    });
  });

  it('rejects an old set callback after a newer apply is requested', async () => {
    const harness = await createRuntimeHarness();
    harness.resetCounts();
    const oldSetCallback = harness.blockProxySettingsSetCallback();

    const oldApply = harness.audit.applyCookedPacAndPersist({});
    await oldSetCallback.started;
    const newCook = await harness.installPacVersion({
      rawPacData: CHANGED_RAW_PAC,
    });
    const newApply = harness.audit.applyCookedPacAndPersist({});
    oldSetCallback.release();

    const [oldResult, newResult] = await Promise.all([oldApply, newApply]);

    expect(oldResult).to.include({ok: false, status: 'stale'});
    expect(newResult).to.include({ok: true, status: 'applied'});
    expect(harness.counts.proxySettingsWrites).to.equal(2);
    expect(harness.getState().proxyApply).to.include({
      status: 'applied',
      cookedPacSha256: newCook.cookedPacSha256,
    });
    expect(harness.getProxySettingsSetValues()[1].pacScript.data)
        .to.equal(newCook.cookedPacData);
  });

  it('blocks external proxy takeover at the final control read', async () => {
    const harness = await createRuntimeHarness();
    harness.resetCounts();
    const proxyControlRead = harness.blockProxySettingsRead(2);

    const apply = harness.audit.applyCookedPacAndPersist({});
    await proxyControlRead.started;
    harness.setProxyDetails({
      levelOfControl: 'controlled_by_other_extensions',
      value: {mode: 'direct'},
    });
    proxyControlRead.release();

    const result = await apply;

    expect(result).to.include({ok: false, status: 'error'});
    expect(result.error.code).to.equal('PROXY_NOT_CONTROLLABLE');
    expect(harness.counts.proxySettingsWrites).to.equal(0);
    expect(harness.getState().proxyApply.status).to.equal('error');
  });

  it('records takeover during a pending set safely and later recovers', async () => {
    const harness = await createRuntimeHarness();
    harness.resetCounts();
    const setCallback = harness.blockProxySettingsSetCallback();

    const apply = harness.audit.applyCookedPacAndPersist({});
    await setCallback.started;
    harness.setProxyDetails({
      levelOfControl: 'controlled_by_other_extensions',
      value: {mode: 'direct'},
    });
    setCallback.release();

    const takeoverResult = await apply;

    expect(takeoverResult).to.include({ok: false, status: 'error'});
    expect(takeoverResult.error.code).to.equal('PROXY_CONTROL_LOST');
    expect(harness.getState().proxyControl).to.include({
      controlledByThisExtension: false,
      canControl: false,
    });
    expect(harness.getState().proxyApply).to.include({
      status: 'error',
      levelOfControl: 'controlled_by_other_extensions',
    });

    harness.setProxyDetails({
      levelOfControl: 'controllable_by_this_extension',
      value: {mode: 'direct'},
    });
    const recovered = await harness.audit.applyCookedPacAndPersist({});

    expect(recovered).to.include({ok: true, status: 'applied'});
    expect(harness.getState().proxyApply.status).to.equal('applied');
    expect(harness.counts.proxySettingsWrites).to.equal(2);
  });

  it('persists deferred Clear without touching another extension', async () => {
    const harness = await createRuntimeHarness();
    harness.setProxyDetails({
      levelOfControl: 'controlled_by_other_extensions',
      value: {mode: 'fixed_servers'},
    });
    harness.resetCounts();

    const result = await harness.callRpc('clearProxy');

    expect(result).to.include({
      ok: true,
      status: 'cleared',
      cleanupStatus: 'deferred',
    });
    expect(harness.getState().proxyApply).to.include({
      status: 'cleared',
      levelOfControl: 'controlled_by_other_extensions',
    });
    expect(harness.getState().proxyApply.clearedAt).to.be.a('number');
    expect(harness.counts.proxySettingsWrites).to.equal(0);
    expect(harness.counts.proxySettingsClears).to.equal(0);
    expect(harness.getProxyDetails()).to.deep.equal({
      levelOfControl: 'controlled_by_other_extensions',
      value: {mode: 'fixed_servers'},
    });
  });

  it('persists deferred Clear without touching policy control', async () => {
    const harness = await createRuntimeHarness();
    harness.setProxyDetails({
      levelOfControl: 'not_controllable',
      value: {mode: 'fixed_servers'},
    });
    harness.resetCounts();

    const result = await harness.callRpc('clearProxy');

    expect(result).to.include({
      ok: true,
      status: 'cleared',
      cleanupStatus: 'deferred',
    });
    expect(harness.getState().proxyApply.status).to.equal('cleared');
    expect(harness.counts.proxySettingsWrites).to.equal(0);
    expect(harness.counts.proxySettingsClears).to.equal(0);
    expect(harness.getProxyDetails().levelOfControl).to.equal('not_controllable');
  });

  it('clears a resurfaced PAC exactly once after ownership release', async () => {
    const harness = await createRuntimeHarness();
    harness.setProxyDetails({
      levelOfControl: 'controlled_by_other_extensions',
      value: {mode: 'fixed_servers'},
    });
    await harness.callRpc('clearProxy');
    harness.resetCounts();

    await harness.changeProxyDetails({
      levelOfControl: 'controlled_by_this_extension',
      value: {
        mode: 'pac_script',
        pacScript: {data: 'resurfaced PAC', mandatory: false},
      },
    });

    expect(harness.counts.proxySettingsWrites).to.equal(0);
    expect(harness.counts.proxySettingsClears).to.equal(1);
    expect(harness.getProxyDetails().value.mode).to.equal('direct');
    expect(harness.getState().proxyApply).to.include({
      status: 'cleared',
      error: null,
    });
  });

  it('catches ownership release during the durable Clear commit', async () => {
    let ifReleaseOnClear = false;
    const harness = await createRuntimeHarness({
      onLocalStorageSet(values, proxy) {
        if (
          ifReleaseOnClear &&
          values.mv3State &&
          values.mv3State.proxyApply.status === 'cleared'
        ) {
          ifReleaseOnClear = false;
          proxy.setProxyDetails({
            levelOfControl: 'controlled_by_this_extension',
            value: {
              mode: 'pac_script',
              pacScript: {data: 'resurfaced PAC', mandatory: false},
            },
          });
        }
      },
    });
    harness.setProxyDetails({
      levelOfControl: 'controlled_by_other_extensions',
      value: {mode: 'fixed_servers'},
    });
    harness.resetCounts();
    ifReleaseOnClear = true;

    const result = await harness.callRpc('clearProxy');

    expect(result).to.include({
      ok: true,
      status: 'cleared',
      cleanupStatus: 'complete',
    });
    expect(harness.counts.proxySettingsClears).to.equal(1);
    expect(harness.getProxyDetails().value.mode).to.equal('direct');
  });

  it('keeps durable Clear after proxy ownership reads fail', async () => {
    const harness = await createRuntimeHarness();
    harness.resetCounts();
    harness.failNextProxySettingsRead('Synthetic proxy read rejection.');

    const result = await harness.callRpc('clearProxy');

    expect(result).to.include({
      ok: false,
      status: 'error',
      cleanupStatus: 'pending',
    });
    expect(result.error.code).to.equal('PROXY_READ_FAILED');
    expect(harness.getState().proxyApply.status).to.equal('cleared');
    expect(harness.getState().proxyApply.error.code)
        .to.equal(result.error.code);
    expect(harness.counts.proxySettingsClears).to.equal(0);
  });

  it('keeps durable Clear after settings.clear rejects', async () => {
    const harness = await createRuntimeHarness();
    harness.resetCounts();
    harness.failNextProxySettingsClear('Synthetic proxy clear rejection.');

    const result = await harness.callRpc('clearProxy');

    expect(result).to.include({
      ok: false,
      status: 'error',
      cleanupStatus: 'pending',
    });
    expect(result.error.code).to.equal('PROXY_CLEAR_FAILED');
    expect(harness.getState().proxyApply.status).to.equal('cleared');
    expect(harness.getState().proxyApply.error.code)
        .to.equal(result.error.code);
    expect(harness.counts.proxySettingsClears).to.equal(1);
    expect(harness.getProxyDetails().value.mode).to.equal('pac_script');
  });

  it('accepts deferred Clear when ownership changes before clear', async () => {
    const harness = await createRuntimeHarness();
    harness.resetCounts();
    const ownershipCheck = harness.blockProxySettingsRead(2);

    const clear = harness.callRpc('clearProxy');
    await ownershipCheck.started;
    harness.setProxyDetails({
      levelOfControl: 'controlled_by_other_extensions',
      value: {mode: 'fixed_servers'},
    });
    ownershipCheck.release();
    const result = await clear;

    expect(result).to.include({
      ok: true,
      status: 'cleared',
      cleanupStatus: 'deferred',
    });
    expect(harness.getState().proxyApply.status).to.equal('cleared');
    expect(harness.counts.proxySettingsWrites).to.equal(0);
    expect(harness.counts.proxySettingsClears).to.equal(0);
    expect(harness.getProxyDetails().levelOfControl)
        .to.equal('controlled_by_other_extensions');
  });

  it('lets a newer Apply supersede stale passive Clear cleanup', async () => {
    const harness = await createRuntimeHarness();
    harness.setProxyDetails({
      levelOfControl: 'controlled_by_other_extensions',
      value: {mode: 'fixed_servers'},
    });
    await harness.callRpc('clearProxy');
    harness.setProxyDetails({
      levelOfControl: 'controlled_by_this_extension',
      value: {
        mode: 'pac_script',
        pacScript: {data: 'resurfaced PAC', mandatory: false},
      },
    });
    harness.resetCounts();
    const proxyControlRead = harness.blockProxySettingsRead(2);

    const passiveCleanup = harness.audit.handleProxySettingsChanged();
    await proxyControlRead.started;
    const apply = harness.audit.applyCookedPacAndPersist({});
    proxyControlRead.release();
    const [, applyResult] = await Promise.all([
      passiveCleanup,
      apply,
    ]);

    expect(applyResult).to.include({ok: true, status: 'applied'});
    expect(harness.counts.proxySettingsClears).to.equal(0);
    expect(harness.counts.proxySettingsWrites).to.equal(1);
    expect(harness.getState().proxyApply.status).to.equal('applied');
    expect(harness.getProxyDetails().value.mode).to.equal('pac_script');
  });

  it('rejects apply when a newer raw artifact becomes current before set', async () => {
    const harness = await createRuntimeHarness();
    harness.resetCounts();
    const proxyControlRead = harness.blockProxySettingsRead(2);

    const apply = harness.audit.applyCookedPacAndPersist({});
    await proxyControlRead.started;
    harness.setDownloadResult(harness.createDownloadResult(CHANGED_RAW_PAC));
    const download = await harness.audit.downloadPacAndPersist({});
    expect(download).to.include({ok: true, status: 'success'});
    proxyControlRead.release();

    const result = await apply;

    expectStaleWithoutProxyWrite(harness, result);
    expect(harness.getState().pacCache.rawPacSha256)
        .to.equal(download.pacCache.rawPacSha256);
  });

  it('rejects apply when the cooked cache is cleared before set', async () => {
    const harness = await createRuntimeHarness();
    harness.resetCounts();
    const artifactRead = harness.blockCookedArtifactRead();

    const apply = harness.audit.applyCookedPacAndPersist({});
    await artifactRead.started;
    await harness.audit.clearCookedPacCacheAndArtifacts();
    artifactRead.release();

    const result = await apply;

    expectStaleWithoutProxyWrite(harness, result);
    expect(harness.getState().cookedPacCache.cookedPacSha256).to.equal(null);
  });

  it('lets state reset invalidate an apply without restoring old status', async () => {
    const harness = await createRuntimeHarness();
    harness.resetCounts();
    const proxyControlRead = harness.blockProxySettingsRead(2);

    const apply = harness.audit.applyCookedPacAndPersist({});
    await proxyControlRead.started;
    await harness.audit.RPC_METHODS.resetMv3State();
    proxyControlRead.release();

    const result = await apply;

    expectStaleWithoutProxyWrite(harness, result);
    expect(harness.getState().currentPacProviderKey).to.equal(null);
    expect(harness.getState().proxyApply.status).to.equal('idle');
  });

  it('does not invalidate apply for language or notification changes', async () => {
    const harness = await createRuntimeHarness();
    harness.resetCounts();
    const cookedArtifactRead = harness.blockCookedArtifactRead();

    const apply = harness.audit.applyCookedPacAndPersist({});
    await cookedArtifactRead.started;
    await harness.callRpc('setUiLanguage', {language: 'ru'});
    await harness.callRpc('setNotificationPrefs', {
      prefs: {pacError: false},
    });
    cookedArtifactRead.release();

    const result = await apply;

    expect(result).to.include({ok: true, status: 'applied'});
    expect(harness.counts.proxySettingsWrites).to.equal(1);
    expect(harness.getState().uiLanguage).to.equal('ru');
    expect(harness.getState().notificationPrefs.pacError).to.equal(false);
  });

  it('excludes credential contents from freshness and stale responses', async () => {
    const originalSecret = ['original', 'freshness', 'fixture'].join('-');
    const replacementSecret = ['replacement', 'freshness', 'fixture'].join('-');
    const harness = await createRuntimeHarness({
      pacMods: {
        ownProxies: [{
          enabled: true,
          type: 'HTTPS',
          host: 'proxy.example',
          port: 8443,
          username: 'first-user',
          password: originalSecret,
        }],
        torBrowser: {enabled: true},
      },
    });
    harness.resetCounts();
    const artifactRead = harness.blockCookedArtifactRead();
    const fingerprintBefore = harness.audit.createPacApplyFingerprint(
        harness.getState(),
    );

    const apply = harness.audit.applyCookedPacAndPersist({});
    await artifactRead.started;
    const model = await harness.callRpc('getPacMods');
    model.ownProxies[0].username = 'second-user';
    model.ownProxies[0].password = replacementSecret;
    delete model.ownProxies[0].credentialRef;
    delete model.ownProxies[0].hasCredentials;
    delete model.ownProxies[0].hasPassword;
    await harness.callRpc('setPacMods', {pacMods: model});
    const removalModel = await harness.callRpc('getPacMods');
    removalModel.ownProxies[0].password = '';
    delete removalModel.ownProxies[0].credentialRef;
    delete removalModel.ownProxies[0].hasCredentials;
    delete removalModel.ownProxies[0].hasPassword;
    await harness.callRpc('setPacMods', {pacMods: removalModel});
    const fingerprintAfter = harness.audit.createPacApplyFingerprint(
        harness.getState(),
    );
    artifactRead.release();

    const result = await apply;
    const serializedFingerprints = JSON.stringify([
      fingerprintBefore,
      fingerprintAfter,
    ]);

    expect(result).to.include({ok: false, status: 'stale'});
    expect(fingerprintAfter.savedRevision).to.be.greaterThan(fingerprintBefore.savedRevision);
    expect(serializedFingerprints.includes(originalSecret)).to.equal(false);
    expect(serializedFingerprints.includes(replacementSecret)).to.equal(false);
    expect(serializedFingerprints.includes('first-user')).to.equal(false);
    expect(serializedFingerprints.includes('second-user')).to.equal(false);
    expect(harness.getState().pacMods.ownProxies[0].password).to.equal('');
  });

  it('rejects a stale exact revision even for note-only Saved changes', async () => {
    const harness = await createRuntimeHarness({
      pacMods: {
        ownProxies: [{
          enabled: true,
          type: 'HTTPS',
          host: 'proxy.example',
          port: 8443,
          note: 'before proxy note',
        }],
        whitelist: [{
          pattern: 'whitelist.example',
          enabled: true,
          note: 'before whitelist note',
        }],
        rules: [{
          pattern: 'rule.example',
          action: 'DIRECT',
          enabled: true,
          note: 'before rule note',
        }],
        torBrowser: {enabled: true},
      },
    });
    harness.resetCounts();
    const artifactRead = harness.blockCookedArtifactRead();
    const fingerprintBefore = harness.audit.createPacApplyFingerprint(
        harness.getState(),
    );

    const apply = harness.audit.applyCookedPacAndPersist({});
    await artifactRead.started;
    const model = await harness.callRpc('getPacMods');
    model.ownProxies[0].note = 'after proxy note';
    model.whitelist[0].note = 'after whitelist note';
    model.rules[0].note = 'after rule note';
    await harness.callRpc('setPacMods', {pacMods: model});
    const fingerprintAfter = harness.audit.createPacApplyFingerprint(
        harness.getState(),
    );
    artifactRead.release();

    const result = await apply;

    expect(result).to.include({ok: false, status: 'stale'});
    expect(fingerprintAfter.savedRevision).to.be.greaterThan(fingerprintBefore.savedRevision);
    expect(harness.counts.proxySettingsWrites).to.equal(0);
  });

  it('coalesces identical concurrent applies into one current write', async () => {
    const harness = await createRuntimeHarness();
    harness.resetCounts();
    const artifactRead = harness.blockCookedArtifactRead();

    const first = harness.audit.applyCookedPacAndPersist({});
    await artifactRead.started;
    const second = harness.audit.applyCookedPacAndPersist({});
    artifactRead.release();

    const [firstResult, secondResult] = await Promise.all([first, second]);

    expect(firstResult).to.include({ok: false, status: 'stale'});
    expect(secondResult).to.include({ok: true, status: 'applied'});
    expect(harness.counts.proxySettingsWrites).to.equal(1);
  });

  it('keeps two identical concurrent refreshes conflict-free', async () => {
    const harness = await createRuntimeHarness();
    harness.resetCounts();
    const download = harness.blockPacDownload();

    const first = harness.audit.executePeriodicUpdatePipeline({
      trigger: 'first-identical-refresh',
      applyIfSafe: true,
    });
    await download.started;
    const second = harness.audit.executePeriodicUpdatePipeline({
      trigger: 'second-identical-refresh',
      applyIfSafe: true,
    });
    download.release();

    const results = await Promise.all([first, second]);

    expect(results[0]).to.include({ok: false, status: 'skipped'});
    expect(results[0].error.code).to.equal('PAC_APPLY_STALE');
    expect(results[1]).to.include({
      ok: true,
      cookStatus: 'not_modified',
    });
    expect(results[1].autoApply).to.include({
      status: 'unchanged',
      applied: false,
    });
    expect(harness.counts.proxySettingsWrites).to.equal(0);
    expect(harness.counts.pacCooks).to.equal(0);
  });

  it('allows a valid apply after a stale operation', async () => {
    const harness = await createRuntimeHarness();
    harness.resetCounts();
    const artifactRead = harness.blockCookedArtifactRead();

    const staleApply = harness.audit.applyCookedPacAndPersist({});
    await artifactRead.started;
    await harness.context.mv3State.setCurrentPacProvider('onlyOwnSites');
    artifactRead.release();
    expectStaleWithoutProxyWrite(harness, await staleApply);

    await harness.context.mv3State.setCurrentPacProvider('Антизапрет');
    const validApply = await harness.audit.applyCookedPacAndPersist({});

    expect(validApply).to.include({ok: true, status: 'applied'});
    expect(harness.counts.proxySettingsWrites).to.equal(1);
  });

  it('continues the apply queue after settings.set rejects', async () => {
    const harness = await createRuntimeHarness();
    harness.resetCounts();
    harness.failNextProxySettingsSet('Synthetic proxy set rejection.');

    const failed = await harness.audit.applyCookedPacAndPersist({});
    const recovered = await harness.audit.applyCookedPacAndPersist({});

    expect(failed).to.include({ok: false, status: 'error'});
    expect(failed.error.code).to.equal('PROXY_SET_FAILED');
    expect(recovered).to.include({ok: true, status: 'applied'});
    expect(harness.counts.proxySettingsWrites).to.equal(2);
    expect(harness.getState().proxyApply.status).to.equal('applied');
  });

  it('reconstructs freshness from durable state after worker restart', async () => {
    const firstWorker = await createRuntimeHarness();
    await firstWorker.audit.applyCookedPacAndPersist({});
    const durableState = firstWorker.getState();

    const restartedWorker = await createRuntimeHarness({
      initialState: durableState,
    });
    restartedWorker.resetCounts();
    const result = await restartedWorker.audit.applyCookedPacAndPersist({});

    expect(result).to.include({ok: true, status: 'applied'});
    expect(restartedWorker.counts.proxySettingsWrites).to.equal(1);
    expect(restartedWorker.getState().proxyApply.cookedPacSha256)
        .to.equal(durableState.cookedPacCache.cookedPacSha256);
  });

  it('keeps a pre-restart workflow stale after a durable clear', async () => {
    const firstWorker = await createRuntimeHarness();
    const oldWorkflow = await firstWorker.audit.beginPacWorkflow();
    const durableState = firstWorker.getState();

    const restartedWorker = await createRuntimeHarness({
      initialState: durableState,
    });
    restartedWorker.resetCounts();
    const clear = await restartedWorker.audit.clearProxyAndPersist();
    const stale = await restartedWorker.audit.applyCookedPacAndPersist(
        {},
        oldWorkflow,
    );
    const fresh = await restartedWorker.audit.applyCookedPacAndPersist({});

    expect(clear).to.include({ok: true, status: 'cleared'});
    expect(stale).to.include({ok: false, status: 'stale'});
    expect(fresh).to.include({ok: true, status: 'applied'});
    expect(restartedWorker.counts.proxySettingsClears).to.equal(1);
    expect(restartedWorker.counts.proxySettingsWrites).to.equal(1);
  });
});
