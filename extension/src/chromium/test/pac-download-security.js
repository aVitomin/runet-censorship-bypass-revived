'use strict';


const Chai = require('chai');
const Fs = require('fs');
const Mocha = require('mocha');
const Path = require('path');
const Vm = require('vm');
const {loadBackgroundModules} = require('./background-modules');
const {createRuntimeHarness, RAW_PAC} = require('./runtime-performance-harness');
const {createAdapter} = require('../../shared/site-resources');

const PAC_TEXT = 'function FindProxyForURL() { return "DIRECT"; }';
const ANTICENSORITY = 'Антицензорити';
const SERVICE_WORKER_SOURCE = Fs.readFileSync(
    Path.resolve(__dirname, '..', 'background', 'service-worker.js'),
    'utf8',
);

Mocha.describe('Chromium PAC metadata privacy', function() {

  const marker = 'synthetic-private-pac-metadata';
  const sourceUrl = `https://origin.example/proxy.pac?password=${marker}-source`;
  const finalUrl = `https://redirect.example/proxy.pac?key=${marker}-redirect`;
  const etag = `"${marker}-etag"`;
  const lastModified = `${marker}-last-modified`;

  function expectPrivate(value, context) {
    Chai.expect(JSON.stringify(value).includes(marker), context).to.equal(false);
  }

  for (const scenario of ['200', '304', 'http_error', 'store_failed']) {
    Mocha.it(`minimizes PAC metadata after ${scenario}`, async function() {

      const harness = await createRuntimeHarness();
      const messages = [];
      harness.chromeApi.notifications.create = (id, message, callback) => {
        messages.push(message);
        callback(id);
      };
      const added = await harness.callRpc('addCustomPacProvider', {
        label: 'Synthetic custom provider',
        urls: [sourceUrl],
      });
      const {key} = added.provider;
      const success = Object.assign(harness.createDownloadResult(RAW_PAC), {
        providerKey: key,
        url: sourceUrl,
        finalUrl,
        etag,
        lastModified,
      });
      let download = success;
      if (scenario === '304') {
        harness.setDownloadResult(success);
        const first = await harness.callRpc('downloadPac', {providerKey: key});
        Chai.expect(first.ok).to.equal(true);
        download = {
          ok: true, status: 'not_modified', providerKey: key,
          url: sourceUrl, finalUrl, etag, lastModified, httpStatus: 304,
        };
      } else if (scenario === 'http_error') {
        download = {
          ok: false, status: 'error', providerKey: key,
          url: sourceUrl, finalUrl, etag, lastModified, httpStatus: 503,
          error: {
            code: 'PAC_DOWNLOAD_FAILED',
            message: 'PAC download failed with HTTP 503.',
            details: {httpStatus: 503, url: finalUrl},
          },
        };
      } else if (scenario === 'store_failed') {
        harness.context.mv3PacArtifacts = Object.assign({}, harness.context.mv3PacArtifacts, {
          async putRawPacArtifact() {
            throw Error(`Synthetic storage failure for ${finalUrl}`);
          },
        });
      }
      harness.setDownloadResult(download);
      const result = await harness.callRpc('downloadPac', {providerKey: key});
      const succeeded = scenario === '200' || scenario === '304';
      Chai.expect(result.ok).to.equal(succeeded);
      Chai.expect(result.status).to.equal(succeeded ? download.status : 'error');
      if (!succeeded) {
        Chai.expect(result.error.code).to.equal(scenario === 'http_error' ?
          'PAC_DOWNLOAD_FAILED' : 'PAC_ARTIFACT_STORE_FAILED');
      }
      expectPrivate(harness.getState().pacDownload, 'persisted PAC download history');
      expectPrivate(result, 'download response');
      expectPrivate(added, 'provider mutation response');
      expectPrivate(await harness.callRpc('getState'), 'ordinary state');
      expectPrivate(await harness.callRpc('getPacProviders'), 'provider registry');
      expectPrivate(await harness.callRpc('getPacDownloadState'), 'download history RPC');
      expectPrivate(await harness.callRpc('getPacCache'), 'cache RPC');
      expectPrivate(await harness.callRpc('exportConfiguration'), 'ordinary export');
      expectPrivate(await harness.callRpc('exportConfiguration', {support: true}), 'support export');
      expectPrivate(messages, 'notification messages');
      Chai.expect(messages.length > 0).to.equal(!succeeded);
      const adapter = createAdapter({
        family: 'chromium',
        async rpc(method) {
          const response = await harness.callRpc(method);
          expectPrivate(response, 'Site Resources response');
          return response;
        },
      });
      await adapter.read();
      if (succeeded) {
        const internalCache = harness.getState().pacCache;
        Chai.expect(internalCache).to.include({url: sourceUrl, etag, lastModified});
        Chai.expect(result.pacCache.rawPacSha256).to.equal(success.sha256);
      }

    });
  }

  Mocha.it('projects legacy PAC history and limits URL reads to the options editor', async function() {
    const harness = await createRuntimeHarness({initialState: {
      pacDownload: {
        status: 'success', url: finalUrl, etag, lastModified,
        error: {code: 'PAC_DOWNLOAD_FAILED', message: finalUrl, details: {url: finalUrl}},
      },
      pacCache: {
        url: sourceUrl, lastModified, etag, providerDefinitionSha256: marker,
      },
    }});
    const added = await harness.callRpc('addCustomPacProvider', {
      label: 'Synthetic editor source', urls: [sourceUrl],
    });
    const state = await harness.callRpc('getState');
    expectPrivate(state, 'legacy options state');
    expectPrivate(await harness.callRpc('getPacDownloadState'), 'legacy history RPC');
    expectPrivate(await harness.callRpc('getPacCache'), 'legacy cache RPC');
    const key = added.provider.key;
    Chai.expect(state.providers.find((provider) => provider.key === key).urlCount).to.equal(1);

    const runtime = harness.chromeApi.runtime;
    const readFromPage = (page) => new Promise((resolve) => {
      harness.events.message.dispatch(
          {v: 1, method: 'getCustomPacProviderEditor', params: {key}},
          {id: runtime.id, url: runtime.getURL(page)},
          resolve,
      );
    });
    harness.resetCounts();
    for (const page of ['pages/resources/index.html', 'pages/popup/index.html']) {
      const denied = await readFromPage(page);
      Chai.expect(denied.ok).to.equal(false);
      expectPrivate(denied, 'unrelated page editor request');
    }
    const editor = await readFromPage('pages/options/index.html#routing-sources');
    Chai.expect(editor.ok).to.equal(true);
    Chai.expect(editor.result.urls).to.deep.equal([sourceUrl]);
    Chai.expect(harness.counts.pacDownloads).to.equal(0);
  });

});

function builtinSample(key) {
  const declaration = 'function FindProxyForURL(url, host) {\n  return "DIRECT";\n}';
  if (key === 'Антизапрет') {
    return [
      '// ProstoVPN.AntiZapret PAC-host File',
      'domains = {"test":{3:3}};',
      'var d_ipaddr = "1".split(" ");',
      'var special = [["192.0.2.0", "255.255.255.0"]];',
      'var domains_lzp = "bad";',
      'var mask_lzp = "!==";',
      'var patterns = {\'!A\': \'foo\'};',
      'var patterns = {\'AA\': \'!\'};',
      '  fbtw = ["known.test"];',
      'if (/\\.(co)\\.[^.]+$/.test(host)) {}',
      declaration,
    ].join('\n');
  }
  const source = global.rucbAnticensoritySource;
  return [
    '// Updated: 2025-11-11 08:10:04 +0000',
    `const CUSTOM_PROXIES = '${source.EXPECTED_CUSTOM_PROXIES.join('; ')}';`,
    `const TOR_PROXIES = '${source.EXPECTED_TOR_PROXIES.join('; ')}';`,
    'const inputs = {"IPS":{},"HOSTNAMES":{"12":"beta.example"},"MASKED_SUBNETS":[]};',
    'const maskedAddrMaskAddrPairs = inputs.MASKED_SUBNETS;',
    declaration,
  ].join('\n');
}

function datedAnticensorityFixture(day, host = 'beta.example') {
  return builtinSample(ANTICENSORITY)
      .replace('2025-11-11', '2025-11-' + day)
      .replace('beta.example', host)
      .replace('return "DIRECT";',
          'return host === inputs.HOSTNAMES["12"] ? "PROXY fixture.test:8080" : "DIRECT";');
}

async function setupAnticensorityRefresh() {
  loadBackgroundModules();
  const urls = global.mv3Providers.getProviderByKey(ANTICENSORITY).urls;
  let replies = [];
  let requests = [];
  const h = await createRuntimeHarness({realDownloader: true, initialState: {},
    initialProxyDetails: {levelOfControl: 'controllable_by_this_extension', value: {mode: 'system'}},
    async fetch(url, options) {
      const expected = replies.shift();
      Chai.expect(urls.indexOf(url)).to.equal(expected.endpoint);
      requests.push(options.headers || {});
      return createResponse(url, {
        status: expected.status || 200,
        body: datedAnticensorityFixture(expected.day || '11', expected.host),
        headers: {ETag: '"fixture-' + expected.day + '"'},
      });
    }});
  Object.assign(h.context, {Uint8Array, JSON});
  await h.callRpc('setCurrentPacProvider', {providerKey: ANTICENSORITY});
  const run = async (method, params, responses) => {
    replies = responses.slice();
    requests = [];
    const result = await h.callRpc(method, params);
    Chai.expect(replies.length).to.equal(0);
    return result;
  };
  const initial = await h.callRpc('getConfigurationStatus');
  const applied = await run('applySavedConfiguration', {
    expectedRevision: initial.savedRevision, expectedEffectiveId: initial.effectiveId,
  }, [{endpoint: 0, day: '11'}]);
  Chai.expect(applied.ok).to.equal(true);
  return {h, run, getRequests: () => requests};
}

