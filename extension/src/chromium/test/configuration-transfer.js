'use strict';

const Assert = require('node:assert/strict');
const Vm = require('node:vm');
const Format = require('../../shared/configuration-transfer');
const Policy = require('../../shared/rule-policy');
const Ui = require('../../shared/configuration-transfer-ui');
const Firefox = require('../../firefox/background/configuration-transfer');
const FirefoxSettings = require('../../firefox/background/settings-control');
const {createRuntimeHarness} = require('./runtime-performance-harness');

const metadata = {exportedAt: '2026-09-20T00:00:00.000Z', browser: {family: 'firefox', version: '154'},
  extensionVersion: '0.0.4.0', locale: 'en', platform: 'win'};
const portable = () => Firefox.fromSettings(FirefoxSettings.createDefaultSettings());
const file = (config = portable()) => Format.create(config, metadata);
const copy = (value) => JSON.parse(JSON.stringify(value));

function policySettings() {
  const settings = FirefoxSettings.createDefaultSettings();
  settings.source = 'manual';
  settings.rules.proxy = ['*.assigned.example', 'exact.assigned.example'];
  settings.ownProxies = ['first-proxy.example', 'second-proxy.example'].map((host, index) => ({
    id: `private-connection-${index}`, enabled: true, type: 'HTTP', host, port: 8080,
    proxyDNS: false, failoverTimeoutSeconds: null, useAsDirectReplacement: false,
    credentials: index ? {mode: 'NONE'} : {mode: 'KEEP', username: 'private-account'},
  }));
  settings.rulePolicy = {
    profiles: settings.ownProxies.map(({type, host, port}, index) => ({
      id: `private-profile-${index}`, name: `Private profile name ${index}`, kind: 'own', type, host, port,
    })),
    assignments: [
      {pattern: '*.assigned.example', profileId: 'private-profile-0'},
      {pattern: 'exact.assigned.example', profileId: 'private-profile-1'},
    ],
    groups: [
      {id: 'private-group-0', name: 'Private group A', enabled: false,
        profileId: 'private-profile-0', domains: ['paused.example']},
      {id: 'private-group-1', name: 'Private group B', enabled: true,
        profileId: 'private-profile-1', domains: ['*.group.example']},
      {id: 'private-group-2', name: 'Private group C', enabled: true,
        profileId: 'private-profile-0', domains: ['test.group.example']},
    ],
  };
  return settings;
}

async function importChromiumCustomSource(h, urls) {
  const exported = await h.callRpc('exportConfiguration');
  exported.configuration.source = {kind: 'custom', urls};
  const text = JSON.stringify(exported);
  const {expectedRevision} = await h.callRpc('previewConfigurationImport', {text});
  await h.callRpc('importConfiguration', {text, expectedRevision});
  return h.getState().currentPacProviderKey;
}

function createTransferDocument() {
  const document = {
    createElement(tag) {
      return {
        tag,
        ownerDocument: document,
        textContent: '',
        attributes: {},
        listeners: {},
        children: [],
        appendChild(node) {
          this.children.push(node);
        },
        replaceChildren() {
          this.children = [];
        },
        setAttribute(name, value) {
          this.attributes[name] = value;
        },
        addEventListener(name, callback) {
          this.listeners[name] = callback;
        },
        contains(node) {
          return this === node || this.children.some((child) => child.contains(node));
        },
        focus() {
          document.activeElement = this;
        },
      };
    },
  };
  return document;
}

function findTransferNode(root, predicate) {
  if (predicate(root)) return root;
  for (const child of root.children) {
    const match = findTransferNode(child, predicate);
    if (match) return match;
  }
}

