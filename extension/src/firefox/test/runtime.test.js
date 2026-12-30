'use strict';

const Assert = require('node:assert');
const Crypto = require('node:crypto');
const Fs = require('node:fs');
const Path = require('node:path');
const Vm = require('node:vm');
const DatasetStore = require('../background/dataset-store');
const OffState = require('../background/off-state');
const ProductConfig = require('../background/product-config');
const ProductionProvider = require('../background/production-provider');
const RuleBudget = require('../../shared/rule-budget');
const TransferFormat = require('../../shared/configuration-transfer');
const Transfer = require('../background/configuration-transfer');
const Routing = require('../../shared/routing-contract');
const Helpers = require('./dataset-test-helpers');
const Popup = require('../pages/popup');

const sourceRoot = Path.resolve(__dirname, '..');
const manifest = JSON.parse(Fs.readFileSync(
    Path.join(sourceRoot, 'manifest.json'),
    'utf8',
));
const offStateSource = Fs.readFileSync(
    Path.join(sourceRoot, 'background', 'off-state.js'),
    'utf8',
);
const proxyControlSource = Fs.readFileSync(
    Path.join(sourceRoot, 'background', 'proxy-control.js'),
    'utf8',
);
const routingContractSource = Fs.readFileSync(
    Path.resolve(sourceRoot, '..', 'shared', 'routing-contract.js'),
    'utf8',
);
const providerDatasetSource = Fs.readFileSync(
    Path.resolve(sourceRoot, '..', 'shared', 'provider-dataset.js'),
    'utf8',
);
const providerDatasetStateSource = Fs.readFileSync(
    Path.resolve(
        sourceRoot,
        '..',
        'shared',
        'provider-dataset-state.js',
    ),
    'utf8',
);
const datasetStoreSource = Fs.readFileSync(
    Path.join(sourceRoot, 'background', 'dataset-store.js'),
    'utf8',
);
const providerUpdaterSource = Fs.readFileSync(
    Path.join(sourceRoot, 'background', 'provider-updater.js'),
    'utf8',
);
const providerUpdateControlSource = Fs.readFileSync(
    Path.join(sourceRoot, 'background', 'provider-update-control.js'),
    'utf8',
);
const datasetPromotionSource = Fs.readFileSync(
    Path.join(sourceRoot, 'background', 'dataset-promotion.js'),
    'utf8',
);
const providerLookupSource = Fs.readFileSync(
    Path.join(sourceRoot, 'background', 'provider-lookup.js'),
    'utf8',
);
const antizapretLocalSource = Fs.readFileSync(
    Path.join(sourceRoot, 'background', 'antizapret-local.js'),
    'utf8',
);
const antizapretPacSource = Fs.readFileSync(
    Path.resolve(sourceRoot, '..', 'shared', 'antizapret-pac.js'), 'utf8',
);
const datasetRuntimeSource = Fs.readFileSync(
    Path.join(sourceRoot, 'background', 'dataset-runtime.js'),
    'utf8',
);
const routingAdapterSource = Fs.readFileSync(
    Path.join(sourceRoot, 'background', 'routing-adapter.js'),
    'utf8',
);
const proxyAuthSource = Fs.readFileSync(
    Path.join(sourceRoot, 'background', 'proxy-auth.js'),
    'utf8',
);
const productConfigSource = Fs.readFileSync(
    Path.join(sourceRoot, 'background', 'product-config.js'),
    'utf8',
);
const productionProviderSource = Fs.readFileSync(
    Path.join(sourceRoot, 'background', 'production-provider.js'),
    'utf8',
);
const settingsControlSource = Fs.readFileSync(
    Path.join(sourceRoot, 'background', 'settings-control.js'),
    'utf8',
);
const siteControlSource = Fs.readFileSync(
    Path.join(sourceRoot, 'background', 'site-control.js'),
    'utf8',
);
const activationControllerSource = Fs.readFileSync(
    Path.join(sourceRoot, 'background', 'activation-controller.js'),
    'utf8',
);
const operationalStatusSource = Fs.readFileSync(
    Path.join(sourceRoot, 'background', 'operational-status.js'),
    'utf8',
);
const eventPageSource = Fs.readFileSync(
    Path.join(sourceRoot, 'background', 'event-page.js'),
    'utf8',
);

function makeStorage(initialValue) {

  const values = initialValue === undefined ? {} : {
    [OffState.STORAGE_KEY]: initialValue,
  };
  const writes = [];
  return {
    values,
    writes,
    area: {
      async get(key) {

        const keys = Array.isArray(key) ? key : [key];
        return keys.reduce((result, item) => {
          if (item in values) {
            result[item] = values[item];
          }
          return result;
        }, {});

      },
      async set(update) {

        writes.push(update);
        Object.assign(values, update);

      },
      async remove(key) {

        delete values[key];

      },
    },
  };

}

async function preparedActivation() {

  const artifact = Helpers.artifact();
  const store = DatasetStore.createStore({
    backend: Helpers.memoryBackend(),
    sha256: async (bytes) => Helpers.sha256(Buffer.from(bytes)),
  });
  const committed = await store.commitPackagedBaseline(artifact);
  Assert.strictEqual(committed.ok, true);
  return Object.freeze({
    datasetIdentity: Object.freeze({
      providerKey: artifact.envelope.providerKey,
      datasetVersion: artifact.envelope.datasetVersion,
      artifactSha256: artifact.envelope.artifactSha256,
    }),
    datasetStore: store,
    providerKey: artifact.envelope.providerKey,
    resolveCredentials: () => null,
    routingBaseInputForRequest: () => ({
      hostname: 'beta.example',
      rules: {},
      candidateGroups: {},
      flags: {},
      providerCandidates: [{
        id: 'synthetic-proxy',
        type: 'HTTP',
        host: '127.0.0.1',
        port: 18080,
        proxyDNS: false,
        authRef: null,
        failoverTimeoutSeconds: null,
      }],
      providerFallback: Routing.FALLBACKS.DIRECT,
    }),
    routingDescriptor: Object.freeze({
      schemaVersion: 1,
      configurationKey: 'synthetic-routing',
      configurationVersion: '1',
      configurationSha256: 'a'.repeat(64),
    }),
  });

}

function startEventPage(options = {}) {

  const events = [];
  const storage = options.storage || makeStorage();
  const proxySettingsCalls = {clear: 0, get: 0, set: 0};
  let liveProxySettings = options.liveProxySettings || {
    levelOfControl: 'controllable_by_this_extension',
    value: {proxyType: 'none'},
  };
  let messageListener;
  let providerUpdateOptions;
  const networkListeners = {};
  let proxySettingsChangeListener;
  const actionCalls = [];
  const notificationCalls = [];
  const tabListeners = {};
  const notificationListeners = {};
  const alarmListeners = {};
  const alarms = new Map();
  const noopEvent = (key, collection = tabListeners) => ({
    addListener(listener) {

      collection[key] = listener;

    },
  });
  const browser = {
    alarms: {
      async clear(name) {

        return alarms.delete(name);

      },
      async create(name, details) {

        alarms.set(name, Object.assign({name}, details));

      },
      async get(name) {

        return alarms.get(name) || null;

      },
      onAlarm: noopEvent('alarm', alarmListeners),
    },
    action: [
      'setBadgeBackgroundColor',
      'setBadgeText',
      'setBadgeTextColor',
      'setIcon',
      'setTitle',
    ].reduce((api, method) => {
      api[method] = async (details) => {

        actionCalls.push({details, method});

      };
      return api;
    }, {}),
    extension: {
      async isAllowedIncognitoAccess() {

        events.push('private-access');
        return Boolean(options.privateWindowAccess);

      },
    },
    runtime: {
      async sendMessage(message) {
        events.push({statusNotification: JSON.parse(JSON.stringify(message))});
        if (options.statusNotification) await options.statusNotification(message);
      },
      async getPlatformInfo() {
        return {os: 'win'};
      },
      async getBrowserInfo() {

        return {name: 'Firefox', version: '154.0.1'};

      },
      getManifest() {

        return manifest;

      },
      getURL(path) {

        return `moz-extension://test/${path}`;

      },
      onMessage: {
        addListener(listener) {

          events.push('listener-registered');
          messageListener = listener;

        },
      },
    },
    i18n: {
      getUILanguage() {
        return 'en';
      },
      getMessage(key) {

        return key;

      },
    },
    notifications: {
      async clear(notificationId) {

        notificationCalls.push({notificationId, type: 'clear'});
        return true;

      },
      async create(notificationId, details) {

        notificationCalls.push({details, notificationId, type: 'create'});
        return notificationId;

      },
      onClicked: noopEvent('clicked', notificationListeners),
    },
    proxy: {
      onRequest: {
        addListener(listener, filter) {

          events.push('proxy-listener-registered');
          networkListeners.proxy = {filter, listener};

        },
      },
      settings: {
        onChange: {
          addListener(listener) {

            events.push('proxy-settings-change-listener-registered');
            proxySettingsChangeListener = listener;

          },
        },
        async clear() {

          proxySettingsCalls.clear += 1;
          events.push('proxy-settings-clear');
          if (options.proxyClearWait) {
            await options.proxyClearWait;
          }
          liveProxySettings = options.afterClearProxySettings || {
            levelOfControl: 'controllable_by_this_extension',
            value: {proxyType: 'none'},
          };

        },
        async get() {

          proxySettingsCalls.get += 1;
          events.push('proxy-settings-get');
          return liveProxySettings;

        },
        async set(update) {

          proxySettingsCalls.set += 1;
          events.push('proxy-settings-set');
          if (options.proxySetError) {
            throw options.proxySetError;
          }
          liveProxySettings = options.afterSetProxySettings || {
            levelOfControl: 'controlled_by_this_extension',
            value: update.value,
          };

        },
      },
    },
    storage: {
      local: {
        async get(key) {

          events.push(Array.isArray(key) ?
            'product-config-storage-get' : 'storage-get');
          return storage.area.get(key);

        },
        async set(update) {

          events.push('storage-set');
          return storage.area.set(update);

        },
        async remove(key) {

          events.push('storage-remove');
          return storage.area.remove(key);

        },
      },
    },
    tabs: {
      async create(details) {

        events.push(`tab-created:${details.url}`);
        return {id: 2, url: details.url};

      },
      async get() {

        return {id: 1, url: options.activeTabUrl || 'https://beta.example/'};

      },
      onActivated: noopEvent('activated'),
      onUpdated: noopEvent('updated'),
      async query() {

        return [{id: 1, url: options.activeTabUrl ||
          'https://beta.example/'}];

      },
    },
    webRequest: {
      onBeforeRequest: {
        addListener(listener, filter, extraInfoSpec) {

          events.push('guard-listener-registered');
          networkListeners.before = {extraInfoSpec, filter, listener};

        },
      },
      onAuthRequired: {
        addListener(listener, filter, extraInfoSpec) {

          events.push('auth-listener-registered');
          networkListeners.auth = {extraInfoSpec, filter, listener};

        },
      },
      onHeadersReceived: {
        addListener(listener, filter, extraInfoSpec) {

          events.push('headers-listener-registered');
          networkListeners.headers = {extraInfoSpec, filter, listener};

        },
      },
      onCompleted: {
        addListener(listener, filter) {

          events.push('completed-listener-registered');
          networkListeners.completed = {filter, listener};

        },
      },
      onErrorOccurred: {
        addListener(listener, filter) {

          events.push('error-listener-registered');
          networkListeners.error = {filter, listener};

        },
      },
    },
    windows: {
      onFocusChanged: noopEvent('focusChanged'),
    },
  };
  const context = Vm.createContext({
    AbortController,
    atob: global.atob,
    browser,
    tldts: require('tldts'),
    TextDecoder,
    TextEncoder,
    Uint8Array,
    URL,
    clearTimeout,
    setTimeout,
    async fetch(...args) {

      if (options.fetch) return options.fetch(...args);
      if (options.healthFetchError) {
        throw options.healthFetchError;
      }
      return {body: {cancel() {}}, ok: true, status: 200};

    },
    indexedDB: {
      open() {

        throw new Error('TEST_INDEXED_DB_MUST_NOT_OPEN');

      },
    },
    crypto: {
      subtle: Crypto.webcrypto.subtle,
      randomUUID: () => options.bootId || 'test-boot',
      getRandomValues(words) {

        if (options.randomError) {
          throw options.randomError;
        }
        words[0] = options.randomWord === undefined ? 4096 :
          options.randomWord;
        return words;

      },
    },
  });
  Vm.runInContext(Fs.readFileSync(Path.resolve(sourceRoot, '..', 'shared',
      'rule-policy.js'), 'utf8'), context, {filename: 'rule-policy.js'});
  Vm.runInContext(Fs.readFileSync(Path.resolve(sourceRoot, '..', 'shared',
      'rule-store.js'), 'utf8'), context, {filename: 'rule-store.js'});
  Vm.runInContext(Fs.readFileSync(Path.resolve(sourceRoot, '..', 'shared',
      'rule-budget.js'), 'utf8'), context, {filename: 'rule-budget.js'});
  Vm.runInContext(routingContractSource, context, {
    filename: 'routing-contract.js',
  });
  Vm.runInContext(Fs.readFileSync(Path.resolve(sourceRoot, '..', 'shared',
      'domain-block-codec.js'), 'utf8'), context, {filename: 'domain-block-codec.js'});
  Vm.runInContext(providerDatasetSource, context, {
    filename: 'provider-dataset.js',
  });
  Vm.runInContext(providerDatasetStateSource, context, {
    filename: 'provider-dataset-state.js',
  });
  Vm.runInContext(offStateSource, context, {filename: 'off-state.js'});
  Vm.runInContext(proxyControlSource, context, {filename: 'proxy-control.js'});
  context.rucbAntifilterSource = require('../../shared/antifilter-source');
  Vm.runInContext(datasetStoreSource, context, {filename: 'dataset-store.js'});
  if (options.datasetStore) {
    context.rucbFirefoxDatasetStore = Object.assign({}, context.rucbFirefoxDatasetStore, {
      createIndexedDbBackend: (_indexedDB, config) =>
        config && config.databaseName === 'rucb-firefox-antizapret-v1' ?
          options.antizapretBackend || {} : {},
      createStore: () => options.datasetStore,
    });
  }
  Vm.runInContext(providerUpdaterSource, context, {
    filename: 'provider-updater.js',
  });
  Vm.runInContext(Fs.readFileSync(Path.resolve(sourceRoot, '..', 'shared',
      'anticensority-source.js'), 'utf8'), context, {filename: 'anticensority-source.js'});
  for (const file of ['provider-source-updater.js', 'antifilter-updater.js']) {
    Vm.runInContext(Fs.readFileSync(Path.join(sourceRoot, 'background', file), 'utf8'), context,
        {filename: file});
  }
  Vm.runInContext(providerUpdateControlSource, context, {
    filename: 'provider-update-control.js',
  });
  Vm.runInContext(providerLookupSource, context, {
    filename: 'provider-lookup.js',
  });
  Vm.runInContext(antizapretPacSource, context, {filename: 'antizapret-pac.js'});
  Vm.runInContext(antizapretLocalSource, context, {filename: 'antizapret-local.js'});
  Vm.runInContext(datasetRuntimeSource, context, {
    filename: 'dataset-runtime.js',
  });
  Vm.runInContext(routingAdapterSource, context, {
    filename: 'routing-adapter.js',
  });
  Vm.runInContext(proxyAuthSource, context, {filename: 'proxy-auth.js'});
  Vm.runInContext(productConfigSource, context, {filename: 'product-config.js'});
  Vm.runInContext(datasetPromotionSource, context, {
    filename: 'dataset-promotion.js',
  });
  if (options.promotionInstall) {
    context.rucbFirefoxDatasetPromotion = Object.freeze(Object.assign(
        {},
        context.rucbFirefoxDatasetPromotion,
        {
          createController: () => ({
            initialize: async () => ({
              ok: true, status: 'NO_RECOVERY_NEEDED',
            }),
            install: options.promotionInstall,
          }),
        },
    ));
  }
  Vm.runInContext(productionProviderSource, context, {
    filename: 'production-provider.js',
  });
  Vm.runInContext(settingsControlSource, context, {
    filename: 'settings-control.js',
  });
  const createSettingsController =
    context.rucbFirefoxSettingsControl.createController;
  context.rucbFirefoxSettingsControl = Object.freeze(Object.assign(
      {},
      context.rucbFirefoxSettingsControl,
      {
        createController: (settingsOptions) => createSettingsController(
            Object.assign({}, settingsOptions, {
              datasetIdentityAvailable: options.datasetIdentityAvailable ||
                (options.verifyDatasetIdentity ?
                  settingsOptions.datasetIdentityAvailable : () => true),
            }),
        ),
      },
  ));
  Vm.runInContext(siteControlSource, context, {
    filename: 'site-control.js',
  });
  context.rucbFirefoxProductionProvider = Object.freeze(Object.assign(
      {},
      context.rucbFirefoxProductionProvider,
      {
        createBootstrap: () => ({
          async initialize() {

            return {
              ok: options.providerBootstrapError ? false : true,
              status: options.providerBootstrapError ? 'FAILED' :
                'ALREADY_INSTALLED',
              code: options.providerBootstrapError || undefined,
              datasetAvailable: !options.providerBootstrapError,
              productConfigAvailable: !options.providerBootstrapError,
            };

          },
        }),
      },
  ));
  const providerUpdateStatus = Object.freeze({
    schemaVersion: 1,
    trustConfigured: false,
    updateConfigured: false,
    updateChannel: 'NONE',
    sourceUpdatedAt: null,
    automaticChecksEnabled: false,
    status: 'NOT_CONFIGURED',
    currentDatasetVersion: ProductionProvider.DATASET_VERSION,
    stagedDatasetVersion: null,
    updateAvailable: false,
    lastCheckStatus: 'NEVER',
    lastCheckAt: null,
    lastSuccessfulCheckAt: null,
    errorCategory: null,
  });
  const createProviderUpdateController = context.rucbFirefoxProviderUpdateControl.createController;
  context.rucbFirefoxProviderUpdateControl = Object.freeze(Object.assign(
      {},
      context.rucbFirefoxProviderUpdateControl,
      {
        createController: (controlOptions) => {

          providerUpdateOptions = controlOptions;
          if (options.realProviderUpdateControl) {
            return createProviderUpdateController(controlOptions);
          }
          return {
            check: options.providerUpdateCheck || (async () => ({
              ok: false,
              code: 'UPDATE_TRUST_NOT_CONFIGURED',
            })),
            handleAlarm: options.providerUpdateAlarm || (async () => ({
              ok: true, status: 'IGNORED',
            })),
            initialize: async () => providerUpdateStatus,
            markInstalled: options.providerMarkInstalled || (async () => providerUpdateStatus),
            publicStatus: async () => Object.assign({}, providerUpdateStatus,
                options.providerUpdateStatus, options.readProviderDatasetInfo ?
                  {sourceUpdatedAt:
                    (await controlOptions.readCurrentDatasetInfo()).sourceUpdatedAt} :
                  {}),
            trustConfigured: () => options.providerUpdateTrustConfigured === true,
            updateConfigured: () => options.providerUpdateTrustConfigured === true ||
              options.providerSourceUpdateConfigured === true,
          };

        },
      },
  ));
  if (options.activationFactory) {
    context.rucbFirefoxProductConfig = Object.freeze(Object.assign(
        {},
        context.rucbFirefoxProductConfig,
        {createActivationFactory: () => options.activationFactory},
    ));
  }
  Vm.runInContext(activationControllerSource, context, {
    filename: 'activation-controller.js',
  });
  Vm.runInContext(operationalStatusSource, context, {
    filename: 'operational-status.js',
  });
  for (const file of ['../shared/configuration-transfer.js',
    'background/configuration-transfer.js']) {
    Vm.runInContext(Fs.readFileSync(Path.join(sourceRoot, file), 'utf8'), context, {filename: file});
  }
  Vm.runInContext(eventPageSource, context, {filename: 'event-page.js'});
  return {
    actionCalls,
    context,
    datasetStore: options.datasetStore,
    events,
    networkListeners,
    notificationCalls,
    notificationListeners,
    alarmListeners,
    proxySettingsCalls,
    get providerUpdateOptions() {

      return providerUpdateOptions;

    },
    proxySettingsChange(change) {

      Assert.strictEqual(typeof proxySettingsChangeListener, 'function');
      return proxySettingsChangeListener(change);

    },
    storage,
    async ready() {

      return context.rucbFirefoxRuntime.whenReady();

    },
    send(message) {

      Assert.strictEqual(typeof messageListener, 'function');
      return Promise.resolve(messageListener(message)).then((value) =>
        JSON.parse(JSON.stringify(value)));

    },
  };

}

