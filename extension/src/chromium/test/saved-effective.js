'use strict';

const Assert = require('node:assert/strict');
const Vm = require('node:vm');
const {createRuntimeHarness, RAW_PAC, CHANGED_RAW_PAC} = require('./runtime-performance-harness');

function proxy(password = 'synthetic-A') {

  return {enabled: true, type: 'HTTPS', host: 'proxy.example', port: 8443,
    username: 'synthetic-user', password, useAsDirectReplacement: false};

}

async function active() {

  const h = await createRuntimeHarness({pacMods: {ownProxies: [proxy()]}});
  Assert.equal((await h.audit.applyCookedPacAndPersist({})).ok, true);
  return h;

}

async function save(h, patch = {}) {

  const saved = await h.callRpc('getPacMods');
  await h.callRpc('setPacMods', {pacMods: Object.assign(saved, {ownProxies: [proxy('synthetic-B')]}, patch)});
  return h.getState().savedRevision;

}

async function interruptedPromotion() {

  const h = await active();
  start(h, 'managed-before-interruption');
  Assert.equal((await challenge(h, 'managed-before-interruption')).authCredentials.password, 'synthetic-A');
  await save(h);
  const candidate = await h.context.mv3Effective.prepare(h.getState());
  await h.context.mv3Effective.beginSwitch(candidate);
  h.failNextProxySettingsSet('Synthetic apply failure');
  Assert.equal((await h.audit.applyCookedPacAndPersist({})).ok, false);
  Assert.equal(h.getLocalStorage()[h.context.mv3Effective.STORAGE_KEY].blocked, true);
  return h;

}

function challenge(h, requestId, host = 'proxy.example') {

  return new Promise((resolve) => h.events.webAuth.dispatch({
    requestId, isProxy: true, challenger: {host, port: 8443},
  }, resolve));

}

function start(h, requestId) {

  h.events.webBeforeRequest.dispatch({requestId, url: 'https://synthetic.example/'});

}

async function effective(h) {

  return h.context.mv3Effective.current();

}

function rejectLocalWrites(h, matches) {

  const {local} = h.chromeApi.storage;
  const set = local.set;
  local.set = (values, callback) => {
    if (!matches(values)) return set(values, callback);
    h.chromeApi.runtime.lastError = {message: 'QUOTA_BYTES quota exceeded'};
    try {
      callback();
    } finally {
      h.chromeApi.runtime.lastError = null;
    }
  };
  return () => {
    local.set = set;
  };

}

describe('Chromium existing inline profile recovery', function() {
  const rules = Array.from({length: 2048}, (_, i) =>
    ({pattern: 'inline-' + i + '.example', action: 'DIRECT', enabled: true, note: ''}));
  const ruleIndexedDB = {open() {
    throw new Error('test rule storage offline');
  }};

  async function original() {
    const h = await createRuntimeHarness({pacMods: {rules, ownProxies: [proxy()]}});
    Assert.equal((await h.audit.applyCookedPacAndPersist({})).ok, true);
    const generation = await effective(h);
    const revision = await save(h, {rules: rules.concat({pattern: 'pending.example', action: 'DIRECT'})});
    const storage = h.getLocalStorage();
    return {storage, generation, revision, initialProxyDetails: h.getProxyDetails()};
  }

  it('keeps Saved and exports readable when even the migration diagnostic cannot be persisted', async function() {
    const {storage, revision, initialProxyDetails} = await original();
    storage.mv3State.pacCache.rawPacData = RAW_PAC;
    delete storage.mv3State.pacCache.artifactRef;
    const h = await createRuntimeHarness({
      initialLocalStorage: storage, initialProxyDetails, ruleIndexedDB,
    });
    for (let i = 0; i < 2; i++) {
      const current = await h.context.mv3State.loadState();
      Assert.equal(current.savedRevision, revision);
      Assert.equal(current.pacMods.rules.length, rules.length + 1);
      Assert.equal(current.artifactMigration.error.code, 'RULE_STORAGE_FAILED');
    }
    const exported = await h.callRpc('exportConfiguration');
    Assert.ok(exported.configuration.routes.some((entry) => entry.host === 'pending.example'));
    Assert.equal(h.getState().pacCache.rawPacData, RAW_PAC);
    Assert.deepEqual(h.getState().pacMods.rules, storage.mv3State.pacMods.rules);
    Assert.equal(h.counts.proxySettingsWrites, 0);
  });

  it('proves a settled generation at boot without migrating a pending Saved edit', async function() {
    const {storage, generation, initialProxyDetails} = await original();
    const boot = [];
    const h = await createRuntimeHarness({
      initialLocalStorage: storage, initialProxyDetails, ruleIndexedDB,
      onEffectiveRecovery: (id) => boot.push(id),
    });
    Assert.deepEqual(boot, [generation.id]);
    const api = h.context.mv3Effective;
    Assert.equal((await api.recover()).id, generation.id);
    Assert.deepEqual(h.getLocalStorage()[api.STORAGE_KEY], storage[api.STORAGE_KEY]);
    const status = await h.callRpc('getConfigurationStatus');
    Assert.ok(status.active && status.pending);
    Assert.equal(h.counts.proxySettingsWrites, 0);
    start(h, 'legacy-active');
    Assert.equal((await challenge(h, 'legacy-active')).authCredentials.password, 'synthetic-A');
  });

  it('still requires durable journal resolution and rejects unreadable committed references', async function() {
    const {storage, generation, initialProxyDetails} = await original();
    const key = 'mv3EffectiveConfigurations';
    storage[key].transaction = {previousId: generation.id, candidateId: generation.id, phase: 'prepared'};
    const h = await createRuntimeHarness({
      initialLocalStorage: storage, initialProxyDetails, ruleIndexedDB,
    });
    await Assert.rejects(h.context.mv3Effective.recover(), {code: 'RULE_STORAGE_FAILED'});
    Assert.deepEqual(h.getLocalStorage()[key].transaction, storage[key].transaction);
    const old = h.getState();
    old.pacMods.rules = {$rcbRuleBlocks: 1, hashes: [], length: 1, digest: '0'.repeat(64)};
    await new Promise((resolve) => h.chromeApi.storage.local.set({mv3State: old}, resolve));
    await Assert.rejects(h.context.mv3State.loadState(), {code: 'RULE_STORAGE_FAILED'});
  });
});