describe('Portable configuration boundary', function() {
  it('uses v2 connection indices for profile assignments and ordered groups without local labels', async function() {
    const settings = policySettings();
    const exported = file(Firefox.fromSettings(settings));
    Assert.equal(exported.schemaVersion, 2);
    const text = Format.stringifyExport(exported);
    Assert.doesNotMatch(text, /private-|Private profile|Private group|username|password/);
    Assert.deepEqual(exported.configuration.rulePolicy.profiles, [0, 1]);
    Assert.deepEqual(exported.configuration.rulePolicy.assignments, [[0, 0], [1, 1]]);
    Assert.deepEqual(exported.configuration.rulePolicy.groups,
        [[0, 0, ['paused.example']], [1, 1, ['*.group.example']], [0, 1, ['test.group.example']]]);
    const h = await createRuntimeHarness();
    const adapter = h.context.mv3ConfigurationTransfer;
    const {patch} = adapter.toPatch(Format.parse(text).configuration);
    const projected = adapter.fromState(Object.assign({}, h.getState(), patch));
    const reexported = Format.parse(Format.stringifyExport(file(projected))).configuration;
    const restored = Firefox.toSettings(reexported).settings;
    const policy = restored.rulePolicy;
    Assert.deepEqual(policy.profiles.map(({id, name, host}) => [id, name, host]), [
      ['import-profile-1', 'Profile 1', 'first-proxy.example'],
      ['import-profile-2', 'Profile 2', 'second-proxy.example'],
    ]);
    Assert.deepEqual(policy.assignments.map(({pattern, profileId}) => [pattern, profileId]), [
      ['*.assigned.example', 'import-profile-1'], ['exact.assigned.example', 'import-profile-2'],
    ]);
    const groups = policy.groups.map(({enabled, profileId, domains}) =>
      [enabled, profileId, domains]);
    Assert.deepEqual(groups, [
      [false, 'import-profile-1', ['paused.example']],
      [true, 'import-profile-2', ['*.group.example']],
      [true, 'import-profile-1', ['test.group.example']],
    ]);
    Assert.equal(Policy.choose(policy, 'exact.assigned.example', 'manual').id, 'import-profile-2');
    Assert.equal(Policy.choose(policy, 'test.group.example', 'group').id, 'import-profile-2');
    Assert.equal(restored.ownProxies[0].credentials.mode, 'MISSING');
    const support = Format.create(null, metadata, {active: true}, {
      saved: Firefox.supportSettings(settings), effective: Firefox.supportSettings(restored),
    });
    Assert.equal(support.configuration, null);
    Assert.doesNotMatch(Format.stringifyExport(support), /profile|assignments|groups|example|private/i);
  });

  it('detects changed profile targets and group priority with unchanged manual rules', function() {
    const exported = file(Firefox.fromSettings(policySettings()));
    Assert.equal(exported.schemaVersion, 2);
    const before = Format.parse(Format.stringifyExport(exported)).configuration;
    const edited = copy(exported);
    edited.configuration.proxies[0].host = 'different-proxy.example';
    const moved = edited.configuration.rulePolicy.groups.splice(2, 1)[0];
    edited.configuration.rulePolicy.groups.unshift(moved);
    const after = Format.parse(Format.stringifyExport(edited)).configuration;
    const summary = Format.preview(before, after);
    Assert.equal(summary.rulesChanged, 0);
    Assert.equal(summary.bindingsChanged, true);
    Assert.equal(summary.groupsChanged, true);
    Assert.equal(summary.profileCount, 2);
    Assert.equal(summary.assignmentCount, 2);
    Assert.equal(summary.groupCount, 3);
    Assert.equal(summary.groupRuleCount, 3);
  });

  it('rejects malformed, disabled or stale policy references before import', function() {
    const original = file(Firefox.fromSettings(policySettings()));
    Assert.equal(original.schemaVersion, 2);
    for (const edit of [
      (config) => {
        config.rulePolicy.profiles[0] = 100;
      },
      (config) => {
        config.proxies[0].enabled = false;
      },
      (config) => {
        config.rulePolicy.assignments[0][0] = config.routes.length;
      },
      (config) => {
        config.routes[0][2] = 2;
      },
      (config) => {
        config.rulePolicy.assignments[0][1] = -1;
      },
      (config) => {
        config.rulePolicy.groups[0].push('private group label');
      },
      (config) => {
        config.rulePolicy.groups[0][2] = [];
      },
      (config) => {
        config.rulePolicy.profiles.push(0);
      },
    ]) {
      const value = copy(original);
      edit(value.configuration);
      Assert.throws(() => Format.parse(Format.stringifyExport(value)), {code: 'TRANSFER_INVALID'});
    }
    const v1 = file();
    v1.configuration.rulePolicy = original.configuration.rulePolicy;
    Assert.throws(() => Format.parse(Format.stringifyExport(v1)), {code: 'TRANSFER_INVALID'});
    const oversized = copy(original);
    oversized.configuration.rulePolicy.groups[0][2] = Array(Format.MAX_RULES - 1).fill('example.com');
    Assert.throws(() => Format.validate(oversized), {code: 'TRANSFER_LIMIT'});
  });

  it('backs up 100,000 assignments without storing a second copy of the manual rule names', function() {
    const config = Firefox.fromSettings(policySettings());
    const suffix = `${'a'.repeat(55)}.${'b'.repeat(24)}`;
    const patterns = Array.from({length: 100000}, (_, index) =>
      `r${String(index).padStart(6, '0')}.${suffix}`);
    config.routes = patterns.map((pattern) => Format.fromPattern(pattern, 'proxy'));
    config.rulePolicy = Object.assign({}, config.rulePolicy, {
      assignments: patterns.map((pattern) => ({pattern, profileId: 'import-profile-1'})),
    });
    const exported = file(config);
    const text = Format.stringifyExport(exported);
    Assert.equal(exported.schemaVersion, 2);
    Assert.ok(text.length < 11 * 1024 * 1024);
    Assert.deepEqual(exported.configuration.rulePolicy.assignments.at(-1), [99999, 0]);
    const restored = Format.parse(text).configuration;
    Assert.equal(restored.rulePolicy.assignments.length, 100000);
    Assert.equal(restored.rulePolicy.assignments.at(-1).pattern, patterns.at(-1));
  });

  it('rejects a bound WARP endpoint when Firefox cannot preserve its routing role', function() {
    const value = file(Firefox.fromSettings(policySettings()));
    const enabled = value.configuration.proxies[0];
    Object.assign(enabled, {kind: 'warp', name: 'warp-21', credentialsRequired: false});
    value.credentials.missing = [];
    value.configuration.proxies.push(Object.assign({}, enabled, {
      name: 'warp-22', enabled: false, host: 'disabled-warp.example',
    }));
    const {configuration} = Format.parse(Format.stringifyExport(value));
    Assert.throws(() => Firefox.toSettings(configuration), {code: 'TRANSFER_POLICY_UNSUPPORTED'});
  });

  it('exports a browser-neutral versioned schema with explicit scopes and no storage identities', function() {
    const config = portable();
    config.routes = [{host: 'example.com', scope: 'host', mode: 'proxy', enabled: true},
      {host: 'example.org', scope: 'domain', mode: 'direct', enabled: true}];
    const value = Format.parse(JSON.stringify(file(config)));
    Assert.equal(value.schemaVersion, 1);
    Assert.equal(value.credentials.included, false);
    Assert.equal(Format.pattern(value.configuration.routes[1]), '*.example.org');
    Assert.doesNotMatch(JSON.stringify(value), /savedRevision|effectiveId|journal|authRef|password/);
  });

  it('omits usernames, passwords, notes, endpoints and identities from support files', function() {
    const value = Format.create(null, metadata, {active: true, pending: true,
      pendingCategories: ['proxyConnections', 'secret'], sourceAvailable: true,
      effectiveId: 'private-id', password: 'not-exportable', host: 'private.example'});
    Assert.equal(value.configuration, null);
    Assert.deepEqual(value.diagnostics.pendingCategories, ['proxyConnections']);
    Assert.doesNotMatch(JSON.stringify(value), /private|password|not-exportable|secret/);
  });

  it('uses portable proxy names and strips a custom PAC URL from newly created backups', function() {
    const config = portable();
    config.proxies[0].name = 'private connection label';
    config.source = {kind: 'custom', urls: ['https://private.example/access-token.pac']};
    const value = file(config);
    Assert.equal(value.schemaVersion, 1);
    Assert.deepEqual(value.configuration.source, {kind: 'omitted'});
    Assert.equal(value.configuration.proxies[0].name, 'localTor-1');
    Assert.doesNotMatch(Format.stringifyExport(value), /private|access-token/);
  });

  it('round-trips 100,000 rules and over 8 MiB of normalized names within the compact file limit', function() {
    const config = portable();
    const longName = (index) => `${'a'.repeat(61)}.${String(index).padStart(6, '0')}.${'b'.repeat(17)}`;
    config.routes = Array.from({length: 99999}, (_, index) => ({
      host: longName(index), scope: index % 2 ? 'domain' : 'host', mode: index % 2 ? 'proxy' : 'direct',
      enabled: index % 3 !== 0,
    }));
    config.allowlist = [{host: longName(99999), scope: 'host', enabled: false}];
    Assert.ok(100000 * longName(0).length > 8 * 1024 * 1024);
    const value = file(config);
    const text = Format.stringifyExport(value);
    Assert.equal(value.schemaVersion, 2);
    Assert.ok(text.length < 10 * 1024 * 1024);
    const result = Format.parse(text).configuration;
    Assert.deepEqual(result.routes, config.routes);
    Assert.deepEqual(result.allowlist, config.allowlist);
  });

  it('rejects a partial compact file, out-of-range tuple values and settings beyond recovery limits', function() {
    const value = Object.assign(file(), {schemaVersion: 2});
    value.configuration.routes = [['one.example', 0, 2, 1]];
    const text = Format.stringifyExport(value);
    Assert.throws(() => Format.parse(text.slice(0, -1)), {code: 'TRANSFER_INVALID'});
    for (const route of [
      ['one.example', 0, 2], ['one.example', 3, 2, 1], ['one.example', 0, 3, 1],
      ['one.example', 0, 2, '1'], ['one.example', 0, 2, 1, 'note'],
    ]) {
      value.configuration.routes = [route];
      Assert.throws(() => Format.parse(Format.stringifyExport(value)), {code: 'TRANSFER_INVALID'});
    }
    value.configuration.routes = [];
    value.configuration.source = {kind: 'custom', urls: ['https://private.example/source.pac']};
    Assert.throws(() => Format.parse(Format.stringifyExport(value)), {code: 'TRANSFER_INVALID'});
    value.configuration.source = {kind: 'none'};
    const shortRow = ['one.example', 0, 2, 1];
    value.configuration.routes = Array(Format.MAX_RULES).fill(shortRow);
    value.configuration.allowlist = [['one.example', 0, 1]];
    Assert.throws(() => Format.validate(value), {code: 'TRANSFER_LIMIT'});
    const longName = [63, 63, 63, 61].map((length) => 'x'.repeat(length)).join('.');
    value.configuration.routes = Array(50000).fill([longName, 0, 2, 1]);
    Assert.throws(() => Format.validate(value), {code: 'TRANSFER_LIMIT'});
  });

  it('rejects unsupported versions, oversize input and excessive nesting', function() {
    Assert.throws(() => Format.parse(JSON.stringify(Object.assign(file(), {schemaVersion: 3}))),
        {code: 'TRANSFER_VERSION'});
    Assert.throws(() => Format.parse(' '.repeat(Format.MAX_BYTES + 1)), {code: 'TRANSFER_LIMIT'});
    let nested = {};
    for (let i = 0; i < 14; i++) nested = {nested};
    Assert.throws(() => Format.validate(nested), {code: 'TRANSFER_LIMIT'});
  });

  it('allows only source identifiers and boolean flags in support setting summaries', function() {
    const settings = Firefox.supportSettings(FirefoxSettings.createDefaultSettings());
    const value = Format.create(null, metadata, {active: true},
        {saved: settings, effective: settings});
    Assert.deepEqual(Format.parse(JSON.stringify(value)).diagnostics.settings.saved, settings);
    for (const mutate of [
      (report) => {
        report.diagnostics.settings.saved.source = 'https://private.example/token';
      },
      (report) => {
        report.diagnostics.settings.saved.password = 'secret';
      },
      (report) => {
        report.diagnostics.settings.saved.providerProxies = 'true';
      },
      (report) => {
        report.diagnostics.settings.effective.note = 'private';
      },
      (report) => {
        report.diagnostics.active = false;
      },
      (report) => {
        report.configuration = portable();
      },
    ]) {
      const changed = copy(value);
      mutate(changed);
      Assert.throws(() => Format.parse(JSON.stringify(changed)), {code: 'TRANSFER_INVALID'});
    }
    const off = Format.create(null, metadata, {active: false}, {saved: settings, effective: null});
    Assert.equal(off.diagnostics.settings.effective, null);
  });

  it('rejects injected properties, HTML domains, credentials, unsafe URLs, arrays and types', function() {
    for (const mutate of [
      (value) => {
        value.configuration.password = 'secret';
      },
      (value) => {
        value.credentials.included = true;
      },
      (value) => {
        value.configuration.routing.noDirect = 'false';
      },
      (value) => {
        value.configuration.routes = [{host: '<script>', scope: 'host', mode: 'direct', enabled: true}];
      },
      (value) => {
        value.configuration.source = {kind: 'custom', urls: ['http://remote.example/']};
      },
      (value) => {
        value.configuration.source = {kind: 'custom', urls: ['https://user:pass@example.com/']};
      },
      (value) => {
        value.configuration.source = {kind: 'custom', urls: ['https://example.com/?token=secret']};
      },
      (value) => {
        value.configuration.routes = Array(Format.MAX_V1_RULES + 1).fill({});
      },
      (value) => {
        value.diagnostics = {cookies: 'secret'};
      },
    ]) {
      const value = file();
      mutate(value);
      Assert.throws(() => Format.parse(JSON.stringify(value)));
    }
    Assert.throws(() => Format.parse('{"__proto__":{}}'), {code: 'TRANSFER_INVALID'});
  });

  it('preserves exact/domain routing and ordered own proxies across adapters', async function() {
    const settings = FirefoxSettings.createDefaultSettings();
    settings.rules.direct = ['exact.example'];
    settings.rules.proxy = ['*.domain.example'];
    settings.ownProxies = ['first.example', 'second.example'].map((host, index) => ({
      id: `profile-${index}`, enabled: true, type: 'HTTP', host, port: 8080,
      proxyDNS: false, failoverTimeoutSeconds: null, useAsDirectReplacement: false,
      credentials: {mode: 'KEEP', username: 'private-account'},
    }));
    const exported = Firefox.fromSettings(settings);
    Assert.doesNotMatch(JSON.stringify(exported), /private-account|username|password/);
    Assert.deepEqual(Format.create(exported, metadata).credentials.missing, ['own-1', 'own-2']);
    const h = await createRuntimeHarness();
    const patch = h.context.mv3ConfigurationTransfer.toPatch(exported).patch;
    Assert.deepEqual(Array.from(patch.pacMods.rules, (rule) => rule.pattern), ['exact.example', '*.domain.example']);
    const reexport = h.context.mv3ConfigurationTransfer.fromState(
        Object.assign({}, h.getState(), patch),
    );
    const imported = Firefox.toSettings(reexport).settings;
    Assert.deepEqual(imported.rules, settings.rules);
    Assert.deepEqual(imported.ownProxies.map((value) => value.host), ['first.example', 'second.example']);
    Assert.ok(imported.ownProxies.every((value) => value.credentials.mode === 'MISSING'));
  });

  it('switches to compact files by bytes and preserves large Firefox and Chromium transfers', async function() {
    const settings = FirefoxSettings.createDefaultSettings();
    const suffix = [63, 63, 63, 52].map((length) => 'x'.repeat(length)).join('.');
    settings.rules.proxy = Array.from({length: 13000}, (_, index) => {
      const host = `s${index}.${suffix}`;
      return index % 2 ? host : `*.${host}`;
    });
    settings.rules.direct = ['direct.example'];
    settings.rules.whitelist = ['*.allowed.example'];
    const firefoxFile = file(Firefox.fromSettings(settings));
    Assert.equal(firefoxFile.schemaVersion, 2);
    const h = await createRuntimeHarness();
    const patch = h.context.mv3ConfigurationTransfer.toPatch(
        Format.parse(Format.stringifyExport(firefoxFile)).configuration,
    ).patch;
    const chromiumFile = file(h.context.mv3ConfigurationTransfer.fromState(
        Object.assign({}, h.getState(), patch),
    ));
    Assert.equal(chromiumFile.schemaVersion, 2);
    const chromiumConfiguration = Format.parse(Format.stringifyExport(chromiumFile)).configuration;
    const restored = Firefox.toSettings(chromiumConfiguration);
    Assert.deepEqual(restored.settings.rules, settings.rules);
  });

  it('uses the same safe source and routing flags in both browser summaries', async function() {
    const h = await createRuntimeHarness();
    for (const enabled of [false, true]) {
      const settings = FirefoxSettings.createDefaultSettings();
      settings.source = 'manual';
      for (const key of Object.keys(settings.flags)) settings.flags[key] = enabled;
      settings.flags.useProxyRulesForAntifilter = enabled;
      const patch = h.context.mv3ConfigurationTransfer.toPatch(
          Firefox.fromSettings(settings),
      ).patch;
      const chromium = h.context.mv3ConfigurationTransfer.supportSettings(
          Object.assign({}, h.getState(), patch),
      );
      Assert.deepEqual(copy(chromium), Firefox.supportSettings(settings));
    }
  });

  it('round-trips manual-only source between Firefox and Chromium', function() {
    const settings = FirefoxSettings.createDefaultSettings();
    settings.source = 'manual';
    const config = Firefox.fromSettings(settings);
    Assert.deepEqual(config.source, {kind: 'builtin', id: 'manual'});
    const result = Firefox.toSettings(config);
    Assert.equal(result.settings.source, 'manual');
    Assert.deepEqual(result.unsupported, []);
  });

  it('preserves SOCKS4A remote DNS through Firefox export and import', function() {
    const settings = FirefoxSettings.createDefaultSettings();
    settings.localTor.type = 'SOCKS4';
    settings.localTor.proxyDNS = true;
    const exported = Format.parse(JSON.stringify(file(Firefox.fromSettings(settings))));
    const imported = Firefox.toSettings(exported.configuration).settings;
    Assert.equal(imported.localTor.type, 'SOCKS4');
    Assert.equal(imported.localTor.proxyDNS, true);
  });

  it('reports unsupported source/language/disabled rules instead of pretending source parity', function() {
    const config = portable();
    config.source = {kind: 'builtin', id: 'antizapret'};
    config.ui = {language: 'ru'};
    config.routes.push({host: 'example.com', scope: 'host', mode: 'proxy', enabled: false});
    const result = Firefox.toSettings(config);
    Assert.deepEqual(result.unsupported, ['disabledRules', 'source', 'language']);
    Assert.deepEqual(result.settings.rules.proxy, []);
  });
});

