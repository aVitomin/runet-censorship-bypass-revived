'use strict';

const Assert = require('node:assert');
const Fs = require('node:fs');
const Path = require('node:path');
const Settings = require('../background/settings-control');
const Ui = require('../pages/shared/ui-runtime');
const Popup = require('../pages/popup');
const Options = require('../pages/options');

const sourceRoot = Path.resolve(__dirname, '..');

describe('Firefox UI document language', function() {
  it('uses the same localized catalog as the page text on all three pages', function() {
    const runtime = Fs.readFileSync(Path.join(sourceRoot, 'pages/shared/ui-runtime.js'), 'utf8');
    for (const locale of ['en', 'ru']) {
      const messages = JSON.parse(Fs.readFileSync(
          Path.join(sourceRoot, '_locales', locale, 'messages.json'), 'utf8'));
      const document = {documentElement: {}};
      const browser = {i18n: {getMessage: (key) => messages[key].message}};
      require('node:vm').runInNewContext(runtime, {document, browser});
      Assert.equal(document.documentElement.lang, locale);
    }
    for (const page of ['popup', 'options', 'resources']) {
      const html = Fs.readFileSync(Path.join(sourceRoot, 'pages', page, 'index.html'), 'utf8');
      Assert.ok(html.includes('src="../shared/ui-runtime.js"'), page);
    }
  });
});

function routingData(overrides = {}) {
  return Object.assign({source: 'anticensority', sourceUpdatedAt: null, lastCheckedAt: null,
    canCheck: true, updating: false, active: false}, overrides);
}

describe('Firefox popup routing-data updates', function() {
  it('expires the checked source result when turning off reveals another source', async function() {
    let active = true;
    const controller = Popup.createController({getActiveTabUrl: async () => '',
      rpc: {async call(message) {
        if (message.type === 'firefox.routingData.refresh') {
          Assert.equal(message.expectedProviderKey, 'anticensority');
          return {status: 'APPLIED'};
        }
        if (message.type === 'firefox.activation.clear') {
          active = false;
          return {};
        }
        return {capabilities: capabilities(), site: siteState(), operational: operationalResult(),
          configuration: {savedRevision: 2, effectiveId: active ? 'generation-1' : null,
            active, pending: active, applying: false, blocked: false, reason: null,
            pendingCategories: active ? ['routingSettings'] : []},
          routingData: routingData({active, source: active ? 'anticensority' : 'antifilter'})};
      }}});
    Assert.equal(await controller.refresh(), true);
    Assert.equal(await controller.refreshRoutingData(), true);
    Assert.equal(controller.snapshot().routingUpdateResult, 'APPLIED');
    Assert.equal(await controller.clear(), true);
    Assert.equal(controller.snapshot().routingData.source, 'antifilter');
    Assert.equal(controller.snapshot().routingUpdateResult, null);
  });

  it('coalesces clicks and preserves configuration while showing deferred or failed results', async function() {
    const calls = [];
    let finish;
    const waiting = new Promise((resolve) => {
      finish = resolve;
    });
    const bundle = {capabilities: capabilities(), site: siteState(),
      operational: operationalResult(), configuration: {savedRevision: 2, effectiveId: 'generation-1',
        active: true, pending: true, applying: false, blocked: false, reason: null,
        pendingCategories: ['routingSettings']}, routingData: routingData()};
    const controller = Popup.createController({getActiveTabUrl: async () => '',
      rpc: {async call(message) {
        calls.push(message.type);
        return message.type === 'firefox.popup.get' ? bundle : waiting;
      }}});
    Assert.equal(await controller.refresh(), true);
    const checking = controller.refreshRoutingData();
    Assert.equal(controller.snapshot().operation, 'DATA_UPDATE');
    Assert.equal(await controller.refreshRoutingData(), false);
    finish({status: 'DEFERRED', secret: 'synthetic-private'});
    Assert.equal(await checking, true);
    Assert.equal(controller.snapshot().routingUpdateResult, 'DEFERRED');
    Assert.deepEqual(controller.snapshot().configuration, bundle.configuration);
    Assert.deepEqual(calls, ['firefox.popup.get', 'firefox.routingData.refresh', 'firefox.popup.get']);
    Assert.ok(!JSON.stringify(controller.snapshot()).includes('synthetic-private'));
  });
});

function capabilities(overrides = {}) {

  return Object.assign({
    apiVersion: 2,
    browser: 'FIREFOX',
    manifestVersion: 3,
    runtimeModel: 'BACKGROUND_EVENT_PAGE',
    runtimeState: 'OFF',
    durableIntent: 'OFF',
    recoveryStatus: 'OFF',
    recoveryFailureCode: null,
    privateWindowAccess: 'GRANTED',
    routingImplemented: true,
    activationSupported: true,
    providerDatasetImplemented: true,
    providerDatasetAvailable: true,
    providerUpdateImplemented: true,
    providerUpdateConfigured: false,
  }, overrides);

}

function settingsResult(revision = 0, patch = null) {

  const settings = Settings.createDefaultSettings();
  if (patch) {
    patch(settings);
  }
  return {revision, settings};

}

describe('Firefox first-run Options', function() {
  const configuration = {savedRevision: 0, effectiveId: null, active: false, pending: false,
    applying: false, blocked: false, reason: null, pendingCategories: []};
  const state = {capabilities: capabilities(), configuration, editable: true, revision: 0,
    settings: settingsResult().settings};
  const review = {source: 'anticensority', sourceEnabled: true, localServiceReady: true};
  const withState = (changes) => Object.assign({}, state, changes);
  const withConfiguration = (changes) => Object.assign({}, configuration, changes);

  it('explains unavailable Apply for the selected source or permission without blocking manual mode', function() {
    const noData = withState({capabilities: capabilities({providerDatasetAvailable: false})});
    Assert.equal(Options.applyBlockReason(noData), 'setupRepairSource');
    for (const [source, reason] of [['manual', null], ['antifilter', 'antifilterPreparationRequired'],
      ['antizapret-local', 'antizapretPreparationRequired']]) {
      const current = Object.assign({}, noData, {
        settings: Object.assign({}, noData.settings, {source}),
      });
      Assert.equal(Options.applyBlockReason(current), reason);
      Assert.equal(Options.canApplySaved(current), reason === null);
    }
    const blocked = withState({configuration: withConfiguration({blocked: true, reason: 'CONTROL_LOSS'})});
    Assert.equal(Options.applyBlockReason(blocked), 'unifiedControlLost');
    const denied = withState({capabilities: capabilities({privateWindowAccess: 'DENIED'})});
    Assert.equal(Options.applyBlockReason(denied), 'popupErrorPrivateAccess');
  });

  it('guides first activation to a connection without blocking established configurations', function() {
    const fields = {source: 'manual', proxyCandidateCount: 0};
    const settings = settingsResult(1, (value) => {
      value.source = 'manual';
      value.rules.direct = ['direct.example'];
      value.rules.proxy = ['*'];
    }).settings;
    const next = withState({
      settings, revision: 1, configuration: withConfiguration({savedRevision: 1}),
    });
    Assert.equal(Options.firstRunReview(next, fields), 'apply');
    settings.rules.proxy.push('site.example');
    Assert.equal(Options.firstRunReview(next, fields), 'ruleConnection');
    Assert.equal(Options.firstRunReview(Object.assign({}, next, {dirty: true}), fields), 'save');
    Assert.equal(Options.firstRunReview(Object.assign({}, next, {
      capabilities: capabilities({privateWindowAccess: 'DENIED'}),
    }), fields), 'permission');
    const active = Object.assign({}, next, {
      configuration: withConfiguration({active: true, pending: true, effectiveId: 'live'}),
    });
    Assert.equal(Options.firstRunReview(active, fields), 'apply');
    Assert.equal(Options.canApplySaved(active), true);
    settings.localTor.useForProxyRules = true;
    Assert.equal(Options.firstRunReview(next, fields), 'apply');
  });

  it('offers the first-run flow only with a pristine Saved configuration', function() {
    Assert.equal(Options.showFirstRun(state), true);
    Assert.equal(Options.showFirstRun(withState({revision: 1})), false);
    Assert.equal(Options.showFirstRun(withState({
      configuration: withConfiguration({effectiveId: 'existing'})})), false);
    Assert.equal(Options.showFirstRun(withState({
      configuration: withConfiguration({active: true})})), false);
  });

  it('keeps the Apply conflict visible when an external Clear returns revision zero to OFF', function() {
    const conflict = withState({errorCode: 'SAVED_REVISION_CHANGED'});
    Assert.equal(Options.showFirstRun(conflict), false);
    Assert.equal(Options.showFirstRun(conflict, true), true);
  });

  it('follows external activation until the user opens, starts or dismisses setup', function() {
    const active = withState({revision: 1, configuration: withConfiguration({active: true})});
    Assert.equal(Options.showFirstRun(state), true);
    Assert.equal(Options.showFirstRun(active), false);
    Assert.equal(Options.showFirstRun(active, true), true);
    Assert.equal(Options.showFirstRun(state, false), false);
  });

  it('exposes one recovery action before Save or Apply and keeps manual independent of the list', function() {
    for (const privateWindowAccess of ['UNKNOWN', 'DENIED']) {
      Assert.equal(Options.firstRunReview(withState({
        capabilities: capabilities({privateWindowAccess})}), review), 'permission');
    }
    Assert.equal(Options.firstRunReview(withState({pending: true}), review), 'waiting');
    Assert.equal(Options.firstRunReview(withState({dirty: true, stale: true}), review), 'conflict');
    Assert.equal(Options.firstRunReview(state,
        Object.assign({}, review, {localServiceReady: false})), 'localService');
    Assert.equal(Options.firstRunReview(withState({dirty: true}), review), 'save');
    const unavailable = withState({capabilities: capabilities({providerDatasetAvailable: false})});
    Assert.equal(Options.firstRunReview(unavailable, review), 'repairSource');
    const manual = Object.assign({}, unavailable, {
      settings: Object.assign({}, state.settings, {source: 'manual'}),
    });
    Assert.equal(Options.firstRunReview(manual, {source: 'manual'}), 'apply');
    Assert.equal(Options.firstRunReview(Object.assign({}, manual, {
      configuration: withConfiguration({active: true, pending: true}),
    }), {source: 'manual'}), 'apply');
    Assert.equal(Options.firstRunReview(Object.assign({}, manual, {
      configuration: withConfiguration({active: true}),
    }), {source: 'manual'}), 'verify');
  });

  it('chooses a localized Review reason for each known blocker without an operation error', function() {
    const cases = [
      [{configuration: withConfiguration({blocked: true, reason: 'CONTROL_LOSS'})},
        'unifiedControlLost'],
      [{configuration: withConfiguration({blocked: true, reason: 'OFF'}),
        operational: {diagnostics: {controlLevel: 'controlled_by_other_extensions'}}},
      'unifiedControlLost'],
      [{capabilities: capabilities({activationSupported: false})}, 'setupActivationUnavailable'],
      [{editable: false, capabilities: capabilities({runtimeState: 'INITIALIZING'})},
        'popupStateInitializing'],
      [{editable: false, configuration: withConfiguration({blocked: true, reason: 'DATASET_NOT_READY'})},
        'popupErrorDataset'],
      [{editable: false, configuration: withConfiguration({blocked: true})}, 'setupBlocked'],
    ];
    for (const [changes, expected] of cases) {
      const current = withState(changes);
      Assert.equal(Options.firstRunReview(current, review), 'reload');
      const reason = Options.firstRunBlockReason(current);
      Assert.equal(reason, expected);
      for (const locale of ['en', 'ru']) {
        const catalog = JSON.parse(Fs.readFileSync(Path.join(sourceRoot,
            '_locales', locale, 'messages.json'), 'utf8'));
        Assert.ok(catalog[reason].message.trim());
      }
    }
  });

  it('requires the Antifilter list, proxy, consent and an explicit Save in order', function() {
    const draft = withState({dirty: true});
    const antifilter = {source: 'antifilter'};
    Assert.equal(Options.firstRunReview(draft, antifilter), 'prepare');
    antifilter.antifilterPrepared = true;
    Assert.equal(Options.firstRunReview(draft, antifilter), 'connections');
    antifilter.proxyCandidateCount = 1;
    Assert.equal(Options.firstRunReview(draft, antifilter), 'enableSource');
    antifilter.sourceEnabled = true;
    Assert.equal(Options.firstRunReview(draft, antifilter), 'consent');
    antifilter.antifilterConsent = true;
    Assert.equal(Options.firstRunReview(draft, antifilter), 'save');
  });

  it('identifies only the missing prerequisite for a rejected source Save', function() {
    const setup = {source: 'antifilter', proxyCandidateCount: 0, sourceEnabled: false};
    for (const [source, prefix] of [['antifilter', 'ANTIFILTER'], ['antizapret-local', 'ANTIZAPRET']]) {
      setup.source = source;
      setup.sourceEnabled = false;
      setup.antifilterConsent = false;
      const code = prefix + '_PROXY_REQUIRED';
      for (const count of [0, 33]) {
        setup.proxyCandidateCount = count;
        Assert.equal(Options.sourceErrorStage(code, setup), 'connections');
      }
      setup.proxyCandidateCount = 1;
      Assert.equal(Options.sourceErrorStage(code, setup), 'enableSource');
      setup.sourceEnabled = true;
      Assert.equal(Options.sourceErrorStage(code, setup), source === 'antifilter' ? 'consent' : null);
      setup.antifilterConsent = true;
      Assert.equal(Options.sourceErrorStage(code, setup), null);
      Assert.equal(Options.sourceErrorStage(prefix + '_PREPARATION_REQUIRED', setup),
          source === 'antifilter' ? 'prepare' : 'prepareAntizapret');
      Assert.equal(Options.sourceErrorStage('UI_RPC_FAILED', setup), null);
    }
    Assert.equal(Options.sourceErrorStage('ANTIFILTER_PROXY_REQUIRED', setup), null);
    Assert.equal(Options.sourceErrorStage('ANTIZAPRET_PROXY_REQUIRED', {source: 'manual'}), null);
  });

  it('offers preparation only before Antizapret data are ready and guides users through proxy limits', function() {
    const draft = withState({dirty: true});
    const setup = {source: 'antizapret-local', proxyCandidateCount: 0, sourceEnabled: true};
    Assert.equal(Options.firstRunReview(draft, setup), 'prepareAntizapret');
    for (const [count, expected] of [[0, 'connections'], [1, 'save'], [32, 'save'], [33, 'connections']]) {
      const prepared = Object.assign({}, setup, {antizapretPrepared: true,
        proxyCandidateCount: count});
      Assert.equal(Options.firstRunReview(draft, prepared), expected, `count=${count}`);
    }
    setup.antizapretPrepared = true;
    setup.proxyCandidateCount = 1;
    setup.sourceEnabled = false;
    Assert.equal(Options.firstRunReview(draft, setup), 'enableSource');
    Assert.equal(Options.userErrorKey('ANTIZAPRET_PROXY_REQUIRED'), 'antizapretProxyRequired');
    Assert.equal(Options.userErrorKey('ANTIZAPRET_PREPARATION_REQUIRED'), 'antizapretPreparationRequired');
  });
});

function siteState(overrides = {}) {

  return Object.assign({
    schemaVersion: 1,
    revision: 0,
    target: {
      controllable: true,
      host: 'sub.example.com',
      reasonCode: null,
    },
    route: {mode: 'AUTO', scope: 'DOMAIN', pattern: '*.example.com'},
    patterns: {
      exact: 'sub.example.com',
      wildcard: '*.example.com',
      wildcardAvailable: true,
    },
    proxyCandidateAvailable: true,
  }, overrides);

}

function operationalResult(overrides = {}) {

  return Object.assign({
    schemaVersion: 1,
    health: {
      status: 'UNKNOWN', code: null, checkedAt: null, candidateType: null,
    },
    diagnostics: {
      schemaVersion: 1,
      generatedAt: 1000,
      extensionVersion: '0.0.4.0',
      browserName: 'Firefox',
      browserVersion: '154.0.1',
      runtimeState: 'OFF',
      durableIntent: 'OFF',
      recoveryStatus: 'OFF',
      recoveryFailureCode: null,
      controlLevel: 'controllable_by_this_extension',
      datasetAvailable: true,
      datasetVersion: 'public-v1',
      configuredProxyCount: 4,
      enabledProxyCount: 0,
      proxyTypes: ['HTTPS', 'SOCKS5'],
      privateWindowAccess: 'GRANTED',
      notificationsAvailable: true,
    },
  }, overrides);

}