describe('Chromium personal rule capacity', function() {
  it('rejects rule growth at the limit on both Saved and composite site actions', async function() {
    const h = await createRuntimeHarness();
    const limit = h.context.rcbRuleBudget.MAX_RULES;
    let mods = await h.callRpc('getPacMods');
    const rule = (i) => ({pattern: 'r' + i.toString(36) + '.test', action: 'DIRECT', enabled: true});
    mods.rules = Array.from({length: limit - 1}, (_, i) => rule(i));
    await h.callRpc('setPacMods', {pacMods: mods});
    mods = await h.callRpc('getPacMods');
    mods.rules.push(rule(limit - 1));
    await h.callRpc('setPacMods', {pacMods: mods});
    const before = h.getState();
    const revision = before.savedRevision;
    const {effectiveId} = await h.callRpc('getConfigurationStatus');
    const writes = h.counts.proxySettingsWrites;

    const composite = await h.callRpc('applySiteConfiguration', {
      expectedRevision: revision, expectedEffectiveId: effectiveId, applyAll: true,
      tabUrl: 'https://extra.example/', mode: 'direct', scope: 'host',
    });
    Assert.equal(composite.ok, false);
    Assert.equal(composite.error.code, 'RULE_COUNT_LIMIT');
    Assert.equal(composite.saved, false);
    Assert.equal(h.getState().pacWorkflowGeneration, before.pacWorkflowGeneration);

    mods = await h.callRpc('getPacMods');
    mods.rules.push(rule(limit));
    const direct = await h.callRpcRaw('setPacMods', {pacMods: mods, expectedRevision: revision});
    Assert.equal(direct.error.code, 'RULE_COUNT_LIMIT');
    Assert.equal(h.getState().savedRevision, revision);
    Assert.equal(h.getState().pacMods.rules.length, limit);
    Assert.equal(h.counts.proxySettingsWrites, writes);
  }).timeout(15000);

  it('enforces pattern bytes and allows an older oversized list to shrink', async function() {
    const h = await createRuntimeHarness();
    const budget = h.context.rcbRuleBudget;
    const makeRule = (i) => ({
      pattern: [String(i).padStart(6, '0'), ...Array(3).fill('a'.repeat(60)), 'test'].join('.'),
      action: 'DIRECT', enabled: true,
    });
    const rowBytes = JSON.stringify(makeRule(0).pattern).length + 1;
    const baseBytes = budget.measure('chromium', {}).bytes;
    const underLimit = Math.floor((budget.MAX_PATTERN_BYTES - baseBytes + 1) / rowBytes);
    let mods = await h.callRpc('getPacMods');
    mods.rules = Array.from({length: underLimit}, (_, i) => makeRule(i));
    await h.callRpc('setPacMods', {pacMods: mods});
    mods = await h.callRpc('getPacMods');
    mods.rules.push(makeRule(underLimit));
    const atLimit = h.getState();
    const result = await h.callRpcRaw('setPacMods', {pacMods: mods});
    Assert.equal(result.error.code, 'RULE_BYTES_LIMIT');
    Assert.equal(h.getState().savedRevision, atLimit.savedRevision);

    // Seed existing storage as a profile written before the budget was added.
    const extra = [makeRule(underLimit), makeRule(underLimit + 1)];
    await new Promise((resolve) => h.chromeApi.storage.local.set({
      mv3State: Object.assign({}, atLimit, {
        pacMods: Object.assign({}, atLimit.pacMods, {rules: atLimit.pacMods.rules.concat(extra)}),
      }),
    }, resolve));
    mods = await h.callRpc('getPacMods');
    mods.noDirect = !mods.noDirect;
    await h.callRpc('setPacMods', {pacMods: mods});
    mods = await h.callRpc('getPacMods');
    mods.rules.pop();
    await h.callRpc('setPacMods', {pacMods: mods});
    Assert.equal(h.getState().savedRevision, atLimit.savedRevision + 2);
    Assert.equal(h.getState().pacMods.rules.length, underLimit + 1);
  }).timeout(15000);

  it('distinguishes a rejected Saved write and preserves Effective and its auth', async function() {
    const h = await active();
    const before = h.getState();
    const generation = await effective(h);
    const writes = h.counts.proxySettingsWrites;
    const restore = rejectLocalWrites(h, (values) =>
      values.mv3State && values.mv3State.savedRevision > before.savedRevision);
    const result = await h.callRpcRaw('setPacMods', {
      expectedRevision: before.savedRevision,
      pacMods: Object.assign(await h.callRpc('getPacMods'), {ownProxies: [proxy('synthetic-B')],
        rules: [{pattern: 'new.example', action: 'DIRECT', enabled: true}]}),
    });
    Assert.equal(result.error.code, 'RULE_STORAGE_FAILED');
    Assert.equal(result.error.details.stage, 'save');
    Assert.equal(h.getState().savedRevision, before.savedRevision);
    Assert.deepEqual(h.getState().pacMods, before.pacMods);
    Assert.equal((await effective(h)).id, generation.id);
    Assert.equal(h.counts.proxySettingsWrites, writes);
    start(h, 'capacity-save');
    Assert.equal((await challenge(h, 'capacity-save')).authCredentials.password, 'synthetic-A');
    restore();
    Assert.equal(await save(h), before.savedRevision + 1);
  });

  it('propagates a failed block store write to the composite popup without losing the generation', async function() {
    const h = await active();
    const generation = await effective(h);
    const revision = h.getState().savedRevision;
    const base = h.context.mv3Storage;
    h.context.mv3Storage = Object.freeze(Object.assign({}, base, {
      async set(items, ...args) {
        if (items.mv3State && items.mv3State.savedRevision > revision) {
          throw Object.assign(new Error('RULE_STORAGE_FAILED'), {code: 'RULE_STORAGE_FAILED'});
        }
        return base.set(items, ...args);
      },
    }));
    const rejected = await h.callRpc('applySiteConfiguration', {tabUrl: 'https://assigned.example/',
      mode: 'direct', scope: 'host', expectedRevision: revision, expectedEffectiveId: generation.id});
    Assert.equal(rejected.ok, false);
    Assert.equal(rejected.error.code, 'RULE_STORAGE_FAILED');
    Assert.equal(h.getState().savedRevision, revision);
    Assert.equal((await effective(h)).id, generation.id);
  });

  it('preflights the browser-advertised quota before writing Saved', async function() {
    const h = await active();
    const before = h.getState();
    const local = h.chromeApi.storage.local;
    local.QUOTA_BYTES = 5 * 1024 * 1024;
    local.getBytesInUse = (keys, callback) => {
      const storage = h.getLocalStorage();
      const bytes = keys === null ? local.QUOTA_BYTES : keys.reduce((size, key) =>
        size + Buffer.byteLength(key) + Buffer.byteLength(JSON.stringify(storage[key])), 0);
      callback(bytes);
    };
    let attempted = false;
    const set = local.set;
    local.set = (values, callback) => {
      if (values.mv3State && values.mv3State.savedRevision > before.savedRevision) attempted = true;
      return set(values, callback);
    };
    const mods = await h.callRpc('getPacMods');
    mods.rules.push({pattern: 'growth.example', action: 'DIRECT', enabled: true});
    const result = await h.callRpcRaw('setPacMods', {pacMods: mods});
    Assert.equal(result.error.code, 'RULE_STORAGE_FAILED');
    Assert.equal(result.error.details.stage, 'save');
    Assert.equal(result.error.details.reason, 'quota');
    Assert.equal(attempted, false);
    Assert.deepEqual(h.getState().pacMods, before.pacMods);
  });

  it('reconciles post-switch storage failure from live PAC without changing bound credentials', async function() {
    const h = await active();
    const generation = await effective(h);
    start(h, 'capacity-old-request');
    const savedRevision = await save(h, {rules: [
      {pattern: 'new.example', action: 'DIRECT', enabled: true},
    ]});
    const writes = h.counts.proxySettingsWrites;
    let rejected = false;
    const restore = rejectLocalWrites(h, (values) => {
      const journal = values.mv3EffectiveConfigurations;
      if (!journal || journal.transaction || journal.effectiveId === generation.id || rejected) {
        return false;
      }
      rejected = true;
      return true;
    });
    const result = await h.callRpc('applySavedConfiguration', {
      expectedRevision: savedRevision, expectedEffectiveId: generation.id,
    });
    restore();
    Assert.equal(rejected, true);
    Assert.equal(result.error.code, 'RULE_STORAGE_FAILED');
    Assert.equal(result.error.details.stage, 'recovery');
    Assert.equal(result.previousActive, false);
    Assert.equal(result.configuration.active, true);
    Assert.equal(result.configuration.pending, false);
    Assert.equal(h.counts.proxySettingsWrites, writes + 1);
    Assert.equal((await challenge(h, 'capacity-old-request')).authCredentials.password, 'synthetic-A');
    start(h, 'capacity-new-request');
    Assert.equal((await challenge(h, 'capacity-new-request')).authCredentials.password, 'synthetic-B');
  });

  it('reports a cooked artifact quota refusal before handing the PAC to Chromium', async function() {
    const h = await active();
    const generation = await effective(h);
    const savedRevision = await save(h, {rules: [
      {pattern: 'artifact-growth.example', action: 'DIRECT', enabled: true},
    ]});
    const writes = h.counts.proxySettingsWrites;
    h.context.mv3PacArtifacts = Object.assign({}, h.context.mv3PacArtifacts, {
      async putCookedPacArtifact() {
        const error = new Error('Synthetic storage is full');
        error.name = 'QuotaExceededError';
        throw error;
      },
    });
    const result = await h.callRpc('applySavedConfiguration', {
      expectedRevision: savedRevision, expectedEffectiveId: generation.id,
    });
    Assert.equal(result.error.code, 'RULE_STORAGE_FAILED');
    Assert.equal(result.error.details.stage, 'prepare');
    Assert.equal(result.previousActive, true);
    Assert.equal(h.counts.proxySettingsWrites, writes);
    Assert.equal(h.getState().savedRevision, savedRevision);
  });

  it('distinguishes a rejected journal preparation from native proxy control', async function() {
    const h = await active();
    const generation = await effective(h);
    const savedRevision = await save(h);
    const before = h.getProxyDetails();
    const writes = h.counts.proxySettingsWrites;
    const restore = rejectLocalWrites(h, (values) => {
      const journal = values.mv3EffectiveConfigurations;
      return journal && journal.transaction && journal.transaction.phase === 'prepared';
    });
    const result = await h.callRpc('applySavedConfiguration', {
      expectedRevision: savedRevision, expectedEffectiveId: generation.id,
    });
    Assert.equal(result.ok, false);
    Assert.equal(result.error.code, 'RULE_STORAGE_FAILED');
    Assert.equal(result.error.details.stage, 'prepare');
    Assert.equal(result.previousActive, true);
    Assert.equal(h.counts.proxySettingsWrites, writes);
    Assert.deepEqual(h.getProxyDetails(), before);
    start(h, 'capacity-prepare');
    Assert.equal((await challenge(h, 'capacity-prepare')).authCredentials.password, 'synthetic-A');
    restore();
    const retry = await h.callRpc('applySavedConfiguration', {
      expectedRevision: savedRevision, expectedEffectiveId: generation.id,
    });
    Assert.equal(retry.ok, true);
    start(h, 'capacity-retry');
    Assert.equal((await challenge(h, 'capacity-retry')).authCredentials.password, 'synthetic-B');
  });
});

function profiledMods() {

  const ownProxies = [proxy(), Object.assign(proxy('synthetic-second'), {host: 'profile-proxy.example'})];
  const profiles = ownProxies.map(({type, host, port}, index) => ({
    id: 'selection-' + index, name: 'Profile ' + index, kind: 'own', type, host, port,
  }));
  const rules = ['assigned.example', 'retained.example'].map((pattern) =>
    ({pattern, action: 'PROXY', enabled: true}));
  return {ownProxies, rules, rulePolicy: {profiles, groups: [],
    assignments: rules.map(({pattern}) => ({pattern, profileId: profiles[1].id}))}};

}

describe('Chromium profiled Effective generations', function() {
  it('keeps Saved reassignment separate, and keeps request credentials bound across Apply', async function() {
    const h = await createRuntimeHarness({pacMods: profiledMods()});
    const result = await h.audit.applyCookedPacAndPersist({});
    Assert.equal(result.ok, true, result.error && result.error.code);
    const before = await effective(h);
    const tabUrl = 'https://assigned.example/path';
    Assert.equal((await h.callRpc('getPopupState', {tabUrl})).effectiveProfileName, 'Profile 1');
    h.events.webBeforeRequest.dispatch({requestId: 'profile-before', url: tabUrl});
    Assert.equal((await challenge(h, 'profile-before', 'profile-proxy.example'))
        .authCredentials.password, 'synthetic-second');

    let edits = await h.callRpc('getPacMods');
    delete edits.rulePolicy;
    edits.noDirect = !edits.noDirect;
    await h.callRpc('setPacMods', {pacMods: edits});
    edits = await h.callRpc('getPacMods');
    Assert.equal(edits.rulePolicy.assignments[0].profileId, 'selection-1');
    const invalid = await h.callRpc('getPacMods');
    invalid.ownProxies[1].enabled = false;
    const rejected = await h.callRpcRaw('setPacMods', {pacMods: invalid});
    Assert.equal(rejected.error.code, 'RULE_PROFILE_REQUIRED');
    Assert.equal((await effective(h)).id, before.id);

    edits.rulePolicy.assignments[0].profileId = 'selection-0';
    await h.callRpc('setPacMods', {pacMods: edits});
    const pending = await h.callRpc('getPopupState', {tabUrl});
    Assert.equal(pending.effectiveProfileName, 'Profile 1');
    Assert.equal(pending.savedProfileName, 'Profile 0');
    Assert.equal(pending.configuration.pending, true);
    Assert.ok(pending.configuration.pendingCategories.includes('siteRules'));
    Assert.ok(pending.savedRoute);
    const applied = await h.callRpc('applySavedConfiguration', {
      expectedRevision: pending.configuration.savedRevision, expectedEffectiveId: before.id,
    });
    Assert.equal(applied.ok, true, applied.error && applied.error.code);
    Assert.equal((await h.callRpc('getPopupState', {tabUrl})).effectiveProfileName, 'Profile 0');
    Assert.equal((await challenge(h, 'profile-before', 'profile-proxy.example'))
        .authCredentials.password, 'synthetic-second');
    h.events.webBeforeRequest.dispatch({requestId: 'profile-after', url: tabUrl});
    Assert.equal((await challenge(h, 'profile-after')).authCredentials.password, 'synthetic-A');
  });

  it('exposes an inherited profile separately from an exact site rule and confirms its removal', async function() {
    const mods = profiledMods();
    mods.rules[0].pattern = '*.assigned.example';
    mods.rulePolicy.assignments[0].pattern = '*.assigned.example';
    mods.rules.push({pattern: 'watch.assigned.example', action: 'PROXY', enabled: true});
    const h = await createRuntimeHarness({pacMods: mods});
    Assert.equal((await h.audit.applyCookedPacAndPersist({})).ok, true);
    const popup = () => h.callRpc('getPopupState', {tabUrl: 'https://watch.assigned.example/'});
    const active = await popup();
    Assert.equal(active.siteRule.pattern, 'watch.assigned.example');
    Assert.deepEqual(Object.assign({}, active.effectiveAssignment),
        {source: 'manual', pattern: '*.assigned.example'});
    const edits = await h.callRpc('getPacMods');
    edits.rulePolicy.assignments.shift();
    await h.callRpc('setPacMods', {pacMods: edits});
    const pending = await popup();
    Assert.equal(pending.profileRemoved, true);
    Assert.equal(pending.savedProfileName, undefined);
    Assert.equal(pending.effectiveProfileName, 'Profile 1');
  });

  it('prunes just the assignment of the rule explicitly changed in the popup', async function() {
    const h = await createRuntimeHarness({pacMods: profiledMods()});
    Assert.equal((await h.audit.applyCookedPacAndPersist({})).ok, true);
    const before = await h.callRpc('getConfigurationStatus');
    const applied = await h.callRpc('applySiteConfiguration', {tabUrl: 'https://assigned.example/',
      mode: 'direct', scope: 'host', expectedRevision: before.savedRevision,
      expectedEffectiveId: before.effectiveId});
    Assert.equal(applied.ok, true, applied.error && applied.error.code);
    Assert.deepEqual(h.getState().pacMods.rulePolicy.assignments,
        [{pattern: 'retained.example', profileId: 'selection-1'}]);
    Assert.equal((await h.callRpc('getPopupState', {tabUrl: 'https://assigned.example/'}))
        .effectiveProfileName, undefined);
  });
});