describe('Firefox production control package', function() {
  async function unifiedFixture(privateWindowAccess = true, options = {}) {

    const sha256 = async (bytes) => Helpers.sha256(Buffer.from(bytes));
    const artifact = Helpers.artifact({providerKey: ProductionProvider.PROVIDER_KEY});
    const datasetStore = DatasetStore.createStore({backend: Helpers.memoryBackend(), sha256});
    await datasetStore.commitPackagedBaseline(artifact);
    const config = JSON.parse(JSON.stringify(
        await ProductionProvider.createProductionProductConfig(sha256),
    ));
    config.datasetIdentity = {providerKey: artifact.envelope.providerKey,
      datasetVersion: artifact.envelope.datasetVersion,
      artifactSha256: artifact.envelope.artifactSha256};
    const storage = makeStorage();
    storage.values[ProductConfig.CONFIG_STORAGE_KEY] = config;
    const page = startEventPage(Object.assign({}, options,
        {storage, datasetStore: options.datasetStore || datasetStore, privateWindowAccess}));
    await page.ready();
    return page;

  }

  it('verifies one Saved snapshot per OFF Options request and keeps missing data repairable', async function() {
    let checks = 0;
    let trusted = true;
    const page = await unifiedFixture(true, {datasetIdentityAvailable: () => {
      checks += 1; return trusted;
    }});
    checks = 0;
    for (let request = 1; request <= 2; request += 1) {
      const result = await page.send({type: 'firefox.options.get'});
      Assert.strictEqual(result.ok, true);
      Assert.deepStrictEqual(Object.keys(result.result).sort(),
          ['activeSource', 'capabilities', 'configuration', 'operational', 'providerUpdate', 'settings']);
      Assert.strictEqual(result.result.configuration.savedRevision,
          result.result.settings.revision);
      Assert.strictEqual(result.result.configuration.active, false);
      Assert.strictEqual(result.result.providerUpdate.providerKey, 'anticensority');
      Assert.strictEqual(checks, request);
    }
    Assert.deepStrictEqual(await page.send({type: 'firefox.options.get', snapshot: {}}),
        {ok: false, error: {code: 'INVALID_RPC_REQUEST'}});
    Assert.strictEqual(checks, 2);
    trusted = false;
    Assert.strictEqual((await page.send({type: 'firefox.options.get'})).ok, true);
    Assert.strictEqual(checks, 3);
    trusted = true;
    page.storage.values[ProductConfig.CONFIG_STORAGE_KEY].routingDescriptor.configurationSha256 = 'f'.repeat(64);
    Assert.deepStrictEqual(await page.send({type: 'firefox.options.get'}),
        {ok: false, error: {code: 'SETTINGS_STATE_UNAVAILABLE'}});
    Assert.strictEqual(page.proxySettingsCalls.set, 0);
    Assert.strictEqual(page.proxySettingsCalls.clear, 0);
  });

  it('verifies fresh popup state on each request and rejects caller snapshots without exposing URLs', async function() {
    let checks = 0;
    let trusted = true;
    const page = await unifiedFixture(true, {datasetIdentityAvailable: () => {
      checks += 1; return trusted;
    }});
    const request = {type: 'firefox.popup.get', tabUrl: 'https://sub.example.com/private?synthetic=1'};
    checks = 0;
    for (let count = 1; count <= 2; count += 1) {
      const response = await page.send(request);
      Assert.strictEqual(response.ok, true);
      Assert.deepStrictEqual(Object.keys(response.result).sort(),
          ['capabilities', 'configuration', 'operational', 'routingData', 'site']);
      Assert.strictEqual(response.result.configuration.savedRevision,
          response.result.site.revision);
      Assert.strictEqual(response.result.configuration.active, false);
      Assert.strictEqual(response.result.site.target.host, 'sub.example.com');
      Assert.strictEqual(JSON.stringify(response).includes('synthetic'), false);
      Assert.strictEqual(checks, count);
    }
    for (const invalid of [{type: request.type}, {type: request.type, tabUrl: null},
      Object.assign({}, request, {verifiedSettings: {}})]) {
      Assert.deepStrictEqual(await page.send(invalid),
          {ok: false, error: {code: 'INVALID_RPC_REQUEST'}});
    }
    Assert.strictEqual(checks, 2);
    for (const tabUrl of ['about:config', 'https://user:synthetic-password@example.com/']) {
      const response = await page.send({type: request.type, tabUrl});
      Assert.strictEqual(response.ok, true);
      Assert.strictEqual(response.result.site.target.controllable, false);
      Assert.strictEqual(response.result.site.target.host, '');
      Assert.strictEqual(JSON.stringify(response).includes(tabUrl), false);
      Assert.strictEqual(JSON.stringify(response).includes('synthetic-password'), false);
    }
    trusted = false;
    Assert.strictEqual((await page.send(request)).ok, true);
    Assert.strictEqual(page.proxySettingsCalls.set, 0);
    Assert.strictEqual(page.proxySettingsCalls.clear, 0);
  });

  it('reuses source date metadata without skipping fresh Options dataset verification', async function() {

    const sha256 = async (bytes) => Helpers.sha256(Buffer.from(bytes));
    const artifact = Helpers.artifact({providerKey: ProductionProvider.PROVIDER_KEY});
    const backend = Helpers.memoryBackend();
    const store = DatasetStore.createStore({backend, sha256});
    await store.commitPackagedBaseline(artifact);
    let loads = 0;
    const countedStore = Object.assign({}, store, {async loadVerifications(providerKey) {

      loads += 1;
      return store.loadVerifications(providerKey);

    }});
    const config = JSON.parse(JSON.stringify(
        await ProductionProvider.createProductionProductConfig(sha256)));
    config.datasetIdentity = {providerKey: artifact.envelope.providerKey,
      datasetVersion: artifact.envelope.datasetVersion,
      artifactSha256: artifact.envelope.artifactSha256};
    const storage = makeStorage();
    storage.values[ProductConfig.CONFIG_STORAGE_KEY] = config;
    const page = startEventPage({storage, datasetStore: countedStore, privateWindowAccess: true,
      verifyDatasetIdentity: true, readProviderDatasetInfo: true});
    await page.ready();
    loads = 0;
    for (let request = 1; request <= 2; request += 1) {
      const response = await page.send({type: 'firefox.options.get'});
      Assert.strictEqual(response.ok, true);
      Assert.strictEqual(response.result.providerUpdate.sourceUpdatedAt,
          Date.parse(artifact.envelope.generatedAt));
      Assert.strictEqual(loads, request, 'displaying source date must not add a second artifact verification');
    }
    backend.artifacts.clear();
    const missing = await page.send({type: 'firefox.options.get'});
    Assert.strictEqual(missing.ok, true);
    Assert.strictEqual(missing.result.capabilities.providerDatasetAvailable, false);
    Assert.strictEqual(loads, 3, 'historical source date must never bypass a corrupt/missing artifact');
    const historical = await page.providerUpdateOptions.readCurrentDatasetInfo();
    Assert.strictEqual(historical.sourceUpdatedAt, Date.parse(artifact.envelope.generatedAt));
    Assert.strictEqual(loads, 3);

  });

  it('keeps popup routes and diagnostics Effective while showing the latest queued Saved revision', async function() {
    let checks = 0;
    let available = true;
    const page = await unifiedFixture(true, {datasetIdentityAvailable: () => {
      checks += 1; return available;
    }});
    const request = {type: 'firefox.popup.get', tabUrl: 'https://sub.example.com/private?synthetic=1'};
    const saved = (await page.send({type: 'firefox.settings.get'})).result;
    saved.settings.rules.direct = ['sub.example.com'];
    saved.settings.ownProxies = [{id: 'one', enabled: true, type: 'HTTP',
      host: 'first.example', port: 8080, proxyDNS: false, failoverTimeoutSeconds: null,
      useAsDirectReplacement: false,
      credentials: {mode: 'SET', username: 'account-a', password: 'synthetic-secret'}}];
    Assert.strictEqual((await page.send({type: 'firefox.settings.replace',
      expectedRevision: 0, settings: saved.settings})).ok, true);
    Assert.strictEqual((await page.send({type: 'firefox.activation.apply', expectedRevision: 1})).ok, true);
    const before = (await page.send(request)).result;
    saved.settings.rules.direct = [];
    saved.settings.rules.proxy = ['sub.example.com'];
    saved.settings.ownProxies.push({id: 'two', enabled: true, type: 'HTTP',
      host: 'second.example', port: 8081, proxyDNS: false, failoverTimeoutSeconds: null,
      useAsDirectReplacement: false, credentials: {mode: 'NONE'}});
    const writes = page.proxySettingsCalls.set;
    const [save, response] = await Promise.all([
      page.send({type: 'firefox.settings.replace', expectedRevision: 1, settings: saved.settings}),
      page.send(request),
    ]);
    Assert.strictEqual(save.ok, true);
    Assert.strictEqual(response.ok, true);
    Assert.deepStrictEqual(response.result.site, before.site);
    Assert.strictEqual(response.result.site.route.mode, 'DIRECT');
    Assert.strictEqual(response.result.savedRoute.mode, 'PROXY');
    Assert.strictEqual(response.result.savedRoute.pattern, 'sub.example.com');
    Assert.deepStrictEqual(response.result.configuration, Object.assign({}, before.configuration, {
      savedRevision: 2, pending: true, pendingCategories: ['siteRules', 'proxyConnections'],
    }));
    Assert.strictEqual(response.result.operational.diagnostics.enabledProxyCount,
        before.operational.diagnostics.enabledProxyCount);
    for (const privateValue of ['synthetic', 'account-a', 'first.example', 'second.example']) {
      Assert.strictEqual(JSON.stringify(response).includes(privateValue), false);
    }
    checks = 0;
    Assert.strictEqual((await page.send(request)).ok, true);
    Assert.strictEqual(checks, 1, 'Saved and Effective share the same dataset identity');
    Assert.strictEqual(page.proxySettingsCalls.set, writes);
    Assert.strictEqual(page.proxySettingsCalls.clear, 0);
    available = false;
    checks = 0;
    Assert.deepStrictEqual(await page.send(request),
        {ok: false, error: {code: 'SETTINGS_STATE_UNAVAILABLE'}});
    Assert.strictEqual(checks, 1, 'the next request verifies the dataset again');
    available = true;
    Assert.strictEqual((await page.send({type: 'firefox.activation.apply', expectedRevision: 2})).ok, true);
    const applied = (await page.send(request)).result;
    Assert.strictEqual(applied.site.route.mode, 'PROXY');
    Assert.strictEqual(applied.site.revision, 2);
    Assert.strictEqual(applied.configuration.pending, false);
    Assert.strictEqual(applied.operational.diagnostics.enabledProxyCount,
        before.operational.diagnostics.enabledProxyCount + 1);
  });

  it('bundles Saved edits with Effective diagnostics after a queued Save without exposing passwords', async function() {
    let checks = 0;
    const page = await unifiedFixture(true, {datasetIdentityAvailable: () => {
      checks += 1; return true;
    }});
    const saved = (await page.send({type: 'firefox.settings.get'})).result;
    saved.settings.ownProxies = [{id: 'one', enabled: true, type: 'HTTP',
      host: 'first.example', port: 8080, proxyDNS: false, failoverTimeoutSeconds: null,
      useAsDirectReplacement: false,
      credentials: {mode: 'SET', username: 'account-a', password: 'synthetic-old-secret'}}];
    Assert.strictEqual((await page.send({type: 'firefox.settings.replace',
      expectedRevision: 0, settings: saved.settings})).ok, true);
    Assert.strictEqual((await page.send({type: 'firefox.activation.apply', expectedRevision: 1})).ok, true);
    const before = (await page.send({type: 'firefox.options.get'})).result;
    saved.settings.ownProxies[0].credentials.password = 'synthetic-new-secret';
    saved.settings.ownProxies.push({id: 'two', enabled: true, type: 'HTTP',
      host: 'second.example', port: 8081, proxyDNS: false, failoverTimeoutSeconds: null,
      useAsDirectReplacement: false, credentials: {mode: 'NONE'}});
    const writes = page.proxySettingsCalls.set;
    const [save, after] = await Promise.all([
      page.send({type: 'firefox.settings.replace', expectedRevision: 1, settings: saved.settings}),
      page.send({type: 'firefox.options.get'}),
    ]);
    Assert.strictEqual(save.ok, true);
    Assert.strictEqual(after.ok, true);
    Assert.strictEqual(after.result.settings.revision, 2);
    Assert.strictEqual(after.result.settings.settings.ownProxies.length, 2);
    Assert.deepStrictEqual(after.result.configuration, Object.assign({}, before.configuration, {
      savedRevision: 2, pending: true, pendingCategories: ['proxyConnections'],
    }));
    Assert.strictEqual(after.result.operational.diagnostics.configuredProxyCount,
        before.operational.diagnostics.configuredProxyCount);
    Assert.strictEqual(after.result.operational.diagnostics.enabledProxyCount,
        before.operational.diagnostics.enabledProxyCount);
    for (const secret of ['synthetic-old-secret', 'synthetic-new-secret']) {
      Assert.strictEqual(JSON.stringify(after).includes(secret), false);
    }
    Assert.deepStrictEqual(after.result.settings.settings.ownProxies[0].credentials,
        {mode: 'KEEP', username: 'account-a'});
    checks = 0;
    Assert.strictEqual((await page.send({type: 'firefox.options.get'})).ok, true);
    Assert.strictEqual(checks, 1, 'Saved and Effective share the same dataset identity');
    Assert.strictEqual(page.proxySettingsCalls.set, writes);
    Assert.strictEqual(page.proxySettingsCalls.clear, 0);
  });

  it('keeps Effective routing and request-bound credentials through quota failures during Apply', async function() {
    const page = await unifiedFixture();
    const {settings} = (await page.send({type: 'firefox.settings.get'})).result;
    settings.rules.proxy = ['site.example'];
    settings.ownProxies = [{id: 'one', enabled: true, type: 'HTTP', host: 'proxy.example', port: 8080,
      proxyDNS: false, failoverTimeoutSeconds: null, useAsDirectReplacement: false,
      credentials: {mode: 'SET', username: 'test-account', password: 'prior-password'}}];
    const save = (expectedRevision) => page.send({type: 'firefox.settings.replace', expectedRevision, settings});
    const apply = (expectedRevision) => page.send({type: 'firefox.activation.apply', expectedRevision});
    const configuration = async () => (await page.send({type: 'firefox.configuration.get'})).result;
    const authenticate = (requestId) => {
      const request = {requestId, url: 'https://site.example/'};
      const proxyInfo = {type: 'http', host: 'proxy.example', port: 8080};
      const proxies = page.networkListeners.proxy.listener(request);
      Assert.strictEqual(proxies[0].host, proxyInfo.host);
      const before = page.networkListeners.before.listener(Object.assign({}, request, {proxyInfo}));
      Assert.strictEqual(before.cancel, false);
      return page.networkListeners.auth.listener(Object.assign({}, request, {
        isProxy: true, challenger: {host: proxyInfo.host, port: proxyInfo.port},
      })).authCredentials.password;
    };

    Assert.strictEqual((await save(0)).ok, true);
    Assert.strictEqual((await apply(1)).ok, true);
    const before = await configuration();
    const floorWrites = page.proxySettingsCalls.set;
    settings.ownProxies[0].credentials.password = 'candidate-password';
    Assert.strictEqual((await save(1)).ok, true);
    const set = page.storage.area.set;
    const failureKeys = [ProductConfig.GENERATIONS_STORAGE_KEY, OffState.STORAGE_KEY];
    for (const [index, failureKey] of failureKeys.entries()) {
      page.storage.area.set = async (patch) => {
        if (Object.hasOwn(patch, failureKey)) {
          throw Object.assign(new Error('Synthetic quota failure'), {name: 'QuotaExceededError'});
        }
        return set(patch);
      };
      Assert.deepStrictEqual(await apply(2), {ok: false, error: {code: 'RULE_STORAGE_FAILED'}});
      const after = await configuration();
      Assert.strictEqual(after.active, true);
      Assert.strictEqual(after.effectiveId, before.effectiveId);
      Assert.strictEqual(after.savedRevision, 2);
      Assert.strictEqual(after.pending, true);
      Assert.strictEqual(authenticate(String(index + 1)), 'prior-password');
      Assert.strictEqual(page.proxySettingsCalls.set, floorWrites);
      Assert.strictEqual(page.proxySettingsCalls.clear, 0);
    }
    page.storage.area.set = set;
    Assert.strictEqual((await apply(2)).ok, true);
    Assert.strictEqual(authenticate('3'), 'candidate-password');
  });

  it('uses the single named Effective proxy and preserves request credentials across Apply',
      async function() {
        const page = await unifiedFixture();
        const target = 'https://chosen.example/';
        const initial = (await page.send({type: 'firefox.settings.get'})).result.settings;
        initial.source = 'manual';
        initial.rules.proxy = ['chosen.example'];
        initial.ownProxies = ['alpha', 'beta'].map((id, index) => ({
          id, enabled: true, type: 'HTTP', host: id + '.proxy.example', port: 8100 + index,
          proxyDNS: false, failoverTimeoutSeconds: null, useAsDirectReplacement: false,
          credentials: {mode: 'SET', username: id + '-account', password: id + '-password'},
        }));
        initial.rulePolicy = {
          profiles: initial.ownProxies.map(({id, type, host, port}) =>
            ({id, name: id + ' connection', kind: 'own', type, host, port})),
          assignments: [{pattern: 'chosen.example', profileId: 'alpha'}],
          groups: [],
        };
        const save = (expectedRevision, settings) =>
          page.send({type: 'firefox.settings.replace', expectedRevision, settings});
        const apply = (expectedRevision) =>
          page.send({type: 'firefox.activation.apply', expectedRevision});
        const popup = async () => {
          const response = await page.send({type: 'firefox.popup.get', tabUrl: target});
          Assert.strictEqual(response.ok, true);
          return response.result;
        };
        const authorize = (requestId, expectedId) => {
          const request = {requestId, url: target};
          const proxies = page.networkListeners.proxy.listener(request);
          Assert.strictEqual(proxies.length, 2);
          Assert.strictEqual(proxies[0].host, expectedId + '.proxy.example');
          Assert.strictEqual(proxies[1], null);
          const proxyInfo = proxies[0];
          const before = page.networkListeners.before.listener(
              Object.assign({}, request, {proxyInfo}),
          );
          Assert.strictEqual(before.cancel, false);
          return () => page.networkListeners.auth.listener(Object.assign({}, request, {
            isProxy: true, challenger: {host: proxyInfo.host, port: proxyInfo.port},
          })).authCredentials.password;
        };

        Assert.strictEqual((await save(0, initial)).ok, true);
        Assert.strictEqual(Object.hasOwn(await popup(), 'effectiveProfileName'), false);
        Assert.strictEqual((await apply(1)).ok, true);
        Assert.strictEqual((await popup()).effectiveProfileName, 'alpha connection');
        const authenticateOld = authorize('named-in-flight', 'alpha');
        const {settings} = (await page.send({type: 'firefox.settings.get'})).result;
        settings.rulePolicy.assignments[0].profileId = 'beta';
        Assert.strictEqual((await save(1, settings)).ok, true);
        const pending = await popup();
        Assert.strictEqual(pending.effectiveProfileName, 'alpha connection');
        Assert.strictEqual(pending.savedProfileName, 'beta connection');
        Assert.strictEqual(pending.savedRoute.mode, 'PROXY');
        Assert.deepStrictEqual(pending.configuration.pendingCategories, ['siteRules']);
        Assert.strictEqual(authorize('named-pending', 'alpha')(), 'alpha-password');

        const bootStorage = makeStorage();
        Object.assign(bootStorage.values, structuredClone(page.storage.values));
        const recovered = startEventPage({
          storage: bootStorage,
          datasetStore: page.datasetStore,
          privateWindowAccess: true,
          liveProxySettings: {
            levelOfControl: 'controlled_by_this_extension',
            value: bootStorage.values[OffState.STORAGE_KEY].floorIdentity,
          },
        });
        const recoveredPopup = await recovered.send({type: 'firefox.popup.get', tabUrl: target});
        Assert.strictEqual(recoveredPopup.result.effectiveProfileName, 'alpha connection');
        Assert.strictEqual(recoveredPopup.result.configuration.pending, true);

        settings.ownProxies = settings.ownProxies.filter(({id}) => id !== 'beta');
        Assert.deepStrictEqual(await save(2, settings),
            {ok: false, error: {code: 'RULE_PROFILE_REQUIRED'}});
        Assert.strictEqual((await apply(2)).ok, true);
        Assert.strictEqual((await popup()).effectiveProfileName, 'beta connection');
        Assert.strictEqual(authenticateOld(), 'alpha-password');
        Assert.strictEqual(authorize('named-new', 'beta')(), 'beta-password');

        const active = (await popup()).configuration;
        const saved = await page.send({type: 'firefox.site.apply', tabUrl: target,
          expectedRevision: active.savedRevision, expectedEffectiveId: active.effectiveId,
          mode: 'DIRECT', scope: 'HOST', applyAll: false});
        Assert.strictEqual(saved.result.applied, true);
        const after = (await page.send({type: 'firefox.settings.get'})).result.settings;
        Assert.deepStrictEqual(after.rulePolicy.assignments, []);
        Assert.strictEqual(after.rulePolicy.profiles.length, 2);
        Assert.strictEqual(Object.hasOwn(await popup(), 'effectiveProfileName'), false);
      });

  it('honors strict group order, explicit routes, the allowlist and private access',
      async function() {
        const page = await unifiedFixture();
        const {settings} = (await page.send({type: 'firefox.settings.get'})).result;
        settings.rules.direct = ['direct.group.example'];
        settings.rules.proxy = ['unassigned.group.example'];
        settings.rules.whitelist = ['*.group.example'];
        settings.ownProxies = ['first', 'second'].map((id, index) => ({
          id, enabled: true, type: 'HTTP', host: id + '.proxy.example', port: 9100 + index,
          proxyDNS: false, failoverTimeoutSeconds: null, useAsDirectReplacement: false,
          credentials: {mode: 'NONE'},
        }));
        settings.rulePolicy = {
          profiles: settings.ownProxies.map(({id, type, host, port}) =>
            ({id, name: id + ' connection', kind: 'own', type, host, port})),
          assignments: [],
          groups: [
            {id: 'paused', name: 'Paused group', enabled: false, profileId: 'first',
              domains: ['match.group.example']},
            {id: 'early', name: 'Earlier group', enabled: true, profileId: 'second',
              domains: ['*.group.example', 'excluded.example']},
            {id: 'late', name: 'Later group', enabled: true, profileId: 'first',
              domains: ['match.group.example']},
          ],
        };
        const save = (current) => current.send({type: 'firefox.settings.replace', expectedRevision: 0, settings});
        const apply = (current) => current.send({type: 'firefox.activation.apply', expectedRevision: 1});
        Assert.strictEqual((await save(page)).ok, true);
        Assert.strictEqual((await apply(page)).ok, true);
        const route = (host) => page.networkListeners.proxy.listener({
          requestId: host, url: 'https://' + host + '/',
        });
        const selected = route('match.group.example');
        Assert.strictEqual(selected.length, 2);
        Assert.strictEqual(selected[0].host, 'second.proxy.example');
        Assert.strictEqual(selected[1], null);
        Assert.strictEqual(route('direct.group.example'), null);
        Assert.strictEqual(route('excluded.example'), null);
        Assert.deepStrictEqual(Array.from(route('unassigned.group.example'), (proxy) =>
          proxy && proxy.host), ['first.proxy.example', 'second.proxy.example', null]);
        const target = {type: 'firefox.popup.get', tabUrl: 'https://match.group.example/'};
        const projected = (await page.send(target)).result;
        Assert.strictEqual(projected.effectiveProfileName, 'second connection');
        Assert.deepStrictEqual(projected.effectiveAssignment,
            {source: 'group', pattern: '*.group.example', groupName: 'Earlier group'});
        settings.rulePolicy.groups[1].enabled = false;
        Assert.strictEqual((await page.send({type: 'firefox.settings.replace',
          expectedRevision: 1, settings})).ok, true);
        const pending = (await page.send(target)).result;
        Assert.deepStrictEqual(pending.effectiveAssignment, projected.effectiveAssignment);
        Assert.deepStrictEqual(pending.savedAssignment,
            {source: 'group', pattern: 'match.group.example', groupName: 'Later group'});
        Assert.strictEqual(pending.profileRemoved, undefined);
        settings.rulePolicy.groups[1].enabled = true;

        const denied = await unifiedFixture(false);
        Assert.strictEqual((await save(denied)).ok, true);
        Assert.deepStrictEqual(await apply(denied),
            {ok: false, error: {code: 'PRIVATE_ACCESS_REQUIRED'}});
        const deniedPopup = (await denied.send(target)).result;
        Assert.strictEqual(deniedPopup.configuration.active, false);
        Assert.strictEqual(Object.hasOwn(deniedPopup, 'effectiveProfileName'), false);
      });

  it('reports an incompatible imported policy before changing Saved', async function() {
    const page = await unifiedFixture();
    const before = (await page.send({type: 'firefox.settings.get'})).result;
    const backup = Transfer.fromSettings(before.settings);
    const warp = backup.proxies.find((proxy) => proxy.kind === 'warp');
    const selected = Object.assign({}, warp, {name: 'warp-active', enabled: true});
    const disabled = Object.assign({}, warp, {name: 'warp-paused', enabled: false,
      port: selected.port + 1});
    // The portable configuration can independently enable WARP candidates.
    // Firefox exposes a shared switch, so it cannot retain this named binding.
    backup.proxies = [selected, disabled];
    backup.rulePolicy = {
      profiles: [{id: 'strict-warp', name: 'Strict warp', kind: 'warp', type: selected.type,
        host: selected.host, port: selected.port}],
      assignments: [],
      groups: [{id: 'group', name: 'Strict group', enabled: true,
        profileId: 'strict-warp', domains: ['group.example']}],
    };
    const metadata = {exportedAt: '2026-01-01T00:00:00.000Z',
      browser: {family: 'chromium', version: '148'}, extensionVersion: '1.2.1', locale: 'en', platform: 'linux'};
    const text = TransferFormat.stringifyExport(TransferFormat.create(backup, metadata));
    const error = {ok: false, error: {code: 'TRANSFER_POLICY_UNSUPPORTED'}};
    Assert.deepStrictEqual(await page.send({type: 'firefox.transfer.preview', text}), error);
    Assert.deepStrictEqual(await page.send({type: 'firefox.transfer.import', text,
      expectedRevision: before.revision}), error);
    Assert.deepStrictEqual((await page.send({type: 'firefox.settings.get'})).result, before);
  });

  it('previews and imports with the same rule budget without mutating Saved on rejection', async function() {
    const page = await unifiedFixture();
    const before = (await page.send({type: 'firefox.settings.get'})).result;
    const writes = page.storage.writes.length;
    const backup = Transfer.fromSettings(before.settings);
    backup.routes = Array.from({length: RuleBudget.MAX_RULES}, (_, index) =>
      ({host: `site-${index}.example`, scope: 'host', mode: 'direct', enabled: true}));
    backup.allowlist = [{host: 'final.example', scope: 'host', enabled: true}];
    const metadata = {exportedAt: '2026-01-01T00:00:00.000Z',
      browser: {family: 'firefox', version: '148'}, extensionVersion: '1.2.1', locale: 'en', platform: 'linux'};
    const text = TransferFormat.stringifyExport(TransferFormat.create(backup, metadata));

    const error = {ok: false, error: {code: 'RULE_COUNT_LIMIT'}};
    Assert.deepStrictEqual(await page.send({type: 'firefox.transfer.preview', text}), error);
    Assert.deepStrictEqual(await page.send({type: 'firefox.transfer.import', text,
      expectedRevision: before.revision}), error);
    Assert.deepStrictEqual((await page.send({type: 'firefox.settings.get'})).result, before);
    Assert.strictEqual(page.storage.writes.length, writes);
  }).timeout(10000);

  it('notifies Options at external Apply start and after success or permission failure, without state payloads', async function() {
    for (const allowed of [true, false]) {
      const page = await unifiedFixture(allowed);
      const notifications = [];
      page.context.browser.runtime.sendMessage = async (message) => {
        notifications.push({message: JSON.parse(JSON.stringify(message)),
          applying: (await page.send({type: 'firefox.configuration.get'})).result.applying});
      };
      const result = await page.send({type: 'firefox.activation.apply', expectedRevision: 0});
      Assert.strictEqual(result.ok, allowed);
      // Delivery is intentionally not awaited by routing; drain it deterministically.
      await page.send({type: 'firefox.configuration.get'});
      Assert.deepStrictEqual(notifications.map((entry) => entry.message), [
        {type: 'firefox.status.changed'}, {type: 'firefox.status.changed'},
      ]);
      Assert.strictEqual(notifications.at(-1).applying, false);
    }
  });

  it('does not fail activation when no Options notification receiver exists', async function() {
    const page = await unifiedFixture();
    page.context.browser.runtime.sendMessage = () => Promise.reject(new Error('No receiver'));
    Assert.strictEqual((await page.send({type: 'firefox.activation.apply', expectedRevision: 0})).ok, true);
  });

  it('exports safe Saved and Effective summaries without promoting pending Firefox settings', async function() {
    const page = await unifiedFixture();
    Assert.strictEqual((await page.send({type: 'firefox.activation.apply', expectedRevision: 0})).ok, true);
    const beforeStatus = (await page.send({type: 'firefox.configuration.get'})).result;
    const saved = (await page.send({type: 'firefox.settings.get'})).result;
    saved.settings.source = 'manual';
    saved.settings.flags.useProviderProxies = false;
    saved.settings.flags.noDirect = true;
    saved.settings.rules.direct = ['private.example'];
    Assert.strictEqual((await page.send({type: 'firefox.settings.replace',
      expectedRevision: saved.revision, settings: saved.settings})).ok, true);
    const writes = page.proxySettingsCalls.set;
    page.context.fetch = () => {
      throw new Error('Support export must not fetch');
    };

    const response = await page.send({type: 'firefox.transfer.export', support: true});
    Assert.strictEqual(response.ok, true);
    const report = response.result;
    Assert.strictEqual(report.diagnostics.pending, true);
    Assert.strictEqual(report.diagnostics.settings.saved.source, 'manual');
    Assert.strictEqual(report.diagnostics.settings.saved.providerProxies, false);
    Assert.strictEqual(report.diagnostics.settings.saved.noDirect, true);
    Assert.strictEqual(report.diagnostics.settings.effective.source, 'anticensority');
    Assert.strictEqual(report.diagnostics.settings.effective.providerProxies, true);
    Assert.strictEqual(report.diagnostics.settings.effective.noDirect, false);
    Assert.doesNotMatch(JSON.stringify(report), /private|password|ownProxies"|savedRevision|effectiveId/);
    Assert.strictEqual(page.proxySettingsCalls.set, writes);
    Assert.strictEqual((await page.send({type: 'firefox.configuration.get'})).result.effectiveId,
        beforeStatus.effectiveId);

    Assert.strictEqual((await page.send({type: 'firefox.activation.clear'})).ok, true);
    const off = (await page.send({type: 'firefox.transfer.export', support: true})).result;
    Assert.strictEqual(off.diagnostics.active, false);
    Assert.strictEqual(off.diagnostics.settings.effective, null);
    Assert.strictEqual(off.diagnostics.settings.saved.source, 'manual');
  });

  it('compares valid backups against literal historical names without changing active routes', async function() {
    const page = await unifiedFixture();
    const settings = (await page.send({type: 'firefox.settings.get'})).result.settings;
    const valid = (await page.send({type: 'firefox.transfer.export'})).result;
    settings.rules.proxy = ['пример.рф', 'bad..test'];
    const save = await page.send({type: 'firefox.settings.replace', expectedRevision: 0, settings});
    Assert.equal(save.ok, true);
    const rejected = await page.send({type: 'firefox.transfer.export'});
    Assert.equal(rejected.error.code, 'TRANSFER_SAVED_RULE_INVALID');
    valid.configuration.routes = [{host: 'xn--e1afmkfd.xn--p1ai', scope: 'host', mode: 'proxy', enabled: true}];
    const text = JSON.stringify(valid);
    const preview = await page.send({type: 'firefox.transfer.preview', text});
    Assert.equal(preview.ok, true);
    Assert.equal(preview.result.summary.rulesChanged, 3);
    Assert.equal(preview.result.summary.routingChanged, false);
    const imported = await page.send({type: 'firefox.transfer.import', text, expectedRevision: 1});
    Assert.equal(imported.ok, true);
    Assert.equal(page.proxySettingsCalls.set, 0);
    const saved = (await page.send({type: 'firefox.settings.get'})).result;
    Assert.deepEqual(saved.settings.rules.proxy, ['xn--e1afmkfd.xn--p1ai']);
  });

  it('imports inactive settings without activation, provider fetches or accepting stale revisions', async function() {
    const page = await unifiedFixture();
    const exported = (await page.send({type: 'firefox.transfer.export'})).result;
    page.context.fetch = () => {
      throw new Error('Import must not fetch');
    };
    const before = (await page.send({type: 'firefox.configuration.get'})).result;
    const text = JSON.stringify(exported);
    const preview = (await page.send({type: 'firefox.transfer.preview', text})).result;
    Assert.strictEqual(preview.expectedRevision, before.savedRevision);
    const imported = await page.send({type: 'firefox.transfer.import', text, expectedRevision: before.savedRevision});
    Assert.strictEqual(imported.ok, true);
    Assert.strictEqual(imported.result.savedRevision, before.savedRevision + 1);
    Assert.strictEqual((await page.send({type: 'firefox.configuration.get'})).result.active, false);
    Assert.strictEqual(page.proxySettingsCalls.set, 0);
    const conflict = await page.send({type: 'firefox.transfer.import', text, expectedRevision: before.savedRevision});
    Assert.strictEqual(conflict.error.code, 'SETTINGS_REVISION_CONFLICT');
    const support = (await page.send({type: 'firefox.transfer.export', support: true})).result;
    Assert.strictEqual(support.configuration, null);
    Assert.strictEqual(support.metadata.browser.family, 'firefox');
    const rejected = await page.send({type: 'firefox.transfer.preview', text: JSON.stringify(support)});
    Assert.strictEqual(rejected.error.code, 'TRANSFER_NO_CONFIGURATION');
  });

  it('imports over pending settings while active without changing Effective; explicit Apply promotes', async function() {
    const page = await unifiedFixture();
    Assert.strictEqual((await page.send({type: 'firefox.activation.apply', expectedRevision: 0})).ok, true);
    const before = (await page.send({type: 'firefox.configuration.get'})).result;
    const exported = (await page.send({type: 'firefox.transfer.export'})).result;
    exported.configuration.routes.push({host: 'imported.example', scope: 'domain', mode: 'direct', enabled: true});
    exported.diagnostics = {active: false, pending: false,
      pendingCategories: [], sourceAvailable: false};
    const writes = page.proxySettingsCalls.set;
    page.context.fetch = () => {
      throw new Error('Import must not fetch');
    };
    let expectedRevision = before.savedRevision;
    for (let i = 0; i < 2; i++) {
      const imported = await page.send({type: 'firefox.transfer.import', text: JSON.stringify(exported), expectedRevision});
      Assert.strictEqual(imported.ok, true);
      expectedRevision = imported.result.savedRevision;
      const status = (await page.send({type: 'firefox.configuration.get'})).result;
      Assert.strictEqual(status.active, true);
      Assert.strictEqual(status.pending, true);
      Assert.strictEqual(status.effectiveId, before.effectiveId);
    }
    Assert.strictEqual(page.proxySettingsCalls.set, writes);
    Assert.strictEqual(page.proxySettingsCalls.clear, 0);
    Assert.strictEqual((await page.send({type: 'firefox.activation.apply', expectedRevision})).ok, true);
    Assert.strictEqual((await page.send({type: 'firefox.configuration.get'})).result.pending, false);
  });

  it('treats absent and canonical empty credentials as the same pending state', async function() {
    const fresh = await unifiedFixture();
    Assert.strictEqual(
        Object.hasOwn(fresh.storage.values, ProductConfig.CREDENTIALS_STORAGE_KEY),
        false,
    );
    Assert.strictEqual((await fresh.send({
      type: 'firefox.activation.apply', expectedRevision: 0,
    })).ok, true);
    const effectiveRecords = fresh.storage.values[
        ProductConfig.GENERATIONS_STORAGE_KEY].records;
    Assert.strictEqual(
        Object.hasOwn(effectiveRecords[0], ProductConfig.CREDENTIALS_STORAGE_KEY),
        false,
    );
    const freshSaved = (await fresh.send({type: 'firefox.settings.get'})).result;
    freshSaved.settings.rules.direct.push('news.example');
    Assert.strictEqual((await fresh.send({
      type: 'firefox.settings.replace',
      expectedRevision: freshSaved.revision,
      settings: freshSaved.settings,
    })).ok, true);
    Assert.strictEqual(
        fresh.storage.values[ProductConfig.CREDENTIALS_STORAGE_KEY].entries.length,
        0,
    );
    Assert.deepStrictEqual(
        (await fresh.send({type: 'firefox.configuration.get'})).result.pendingCategories,
        ['siteRules'],
    );

    const reverse = await unifiedFixture();
    const first = (await reverse.send({type: 'firefox.settings.get'})).result;
    first.settings.rules.direct.push('first.example');
    Assert.strictEqual((await reverse.send({
      type: 'firefox.settings.replace',
      expectedRevision: first.revision,
      settings: first.settings,
    })).ok, true);
    Assert.strictEqual((await reverse.send({
      type: 'firefox.activation.apply', expectedRevision: 1,
    })).ok, true);
    const second = (await reverse.send({type: 'firefox.settings.get'})).result;
    second.settings.rules.direct.push('second.example');
    Assert.strictEqual((await reverse.send({
      type: 'firefox.settings.replace',
      expectedRevision: second.revision,
      settings: second.settings,
    })).ok, true);
    Assert.deepStrictEqual(
        (await reverse.send({type: 'firefox.configuration.get'})).result.pendingCategories,
        ['siteRules'],
    );
    await reverse.storage.area.remove(ProductConfig.CREDENTIALS_STORAGE_KEY);
    Assert.deepStrictEqual(
        (await reverse.send({type: 'firefox.configuration.get'})).result.pendingCategories,
        ['siteRules'],
    );
  });

  it('reports real proxy and credential changes in the pending summary', async function() {
    const ownProxy = (id, host, credentials) => ({
      id,
      enabled: true,
      type: 'HTTP',
      host,
      port: 8080,
      proxyDNS: false,
      failoverTimeoutSeconds: null,
      useAsDirectReplacement: false,
      credentials,
    });
    const activate = async (proxies) => {
      const page = await unifiedFixture();
      const saved = (await page.send({type: 'firefox.settings.get'})).result;
      saved.settings.ownProxies = proxies;
      Assert.strictEqual((await page.send({
        type: 'firefox.settings.replace',
        expectedRevision: saved.revision,
        settings: saved.settings,
      })).ok, true);
      Assert.strictEqual((await page.send({
        type: 'firefox.activation.apply', expectedRevision: 1,
      })).ok, true);
      return page;
    };
    const saveAndReadCategories = async (page, change) => {
      const saved = (await page.send({type: 'firefox.settings.get'})).result;
      change(saved.settings);
      Assert.strictEqual((await page.send({
        type: 'firefox.settings.replace',
        expectedRevision: saved.revision,
        settings: saved.settings,
      })).ok, true);
      return (await page.send({
        type: 'firefox.configuration.get',
      })).result.pendingCategories;
    };
    const none = () => ({mode: 'NONE'});
    const secret = (username, password) => ({mode: 'SET', username, password});

    const endpoint = await activate([ownProxy('one', 'first.example', none())]);
    Assert.deepStrictEqual(await saveAndReadCategories(endpoint, (settings) => {
      settings.ownProxies[0].host = 'second.example';
    }), ['proxyConnections']);

    const added = await activate([ownProxy('one', 'first.example', none())]);
    Assert.deepStrictEqual(await saveAndReadCategories(added, (settings) => {
      settings.ownProxies[0].credentials = secret('account-a', 'token-a');
    }), ['proxyConnections']);

    const removed = await activate([
      ownProxy('one', 'first.example', secret('account-a', 'token-a')),
    ]);
    Assert.deepStrictEqual(await saveAndReadCategories(removed, (settings) => {
      settings.ownProxies[0].credentials = none();
    }), ['proxyConnections']);

    const username = await activate([
      ownProxy('one', 'first.example', secret('account-a', 'token-a')),
    ]);
    Assert.deepStrictEqual(await saveAndReadCategories(username, (settings) => {
      settings.ownProxies[0].credentials = secret('account-b', 'token-a');
    }), ['proxyConnections']);

    const password = await activate([
      ownProxy('one', 'first.example', secret('account-a', 'token-a')),
    ]);
    Assert.deepStrictEqual(await saveAndReadCategories(password, (settings) => {
      settings.ownProxies[0].credentials = secret('account-a', 'token-b');
    }), ['proxyConnections']);

    const rebound = await activate([
      ownProxy('one', 'first.example', secret('account-a', 'token-a')),
      ownProxy('two', 'second.example', none()),
    ]);
    Assert.deepStrictEqual(await saveAndReadCategories(rebound, (settings) => {
      settings.ownProxies[0].credentials = none();
      settings.ownProxies[1].credentials = secret('account-a', 'token-a');
    }), ['proxyConnections']);
  });

  it('keeps independent pending summary categories when semantic areas change', async function() {
    const page = await unifiedFixture();
    const initial = (await page.send({type: 'firefox.settings.get'})).result;
    initial.settings.ownProxies = [{
      id: 'one', enabled: true, type: 'HTTP', host: 'first.example', port: 8080,
      proxyDNS: false, failoverTimeoutSeconds: null, useAsDirectReplacement: false,
      credentials: {mode: 'NONE'},
    }];
    Assert.strictEqual((await page.send({
      type: 'firefox.settings.replace',
      expectedRevision: initial.revision,
      settings: initial.settings,
    })).ok, true);
    Assert.strictEqual((await page.send({
      type: 'firefox.activation.apply', expectedRevision: 1,
    })).ok, true);
    const saved = (await page.send({type: 'firefox.settings.get'})).result;
    saved.settings.rules.direct.push('news.example');
    saved.settings.ownProxies[0].host = 'second.example';
    saved.settings.flags.noDirect = true;
    Assert.strictEqual((await page.send({
      type: 'firefox.settings.replace',
      expectedRevision: saved.revision,
      settings: saved.settings,
    })).ok, true);
    Assert.deepStrictEqual(
        (await page.send({type: 'firefox.configuration.get'})).result.pendingCategories,
        ['siteRules', 'proxyConnections', 'routingSettings'],
    );
  });

  it('does not restore omitted credentials and rejects Apply until explicit re-entry', async function() {
    const page = await unifiedFixture();
    const saved = (await page.send({type: 'firefox.settings.get'})).result;
    saved.settings.ownProxies = [{id: 'private-profile', enabled: true, type: 'HTTP', host: 'proxy.example', port: 8080,
      proxyDNS: false, failoverTimeoutSeconds: null, useAsDirectReplacement: false,
      credentials: {mode: 'SET', username: 'account-private', password: 'password-private'}}];
    Assert.strictEqual((await page.send({type: 'firefox.settings.replace', expectedRevision: saved.revision,
      settings: saved.settings})).ok, true);
    Assert.strictEqual((await page.send({type: 'firefox.activation.apply', expectedRevision: 1})).ok, true);
    const before = (await page.send({type: 'firefox.configuration.get'})).result;
    const exported = (await page.send({type: 'firefox.transfer.export'})).result;
    Assert.doesNotMatch(JSON.stringify(exported), /account-private|password-private|private-profile/);
    Assert.deepStrictEqual(exported.credentials.missing, ['own-1']);
    Assert.strictEqual((await page.send({type: 'firefox.transfer.import', text: JSON.stringify(exported),
      expectedRevision: 1})).ok, true);
    const imported = (await page.send({type: 'firefox.settings.get'})).result;
    Assert.deepStrictEqual(imported.settings.ownProxies[0].credentials, {mode: 'MISSING'});
    const failed = await page.send({type: 'firefox.activation.apply', expectedRevision: imported.revision});
    Assert.strictEqual(failed.error.code, 'REQUIRED_CREDENTIAL_MISSING');
    const status = (await page.send({type: 'firefox.configuration.get'})).result;
    Assert.strictEqual(status.active, true);
    Assert.strictEqual(status.effectiveId, before.effectiveId);
    imported.settings.ownProxies[0].credentials = {mode: 'SET', username: 'new-user', password: 'new-secret'};
    const entered = await page.send({type: 'firefox.settings.replace', expectedRevision: imported.revision,
      settings: imported.settings});
    Assert.strictEqual(entered.ok, true);
    Assert.strictEqual((await page.send({type: 'firefox.activation.apply', expectedRevision: entered.result.revision})).ok, true);
    const support = (await page.send({type: 'firefox.transfer.export', support: true})).result;
    Assert.doesNotMatch(JSON.stringify(support), /proxy.example|new-user|new-secret|savedRevision|effectiveId/);
  });

  it('applies a pending Direct rule without replacing it with the untouched Effective route', async function() {
    const page = await unifiedFixture();
    const tabUrl = 'https://sub.example.com/';
    const send = async (message) => {
      const response = await page.send(message);
      Assert.strictEqual(response.ok, true, JSON.stringify(response.error));
      return response.result;
    };
    await send({type: 'firefox.activation.apply', expectedRevision: 0});
    const saved = await send({type: 'firefox.settings.get'});
    saved.settings.rules.direct = ['sub.example.com'];
    await send({type: 'firefox.settings.replace', expectedRevision: saved.revision, settings: saved.settings});
    const popup = Popup.createController({getActiveTabUrl: async () => tabUrl, rpc: {call: send}});
    Assert.strictEqual(await popup.refresh(), true);
    const before = popup.snapshot();
    Assert.strictEqual(before.site.route.mode, 'AUTO');
    Assert.strictEqual(before.configuration.pending, true);
    const stale = await page.send({type: 'firefox.activation.apply',
      expectedRevision: before.configuration.savedRevision, expectedEffectiveId: null});
    Assert.deepStrictEqual(stale.error, {code: 'SAVED_REVISION_CHANGED'});
    Assert.strictEqual(await popup.apply(before.site.route, true), true);
    const after = popup.snapshot();
    Assert.strictEqual(after.site.route.mode, 'DIRECT');
    Assert.strictEqual(after.configuration.pending, false);
    Assert.strictEqual(after.configuration.savedRevision, before.configuration.savedRevision);
    Assert.deepStrictEqual((await send({type: 'firefox.settings.get'})).settings.rules.direct, ['sub.example.com']);
  });

  it('binds popup health to the checked origin and Effective configuration only', async function() {
    const probes = [];
    const page = await unifiedFixture(true, {fetch: async (url) => {
      probes.push(url);
      if (url === 'https://other.example') throw new Error('controlled outage');
      return {status: 200};
    }});
    const rpc = async (type, options = {}) => {
      const value = await page.send(Object.assign({type}, options));
      Assert.ok(value.ok, type);
      return value.result;
    };
    const first = 'https://audit.example';
    const second = 'https://other.example';
    const read = async (tabUrl) => (await rpc('firefox.popup.get', {tabUrl})).operational.health;
    const check = (tabUrl) => rpc('firefox.health.check', {tabUrl});
    const {settings} = await rpc('firefox.settings.get');
    settings.source = 'manual';
    settings.rules.proxy = ['audit.example', 'other.example'];
    settings.localTor.useForProxyRules = true;
    await rpc('firefox.settings.replace', {expectedRevision: 0, settings});
    await rpc('firefox.activation.apply', {expectedRevision: 1});
    Assert.strictEqual((await check(first + '/test?q=1')).status, 'OK');
    Assert.strictEqual((await read(first + ':443/elsewhere')).status, 'OK');
    const unknown = {status: 'UNKNOWN', code: null, checkedAt: null, candidateType: null};
    for (const url of [second, first + ':8443/', 'http://audit.example', 'about:blank']) {
      Assert.deepStrictEqual(await read(url), unknown);
    }
    Assert.deepStrictEqual(probes, [first]);
    Assert.strictEqual((await check(second)).status, 'ERROR');
    Assert.deepStrictEqual(await read(first), unknown);
    Assert.strictEqual((await read(second)).status, 'ERROR');
    Assert.strictEqual((await check(first)).status, 'OK');
    settings.rules.direct = ['saved.example'];
    await rpc('firefox.settings.replace', {expectedRevision: 1, settings});
    const cfg = await rpc('firefox.configuration.get');
    Assert.strictEqual(cfg.pending, true);
    Assert.strictEqual((await read(first)).status, 'OK');
    const applied = await rpc('firefox.site.apply', {
      tabUrl: 'https://new.example', mode: 'DIRECT', scope: 'HOST',
      expectedRevision: cfg.savedRevision, expectedEffectiveId: cfg.effectiveId, applyAll: true,
    });
    Assert.strictEqual(applied.applied, true);
    Assert.deepStrictEqual(await read(first), unknown);
    Assert.deepStrictEqual(probes, [first, second, first]);
    Assert.strictEqual((await check('file:///test')).code, 'HEALTH_TARGET_REQUIRED');
    Assert.deepStrictEqual(probes, [first, second, first]);
  });

  it('uses Saved proxy availability and detects rules on siblings for site drafts', async function() {
    const page = await unifiedFixture();
    const {settings} = (await page.send({type: 'firefox.settings.get'})).result;
    settings.source = 'manual';
    settings.rules.direct = ['other.example.org'];
    const save = async (expectedRevision) => {
      const result = await page.send({type: 'firefox.settings.replace', expectedRevision, settings});
      Assert.ok(result.ok);
    };
    const apply = async (expectedRevision) => {
      Assert.ok((await page.send({type: 'firefox.activation.apply', expectedRevision})).ok);
    };
    const popup = async () => (await page.send({type: 'firefox.popup.get',
      tabUrl: 'https://current.example.org/'})).result.site;
    await save(0);
    await apply(1);
    Assert.strictEqual((await popup()).patterns.domainHasRules, true);
    Assert.strictEqual((await popup()).proxyCandidateAvailable, false);
    settings.localTor.useForProxyRules = true;
    await save(1);
    Assert.strictEqual((await popup()).proxyCandidateAvailable, true);
    await apply(2);
    settings.localTor.useForProxyRules = false;
    await save(2);
    Assert.strictEqual((await popup()).proxyCandidateAvailable, false);
  });

  it('rejects a portable all-sites wildcard without changing Saved', async function() {
    const page = await unifiedFixture();
    const data = (await page.send({type: 'firefox.transfer.export', support: false})).result;
    data.configuration.routes.push({host: '*', scope: 'pattern', mode: 'direct', enabled: true});
    const text = JSON.stringify(data);
    const check = await page.send({type: 'firefox.transfer.preview', text});
    Assert.strictEqual(check.error.code, 'TRANSFER_GLOBAL_UNSUPPORTED');
    Assert.strictEqual((await page.send({type: 'firefox.settings.get'})).result.revision, 0);
  });

  it('composes popup Save + exact Apply, protects pending settings and rejects stale confirmation', async function() {

    const page = await unifiedFixture();
    const status = async () => (await page.send({type: 'firefox.configuration.get'})).result;
    const siteApply = async (before, extra = {}) => page.send(Object.assign({
      type: 'firefox.site.apply', tabUrl: 'https://sub.example.com/',
      mode: 'DIRECT', scope: 'DOMAIN',
      expectedRevision: before.savedRevision,
      expectedEffectiveId: before.effectiveId, applyAll: false,
    }, extra));
    const off = await status();
    Assert.strictEqual(off.active, false);
    Assert.strictEqual((await siteApply(off)).result.applied, true);
    const active = await status();
    Assert.strictEqual(active.active, true);
    const saved = (await page.send({type: 'firefox.settings.get'})).result;
    saved.settings.flags.noDirect = true;
    Assert.strictEqual((await page.send({type: 'firefox.settings.replace',
      expectedRevision: saved.revision, settings: saved.settings})).ok, true);
    const pending = await status();
    Assert.strictEqual(pending.pending, true);
    Assert.strictEqual(pending.effectiveId, active.effectiveId);
    Assert.deepStrictEqual((await siteApply(pending)).error, {code: 'PENDING_CONFIRMATION_REQUIRED'});
    Assert.deepStrictEqual((await siteApply(active, {applyAll: true})).error, {code: 'SAVED_REVISION_CHANGED'});
    const confirmed = await siteApply(pending, {mode: 'AUTO', applyAll: true});
    Assert.strictEqual(confirmed.result.applied, true);
    const after = await status();
    Assert.strictEqual(after.pending, false);
    Assert.strictEqual(after.savedRevision, pending.savedRevision + 1);
    Assert.notStrictEqual(after.effectiveId, active.effectiveId);
    Assert.strictEqual(page.proxySettingsCalls.clear, 0);
    Assert.strictEqual(page.proxySettingsCalls.set, 1);
    Assert.strictEqual((await page.send({type: 'firefox.site.get', tabUrl: 'https://sub.example.com/'})).result.route.mode, 'AUTO');
    const popup = async () => (await page.send({type: 'firefox.popup.get',
      tabUrl: 'https://sub.example.com/'})).result;
    Assert.strictEqual((await popup()).routingData.active, true);
    const privateAccess = page.context.browser.extension.isAllowedIncognitoAccess;
    page.context.browser.extension.isAllowedIncognitoAccess = async () => false;
    const denied = await popup();
    Assert.strictEqual(denied.configuration.active, false);
    Assert.strictEqual(denied.routingData.active, false);
    page.context.browser.extension.isAllowedIncognitoAccess = privateAccess;
    // A live ownership loss must not wait for the asynchronous change event to
    // stop the UI from claiming Active or a safe failed-Apply outcome.
    page.context.browser.proxy.settings.get = async () => ({
      levelOfControl: 'controlled_by_other_extensions', value: {},
    });
    const lostPopup = await popup();
    Assert.strictEqual(lostPopup.routingData.active, false);
    const lost = lostPopup.configuration;
    Assert.strictEqual(lost.active, false);
    Assert.strictEqual(lost.blocked, true);
    Assert.strictEqual(lost.reason, 'CONTROL_LOSS');

  });

  const antizapretSample = [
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
  ].join('\n');

  it('lets Options, Save and Clear proceed during an Antizapret download', async function() {

    const backend = Helpers.memoryBackend();
    let onFetch;
    const fetchStarted = new Promise((resolve) => {
      onFetch = resolve;
    });
    let finishFetch;
    const network = new Promise((resolve) => {
      finishFetch = resolve;
    });
    let requests = 0;
    const page = await unifiedFixture(true, {
      antizapretBackend: backend,
      verifyDatasetIdentity: true,
      async fetch(url) {
        requests += 1;
        onFetch();
        await network;
        let done = false;
        return {url, status: 200, ok: true, redirected: false,
          headers: {get: () => null},
          body: {getReader: () => ({
            read() {
              if (done) return {done: true};
              done = true;
              return {done: false, value: new TextEncoder().encode(antizapretSample)};
            },
            cancel: async () => {},
          })}};
      },
    });
    const options = {type: 'firefox.options.get'};
    const download = {type: 'firefox.antizapret.fetch'};
    Assert.equal((await page.send({type: 'firefox.activation.apply', expectedRevision: 0})).ok, true);
    const pending = page.send(download);
    await fetchStarted;
    const duplicate = page.send(download);
    let importedHash;
    try {
      const current = (await page.send(options)).result;
      Assert.equal(current.configuration.active, true);
      current.settings.settings.source = 'manual';
      const saved = await page.send({type: 'firefox.settings.replace',
        expectedRevision: current.settings.revision, settings: current.settings.settings});
      Assert.equal(saved.ok, true);
      Assert.equal((await page.send({type: 'firefox.activation.clear'})).ok, true);
      Assert.equal((await page.send(options)).result.configuration.active, false);
      const imported = await page.send({type: 'firefox.antizapret.import',
        text: antizapretSample.replace('known.test', 'local-file.test')});
      Assert.deepEqual(imported, {ok: true, result: {code: 'staged'}});
      importedHash = (await backend.readPointers('antizapret-local')).activeArtifactSha256;
    } finally {
      finishFetch();
    }
    const superseded = {ok: true, result: {code: 'superseded'}};
    Assert.deepEqual(await pending, superseded);
    Assert.deepEqual(await duplicate, superseded);
    Assert.equal(requests, 1);
    Assert.equal((await backend.readPointers('antizapret-local')).activeArtifactSha256, importedHash);

    const limited = await page.send(download);
    Assert.equal(limited.result.code, 'cooldown');
    Assert.ok(limited.result.retryAfterSeconds > 0 && limited.result.retryAfterSeconds <= 60);
    Assert.equal(requests, 1);
    Assert.equal((await backend.readPointers('antizapret-local')).activeArtifactSha256, importedHash);
    Vm.runInContext('Date.now = () => new Date().getTime() + 60000', page.context);
    Assert.deepEqual(await page.send(download), {ok: true, result: {code: 'staged'}});
    Assert.equal(requests, 2);
    Assert.notEqual((await backend.readPointers('antizapret-local')).activeArtifactSha256, importedHash);
    const after = (await page.send(options)).result;
    Assert.equal(after.settings.settings.source, 'manual');
    Assert.equal(after.configuration.active, false);
    Assert.equal(page.proxySettingsCalls.set, 1);

  });

  it('keeps the Antizapret interval after HTTP failures and event-page recreation', async function() {
    let calls = 0;
    const fetch = async (url) => {
      calls++;
      return {url, status: 403, ok: false};
    };
    const download = {type: 'firefox.antizapret.fetch'};
    const opts = {fetch, antizapretBackend: Helpers.memoryBackend()};
    const page = await unifiedFixture(true, opts);
    Assert.equal((await page.send(download)).error.code, 'ANTIZAPRET_HTTP_403');
    const next = startEventPage(Object.assign({}, opts, {
      bootId: 'cooldown-restart', storage: page.storage, datasetStore: page.datasetStore,
    }));
    await next.ready();
    const denied = await next.send(download);
    Assert.equal(denied.result.code, 'cooldown');
    Assert.ok(denied.result.retryAfterSeconds > 0 && denied.result.retryAfterSeconds <= 60);
    Assert.equal((await next.send({type: 'firefox.antizapret.import',
      text: antizapretSample})).result.code, 'staged');
    Assert.equal((await next.send({type: 'firefox.provider.source.check',
      source: 'antizapret-local'})).result.code, 'ready');
    Assert.equal(calls, 1);
    Assert.equal(next.proxySettingsCalls.set, 0);
    Vm.runInContext('Date.now = () => new Date().getTime() + 60000', next.context);
    Assert.equal((await next.send(download)).error.code, 'ANTIZAPRET_HTTP_403');
    Assert.equal(calls, 2);
  });

  it('does not contact Antizapret when the reservation cannot be stored', async function() {
    let calls = 0;
    const page = await unifiedFixture(true, {async fetch() {
      calls++;
    }});
    const save = page.storage.area.set;
    page.storage.area.set = async (patch) => {
      if ('antizapretPacAttempt' in patch) throw new Error('test write error');
      return save(patch);
    };
    const reply = await page.send({type: 'firefox.antizapret.fetch'});
    Assert.equal(reply.ok, false);
    Assert.equal(calls, 0);
  });

  it('staging Antizapret rules rejects stale Apply and protects unrelated popup edits', async function() {
    const antizapretBackend = Helpers.memoryBackend();
    const page = await unifiedFixture(true, {antizapretBackend, verifyDatasetIdentity: true});
    const stage = (text) => page.send({type: 'firefox.antizapret.import', text});
    const apply = (expectedRevision) => page.send({type: 'firefox.activation.apply', expectedRevision});
    const status = async () => (await page.send({type: 'firefox.configuration.get'})).result;
    const effectiveHash = () =>
      page.storage.values[OffState.STORAGE_KEY].datasetIdentity.artifactSha256;

    Assert.strictEqual((await stage(antizapretSample)).ok, true);
    const saved = (await page.send({type: 'firefox.settings.get'})).result;
    saved.settings.source = 'antizapret-local';
    saved.settings.ownProxies = [{
      id: 'one', enabled: true, type: 'HTTP', host: 'proxy.example', port: 8080,
      proxyDNS: false, failoverTimeoutSeconds: null, useAsDirectReplacement: false,
      credentials: {mode: 'NONE'},
    }];
    const updated = await page.send({type: 'firefox.settings.replace',
      expectedRevision: saved.revision, settings: saved.settings});
    Assert.strictEqual(updated.ok, true);
    Assert.strictEqual((await apply(updated.result.revision)).ok, true);
    const active = await status();
    const activeHash = effectiveHash();
    const popup = await page.send({type: 'firefox.popup.get', tabUrl: 'https://known.test/'});
    Assert.strictEqual(popup.result.routingData.source, 'antizapret-local');
    Assert.strictEqual(popup.result.routingData.canCheck, false);

    const updatedSample = antizapretSample.replace('known.test', 'different.test');
    Assert.strictEqual((await stage(updatedSample)).ok, true);
    const stagedHash = (await antizapretBackend.readPointers('antizapret-local')).activeArtifactSha256;
    const pending = await status();
    Assert.notStrictEqual(stagedHash, activeHash);
    Assert.strictEqual(pending.savedRevision, active.savedRevision + 1);
    Assert.strictEqual(pending.pending, true);
    Assert.strictEqual(pending.effectiveId, active.effectiveId);
    Assert.deepStrictEqual((await apply(active.savedRevision)).error, {code: 'SAVED_REVISION_CHANGED'});
    const siteEdit = await page.send({
      type: 'firefox.site.apply', tabUrl: 'https://unrelated.example/',
      expectedRevision: pending.savedRevision, expectedEffectiveId: pending.effectiveId,
      mode: 'DIRECT', scope: 'HOST', applyAll: false,
    });
    Assert.deepStrictEqual(siteEdit.error, {code: 'PENDING_CONFIRMATION_REQUIRED'});
    Assert.strictEqual(effectiveHash(), activeHash);
    Assert.strictEqual((await apply(pending.savedRevision)).ok, true);
    Assert.strictEqual(effectiveHash(), stagedHash);
  });

  it('keeps a failed permission check distinct from denial in configuration status', async function() {
    const page = await unifiedFixture();
    const settings = page.context.browser;
    settings.extension.isAllowedIncognitoAccess = async () => {
      throw new Error('test');
    };
    for (const message of [{type: 'firefox.popup.get', tabUrl: 'https://example.com/'},
      {type: 'firefox.options.get'}]) {
      const result = await page.send(message);
      Assert.strictEqual(result.ok, true, result.error && result.error.code);
      Assert.strictEqual(result.result.capabilities.privateWindowAccess, 'UNKNOWN');
      Assert.strictEqual(result.result.configuration.blocked, true);
      Assert.strictEqual(result.result.configuration.reason, 'PRIVATE_ACCESS_CHECK_FAILED');
    }
    settings.extension.isAllowedIncognitoAccess = async () => false;
    const denied = await page.send({type: 'firefox.configuration.get'});
    Assert.strictEqual(denied.result.reason, 'PRIVATE_ACCESS_REQUIRED');
    Assert.strictEqual(page.proxySettingsCalls.set, 0);
  });

  it('reports a confirmed site save if both activation and the following status read fail', async function() {
    const page = await unifiedFixture();
    const before = (await page.send({type: 'firefox.configuration.get'})).result;
    const api = page.context.browser.proxy.settings;
    const read = api.get;
    let attempts = 0;
    api.set = async () => {
      attempts += 1;
      api.get = async () => {
        throw new Error('private status detail');
      };
      throw new Error('private proxy detail');
    };
    const result = await page.send({type: 'firefox.site.apply', tabUrl: 'https://example.com/',
      expectedRevision: before.savedRevision, expectedEffectiveId: before.effectiveId,
      mode: 'DIRECT', scope: 'HOST', applyAll: false});
    api.get = read;
    Assert.strictEqual(attempts, 1);
    const saved = await page.send({type: 'firefox.settings.get'});
    Assert.strictEqual(saved.result.revision, before.savedRevision + 1);
    Assert.deepStrictEqual(saved.result.settings.rules.direct, ['example.com']);
    Assert.strictEqual(result.ok, true);
    Assert.strictEqual(result.result.saved, true);
    Assert.strictEqual(result.result.applied, false);
    Assert.strictEqual(result.result.previousActive, false);
    Assert.ok(result.result.errorCode);
    Assert.doesNotMatch(JSON.stringify(result), /private .* detail/);
  });

  it('popup composite retains Saved on denied private access and never claims active', async function() {

    const page = await unifiedFixture(false);
    const before = (await page.send({type: 'firefox.configuration.get'})).result;
    const result = await page.send({type: 'firefox.site.apply', tabUrl: 'https://example.com/',
      expectedRevision: before.savedRevision, expectedEffectiveId: before.effectiveId,
      mode: 'DIRECT', scope: 'HOST', applyAll: false});
    Assert.strictEqual(result.result.saved, true);
    Assert.strictEqual(result.result.applied, false);
    Assert.strictEqual(result.result.previousActive, false);
    Assert.strictEqual(result.result.errorCode, 'PRIVATE_ACCESS_REQUIRED');
    Assert.strictEqual(result.result.configuration.blocked, true);
    Assert.strictEqual(page.proxySettingsCalls.set, 0);

  });

  it('uses the Firefox MV3 event-page manifest model', function() {

    Assert.strictEqual(manifest.manifest_version, 3);
    Assert.deepStrictEqual(manifest.background, {
      scripts: [
        'background/vendor/tldts/dist/index.umd.min.js',
        'background/common/rule-policy.js',
        'background/common/rule-store.js',
        'background/common/rule-budget.js',
        'background/common/routing-contract.js',
        'background/common/domain-block-codec.js',
        'background/common/provider-dataset.js',
        'background/common/domain-source-policy.js',
        'background/common/domain-stream-import.js',
        'background/common/antifilter-source.js',
        'background/common/antizapret-pac.js',
        'background/common/domain-candidate-store.js',
        'background/common/provider-dataset-state.js',
        'background/off-state.js',
        'background/proxy-control.js',
        'background/dataset-store.js',
        'background/provider-updater.js',
        'background/common/anticensority-source.js',
        'background/provider-source-updater.js',
        'background/antifilter-updater.js',
        'background/provider-update-control.js',
        'background/provider-lookup.js',
        'background/antizapret-local.js',
        'background/dataset-runtime.js',
        'background/routing-adapter.js',
        'background/proxy-auth.js',
        'background/product-config.js',
        'background/dataset-promotion.js',
        'background/production-provider.js',
        'background/settings-control.js',
        'background/common/configuration-transfer.js',
        'background/configuration-transfer.js',
        'background/site-control.js',
        'background/activation-controller.js',
        'background/operational-status.js',
        'background/event-page.js',
      ],
      persistent: false,
    });
    Assert.strictEqual(manifest.incognito, 'spanning');
    Assert.strictEqual('service_worker' in manifest.background, false);
    Assert.strictEqual(
        manifest.browser_specific_settings.gecko.id,
        '{adf5f697-1149-42a2-92eb-c163cb9a4146}',
    );
    Assert.strictEqual(
        manifest.browser_specific_settings.gecko.strict_min_version,
        '140.0',
    );

  });

  it('requests only the routing-adapter permissions and full routing scope',
      function() {

        Assert.deepStrictEqual(manifest.permissions, [
          'storage',
          'alarms',
          'proxy',
          'dns',
          'webRequest',
          'webRequestBlocking',
          'notifications',
        ]);
        Assert.deepStrictEqual(manifest.host_permissions, ['<all_urls>']);

      });

  it('normalizes every missing or malformed durable value to OFF', function() {

    for (const value of [
      undefined,
      null,
      'OFF',
      {schemaVersion: 1, intent: 'ON'},
      {schemaVersion: 2, intent: 'OFF'},
      {schemaVersion: 2, intent: 'OFF', floorIdentity: {invalid: true}},
      {schemaVersion: 2, intent: 'OFF', floorIdentity: null, extra: true},
      {schemaVersion: 1, intent: 'OFF', extra: true},
    ]) {
      Assert.deepStrictEqual(OffState.normalizeDurableState(value), {
        schemaVersion: 3,
        intent: 'OFF',
        floorIdentity: null,
      });
    }

  });

  it('persists canonical OFF when durable state is missing', async function() {

    const storage = makeStorage();
    const state = await OffState.initialize(storage.area);

    Assert.deepStrictEqual(state, {
      schemaVersion: 3,
      intent: 'OFF',
      floorIdentity: null,
    });
    Assert.deepStrictEqual(storage.writes, [{
      [OffState.STORAGE_KEY]: {
        schemaVersion: 3,
        intent: 'OFF',
        floorIdentity: null,
      },
    }]);

  });

  it('overwrites a non-OFF durable value', async function() {

    const storage = makeStorage({schemaVersion: 1, intent: 'ON'});
    await OffState.initialize(storage.area);

    Assert.deepStrictEqual(
        JSON.parse(JSON.stringify(storage.values[OffState.STORAGE_KEY])), {
          schemaVersion: 3,
          intent: 'OFF',
          floorIdentity: null,
        });

  });

  it('migrates schema v1 OFF to schema v3 OFF', async function() {

    const storage = makeStorage({schemaVersion: 1, intent: 'OFF'});
    await OffState.initialize(storage.area);

    Assert.deepStrictEqual(storage.writes, [{
      [OffState.STORAGE_KEY]: {
        schemaVersion: 3,
        intent: 'OFF',
        floorIdentity: null,
      },
    }]);

  });

  it('migrates schema v2 OFF and preserves its exact cleanup floor',
      async function() {

        const cleanupFloor = {
          proxyType: 'manual',
          http: '',
          httpProxyAll: false,
          ssl: '',
          socks: '127.0.0.1:55001',
          socksVersion: 5,
          proxyDNS: true,
          passthrough: '',
          autoConfigUrl: '',
        };
        const storage = makeStorage({
          schemaVersion: 2,
          intent: 'OFF',
          floorIdentity: cleanupFloor,
        });
        await OffState.initialize(storage.area);

        Assert.deepStrictEqual(storage.writes, [{
          [OffState.STORAGE_KEY]: {
            schemaVersion: 3,
            intent: 'OFF',
            floorIdentity: cleanupFloor,
          },
        }]);

      });

  it('does not rewrite canonical schema v3 durable OFF', async function() {

    const storage = makeStorage({
      schemaVersion: 3,
      intent: 'OFF',
      floorIdentity: null,
    });
    await OffState.initialize(storage.area);

    Assert.deepStrictEqual(storage.writes, []);

  });

  it('registers every network listener synchronously before state reading',
      async function() {

        const eventPage = startEventPage();
        await eventPage.ready();

        Assert.deepStrictEqual(eventPage.events.slice(0, 9), [
          'proxy-listener-registered',
          'proxy-settings-change-listener-registered',
          'guard-listener-registered',
          'auth-listener-registered',
          'headers-listener-registered',
          'completed-listener-registered',
          'error-listener-registered',
          'listener-registered',
          'storage-get',
        ]);
        Assert.deepStrictEqual(
            JSON.parse(JSON.stringify(
                eventPage.networkListeners.before.extraInfoSpec,
            )),
            ['blocking'],
        );
        Assert.deepStrictEqual(
            JSON.parse(JSON.stringify(
                eventPage.networkListeners.auth.extraInfoSpec,
            )),
            ['blocking'],
        );
        Assert.deepStrictEqual(
            JSON.parse(JSON.stringify(eventPage.networkListeners.headers.filter)),
            {urls: ['<all_urls>']});
        Assert.deepStrictEqual(Array.from(eventPage.networkListeners.headers.extraInfoSpec),
            ['blocking', 'responseHeaders']);
        Assert.strictEqual(typeof eventPage.networkListeners.headers.listener, 'function');

      });

  it('keeps startup fail closed, then leaves traffic inert while OFF',
      async function() {

        const eventPage = startEventPage();

        const challenge = {requestId: 'origin', statusCode: 401,
          url: 'https://synthetic.example/', responseHeaders: [{name: 'WWW-Authenticate'}]};
        Assert.strictEqual(eventPage.networkListeners.headers.listener(challenge), undefined);
        Assert.deepStrictEqual(
            JSON.parse(JSON.stringify(
                eventPage.networkListeners.before.listener({
                  requestId: 'initializing',
                }),
            )),
            {cancel: true},
        );
        await eventPage.ready();
        Assert.strictEqual(eventPage.networkListeners.headers.listener(challenge), undefined);

        Assert.strictEqual(
            eventPage.networkListeners.proxy.listener({requestId: 'off'}),
            undefined,
        );
        Assert.deepStrictEqual(
            JSON.parse(JSON.stringify(
                eventPage.networkListeners.before.listener({requestId: 'off'}),
            )),
            {cancel: false},
        );
        Assert.strictEqual(
            eventPage.networkListeners.auth.listener({
              requestId: 'off',
              isProxy: true,
              challenger: {host: 'proxy.test', port: 8080},
            }),
            undefined,
        );

      });

  it('reports the verified packaged provider baseline as available',
      async function() {

        const eventPage = startEventPage({privateWindowAccess: true});
        const response = await eventPage.send({
          type: 'firefox.capabilities.get',
        });

        Assert.deepStrictEqual(response, {
          ok: true,
          result: {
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
          },
        });
        Assert.strictEqual('bootId' in response.result, false);

      });

  it('reports non-boolean private-window responses as unknown', async function() {
    const page = startEventPage({privateWindowAccess: false});
    for (const response of [undefined, null, 'false']) {
      page.context.browser.extension.isAllowedIncognitoAccess = async () => response;
      const result = await page.send({type: 'firefox.capabilities.get'});
      Assert.strictEqual(result.result.privateWindowAccess, 'UNKNOWN');
      Assert.strictEqual(result.result.durableIntent, 'OFF');
    }
  });

  it('keeps private-window access informational', async function() {

    const eventPage = startEventPage({privateWindowAccess: false});
    const response = await eventPage.send({type: 'firefox.capabilities.get'});

    Assert.strictEqual(response.result.privateWindowAccess, 'DENIED');
    Assert.strictEqual(response.result.runtimeState, 'OFF');
    Assert.strictEqual(response.result.durableIntent, 'OFF');

  });

  it('uses production recovery and fails closed without product config',
      async function() {

        const floorIdentity = {
          proxyType: 'manual',
          http: '',
          httpProxyAll: false,
          ssl: '',
          socks: '127.0.0.1:55001',
          socksVersion: 5,
          proxyDNS: true,
          passthrough: '',
          autoConfigUrl: '',
        };
        const durableOn = OffState.canonicalOnState({
          floorIdentity,
          providerKey: 'synthetic-provider',
          datasetIdentity: {
            providerKey: 'synthetic-provider',
            datasetVersion: 'synthetic.1',
            artifactSha256: 'a'.repeat(64),
          },
          routingDescriptor: {
            schemaVersion: 1,
            configurationKey: 'synthetic-routing',
            configurationVersion: '1',
            configurationSha256: 'b'.repeat(64),
          },
        });
        const eventPage = startEventPage({
          storage: makeStorage(durableOn),
          privateWindowAccess: true,
          liveProxySettings: {
            levelOfControl: 'controlled_by_this_extension',
            value: floorIdentity,
          },
        });
        await eventPage.ready();
        const response = await eventPage.send({
          type: 'firefox.capabilities.get',
        });

        Assert.strictEqual(response.result.durableIntent, 'ON');
        Assert.strictEqual(response.result.runtimeState, 'FAILED');
        Assert.strictEqual(response.result.recoveryStatus, 'FAILED');
        Assert.strictEqual(
            response.result.recoveryFailureCode,
            'PRODUCT_CONFIG_MISSING',
        );
        Assert.strictEqual(eventPage.proxySettingsCalls.set, 0);
        Assert.strictEqual(eventPage.proxySettingsCalls.clear, 0);
        // Recovery and source-aware maintenance inspect config; no site is read.
        Assert.strictEqual(
            eventPage.events.filter((event) =>
              event === 'product-config-storage-get').length,
            4,
        );

      });

  it('fails production Apply safely when product config is absent',
      async function() {

        const eventPage = startEventPage();
        const activation = await eventPage.send({
          type: 'firefox.activation.apply',
        });
        const capabilities = await eventPage.send({
          type: 'firefox.capabilities.get',
        });

        Assert.deepStrictEqual(activation, {
          ok: false,
          error: {code: 'PRODUCT_CONFIG_MISSING'},
        });
        Assert.strictEqual(capabilities.result.runtimeState, 'OFF');
        Assert.strictEqual(capabilities.result.durableIntent, 'OFF');
        Assert.strictEqual(
            eventPage.events.includes('product-config-storage-get'),
            true,
        );

      });

  it('activates only through the exact no-input production Apply RPC',
      async function() {

        const prepared = await preparedActivation();
        let factoryCalls = 0;
        const eventPage = startEventPage({
          privateWindowAccess: true,
          activationFactory: async () => {

            factoryCalls += 1;
            return prepared;

          },
        });
        const invalid = await eventPage.send({
          type: 'firefox.activation.apply',
          providerKey: prepared.providerKey,
        });
        Assert.deepStrictEqual(invalid, {
          ok: false,
          error: {code: 'INVALID_RPC_REQUEST'},
        });
        Assert.strictEqual(factoryCalls, 0);
        Assert.strictEqual(eventPage.proxySettingsCalls.set, 0);

        const activated = await eventPage.send({
          type: 'firefox.activation.apply',
        });
        Assert.deepStrictEqual(activated, {
          ok: true,
          result: {intent: 'ON', status: 'ACTIVE'},
        });
        Assert.strictEqual(factoryCalls, 1);
        Assert.strictEqual(eventPage.proxySettingsCalls.set, 1);
        Assert.strictEqual(
            eventPage.storage.values[OffState.STORAGE_KEY].intent,
            'ON',
        );
        Assert.strictEqual(
            eventPage.storage.values[OffState.STORAGE_KEY].floorIdentity.socks,
            '127.0.0.1:53248',
        );
        const capabilities = await eventPage.send({
          type: 'firefox.capabilities.get',
        });
        Assert.strictEqual(capabilities.result.activationSupported, true);
        Assert.strictEqual(capabilities.result.providerDatasetAvailable, true);
        Assert.strictEqual(capabilities.result.runtimeState, 'READY');

      });

  it('serializes simultaneous production Apply calls without reacquiring the floor',
      async function() {

        const prepared = await preparedActivation();
        let factoryCalls = 0;
        const eventPage = startEventPage({
          privateWindowAccess: true,
          activationFactory: async () => {

            factoryCalls += 1;
            return prepared;

          },
        });
        const results = await Promise.all([
          eventPage.send({type: 'firefox.activation.apply'}),
          eventPage.send({type: 'firefox.activation.apply'}),
        ]);

        Assert.strictEqual(results.filter((result) => result.ok).length, 2);
        Assert.strictEqual(factoryCalls, 2);
        Assert.strictEqual(eventPage.proxySettingsCalls.set, 1);

      });

  it('rejects an outdated Options Apply revision before preparing a candidate', async function() {

    const storage = makeStorage();
    storage.values[ProductConfig.CONFIG_STORAGE_KEY] =
      await ProductionProvider.createProductionProductConfig(
          async (bytes) => Helpers.sha256(Buffer.from(bytes)),
      );
    let calls = 0;
    const eventPage = startEventPage({storage, activationFactory: async () => {

      calls += 1;
      return preparedActivation();

    }});
    Assert.deepStrictEqual(await eventPage.send({
      type: 'firefox.activation.apply', expectedRevision: 2,
    }), {ok: false, error: {code: 'SAVED_REVISION_CHANGED'}});
    Assert.strictEqual(calls, 0);
    Assert.strictEqual(eventPage.proxySettingsCalls.set, 0);

  });

  it('orders Clear after an in-progress production Apply', async function() {

    const prepared = await preparedActivation();
    let releasePreparation;
    const preparationWait = new Promise((resolve) => {

      releasePreparation = resolve;

    });
    let factoryStarted;
    const factoryStart = new Promise((resolve) => {

      factoryStarted = resolve;

    });
    const eventPage = startEventPage({
      privateWindowAccess: true,
      activationFactory: async () => {

        factoryStarted();
        await preparationWait;
        return prepared;

      },
    });
    const applying = eventPage.send({type: 'firefox.activation.apply'});
    await factoryStart;
    const clearing = eventPage.send({type: 'firefox.activation.clear'});
    releasePreparation();

    Assert.strictEqual((await applying).ok, true);
    Assert.deepStrictEqual(await clearing, {
      ok: true,
      result: {intent: 'OFF', status: 'CLEARED'},
    });
    Assert.strictEqual(eventPage.proxySettingsCalls.set, 1);
    Assert.strictEqual(eventPage.proxySettingsCalls.clear, 1);
    Assert.strictEqual(
        (await eventPage.send({type: 'firefox.capabilities.get'}))
            .result.runtimeState,
        'OFF',
    );

  });

  it('orders production Apply after an in-progress Clear', async function() {

    const prepared = await preparedActivation();
    let releaseClear;
    const clearWait = new Promise((resolve) => {

      releaseClear = resolve;

    });
    const eventPage = startEventPage({
      privateWindowAccess: true,
      activationFactory: async () => prepared,
      proxyClearWait: clearWait,
    });
    Assert.strictEqual((await eventPage.send({
      type: 'firefox.activation.apply',
    })).ok, true);
    const clearing = eventPage.send({type: 'firefox.activation.clear'});
    while (eventPage.proxySettingsCalls.clear === 0) {
      await new Promise((resolve) => setImmediate(resolve));
    }
    const applying = eventPage.send({type: 'firefox.activation.apply'});
    releaseClear();

    Assert.strictEqual((await clearing).ok, true);
    Assert.strictEqual((await applying).ok, true);
    Assert.strictEqual(eventPage.proxySettingsCalls.set, 2);
    Assert.strictEqual(eventPage.proxySettingsCalls.clear, 1);
    Assert.strictEqual(
        (await eventPage.send({type: 'firefox.capabilities.get'}))
            .result.runtimeState,
        'READY',
    );

  });

  it('returns only allowlisted non-secret Apply preparation errors',
      async function() {

        for (const [factoryError, expectedCode] of [
          [Object.assign(new Error('not stored'), {
            code: 'PRODUCT_CONFIG_MISSING',
          }), 'PRODUCT_CONFIG_MISSING'],
          [Object.assign(new Error('future'), {
            code: 'PRODUCT_CONFIG_VERSION_UNSUPPORTED',
          }), 'PRODUCT_CONFIG_VERSION_UNSUPPORTED'],
          [new Error('secret raw failure'), 'ACTIVATION_FAILED'],
        ]) {
          const eventPage = startEventPage({
            activationFactory: async () => {

              throw factoryError;

            },
          });
          const result = await eventPage.send({
            type: 'firefox.activation.apply',
          });
          Assert.deepStrictEqual(result, {
            ok: false,
            error: {code: expectedCode},
          });
          Assert.strictEqual(
              JSON.stringify(result).includes('secret raw failure'),
              false,
          );
        }

      });

  it('exposes strict redacted production settings RPCs', async function() {

    const productConfig = await ProductionProvider.createProductionProductConfig(
        async (bytes) => Helpers.sha256(Buffer.from(bytes)),
    );
    const storage = makeStorage();
    storage.values[ProductConfig.CONFIG_STORAGE_KEY] = productConfig;
    const eventPage = startEventPage({storage});
    await eventPage.ready();
    const invalidGet = await eventPage.send({
      type: 'firefox.settings.get',
      extra: true,
    });
    Assert.deepStrictEqual(invalidGet, {
      ok: false, error: {code: 'INVALID_RPC_REQUEST'},
    });
    const current = await eventPage.send({type: 'firefox.settings.get'});
    Assert.strictEqual(current.ok, true);
    Assert.strictEqual(current.result.revision, 0);
    current.result.settings.ownProxies = [{
      id: 'fixture-authenticated',
      enabled: true,
      type: 'HTTP',
      host: '127.0.0.1',
      port: 18080,
      proxyDNS: false,
      failoverTimeoutSeconds: null,
      useAsDirectReplacement: false,
      credentials: {
        mode: 'SET',
        username: 'fixture-user',
        password: 'fixture-password',
      },
    }];
    const replaced = await eventPage.send({
      type: 'firefox.settings.replace',
      expectedRevision: 0,
      settings: current.result.settings,
    });

    Assert.strictEqual(replaced.ok, true);
    Assert.strictEqual(replaced.result.revision, 1);
    Assert.deepStrictEqual(
        replaced.result.settings.ownProxies[0].credentials,
        {mode: 'KEEP', username: 'fixture-user'},
    );
    Assert.strictEqual(JSON.stringify(replaced).includes('fixture-password'), false);
    Assert.strictEqual(
        JSON.stringify(storage.values[ProductConfig.CONFIG_STORAGE_KEY])
            .includes('fixture-password'),
        false,
    );
    Assert.strictEqual(
        storage.values[ProductConfig.CREDENTIALS_STORAGE_KEY]
            .entries[0].password,
        'fixture-password',
    );

  });

  it('serializes settings writes and rejects stale revisions', async function() {

    const productConfig = await ProductionProvider.createProductionProductConfig(
        async (bytes) => Helpers.sha256(Buffer.from(bytes)),
    );
    const storage = makeStorage();
    storage.values[ProductConfig.CONFIG_STORAGE_KEY] = productConfig;
    const eventPage = startEventPage({storage});
    const current = await eventPage.send({type: 'firefox.settings.get'});
    const first = JSON.parse(JSON.stringify(current.result.settings));
    const second = JSON.parse(JSON.stringify(current.result.settings));
    first.flags.noDirect = true;
    second.flags.replaceDirectWithProxy = true;
    const results = await Promise.all([
      eventPage.send({
        type: 'firefox.settings.replace',
        expectedRevision: 0,
        settings: first,
      }),
      eventPage.send({
        type: 'firefox.settings.replace',
        expectedRevision: 0,
        settings: second,
      }),
    ]);

    Assert.strictEqual(results.filter((result) => result.ok).length, 1);
    Assert.deepStrictEqual(
        results.find((result) => !result.ok),
        {ok: false, error: {code: 'SETTINGS_REVISION_CONFLICT'}},
    );

  });

  it('exposes strict current-site state and OFF-only rule replacement',
      async function() {

        const productConfig =
          await ProductionProvider.createProductionProductConfig(
              async (bytes) => Helpers.sha256(Buffer.from(bytes)),
          );
        const storage = makeStorage();
        storage.values[ProductConfig.CONFIG_STORAGE_KEY] = productConfig;
        const eventPage = startEventPage({storage});
        await eventPage.ready();

        Assert.deepStrictEqual(await eventPage.send({
          type: 'firefox.site.get',
          tabUrl: 'https://sub.example.co.uk/private?q=secret',
          extra: true,
        }), {ok: false, error: {code: 'INVALID_RPC_REQUEST'}});
        const current = await eventPage.send({
          type: 'firefox.site.get',
          tabUrl: 'https://sub.example.co.uk/private?q=secret',
        });
        Assert.strictEqual(current.ok, true);
        Assert.strictEqual(current.result.target.host, 'sub.example.co.uk');
        Assert.strictEqual(current.result.route.mode, 'AUTO');
        Assert.strictEqual(current.result.patterns.wildcard,
            '*.example.co.uk');
        Assert.deepStrictEqual(Object.keys(current.result).sort(), [
          'patterns', 'proxyCandidateAvailable', 'revision', 'route',
          'schemaVersion', 'target',
        ]);
        Assert.deepStrictEqual(Object.keys(current.result.target).sort(), [
          'controllable', 'host', 'reasonCode',
        ]);
        Assert.strictEqual(
            Object.hasOwn(current.result, 'tabUrl'), false,
        );

        const replaced = await eventPage.send({
          type: 'firefox.site.replace',
          tabUrl: 'https://sub.example.co.uk/private?q=secret',
          expectedRevision: current.result.revision,
          mode: 'DIRECT',
          scope: 'DOMAIN',
        });
        Assert.strictEqual(replaced.ok, true);
        Assert.strictEqual(replaced.result.route.mode, 'DIRECT');
        Assert.strictEqual(replaced.result.route.pattern, '*.example.co.uk');
        const settings = await eventPage.send({type: 'firefox.settings.get'});
        Assert.deepStrictEqual(settings.result.settings.rules.direct,
            ['*.example.co.uk']);

        const unavailable = await eventPage.send({
          type: 'firefox.site.replace',
          tabUrl: 'https://example.com/',
          expectedRevision: replaced.result.revision,
          mode: 'PROXY',
          scope: 'HOST',
        });
        Assert.deepStrictEqual(unavailable, {
          ok: false,
          error: {code: 'SITE_PROXY_CANDIDATE_UNAVAILABLE'},
        });

      });

  it('installs staged provider data only through an exact no-input RPC',
      async function() {

        let calls = 0;
        const eventPage = startEventPage({
          providerUpdateTrustConfigured: true,
          promotionInstall: async () => {

            calls += 1;
            return {ok: true, status: 'INSTALLED'};

          },
        });
        Assert.deepStrictEqual(await eventPage.send({
          type: 'firefox.provider.update.install',
          artifactSha256: 'caller-controlled',
        }), {ok: false, error: {code: 'INVALID_RPC_REQUEST'}});
        Assert.deepStrictEqual(await eventPage.send({
          type: 'firefox.provider.update.install',
        }), {ok: true, result: {status: 'INSTALLED'}});
        Assert.strictEqual(calls, 1);

      });

  it('does not enter provider installation with unconfigured production trust', async function() {

    let calls = 0;
    const page = startEventPage({promotionInstall: async () => {
      calls += 1;
    }});
    Assert.deepStrictEqual(await page.send({type: 'firefox.provider.update.install'}),
        {ok: false, error: {code: 'UPDATE_TRUST_NOT_CONFIGURED'}});
    Assert.strictEqual(calls, 0);

  });

  it('bounds Firefox activity to an unfinished provider operation', async function() {
    let resolveCheck;
    const pending = new Promise((resolve) => {
      resolveCheck = resolve;
    });
    const page = await unifiedFixture(true, {providerUpdateCheck: () => pending});
    let reads = 0;
    const timers = new Map();
    const {context} = page;
    const getAlarm = context.browser.alarms.get;
    context.browser.alarms.get = (name) => {
      reads++;
      return getAlarm(name);
    };
    context.setTimeout = (fn, delay) => {
      Assert.equal(delay, 15000);
      timers.set(fn, true);
      return fn;
    };
    context.clearTimeout = (id) => timers.delete(id);
    const checking = page.send({type: 'firefox.antifilter.prepare'});
    await new Promise((resolve) => setImmediate(resolve));
    Assert.equal(timers.size, 1);
    const first = timers.keys().next().value;
    timers.delete(first);
    first();
    Assert.equal(reads, 1);
    Assert.equal(timers.size, 1);
    resolveCheck({ok: false, code: 'ANTIFILTER_CAPACITY_EXCEEDED'});
    Assert.equal((await checking).error.code, 'ANTIFILTER_CAPACITY_EXCEEDED');
    Assert.equal(timers.size, 0);
  });

  it('limits draft fallback approval to explicit Antifilter requests', async function() {
    const checks = [];
    const page = await unifiedFixture(true, {providerUpdateCheck: async (allow) => {
      checks.push(allow);
      return {ok: false, code: 'ANTIFILTER_BACKUP_FAILED'};
    }});
    const type = 'firefox.antifilter.prepare';
    for (const request of [{type, useRulistFallback: 1}, {type, url: 'https://unused.invalid'},
      {type: 'firefox.provider.source.check', source: 'manual', useRulistFallback: true}]) {
      Assert.equal((await page.send(request)).error.code, 'INVALID_RPC_REQUEST');
    }
    await page.send({type});
    const result = await page.send({type, useRulistFallback: true});
    Assert.deepEqual(checks, [false, true]);
    Assert.equal(result.error.code, 'ANTIFILTER_BACKUP_FAILED');
  });

  it('prepares Antifilter without waiting on its own control queue', async function() {
    let staged = false;
    const store = DatasetStore.createStore({
      backend: Helpers.memoryBackend(), sha256: Helpers.sha256,
    });
    const page = await unifiedFixture(true, {
      datasetStore: Object.assign({}, store, {
        async stageHttpsCandidate() {
          staged = true;
          return {ok: true, status: 'STAGED'};
        },
        loadVerifications(key, ...args) {
          if (key === 'antifilter' && staged) return Promise.resolve({active: {ok: true}});
          return store.loadVerifications(key, ...args);
        },
      }),
      providerUpdateCheck: () => page.providerUpdateOptions.datasetStore.stageHttpsCandidate({}),
    });
    const before = await page.send({type: 'firefox.configuration.get'});
    Assert.deepStrictEqual(await page.send({type: 'firefox.antifilter.prepare'}),
        {ok: true, result: {status: 'PREPARED'}});
    Assert.strictEqual(staged, true);
    const after = await page.send({type: 'firefox.configuration.get'});
    Assert.strictEqual(after.result.active, false);
    Assert.strictEqual(after.result.savedRevision, before.result.savedRevision);
    Assert.strictEqual(page.proxySettingsCalls.set, 0);
  });

  it('checks and installs HTTPS source data while OFF without acquiring the floor', async function() {

    let installs = 0;
    const page = await unifiedFixture(true, {
      providerSourceUpdateConfigured: true,
      providerUpdateCheck: async () => ({ok: true, status: 'STAGED'}),
      promotionInstall: async () => {
        installs += 1;
        return {ok: true, status: 'INSTALLED'};
      },
    });
    const before = Object.assign({}, page.proxySettingsCalls);
    const result = await page.send({type: 'firefox.provider.update.check'});
    Assert.strictEqual(result.result.status, 'INSTALLED');
    Assert.strictEqual(installs, 1);
    const status = await page.send({type: 'firefox.capabilities.get'});
    Assert.strictEqual(status.result.runtimeState, 'OFF');
    Assert.strictEqual(status.result.durableIntent, 'OFF');
    Assert.strictEqual(status.result.providerUpdateConfigured, true);
    Assert.strictEqual(page.proxySettingsCalls.set, before.set);
    Assert.strictEqual(page.proxySettingsCalls.clear, before.clear);

  });

  it('offers manual Apply after provider failure and never reports a deferred update as installed', async function() {
    let marked = 0;
    const page = await unifiedFixture(true, {
      providerBootstrapError: 'PACKAGED_ASSET_READ_FAILED',
      datasetIdentityAvailable: () => false,
      providerSourceUpdateConfigured: true,
      providerUpdateCheck: async () => ({ok: true, status: 'STAGED'}),
      providerMarkInstalled: async () => {
        marked += 1;
      },
      promotionInstall: async () => ({ok: true, status: 'DEFERRED'}),
    });
    const saved = (await page.send({type: 'firefox.options.get'})).result;
    Assert.strictEqual(saved.capabilities.providerDatasetAvailable, false);
    saved.settings.settings.source = 'manual';
    Assert.strictEqual((await page.send({type: 'firefox.settings.replace',
      expectedRevision: 0, settings: saved.settings.settings})).ok, true);
    Assert.strictEqual(page.proxySettingsCalls.set, 0);
    const manual = (await page.send({type: 'firefox.options.get'})).result;
    Assert.strictEqual(manual.capabilities.providerDatasetAvailable, true);
    Assert.strictEqual(manual.settings.settings.source, 'manual');
    Assert.strictEqual((await page.send({type: 'firefox.activation.apply', expectedRevision: 1})).ok, true);
    Assert.strictEqual((await page.send({type: 'firefox.provider.update.check'})).result.status, 'DEFERRED');
    Assert.strictEqual((await page.send({type: 'firefox.provider.update.install'})).result.status, 'DEFERRED');
    Assert.strictEqual(marked, 0);
    Assert.strictEqual(page.proxySettingsCalls.set, 1);
    Assert.strictEqual(page.proxySettingsCalls.clear, 0);
  });

  it('keeps manual Options, Apply and recovery available when real IndexedDB opening fails', async function() {
    const Settings = require('../background/settings-control');
    const Runtime = require('../background/dataset-runtime');
    const settings = Settings.createDefaultSettings();
    settings.source = 'manual';
    const config = await ProductConfig.createProductConfig({
      providerKey: 'manual', datasetIdentity: Runtime.MANUAL_IDENTITY,
      configurationKey: ProductionProvider.CONFIGURATION_KEY, configurationVersion: 'settings-1',
      routingConfig: Settings.buildRoutingSnapshot(settings).routingConfig,
      sha256: async (bytes) => Helpers.sha256(Buffer.from(bytes)),
    });
    const storage = makeStorage();
    storage.values[ProductConfig.CONFIG_STORAGE_KEY] = config;
    storage.values[ProductConfig.SETTINGS_COMMIT_STORAGE_KEY] = {
      schemaVersion: 1, revision: 1, routingDescriptor: config.routingDescriptor, settings,
    };
    const page = startEventPage({storage, privateWindowAccess: true,
      realProviderUpdateControl: true,
      providerBootstrapError: 'INDEXED_DB_UNAVAILABLE', verifyDatasetIdentity: true});
    await page.ready();
    let datasetReads = 0;
    page.context.indexedDB.open = () => {
      datasetReads += 1;
      throw new Error('TEST_INDEXED_DB_MUST_NOT_OPEN');
    };
    const assertManualSupport = async (active) => {
      const beforeReads = datasetReads;
      const exported = await page.send({type: 'firefox.transfer.export', support: true});
      Assert.strictEqual(exported.ok, true);
      Assert.strictEqual(exported.result.configuration, null);
      Assert.strictEqual(exported.result.diagnostics.active, active);
      Assert.strictEqual(exported.result.diagnostics.sourceAvailable, true);
      Assert.strictEqual(datasetReads, beforeReads);
    };
    let result = await page.send({type: 'firefox.options.get'});
    Assert.strictEqual(result.ok, true);
    Assert.strictEqual(result.result.providerUpdate.errorCategory, 'STORAGE_FAILED');
    Assert.strictEqual(result.result.capabilities.providerDatasetAvailable, true);
    Assert.strictEqual(result.result.operational.diagnostics.datasetAvailable, true);
    await assertManualSupport(false);
    Assert.strictEqual((await page.send({type: 'firefox.activation.apply', expectedRevision: 1})).ok, true);
    Assert.strictEqual(await page.providerUpdateOptions.readCurrentDatasetIdentity(), null);
    const sourceInfo = await page.providerUpdateOptions.readCurrentDatasetInfo();
    Assert.deepStrictEqual(JSON.parse(JSON.stringify(sourceInfo)),
        {identity: null, sourceUpdatedAt: null});
    result = await page.send({type: 'firefox.options.get'});
    Assert.strictEqual(result.ok, true);
    Assert.strictEqual(result.result.configuration.active, true);
    await assertManualSupport(true);
    const reboot = startEventPage({storage, privateWindowAccess: true,
      realProviderUpdateControl: true,
      providerBootstrapError: 'INDEXED_DB_UNAVAILABLE', verifyDatasetIdentity: true,
      liveProxySettings: await page.context.browser.proxy.settings.get({})});
    await reboot.ready();
    Assert.strictEqual((await reboot.send({type: 'firefox.options.get'})).result.configuration.active, true);
  });

  it('reports the verified active source separately from the saved editor and updater', async function() {
    const page = await unifiedFixture(true);
    const get = async () => (await page.send({type: 'firefox.options.get'})).result;
    const initial = await get();
    Assert.strictEqual(initial.activeSource, null);
    const selection = initial.settings.settings;
    selection.source = 'manual';
    Assert.strictEqual((await page.send({type: 'firefox.settings.replace',
      expectedRevision: initial.settings.revision, settings: selection})).ok, true);
    Assert.strictEqual((await page.send({type: 'firefox.activation.apply'})).ok, true);
    const live = await get();
    Assert.strictEqual(live.activeSource, 'manual');
    selection.source = 'anticensority';
    Assert.strictEqual((await page.send({type: 'firefox.settings.replace',
      expectedRevision: live.settings.revision, settings: selection})).ok, true);
    const changed = await get();
    Assert.strictEqual(changed.activeSource, 'manual');
    Assert.strictEqual(changed.settings.settings.source, 'anticensority');
    Assert.strictEqual(changed.configuration.effectiveId, live.configuration.effectiveId);
    Assert.strictEqual(changed.configuration.pending, true);
    Assert.strictEqual((await page.send({type: 'firefox.activation.clear'})).ok, true);
    Assert.strictEqual((await get()).activeSource, null);
  });

  it('popup routing update refreshes active HTTPS data without applying pending Saved settings', async function() {

    let installs = 0;
    const page = await unifiedFixture(true, {
      providerSourceUpdateConfigured: true,
      providerUpdateCheck: async () => ({ok: true, status: 'STAGED'}),
      promotionInstall: async () => {
        installs += 1;
        return {ok: true, status: 'INSTALLED'};
      },
    });
    Assert.strictEqual((await page.send({type: 'firefox.activation.apply'})).ok, true);
    const settings = (await page.send({type: 'firefox.settings.get'})).result;
    settings.settings.flags.noDirect = true;
    Assert.strictEqual((await page.send({type: 'firefox.settings.replace',
      expectedRevision: settings.revision, settings: settings.settings})).ok, true);
    const before = (await page.send({type: 'firefox.configuration.get'})).result;
    Assert.strictEqual(before.pending, true);
    const writes = Object.assign({}, page.proxySettingsCalls);
    Assert.strictEqual((await page.send({type: 'firefox.routingData.refresh'})).result.status, 'APPLIED');
    const after = (await page.send({type: 'firefox.configuration.get'})).result;
    Assert.strictEqual(installs, 1);
    Assert.strictEqual(after.active, true);
    Assert.strictEqual(after.pending, true);
    Assert.strictEqual(after.savedRevision, before.savedRevision);
    Assert.strictEqual(after.effectiveId, before.effectiveId);
    Assert.strictEqual(page.proxySettingsCalls.set, writes.set);
    Assert.strictEqual(page.proxySettingsCalls.clear, writes.clear);

  });

  const foreignProxySettings = {
    levelOfControl: 'controlled_by_other_extensions',
    value: {proxyType: 'none'},
  };

  for (const eventFirst of [true, false]) {
    it(`persists regular provider control loss from ${eventFirst ? 'the event' : 'Apply inspection'} before restart`, async function() {
      const page = await unifiedFixture();
      Assert.strictEqual((await page.send({type: 'firefox.activation.apply'})).ok, true);
      const floor = await page.context.browser.proxy.settings.get({});
      const saved = (await page.send({type: 'firefox.settings.get'})).result;
      saved.settings.flags.noDirect = true;
      Assert.strictEqual((await page.send({type: 'firefox.settings.replace',
        expectedRevision: saved.revision, settings: saved.settings})).ok, true);
      let delivered = false;
      page.context.browser.proxy.settings.get = async () => {
        if (eventFirst && !delivered) {
          delivered = true;
          page.proxySettingsChange(foreignProxySettings);
        }
        return foreignProxySettings;
      };
      const apply = await page.send({type: 'firefox.activation.apply', expectedRevision: saved.revision + 1});
      Assert.ok(apply.ok === false && (apply.error.code === 'CONTROL_LOSS' ||
        (eventFirst && apply.error.code === 'BOOT_NOT_READY')));
      Assert.strictEqual(page.storage.values[OffState.STORAGE_KEY].intent, 'OFF');
      if (!eventFirst) page.proxySettingsChange(foreignProxySettings);
      Assert.strictEqual(page.proxySettingsCalls.set, 1);
      Assert.strictEqual(page.proxySettingsCalls.clear, 0);

      const restarted = startEventPage({storage: page.storage, datasetStore: page.datasetStore,
        privateWindowAccess: true, liveProxySettings: floor});
      Assert.strictEqual((await restarted.ready()).status, 'OFF');
      const configuration = (await restarted.send({type: 'firefox.configuration.get'})).result;
      Assert.strictEqual(configuration.savedRevision, saved.revision + 1);
      Assert.strictEqual(configuration.active, false);
      Assert.strictEqual(restarted.proxySettingsCalls.set, 0);
      Assert.strictEqual(restarted.proxySettingsCalls.clear, 1);
    });

    for (const {foreignAtBoot, afterOnWrite} of [
      {foreignAtBoot: true, afterOnWrite: false},
      {foreignAtBoot: false, afterOnWrite: false},
      {foreignAtBoot: false, afterOnWrite: true},
    ]) {
      const order = eventFirst ? 'event first' : 'inspection first';
      const owner = foreignAtBoot ? 'foreign owner' : 'returned floor';
      const interruption = afterOnWrite ? 'after replacement ON' : 'after journaling';
      it(`recovers interrupted active HTTPS promotion (${order}, ${owner}, ${interruption})`, async function() {
        const page = await unifiedFixture(true, {providerSourceUpdateConfigured: true,
          providerUpdateCheck: async () => ({ok: true, status: 'STAGED'})});
        Assert.strictEqual((await page.send({type: 'firefox.activation.apply'})).ok, true);
        const floor = await page.context.browser.proxy.settings.get({});
        const providerKey = ProductionProvider.PROVIDER_KEY;
        const journalKey = ProductConfig.DATASET_PROMOTION_STORAGE_KEY;
        const oldConfig = structuredClone(page.storage.values[ProductConfig.CONFIG_STORAGE_KEY]);
        const next = Helpers.httpsArtifact({providerKey, datasetVersion: 'next-after-takeover',
          payload: Helpers.payload([{width: 12, routeRef: 'PROVIDER_DIRECT', hosts: 'next.example'}])});
        Assert.strictEqual((await page.datasetStore.stageHttpsCandidate({
          envelope: next.envelope, artifactBytes: next.artifactBytes,
          source: next.source, sequence: 2,
        })).ok, true);

        const {area} = page.storage;
        const set = area.set.bind(area);
        const remove = area.remove.bind(area);
        let tookOver = false;
        area.set = async (update) => {
          await set(update);
          const state = update[OffState.STORAGE_KEY];
          const journal = update[journalKey];
          const interrupted = afterOnWrite ?
            state && state.datasetIdentity &&
              state.datasetIdentity.datasetVersion === next.envelope.datasetVersion :
            journal && journal.schemaVersion === 4;
          if (interrupted) {
            tookOver = true;
            page.context.browser.proxy.settings.get = async () => foreignProxySettings;
            if (eventFirst) page.proxySettingsChange(foreignProxySettings);
          }
        };
        // Model termination after durable OFF and before journal deletion.
        area.remove = async (key) => {
          if (key === journalKey) throw new Error('test interruption');
          await remove(key);
        };
        const check = await page.send({type: 'firefox.provider.update.check'});
        Assert.strictEqual(check.ok, false);
        Assert.strictEqual(tookOver, true);
        if (!eventFirst) page.proxySettingsChange(foreignProxySettings);
        Assert.strictEqual(page.storage.values[OffState.STORAGE_KEY].intent, 'OFF');
        Assert.strictEqual(page.storage.values[journalKey].schemaVersion, 4);
        Assert.strictEqual(page.proxySettingsCalls.clear, 0);

        area.set = set;
        area.remove = remove;
        const liveProxySettings = foreignAtBoot ? foreignProxySettings : floor;
        const restarted = startEventPage({storage: page.storage, datasetStore: page.datasetStore,
          privateWindowAccess: true, liveProxySettings});
        await restarted.ready();
        const caps = (await restarted.send({type: 'firefox.capabilities.get'})).result;
        Assert.strictEqual(caps.runtimeState, 'OFF');
        Assert.strictEqual(caps.durableIntent, 'OFF');
        Assert.strictEqual((await restarted.send({type: 'firefox.options.get'})).ok, true);
        Assert.strictEqual((await restarted.send({type: 'firefox.popup.get', tabUrl: 'https://probe.example'})).ok, true);
        Assert.strictEqual(page.storage.values[journalKey], undefined);
        Assert.deepStrictEqual(page.storage.values[ProductConfig.CONFIG_STORAGE_KEY], oldConfig);
        Assert.strictEqual((await page.datasetStore.loadStaged(providerKey)).status, 'STAGED');
        Assert.strictEqual(restarted.proxySettingsCalls.set, 0);
        Assert.strictEqual(restarted.proxySettingsCalls.clear, foreignAtBoot ? 0 : 1);
      });
    }
  }

  it('does not install a previously deferred candidate on a cache-only check', async function() {
    let calls = 0;
    const page = await unifiedFixture(true, {
      providerSourceUpdateConfigured: true,
      providerUpdateStatus: {updateAvailable: true},
      providerUpdateCheck: async () => ({ok: true, status: 'UNCHANGED', revalidated: true}),
      promotionInstall: async () => {
        calls++;
        return {ok: true, status: 'INSTALLED'};
      },
    });
    const check = await page.send({type: 'firefox.provider.update.check'});
    Assert.equal(check.result.status, 'UNCHANGED');
    Assert.ok(check.result.update.updateAvailable);
    Assert.equal(calls, 0);
  });

  it('rejects stale provider controls before any check, installation or coalescing', async function() {
    let calls = 0;
    const page = await unifiedFixture(true, {
      providerSourceUpdateConfigured: true,
      providerUpdateCheck: async () => {
        calls++;
        return {ok: true, status: 'STAGED'};
      },
      promotionInstall: async () => {
        calls++;
        return {ok: true, status: 'INSTALLED'};
      },
    });
    for (const type of ['firefox.provider.update.check', 'firefox.provider.update.install',
      'firefox.routingData.refresh']) {
      const request = {type, expectedProviderKey: 'antifilter'};
      Assert.equal((await page.send(request)).error.code, 'PROVIDER_TARGET_CHANGED');
      const extra = Object.assign({}, request, {other: true});
      Assert.equal((await page.send(extra)).error.code, 'INVALID_RPC_REQUEST');
      Assert.equal((await page.send({type, expectedProviderKey: 'custom'})).error.code, 'INVALID_RPC_REQUEST');
    }
    Assert.equal(calls, 0);
    const result = await page.send({type: 'firefox.provider.update.check', expectedProviderKey: 'anticensority'});
    Assert.equal(result.result.status, 'INSTALLED');
    Assert.equal(calls, 2);
  });

  it('joins overlapping Options and popup updates through one installation', async function() {
    let finish;
    let calls = 0;
    let installs = 0;
    const pending = new Promise((resolve) => {
      finish = resolve;
    });
    const page = await unifiedFixture(true, {
      providerSourceUpdateConfigured: true,
      providerUpdateCheck: () => {
        calls++;
        return pending;
      },
      promotionInstall: async () => {
        installs++;
        return installs === 1 ? {ok: true, status: 'INSTALLED'} :
          {ok: false, code: 'NO_STAGED_AUTHENTICATED_DATASET'};
      },
    });
    const options = page.send({type: 'firefox.provider.update.check'});
    const popup = page.send({type: 'firefox.routingData.refresh'});
    await new Promise((resolve) => setImmediate(resolve));
    finish({ok: true, status: 'STAGED'});
    const response = await Promise.all([options, popup]);
    Assert.equal(calls, 1);
    Assert.equal(installs, 1);
    Assert.equal(response[0].result.status, 'INSTALLED');
    Assert.equal(response[1].result.status, 'PREPARED');
  });

  it('popup routing update coalesces OFF checks and skips manual sources without writes', async function() {
    let checks = 0;
    let markStarted;
    const started = new Promise((resolve) => {
      markStarted = resolve;
    });
    let finish;
    const waiting = new Promise((resolve) => {
      finish = resolve;
    });
    const page = await unifiedFixture(true, {
      providerSourceUpdateConfigured: true,
      providerUpdateCheck: async () => {
        checks += 1;
        markStarted();
        return waiting;
      },
      promotionInstall: async () => ({ok: true, status: 'INSTALLED'}),
    });
    const writes = Object.assign({}, page.proxySettingsCalls);
    const first = page.send({type: 'firefox.routingData.refresh'});
    const second = page.send({type: 'firefox.routingData.refresh'});
    await started;
    Assert.equal(checks, 1);
    finish({ok: true, status: 'STAGED'});
    Assert.equal((await first).result.status, 'PREPARED');
    Assert.equal((await second).result.status, 'PREPARED');
    Assert.equal((await page.send({type: 'firefox.configuration.get'})).result.active, false);
    Assert.equal(page.proxySettingsCalls.set, writes.set);
    Assert.equal(page.proxySettingsCalls.clear, writes.clear);
    const saved = (await page.send({type: 'firefox.settings.get'})).result;
    saved.settings.source = 'manual';
    Assert.equal((await page.send({type: 'firefox.settings.replace', expectedRevision: saved.revision,
      settings: saved.settings})).ok, true);
    Assert.equal((await page.send({type: 'firefox.routingData.refresh'})).result.status, 'UNAVAILABLE');
    Assert.equal(checks, 1);
  });

  it('retains a checked candidate without installation under external control', async function() {

    let installs = 0;
    const page = await unifiedFixture(true, {
      liveProxySettings: {levelOfControl: 'controlled_by_other_extensions', value: {proxyType: 'none'}},
      providerSourceUpdateConfigured: true,
      providerUpdateCheck: async () => ({ok: true, status: 'STAGED'}),
      promotionInstall: async () => {
        installs += 1;
      },
    });
    Assert.strictEqual((await page.send({type: 'firefox.provider.update.check'})).result.status, 'STAGED');
    Assert.strictEqual(installs, 0);
    Assert.strictEqual(page.proxySettingsCalls.set, 0);
    Assert.strictEqual(page.proxySettingsCalls.clear, 0);
    Assert.ok(page.events.some((event) => event.statusNotification &&
      event.statusNotification.type === 'firefox.status.changed'));

  });

  it('collects only after provider checks and protects Saved, Effective, and journal state', async function() {

    const sha256 = async (bytes) => Helpers.sha256(Buffer.from(bytes));
    const artifact = Helpers.artifact({providerKey: ProductionProvider.PROVIDER_KEY});
    const store = DatasetStore.createStore({backend: Helpers.memoryBackend(), sha256});
    await store.commitPackagedBaseline(artifact);
    const collections = [];
    const countedStore = Object.assign({}, store, {async collectGarbage(hashes) {

      collections.push([...hashes]);
      return 0;

    }});
    const config = JSON.parse(JSON.stringify(
        await ProductionProvider.createProductionProductConfig(sha256),
    ));
    config.datasetIdentity = {providerKey: artifact.envelope.providerKey,
      datasetVersion: artifact.envelope.datasetVersion,
      artifactSha256: artifact.envelope.artifactSha256};
    const storage = makeStorage();
    storage.values[ProductConfig.CONFIG_STORAGE_KEY] = JSON.parse(JSON.stringify(config));
    const page = startEventPage({storage, datasetStore: countedStore,
      privateWindowAccess: true,
      providerSourceUpdateConfigured: true,
      providerUpdateCheck: async () => ({ok: true, status: 'NO_UPDATE'})});
    await page.ready();
    Assert.equal(collections.length, 0, 'startup does not open IndexedDB for GC');

    Assert.equal((await page.send({type: 'firefox.activation.apply'})).ok, true);
    Assert.equal(collections.length, 0, 'manual Apply does not require IndexedDB');
    const settings = (await page.send({type: 'firefox.settings.get'})).result;
    Assert.equal((await page.send({type: 'firefox.settings.replace',
      expectedRevision: settings.revision, settings: settings.settings})).ok, true);
    Assert.equal(collections.length, 0, 'manual Saved changes do not run GC');
    Assert.equal((await page.send({type: 'firefox.activation.clear'})).ok, true);
    Assert.equal(collections.length, 0, 'manual Clear does not require IndexedDB');
    Assert.equal((await page.send({type: 'firefox.activation.apply'})).ok, true);

    const saved = JSON.parse(JSON.stringify(storage.values[ProductConfig.CONFIG_STORAGE_KEY]));
    saved.datasetIdentity = Object.assign({}, saved.datasetIdentity, {
      datasetVersion: '2026.09.02-test.1', artifactSha256: 'b'.repeat(64),
    });
    storage.values[ProductConfig.CONFIG_STORAGE_KEY] = saved;
    const effectiveHash = storage.values[OffState.STORAGE_KEY].datasetIdentity.artifactSha256;
    Assert.equal((await page.send({type: 'firefox.provider.update.check'})).ok, true);
    Assert.equal(collections.length, 1);
    Assert.ok(collections[0].includes(artifact.envelope.artifactSha256));
    Assert.ok(collections[0].includes(effectiveHash));
    Assert.ok(collections[0].includes('b'.repeat(64)));

    storage.values[ProductConfig.DATASET_PROMOTION_STORAGE_KEY] = {status: 'PREPARED'};
    await page.send({type: 'firefox.provider.update.check'});
    Assert.equal(collections.length, 1, 'pending promotion journal blocks sweep');
    delete storage.values[ProductConfig.DATASET_PROMOTION_STORAGE_KEY];
    const generations = JSON.parse(JSON.stringify(
        storage.values[ProductConfig.GENERATIONS_STORAGE_KEY],
    ));
    generations.records[0][ProductConfig.CONFIG_STORAGE_KEY]
        .datasetIdentity.artifactSha256 = 'malformed';
    storage.values[ProductConfig.GENERATIONS_STORAGE_KEY] = generations;
    await page.send({type: 'firefox.provider.update.check'});
    Assert.equal(collections.length, 1, 'malformed Effective identity blocks sweep');

  });

  it('diagnoses the selected Saved dataset after OFF instead of historical Effective', async function() {

    const page = await unifiedFixture();
    Assert.strictEqual((await page.send({type: 'firefox.activation.apply'})).ok, true);
    const effective = await page.providerUpdateOptions.readCurrentDatasetIdentity();
    const saved = JSON.parse(JSON.stringify(page.storage.values[ProductConfig.CONFIG_STORAGE_KEY]));
    saved.datasetIdentity.datasetVersion = 'new-source-version';
    page.storage.values[ProductConfig.CONFIG_STORAGE_KEY] = saved;
    Assert.strictEqual(
        (await page.providerUpdateOptions.readCurrentDatasetIdentity()).datasetVersion,
        effective.datasetVersion);
    Assert.strictEqual((await page.send({type: 'firefox.activation.clear'})).ok, true);
    Assert.strictEqual(
        (await page.providerUpdateOptions.readCurrentDatasetIdentity()).datasetVersion,
        'new-source-version');
    const operational = await page.send({type: 'firefox.operational.get'});
    Assert.strictEqual(operational.result.diagnostics.datasetVersion, 'new-source-version');

  });

  it('checks provider updates only through an exact no-input RPC',
      async function() {

        let calls = 0;
        const eventPage = startEventPage({
          providerUpdateCheck: async () => {

            calls += 1;
            return {ok: true, status: 'STAGED'};

          },
        });
        Assert.deepStrictEqual(await eventPage.send({
          type: 'firefox.provider.update.check',
          manifestUrl: 'https://caller.example/secret',
        }), {ok: false, error: {code: 'INVALID_RPC_REQUEST'}});
        const checked = await eventPage.send({
          type: 'firefox.provider.update.check',
        });
        Assert.strictEqual(checked.ok, true);
        Assert.strictEqual(checked.result.status, 'STAGED');
        Assert.strictEqual(
            JSON.stringify(checked).includes('caller.example'),
            false,
        );
        Assert.strictEqual(calls, 1);

      });

  it('exposes only the fixed sanitized provider update status',
      async function() {

        const eventPage = startEventPage();
        Assert.deepStrictEqual(await eventPage.send({
          type: 'firefox.provider.update.get',
          providerKey: 'caller-controlled',
        }), {ok: false, error: {code: 'INVALID_RPC_REQUEST'}});
        const status = await eventPage.send({
          type: 'firefox.provider.update.get',
        });
        Assert.strictEqual(status.ok, true);
        Assert.deepStrictEqual(Object.keys(status.result).sort(), [
          'automaticChecksEnabled',
          'currentDatasetVersion',
          'errorCategory',
          'lastCheckAt',
          'lastCheckStatus',
          'lastSuccessfulCheckAt',
          'schemaVersion',
          'sourceUpdatedAt',
          'stagedDatasetVersion',
          'status',
          'trustConfigured',
          'updateAvailable',
          'updateChannel',
          'updateConfigured',
        ]);
        for (const forbidden of [
          'artifactSha256', 'authRef', 'credentials', 'floorIdentity',
          'manifestUrl', 'providerKey', 'proxyEndpoint', 'signature',
        ]) {
          Assert.strictEqual(JSON.stringify(status).includes(forbidden), false);
        }

      });

  it('registers the update alarm synchronously and runs only its configured check',
      async function() {

        let calls = 0;
        const eventPage = startEventPage({
          providerSourceUpdateConfigured: true,
          providerUpdateCheck: async () => {

            calls += 1;
            return {ok: true, status: 'UNCHANGED'};

          },
        });
        Assert.strictEqual(typeof eventPage.alarmListeners.alarm, 'function');
        eventPage.alarmListeners.alarm({name: 'other'});
        await eventPage.ready();
        await new Promise((resolve) => setImmediate(resolve));
        Assert.strictEqual(calls, 0);
        eventPage.alarmListeners.alarm({name: 'firefox.provider.update.check'});
        await new Promise((resolve) => setImmediate(resolve));
        Assert.strictEqual(calls, 1);

      });

  it('never returns an untrusted provider-update exception code',
      async function() {

        const eventPage = startEventPage({
          providerUpdateCheck: async () => ({
            ok: false,
            code: 'secret-bearing raw exception',
          }),
        });
        Assert.deepStrictEqual(await eventPage.send({
          type: 'firefox.provider.update.check',
        }), {
          ok: false,
          error: {code: 'PROVIDER_UPDATE_FAILED'},
        });

      });

  it('keeps Options and Clear responsive during a background provider download', async function() {

    let startDownload;
    const started = new Promise((resolve) => {
      startDownload = resolve;
    });
    let finishDownload;
    const download = new Promise((resolve) => {
      finishDownload = resolve;
    });
    const page = await unifiedFixture(true, {
      providerSourceUpdateConfigured: true,
      providerUpdateCheck: async () => {
        startDownload();
        return download;
      },
      promotionInstall: async () => ({ok: true, status: 'INSTALLED'}),
    });
    Assert.strictEqual((await page.send({type: 'firefox.activation.apply', expectedRevision: 0})).ok, true);
    const checking = page.send({type: 'firefox.provider.update.check'});
    await started;
    try {
      Assert.strictEqual((await page.send({type: 'firefox.options.get'})).result.configuration.active, true);
      Assert.strictEqual((await page.send({type: 'firefox.activation.clear'})).ok, true);
      Assert.strictEqual((await page.send({type: 'firefox.configuration.get'})).result.active, false);
    } finally {
      finishDownload({ok: true, status: 'STAGED'});
    }
    Assert.strictEqual((await checking).result.status, 'INSTALLED');
    Assert.strictEqual((await page.send({type: 'firefox.configuration.get'})).result.active, false);
    Assert.strictEqual(page.proxySettingsCalls.set, 1);

  });

  it('finishes provider installation before a later Clear', async function() {

    let signalStarted;
    const started = new Promise((resolve) => {
      signalStarted = resolve;
    });
    let releaseInstall;
    const wait = new Promise((resolve) => {
      releaseInstall = resolve;
    });
    const order = [];
    const page = await unifiedFixture(true, {
      providerSourceUpdateConfigured: true,
      providerUpdateCheck: async () => {
        order.push('check');
        return {ok: true, status: 'STAGED'};
      },
      promotionInstall: async () => {
        order.push('install-start');
        signalStarted();
        await wait;
        order.push('install-end');
        return {ok: true, status: 'INSTALLED'};
      },
    });
    page.alarmListeners.alarm({name: 'firefox.provider.update.check'});
    await started;
    Assert.deepStrictEqual(order, ['check', 'install-start']);
    const clearing = page.send({type: 'firefox.activation.clear'}).then(() => order.push('clear'));
    await new Promise((resolve) => setImmediate(resolve));
    Assert.deepStrictEqual(order, ['check', 'install-start']);
    releaseInstall();
    await clearing;
    Assert.deepStrictEqual(order, ['check', 'install-start', 'install-end', 'clear']);

  });

  it('serializes provider install with Apply, Clear, and settings operations',
      async function() {

        let releaseInstall;
        const installWait = new Promise((resolve) => {
          releaseInstall = resolve;
        });
        const order = [];
        const eventPage = startEventPage({
          providerUpdateTrustConfigured: true,
          promotionInstall: async () => {

            order.push('install-start');
            await installWait;
            order.push('install-end');
            return {ok: true, status: 'INSTALLED'};

          },
        });
        const installing = eventPage.send({
          type: 'firefox.provider.update.install',
        });
        const clearing = eventPage.send({type: 'firefox.activation.clear'})
            .then((result) => {
              order.push('clear');
              return result;
            });
        await Promise.resolve();
        releaseInstall();
        await Promise.all([installing, clearing]);
        Assert.deepStrictEqual(order, ['install-start', 'install-end', 'clear']);

      });

  it('serializes a manual provider check with staged installation',
      async function() {

        let releaseCheck;
        const checkWait = new Promise((resolve) => {
          releaseCheck = resolve;
        });
        const order = [];
        const eventPage = startEventPage({
          providerUpdateTrustConfigured: true,
          providerUpdateCheck: async () => {

            order.push('check-start');
            await checkWait;
            order.push('check-end');
            return {ok: true, status: 'STAGED'};

          },
          promotionInstall: async () => {

            order.push('install');
            return {ok: true, status: 'INSTALLED'};

          },
        });
        const checking = eventPage.send({
          type: 'firefox.provider.update.check',
        });
        const installing = eventPage.send({
          type: 'firefox.provider.update.install',
        });
        await Promise.resolve();
        releaseCheck();
        await Promise.all([checking, installing]);
        Assert.deepStrictEqual(order, ['check-start', 'check-end', 'install', 'install']);

      });

  it('rejects Save when a legacy active identity differs from stored configuration',
      async function() {

        const productConfig = await ProductionProvider.createProductionProductConfig(
            async (bytes) => Helpers.sha256(Buffer.from(bytes)),
        );
        const storage = makeStorage();
        storage.values[ProductConfig.CONFIG_STORAGE_KEY] = productConfig;
        const prepared = await preparedActivation();
        const eventPage = startEventPage({
          storage,
          privateWindowAccess: true,
          activationFactory: async () => prepared,
        });
        const current = await eventPage.send({type: 'firefox.settings.get'});
        Assert.strictEqual((await eventPage.send({
          type: 'firefox.activation.apply',
        })).ok, true);
        const result = await eventPage.send({
          type: 'firefox.settings.replace',
          expectedRevision: current.result.revision,
          settings: current.result.settings,
        });

        Assert.deepStrictEqual(result, {
          ok: false,
          error: {code: 'SETTINGS_STATE_UNAVAILABLE'},
        });

      });

  it('supports Clear then settings replace then a new explicit Apply',
      async function() {

        const productConfig = await ProductionProvider.createProductionProductConfig(
            async (bytes) => Helpers.sha256(Buffer.from(bytes)),
        );
        const storage = makeStorage();
        storage.values[ProductConfig.CONFIG_STORAGE_KEY] = productConfig;
        const prepared = await preparedActivation();
        const eventPage = startEventPage({
          storage,
          privateWindowAccess: true,
          activationFactory: async () => prepared,
        });
        Assert.strictEqual((await eventPage.send({
          type: 'firefox.activation.apply',
        })).ok, true);
        Assert.strictEqual((await eventPage.send({
          type: 'firefox.activation.clear',
        })).ok, true);
        const current = await eventPage.send({type: 'firefox.settings.get'});
        current.result.settings.flags.noDirect = true;
        Assert.strictEqual((await eventPage.send({
          type: 'firefox.settings.replace',
          expectedRevision: current.result.revision,
          settings: current.result.settings,
        })).ok, true);
        Assert.strictEqual((await eventPage.send({
          type: 'firefox.activation.apply',
        })).ok, true);
        Assert.strictEqual(eventPage.proxySettingsCalls.set, 2);
        Assert.strictEqual(eventPage.proxySettingsCalls.clear, 1);

      });

  it('reloads committed settings after genuine event-page recreation',
      async function() {

        const productConfig = await ProductionProvider.createProductionProductConfig(
            async (bytes) => Helpers.sha256(Buffer.from(bytes)),
        );
        const storage = makeStorage();
        storage.values[ProductConfig.CONFIG_STORAGE_KEY] = productConfig;
        const first = startEventPage({storage, bootId: 'settings-boot-one'});
        const current = await first.send({type: 'firefox.settings.get'});
        current.result.settings.rules.direct = ['direct.example'];
        Assert.strictEqual((await first.send({
          type: 'firefox.settings.replace',
          expectedRevision: 0,
          settings: current.result.settings,
        })).ok, true);
        const second = startEventPage({storage, bootId: 'settings-boot-two'});
        const restored = await second.send({type: 'firefox.settings.get'});

        Assert.strictEqual(restored.result.revision, 1);
        Assert.deepStrictEqual(
            restored.result.settings.rules.direct,
            ['direct.example'],
        );
        Assert.notStrictEqual(
            first.context.rucbFirefoxRuntime.bootId,
            second.context.rucbFirefoxRuntime.bootId,
        );

      });

  it('maps production floor prerequisites and failures without activation',
      async function() {

        const prepared = await preparedActivation();
        const cases = [
          [
            {privateWindowAccess: false},
            'PRIVATE_ACCESS_REQUIRED',
          ],
          [
            {
              privateWindowAccess: true,
              randomError: new Error('synthetic random failure'),
            },
            'FLOOR_GENERATION_FAILED',
          ],
          [
            {
              privateWindowAccess: true,
              proxySetError: new Error('synthetic proxy write failure'),
            },
            'ACTIVATION_ROLLBACK_FAILED',
          ],
          [
            {
              privateWindowAccess: true,
              afterSetProxySettings: {
                levelOfControl: 'controlled_by_other_extensions',
                value: {proxyType: 'none'},
              },
            },
            'ACTIVATION_ROLLBACK_FAILED',
          ],
        ];
        for (const [options, code] of cases) {
          const eventPage = startEventPage(Object.assign({}, options, {
            activationFactory: async () => prepared,
          }));
          const result = await eventPage.send({
            type: 'firefox.activation.apply',
          });
          Assert.strictEqual(result.ok, false);
          Assert.strictEqual(result.error.code, code);
          Assert.strictEqual(
              (await eventPage.send({type: 'firefox.capabilities.get'}))
                  .result.providerDatasetAvailable,
              true,
          );
        }

      });

  it('exposes exact-match Clear but never acquisition through RPC', async function() {

    const eventPage = startEventPage();
    const cleared = await eventPage.send({type: 'firefox.activation.clear'});

    Assert.deepStrictEqual(cleared, {
      ok: true,
      result: {intent: 'OFF', status: 'ALREADY_CLEAR'},
    });
    Assert.strictEqual(eventPage.proxySettingsCalls.set, 0);
    Assert.strictEqual(eventPage.proxySettingsCalls.clear, 0);

  });

  it('recreates an event page with a fresh boot and the same OFF intent', async function() {

    const storage = makeStorage();
    const first = startEventPage({storage, bootId: 'boot-one'});
    await first.ready();
    const second = startEventPage({storage, bootId: 'boot-two'});
    await second.ready();
    const capabilities = await second.send({type: 'firefox.capabilities.get'});

    Assert.strictEqual(first.context.rucbFirefoxRuntime.bootId, 'boot-one');
    Assert.strictEqual(second.context.rucbFirefoxRuntime.bootId, 'boot-two');
    Assert.strictEqual(capabilities.result.runtimeState, 'OFF');
    Assert.deepStrictEqual(
        JSON.parse(JSON.stringify(storage.values[OffState.STORAGE_KEY])), {
          schemaVersion: 3,
          intent: 'OFF',
          floorIdentity: null,
        });

  });

  it('contains no remote execution or caller-controlled activation input',
      function() {

        const runtimeSource = [
          offStateSource,
          proxyControlSource,
          datasetStoreSource,
          providerUpdaterSource,
          datasetPromotionSource,
          providerLookupSource,
          datasetRuntimeSource,
          routingAdapterSource,
          proxyAuthSource,
          productConfigSource,
          productionProviderSource,
          activationControllerSource,
        ].join('\n');
        for (const forbidden of [
          'XMLHttpRequest',
          'extension-chromium-mv3',
          'src/chromium/',
          'eval(',
          'Function(',
        ]) {
          Assert.strictEqual(runtimeSource.includes(forbidden), false, forbidden);
        }
        Assert.strictEqual(
            eventPageSource.includes('root.fetch(packagedUrl'),
            true,
        );
        Assert.strictEqual(eventPageSource.includes('http://'), false);
        Assert.strictEqual(eventPageSource.includes('https://'), false);
        Assert.strictEqual(
            eventPageSource.includes('acquireRandomFloor('),
            false,
        );
        Assert.strictEqual(eventPageSource.includes('activatePrepared('), true);
        Assert.strictEqual(
            eventPageSource.includes('createActivationFactory('),
            true,
        );
        Assert.strictEqual(eventPageSource.includes('fetchAndStage'), false);
        Assert.strictEqual(eventPageSource.includes('promoteStaged'), false);
        Assert.strictEqual(eventPageSource.includes('recoveryFactory,'), true);
        Assert.strictEqual(eventPageSource.includes('proxy.settings.set'), false);

      });

});
