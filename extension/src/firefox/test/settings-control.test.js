'use strict';

const Assert = require('node:assert');
const Crypto = require('node:crypto');
const Config = require('../background/product-config');
const Format = require('../../shared/configuration-transfer');
const RuleBudget = require('../../shared/rule-budget');
const TransferUi = require('../../shared/configuration-transfer-ui');
const Production = require('../background/production-provider');
const Settings = require('../background/settings-control');
const Transfer = require('../background/configuration-transfer');

function sha256(bytes) {

  return Promise.resolve(Crypto.createHash('sha256').update(bytes).digest('hex'));

}

function storage(initial = {}, options = {}) {

  const values = structuredClone(initial);
  const writes = [];
  const removals = [];
  let setCalls = 0;
  return {
    values,
    writes,
    removals,
    area: {
      async get(keys) {

        const result = {};
        for (const key of keys) {
          if (Object.prototype.hasOwnProperty.call(values, key)) {
            result[key] = structuredClone(values[key]);
          }
        }
        return result;

      },
      async set(update) {

        setCalls += 1;
        writes.push(structuredClone(update));
        if (options.failSetCall === setCalls) {
          if (typeof options.partialSet === 'function') {
            options.partialSet(values, update);
          }
          throw options.failSetError || new Error('synthetic storage interruption');
        }
        Object.assign(values, structuredClone(update));

      },
      async remove(key) {

        removals.push(key);
        if (options.failRemove === true) {
          throw new Error('synthetic remove failure');
        }
        delete values[key];

      },
    },
  };

}

async function initialStorage(options = {}) {

  const config = await Production.createProductionProductConfig(sha256);
  return storage({[Config.CONFIG_STORAGE_KEY]: config}, options);

}

function activation(state = {}) {

  return Object.assign({
    active: false,
    durableIntent: 'OFF',
    runtimeState: 'OFF',
  }, state);

}

function controller(store, state = activation(), hash = sha256) {

  return Settings.createController({
    storageArea: store.area,
    sha256: hash,
    activationSnapshot: () => state,
    datasetIdentityAvailable: () => true,
  });

}

function ownProxy(overrides = {}) {

  return Object.assign({
    id: 'primary',
    enabled: true,
    type: 'HTTPS',
    host: 'proxy.example',
    port: 8443,
    proxyDNS: false,
    failoverTimeoutSeconds: null,
    useAsDirectReplacement: false,
    credentials: {mode: 'NONE'},
  }, overrides);

}

async function rejectsCode(operation, code) {

  await Assert.rejects(operation, (error) => error && error.code === code);

}