describe('Chromium Saved and Effective generations', function() {
  it('imports Antizapret as data and applies only the displayed Saved revision', async function() {
    const h = await active();
    const before = await effective(h);
    const downloads = h.counts.pacDownloads;
    const writes = h.counts.proxySettingsWrites;
    const text = [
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
      'throw new Error("synthetic input code");',
    ].join('\n');
    const imported = await h.callRpc('importLocalAntizapret', {
      text, expectedRevision: h.getState().savedRevision,
    });
    const saved = h.getState();
    Assert.equal(saved.currentPacProviderKey, 'antizapret-local');
    Assert.ok(saved.localAntizapretCache.artifactRef);
    Assert.equal((await effective(h)).id, before.id);
    Assert.equal(h.counts.proxySettingsWrites, writes);
    Assert.equal(h.counts.pacDownloads, downloads);
    Assert.equal((await h.callRpc('checkRoutingSource', {providerKey: 'antizapret-local'})).code, 'ready');
    const invalid = await h.callRpcRaw('importLocalAntizapret', {
      text: '<html>Forbidden</html>', expectedRevision: imported.savedRevision,
    });
    Assert.equal(invalid.error.code, 'ANTIZAPRET_INVALID_PAC');
    Assert.equal(h.getState().savedRevision, imported.savedRevision);
    const applied = await h.callRpc('applySavedConfiguration', {
      expectedRevision: imported.savedRevision, expectedEffectiveId: before.id,
    });
    Assert.equal(applied.ok, true);
    const next = await effective(h);
    Assert.equal(next.pacCache.artifactRef, saved.localAntizapretCache.artifactRef);
    Assert.equal((await h.callRpc('exportConfiguration', {support: true})).diagnostics.sourceAvailable, true);
    const cooked = h.getProxyDetails().value.pacScript.data;
    Assert.doesNotMatch(cooked, /input code|known\.test|synthetic-A/);
    const pac = Vm.createContext({});
    Vm.runInContext(cooked, pac);
    const route = pac.FindProxyForURL;
    Assert.equal(route('https://ordinary.example/', 'ordinary.example'), 'HTTPS proxy.example:8443');
    Assert.equal(route('https://192.0.2.10/', '192.0.2.10'), 'HTTPS proxy.example:8443');
    Assert.equal(route('https://198.51.100.1/', '198.51.100.1'), 'DIRECT');
    const popup = await h.callRpc('getPopupState', {tabUrl: ''});
    Assert.equal(popup.routingData.source, 'antizapret-local');
    Assert.equal(popup.routingData.canCheck, false);
    start(h, 'imported-pac');
    Assert.equal((await challenge(h, 'imported-pac')).authCredentials.password, 'synthetic-A');
  });

  it('popup routing update uses Effective source and credentials without applying pending Saved', async function() {
    const h = await active();
    const before = await effective(h);
    await save(h);
    await h.callRpc('setCurrentPacProvider', {providerKey: 'Антицензорити'});
    const revision = h.getState().savedRevision;
    h.setDownloadResult(h.createDownloadResult(CHANGED_RAW_PAC));
    const downloads = h.counts.pacDownloads;
    const results = await Promise.all([h.callRpc('refreshRoutingData'), h.callRpc('refreshRoutingData')]);
    Assert.equal(results[0].status, 'APPLIED');
    Assert.equal(results[1].status, 'APPLIED');
    Assert.equal(h.counts.pacDownloads, downloads + 1);
    const after = await effective(h);
    Assert.equal(after.config.currentPacProviderKey, before.config.currentPacProviderKey);
    Assert.equal(h.getState().savedRevision, revision);
    Assert.equal(h.getState().currentPacProviderKey, 'Антицензорити');
    start(h, 'popup-update');
    Assert.equal((await challenge(h, 'popup-update')).authCredentials.password, 'synthetic-A');
    Assert.equal(h.counts.proxySettingsClears, 0);
    const popup = await h.callRpc('getPopupState', {tabUrl: ''});
    Assert.equal(popup.routingData.source, 'antizapret');
    Assert.equal(popup.configuration.pending, true);
    Assert.doesNotMatch(JSON.stringify(popup.routingData), /synthetic|password|url|proxy\.example/);
  });

  it('popup routing update stays OFF and reports failed downloads without discarding Effective', async function() {
    const h = await active();
    const before = await effective(h);
    h.setDownloadResult({ok: false, status: 'error', error: {code: 'PAC_DOWNLOAD_FAILED',
      message: 'synthetic-private-query'}});
    Assert.equal((await h.callRpc('refreshRoutingData')).status, 'FAILED');
    Assert.equal((await effective(h)).id, before.id);
    await h.callRpc('clearProxy');
    h.setDownloadResult(h.createDownloadResult(CHANGED_RAW_PAC));
    const sets = h.counts.proxySettingsWrites;
    Assert.equal((await h.callRpc('refreshRoutingData')).status, 'PREPARED');
    Assert.equal(h.counts.proxySettingsWrites, sets);
    Assert.equal((await h.callRpc('getConfigurationStatus')).active, false);
    await h.callRpc('setCurrentPacProvider', {providerKey: 'onlyOwnSites'});
    const downloads = h.counts.pacDownloads;
    Assert.equal((await h.callRpc('refreshRoutingData')).status, 'UNAVAILABLE');
    Assert.equal(h.counts.pacDownloads, downloads);
  });

  it('projects clean and pending categories independently of storage object-key order', async function() {

    const h = await active();
    const storage = h.getLocalStorage();
    const store = storage[h.context.mv3Effective.STORAGE_KEY];
    for (const record of store.records) {
      record.config = JSON.parse(JSON.stringify(record.config, (_key, item) =>
        item && typeof item === 'object' && !Array.isArray(item) ?
          Object.fromEntries(Object.keys(item).sort().map((key) => [key, item[key]])) : item));
    }
    const resumed = await createRuntimeHarness({initialLocalStorage: storage,
      pacMods: h.getState().pacMods, initialProxyDetails: h.getProxyDetails()});
    Assert.equal((await resumed.callRpc('getConfigurationStatus')).pending, false);
    const mods = await resumed.callRpc('getPacMods');
    mods.rules.push({pattern: 'new.example', action: 'DIRECT', enabled: true});
    await resumed.callRpc('setPacMods', {pacMods: mods});
    Assert.deepEqual(Array.from((await resumed.callRpc('getConfigurationStatus')).pendingCategories), ['siteRules']);

  });

  it('projects credential-only pending changes without credential material', async function() {

    const h = await active();
    const before = await h.callRpc('getConfigurationStatus');
    Assert.equal(before.pending, false);
    await save(h);
    const status = await h.callRpc('getConfigurationStatus');
    Assert.equal(status.active, true);
    Assert.equal(status.pending, true);
    Assert.equal(status.effectiveId, before.effectiveId);
    Assert.ok(status.pendingCategories.includes('proxyConnections'));
    Assert.doesNotMatch(JSON.stringify(status), /synthetic-|proxy\.example|username|password/);

  });

  it('serializes two UI Saves from one revision and rejects the second', async function() {

    const h = await active();
    const status = await h.callRpc('getConfigurationStatus');
    const mods = await h.callRpc('getPacMods');
    const results = await Promise.all([false, true].map((noDirect) => h.callRpcRaw('setPacMods', {
      expectedRevision: status.savedRevision,
      pacMods: Object.assign({}, mods, {ownProxies: [proxy('changed')], noDirect}),
    })));
    Assert.equal(results.filter((value) => value.ok).length, 1);
    Assert.equal(results.find((value) => !value.ok).error.code, 'SAVED_REVISION_CHANGED');
    Assert.equal((await effective(h)).id, status.effectiveId);

  });

  it('applies already Saved rules without rewriting the credential revision', async function() {
    const h = await active();
    const savedRevision = await save(h, {rules: [{pattern: 'exact.test', action: 'PROXY'}]});
    const before = h.getState();
    const previous = await effective(h);
    const writes = h.counts.proxySettingsWrites;
    const result = await h.callRpc('applySavedConfiguration', {
      expectedRevision: savedRevision, expectedEffectiveId: previous.id,
    });
    Assert.equal(result.ok, true);
    Assert.equal(result.configuration.pending, false);
    Assert.equal(h.counts.proxySettingsWrites, writes + 1);
    Assert.equal(h.getState().savedRevision, savedRevision);
    Assert.equal(h.getState().pacModsRevision, before.pacModsRevision);
    Assert.deepEqual(h.getState().pacMods, before.pacMods);
    Assert.notEqual((await effective(h)).id, previous.id);
  });

  it('rejects stale Options Apply without promoting latest Saved', async function() {

    const h = await active();
    const status = await h.callRpc('getConfigurationStatus');
    await save(h);
    const result = await h.callRpcRaw('applySavedConfiguration', {
      expectedRevision: status.savedRevision, expectedEffectiveId: status.effectiveId,
    });
    Assert.equal(result.error.code, 'SAVED_REVISION_CHANGED');
    Assert.equal((await effective(h)).id, status.effectiveId);

  });

  it('separates a different pending site rule and refuses to overwrite it from the popup', async function() {

    const h = await active();
    const tabUrl = 'https://sub.example.com/';
    await save(h, {exceptions: [{pattern: '*.example.com', action: 'DIRECT'}]});
    const snapshot = await h.callRpc('getPopupState', {tabUrl});
    Assert.equal(snapshot.mode, 'auto');
    Assert.equal(snapshot.savedRoute.mode, 'direct');
    Assert.equal(snapshot.savedRoute.pattern, '*.example.com');
    const before = h.getState().savedRevision;
    const result = await h.callRpcRaw('applySiteConfiguration', {
      expectedRevision: before, expectedEffectiveId: snapshot.configuration.effectiveId,
      tabUrl, mode: 'proxy', scope: 'host', applyAll: true,
    });
    Assert.equal(result.error.code, 'SAVED_REVISION_CHANGED');
    Assert.equal(h.getState().savedRevision, before);

  });

  it('reports the active source when an empty source choice is still pending', async function() {
    const h = await active();
    await h.callRpc('setCurrentPacProvider', {providerKey: null});
    const {diagnostics} = await h.callRpc('exportConfiguration', {support: true});
    Assert.equal(diagnostics.active, true);
    Assert.equal(diagnostics.pending, true);
    Assert.equal(diagnostics.sourceAvailable, true);
    Assert.equal(diagnostics.settings.saved.source, 'none');
  });

  it('allows Direct with an inactive legacy wildcard while still checking a new Proxy rule', async function() {

    const h = await createRuntimeHarness({pacMods: {rules: [{pattern: '*..', action: 'PROXY'}]}});
    const tabUrl = 'https://one.example.org/';
    const snapshot = await h.callRpc('getPopupState', {tabUrl});
    Assert.equal(snapshot.mode, 'auto');
    Assert.equal(snapshot.proxyCandidates.available, false);
    const saveMode = (siteMode) => h.callRpc('applyPopupChanges', {
      operation: 'save', expectedRevision: h.getState().savedRevision, tabUrl,
      draft: {siteMode, siteScope: 'host'},
    });
    const direct = await saveMode('direct');
    Assert.equal(direct.ok, true, direct.error && direct.error.code);
    Assert.equal(h.getState().pacMods.rules[0].pattern, '*..');
    const before = h.getState().savedRevision;
    const rejected = await saveMode('proxy');
    Assert.equal(rejected.error.code, 'PROXY_RULE_NO_CANDIDATE');
    Assert.equal(h.getState().savedRevision, before);

  });

  it('requires explicit popup confirmation before saving or applying pending settings', async function() {

    const h = await active();
    await save(h);
    const status = await h.callRpc('getConfigurationStatus');
    const result = await h.callRpcRaw('applySiteConfiguration', {
      expectedRevision: status.savedRevision, expectedEffectiveId: status.effectiveId,
      tabUrl: 'https://sub.example.com/', mode: 'direct', scope: 'domain', applyAll: false,
    });
    Assert.equal(result.error.code, 'PENDING_CONFIRMATION_REQUIRED');
    Assert.equal(h.getState().savedRevision, status.savedRevision);
    Assert.equal((await effective(h)).id, status.effectiveId);

  });

  it('popup confirmation promotes the exact patched revision without Clear', async function() {

    const h = await active();
    await save(h);
    const status = await h.callRpc('getConfigurationStatus');
    const result = await h.callRpc('applySiteConfiguration', {
      expectedRevision: status.savedRevision, expectedEffectiveId: status.effectiveId,
      tabUrl: 'https://sub.example.com/', mode: 'direct', scope: 'domain', applyAll: true,
    });
    Assert.equal(result.ok, true);
    Assert.equal((await effective(h)).savedRevision, status.savedRevision + 1);
    Assert.equal((await h.callRpc('getConfigurationStatus')).pending, false);
    Assert.equal(h.counts.proxySettingsClears, 0);
    start(h, 'confirmed');
    Assert.equal((await challenge(h, 'confirmed')).authCredentials.password, 'synthetic-B');
    Assert.equal((await h.callRpc('getPopupState', {tabUrl: 'https://sub.example.com/'})).mode, 'direct');

  });

  it('rejects confirmation when a provider refresh changed Effective identity', async function() {

    const h = await active();
    const status = await h.callRpc('getConfigurationStatus');
    await h.audit.applyCookedPacAndPersist({});
    const result = await h.callRpcRaw('applySiteConfiguration', {
      expectedRevision: status.savedRevision, expectedEffectiveId: status.effectiveId,
      tabUrl: 'https://example.com/', mode: 'direct', scope: 'host', applyAll: true,
    });
    Assert.equal(result.error.code, 'SAVED_REVISION_CHANGED');
    Assert.equal(h.getState().savedRevision, status.savedRevision);

  });

  it('keeps a successfully Saved site patch when candidate cooking fails', async function() {

    const h = await active();
    const status = await h.callRpc('getConfigurationStatus');
    h.context.mv3PacCook = Object.assign({}, h.context.mv3PacCook, {
      cookPac: async () => {
        throw new Error('synthetic cooking failure');
      },
    });
    const result = await h.callRpc('applySiteConfiguration', {
      expectedRevision: status.savedRevision, expectedEffectiveId: status.effectiveId,
      tabUrl: 'https://example.com/', mode: 'direct', scope: 'host', applyAll: false,
    });
    Assert.equal(result.ok, false);
    Assert.equal(result.saved, true);
    Assert.equal(result.previousActive, true);
    Assert.equal((await effective(h)).id, status.effectiveId);
    Assert.equal(h.getState().savedRevision, status.savedRevision + 1);

  });
  it('Save-only password changes preserve Effective and active authentication', async function() {

    const h = await active();
    const before = await effective(h);
    const revision = await save(h);
    const after = await effective(h);
    Assert.ok(revision > before.savedRevision);
    Assert.deepEqual(after, before);
    start(h, 'after-save');
    Assert.equal((await challenge(h, 'after-save')).authCredentials.password, 'synthetic-A');

  });

  it('avoids rereading credential-free lists and invalidates the shortcut on promotion', async function() {
    const h = await createRuntimeHarness();
    const api = h.context.mv3Effective;
    await api.bindRequest({requestId: 'first'});
    h.resetCounts();
    await api.bindRequest({requestId: 'second'});
    Assert.equal(h.counts.storageGets, 1, 'only the session binding table should be read');
    Assert.equal(h.counts.storageSets, 1, 'a null binding must still survive redirects');
    await save(h);
    await api.bindRequest({requestId: 'before-apply'});
    Assert.equal((await h.audit.cookPacAndPersist({})).ok, true);
    Assert.equal((await h.audit.applyCookedPacAndPersist({})).ok, true);
    const current = await effective(h);
    await api.bindRequest({requestId: 'before-apply'});
    await api.bindRequest({requestId: 'after-apply'});
    const bindings = h.getSessionStorage()[api.SESSION_KEY].entries;
    const generation = (key) => bindings.find((entry) => entry.requestId === key).generationId;
    Assert.equal(generation('first'), null);
    Assert.equal(generation('second'), null);
    Assert.equal(generation('before-apply'), null);
    Assert.equal(generation('after-apply'), current.id);
  });

  it('collects completed request generations using the bindings just persisted in the queue', async function() {

    const h = await active();
    const api = h.context.mv3Effective;
    const old = await effective(h);
    await api.bindRequest({requestId: 'old-first'});
    await api.bindRequest({requestId: 'old-last'});
    await save(h);
    Assert.equal((await h.audit.applyCookedPacAndPersist({})).ok, true);
    const current = await effective(h);
    await api.bindRequest({requestId: 'current'});
    h.resetCounts();

    await api.releaseRequest({requestId: 'old-first'});
    Assert.equal(h.counts.storageGets, 2);
    Assert.equal(h.counts.storageSets, 1);
    Assert.ok(h.getLocalStorage()[api.STORAGE_KEY].records.some((record) => record.id === old.id));
    Assert.equal((await challenge(h, 'old-last')).authCredentials.password, 'synthetic-A');
    await api.releaseRequest({requestId: 'old-last'});
    Assert.deepEqual(h.getLocalStorage()[api.STORAGE_KEY].records.map((record) => record.id),
        [current.id]);
    Assert.equal((await challenge(h, 'current')).authCredentials.password, 'synthetic-B');

  });

  it('keeps retained generations when persisting completed request bindings fails', async function() {

    const h = await active();
    const api = h.context.mv3Effective;
    const old = await effective(h);
    await api.bindRequest({requestId: 'old-last'});
    await save(h);
    Assert.equal((await h.audit.applyCookedPacAndPersist({})).ok, true);
    h.failNextSessionStorageSet('Synthetic completion storage failure');

    await Assert.rejects(api.releaseRequest({requestId: 'old-last'}));
    Assert.ok(h.getLocalStorage()[api.STORAGE_KEY].records.some((record) => record.id === old.id));
    Assert.equal((await challenge(h, 'old-last')).authCredentials.password, 'synthetic-A');
    await api.releaseRequest({requestId: 'old-last'});
    Assert.ok(!h.getLocalStorage()[api.STORAGE_KEY].records.some((record) => record.id === old.id));

  });

  it('promotes password-only changes with an identical PAC and a distinct generation', async function() {

    const h = await active();
    const before = await effective(h);
    await save(h);
    const applied = await h.audit.applyCookedPacAndPersist({
      expectedRevision: h.getState().savedRevision,
    });
    Assert.equal(applied.ok, true);
    const after = await effective(h);
    Assert.notEqual(after.id, before.id);
    Assert.equal(after.cookedPacCache.cookedPacSha256, before.cookedPacCache.cookedPacSha256);
    start(h, 'new');
    Assert.equal((await challenge(h, 'new')).authCredentials.password, 'synthetic-B');
    Assert.equal(h.counts.proxySettingsClears, 0);

  });

  it('binds matching routing and credentials for a PAC-changing Apply', async function() {

    const h = await active();
    const before = await effective(h);
    await save(h, {exceptions: [{pattern: 'synthetic.example', action: 'PROXY', enabled: true}]});
    Assert.equal((await h.audit.cookPacAndPersist({})).ok, true);
    Assert.equal((await h.audit.applyCookedPacAndPersist({})).ok, true);
    const after = await effective(h);
    Assert.notEqual(after.cookedPacCache.cookedPacSha256, before.cookedPacCache.cookedPacSha256);
    start(h, 'new-route');
    Assert.equal((await challenge(h, 'new-route')).authCredentials.password, 'synthetic-B');

  });

  it('rejects an explicit stale Saved revision without a proxy write', async function() {

    const h = await active();
    const before = await effective(h);
    await save(h);
    h.resetCounts();
    Assert.equal((await h.audit.applyCookedPacAndPersist({expectedRevision: before.savedRevision})).status, 'stale');
    Assert.equal(h.counts.proxySettingsWrites, 0);
    Assert.equal((await effective(h)).id, before.id);

  });

  it('does not switch to latest Saved after preparing an older revision', async function() {

    const h = await active();
    const before = await effective(h);
    const gate = h.blockCookedArtifactRead();
    const applying = h.audit.applyCookedPacAndPersist({});
    await gate.started;
    await save(h);
    gate.release();
    Assert.equal((await applying).status, 'stale');
    Assert.equal((await effective(h)).id, before.id);

  });

  it('keeps old Effective serving when candidate validation fails', async function() {

    const h = await active();
    const before = await effective(h);
    await save(h, {noDirect: true});
    Assert.equal((await h.audit.applyCookedPacAndPersist({})).ok, false);
    Assert.equal((await effective(h)).id, before.id);
    start(h, 'after-failure');
    Assert.equal((await challenge(h, 'after-failure')).authCredentials.password, 'synthetic-A');

  });

  it('keeps request-start generation A through same-endpoint B and repeated challenges', async function() {

    const h = await active();
    start(h, 'A-request');
    await save(h);
    await h.audit.applyCookedPacAndPersist({});
    Assert.equal((await challenge(h, 'A-request')).authCredentials.password, 'synthetic-A');
    start(h, 'A-request'); // redirect: same request ID, never rebind
    Assert.equal((await challenge(h, 'A-request')).authCredentials.password, 'synthetic-A');
    Assert.equal((await challenge(h, 'A-request')).cancel, true);
    start(h, 'B-request');
    Assert.equal((await challenge(h, 'B-request')).authCredentials.password, 'synthetic-B');

  });

  it('denies requests starting inside the PAC promotion boundary', async function() {

    const h = await active();
    await save(h);
    const gate = h.blockProxySettingsSetCallback();
    const applying = h.audit.applyCookedPacAndPersist({});
    await gate.started;
    start(h, 'ambiguous');
    Assert.equal((await challenge(h, 'ambiguous')).cancel, true);
    gate.release();
    Assert.equal((await applying).ok, true);
    Assert.equal((await challenge(h, 'ambiguous')).cancel, true);

  });

  it('defers provider refresh through a same-PAC credential Apply and recovers after restart', async function() {

    const h = await active();
    const before = await effective(h);
    const revision = await save(h);
    const gate = h.blockProxySettingsSetCallback();
    const applying = h.callRpc('applyCookedPac', {expectedRevision: revision});
    await gate.started;
    const generation = h.getState().pacWorkflowGeneration;
    h.resetCounts();
    let refresh;
    try {
      refresh = await h.callRpc('runPeriodicUpdateNow', {applyIfSafe: false});
    } finally {
      gate.release();
    }

    Assert.equal((await applying).ok, true);
    Assert.equal(refresh.status, 'skipped');
    Assert.equal(refresh.error.code, 'PAC_OPERATION_IN_PROGRESS');
    Assert.equal(h.getState().pacWorkflowGeneration, generation);
    Assert.equal(h.counts.pacDownloads, 0);
    Assert.equal(h.counts.proxySettingsClears, 0);
    const after = await effective(h);
    Assert.equal(after.cookedPacCache.cookedPacSha256, before.cookedPacCache.cookedPacSha256);
    Assert.equal(after.savedRevision, revision);
    const restarted = await createRuntimeHarness({initialLocalStorage: h.getLocalStorage(),
      pacMods: h.getState().pacMods, initialProxyDetails: h.getProxyDetails()});
    Assert.equal((await effective(restarted)).id, after.id);
    start(restarted, 'after-refresh-and-apply');
    Assert.equal((await challenge(restarted, 'after-refresh-and-apply')).authCredentials.password,
        'synthetic-B');

  });

  it('defers the refresh alarm during Clear and leaves pending Saved settings off', async function() {

    const clock = {now: Date.now()};
    const h = await createRuntimeHarness({clock, pacMods: {ownProxies: [proxy()]}});
    Assert.equal((await h.audit.applyCookedPacAndPersist({})).ok, true);
    await save(h);
    const saved = h.getState();
    const periodicUpdate = h.context.mv3PeriodicUpdate;
    await new Promise((resolve) =>
      h.chromeApi.alarms.clear(periodicUpdate.RETRY_ALARM_NAME, resolve));
    clock.now += 13 * 60 * 60 * 1000;
    const gate = h.blockProxySettingsRead();
    const clearing = h.callRpc('clearProxy');
    await gate.started;
    const generation = h.getState().pacWorkflowGeneration;
    h.resetCounts();
    try {
      h.events.alarm.dispatch({name: periodicUpdate.ALARM_NAME});
      await h.waitForAsyncWork();
      const retry = h.getAlarms().find((alarm) => alarm.name === periodicUpdate.RETRY_ALARM_NAME);
      Assert.equal(retry && retry.scheduledTime, clock.now + 15 * 60 * 1000);
      Assert.equal(h.getState().pacWorkflowGeneration, generation);
      Assert.equal(h.counts.pacDownloads, 0);
    } finally {
      gate.release();
    }

    Assert.equal((await clearing).ok, true);
    Assert.equal(h.counts.proxySettingsWrites, 0);
    Assert.equal(h.getState().proxyApply.status, 'cleared');
    Assert.equal(h.getState().savedRevision, saved.savedRevision);
    Assert.deepEqual(h.getState().pacMods, saved.pacMods);
    Assert.equal(await effective(h), null);

  });

  for (const event of ['webCompleted', 'webError']) {
    it(`${event} releases old generation bindings and credentials`, async function() {

      const h = await active();
      const before = await effective(h);
      start(h, 'old');
      await challenge(h, 'old');
      await save(h);
      await h.audit.applyCookedPacAndPersist({});
      const api = h.context.mv3Effective;
      Assert.ok(h.getLocalStorage()[api.STORAGE_KEY].records.some((r) => r.id === before.id));
      h.events[event].dispatch({requestId: 'old', error: 'net::ERR_ABORTED'});
      await effective(h); // queue barrier
      Assert.ok(!h.getLocalStorage()[api.STORAGE_KEY].records.some((r) => r.id === before.id));
      Assert.equal((await challenge(h, 'old')).cancel, true);

    });
  }

  it('recovers old Effective with newer Saved after worker/browser recreation', async function() {

    const h = await active();
    const before = await effective(h);
    await save(h);
    const restarted = await createRuntimeHarness({
      pacMods: h.getState().pacMods, initialLocalStorage: h.getLocalStorage(),
      initialProxyDetails: h.getProxyDetails(),
    });
    Assert.equal((await effective(restarted)).id, before.id);
    start(restarted, 'restart');
    Assert.equal((await challenge(restarted, 'restart')).authCredentials.password, 'synthetic-A');

  });

  it('preserves request generation and retry budget across worker recreation', async function() {

    const h = await active();
    start(h, 'old');
    await challenge(h, 'old');
    await save(h);
    await h.audit.applyCookedPacAndPersist({});
    const restarted = await createRuntimeHarness({
      pacMods: h.getState().pacMods, initialLocalStorage: h.getLocalStorage(),
      initialProxyDetails: h.getProxyDetails(), initialSessionStorage: h.getSessionStorage(),
    });
    Assert.equal((await challenge(restarted, 'old')).authCredentials.password, 'synthetic-A');
    Assert.equal((await challenge(restarted, 'old')).cancel, true);
    start(restarted, 'fresh');
    Assert.equal((await challenge(restarted, 'fresh')).authCredentials.password, 'synthetic-B');

  });

  it('keeps the previous Effective generation when Chromium rejects a different PAC', async function() {

    const h = await active();
    const before = await effective(h);
    const liveBefore = h.getProxyDetails();
    const revision = await save(h, {noDirect: true});
    h.resetCounts();
    h.failNextProxySettingsSet('Synthetic proxy set rejection.');
    const failed = await h.callRpc('applySavedConfiguration', {
      expectedRevision: revision, expectedEffectiveId: before.id,
    });
    Assert.equal(failed.error.code, 'PROXY_SET_FAILED');
    Assert.deepEqual(h.getProxyDetails(), liveBefore);
    Assert.equal(h.counts.proxySettingsWrites, 1);
    const status = await h.callRpc('getConfigurationStatus');
    Assert.equal(status.active, true);
    Assert.equal(status.pending, true);
    Assert.equal(status.effectiveId, before.id);
    Assert.equal(status.savedRevision, revision);
    start(h, 'after-native-rejection');
    Assert.equal((await challenge(h, 'after-native-rejection')).authCredentials.password, 'synthetic-A');

  });

  it('keeps an active custom source name until Apply without exposing either address', async function() {
    const h = await createRuntimeHarness();
    await h.callRpc('clearProxy');
    const url = 'https://pac-a.example/first.pac';
    const added = await h.callRpc('addCustomPacProvider', {
      label: 'Original label', urls: [url], enabled: true,
    });
    const key = added.provider.key;
    await h.callRpc('setCurrentPacProvider', {providerKey: key});
    h.setDownloadResult(Object.assign(
        h.createDownloadResult(CHANGED_RAW_PAC), {providerKey: key, url}));
    const applied = await h.callRpc('applySavedConfiguration', {
      expectedRevision: h.getState().savedRevision, expectedEffectiveId: null,
    });
    Assert.equal(applied.ok, true);
    const current = await h.callRpc('getState');
    Assert.equal(current.activeSource, key);
    Assert.deepEqual(JSON.parse(JSON.stringify(current.activeCustomSource)),
        {label: 'Original label', renamed: false, addressesChanged: false});
    await h.callRpc('updateCustomPacProvider', {key, label: 'New label'});
    const renamed = await h.callRpc('getState');
    Assert.equal(renamed.activeCustomSource.renamed, true);
    Assert.equal(renamed.activeCustomSource.addressesChanged, false);
    await h.callRpc('updateCustomPacProvider', {key, urls: ['https://pac-b.example/second.pac']});
    const pending = await h.callRpc('getState');
    Assert.equal(pending.configuration.effectiveId, current.configuration.effectiveId);
    Assert.equal(pending.configuration.pending, true);
    Assert.equal(pending.activeSource, pending.state.currentPacProviderKey);
    Assert.deepEqual(JSON.parse(JSON.stringify(pending.activeCustomSource)),
        {label: 'Original label', renamed: true, addressesChanged: true});
    Assert.doesNotMatch(JSON.stringify(pending), /pac-[ab]\.example/u);
  });

  it('binds custom freshness, 304 and update intent to the address rather than just the key', async function() {
    const clock = {now: Date.now()};
    const h = await createRuntimeHarness({clock});
    const a = 'https://a.example/rules';
    const b = 'https://b.example/rules';
    const {provider} = await h.callRpc('addCustomPacProvider', {label: 'Original', urls: [a], enabled: true});
    const key = provider.key;
    await h.callRpc('setCurrentPacProvider', {providerKey: key});
    h.setDownloadResult((item) => Object.assign(
        h.createDownloadResult(item.urls[0] === a ? RAW_PAC : CHANGED_RAW_PAC),
        {providerKey: key, url: item.urls[0]}));
    const status = await h.callRpc('getConfigurationStatus');
    Assert.ok((await h.callRpc('applySavedConfiguration', {
      expectedRevision: status.savedRevision, expectedEffectiveId: status.effectiveId,
    })).ok);
    const popup = () => h.callRpc('getPopupState', {tabUrl: ''});
    const original = await popup();
    const sourceId = (await h.callRpc('getState')).sourceId;
    Assert.match(sourceId, /^[0-9a-f]{64}$/u);
    Assert.equal(original.sourceId, sourceId);
    await h.callRpc('updateCustomPacProvider', {key, label: 'Renamed'});
    Assert.equal((await h.callRpc('getState')).sourceId, sourceId);
    clock.now += 10000;
    h.setDownloadResult({ok: true, providerKey: key, status: 'not_modified', httpStatus: 304, url: a});
    const unchanged = await h.callRpc('runPeriodicUpdateNow', {expectedSourceId: sourceId,
      applyIfSafe: false});
    Assert.equal(unchanged.ok, true);
    const checkedAt = (await popup()).routingData.lastCheckedAt;
    Assert.ok(checkedAt > original.routingData.lastCheckedAt);
    clock.now += 10000;
    await h.callRpc('updateCustomPacProvider', {key, urls: [b]});
    const edited = await h.callRpc('getState');
    Assert.equal(edited.sourceId, sourceId);
    Assert.notEqual(edited.savedSourceId, sourceId);
    Assert.equal((await popup()).routingData.lastCheckedAt, checkedAt);
    const downloads = h.counts.pacDownloads;
    for (const method of ['downloadPac', 'cookPac', 'applyCookedPac']) {
      const staleOperation = await h.callRpc(method, {expectedSourceId: sourceId});
      Assert.equal(staleOperation.error.code, 'PROVIDER_TARGET_CHANGED');
    }
    const staleCheck = await h.callRpc('checkRoutingSource', {providerKey: key, expectedSourceId: sourceId});
    Assert.equal(staleCheck.code, 'changed');
    Assert.equal(h.counts.pacDownloads, downloads);
    h.setDownloadResult(Object.assign(h.createDownloadResult(CHANGED_RAW_PAC),
        {providerKey: key, url: b}));
    Assert.ok((await h.callRpc('downloadPac', {providerKey: key, force: true,
      expectedSourceId: edited.savedSourceId})).ok);
    Assert.equal((await popup()).routingData.lastCheckedAt, checkedAt);
    clock.now += 10000;
    h.setDownloadResult({ok: true, providerKey: key, status: 'not_modified', httpStatus: 304, url: b});
    Assert.ok((await h.callRpc('downloadPac', {providerKey: key})).ok);
    Assert.equal((await popup()).routingData.lastCheckedAt, checkedAt);
    await h.callRpc('clearProxy');
    const changed = await popup();
    Assert.notEqual(changed.sourceId, sourceId);
    Assert.equal(changed.routingData.lastCheckedAt, clock.now);
    const before = h.counts.pacDownloads;
    const failureCount = h.getState().periodicUpdate.consecutiveFailures;
    const stale = await h.callRpc('runPeriodicUpdateNow', {expectedSourceId: sourceId});
    Assert.equal(stale.error.code, 'PROVIDER_TARGET_CHANGED');
    Assert.equal(stale.status, 'skipped');
    Assert.equal((await h.callRpc('refreshRoutingData', {expectedSourceId: sourceId})).status, 'CHANGED');
    Assert.equal(h.counts.pacDownloads, before);
    Assert.equal(h.getState().periodicUpdate.consecutiveFailures, failureCount);
    const refreshed = await h.callRpc('runPeriodicUpdateNow', {
      expectedSourceId: changed.sourceId, applyIfSafe: false,
    });
    Assert.equal(refreshed.ok, true, refreshed.error && refreshed.error.code);
    Assert.equal(h.counts.pacDownloads, before + 1);
    Assert.doesNotMatch(JSON.stringify(await h.callRpc('getState')), /https:\/\/[ab]\.example/u);
  });

  it('uses the embedded Anticensority date independently of HTTP validators', async function() {
    const h = await createRuntimeHarness();
    const key = 'Антицензорити';
    await h.callRpc('setCurrentPacProvider', {providerKey: key});
    const sourceUpdatedAt = Date.parse('2025-11-11T08:10:04Z');
    const mirror = h.context.mv3Providers.getProviderByKey(key).urls[1];
    const raw = Object.assign(h.createDownloadResult(CHANGED_RAW_PAC), {
      providerKey: key, url: mirror, sourceUpdatedAt, lastModified: null,
    });
    h.setDownloadResult(raw);
    const prepared = await h.callRpc('downloadPac', {providerKey: key});
    Assert.equal(prepared.ok, true);
    const activeStatus = (await h.callRpc('getPopupState', {tabUrl: ''})).routingData;
    Assert.equal(activeStatus.source, 'antizapret');
    Assert.equal(activeStatus.sourceUpdatedAt, null);
    const options = await h.callRpc('getState');
    Assert.equal(options.activeSource, 'Антизапрет');
    Assert.equal(options.state.currentPacProviderKey, key);
    await h.callRpc('clearProxy');
    const snapshot = await h.callRpc('getState');
    Assert.equal(snapshot.activeSource, null);
    Assert.equal(snapshot.reliability.autoUpdate.sourceUpdatedAt, sourceUpdatedAt);
    Assert.equal(h.getState().pacCache.lastModified, null);
    const popup = await h.callRpc('getPopupState', {tabUrl: ''});
    Assert.equal(popup.routingData.sourceUpdatedAt, sourceUpdatedAt);
    Assert.equal(popup.routingData.active, false);
    await h.context.mv3State.setPacCache({
      sourceUpdatedAt: null, lastModified: new Date().toUTCString(),
    });
    const old = await h.callRpc('getPopupState', {tabUrl: ''});
    Assert.equal(old.routingData.sourceUpdatedAt, null);
  });

  it('keeps scheduled updates on the active source while a local source is pending', async function() {

    const clock = {now: Date.now()};
    const h = await createRuntimeHarness({clock});
    Assert.equal((await h.audit.applyCookedPacAndPersist({})).ok, true);
    const before = await effective(h);
    const saved = await h.context.mv3State.setCurrentPacProvider('antizapret-local');
    clock.now += 13 * 60 * 60 * 1000;
    h.setDownloadResult(h.createDownloadResult(CHANGED_RAW_PAC));
    Assert.equal((await h.callRpc('getState')).reliability.autoUpdate.due, true);
    const result = await h.audit.runAutomaticPacUpdateIfDue({trigger: 'watchdog'});
    Assert.equal(result.ok, true);
    const after = await effective(h);
    Assert.equal(after.config.currentPacProviderKey, before.config.currentPacProviderKey);
    Assert.notEqual(after.cookedPacCache.cookedPacSha256, before.cookedPacCache.cookedPacSha256);
    Assert.equal(h.getState().currentPacProviderKey, 'antizapret-local');
    Assert.equal(h.getState().savedRevision, saved.savedRevision);
    Assert.equal((await h.callRpc('getConfigurationStatus')).pending, true);

  });

  it('refreshes Effective provider data without promoting pending Saved edits', async function() {

    const h = await active();
    const before = await effective(h);
    await save(h, {noDirect: true});
    const saved = h.getState();
    h.setDownloadResult(h.createDownloadResult(CHANGED_RAW_PAC));
    const result = await h.audit.executePeriodicUpdatePipeline({trigger: 'test', applyIfSafe: true});
    Assert.equal(result.ok, true);
    const after = await effective(h);
    Assert.notEqual(after.cookedPacCache.cookedPacSha256, before.cookedPacCache.cookedPacSha256);
    Assert.equal(after.savedRevision, before.savedRevision);
    Assert.deepEqual(after.config, before.config);
    Assert.deepEqual(h.getState().pacMods, saved.pacMods);
    Assert.equal((await h.callRpc('getConfigurationStatus')).pending, true);
    Assert.equal((await h.callRpc('getConfigurationStatus')).savedRevision, saved.savedRevision);
    start(h, 'refresh');
    Assert.equal((await challenge(h, 'refresh')).authCredentials.password, 'synthetic-A');

  });

  it('does not infer a generation from mismatched browser PAC or latest Saved', async function() {

    const h = await active();
    await save(h);
    const restarted = await createRuntimeHarness({initialLocalStorage: h.getLocalStorage(),
      initialProxyDetails: {levelOfControl: 'controlled_by_this_extension',
        value: {mode: 'pac_script', pacScript: {data: 'unproven PAC'}}}});
    Assert.equal(await effective(restarted), null);
    Assert.equal(restarted.getState().proxyApply.status, 'error');
    start(restarted, 'unknown');
    Assert.equal((await challenge(restarted, 'unknown')).cancel, true);

  });

  it('keeps an interrupted identical-PAC credential promotion ambiguous after restart', async function() {

    const h = await active();
    await save(h);
    const candidate = await h.context.mv3Effective.prepare(h.getState());
    await h.context.mv3Effective.beginSwitch(candidate);
    const restarted = await createRuntimeHarness({initialLocalStorage: h.getLocalStorage(),
      pacMods: h.getState().pacMods, initialProxyDetails: h.getProxyDetails()});
    Assert.equal(await effective(restarted), null);
    Assert.equal(restarted.getState().proxyApply.error.code, 'EFFECTIVE_GENERATION_UNPROVEN');
    start(restarted, 'unknown');
    Assert.equal((await challenge(restarted, 'unknown')).cancel, true);
    Assert.equal((await restarted.audit.applyCookedPacAndPersist({})).ok, true);

  });

  it('migrates provable credential-free legacy PAC, but never guesses legacy passwords', async function() {

    const safe = await createRuntimeHarness();
    Assert.ok(await effective(safe));
    const ambiguous = await createRuntimeHarness({pacMods: {ownProxies: [proxy()]}});
    Assert.equal(await effective(ambiguous), null);
    start(ambiguous, 'legacy');
    Assert.equal((await challenge(ambiguous, 'legacy')).cancel, true);
    Assert.equal(ambiguous.counts.proxySettingsClears, 0);
    Assert.equal((await ambiguous.audit.applyCookedPacAndPersist({})).ok, true);

  });

  it('leaves normal browser-owned proxy sign-in alone before the first Apply', async function() {
    const h = await createRuntimeHarness({
      initialState: {proxyApply: {status: 'idle'}},
      initialProxyDetails: {
        levelOfControl: 'controllable_by_this_extension', value: {mode: 'system'},
      },
    });
    start(h, 'browser-owned');
    const reply = await challenge(h, 'browser-owned');
    Assert.deepEqual(Object.keys(reply), []);
    await h.waitForAsyncWork();
    Assert.equal((await h.callRpc('getProxyAuthStatus')).lastEvents.length, 0);

  });

  it('leaves browser-owned sign-in alone after restarting with unapplied credentials', async function() {
    const h = await createRuntimeHarness({
      initialState: {proxyApply: {status: 'idle'}},
      initialProxyDetails: {
        levelOfControl: 'controllable_by_this_extension', value: {mode: 'system'},
      },
    });
    const revision = await save(h);
    const restarted = await createRuntimeHarness({
      initialLocalStorage: h.getLocalStorage(), initialProxyDetails: h.getProxyDetails(),
    });
    Assert.equal(restarted.getState().proxyApply.status, 'idle');
    Assert.equal(restarted.getState().savedRevision, revision);
    Assert.equal(await effective(restarted), null);
    Assert.equal(restarted.counts.proxySettingsWrites, 0);
    Assert.equal(restarted.counts.proxySettingsClears, 0);
    start(restarted, 'browser-after-save');
    Assert.deepEqual(Object.keys(await challenge(restarted, 'browser-after-save')), []);
    await restarted.waitForAsyncWork();
    Assert.equal((await restarted.callRpc('getProxyAuthStatus')).lastEvents.length, 0);
  });

  it('defers new browser-owned challenges after a completed Clear', async function() {
    const h = await active();
    start(h, 'managed-before-clear');
    Assert.equal((await challenge(h, 'managed-before-clear')).authCredentials.password, 'synthetic-A');

    const cleared = await h.callRpc('clearProxy');
    Assert.equal(cleared.status, 'cleared');
    start(h, 'browser-after-clear');
    Assert.deepEqual(Object.keys(await challenge(h, 'browser-after-clear')), []);
    Assert.equal((await challenge(h, 'managed-before-clear')).cancel, true);

  });

  it('hands off new proxy challenges after Clear resolves an interrupted promotion', async function() {
    const h = await interruptedPromotion();
    const storageKey = h.context.mv3Effective.STORAGE_KEY;

    h.failNextProxySettingsClear('Synthetic clear failure');
    Assert.equal((await h.callRpc('clearProxy')).cleanupStatus, 'pending');
    Assert.equal(h.getProxyDetails().levelOfControl, 'controlled_by_this_extension');
    start(h, 'browser-before-native-clear');
    Assert.equal((await challenge(h, 'browser-before-native-clear')).cancel, true);

    Assert.equal((await h.callRpc('clearProxy')).cleanupStatus, 'complete');
    h.setProxyDetails({
      levelOfControl: 'controllable_by_this_extension', value: {mode: 'system'},
    });
    start(h, 'browser-after-native-clear');
    Assert.deepEqual(Object.keys(await challenge(h, 'browser-after-native-clear')), []);
    const {blocked, effectiveId, transaction} = h.getLocalStorage()[storageKey];
    Assert.equal(blocked, false);
    Assert.equal(effectiveId, null);
    Assert.equal(transaction, null);
    Assert.equal((await challenge(h, 'managed-before-interruption')).cancel, true);

    const restarted = await createRuntimeHarness({
      initialLocalStorage: h.getLocalStorage(), initialProxyDetails: h.getProxyDetails(),
      initialSessionStorage: h.getSessionStorage(),
    });
    start(restarted, 'browser-after-worker-restart');
    Assert.deepEqual(Object.keys(await challenge(restarted, 'browser-after-worker-restart')), []);
    Assert.equal((await challenge(restarted, 'managed-before-interruption')).cancel, true);
  });

  it('finishes a durable Clear interrupted before retiring the blocked generation', async function() {
    const h = await interruptedPromotion();
    const storageKey = h.context.mv3Effective.STORAGE_KEY;
    Assert.ok(h.getLocalStorage()[storageKey].effectiveId);
    await h.context.mv3State.saveStatePatch({proxyApply: {status: 'cleared', clearedAt: Date.now()}});
    const restarted = await createRuntimeHarness({
      initialLocalStorage: h.getLocalStorage(),
      initialSessionStorage: h.getSessionStorage(),
      initialProxyDetails: {
        levelOfControl: 'controlled_by_other_extensions', value: {mode: 'system'},
      },
    });
    const {blocked, effectiveId, transaction} = restarted.getLocalStorage()[storageKey];
    Assert.equal(restarted.getState().proxyApply.status, 'cleared');
    Assert.equal(effectiveId, null);
    Assert.equal(transaction, null);
    Assert.equal(blocked, false);
    Assert.equal(restarted.counts.proxySettingsWrites, 0);
    start(restarted, 'external-after-interrupted-clear');
    Assert.deepEqual(Object.keys(await challenge(restarted, 'external-after-interrupted-clear')), []);
    Assert.equal((await challenge(restarted, 'managed-before-interruption')).cancel, true);
  });

  it('defers external sign-in when first Apply was rejected for foreign ownership', async function() {
    const foreignProxy = {
      levelOfControl: 'controlled_by_other_extensions', value: {mode: 'system'},
    };
    const seed = await createRuntimeHarness({initialProxyDetails: foreignProxy});
    const initialLocalStorage = seed.getLocalStorage();
    const storageKey = seed.context.mv3Effective.STORAGE_KEY;
    delete initialLocalStorage[storageKey];
    initialLocalStorage.mv3State.proxyApply = {status: 'idle'};
    const h = await createRuntimeHarness({initialLocalStorage, initialProxyDetails: foreignProxy});
    const before = await h.callRpc('getConfigurationStatus');
    const result = await h.callRpc('applySavedConfiguration', {
      expectedRevision: before.savedRevision, expectedEffectiveId: before.effectiveId,
    });
    Assert.equal(result.ok, false);
    Assert.equal(h.getState().proxyApply.error.code, 'PROXY_NOT_CONTROLLABLE');
    Assert.equal(h.getLocalStorage()[storageKey], undefined);
    Assert.equal(h.counts.proxySettingsWrites, 0);
    start(h, 'external-after-refused-apply');
    Assert.deepEqual(Object.keys(await challenge(h, 'external-after-refused-apply')), []);

    await save(h);
    const restarted = await createRuntimeHarness({
      initialLocalStorage: h.getLocalStorage(), initialProxyDetails: h.getProxyDetails(),
    });
    Assert.equal(restarted.getState().proxyApply.error.code, 'PROXY_NOT_CONTROLLABLE');
    start(restarted, 'external-after-refused-apply-restart');
    Assert.deepEqual(Object.keys(await challenge(restarted, 'external-after-refused-apply-restart')), []);
    restarted.setProxyDetails({levelOfControl: 'unknown', value: {mode: 'system'}});
    start(restarted, 'unknown-after-refused-apply');
    Assert.equal((await challenge(restarted, 'unknown-after-refused-apply')).cancel, true);
  });

  it('keeps an owned PAC challenge blocked until native Clear has finished', async function() {
    const h = await active();
    await h.context.mv3State.saveStatePatch({proxyApply: {status: 'clearing'}});
    await h.context.mv3Effective.recover();
    Assert.equal(h.getProxyDetails().levelOfControl, 'controlled_by_this_extension');
    start(h, 'during-clear');
    Assert.equal((await challenge(h, 'during-clear')).cancel, true);

  });

  it('redacts endpoint identifiers from previously recorded website-auth events', async function() {
    const h = await createRuntimeHarness({
      initialState: {proxyAuth: {lastEvents: [{
        type: 'non_proxy_ignored', isProxy: false, requestId: 'ordinary-request',
        at: 100, host: 'website.example', port: '443',
      }]}},
      initialProxyDetails: {
        levelOfControl: 'controllable_by_this_extension', value: {mode: 'system'},
      },
    });
    const {lastEvents} = await h.callRpc('getProxyAuthStatus');
    Assert.equal(lastEvents.length, 1);
    Assert.equal(lastEvents[0].type, 'non_proxy_ignored');
    Assert.equal(lastEvents[0].requestId, null);
    Assert.equal(lastEvents[0].host, undefined);
    Assert.equal(lastEvents[0].port, undefined);

  });

  it('never supplies generation credentials to an unknown endpoint or unbound request', async function() {

    const h = await active();
    await save(h, {ownProxies: [proxy(),
      Object.assign(proxy('saved-only'), {host: 'other.example'})]});
    start(h, 'known');
    Assert.equal((await challenge(h, 'known', 'other.example')).cancel, true);
    const status = await h.callRpc('getProxyAuthStatus');
    const rejection = status.lastEvents.find((event) => event.requestId === 'known');
    Assert.equal(rejection.type, 'error');
    Assert.equal(rejection.isProxy, true);
    Assert.equal(rejection.host, undefined);
    Assert.equal(rejection.port, undefined);
    Assert.equal((await challenge(h, 'missing')).cancel, true);

  });

  it('restores the exact retained generation from system mode while Saved is newer', async function() {

    const h = await active();
    const before = await effective(h);
    await save(h);
    const restored = await createRuntimeHarness({initialLocalStorage: h.getLocalStorage(),
      pacMods: h.getState().pacMods, initialProxyDetails: {
        levelOfControl: 'controllable_by_this_extension', value: {mode: 'system'},
      }});
    Assert.equal((await effective(restored)).id, before.id);
    start(restored, 'restored');
    Assert.equal((await challenge(restored, 'restored')).authCredentials.password, 'synthetic-A');
    Assert.equal(restored.counts.proxySettingsClears, 0);

  });

  it('restores a retained v4 PAC without accepting it for an ordinary Apply', async function() {

    const h = await active();
    const before = await effective(h);
    const live = h.getProxyDetails();
    await save(h);
    const storage = h.getLocalStorage();
    const saved = storage[h.context.mv3State.STORAGE_KEY];
    const journal = storage[h.context.mv3Effective.STORAGE_KEY];
    const retained = journal.records.find((record) => record.id === before.id);
    const v4 = await h.context.mv3PacCook.hashPacMods(retained.config.pacMods, 4);
    const v5 = await h.context.mv3PacCook.hashPacMods(retained.config.pacMods, 5);
    Assert.equal(await h.context.mv3PacCook.matchesPreviousPacMods(
        'antizapret-local', retained.config.pacMods, v4,
    ), false);
    Assert.equal(await h.context.mv3PacCook.matchesPreviousPacMods(
        'antizapret-local', retained.config.pacMods, v5,
    ), true);
    Assert.notEqual(v4, retained.cookedPacCache.pacModsSha256);
    Assert.equal(v4, await h.context.mv3PacCook.hashPacMods(saved.pacMods, 4));
    const artifact = await h.context.mv3PacArtifacts.getCookedPacArtifact({
      providerKey: retained.cookedPacCache.providerKey,
      sha256: retained.cookedPacCache.cookedPacSha256,
    });
    const v4Artifact = Object.assign({}, artifact, {pacModsSha256: v4});
    retained.cookedPacCache.pacModsSha256 = v4;
    saved.cookedPacCache.pacModsSha256 = v4;
    saved.pacCook.pacModsSha256 = v4;
    const restored = await createRuntimeHarness({initialLocalStorage: storage,
      pacMods: saved.pacMods, initialProxyDetails: {
        levelOfControl: 'controllable_by_this_extension', value: {mode: 'system'},
      }, onCookedArtifactRead(context) {
        return context.mv3PacArtifacts.putCookedPacArtifact(v4Artifact);
      }});
    Assert.equal((await effective(restored)).id, before.id);
    Assert.equal(restored.getProxyDetails().value.pacScript.data, live.value.pacScript.data);
    Assert.equal((await restored.callRpc('getConfigurationStatus')).pending, true);
    Assert.equal(restored.getState().savedRevision, saved.savedRevision);
    start(restored, 'restored-v4');
    Assert.equal((await challenge(restored, 'restored-v4')).authCredentials.password, 'synthetic-A');
    const writes = restored.counts.proxySettingsWrites;
    const ordinary = await restored.callRpc('applyCookedPac');
    Assert.equal(ordinary.error.code, 'COOKED_PAC_STALE');
    Assert.equal(restored.counts.proxySettingsWrites, writes);
    Assert.equal((await effective(restored)).id, before.id);

  });

  it('recovers old Effective after interrupted preparation, ignoring its retained candidate', async function() {

    const h = await active();
    const before = await effective(h);
    await save(h);
    await h.context.mv3Effective.prepare(h.getState());
    const restarted = await createRuntimeHarness({initialLocalStorage: h.getLocalStorage(),
      pacMods: h.getState().pacMods, initialProxyDetails: h.getProxyDetails()});
    Assert.equal((await effective(restarted)).id, before.id);

  });

  it('does not acknowledge a Save racing the native set callback as applied', async function() {

    const h = await active();
    await save(h);
    const gate = h.blockProxySettingsSetCallback();
    const applying = h.audit.applyCookedPacAndPersist({});
    await gate.started;
    await save(h, {ownProxies: [proxy('synthetic-C')]});
    gate.release();
    Assert.equal((await applying).ok, false);
    Assert.equal(await effective(h), null);
    start(h, 'uncertain');
    Assert.equal((await challenge(h, 'uncertain')).cancel, true);

  });

  it('does not let a pending provider selection replace the Effective refresh source', async function() {

    const h = await active();
    const before = await effective(h);
    await h.callRpc('setCurrentPacProvider', {providerKey: 'Антицензорити'});
    h.setDownloadResult(h.createDownloadResult(CHANGED_RAW_PAC));
    const result = await h.audit.executePeriodicUpdatePipeline({trigger: 'test', applyIfSafe: true});
    Assert.equal(result.ok, true);
    Assert.equal((await effective(h)).config.currentPacProviderKey,
        before.config.currentPacProviderKey);
    Assert.equal(h.getState().currentPacProviderKey, 'Антицензорити');

  });

  it('keeps immutable credentials out of public status, diagnostics and RPC state', async function() {

    const h = await active();
    await save(h);
    const status = JSON.stringify(await h.callRpc('getState'));
    Assert.ok(!status.includes('synthetic-A') && !status.includes('synthetic-B'));
    Assert.ok(!status.includes('mv3EffectiveConfigurations'));

  });

  it('reconciles status after Effective committed but the status write was interrupted', async function() {

    const h = await active();
    await save(h);
    const candidate = await h.context.mv3Effective.prepare(h.getState());
    await h.context.mv3Effective.beginSwitch(candidate);
    await h.context.mv3Effective.commit(candidate);
    await h.context.mv3State.saveStatePatch({proxyApply: {status: 'error'}});
    const resumed = await createRuntimeHarness({initialLocalStorage: h.getLocalStorage(),
      pacMods: h.getState().pacMods, initialProxyDetails: h.getProxyDetails()});
    Assert.equal((await effective(resumed)).id, candidate.id);
    Assert.equal(resumed.getState().proxyApply.status, 'applied');
    start(resumed, 'committed');
    Assert.equal((await challenge(resumed, 'committed')).authCredentials.password, 'synthetic-B');

  });

  it('never rebinds a redirect after its original binding could not be persisted', async function() {

    const h = await active();
    Assert.equal((await h.context.mv3Effective.getBindingStatus()).status, 'available');
    const area = h.context.chrome.storage.session;
    const original = area.set;
    area.set = (_value, callback) => {
      area.set = original;
      h.context.chrome.runtime.lastError = {message: 'Synthetic storage failure'};
      callback();
      h.context.chrome.runtime.lastError = null;
    };
    start(h, 'unpersisted');
    await effective(h);
    await save(h);
    await h.audit.applyCookedPacAndPersist({});
    Assert.equal((await h.context.mv3Effective.getBindingStatus()).reason, 'storage_unavailable');
    start(h, 'unpersisted');
    Assert.equal((await challenge(h, 'unpersisted')).cancel, true);
    Assert.equal(h.getSessionStorage()[h.context.mv3Effective.SESSION_KEY].saturated, true);
    const resumed = await createRuntimeHarness({initialLocalStorage: h.getLocalStorage(),
      initialProxyDetails: h.getProxyDetails(), pacMods: h.getState().pacMods,
      initialSessionStorage: h.getSessionStorage()});
    Assert.equal((await resumed.context.mv3Effective.getBindingStatus()).reason, 'session_blocked');
    const newSession = await createRuntimeHarness({initialLocalStorage: h.getLocalStorage(),
      initialProxyDetails: h.getProxyDetails(), pacMods: h.getState().pacMods});
    Assert.equal((await newSession.context.mv3Effective.getBindingStatus()).status, 'available');

  });

  for (const method of ['get', 'set']) {
    it('holds proxy authorization across worker restart after two failed session ' + method + ' calls',
        async function() {
          const h = await active();
          const api = h.context.mv3Effective;
          const area = h.context.chrome.storage.session;
          // A separate proven request provides a control for retained session data.
          start(h, 'unrelated-before-failure');
          await effective(h);
          let rejected = 0;
          const original = area[method];
          area[method] = (_value, callback) => {
            if (++rejected === 2) area[method] = original;
            h.context.chrome.runtime.lastError = {message: 'Synthetic storage failure'};
            try {
              callback();
            } finally {
              h.context.chrome.runtime.lastError = null;
            }
          };

          start(h, 'unpersisted');
          await effective(h);
          Assert.equal(rejected, 2);
          Assert.equal(h.getLocalStorage()[api.BINDING_HOLD_KEY], true);
          Assert.equal(await save(h) > 0, true);
          Assert.equal((await h.audit.applyCookedPacAndPersist({})).ok, true);
          Assert.equal((await challenge(h, 'unpersisted')).cancel, true);
          // A startup delivered after the failure in the same worker cannot
          // clear it, even when the session storage wrapper is readable again.
          h.events.startup.dispatch();
          await effective(h);
          Assert.equal(h.getLocalStorage()[api.BINDING_HOLD_KEY], true);

          const restart = (initialSessionStorage) => createRuntimeHarness({
            initialLocalStorage: h.getLocalStorage(), initialProxyDetails: h.getProxyDetails(),
            pacMods: h.getState().pacMods, initialSessionStorage,
          });
          const resumed = await restart(h.getSessionStorage());
          start(resumed, 'unpersisted');
          Assert.equal((await challenge(resumed, 'unpersisted')).cancel, true);
          Assert.equal((await challenge(resumed, 'unrelated-before-failure')).cancel, true);
          Assert.equal((await resumed.context.mv3Effective.getBindingStatus()).reason, 'session_blocked');
          resumed.events.startup.dispatch();
          await effective(resumed);
          Assert.equal(resumed.getLocalStorage()[api.BINDING_HOLD_KEY], true);

          const early = await restart();
          // A request can be observed before the startup event. Keep its
          // null binding and do not clear a hold over that session map.
          start(early, 'early-request');
          Assert.equal((await challenge(early, 'early-request')).cancel, true);
          early.events.startup.dispatch();
          await effective(early);
          start(early, 'early-request');
          Assert.equal((await challenge(early, 'early-request')).cancel, true);
          Assert.equal(early.getSessionStorage()[api.SESSION_KEY].entries[0].generationId, null);
          Assert.equal(early.getLocalStorage()[api.BINDING_HOLD_KEY], true);

          const fresh = await restart();
          // Absence of the session map alone is not a trusted reset.
          Assert.equal((await challenge(fresh, 'unpersisted')).cancel, true);
          fresh.events.startup.dispatch();
          Assert.equal((await fresh.context.mv3Effective.getBindingStatus()).status, 'available');
          Assert.equal(fresh.getLocalStorage()[api.BINDING_HOLD_KEY], undefined);
          start(fresh, 'new-browser-request');
          Assert.equal((await challenge(fresh, 'new-browser-request')).authCredentials.password, 'synthetic-B');
        });
  }

  it('persists denial on a later observation when neither store initially accepts it', async function() {

    const h = await active();
    const api = h.context.mv3Effective;
    const restoreLocal = rejectLocalWrites(h, (values) =>
      Object.hasOwn(values, api.BINDING_HOLD_KEY));
    const area = h.context.chrome.storage.session;
    const set = area.set;
    let refusals = 0;
    area.set = (_value, callback) => {
      if (++refusals === 2) area.set = set;
      h.chromeApi.runtime.lastError = {message: 'Synthetic session write failure'};
      try {
        callback();
      } finally {
        h.chromeApi.runtime.lastError = null;
      }
    };
    start(h, 'unrecorded');
    await effective(h);
    Assert.equal(h.getLocalStorage()[api.BINDING_HOLD_KEY], undefined);
    Assert.equal((await challenge(h, 'unrecorded')).cancel, true);
    restoreLocal();
    await save(h);
    Assert.equal((await h.audit.applyCookedPacAndPersist({})).ok, true);
    start(h, 'unrecorded');
    Assert.equal((await challenge(h, 'unrecorded')).cancel, true);
    Assert.equal(h.getSessionStorage()[api.SESSION_KEY].saturated, true);
    const resumed = await createRuntimeHarness({initialLocalStorage: h.getLocalStorage(),
      initialProxyDetails: h.getProxyDetails(), initialSessionStorage: h.getSessionStorage()});
    start(resumed, 'unrecorded');
    Assert.equal((await challenge(resumed, 'unrecorded')).cancel, true);

  });

  it('does not clear a persistent denial over an explicitly malformed session map', async function() {

    const h = await active();
    const api = h.context.mv3Effective;
    const resumed = await createRuntimeHarness({
      initialLocalStorage: Object.assign(h.getLocalStorage(), {[api.BINDING_HOLD_KEY]: true}),
      initialProxyDetails: h.getProxyDetails(),
      initialSessionStorage: {[api.SESSION_KEY]: null},
    });
    resumed.events.startup.dispatch();
    Assert.equal((await resumed.context.mv3Effective.getBindingStatus()).reason, 'session_blocked');
    Assert.equal(resumed.getLocalStorage()[api.BINDING_HOLD_KEY], true);

  });

  it('keeps the durable hold when the browser-start removal fails', async function() {

    const h = await active();
    const api = h.context.mv3Effective;
    const resumed = await createRuntimeHarness({
      initialLocalStorage: Object.assign(h.getLocalStorage(), {[api.BINDING_HOLD_KEY]: true}),
      initialProxyDetails: h.getProxyDetails(),
    });
    const area = resumed.chromeApi.storage.local;
    const original = area.remove;
    area.remove = (key, callback) => {
      if (key !== api.BINDING_HOLD_KEY) return original(key, callback);
      resumed.chromeApi.runtime.lastError = {message: 'Synthetic local removal failure'};
      try {
        callback();
      } finally {
        resumed.chromeApi.runtime.lastError = null;
      }
    };
    resumed.events.startup.dispatch();
    Assert.equal((await resumed.context.mv3Effective.getBindingStatus()).reason, 'session_blocked');
    Assert.equal(resumed.getLocalStorage()[api.BINDING_HOLD_KEY], true);
    start(resumed, 'blocked');
    Assert.equal((await challenge(resumed, 'blocked')).cancel, true);

  });

  it('never reports proxy sign-in as available when session storage status cannot be read', async function() {

    const h = await active();
    const area = h.context.chrome.storage.session;
    const original = area.get;
    area.get = (_value, callback) => {
      area.get = original;
      h.context.chrome.runtime.lastError = {message: 'Synthetic storage failure'};
      callback();
      h.context.chrome.runtime.lastError = null;
    };
    const status = await h.context.mv3Effective.getBindingStatus();
    Assert.equal(status.status, 'unavailable');
    Assert.equal(status.reason, 'storage_unavailable');

  });

  it('keeps a no-credential request unbound across Apply and skips its generation cleanup', async function() {

    const h = await createRuntimeHarness({pacMods: {ownProxies: []}});
    Assert.equal((await h.audit.applyCookedPacAndPersist({})).ok, true);
    const api = h.context.mv3Effective;
    const initialProxyReads = h.counts.proxySettingsReads;
    start(h, 'no-credential-request');
    Assert.equal((await challenge(h, 'no-credential-request')).cancel, true);
    Assert.equal(h.counts.proxySettingsReads, initialProxyReads);
    Assert.equal(h.getSessionStorage()[api.SESSION_KEY].entries[0].generationId, null);

    await save(h);
    const status = await h.callRpc('getConfigurationStatus');
    const applied = await h.callRpc('applySavedConfiguration', {
      expectedRevision: status.savedRevision, expectedEffectiveId: status.effectiveId,
    });
    Assert.equal(applied.ok, true);
    start(h, 'no-credential-request');
    Assert.equal((await challenge(h, 'no-credential-request')).cancel, true);
    Assert.equal(h.getSessionStorage()[api.SESSION_KEY].entries[0].generationId, null);

    Assert.equal(h.getSessionStorage()[api.SESSION_KEY].entries.find((entry) =>
      entry.requestId === 'no-credential-request').generationId, null);
    await api.releaseRequest({requestId: 'no-credential-request'});
    Assert.equal(h.getSessionStorage()[api.SESSION_KEY].entries.some((entry) =>
      entry.requestId === 'no-credential-request'), false);

  });

  it('bounds retained generations and preserves live auth when promotion hits the limit', async function() {

    const h = await active();
    const api = h.context.mv3Effective;
    for (let i = 1; i < api.MAX_GENERATIONS; i += 1) {
      start(h, String(i));
      await challenge(h, String(i));
      await save(h, {ownProxies: [proxy('synthetic-' + i)]});
      Assert.equal((await h.audit.applyCookedPacAndPersist({})).ok, true);
    }
    const before = await effective(h);
    start(h, 'last');
    await challenge(h, 'last');
    await save(h);
    Assert.equal((await h.audit.applyCookedPacAndPersist({})).error.code, 'GENERATION_RETENTION_LIMIT');
    Assert.equal((await effective(h)).id, before.id);
    Assert.equal(h.getLocalStorage()[api.STORAGE_KEY].records.length, api.MAX_GENERATIONS);

  });

  it('bounds request storage without evicting or rebinding existing requests', async function() {

    const h = await active();
    const api = h.context.mv3Effective;
    const generation = await effective(h);
    const entries = Array.from({length: api.MAX_REQUESTS}, (_, i) => ({
      requestId: String(i), generationId: generation.id,
    }));
    const resumed = await createRuntimeHarness({initialLocalStorage: h.getLocalStorage(),
      initialProxyDetails: h.getProxyDetails(), pacMods: h.getState().pacMods,
      initialSessionStorage: {[api.SESSION_KEY]: {entries, saturated: false}}});
    Assert.equal((await resumed.context.mv3Effective.getBindingStatus()).status, 'available');
    start(resumed, 'overflow');
    Assert.equal((await challenge(resumed, 'overflow')).cancel, true);
    Assert.equal((await resumed.context.mv3Effective.getBindingStatus()).reason, 'session_blocked');
    Assert.equal(resumed.getSessionStorage()[api.SESSION_KEY].entries.length, api.MAX_REQUESTS);
    Assert.equal(resumed.getSessionStorage()[api.SESSION_KEY].saturated, true);
    const popup = await resumed.callRpc('getPopupState', {tabUrl: 'https://synthetic.example/'});
    Assert.equal(popup.proxyAuthBinding.status, 'unavailable');
    Assert.equal(popup.configuration.active, true);
    Assert.doesNotMatch(JSON.stringify(popup.proxyAuthBinding), /synthetic|requestId|password/);

  });
});