Mocha.describe('Chromium Anticensority source revisions', function() {
  const timestamp = (day) => Date.parse('2025-11-' + day + 'T08:10:04Z');

  Mocha.it('rejects older primary and mirror, then admits a newer mirror and its 304',
      async function() {
        const {h, run, getRequests} = await setupAnticensorityRefresh();
        const update = (...responses) => run('runPeriodicUpdateNow', {applyIfSafe: true}, responses);

        const prior = h.getState().pacCache;
        const effective = await h.context.mv3Effective.current();
        const writes = h.counts.proxySettingsWrites;
        for (const responses of [
          [{endpoint: 0, day: '10', host: 'zeta.example'}, {endpoint: 1, status: 503}],
          [{endpoint: 0, status: 503}, {endpoint: 1, day: '10', host: 'zeta.example'}],
        ]) {
          const result = await update(...responses);
          Chai.expect(result.error.code).to.equal('PAC_SOURCE_OLDER');
          Chai.expect(h.getState().pacCache).to.deep.equal(prior);
          Chai.expect((await h.context.mv3Effective.current()).id).to.equal(effective.id);
          Chai.expect(h.counts.proxySettingsWrites).to.equal(writes);
        }

        const unchanged = await update({endpoint: 0, status: 304, day: '11'});
        Chai.expect(unchanged.ok).to.equal(true);
        Chai.expect(getRequests()[0]['If-None-Match']).to.equal('"fixture-11"');
        Chai.expect(h.getState().pacCache).to.deep.equal(prior);
        Chai.expect(h.counts.proxySettingsWrites).to.equal(writes);

        const updated = await update({endpoint: 0, day: '10'}, {endpoint: 1, day: '12'});
        Chai.expect(updated.autoApply.applied).to.equal(true);
        const newer = h.getState().pacCache;
        Chai.expect(newer.sourceUpdatedAt).to.equal(timestamp('12'));
        Chai.expect(h.getState().anticensoritySourceFloor).to.equal(timestamp('12'));
        const sandbox = Vm.createContext({});
        // Only the PAC authored above is evaluated here.
        const config = h.getProxySettingsSetValues().at(-1);
        Vm.runInContext(config.pacScript.data, sandbox, {timeout: 1000});
        const resolveRoute = sandbox.FindProxyForURL;
        Chai.expect(resolveRoute('https://beta.example/', 'beta.example'))
            .to.equal('PROXY fixture.test:8080');

        const afterApply = h.counts.proxySettingsWrites;
        const mirror304 = await update({endpoint: 0, status: 503}, {endpoint: 1, status: 304, day: '12'});
        Chai.expect(mirror304.ok).to.equal(true);
        Chai.expect(getRequests()[1]['If-None-Match']).to.equal('"fixture-12"');
        Chai.expect(h.getState().pacCache).to.deep.equal(newer);
        Chai.expect(h.counts.proxySettingsWrites).to.equal(afterApply);
      });

  Mocha.it('keeps the floor while OFF, including force, cache removal and source selection',
      async function() {
        const {h, run, getRequests} = await setupAnticensorityRefresh();
        await h.callRpc('clearProxy');
        const writes = h.counts.proxySettingsWrites;
        const prior = h.getState().pacCache;
        const failed = await run('runPeriodicUpdateNow', {applyIfSafe: true},
            [{endpoint: 0, day: '10'}, {endpoint: 1, day: '09'}]);
        Chai.expect(failed.error.code).to.equal('PAC_SOURCE_OLDER');
        Chai.expect(h.getState().pacCache).to.deep.equal(prior);

        await h.callRpc('clearPacCache');
        await h.callRpc('setCurrentPacProvider', {providerKey: 'onlyOwnSites'});
        await h.callRpc('setCurrentPacProvider', {providerKey: ANTICENSORITY});
        Chai.expect(h.getState().anticensoritySourceFloor).to.equal(timestamp('11'));
        const stale = await run('downloadPac', {force: true},
            [{endpoint: 0, day: '10'}, {endpoint: 1, day: '09'}]);
        Chai.expect(stale.error.code).to.equal('PAC_SOURCE_OLDER');
        Chai.expect(getRequests()[0]['If-None-Match']).to.equal(undefined);

        const newer = await run('runPeriodicUpdateNow', {applyIfSafe: true},
            [{endpoint: 0, day: '12'}]);
        Chai.expect(newer.ok).to.equal(true);
        Chai.expect(h.getState().pacCache.sourceUpdatedAt).to.equal(timestamp('12'));
        Chai.expect(h.getState().anticensoritySourceFloor).to.equal(timestamp('12'));
        Chai.expect(h.getState().proxyApply.status).to.equal('cleared');
        Chai.expect(await h.context.mv3Effective.current()).to.equal(null);
        Chai.expect(h.counts.proxySettingsWrites).to.equal(writes);
        const restarted = await createRuntimeHarness({initialLocalStorage: h.getLocalStorage(),
          initialProxyDetails: h.getProxyDetails()});
        Chai.expect(restarted.getState().anticensoritySourceFloor).to.equal(timestamp('12'));
      });

  Mocha.it('does not recover a missing 304 artifact with an older body', async function() {
    const {h, run, getRequests} = await setupAnticensorityRefresh();
    const cache = h.getState().pacCache;
    await h.context.mv3PacArtifacts.deleteRawPacArtifact({
      providerKey: cache.providerKey, sha256: cache.rawPacSha256,
    });
    const writes = h.counts.proxySettingsWrites;
    const result = await run('runPeriodicUpdateNow', {applyIfSafe: true}, [
      {endpoint: 0, status: 304, day: '11'},
      {endpoint: 0, day: '10'},
      {endpoint: 1, day: '09'},
    ]);
    Chai.expect(getRequests()[0]['If-None-Match']).to.equal('"fixture-11"');
    Chai.expect(getRequests()[1]['If-None-Match']).to.equal(undefined);
    Chai.expect(result.error.code).to.equal('PAC_SOURCE_OLDER');
    Chai.expect(h.getState().pacCache).to.deep.equal(cache);
    Chai.expect(h.counts.proxySettingsWrites).to.equal(writes);
  });

  Mocha.it('rejects cached Apply and conditional reuse when Saved has an older revision', async function() {
    const {h, run, getRequests} = await setupAnticensorityRefresh();
    const old = h.getState();
    const updated = await run('runPeriodicUpdateNow', {applyIfSafe: true}, [{endpoint: 0, day: '12'}]);
    Chai.expect(updated.autoApply.applied).to.equal(true);
    const active = await h.context.mv3Effective.current();
    const writes = h.counts.proxySettingsWrites;
    // Simulate older on-disk Saved metadata, whose retrieval time is newer
    // than Effective but whose published source revision is not.
    const stale = Object.assign({}, old.pacCache, {fetchedAt: active.pacCache.fetchedAt + 1});
    await h.context.mv3State.saveStatePatch({pacCache: stale, cookedPacCache: old.cookedPacCache});
    const apply = await h.audit.applyCookedPacAndPersist({force: true});
    Chai.expect(apply.error.code).to.equal('PAC_SOURCE_OLDER');

    const response = await run('runPeriodicUpdateNow', {applyIfSafe: true}, [
      {endpoint: 0, status: 304, day: '11'},
      {endpoint: 1, day: '11'},
    ]);
    Chai.expect(getRequests()[0]['If-None-Match']).to.equal(undefined);
    Chai.expect(response.error.code).to.equal('PAC_SOURCE_OLDER');
    Chai.expect((await h.context.mv3Effective.current()).id).to.equal(active.id);
    Chai.expect(h.counts.proxySettingsWrites).to.equal(writes);
  });

  Mocha.it('records a legacy Effective date before removing its last reference', async function() {
    const {h} = await setupAnticensorityRefresh();
    await h.callRpc('setCurrentPacProvider', {providerKey: 'onlyOwnSites'});
    await h.callRpc('clearPacCache');
    const storage = h.getLocalStorage();
    delete storage.mv3State.anticensoritySourceFloor;
    const restart = async (initialLocalStorage = storage, proxyDetails = h.getProxyDetails()) => {
      const runtime = await createRuntimeHarness({
        initialLocalStorage, initialProxyDetails: proxyDetails, realDownloader: true,
        async fetch(url) {
          Chai.expect(url).to.equal(global.mv3Providers.getProviderByKey('onlyOwnSites').urls[0]);
          return createResponse(url, {body: PAC_TEXT});
        }});
      Object.assign(runtime.context, {Uint8Array, JSON});
      return runtime;
    };

    const replacement = await restart();
    const effective = replacement.context.mv3Effective;
    let floorAtCommit;
    let interruptedStorage;
    let switchedProxy;
    replacement.context.mv3Effective = Object.assign({}, effective, {
      async commit(candidate, refreshId) {
        interruptedStorage = replacement.getLocalStorage();
        switchedProxy = replacement.getProxyDetails();
        await effective.commit(candidate, refreshId);
        floorAtCommit = replacement.getLocalStorage().mv3State.anticensoritySourceFloor;
      },
    });
    const status = await replacement.callRpc('getConfigurationStatus');
    const applied = await replacement.callRpc('applySavedConfiguration', {
      expectedRevision: status.savedRevision, expectedEffectiveId: status.effectiveId,
    });
    Chai.expect(applied.ok, applied.error && applied.error.code).to.equal(true);
    Chai.expect(floorAtCommit).to.equal(timestamp('11'));

    // A worker can inherit a switching journal from before this migration.
    delete interruptedStorage.mv3State.anticensoritySourceFloor;
    delete interruptedStorage.mv3EffectiveConfigurations.anticensorityDate;
    const recovered = await restart(interruptedStorage, switchedProxy);
    const current = await recovered.callRpc('getConfigurationStatus');
    Chai.expect(current.active).to.equal(true);
    Chai.expect((await recovered.context.mv3Effective.current()).config.currentPacProviderKey)
        .to.equal('onlyOwnSites');
    Chai.expect(await recovered.context.mv3Effective.getAnticensoritySourceFloor()).to.equal(timestamp('11'));
    Chai.expect(recovered.getLocalStorage().mv3EffectiveConfigurations.records).to.have.lengthOf(1);

    const disabled = await restart();
    const cleared = await disabled.callRpc('clearProxy');
    Chai.expect(cleared.ok).to.equal(true);
    Chai.expect(disabled.getLocalStorage().mv3State.anticensoritySourceFloor).to.equal(timestamp('11'));
    Chai.expect(await disabled.context.mv3Effective.current()).to.equal(null);
  });

  Mocha.it('clears routing and rejects older source data after the legacy floor write fails', async function() {
    const {h} = await setupAnticensorityRefresh();
    await h.callRpc('setCurrentPacProvider', {providerKey: 'onlyOwnSites'});
    await h.callRpc('clearPacCache');
    const storage = h.getLocalStorage();
    delete storage.mv3State.anticensoritySourceFloor;
    delete storage.mv3EffectiveConfigurations.anticensorityDate;

    const urls = global.mv3Providers.getProviderByKey(ANTICENSORITY).urls;
    let replies = [];
    const restart = async (initialLocalStorage, initialProxyDetails) => {
      const runtime = await createRuntimeHarness({
        initialLocalStorage, initialProxyDetails, realDownloader: true,
        async fetch(url) {
          const expected = replies.shift();
          Chai.expect(urls.indexOf(url)).to.equal(expected.endpoint);
          return createResponse(url, {status: expected.status || 200,
            body: datedAnticensorityFixture(expected.day || '10')});
        }});
      Object.assign(runtime.context, {Uint8Array, JSON});
      return runtime;
    };
    const legacy = await restart(storage, h.getProxyDetails());
    const before = await legacy.context.mv3Effective.current();
    Chai.expect(before.pacCache.sourceUpdatedAt).to.equal(timestamp('11'));

    const local = legacy.chromeApi.storage.local;
    const set = local.set;
    let failures = 0;
    local.set = (values, callback) => {
      if (!values.mv3State || values.mv3State.anticensoritySourceFloor !== timestamp('11')) {
        return set(values, callback);
      }
      failures++;
      legacy.chromeApi.runtime.lastError = {message: 'Synthetic floor write failure'};
      try {
        callback();
      } finally {
        legacy.chromeApi.runtime.lastError = null;
      }
    };
    const cleared = await legacy.callRpc('clearProxy');
    Chai.expect(cleared.ok).to.equal(true);
    Chai.expect(cleared.cleanupStatus).to.equal('complete');
    Chai.expect(failures).to.equal(1);
    Chai.expect(legacy.getState().anticensoritySourceFloor).to.equal(0);
    const journal = legacy.getLocalStorage().mv3EffectiveConfigurations;
    Chai.expect(journal.anticensorityDate).to.equal(timestamp('11'));
    Chai.expect(journal.records).to.have.lengthOf(0);
    Chai.expect(journal.effectiveId).to.equal(null);
    Chai.expect(await legacy.context.mv3Effective.current()).to.equal(null);
    Chai.expect(legacy.getProxyDetails().levelOfControl).to.equal('controllable_by_this_extension');

    const off = await restart(legacy.getLocalStorage(), legacy.getProxyDetails());
    const update = async (method, params, responses) => {
      replies = responses.slice();
      return off.callRpc(method, params);
    };
    const older = [{endpoint: 0, day: '10'}, {endpoint: 1, day: '09'}];
    const check = await update('checkRoutingSource', {providerKey: ANTICENSORITY}, older);
    const checkResponses = replies.length;
    await off.callRpc('setCurrentPacProvider', {providerKey: ANTICENSORITY});
    const prior = off.getState().pacCache;
    const rejected = await update('downloadPac', {force: true}, older);
    Chai.expect(rejected.error && rejected.error.code).to.equal('PAC_SOURCE_OLDER');
    Chai.expect(replies.length).to.equal(0);
    Chai.expect(check.code).to.equal('older');
    Chai.expect(checkResponses).to.equal(0);
    Chai.expect(off.getState().pacCache).to.deep.equal(prior);

    const newer = await update('runPeriodicUpdateNow', {applyIfSafe: true}, [
      {endpoint: 0, status: 503}, {endpoint: 1, day: '12'},
    ]);
    Chai.expect(newer.ok).to.equal(true);
    Chai.expect(replies.length).to.equal(0);
    Chai.expect(off.getState().pacCache.sourceUpdatedAt).to.equal(timestamp('12'));
    Chai.expect(off.getState().proxyApply.status).to.equal('cleared');
    Chai.expect(await off.context.mv3Effective.current()).to.equal(null);
    Chai.expect(off.counts.proxySettingsWrites).to.equal(0);
  });

  Mocha.it('reports older data on Check without raising the floor or writing the proxy', async function() {
    const {h, run} = await setupAnticensorityRefresh();
    const writes = h.counts.proxySettingsWrites;
    const cache = h.getState().pacCache;
    const params = {providerKey: ANTICENSORITY};
    const old = await run('checkRoutingSource', params, [{endpoint: 0, day: '10'}, {endpoint: 1, day: '09'}]);
    Chai.expect(old.code).to.equal('older');
    const fresh = await run('checkRoutingSource', params, [{endpoint: 0, day: '12'}]);
    Chai.expect(fresh.code).to.equal('ready');
    Chai.expect(h.getState().anticensoritySourceFloor).to.equal(timestamp('11'));
    Chai.expect(h.getState().pacCache).to.deep.equal(cache);
    Chai.expect(h.counts.proxySettingsWrites).to.equal(writes);
    const sameDate = await run('downloadPac', {force: true}, [
      {endpoint: 0, day: '11', host: 'zeta.example'},
    ]);
    Chai.expect(sameDate.ok).to.equal(true);
    Chai.expect(h.getState().pacCache.sourceUpdatedAt).to.equal(timestamp('11'));
  });
});