describe('Firefox production settings control plane', function() {

  it('rejects a Saved rule set one entry beyond capacity before writing', async function() {
    const store = await initialStorage();
    const api = controller(store);
    const settings = structuredClone((await api.get()).settings);
    settings.rules.direct = Array.from({length: RuleBudget.MAX_RULES - 1}, (_, index) =>
      `site-${index}.example`);
    const below = await api.replace(0, settings);
    settings.rules.proxy = ['at-limit.example'];
    const before = await api.replace(below.revision, settings);
    const writes = store.writes.length;
    const removals = store.removals.length;
    settings.rules.whitelist = ['one-more.example'];

    await rejectsCode(api.replace(before.revision, settings), 'RULE_COUNT_LIMIT');
    Assert.deepStrictEqual(await api.get(), before);
    Assert.strictEqual(store.writes.length, writes);
    Assert.strictEqual(store.removals.length, removals);
  }).timeout(8000);

  it('accepts the exact UTF-8 byte budget and rejects one additional byte', async function() {
    const api = controller(await initialStorage());
    const {settings} = await api.get();
    const count = Math.max(4097, Math.ceil(RuleBudget.MAX_PATTERN_BYTES / 255));
    const available = RuleBudget.MAX_PATTERN_BYTES - RuleBudget.measure('firefox', settings).bytes - 3 * count + 1;
    const width = Math.floor(available / count);
    settings.rules.direct = Array.from({length: count}, (_, index) =>
      `${index}.example`.padStart(width + Number(index < available % count), 'a'));
    Assert.strictEqual(RuleBudget.measure('firefox', settings).bytes, RuleBudget.MAX_PATTERN_BYTES);
    const atLimit = await api.replace(0, settings);
    settings.rules.direct[0] = `é${settings.rules.direct[0].slice(1)}`;
    await rejectsCode(api.replace(atLimit.revision, settings), 'RULE_BYTES_LIMIT');
    Assert.deepStrictEqual(await api.get(), atLimit);
  }).timeout(8000);

  it('reads and reduces a legacy profile of 4096 long rules', async function() {
    const api = controller(await initialStorage());
    const {settings} = await api.get();
    settings.rules.direct = Array.from({length: 4096}, (_, index) => `${index}.example`.padStart(300, 'b'));
    const legacy = await api.replace(0, settings);
    Assert.ok(RuleBudget.measure('firefox', legacy.settings).bytes > 1024 * 1024);
    Assert.deepStrictEqual(await api.get(), legacy);
    settings.rules.direct.pop();
    const reduced = await api.replace(legacy.revision, settings);
    Assert.strictEqual(reduced.settings.rules.direct.length, 4095);
    Assert.deepStrictEqual(await api.get(), reduced);
  });

  it('verifies routing once and still rejects mismatched ordered rules in the Saved commit', async function() {
    const store = await initialStorage();
    const settings = Settings.createDefaultSettings();
    settings.rules.direct = ['first.example', 'second.example'];
    settings.rules.proxy = ['proxy.example'];
    await controller(store).replace(0, settings);

    let hashes = 0;
    const control = controller(store, activation(), (bytes) => {
      hashes += 1;
      return sha256(bytes);
    });
    const saved = await control.get();
    Assert.strictEqual(hashes, 1);
    Assert.deepStrictEqual(saved.settings.rules, settings.rules);
    saved.settings.rules.direct.reverse();
    Assert.deepStrictEqual((await control.get()).settings.rules, settings.rules);

    const persisted = store.values[Config.SETTINGS_COMMIT_STORAGE_KEY].settings;
    persisted.rules.direct.reverse();
    await rejectsCode(control.get(), Settings.ERRORS.SETTINGS_STATE_UNAVAILABLE);
    Assert.strictEqual(hashes, 3);
  });

  it('rejects orphaned assignments and missing bindings even for paused groups', async function() {
    const store = await initialStorage();
    const api = controller(store);
    const settings = Settings.createDefaultSettings();
    settings.rules.proxy = ['bound.example'];
    settings.ownProxies = [ownProxy()];
    settings.rulePolicy = {
      profiles: [{id: 'bound', name: 'Named connection', kind: 'own', type: 'HTTPS',
        host: 'proxy.example', port: 8443}],
      assignments: [{pattern: 'bound.example', profileId: 'bound'}],
      groups: [{id: 'paused', name: 'Paused group', enabled: false, profileId: 'bound',
        domains: ['paused.example']}],
    };
    const before = await api.replace(0, settings);
    const writes = store.writes.length;
    const orphaned = structuredClone(settings);
    orphaned.rules.proxy = [];
    const missing = structuredClone(settings);
    missing.rulePolicy.groups[0].profileId = 'absent';
    const disabled = structuredClone(settings);
    disabled.ownProxies[0].enabled = false;
    for (const [candidate, code] of [[orphaned, 'RULE_POLICY_INVALID'],
      [missing, 'RULE_PROFILE_REQUIRED'], [disabled, 'RULE_PROFILE_REQUIRED']]) {
      await rejectsCode(api.replace(before.revision, candidate), code);
    }
    Assert.deepStrictEqual(await api.get(), before);
    Assert.strictEqual(store.writes.length, writes);

    // Both sides remain structurally valid but name different policies.
    store.values[Config.SETTINGS_COMMIT_STORAGE_KEY].settings.rulePolicy.profiles[0].name = 'Altered';
    await rejectsCode(api.get(), 'RULE_POLICY_INVALID');
    const prepare = Config.createActivationFactory({
      storageArea: store.area,
      sha256,
      createDatasetStore: () => ({loadVerifications() {}}),
    });
    await rejectsCode(prepare(before.revision), 'RULE_POLICY_INVALID');
  });

  it('preflights the Saved tuple and the additional prepared snapshot at a known storage limit', async function() {
    const store = await initialStorage();
    const api = controller(store);
    const before = await api.get();
    const settings = structuredClone(before.settings);
    settings.rules.direct = ['a'.repeat(220) + '.example'];
    store.area.getBytesInUse = async (keys) => Object.entries(store.values)
        .filter(([key]) => keys === null || keys.includes(key))
        .reduce((bytes, [key, value]) => bytes + Buffer.byteLength(key) +
          Buffer.byteLength(JSON.stringify(value)), 0);
    const trial = await initialStorage();
    await controller(trial).replace(before.revision, settings);
    const savedBytes = Object.entries(trial.values).reduce((bytes, [key, value]) =>
      bytes + Buffer.byteLength(key) + Buffer.byteLength(JSON.stringify(value)), 0);
    store.area.QUOTA_BYTES = savedBytes - 1;
    await rejectsCode(api.replace(before.revision, settings), 'RULE_STORAGE_FAILED');
    store.area.QUOTA_BYTES = savedBytes + 1000;
    await rejectsCode(api.replace(before.revision, settings), 'RULE_STORAGE_FAILED');
    Assert.deepStrictEqual(await api.get(), before);
    Assert.deepStrictEqual(store.writes, []);
    store.area.QUOTA_BYTES = savedBytes * 3;
    Assert.strictEqual((await api.replace(before.revision, settings)).revision, 1);
  });

  it('distinguishes a native quota rejection and recovers the interrupted Save for retry', async function() {
    const store = await initialStorage({failSetCall: 2,
      failSetError: new DOMException('Synthetic quota failure', 'QuotaExceededError')});
    const api = controller(store);
    const before = await api.get();
    const settings = structuredClone(before.settings);
    settings.rules.direct = ['retry.example'];
    await rejectsCode(api.replace(before.revision, settings), 'RULE_STORAGE_FAILED');
    Assert.deepStrictEqual(await api.get(), before);
    Assert.strictEqual((await api.replace(before.revision, settings)).revision, 1);
  });

  it('exports and reimports the full Saved proxy capacity including both Tor profiles', async function() {
    const config = Settings.createDefaultSettings();
    config.ownProxies = Array.from({
      length: Settings.MAX_PUBLIC_PROXIES - config.warp.candidates.length,
    }, (_, index) => ownProxy({id: `own-${index}`, host: `proxy-${index}.example`}));
    const api = controller(await initialStorage());
    const saved = await api.replace(0, config);
    const portable = Transfer.fromSettings(saved.settings);
    const metadata = {exportedAt: '2026-01-01T00:00:00.000Z',
      browser: {family: 'firefox', version: '148'}, extensionVersion: '1.2.1', locale: 'en', platform: 'linux'};
    const report = Format.create(portable, metadata);
    Assert.strictEqual(report.configuration.proxies.length, Settings.MAX_PUBLIC_PROXIES + 2);
    const parsed = Format.parse(JSON.stringify(report));
    const restored = Transfer.toSettings(parsed.configuration).settings;
    Assert.deepStrictEqual(restored.ownProxies.map(({host}) => host),
        config.ownProxies.map(({host}) => host));
    Assert.strictEqual(restored.warp.candidates.length, config.warp.candidates.length);

    const proxies = portable.proxies.filter(({kind}) => kind !== 'localTor' && kind !== 'torBrowser');
    proxies.push(Object.assign({}, proxies[0], {name: 'over-profile-limit'}));
    Assert.throws(() => Format.configuration(Object.assign({}, portable, {proxies})),
        {code: 'TRANSFER_LIMIT'});
  });

  it('reserves the Firefox rule budget for enabled routes and allowlist entries after conversion', async function() {
    const portable = Transfer.fromSettings(Settings.createDefaultSettings());
    portable.routes = Array.from({length: RuleBudget.MAX_RULES - 3}, (_, index) =>
      ({host: `site-${index}.example`, scope: 'host', mode: 'direct', enabled: true}));
    portable.routes.push(
        {host: 'routed.example', scope: 'domain', mode: 'proxy', enabled: true},
        {host: 'ignored.example', scope: 'domain', mode: 'direct', enabled: false},
        {host: 'default.example', scope: 'host', mode: 'auto', enabled: true},
    );
    portable.allowlist = [{host: 'allowed.test', scope: 'host', enabled: true},
      {host: '*allowed.example', scope: 'pattern', enabled: true},
      {host: 'disabled.example', scope: 'host', enabled: false}];
    const store = await initialStorage();
    const api = controller(store);
    const before = await api.get();
    const converted = Transfer.toSettings(portable);
    Assert.deepStrictEqual(converted.settings.rules.proxy, ['*.routed.example']);
    Assert.deepStrictEqual(converted.settings.rules.whitelist, ['allowed.test', '*allowed.example']);
    Assert.deepStrictEqual(converted.unsupported, ['disabledRules', 'disabledRules']);
    Assert.strictEqual(store.writes.length, 0);

    portable.allowlist.push({host: 'one-more.example', scope: 'host', enabled: true});
    await rejectsCode(api.replace(before.revision, Transfer.toSettings(portable).settings), 'RULE_COUNT_LIMIT');
    Assert.deepStrictEqual(await api.get(), before);
    Assert.strictEqual(store.writes.length, 0);
    Assert.strictEqual(store.removals.length, 0);

    const saved = await api.replace(before.revision, converted.settings);
    Assert.strictEqual(saved.revision, before.revision + 1);
    Assert.strictEqual(saved.settings.rules.direct.length, RuleBudget.MAX_RULES - 3);
    Assert.deepStrictEqual(saved.settings.rules, converted.settings.rules);
    Assert.strictEqual(store.values[Config.GENERATIONS_STORAGE_KEY], undefined);
  });

  it('uses the Firefox candidate budget for proxy roles and built-in candidates', async function() {
    const cases = [
      {ownCount: 123, dualRoles: 123, onionCount: 2, valid: true},
      {ownCount: 124, dualRoles: 123, onionCount: 2, valid: true},
      {ownCount: 124, dualRoles: 124, onionCount: 2, valid: false},
      {ownCount: 124, dualRoles: 124, onionCount: 0, valid: true},
      {ownCount: 125, dualRoles: 125, onionCount: 0, valid: false},
      {ownCount: 128, dualRoles: 0, onionCount: 2, valid: true},
      {ownCount: 128, dualRoles: 128, onionCount: 0, manual: true, valid: true},
      {ownCount: 128, dualRoles: 128, onionCount: 1, manual: true, valid: false},
    ];
    for (const {ownCount, dualRoles, onionCount, manual, valid} of cases) {
      const settings = Settings.createDefaultSettings();
      settings.warp.candidates = [];
      settings.ownProxies = Array.from({length: ownCount}, (_, index) => ownProxy({
        id: `own-${index}`, host: `proxy-${index}.example`, useAsDirectReplacement: index < dualRoles,
      }));
      if (manual) settings.source = 'manual';
      const portable = Transfer.fromSettings(settings);
      if (!onionCount) {
        portable.proxies = portable.proxies.filter(({kind}) => kind === 'own');
      } else if (onionCount === 1) {
        portable.proxies.find(({kind}) => kind === 'torBrowser').useForOnion = false;
      }
      const store = await initialStorage();
      const api = controller(store);
      const before = await api.get();
      const context = JSON.stringify({ownCount, dualRoles, onionCount, manual});
      if (valid) {
        const candidate = Transfer.toSettings(portable);
        Assert.strictEqual(store.writes.length, 0, context);
        const saved = await api.replace(before.revision, candidate.settings);
        Assert.strictEqual(saved.revision, before.revision + 1, context);
        Assert.strictEqual(saved.settings.ownProxies.length, ownCount, context);
        Assert.strictEqual(store.values[Config.GENERATIONS_STORAGE_KEY], undefined, context);
      } else {
        Assert.throws(() => Transfer.toSettings(portable),
            {code: 'TRANSFER_FIREFOX_PROXY_ROLE_LIMIT'}, context);
        Assert.deepStrictEqual(await api.get(), before, context);
        Assert.strictEqual(store.writes.length, 0, context);
        Assert.strictEqual(store.removals.length, 0, context);
      }
    }
  });

  it('keeps duplicate converted rules distinct from an exceeded budget', function() {
    const portable = Transfer.fromSettings(Settings.createDefaultSettings());
    portable.allowlist = [{host: 'same.example', scope: 'domain', enabled: true},
      {host: 'SAME.example.', scope: 'domain', enabled: true}];
    Assert.throws(() => Transfer.toSettings(portable), {code: 'SETTINGS_MALFORMED'});
  });

  it('presents a settings export limit error without starting a download', async function() {
    let downloads = 0;
    const controller = TransferUi.createController({
      call: async () => {
        throw Object.assign(new Error('limit'), {code: 'TRANSFER_LIMIT'});
      },
      download: async () => {
        downloads += 1;
      },
    });
    await controller.export(false);
    Assert.strictEqual(controller.state.error, 'TRANSFER_EXPORT_LIMIT');
    Assert.strictEqual(controller.state.busy, false);
    Assert.strictEqual(downloads, 0);
  });

  it('requires explicit Antifilter route permission, reuses configured order and never borrows provider endpoints', function() {
    const settings = Settings.createDefaultSettings();
    settings.source = 'antifilter';
    settings.ownProxies = [ownProxy()];
    Assert.throws(() => Settings.buildRoutingSnapshot(settings), /ANTIFILTER_PROXY_REQUIRED/);
    settings.flags.useProxyRulesForAntifilter = true;
    settings.localTor.useForProxyRules = true;
    const built = Settings.buildRoutingSnapshot(settings);
    Assert.deepStrictEqual(built.routingConfig.providerCandidates
        .map((value) => [value.host, value.port]),
    [['proxy.example', 8443], ['localhost', 9050]]);
    Assert.equal(built.routingConfig.flags.ownProxiesOnlyForOwnSites, true);
    Assert.equal(built.routingConfig.providerFallback, 'FAIL_CLOSED');
    settings.flags.useProviderProxies = false;
    Assert.throws(() => Settings.buildRoutingSnapshot(settings), /ANTIFILTER_PROXY_REQUIRED/);
  });

  it('resolves the requested source identity on Save without promoting it or changing Effective settings', async function() {
    const store = await initialStorage();
    const identity = {providerKey: 'antifilter', datasetVersion: 'source-ready', artifactSha256: 'a'.repeat(64)};
    const control = Settings.createController({storageArea: store.area, sha256,
      activationSnapshot: () => activation(), datasetIdentityAvailable: () => true,
      currentProviderDatasetIdentity: async (source) => {
        Assert.equal(source, 'antifilter'); return identity;
      }});
    const current = await control.get();
    const next = current.settings;
    next.source = 'antifilter';
    next.flags.useProxyRulesForAntifilter = true;
    next.localTor.useForProxyRules = true;
    await control.replace(current.revision, next);
    Assert.deepStrictEqual(store.values[Config.CONFIG_STORAGE_KEY].datasetIdentity, identity);
    Assert.equal(store.values[Config.EFFECTIVE_STORAGE_KEY], undefined);
    Assert.equal((await control.get()).settings.source, 'antifilter');
  });

  it('requires separate Rulist consent when switching to the backup and keeps it out of routes', async function() {
    const store = await initialStorage();
    const identity = {providerKey: 'antifilter', datasetVersion: 'rulist-' + 'e'.repeat(40),
      artifactSha256: 'a'.repeat(64)};
    const control = Settings.createController({storageArea: store.area, sha256,
      activationSnapshot: () => activation(), datasetIdentityAvailable: () => true,
      currentProviderDatasetIdentity: async () => identity});
    const {revision, settings} = await control.get();
    settings.source = 'antifilter';
    settings.flags.useProxyRulesForAntifilter = true;
    settings.localTor.useForProxyRules = true;
    const before = Settings.buildRoutingSnapshot(settings);
    await Assert.rejects(control.replace(revision, settings), {code: 'ANTIFILTER_BACKUP_DISABLED'});
    settings.flags.useRulistFallback = 'yes';
    Assert.throws(() => Settings.buildRoutingSnapshot(settings), /SETTINGS_MALFORMED/);
    settings.flags.useRulistFallback = true;
    Assert.deepStrictEqual(
        Settings.buildRoutingSnapshot(settings).routingConfig, before.routingConfig);
    await control.replace(revision, settings);
    const saved = await control.get();
    Assert.equal(saved.settings.flags.useRulistFallback, true);
    delete saved.settings.flags.useRulistFallback;
    await control.replace(saved.revision, saved.settings);
    Assert.equal((await control.get()).settings.flags.useRulistFallback, undefined);
    Assert.deepStrictEqual(store.values[Config.CONFIG_STORAGE_KEY].datasetIdentity, identity);
    Assert.equal(store.values[Config.EFFECTIVE_STORAGE_KEY], undefined);
  });

  it('maps defaults exactly to the packaged production routing config', function() {

    const settings = Settings.createDefaultSettings();
    const built = Settings.buildRoutingSnapshot(settings);

    Assert.deepStrictEqual(
        built.routingConfig,
        Production.createProductionRoutingConfig(),
    );
    Assert.deepStrictEqual(settings.flags, {
      noDirect: false,
      ownProxiesOnlyForOwnSites: true,
      replaceDirectWithProxy: false,
      useProviderProxies: true,
    });

  });

  it('reads revision zero without exposing internal product identity', async function() {

    const store = await initialStorage();
    const result = await controller(store).get();

    Assert.strictEqual(result.revision, 0);
    Assert.strictEqual(result.settings.schemaVersion, 1);
    for (const forbidden of [
      'artifactSha256', 'authRef', 'configurationSha256', 'datasetIdentity',
      'floorIdentity', 'providerKey',
    ]) {
      Assert.strictEqual(JSON.stringify(result).includes(forbidden), false);
    }

  });

  it('preserves every routing flag and exact rule list', async function() {

    const store = await initialStorage();
    const api = controller(store);
    const settings = Settings.createDefaultSettings();
    settings.flags = {
      noDirect: true,
      ownProxiesOnlyForOwnSites: false,
      replaceDirectWithProxy: true,
      useProviderProxies: false,
    };
    settings.rules = {
      direct: ['direct.example'],
      proxy: ['*.proxy.example'],
      whitelist: ['allowed.example'],
    };
    const replaced = await api.replace(0, settings);

    Assert.deepStrictEqual(replaced.settings.flags, settings.flags);
    Assert.deepStrictEqual(replaced.settings.rules, settings.rules);
    Assert.strictEqual(replaced.revision, 1);

  });

  it('normalizes user host and wildcard input before persistence', function() {

    const settings = Settings.createDefaultSettings();
    settings.rules.direct = ['  *.Example.COM.  '];
    settings.ownProxies = [ownProxy({host: ' Proxy.Example '})];
    const canonical = Settings.canonicalSettings(settings);

    Assert.deepStrictEqual(canonical.rules.direct, ['*.example.com']);
    Assert.strictEqual(canonical.ownProxies[0].host, 'proxy.example');

  });

  it('preserves own, Tor, Tor Browser, and WARP candidate ordering', function() {

    const settings = Settings.createDefaultSettings();
    settings.ownProxies = [
      ownProxy({id: 'own-a', host: 'a.example'}),
      ownProxy({id: 'own-b', host: 'b.example'}),
    ];
    settings.localTor.useForProxyRules = true;
    settings.torBrowser.useForProxyRules = true;
    settings.warp.useForProxyRules = true;
    const configured = Settings.buildRoutingSnapshot(settings)
        .routingConfig.candidateGroups.configured;

    Assert.deepStrictEqual(
        configured.own.map((item) => item.id),
        ['own-a', 'own-b'],
    );
    Assert.deepStrictEqual(
        configured.localTor.map((item) => item.id),
        ['anticensority-local-tor'],
    );
    Assert.deepStrictEqual(
        configured.torBrowser.map((item) => item.id),
        ['anticensority-tor-browser'],
    );
    Assert.deepStrictEqual(
        configured.warp.map((item) => item.id),
        ['firefox-warp-socks5', 'firefox-warp-https'],
    );

  });

  it('keeps onion and Direct-replacement scopes explicit', function() {

    const settings = Settings.createDefaultSettings();
    settings.localTor.useForOnion = false;
    settings.localTor.useAsDirectReplacement = true;
    settings.torBrowser.useForOnion = true;
    settings.warp.useAsDirectReplacement = true;
    settings.ownProxies = [ownProxy({useAsDirectReplacement: true})];
    const groups = Settings.buildRoutingSnapshot(settings)
        .routingConfig.candidateGroups;

    Assert.deepStrictEqual(groups.onion.localTor, []);
    Assert.strictEqual(groups.onion.torBrowser.length, 1);
    Assert.strictEqual(groups.directReplacement.own.length, 1);
    Assert.strictEqual(groups.directReplacement.localTor.length, 1);
    Assert.strictEqual(groups.directReplacement.warp.length, 2);

  });

  it('derives authRef internally and stores credentials separately', async function() {

    const store = await initialStorage();
    const settings = Settings.createDefaultSettings();
    settings.ownProxies = [ownProxy({
      credentials: {
        mode: 'SET',
        username: 'fixture-user',
        password: 'synthetic-password',
      },
    })];
    const result = await controller(store).replace(0, settings);
    const config = store.values[Config.CONFIG_STORAGE_KEY];
    const credentials = store.values[Config.CREDENTIALS_STORAGE_KEY];

    Assert.deepStrictEqual(result.settings.ownProxies[0].credentials, {
      mode: 'KEEP', username: 'fixture-user',
    });
    Assert.strictEqual(
        config.routingConfig.candidateGroups.configured.own[0].authRef,
        'own.primary',
    );
    Assert.deepStrictEqual(credentials.entries, [{
      authRef: 'own.primary',
      username: 'fixture-user',
      password: 'synthetic-password',
    }]);
    Assert.strictEqual(JSON.stringify(config).includes('synthetic-password'), false);
    Assert.strictEqual(JSON.stringify(result).includes('synthetic-password'), false);

  });

  it('round-trips a redacted credential only for the same exact proxy', async function() {

    const store = await initialStorage();
    const api = controller(store);
    const settings = Settings.createDefaultSettings();
    settings.ownProxies = [ownProxy({credentials: {
      mode: 'SET', username: 'fixture-user', password: 'fixture-secret',
    }})];
    const first = await api.replace(0, settings);
    first.settings.flags.noDirect = true;
    const second = await api.replace(1, first.settings);

    Assert.strictEqual(second.revision, 2);
    Assert.strictEqual(
        store.values[Config.CREDENTIALS_STORAGE_KEY].entries[0].password,
        'fixture-secret',
    );

  });

  it('rejects stale credential preservation after endpoint change', async function() {

    const store = await initialStorage();
    const api = controller(store);
    const settings = Settings.createDefaultSettings();
    settings.ownProxies = [ownProxy({credentials: {
      mode: 'SET', username: 'fixture-user', password: 'fixture-secret',
    }})];
    const current = await api.replace(0, settings);
    current.settings.ownProxies[0].port = 9443;

    await rejectsCode(
        api.replace(1, current.settings),
        Settings.ERRORS.SETTINGS_CREDENTIAL_STALE,
    );

  });

  it('does not persist an unreachable credential for a disabled proxy', function() {

    const settings = Settings.createDefaultSettings();
    settings.ownProxies = [ownProxy({
      enabled: false,
      credentials: {mode: 'SET', username: 'user', password: 'secret'},
    })];
    Assert.throws(
        () => Settings.buildRoutingSnapshot(
            Settings.canonicalSettings(settings),
        ),
        (error) => error.code ===
          Settings.ERRORS.SETTINGS_CREDENTIAL_AMBIGUOUS,
    );

  });

  it('removes credentials only through an explicit NONE intent', async function() {

    const store = await initialStorage();
    const api = controller(store);
    const settings = Settings.createDefaultSettings();
    settings.ownProxies = [ownProxy({credentials: {
      mode: 'SET', username: 'fixture-user', password: 'fixture-secret',
    }})];
    const current = await api.replace(0, settings);
    current.settings.ownProxies[0].credentials = {mode: 'NONE'};
    await api.replace(1, current.settings);

    Assert.deepStrictEqual(
        store.values[Config.CREDENTIALS_STORAGE_KEY].entries,
        [],
    );
    Assert.strictEqual(
        store.values[Config.CONFIG_STORAGE_KEY]
            .routingConfig.candidateGroups.configured.own[0].authRef,
        null,
    );

  });

  it('rejects unknown, malformed, future, and unsafe rule input', function() {

    const defaults = Settings.createDefaultSettings();
    const cases = [
      Object.assign({}, defaults, {extra: true}),
      Object.assign({}, defaults, {schemaVersion: 2}),
      Object.assign({}, defaults, {rules: {
        direct: ['HTTPS://unsafe.example'], proxy: [], whitelist: [],
      }}),
      Object.assign({}, defaults, {rules: {
        direct: ['same.example', 'same.example'], proxy: [], whitelist: [],
      }}),
    ];
    for (const value of cases) {
      Assert.throws(
          () => Settings.buildRoutingSnapshot(
              Settings.canonicalSettings(value),
          ),
      );
    }

  });

  it('rejects duplicate identifiers and ambiguous proxy endpoints', function() {

    const duplicateId = Settings.createDefaultSettings();
    duplicateId.ownProxies = [ownProxy(), ownProxy({host: 'other.example'})];
    Assert.throws(() => Settings.canonicalSettings(duplicateId));

    const duplicateEndpoint = Settings.createDefaultSettings();
    duplicateEndpoint.ownProxies = [
      ownProxy({id: 'a'}), ownProxy({id: 'b'}),
    ];
    Assert.throws(() => Settings.buildRoutingSnapshot(
        Settings.canonicalSettings(duplicateEndpoint),
    ), (error) => error.code === Settings.ERRORS.SETTINGS_CREDENTIAL_AMBIGUOUS);

  });

  it('rejects password-like unknown fields outside the credential record', function() {

    const settings = Settings.createDefaultSettings();
    settings.ownProxies = [Object.assign(ownProxy(), {
      password: 'must-not-be-accepted',
    })];
    Assert.throws(() => Settings.canonicalSettings(settings));

  });

  it('enforces optimistic revision checks across serialized writes', async function() {

    const store = await initialStorage();
    const api = controller(store);
    const first = Settings.createDefaultSettings();
    const second = Settings.createDefaultSettings();
    first.flags.noDirect = true;
    second.flags.replaceDirectWithProxy = true;
    const results = await Promise.allSettled([
      api.replace(0, first),
      api.replace(0, second),
    ]);

    Assert.strictEqual(results.filter((item) => item.status === 'fulfilled').length, 1);
    Assert.strictEqual(results.find((item) => item.status === 'rejected')
        .reason.code, Settings.ERRORS.SETTINGS_REVISION_CONFLICT);

  });

  it('rejects writes in INITIALIZING or recovery-blocked states', async function() {

    for (const state of [
      activation({runtimeState: 'INITIALIZING'}),
      activation({durableIntent: 'ON', runtimeState: 'FAILED'}),
    ]) {
      const store = await initialStorage();
      await rejectsCode(
          controller(store, state).replace(0, Settings.createDefaultSettings()),
          Settings.ERRORS.SETTINGS_STATE_UNAVAILABLE,
      );
      Assert.strictEqual(store.writes.length, 0);
    }

  });

  it('writes a mutation marker before one descriptor-bound record set', async function() {

    const store = await initialStorage();
    await controller(store).replace(0, Settings.createDefaultSettings());

    Assert.strictEqual(store.writes.length, 2);
    const mutation = store.writes[0][Config.SETTINGS_TRANSACTION_STORAGE_KEY];
    Assert.match(mutation.initialTupleSha256, /^[a-f0-9]{64}$/);
    Assert.deepStrictEqual(store.writes[0], {
      [Config.SETTINGS_TRANSACTION_STORAGE_KEY]: {
        schemaVersion: 2, status: 'WRITING', initialTupleSha256: mutation.initialTupleSha256,
      },
    });
    Assert.deepStrictEqual(Object.keys(store.writes[1]).sort(), [
      Config.CONFIG_STORAGE_KEY,
      Config.CREDENTIALS_STORAGE_KEY,
      Config.SETTINGS_COMMIT_STORAGE_KEY,
    ].sort());
    Assert.strictEqual(store.removals.length, 1);

  });

  it('recovers untouched revision zero and retries Save after the record write fails', async function() {

    const store = await initialStorage({failSetCall: 2});
    const before = structuredClone(store.values);
    const settings = Settings.createDefaultSettings();
    settings.rules.direct = ['direct.example'];
    await rejectsCode(controller(store).replace(0, settings),
        Settings.ERRORS.SETTINGS_STORAGE_FAILED);

    const resumed = storage(store.values);
    const api = controller(resumed);
    Assert.deepStrictEqual(await api.initialize(), {ok: true});
    Assert.deepStrictEqual(resumed.values, before);
    Assert.deepStrictEqual(await api.get(),
        {revision: 0, settings: Settings.createDefaultSettings()});
    Assert.deepStrictEqual(await api.replace(0, settings), {revision: 1, settings});

  });

  it('recovers an untouched legacy first-save marker without changing release defaults', async function() {

    const store = await initialStorage();
    store.values[Config.CONFIG_STORAGE_KEY].routingDescriptor.configurationVersion = 'old-release';
    const before = structuredClone(store.values);
    store.values[Config.SETTINGS_TRANSACTION_STORAGE_KEY] = {schemaVersion: 1, status: 'WRITING'};

    Assert.strictEqual((await controller(store).get()).revision, 0);
    Assert.deepStrictEqual(store.values, before);
    Assert.deepStrictEqual(store.writes, []);

  });

  it('holds the initial marker if revision zero has a different dataset identity', async function() {

    const store = await initialStorage({failSetCall: 2});
    const settings = Settings.createDefaultSettings();
    await rejectsCode(controller(store).replace(0, settings),
        Settings.ERRORS.SETTINGS_STORAGE_FAILED);
    const markerKey = Config.SETTINGS_TRANSACTION_STORAGE_KEY;
    store.values[markerKey] = store.writes[0][markerKey];
    store.values[Config.CONFIG_STORAGE_KEY].datasetIdentity.datasetVersion = 'different-v2';
    const resumed = storage(store.values);

    await rejectsCode(controller(resumed).get(), Settings.ERRORS.SETTINGS_TRANSACTION_INCOMPLETE);
    Assert.deepStrictEqual(resumed.removals, []);

  });

  it('keeps every partial first-save tuple blocked, even when saving unchanged defaults', async function() {

    const keys = [Config.CONFIG_STORAGE_KEY, Config.CREDENTIALS_STORAGE_KEY,
      Config.SETTINGS_COMMIT_STORAGE_KEY];
    const settings = Settings.createDefaultSettings();
    for (const writtenKeys of [
      [keys[0]], [keys[1]], [keys[2]],
      [keys[0], keys[1]], [keys[0], keys[2]], [keys[1], keys[2]],
    ]) {
      const store = await initialStorage({
        failSetCall: 2,
        partialSet(values, update) {

          for (const key of writtenKeys) values[key] = structuredClone(update[key]);

        },
      });
      await rejectsCode(controller(store).replace(0, settings),
          Settings.ERRORS.SETTINGS_TRANSACTION_INCOMPLETE);
      const legacy = structuredClone(store.values);
      legacy[Config.SETTINGS_TRANSACTION_STORAGE_KEY] = {schemaVersion: 1, status: 'WRITING'};
      for (const stored of [store.values, legacy]) {
        const resumed = storage(stored);
        const api = controller(resumed);

        Assert.deepStrictEqual(await api.initialize(), {
          ok: false, code: Settings.ERRORS.SETTINGS_TRANSACTION_INCOMPLETE,
        });
        await rejectsCode(api.get(), Settings.ERRORS.SETTINGS_TRANSACTION_INCOMPLETE);
        await rejectsCode(api.replace(0, settings),
            Settings.ERRORS.SETTINGS_TRANSACTION_INCOMPLETE);
        Assert.deepStrictEqual(resumed.values, stored);
        Assert.deepStrictEqual(resumed.removals, []);
      }
    }

  });

  it('blocks activation when a settings write is interrupted', async function() {

    const store = await initialStorage({
      failSetCall: 2,
      partialSet(values, update) {

        values[Config.CONFIG_STORAGE_KEY] = structuredClone(
            update[Config.CONFIG_STORAGE_KEY],
        );
        values[Config.SETTINGS_COMMIT_STORAGE_KEY] = structuredClone(
            update[Config.SETTINGS_COMMIT_STORAGE_KEY],
        );

      },
    });
    await rejectsCode(
        controller(store).replace(0, Settings.createDefaultSettings()),
        Settings.ERRORS.SETTINGS_TRANSACTION_INCOMPLETE,
    );
    Assert.strictEqual(
        Config.SETTINGS_TRANSACTION_STORAGE_KEY in store.values,
        true,
    );
    Assert.strictEqual(
        Config.CREDENTIALS_STORAGE_KEY in store.values,
        false,
    );
    const factory = Config.createActivationFactory({
      storageArea: store.area,
      createDatasetStore: () => ({loadVerifications() {}}),
      sha256,
    });
    await Assert.rejects(factory(), (error) =>
      error.code === Config.ERRORS.PRODUCT_CONFIG_UPDATE_INCOMPLETE);

  });

  it('does not acknowledge or clear a tuple with a different password at the same revision', async function() {

    const store = await initialStorage({failSetCall: 2, partialSet(values, update) {
      Object.assign(values, structuredClone(update));
      values[Config.CREDENTIALS_STORAGE_KEY].entries[0].password = 'other-test-password';
    }});
    const settings = Settings.createDefaultSettings();
    settings.ownProxies = [ownProxy({credentials: {
      mode: 'SET', username: 'test-user', password: 'intended-test-password',
    }})];
    await rejectsCode(controller(store).replace(0, settings),
        Settings.ERRORS.SETTINGS_TRANSACTION_INCOMPLETE);
    Assert.strictEqual(store.values[Config.SETTINGS_COMMIT_STORAGE_KEY].revision, 1);
    Assert.strictEqual(store.writes.length, 2);
    Assert.deepStrictEqual(store.removals, []);

  });

  it('confirms the intended tuple after the record write committed but its reply failed', async function() {

    const store = await initialStorage({failSetCall: 2, partialSet(values, update) {
      Object.assign(values, structuredClone(update));
    }});
    const settings = Settings.createDefaultSettings();
    settings.rules.direct = ['written.example'];
    const api = controller(store);
    Assert.deepStrictEqual(await api.replace(0, settings), {revision: 1, settings});
    Assert.deepStrictEqual(await api.get(), {revision: 1, settings});
    Assert.strictEqual(store.writes.length, 2);
    Assert.strictEqual(store.removals.length, 1);

  });

  it('clears a completed crash marker only after all descriptors match', async function() {

    const store = await initialStorage({failRemove: true});
    await rejectsCode(
        controller(store).replace(0, Settings.createDefaultSettings()),
        Settings.ERRORS.SETTINGS_TRANSACTION_INCOMPLETE,
    );
    Assert.strictEqual(
        Config.SETTINGS_TRANSACTION_STORAGE_KEY in store.values,
        true,
    );
    const legacy = structuredClone(store.values);
    legacy[Config.SETTINGS_TRANSACTION_STORAGE_KEY] = {schemaVersion: 1, status: 'WRITING'};
    for (const stored of [store.values, legacy]) {
      const resumed = storage(stored);
      const result = await controller(resumed).get();

      Assert.strictEqual(result.revision, 1);
      Assert.strictEqual(
          Config.SETTINGS_TRANSACTION_STORAGE_KEY in resumed.values,
          false,
      );
    }

  });

  it('never pairs a committed settings record with old credentials', async function() {

    const store = await initialStorage();
    const api = controller(store);
    const settings = Settings.createDefaultSettings();
    settings.ownProxies = [ownProxy({credentials: {
      mode: 'SET', username: 'fixture-user', password: 'fixture-secret',
    }})];
    await api.replace(0, settings);
    store.values[Config.CREDENTIALS_STORAGE_KEY].routingDescriptor = {
      schemaVersion: 1,
      configurationKey: 'old',
      configurationVersion: 'old',
      configurationSha256: '0'.repeat(64),
    };

    await rejectsCode(api.get(), Settings.ERRORS.SETTINGS_STATE_UNAVAILABLE);
    const factory = Config.createActivationFactory({
      storageArea: store.area,
      createDatasetStore: () => ({loadVerifications() {}}),
      sha256,
    });
    await Assert.rejects(factory(), (error) =>
      error.code === Config.ERRORS.CREDENTIAL_CONFIG_DESCRIPTOR_MISMATCH);

  });

  it('survives controller recreation with the exact sanitized settings', async function() {

    const store = await initialStorage();
    const settings = Settings.createDefaultSettings();
    settings.rules.proxy = ['*.proxy.example'];
    settings.ownProxies = [ownProxy()];
    await controller(store).replace(0, settings);
    const recreated = await controller(store).get();

    Assert.strictEqual(recreated.revision, 1);
    Assert.deepStrictEqual(recreated.settings.rules.proxy, ['*.proxy.example']);
    Assert.strictEqual(recreated.settings.ownProxies[0].id, 'primary');

  });

  it('preserves an internally promoted dataset identity across settings writes',
      async function() {

        const store = await initialStorage();
        const promotedIdentity = {
          providerKey: Production.PROVIDER_KEY,
          datasetVersion: 'authenticated-v2',
          artifactSha256: 'b'.repeat(64),
        };
        store.values[Config.CONFIG_STORAGE_KEY].datasetIdentity =
          promotedIdentity;
        const api = controller(store);
        const current = await api.get();
        current.settings.flags.noDirect = true;
        await api.replace(current.revision, current.settings);

        Assert.deepStrictEqual(
            store.values[Config.CONFIG_STORAGE_KEY].datasetIdentity,
            promotedIdentity,
        );

      });

  it('keeps verified Saved editable for manual mode when the provider dataset is missing',
      async function() {

        const store = await initialStorage();
        const api = Settings.createController({
          storageArea: store.area,
          sha256,
          activationSnapshot: () => activation(),
          datasetIdentityAvailable: () => false,
        });
        const saved = await api.get();
        saved.settings.source = 'manual';
        Assert.strictEqual((await api.replace(saved.revision, saved.settings)).settings.source, 'manual');
        Assert.deepStrictEqual(store.values[Config.CONFIG_STORAGE_KEY].datasetIdentity,
            require('../background/dataset-runtime').MANUAL_IDENTITY);

      });

  it('accepts legacy source-less Saved as Anticensority and rejects unknown sources', function() {
    const legacy = Settings.createDefaultSettings();
    delete legacy.source;
    Assert.strictEqual(Settings.canonicalSettings(legacy).source, 'anticensority');
    legacy.source = 'untrusted';
    Assert.throws(() => Settings.canonicalSettings(legacy),
        (error) => error.code === Settings.ERRORS.SETTINGS_MALFORMED);
  });

  it('has no browser, network, logging, or dataset mutation dependency', function() {

    const source = require('node:fs').readFileSync(
        require.resolve('../background/settings-control'),
        'utf8',
    );
    for (const forbidden of [
      'browser.', 'chrome.', 'fetch(', 'console.', 'promoteStaged',
      'commitPackagedBaseline', 'proxy.settings',
    ]) {
      Assert.strictEqual(source.includes(forbidden), false, forbidden);
    }

  });

});