function providerUpdateResult(overrides = {}) {

  return Object.assign({
    schemaVersion: 1,
    trustConfigured: false,
    updateConfigured: overrides.trustConfigured === true,
    updateChannel: overrides.trustConfigured === true ? 'SIGNED' : 'NONE',
    providerKey: 'anticensority',
    sourceUpdatedAt: null,
    automaticChecksEnabled: false,
    status: 'NOT_CONFIGURED',
    currentDatasetVersion: 'public-v1',
    stagedDatasetVersion: null,
    updateAvailable: false,
    lastCheckStatus: 'NEVER',
    lastCheckAt: null,
    lastSuccessfulCheckAt: null,
    errorCategory: null,
  }, overrides);

}

function configurationRpc(rpc) {

  let revision = 0;
  let active = false;
  const adapter = {async call(message) {

    if (message.type === 'firefox.popup.get') {
      const [capabilities, site, operational] = await Promise.all([
        adapter.call({type: 'firefox.capabilities.get'}),
        adapter.call({type: 'firefox.site.get', tabUrl: message.tabUrl}),
        adapter.call({type: 'firefox.operational.get'}),
      ]);
      return {capabilities, site, operational, routingData: routingData(),
        configuration: await adapter.call({type: 'firefox.configuration.get'})};
    }

    if (message.type === 'firefox.options.get') {
      const [capabilities, settings, operational, providerUpdate] = await Promise.all([
        adapter.call({type: 'firefox.capabilities.get'}),
        adapter.call({type: 'firefox.settings.get'}),
        adapter.call({type: 'firefox.operational.get'}),
        adapter.call({type: 'firefox.provider.update.get'}),
      ]);
      return {capabilities, settings, operational, providerUpdate,
        activeSource: active ? settings.settings.source : null,
        configuration: await adapter.call({type: 'firefox.configuration.get'})};
    }

    if (message.type === 'firefox.configuration.get') {
      return {
        savedRevision: revision, effectiveId: active ? 'generation-a' : null,
        active, pending: false, applying: false, blocked: false,
        reason: null, pendingCategories: [],
      };
    }
    const result = await rpc.call(message);
    if (message.type === 'firefox.settings.get' || message.type === 'firefox.settings.replace') revision = result.revision;
    if (message.type === 'firefox.capabilities.get') active = result.runtimeState === 'READY';
    return result;

  }};
  return adapter;

}

function optionsController(options) {

  return Options.createController(Object.assign({}, options, {rpc: configurationRpc(options.rpc)}));

}

function popupController(options) {

  options = Object.assign({}, options, {rpc: configurationRpc(options.rpc)});

  return Popup.createController(Object.assign({
    getActiveTabUrl: async () => 'https://sub.example.com/private',
  }, options));

}

function failure(code) {

  const error = new Error('synthetic secret-bearing detail');
  error.code = code;
  return error;

}

function deferred() {

  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return {promise, resolve};

}

describe('Firefox Options external status synchronization', function() {
  function fixture() {
    let revision = 0;
    let status = {savedRevision: 0, effectiveId: null, active: false,
      pending: false, applying: false, blocked: false, reason: null, pendingCategories: []};
    let gate = null;
    const rendered = [];
    const controller = Options.createController({changed: (state) => rendered.push(state), rpc: {
      async call(message) {
        Assert.strictEqual(message.type, 'firefox.options.get');
        const value = {configuration: Object.assign({}, status), activeSource: status.active ? 'anticensority' : null,
          capabilities: capabilities({
            runtimeState: status.active ? 'READY' : status.blocked ? 'FAILED' : 'OFF',
            privateWindowAccess: status.reason === 'PRIVATE_ACCESS_REQUIRED' ? 'DENIED' : 'GRANTED',
          }), settings: settingsResult(revision), operational: operationalResult(),
          providerUpdate: providerUpdateResult()};
        if (gate) {
          const waiting = gate;
          gate = null;
          await waiting.promise;
        }
        return value;
      },
    }});
    return {controller, rendered,
      status(patch) {
        status = Object.assign({}, status, patch);
      },
      revision(value) {
        revision = value; status.savedRevision = value;
      },
      hold() {
        gate = deferred(); return gate;
      },
    };
  }

  it('observes external Apply start, success and OFF without a reload', async function() {
    const f = fixture();
    await f.controller.load();
    f.status({applying: true});
    await f.controller.refresh();
    Assert.strictEqual(f.controller.snapshot().configuration.applying, true);
    f.status({applying: false, active: true, effectiveId: 'active-a'});
    await f.controller.refresh();
    Assert.strictEqual(f.controller.snapshot().configuration.applying, false);
    Assert.strictEqual(f.controller.snapshot().capabilities.runtimeState, 'READY');
    Assert.strictEqual(f.controller.snapshot().pending, false);
    f.status({active: false, effectiveId: null});
    await f.controller.refresh();
    Assert.strictEqual(f.controller.snapshot().capabilities.runtimeState, 'OFF');
  });

  for (const initial of [true, false]) {
    for (const when of ['during', 'before-resolution', 'after-resolution']) {
      it(`coalesces ${when} invalidation of ${initial ? 'initial' : 'status'} load without rendering an old response`, async function() {
        const f = fixture();
        if (!initial) await f.controller.load();
        const gate = f.hold();
        const loading = f.controller.load();
        f.status({active: true, effectiveId: 'newest', applying: false});
        if (when === 'before-resolution') {
          gate.resolve();
          void f.controller.refresh();
        } else if (when === 'after-resolution') {
          gate.resolve();
          await loading;
          await f.controller.refresh();
        } else {
          void f.controller.refresh();
          void f.controller.refresh();
          gate.resolve();
        }
        await loading;
        const final = f.controller.snapshot();
        Assert.strictEqual(final.configuration.effectiveId, 'newest');
        Assert.strictEqual(final.configuration.active, true);
        Assert.strictEqual(final.pending, false);
        if (when !== 'after-resolution') {
          const completed = f.rendered.filter((s) => !s.pending && s.configuration);
          Assert.strictEqual(completed.at(-1).configuration.effectiveId, 'newest');
          Assert.strictEqual(
              completed.slice(initial ? 0 : 1).every((s) => s.configuration.active), true,
          );
        }
      });
    }
  }

  it('preserves the draft base and dirty state through Apply and a newer Saved revision', async function() {
    const f = fixture();
    await f.controller.load();
    const base = f.controller.snapshot().settings;
    f.controller.edit();
    f.status({applying: true});
    await f.controller.refresh();
    f.revision(1);
    f.status({active: true, applying: false, effectiveId: 'newest'});
    await f.controller.refresh();
    const state = f.controller.snapshot();
    Assert.strictEqual(state.settings, base);
    Assert.strictEqual(state.revision, 0);
    Assert.strictEqual(state.dirty, true);
    Assert.strictEqual(state.stale, true);
    Assert.strictEqual(state.configuration.active, true);
    Assert.strictEqual(state.configuration.applying, false);
    Assert.strictEqual(await f.controller.save(base), false);
  });

  for (const reason of [null, 'CONTROL_LOSS', 'PRIVATE_ACCESS_REQUIRED']) {
    it(`converges after external failure (${reason || 'safe old active'}) without losing edits`, async function() {
      const f = fixture();
      f.status({active: true, effectiveId: 'old'});
      await f.controller.load();
      f.controller.edit();
      const base = f.controller.snapshot().settings;
      f.status({applying: true});
      await f.controller.refresh();
      f.status({applying: false, active: !reason, blocked: Boolean(reason), reason});
      await f.controller.refresh();
      const state = f.controller.snapshot();
      Assert.strictEqual(state.configuration.applying, false);
      Assert.strictEqual(state.configuration.active, !reason);
      Assert.strictEqual(state.configuration.reason, reason);
      Assert.strictEqual(state.settings, base);
      Assert.strictEqual(state.dirty, true);
      Assert.strictEqual(state.pending, false);
    });
  }
});

function fakeParent() {

  const document = {
    createElement(tagName) {

      return {
        setAttribute(name, value) {

          this[name] = value;

        },
        addEventListener(type, listener) {

          this.listeners[type] = listener;

        },
        appendChild(child) {

          this.children.push(child);

        },
        children: [],
        className: '',
        classList: {add() {}},
        focus() {},
        dataset: {},
        listeners: {},
        ownerDocument: document,
        tagName,
        textContent: '',
      };

    },
  };
  return document.createElement('div');

}