describe('Chromium configuration transfer RPC', function() {
  it('imports policies into Saved, omits policies from support and previews later removal by a legacy file',
      async function() {
        const h = await createRuntimeHarness();
        const legacy = await h.callRpc('exportConfiguration');
        const text = Format.stringifyExport(file(Firefox.fromSettings(policySettings())));
        h.resetCounts();
        const preview = await h.callRpc('previewConfigurationImport', {text});
        Assert.equal(preview.summary.bindingsChanged, true);
        Assert.equal(preview.summary.groupsChanged, true);
        Assert.equal(h.getState().pacMods.rulePolicy, undefined);
        const saved = await h.callRpc('importConfiguration',
            {text, expectedRevision: preview.expectedRevision});
        Assert.equal(saved.savedRevision, preview.expectedRevision + 1);
        Assert.equal(h.getState().pacMods.rulePolicy.groups.length, 3);
        const support = await h.callRpc('exportConfiguration', {support: true});
        Assert.equal(support.schemaVersion, 1);
        Assert.equal(support.configuration, null);
        Assert.doesNotMatch(Format.stringifyExport(support), /profile|assignments|groups|example|private/i);
        const removal = await h.callRpc('previewConfigurationImport', {text: Format.stringifyExport(legacy)});
        Assert.equal(removal.summary.profileCount, 0);
        Assert.equal(removal.summary.bindingsChanged, true);
        Assert.equal(removal.summary.groupsChanged, true);
        Assert.equal(h.counts.proxySettingsWrites, 0);
        Assert.equal(h.counts.pacDownloads, 0);
      });

  it('rejects unsupported options for a bound connection without writing Saved', async function() {
    const settings = policySettings();
    settings.ownProxies[0].failoverTimeoutSeconds = 15;
    const text = Format.stringifyExport(file(Firefox.fromSettings(settings)));
    const h = await createRuntimeHarness();
    const before = h.getState();
    h.resetCounts();
    for (const method of ['previewConfigurationImport', 'importConfiguration']) {
      const result = await h.callRpcRaw(method, {text, expectedRevision: before.savedRevision});
      Assert.equal(result.error.code, 'TRANSFER_POLICY_UNSUPPORTED');
    }
    Assert.deepEqual(h.getState(), before);
    Assert.equal(h.counts.proxySettingsWrites, 0);
    Assert.equal(h.counts.pacDownloads, 0);
  });

  it('exports a previously saved 25,001-rule profile as a compact settings file', async function() {
    const h = await createRuntimeHarness();
    const stored = h.getState();
    const mods = stored.pacMods;
    mods.exceptions = [];
    mods.whitelist = [];
    mods.rules = Array.from({length: 25001}, (_, index) => ({
      pattern: `legacy-${index}.example`, action: 'DIRECT', enabled: true,
    }));
    mods.rules[20000] = {pattern: '*.scope.example', action: 'PROXY', enabled: false,
      note: 'private transfer regression note'};
    // Seed existing storage without going through current Saved write limits.
    await new Promise((resolve) => h.context.chrome.storage.local.set({mv3State: stored}, resolve));
    const saved = await h.callRpc('exportConfiguration');
    const text = JSON.stringify(saved);
    Assert.equal(saved.schemaVersion, 2);
    Assert.doesNotMatch(text, /private transfer regression note/);
    const restored = Format.parse(text).configuration;
    Assert.equal(restored.routes.length, mods.rules.length);
    Assert.deepEqual(restored.routes[20000], {
      host: 'scope.example', scope: 'domain', mode: 'proxy', enabled: false,
    });
    Assert.equal(restored.routes.at(-1).host, 'legacy-25000.example');
    const support = await h.callRpc('exportConfiguration', {support: true});
    Assert.equal(support.schemaVersion, 1);
    Assert.equal(support.configuration, null);
    Assert.doesNotMatch(Format.stringifyExport(support), /legacy-|scope\.example/);
  });

  it('rejects incomplete compact imports without writing settings or applying routing', async function() {
    const h = await createRuntimeHarness();
    const value = await h.callRpc('exportConfiguration');
    value.schemaVersion = 2;
    value.configuration.routes = [['valid.example', 0, 2, 1], ['incomplete.example', 1, 2]];
    const text = Format.stringifyExport(value);
    const before = h.getState();
    h.resetCounts();
    const args = {text, expectedRevision: before.savedRevision};
    for (const method of ['previewConfigurationImport', 'importConfiguration']) {
      const result = await h.callRpcRaw(method, args);
      Assert.equal(result.error.code, 'TRANSFER_INVALID');
    }
    Assert.deepEqual(h.getState(), before);
    Assert.equal(h.counts.proxySettingsWrites, 0);
    Assert.equal(h.counts.pacDownloads, 0);
  });

  it('previews and imports a compact file into Saved without applying routing', async function() {
    const h = await createRuntimeHarness();
    const value = await h.callRpc('exportConfiguration');
    value.schemaVersion = 2;
    value.configuration.routes = [['direct.example', 0, 2, 1], ['disabled.example', 1, 1, 0]];
    const text = Format.stringifyExport(value);
    h.resetCounts();
    const before = h.getState();
    const preview = await h.callRpc('previewConfigurationImport', {text});
    Assert.equal(preview.summary.rules, 2);
    Assert.equal(preview.expectedRevision, before.savedRevision);
    Assert.deepEqual(h.getState(), before);
    const imported = await h.callRpc('importConfiguration', {text, expectedRevision: preview.expectedRevision});
    Assert.equal(imported.savedRevision, before.savedRevision + 1);
    const savedRules = h.getState().pacMods.rules;
    Assert.deepEqual(savedRules.map(({pattern, action, enabled}) => [pattern, action, enabled]),
        [['direct.example', 'DIRECT', true], ['*.disabled.example', 'PROXY', false]]);
    Assert.equal(h.counts.proxySettingsWrites, 0);
    Assert.equal(h.counts.pacDownloads, 0);
  });

  for (const unavailable of [false, true]) {
    it(`binds imported PACs to the full retrieval definition (unavailable=${unavailable})`, async function() {
      const h = await createRuntimeHarness();
      const firstUrl = 'https://first.invalid/test.pac';
      const secondUrl = 'https://second.invalid/test.pac';
      const rawFirst = 'function FindProxyForURL() { return "PROXY first.test:8080"; }';
      const rawSecond = 'function FindProxyForURL() { return "PROXY second.test:8080"; }';
      async function applySaved() {
        const {savedRevision, effectiveId} = await h.callRpc('getConfigurationStatus');
        return h.callRpc('applySavedConfiguration', {
          expectedRevision: savedRevision, expectedEffectiveId: effectiveId,
        });
      }

      function route() {
        return Vm.runInNewContext(h.getProxyDetails().value.pacScript.data +
          '\nFindProxyForURL("https://control.test/", "control.test")', {}, {timeout: 300});
      }

      const providerKey = await importChromiumCustomSource(h, [firstUrl]);
      h.setDownloadResult(Object.assign(h.createDownloadResult(rawFirst), {
        providerKey, url: firstUrl,
      }));
      Assert.equal((await applySaved()).ok, true);
      Assert.equal(route(), 'PROXY first.test:8080');
      const previous = await h.context.mv3Effective.current();
      h.resetCounts();

      // The URL that supplied A is still in the new mirror list.
      Assert.equal(await importChromiumCustomSource(h, [secondUrl, firstUrl]), providerKey);
      Assert.equal((await h.context.mv3Effective.current()).id, previous.id);
      Assert.equal(h.counts.pacDownloads, 0);
      Assert.equal(h.counts.proxySettingsWrites, 0);
      const requestCaches = [];
      h.setDownloadResult((provider, cache) => {
        Assert.deepEqual(Array.from(provider.urls), [secondUrl, firstUrl]);
        requestCaches.push(cache);
        if (unavailable) {
          return {ok: false, status: 'error', providerKey,
            error: {code: 'PAC_DOWNLOAD_FAILED', message: 'PAC download failed.'}};
        }
        return Object.assign(h.createDownloadResult(rawSecond), {providerKey, url: secondUrl});
      });

      const result = await applySaved();
      Assert.deepEqual(requestCaches, [null]);
      Assert.equal(result.ok, !unavailable);
      Assert.equal(result.configuration.pending, unavailable);
      Assert.equal(route(), unavailable ? 'PROXY first.test:8080' : 'PROXY second.test:8080');
      Assert.equal(h.counts.proxySettingsWrites, unavailable ? 0 : 1);
      const effective = await h.context.mv3Effective.current();
      Assert.equal(effective.id === previous.id, unavailable);
    });
  }

  it('does not visit another custom URL while repairing an unusable 304', async function() {
    const h = await createRuntimeHarness();
    await h.callRpc('clearProxy');
    const urls = ['https://first.example/src', 'https://other.example/src'];
    const providerKey = await importChromiumCustomSource(h, urls);
    const raw = h.createDownloadResult('function FindProxyForURL() { return "DIRECT"; }');
    h.setDownloadResult(Object.assign({}, raw, {providerKey, url: urls[0]}));
    Assert.equal((await h.callRpc('downloadPac')).ok, true);
    await h.context.mv3PacArtifacts.deleteRawPacArtifact({providerKey, sha256: raw.sha256});
    let retried;
    h.setDownloadResult((provider, cache) => {
      if (cache) {
        return {ok: true, status: 'not_modified', providerKey, httpStatus: 304, url: urls[0]};
      }
      retried = Array.from(provider.urls);
      return {ok: false, status: 'error', providerKey, error: {code: 'PAC_TIMEOUT'}};
    });
    Assert.equal((await h.callRpc('downloadPac')).ok, false);
    Assert.deepEqual(retried, [urls[0]]);
  });

  it('refetches a legacy custom cache with an unproven mirror list', async function() {
    const h = await createRuntimeHarness();
    const url = 'https://legacy.invalid/test.pac';
    const providerKey = await importChromiumCustomSource(h, [url]);
    const download = Object.assign(h.createDownloadResult(
        'function FindProxyForURL() { return "DIRECT"; }'), {providerKey, url});
    h.setDownloadResult(download);
    Assert.equal((await h.callRpc('downloadPac')).ok, true);
    await h.context.mv3State.saveStatePatch({pacCache: {providerDefinitionSha256: null}});
    const before = await h.callRpc('getConfigurationStatus');
    const requestCaches = [];
    h.setDownloadResult((_provider, cache) => {
      requestCaches.push(cache);
      return download;
    });

    const result = await h.callRpc('applySavedConfiguration', {
      expectedRevision: before.savedRevision, expectedEffectiveId: before.effectiveId,
    });
    Assert.equal(result.ok, true);
    Assert.deepEqual(requestCaches, [null]);
    Assert.match(h.getState().pacCache.providerDefinitionSha256, /^[a-f0-9]{64}$/);
  });

  it('round-trips valid WARP types, endpoint order and individual scopes', async function() {
    const h = await createRuntimeHarness();
    const {mv3ConfigurationTransfer: transfer, mv3PacMods: mods} = h.context;
    const proxyString = 'SOCKS localhost:40000; INVALID invalid.example:443; ' +
      'HTTPS warp-user:warp-secret@[2001:db8::2]:8443; SOCKS5 warp.example:9050';
    const expected = ['SOCKS4 localhost:40000', 'HTTPS [2001:db8::2]:8443',
      'SOCKS5 warp.example:9050'];
    for (const [enabled, useForProxyRules, useAsDirectReplacement] of [
      [true, true, false], [true, false, true], [true, true, true], [false, true, true],
    ]) {
      const warp = {enabled, proxyString, useForProxyRules, useAsDirectReplacement};
      const state = {pacMods: {warp}};
      const original = mods.normalizePacMods(state.pacMods);
      const exported = Format.parse(JSON.stringify(file(transfer.fromState(state))));
      Assert.doesNotMatch(JSON.stringify(exported), /warp-user|warp-secret|invalid\.example/);
      const result = transfer.toPatch(exported.configuration);
      Assert.equal(result.unsupported.includes('warpScope'), false);
      const restored = result.patch.pacMods;
      Assert.deepEqual(Array.from(mods.splitProxyString(restored.warp.proxyString)), expected);
      Assert.deepEqual(Array.from(mods.getProxyRuleCandidates(restored)),
          Array.from(mods.getProxyRuleCandidates(original)));
      Assert.deepEqual(Array.from(mods.getDirectReplacementCandidates(restored)),
          Array.from(mods.getDirectReplacementCandidates(original)));
    }
  });

  it('keeps invalid or empty WARP inert through settings export and import', async function() {
    const h = await createRuntimeHarness();
    const {mv3ConfigurationTransfer: transfer, mv3PacMods: mods} = h.context;
    for (const proxyString of ['', 'INVALID invalid.example:443',
      'UNSUPPORTED warp-user:warp-secret@invalid.example:443']) {
      const state = {pacMods: {warp: {enabled: true, proxyString, useAsDirectReplacement: true}}};
      const serialized = mods.serializePacModsForRpc(state.pacMods);
      Assert.doesNotMatch(JSON.stringify(serialized), /warp-user|warp-secret/);
      const exported = transfer.fromState(state);
      Assert.equal(exported.proxies.some((entry) => entry.kind === 'warp'), false);
      const {patch} = transfer.toPatch(exported);
      Assert.equal(patch.pacMods.warp.enabled, false);
      Assert.equal(patch.pacMods.warp.proxyString, '');
      const toggled = patch.pacMods;
      Object.assign(toggled.warp, {
        enabled: true, useForProxyRules: true, useAsDirectReplacement: true,
      });
      Assert.deepEqual(Array.from(mods.getProxyRuleCandidates(toggled)), []);
      Assert.deepEqual(Array.from(mods.getDirectReplacementCandidates(toggled)), []);
    }
  });

  it('rejects SOCKS4A preview and direct import without changing Saved or Effective', async function() {
    const h = await createRuntimeHarness();
    Assert.equal((await h.audit.applyCookedPacAndPersist({})).ok, true);
    const before = JSON.stringify(h.getState());
    const effective = JSON.stringify(await h.context.mv3Effective.current());
    const counts = copy(h.counts);
    for (const kind of ['own', 'localTor', 'torBrowser', 'warp']) {
      for (const enabled of [false, true]) {
        const config = portable();
        config.proxies = [{name: 'remote-dns', kind, type: 'SOCKS4',
          host: '127.0.0.1', port: 1080, enabled, useForOnion: false,
          useAsDirectReplacement: false, proxyDNS: true,
          timeoutSeconds: null, credentialsRequired: false}];
        const text = JSON.stringify(file(config));
        for (const method of ['previewConfigurationImport', 'importConfiguration']) {
          const result = await h.callRpcRaw(method, {text,
            expectedRevision: h.getState().savedRevision});
          Assert.equal(result.error.code, 'TRANSFER_SOCKS4A_UNSUPPORTED');
        }
      }
    }
    Assert.equal(JSON.stringify(h.getState()), before);
    Assert.equal(JSON.stringify(await h.context.mv3Effective.current()), effective);
    Assert.equal(h.counts.proxySettingsWrites, counts.proxySettingsWrites);
    Assert.equal(h.counts.pacDownloads, counts.pacDownloads);
  });

  it('still imports ordinary SOCKS4 and SOCKS5 without a protocol downgrade', async function() {
    const h = await createRuntimeHarness();
    for (const [type, proxyDNS] of [['SOCKS4', false], ['SOCKS4', null], ['SOCKS5', true]]) {
      const config = portable();
      config.proxies = [{name: 'supported', kind: 'own', type,
        host: '127.0.0.1', port: 1080, enabled: true, useForOnion: false,
        useAsDirectReplacement: false, proxyDNS, timeoutSeconds: null, credentialsRequired: false}];
      const text = JSON.stringify(file(config));
      const preview = await h.callRpc('previewConfigurationImport', {text});
      await h.callRpc('importConfiguration', {text, expectedRevision: preview.expectedRevision});
      Assert.equal(h.getState().pacMods.ownProxies[0].type, type);
    }
  });

  it('exports separate safe Saved and verified Effective settings without applying them', async function() {
    const h = await createRuntimeHarness({pacMods: {ownProxies: [{enabled: true, type: 'HTTPS',
      host: 'private.example', port: 8443, username: 'private-user', password: 'private-secret'}]}});
    Assert.equal((await h.audit.applyCookedPacAndPersist({})).ok, true);
    const mods = await h.callRpc('getPacMods');
    await h.callRpc('setPacMods', {pacMods: Object.assign(mods, {usePacScriptProxies: false, noDirect: true})});
    await h.callRpc('setCurrentPacProvider', {providerKey: 'onlyOwnSites'});
    const before = copy(h.getState());
    h.resetCounts();

    const report = await h.callRpc('exportConfiguration', {support: true});
    const summaries = report.diagnostics.settings;
    Assert.equal(report.diagnostics.pending, true);
    Assert.equal(summaries.saved.source, 'manual');
    Assert.equal(summaries.saved.providerProxies, false);
    Assert.equal(summaries.saved.noDirect, true);
    Assert.equal(summaries.effective.source, 'antizapret');
    Assert.equal(summaries.effective.providerProxies, true);
    Assert.equal(summaries.effective.noDirect, false);
    Assert.doesNotMatch(JSON.stringify(report), /private|password|ownProxies"|savedRevision|effectiveId/);
    Assert.deepEqual(h.getState(), before);
    Assert.equal(h.counts.proxySettingsWrites, 0);
    Assert.equal(h.counts.pacDownloads, 0);

    const custom = h.context.mv3ConfigurationTransfer.supportSettings(
        Object.assign({}, before, {currentPacProviderKey: 'private-provider-url'}),
    );
    Assert.equal(custom.source, 'custom');
    Assert.doesNotMatch(JSON.stringify(custom), /private/);
    h.setProxyDetails({levelOfControl: 'controlled_by_other_extensions', value: {mode: 'direct'}});
    const lost = await h.callRpc('exportConfiguration', {support: true});
    Assert.equal(lost.diagnostics.active, false);
    Assert.equal(lost.diagnostics.settings.effective, null);
  });

  it('checks local source data offline and distinguishes missing files from manual routing', async function() {
    const h = await createRuntimeHarness();
    const exported = await h.callRpc('exportConfiguration');
    const before = await h.context.mv3Effective.current();
    for (const id of ['antizapret-local', 'manual']) {
      exported.configuration.source = {kind: 'builtin', id};
      const text = JSON.stringify(exported);
      const preview = await h.callRpc('previewConfigurationImport', {text});
      await h.callRpc('importConfiguration', {text, expectedRevision: preview.expectedRevision});
      if (id === 'antizapret-local') {
        const live = (await h.callRpc('exportConfiguration', {support: true})).diagnostics;
        Assert.equal(live.sourceAvailable, true);
        Assert.equal((await h.context.mv3Effective.current()).id, before.id);
        await h.callRpc('clearProxy');
      }
      h.resetCounts();
      const report = (await h.callRpc('exportConfiguration', {support: true})).diagnostics;
      Assert.equal(report.active, false);
      Assert.equal(report.settings.saved.source, id);
      Assert.equal(report.sourceAvailable, id === 'manual');
      const checked = await h.callRpc('checkRoutingSource', {providerKey: h.getState().currentPacProviderKey});
      Assert.equal(checked.code, id === 'manual' ? 'manual' : 'unavailable');
      Assert.equal(h.counts.pacDownloads, 0);
      Assert.equal(h.counts.proxySettingsWrites, 0);
    }
  });

  it('does not turn a nonmatching site into a new route on export, even beside a valid rule', async function() {
    const h = await createRuntimeHarness();
    const settings = await h.callRpc('exportConfiguration');
    settings.configuration.routes = [];
    settings.configuration.allowlist = [{host: 'one.example', scope: 'host', enabled: true}];
    const text = JSON.stringify(settings);
    for (const host of ['192.0.513...', '127.1', '*.', '*..', '[*]']) {
      const mods = await h.callRpc('getPacMods');
      mods.exceptions = [];
      mods.rules = [];
      mods.whitelist = [{pattern: host, enabled: true}, {pattern: 'One.example', enabled: true}];
      await h.callRpc('setPacMods', {pacMods: mods});
      const preview = await h.callRpc('previewConfigurationImport', {text});
      Assert.equal(preview.summary.rulesChanged, 1, host);
      const exported = await h.callRpcRaw('exportConfiguration');
      Assert.equal(exported.ok, false, host);
      Assert.equal(exported.error.code, 'TRANSFER_SAVED_RULE_INVALID');
    }
    Assert.equal(h.counts.proxySettingsWrites, 0);
  });

  it('previews valid replacements even when old rules cannot be exported', async function() {
    const h = await createRuntimeHarness();
    const replacement = await h.callRpc('exportConfiguration');
    replacement.configuration.routes = [];
    const text = JSON.stringify(replacement);
    for (const pattern of ['*.example.test..', '*.']) {
      const mods = await h.callRpc('getPacMods');
      mods.exceptions = [];
      mods.rules = [{pattern, action: 'DIRECT', enabled: true}];
      await h.callRpc('setPacMods', {pacMods: mods});
      const before = h.getState().savedRevision;
      const preview = await h.callRpc('previewConfigurationImport', {text});
      Assert.equal(preview.summary.rulesChanged, 1);
      Assert.equal(preview.expectedRevision, before);
      Assert.equal(h.getState().savedRevision, before);
      if (pattern === '*.example.test..') {
        const saved = await h.callRpc('exportConfiguration');
        Assert.equal(Format.pattern(saved.configuration.routes[0]), '*.example.test');
      } else {
        const bad = await h.callRpcRaw('exportConfiguration');
        Assert.equal(bad.error.code, 'TRANSFER_SAVED_RULE_INVALID');
      }
    }
    const invalid = copy(replacement);
    invalid.configuration.routes = Array(Format.MAX_V1_RULES + 1).fill({
      scope: 'host', host: 'one.example', enabled: true, mode: 'direct',
    });
    const blocked = await h.callRpcRaw('previewConfigurationImport', {text: JSON.stringify(invalid)});
    Assert.equal(blocked.error.code, 'TRANSFER_LIMIT');
    const p = await h.callRpc('previewConfigurationImport', {text});
    await h.callRpc('importConfiguration', {text, expectedRevision: p.expectedRevision});
    Assert.equal(h.getState().pacMods.rules.length, 0);
    Assert.equal(h.counts.proxySettingsWrites, 0);
  });

  it('omits Effective settings while Chromium proxy control is off', async function() {
    const h = await createRuntimeHarness();
    await h.callRpc('clearProxy');
    h.resetCounts();
    const report = await h.callRpc('exportConfiguration', {support: true});
    Assert.equal(report.diagnostics.active, false);
    Assert.equal(report.diagnostics.settings.effective, null);
    Assert.equal(report.diagnostics.settings.saved.source, 'antizapret');
    Assert.equal(h.counts.proxySettingsWrites, 0);
  });

  it('imports inactive into a new Saved revision without downloads, Apply or credentials restoration', async function() {
    const h = await createRuntimeHarness();
    await h.callRpc('clearProxy');
    const exported = await h.callRpc('exportConfiguration');
    const before = h.getState().savedRevision;
    const counts = copy(h.counts);
    const preview = await h.callRpc('previewConfigurationImport', {text: JSON.stringify(exported)});
    const result = await h.callRpc('importConfiguration', {text: JSON.stringify(exported),
      expectedRevision: preview.expectedRevision});
    Assert.equal(result.savedRevision, before + 1);
    Assert.equal(h.counts.proxySettingsWrites, counts.proxySettingsWrites);
    Assert.equal(h.counts.pacDownloads, counts.pacDownloads);
    Assert.equal(await h.context.mv3Effective.current(), null);
  });

  it('keeps active Effective and authentication intact on credential-free import, guards Apply', async function() {
    const h = await createRuntimeHarness({pacMods: {ownProxies: [{enabled: true, type: 'HTTPS',
      host: 'proxy.example', port: 8443, username: 'old-user', password: 'old-secret'}]}});
    Assert.equal((await h.audit.applyCookedPacAndPersist({})).ok, true);
    const before = await h.callRpc('getConfigurationStatus');
    const exported = await h.callRpc('exportConfiguration');
    Assert.doesNotMatch(JSON.stringify(exported), /old-user|old-secret|password/);
    const counts = copy(h.counts);
    await h.callRpc('importConfiguration', {text: JSON.stringify(exported), expectedRevision: before.savedRevision});
    const status = await h.callRpc('getConfigurationStatus');
    Assert.equal(status.effectiveId, before.effectiveId);
    Assert.equal(status.pending, true);
    Assert.equal(h.counts.pacDownloads, counts.pacDownloads);
    Assert.equal(h.counts.proxySettingsWrites, counts.proxySettingsWrites);
    Assert.equal(h.getState().pacMods.ownProxies[0].password, '');
    Assert.equal(h.getState().pacMods.ownProxies[0].credentialsRequired, true);
    h.events.webBeforeRequest.dispatch({requestId: 'transfer-request', url: 'https://synthetic.example/'});
    const auth = await new Promise((resolve) => h.events.webAuth.dispatch({requestId: 'transfer-request',
      isProxy: true, challenger: {host: 'proxy.example', port: 8443}}, resolve));
    Assert.equal(auth.authCredentials.password, 'old-secret');
    const failed = await h.audit.applyCookedPacAndPersist({expectedRevision: status.savedRevision});
    Assert.equal(failed.error.code, 'CREDENTIALS_REQUIRED');
    Assert.equal((await h.context.mv3Effective.current()).id, before.effectiveId);
    const support = await h.callRpc('exportConfiguration', {support: true});
    Assert.doesNotMatch(JSON.stringify(support), /proxy.example|old-user|old-secret|effectiveId|savedRevision/);
    const saved = await h.callRpc('getPacMods');
    Assert.equal(saved.ownProxies[0].credentialsRequired, true);
    await h.callRpc('setPacMods', {pacMods: saved});
    Assert.equal(h.getState().pacMods.ownProxies[0].credentialsRequired, true);
  });

  it('imports over pending Saved, ignores diagnostics and applies only on explicit exact Apply', async function() {
    const h = await createRuntimeHarness();
    Assert.equal((await h.audit.applyCookedPacAndPersist({})).ok, true);
    const before = await h.callRpc('getConfigurationStatus');
    const exported = await h.callRpc('exportConfiguration');
    exported.configuration.routes.push({host: 'portable.example', scope: 'host', mode: 'direct', enabled: true});
    exported.diagnostics = {active: false, pending: false,
      pendingCategories: [], sourceAvailable: false};
    let expectedRevision = before.savedRevision;
    for (let i = 0; i < 2; i++) {
      const result = await h.callRpc('importConfiguration', {text: JSON.stringify(exported), expectedRevision});
      expectedRevision = result.savedRevision;
      Assert.equal((await h.callRpc('getConfigurationStatus')).effectiveId, before.effectiveId);
    }
    const applied = await h.callRpc('applySavedConfiguration', {expectedRevision, expectedEffectiveId: before.effectiveId});
    Assert.equal(applied.ok, true);
    Assert.equal((await h.callRpc('getConfigurationStatus')).pending, false);
    Assert.equal((await h.context.mv3Effective.current()).savedRevision, expectedRevision);
  });

  it('rejects stale/missing revisions and support-only files without writing Saved', async function() {
    const h = await createRuntimeHarness();
    const exported = await h.callRpc('exportConfiguration');
    const before = h.getState().savedRevision;
    for (const expectedRevision of [undefined, before + 1]) {
      const result = await h.callRpcRaw('importConfiguration', {text: JSON.stringify(exported), expectedRevision});
      Assert.equal(result.error.code, 'SAVED_REVISION_CHANGED');
    }
    const support = await h.callRpc('exportConfiguration', {support: true});
    const result = await h.callRpcRaw('importConfiguration', {text: JSON.stringify(support), expectedRevision: before});
    Assert.equal(result.error.code, 'TRANSFER_NO_CONFIGURATION');
    Assert.equal(h.getState().savedRevision, before);
  });
});

describe('Shared Options transfer controller', function() {
  it('uses the 1.3.1 file envelope on export but keeps the wider recovery reader', function() {
    const cfg = portable();
    const make = (i) => Format.fromPattern('host-' + i + '.example', 'proxy');
    cfg.routes = Array.from({length: 5000}, (_, i) => make(i));
    const near = file(cfg);
    Assert.equal(near.schemaVersion, 1);
    cfg.routes.push(make(5000));
    const larger = file(cfg);
    Assert.equal(larger.schemaVersion, 2);
    Assert.equal(Format.parse(Format.stringifyExport(larger)).configuration.routes.length, 5001);
    near.configuration.routes.push(make(5000));
    Assert.equal(Format.parse(Format.stringifyExport(near)).configuration.routes.length, 5001);
    cfg.routes = Array.from({length: 5000}, (_, i) =>
      Format.fromPattern('host-' + i + '.' + 'a'.repeat(60) + '.' + 'b'.repeat(60) + '.example', 'proxy'));
    Assert.equal(file(cfg).schemaVersion, 2);
    cfg.routes = [];
    cfg.allowlist = Array.from({length: 5001}, (_, i) => Format.fromPattern('allowed-' + i + '.test'));
    Assert.equal(file(cfg).schemaVersion, 2);
  });

  it('warns about the recipient before relying on a recovery-only settings export', async function() {
    const cfg = portable();
    const check = async (rows, key) => {
      cfg.routes = rows;
      const model = Ui.createController({call: async () => file(cfg), download: async () => {}});
      await model.export(false);
      Assert.equal(model.state.error, null);
      Assert.equal(model.state.message, key);
    };
    const rows = Array.from({length: 100001}, (_, i) => Format.fromPattern('host-' + i + '.test', 'proxy'));
    await check(rows.slice(0, 4096), 'transferExported');
    await check(rows.slice(0, 4097), 'transferExportFirefoxLimit');
    const ignored = [Object.assign({}, rows[4096], {enabled: false}),
      Object.assign({}, rows[4097], {mode: 'auto'})];
    await check(rows.slice(0, 4096).concat(ignored), 'transferExported');
    await check(rows.slice(0, 100000), 'transferExportCompact');
    await check(rows, 'transferExportRecovery');
    const long = '.' + 'a'.repeat(56) + '.' + 'b'.repeat(56) + '.example';
    await check(Array.from({length: 70000}, (_, i) =>
      Format.fromPattern('name-' + i + long, 'proxy')), 'transferExportRecovery');
  }).timeout(15000);

  it('shows profile changes, group order, generated names and limits in the policy preview', async function() {
    const document = createTransferDocument();
    const parent = document.createElement('section');
    const text = Format.stringifyExport(file(Firefox.fromSettings(policySettings())));
    let render;
    const summary = Format.preview(portable(), Format.parse(text).configuration);
    const model = Ui.createController({changed: () => render(), hasDraft: () => false,
      call: async () => ({expectedRevision: 7, summary})});
    const t = (key, values = []) => [key, ...values].join('|');
    Ui.mount(parent, {t, model, bind: (update) => {
      render = update;
    }});
    await model.preview({size: text.length, text: async () => text});
    for (const key of ['transferPolicyBindingsChanged', 'transferPolicyGroupsChanged',
      'transferPolicyGeneratedNames', 'transferPolicyLimits|200000|12|16']) {
      Assert.ok(findTransferNode(parent, (node) => node.textContent === key));
    }
    const list = findTransferNode(parent, (node) => node.tag === 'ol');
    Assert.deepEqual(list.children.map((row) => row.textContent), [
      'transferPolicyGroupRow|optionsDisabled|1|1',
      'transferPolicyGroupRow|optionsEnabled|2|1',
      'transferPolicyGroupRow|optionsEnabled|1|1',
    ]);
  });

  it('keeps Help on the canonical support page for both UI languages', function() {
    const page = 'https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/SUPPORT.md';
    Assert.equal(Ui.supportPage('ru'), page);
    Assert.equal(Ui.supportPage('en'), page + '#english');
    Assert.equal(Ui.supportPage('invalid#fragment'), page + '#english');
  });
  for (const support of [false, true]) {
    const kind = support ? 'support' : 'settings';
    const failure = support ? 'TRANSFER_SUPPORT_EXPORT_FAILED' : 'TRANSFER_SETTINGS_EXPORT_FAILED';
    for (const failedStage of ['RPC', 'download']) {
      it(`retries a ${kind} export after a ${failedStage} failure`, async function() {
        const value = {support};
        const calls = [];
        let failing = true;
        const model = Ui.createController({
          call: async (action, params) => {
            calls.push([action, params]);
            if (failing && failedStage === 'RPC') {
              throw Object.assign(new Error('Synthetic RPC failure'), {code: 'TRANSFER_VERSION'});
            }
            return value;
          },
          download: async (report, asSupport) => {
            calls.push(['download', report, asSupport]);
            if (failing && failedStage === 'download') throw new Error('Synthetic download failure');
          },
        });
        await model.export(support);
        Assert.equal(model.state.error, failure);
        Assert.equal(model.state.message, null);
        Assert.equal(model.state.busy, false);
        Assert.equal(calls.length, failedStage === 'RPC' ? 1 : 2);
        failing = false;
        await model.export(support);
        Assert.equal(model.state.error, null);
        Assert.equal(model.state.message, support ? 'transferSupportExported' : 'transferExported');
        Assert.deepEqual(calls.slice(-2), [['export', {support}], ['download', value, support]]);
      });
    }
  }

  it('localizes transfer failures and links to manual support without losing focus', async function() {
    for (const browser of ['chromium', 'firefox']) {
      for (const locale of ['en', 'ru']) {
        const catalog = require(`../../${browser}/_locales/${locale}/messages.json`);
        const t = (key) => catalog[key].message;
        const document = createTransferDocument();
        const parent = document.createElement('section');
        let render;
        const model = Ui.createController({
          changed: () => render(),
          hasDraft: () => false,
          call: async (action, params) => {
            if (action === 'preview') {
              const {configuration} = Format.parse(params.text);
              return {expectedRevision: 7, summary: Format.preview(portable(), configuration)};
            }
            throw new Error('Synthetic export failure');
          },
        });
        Ui.mount(parent, {t, model, bind: (update) => {
          render = update;
        }});
        const findStatus = () => findTransferNode(parent, (node) => node.attributes.role === 'status');
        const status = findStatus();
        Assert.equal(status.attributes['aria-live'], 'polite');
        const link = findTransferNode(parent, (node) => node.tag === 'a');
        Assert.equal(link.textContent, t('transferSupportIssueLink'));
        const issueUrl = new URL(link.href);
        Assert.equal(issueUrl.origin, 'https://github.com');
        Assert.equal(issueUrl.pathname, '/aVitomin/runet-censorship-bypass-revived/issues/new/choose');
        Assert.equal(issueUrl.search, '');
        Assert.equal(link.target, '_blank');
        Assert.equal(link.rel, 'noopener noreferrer');
        Assert.deepEqual(link.listeners, {});

        for (const [label, failure] of [['transferExport', 'transferSettingsExportFailed'],
          ['transferSupport', 'transferSupportExportFailed']]) {
          const button = findTransferNode(parent, (node) => node.textContent === t(label));
          button.focus();
          const exporting = button.listeners.click();
          Assert.equal(button.attributes['aria-disabled'], 'true');
          await exporting;
          Assert.equal(button.attributes['aria-disabled'], 'false');
          Assert.equal(document.activeElement, button);
          Assert.ok(parent.contains(button));
          Assert.equal(findStatus(), status);
          Assert.equal(status.textContent, t(failure));
        }

        const input = findTransferNode(parent, (node) => node.tag === 'input');
        input.files = [{size: 1, text: async () => '{'}];
        input.focus();
        await input.listeners.change();
        Assert.equal(input.value, '');
        Assert.equal(document.activeElement, input);
        Assert.ok(parent.contains(input));
        Assert.equal(status.textContent, t('transferInvalid'));

        input.files = [{size: 100, text: async () => JSON.stringify(file())}];
        await input.listeners.change();
        const cancel = findTransferNode(parent, (node) => node.textContent === t('transferCancel'));
        cancel.focus();
        cancel.listeners.click();
        Assert.equal(model.state.preview, null);
        Assert.equal(document.activeElement, input);
      }
    }
  });

  it('cleans up the temporary local download even when starting it throws', function() {
    const calls = [];
    const anchor = {
      click() {
        throw new Error('Synthetic browser failure');
      },
      remove() {
        calls.push('remove');
      },
    };
    const document = {
      createElement: () => anchor,
      body: {appendChild() {
        calls.push('append');
      }},
      defaultView: {
        Blob,
        URL: {
          createObjectURL: () => 'blob:synthetic',
          revokeObjectURL: (url) => calls.push(url),
        },
        setTimeout: (callback) => callback(),
      },
    };
    Assert.throws(() => Ui.download(document, {}, true), /Synthetic browser failure/);
    Assert.equal(anchor.download, 'runet-support.json');
    Assert.deepEqual(calls, ['append', 'remove', 'blob:synthetic']);
  });

  it('preserves Draft and refuses preview or confirmation until edits are reviewed', async function() {
    let dirty = true;
    const calls = [];
    const model = Ui.createController({hasDraft: () => dirty, onImported() {},
      call: async (action, params) => {
        calls.push({action, params}); return {expectedRevision: 7};
      }});
    const input = {size: 2, text: async () => '{}'};
    await model.preview(input);
    Assert.equal(model.state.error, 'TRANSFER_DRAFT');
    Assert.equal(calls.length, 0);
    dirty = false;
    await model.preview(input);
    dirty = true;
    await model.confirm();
    Assert.equal(model.state.error, 'TRANSFER_DRAFT');
    Assert.equal(calls.length, 1);
    dirty = false;
    await model.confirm();
    Assert.equal(calls[1].params.expectedRevision, 7);
    Assert.equal(model.state.message, 'transferImported');
  });

  it('uses the preview revision, retains preview on conflicts and never calls Apply', async function() {
    const calls = [];
    const model = Ui.createController({hasDraft: () => false, onImported() {},
      call: async (action, params) => {
        calls.push({action, params});
        if (action === 'import') throw Object.assign(new Error(), {code: 'SAVED_REVISION_CHANGED'});
        return {expectedRevision: 3};
      }});
    await model.preview({size: 2, text: async () => '{}'});
    await model.confirm();
    Assert.equal(model.state.error, 'SAVED_REVISION_CHANGED');
    Assert.equal(model.state.preview.expectedRevision, 3);
    Assert.deepEqual(calls.map((value) => value.action), ['preview', 'import']);
  });

  it('checks file size before reading and drops file contents on cancel', async function() {
    const model = Ui.createController({hasDraft: () => false, onImported() {},
      call: async () => ({expectedRevision: 1})});
    await model.preview({size: Format.MAX_BYTES + 1, text() {
      throw new Error('must not read');
    }});
    Assert.equal(model.state.error, 'TRANSFER_LIMIT');
    await model.preview({size: 2, text: async () => '{}'});
    model.cancel();
    Assert.equal(model.state.text, null);
    Assert.equal(model.state.preview, null);
  });
});
