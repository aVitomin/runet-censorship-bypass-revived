'use strict';

(function startFirefoxEventPage(root) {

  const localStore = root.rcbRuleStore.wrap(browser.storage.local, {family: 'firefox'});
  const failureNotice = root.rcbRulePolicy.failureNotice();
  const offState = root.rucbFirefoxOffState;
  const proxyControlApi = root.rucbFirefoxProxyControl;
  const proxyAuthApi = root.rucbFirefoxProxyAuth;
  const routing = root.rucbFirefoxRoutingAdapter;
  const activationApi = root.rucbFirefoxActivationController;
  const datasetStoreApi = root.rucbFirefoxDatasetStore;
  const providerUpdateControlApi = root.rucbFirefoxProviderUpdateControl;
  const productConfigApi = root.rucbFirefoxProductConfig;
  const productionProviderApi = root.rucbFirefoxProductionProvider;
  const antizapret = root.rucbFirefoxLocalAntizapret;
  const requestAntizapret = root.rucbAntizapretPac.createRequestGate(localStore);
  let verifiedAntizapret;
  let antizapretBackend;
  let antizapretDownload = null;
  let antizapretImportRevision = 0;
  const antizapretLookups = new Map();
  const antizapretStore = () => {
    if (!antizapretBackend) {
      antizapretBackend = datasetStoreApi.createIndexedDbBackend(root.indexedDB, {
        databaseName: 'rucb-firefox-antizapret-v1',
      });
    }
    return antizapretBackend;
  };
  const antizapretIdentity = (hash) => ({
    providerKey: antizapret.IDENTITY.providerKey,
    datasetVersion: `pac-${hash.slice(0, 24)}`,
    artifactSha256: hash,
  });
  const loadAntizapret = async (identity = antizapret.IDENTITY) => {
    if (!antizapret.isIdentity(identity)) throw new Error('ANTIZAPRET_INVALID_IDENTITY');
    if (identity.datasetVersion !== antizapret.IDENTITY.datasetVersion) {
      if (antizapretLookups.has(identity.artifactSha256)) {
        return antizapretLookups.get(identity.artifactSha256);
      }
      const record = await antizapretStore().readArtifact(identity.artifactSha256);
      const bytes = record && record.artifactBytes;
      if (!(bytes instanceof Uint8Array) || bytes.length > antizapret.MAX_BYTES ||
          await sha256(bytes) !== identity.artifactSha256) throw new Error('ANTIZAPRET_RULES_UNAVAILABLE');
      const rules = JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(bytes));
      const lookup = antizapret.createLookup(rules);
      if (antizapretLookups.size >= 2) {
        antizapretLookups.delete(antizapretLookups.keys().next().value);
      }
      antizapretLookups.set(identity.artifactSha256, lookup);
      return lookup;
    }
    if (!verifiedAntizapret) {
      verifiedAntizapret = antizapret.load(readPackagedAsset, sha256).catch((error) => {
        verifiedAntizapret = null;
        throw error;
      });
    }
    return verifiedAntizapret;
  };

  async function latestAntizapret() {
    let pointers;
    try {
      pointers = await antizapretStore().readPointers(antizapret.IDENTITY.providerKey);
    } catch (_error) {
      // Older local QA builds can still use their digest-pinned packaged snapshot.
    }
    const hash = pointers && pointers.activeArtifactSha256;
    const identity = typeof hash === 'string' && /^[a-f0-9]{64}$/.test(hash) ?
      antizapretIdentity(hash) : antizapret.IDENTITY;
    await loadAntizapret(identity);
    return identity;
  }

  async function stageAntizapret(text) {
    const pacBytes = new TextEncoder().encode(text);
    if (!pacBytes.length || pacBytes.length > antizapret.MAX_BYTES) throw new Error('ANTIZAPRET_INVALID_PAC');
    const rules = antizapret.parsePac(text);
    const artifactBytes = new TextEncoder().encode(JSON.stringify(rules));
    if (artifactBytes.length > antizapret.MAX_BYTES) throw new Error('ANTIZAPRET_INVALID_PAC');
    const artifactSha256 = await sha256(artifactBytes);
    const providerKey = antizapret.IDENTITY.providerKey;
    const store = antizapretStore();
    const previous = await store.readPointers(providerKey);
    const previousHash = previous && previous.activeArtifactSha256;
    const saved = await settingsController.get();
    const savedIdentity = saved.settings.source === providerKey ?
      await readRoutingIdentity(true) : null;
    await store.commit({artifactSha256, providerKey, artifactBytes}, {
      schemaVersion: datasetStoreApi.LEGACY_POINTER_SCHEMA_VERSION,
      providerKey,
      activeArtifactSha256: artifactSha256,
      previousLkgArtifactSha256: previousHash && previousHash !== artifactSha256 ?
        previousHash : previous && previous.previousLkgArtifactSha256 || null,
      packagedBaselineArtifactSha256: null,
    });
    if (savedIdentity && savedIdentity.artifactSha256 !== artifactSha256) {
      await settingsController.replace(
          saved.revision, saved.settings, antizapretIdentity(artifactSha256),
      );
    }
    availableSources.add(providerKey);
    invalidateOptionsStatus();
    await collectUnusedProviderDatasets(true);
    return {ok: true, result: {code: 'staged'}};
  }
  function queueAntizapretRules(text, importRevision) {

    return enqueueRpcControlOperation(async () => {
      // A slow download must not replace a file imported while it waited.
      if (importRevision !== undefined && importRevision !== antizapretImportRevision) {
        return {ok: true, result: {code: 'superseded'}};
      }
      try {
        const result = await stageAntizapret(text);
        if (importRevision === undefined) antizapretImportRevision += 1;
        return result;
      } catch (_error) {
        return errorResponse('ANTIZAPRET_IMPORT_FAILED');
      }
    });

  }

  async function downloadAntizapretRules(importRevision) {

    let text;
    try {
      const attempt = await requestAntizapret(async () => ({
        value: await antizapret.download(root.fetch.bind(root)),
      }));
      if (attempt.retryAfterSeconds) {
        return {ok: true, result: {code: 'cooldown', retryAfterSeconds: attempt.retryAfterSeconds}};
      }
      text = attempt.value;
    } catch (error) {
      return errorResponse(error && error.code === 'ANTIZAPRET_HTTP_403' ?
        'ANTIZAPRET_HTTP_403' : 'ANTIZAPRET_DOWNLOAD_FAILED');
    }
    return queueAntizapretRules(text, importRevision);

  }

  const datasetPromotionApi = root.rucbFirefoxDatasetPromotion;
  const settingsControlApi = root.rucbFirefoxSettingsControl;
  const transfer = root.rucbConfigurationTransfer;
  const transferAdapter = root.rucbFirefoxConfigurationTransfer;
  const siteControlApi = root.rucbFirefoxSiteControl;
  const operationalStatusApi = root.rucbFirefoxOperationalStatus;
  let activationController = null;
  let settingsController = null;
  let siteController = null;
  let operationalController = null;
  let productionDatasetStore = null;
  let datasetPromotionController = null;
  let providerUpdateController = null;
  let popupRoutingRefresh = null;
  const availableSources = new Set();
  const promotionControllers = new Map();
  const updateControllers = new Map();
  const providerRefreshes = new Map();
  // Historical display metadata only: never a trust/availability/routing cache.
  // Settings, activation and recovery still verify artifacts on every read.
  const verifiedSourceDates = new Map();

  function datasetMetadataKey(identity) {

    return JSON.stringify([identity.providerKey, identity.datasetVersion, identity.artifactSha256]);

  }

  function rememberSourceDate(verification) {

    const dataset = verification.dataset;
    const timestamp = Date.parse(dataset.envelope.generatedAt);
    const key = datasetMetadataKey(dataset.identity);
    verifiedSourceDates.delete(key);
    verifiedSourceDates.set(key,
        Number.isSafeInteger(timestamp) && timestamp > 0 ? timestamp : null);
    if (verifiedSourceDates.size > 3) {
      verifiedSourceDates.delete(verifiedSourceDates.keys().next().value);
    }

  }
  let providerBootstrapState = Object.freeze({
    ok: false,
    status: 'INITIALIZING',
    datasetAvailable: false,
    productConfigAvailable: false,
  });

  async function sha256(bytes) {

    const digest = await root.crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest), (value) =>
      value.toString(16).padStart(2, '0')).join('');

  }

  function createProductionDatasetStore() {

    if (!productionDatasetStore) {
      // Construct the data backend only for an actual dataset operation. Manual
      // routing must remain available when IndexedDB itself cannot be opened.
      let indexedBackend;
      const backend = Object.fromEntries(['readArtifact', 'readPointers', 'commit',
        'hasArtifactHash', 'collectGarbage'].map((method) =>
        [method, async (...args) => {
          if (!indexedBackend) {
            indexedBackend = datasetStoreApi.createIndexedDbBackend(root.indexedDB);
          }
          return indexedBackend[method](...args);
        }]));
      productionDatasetStore = datasetStoreApi.createStore({backend, sha256});
    }
    return productionDatasetStore;

  }

  async function readPackagedAsset(relativePath, maximumBytes) {

    const packagedUrl = browser.runtime.getURL(relativePath);
    const response = await root.fetch(packagedUrl, {
      cache: 'no-store',
      credentials: 'omit',
      method: 'GET',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
    });
    if (!response || response.ok !== true || response.status !== 200 ||
        response.redirected === true || response.url !== packagedUrl) {
      const error = new TypeError('PACKAGED_ASSET_READ_FAILED');
      error.code = 'PACKAGED_ASSET_READ_FAILED';
      throw error;
    }
    const declared = Number(response.headers.get('content-length'));
    if (Number.isFinite(declared) && declared > maximumBytes) {
      const error = new TypeError('PACKAGED_ASSET_TOO_LARGE');
      error.code = 'PACKAGED_ASSET_TOO_LARGE';
      throw error;
    }
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (!bytes.byteLength || bytes.byteLength > maximumBytes) {
      const error = new TypeError('PACKAGED_ASSET_TOO_LARGE');
      error.code = 'PACKAGED_ASSET_TOO_LARGE';
      throw error;
    }
    return bytes;

  }

  const productFactoryOptions = {
    storageArea: localStore,
    createDatasetStore: createProductionDatasetStore,
    sha256,
  };
  const activationFactory = productConfigApi.createActivationFactory(
      productFactoryOptions,
  );
  const recoveryFactory = productConfigApi.createRecoveryFactory(
      productFactoryOptions,
  );
  const providerBootstrap = productionProviderApi.createBootstrap({
    storageArea: localStore,
    datasetStore: createProductionDatasetStore(),
    sha256,
    readPackagedAsset,
  });
  const routingAdapter = routing.createAdapter({
    runtimeStateForRequest: () => activationController ?
      activationController.currentRuntimeState() : routing.STATES.INITIALIZING,
    routingInputForRequest: (details) =>
      activationController.routingInputForRequest(details),
    antizapretSession: () => activationController && activationController.antizapretSession(),
    verifyAntizapretSession: (session) => activationController.verifyAntizapretSession(session),
    credentialResolverForRequest: () =>
      activationController.credentialResolverForRequest(),
  });
  const proxyAuth = proxyAuthApi.createHandler({
    routingAdapter,
    resolveCredentials: (_authRef, details) =>
      routingAdapter.resolveCredentialsForChallenge(details),
  });
  function clearEphemeralState() {

    failureNotice.reset();

    routingAdapter.clearAllAuthorizations();
    proxyAuth.clearAllAttempts();

  }
  const proxyControl = proxyControlApi.createController({
    proxySettings: browser.proxy.settings,
    storageArea: localStore,
    isPrivateAccessAllowed: () =>
      browser.extension.isAllowedIncognitoAccess(),
    clearEphemeralState,
  });
  activationController = activationApi.createController({
    proxyControl,
    createDatasetRuntime: (options) => root.rucbFirefoxDatasetRuntime.createRuntime(
        Object.assign({}, options, {
          loadAntizapret,
          resolveAntizapretDns: (hostname) =>
            antizapret.resolveDns(hostname, browser.dns),
        }),
    ),
    recoveryFactory,
    routingAdapter,
    proxyAuth,
    storageArea: localStore,
  });
  settingsController = settingsControlApi.createController({
    storageArea: localStore,
    sha256,
    activationSnapshot: () => activationController.snapshot(),
    async currentProviderDatasetIdentity(providerKey = productionProviderApi.PROVIDER_KEY) {

      if (providerKey === 'antizapret-local') {
        try {
          const identity = await latestAntizapret();
          availableSources.add(providerKey);
          return identity;
        } catch (_error) {
          return null;
        }
      }
      const loaded = await createProductionDatasetStore().loadVerifications(
          providerKey, {firstUsableOnly: true},
      );
      const selected = [loaded.active, loaded.previousLkg, loaded.packagedBaseline]
          .find((value) => value && value.ok);
      if (selected) return selected.dataset.identity;
      return providerKey === productionProviderApi.PROVIDER_KEY ?
        productionProviderApi.datasetIdentity() : null;

    },
    async datasetIdentityAvailable(identity) {

      if (identity.providerKey === 'antizapret-local') {
        try {
          if (!antizapret.isIdentity(identity)) return false;
          await loadAntizapret(identity);
          availableSources.add(identity.providerKey);
          return true;
        } catch (_error) {
          return false;
        }
      }
      const stored = await createProductionDatasetStore().loadVerifications(
          identity.providerKey, {artifactSha256: identity.artifactSha256},
      );
      const matching = [stored.active, stored.previousLkg, stored.packagedBaseline]
          .find((verification) => verification && verification.ok === true &&
            verification.dataset.identity.providerKey === identity.providerKey &&
            verification.dataset.identity.datasetVersion ===
              identity.datasetVersion &&
            verification.dataset.identity.artifactSha256 ===
              identity.artifactSha256);
      if (matching) rememberSourceDate(matching);
      if (matching) availableSources.add(identity.providerKey);
      else availableSources.delete(identity.providerKey);
      if (identity.providerKey === productionProviderApi.PROVIDER_KEY) {
        providerBootstrapState = Object.assign({}, providerBootstrapState, {
          datasetAvailable: Boolean(matching),
        });
      }
      return Boolean(matching);

    },
  });
  const routingSettingsController = {
    get: () => settingsController.getEffective(),
    replace: (...args) => settingsController.replace(...args),
  };
  siteController = siteControlApi.createController({
    settingsController: routingSettingsController,
  });
  const savedSiteController = siteControlApi.createController({
    settingsController,
  });
  operationalController = operationalStatusApi.createController({
    storageArea: localStore,
    actionApi: browser.action,
    notificationsApi: browser.notifications,
    tabsApi: browser.tabs,
    runtimeApi: browser.runtime,
    extensionApi: browser.extension,
    proxySettings: browser.proxy.settings,
    settingsController: routingSettingsController,
    siteController: {
      get: (tabUrl, verified) => siteControlApi.targetFromUrl(tabUrl).controllable ?
        siteController.get(tabUrl, verified) : null,
    },
    activationSnapshot: () => activationController.snapshot(),
    getEffectiveId: async () => effectiveConfigurationId(
        await productConfigApi.readEffectiveRecords(localStore)),
    fetch: root.fetch.bind(root),
    AbortController: root.AbortController,
    getMessage: (key) => browser.i18n.getMessage(key),
    getDatasetInfo: async () => {
      const identity = await readRoutingIdentity();
      return {available: Boolean(identity && routingSourceAvailable(identity.providerKey)),
        version: identity && identity.datasetVersion};
    },
  });
  for (const providerKey of ['anticensority', 'antifilter']) {
    promotionControllers.set(providerKey, datasetPromotionApi.createController({
      storageArea: localStore,
      datasetStore: createProductionDatasetStore(),
      sha256,
      activationSnapshot: () => activationController.snapshot(),
      providerKey,
      allowRulist: allowCurrentRulist,
      replacePrepared: (prepared) => activationController.replacePrepared(prepared),
    }));
  }
  async function allowCurrentRulist() {
    // Do not load a multi-million-host artifact just to find no saved grant.
    // The small record can only deny. Approval still requires a verified snapshot.
    const key = productConfigApi.SETTINGS_COMMIT_STORAGE_KEY;
    const commit = (await localStore.get(key))[key];
    if (!commit || !commit.settings || !commit.settings.flags ||
        commit.settings.flags.useRulistFallback !== true) return false;
    const {saved, effective} = await settingsController.getConfigurationSnapshot();
    // Pending consent must never authorize the active source. A pending
    // revocation can already stop further backup downloads and installations.
    return saved.settings.source === 'antifilter' && saved.settings.flags.useRulistFallback === true &&
      (!effective || effective.settings.source === 'antifilter' &&
        effective.settings.flags.useRulistFallback === true);
  }

  async function selectedSource() {
    try {
      const identity = await readRoutingIdentity();
      return identity && identity.providerKey === 'antifilter' ? 'antifilter' : 'anticensority';
    } catch (_error) {
      // Maintenance may stage fixed-source data while configuration is broken.
      // Apply and promotion independently require a proven exact configuration.
      return 'anticensority';
    }
  }
  datasetPromotionController = {
    async initialize() {
      const stored = await localStore.get(
          productConfigApi.DATASET_PROMOTION_STORAGE_KEY);
      const journal = stored[productConfigApi.DATASET_PROMOTION_STORAGE_KEY];
      const source = journal ? journal.providerKey : 'anticensority';
      if (!promotionControllers.has(source)) return {ok: false, code: 'DATASET_PROMOTION_RECOVERY_REQUIRED'};
      return promotionControllers.get(source).initialize();
    },
  };
  async function readRoutingIdentity(savedOnly = false) {

    const activation = activationController.snapshot();
    const effective = !savedOnly && activation && activation.durableIntent === offState.ON ?
      await productConfigApi.readEffectiveRecords(localStore) : null;
    if (effective) return effective[productConfigApi.CONFIG_STORAGE_KEY].datasetIdentity;
    const stored = await localStore.get(
        productConfigApi.CONFIG_STORAGE_KEY,
    );
    if (!stored || !Object.prototype.hasOwnProperty.call(
        stored,
        productConfigApi.CONFIG_STORAGE_KEY,
    )) {
      return null;
    }
    const verified = await productConfigApi.verifyProductConfig(
        stored[productConfigApi.CONFIG_STORAGE_KEY],
        sha256,
    );
    return verified.config.datasetIdentity;

  }
  function routingSourceAvailable(providerKey) {

    return providerKey === 'manual' || availableSources.has(providerKey) ||
      providerKey === productionProviderApi.PROVIDER_KEY &&
      providerBootstrapState.datasetAvailable === true;

  }
  async function readCurrentDatasetIdentity() {

    const identity = await readRoutingIdentity();
    return identity && ['anticensority', 'antifilter'].includes(identity.providerKey) ?
      identity : null;

  }
  async function readCurrentDatasetInfo() {

    const identity = await readCurrentDatasetIdentity();
    if (!identity) return {identity: null, sourceUpdatedAt: null};
    const key = datasetMetadataKey(identity);
    if (verifiedSourceDates.has(key)) {
      return {identity, sourceUpdatedAt: verifiedSourceDates.get(key)};
    }
    const loaded = await createProductionDatasetStore().loadVerifications(
        identity.providerKey, {artifactSha256: identity.artifactSha256},
    );
    const verified = [loaded.active, loaded.previousLkg, loaded.packagedBaseline].find((value) =>
      value && value.ok && value.dataset.identity.artifactSha256 === identity.artifactSha256 &&
      value.dataset.identity.datasetVersion === identity.datasetVersion);
    if (verified) rememberSourceDate(verified);
    return {identity, sourceUpdatedAt: verifiedSourceDates.get(key) || null};

  }
  const updateStore = createProductionDatasetStore();
  // Downloads can wait outside the control queue. Persist candidate pointers
  // under the same queue as installation so no promotion can race staging.
  const queuedUpdateStore = Object.assign({}, updateStore, {
    stageAuthenticatedCandidate: (candidate) =>
      enqueueRpcControlOperation(() => updateStore.stageAuthenticatedCandidate(candidate)),
    stageHttpsCandidate: (candidate) =>
      enqueueRpcControlOperation(() => updateStore.stageHttpsCandidate(candidate)),
  });
  for (const providerKey of ['anticensority', 'antifilter']) {
    updateControllers.set(providerKey, providerUpdateControlApi.createController({
      storageArea: localStore,
      datasetStore: queuedUpdateStore,
      alarmsApi: browser.alarms,
      fetchImpl: root.fetch.bind(root),
      cryptoSubtle: root.crypto.subtle,
      AbortController: root.AbortController,
      sha256,
      providerKey,
      trustConfiguration: providerKey === 'anticensority' ? productionProviderApi.UPDATE_TRUST_CONFIGURATION :
      {enabled: false, manifestUrl: null, providerKey, trustedPublicKeys: {}},
      createSourceUpdater: providerKey === 'antifilter' ? root.rucbFirefoxAntifilterUpdater.createUpdater : undefined,
      sourceUpdateEnabled: productionProviderApi.SOURCE_UPDATE_ENABLED,
      readCurrentDatasetIdentity,
      readCurrentDatasetInfo,
    }));
  }
  providerUpdateController = {
    async updateConfigured() {
      return updateControllers.get(await selectedSource()).updateConfigured();
    },
    async initialize() {
      for (const controller of updateControllers.values()) await controller.initialize();
    },
  };
  providerUpdateController.publicStatus = async () =>
    updateControllers.get(await selectedSource()).publicStatus();

  // Firefox can suspend an event page after 30s even with a pending RPC
  // (Mozilla bug 2088964). A bounded read of our existing alarm keeps only
  // the current transfer and its verification alive. Never create an alarm,
  // change its deadline, or continue activity after the operation settles.
  async function runProviderTask(operation) {
    let timer;
    let remaining = 12;
    const schedule = () => {
      timer = root.setTimeout(() => {
        browser.alarms.get(providerUpdateControlApi.ALARM_NAME).catch(() => undefined);
        if (--remaining > 0) schedule();
      }, 15000);
    };
    if (browser.alarms && browser.alarms.get) schedule();
    try {
      return await operation();
    } finally {
      root.clearTimeout(timer);
    }
  }

  async function checkRoutingSource(source, useRulistFallback) {
    if (source === 'manual') return {code: 'manual'};
    if (source === 'antizapret-local') {
      try {
        await latestAntizapret();
        return {code: 'ready'};
      } catch (_error) {
        return {code: 'unavailable'};
      }
    }
    let result;
    if (source === 'antifilter') {
      const store = root.rucbDomainCandidateStore.createStore({sha256});
      try {
        result = await root.rucbAntifilterSource.createUpdater({store, sha256})
            .check({mode: 'QUARANTINE_INVALID_V1', useRulistFallback});
      } finally {
        store.close();
      }
    } else {
      result = await root.rucbFirefoxProviderSourceUpdater.createUpdater({
        fetchImpl: root.fetch.bind(root), sha256, store: createProductionDatasetStore(),
      }).check();
    }
    if (result.ok) {
      return {code: 'ready', fallback: result.fallback === true,
        notModified: result.notModified === true, sourceUpdatedAt: result.sourceUpdatedAt};
    }
    const {code, httpStatus} = result;
    if (source === 'antifilter') {
      const problem = root.rucbAntifilterSource.problem(code);
      if (problem) return {code: problem.toLowerCase()};
    }
    if (Number.isInteger(httpStatus) && httpStatus >= 400 && httpStatus <= 599) return {code: 'http', httpStatus};
    if (code.includes('TIMEOUT')) return {code: 'timeout'};
    if (code.includes('BUSY')) return {code: 'busy'};
    if (code.includes('FETCH_FAILED')) return {code: 'network'};
    return {code: 'invalid'};
  }

  async function prepareAntifilter(useRulistFallback) {
    const controller = updateControllers.get('antifilter');
    const checked = await controller.check(useRulistFallback);
    if (!checked.ok) return errorResponse(safeProviderUpdateErrorCode(checked));
    // The updater already uses the control queue for staging. Only serialize
    // publication after checking, so the queue never waits for itself.
    return enqueueRpcControlOperation(() => finishAntifilterPreparation(useRulistFallback));
  }

  async function finishAntifilterPreparation(useRulistFallback) {
    const store = createProductionDatasetStore();
    // Replacing an unselected, previously prepared backup cannot alter
    // routing. Bound replacements always use the normal promotion journal.
    const prepared = await root.rucbFirefoxAntifilterUpdater.publishFirstCandidate(
        store, useRulistFallback, async () => {
          const {saved, effective} = await settingsController.getConfigurationSnapshot();
          return saved.settings.source !== 'antifilter' &&
            (!effective || effective.settings.source !== 'antifilter');
        });
    if (!prepared.ok) return errorResponse(prepared.code);
    await collectUnusedProviderDatasets();
    invalidateOptionsStatus();
    return {ok: true, result: prepared.fallback ?
      {status: 'PREPARED', fallback: true} : {status: 'PREPARED'}};
  }
  const bootId = root.crypto && typeof root.crypto.randomUUID === 'function' ?
    root.crypto.randomUUID() :
    `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

  function errorResponse(code) {

    return {ok: false, error: {code}};

  }

  const SAFE_APPLY_ERROR_CODES = new Set([
    ...Object.values(productConfigApi.ERRORS),
    ...Object.values(activationApi.ERRORS),
    ...Object.values(proxyControlApi.ERRORS),
    'DATASET_INDEX_BUILD_FAILED',
    'NO_USABLE_PROVIDER_DATASET',
    'SELECTED_DATASET_UNAVAILABLE',
  ]);
  const SAFE_SETTINGS_ERROR_CODES = new Set(
      Object.values(settingsControlApi.ERRORS)
          .concat(Object.values(siteControlApi.ERRORS)),
  );
  const SAFE_PROMOTION_ERROR_CODES = new Set(
      [...Object.values(datasetPromotionApi.ERRORS), ...SAFE_APPLY_ERROR_CODES],
  );

  function exactRpcRequest(message, type) {

    return Boolean(message) && typeof message === 'object' &&
      !Array.isArray(message) && message.type === type &&
      Object.keys(message).length === 1;

  }

  function providerRpcRequest(message, type) {
    return exactRpcRequest(message, type) ||
      Boolean(message && message.type === type && Object.keys(message).length === 2 &&
        Object.prototype.hasOwnProperty.call(message, 'expectedProviderKey') &&
        updateControllers.has(message.expectedProviderKey));
  }

  function safeApplyErrorCode(value) {

    const code = typeof value === 'string' ? value :
      value && typeof value === 'object' ? value.code : null;
    return SAFE_APPLY_ERROR_CODES.has(code) ? code :
      activationApi.ERRORS.ACTIVATION_FAILED;

  }

  function safeSettingsErrorCode(value) {

    const code = typeof value === 'string' ? value :
      value && typeof value === 'object' ? value.code : null;
    return SAFE_SETTINGS_ERROR_CODES.has(code) ? code :
      settingsControlApi.ERRORS.SETTINGS_STATE_UNAVAILABLE;

  }

  function safePromotionErrorCode(value) {

    const code = typeof value === 'string' ? value :
      value && typeof value === 'object' ? value.code : null;
    return SAFE_PROMOTION_ERROR_CODES.has(code) ? code :
      datasetPromotionApi.ERRORS.RECOVERY_REQUIRED;

  }

  function settingsProjectionError(value) {

    const code = safeSettingsErrorCode(value);
    if (['RULE_POLICY_INVALID', 'RULE_PROFILE_REQUIRED'].includes(code)) return errorResponse(code);
    return errorResponse(settingsControlApi.ERRORS.SETTINGS_STATE_UNAVAILABLE);

  }

  function safeProviderUpdateErrorCode(value) {

    const code = typeof value === 'string' ? value :
      value && typeof value === 'object' ? value.code : null;
    return Object.values(providerUpdateControlApi.ERRORS).includes(code) ?
      code : providerUpdateControlApi.ERRORS.UPDATE_FAILED;

  }

  function exactSettingsReplaceRequest(message) {

    return Boolean(message) && typeof message === 'object' &&
      !Array.isArray(message) &&
      message.type === 'firefox.settings.replace' &&
      Object.keys(message).length === 3 &&
      Object.prototype.hasOwnProperty.call(message, 'expectedRevision') &&
      Object.prototype.hasOwnProperty.call(message, 'settings');

  }

  function exactTabStateRequest(message, type) {

    return Boolean(message) && typeof message === 'object' &&
      !Array.isArray(message) && message.type === type &&
      Object.keys(message).length === 2 &&
      Object.prototype.hasOwnProperty.call(message, 'tabUrl') &&
      typeof message.tabUrl === 'string';

  }

  function exactSiteReplaceRequest(message) {

    return Boolean(message) && typeof message === 'object' &&
      !Array.isArray(message) && message.type === 'firefox.site.replace' &&
      Object.keys(message).length === 5 &&
      Object.prototype.hasOwnProperty.call(message, 'tabUrl') &&
      Object.prototype.hasOwnProperty.call(message, 'expectedRevision') &&
      Object.prototype.hasOwnProperty.call(message, 'mode') &&
      Object.prototype.hasOwnProperty.call(message, 'scope');

  }

  function exactHealthCheckRequest(message) {

    if (!message || typeof message !== 'object' || Array.isArray(message) ||
        message.type !== 'firefox.health.check') {
      return false;
    }
    const keys = Object.keys(message).sort();
    return keys.length === 1 && keys[0] === 'type' ||
      keys.length === 2 && keys[0] === 'tabUrl' && keys[1] === 'type' &&
      typeof message.tabUrl === 'string';

  }

  async function readPrivateWindowAccess() {

    try {
      const allowed = await browser.extension.isAllowedIncognitoAccess();
      if (allowed === true) return 'GRANTED';
      return allowed === false ? 'DENIED' : 'UNKNOWN';
    } catch (_error) {
      return 'UNKNOWN';
    }

  }

  let rpcControlQueue = Promise.resolve();
  let configurationApplying = false;

  function invalidateOptionsStatus() {

    // A wake-up hint only: consumers must reread authoritative, redacted RPCs.
    // No receiver is normal when Options is closed; UI delivery cannot fail Apply.
    try {
      Promise.resolve(browser.runtime.sendMessage({type: 'firefox.status.changed'}))
          .catch(() => undefined);
    } catch (_error) {
      // Notification delivery is best effort, not part of routing promotion.
    }

  }

  function pendingCredentialEntries(records) {

    const credentialConfig = records[productConfigApi.CREDENTIALS_STORAGE_KEY];
    // The credential record is optional when its descriptor requires no auth
    // refs. Saved writes use the equivalent canonical record with no entries.
    return credentialConfig === undefined ? [] : credentialConfig.entries;

  }

  async function capabilitiesStatus(saved = null) {

    const manifest = browser.runtime.getManifest();
    const activation = activationController.snapshot();
    let manual = saved && saved.settings.source === 'manual';
    let sourceKey = saved ? saved.settings.source : productionProviderApi.PROVIDER_KEY;
    if (!saved) {
      const stored = await localStore.get(productConfigApi.CONFIG_STORAGE_KEY);
      try {
        const verified = await productConfigApi.verifyProductConfig(
            stored[productConfigApi.CONFIG_STORAGE_KEY], sha256,
        );
        manual = verified.config.providerKey === 'manual';
        sourceKey = verified.config.providerKey;
      } catch (_error) {
        // Unproven config never makes a source available.
      }
    }
    return {
      apiVersion: 2,
      browser: 'FIREFOX',
      manifestVersion: manifest.manifest_version,
      runtimeModel: 'BACKGROUND_EVENT_PAGE',
      runtimeState: activation.runtimeState,
      durableIntent: activation.durableIntent,
      recoveryStatus: activation.recoveryStatus,
      recoveryFailureCode: activation.failureCode,
      privateWindowAccess: await readPrivateWindowAccess(),
      routingImplemented: true,
      activationSupported: true,
      providerDatasetImplemented: true,
      providerDatasetAvailable: manual || routingSourceAvailable(sourceKey),
      providerUpdateImplemented: true,
      providerUpdateConfigured: await providerUpdateController.updateConfigured(),
    };

  }

  function effectiveConfigurationId(records) {

    return records ? sha256(new TextEncoder().encode(JSON.stringify(
        {routing: records[productConfigApi.CONFIG_STORAGE_KEY].routingDescriptor,
          dataset: records[productConfigApi.CONFIG_STORAGE_KEY].datasetIdentity},
    ))) : null;

  }

  async function configurationStatus(snapshot = null) {

    const {saved, records, effective} = snapshot ||
      await settingsController.getConfigurationSnapshot();
    const activation = activationController.snapshot();
    const live = await browser.proxy.settings.get({});
    const privateAccess = await readPrivateWindowAccess();
    const active = activation.active && activation.runtimeState === 'READY' &&
      live.levelOfControl === 'controlled_by_this_extension' && privateAccess === 'GRANTED';
    const blocked = !active && (activation.runtimeState !== 'OFF' ||
      privateAccess !== 'GRANTED' ||
      ['not_controllable', 'controlled_by_other_extensions'].includes(live.levelOfControl));
    const effectiveId = await effectiveConfigurationId(records);
    const pending = Boolean(effective && saved.revision !== effective.revision);
    const categories = [];
    if (pending) {
      if (JSON.stringify(saved.settings.rules) !== JSON.stringify(effective.settings.rules) ||
          JSON.stringify(saved.settings.rulePolicy) !==
          JSON.stringify(effective.settings.rulePolicy)) {
        categories.push('siteRules');
      }
      if (['ownProxies', 'localTor', 'torBrowser', 'warp'].some((key) =>
        JSON.stringify(saved.settings[key]) !== JSON.stringify(effective.settings[key]))) categories.push('proxyConnections');
      // Password-only revisions have identical redacted settings. Compare private
      // records internally and return only the category, never a credential hash.
      const stored = await localStore.get(productConfigApi.CREDENTIALS_STORAGE_KEY);
      if (!categories.includes('proxyConnections') &&
          JSON.stringify(pendingCredentialEntries(stored)) !==
          JSON.stringify(pendingCredentialEntries(records))) {
        categories.push('proxyConnections');
      }
      if (!categories.length || saved.settings.source !== effective.settings.source ||
          JSON.stringify(saved.settings.flags) !== JSON.stringify(effective.settings.flags)) {
        categories.push('routingSettings');
      }
    }
    return {savedRevision: saved.revision, effectiveId, active, pending, blocked,
      applying: configurationApplying, pendingCategories: categories,
      reason: blocked ? privateAccess === 'UNKNOWN' ? 'PRIVATE_ACCESS_CHECK_FAILED' :
        privateAccess === 'DENIED' ? 'PRIVATE_ACCESS_REQUIRED' :
        activation.active && live.levelOfControl !== 'controlled_by_this_extension' ? 'CONTROL_LOSS' :
        activation.failureCode || activation.recoveryStatus : null};

  }

  async function getOptionsState() {

    try {
      const snapshot = await settingsController.getConfigurationSnapshot();
      const {saved, effective} = snapshot;
      const providerKey = await selectedSource();
      const [capabilities, operational, update, configuration] = await Promise.all([
        capabilitiesStatus(saved),
        operationalController.publicStatus(effective || saved),
        updateControllers.get(providerKey).publicStatus(),
        configurationStatus(snapshot),
      ]);
      // Name the same built-in source that produced the status. The editor
      // can already show a different Saved choice.
      const providerUpdate = Object.assign({}, update, {providerKey});
      const activeSource = configuration.active && effective ? effective.settings.source : null;
      return {ok: true, result: {capabilities, settings: saved,
        operational, providerUpdate, configuration, activeSource}};
    } catch (error) {
      return settingsProjectionError(error);
    }

  }

  function pendingSiteRoute(snapshot, tabUrl, assignments) {

    const target = siteControlApi.targetFromUrl(tabUrl);
    if (!target.controllable || !snapshot.effective) return null;
    const patterns = siteControlApi.patternsForHost(target.host);
    const active = siteControlApi.routeForSettings(snapshot.effective.settings, patterns);
    const saved = siteControlApi.routeForSettings(snapshot.saved.settings, patterns);
    const profiles = assignments || root.rcbRulePolicy.popupAssignments(
        'firefox', snapshot.effective.settings, snapshot.saved.settings, target.host,
    );
    return saved.mode !== active.mode || saved.pattern !== active.pattern ||
      saved.overlap !== active.overlap || profiles.savedAssignment || profiles.profileRemoved ?
      saved : null;

  }

  async function getPopupState(message) {

    try {
      const snapshot = await settingsController.getConfigurationSnapshot();
      const routingSettings = snapshot.effective || snapshot.saved;
      const [capabilities, site, operational, configuration, routingData] = await Promise.all([
        capabilitiesStatus(snapshot.saved),
        siteController.get(message.tabUrl, routingSettings),
        operationalController.publicStatus(routingSettings),
        configurationStatus(snapshot),
        popupRoutingDataMetadata(snapshot),
      ]);
      // Expose only this host's differing Saved match alongside Effective.
      const assignments = configuration.active && snapshot.effective && site.target.controllable ?
        root.rcbRulePolicy.popupAssignments('firefox', snapshot.effective.settings,
            configuration.pending ? snapshot.saved.settings : null, site.target.host) : {};
      const savedRoute = configuration.pending &&
        pendingSiteRoute(snapshot, message.tabUrl, assignments);
      routingData.active = configuration.active;
      const health = operationalController.healthForSite(message.tabUrl,
          configuration.active && site.route && site.route.mode === 'PROXY' ?
            configuration.effectiveId : null);
      const result = {capabilities, site, configuration, routingData,
        operational: Object.assign({}, operational, {health})};
      if (site.target.controllable) {
        // A site edit validates candidates against the exact Saved revision.
        const proxyCandidateAvailable =
          siteControlApi.proxyCandidateCount(snapshot.saved.settings) > 0;
        const patterns = Object.assign({}, site.patterns);
        if (site.route.mode === 'AUTO' && patterns.wildcardAvailable) {
          const covered = ({settings}) => root.mv3RoutingContract.domainHasRules(patterns.wildcard,
              settings.rules.direct.concat(settings.rules.proxy));
          if (covered(snapshot.saved) || covered(routingSettings)) patterns.domainHasRules = true;
        }
        result.site = Object.assign({}, site, {patterns, proxyCandidateAvailable});
        Object.assign(result, assignments);
        if (assignments.effectiveProfileName &&
            failureNotice.matches(message.tabId, configuration.effectiveId)) {
          result.profileFailure = true;
        }
      }
      if (savedRoute) result.savedRoute = savedRoute;
      return {ok: true, result};
    } catch (error) {
      return settingsProjectionError(error);
    }

  }

  async function popupRoutingDataMetadata(snapshot = null) {

    snapshot = snapshot || await settingsController.getConfigurationSnapshot();
    const source = (snapshot.effective || snapshot.saved).settings.source;
    const controller = updateControllers.get(source);
    const update = controller ? await controller.publicStatus() : null;
    const backup = source === 'antifilter' && update && update.currentDatasetVersion &&
      update.currentDatasetVersion.startsWith('rulist-');
    return {
      source: backup ? 'rulist' : source,
      sourceUpdatedAt: update ? update.sourceUpdatedAt : null,
      lastCheckedAt: update ? update.lastSuccessfulCheckAt : null,
      canCheck: Boolean(controller && await controller.updateConfigured()),
      updating: Boolean(popupRoutingRefresh || update && update.status === 'CHECKING'),
    };

  }

  async function refreshPopupRoutingData(expected, overlapping) {

    const before = await popupRoutingDataMetadata();
    const source = before.source === 'rulist' ? 'antifilter' : before.source;
    if (expected && expected !== source) return errorResponse('PROVIDER_TARGET_CHANGED');
    if (!before.canCheck) return {ok: true, result: {status: 'UNAVAILABLE'}};
    // The verified popup snapshot can take longer than a concurrent Options
    // fetch and promotion. Join only the matching work from this overlap.
    const checked = await (overlapping.get(source) || checkForProviderUpdate(source));
    if (checked && checked.error && checked.error.code === 'PROVIDER_TARGET_CHANGED') return checked;
    if (!checked || checked.ok !== true) {
      const code = checked && checked.error && checked.error.code;
      const issue = before.source === 'antifilter' || before.source === 'rulist' ?
        root.rucbAntifilterSource.problem(code) : null;
      return {ok: true, result: {status: issue || 'FAILED'}};
    }
    const status = checked.result.status;
    // Promotion is already serialized with Save/Apply/Clear by the existing
    // update path. A successful fetch alone is not an installed active update.
    const outcome = status === 'INSTALLED' ? (await configurationStatus()).active ? 'APPLIED' : 'PREPARED' :
      status === 'UNCHANGED' && !checked.result.update.updateAvailable ? 'UNCHANGED' :
        'DEFERRED';
    return {ok: true, result: {status: outcome}};

  }

  async function applySiteConfiguration(message) {

    const snapshot = await settingsController.getConfigurationSnapshot();
    const before = await configurationStatus(snapshot);
    if (message.expectedRevision !== before.savedRevision ||
        message.expectedEffectiveId !== before.effectiveId) {
      return errorResponse('SAVED_REVISION_CHANGED');
    }
    if (before.pending && message.applyAll !== true) return errorResponse('PENDING_CONFIRMATION_REQUIRED');
    if (before.pending && pendingSiteRoute(snapshot, message.tabUrl)) {
      return errorResponse('SAVED_REVISION_CHANGED');
    }
    configurationApplying = true;
    invalidateOptionsStatus();
    let saved;
    try {
      saved = await savedSiteController.replace(message);
      const applied = await applyPersistedProductConfiguration({expectedRevision: saved.revision});
      // A failed status read cannot undo a confirmed Save. Only claim that the
      // previous generation survived when it can be verified after Apply.
      const after = await configurationStatus().catch(() => null);
      if (after) after.applying = false;
      return {ok: true, result: {applied: applied.ok === true, saved: true,
        errorCode: applied.ok ? null : applied.error.code, configuration: after,
        previousActive: Boolean(before.active && after && after.active &&
          before.effectiveId === after.effectiveId)}};
    } catch (error) {
      return errorResponse(safeSettingsErrorCode(error));
    } finally {
      configurationApplying = false;
      invalidateOptionsStatus();
    }

  }

  function enqueueRpcControlOperation(operation) {

    const result = rpcControlQueue.then(operation, operation);
    rpcControlQueue = result.catch(() => undefined);
    return result;

  }

  async function collectUnusedProviderDatasets(onlyAntizapret = false) {

    try {
      const keys = [productConfigApi.CONFIG_STORAGE_KEY,
        productConfigApi.GENERATIONS_STORAGE_KEY,
        productConfigApi.DATASET_PROMOTION_STORAGE_KEY,
        productConfigApi.SETTINGS_TRANSACTION_STORAGE_KEY,
        offState.STORAGE_KEY];
      const stored = await localStore.get(keys);
      if (stored[productConfigApi.DATASET_PROMOTION_STORAGE_KEY] ||
          stored[productConfigApi.SETTINGS_TRANSACTION_STORAGE_KEY]) return;
      const protectedHashes = new Set();
      const protectIdentity = (identity) => {
        const canonical = offState.canonicalizeDatasetIdentity(identity);
        if (!canonical) return false;
        protectedHashes.add(canonical.artifactSha256);
        return true;
      };
      const config = stored[productConfigApi.CONFIG_STORAGE_KEY];
      if (config !== undefined) {
        const canonical = productConfigApi.canonicalProductConfig(config).config;
        if (!protectIdentity(canonical.datasetIdentity)) return;
      }
      const durable = stored[offState.STORAGE_KEY];
      if (durable !== undefined) {
        if (!offState.isCanonicalState(durable)) return;
        if (durable.intent === offState.ON && !protectIdentity(durable.datasetIdentity)) return;
      }
      const generations = stored[productConfigApi.GENERATIONS_STORAGE_KEY];
      if (generations !== undefined) {
        if (!generations || generations.schemaVersion !== 1 ||
            !Array.isArray(generations.records) || generations.records.length > 2) return;
        for (const record of generations.records) {
          const retainedConfig = record && record[productConfigApi.CONFIG_STORAGE_KEY];
          if (!retainedConfig) return;
          const canonical = productConfigApi.canonicalProductConfig(retainedConfig).config;
          if (!protectIdentity(canonical.datasetIdentity)) return;
        }
      }
      // The live routing runtime holds the verified parsed dataset in memory;
      // durable ON/generation identities cover recovery after event-page restart.
      const hashes = [...protectedHashes];
      if (antizapretBackend) await antizapretBackend.collectGarbage(hashes).catch(() => undefined);
      if (!onlyAntizapret) await createProductionDatasetStore().collectGarbage(hashes);
    } catch (_error) {
      // Collection is best effort after the authoritative state transition.
    }

  }

  async function applyPersistedProductConfiguration(message) {

    const current = activationController.snapshot();
    if (!current.active && (current.durableIntent !== offState.OFF ||
        current.runtimeState !== routing.STATES.OFF)) {
      return errorResponse(activationApi.ERRORS.BOOT_NOT_READY);
    }
    let prepared;
    try {
      const revision = message.expectedRevision === undefined ? null : message.expectedRevision;
      if (revision !== null) {
        const saved = await settingsController.get();
        if (saved.revision !== revision) return errorResponse('SAVED_REVISION_CHANGED');
      }
      if (message.expectedEffectiveId !== undefined) {
        const records = await productConfigApi.readEffectiveRecords(localStore);
        if (message.expectedEffectiveId !== await effectiveConfigurationId(records)) {
          return errorResponse('SAVED_REVISION_CHANGED');
        }
      }
      prepared = await activationFactory(revision);
    } catch (error) {
      return errorResponse(safeApplyErrorCode(error));
    }
    let activated;
    try {
      activated = current.active ?
        await activationController.replacePrepared(prepared) :
        await activationController.activatePrepared(prepared);
    } catch (_error) {
      return errorResponse(activationApi.ERRORS.ACTIVATION_FAILED);
    }
    if (!activated || activated.ok !== true) {
      return errorResponse(safeApplyErrorCode(
          activated && activated.error,
      ));
    }
    failureNotice.reset();
    return {
      ok: true,
      result: {intent: offState.ON, status: activated.status},
    };

  }

  async function clearProductActivation() {

    const cleared = await activationController.clear();
    if (!cleared.ok) {
      return errorResponse(cleared.error.code);
    }
    return {
      ok: true,
      result: {intent: offState.OFF, status: cleared.status},
    };

  }

  async function getProductSettings() {

    try {
      return {ok: true, result: await settingsController.get()};
    } catch (error) {
      return errorResponse(safeSettingsErrorCode(error));
    }

  }

  async function replaceProductSettings(message) {

    try {
      return {
        ok: true,
        result: await settingsController.replace(
            message.expectedRevision,
            message.settings,
        ),
      };
    } catch (error) {
      return errorResponse(safeSettingsErrorCode(error));
    }

  }

  async function getSiteSettings(message) {

    try {
      return {ok: true, result: await siteController.get(message.tabUrl)};
    } catch (error) {
      return errorResponse(safeSettingsErrorCode(error));
    }

  }

  async function replaceSiteSettings(message) {

    try {
      const current = activationController.snapshot();
      if (current.active || current.runtimeState !== routing.STATES.OFF ||
          current.durableIntent !== offState.OFF) {
        return errorResponse(settingsControlApi.ERRORS.SETTINGS_MUTATION_REQUIRES_OFF);
      }
      return {ok: true, result: await siteController.replace(message)};
    } catch (error) {
      return errorResponse(safeSettingsErrorCode(error));
    }

  }

  async function installStagedProviderDataset(expected) {

    // Called inside the control queue. Use this same provider for the whole transaction.
    const source = await selectedSource();
    if (expected && expected !== source) return errorResponse('PROVIDER_TARGET_CHANGED');
    const controller = updateControllers.get(source);
    if (!await controller.updateConfigured()) {
      return errorResponse(providerUpdateControlApi.ERRORS.TRUST_NOT_CONFIGURED);
    }
    configurationApplying = true;
    invalidateOptionsStatus();
    try {
      const installed = await promotionControllers.get(source).install();
      if (installed.status === 'INSTALLED' || installed.status === 'UNCHANGED') {
        await collectUnusedProviderDatasets();
      }
      try {
        if (installed.status === 'INSTALLED') await controller.markInstalled();
      } catch (_error) {
        // Promotion is authoritative even if optional UI status persistence
        // fails after the crash-safe transaction has committed.
      }
      return {ok: true, result: {status: installed.status}};
    } catch (error) {
      const code = safePromotionErrorCode(error);
      if (code === datasetPromotionApi.ERRORS.RECOVERY_REQUIRED) {
        await activationController.requireRecovery();
      }
      return errorResponse(code);
    } finally {
      configurationApplying = false;
      invalidateOptionsStatus();
      operationalController.refreshToolbar().catch(() => undefined);
    }

  }

  async function checkForProviderUpdate(expected) {
    // Options, popup and alarms may overlap. Share the installation as well
    // as the fetch, without joining a different provider after a source switch.
    const source = await selectedSource();
    if (expected && expected !== source) return errorResponse('PROVIDER_TARGET_CHANGED');
    if (!providerRefreshes.has(source)) {
      const work = runProviderTask(() => checkAndInstallProviderUpdate(source))
          .finally(() => providerRefreshes.delete(source));
      providerRefreshes.set(source, work);
      if (popupRoutingRefresh) popupRoutingRefresh.overlapping.set(source, work);
    }
    return providerRefreshes.get(source);
  }

  async function checkAndInstallProviderUpdate(source) {

    try {
      const controller = updateControllers.get(source);
      const allowed = source === 'antifilter' && await allowCurrentRulist();
      if (source === 'antifilter' && await selectedSource() !== source) {
        return errorResponse('PROVIDER_TARGET_CHANGED');
      }
      const checked = await controller.check(allowed, allowCurrentRulist);
      if (!checked || checked.ok !== true) {
        return errorResponse(safeProviderUpdateErrorCode(checked));
      }
      return await enqueueRpcControlOperation(() =>
        finishProviderUpdate(source, controller, checked));
    } catch (_error) {
      return errorResponse(providerUpdateControlApi.ERRORS.STATE_UNAVAILABLE);
    } finally {
      // Alarm checks must refresh open Options even if installation was deferred.
      invalidateOptionsStatus();
    }

  }

  async function finishProviderUpdate(source, controller, checked) {

    await collectUnusedProviderDatasets();
    const update = await controller.publicStatus();
    // A source switch, blocked runtime or external owner can leave the
    // validated candidate staged for later.
    let resultStatus = checked.status;
    if (!checked.revalidated && (checked.status === 'STAGED' || update.updateAvailable) &&
        await selectedSource() === source && await controller.updateConfigured()) {
      const current = activationController.snapshot();
      const canInstall = current && (
        current.active === true && current.runtimeState === 'READY' && current.durableIntent === 'ON' ||
        current.active === false && current.runtimeState === 'OFF' && current.durableIntent === 'OFF');
      let live;
      try {
        live = await browser.proxy.settings.get({});
      } catch (_error) {
        live = null;
      }
      const allowedLevels = current && current.active ? ['controlled_by_this_extension'] :
        ['controlled_by_this_extension', 'controllable_by_this_extension'];
      if (canInstall && live && allowedLevels.includes(live.levelOfControl)) {
        const installed = await installStagedProviderDataset(source);
        if (!installed.ok) return installed;
        resultStatus = installed.result.status;
      }
    }
    return {
      ok: true,
      result: {
        status: resultStatus,
        update: resultStatus === 'INSTALLED' ? await controller.publicStatus() : update,
      },
    };

  }

  async function runOperationalAction(kind, operation) {

    const token = operationalController.beginOperation(kind);
    try {
      return await operation();
    } finally {
      try {
        await operationalController.endOperation(token);
      } finally {
        invalidateOptionsStatus();
      }
    }

  }

  async function runHealthCheck(message) {

    try {
      return {
        ok: true,
        result: await operationalController.checkHealth(message.tabUrl),
      };
    } catch (_error) {
      return errorResponse('OPERATIONAL_STATE_UNAVAILABLE');
    }

  }

  async function handleMessage(message) {

    await initialization;
    const type = message && typeof message === 'object' ? message.type : null;
    if (['firefox.transfer.export', 'firefox.transfer.preview', 'firefox.transfer.import'].includes(type)) {
      return enqueueRpcControlOperation(async () => {
        try {
          if (type === 'firefox.transfer.export') {
            const snapshot = message.support === true ?
              await settingsController.getConfigurationSnapshot() : null;
            const saved = snapshot ? snapshot.saved : await settingsController.get();
            const info = await browser.runtime.getBrowserInfo();
            const platform = await browser.runtime.getPlatformInfo();
            const metadata = {exportedAt: new Date().toISOString(),
              browser: {family: 'firefox', version: info.version},
              extensionVersion: browser.runtime.getManifest().version,
              locale: browser.i18n.getUILanguage(), platform: platform.os};
            const status = snapshot ? await configurationStatus(snapshot) : null;
            const sourceSettings = status && status.active && snapshot.effective || saved;
            return {ok: true, result: transfer.create(message.support === true ? null :
              transferAdapter.fromSettings(saved.settings), metadata,
            status ? Object.assign({}, status,
                {sourceAvailable: routingSourceAvailable(sourceSettings.settings.source)}) : null,
            status ? {saved: transferAdapter.supportSettings(saved.settings),
              effective: status.active && snapshot.effective ?
                transferAdapter.supportSettings(snapshot.effective.settings) : null} : null)};
          }
          const parsed = transfer.parse(message.text);
          if (!parsed.configuration) transfer.fail('TRANSFER_NO_CONFIGURATION');
          const candidate = transferAdapter.toSettings(parsed.configuration);
          if (type === 'firefox.transfer.preview') {
            const saved = await settingsController.get();
            const issue = root.rcbRuleBudget.issue('firefox', candidate.settings, saved.settings);
            if (issue) return errorResponse(safeSettingsErrorCode(issue));
            return {ok: true, result: {expectedRevision: saved.revision,
              summary: transferAdapter.preview(saved.settings,
                  parsed.configuration, candidate.unsupported)}};
          }
          // This uses the existing revision/journal transaction. No activation,
          // provider request or Effective write is part of importing settings.
          const result = await settingsController.replace(
              message.expectedRevision, candidate.settings,
          );
          return {ok: true, result: {savedRevision: result.revision}};
        } catch (error) {
          const transferErrors = ['TRANSFER_INVALID', 'TRANSFER_SAVED_RULE_INVALID', 'TRANSFER_VERSION', 'TRANSFER_LIMIT',
            'TRANSFER_FIREFOX_RULE_LIMIT', 'TRANSFER_FIREFOX_PROXY_ROLE_LIMIT',
            'TRANSFER_GLOBAL_UNSUPPORTED', 'TRANSFER_POLICY_UNSUPPORTED', 'TRANSFER_NO_CONFIGURATION'];
          return errorResponse(transferErrors.includes(error.code) ?
            error.code : safeSettingsErrorCode(error));
        }
      });
    }
    if (type === 'firefox.capabilities.get') {
      return {ok: true, result: await capabilitiesStatus()};
    }
    if (type === 'firefox.options.get') {
      if (!exactRpcRequest(message, type)) return errorResponse('INVALID_RPC_REQUEST');
      return enqueueRpcControlOperation(getOptionsState);
    }
    if (type === 'firefox.popup.get') {
      const withTab = Number.isSafeInteger(message.tabId) && message.tabId >= 0 &&
        Object.keys(message).length === 3 && typeof message.tabUrl === 'string';
      if (!withTab && !exactTabStateRequest(message, type)) {
        return errorResponse('INVALID_RPC_REQUEST');
      }
      return enqueueRpcControlOperation(() => getPopupState(message));
    }
    if (type === 'firefox.activation.apply') {
      const keys = Object.keys(message);
      const revisionRequest = Number.isSafeInteger(message.expectedRevision) &&
        message.expectedRevision >= 0 && (keys.length === 2 ||
          keys.length === 3 && (message.expectedEffectiveId === null ||
            typeof message.expectedEffectiveId === 'string'));
      if (!exactRpcRequest(message, type) && !revisionRequest) {
        return errorResponse('INVALID_RPC_REQUEST');
      }
      return enqueueRpcControlOperation(() => runOperationalAction(
          'APPLY',
          async () => {
            configurationApplying = true;
            invalidateOptionsStatus();
            try {
              const result = await applyPersistedProductConfiguration(message);
              if (result.ok === true) await operationalController.resetHealth();
              return result;
            } finally {
              configurationApplying = false;
            }
          },
      ));
    }
    if (type === 'firefox.provider.source.check') {
      const optIn = message.source === 'antifilter' && message.useRulistFallback === true;
      if (Object.keys(message).length !== (optIn ? 3 : 2) ||
          !['manual', 'anticensority', 'antifilter', 'antizapret-local'].includes(message.source)) {
        return errorResponse('INVALID_RPC_REQUEST');
      }
      try {
        return {ok: true, result: await runProviderTask(() =>
          checkRoutingSource(message.source, optIn))};
      } catch (_error) {
        return errorResponse('SOURCE_CHECK_FAILED');
      }
    }
    if (type === 'firefox.antizapret.fetch' || type === 'firefox.antizapret.import') {
      const fetching = type === 'firefox.antizapret.fetch';
      if (fetching ? !exactRpcRequest(message, type) : Object.keys(message).length !== 2 ||
          typeof message.text !== 'string' || message.text.length > antizapret.MAX_BYTES) {
        return errorResponse('INVALID_RPC_REQUEST');
      }
      if (!fetching) return queueAntizapretRules(message.text);
      if (!antizapretDownload) {
        antizapretDownload = downloadAntizapretRules(antizapretImportRevision)
            .finally(() => {
              antizapretDownload = null;
            });
      }
      return antizapretDownload;
    }
    if (type === 'firefox.configuration.get') {
      if (!exactRpcRequest(message, type)) return errorResponse('INVALID_RPC_REQUEST');
      try {
        return {ok: true, result: await configurationStatus()};
      } catch (_error) {
        return errorResponse('SETTINGS_STATE_UNAVAILABLE');
      }
    }
    if (type === 'firefox.site.apply') {
      if (!message || Object.keys(message).length !== 7 ||
          !Number.isSafeInteger(message.expectedRevision) ||
          !(message.expectedEffectiveId === null || typeof message.expectedEffectiveId === 'string') ||
          typeof message.applyAll !== 'boolean') return errorResponse('INVALID_RPC_REQUEST');
      return enqueueRpcControlOperation(() => runOperationalAction('APPLY', () => applySiteConfiguration(message)));
    }
    if (type === 'firefox.activation.clear') {
      if (!exactRpcRequest(message, type)) {
        return errorResponse('INVALID_RPC_REQUEST');
      }
      return enqueueRpcControlOperation(() => runOperationalAction(
          'CLEAR',
          async () => {
            const result = await clearProductActivation();
            if (result.ok === true) {
              await operationalController.resetHealth();
            }
            return result;
          },
      ));
    }
    if (type === 'firefox.settings.get') {
      if (!exactRpcRequest(message, type)) {
        return errorResponse('INVALID_RPC_REQUEST');
      }
      return enqueueRpcControlOperation(getProductSettings);
    }
    if (type === 'firefox.settings.replace') {
      if (!exactSettingsReplaceRequest(message)) {
        return errorResponse('INVALID_RPC_REQUEST');
      }
      return enqueueRpcControlOperation(() => replaceProductSettings(message));
    }
    if (type === 'firefox.site.get') {
      if (!exactTabStateRequest(message, type)) {
        return errorResponse('INVALID_RPC_REQUEST');
      }
      return enqueueRpcControlOperation(() => getSiteSettings(message));
    }
    if (type === 'firefox.site.replace') {
      if (!exactSiteReplaceRequest(message)) {
        return errorResponse('INVALID_RPC_REQUEST');
      }
      return enqueueRpcControlOperation(async () => {
        const result = await replaceSiteSettings(message);
        await operationalController.refreshToolbar();
        return result;
      });
    }
    if (type === 'firefox.operational.get') {
      if (!exactRpcRequest(message, type)) {
        return errorResponse('INVALID_RPC_REQUEST');
      }
      try {
        return {ok: true, result: await operationalController.publicStatus()};
      } catch (_error) {
        return errorResponse('OPERATIONAL_STATE_UNAVAILABLE');
      }
    }
    if (type === 'firefox.health.check') {
      if (!exactHealthCheckRequest(message)) {
        return errorResponse('INVALID_RPC_REQUEST');
      }
      return enqueueRpcControlOperation(() => runOperationalAction(
          'HEALTH', () => runHealthCheck(message),
      ));
    }
    if (type === 'firefox.provider.update.install') {
      if (!providerRpcRequest(message, type)) return errorResponse('INVALID_RPC_REQUEST');
      return runProviderTask(() => enqueueRpcControlOperation(() =>
        installStagedProviderDataset(message.expectedProviderKey)));
    }
    if (type === 'firefox.antifilter.prepare') {
      const optIn = message.useRulistFallback === true;
      if (Object.keys(message).length !== (optIn ? 2 : 1)) {
        return errorResponse('INVALID_RPC_REQUEST');
      }
      return runProviderTask(() => prepareAntifilter(optIn));
    }
    if (type === 'firefox.provider.update.get') {
      if (!exactRpcRequest(message, type)) {
        return errorResponse('INVALID_RPC_REQUEST');
      }
      try {
        return {
          ok: true,
          result: await providerUpdateController.publicStatus(),
        };
      } catch (_error) {
        return errorResponse(providerUpdateControlApi.ERRORS.STATE_UNAVAILABLE);
      }
    }
    if (type === 'firefox.provider.update.check') {
      if (!providerRpcRequest(message, type)) return errorResponse('INVALID_RPC_REQUEST');
      return checkForProviderUpdate(message.expectedProviderKey);
    }
    if (type === 'firefox.routingData.refresh') {
      if (!providerRpcRequest(message, type)) return errorResponse('INVALID_RPC_REQUEST');
      const expected = message.expectedProviderKey;
      if (!popupRoutingRefresh) {
        const overlapping = new Map(providerRefreshes);
        const task = refreshPopupRoutingData(expected, overlapping).finally(() => {
          popupRoutingRefresh = null;
        });
        popupRoutingRefresh = {expected, overlapping, task};
      }
      if (expected && expected !== popupRoutingRefresh.expected) return errorResponse('PROVIDER_TARGET_CHANGED');
      return popupRoutingRefresh.task;
    }
    return errorResponse('UNKNOWN_RPC');

  }

  browser.proxy.onRequest.addListener(
      routingAdapter.onProxyRequest,
      {urls: ['<all_urls>']},
  );
  browser.proxy.settings.onChange.addListener((change) => {

    failureNotice.reset();
    const result = activationController.handleProxySettingsChange(change);
    operationalController.handleControlChange(result);

  });
  browser.webRequest.onBeforeRequest.addListener(
      (details) => {
        failureNotice.start(details);
        return routingAdapter.onBeforeRequest(details);
      },
      {urls: ['<all_urls>']},
      ['blocking'],
  );
  browser.webRequest.onAuthRequired.addListener(
      proxyAuth.onAuthRequired,
      {urls: ['<all_urls>']},
      ['blocking'],
  );
  browser.webRequest.onHeadersReceived.addListener(
      routingAdapter.onHeadersReceived,
      {urls: ['<all_urls>']},
      ['blocking', 'responseHeaders'],
  );
  function onRequestTerminal(details) {

    routingAdapter.onRequestTerminal(details);
    proxyAuth.onRequestTerminal(details);
    if (!details || !details.error || details.incognito !== false) failureNotice.finish(details);
    else {
      failureNotice.failed(details, async () => {
        const site = siteControlApi.targetFromUrl(details.url);
        if (!site.controllable) return null;
        const snapshot = await settingsController.getConfigurationSnapshot();
        if (!snapshot.effective || !root.rcbRulePolicy.effectiveName(
            'firefox', snapshot.effective.settings, site.host)) return null;
        const state = await configurationStatus(snapshot);
        return state.active ? state.effectiveId : null;
      }).catch(() => undefined);
    }

  }
  browser.webRequest.onCompleted.addListener(
      onRequestTerminal,
      {urls: ['<all_urls>']},
  );
  browser.webRequest.onErrorOccurred.addListener(
      onRequestTerminal,
      {urls: ['<all_urls>']},
  );
  browser.runtime.onMessage.addListener(handleMessage);
  if (browser.alarms && browser.alarms.onAlarm) {
    browser.alarms.onAlarm.addListener((alarm) => {

      if (!alarm || alarm.name !== providerUpdateControlApi.ALARM_NAME) return;
      initialization.then(async () =>
        await providerUpdateController.updateConfigured() ? checkForProviderUpdate() : undefined,
      ).catch(() => undefined);

    });
  }
  if (browser.tabs && browser.tabs.onActivated) {
    browser.tabs.onActivated.addListener((activeInfo) => {

      operationalController.refreshToolbar({tabId: activeInfo.tabId})
          .catch(() => undefined);

    });
  }
  if (browser.tabs && browser.tabs.onUpdated) {
    browser.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {

      if (!tab || tab.active !== true || !changeInfo ||
          !Object.prototype.hasOwnProperty.call(changeInfo, 'url') &&
          changeInfo.status !== 'complete') {
        return;
      }
      operationalController.refreshToolbar({tabId, tab})
          .catch(() => undefined);

    });
  }
  if (browser.windows && browser.windows.onFocusChanged) {
    browser.windows.onFocusChanged.addListener(() => {

      operationalController.refreshToolbar().catch(() => undefined);

    });
  }
  if (browser.notifications && browser.notifications.onClicked) {
    browser.notifications.onClicked.addListener((notificationId) => {

      operationalController.handleNotificationClicked(notificationId)
          .catch(() => undefined);

    });
  }

  operationalController.showLoading().catch(() => undefined);

  const initialization = runProviderTask(async () => {

    providerBootstrapState = await providerBootstrap.initialize();
    const promotionRecovery = await datasetPromotionController.initialize();
    await settingsController.initialize();
    const activation = promotionRecovery.ok ? await activationController.initializeFromDurable() :
      await activationController.requireRecovery();
    await providerUpdateController.initialize();
    await operationalController.initialize();
    await operationalController.restoreToolbar();
    await operationalController.reconcileStartupAttention();
    if (root.indexedDB && typeof root.indexedDB.databases === 'function') {
      localStore.collect().catch(() => undefined);
    }
    return activation;

  });

  root.rucbFirefoxRuntime = Object.freeze({
    bootId,
    whenReady() {

      return initialization;

    },
  });

})(typeof globalThis === 'object' ? globalThis : this);