function createCustomProvider(urls) {

  return {
    key: 'custom:redirect-test-provider',
    type: 'custom',
    urls: urls.slice(),
  };

}

function createResponse(url, options = {}) {

  const status = options.status === undefined ? 200 : options.status;
  const tracker = options.tracker || {};
  const response = {
    url,
    status,
    ok: status >= 200 && status < 300,
    headers: {
      get(name) {

        return options.headers && options.headers[name] || null;

      },
    },
    async text() {

      tracker.textCalls = (tracker.textCalls || 0) + 1;
      if (typeof options.text === 'function') {
        return options.text();
      }
      return options.body === undefined ? PAC_TEXT : options.body;

    },
  };
  const ifStreamProvided = Object.prototype.hasOwnProperty.call(
      options,
      'stream',
  );
  if (ifStreamProvided) {
    if (options.stream) {
      response.body = options.stream;
    }
  } else if (![204, 205, 304].includes(status)) {
    const body = options.body === undefined ? PAC_TEXT : options.body;
    response.body = createControlledBody([
      body instanceof Uint8Array ? body : encodeText(body),
    ], tracker);
  }
  if (typeof options.arrayBuffer === 'function') {
    response.arrayBuffer = options.arrayBuffer;
  }
  return response;

}

function encodeText(value) {

  return new TextEncoder().encode(value);

}

function createReadGate(value) {

  let markStarted;
  let release;
  const started = new Promise((resolve) => {
    markStarted = resolve;
  });
  const promise = new Promise((resolve) => {
    release = resolve;
  });
  return {
    ifGate: true,
    markStarted,
    promise,
    release,
    started,
    value,
  };

}

function createControlledBody(steps, tracker = {}, options = {}) {

  let ifCancelled = false;
  let nextStepIndex = 0;
  let pendingGate = null;
  const releasePendingGate = () => {
    if (pendingGate) {
      pendingGate.release();
      pendingGate = null;
    }
  };
  const cancel = (counter, error) => {
    tracker[counter] = (tracker[counter] || 0) + 1;
    ifCancelled = true;
    releasePendingGate();
    return error ? Promise.reject(error) : Promise.resolve();
  };
  return {
    cancel() {

      return cancel('bodyCancelCalls', options.bodyCancelError);

    },
    getReader() {

      tracker.getReaderCalls = (tracker.getReaderCalls || 0) + 1;
      return {
        cancel() {

          return cancel('readerCancelCalls', options.readerCancelError);

        },
        read() {

          tracker.readCalls = (tracker.readCalls || 0) + 1;
          if (typeof options.onRead === 'function') {
            options.onRead(tracker.readCalls, nextStepIndex);
          }
          if (ifCancelled) {
            return Promise.resolve({done: true});
          }
          if (nextStepIndex >= steps.length) {
            return Promise.resolve({done: true});
          }
          const step = steps[nextStepIndex++];
          if (step instanceof Error) {
            return Promise.reject(step);
          }
          if (!step || step.ifGate !== true) {
            return Promise.resolve({done: false, value: step});
          }
          pendingGate = step;
          step.markStarted();
          return step.promise.then(() => {
            pendingGate = null;
            return ifCancelled ?
              {done: true} :
              {done: false, value: step.value};
          });

        },
        releaseLock() {

          tracker.releaseLockCalls = (tracker.releaseLockCalls || 0) + 1;
          if (options.releaseLockError) {
            throw options.releaseLockError;
          }

        },
      };

    },
  };

}

function createPacBytes(byteLength) {

  const prefix = encodeText(PAC_TEXT);
  if (byteLength < prefix.byteLength) {
    throw new RangeError('Synthetic PAC byte length is too small.');
  }
  const bytes = new Uint8Array(byteLength);
  bytes.fill(32);
  bytes.set(prefix);
  return bytes;

}

function createPacBytesWithMultibyte(byteLength) {

  const bytes = createPacBytes(byteLength);
  const multiByte = encodeText('Ж');
  bytes.set(multiByte, byteLength - multiByte.byteLength);
  return bytes;

}

function createPacWithByteSuffix(suffix) {

  const prefix = encodeText(`${PAC_TEXT}\n// `);
  const bytes = new Uint8Array(prefix.byteLength + suffix.length);
  bytes.set(prefix);
  bytes.set(suffix, prefix.byteLength);
  return bytes;

}

function createReusableCache(providerKey, url) {

  return {
    providerKey,
    url: url || 'https://cached.example/proxy.pac',
    artifactRef: 'raw:synthetic-existing-artifact',
    rawPacSha256: 'synthetic-existing-sha256',
    etag: 'synthetic-etag',
  };

}

async function withFakeTimers(callback) {

  const originalSetTimeout = global.setTimeout;
  const originalClearTimeout = global.clearTimeout;
  const timers = new Map();
  const delays = [];
  let nextTimerId = 1;
  global.setTimeout = (handler, delay) => {
    delays.push(delay);
    const timerId = nextTimerId++;
    timers.set(timerId, handler);
    return timerId;
  };
  global.clearTimeout = (timerId) => timers.delete(timerId);
  try {
    return await callback({
      delays,
      fireAll() {

        const pending = Array.from(timers.values());
        timers.clear();
        pending.forEach((handler) => handler());

      },
      pendingCount() {

        return timers.size;

      },
    });
  } finally {
    global.setTimeout = originalSetTimeout;
    global.clearTimeout = originalClearTimeout;
  }

}

async function withAbortController(AbortControllerClass, callback) {

  const originalAbortController = global.AbortController;
  global.AbortController = AbortControllerClass;
  try {
    return await callback();
  } finally {
    global.AbortController = originalAbortController;
  }

}

async function withUnhandledRejectionTracker(callback) {

  const unhandled = [];
  const onUnhandled = (reason) => unhandled.push(reason);
  process.on('unhandledRejection', onUnhandled);
  try {
    const result = await callback();
    await new Promise((resolve) => setImmediate(resolve));
    return {result, unhandled};
  } finally {
    process.removeListener('unhandledRejection', onUnhandled);
  }

}

async function withResponses(responses, callback) {

  const originalFetch = global.fetch;
  const calls = [];
  global.fetch = async function(url, options) {

    calls.push({url, options});
    const response = responses[calls.length - 1];
    if (response instanceof Error) {
      throw response;
    }
    if (!response) {
      throw new Error('Unexpected PAC fetch.');
    }
    return response;

  };
  try {
    return await callback(calls);
  } finally {
    if (originalFetch === undefined) {
      delete global.fetch;
    } else {
      global.fetch = originalFetch;
    }
  }

}

function getDownloadPacAndPersist() {

  // Evaluate the checked-in worker helpers together so persistence uses the
  // same source identity and artifact checks as a browser refresh.
  const workerFunction = (name) => {
    const start = SERVICE_WORKER_SOURCE.indexOf(`function ${name}(`);
    const end = SERVICE_WORKER_SOURCE.indexOf('\n}', start);
    Chai.expect(start, name).to.be.at.least(0);
    Chai.expect(end, name).to.be.greaterThan(start);
    const line = SERVICE_WORKER_SOURCE.lastIndexOf('\n', start) + 1;
    return SERVICE_WORKER_SOURCE.slice(line, end + 2);
  };
  const helpers = ['getProviderDefinition', 'retrievalId', 'updateSourceId',
    'sourceChanged', 'createPeriodicSkip', 'ifPacCacheMatchesProvider',
    'loadVerifiedRawPacArtifact', 'downloadPacAndPersist'].map(workerFunction).join('\n');
  return Vm.runInThisContext(`(() => { ${helpers}\nreturn downloadPacAndPersist; })()`);

}