describe('Firefox production UI controllers', function() {
  it('distinguishes rule limits and storage failures from invalid proxy settings', function() {
    for (const [code, key] of [
      ['RULE_COUNT_LIMIT', 'ruleCountLimit'], ['RULE_BYTES_LIMIT', 'ruleBytesLimit'],
      ['RULE_STORAGE_FAILED', 'ruleStorageFailed'],
    ]) {
      Assert.equal(Ui.safeErrorCode({code}), code);
      Assert.equal(Options.userErrorKey(code), key);
      Assert.equal(Popup.userErrorKey(code), key);
    }
    Assert.equal(Ui.safeErrorCode({code: 'RULE_RAW_UNKNOWN'}), 'UI_RPC_FAILED');
  });

  it('groups every Options metadata label with its value for wide and narrow grids', function() {

    const pairs = [
      ['providerUpdateCurrentVersion', '2025.11.11-0448d748'],
      ['providerUpdateAvailableVersion', null],
      ['providerUpdateLastCheck', 'Очень длинное значение для проверки переноса текста'],
    ];
    for (const language of ['en', 'ru']) {
      const catalog = JSON.parse(Fs.readFileSync(
          Path.join(sourceRoot, '_locales', language, 'messages.json'), 'utf8',
      ));
      const parent = fakeParent();
      for (const [key, value] of pairs) {
        Options.appendDefinition(parent, key, value, (message) => catalog[message].message);
      }
      Assert.strictEqual(parent.children.length, pairs.length);
      for (const [index, [key, value]] of pairs.entries()) {
        const fact = parent.children[index];
        Assert.strictEqual(fact.tagName, 'div');
        Assert.match(fact.className, /overview-fact/);
        Assert.deepStrictEqual(fact.children.map((node) => node.tagName), ['dt', 'dd']);
        Assert.strictEqual(fact.children[0].textContent, catalog[key].message);
        Assert.strictEqual(
            fact.children[1].textContent,
            value || catalog.optionsNone.message,
        );
      }
    }
    const css = Fs.readFileSync(
        Path.join(sourceRoot, 'pages', 'options', 'options.css'), 'utf8',
    );
    Assert.match(css, /\.overview-facts\s*\{[^}]*grid-template-columns:\s*repeat\(3,/);
    Assert.match(css, /@media\s*\(max-width:\s*760px\)[\s\S]*?\.overview-facts\s*\{[^}]*grid-template-columns:\s*1fr/);

  });

  it('accepts only built-in maintenance source identities', function() {
    for (const providerKey of ['antifilter', 'anticensority']) {
      const input = providerUpdateResult({providerKey});
      Assert.equal(Options.validateProviderUpdateStatus(input).providerKey, providerKey);
    }
    Assert.throws(() => Options.validateProviderUpdateStatus(
        providerUpdateResult({providerKey: 'custom:private'})));
  });

  it('accepts verified Antifilter versions and explains reserve errors without accepting arbitrary text', function() {
    const currentDatasetVersion = 'source-20261215010000000-' + 'a'.repeat(64);
    const update = providerUpdateResult({providerKey: 'antifilter', currentDatasetVersion,
      stagedDatasetVersion: 'rulist-' + 'b'.repeat(40), updateConfigured: true, updateChannel: 'HTTPS'});
    Assert.equal(Options.validateProviderUpdateStatus(update).currentDatasetVersion,
        currentDatasetVersion);
    Assert.throws(() => Options.validateProviderUpdateStatus(
        Object.assign({}, update, {currentDatasetVersion: 'a'.repeat(88)})));
    for (const [code, category] of [['BACKUP_OLDER', 'OLDER'], ['STALE', 'STALE'],
      ['BACKUP_DISABLED', 'BACKUP_DISABLED'], ['BACKUP_FAILED', 'BACKUP_FAILED']]) {
      const providerUpdate = Options.validateProviderUpdateStatus(Object.assign({}, update,
          {status: 'CHECK_FAILED', errorCategory: category}));
      const key = 'routingDataResult_' + category;
      Assert.equal(Options.providerUpdateView({providerUpdate}).help, key);
      Assert.equal(Options.providerUpdateView({providerOperationFailed: true,
        errorCode: 'ANTIFILTER_' + code}).help, key);
    }
  });

  it('renders confirmed provider phases in RU/EN without internal data or connectivity claims', function() {

    const cases = [
      [{status: 'CHECKING'}, {}, 'providerLifecycleChecking'],
      [{status: 'UP_TO_DATE'}, {}, 'providerLifecycleVerified'],
      [{status: 'UPDATE_AVAILABLE', updateAvailable: true}, {}, 'providerLifecyclePrepared'],
      [{status: 'UPDATED'}, {configuration: {active: true}}, 'providerLifecycleApplied'],
      [{status: 'UPDATED'}, {configuration: {active: false}}, 'providerLifecycleAppliedOff'],
      [{status: 'UPDATED'}, {configuration: {active: false, blocked: true}}, 'unifiedBlocked'],
      [{status: 'CHECK_FAILED', errorCategory: 'AUTHENTICATION_FAILED'}, {}, 'providerLifecycleFailed'],
      [{status: 'IDLE'}, {providerOperation: 'APPLYING'}, 'providerLifecycleApplying'],
      [{status: 'NOT_CONFIGURED', trustConfigured: false}, {}, 'providerUpdateStatusUnavailable'],
    ];
    for (const language of ['en', 'ru']) {
      const catalog = JSON.parse(Fs.readFileSync(
          Path.join(sourceRoot, '_locales', language, 'messages.json'), 'utf8',
      ));
      for (const [update, local, label] of cases) {
        const parent = fakeParent();
        const providerUpdate = Options.validateProviderUpdateStatus(providerUpdateResult(
            Object.assign({trustConfigured: true}, update),
        ));
        const state = Object.assign({providerUpdate}, local,
            {internalHash: 'secret-hash', generation: 'private-generation'});
        const status = Options.renderProviderUpdateStatus(parent, state, (key) => {
          Assert.ok(catalog[key], key);
          return catalog[key].message;
        });
        Assert.strictEqual(status.textContent, catalog[label].message);
        Assert.strictEqual(status['aria-live'], 'polite');
        const text = parent.children.map((node) => node.textContent).join(' ');
        Assert.doesNotMatch(text, /secret-hash|private-generation|journal|cooking|promotion/i);
        Assert.doesNotMatch(status.textContent, /healthy|connected|anonymous/i);
        if (label === 'providerLifecycleAppliedOff') {
          Assert.match(text, language === 'en' ? /Routing stays off/ : /Маршрутизация остаётся выключенной/);
        }
        if (label === 'unifiedBlocked') {
          Assert.doesNotMatch(text, /Routing stays off|Маршрутизация остаётся выключенной/);
        }
      }
    }

  });

  it('shows provider progress for the duration of the real UI call and preserves Draft', async function() {

    const waiting = deferred();
    const calls = [];
    const controller = optionsController({rpc: {async call(message) {
      calls.push(message.type);
      if (message.type === 'firefox.capabilities.get') return capabilities();
      if (message.type === 'firefox.settings.get') return settingsResult();
      if (message.type === 'firefox.operational.get') return operationalResult();
      if (message.type === 'firefox.provider.update.install') return waiting.promise;
      return providerUpdateResult({trustConfigured: true, status: 'UPDATE_AVAILABLE', updateAvailable: true});
    }}});
    await controller.load();
    controller.edit();
    const installing = controller.installProviderUpdate();
    Assert.strictEqual(Options.providerUpdateView(controller.snapshot()).label, 'providerLifecycleApplying');
    waiting.resolve({status: 'INSTALLED'});
    await installing;
    Assert.strictEqual(controller.snapshot().providerOperation, null);
    Assert.strictEqual(controller.snapshot().dirty, true);
    Assert.ok(!calls.includes('firefox.activation.apply'));
    Assert.ok(!calls.includes('firefox.settings.replace'));

  });

  it('keeps provider verification and preparation failures distinct without displaying exceptions', function() {

    for (const category of ['AUTHENTICATION_FAILED', 'DATASET_REJECTED', 'TRUST_NOT_CONFIGURED']) {
      const state = {providerUpdate: providerUpdateResult({trustConfigured: true,
        status: 'CHECK_FAILED', errorCategory: category})};
      Assert.strictEqual(Options.providerUpdateView(state).help, `providerUpdateError_${category}`);
    }
    const previousError = providerUpdateResult({trustConfigured: true,
      status: 'CHECK_FAILED', errorCategory: 'DATASET_REJECTED'});
    const failed = {providerOperationFailed: true, errorCode: 'ANTIFILTER_NETWORK_FAILED',
      providerUpdate: previousError};
    Assert.equal(Options.providerUpdateView(failed).help, 'providerUpdateError_NETWORK_FAILED');
    const capacity = {providerOperationFailed: true, errorCode: 'ANTIFILTER_CAPACITY_EXCEEDED',
      providerUpdate: providerUpdateResult({trustConfigured: true, status: 'UP_TO_DATE'})};
    Assert.equal(Options.providerUpdateView(capacity).help, 'routingDataResult_CAPACITY');
    const state = {providerOperationFailed: true, errorCode: 'UI_RPC_FAILED',
      providerUpdate: providerUpdateResult({trustConfigured: true, status: 'UPDATE_AVAILABLE'})};
    Assert.strictEqual(Options.providerUpdateView(state).help, 'providerLifecyclePreparationFailed');

  });
  it('reveals bad or repeated rules from the complete paged model without changing older scopes', function() {
    const rows = Options.ruleRowsFromRules({direct: ['*.family.test', '*legacy.test'],
      proxy: Array.from({length: 120}, (_, i) => 's' + i + '.test'), whitelist: ['*']});
    const changed = new Set([87]);
    Assert.equal(Options.ruleIssue(rows, changed), null);
    rows[87].host = 'https://bad.example';
    Assert.deepEqual(Options.ruleIssue(rows, changed), {index: 87, message: 'rulesInvalidHost'});
    rows[87].host = 'S118.Test.';
    Assert.deepEqual(Options.ruleIssue(rows, changed), {index: 87, message: 'rulesDuplicate'});
    rows[87].route = 'DIRECT';
    Assert.equal(Options.ruleIssue(rows, changed), null);
    rows[87].host = 'family.test';
    Assert.equal(Options.ruleIssue(rows, changed), null);
    rows[87].scope = 'DOMAIN';
    Assert.deepEqual(Options.ruleIssue(rows, changed), {index: 87, message: 'rulesDuplicate'});
    rows[87].route = 'AUTO';
    Assert.equal(Options.ruleIssue(rows, changed), null);
  });

  it('normalizes only explicit edits and rejects equivalent saved names', function() {
    const unicode = 'пример.рф';
    const ascii = 'xn--e1afmkfd.xn--p1ai';
    const originals = Options.ruleRowsFromRules({
      direct: ['remove.test', 'bad..test'], proxy: [unicode, 'old.example'], whitelist: [],
    });
    const newRow = {host: unicode, scope: 'HOST', route: 'PROXY'};
    const next = originals.slice(1).concat(newRow);
    Assert.deepEqual(Options.editedRuleRows(next, originals).issue, {index: 3, message: 'rulesDuplicate'});
    next[3] = Object.assign({}, newRow, {scope: 'DOMAIN'});
    Assert.deepEqual(Options.rulesFromRuleRows(Options.editedRuleRows(next, originals).rows),
        {direct: ['bad..test'], proxy: [unicode, 'old.example', '*.' + ascii], whitelist: []});
    next[3] = Object.assign({}, newRow, {host: 'new.example:443'});
    Assert.deepEqual(Options.editedRuleRows(next, originals).issue, {index: 3, message: 'rulesInvalidHost'});
    const edited = originals.slice();
    edited[2] = Object.assign({}, originals[2], {host: ascii, original: originals[2]});
    Assert.equal(Options.editedRuleRows(edited, originals).rows[2].host, ascii);
  });

  it('moves an existing profile assignment to the normalized name after an explicit edit', function() {
    const saved = {rules: {direct: [], proxy: ['old.example'], whitelist: []},
      rulePolicy: {assignments: [{pattern: 'old.example', profileId: 'test-profile'}]}};
    const original = Options.ruleRowsFromRules(saved.rules, saved.rulePolicy);
    const rows = [Object.assign({}, original[0], {host: 'пример.рф', original: original[0]})];
    const prepared = Options.editedRuleRows(rows, original);
    const edited = Options.withRuleEdits(saved, prepared.rows);
    Assert.deepEqual(edited.rules.proxy, ['xn--e1afmkfd.xn--p1ai']);
    Assert.deepEqual(edited.rulePolicy.assignments,
        [{pattern: 'xn--e1afmkfd.xn--p1ai', profileId: 'test-profile'}]);
    Assert.equal(saved.rulePolicy.assignments[0].pattern, 'old.example');
    const replacement = [{route: 'PROXY', scope: 'HOST', host: 'old.example'}];
    const moved = Options.withRuleEdits(saved, replacement, original);
    Assert.deepEqual(moved.rulePolicy.assignments, []);
  });

  it('round-trips existing rule buckets, overlaps and legacy patterns without normalization', function() {

    const original = {direct: ['exact.example', '*.example.com', '*legacy.example'],
      proxy: ['*.example.com', 'proxy.example'], whitelist: ['*', '*.allowed.example']};
    const before = structuredClone(original);
    const rows = Options.ruleRowsFromRules(original);
    Assert.deepStrictEqual(rows[0], {host: 'exact.example', route: 'DIRECT', scope: 'HOST'});
    Assert.deepStrictEqual(rows[1], {host: 'example.com', route: 'DIRECT', scope: 'DOMAIN'});
    Assert.deepStrictEqual(rows[2], {host: '*legacy.example', route: 'DIRECT', scope: 'PATTERN'});
    Assert.strictEqual(rows[5].route, 'WHITELIST');
    Assert.deepStrictEqual(Options.rulesFromRuleRows(rows), original);
    Assert.deepStrictEqual(original, before);

  });

  it('adds, edits and deletes exact/domain rules; Auto removes only its selected entry', function() {

    const rows = Options.ruleRowsFromRules({direct: ['*.example.com'], proxy: ['exact.example'], whitelist: ['allowed.example']});
    rows.push({host: 'new.example', route: 'PROXY', scope: 'DOMAIN'});
    rows[1] = {host: 'edited.example', route: 'DIRECT', scope: 'HOST'};
    rows.splice(2, 1);
    Assert.deepStrictEqual(Options.rulesFromRuleRows(rows), {
      direct: ['*.example.com', 'edited.example'], proxy: ['*.new.example'], whitelist: [],
    });
    rows[1].route = 'AUTO';
    Assert.deepStrictEqual(Options.rulesFromRuleRows(rows), {
      direct: ['*.example.com'], proxy: ['*.new.example'], whitelist: [],
    });

  });

  function unifiedUi() {

    let saved = settingsResult(1);
    let effectiveRevision = 1;
    let blocked = false;
    let failApply = false;
    const calls = [];
    const configuration = () => ({savedRevision: saved.revision,
      effectiveId: effectiveRevision === null ? null : `generation-${effectiveRevision}`,
      active: !blocked && effectiveRevision !== null,
      pending: effectiveRevision !== null && effectiveRevision !== saved.revision,
      blocked, applying: false,
      reason: blocked ? 'CONTROL_LOSS' : null,
      pendingCategories: effectiveRevision !== null && effectiveRevision !== saved.revision ?
        ['routingSettings'] : []});
    const rpc = {async call(message) {

      calls.push(message);
      if (message.type === 'firefox.options.get') {
        return {configuration: configuration(), settings: structuredClone(saved),
          activeSource: configuration().active ? 'anticensority' : null,
          capabilities: await rpc.call({type: 'firefox.capabilities.get'}),
          operational: operationalResult(), providerUpdate: providerUpdateResult()};
      }
      if (message.type === 'firefox.configuration.get') return configuration();
      if (message.type === 'firefox.capabilities.get') {
        return capabilities({
          runtimeState: blocked ? 'FAILED' : effectiveRevision === null ? 'OFF' : 'READY',
          durableIntent: effectiveRevision === null ? 'OFF' : 'ON',
          recoveryStatus: blocked ? 'BLOCKED_CONTROL_LOSS' : effectiveRevision === null ? 'OFF' : 'ACTIVE',
        });
      }
      if (message.type === 'firefox.settings.get') return structuredClone(saved);
      if (message.type === 'firefox.operational.get') return operationalResult();
      if (message.type === 'firefox.provider.update.get') return providerUpdateResult();
      if (message.type === 'firefox.settings.replace') {
        if (message.expectedRevision !== saved.revision) throw failure('SETTINGS_REVISION_CONFLICT');
        saved = {revision: saved.revision + 1, settings: structuredClone(message.settings)};
        return structuredClone(saved);
      }
      if (message.type === 'firefox.activation.apply') {
        if (message.expectedRevision !== saved.revision ||
            message.expectedEffectiveId !== configuration().effectiveId) throw failure('SAVED_REVISION_CHANGED');
        if (failApply) throw failure('DATASET_NOT_READY');
        effectiveRevision = saved.revision;
        return {intent: 'ON', status: 'ACTIVE'};
      }
      throw failure('UNKNOWN_RPC');

    }};
    return {rpc, calls, configuration, controller: Options.createController({rpc}),
      externalSave() {
        saved.revision += 1; saved.settings.flags.noDirect = true;
      },
      clear() {
        effectiveRevision = null;
      },
      fail(controlLost = false) {
        failApply = true; blocked = controlLost;
      }};

  }

  it('rejects blocked activation even if the remaining capabilities look editable', async function() {
    const test = unifiedUi();
    const controller = Options.createController({rpc: {async call(message) {
      const result = await test.rpc.call(message);
      if (message.type === 'firefox.options.get') {
        result.configuration = Object.assign({}, result.configuration, {
          active: false, blocked: true, reason: 'CONTROL_LOSS',
        });
      }
      return result;
    }}});
    await controller.load();
    Assert.strictEqual(Options.canApplySaved(controller.snapshot()), false);
    Assert.strictEqual(await controller.applySaved(), false);
    Assert.ok(!test.calls.some((message) => message.type === 'firefox.activation.apply'));
  });

  it('waits for the final live settings read before announcing Apply', async function() {
    const test = unifiedUi();
    const snapshots = [];
    let interrupt = false;
    const remember = (state) => snapshots.push(state.notice);
    const controller = Options.createController({changed: remember, rpc: {
      async call(message) {
        const result = await test.rpc.call(message);
        if (message.type === 'firefox.options.get' && interrupt) {
          interrupt = false;
          test.externalSave();
          controller.refresh();
        }
        return result;
      },
    }});
    await controller.load();
    interrupt = true;
    Assert.strictEqual(await controller.applySaved(), false);
    Assert.strictEqual(controller.snapshot().revision, 2);
    Assert.strictEqual(controller.snapshot().configuration.pending, true);
    Assert.ok(!snapshots.includes('APPLIED'));
    Assert.strictEqual(controller.snapshot().errorCode, 'SAVED_REVISION_CHANGED');
    Assert.strictEqual(Options.userErrorKey('SAVED_REVISION_CHANGED'), 'optionsApplyConflict');
  });

  for (const replace of [false, true]) {
    it(`rejects Apply from an unchanged Saved revision after another window ${replace ? 'applies' : 'turns off'}`,
        async function() {
          const test = unifiedUi();
          test.externalSave();
          const other = Options.createController({rpc: test.rpc});
          await test.controller.load();
          await other.load();
          if (replace) Assert.equal(await other.applySaved(), true);
          else test.clear();
          const expected = replace ? 'generation-2' : null;
          Assert.equal(await test.controller.applySaved(), false);
          Assert.equal(test.controller.snapshot().errorCode, 'SAVED_REVISION_CHANGED');
          Assert.equal(test.controller.snapshot().configuration.effectiveId, expected);
          Assert.equal(test.configuration().effectiveId, expected);
          const attempts = test.calls.filter(({type}) => type === 'firefox.activation.apply');
          Assert.equal(attempts.length, replace ? 2 : 1);
          Assert.equal(attempts.at(-1).expectedEffectiveId, 'generation-1');
          Assert.equal(await test.controller.applySaved(), true);
          const retry = test.calls.filter(({type}) => type === 'firefox.activation.apply').at(-1);
          Assert.equal(retry.expectedEffectiveId, expected);
          Assert.equal(test.configuration().effectiveId, 'generation-2');
        });
  }

  it('does not present a superseded Save as the current revision', async function() {
    const test = unifiedUi();
    const controller = Options.createController({rpc: {async call(message) {
      const result = await test.rpc.call(message);
      if (message.type === 'firefox.settings.replace') test.externalSave();
      return result;
    }}});
    await controller.load();
    Assert.strictEqual(await controller.save(Settings.createDefaultSettings()), false);
    Assert.strictEqual(controller.snapshot().revision, 3);
    Assert.strictEqual(controller.snapshot().notice, null);
    Assert.strictEqual(controller.snapshot().errorCode, 'SAVED_REVISION_CHANGED');
    Assert.ok(!test.calls.some((message) => message.type === 'firefox.activation.apply'));
  });

  it('withdraws a success notice when edits or external changes invalidate it', async function() {
    const test = unifiedUi();
    await test.controller.load();
    await test.controller.save(Settings.createDefaultSettings());
    Assert.strictEqual(test.controller.snapshot().notice, 'SAVED');
    test.controller.edit();
    Assert.strictEqual(test.controller.snapshot().notice, null);
    await test.controller.discard();
    Assert.strictEqual(await test.controller.applySaved(), true);
    test.externalSave();
    await test.controller.refresh();
    Assert.strictEqual(test.controller.snapshot().notice, null);
  });

  it('never infers an installation from the requested action alone', async function() {
    const test = unifiedUi();
    for (const [status, notice] of [['UNCHANGED', 'UPDATE_UNCHANGED'], ['DEFERRED', 'UPDATE_DEFERRED'],
      ['STAGED', 'UPDATE_CHECKED'], ['INSTALLED', 'UPDATE_INSTALLED']]) {
      const controller = Options.createController({rpc: {async call(message) {
        if (message.type === 'firefox.provider.update.install') return {status};
        const result = await test.rpc.call(message);
        if (message.type === 'firefox.options.get') {
          result.providerUpdate = providerUpdateResult({trustConfigured: true, status: 'UPDATE_AVAILABLE',
            updateAvailable: true, stagedDatasetVersion: 'staged-v2'});
        }
        return result;
      }}});
      await controller.load();
      Assert.strictEqual(await controller.installProviderUpdate(), true);
      Assert.strictEqual(controller.snapshot().notice, notice);
    }
  });

  it('discards late results after changing the source twice and rejects unsafe response labels', async function() {
    const data = require('../../shared/routing-data-status');
    const pending = deferred();
    const button = {
      disabled: false,
      setAttribute(name, value) {
        this[name] = value;
      },
      removeAttribute(name) {
        delete this[name];
      },
    };
    const status = {};
    let selected = 'anticensority';
    let reply = pending.promise;
    const invalidate = data.bindSourceCheck(button, status, {
      t: (key, values) => [key, ...(values || [])].join(' '),
      selected: () => selected,
      check: () => reply,
    });
    const check = button.onclick();
    Assert.equal(button.disabled, false);
    Assert.equal(button['aria-disabled'], 'true');
    await button.onclick();
    selected = 'manual';
    invalidate();
    selected = 'anticensority';
    invalidate();
    pending.resolve({code: 'ready'});
    await check;
    Assert.strictEqual(status.textContent, '');
    Assert.strictEqual(button.disabled, false);
    Assert.equal(button['aria-disabled'], undefined);
    for (const bad of [{code: 'http', httpStatus: 'bad'}, {code: 'http', httpStatus: 200},
      {code: 'private value'}, null]) {
      reply = bad;
      await button.onclick();
      Assert.strictEqual(status.textContent, 'sourceCheck_failed');
    }
    reply = {code: 'http', httpStatus: 403};
    await button.onclick();
    Assert.strictEqual(status.textContent, 'sourceCheck_http 403');
    selected = 'antifilter';
    reply = {code: 'capacity'};
    await button.onclick();
    Assert.equal(status.textContent, 'routingDataResult_CAPACITY');
    selected = 'antizapret-local';
    reply = {code: 'ready'};
    await button.onclick();
    Assert.strictEqual(status.textContent, 'sourceCheckLocal_ready');
  });

  it('keeps active Draft local, blocks Apply until Save, then promotes displayed Saved', async function() {

    const test = unifiedUi();
    await test.controller.load();
    Assert.strictEqual(test.controller.snapshot().configuration.pending, false);
    test.controller.edit();
    Assert.strictEqual(await test.controller.applySaved(), false);
    const next = structuredClone(test.controller.snapshot().settings);
    next.flags.noDirect = true;
    Assert.strictEqual(await test.controller.save(next), true);
    Assert.strictEqual(test.controller.snapshot().notice, 'SAVED');
    Assert.strictEqual(test.controller.snapshot().configuration.pending, true);
    Assert.strictEqual(test.configuration().effectiveId, 'generation-1');
    Assert.strictEqual(await test.controller.applySaved(), true);
    Assert.strictEqual(test.configuration().effectiveId, 'generation-2');
    Assert.strictEqual(test.calls.filter((value) => value.type === 'firefox.activation.clear').length, 0);

  });

  it('saves manual source as pending and applies only the displayed Saved revision', async function() {
    const test = unifiedUi();
    await test.controller.load();
    const draft = structuredClone(test.controller.snapshot().settings);
    draft.source = 'manual';
    test.controller.edit();
    Assert.strictEqual(await test.controller.save(draft), true);
    Assert.strictEqual(test.controller.snapshot().settings.source, 'manual');
    Assert.strictEqual(test.configuration().effectiveId, 'generation-1');
    Assert.strictEqual(test.calls.some((call) => call.type === 'firefox.activation.apply'), false);
    Assert.strictEqual(await test.controller.applySaved(), true);
    Assert.strictEqual(test.calls.find((call) => call.type === 'firefox.activation.apply').expectedRevision, 2);
  });

  it('keeps a deferred manual-source update prepared without an installed notice', async function() {
    const test = unifiedUi();
    const controller = Options.createController({rpc: {async call(message) {
      if (message.type === 'firefox.provider.update.install') return {status: 'DEFERRED'};
      const result = await test.rpc.call(message);
      if (message.type === 'firefox.options.get') {
        result.settings.settings.source = 'manual';
        result.providerUpdate = providerUpdateResult({updateConfigured: true,
          updateChannel: 'HTTPS', updateAvailable: true, status: 'UPDATE_AVAILABLE',
          stagedDatasetVersion: 'staged-v1', lastCheckStatus: 'STAGED'});
      }
      return result;
    }}});
    await controller.load();
    Assert.strictEqual(await controller.installProviderUpdate(), true);
    Assert.strictEqual(controller.snapshot().notice, 'UPDATE_DEFERRED');
    Assert.strictEqual(Options.providerUpdateView(controller.snapshot()).label, 'providerLifecyclePrepared');
  });

  it('preserves a stale Draft through an external Save and discards only local edits', async function() {

    const test = unifiedUi();
    await test.controller.load();
    test.controller.edit();
    test.externalSave();
    await test.controller.load();
    Assert.strictEqual(test.controller.snapshot().revision, 1);
    Assert.strictEqual(test.controller.snapshot().dirty, true);
    Assert.strictEqual(test.controller.snapshot().stale, true);
    Assert.strictEqual(await test.controller.save(Settings.createDefaultSettings()), false);
    Assert.strictEqual(test.calls.some((entry) => entry.type === 'firefox.settings.replace'), false);
    await test.controller.discard();
    Assert.strictEqual(test.controller.snapshot().revision, 2);
    Assert.strictEqual(test.controller.snapshot().settings.flags.noDirect, true);
    Assert.strictEqual(test.configuration().effectiveId, 'generation-1');

  });

  it('edits active site rules in Draft, saves only, and applies the exact resulting revision', async function() {

    const test = unifiedUi();
    await test.controller.load();
    Assert.strictEqual(test.controller.snapshot().editable, true);
    const draft = structuredClone(test.controller.snapshot().settings);
    draft.rules = Options.rulesFromRuleRows([
      {host: 'exact.example', route: 'DIRECT', scope: 'HOST'},
      {host: 'domain.example', route: 'PROXY', scope: 'DOMAIN'},
    ]);
    test.controller.edit();
    Assert.deepStrictEqual(test.controller.snapshot().settings.rules.proxy, []);
    Assert.strictEqual(test.configuration().effectiveId, 'generation-1');
    Assert.strictEqual(await test.controller.save(draft), true);
    Assert.deepStrictEqual(test.controller.snapshot().settings.rules, draft.rules);
    Assert.strictEqual(test.configuration().effectiveId, 'generation-1');
    Assert.strictEqual(await test.controller.applySaved(), true);
    Assert.strictEqual(test.calls.find((call) => call.type === 'firefox.activation.apply').expectedRevision, 2);
    Assert.strictEqual(test.configuration().effectiveId, 'generation-2');

  });

  it('protects a structured-rule Draft from an external revision instead of overwriting it', async function() {

    const test = unifiedUi();
    await test.controller.load();
    const draft = structuredClone(test.controller.snapshot().settings);
    draft.rules = Options.rulesFromRuleRows([{host: 'draft.example', scope: 'HOST', route: 'PROXY'}]);
    test.controller.edit();
    test.externalSave();
    await test.controller.load();
    Assert.strictEqual(test.controller.snapshot().stale, true);
    Assert.strictEqual(await test.controller.save(draft), false);
    Assert.deepStrictEqual(draft.rules.proxy, ['draft.example']);
    Assert.strictEqual(test.calls.some((call) => call.type === 'firefox.settings.replace'), false);
    Assert.strictEqual(test.configuration().effectiveId, 'generation-1');

  });

  it('rejects stale Apply and requires a renewed action on refreshed Saved', async function() {

    const test = unifiedUi();
    await test.controller.load();
    test.externalSave();
    Assert.strictEqual(await test.controller.applySaved(), false);
    Assert.strictEqual(test.controller.snapshot().errorCode, 'SAVED_REVISION_CHANGED');
    Assert.strictEqual(test.configuration().effectiveId, 'generation-1');
    Assert.strictEqual(await test.controller.applySaved(), true);

  });

  it('distinguishes manual routing from a list prepared in Maintenance', function() {
    const state = {providerUpdate: providerUpdateResult(), savedSource: 'manual',
      capabilities: {providerDatasetAvailable: true}};
    Assert.equal(Options.savedListKey(state), 'optionsManualNoList');
    Assert.ok(Options.separateList(state));
    state.savedSource = 'antizapret-local';
    Assert.equal(Options.savedListKey(state), 'optionsRoutingDataAvailable');
    Assert.ok(Options.separateList(state));
    state.savedSource = 'anticensority';
    Assert.ok(!Options.separateList(state));
    state.activeSource = 'manual';
    Assert.ok(Options.separateList(state));
    state.activeSource = state.providerUpdate.providerKey = 'antifilter';
    Assert.ok(!Options.separateList(state));
  });

  it('guards a list save without rebasing it or turning it into an unrelated form draft', async function() {
    const test = unifiedUi();
    const ui = test.controller;
    await ui.load();
    const next = Settings.createDefaultSettings();
    next.rules.proxy = ['site.example'];
    ui.edit();
    Assert.equal(await ui.save(next, 1), false);
    ui.edit(false);
    Assert.equal(await ui.save(next, 0), false);
    Assert.ok(!test.calls.some((message) => message.type === 'firefox.settings.replace'));
    test.externalSave();
    Assert.equal(await ui.save(next, 1), false);
    Assert.equal(ui.snapshot().dirty, false);
    Assert.equal(ui.snapshot().stale, false);
    Assert.equal(ui.snapshot().revision, 2);
    const reviewed = structuredClone(ui.snapshot().settings);
    reviewed.rules.proxy = ['site.example'];
    Assert.equal(await ui.save(reviewed, 2), true);
    Assert.equal(ui.snapshot().revision, 3);
    Assert.ok(ui.snapshot().settings.flags.noDirect);
    Assert.equal(ui.snapshot().configuration.effectiveId, 'generation-1');
    Assert.ok(!test.calls.some((message) => message.type === 'firefox.activation.apply'));
  });

  it('keeps the Draft and its unconfirmed Save warning until a read succeeds', async function() {
    const test = unifiedUi();
    let writes = 0;
    let readBlocked = false;
    const controller = Options.createController({rpc: {async call(message) {
      if (message.type === 'firefox.settings.replace') {
        writes++;
        readBlocked = true;
        throw failure('SETTINGS_TRANSACTION_INCOMPLETE');
      }
      if (readBlocked && message.type === 'firefox.options.get') throw failure('SETTINGS_STATE_UNAVAILABLE');
      return test.rpc.call(message);
    }}});
    await controller.load();
    controller.edit();
    Assert.equal(await controller.save(Settings.createDefaultSettings()), false);
    const interrupted = controller.snapshot();
    Assert.equal(interrupted.dirty, true);
    Assert.equal(interrupted.readFailed, true);
    Assert.equal(Options.operationErrorKey(interrupted), 'optionsSaveUnconfirmed');
    Assert.equal(await controller.refresh(), false);
    Assert.equal(Options.operationErrorKey(controller.snapshot()), 'optionsSaveUnconfirmed');
    Assert.equal(await controller.load(), false);
    Assert.equal(Options.operationErrorKey(controller.snapshot()), 'optionsSaveUnconfirmed');
    Assert.equal(await controller.save(Settings.createDefaultSettings()), false);
    test.externalSave();
    readBlocked = false;
    Assert.ok(await controller.load());
    const recovered = controller.snapshot();
    Assert.equal(recovered.readFailed, false);
    Assert.equal(recovered.errorCode, null);
    Assert.equal(recovered.notice, null);
    Assert.equal(recovered.dirty, true);
    Assert.equal(recovered.stale, true);
    Assert.equal(writes, 1);
    Assert.equal(test.configuration().effectiveId, 'generation-1');
  });

  it('can recover the confirmed Saved revision after a failed read without saving again', async function() {
    const test = unifiedUi();
    let fail = false;
    const controller = Options.createController({rpc: {async call(message) {
      if (message.type === 'firefox.settings.replace') fail = true;
      if (fail && message.type === 'firefox.options.get') throw failure('UI_RPC_FAILED');
      return test.rpc.call(message);
    }}});
    await controller.load();
    Assert.equal(await controller.save(Settings.createDefaultSettings()), false);
    const interrupted = controller.snapshot();
    Assert.equal(interrupted.notice, null);
    Assert.equal(interrupted.activeSource, null);
    Assert.equal(Options.operationErrorKey(interrupted), 'optionsSaveUnconfirmed');
    Assert.equal(Options.applyBlockReason(interrupted), 'optionsReadFailed');
    fail = false;
    Assert.ok(await controller.load());
    Assert.equal(controller.snapshot().revision, 2);
    Assert.equal(controller.snapshot().activeSource, 'anticensority');
    Assert.equal(controller.snapshot().readFailed, false);
    Assert.equal(test.calls.filter((call) => call.type === 'firefox.settings.replace').length, 1);
  });

  it('retries only the read when a successful Apply outlives its first readback', async function() {
    for (const recover of [false, true]) {
      const test = unifiedUi();
      let applied = 0;
      let reads = 0;
      const controller = Options.createController({rpc: {async call(message) {
        if (message.type === 'firefox.activation.apply') applied++;
        if (applied && message.type === 'firefox.options.get' && (++reads === 1 || !recover)) {
          throw failure('UI_RPC_FAILED');
        }
        return test.rpc.call(message);
      }}});
      await controller.load();
      await controller.save(Settings.createDefaultSettings());
      Assert.equal(await controller.applySaved(), recover);
      Assert.equal(applied, 1);
      Assert.equal(reads, 2);
      Assert.equal(controller.snapshot().notice, recover ? 'APPLIED' : null);
      Assert.equal(controller.snapshot().errorCode, recover ? null : 'APPLY_UNCONFIRMED');
      Assert.equal(controller.snapshot().activeSource, recover ? 'anticensority' : null);
    }
  });

  it('does not redirect a stale maintenance control to the current source', async function() {
    const test = unifiedUi();
    const requests = [];
    const controller = Options.createController({rpc: {async call(message) {
      if (message.type === 'firefox.provider.update.check') {
        requests.push(message);
        throw failure('PROVIDER_TARGET_CHANGED');
      }
      return test.rpc.call(message);
    }}});
    await controller.load();
    Assert.equal(await controller.checkProviderUpdate('antifilter'), false);
    Assert.deepEqual(requests, []);
    Assert.equal(Options.operationErrorKey(controller.snapshot()), 'providerTargetChanged');
    Assert.equal(await controller.checkProviderUpdate('anticensority'), false);
    Assert.equal(requests[0].expectedProviderKey, 'anticensority');
    Assert.equal(Options.operationErrorKey(controller.snapshot()), 'providerTargetChanged');
  });

  it('keeps an update failure separate from the replacement source or failed status read', async function() {
    for (const changed of [true, false]) {
      const test = unifiedUi();
      let requested = false;
      const controller = Options.createController({rpc: {async call(message) {
        if (message.type === 'firefox.provider.update.check') {
          requested = true;
          throw failure('NETWORK_FAILED');
        }
        if (requested && !changed) throw failure('UI_RPC_FAILED');
        const result = await test.rpc.call(message);
        if (message.type === 'firefox.options.get') {
          result.providerUpdate = providerUpdateResult({trustConfigured: true, status: 'UP_TO_DATE',
            providerKey: requested ? 'antifilter' : 'anticensority'});
          result.activeSource = result.providerUpdate.providerKey;
        }
        return result;
      }}});
      await controller.load();
      Assert.equal(await controller.checkProviderUpdate(), false);
      const state = controller.snapshot();
      Assert.equal(state.activeSource, changed ? 'antifilter' : null);
      Assert.equal(Options.operationErrorKey(state),
          changed ? 'providerTargetChanged' : 'providerUpdateUnconfirmed');
      Assert.equal(Options.providerUpdateView(state).label,
          changed ? 'providerLifecycleVerified' : 'providerLifecycleUnknown');
      Assert.equal(state.notice, null);
    }
  });

  it('distinguishes a confirmed safe preparation failure from control loss', async function() {

    for (const lost of [false, true]) {
      const test = unifiedUi();
      await test.controller.load();
      await test.controller.save(Settings.createDefaultSettings());
      test.fail(lost);
      Assert.strictEqual(await test.controller.applySaved(), false);
      Assert.strictEqual(test.controller.snapshot().notice === 'APPLY_FAILED_SAFE', !lost);
      const state = test.controller.snapshot();
      Assert.strictEqual(state.configuration.blocked, lost);
      if (lost) {
        Assert.strictEqual(Options.operationErrorKey(state), 'unifiedControlLost');
        Assert.strictEqual(Options.canApplySaved(state), false);
      }
    }

  });

  it('clears a rejected Save on correction without persisting or applying the draft', async function() {
    const test = unifiedUi();
    const controller = Options.createController({rpc: {async call(message) {
      if (message.type === 'firefox.settings.replace') throw failure('ANTIFILTER_PROXY_REQUIRED');
      return test.rpc.call(message);
    }}});
    await controller.load();
    controller.edit();
    Assert.equal(await controller.save(Settings.createDefaultSettings()), false);
    Assert.equal(controller.snapshot().notice, 'SAVE_FAILED');
    controller.edit();
    Assert.equal(controller.snapshot().errorCode, null);
    Assert.equal(controller.snapshot().notice, null);
    Assert.equal(controller.snapshot().dirty, true);
    Assert.equal(controller.snapshot().revision, 1);
    Assert.ok(!test.calls.some((message) => message.type === 'firefox.activation.apply'));
  });

  it('does not claim the old source is active when Apply and its readback both fail', async function() {
    const test = unifiedUi();
    let failed = false;
    const controller = Options.createController({rpc: {async call(message) {
      if (message.type === 'firefox.activation.apply') failed = true;
      if (failed) throw failure('PROXY_SET_FAILED');
      return test.rpc.call(message);
    }}});
    await controller.load();
    Assert.strictEqual(await controller.applySaved(), false);
    Assert.strictEqual(controller.snapshot().activeSource, null);
    Assert.strictEqual(Options.operationErrorKey(controller.snapshot()), 'unifiedUnproven');
    Assert.strictEqual(controller.snapshot().notice, null);
  });

  it('rejects secret-bearing status projections and unknown pending categories', function() {

    const test = unifiedUi();
    Assert.throws(() => Ui.validateConfiguration(Object.assign(test.configuration(), {password: 'secret'})));
    Assert.throws(() => Ui.validateConfiguration(Object.assign(test.configuration(), {pendingCategories: ['proxy.example']})));

  });

  it('popup sends explicit pending confirmation and retains saved-not-applied outcome', async function() {

    const test = unifiedUi();
    test.externalSave();
    const calls = [];
    const controller = Popup.createController({getActiveTabUrl: async () => 'https://example.com/', rpc: {
      async call(message) {

        calls.push(message);
        if (message.type === 'firefox.popup.get') {
          const result = await test.rpc.call({type: 'firefox.options.get'});
          return {capabilities: result.capabilities, site: siteState(),
            operational: result.operational, configuration: result.configuration,
            routingData: routingData()};
        }
        if (message.type === 'firefox.site.get') return siteState();
        if (message.type === 'firefox.site.apply') {
          return {applied: false, saved: true,
            previousActive: true, errorCode: 'DATASET_NOT_READY'};
        }
        return test.rpc.call(message);

      },
    }});
    await controller.refresh();
    Assert.strictEqual(await controller.apply({mode: 'DIRECT', scope: 'HOST'}, true), false);
    const sent = calls.find((entry) => entry.type === 'firefox.site.apply');
    Assert.strictEqual(sent.expectedRevision, 2);
    Assert.strictEqual(sent.expectedEffectiveId, 'generation-1');
    Assert.strictEqual(sent.applyAll, true);
    Assert.strictEqual(controller.snapshot().notice, 'SITE_SAVED_NOT_APPLIED');
    Assert.strictEqual(calls.some((entry) => entry.type === 'firefox.site.replace'), false);

  });

  it('reports whether the site rule was saved before the first apply failed', async function() {

    for (const outcome of [
      {applied: false, saved: false, previousActive: false, errorCode: 'PRIVATE_ACCESS_REQUIRED'},
      {applied: false, saved: true, previousActive: false, errorCode: 'PRIVATE_ACCESS_CHECK_FAILED'},
      {applied: true, saved: true, previousActive: false, errorCode: null},
    ]) {
      const controller = Popup.createController({getActiveTabUrl: async () => 'https://example.com/', rpc: {
        async call(message) {

          if (message.type === 'firefox.site.apply') return outcome;
          return {capabilities: capabilities(), site: siteState(), operational: operationalResult(),
            configuration: {savedRevision: 0, effectiveId: null, active: false, pending: false,
              applying: false, blocked: false, reason: null, pendingCategories: []},
            routingData: routingData()};

        },
      }});
      await controller.refresh();
      Assert.strictEqual(await controller.apply({mode: 'DIRECT', scope: 'HOST'}), outcome.applied);
      Assert.strictEqual(controller.snapshot().errorCode, outcome.errorCode);
      Assert.strictEqual(controller.snapshot().notice,
          outcome.applied ? 'APPLIED' : outcome.saved ? 'SITE_SAVED_APPLY_FAILED' : null);
    }

  });

  it('renders OFF as Enable without claiming active protection', function() {

    const view = Popup.presentation(capabilities());

    Assert.strictEqual(view.kind, 'OFF');
    Assert.strictEqual(view.action, 'ENABLE');
    Assert.notStrictEqual(view.titleKey, 'popupStateActive');

  });

  it('renders INITIALIZING without an unsafe action', function() {

    const view = Popup.presentation(capabilities({
      runtimeState: 'INITIALIZING',
      recoveryStatus: 'INITIALIZING',
    }));

    Assert.strictEqual(view.kind, 'INITIALIZING');
    Assert.strictEqual(view.action, 'NONE');

  });

  it('renders READY as ACTIVE only after runtime readiness', function() {

    const view = Popup.presentation(capabilities({
      runtimeState: 'READY', durableIntent: 'ON', recoveryStatus: 'ACTIVE',
    }));

    Assert.strictEqual(view.kind, 'ACTIVE');
    Assert.strictEqual(view.action, 'DISABLE');

  });

  it('distinguishes a recovered READY session', function() {

    const view = Popup.presentation(capabilities({
      runtimeState: 'READY', durableIntent: 'ON', recoveryStatus: 'RECOVERED',
    }));

    Assert.strictEqual(view.kind, 'RECOVERED');
    Assert.strictEqual(view.titleKey, 'popupStateRecovered');

  });

  it('renders control loss as external and permits safe Disable', function() {

    const view = Popup.presentation(capabilities({
      runtimeState: 'FAILED',
      durableIntent: 'ON',
      recoveryStatus: 'BLOCKED_CONTROL_LOSS',
    }));

    Assert.strictEqual(view.kind, 'EXTERNAL');
    Assert.strictEqual(view.action, 'DISABLE');

  });

  it('never shows ACTIVE when private access is denied', function() {

    const view = Popup.presentation(capabilities({
      runtimeState: 'READY',
      durableIntent: 'ON',
      recoveryStatus: 'ACTIVE',
      privateWindowAccess: 'DENIED',
    }));

    Assert.strictEqual(view.kind, 'BLOCKED');
    Assert.strictEqual(view.helpKey, 'popupHelpPrivateRequired');

  });

  it('does not claim that protection remains in place after an unconfirmed failure', function() {

    for (const durableIntent of ['OFF', 'ON']) {
      const view = Popup.presentation(capabilities({
        runtimeState: 'FAILED', durableIntent, recoveryStatus: 'FAILED',
        recoveryFailureCode: 'PROXY_READ_FAILED',
      }));
      Assert.strictEqual(view.titleKey, 'popupStateUnavailable');
      Assert.strictEqual(view.helpKey, 'popupHelpRecoveryFailed');
      Assert.strictEqual(view.action, durableIntent === 'ON' ? 'DISABLE' : 'NONE');
    }

  });

  it('uses the parameters of the request guard only when routing is held by the extension', function() {

    const snapshot = capabilities({
      runtimeState: 'FAILED', durableIntent: 'ON', recoveryStatus: 'FAILED',
      recoveryFailureCode: 'NO_USABLE_PROVIDER_DATASET',
    });
    const view = Popup.presentation(snapshot, 'controlled_by_this_extension');
    Assert.strictEqual(view.action, 'DISABLE');
    Assert.strictEqual(view.helpKey, 'popupHelpBlocked');
    const unconfirmed = Popup.presentation(snapshot, 'unknown');
    Assert.strictEqual(unconfirmed.helpKey, 'popupHelpRecoveryFailed');

  });

  it('distinguishes an offline choice from the active route and clears an undone draft', async function() {

    for (const active of [false, true]) {
      const root = fakeParent();
      const document = root.ownerDocument;
      const descendants = (node) => [node, ...node.children.flatMap(descendants)];
      document.getElementById = (id) => id === 'popup-root' ? root : null;
      root.querySelector = (selector) => {
        if (selector === 'details') return null;
        const [,, value] = selector.match(/input\[name="([^"]+)"\]\[value="([^"]+)"\]/);
        return descendants(root).find((node) => node.value === value);
      };
      Object.defineProperty(root, 'firstChild', {get: () => root.children[0]});
      root.removeChild = () => root.children.shift();
      const calls = [];
      let savedRoute;
      const controller = Popup.mount(document, {
        i18n: {getMessage: (key, values) => values ? [key, ...values].join(' ') : key},
        runtime: {async sendMessage(message) {

          calls.push(message.type);
          const cap = active ? capabilities({
            runtimeState: 'READY', durableIntent: 'ON', recoveryStatus: 'ACTIVE',
          }) : capabilities();
          const result = {site: siteState(), capabilities: cap,
            configuration: {savedRevision: 3, effectiveId: active ? 'generation-1' : null,
              active, pending: active, applying: false, blocked: false, reason: null,
              pendingCategories: active ? ['siteRules'] : []},
            routingData: routingData(), operational: operationalResult()};
          if (savedRoute) result.savedRoute = savedRoute;
          return {ok: true, result};

        }},
      });
      await new Promise((resolve) => setImmediate(resolve));
      const choose = (value) => {
        const radio = descendants(root).find((node) => node.name === 'site-mode' && node.value === value);
        radio.checked = true;
        radio.listeners.change();
      };
      const messages = () => descendants(root).map((node) => node.textContent);
      choose('DIRECT');
      const text = (active ? 'unifiedTransition' : 'unifiedOfflineTransition') + ' popupModeAUTO popupModeDIRECT';
      Assert.ok(messages().includes(text));
      const order = descendants(root);
      Assert.ok(messages().indexOf(text) > order.findIndex((n) => n.name === 'site-mode'));
      Assert.ok(messages().indexOf(text) < order.findIndex((n) => n.name === 'site-scope'));
      if (active) {
        Assert.ok(messages().includes('unifiedPopupPending'));
        Assert.ok(messages().includes('popupReviewSaved'));
        Assert.ok(messages().includes('popupApplyTogether'));
        Assert.ok(!messages().includes('unifiedApplyAll'));
      }
      choose('AUTO');
      Assert.ok(!messages().includes(text));
      Assert.deepStrictEqual(calls, ['firefox.popup.get']);
      if (active) {
        savedRoute = {mode: 'DIRECT', scope: 'HOST', pattern: 'sub.example.com'};
        await controller.refresh();
        Assert.ok(messages().includes('popupAppliedMode popupModeAUTO'));
        Assert.ok(messages().includes('popupSavedMatch popupModeDIRECT · sub.example.com'));
        Assert.ok(!messages().includes('unifiedPopupPending'));
        Assert.ok(!messages().includes('popupReviewSaved'));
        Assert.ok(messages().includes('unifiedReview'));
        Assert.ok(messages().includes('unifiedApplyAll'));
        Assert.ok(descendants(root).filter((node) => node.name === 'site-mode').every((radio) => radio.disabled));
      }
    }

  });

  it('differentiates denied and unknown private access and leaves turn off available only when allowed', function() {

    for (const durableIntent of ['OFF', 'ON']) {
      for (const privateWindowAccess of ['DENIED', 'UNKNOWN']) {
        const view = Popup.presentation(capabilities({
          runtimeState: durableIntent === 'ON' ? 'FAILED' : 'OFF',
          durableIntent, recoveryStatus: durableIntent === 'ON' ? 'FAILED' : 'OFF',
          privateWindowAccess,
        }));
        Assert.strictEqual(view.helpKey, privateWindowAccess === 'DENIED' ?
          'popupHelpPrivateRequired' : 'permissionPrivateAccessUnknown');
        Assert.strictEqual(view.action, durableIntent === 'ON' ? 'DISABLE' : 'NONE');
      }
    }

  });

  it('allows activation only after private access is granted', function() {

    Assert.strictEqual(Popup.activationAllowed(capabilities({
      privateWindowAccess: 'DENIED',
    })), false);
    Assert.strictEqual(Popup.activationAllowed(capabilities({
      privateWindowAccess: 'UNKNOWN',
    })), false);
    const granted = capabilities({privateWindowAccess: 'GRANTED'});
    Assert.strictEqual(Popup.activationAllowed(granted), true);
    Assert.strictEqual(
        Object.hasOwn(granted, 'restrictedSiteAccess'),
        false,
    );

  });

  it('renders permission instructions and a working Check again action',
      function() {

        const parent = fakeParent();
        let checks = 0;
        const rendered = Ui.renderPrivateAccessOnboarding(
            parent,
            capabilities({privateWindowAccess: 'DENIED'}),
            {
              checkAgain: () => {
                checks += 1;
              },
              translate: (key) => key,
            },
        );
        Assert.match(rendered.notice.className, /warning/);
        Assert.deepStrictEqual(
            rendered.notice.children.flatMap((child) => child.tagName === 'ol' ?
              child.children.map((item) => item.textContent) : [child.textContent]),
            [
              'permissionPrivateAccessTitle',
              'permissionPrivateAccessExplanation',
              'permissionPrivateAccessSteps',
              'permissionPrivateAccessAllow',
              'permissionPrivateAccessReturn',
              'permissionCheckAgain',
            ],
        );
        rendered.check.listeners.click();
        Assert.strictEqual(checks, 1);
        Assert.strictEqual(
            Ui.renderPrivateAccessOnboarding(
                fakeParent(), capabilities(), {
                  checkAgain: () => {}, translate: (key) => key,
                },
            ),
            null,
        );

      });

  it('shows an explicit unknown-permission explanation', function() {

    const rendered = Ui.renderPrivateAccessOnboarding(
        fakeParent(),
        capabilities({privateWindowAccess: 'UNKNOWN'}),
        {checkAgain: () => {}, translate: (key) => key},
    );
    Assert.deepStrictEqual(
        rendered.notice.children.flatMap((child) => child.tagName === 'ol' ?
          child.children.map((item) => item.textContent) : [child.textContent]),
        [
          'permissionPrivateAccessTitle',
          'permissionPrivateAccessExplanation',
          'permissionPrivateAccessUnknown',
          'permissionPrivateAccessSteps',
          'permissionPrivateAccessAllow',
          'permissionPrivateAccessReturn',
          'permissionCheckAgain',
        ],
    );
    Assert.strictEqual(
        Popup.userErrorKey('PRIVATE_ACCESS_CHECK_FAILED'),
        'popupErrorPrivateAccessCheck',
    );

  });

  it('rechecks popup private access without reloading unrelated state',
      async function() {

        let privateAccess = 'DENIED';
        const calls = [];
        const controller = popupController({rpc: {async call(message) {

          calls.push(message.type);
          if (message.type === 'firefox.capabilities.get') {
            return capabilities({privateWindowAccess: privateAccess});
          }
          if (message.type === 'firefox.site.get') return siteState();
          return operationalResult();

        }}});
        await controller.refresh();
        Assert.strictEqual(
            controller.snapshot().capabilities.privateWindowAccess,
            'DENIED',
        );
        privateAccess = 'GRANTED';
        Assert.strictEqual(await controller.checkPrivateAccess(), true);
        Assert.strictEqual(
            controller.snapshot().capabilities.privateWindowAccess,
            'GRANTED',
        );
        Assert.deepStrictEqual(calls, [
          'firefox.capabilities.get',
          'firefox.site.get',
          'firefox.operational.get',
          'firefox.capabilities.get',
        ]);

      });

  it('loads a complete popup snapshot with one tab lookup and one RPC', async function() {
    const calls = [];
    let lookups = 0;
    const result = {capabilities: capabilities(), site: siteState(),
      operational: operationalResult(), configuration: unifiedUi().configuration(),
      routingData: routingData()};
    const controller = Popup.createController({
      getActiveTabUrl: async () => {
        lookups += 1; return 'https://sub.example.com/private?synthetic=1';
      },
      rpc: {async call(message) {
        calls.push(message); return result;
      }},
    });
    Assert.strictEqual(await controller.refresh(), true);
    Assert.strictEqual(lookups, 1);
    Assert.deepStrictEqual(calls, [{type: 'firefox.popup.get',
      tabUrl: 'https://sub.example.com/private?synthetic=1'}]);
    Assert.deepStrictEqual(controller.snapshot().site, result.site);
    Assert.deepStrictEqual(controller.snapshot().configuration, result.configuration);
  });

  it('keeps the active overlap distinct from a pending saved route', async function() {
    const route = {mode: 'DIRECT', scope: 'DOMAIN', pattern: '*.example.com', overlap: true};
    const savedRoute = {mode: 'PROXY', scope: 'HOST', pattern: 'sub.example.com'};
    const bundle = {capabilities: capabilities(), site: siteState({route}), savedRoute,
      operational: operationalResult(), configuration: unifiedUi().configuration(),
      routingData: routingData()};
    const controller = Popup.createController({getActiveTabUrl: async () => 'https://sub.example.com/',
      rpc: {call: async () => bundle}});
    Assert.strictEqual(await controller.refresh(), true);
    Assert.deepStrictEqual(controller.snapshot().site.route, route);
    Assert.deepStrictEqual(controller.snapshot().savedRoute, savedRoute);
    bundle.savedRoute = Object.assign({credentials: {}}, savedRoute);
    Assert.strictEqual(await controller.refresh(), false);
    Assert.deepStrictEqual(controller.snapshot().savedRoute, savedRoute);
  });

  it('rejects malformed popup bundles without partially replacing a previous snapshot', async function() {
    const complete = {capabilities: capabilities(), site: siteState(),
      operational: operationalResult(), configuration: unifiedUi().configuration(),
      routingData: routingData()};
    const missing = Object.assign({}, complete);
    delete missing.configuration;
    for (const invalid of [null, missing, Object.assign({settings: {}}, complete),
      Object.assign({}, complete, {configuration: {savedRevision: -1}})]) {
      let response = complete;
      const controller = Popup.createController({getActiveTabUrl: async () => '',
        rpc: {call: async () => response}});
      Assert.strictEqual(await controller.refresh(), true);
      const before = controller.snapshot();
      response = invalid;
      Assert.strictEqual(await controller.refresh(), false);
      const after = controller.snapshot();
      Assert.strictEqual(after.errorCode, 'UI_RPC_FAILED');
      for (const key of ['capabilities', 'site', 'operational', 'configuration']) {
        Assert.strictEqual(after[key], before[key]);
      }
    }
  });

  it('keeps focus and announces the result of permission and connection checks', async function() {
    for (const mode of ['denied', 'granted', 'health']) {
      const root = fakeParent();
      const doc = root.ownerDocument;
      const live = fakeParent();
      const nodes = (node) => [node, ...node.children.flatMap(nodes)];
      const find = (key) => nodes(root).find((el) => el.dataset.action === key);
      const create = doc.createElement;
      doc.createElement = (tag) => {
        const node = create(tag.toUpperCase());
        node.focus = () => {
          doc.activeElement = node;
        };
        return node;
      };
      doc.getElementById = (id) => id === 'popup-live' ? live : root;
      root.contains = (el) => nodes(root).includes(el);
      root.querySelector = (selector) => {
        const key = selector.match(/data-action="([^"]+)"/);
        return (key ? find(key[1]) : nodes(root).find((el) =>
          el.className.split(' ').includes(selector.slice(1)) || el.tagName === selector.toUpperCase())) || null;
      };
      Object.defineProperty(root, 'firstChild', {get: () => root.children[0]});
      root.removeChild = () => root.children.shift();
      const health = mode === 'health';
      let granted = health;
      const caps = () => capabilities(health ? {runtimeState: 'READY', durableIntent: 'ON',
        recoveryStatus: 'ACTIVE'} : {privateWindowAccess: granted ? 'GRANTED' : 'DENIED'});
      const config = () => ({savedRevision: 0, effectiveId: health ? 'verified' : null,
        active: health, pending: false, applying: false, blocked: !granted,
        reason: null, pendingCategories: []});
      const operational = operationalResult();
      Popup.mount(doc, {i18n: {getMessage: (key) => key}, runtime: {async sendMessage(message) {
        if (message.type === 'firefox.popup.get') {
          return {ok: true, result: {capabilities: caps(), configuration: config(), operational,
            routingData: routingData(), site: siteState(health ? {route: {
              mode: 'PROXY', scope: 'HOST', pattern: 'sub.example.com',
            }} : {})}};
        }
        if (message.type === 'firefox.health.check') {
          operational.health = {status: 'ERROR', checkedAt: 1234, candidateType: null, code: null};
          return {ok: true, result: operational.health};
        }
        if (message.type === 'firefox.capabilities.get') return {ok: true, result: caps()};
        if (message.type === 'firefox.configuration.get') return {ok: true, result: config()};
        throw new Error('Unexpected request');
      }}});
      await new Promise((resolve) => setImmediate(resolve));
      const button = nodes(root).find((el) => el.textContent === (health ? 'healthCheckAction' : 'permissionCheckAgain'));
      button.focus();
      granted = mode !== 'denied';
      await button.listeners.click();
      const expected = health ? 'healthCheckAgain' : granted ? 'setupOpen' : 'permissionCheckAgain';
      Assert.strictEqual(doc.activeElement.textContent, expected, mode);
      Assert.ok(live.textContent.includes(health ? 'healthStatusError' : granted ?
        'setupOpen' : 'permissionPrivateAccessTitle'), mode);
    }
  });

  it('offers only Retry and Turn Off when the verified Firefox snapshot is unavailable', async function() {
    const root = fakeParent();
    const document = root.ownerDocument;
    document.getElementById = () => root;
    root.querySelector = () => null;
    Object.defineProperty(root, 'firstChild', {get: () => root.children[0]});
    root.removeChild = () => root.children.shift();

    const calls = [];
    let on = true;
    Popup.mount(document, {
      i18n: {getMessage: (name) => name},
      runtime: {async sendMessage(message) {
        calls.push(message);
        if (message.type === 'firefox.activation.clear') {
          on = false;
          return {ok: true, result: {intent: 'OFF'}};
        }
        if (message.type === 'firefox.capabilities.get') {
          const snapshot = on ? capabilities({runtimeState: 'FAILED', durableIntent: 'ON',
            recoveryStatus: 'FAILED', recoveryFailureCode: 'NO_USABLE_PROVIDER_DATASET',
            providerDatasetAvailable: false}) : capabilities();
          return {ok: true, result: snapshot};
        }
        return {ok: false, error: {code: 'SETTINGS_STATE_UNAVAILABLE'}};
      }},
    });
    await new Promise((resolve) => setImmediate(resolve));
    const descendants = (node) => [node, ...node.children.flatMap(descendants)];
    const actions = () => descendants(root.children[1]).filter((node) => node.tagName === 'button');
    Assert.deepStrictEqual(actions().map((node) => node.textContent), ['actionRetry', 'popupTurnOff']);
    Assert.ok(!descendants(root).some((node) => node.className.split(' ').includes('site-card')));

    await actions().find((node) => node.textContent === 'popupTurnOff').listeners.click();
    Assert.deepStrictEqual(calls, [
      {type: 'firefox.popup.get', tabUrl: ''},
      {type: 'firefox.capabilities.get'},
      {type: 'firefox.activation.clear'},
      {type: 'firefox.popup.get', tabUrl: ''},
      {type: 'firefox.capabilities.get'},
      {type: 'firefox.popup.get', tabUrl: ''},
      {type: 'firefox.capabilities.get'},
    ]);
    Assert.deepStrictEqual(actions().map((node) => node.textContent), ['actionRetry']);
  });

  it('disables Apply after a previously verified Firefox snapshot becomes unavailable', async function() {
    const calls = [];
    const complete = {capabilities: capabilities(), site: siteState(),
      operational: operationalResult(), configuration: unifiedUi().configuration(),
      routingData: routingData()};
    let unavailable = false;
    const controller = Popup.createController({getActiveTabUrl: async () => '',
      rpc: {async call(message) {
        calls.push(message.type);
        if (message.type === 'firefox.capabilities.get') throw failure('UI_RPC_FAILED');
        if (unavailable) throw failure('SETTINGS_STATE_UNAVAILABLE');
        return complete;
      }},
    });
    Assert.strictEqual(await controller.refresh(), true);
    unavailable = true;
    Assert.strictEqual(await controller.refresh(), false);
    Assert.strictEqual(controller.snapshot().errorCode, 'SETTINGS_STATE_UNAVAILABLE');
    const {apply} = controller;
    Assert.strictEqual(await apply(null, false), false);
    Assert.strictEqual(await controller.clear(), false);
    Assert.deepStrictEqual(calls, ['firefox.popup.get', 'firefox.popup.get', 'firefox.capabilities.get']);
    unavailable = false;
    Assert.strictEqual(await controller.refresh(), true);
    Assert.strictEqual(controller.snapshot().recoveryCanClear, null);
  });

  it('loads an uncontrollable popup target when the active tab cannot be read', async function() {
    const controller = Popup.createController({
      getActiveTabUrl: async () => {
        throw failure('PRIVATE_TAB');
      },
      rpc: {async call(message) {
        Assert.deepStrictEqual(message, {type: 'firefox.popup.get', tabUrl: ''});
        return {capabilities: capabilities(), operational: operationalResult(),
          routingData: routingData(),
          configuration: unifiedUi().configuration(),
          site: siteState({target: {controllable: false, host: '', reasonCode: 'UNSUPPORTED_PAGE'},
            route: null, patterns: null})};
      }},
    });
    Assert.strictEqual(await controller.refresh(), true);
    Assert.strictEqual(controller.snapshot().site.target.controllable, false);
  });

  it('runs Apply then refreshes capabilities', async function() {

    const calls = [];
    const controller = popupController({rpc: {async call(message) {

      calls.push(message);
      if (message.type === 'firefox.activation.apply') {
        return {intent: 'ON', status: 'ACTIVE'};
      }
      if (message.type === 'firefox.site.get') {
        return siteState();
      }
      if (message.type === 'firefox.operational.get') {
        return operationalResult();
      }
      return capabilities({
        runtimeState: calls.length > 1 ? 'READY' : 'OFF',
        durableIntent: calls.length > 1 ? 'ON' : 'OFF',
        recoveryStatus: calls.length > 1 ? 'ACTIVE' : 'OFF',
      });

    }}});
    await controller.refresh();
    calls.length = 0;
    Assert.strictEqual(await controller.apply(), true);

    Assert.deepStrictEqual(calls.map((item) => item.type), [
      'firefox.activation.apply',
      'firefox.capabilities.get',
      'firefox.site.get',
      'firefox.operational.get',
    ]);
    Assert.strictEqual(controller.snapshot().capabilities.runtimeState, 'READY');

  });

  it('runs Clear then refreshes to OFF', async function() {

    const calls = [];
    const controller = popupController({rpc: {async call(message) {

      calls.push(message.type);
      if (message.type === 'firefox.capabilities.get') return capabilities();
      if (message.type === 'firefox.site.get') return siteState();
      if (message.type === 'firefox.operational.get') {
        return operationalResult();
      }
      return {intent: 'OFF', status: 'OFF'};

    }}});

    Assert.strictEqual(await controller.clear(), true);
    Assert.deepStrictEqual(calls, [
      'firefox.activation.clear', 'firefox.capabilities.get',
      'firefox.site.get', 'firefox.operational.get',
    ]);
    Assert.strictEqual(controller.snapshot().capabilities.runtimeState, 'OFF');

  });

  it('locks duplicate popup operations while one is pending', async function() {

    const gate = deferred();
    let calls = 0;
    const controller = popupController({rpc: {async call(message) {

      calls += 1;
      if (message.type === 'firefox.activation.apply') {
        await gate.promise;
        return {intent: 'ON', status: 'ACTIVE'};
      }
      if (message.type === 'firefox.site.get') return siteState();
      if (message.type === 'firefox.operational.get') {
        return operationalResult();
      }
      return capabilities({
        runtimeState: 'READY', durableIntent: 'ON', recoveryStatus: 'ACTIVE',
      });

    }}});
    await controller.refresh();
    calls = 0;
    const first = controller.apply();
    Assert.strictEqual(await controller.apply(), false);
    gate.resolve();
    Assert.strictEqual(await first, true);
    Assert.strictEqual(calls, 4);

  });

  it('maps unknown popup failures to generic sanitized state', async function() {

    const controller = popupController({rpc: {async call() {

      throw new Error('private URL and raw browser detail');

    }}});

    Assert.strictEqual(await controller.refresh(), false);
    Assert.strictEqual(controller.snapshot().errorCode, 'UI_RPC_FAILED');
    Assert.strictEqual(Popup.userErrorKey('UNEXPECTED'), 'popupErrorGeneric');

  });

  it('rejects malformed capability responses', function() {

    Assert.throws(
        () => Ui.validateCapabilities({runtimeState: 'READY'}),
        (error) => error.code === 'UI_RPC_FAILED',
    );

  });

  it('validates a minimal secret-free current-site response', function() {

    const value = Popup.validateSiteState(siteState());
    Assert.strictEqual(value.target.host, 'sub.example.com');
    Assert.strictEqual(value.route.mode, 'AUTO');
    Assert.deepStrictEqual(Object.keys(value).sort(), [
      'patterns', 'proxyCandidateAvailable', 'revision', 'route',
      'schemaVersion', 'target',
    ]);
    Assert.deepStrictEqual(Object.keys(value.target).sort(), [
      'controllable', 'host', 'reasonCode',
    ]);
    Assert.strictEqual(Object.hasOwn(value, 'tabUrl'), false);
    Assert.throws(
        () => Popup.validateSiteState(Object.assign(siteState(), {
          unexpectedTabData: 'must-not-cross-the-response-boundary',
        })),
        (error) => error.code === 'UI_RPC_FAILED',
    );

  });

  it('distinguishes pending site changes from the applied route', function() {

    const site = siteState();
    Assert.strictEqual(Popup.isDraftDirty(site, {
      mode: 'AUTO', scope: 'DOMAIN',
    }), false);
    Assert.strictEqual(Popup.isDraftDirty(site, {
      mode: 'AUTO', scope: 'HOST',
    }), false);
    Assert.strictEqual(Popup.isDraftDirty(site, {
      mode: 'DIRECT', scope: 'HOST',
    }), true);
    const direct = Object.assign({}, site, {route: {mode: 'DIRECT', scope: 'HOST'}});
    Assert.strictEqual(Popup.isDraftDirty(direct, {
      mode: 'DIRECT', scope: 'DOMAIN',
    }), true);
    Assert.strictEqual(Popup.isDraftDirty(direct, {
      mode: 'AUTO', scope: 'HOST',
    }), true);

  });

  it('uses one revision-safe RPC for the current-site draft and Apply', async function() {

    const calls = [];
    const controller = popupController({rpc: {async call(message) {

      calls.push(message);
      if (message.type === 'firefox.site.apply') return {applied: true};
      if (message.type === 'firefox.site.get') {
        return siteState({
          revision: calls.some((item) =>
            item.type === 'firefox.site.apply') ? 1 : 0,
          route: calls.some((item) =>
            item.type === 'firefox.site.apply') ?
            {mode: 'DIRECT', scope: 'HOST', pattern: 'sub.example.com'} :
            {mode: 'AUTO', scope: 'DOMAIN', pattern: '*.example.com'},
        });
      }
      if (message.type === 'firefox.operational.get') {
        return operationalResult();
      }
      return capabilities({
        runtimeState: calls.some((item) =>
          item.type === 'firefox.activation.apply') ? 'READY' : 'OFF',
        durableIntent: calls.some((item) =>
          item.type === 'firefox.activation.apply') ? 'ON' : 'OFF',
        recoveryStatus: calls.some((item) =>
          item.type === 'firefox.activation.apply') ? 'ACTIVE' : 'OFF',
      });

    }}});
    await controller.refresh();
    Assert.strictEqual(await controller.apply({
      mode: 'DIRECT', scope: 'HOST',
    }), true);
    Assert.deepStrictEqual(calls.map((item) => item.type), [
      'firefox.capabilities.get',
      'firefox.site.get',
      'firefox.operational.get',
      'firefox.site.apply',
      'firefox.capabilities.get',
      'firefox.site.get',
      'firefox.operational.get',
    ]);
    Assert.deepStrictEqual(calls[3], {
      type: 'firefox.site.apply',
      tabUrl: 'https://sub.example.com/private',
      expectedRevision: 0,
      expectedEffectiveId: null,
      applyAll: false,
      mode: 'DIRECT',
      scope: 'HOST',
    });

  });

  it('shows external-control loss distinctly from generic blocked state',
      function() {

        const view = Popup.presentation(capabilities({
          runtimeState: 'FAILED',
          durableIntent: 'OFF',
          recoveryStatus: 'BLOCKED_CONTROL_LOSS',
          recoveryFailureCode: 'CONTROL_LOSS',
        }));
        Assert.strictEqual(view.kind, 'EXTERNAL');
        Assert.strictEqual(view.titleKey, 'popupStateExternal');

      });

  it('permits Options Saved editing while OFF or active, but not blocked', function() {

    Assert.strictEqual(Options.editableFromCapabilities(capabilities()), true);
    Assert.strictEqual(Options.editableFromCapabilities(capabilities({
      runtimeState: 'READY', durableIntent: 'ON', recoveryStatus: 'ACTIVE',
    })), true);
    for (const value of [
      capabilities({runtimeState: 'INITIALIZING',
        recoveryStatus: 'INITIALIZING'}),
      capabilities({runtimeState: 'FAILED', durableIntent: 'ON',
        recoveryStatus: 'BLOCKED_PRIVATE_ACCESS'}),
      capabilities({recoveryStatus: 'OFF_RECONCILIATION_FAILED'}),
    ]) {
      Assert.strictEqual(Options.editableFromCapabilities(value), false);
    }

  });

  it('keeps native popup sizing on body without viewport feedback', function() {

    const css = Fs.readFileSync(
        Path.join(sourceRoot, 'pages', 'popup', 'popup.css'), 'utf8',
    );
    Assert.match(css, /body\s*\{[^}]*width:\s*392px;/);
    Assert.doesNotMatch(css, /max-width:\s*100vw/);
    Assert.doesNotMatch(css, /@media\s*\(max-width:\s*300px\)/);

  });

  it('preserves rule text for background-authoritative normalization', function() {

    Assert.deepStrictEqual(
        Options.parseRuleLines(' Example.COM. \n\n*.Example.org '),
        ['Example.COM.', '*.Example.org'],
    );

  });

  it('keeps imported credentials missing until explicitly replaced or removed', function() {
    Assert.deepStrictEqual(Options.credentialPayload({mode: 'MISSING'}, 'MISSING', '', ''),
        {mode: 'MISSING'});
    Assert.strictEqual(Options.userErrorKey('REQUIRED_CREDENTIAL_MISSING'), 'transferCredentialsRequired');
  });

  it('encodes password KEEP without a password value', function() {

    Assert.deepStrictEqual(
        Options.credentialPayload(
            {mode: 'KEEP', username: 'user'}, 'KEEP', 'user', 'ignored',
        ),
        {mode: 'KEEP', username: 'user'},
    );

  });

  it('encodes explicit password replacement and clear', function() {

    Assert.deepStrictEqual(
        Options.credentialPayload(null, 'SET', 'user', 'new-value'),
        {mode: 'SET', username: 'user', password: 'new-value'},
    );
    Assert.deepStrictEqual(
        Options.credentialPayload(
            {mode: 'KEEP', username: 'user'}, 'NONE', '', '',
        ),
        {mode: 'NONE'},
    );

  });

  it('requires an explicit host and port for a new own proxy', function() {

    const draft = Options.newOwnProxy('own-3');
    Assert.strictEqual(draft.id, 'own-3');
    Assert.deepStrictEqual(draft.credentials, {mode: 'NONE'});
    Assert.strictEqual(draft.host, '');
    Assert.strictEqual(draft.port, '');
    Assert.throws(() => Options.validateCandidate(draft, true));
    draft.host = '127.0.0.1';
    Assert.throws(() => Options.validateCandidate(draft, true));
    draft.port = 443;
    Assert.strictEqual(Options.validateCandidate(draft, true), draft);

  });

  it('validates proxy host, port, type, and identifier locally', function() {

    const valid = {
      id: 'fixture', type: 'HTTPS', host: 'proxy.example', port: 443,
      proxyDNS: false, failoverTimeoutSeconds: null,
    };
    Assert.strictEqual(Options.validateCandidate(valid, true), valid);
    for (const invalid of [
      Object.assign({}, valid, {host: ''}),
      Object.assign({}, valid, {port: 0}),
      Object.assign({}, valid, {port: 65536}),
      Object.assign({}, valid, {type: 'DIRECT'}),
      Object.assign({}, valid, {id: ''}),
    ]) {
      Assert.throws(() => Options.validateCandidate(invalid, true));
    }

  });

  it('keeps the active, saved and draft source distinct, even across a conflict', async function() {
    const data = require('../../shared/routing-data-status');
    const test = unifiedUi();
    const ctrl = test.controller;
    const rows = () => {
      const {activeSource, savedSource, configuration} = ctrl.snapshot();
      return data.sourceRows(configuration, activeSource, savedSource);
    };
    await ctrl.load();
    Assert.deepStrictEqual(rows(), [['optionsActiveRoutingSource', 'anticensority']]);
    ctrl.edit();
    await test.rpc.call({type: 'firefox.settings.replace', expectedRevision: 1,
      settings: Object.assign(Settings.createDefaultSettings(), {source: 'manual'})});
    await ctrl.refresh();
    Assert.strictEqual(ctrl.snapshot().stale, true);
    Assert.strictEqual(ctrl.snapshot().settings.source, 'anticensority');
    Assert.deepStrictEqual(rows(), [['optionsActiveRoutingSource', 'anticensority'],
      ['optionsPendingRoutingSource', 'manual']]);
    test.fail(true);
    await ctrl.refresh();
    Assert.deepStrictEqual(rows(), [['optionsSavedRoutingSource', 'manual']]);
    Assert.strictEqual(ctrl.snapshot().activeSource, null);
  });

  it('loads validated Options state and exact revision with one RPC', async function() {

    const calls = [];
    const rpc = {async call(message) {

      calls.push(message);
      return {capabilities: capabilities(), settings: settingsResult(7), activeSource: null,
        operational: operationalResult(), providerUpdate: providerUpdateResult(),
        configuration: {savedRevision: 7, effectiveId: null, active: false,
          pending: false, applying: false, blocked: false,
          reason: null, pendingCategories: []}};

    }};
    const controller = Options.createController({rpc});

    Assert.strictEqual(await controller.load(), true);
    Assert.strictEqual(controller.snapshot().revision, 7);
    Assert.strictEqual(controller.snapshot().editable, true);
    Assert.deepStrictEqual(calls, [{type: 'firefox.options.get'}]);

  });

  it('rejects missing or unexpected fields in an Options bundle', async function() {
    const complete = await unifiedUi().rpc.call({type: 'firefox.options.get'});
    const missing = Object.assign({}, complete);
    delete missing.configuration;
    for (const response of [null, missing, Object.assign({records: {}}, complete),
      Object.assign({}, complete, {activeSource: 'unexpected'}),
      Object.assign({}, complete, {settings: {revision: -1}})]) {
      const controller = Options.createController({rpc: {call: async () => response}});
      Assert.strictEqual(await controller.load(), false);
      Assert.strictEqual(controller.snapshot().errorCode, 'UI_RPC_FAILED');
      Assert.strictEqual(controller.snapshot().settings, null);
    }
  });

  it('rechecks options private access without reloading settings',
      async function() {

        let privateAccess = 'DENIED';
        const calls = [];
        const rpc = {async call(message) {

          calls.push(message.type);
          if (message.type === 'firefox.capabilities.get') {
            return capabilities({privateWindowAccess: privateAccess});
          }
          if (message.type === 'firefox.settings.get') {
            return settingsResult(5);
          }
          if (message.type === 'firefox.operational.get') {
            return operationalResult();
          }
          return providerUpdateResult();

        }};
        const controller = optionsController({rpc});
        await controller.load();
        privateAccess = 'GRANTED';
        Assert.strictEqual(await controller.checkPrivateAccess(), true);
        Assert.strictEqual(
            controller.snapshot().capabilities.privateWindowAccess,
            'GRANTED',
        );
        Assert.strictEqual(controller.snapshot().revision, 5);
        Assert.deepStrictEqual(calls, [
          'firefox.capabilities.get',
          'firefox.settings.get',
          'firefox.operational.get',
          'firefox.provider.update.get',
          'firefox.capabilities.get',
        ]);

      });

  it('saves with the exact loaded revision', async function() {

    const calls = [];
    const rpc = {async call(message) {

      calls.push(message);
      if (message.type === 'firefox.capabilities.get') return capabilities();
      if (message.type === 'firefox.settings.get') {
        return settingsResult(
          calls.some((entry) => entry.type === 'firefox.settings.replace') ? 4 : 3,
        );
      }
      if (message.type === 'firefox.operational.get') {
        return operationalResult();
      }
      if (message.type === 'firefox.provider.update.get') {
        return providerUpdateResult();
      }
      return settingsResult(4, (settings) => {
        settings.flags.noDirect = true;
      });

    }};
    const controller = optionsController({rpc});
    await controller.load();
    const next = Settings.createDefaultSettings();
    next.flags.noDirect = true;

    Assert.strictEqual(await controller.save(next), true);
    Assert.strictEqual(calls[4].expectedRevision, 3);
    Assert.strictEqual(calls[4].settings.flags.noDirect, true);
    Assert.strictEqual(controller.snapshot().revision, 4);

  });

  it('preserves the Draft base on revision conflict until explicit discard', async function() {

    let settingsReads = 0;
    const rpc = {async call(message) {

      if (message.type === 'firefox.capabilities.get') return capabilities();
      if (message.type === 'firefox.settings.get') {
        settingsReads += 1;
        return settingsResult(settingsReads === 1 ? 1 : 2, (settings) => {
          settings.flags.noDirect = settingsReads > 1;
        });
      }
      if (message.type === 'firefox.operational.get') {
        return operationalResult();
      }
      if (message.type === 'firefox.provider.update.get') {
        return providerUpdateResult();
      }
      throw failure('SETTINGS_REVISION_CONFLICT');

    }};
    const controller = optionsController({rpc});
    await controller.load();

    Assert.strictEqual(
        await controller.save(Settings.createDefaultSettings()),
        false,
    );
    Assert.strictEqual(controller.snapshot().notice, 'REVISION_CONFLICT');
    Assert.strictEqual(controller.snapshot().revision, 1);
    Assert.strictEqual(controller.snapshot().settings.flags.noDirect, false);
    Assert.strictEqual(controller.snapshot().stale, true);
    await controller.discard();
    Assert.strictEqual(controller.snapshot().revision, 2);
    Assert.strictEqual(controller.snapshot().stale, false);

  });

  it('saves while active without sending Apply or Clear', async function() {

    const calls = [];
    const rpc = {async call(message) {

      calls.push(message.type);
      if (message.type === 'firefox.capabilities.get') {
        return capabilities({
          runtimeState: 'READY', durableIntent: 'ON', recoveryStatus: 'ACTIVE',
        });
      }
      if (message.type === 'firefox.operational.get') {
        return operationalResult();
      }
      if (message.type === 'firefox.provider.update.get') {
        return providerUpdateResult();
      }
      return settingsResult();

    }};
    const controller = optionsController({rpc});
    await controller.load();

    Assert.strictEqual(
        await controller.save(Settings.createDefaultSettings()),
        true,
    );
    Assert.strictEqual(calls.includes('firefox.settings.replace'), true);
    Assert.strictEqual(calls.includes('firefox.activation.apply'), false);
    Assert.strictEqual(calls.includes('firefox.activation.clear'), false);

  });

  it('applies the displayed Saved revision without an implicit Save or Clear', async function() {

    const calls = [];
    const controller = optionsController({rpc: {async call(message) {

      calls.push(message);
      if (message.type === 'firefox.capabilities.get') {
        return capabilities({
          runtimeState: 'READY', durableIntent: 'ON', recoveryStatus: 'ACTIVE',
        });
      }
      if (message.type === 'firefox.settings.get') return settingsResult(5);
      if (message.type === 'firefox.operational.get') return operationalResult();
      if (message.type === 'firefox.provider.update.get') return providerUpdateResult();
      return {intent: 'ON', status: 'ACTIVE'};

    }}});
    await controller.load();
    Assert.strictEqual(await controller.applySaved(), true);
    Assert.deepStrictEqual(calls[4], {
      type: 'firefox.activation.apply', expectedRevision: 5, expectedEffectiveId: 'generation-a',
    });
    Assert.strictEqual(controller.snapshot().notice, 'APPLIED');
    Assert.strictEqual(calls.some((message) => [
      'firefox.activation.clear', 'firefox.settings.replace',
    ].includes(message.type)), false);

  });

  it('locks duplicate option saves while one is pending', async function() {

    const gate = deferred();
    let replaceCalls = 0;
    const rpc = {async call(message) {

      if (message.type === 'firefox.capabilities.get') return capabilities();
      if (message.type === 'firefox.settings.get') return settingsResult(replaceCalls);
      if (message.type === 'firefox.operational.get') {
        return operationalResult();
      }
      if (message.type === 'firefox.provider.update.get') {
        return providerUpdateResult();
      }
      replaceCalls += 1;
      await gate.promise;
      return settingsResult(1);

    }};
    const controller = optionsController({rpc});
    await controller.load();
    const first = controller.save(Settings.createDefaultSettings());
    Assert.strictEqual(
        await controller.save(Settings.createDefaultSettings()),
        false,
    );
    gate.resolve();
    Assert.strictEqual(await first, true);
    Assert.strictEqual(controller.snapshot().revision, 1);
    Assert.strictEqual(replaceCalls, 1);

  });

  it('rejects malformed settings responses without rendering them', function() {

    Assert.throws(
        () => Options.validateSettingsResult({revision: 0, settings: {}}),
        (error) => error.code === 'UI_RPC_FAILED',
    );
    const secretBearing = settingsResult();
    secretBearing.settings.ownProxies.push({
      id: 'unexpected-secret',
      enabled: true,
      type: 'HTTP',
      host: 'proxy.example',
      port: 8080,
      proxyDNS: false,
      failoverTimeoutSeconds: null,
      useAsDirectReplacement: false,
      credentials: {
        mode: 'KEEP',
        username: 'fixture',
        password: 'must-not-enter-ui-state',
      },
    });
    Assert.throws(
        () => Options.validateSettingsResult(secretBearing),
        (error) => error.code === 'UI_RPC_FAILED',
    );

  });

  it('validates only the fixed sanitized operational schema', function() {

    const value = Ui.validateOperationalStatus(operationalResult());
    Assert.strictEqual(value.health.status, 'UNKNOWN');
    Assert.deepStrictEqual(value.diagnostics.proxyTypes, ['HTTPS', 'SOCKS5']);
    const malformed = operationalResult();
    malformed.diagnostics = Object.assign({}, malformed.diagnostics, {
      proxyEndpoint: 'must-not-enter-diagnostics',
    });
    Assert.throws(
        () => Ui.validateOperationalStatus(malformed),
        (error) => error.code === 'UI_RPC_FAILED',
    );
    const unknownHealth = operationalResult();
    unknownHealth.health = Object.assign({}, unknownHealth.health, {
      code: 'UNTRUSTED_HEALTH_TEXT',
    });
    Assert.throws(
        () => Ui.validateOperationalStatus(unknownHealth),
        (error) => error.code === 'UI_RPC_FAILED',
    );
    const unknownRecovery = operationalResult();
    unknownRecovery.diagnostics = Object.assign(
        {}, unknownRecovery.diagnostics, {recoveryStatus: 'UNTRUSTED_STATE'},
    );
    Assert.throws(
        () => Ui.validateOperationalStatus(unknownRecovery),
        (error) => error.code === 'UI_RPC_FAILED',
    );

  });

  it('exports diagnostics without credentials, URLs, hashes, or floor data',
      function() {

        const exported = JSON.parse(Options.diagnosticsExport(
            operationalResult(),
        ));
        Assert.deepStrictEqual(Object.keys(exported).sort(),
            [...Ui.DIAGNOSTIC_KEYS].sort());
        for (const forbidden of [
          'credentials', 'password', 'authRef', 'tabUrl', 'targetOrigin',
          'proxyEndpoint', 'datasetHash', 'floorIdentity',
        ]) {
          Assert.strictEqual(Object.hasOwn(exported, forbidden), false);
        }

      });

  it('runs popup health for the exact transient tab URL then refreshes',
      async function() {

        const calls = [];
        const controller = popupController({rpc: {async call(message) {

          calls.push(message);
          if (message.type === 'firefox.capabilities.get') {
            return capabilities({
              runtimeState: 'READY', durableIntent: 'ON',
              recoveryStatus: 'ACTIVE',
            });
          }
          if (message.type === 'firefox.site.get') {
            return siteState({
              route: {
                mode: 'PROXY', scope: 'HOST', pattern: 'sub.example.com',
              },
            });
          }
          if (message.type === 'firefox.health.check') {
            return {
              status: 'OK', code: null, checkedAt: 1001,
              candidateType: 'ownProxy',
            };
          }
          if (message.type === 'firefox.provider.update.get') {
            return providerUpdateResult();
          }
          return operationalResult();

        }}});
        await controller.refresh();
        Assert.strictEqual(await controller.checkHealth(), true);
        const request = calls.find((message) =>
          message.type === 'firefox.health.check');
        Assert.deepStrictEqual(request, {
          type: 'firefox.health.check',
          tabUrl: 'https://sub.example.com/private',
        });

      });

  it('runs the Maintenance health check without caller-controlled config',
      async function() {

        const calls = [];
        const rpc = {async call(message) {

          calls.push(message);
          if (message.type === 'firefox.capabilities.get') {
            return capabilities({
              runtimeState: 'READY', durableIntent: 'ON',
              recoveryStatus: 'ACTIVE',
            });
          }
          if (message.type === 'firefox.settings.get') {
            return settingsResult();
          }
          if (message.type === 'firefox.health.check') {
            return {
              status: 'INCONCLUSIVE', code: 'HEALTH_TARGET_REQUIRED',
              checkedAt: 1001, candidateType: null,
            };
          }
          if (message.type === 'firefox.provider.update.get') {
            return providerUpdateResult();
          }
          return operationalResult();

        }};
        const controller = optionsController({rpc});
        await controller.load();
        Assert.strictEqual(await controller.checkHealth(), true);
        Assert.deepStrictEqual(calls.find((message) =>
          message.type === 'firefox.health.check'), {
          type: 'firefox.health.check',
        });

      });

  it('updates HTTPS data with no caller trust input and reports automatic installation',
      async function() {

        const calls = [];
        let checked = false;
        const controller = optionsController({rpc: {
          async call(message) {

            calls.push(message);
            if (message.type === 'firefox.capabilities.get') {
              return capabilities({providerUpdateConfigured: true});
            }
            if (message.type === 'firefox.settings.get') {
              return settingsResult();
            }
            if (message.type === 'firefox.operational.get') {
              return operationalResult();
            }
            if (message.type === 'firefox.provider.update.get') {
              return providerUpdateResult(checked ? {
                updateConfigured: true,
                updateChannel: 'HTTPS',
                automaticChecksEnabled: true,
                status: 'UPDATED',
                updateAvailable: false,
                currentDatasetVersion: 'public-v2',
                sourceUpdatedAt: 700,
                lastCheckStatus: 'INSTALLED',
                lastCheckAt: 1000,
                lastSuccessfulCheckAt: 1000,
              } : {
                updateConfigured: true,
                updateChannel: 'HTTPS',
                automaticChecksEnabled: true,
                status: 'IDLE',
              });
            }
            if (message.type === 'firefox.provider.update.check') {
              checked = true;
              return {status: 'INSTALLED'};
            }
            throw failure('UNEXPECTED_RPC');

          },
        }});
        await controller.load();
        Assert.strictEqual(await controller.checkProviderUpdate(), true);
        Assert.deepStrictEqual(calls.find((message) =>
          message.type === 'firefox.provider.update.check'), {
          type: 'firefox.provider.update.check', expectedProviderKey: 'anticensority',
        });
        Assert.strictEqual(
            controller.snapshot().providerUpdate.currentDatasetVersion,
            'public-v2',
        );
        Assert.strictEqual(controller.snapshot().notice, 'UPDATE_INSTALLED');
        Assert.strictEqual(controller.snapshot().providerUpdate.sourceUpdatedAt, 700);
        Assert.strictEqual(controller.snapshot().providerUpdate.lastCheckAt, 1000);

      });

  it('installs a deferred HTTPS update while OFF without claiming signed trust',
      async function() {

        const calls = [];
        let installed = false;
        const controller = optionsController({rpc: {
          async call(message) {

            calls.push(message);
            if (message.type === 'firefox.capabilities.get') {
              return capabilities();
            }
            if (message.type === 'firefox.settings.get') {
              return settingsResult();
            }
            if (message.type === 'firefox.operational.get') {
              return operationalResult();
            }
            if (message.type === 'firefox.provider.update.get') {
              return providerUpdateResult({
                updateConfigured: true,
                updateChannel: 'HTTPS',
                automaticChecksEnabled: true,
                status: installed ? 'UPDATED' : 'UPDATE_AVAILABLE',
                currentDatasetVersion: installed ? 'public-v2' : 'public-v1',
                stagedDatasetVersion: installed ? null : 'public-v2',
                updateAvailable: !installed,
                lastCheckStatus: installed ? 'INSTALLED' : 'STAGED',
              });
            }
            if (message.type === 'firefox.provider.update.install') {
              installed = true;
              return {status: 'INSTALLED'};
            }
            throw failure('UNEXPECTED_RPC');

          },
        }});
        await controller.load();
        Assert.strictEqual(await controller.installProviderUpdate(), true);
        Assert.deepStrictEqual(calls.find((message) =>
          message.type === 'firefox.provider.update.install'), {
          type: 'firefox.provider.update.install', expectedProviderKey: 'anticensority',
        });
        Assert.strictEqual(
            controller.snapshot().providerUpdate.currentDatasetVersion,
            'public-v2',
        );

      });

  it('requests staged installation while ACTIVE without applying an unsaved rules Draft', async function() {

    const calls = [];
    const controller = optionsController({rpc: {
      async call(message) {

        calls.push(message.type);
        if (message.type === 'firefox.capabilities.get') {
          return capabilities({
            runtimeState: 'READY', durableIntent: 'ON',
            recoveryStatus: 'ACTIVE', providerUpdateConfigured: true,
          });
        }
        if (message.type === 'firefox.settings.get') {
          return settingsResult();
        }
        if (message.type === 'firefox.operational.get') {
          return operationalResult();
        }
        return providerUpdateResult({
          trustConfigured: true,
          automaticChecksEnabled: true,
          status: 'UPDATE_AVAILABLE',
          stagedDatasetVersion: 'public-v2',
          updateAvailable: true,
          lastCheckStatus: 'STAGED',
        });

      },
    }});
    await controller.load();
    controller.edit();
    Assert.strictEqual(await controller.installProviderUpdate(), true);
    Assert.strictEqual(controller.snapshot().dirty, true);
    Assert.strictEqual(
        calls.includes('firefox.provider.update.install'),
        true,
    );
    Assert.strictEqual(calls.includes('firefox.settings.replace'), false);
    Assert.strictEqual(calls.includes('firefox.activation.apply'), false);

  });

  it('rejects secret-bearing provider update status', function() {

    for (const unsafe of [
      Object.assign(providerUpdateResult(), {
        manifestUrl: 'https://updates.example/private',
      }),
      providerUpdateResult({
        status: 'CHECK_FAILED',
        errorCategory: 'https://updates.example/private',
      }),
      providerUpdateResult({updateConfigured: true, updateChannel: 'HTTPS', trustConfigured: true}),
      providerUpdateResult({updateChannel: 'https://caller.example/private'}),
      providerUpdateResult({sourceUpdatedAt: '2026-10-01'}),
    ]) {
      Assert.throws(
          () => Options.validateProviderUpdateStatus(unsafe),
          (error) => error.code === 'UI_RPC_FAILED',
      );
    }

  });

  it('refreshes blocked activation after a failed active provider install and preserves Draft', async function() {

    const test = unifiedUi();
    const controller = Options.createController({rpc: {async call(message) {

      if (message.type === 'firefox.options.get') {
        const result = await test.rpc.call(message);
        result.providerUpdate = await this.call({type: 'firefox.provider.update.get'});
        return result;
      }
      if (message.type === 'firefox.provider.update.get') {
        return providerUpdateResult({trustConfigured: true, status: 'UPDATE_AVAILABLE',
          updateAvailable: true, stagedDatasetVersion: 'public-v2'});
      }
      if (message.type === 'firefox.provider.update.install') {
        test.fail(true);
        throw failure('CONTROL_LOSS');
      }
      return test.rpc.call(message);

    }}});
    await controller.load();
    controller.edit();
    Assert.strictEqual(await controller.installProviderUpdate(), false);
    Assert.strictEqual(controller.snapshot().dirty, true);
    Assert.strictEqual(controller.snapshot().editable, false);
    Assert.strictEqual(controller.snapshot().configuration.blocked, true);
    Assert.strictEqual(controller.snapshot().configuration.active, false);
    Assert.strictEqual(controller.snapshot().notice, null);

  });

  it('falls back to the message key without throwing', function() {

    const browserApi = {i18n: {getMessage() {

      return '';

    }}};
    Assert.strictEqual(Ui.translate(browserApi, 'missingMessage'),
        'missingMessage');
    Assert.strictEqual(Ui.translate({}, 'missingMessage'), 'missingMessage');

  });

  it('keeps English and Russian catalogs complete and distinct', function() {

    const catalogs = ['en', 'ru'].map((language) => JSON.parse(
        Fs.readFileSync(
            Path.join(sourceRoot, '_locales', language, 'messages.json'),
            'utf8',
        ),
    ));
    Assert.deepStrictEqual(
        Object.keys(catalogs[0]).sort(), Object.keys(catalogs[1]).sort(),
    );
    Assert.ok(Object.values(catalogs[0]).every((entry) => entry.message));
    Assert.ok(Object.values(catalogs[1]).every((entry) => entry.message));
    Assert.notStrictEqual(
        catalogs[0].popupStateActive.message,
        catalogs[1].popupStateActive.message,
    );
    Assert.strictEqual(catalogs[0].unifiedSaveSection.message, 'Save settings');
    Assert.strictEqual(catalogs[1].unifiedSaveSection.message, 'Сохранить настройки');
    Assert.strictEqual(catalogs[0].optionsApplySaved.message, 'Apply');
    Assert.strictEqual(catalogs[1].optionsApplySaved.message, 'Применить');
    Assert.strictEqual(catalogs[0].optionsNavAutomaticRouting.message, 'Routing source');
    Assert.strictEqual(catalogs[1].optionsNavAutomaticRouting.message, 'Источник правил');
    Assert.strictEqual(catalogs[0].providerLifecycleName.message, 'Routing data');
    Assert.strictEqual(catalogs[1].providerLifecycleName.message, 'Данные маршрутизации');
    Assert.strictEqual(catalogs[0].popupModePROXY.message, 'Proxy');
    Assert.strictEqual(catalogs[1].popupModePROXY.message, 'Через прокси');
    Assert.strictEqual(catalogs[0].diagnosticsRuntimeState.message, 'Routing state');
    Assert.strictEqual(catalogs[1].diagnosticsRuntimeState.message, 'Состояние маршрутизации');
    Assert.strictEqual(catalogs[0].popupSiteEditingRequiresOff, undefined);
    Assert.strictEqual(catalogs[1].popupSiteEditingRequiresOff, undefined);

  });

  it('describes active provider updates without requiring protection to be off', function() {

    const catalogs = ['en', 'ru'].map((language) => JSON.parse(
        Fs.readFileSync(
            Path.join(sourceRoot, '_locales', language, 'messages.json'),
            'utf8',
        ),
    ));
    Assert.match(catalogs[0].providerUpdateHelp.message, /keeps routing and applied settings/i);
    Assert.match(catalogs[0].providerUpdateActiveHelp.message, /leave saved changes pending/i);
    Assert.match(catalogs[1].providerUpdateHelp.message, /сохраняет состояние маршрутизации/iu);
    Assert.match(catalogs[1].providerUpdateActiveHelp.message, /сохранённые изменения ждут применения/iu);
    Assert.match(catalogs[0].providerUpdateChannel_HTTPS.message, /no author signature/i);
    Assert.match(catalogs[1].providerUpdateChannel_HTTPS.message, /без подписи автора/i);
    Assert.notStrictEqual(catalogs[0].providerUpdateSourceDate.message,
        catalogs[0].providerUpdateLastCheck.message);

  });

  it('defines every static and generated UI message in both catalogs', function() {

    const catalogs = ['en', 'ru'].map((language) => JSON.parse(
        Fs.readFileSync(
            Path.join(sourceRoot, '_locales', language, 'messages.json'),
            'utf8',
        ),
    ));
    const sources = [
      'pages/popup/index.js',
      'pages/options/index.js',
    ].map((relative) => Fs.readFileSync(
        Path.join(sourceRoot, relative), 'utf8',
    )).join('\n');
    const used = new Set(Array.from(
        sources.matchAll(/\bt\('([^']+)'/g),
        (match) => match[1],
    ));
    for (const key of [
      'credentialKEEP',
      'credentialNONE',
      'credentialSET',
      'flagNoDirect',
      'flagOwnProxiesOnlyForOwnSites',
      'flagReplaceDirectWithProxy',
      'flagUseProviderProxies',
      'popupPillOFF',
      'popupPillACTIVE',
      'popupPillRECOVERED',
      'popupPillINITIALIZING',
      'popupPillBLOCKED',
      'popupPillEXTERNAL',
      'popupModeAUTO',
      'popupModePROXY',
      'popupModeDIRECT',
      'healthCode_HEALTH_CHECK_FAILED',
      'healthCode_HEALTH_CHECK_INTERRUPTED',
      'healthCode_HEALTH_CHECK_SUPERSEDED',
      'healthCode_HEALTH_CHECK_TIMEOUT',
      'healthCode_HEALTH_NOT_ACTIVE',
      'healthCode_HEALTH_PROXY_CANDIDATE_UNAVAILABLE',
      'healthCode_HEALTH_PROXY_RULE_REQUIRED',
      'healthCode_HEALTH_TARGET_REQUIRED',
      'providerUpdateError_AUTHENTICATION_FAILED',
      'providerUpdateError_DATASET_REJECTED',
      'providerUpdateError_NETWORK_FAILED',
      'providerUpdateError_ROLLBACK_REJECTED',
      'providerUpdateError_SEQUENCE_CONFLICT',
      'providerUpdateError_STORAGE_FAILED',
      'providerUpdateError_TRUST_NOT_CONFIGURED',
      'providerUpdateError_UPDATE_INTERRUPTED',
      'providerUpdateError_UPDATE_REJECTED',
    ]) {
      used.add(key);
    }
    for (const key of used) {
      Assert.ok(catalogs[0][key] && catalogs[0][key].message, `en:${key}`);
      Assert.ok(catalogs[1][key] && catalogs[1][key].message, `ru:${key}`);
    }

  });

  it('uses text-only DOM construction and never embeds stored passwords', function() {

    const sources = [
      'pages/shared/ui-runtime.js',
      'pages/popup/index.js',
      'pages/options/index.js',
    ].map((relative) => Fs.readFileSync(
        Path.join(sourceRoot, relative), 'utf8',
    )).join('\n');
    for (const forbidden of [
      'innerHTML', 'outerHTML', 'insertAdjacentHTML', 'console.',
      'setAttribute(\'value\'', 'setAttribute("value"',
    ]) {
      Assert.strictEqual(sources.includes(forbidden), false, forbidden);
    }
    Assert.match(sources, /fieldNewPassword', 'password', '', 'password'/);

  });

});