async function runPersistenceFlow(result, existingPacCache) {

  const provider = createCustomProvider([
    'https://origin.example/proxy.pac',
  ]);
  const names = [
    'beginPacWorkflow',
    'createPacDownloadState',
    'getFreshPacWorkflowState',
    'getProviderForState',
    'mv3PacArtifacts',
    'mv3PacDownload',
    'mv3State',
    'savePacWorkflowStatePatch',
  ];
  const descriptors = new Map(
      names.map((name) => [name, Object.getOwnPropertyDescriptor(global, name)]),
  );
  const artifactWrites = [];
  const cacheWrites = [];
  const downloadStates = [];
  const existingCookedPacCache = {
    providerKey: provider.key,
    artifactRef: 'cooked:synthetic-existing-artifact',
    cookedPacSha256: 'synthetic-existing-cooked-sha256',
  };
  const workflow = {generation: 1};
  const state = {
    currentPacProviderKey: provider.key,
    pacCache: existingPacCache,
    cookedPacCache: existingCookedPacCache,
    pacWorkflowGeneration: workflow.generation,
  };

  global.beginPacWorkflow = async () => workflow;
  global.createPacDownloadState = (status, value) =>
    Object.assign({status}, value);
  global.getFreshPacWorkflowState = async () => state;
  global.getProviderForState = () => provider;
  global.mv3PacArtifacts = {
    async putRawPacArtifact(value) {

      artifactWrites.push(value);
      return value;

    },
  };
  global.mv3PacDownload = {
    async downloadPac() {

      return result;

    },
  };
  global.mv3State = {
    async loadState() {

      return state;

    },
    async setPacDownloadState(value) {

      downloadStates.push(value);
      return value;

    },
    async setPacCache(value) {

      cacheWrites.push(value);
      return value;

    },
  };
  global.savePacWorkflowStatePatch = async (currentWorkflow, patch) => {
    Chai.expect(currentWorkflow).to.equal(workflow);
    if (patch.pacDownload) {
      downloadStates.push(patch.pacDownload);
    }
    if (patch.pacCache) {
      cacheWrites.push(patch.pacCache);
    }
    Object.assign(state, patch);
    return state;
  };

  try {
    const persisted = await getDownloadPacAndPersist()({
      providerKey: provider.key,
      force: true,
    });
    return {
      artifactWrites,
      cacheWrites,
      downloadStates,
      existingCookedPacCache,
      persisted,
    };
  } finally {
    descriptors.forEach((descriptor, name) => {
      if (descriptor) {
        Object.defineProperty(global, name, descriptor);
      } else {
        delete global[name];
      }
    });
  }

}

Mocha.describe('Chromium PAC download redirect validation', function() {

  let store;
  function resetAntizapretStorage() {
    store = {};
    global.mv3Storage = {
      get: async () => store,
      set: async (patch) => Object.assign(store, patch),
    };
    loadBackgroundModules();
  }

  Mocha.beforeEach(resetAntizapretStorage);
  Mocha.afterEach(() => {
    delete global.mv3Storage;
  });

  Mocha.it('shares one validated Antizapret check with Apply without caching a PAC in settings',
      async function() {
        const provider = global.mv3Providers.getProviderByKey('Антизапрет');
        const url = provider.urls[0];
        const body = builtinSample(provider.key);
        await withResponses([createResponse(url, {body})], async (calls) => {
          const [check, applied] = await Promise.all([
            global.mv3PacDownload.checkPac(provider),
            global.mv3PacDownload.downloadPac(provider),
          ]);
          Chai.expect(check.ok).to.equal(true);
          Chai.expect(applied).to.include({ok: true, url, rawPacData: body, sha256: check.sha256});
          Chai.expect(applied.checkedAt).to.be.a('number');
          Chai.expect(JSON.stringify(store)).not.to.include('FindProxyForURL');
          Chai.expect(JSON.stringify(store)).not.to.include(url);
          Chai.expect(calls).to.have.length(1);
        });
      });

  Mocha.it('keeps the minimum interval across mirrors, checks, forced calls and restarts',
      async function() {
        const provider = global.mv3Providers.getProviderByKey('Антизапрет');
        const [primary, backup] = provider.urls;
        const body = builtinSample(provider.key);
        const first = createResponse(primary, {status: 403});
        await withResponses([first, createResponse(backup, {body})], async (calls) => {
          const failed = await global.mv3PacDownload.checkPac(provider);
          Chai.expect(failed.httpStatus).to.equal(403);
          Chai.expect(calls).to.have.length(1);
          loadBackgroundModules();
          const custom = createCustomProvider([primary + '?test=public#other']);
          for (const other of [custom, provider]) {
            const denied = await global.mv3PacDownload.downloadPac(other, null);
            Chai.expect(denied.error.code).to.equal('ANTIZAPRET_COOLDOWN');
            Chai.expect(denied.error.details.retryAfterSeconds).to.be.within(1, 60);
          }
          Chai.expect(calls).to.have.length(1);
          store.antizapretPacAttempt.startedAt -= 60000;
          const checked = await global.mv3PacDownload.checkPac(provider);
          Chai.expect(checked).to.include({ok: true, url: backup});
          const changed = Object.assign({}, provider, {urls: [primary]});
          const rejected = await global.mv3PacDownload.downloadPac(changed);
          Chai.expect(rejected.error.code).to.equal('ANTIZAPRET_COOLDOWN');
          const accepted = await global.mv3PacDownload.downloadPac(provider);
          Chai.expect(accepted).to.include({ok: true, url: backup, sha256: checked.sha256});
          Chai.expect(calls.map((item) => item.url)).to.deep.equal([primary, backup]);
        });
      });

  Mocha.it('counts an Antizapret 304 without replaying it to a caller lacking the body',
      async function() {
        const provider = global.mv3Providers.getProviderByKey('Антизапрет');
        const url = provider.urls[0];
        await withResponses([createResponse(url, {status: 304})], async (calls) => {
          const response = await global.mv3PacDownload.downloadPac(
              provider, createReusableCache(provider.key, url));
          Chai.expect(response.status).to.equal('not_modified');
          const retry = await global.mv3PacDownload.checkPac(provider);
          Chai.expect(retry.error.code).to.equal('ANTIZAPRET_COOLDOWN');
          Chai.expect(calls).to.have.length(1);
        });
      });

  Mocha.it('keeps Check read-only, reuses it on Apply and skips early refresh after restart',
      async function() {
        const clock = {now: Date.now()};
        const providerKey = 'Антизапрет';
        const requests = [];
        const fetch = async (url, options) => {
          requests.push(options);
          return createResponse(url, {body: builtinSample(providerKey)});
        };
        const options = {realDownloader: true, clock, fetch, initialState: {},
          initialProxyDetails: {levelOfControl: 'controllable_by_this_extension', value: {mode: 'system'}}};
        const h = await createRuntimeHarness(options);
        await h.callRpc('setCurrentPacProvider', {providerKey});
        const status = await h.callRpc('getConfigurationStatus');
        const prior = h.getState().pacCache;
        Chai.expect((await h.callRpc('checkRoutingSource', {providerKey})).code).to.equal('ready');
        Chai.expect(h.counts.proxySettingsWrites).to.equal(0);
        Chai.expect(h.getState().pacCache).to.deep.equal(prior);
        const checkedAt = clock.now;
        clock.now += 4000;
        const applied = await h.callRpc('applySavedConfiguration', {
          expectedRevision: status.savedRevision, expectedEffectiveId: status.effectiveId,
        });
        Chai.expect(applied.ok).to.equal(true);
        Chai.expect(h.getState().pacCache.fetchedAt).to.equal(checkedAt);
        const active = await h.context.mv3Effective.current();
        const priorFailures = h.getState().periodicUpdate.consecutiveFailures;
        const download = h.getState().pacDownload;
        const skipped = await h.callRpc('runPeriodicUpdateNow', {applyIfSafe: true});
        Chai.expect(skipped.status).to.equal('skipped');
        Chai.expect(skipped.error.code).to.equal('ANTIZAPRET_COOLDOWN');
        Chai.expect(h.getState().periodicUpdate.consecutiveFailures).to.equal(priorFailures);
        Chai.expect((await h.context.mv3Effective.current()).id).to.equal(active.id);
        Chai.expect(h.getState().pacDownload).to.deep.equal(download);
        Chai.expect((await h.callRpc('refreshRoutingData')).status).to.equal('COOLDOWN');
        await h.callRpc('clearProxy');
        const restart = await createRuntimeHarness(Object.assign({}, options, {
          initialLocalStorage: h.getLocalStorage(),
        }));
        const retry = await restart.callRpc('checkRoutingSource', {providerKey});
        Chai.expect(retry).to.deep.equal({code: 'cooldown', retryAfterSeconds: 56});
        Chai.expect(requests).to.have.length(1);
        clock.now += 56000;
        Chai.expect((await restart.callRpc('checkRoutingSource', {providerKey})).code).to.equal('ready');
        Chai.expect(requests).to.have.length(2);
      });

  Mocha.it('verifies Antizapret validators only when eligible and repairs in one full fetch',
      async function() {
        const headers = [];
        const h = await createRuntimeHarness({realDownloader: true, async fetch(url, args) {
          headers.push(args.headers);
          return createResponse(url, {body: builtinSample('Антизапрет'),
            headers: {ETag: 'fresh'}});
        }});
        const cache = h.getState().pacCache;
        await h.context.mv3PacArtifacts.deleteRawPacArtifact({
          providerKey: cache.providerKey, sha256: cache.rawPacSha256,
        });
        const fresh = await h.callRpc('downloadPac');
        Chai.expect(fresh.status).to.equal('success');
        Chai.expect(headers).to.deep.equal([{}]);
        Chai.expect(fresh.pacCache.rawPacSha256).not.to.equal(cache.rawPacSha256);
        h.resetCounts();
        const blocked = await h.callRpc('downloadPac');
        Chai.expect(blocked.error.code).to.equal('ANTIZAPRET_COOLDOWN');
        Chai.expect(h.counts.indexedDbReads).to.equal(0);
        Chai.expect(headers).to.have.length(1);
      });

  Mocha.it('never sends a second request if the body disappears in flight during a real 304',
      async function() {
        let calls = 0;
        const h = await createRuntimeHarness({realDownloader: true, async fetch(url) {
          calls++;
          const cache = h.getState().pacCache;
          await h.context.mv3PacArtifacts.deleteRawPacArtifact({
            providerKey: cache.providerKey, sha256: cache.rawPacSha256,
          });
          return createResponse(url, {status: 304});
        }});
        const effective = await h.context.mv3Effective.current();
        h.resetCounts();
        const result = await h.callRpc('runPeriodicUpdateNow', {applyIfSafe: true});
        Chai.expect(result.status).to.equal('skipped');
        Chai.expect(result.error.code).to.equal('ANTIZAPRET_COOLDOWN');
        Chai.expect(calls).to.equal(1);
        Chai.expect(h.counts.proxySettingsWrites).to.equal(0);
        Chai.expect((await h.context.mv3Effective.current()).id).to.equal(effective.id);
      });

  Mocha.it('checks the documented Antizapret address without redirects or credentials', async function() {
    const provider = global.mv3Providers.getProviderByKey('Антизапрет');
    const url = provider.urls[0];
    provider.urls = [url];
    Chai.expect(url).to.equal('https://p.thenewone.lol:8443/proxy.pac');
    const refused = createResponse(url, {status: 403});
    const changedAddress = createResponse('https://redirect.example/proxy.pac');
    const success = createResponse(url, {body: builtinSample(provider.key)});
    await withResponses([refused, changedAddress, success], async function(calls) {
      const denied = await global.mv3PacDownload.checkPac(provider);
      Chai.expect(denied.httpStatus).to.equal(403);
      store.antizapretPacAttempt.startedAt -= 60000;
      const redirected = await global.mv3PacDownload.checkPac(provider);
      Chai.expect(redirected.error.code).to.equal('PAC_RESPONSE_URL_REJECTED');
      store.antizapretPacAttempt.startedAt -= 60000;
      Chai.expect((await global.mv3PacDownload.checkPac(provider)).ok).to.equal(true);
      Chai.expect(calls.map((call) => call.url)).to.deep.equal([url, url, url]);
      for (const call of calls) {
        Chai.expect(call.options).to.include({
          redirect: 'error', credentials: 'omit', referrerPolicy: 'no-referrer',
        });
      }
    });
  });

  Mocha.it('accepts an HTTPS to HTTPS redirect', async function() {

    const requestedUrl = 'https://origin.example/proxy.pac';
    const response = createResponse('https://cdn.example/proxy.pac');
    await withResponses([response], async function(calls) {
      const result = await global.mv3PacDownload.downloadPac(
          createCustomProvider([requestedUrl]),
      );

      Chai.expect(calls.map((call) => call.url)).to.deep.equal([requestedUrl]);
      Chai.expect(result).to.include({
        ok: true,
        status: 'success',
        url: requestedUrl,
        rawPacData: PAC_TEXT,
      });
    });

  });

  Mocha.it('accepts a loopback HTTP to loopback HTTP redirect', async function() {

    const requestedUrl = 'http://127.0.0.1:8765/proxy.pac';
    const response = createResponse('http://localhost:8765/redirected.pac');
    await withResponses([response], async function() {
      const result = await global.mv3PacDownload.downloadPac(
          createCustomProvider([requestedUrl]),
      );

      Chai.expect(result).to.include({ok: true, status: 'success'});
    });

  });

  Mocha.it('revalidates the requested URL before fetching', async function() {

    await withResponses([], async function(calls) {
      const result = await global.mv3PacDownload.downloadPac(
          createCustomProvider([
            'http://pac.example/proxy.pac?token=private#fragment',
          ]),
      );
      const serialized = JSON.stringify(result);

      Chai.expect(calls).to.deep.equal([]);
      Chai.expect(result.error).to.deep.equal({
        code: 'PAC_SOURCE_URL_REJECTED',
        message: 'PAC source URL is not allowed.',
        details: null,
      });
      Chai.expect(serialized).not.to.include('private');
      Chai.expect(serialized).not.to.include('fragment');
    });

  });

  Mocha.it('rejects an HTTPS redirect to external HTTP', async function() {

    const tracker = {};
    const response = createResponse('http://pac.example/proxy.pac', {tracker});
    await withResponses([response], async function() {
      const result = await global.mv3PacDownload.downloadPac(
          createCustomProvider(['https://origin.example/proxy.pac']),
      );

      Chai.expect(result).to.deep.include({
        ok: false,
        status: 'error',
        url: null,
      });
      Chai.expect(result.error).to.deep.equal({
        code: 'PAC_RESPONSE_URL_REJECTED',
        message: 'PAC response URL is not allowed.',
        details: null,
      });
      Chai.expect(tracker.textCalls || 0).to.equal(0);
    });

  });

  Mocha.it('rejects a loopback redirect to external HTTP', async function() {

    const tracker = {};
    const response = createResponse('http://pac.example/proxy.pac', {tracker});
    await withResponses([response], async function() {
      const result = await global.mv3PacDownload.downloadPac(
          createCustomProvider([
            'http://127.0.0.1:8765/proxy.pac',
          ]),
      );

      Chai.expect(result.error).to.have.property(
          'code',
          'PAC_RESPONSE_URL_REJECTED',
      );
      Chai.expect(tracker.textCalls || 0).to.equal(0);
    });

  });

  Mocha.it('rejects a credential-bearing redirect without leaking it',
      async function() {

        const requestedUrl = [
          'https://origin.example/proxy.pac',
          '?source=source-private#source-fragment',
        ].join('');
        const responseUrl = [
          'https://redirect-user:',
          'synthetic-password',
          '@pac.example/proxy.pac?token=private#secret-fragment',
        ].join('');
        await withResponses([createResponse(responseUrl)], async function() {
          const result = await global.mv3PacDownload.downloadPac(
              createCustomProvider([requestedUrl]),
          );
          const serialized = JSON.stringify(result);

          Chai.expect(result.error).to.deep.equal({
            code: 'PAC_RESPONSE_URL_REJECTED',
            message: 'PAC response URL is not allowed.',
            details: null,
          });
          [
            'redirect-user',
            'synthetic-password',
            'private',
            'secret-fragment',
            'source-private',
            'source-fragment',
          ].forEach((secret) => Chai.expect(serialized).not.to.include(secret));
        });

      });

  Mocha.it('sanitizes a fetch rejection that contains a redirect URL',
      async function() {

        const rejectedUrl = [
          'https://redirect-user:',
          'synthetic-password',
          '@pac.example/proxy.pac?token=private#secret-fragment',
        ].join('');
        await withResponses([
          new TypeError(`Failed to fetch ${rejectedUrl}`),
        ], async function() {
          const result = await global.mv3PacDownload.downloadPac(
              createCustomProvider([
                'https://origin.example/proxy.pac?source=private#fragment',
              ]),
          );
          const serialized = JSON.stringify(result);

          Chai.expect(result.error).to.deep.equal({
            code: 'PAC_DOWNLOAD_FAILED',
            message: 'PAC download failed.',
            details: null,
          });
          [
            'redirect-user',
            'synthetic-password',
            'private',
            'secret-fragment',
            'fragment',
          ].forEach((secret) => Chai.expect(serialized).not.to.include(secret));
        });

      });

  Mocha.it('rejects a redirect to an unsupported protocol', async function() {

    const tracker = {};
    await withResponses([
      createResponse('file:///temporary/proxy.pac', {
        tracker,
        stream: createControlledBody([encodeText(PAC_TEXT)], tracker),
      }),
    ], async function() {
      const result = await global.mv3PacDownload.downloadPac(
          createCustomProvider(['https://origin.example/proxy.pac']),
      );

      Chai.expect(result.error).to.have.property(
          'code',
          'PAC_RESPONSE_URL_REJECTED',
      );
      Chai.expect(tracker.textCalls || 0).to.equal(0);
      Chai.expect(tracker.getReaderCalls || 0).to.equal(0);
      Chai.expect(tracker.bodyCancelCalls).to.equal(1);
    });

  });

  Mocha.it('does not store a rejected response or replace its cached PAC',
      async function() {

        const tracker = {};
        const existingPacCache = {
          providerKey: 'custom:redirect-test-provider',
          rawArtifactId: 'raw:existing-valid-artifact',
          rawPacSha256: 'existing-valid-sha256',
        };
        let rejected;
        await withResponses([
          createResponse('http://pac.example/rejected.pac', {tracker}),
        ], async function() {
          rejected = await global.mv3PacDownload.downloadPac(
              createCustomProvider(['https://origin.example/proxy.pac']),
          );
        });

        const flow = await runPersistenceFlow(rejected, existingPacCache);

        Chai.expect(rejected).not.to.have.property('rawPacData');
        Chai.expect(tracker.textCalls || 0).to.equal(0);
        Chai.expect(flow.artifactWrites).to.deep.equal([]);
        Chai.expect(flow.cacheWrites).to.deep.equal([]);
        Chai.expect(existingPacCache).to.deep.equal({
          providerKey: 'custom:redirect-test-provider',
          rawArtifactId: 'raw:existing-valid-artifact',
          rawPacSha256: 'existing-valid-sha256',
        });
        Chai.expect(flow.persisted).to.deep.include({
          ok: false,
          status: 'error',
        });
      });

  Mocha.it('keeps valid non-redirect downloads working', async function() {

    const requestedUrl = 'https://origin.example/proxy.pac';
    await withResponses([
      createResponse(requestedUrl),
    ], async function() {
      const result = await global.mv3PacDownload.downloadPac(
          createCustomProvider([requestedUrl]),
      );

      Chai.expect(result).to.include({
        ok: true,
        status: 'success',
        url: requestedUrl,
        rawPacData: PAC_TEXT,
      });
    });

  });

  Mocha.it('rejects 304 without a reusable raw artifact',
      async function() {

        const tracker = {};
        const requestedUrl = 'https://not-modified.example/proxy.pac';
        const response = createResponse(requestedUrl, {
          status: 304,
        });
        await withFakeTimers(async function(clock) {
          await withResponses([response], async function() {
            const result = await global.mv3PacDownload.downloadPac(
                createCustomProvider([requestedUrl]),
            );

            Chai.expect(result).to.deep.include({
              ok: false,
              status: 'error',
            });
            Chai.expect(result.error).to.deep.equal({
              code: 'PAC_CACHE_MISSING',
              message: 'PAC server returned 304 without a reusable raw artifact.',
              details: null,
            });
            Chai.expect(result).not.to.have.property('sha256');
            Chai.expect(tracker.getReaderCalls || 0).to.equal(0);
            Chai.expect(clock.pendingCount()).to.equal(0);
          });
        });

      });

  Mocha.it('accepts 304 only with a provider-matched raw artifact identity',
      async function() {

        const requestedUrl = 'https://not-modified.example/proxy.pac';
        const provider = createCustomProvider([requestedUrl]);
        const cache = createReusableCache(provider.key, requestedUrl);
        const response = createResponse(requestedUrl, {status: 304});

        await withFakeTimers(async function(clock) {
          await withResponses([response], async function(calls) {
            const result = await global.mv3PacDownload.downloadPac(
                provider,
                cache,
            );

            Chai.expect(result).to.include({
              ok: true,
              status: 'not_modified',
              httpStatus: 304,
            });
            Chai.expect(calls[0].options.headers['If-None-Match'])
                .to.equal(cache.etag);
            Chai.expect(clock.pendingCount()).to.equal(0);
          });
        });

      });

  Mocha.it('times out and cancels a streamed body that never completes',
      async function() {

        const tracker = {};
        const bodyGate = createReadGate(encodeText(PAC_TEXT));
        const requestedUrl = 'https://stream-timeout.example/proxy.pac';
        const existingPacCache = createReusableCache(
            'custom:redirect-test-provider',
        );
        const response = createResponse(requestedUrl, {
          stream: createControlledBody([bodyGate], tracker),
        });

        await withFakeTimers(async function(clock) {
          await withResponses([response], async function() {
            const pending = global.mv3PacDownload.downloadPac(
                createCustomProvider([requestedUrl]),
            );
            await bodyGate.started;
            clock.fireAll();
            const result = await pending;
            const flow = await runPersistenceFlow(result, existingPacCache);

            Chai.expect(result.error).to.deep.equal({
              code: 'PAC_TIMEOUT',
              message: 'PAC download timed out.',
              details: null,
            });
            Chai.expect(result).not.to.have.property('rawPacData');
            Chai.expect(result).not.to.have.property('sha256');
            Chai.expect(tracker.readerCancelCalls).to.equal(1);
            Chai.expect(tracker.releaseLockCalls).to.equal(1);
            Chai.expect(flow.artifactWrites).to.deep.equal([]);
            Chai.expect(flow.cacheWrites).to.deep.equal([]);
            Chai.expect(flow.existingCookedPacCache.cookedPacSha256)
                .to.equal('synthetic-existing-cooked-sha256');
            Chai.expect(flow.downloadStates.map((state) => state.status))
                .to.deep.equal(['downloading', 'error']);
            Chai.expect(clock.pendingCount()).to.equal(0);
          });
        });

      });

  Mocha.it('times out between streamed body chunks', async function() {

    const tracker = {};
    const remainderGate = createReadGate(encodeText('URL() { return "DIRECT"; }'));
    const requestedUrl = 'https://stream-pause.example/proxy.pac';
    const response = createResponse(requestedUrl, {
      stream: createControlledBody([
        encodeText('function FindProxyFor'),
        remainderGate,
      ], tracker),
    });

    await withFakeTimers(async function(clock) {
      await withResponses([response], async function() {
        const pending = global.mv3PacDownload.downloadPac(
            createCustomProvider([requestedUrl]),
        );
        await remainderGate.started;
        clock.fireAll();
        const result = await pending;

        Chai.expect(result.error).to.have.property('code', 'PAC_TIMEOUT');
        Chai.expect(tracker.readerCancelCalls).to.equal(1);
      });
    });

  });

  Mocha.it('keeps a reader rejection sanitized and permits a later download',
      async function() {

        const tracker = {};
        const requestedUrl = 'https://reader-rejection.example/proxy.pac';
        await withResponses([
          createResponse(requestedUrl, {
            stream: createControlledBody([
              new Error('synthetic reader failure'),
            ], tracker, {
              releaseLockError: new Error('synthetic release failure'),
            }),
          }),
          createResponse(requestedUrl),
        ], async function() {
          const rejected = await global.mv3PacDownload.downloadPac(
              createCustomProvider([requestedUrl]),
          );
          const recovered = await global.mv3PacDownload.downloadPac(
              createCustomProvider([requestedUrl]),
          );

          Chai.expect(rejected.error).to.deep.equal({
            code: 'PAC_DOWNLOAD_FAILED',
            message: 'PAC download failed.',
            details: null,
          });
          Chai.expect(JSON.stringify(rejected))
              .not.to.include('synthetic reader failure');
          Chai.expect(JSON.stringify(rejected))
              .not.to.include('synthetic release failure');
          Chai.expect(tracker.readerCancelCalls).to.equal(1);
          Chai.expect(tracker.releaseLockCalls).to.equal(1);
          Chai.expect(recovered).to.include({ok: true, status: 'success'});
        });

      });

  Mocha.it('keeps timeout primary when reader cancellation rejects',
      async function() {

        const tracker = {};
        const bodyGate = createReadGate(encodeText(PAC_TEXT));
        const requestedUrl = 'https://cancel-rejection.example/proxy.pac';
        await withFakeTimers(async function(clock) {
          const tracked = await withUnhandledRejectionTracker(
              async function() {

                return withResponses([
                  createResponse(requestedUrl, {
                    stream: createControlledBody([bodyGate], tracker, {
                      readerCancelError: new Error(
                          'synthetic cancellation failure',
                      ),
                    }),
                  }),
                  createResponse(requestedUrl),
                ], async function() {
                  const pending = global.mv3PacDownload.downloadPac(
                      createCustomProvider([requestedUrl]),
                  );
                  await bodyGate.started;
                  clock.fireAll();
                  const rejected = await pending;
                  const recovered = await global.mv3PacDownload.downloadPac(
                      createCustomProvider([requestedUrl]),
                  );
                  return {rejected, recovered};
                });

              },
          );

          Chai.expect(tracked.result.rejected.error).to.have.property(
              'code',
              'PAC_TIMEOUT',
          );
          Chai.expect(JSON.stringify(tracked.result.rejected))
              .not.to.include('synthetic cancellation failure');
          Chai.expect(tracker.readerCancelCalls).to.equal(1);
          Chai.expect(tracked.result.recovered)
              .to.include({ok: true, status: 'success'});
          Chai.expect(tracked.unhandled).to.deep.equal([]);
          Chai.expect(clock.pendingCount()).to.equal(0);
        });

      });

  Mocha.it('keeps timeout primary when abort cleanup rejects',
      async function() {

        class RejectingAbortController {

          constructor() {

            this.signal = {aborted: false};

          }

          abort() {

            this.signal.aborted = true;
            return Promise.reject(new Error('synthetic abort failure'));

          }

        }

        const tracker = {};
        const bodyGate = createReadGate(encodeText(PAC_TEXT));
        const requestedUrl = 'https://abort-rejection.example/proxy.pac';
        await withAbortController(
            RejectingAbortController,
            async function() {

              await withFakeTimers(async function(clock) {
                const tracked = await withUnhandledRejectionTracker(
                    async function() {

                      return withResponses([
                        createResponse(requestedUrl, {
                          stream: createControlledBody([bodyGate], tracker),
                        }),
                      ], async function() {
                        const pending = global.mv3PacDownload.downloadPac(
                            createCustomProvider([requestedUrl]),
                        );
                        await bodyGate.started;
                        clock.fireAll();
                        return pending;
                      });

                    },
                );

                Chai.expect(tracked.result.error).to.have.property(
                    'code',
                    'PAC_TIMEOUT',
                );
                Chai.expect(JSON.stringify(tracked.result))
                    .not.to.include('synthetic abort failure');
                Chai.expect(tracked.unhandled).to.deep.equal([]);
                Chai.expect(clock.pendingCount()).to.equal(0);
              });

            },
        );

      });

  Mocha.it('honors timeout after the final chunk before validation',
      async function() {

        const tracker = {};
        const requestedUrl = 'https://final-chunk-timeout.example/proxy.pac';
        await withFakeTimers(async function(clock) {
          const stream = createControlledBody(
              [encodeText(PAC_TEXT)],
              tracker,
              {
                onRead(readCalls) {

                  if (readCalls === 2) {
                    clock.fireAll();
                  }

                },
              },
          );
          await withResponses([
            createResponse(requestedUrl, {stream}),
          ], async function() {
            const result = await global.mv3PacDownload.downloadPac(
                createCustomProvider([requestedUrl]),
            );

            Chai.expect(result.error).to.have.property('code', 'PAC_TIMEOUT');
            Chai.expect(result).not.to.have.property('rawPacData');
            Chai.expect(result).not.to.have.property('sha256');
            Chai.expect(tracker.readerCancelCalls).to.equal(1);
            Chai.expect(clock.pendingCount()).to.equal(0);
          });
        });

      });

  Mocha.it('rejects oversized chunked data without a declared length',
      async function() {

        const tracker = {};
        const existingPacCache = {
          providerKey: 'custom:redirect-test-provider',
          artifactRef: 'raw:existing-valid-artifact',
          rawPacSha256: 'existing-valid-sha256',
        };
        const requestedUrl = 'https://chunked-size.example/proxy.pac';
        const response = createResponse(requestedUrl, {
          stream: createControlledBody([
            createPacBytes(global.mv3PacDownload.MAX_PAC_BYTES),
            new Uint8Array([32]),
          ], tracker),
        });
        let rejected;
        await withResponses([response], async function() {
          rejected = await global.mv3PacDownload.downloadPac(
              createCustomProvider([requestedUrl]),
          );
        });
        const flow = await runPersistenceFlow(rejected, existingPacCache);

        Chai.expect(rejected.error).to.deep.equal({
          code: 'PAC_TOO_LARGE',
          message: 'PAC response is larger than the MV3 cache limit.',
          details: {
            contentLength: global.mv3PacDownload.MAX_PAC_BYTES + 1,
            maxPacBytes: global.mv3PacDownload.MAX_PAC_BYTES,
          },
        });
        Chai.expect(rejected).not.to.have.property('rawPacData');
        Chai.expect(tracker.readerCancelCalls).to.equal(1);
        Chai.expect(flow.artifactWrites).to.deep.equal([]);
        Chai.expect(flow.cacheWrites).to.deep.equal([]);
        Chai.expect(flow.persisted).to.deep.include({
          ok: false,
          status: 'error',
        });
        Chai.expect(existingPacCache.rawPacSha256)
            .to.equal('existing-valid-sha256');
      });

  Mocha.it('rejects a false small length when actual bytes exceed the limit',
      async function() {

        const tracker = {};
        const requestedUrl = 'https://false-size.example/proxy.pac';
        const response = createResponse(requestedUrl, {
          headers: {'Content-Length': '1'},
          stream: createControlledBody([
            createPacBytes(global.mv3PacDownload.MAX_PAC_BYTES + 1),
          ], tracker),
        });
        await withResponses([response], async function() {
          const result = await global.mv3PacDownload.downloadPac(
              createCustomProvider([requestedUrl]),
          );

          Chai.expect(result.error).to.have.property('code', 'PAC_TOO_LARGE');
          Chai.expect(result.error.details.contentLength)
              .to.equal(global.mv3PacDownload.MAX_PAC_BYTES + 1);
          Chai.expect(tracker.readerCancelCalls).to.equal(1);
        });

      });

  Mocha.it('rejects a declared oversized body before acquiring a reader',
      async function() {

        const tracker = {};
        const requestedUrl = 'https://declared-size.example/proxy.pac';
        const response = createResponse(requestedUrl, {
          headers: {
            'Content-Length': String(
                global.mv3PacDownload.MAX_PAC_BYTES + 1,
            ),
          },
          stream: createControlledBody(
              [encodeText(PAC_TEXT)],
              tracker,
              {
                bodyCancelError: new Error('synthetic body cancel failure'),
              },
          ),
        });
        const tracked = await withUnhandledRejectionTracker(async function() {

          return withResponses([response], async function() {
            return global.mv3PacDownload.downloadPac(
                createCustomProvider([requestedUrl]),
            );
          });

        });

        Chai.expect(tracked.result.error)
            .to.have.property('code', 'PAC_TOO_LARGE');
        Chai.expect(JSON.stringify(tracked.result))
            .not.to.include('synthetic body cancel failure');
        Chai.expect(tracker.getReaderCalls || 0).to.equal(0);
        Chai.expect(tracker.bodyCancelCalls).to.equal(1);
        Chai.expect(tracked.unhandled).to.deep.equal([]);

      });

  Mocha.it('accepts multibyte content exactly at the byte limit',
      async function() {

        const requestedUrl = 'https://exact-size.example/proxy.pac';
        const bytes = createPacBytesWithMultibyte(
            global.mv3PacDownload.MAX_PAC_BYTES,
        );
        const tracker = {};
        const response = createResponse(requestedUrl, {
          stream: createControlledBody([
            bytes.subarray(0, 17),
            bytes.subarray(17),
          ], tracker),
        });
        await withResponses([response], async function() {
          const result = await global.mv3PacDownload.downloadPac(
              createCustomProvider([requestedUrl]),
          );

          Chai.expect({
            ok: result.ok,
            status: result.status,
            contentLength: result.contentLength,
          }).to.deep.equal({
            ok: true,
            status: 'success',
            contentLength: global.mv3PacDownload.MAX_PAC_BYTES,
          });
          Chai.expect(
              Boolean(
                  result.rawPacData &&
                  result.rawPacData.startsWith('function FindProxyForURL') &&
                  result.rawPacData.endsWith('Ж'),
              ),
          ).to.equal(true);
          Chai.expect(tracker.releaseLockCalls).to.equal(1);
        });

      });

  Mocha.it('rejects multibyte content one byte over the byte limit',
      async function() {

        const requestedUrl = 'https://one-byte-over.example/proxy.pac';
        const response = createResponse(requestedUrl, {
          stream: createControlledBody([
            createPacBytesWithMultibyte(
                global.mv3PacDownload.MAX_PAC_BYTES + 1,
            ),
          ]),
        });
        await withResponses([response], async function() {
          const result = await global.mv3PacDownload.downloadPac(
              createCustomProvider([requestedUrl]),
          );

          Chai.expect(result.error).to.deep.equal({
            code: 'PAC_TOO_LARGE',
            message: 'PAC response is larger than the MV3 cache limit.',
            details: {
              contentLength: global.mv3PacDownload.MAX_PAC_BYTES + 1,
              maxPacBytes: global.mv3PacDownload.MAX_PAC_BYTES,
            },
          });
        });

      });

  Mocha.it('decodes multi-byte UTF-8 split across chunk boundaries',
      async function() {

        const requestedUrl = 'https://utf8-split.example/proxy.pac';
        const prefix = `${PAC_TEXT}\n// `;
        const suffix = ' split';
        const multiByte = encodeText('Ж');
        const expected = `${prefix}Ж${suffix}`;
        const response = createResponse(requestedUrl, {
          stream: createControlledBody([
            encodeText(prefix),
            multiByte.subarray(0, 1),
            multiByte.subarray(1),
            encodeText(suffix),
          ]),
        });
        await withResponses([response], async function() {
          const result = await global.mv3PacDownload.downloadPac(
              createCustomProvider([requestedUrl]),
          );

          Chai.expect(result).to.include({ok: true, status: 'success'});
          Chai.expect(result.rawPacData === expected).to.equal(true);
          Chai.expect(result.contentLength).to.equal(encodeText(expected).byteLength);
        });

      });

  Mocha.it('rejects an incomplete multibyte sequence at EOF',
      async function() {

        const tracker = {};
        const requestedUrl = 'https://utf8-incomplete.example/proxy.pac';
        const bytes = createPacWithByteSuffix([0xe2, 0x82]);
        const existingPacCache = createReusableCache(
            'custom:redirect-test-provider',
        );
        let rejected;
        await withResponses([
          createResponse(requestedUrl, {
            stream: createControlledBody([
              bytes.subarray(0, bytes.byteLength - 1),
              bytes.subarray(bytes.byteLength - 1),
            ], tracker),
          }),
        ], async function() {
          rejected = await global.mv3PacDownload.downloadPac(
              createCustomProvider([requestedUrl]),
          );
        });
        const flow = await runPersistenceFlow(rejected, existingPacCache);

        Chai.expect(rejected.error).to.deep.equal({
          code: 'PAC_INVALID_UTF8',
          message: 'PAC response is not valid UTF-8.',
          details: null,
        });
        Chai.expect(rejected).not.to.have.property('rawPacData');
        Chai.expect(rejected).not.to.have.property('sha256');
        Chai.expect(tracker.releaseLockCalls).to.equal(1);
        Chai.expect(flow.artifactWrites).to.deep.equal([]);
        Chai.expect(flow.cacheWrites).to.deep.equal([]);
        Chai.expect(existingPacCache.rawPacSha256)
            .to.equal('synthetic-existing-sha256');
        Chai.expect(flow.existingCookedPacCache).to.deep.equal({
          providerKey: 'custom:redirect-test-provider',
          artifactRef: 'cooked:synthetic-existing-artifact',
          cookedPacSha256: 'synthetic-existing-cooked-sha256',
        });
        Chai.expect(flow.downloadStates.map((state) => state.status))
            .to.deep.equal(['downloading', 'error']);
      });

  Mocha.it('rejects malformed UTF-8 continuation bytes', async function() {

    const tracker = {};
    const requestedUrl = 'https://utf8-malformed.example/proxy.pac';
    const bytes = createPacWithByteSuffix([0xe2, 0x28, 0xa1]);
    await withResponses([
      createResponse(requestedUrl, {
        stream: createControlledBody([bytes], tracker),
      }),
    ], async function() {
      const result = await global.mv3PacDownload.downloadPac(
          createCustomProvider([requestedUrl]),
      );

      Chai.expect(result.error).to.deep.equal({
        code: 'PAC_INVALID_UTF8',
        message: 'PAC response is not valid UTF-8.',
        details: null,
      });
      Chai.expect(result).not.to.have.property('rawPacData');
      Chai.expect(result).not.to.have.property('sha256');
      Chai.expect(tracker.readerCancelCalls).to.equal(1);
    });

  });

  Mocha.it('continues to the next fallback after a body timeout',
      async function() {

        const bodyGate = createReadGate(encodeText(PAC_TEXT));
        const firstUrl = 'https://slow-fallback.example/proxy.pac';
        const secondUrl = 'https://valid-fallback.example/proxy.pac';
        await withFakeTimers(async function(clock) {
          await withResponses([
            createResponse(firstUrl, {
              stream: createControlledBody([bodyGate]),
            }),
            createResponse(secondUrl, {
              stream: createControlledBody([encodeText(PAC_TEXT)]),
            }),
          ], async function(calls) {
            const pending = global.mv3PacDownload.downloadPac(
                createCustomProvider([firstUrl, secondUrl]),
            );
            await bodyGate.started;
            clock.fireAll();
            const result = await pending;

            Chai.expect(calls.map((call) => call.url))
                .to.deep.equal([firstUrl, secondUrl]);
            Chai.expect(calls[0].options.signal)
                .not.to.equal(calls[1].options.signal);
            Chai.expect(result).to.include({
              ok: true,
              status: 'success',
              url: secondUrl,
            });
            Chai.expect(clock.pendingCount()).to.equal(0);
          });
        });

      });

  Mocha.it('continues to the next fallback after invalid UTF-8',
      async function() {

        const firstUrl = 'https://invalid-utf8-fallback.example/proxy.pac';
        const secondUrl = 'https://valid-utf8-fallback.example/proxy.pac';
        const malformed = createPacWithByteSuffix([0xe2, 0x28, 0xa1]);
        await withResponses([
          createResponse(firstUrl, {
            stream: createControlledBody([malformed]),
          }),
          createResponse(secondUrl),
        ], async function(calls) {
          const result = await global.mv3PacDownload.downloadPac(
              createCustomProvider([firstUrl, secondUrl]),
          );

          Chai.expect(calls.map((call) => call.url))
              .to.deep.equal([firstUrl, secondUrl]);
          Chai.expect(result).to.include({
            ok: true,
            status: 'success',
            url: secondUrl,
          });
        });

      });

  Mocha.it('returns one sanitized failure after every fallback is rejected',
      async function() {

        const firstUrl = [
          'https://first-failure.example/proxy.pac',
          '?token=first-private#first-fragment',
        ].join('');
        const secondUrl = [
          'https://second-failure.example/proxy.pac',
          '?token=second-private#second-fragment',
        ].join('');
        const oversizedHeaders = {
          'Content-Length': String(global.mv3PacDownload.MAX_PAC_BYTES + 1),
        };
        await withResponses([
          createResponse(firstUrl, {
            headers: oversizedHeaders,
            stream: createControlledBody([encodeText(PAC_TEXT)]),
          }),
          createResponse(secondUrl, {
            headers: oversizedHeaders,
            stream: createControlledBody([encodeText(PAC_TEXT)]),
          }),
        ], async function(calls) {
          const result = await global.mv3PacDownload.downloadPac(
              createCustomProvider([firstUrl, secondUrl]),
          );
          const serialized = JSON.stringify(result);

          Chai.expect(calls).to.have.length(2);
          Chai.expect(result).to.deep.include({
            ok: false,
            status: 'error',
            url: null,
          });
          Chai.expect(result.error).to.have.property('code', 'PAC_TOO_LARGE');
          [
            'first-private',
            'first-fragment',
            'second-private',
            'second-fragment',
          ].forEach((secret) => Chai.expect(serialized).not.to.include(secret));
        });

      });

  Mocha.it('rejects response-like objects without a byte stream',
      async function() {

        const requestedUrl = 'https://no-stream.example/proxy.pac';
        const tracker = {};
        await withResponses([
          createResponse(requestedUrl, {
            tracker,
            stream: null,
            async arrayBuffer() {

              tracker.arrayBufferCalls = (tracker.arrayBufferCalls || 0) + 1;
              return encodeText(PAC_TEXT).buffer;

            },
          }),
        ], async function() {
          const result = await global.mv3PacDownload.downloadPac(
              createCustomProvider([requestedUrl]),
          );

          Chai.expect(result.error).to.deep.equal({
            code: 'PAC_BODY_UNAVAILABLE',
            message: 'PAC response body is not available as a byte stream.',
            details: null,
          });
          Chai.expect(tracker.arrayBufferCalls || 0).to.equal(0);
          Chai.expect(tracker.textCalls || 0).to.equal(0);
        });

      });

  Mocha.it('allows a later download after an oversized response',
      async function() {

        const requestedUrl = 'https://recovery.example/proxy.pac';
        const oversizedResponse = createResponse(requestedUrl, {
          headers: {
            'Content-Length': String(
                global.mv3PacDownload.MAX_PAC_BYTES + 1,
            ),
          },
          stream: createControlledBody([encodeText(PAC_TEXT)]),
        });
        const validResponse = createResponse(requestedUrl, {
          stream: createControlledBody([encodeText(PAC_TEXT)]),
        });
        await withResponses([
          oversizedResponse,
          validResponse,
        ], async function() {
          const rejected = await global.mv3PacDownload.downloadPac(
              createCustomProvider([requestedUrl]),
          );
          const recovered = await global.mv3PacDownload.downloadPac(
              createCustomProvider([requestedUrl]),
          );

          Chai.expect(rejected.error).to.have.property('code', 'PAC_TOO_LARGE');
          Chai.expect(recovered).to.include({ok: true, status: 'success'});
        });

      });

  Mocha.it('does not let one timed-out stream cancel a concurrent download',
      async function() {

        const slowGate = createReadGate(encodeText(PAC_TEXT));
        const slowUrl = 'https://concurrent-slow.example/proxy.pac';
        const validUrl = 'https://concurrent-valid.example/proxy.pac';
        await withFakeTimers(async function(clock) {
          await withResponses([
            createResponse(slowUrl, {
              stream: createControlledBody([slowGate]),
            }),
            createResponse(validUrl, {
              stream: createControlledBody([encodeText(PAC_TEXT)]),
            }),
          ], async function() {
            const slowDownload = global.mv3PacDownload.downloadPac(
                createCustomProvider([slowUrl]),
            );
            await slowGate.started;
            const validDownload = global.mv3PacDownload.downloadPac(
                createCustomProvider([validUrl]),
            );
            const validResult = await validDownload;
            Chai.expect(clock.pendingCount()).to.equal(1);
            clock.fireAll();
            const slowResult = await slowDownload;

            Chai.expect(validResult).to.include({ok: true, status: 'success'});
            Chai.expect(slowResult.error).to.have.property('code', 'PAC_TIMEOUT');
            Chai.expect(clock.pendingCount()).to.equal(0);
          });
        });

      });

  Mocha.it('continues to a valid fallback after rejecting a redirect',
      async function() {

        const firstUrl = 'https://first.example/proxy.pac';
        const secondUrl = 'https://second.example/proxy.pac';
        const firstTracker = {};
        await withResponses([
          createResponse('http://external.example/proxy.pac', {
            tracker: firstTracker,
          }),
          createResponse(secondUrl),
        ], async function(calls) {
          const result = await global.mv3PacDownload.downloadPac(
              createCustomProvider([firstUrl, secondUrl]),
          );

          Chai.expect(calls.map((call) => call.url))
              .to.deep.equal([firstUrl, secondUrl]);
          Chai.expect(firstTracker.textCalls || 0).to.equal(0);
          Chai.expect(result).to.include({
            ok: true,
            status: 'success',
            url: secondUrl,
          });
        });

      });

  for (const key of ['Антизапрет', 'Антицензорити']) {
    Mocha.it('checks the same validated fixed fallback as refresh for ' + key, async function() {
      const provider = global.mv3Providers.getProviderByKey(key);
      const [primary, backup] = provider.urls;
      const body = builtinSample(key);
      for (const checking of [true, false]) {
        resetAntizapretStorage();
        const initial = createResponse(primary, {status: 403});
        await withResponses([initial, createResponse(backup, {body})],
            async function(calls) {
              if (key === 'Антизапрет') {
                const refusal = await global.mv3PacDownload.checkPac(provider);
                Chai.expect(refusal.httpStatus).to.equal(403);
                Chai.expect(calls).to.have.length(1);
                store.antizapretPacAttempt.startedAt -= 60000;
              }
              const result = await (checking ? global.mv3PacDownload.checkPac(provider) :
                global.mv3PacDownload.downloadPac(provider));
              Chai.expect(result.ok).to.equal(true);
              Chai.expect(result.url).to.equal(backup);
              Chai.expect(calls.map((c) => c.url)).to.deep.equal([primary, backup]);
              for (const c of calls) {
                Chai.expect(c.options).to.include({
                  redirect: 'error', credentials: 'omit', referrerPolicy: 'no-referrer',
                });
              }
              if (key === 'Антицензорити') {
                Chai.expect(result.sourceUpdatedAt).to.equal(Date.parse('2025-11-11T08:10:04Z'));
                Chai.expect(result.lastModified).to.equal(null);
              }
            });
      }
    });

    Mocha.it('rejects a fixed PAC with a marker only, incomplete data or a changed URL for ' + key,
        async function() {
          const provider = global.mv3Providers.getProviderByKey(key);
          const url = provider.urls[1];
          const subset = Object.assign({}, provider, {urls: [url]});
          const body = builtinSample(key);
          for (const response of [
            createResponse('https://different.example/file.pac', {body}),
            Object.assign(createResponse(url, {body}), {redirected: true}),
            createResponse(url, {status: 206, body}),
            createResponse(url, {body, headers: {'Content-Length': String(body.length + 1)}}),
            createResponse(url, {body: '// FindProxyForURL'}),
            createResponse(url, {body: body.replace('function FindProxyForURL',
                '// function FindProxyForURL')}),
            createResponse(url, {body: body.slice(0, -1)}),
            createResponse(url, {body: body.replace('  return "DIRECT";\n}',
                '  if (host) {\n    return "DIRECT";\n  }')}),
            createResponse(url, {body: body.replace(/^(domains|const inputs) = /m, 'invalid = ')}),
          ]) {
            resetAntizapretStorage();
            await withResponses([response], async (calls) => {
              const result = await global.mv3PacDownload.downloadPac(subset);
              Chai.expect(calls).to.have.length(1);
              Chai.expect(result.ok).to.equal(false);
              Chai.expect(result).not.to.have.property('rawPacData');
            });
          }
        });
  }

  Mocha.it('rejects invalid Anticensority data dates', async function() {
    const provider = global.mv3Providers.getProviderByKey('Антицензорити');
    const url = provider.urls[0];
    for (const date of ['2025-02-29', '2999-12-01']) {
      const body = builtinSample(provider.key).replace('2025-11-11', date);
      await withResponses([createResponse(url, {body})], async () => {
        const result = await global.mv3PacDownload.downloadPac(
            Object.assign({}, provider, {urls: [url]}));
        Chai.expect(result.error.code).to.equal('PAC_INVALID');
      });
    }
  });

  Mocha.it('bounds idle mirrors and the total download time',
      async function() {
        const az = global.mv3Providers.getProviderByKey('Антизапрет');
        const ac = global.mv3Providers.getProviderByKey('Антицензорити');
        for (const [provider, index, idle] of [[az, 0, 5000], [az, 2, 2000], [ac, 0, 5000]]) {
          resetAntizapretStorage();
          const first = provider.urls[index];
          const next = provider.urls[index + 1];
          const pac = builtinSample(provider.key);
          const gate = createReadGate(encodeText(pac.slice(8)));
          const short = Object.assign({}, provider, {urls: [first, next]});
          await withFakeTimers(async (clock) => {
            await withResponses([
              createResponse(first, {
                stream: createControlledBody([encodeText(pac.slice(0, 8)), gate]),
              }),
              createResponse(next, {body: pac}),
            ], async (calls) => {
              const pending = global.mv3PacDownload.downloadPac(short);
              await gate.started;
              Chai.expect(clock.delays.slice(-1)).to.deep.equal([idle]);
              Chai.expect(clock.pendingCount()).to.equal(1);
              clock.fireAll();
              let result = await pending;
              Chai.expect(calls[0].options.signal.aborted).to.equal(true);
              if (provider.key === 'Антизапрет') {
                Chai.expect(result.ok).to.equal(false);
                Chai.expect(calls).to.have.length(1);
                store.antizapretPacAttempt.startedAt -= 60000;
                result = await global.mv3PacDownload.downloadPac(short);
              }
              Chai.expect(result.url).to.equal(next);
              Chai.expect(clock.pendingCount()).to.equal(0);
            });
          });
        }
        await withResponses([], async (calls) => {
          const expired = await global.mv3PacDownload.downloadPac(az, null, Date.now() - 1);
          Chai.expect(expired.error.code).to.equal('PAC_TIMEOUT');
          Chai.expect(calls).to.have.length(0);
        });
      });

  Mocha.it('checks only the first custom address on failure', async function() {
    const addresses = ['https://custom.example/a', 'https://private.example/b'];
    await withResponses([createResponse(addresses[0], {status: 403})], async (calls) => {
      const result = await global.mv3PacDownload.checkPac(createCustomProvider(addresses));
      Chai.expect(result.httpStatus).to.equal(403);
      Chai.expect(calls.map((call) => call.url)).to.deep.equal([addresses[0]]);
    });
  });

  Mocha.it('keeps built-in fallback order under redirect validation',
      async function() {

        const provider = global.mv3Providers.getProviderByKey('Антизапрет');
        const firstTracker = {};
        await withResponses([
          createResponse('http://external.example/proxy.pac', {
            tracker: firstTracker,
          }),
          createResponse(provider.urls[1], {body: builtinSample(provider.key)}),
        ], async function(calls) {
          const refused = await global.mv3PacDownload.downloadPac(provider);
          Chai.expect(refused.error.code).to.equal('PAC_RESPONSE_URL_REJECTED');
          Chai.expect(calls).to.have.length(1);
          store.antizapretPacAttempt.startedAt -= 60000;
          const result = await global.mv3PacDownload.downloadPac(provider);
          Chai.expect(calls.map((call) => call.url)).to.deep.equal(
              provider.urls.slice(0, 2),
          );
          Chai.expect(firstTracker.textCalls || 0).to.equal(0);
          Chai.expect(result).to.include({
            ok: true,
            status: 'success',
            url: provider.urls[1],
          });
        });

      });

  Mocha.it('keeps the built-in data PAC download working', async function() {

    const provider = global.mv3Providers.getProviderByKey('onlyOwnSites');
    await withResponses([
      createResponse(provider.urls[0]),
    ], async function() {
      const result = await global.mv3PacDownload.downloadPac(provider);

      Chai.expect(result).to.include({
        ok: true,
        status: 'success',
        url: provider.urls[0],
      });
    });

  });

  Mocha.it('does not expose a built-in data PAC in a failure', async function() {

    const provider = global.mv3Providers.getProviderByKey('onlyOwnSites');
    await withResponses([
      createResponse(provider.urls[0], {body: 'invalid synthetic PAC'}),
    ], async function() {
      const result = await global.mv3PacDownload.downloadPac(provider);
      const serialized = JSON.stringify(result);

      Chai.expect(result).to.deep.include({
        ok: false,
        status: 'error',
        url: null,
      });
      Chai.expect(result.error).to.have.property('code', 'PAC_INVALID');
      Chai.expect(serialized).not.to.include(provider.urls[0]);
      Chai.expect(serialized).not.to.include('invalid synthetic PAC');
    });

  });

});
