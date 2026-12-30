'use strict';

/* global importScripts */
/* global mv3ActionStatus, mv3Hash, mv3PacArtifacts, mv3PacCook, mv3PacDownload */
/* global mv3PacMods, mv3PeriodicUpdate, mv3SiteScope, mv3DomainProviderPac */
/* global mv3Providers, mv3ProxyAuth, mv3ProxyHealth, mv3ProxySettings */
/* global mv3State, mv3Effective, mv3ConfigurationTransfer, rucbConfigurationTransfer, mv3Storage */
/* global rucbAntizapretPac, rucbAntifilterSource, mv3RoutingContract, rcbRulePolicy */

importScripts(
    'vendor/tldts/dist/index.umd.min.js',
    'common/rule-policy.js',
    'common/rule-store.js',
    'storage.js',
    'pac-artifacts.js',
    '../pages/shared/warp-proxy.js',
    'pac-mods.js',
    'common/rule-budget.js',
    'common/routing-contract.js',
    'site-scope.js',
    'proxy-health.js',
    'common/domain-block-codec.js',
    'common/provider-dataset.js',
    'common/domain-source-policy.js',
    'common/domain-stream-import.js',
    'common/antifilter-source.js',
    'common/domain-candidate-store.js',
    'common/anticensority-source.js',
    'common/antizapret-pac.js',
    'pac-providers.js',
    'state.js',
    'action-status.js',
    'periodic-update.js',
    'hash.js',
    'domain-provider-pac.js',
    'pac-download.js',
    'pac-cook.js',
    'proxy-auth.js',
    'proxy-settings.js',
    'effective-config.js',
    'common/configuration-transfer.js',
    'configuration-transfer.js',
);

const PHASE_TEN_STATUS = Object.freeze({
  mv3: true,
  phase: 10,
  status: 'MV3 proxy and PAC modifier parity controls are available',
  implementedFeatures: [
    'rpc-client',
    'page-status',
    'mv3-storage',
    'mv3-state',
    'pac-download',
    'custom-pac-providers',
    'pac-cache',
    'pac-cook',
    'cooked-pac-cache',
    'pac-artifact-storage',
    'proxy-control',
    'proxy-apply',
    'proxy-auth',
    'periodic-pac-updates',
    'proxy-pac-modifier-controls',
    'local-tor-pac-support',
  ],
  pac: {
    implemented: true,
    status: 'PAC download, cooking, artifact storage, explicit proxy application, proxy auth, periodic updates, and structured proxy/Tor settings are implemented.',
  },
});

let pacDownloadPromise = null;
let pacCookPromise = null;
let popupRoutingRefresh = null;
let activeProxyHealthCheck = null;
let pacProxyOperationQueue = Promise.resolve();
let pendingPacProxyOperations = 0;
let activePacApplyOperation = null;
let localAntizapretImportInFlight = false;
let actionOperationSequence = 0;
const activeActionOperations = new Set();
const supersededActionOperations = new WeakSet();
const ACTION_OPERATION_PRIORITIES = Object.freeze({
  check: 1,
  refresh: 2,
  apply: 3,
  clear: 4,
});
const NO_PROXY_CANDIDATE_MESSAGE =
  'No proxy is enabled. Enable Tor, WARP, or an own proxy.';
const PAC_APPLY_STALE_ERROR = Object.freeze({
  code: 'PAC_APPLY_STALE',
  message: 'PAC application was superseded by newer PAC settings or an operation.',
  details: null,
});
const failureNotice = rcbRulePolicy.failureNotice();
const actionStatusRefresh = mv3ActionStatus.createRefreshCoordinator({
  chromeApi: chrome,
  loadState: () => mv3State.loadState(),
  createStatus: (tabUrl, state) => createPopupState(tabUrl, state, false),
});
actionStatusRefresh.start();
const automaticPacUpdatesInitializationPromise =
  initializeAutomaticPacUpdates('service-worker-startup');
const actionStatusRecoveryPromise = automaticPacUpdatesInitializationPromise
    .then(() => recoverActionStatusOnWorkerStart())
    .catch(() => requestActionStatusRefresh({}));

function openFullOptionsPage() {

  if (chrome.runtime && chrome.runtime.openOptionsPage) {
    chrome.runtime.openOptionsPage();
    return;
  }
  if (chrome.tabs && chrome.tabs.create) {
    chrome.tabs.create({
      url: chrome.runtime.getURL('pages/options/index.html'),
    });
  }

}

function getProvidersForState(state, ifIncludeDisabled) {

  return mv3Providers.getPacProviders(
      state && state.customPacProviders || [],
      {includeDisabled: ifIncludeDisabled === true},
  ).filter((provider) => provider.key !== 'antizapret-local' ||
    state && (state.localAntizapretCache || state.currentPacProviderKey === provider.key));

}

function getProviderForState(state, providerKey, ifIncludeDisabled) {

  const provider = mv3Providers.getProviderByKey(
      providerKey,
      state && state.customPacProviders || [],
      {includeDisabled: ifIncludeDisabled === true},
  );
  if (provider && provider.key === 'antifilter') {
    provider.useRulistFallback = Boolean(state && state.pacMods &&
      state.pacMods.useRulistFallback === true);
  }
  return provider;

}

async function allowSavedRulist() {

  // A pending grant cannot authorize Effective. A saved revocation already
  // prevents a new request, including between metadata and list downloads.
  const saved = await mv3State.loadState();
  return saved.currentPacProviderKey === 'antifilter' && saved.pacMods.useRulistFallback === true;

}

function getProviderDefinition(provider) {

  return mv3Providers.cacheDefinition(provider);

}

function retrievalId(key, policy, definition = null) {

  if (key === 'antifilter' && policy.useRulistFallback) return 'antifilter+rulist';
  return mv3Providers.isCustomProviderKey(key) ? definition : key || null;

}

// Built-in keys identify a fixed source. An editable key can outlive several
// ordered sets of addresses. Use the same opaque identity as the verified cache.
async function updateSourceId(config) {

  const key = config.currentPacProviderKey;
  if (!mv3Providers.isCustomProviderKey(key)) return retrievalId(key, config.pacMods);
  const provider = getProviderForState(config, key);
  return provider ? mv3Hash.sha256Hex(getProviderDefinition(provider)) : null;

}

function matchesReceipt(values, key, sourceId) {

  if (!key || key !== values.currentPacProviderKey) return false;
  if (key === 'antifilter') {
    return sourceId === retrievalId(key, values.pacMods);
  }
  if (!mv3Providers.isCustomProviderKey(key)) return true;
  const cache = values.pacCache;
  return Boolean(sourceId && cache && cache.providerKey === key &&
    sourceId === cache.providerDefinitionSha256);

}

function sourceChanged(trigger) {

  return createPeriodicSkip('PROVIDER_TARGET_CHANGED', 'The selected source changed.', {trigger});

}

function ifPacCacheMatchesProvider(cache, provider, providerDefinitionSha256) {

  if (!cache || !provider || cache.providerKey !== provider.key ||
      !cache.rawPacSha256 || !cache.artifactRef) return false;
  if (provider.key === 'antizapret-local') return true;
  if (!mv3Providers.acceptsSourceUrl(provider, cache.url)) return false;
  // Never reuse a pre-validation PAC on a new Apply or a conditional request.
  // Recovery of an already Effective snapshot follows its separate hash checks.
  return cache.providerDefinitionSha256 ?
    cache.providerDefinitionSha256 === providerDefinitionSha256 :
    provider.type === 'builtIn' && !mv3Providers.isFixedPacKey(provider.key);

}

function invalidatePacApplyFreshness() {

  activePacApplyOperation = null;

}

function invalidateStartupProxyRestoreFreshness() {

  if (activePacApplyOperation && activePacApplyOperation.startupRestore) {
    activePacApplyOperation = null;
  }

}

function getCurrentActionOperation() {

  return Array.from(activeActionOperations)
      .filter((operation) => !supersededActionOperations.has(operation))
      .sort((left, right) =>
        ACTION_OPERATION_PRIORITIES[right.kind] -
          ACTION_OPERATION_PRIORITIES[left.kind] ||
        right.sequence - left.sequence,
      )[0] || null;

}

function ifActionOperationIsActive(kind) {

  return Array.from(activeActionOperations).some((operation) =>
    operation.kind === kind && !supersededActionOperations.has(operation),
  );

}

function ifSupersededActionOperationIsActive() {

  return Array.from(activeActionOperations).some((operation) =>
    supersededActionOperations.has(operation),
  );

}

function createUiOperationRecord(record, kind, transientStatus) {

  const result = cloneRpcRecord(record);
  if (
    result.status !== transientStatus ||
    ifActionOperationIsActive(kind)
  ) {
    return result;
  }
  if (kind === 'check') {
    result.status = 'unknown';
    result.lastErrorCode = null;
    result.lastErrorMessage = null;
    return result;
  }
  result.status = 'error';
  result.error = {
    code: 'OPERATION_INTERRUPTED',
    message: 'The operation was interrupted. Review the current state and retry.',
    details: null,
  };
  return result;

}

function createUiProxyHealthRecord(record) {

  const result = createUiOperationRecord(record, 'check', 'checking');
  [
    'candidateKey',
    'candidateRevision',
    'checkSequence',
    'nextCheckAt',
    'retryStep',
    'sessionId',
    'targetOrigin',
    'effectiveId',
    'lastErrorUrl',
    'candidateEndpoint',
  ].forEach((key) => delete result[key]);
  return result;

}

function createUiPeriodicUpdateRecord(record) {

  const result = cloneRpcRecord(record);
  if (
    result.status !== 'running' ||
    ifActionOperationIsActive('refresh')
  ) {
    return result;
  }
  result.status = 'error';
  result.lastError = {
    code: 'OPERATION_INTERRUPTED',
    message: 'The update was interrupted. Review the current state and retry.',
    details: null,
  };
  result.lastFailureCode = 'OPERATION_INTERRUPTED';
  return result;

}

function createUiProxyApplyRecord(record) {

  const status = record && record.status;
  return ['applying', 'clearing'].includes(status) ?
    createUiOperationRecord(
        record,
        status === 'clearing' ? 'clear' : 'apply',
        status,
    ) :
    cloneRpcRecord(record);

}

async function beginActionOperation(kind) {

  if (kind !== 'check') {
    cancelActiveProxyHealthCheck(`superseded-by-${kind}`);
  }
  const operation = Object.freeze({
    kind,
    sequence: ++actionOperationSequence,
  });
  for (const activeOperation of activeActionOperations) {
    if (
      ACTION_OPERATION_PRIORITIES[kind] >=
        ACTION_OPERATION_PRIORITIES[activeOperation.kind]
    ) {
      supersededActionOperations.add(activeOperation);
    }
  }
  activeActionOperations.add(operation);
  await updateActionStatusFromStoredState({}).catch(() => undefined);
  return operation;

}

async function finishActionOperation(operation) {

  activeActionOperations.delete(operation);
  supersededActionOperations.delete(operation);
  await updateActionStatusFromStoredState({}).catch(() => undefined);
  if (operation.kind !== 'check') await collectPacArtifactsSafely();

}

async function runWithActionOperation(kind, execute) {

  if (kind === 'apply' || kind === 'clear') {
    invalidatePacApplyFreshness();
  }
  const operation = await beginActionOperation(kind);
  try {
    return await execute();
  } finally {
    await finishActionOperation(operation);
  }

}

async function collectPacArtifactsSafely() {

  try {
    return await mv3Effective.collectArtifacts(() =>
      activeActionOperations.size === 0 && !pacDownloadPromise &&
      !pacCookPromise && !activePacApplyOperation && !localAntizapretImportInFlight &&
      !mv3PeriodicUpdate.isUpdateInFlight());
  } catch (_error) {
    // Cleanup is optional; never turn a committed update into a failed Apply.
    return {status: 'deferred', deleted: 0};
  }

}

function getNextPacWorkflowGeneration(state) {

  const generation = state && state.pacWorkflowGeneration;
  return Number.isSafeInteger(generation) && generation < Number.MAX_SAFE_INTEGER ?
    generation + 1 :
    1;

}

async function beginPacWorkflow({periodicRefresh = false, beforeWrite} = {}) {

  if (!periodicRefresh) invalidatePacApplyFreshness();
  let deferred = false;
  const state = await mv3State.updateStateAtomically((currentState) => {
    // A refresh must leave an explicit proxy change's workflow intact through commit.
    if (periodicRefresh && isPacProxyOperationPending()) {
      deferred = true;
      return mv3State.ATOMIC_NO_CHANGE;
    }
    if (beforeWrite) beforeWrite(currentState);
    return {pacWorkflowGeneration: getNextPacWorkflowGeneration(currentState)};
  });
  if (deferred) return null;
  return Object.freeze({
    generation: state.pacWorkflowGeneration, savedRevision: state.savedRevision,
  });

}

async function invalidatePacWorkflowFreshness() {

  await beginPacWorkflow();

}

function ifPacWorkflowIsFresh(workflow, state) {

  return Boolean(
      workflow &&
      Number.isSafeInteger(workflow.generation) &&
      state &&
      state.pacWorkflowGeneration === workflow.generation,
  );

}

async function getFreshPacWorkflowState(workflow) {

  const state = await mv3State.loadState();
  if (!ifPacWorkflowIsFresh(workflow, state) ||
      !workflow.effective && workflow.savedRevision !== undefined &&
      workflow.savedRevision !== state.savedRevision) return null;
  return workflow.effective ? Object.assign({}, state, workflow.effective.values) : state;

}

async function savePacWorkflowStatePatch(workflow, patch) {

  let refreshedRawCache = null;
  let refreshedDefinition = null;
  if (workflow.effective) {
    const current = await getFreshPacWorkflowState(workflow);
    if (!current) return null;
    patch = Object.assign({}, patch);
    refreshedRawCache = patch.pacCache || null;
    if (refreshedRawCache) {
      refreshedDefinition = getProviderDefinition(getProviderForState(
          current, refreshedRawCache.providerKey));
    }
    for (const key of ['pacCache', 'cookedPacCache', 'pacCook', 'pacDownload', 'lastPacUpdateStamp']) {
      if (Object.prototype.hasOwnProperty.call(patch, key)) {
        workflow.effective.values[key] = patch[key];
        delete patch[key];
      }
    }
    if (!refreshedRawCache && !Object.keys(patch).length) return getFreshPacWorkflowState(workflow);
  }
  let ifSaved = false;
  const state = await mv3State.updateStateAtomically((currentState) => {
    if (!ifPacWorkflowIsFresh(workflow, currentState) ||
        !workflow.effective && workflow.savedRevision !== undefined &&
        workflow.savedRevision !== currentState.savedRevision) {
      return mv3State.ATOMIC_NO_CHANGE;
    }
    ifSaved = true;
    const selected = refreshedRawCache &&
      getProviderForState(currentState, currentState.currentPacProviderKey);
    if (selected && refreshedDefinition === getProviderDefinition(selected) &&
        (selected.key !== 'antifilter' ||
         mv3Providers.acceptsSourceUrl(selected, refreshedRawCache.url))) {
      // Share source data. The refresh still cooks and applies Effective settings.
      return Object.assign({}, patch, {pacCache: refreshedRawCache});
    }
    return Object.keys(patch).length ? patch : mv3State.ATOMIC_NO_CHANGE;
  });
  if (!ifSaved) return null;
  return workflow.effective ? Object.assign({}, state, workflow.effective.values) : state;

}

function beginPacApplyOperation(workflow, options = {}) {

  const operation = Object.freeze({
    startupAuthorization: options.startupAuthorization || null,
    startupRestore: options.startupRestore === true,
    workflow,
  });
  activePacApplyOperation = operation;
  return operation;

}

function ifPacApplyOperationIsFresh(operation) {

  return activePacApplyOperation === operation;

}

function enqueuePacProxyOperation(operation) {

  ++pendingPacProxyOperations;
  const queued = pacProxyOperationQueue.then(operation).finally(() => {
    --pendingPacProxyOperations;
  });
  pacProxyOperationQueue = queued.catch(() => undefined);
  return queued;

}

function isPacProxyOperationPending() {

  return pendingPacProxyOperations > 0 ||
    ifActionOperationIsActive('apply') || ifActionOperationIsActive('clear');

}

function createPacApplyFingerprint(state) {

  const providerKey = state.currentPacProviderKey;
  const provider = getProviderForState(state, providerKey, true);
  const rawCache = state.pacCache || {};
  const cookedCache = state.cookedPacCache || {};
  const proxyApply = state.proxyApply || {};
  return Object.freeze({
    savedRevision: state.savedRevision,
    providerKey: providerKey || null,
    providerEnabled: provider ? provider.enabled !== false : null,
    providerUrls: provider ? JSON.stringify(provider.urls || []) : null,
    pacModsIdentity: mv3PacCook.getPacApplyModsIdentity(state.pacMods),
    rawProviderKey: rawCache.providerKey || null,
    rawProviderDefinitionSha256: rawCache.providerDefinitionSha256 || null,
    rawPacSha256: rawCache.rawPacSha256 || null,
    rawArtifactRef: rawCache.artifactRef || null,
    cookedProviderKey: cookedCache.providerKey || null,
    sourceRawPacSha256: cookedCache.sourceRawPacSha256 || null,
    pacModsSha256: cookedCache.pacModsSha256 || null,
    cookedPacSha256: cookedCache.cookedPacSha256 || null,
    cookedArtifactRef: cookedCache.artifactRef || null,
    proxyClearState: ['clearing', 'cleared'].includes(proxyApply.status) ?
      JSON.stringify({
        status: proxyApply.status,
        clearedAt: proxyApply.clearedAt || null,
      }) :
      null,
  });

}

function ifPacApplyFingerprintsMatch(left, right) {

  return Object.keys(left).every((key) => left[key] === right[key]);

}

function createStartupProxyRestoreSkip(reason, state) {

  return {
    allowed: false,
    reason,
    state,
  };

}

function createStartupProxyRestoreAuthorization(state) {

  const proxyApply = state.proxyApply || {};
  return Object.freeze({
    appliedAt: proxyApply.appliedAt || null,
    cookedPacSha256: proxyApply.cookedPacSha256 || null,
    providerKey: proxyApply.providerKey || null,
    status: proxyApply.status || null,
  });

}

function ifStartupProxyRestoreAuthorizationMatches(authorization, state) {

  if (!authorization) {
    return true;
  }
  const proxyApply = state && state.proxyApply || {};
  return authorization.status === 'applied' &&
    proxyApply.status === authorization.status &&
    proxyApply.providerKey === authorization.providerKey &&
    proxyApply.cookedPacSha256 === authorization.cookedPacSha256 &&
    proxyApply.appliedAt === authorization.appliedAt;

}

async function createStartupProxyRestorePlan(state) {

  const proxyApply = state.proxyApply || {};
  const control = state.proxyControl || {};
  if (proxyApply.status !== 'applied') {
    return createStartupProxyRestoreSkip('persisted proxy intent is off', state);
  }
  if (control.controlledByThisExtension === true) {
    return createStartupProxyRestoreSkip('proxy control is already restored', state);
  }
  if (control.levelOfControl !== 'controllable_by_this_extension') {
    return createStartupProxyRestoreSkip('live proxy settings are not available', state);
  }

  const providerKey = state.currentPacProviderKey;
  const provider = getProviderForState(state, providerKey);
  const rawCache = state.pacCache || {};
  const cookedCache = state.cookedPacCache || {};
  if (
    !providerKey ||
    !provider ||
    !proxyApply.appliedAt ||
    proxyApply.levelOfControl !== 'controlled_by_this_extension' ||
    proxyApply.providerKey !== providerKey ||
    proxyApply.cookedPacSha256 !== cookedCache.cookedPacSha256 ||
    cookedCache.providerKey !== providerKey ||
    !cookedCache.cookedPacSha256 ||
    !cookedCache.artifactRef ||
    !cookedCache.sourceRawPacSha256 ||
    !cookedCache.pacModsSha256 ||
    rawCache.providerKey !== providerKey ||
    rawCache.rawPacSha256 !== cookedCache.sourceRawPacSha256 ||
    !rawCache.artifactRef
  ) {
    return createStartupProxyRestoreSkip(
        'persisted PAC provenance is incomplete or mismatched',
        state,
    );
  }

  const stale = await getCookedPacStaleness(state);
  if (stale.stale) {
    return createStartupProxyRestoreSkip(
        'persisted PAC provenance is stale',
        state,
    );
  }
  return {
    allowed: true,
    authorization: createStartupProxyRestoreAuthorization(state),
    state,
    workflow: Object.freeze({generation: state.pacWorkflowGeneration}),
  };

}

async function reconcileProxyOwnershipOnWorkerStart(reconstructedState) {

  const effective = await mv3Effective.recover();
  if (effective) {
    const applied = reconstructedState.proxyApply;
    const cache = effective.cookedPacCache;
    if (!ifActionOperationIsActive('apply') && !ifActionOperationIsActive('clear') &&
        (applied.status !== 'applied' || applied.providerKey !== cache.providerKey ||
        applied.cookedPacSha256 !== cache.cookedPacSha256)) {
      reconstructedState = await mv3State.saveStatePatch({
        proxyApply: createProxyApplyState('applied', {
          providerKey: cache.providerKey, cookedPacSha256: cache.cookedPacSha256,
          appliedAt: applied.appliedAt || Date.now(),
          levelOfControl: 'controlled_by_this_extension',
        }),
      });
    }
    return {allowed: false, reason: 'effective generation confirmed', state: reconstructedState};
  }
  if (ifActionOperationIsActive('apply') || ifActionOperationIsActive('clear')) {
    return createStartupProxyRestoreSkip('manual operation superseded startup restoration', reconstructedState);
  }
  const retained = await mv3Effective.retained();
  if (retained) {
    const control = await mv3ProxySettings.getProxyControlState();
    if (control.levelOfControl === 'controllable_by_this_extension') {
      const workflow = Object.freeze({
        generation: reconstructedState.pacWorkflowGeneration,
        effective: {id: retained.id, values: mv3Effective.overlay({}, retained)},
      });
      let result = await applyCookedPacAndPersist({}, workflow, {startupRestore: true});
      if (result.status === 'stale') {
        // A concurrent Save invalidates the workflow, not the retained intent.
        // Retry once, only for the same proven generation and an available browser.
        const authorization = createStartupProxyRestoreAuthorization(reconstructedState);
        const latest = await mv3State.loadState();
        const previous = await mv3Effective.retained();
        const live = await mv3ProxySettings.getProxyControlState();
        if (latest.savedRevision > reconstructedState.savedRevision &&
            ifStartupProxyRestoreAuthorizationMatches(authorization, latest) &&
            previous && previous.id === retained.id &&
            live.levelOfControl === 'controllable_by_this_extension' &&
            !isPacProxyOperationPending()) {
          result = await applyCookedPacAndPersist({}, {
            generation: latest.pacWorkflowGeneration, effective: workflow.effective,
          }, {startupRestore: true, startupAuthorization: authorization});
        }
      }
      return {allowed: true, result, state: await mv3State.loadState()};
    }
  }
  const {proxyApply, proxyControl} = reconstructedState;
  // Saved credentials alone cannot turn an inactive browser configuration on.
  const inactiveWithoutControl = mv3Effective.isInactiveApplyState(proxyApply) &&
      mv3ProxySettings.isControlReleased(proxyControl.levelOfControl);
  if (await mv3Effective.hasHistory(inactiveWithoutControl) ||
      (!inactiveWithoutControl &&
        mv3ProxyAuth.buildProxyAuthConfig(reconstructedState).credentialCount)) {
    if (!['cleared', 'clearing'].includes(reconstructedState.proxyApply.status)) {
      reconstructedState = await mv3State.saveStatePatch({
        proxyApply: createProxyApplyState('error', {
          error: {code: 'EFFECTIVE_GENERATION_UNPROVEN',
            message: 'Apply saved settings to confirm the active configuration.'},
        }),
      });
    }
    return createStartupProxyRestoreSkip('no proven effective binding', reconstructedState);
  }
  const plan = await createStartupProxyRestorePlan(reconstructedState);
  if (!plan.allowed || ifActionOperationIsActive('apply') || ifActionOperationIsActive('clear')) {
    return plan;
  }
  const result = await applyCookedPacAndPersist(
      {},
      plan.workflow,
      {
        startupAuthorization: plan.authorization,
        startupRestore: true,
      },
  );
  return {
    allowed: true,
    result,
    state: await mv3State.loadState(),
  };

}

function createProviderError(code, message) {

  const error = new TypeError(message);
  error.code = code;
  return error;

}

function summarizePacProvider(provider) {

  return {
    key: provider.key,
    label: provider.label,
    description: provider.description,
    enabled: provider.enabled,
    order: provider.order,
    type: provider.type || 'custom',
    readOnly: provider.readOnly === true,
    urlCount: provider.urls.length,
    updatedAt: provider.updatedAt,
  };

}

function activeCustomSourceForOptions(saved, effective) {

  if (!effective) return null;
  const config = effective.config;
  const key = config.currentPacProviderKey;
  const active = config.customPacProviders.find((item) => item.key === key);
  if (!active) return null;
  const selected = key === saved.currentPacProviderKey && getProviderForState(saved, key);
  // Never send the effective addresses, description or full definition to the page.
  return {
    label: /:\/\/|@/.test(active.label) ? null : active.label,
    renamed: Boolean(selected && active.label !== selected.label),
    addressesChanged: Boolean(selected && !mv3Effective.sameValue(active.urls, selected.urls)),
  };

}

function createProviderMutationResult(state, provider, metadata = {}) {

  return Object.assign({
    ok: true,
    savedRevision: state.savedRevision,
    provider: provider ? summarizePacProvider(provider) : null,
    providers: getProvidersForState(state, true).map(summarizePacProvider),
    currentPacProviderKey: state.currentPacProviderKey,
  }, metadata);

}

function cloneRpcRecord(value) {

  return value && typeof value === 'object' ?
    JSON.parse(JSON.stringify(value)) :
    {};

}

function createOptionsStateForRpc(state) {

  const pacCook = createUiOperationRecord(
      state.pacCook,
      'refresh',
      'cooking',
  );
  const proxyApply = createUiProxyApplyRecord(state.proxyApply);
  const cookedPacCache = cloneRpcRecord(state.cookedPacCache);
  delete pacCook.pacModsSha256;
  delete cookedPacCache.pacModsSha256;
  return {
    savedRevision: state.savedRevision,
    uiLanguage: state.uiLanguage,
    currentPacProviderKey: state.currentPacProviderKey,
    pacMods: mv3PacMods.serializePacModsForRpc(
        state.pacMods,
        state.pacModsRevision,
    ),
    notificationPrefs: cloneRpcRecord(state.notificationPrefs),
    pacDownload: createUiOperationRecord(
        state.pacDownload,
        'refresh',
        'downloading',
    ),
    pacCache: summarizePacCache(state.pacCache),
    pacCook,
    cookedPacCache,
    proxyApply,
    proxyControl: cloneRpcRecord(state.proxyControl),
  };

}

async function addCustomPacProvider(params) {

  const now = Date.now();
  let provider;
  const nextState = await mv3State.updateStateAtomically((currentState) => {
    const key = mv3Providers.createCustomProviderKey(
        currentState.customPacProviders,
    );
    provider = mv3Providers.validateCustomProvider(params, {
      key,
      now,
      createdAt: now,
    });
    return {
      customPacProviders: currentState.customPacProviders.concat(provider),
    };
  });
  return createProviderMutationResult(nextState, provider, {
    status: 'added',
  });

}

async function updateCustomPacProvider(params) {

  invalidateStartupProxyRestoreFreshness();
  const key = String(params.key || '');
  if (mv3Providers.isBuiltInProviderKey(key)) {
    throw createProviderError(
        'BUILT_IN_PROVIDER_READ_ONLY',
        'Built-in PAC providers are read-only.',
    );
  }
  let mutation;
  const nextState = await mv3State.updateStateAtomically((currentState) => {
    const index = currentState.customPacProviders.findIndex((provider) =>
      provider.key === key,
    );
    if (index === -1) {
      throw createProviderError(
          'CUSTOM_PROVIDER_NOT_FOUND',
          'Custom PAC provider was not found.',
      );
    }
    const previous = currentState.customPacProviders[index];
    const provider = mv3Providers.validateCustomProvider(
        Object.assign({}, previous, params),
        {
          key,
          createdAt: previous.createdAt,
          now: Date.now(),
        },
    );
    const urlsChanged = JSON.stringify(previous.urls) !==
      JSON.stringify(provider.urls);
    const ifSelected = currentState.currentPacProviderKey === key;
    const selectedProviderCleared = ifSelected && !provider.enabled;
    const nextProviders = currentState.customPacProviders.slice();
    nextProviders[index] = provider;
    const patch = {
      customPacProviders: nextProviders,
      currentPacProviderKey: selectedProviderCleared ?
        null :
        currentState.currentPacProviderKey,
    };
    if (ifSelected && provider.enabled && urlsChanged) {
      patch.pacDownload = null;
      patch.pacCache = null;
      patch.pacCook = null;
      patch.cookedPacCache = null;
      // A newer check can still describe Effective. Its definition proof
      // prevents it from being applied to the newly saved source.
      patch.periodicUpdate = {nextRunAt: null};
    }
    if (ifSelected && (urlsChanged || selectedProviderCleared)) {
      patch.proxyHealth = null;
    }
    if (
      ifSelected &&
      (urlsChanged || previous.enabled !== provider.enabled)
    ) {
      invalidatePacApplyFreshness();
      patch.pacWorkflowGeneration = getNextPacWorkflowGeneration(currentState);
    }
    mutation = {
      provider,
      previous,
      urlsChanged,
      ifSelected,
      selectedProviderCleared,
    };
    return patch;
  });
  const cacheMetadataCleared = mutation.ifSelected &&
    mutation.provider.enabled && mutation.urlsChanged;
  if (cacheMetadataCleared) {
    await scheduleAutomaticPacUpdateCheck('provider-updated');
  }
  await updateActionStatusFromStoredState({});
  return createProviderMutationResult(nextState, mutation.provider, {
    status: 'updated',
    selectedProviderCleared: mutation.selectedProviderCleared,
    cacheMetadataCleared,
  });

}

async function deleteCustomPacProvider(params) {

  invalidateStartupProxyRestoreFreshness();
  const key = String(params.key || '');
  if (mv3Providers.isBuiltInProviderKey(key)) {
    throw createProviderError(
        'BUILT_IN_PROVIDER_READ_ONLY',
        'Built-in PAC providers cannot be deleted.',
    );
  }
  let selectedProviderCleared = false;
  const nextState = await mv3State.updateStateAtomically((currentState) => {
    const provider = currentState.customPacProviders.find((item) =>
      item.key === key,
    );
    if (!provider) {
      throw createProviderError(
          'CUSTOM_PROVIDER_NOT_FOUND',
          'Custom PAC provider was not found.',
      );
    }
    selectedProviderCleared = currentState.currentPacProviderKey === key;
    const patch = {
      customPacProviders: currentState.customPacProviders.filter((item) =>
        item.key !== key,
      ),
      currentPacProviderKey: selectedProviderCleared ?
        null :
        currentState.currentPacProviderKey,
    };
    if (selectedProviderCleared) {
      patch.proxyHealth = null;
      invalidatePacApplyFreshness();
      patch.pacWorkflowGeneration = getNextPacWorkflowGeneration(currentState);
    }
    return patch;
  });
  await updateActionStatusFromStoredState({});
  return createProviderMutationResult(nextState, null, {
    status: 'deleted',
    deletedKey: key,
    selectedProviderCleared,
    artifactsRetained: true,
  });

}

if (chrome.action && chrome.action.onClicked) {
  chrome.action.onClicked.addListener(openFullOptionsPage);
}

async function hasLocalAntizapret(cache) {

  return Boolean(cache && cache.providerKey === 'antizapret-local' &&
    await loadVerifiedRawPacArtifact(cache).catch(() => null));

}

async function supportSourceAvailable(saved, effective) {

  const config = effective ? effective.config : saved;
  const key = config.currentPacProviderKey;
  if (key === 'antizapret-local') {
    return hasLocalAntizapret(effective ? effective.pacCache : saved.localAntizapretCache);
  }
  // An enabled source is configured, not necessarily reachable. Never fetch
  // a URL when exporting support diagnostics.
  return Boolean(key && getProviderForState(config, key));

}

const RPC_METHODS = Object.freeze({
  async exportConfiguration(params = {}) {

    const saved = await mv3State.loadState();
    const effective = params.support === true ? await mv3Effective.current() : null;
    const status = params.support === true ? await configurationStatus(saved, effective) : null;
    const platform = await chrome.runtime.getPlatformInfo();
    const metadata = {exportedAt: new Date().toISOString(),
      browser: {family: 'chromium', version: (navigator.userAgent.match(/Chrome\/([\d.]+)/) || [])[1] || 'unknown'},
      extensionVersion: chrome.runtime.getManifest().version,
      locale: ['ru', 'en'].includes(saved.uiLanguage) ? saved.uiLanguage : chrome.i18n.getUILanguage(),
      platform: platform.os};
    return rucbConfigurationTransfer.create(params.support === true ? null :
      mv3ConfigurationTransfer.fromState(saved), metadata, status ? Object.assign({}, status,
          {sourceAvailable: await supportSourceAvailable(saved, effective)}) : null,
    status ? {saved: mv3ConfigurationTransfer.supportSettings(saved),
      effective: effective ?
        mv3ConfigurationTransfer.supportSettings(effective.config) : null} : null);

  },

  async previewConfigurationImport(params = {}) {

    const parsed = rucbConfigurationTransfer.parse(params.text);
    if (!parsed.configuration) rucbConfigurationTransfer.fail('TRANSFER_NO_CONFIGURATION');
    const candidate = mv3ConfigurationTransfer.toPatch(parsed.configuration);
    const saved = await mv3State.loadState();
    const candidateMods = mv3PacMods.withCanonicalRulePolicy(candidate.patch.pacMods);
    mv3State.assertRuleBudget(candidateMods, saved.pacMods);
    return {expectedRevision: saved.savedRevision,
      summary: mv3ConfigurationTransfer.preview(
          saved, parsed.configuration, candidate.unsupported),
    };

  },

  async importConfiguration(params = {}) {

    const parsed = rucbConfigurationTransfer.parse(params.text);
    if (!parsed.configuration) rucbConfigurationTransfer.fail('TRANSFER_NO_CONFIGURATION');
    const candidate = mv3ConfigurationTransfer.toPatch(parsed.configuration);
    const saved = await mv3State.updateStateAtomically((current) => {
      if (!Number.isSafeInteger(params.expectedRevision) ||
          params.expectedRevision !== current.savedRevision ||
          current.savedRevision === Number.MAX_SAFE_INTEGER) throw configurationConflict();
      // Saved only. No provider download, proxy write, health probe or Apply.
      return Object.assign({}, candidate.patch, {savedRevision: current.savedRevision + 1,
        proxyAuth: Object.assign({}, current.proxyAuth, candidate.patch.proxyAuth),
        pacWorkflowGeneration: getNextPacWorkflowGeneration(current)});
    });
    return {savedRevision: saved.savedRevision};

  },

  getConfigurationStatus() {

    return configurationStatus();

  },

  async importLocalAntizapret(params = {}) {
    if (!Number.isSafeInteger(params.expectedRevision)) throw configurationConflict();
    const text = params.text;
    let dataset;
    try {
      if (typeof text !== 'string' || text.length > rucbAntizapretPac.MAX_BYTES ||
          mv3Hash.getUtf8Length(text) > rucbAntizapretPac.MAX_BYTES) throw new TypeError();
      dataset = rucbAntizapretPac.parsePac(text);
    } catch (_error) {
      throw createProviderError('ANTIZAPRET_INVALID_PAC', 'The imported PAC data is invalid.');
    }
    localAntizapretImportInFlight = true;
    try {
      const rawPacData = JSON.stringify({sourceSha256: await mv3Hash.sha256Hex(text),
        addresses: dataset.ipv4, subnets: dataset.subnets.map((pair) =>
          pair.map(rucbAntizapretPac.ipv4))});
      const result = {providerKey: 'antizapret-local', url: null, etag: null, lastModified: null,
        sha256: await mv3Hash.sha256Hex(rawPacData)};
      const now = Date.now();
      const artifact = await mv3PacArtifacts.putRawPacArtifact({
        providerKey: result.providerKey, rawPacData, rawPacSha256: result.sha256,
        fetchedAt: now, contentLength: mv3Hash.getUtf8Length(rawPacData),
      });
      const saved = await mv3State.updateStateAtomically((current) => {
        if (params.expectedRevision !== current.savedRevision) throw configurationConflict();
        return {
          currentPacProviderKey: result.providerKey,
          localAntizapretCache: createPacCacheFromDownload(result, artifact, now),
          pacWorkflowGeneration: getNextPacWorkflowGeneration(current),
        };
      });
      return {savedRevision: saved.savedRevision};
    } catch (error) {
      if (mv3Storage.isQuotaError(error)) throw mv3Storage.writeFailure('save', 'quota');
      throw error;
    } finally {
      localAntizapretImportInFlight = false;
      await collectPacArtifactsSafely();
    }
  },

  async checkRoutingSource(params = {}) {
    const saved = await mv3State.loadState();
    if (params.expectedSourceId !== undefined &&
        (params.providerKey !== saved.currentPacProviderKey ||
          params.expectedSourceId !== await updateSourceId(saved))) return {code: 'changed'};
    const provider = getProviderForState(saved, params.providerKey);
    if (!provider || provider.enabled === false) return {code: 'unavailable'};
    if (provider.key === 'onlyOwnSites') return {code: 'manual'};
    if (provider.key === 'antizapret-local') {
      return {code: await hasLocalAntizapret(saved.localAntizapretCache) ? 'ready' : 'unavailable'};
    }
    const result = provider.key === 'antifilter' ?
      await mv3DomainProviderPac.download(
          true, false, provider.useRulistFallback, allowSavedRulist) :
      await mv3PacDownload.checkPac(provider, provider.key === 'Антицензорити' ?
        await getAnticensoritySourceFloor(saved) : undefined);
    if (result.ok) {
      if (provider.key === 'antifilter') {
        return {code: 'ready', fallback: result.fallback === true,
          notModified: result.notModified === true, sourceUpdatedAt: result.sourceUpdatedAt};
      }
      if (mv3Providers.isFixedPacKey(provider.key)) {
        const status = {code: 'ready', fallback: provider.urls.indexOf(result.url) > 0,
          sourceUpdatedAt: result.sourceUpdatedAt || null};
        if (result.checkedAt) status.reused = true;
        return status;
      }
      return {code: 'ready'};
    }
    const code = result.code || result.error && result.error.code || '';
    if (code === 'ANTIZAPRET_COOLDOWN') {
      return {code: 'cooldown', retryAfterSeconds: result.error.details.retryAfterSeconds};
    }
    if (code === 'PAC_SOURCE_OLDER') return {code: 'older'};
    const httpStatus = result.httpStatus ||
      result.error && result.error.details && result.error.details.httpStatus;
    if (provider.key === 'antifilter') {
      const issue = rucbAntifilterSource.problem(code);
      if (issue) return {code: issue.toLowerCase()};
    }
    if (Number.isInteger(httpStatus) && httpStatus >= 400 && httpStatus <= 599) return {code: 'http', httpStatus};
    if (code.includes('TIMEOUT')) return {code: 'timeout'};
    if (code.includes('BUSY')) return {code: 'busy'};
    if (code.includes('FETCH_FAILED') || code === 'PAC_DOWNLOAD_FAILED') return {code: 'network'};
    return {code: 'invalid'};
  },

  applySavedConfiguration(params = {}) {

    return applyUnifiedConfiguration(params, false);

  },

  applySiteConfiguration(params = {}) {

    return applyUnifiedConfiguration(params, true);

  },
  async getState() {

    await actionStatusRecoveryPromise.catch(() => undefined);
    const state = await mv3State.loadState();
    const uiPeriodicUpdate = createUiPeriodicUpdateRecord(
        state.periodicUpdate,
    );
    const [periodicUpdate, cookedPacStale, effective] = await Promise.all([
      mv3PeriodicUpdate.getStatus(Object.assign({}, state, {
        periodicUpdate: uiPeriodicUpdate,
      })),
      getCookedPacStaleness(state),
      mv3Effective.current(),
    ]);
    const savedSourceId = await updateSourceId(state);
    return Object.assign({}, PHASE_TEN_STATUS, {
      state: createOptionsStateForRpc(state),
      activeSource: effective ? effective.config.currentPacProviderKey : null,
      savedSourceId,
      sourceId: effective ? await updateSourceId(effective.config) : savedSourceId,
      activeCustomSource: activeCustomSourceForOptions(state, effective),
      proxyCandidates: getPopupProxyCandidateSummary(state.pacMods),
      configuration: await configurationStatus(state, effective),
      providers: getProvidersForState(state, true).map(summarizePacProvider),
      artifactStorage: mv3PacArtifacts.getStatus(),
      proxyAuth: getProxyAuthStatusFromState(state),
      proxyAuthBinding: await mv3Effective.getBindingStatus(),
      periodicUpdate,
      reliability: {
        autoUpdate: getPacAutoUpdateSummary(state, effective),
        proxyHealth: createUiProxyHealthRecord(state.proxyHealth),
      },
      stale: {
        cookedPac: cookedPacStale,
      },
      proxy: await getProxyStatusFromState(state, cookedPacStale),
    });

  },

  async getPacProviders(params = {}) {

    const state = await mv3State.loadState();
    return getProvidersForState(state, params.includeDisabled === true).map(summarizePacProvider);

  },

  async getCustomPacProviderEditor(params = {}, sender) {

    if (!sender || sender.id !== chrome.runtime.id || typeof sender.url !== 'string' ||
        sender.url.split(/[?#]/, 1)[0] !== chrome.runtime.getURL('pages/options/index.html')) {
      throw createProviderError(
          'CUSTOM_PROVIDER_EDITOR_REQUIRED',
          'Open the custom PAC provider editor in Options.',
      );
    }
    const state = await mv3State.loadState();
    if (params.expectedRevision !== undefined && params.expectedRevision !== state.savedRevision) {
      throw configurationConflict();
    }
    const provider = state.customPacProviders.find((entry) => entry.key === params.key);
    if (!provider) {
      throw createProviderError('CUSTOM_PROVIDER_NOT_FOUND', 'Custom PAC provider was not found.');
    }
    return {urls: provider.urls};

  },

  async getPacMods() {

    const state = await mv3State.loadState();
    return mv3PacMods.serializePacModsForRpc(
        state.pacMods,
        state.pacModsRevision,
    );

  },

  async setPacMods(params = {}) {

    invalidateStartupProxyRestoreFreshness();
    cancelActiveProxyHealthCheck('proxy-configuration-changed');
    let state = await mv3State.saveRpcPacMods(params.pacMods, {
      ifResetProxyHealth(previousPacMods, nextPacMods) {

        return mv3ProxyHealth.getCandidateFingerprint(previousPacMods) !==
          mv3ProxyHealth.getCandidateFingerprint(nextPacMods);

      },
      onBeforeSave(previousPacMods, nextPacMods, currentState) {

        if (
          previousPacMods.useRulistFallback !== nextPacMods.useRulistFallback ||
          mv3PacCook.getPacApplyModsIdentity(previousPacMods) !==
          mv3PacCook.getPacApplyModsIdentity(nextPacMods)
        ) {
          invalidatePacApplyFreshness();
          return {
            pacWorkflowGeneration: getNextPacWorkflowGeneration(currentState),
          };
        }

      },
    });
    const savedRevision = state.savedRevision;
    state = await reconcileProxyHealthSupervisor({startupDelay: true});
    await requestActionStatusRefresh({state});
    return {ok: true, savedRevision};

  },

  async getPopupState(params = {}) {

    await actionStatusRecoveryPromise.catch(() => undefined);
    const state = await mv3State.loadState();
    const result = await createPopupState(params.tabUrl, state);
    if (result.effectiveProfileName && result.configuration &&
        failureNotice.matches(params.tabId, result.configuration.effectiveId)) {
      result.profileFailure = true;
    }
    return result;

  },

  setCurrentSiteMode(params = {}) {

    return setCurrentSiteModeAndApply(params);

  },

  updatePopupDraft(params = {}) {

    return updatePopupDraft(params);

  },

  applyPopupChanges(params = {}) {

    return applyPopupChanges(params);

  },

  openOptionsPage() {

    openFullOptionsPage();
    return {ok: true};

  },

  async normalizePacMods(params = {}) {

    const state = await mv3State.loadState();
    return mv3PacMods.serializePacModsForRpc(
        mv3PacMods.restoreRpcPacModsCredentials(
            params.pacMods,
            state.pacMods,
            state.pacModsRevision,
        ),
        state.pacModsRevision,
    );

  },

  async validatePacMods(params = {}) {

    const state = await mv3State.loadState();
    return {
      ok: true,
      pacMods: mv3PacMods.serializePacModsForRpc(
          mv3PacMods.restoreRpcPacModsCredentials(
              params.pacMods,
              state.pacMods,
              state.pacModsRevision,
          ),
          state.pacModsRevision,
      ),
    };

  },

  async getNotificationPrefs() {

    const state = await mv3State.loadState();
    return state.notificationPrefs;

  },

  setNotificationPrefs(params = {}) {

    return mv3State.setNotificationPrefs(params.prefs);

  },

  async setCurrentPacProvider(params = {}) {

    invalidateStartupProxyRestoreFreshness();
    const providerKey = params.providerKey === undefined ? null : params.providerKey;
    let ifProviderChanged = false;
    const state = await mv3State.updateStateAtomically((currentState) => {
      if (
        providerKey !== null &&
        !getProviderForState(currentState, providerKey)
      ) {
        throw new TypeError('Unknown PAC provider.');
      }
      ifProviderChanged = providerKey !== currentState.currentPacProviderKey;
      const patch = {
        currentPacProviderKey: providerKey,
        proxyHealth: null,
      };
      if (ifProviderChanged) {
        invalidatePacApplyFreshness();
        patch.pacWorkflowGeneration = getNextPacWorkflowGeneration(currentState);
      }
      return patch;
    });
    await scheduleAutomaticPacUpdateCheck('provider-change');
    await updateActionStatusFromStoredState({});
    return {
      currentPacProviderKey: state.currentPacProviderKey,
    };

  },

  addCustomPacProvider(params = {}) {

    return addCustomPacProvider(params);

  },

  updateCustomPacProvider(params = {}) {

    return updateCustomPacProvider(params);

  },

  deleteCustomPacProvider(params = {}) {

    return deleteCustomPacProvider(params);

  },

  async setUiLanguage(params = {}) {

    const state = await mv3State.setUiLanguage(params.language);
    return {
      ok: true,
      uiLanguage: state.uiLanguage,
    };

  },

  async resetMv3State() {

    invalidatePacApplyFreshness();
    cancelActiveProxyHealthCheck('state-reset');
    await mv3State.resetState();
    const state = await reconcileProxyHealthSupervisor({startupDelay: false});
    await requestActionStatusRefresh({state});
    return {ok: true};

  },

  async downloadPac(params = {}) {

    if (mv3PeriodicUpdate.isUpdateInFlight()) {
      return createPacDownloadFailure(
          'PERIODIC_UPDATE_IN_PROGRESS',
          'Periodic PAC update is already running.',
      );
    }
    if (pacDownloadPromise) {
      return createPacDownloadFailure(
          'PAC_DOWNLOAD_IN_PROGRESS',
          'PAC download is already in progress.',
      );
    }

    return runWithActionOperation('refresh', async () => {
      pacDownloadPromise = downloadPacAndPersist(params)
          .finally(() => {
            pacDownloadPromise = null;
          });
      const result = await pacDownloadPromise;
      await handlePacOperationResult(result, 'PAC download failed.');
      return result;
    });

  },

  getPacDownloadState() {

    return mv3State.getPacDownloadState();

  },

  async getPacCache() {

    const cache = await mv3State.getPacCache();
    return summarizePacCache(cache);

  },

  async clearPacCache() {

    const result = await clearPacCacheAndArtifacts();
    await updateActionStatusFromStoredState({});
    return {pacDownload: result.pacDownload, pacCache: summarizePacCache(result.pacCache)};

  },

  async cookPac(params = {}) {

    if (mv3PeriodicUpdate.isUpdateInFlight()) {
      return createPacCookFailure(
          'PERIODIC_UPDATE_IN_PROGRESS',
          'Periodic PAC update is already running.',
      );
    }
    if (pacCookPromise) {
      return createPacCookFailure(
          'PAC_COOK_IN_PROGRESS',
          'PAC cooking is already in progress.',
      );
    }

    return runWithActionOperation('refresh', async () => {
      pacCookPromise = cookPacAndPersist(params)
          .finally(() => {
            pacCookPromise = null;
          });
      const result = await pacCookPromise;
      await handlePacOperationResult(result, 'PAC cooking failed.');
      return result;
    });

  },

  getPacCookState() {

    return mv3State.getPacCookState();

  },

  async getCookedPacCache() {

    const state = await mv3State.loadState();
    return Object.assign(
        await summarizeCookedPacCache(state.cookedPacCache),
        {stale: await getCookedPacStaleness(state)},
    );

  },

  async clearCookedPacCache() {

    const result = await clearCookedPacCacheAndArtifacts();
    await updateActionStatusFromStoredState({});
    return result;

  },

  async getProxyStatus() {

    const state = await mv3State.loadState();
    return getProxyStatusFromState(state);

  },

  async getProxyHealth() {

    await actionStatusRecoveryPromise.catch(() => undefined);
    const state = await mv3State.loadState();
    return createUiProxyHealthRecord(state.proxyHealth);

  },

  checkProxyHealth(params = {}) {

    return runProxyHealthCheck(params);

  },

  async refreshProxyControl() {

    const refreshed = await refreshProxyControlAndPersistWithState();
    await requestActionStatusRefresh({state: refreshed.state});
    return refreshed.proxyControl;

  },

  async applyCookedPac(params = {}) {

    if (mv3PeriodicUpdate.isUpdateInFlight()) {
      return createProxyFailure(
          'PERIODIC_UPDATE_IN_PROGRESS',
          'Periodic PAC update is already running.',
      );
    }
    return runWithActionOperation('apply', async () => {
      const workflow = await beginPacWorkflow();
      const result = await applyCookedPacAndPersist(params, workflow);
      await handleProxyOperationResult(result, 'Proxy apply failed.');
      await reconcileProxyHealthSupervisor({startupDelay: true});
      return result;
    });

  },

  async clearProxy() {

    const invalidation = invalidatePacWorkflowFreshness();
    return runWithActionOperation('clear', async () => {
      const result = await clearProxyAndPersist(invalidation);
      await handleProxyOperationResult(result, 'Proxy clear failed.');
      await reconcileProxyHealthSupervisor({startupDelay: false});
      return result;
    });

  },

  async getProxyAuthStatus() {

    const state = await mv3State.loadState();
    return getProxyAuthStatusFromState(state);

  },

  async setProxyAuthEnabled(params = {}) {

    if (typeof params.enabled !== 'boolean') {
      throw new TypeError('enabled must be a boolean.');
    }
    await mv3State.setProxyAuthEnabled(params.enabled);
    const state = await mv3State.loadState();
    return getProxyAuthStatusFromState(state);

  },

  async clearProxyAuthEvents() {

    await mv3ProxyAuth.clearProxyAuthAttempts();
    await mv3State.resetProxyAuthState();
    const state = await mv3State.loadState();
    return getProxyAuthStatusFromState(state);

  },

  async testProxyAuthConfig() {

    const state = await mv3State.loadState();
    return mv3ProxyAuth.getProxyAuthStatus(state).configuredCredentials;

  },

  getPeriodicUpdateStatus() {

    return mv3PeriodicUpdate.getStatus();

  },

  setPeriodicUpdateEnabled(params = {}) {

    if (typeof params.enabled !== 'boolean') {
      throw new TypeError('enabled must be a boolean.');
    }
    return mv3PeriodicUpdate.setEnabled(params.enabled);

  },

  setPeriodicUpdateInterval(params = {}) {

    return mv3PeriodicUpdate.setIntervalMinutes(params.intervalMinutes);

  },

  async runPeriodicUpdateNow(params = {}) {

    const {expectedSourceId} = params;
    if (expectedSourceId !== undefined) {
      const current = await mv3Effective.current();
      const config = current ? current.config : await mv3State.loadState();
      if (!expectedSourceId || expectedSourceId !== await updateSourceId(config)) {
        return sourceChanged('manual');
      }
    }
    return runPeriodicUpdate({
      trigger: 'manual',
      expectedSourceId,
      applyIfSafe: params.applyIfSafe !== false,
    });

  },

  refreshRoutingData({expectedSourceId} = {}) {

    if (!popupRoutingRefresh) {
      const task = refreshPopupRoutingData(expectedSourceId).finally(() => {
        popupRoutingRefresh = null;
      });
      popupRoutingRefresh = {expectedSourceId, task};
    }
    if (expectedSourceId !== popupRoutingRefresh.expectedSourceId) return {status: 'CHANGED'};
    return popupRoutingRefresh.task;

  },

  async clearPeriodicUpdateEvents() {

    await mv3State.clearPeriodicUpdateEvents();
    return mv3PeriodicUpdate.getStatus();

  },

});

chrome.runtime.onInstalled.addListener(() => {

  console.info('MV3 service worker shell installed.');
  initializeAutomaticPacUpdates('installed');
  initializeProxyHealthAfterLifecycle('installed');

});

chrome.runtime.onStartup.addListener(() => {

  mv3Effective.recoverBindingAtBrowserStartup().catch(() => undefined);
  console.info('MV3 service worker shell started.');
  initializeAutomaticPacUpdates('browser-startup');
  initializeProxyHealthAfterLifecycle('browser-startup');

});

if (chrome.alarms && chrome.alarms.onAlarm) {
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm && alarm.name === mv3ProxyHealth.ALARM_NAME) {
      runAutomaticProxyHealthCheck({trigger: 'alarm'})
          .catch((err) => console.warn(
              'Automatic proxy-health check failed.',
              err,
          ));
      return;
    }
    if (
      alarm &&
      [
        mv3PeriodicUpdate.ALARM_NAME,
        mv3PeriodicUpdate.RETRY_ALARM_NAME,
      ].includes(alarm.name)
    ) {
      runAutomaticPacUpdateIfDue({
        trigger: alarm.name === mv3PeriodicUpdate.RETRY_ALARM_NAME ?
          'retry' :
          'watchdog',
      }).catch((err) => {
        console.warn('Periodic PAC update failed.', err);
        updateActionStatusFromStoredState({
          error: err && err.message || 'Periodic PAC update failed.',
        }).catch(() => {});
      });
    }
  });
}

if (chrome.proxy && chrome.proxy.settings && chrome.proxy.settings.onChange) {
  chrome.proxy.settings.onChange.addListener(() => {
    failureNotice.reset();
    handleProxySettingsChanged()
        .catch((err) => console.warn('Failed to refresh proxy control.', err));
  });
}

if (chrome.notifications && chrome.notifications.onClicked) {
  chrome.notifications.onClicked.addListener((notificationId) => {
    if (String(notificationId || '').startsWith('mv3-')) {
      chrome.notifications.clear(notificationId);
      openFullOptionsPage();
    }
  });
}

if (chrome.webRequest && chrome.webRequest.onAuthRequired) {
  chrome.webRequest.onAuthRequired.addListener(
      handleWebRequestAuthRequired,
      {urls: ['<all_urls>']},
      ['asyncBlocking'],
  );
  chrome.webRequest.onCompleted.addListener(
      (details) => {
        failureNotice.finish(details);
        clearWebRequestAuthAttempt(details);
      },
      {urls: ['<all_urls>']},
  );
}

if (chrome.webRequest && chrome.webRequest.onBeforeRequest) {
  chrome.webRequest.onBeforeRequest.addListener(
      (details) => {
        failureNotice.start(details);
        return mv3Effective.bindRequest(details).catch(() => undefined);
      },
      {urls: ['<all_urls>']},
  );
}

if (chrome.webRequest && chrome.webRequest.onErrorOccurred) {
  chrome.webRequest.onErrorOccurred.addListener(
      handleWebRequestError,
      {urls: ['<all_urls>']},
  );
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {

  if (!isInternalRpcMessage(message, sender)) {
    return false;
  }

  const respond = (response) => {
    // The editor is the one authorized reader of the exact validated URLs.
    if (message.method === 'getCustomPacProviderEditor' && response.ok) {
      sendResponse(response);
      return;
    }
    sendResponse(mv3State.sanitizeRpcValue(response));
  };
  handleRpcMessage(message, sender)
      .then(respond)
      .catch((err) => respond(createErrorResponse(err)));
  return true;

});

function isInternalRpcMessage(message, sender) {

  if (sender && sender.id && sender.id !== chrome.runtime.id) {
    return false;
  }
  return Boolean(message) && message.v === 1;

}

function handleWebRequestAuthRequired(details, asyncCallback) {

  let ifCallbackCalled = false;
  const respond = (response) => {
    if (ifCallbackCalled) {
      return;
    }
    ifCallbackCalled = true;
    asyncCallback(response || {});
  };

  (details && details.isProxy === true ? mv3Effective.authState(details) : Promise.resolve({}))
      .then((state) => state === null ? {response: {}, event: null} :
        mv3ProxyAuth.handleProxyAuthRequired(details, state))
      .then(({response, event}) => {
        respond(response);
        return event ? mv3State.recordProxyAuthEvent(event) : undefined;
      })
      .catch(() => {
        respond(details && details.isProxy === true ? {cancel: true} : {});
        return mv3State.recordProxyAuthEvent({
          type: 'error',
          at: Date.now(),
          requestId: details && details.requestId || null,
          isProxy: details && details.isProxy === true,
          message: 'Proxy auth handler failed safely.',
        });
      })
      .catch(() => {});

}

function clearWebRequestAuthAttempt(details) {

  mv3Effective.releaseRequest(details).catch(() => undefined);
  mv3ProxyAuth.clearProxyAuthAttempts(details)
      .catch(() => console.warn('Failed to clear proxy-auth retry state.'));

}

function handleWebRequestError(details) {

  clearWebRequestAuthAttempt(details);
  if (!mv3ProxyHealth.isProxyError(details && details.error)) {
    failureNotice.finish(details);
    return;
  }
  failureNotice.failed(details, async () => {
    const ordinary = await new Promise((resolve) => chrome.tabs.get(details.tabId,
        (tab) => resolve(!chrome.runtime.lastError && tab && tab.incognito === false)));
    if (!ordinary) return null;
    const record = await mv3Effective.current();
    const host = mv3ProxyHealth.sanitizeHostname(details.url);
    return record && rcbRulePolicy.effectiveName('chromium', record.config.pacMods, host) ?
      record.id : null;
  }).catch(() => undefined);
  recordProxyHealthFailure(details)
      .catch((err) => console.warn('Failed to record proxy health error.', err));

}

function initializeAutomaticPacUpdates(trigger) {

  return mv3PeriodicUpdate.reconcileAlarms({startupDelay: true})
      .catch((err) => console.warn(
          `Failed to initialize PAC auto-update (${trigger}).`,
          err,
      ));

}

async function recoverActionStatusOnWorkerStart() {

  const refreshed = await refreshProxyControlAndPersistWithState({startup: true});
  const cleared = await reconcileDurableProxyClearIntent(refreshed.state);
  const ownership = await reconcileProxyOwnershipOnWorkerStart(
      cleared.state || refreshed.state,
  );
  const state = await initializeProxyHealthSupervisor(
      'service-worker-startup',
      ownership.state,
  );
  // Recovery decides which generations are live before orphan cleanup.
  if (typeof indexedDB !== 'undefined' && typeof indexedDB.databases === 'function') {
    mv3Storage.collect().catch(() => undefined);
  }
  return requestActionStatusRefresh({state});

}

function initializeProxyHealthAfterLifecycle(trigger) {

  return actionStatusRecoveryPromise
      .then(() => initializeProxyHealthSupervisor(trigger))
      .then((state) => requestActionStatusRefresh({state}))
      .catch((err) => console.warn(
          `Failed to initialize proxy health (${trigger}).`,
          err,
      ));

}

async function scheduleAutomaticPacUpdateCheck(trigger) {

  await mv3PeriodicUpdate.reconcileAlarms({startupDelay: true});
  return {
    ok: true,
    trigger,
  };

}

async function setCurrentSiteModeAndApply(params = {}) {

  return applyPopupChanges({
    tabUrl: params.tabUrl,
    operation: params.apply === false ? 'save' : 'apply',
    draft: {
      siteMode: params.mode,
      siteScope: params.scope,
    },
  });

}

async function updatePopupDraft(params = {}) {

  const validation = await validatePopupDraftProxyCandidates(
      params.tabUrl,
      params.draft || {},
  );
  if (validation.error) {
    return createPopupNoCandidateFailure(params.tabUrl, validation.state);
  }
  const state = await persistPopupDraft(params.tabUrl, params.draft || {});
  return {
    ok: true,
    status: 'saved',
    message: 'PAC settings changed. Apply changes to activate.',
    popupState: await createPopupStateAndUpdateAction(params.tabUrl, state),
  };

}

async function applyPopupChanges(params = {}) {

  invalidateStartupProxyRestoreFreshness();
  const operation = params.operation || 'apply';
  if (!['save', 'updatePac', 'apply'].includes(operation)) {
    throw new TypeError('Unsupported popup operation.');
  }
  if (operation !== 'save' && mv3PeriodicUpdate.isUpdateInFlight()) {
    return createPopupOperationFailure(
        'Periodic PAC update is already running.',
        params.tabUrl,
    );
  }
  if (operation !== 'save' && (pacDownloadPromise || pacCookPromise)) {
    return createPopupOperationFailure(
        'Another PAC operation is already running.',
        params.tabUrl,
    );
  }
  if (operation !== 'save') {
    const draft = params.draft || {};
    const beforeWrite = draft.siteMode ? (current) => {
      if (params.expectedRevision !== undefined &&
          params.expectedRevision !== current.savedRevision) {
        throw configurationConflict();
      }
      const mods = applyPopupDraftToPacMods(current.pacMods, params.tabUrl, draft);
      mv3State.assertRuleBudget(mods, current.pacMods);
    } : undefined;
    return runWithActionOperation(
        operation === 'updatePac' ? 'refresh' : 'apply',
        async () => {
          const workflow = await beginPacWorkflow({beforeWrite});
          return applyPopupChangesForWorkflow(params, operation, workflow);
        },
    );
  }
  return applyPopupChangesForWorkflow(params, operation, null);

}

async function applyPopupChangesForWorkflow(params, operation, workflow) {

  const draft = params.draft || {};
  const validation = await validatePopupDraftProxyCandidates(
      params.tabUrl,
      draft,
  );
  if (validation.error) {
    return createPopupNoCandidateFailure(params.tabUrl, validation.state);
  }
  let state = workflow && await getFreshPacWorkflowState(workflow);
  if (workflow && !state) {
    return createPopupPipelineFailure(
        createPacApplyStaleResult(),
        params.tabUrl,
    );
  }
  try {
    // Options already saved this revision. A second Save would rewrite every
    // rule and invalidate references to unchanged proxy credentials.
    if (workflow && operation === 'apply' && !Object.keys(draft).length &&
        params.expectedRevision !== undefined) {
      if (state.savedRevision !== params.expectedRevision) throw configurationConflict();
    } else {
      state = await persistPopupDraft(params.tabUrl, draft, workflow, params.expectedRevision);
    }
  } catch (err) {
    if (err && err.code === PAC_APPLY_STALE_ERROR.code) {
      return createPopupPipelineFailure(
          createPacApplyStaleResult(),
          params.tabUrl,
      );
    }
    throw err;
  }
  const target = normalizePopupTabUrl(params.tabUrl);
  if (workflow) {
    workflow = Object.freeze(Object.assign({}, workflow, {savedRevision: state.savedRevision}));
  }
  const siteMode = String(draft.siteMode || '').toLowerCase();
  if (operation === 'save') {
    return {
      ok: true,
      status: 'saved',
      message: target.controllable || !siteMode ?
        'PAC settings changed. Apply changes to activate.' :
        target.reason,
      popupState: await createPopupStateAndUpdateAction(params.tabUrl, state),
    };
  }

  const providerKey = state.currentPacProviderKey;
  if (!providerKey) {
    return createPopupOperationFailure(
        'Select a PAC provider first.',
        params.tabUrl,
    );
  }

  const forceDownload = operation === 'updatePac';
  const provider = getProviderForState(state, providerKey);
  const definitionSha256 = provider && await mv3Hash.sha256Hex(getProviderDefinition(provider));
  if (!forceDownload && state.pacCache.artifactRef && !state.pacCache.providerDefinitionSha256 &&
      provider && provider.type === 'builtIn' && providerKey !== 'antizapret-local') {
    // Older versions could refresh Effective without advancing a pending Saved
    // cache. Carry forward only a newer cache with a matching fixed endpoint.
    const effective = await mv3Effective.current();
    const cache = effective && effective.pacCache;
    if (ifPacCacheMatchesProvider(cache, provider, definitionSha256) &&
        cache.fetchedAt > state.pacCache.fetchedAt) {
      state = await savePacWorkflowStatePatch(workflow, {pacCache: Object.assign(
          {}, cache, {providerDefinitionSha256: definitionSha256})});
      if (!state) return createPopupPipelineFailure(createPacApplyStaleResult(), params.tabUrl);
    }
  }
  const needsDownload = forceDownload ||
    !ifPacCacheMatchesProvider(state.pacCache, provider, definitionSha256) ||
    providerKey === 'antizapret-local' && (!state.localAntizapretCache ||
      state.localAntizapretCache.rawPacSha256 !== state.pacCache.rawPacSha256);
  let download = null;
  if (needsDownload) {
    pacDownloadPromise = downloadPacAndPersist({
      providerKey,
      force: forceDownload,
    }, workflow).finally(() => {
      pacDownloadPromise = null;
    });
    download = await pacDownloadPromise;
    if (download.ok === false) {
      return createPopupPipelineFailure(download, params.tabUrl);
    }
    state = await getFreshPacWorkflowState(workflow);
    if (!state) {
      return createPopupPipelineFailure(
          createPacApplyStaleResult(),
          params.tabUrl,
      );
    }
  }

  pacCookPromise = cookPacAndPersist({providerKey}, workflow)
      .finally(() => {
        pacCookPromise = null;
      });
  const cook = await pacCookPromise;
  if (cook.ok === false) {
    return createPopupPipelineFailure(cook, params.tabUrl);
  }
  if (operation === 'updatePac') {
    const updatedState = await getFreshPacWorkflowState(workflow);
    if (!updatedState) {
      return createPopupPipelineFailure(
          createPacApplyStaleResult(),
          params.tabUrl,
      );
    }
    return {
      ok: true,
      status: 'updated',
      message: 'PAC downloaded and cooked.',
      downloadStatus: download && download.status || 'already_cached',
      cookStatus: cook.status,
      warnings: cook.warnings || [],
      popupState: await createPopupStateAndUpdateAction(
          params.tabUrl,
          updatedState,
      ),
    };
  }

  if (params.expectedEffectiveId !== undefined &&
      await mv3Effective.currentId() !== params.expectedEffectiveId) {
    return createPopupPipelineFailure({ok: false, error: {
      code: 'SAVED_REVISION_CHANGED', message: 'Settings changed elsewhere.',
    }}, params.tabUrl);
  }
  const apply = await applyCookedPacAndPersist({expectedRevision: state.savedRevision,
    expectedEffectiveId: params.expectedEffectiveId}, workflow);
  if (apply.ok === false) {
    return createPopupPipelineFailure(apply, params.tabUrl);
  }
  const appliedState = await getFreshPacWorkflowState(workflow);
  if (!appliedState) {
    return createPopupPipelineFailure(
        createPacApplyStaleResult(),
        params.tabUrl,
    );
  }
  const appliedSiteMode = target.controllable ?
    getPopupHostRuleState(appliedState.pacMods, target.host).mode :
    'auto';
  const healthCheck = appliedSiteMode === 'proxy' ?
    await runProxyHealthCheck({tabUrl: params.tabUrl}) :
    null;
  const finalState = await getFreshPacWorkflowState(workflow);
  if (!finalState) {
    return createPopupPipelineFailure(
        createPacApplyStaleResult(),
        params.tabUrl,
    );
  }
  return {
    ok: true,
    status: 'applied',
    message: 'Settings applied.',
    downloadStatus: download && download.status || 'already_cached',
    cookStatus: cook.status,
    applyStatus: apply.status,
    healthCheck,
    warnings: (cook.warnings || []).concat(apply.warnings || []),
    popupState: await createPopupStateAndUpdateAction(
        params.tabUrl,
        finalState,
    ),
  };

}

async function persistPopupDraft(tabUrl, draft, workflow = null, expectedRevision) {

  const providerKey = getPopupDraftProviderKey(draft);
  const target = normalizePopupTabUrl(tabUrl);
  let mutation;
  let ifWorkflowStale = false;
  const state = await mv3State.updateStateAtomically((currentState) => {
    if (expectedRevision !== undefined && currentState.savedRevision !== expectedRevision) {
      throw configurationConflict();
    }
    if (workflow && !ifPacWorkflowIsFresh(workflow, currentState)) {
      ifWorkflowStale = true;
      return mv3State.ATOMIC_NO_CHANGE;
    }
    const providerChanged = providerKey !== undefined &&
      providerKey !== currentState.currentPacProviderKey;
    if (
      providerChanged &&
      providerKey !== null &&
      !getProviderForState(currentState, providerKey)
    ) {
      throw new TypeError('Unknown PAC provider.');
    }
    const previousPacMods = mv3PacMods.normalizePacMods(currentState.pacMods);
    const candidateFingerprint = mv3ProxyHealth.getCandidateFingerprint(
        previousPacMods,
    );
    const previousSiteMode = target.controllable ?
      getPopupHostRuleState(previousPacMods, target.host).mode :
      'auto';
    const pacMods = applyPopupDraftToPacMods(previousPacMods, tabUrl, draft);
    const candidateError = getPopupDraftProxyCandidateError(pacMods);
    if (candidateError) {
      throw createProviderError('PROXY_RULE_NO_CANDIDATE', candidateError);
    }
    const nextSiteMode = target.controllable ?
      getPopupHostRuleState(pacMods, target.host).mode :
      'auto';
    const pacModsChanged =
      mv3PacCook.getPacApplyModsIdentity(previousPacMods) !==
      mv3PacCook.getPacApplyModsIdentity(pacMods);
    const resetProxyHealth = providerChanged ||
      candidateFingerprint !==
        mv3ProxyHealth.getCandidateFingerprint(pacMods) ||
      previousSiteMode !== nextSiteMode;
    const patch = {pacMods};
    if (providerChanged) {
      patch.currentPacProviderKey = providerKey;
    }
    if (resetProxyHealth) {
      patch.proxyHealth = null;
    }
    if (
      !workflow &&
      (pacModsChanged || providerChanged)
    ) {
      invalidatePacApplyFreshness();
      patch.pacWorkflowGeneration = getNextPacWorkflowGeneration(currentState);
    }
    mutation = {pacModsChanged, providerChanged};
    return patch;
  });
  if (ifWorkflowStale) {
    throw createPacApplyStaleError();
  }
  if (mutation.providerChanged) {
    await scheduleAutomaticPacUpdateCheck('popup-provider-change');
  }
  return state;

}

async function validatePopupDraftProxyCandidates(tabUrl, draft) {

  const state = await mv3State.loadState();
  const pacMods = applyPopupDraftToPacMods(state.pacMods, tabUrl, draft);
  return {
    state,
    error: getPopupDraftProxyCandidateError(pacMods),
  };

}

function getPopupDraftProxyCandidateError(pacMods) {

  return mv3PacCook.getExplicitProxyConfigurationError(pacMods) ? NO_PROXY_CANDIDATE_MESSAGE : '';

}

function applyPopupDraftToPacMods(pacMods, tabUrl, draft) {

  let nextPacMods = mv3PacMods.normalizePacMods(pacMods);
  const target = normalizePopupTabUrl(tabUrl);
  const siteMode = String(draft.siteMode || '').toLowerCase();
  if (siteMode) {
    if (!['proxy', 'auto', 'direct'].includes(siteMode)) {
      throw new TypeError('Unsupported site mode.');
    }
    if (target.controllable) {
      nextPacMods = setPopupHostMode(
          nextPacMods,
          target.host,
          siteMode,
          draft.siteScope,
      );
    }
  }
  if (draft.quickProxies) {
    nextPacMods = applyPopupQuickProxyToggles(
        nextPacMods,
        draft.quickProxies,
    );
  }
  return nextPacMods;

}

async function createPopupNoCandidateFailure(tabUrl, state) {

  return {
    ok: false,
    status: 'warning',
    message: NO_PROXY_CANDIDATE_MESSAGE,
    error: {
      code: 'PROXY_RULE_NO_CANDIDATE',
      message: NO_PROXY_CANDIDATE_MESSAGE,
    },
    popupState: await createPopupStateAndUpdateAction(tabUrl, state, {
      error: NO_PROXY_CANDIDATE_MESSAGE,
    }),
  };

}

function getPopupDraftProviderKey(draft) {

  if (!Object.prototype.hasOwnProperty.call(draft, 'providerKey')) {
    return undefined;
  }
  return draft.providerKey ? String(draft.providerKey) : null;

}

function applyPopupQuickProxyToggles(pacMods, quickProxies) {

  const normalized = mv3PacMods.normalizePacMods(pacMods);
  const quick = quickProxies || {};
  const next = Object.assign({}, normalized, {
    localTor: Object.assign({}, normalized.localTor),
    torBrowser: Object.assign({}, normalized.torBrowser),
    warp: Object.assign({}, normalized.warp),
    ownProxies: normalized.ownProxies.map((proxy) => Object.assign({}, proxy)),
  });
  setBooleanPropertyPatch(next, quick, 'usePacScriptProxies');
  setBooleanPropertyPatch(next, quick, 'ownProxiesOnlyForOwnSites');
  setProxyScopePatch(next.localTor, quick, 'localTorEnabled');
  setProxyScopePatch(next.torBrowser, quick, 'torBrowserEnabled');
  setProxyScopePatch(next.warp, quick, 'warpEnabled');
  if (
    Object.prototype.hasOwnProperty.call(quick, 'ownProxiesEnabled') &&
    next.ownProxies.length
  ) {
    const enabled = quick.ownProxiesEnabled === true;
    next.ownProxies = next.ownProxies.map((proxy) =>
      Object.assign({}, proxy, {enabled}),
    );
  }
  return next;

}

function setProxyScopePatch(target, source, key) {

  if (!Object.prototype.hasOwnProperty.call(source, key)) return;
  const enabled = source[key] === true;
  if (!target.enabled) {
    // Quick controls enable Proxy availability only. Inactive presets for other
    // scopes must not become active when this action enables the master switch.
    if (!enabled) return;
    if (Object.prototype.hasOwnProperty.call(target, 'useForOnion')) target.useForOnion = false;
    target.useAsDirectReplacement = false;
  }
  target.useForProxyRules = enabled;
  target.enabled = enabled || target.useForOnion === true || target.useAsDirectReplacement;

}

function setBooleanPropertyPatch(target, source, key) {

  if (Object.prototype.hasOwnProperty.call(source, key)) {
    target[key] = source[key] === true;
  }

}

async function createPopupOperationFailure(message, tabUrl) {

  await notifyErrorIfEnabled('extError', 'Operation failed', message);
  return {
    ok: false,
    status: 'error',
    message,
    popupState: await createPopupStateAndUpdateAction(
        tabUrl,
        await mv3State.loadState(),
        {error: message},
    ),
  };

}

async function createPopupPipelineFailure(result, tabUrl) {

  const error = result && result.error;
  const message = error && error.message || 'PAC update failed.';
  const ifStale = result && result.status === 'stale';
  const skipNotice = ifStale || error && error.code === 'ANTIZAPRET_COOLDOWN';
  if (!skipNotice) {
    await notifyErrorIfEnabled(
        getNotificationTypeForResult(result),
        'Operation failed',
        message,
    );
  }
  const state = await mv3State.loadState();
  return {
    ok: false,
    status: result && result.status || 'error',
    message,
    error: error || null,
    warnings: result && result.warnings || [],
    popupState: await createPopupStateAndUpdateAction(
        tabUrl,
        state,
        skipNotice ? {} : {error: message},
    ),
  };

}

function isRulistData(routing) {

  return routing.currentPacProviderKey === 'antifilter' && routing.pacCache &&
    routing.pacCache.providerKey === 'antifilter' &&
    Boolean(rucbAntifilterSource.rulistRevision(routing.pacCache.url));

}

function sourceUpdateTime(state, routing) {

  const key = routing.currentPacProviderKey;
  const cache = routing.pacCache;
  if (!key || !cache || cache.providerKey !== key) return null;
  let date = key === 'antifilter' && cache.sourceUpdatedAt ?
    cache.sourceUpdatedAt : Date.parse(cache.lastModified);
  if (key === 'Антицензорити') {
    // A mirror's HTTP timestamp is a cache validator, not the list revision.
    // Rechecking identical bytes can fill in the date of an older Effective entry.
    const saved = state.pacCache;
    date = cache.sourceUpdatedAt || (cache.rawPacSha256 && saved && saved.providerKey === key &&
      saved.rawPacSha256 === cache.rawPacSha256 && saved.sourceUpdatedAt);
  }
  return Number.isSafeInteger(date) && date > 0 &&
    date <= Date.now() + 5 * 60 * 1000 ? date : null;

}

function popupRoutingDataStatus(state, effective) {

  const values = effective ? mv3Effective.overlay(state, effective) : state;
  const key = values.currentPacProviderKey;
  const source = !key ? 'none' : key === 'onlyOwnSites' ? 'manual' :
    isRulistData(values) ? 'rulist' :
    key === 'Антизапрет' ? 'antizapret' : key === 'Антицензорити' ? 'anticensority' :
      ['antifilter', 'antizapret-local'].includes(key) ? key : 'custom';
  const cache = values.pacCache && values.pacCache.providerKey === key ? values.pacCache : {};
  const download = state.pacDownload || {};
  const periodic = state.periodicUpdate || {};
  const times = [cache.fetchedAt,
    matchesReceipt(values, download.providerKey, download.sourceId) &&
      ['success', 'not_modified'].includes(download.status) ? download.finishedAt : null,
    matchesReceipt(values, periodic.lastSuccessfulProviderKey, periodic.lastSuccessfulSourceId) ?
      periodic.lastSuccessfulUpdateAt : null,
  ].filter((value) => Number.isSafeInteger(value) && value > 0);
  return {
    source,
    sourceUpdatedAt: sourceUpdateTime(state, values),
    lastCheckedAt: times.length ? Math.max(...times) : null,
    canCheck: !['none', 'manual', 'antizapret-local'].includes(source) &&
      Boolean(getProviderForState(values, key)) &&
      !(!effective && state.proxyApply.status === 'applied'),
    updating: Boolean(popupRoutingRefresh || periodic.status === 'running' ||
      download.status === 'downloading'),
    active: Boolean(effective),
  };

}

async function refreshPopupRoutingData(expectedSourceId) {

  const state = await mv3State.loadState();
  const effective = await mv3Effective.current();
  const before = popupRoutingDataStatus(state, effective);
  const target = await updateSourceId(effective ? effective.config : state);
  if (expectedSourceId !== undefined && expectedSourceId !== target) return {status: 'CHANGED'};
  if (!before.canCheck) return {status: 'UNAVAILABLE'};
  const previousCache = effective ? effective.cookedPacCache : state.cookedPacCache;
  // The existing periodic pipeline snapshots Effective and rechecks ownership.
  // Never call applyPopupChanges/updatePac: that path can save the UI draft.
  const result = await runPeriodicUpdate({
    trigger: 'manual', applyIfSafe: true, expectedSourceId: target,
  });
  if (result && result.error && result.error.code === 'PROVIDER_TARGET_CHANGED') {
    return {status: 'CHANGED'};
  }
  if (!result || result.ok !== true) {
    const code = result && result.error && result.error.code;
    if (code === 'ANTIZAPRET_COOLDOWN') return {status: 'COOLDOWN'};
    if (code === 'PAC_SOURCE_OLDER') return {status: 'OLDER'};
    return {status: rucbAntifilterSource.problem(code) || 'FAILED'};
  }
  if (result.autoApply && result.autoApply.applied) return {status: 'APPLIED'};
  if (before.active && (!result.autoApply || result.autoApply.status !== 'unchanged')) {
    return {status: 'DEFERRED'};
  }
  return {status: previousCache && previousCache.cookedPacSha256 === result.cookedPacSha256 ?
    'UNCHANGED' : 'PREPARED'};

}

async function popupHealth(tabUrl, state, mode, effective, forAction) {

  const health = state.proxyHealth;
  const unknown = {status: 'unknown'};
  // The action only consumes failures. Avoid a live read on ordinary tab changes.
  if (!health || !health.effectiveId || !health.targetOrigin ||
      mode !== 'proxy' || health.targetOrigin !== mv3ProxyHealth.sanitizeOrigin(tabUrl) ||
      forAction && health.status !== 'error') return unknown;
  const active = forAction ? await mv3Effective.current().catch(() => null) : effective;
  if (!active || active.id !== health.effectiveId) return unknown;
  const classification = mv3ProxyHealth.classifyFreshness(health, {
    candidate: mv3ProxyHealth.getCandidateSummary(
        active.config.pacMods, mv3ProxyHealth.sanitizeHostname(tabUrl)),
    candidateRevision: state.pacModsRevision,
    sessionId: await mv3ProxyHealth.ensureSessionId().catch(() => null),
  }, {ifCheckingActive: ifProxyHealthCheckIsActive(health)});
  return classification.stale ? unknown : createUiProxyHealthRecord(health);

}

async function createPopupState(tabUrl, state, includeConfiguration = true) {

  const effective = includeConfiguration ? await mv3Effective.current() : null;
  const configuration = includeConfiguration ? await configurationStatus(state, effective) : null;
  const target = normalizePopupTabUrl(tabUrl);
  const pacMods = mv3PacMods.normalizePacMods(state.pacMods);
  const candidates = getPopupProxyCandidateSummary(pacMods);
  const providers = getProvidersForState(state, false);
  const selectedProvider = state.currentPacProviderKey || '';
  const selectedProviderDetails = providers.find((provider) =>
    provider.key === selectedProvider,
  );
  const warnings = [];
  let mode = 'auto';
  let savedRoute = null;
  const assignments = effective && target.controllable ? rcbRulePolicy.popupAssignments('chromium',
      effective.config.pacMods, configuration.pending ? pacMods : null, target.host) : {};
  let siteRule = {
    scope: 'host',
    pattern: '',
  };
  const sitePatterns = target.controllable ?
    getPopupSitePatterns(target.host) :
    getPopupSitePatterns('');

  if (!target.controllable) {
    warnings.push(target.reason);
  } else {
    siteRule = getPopupHostRuleState(effective ? effective.config.pacMods : pacMods, target.host);
    mode = siteRule.mode;
    if (mode === 'auto' && sitePatterns.wildcardAvailable) {
      const covered = (mods) => mv3RoutingContract.domainHasRules(
          sitePatterns.wildcardPattern, mods.exceptions.concat(mods.rules));
      sitePatterns.domainHasRules = covered(pacMods) ||
        Boolean(effective && covered(effective.config.pacMods));
    }
    if (effective && configuration.pending) {
      savedRoute = pendingSiteRoute(pacMods, target.host, siteRule,
          effective.config.pacMods, assignments);
    }
    if (mode === 'proxy' && candidates.available === false) {
      warnings.push(NO_PROXY_CANDIDATE_MESSAGE);
    }
  }

  const stale = await getCookedPacStaleness(state);
  const proxyApply = createUiProxyApplyRecord(state.proxyApply);
  const pacDownload = createUiOperationRecord(
      state.pacDownload,
      'refresh',
      'downloading',
  );
  const pacCook = createUiOperationRecord(
      state.pacCook,
      'refresh',
      'cooking',
  );
  const proxyHealth = await popupHealth(tabUrl, state, mode, effective, !includeConfiguration);
  const proxyControl = state.proxyControl || {};
  const ifLivePacControlled = Boolean(
      proxyControl.controlledByThisExtension === true &&
      proxyControl.rawValue &&
      proxyControl.rawValue.mode === 'pac_script',
  );
  const autoUpdate = getPacAutoUpdateSummary(state, effective);
  return Object.assign({
    configuration,
    proxyAuthBinding: includeConfiguration ? await mv3Effective.getBindingStatus() : null,
    routingData: includeConfiguration ? popupRoutingDataStatus(state, effective) : null,
    sourceId: includeConfiguration ?
      await updateSourceId(effective ? effective.config : state) : null,
    uiLanguage: state.uiLanguage || 'auto',
    host: target.host || '',
    controllable: target.controllable,
    reason: target.reason || '',
    mode,
    siteRule,
    savedRoute,
    sitePatterns,
    providers: providers.map((provider) => ({
      key: provider.key,
      label: provider.label,
      description: provider.description,
      type: provider.type,
      readOnly: provider.readOnly,
    })),
    selectedProvider,
    selectedProviderLabel: selectedProviderDetails ?
      selectedProviderDetails.label :
      '',
    pacDownloaded: Boolean(state.pacCache && state.pacCache.rawPacSha256),
    pacCooked: Boolean(
        state.cookedPacCache && state.cookedPacCache.cookedPacSha256,
    ),
    pacStale: stale.stale,
    pacStaleReasons: stale.reasons || [],
    pacUpdatedAt: autoUpdate.lastSuccessfulUpdateAt ||
      state.pacCache && state.pacCache.fetchedAt ||
      state.lastPacUpdateStamp ||
      null,
    pacCookedAt: state.cookedPacCache && state.cookedPacCache.cookedAt ||
      null,
    pacDownloadStatus: pacDownload.status || 'idle',
    pacCookStatus: pacCook.status || 'idle',
    proxyApplied: proxyApply.status === 'applied' && ifLivePacControlled,
    proxyApplyStatus: proxyApply.status || 'idle',
    proxyControl: {
      levelOfControl: proxyControl.levelOfControl || null,
      canControl: proxyControl.canControl === true,
      controlledByThisExtension:
        proxyControl.controlledByThisExtension === true,
      controlsPac: ifLivePacControlled,
      checkedAt: proxyControl.checkedAt || null,
    },
    proxyHealth,
    autoUpdate,
    proxyCandidates: candidates,
    quickProxies: getPopupQuickProxyState(pacMods),
    warnings,
  }, assignments);

}

async function createPopupStateAndUpdateAction(tabUrl, state, overrides = {}) {

  const popupState = await createPopupState(tabUrl, state);
  await requestActionStatusRefresh({state, overrides});
  return popupState;

}

async function updateActionStatusFromStoredState(overrides = {}) {

  return requestActionStatusRefresh({overrides});

}

function requestActionStatusRefresh(params = {}) {

  const request = Object.assign({}, params);
  if (
    Object.prototype.hasOwnProperty.call(request, 'state') &&
    ifSupersededActionOperationIsActive()
  ) {
    delete request.state;
  }
  const overrides = Object.assign({}, params.overrides);
  const activeOperation = getCurrentActionOperation();
  if (
    activeOperation &&
    !Object.prototype.hasOwnProperty.call(overrides, 'operation')
  ) {
    overrides.operation = activeOperation.kind;
  }
  return actionStatusRefresh.requestRefresh(Object.assign(request, {
    overrides,
  }));

}

function normalizePopupTabUrl(tabUrl) {

  let parsed;
  try {
    parsed = new URL(String(tabUrl || ''));
  } catch (err) {
    return {
      controllable: false,
      host: '',
      reason: 'This page cannot be controlled.',
    };
  }
  if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname) {
    return {
      controllable: false,
      host: '',
      reason: 'This page cannot be controlled.',
    };
  }
  return {
    controllable: true,
    host: mv3SiteScope.normalizeHost(parsed.hostname),
    reason: '',
  };

}

function pendingSiteRoute(mods, host, active, activeMods,
    assignments = rcbRulePolicy.popupAssignments('chromium', activeMods, mods, host)) {

  const saved = getPopupHostRuleState(mods, host);
  return saved.mode !== active.mode || saved.pattern !== active.pattern ||
    saved.overlap !== active.overlap || assignments.savedAssignment || assignments.profileRemoved ?
    saved : null;

}

function getPopupHostRuleState(pacMods, host) {

  return mv3SiteScope.getHostRuleState(pacMods, host);

}

function setPopupHostMode(pacMods, host, mode, scope) {

  return mv3SiteScope.setHostMode(pacMods, host, mode, scope);

}

function getPopupSitePatterns(host) {

  return mv3SiteScope.getSitePatterns(host);

}

function getPopupProxyCandidateSummary(pacMods) {

  const normalized = mv3PacMods.normalizePacMods(pacMods);
  const labels = [];
  if (normalized.localTor.enabled && normalized.localTor.useForProxyRules) {
    labels.push('Local Tor');
  }
  if (normalized.torBrowser.enabled && normalized.torBrowser.useForProxyRules) {
    labels.push('Tor Browser');
  }
  if (normalized.warp.enabled && normalized.warp.useForProxyRules &&
      mv3PacMods.splitProxyString(normalized.warp.proxyString).length) {
    labels.push('WARP/custom proxy');
  }
  const ownProxyCount = normalized.ownProxies.filter((proxy) =>
    proxy && proxy.enabled !== false && proxy.host && proxy.port,
  ).length;
  if (ownProxyCount) {
    labels.push(`${ownProxyCount} own proxy${ownProxyCount === 1 ? '' : 'ies'}`);
  }
  const explicitProxyResult = mv3PacCook.buildExplicitProxyResult(
      mv3PacMods.getProxyRuleCandidates(normalized),
  );
  return {
    available: Boolean(explicitProxyResult),
    labels,
  };

}

function getPopupQuickProxyState(pacMods) {

  const normalized = mv3PacMods.normalizePacMods(pacMods);
  const ownProxyCount = normalized.ownProxies.length;
  const enabledOwnProxyCount = normalized.ownProxies.filter((proxy) =>
    proxy.enabled !== false,
  ).length;
  return {
    usePacScriptProxies: normalized.usePacScriptProxies !== false,
    usePacScriptProxiesEditable: true,
    ownProxiesOnlyForOwnSites: normalized.ownProxiesOnlyForOwnSites === true,
    localTorEnabled: normalized.localTor.enabled && normalized.localTor.useForProxyRules,
    torBrowserEnabled: normalized.torBrowser.enabled && normalized.torBrowser.useForProxyRules,
    warpEnabled: normalized.warp.enabled && normalized.warp.useForProxyRules &&
      mv3PacMods.splitProxyString(normalized.warp.proxyString).length > 0,
    ownProxiesConfigured: ownProxyCount > 0,
    ownProxiesEnabled: enabledOwnProxyCount > 0,
    ownProxyCount,
    enabledOwnProxyCount,
  };

}

function getEffectivePacUpdateSuccess(state) {

  const providerKey = state.currentPacProviderKey;
  const periodic = state.periodicUpdate || {};
  let lastSuccessfulUpdateAt =
    matchesReceipt(state, periodic.lastSuccessfulProviderKey, periodic.lastSuccessfulSourceId) ?
      periodic.lastSuccessfulUpdateAt :
      null;
  const ifCurrentCacheBelongsToFailedPeriodicRun =
    periodic.lastFailureAt &&
    periodic.lastAttemptAt &&
    state.pacCache.fetchedAt &&
    periodic.lastAttemptAt <= state.pacCache.fetchedAt &&
    state.pacCache.fetchedAt <= periodic.lastFailureAt;
  if (
    !ifCurrentCacheBelongsToFailedPeriodicRun &&
    providerKey &&
    state.pacCache.providerKey === providerKey &&
    state.pacCache.fetchedAt &&
    state.cookedPacCache.providerKey === providerKey &&
    state.cookedPacCache.sourceRawPacSha256 === state.pacCache.rawPacSha256
  ) {
    lastSuccessfulUpdateAt = Math.max(
        lastSuccessfulUpdateAt || 0,
        state.pacCache.fetchedAt,
    );
  }
  return {
    providerKey,
    lastSuccessfulUpdateAt: lastSuccessfulUpdateAt || null,
  };

}

function getPacAutoUpdateSummary(state, effective) {

  const periodic = createUiPeriodicUpdateRecord(state.periodicUpdate);
  const routing = effective ? mv3Effective.overlay(state, effective) : state;
  const success = getEffectivePacUpdateSuccess(routing);
  const scheduled = Boolean(success.providerKey) && success.providerKey !== 'antizapret-local';
  const dueAt = scheduled && success.lastSuccessfulUpdateAt ?
    success.lastSuccessfulUpdateAt +
    periodic.intervalMinutes * 60 * 1000 :
    null;
  const nextUpdateAt = periodic.nextRunAt &&
    periodic.nextRunAt > Date.now() &&
    (dueAt === null || dueAt <= Date.now()) ?
    periodic.nextRunAt :
    dueAt;
  return {
    enabled: periodic.enabled === true,
    intervalHours: periodic.intervalMinutes / 60,
    sourceUpdatedAt: sourceUpdateTime(state, routing),
    rulist: isRulistData(routing),
    lastAttemptAt: periodic.lastAttemptAt,
    lastSuccessfulUpdateAt: success.lastSuccessfulUpdateAt,
    lastFailureAt: periodic.lastFailureAt,
    lastFailureCode: periodic.lastFailureCode,
    consecutiveFailures: periodic.consecutiveFailures,
    nextUpdateAt: periodic.enabled && scheduled ? nextUpdateAt : null,
    due: periodic.enabled === true && scheduled &&
      (dueAt === null || Date.now() >= dueAt),
    status: periodic.status,
    error: periodic.lastError,
  };

}

async function runAutomaticPacUpdateIfDue(params = {}) {

  const trigger = params.trigger || 'watchdog';
  let decision;
  let providerKey;
  const proxyOperationPending = isPacProxyOperationPending();
  const effective = proxyOperationPending ? null : await mv3Effective.current();
  await mv3State.updateStateAtomically((currentState) => {
    if (!currentState.periodicUpdate.enabled) {
      decision = 'disabled';
      return mv3State.ATOMIC_NO_CHANGE;
    }
    if (proxyOperationPending || isPacProxyOperationPending()) {
      decision = 'proxy-operation-pending';
      return mv3State.ATOMIC_NO_CHANGE;
    }
    const routing = effective ? mv3Effective.overlay(currentState, effective) : currentState;
    providerKey = routing.currentPacProviderKey;
    if (!providerKey) {
      decision = 'no-provider';
      return mv3State.ATOMIC_NO_CHANGE;
    }
    const success = getEffectivePacUpdateSuccess(routing);
    const periodicPatch = {};
    if (
      success.lastSuccessfulUpdateAt &&
      (
        currentState.periodicUpdate.lastSuccessfulUpdateAt !==
          success.lastSuccessfulUpdateAt ||
        currentState.periodicUpdate.lastSuccessfulProviderKey !==
          success.providerKey
      )
    ) {
      periodicPatch.lastSuccessfulUpdateAt = success.lastSuccessfulUpdateAt;
      periodicPatch.lastSuccessfulProviderKey = success.providerKey;
      periodicPatch.lastSuccessfulSourceId = retrievalId(providerKey, routing.pacMods,
          routing.pacCache.providerDefinitionSha256);
    }
    const effectivePeriodic = Object.assign(
        {},
        currentState.periodicUpdate,
        periodicPatch,
        {lastSuccessfulUpdateAt: success.lastSuccessfulUpdateAt},
    );
    if (mv3PeriodicUpdate.isUpdateDue(
        effectivePeriodic,
        providerKey,
    )) {
      decision = 'run';
    } else {
      decision = 'not-due';
      periodicPatch.status = 'scheduled';
      periodicPatch.nextRunAt = mv3PeriodicUpdate.getDueAt(effectivePeriodic, providerKey);
    }
    return Object.keys(periodicPatch).length ?
      {periodicUpdate: periodicPatch} :
      mv3State.ATOMIC_NO_CHANGE;
  });
  if (decision === 'disabled') {
    return createPeriodicSkip(
        'AUTO_UPDATE_DISABLED',
        'Automatic PAC updates are disabled.',
        {trigger},
    );
  }
  if (decision === 'proxy-operation-pending') {
    return deferPeriodicUpdateForProxyChange(trigger);
  }
  if (decision === 'no-provider') {
    return createPeriodicSkip(
        'PROVIDER_NOT_SELECTED',
        'Select a PAC provider before running periodic updates.',
        {trigger},
    );
  }
  if (decision === 'not-due') {
    return createPeriodicSkip(
        'PAC_UPDATE_NOT_DUE',
        'Automatic PAC update is not due yet.',
        {trigger, providerKey},
    );
  }
  return runPeriodicUpdate({
    trigger,
    applyIfSafe: true,
  });

}

function runPeriodicUpdate(params = {}) {

  const trigger = params.trigger || 'manual';
  if (pacDownloadPromise || pacCookPromise) {
    const ifAutomatic = trigger !== 'manual';
    const result = {
      ok: false,
      status: ifAutomatic ? 'skipped' : 'error',
      trigger,
      error: {
        code: 'PAC_OPERATION_IN_PROGRESS',
        message: 'A manual PAC operation is already running.',
        details: null,
      },
    };
    return mv3State.recordPeriodicUpdateEvent({
      type: 'in_progress',
      at: Date.now(),
      trigger,
      status: result.status,
      message: result.error.message,
      error: result.error,
    }).then(async () => {
      if (ifAutomatic) {
        await mv3PeriodicUpdate.scheduleDueCheck(15);
      }
      await updateActionStatusFromStoredState({
        error: result.status === 'error' ? result.error.message : '',
      });
      return result;
    });
  }

  return runWithActionOperation(
      'refresh',
      () => mv3PeriodicUpdate.runUpdate({
        trigger,
        applyIfSafe: params.applyIfSafe !== false,
        execute: (options) => executePeriodicUpdatePipeline(options, params.expectedSourceId),
      }),
  )
      .then(async (result) => {
        if (result && result.ok === false && result.status !== 'skipped') {
          await notifyErrorIfEnabled(
              'pacError',
              getChromeMessage(
                  'periodicUpdateNotificationTitle',
                  'PAC update failed',
              ),
              getChromeMessage(
                  'periodicUpdateNotificationBody',
                  'The automatic PAC update failed. Open settings for details.',
              ),
          );
        }
        return result;
      });

}

async function executePeriodicUpdatePipeline({trigger, applyIfSafe}, expectedSourceId) {

  let workflow = await beginPacWorkflow({periodicRefresh: true});
  if (!workflow || isPacProxyOperationPending()) {
    return deferPeriodicUpdateForProxyChange(trigger);
  }
  const effective = await mv3Effective.current();
  if (isPacProxyOperationPending()) {
    return deferPeriodicUpdateForProxyChange(trigger);
  }
  const latest = await getFreshPacWorkflowState(workflow);
  if (!latest) {
    return createPeriodicSkip(
        PAC_APPLY_STALE_ERROR.code,
        PAC_APPLY_STALE_ERROR.message,
        {trigger},
    );
  }
  let initialState = latest;
  if (effective) {
    const values = mv3Effective.overlay({}, effective);
    const raw = latest.pacCache;
    // A user may have downloaded newer data without applying Saved. Revalidate
    // those bytes only against the exact source used by the active generation.
    if (raw.fetchedAt > values.pacCache.fetchedAt &&
        raw.providerKey === values.currentPacProviderKey && raw.providerDefinitionSha256) {
      const provider = getProviderForState(values, raw.providerKey);
      if (provider && ifPacCacheMatchesProvider(
          raw, provider, await mv3Hash.sha256Hex(getProviderDefinition(provider)))) {
        values.pacCache = raw;
      }
    }
    workflow = Object.freeze(Object.assign({}, workflow, {
      effective: {id: effective.id, values},
    }));
    initialState = Object.assign({}, latest, values);
  } else if (latest.proxyApply.status === 'applied') {
    return createPeriodicSkip('EFFECTIVE_GENERATION_UNPROVEN',
        'Apply saved settings to confirm the active generation before automatic updates.', {trigger});
  }
  const providerKey = initialState.currentPacProviderKey;
  const sourceId = await updateSourceId(initialState);
  if (expectedSourceId !== undefined && expectedSourceId !== sourceId) {
    return sourceChanged(trigger);
  }
  const result = await updateFromSource(initialState, effective, workflow, trigger, applyIfSafe);
  if (mv3Providers.isCustomProviderKey(providerKey) || providerKey === 'antifilter') {
    result.sourceId = sourceId;
  }
  return result;

}

async function updateFromSource(initialState, effective, workflow, trigger, applyIfSafe) {

  const providerKey = initialState.currentPacProviderKey;
  if (providerKey === 'antizapret-local') {
    return createPeriodicSkip('SOURCE_LOCAL_FILE', 'Update the local file in Settings.', {trigger, providerKey});
  }
  if (!providerKey) {
    return createPeriodicSkip(
        'PROVIDER_NOT_SELECTED',
        'Select a PAC provider before running periodic updates.',
        {trigger},
    );
  }
  if (!getProviderForState(initialState, providerKey)) {
    return createPeriodicFailure(
        'PROVIDER_NOT_FOUND',
        'PAC provider was not found.',
        {trigger, providerKey},
    );
  }

  const autoApply = getPeriodicAutoApplyPlan(initialState, applyIfSafe);
  const download = await downloadPacAndPersist({providerKey}, workflow);
  if (download.ok === false) {
    if (download.error && download.error.code === 'ANTIZAPRET_COOLDOWN') {
      return createPeriodicSkip(download.error.code, download.error.message,
          {trigger, providerKey, details: download.error.details});
    }
    if (download.status === 'stale') {
      return createPeriodicSkip(
          PAC_APPLY_STALE_ERROR.code,
          PAC_APPLY_STALE_ERROR.message,
          {trigger, providerKey},
      );
    }
    return createPeriodicFailure(
        download.error && download.error.code || 'PAC_DOWNLOAD_FAILED',
        download.error && download.error.message || 'PAC download failed.',
        {
          trigger,
          providerKey,
          details: download.error && download.error.details,
          downloadStatus: download.status,
          autoApply,
        },
    );
  }

  const cook = await cookPacAndPersist({providerKey}, workflow);
  if (cook.ok === false) {
    if (cook.status === 'stale') {
      return createPeriodicSkip(
          PAC_APPLY_STALE_ERROR.code,
          PAC_APPLY_STALE_ERROR.message,
          {trigger, providerKey},
      );
    }
    return createPeriodicFailure(
        cook.error && cook.error.code || 'PAC_COOK_FAILED',
        cook.error && cook.error.message || 'PAC cooking failed.',
        {
          trigger,
          providerKey,
          details: cook.error && cook.error.details,
          downloadStatus: download.status,
          cookStatus: cook.status,
          autoApply,
        },
    );
  }

  let finalAutoApply = autoApply;
  if (autoApply.allowed) {
    finalAutoApply = await applyPeriodicUpdateIfStillSafe(
        providerKey,
        autoApply.previousCookedPacSha256,
        workflow,
    );
    if (finalAutoApply.status === 'stale') {
      const error = finalAutoApply.error || PAC_APPLY_STALE_ERROR;
      return createPeriodicSkip(error.code, error.message, {trigger, providerKey});
    }
    if (finalAutoApply.status === 'error') {
      return createPeriodicFailure(
          finalAutoApply.error.code,
          finalAutoApply.error.message,
          {
            trigger,
            providerKey,
            details: finalAutoApply.error.details,
            downloadStatus: download.status,
            cookStatus: cook.status,
            autoApply: finalAutoApply,
          },
      );
    }
  }

  if (effective && !finalAutoApply.applied) {
    // The Effective overlay is transient. A different Saved source may have
    // prevented publication of the new raw data into the durable cache.
    const raw = workflow.effective.values.pacCache;
    if (raw.artifactRef !== effective.pacCache.artifactRef &&
        raw.artifactRef !== (await mv3State.loadState()).pacCache.artifactRef) {
      return createPeriodicSkip('PAC_UPDATE_NOT_RETAINED',
          'The downloaded data could not be retained for this source.', {trigger, providerKey});
    }
  }
  return {
    ok: true,
    status: 'success',
    trigger,
    providerKey,
    successfulUpdateAt: download.checkedAt || Date.now(),
    downloadStatus: download.status,
    cookStatus: cook.status,
    rawPacSha256: download.pacCache && download.pacCache.rawPacSha256 ||
      null,
    cookedPacSha256: cook.cookedPacCache &&
      cook.cookedPacCache.cookedPacSha256 || null,
    autoApply: finalAutoApply,
  };

}

async function deferPeriodicUpdateForProxyChange(trigger) {

  if (trigger !== 'manual') await mv3PeriodicUpdate.scheduleDueCheck(15);
  return createPeriodicSkip('PAC_OPERATION_IN_PROGRESS',
      'Proxy settings are being changed. Wait for the operation to finish before refreshing.', {trigger});

}

function createPeriodicSkip(code, message, metadata = {}) {

  return {
    ok: false,
    status: 'skipped',
    trigger: metadata.trigger || null,
    providerKey: metadata.providerKey || null,
    message,
    error: {
      code,
      message,
      details: metadata.details || null,
    },
  };

}

function createPeriodicFailure(code, message, metadata = {}) {

  return {
    ok: false,
    status: 'error',
    trigger: metadata.trigger || null,
    providerKey: metadata.providerKey || null,
    downloadStatus: metadata.downloadStatus || null,
    cookStatus: metadata.cookStatus || null,
    autoApply: metadata.autoApply || null,
    error: {
      code,
      message,
      details: metadata.details || null,
    },
  };

}

function getPeriodicAutoApplyPlan(state, applyIfSafe) {

  const providerKey = state.currentPacProviderKey;
  const proxyApply = state.proxyApply || {};
  if (!applyIfSafe) {
    return {
      allowed: false,
      status: 'skipped',
      reason: 'apply disabled for this run',
    };
  }
  if (proxyApply.status !== 'applied') {
    return {
      allowed: false,
      status: 'skipped',
      reason: 'proxy is not currently applied by this extension',
    };
  }
  if (proxyApply.providerKey !== providerKey) {
    return {
      allowed: false,
      status: 'skipped',
      reason: 'applied provider does not match selected provider',
      appliedProviderKey: proxyApply.providerKey || null,
    };
  }
  if (!proxyApply.cookedPacSha256) {
    return {
      allowed: false,
      status: 'skipped',
      reason: 'applied cooked PAC metadata is missing',
    };
  }
  return {
    allowed: true,
    status: 'pending',
    reason: 'proxy was already applied for the selected provider',
    appliedProviderKey: proxyApply.providerKey,
    previousCookedPacSha256: proxyApply.cookedPacSha256,
  };

}

async function applyPeriodicUpdateIfStillSafe(
    providerKey,
    previousCookedPacSha256,
    workflow,
) {

  const state = await getFreshPacWorkflowState(workflow);
  if (!state) {
    return {
      allowed: true,
      status: 'stale',
      applied: false,
      error: PAC_APPLY_STALE_ERROR,
    };
  }
  if (
    state.cookedPacCache.providerKey !== providerKey ||
    !state.cookedPacCache.cookedPacSha256
  ) {
    return {
      allowed: false,
      status: 'skipped',
      reason: 'cooked PAC cache is missing or belongs to another provider',
    };
  }

  const stale = await getCookedPacStaleness(state);
  if (stale.stale) {
    return {
      allowed: false,
      status: 'skipped',
      reason: 'cooked PAC is stale',
      stale,
    };
  }

  if (previousCookedPacSha256 &&
      state.cookedPacCache.cookedPacSha256 === previousCookedPacSha256) {
    // Match the exact active generation and persist its redacted browser
    // control summary from one read. A generic PAC mode is not proof.
    const live = workflow.effective &&
      await mv3Effective.confirmControl(workflow.effective.id).catch(() => null);
    const observed = live && await mv3State.updateStateAtomically((current) =>
      ifPacWorkflowIsFresh(workflow, current) ?
        {proxyControl: live.control} : mv3State.ATOMIC_NO_CHANGE);
    if (live && !ifPacWorkflowIsFresh(workflow, observed)) {
      return {allowed: true, status: 'stale', applied: false, error: PAC_APPLY_STALE_ERROR};
    }
    if (!live || !live.matches) {
      return {allowed: false, status: 'stale', applied: false, error: {
        code: 'EFFECTIVE_GENERATION_UNPROVEN',
        message: 'The current routing settings could not be confirmed.',
      }};
    }
    return {
      allowed: true,
      status: 'unchanged',
      applied: false,
      reason: 'effective cooked PAC is unchanged',
      proxyControl: live.control,
    };
  }
  const control = await refreshProxyControlAndPersist();
  if (!await getFreshPacWorkflowState(workflow)) {
    return {
      allowed: true,
      status: 'stale',
      applied: false,
      error: PAC_APPLY_STALE_ERROR,
    };
  }
  if (!control.canControl) {
    return {
      allowed: false,
      status: 'skipped',
      reason: 'proxy settings are not controllable by this extension',
      levelOfControl: control.levelOfControl,
      error: control.error,
    };
  }
  if (
    control.controlledByThisExtension !== true ||
    !control.rawValue ||
    control.rawValue.mode !== 'pac_script'
  ) {
    return {
      allowed: false,
      status: 'skipped',
      reason: 'proxy settings are not currently controlled by this extension',
      levelOfControl: control.levelOfControl,
      rawValue: control.rawValue,
    };
  }

  const apply = await applyCookedPacAndPersist({}, workflow, {periodicRefresh: true});
  if (apply.ok === false) {
    if (apply.status === 'stale') {
      return {
        allowed: true,
        status: 'stale',
        applied: false,
        error: apply.error,
      };
    }
    return {
      allowed: true,
      status: 'error',
      error: apply.error || {
        code: 'PROXY_SET_FAILED',
        message: 'Failed to apply cooked PAC.',
        details: null,
      },
    };
  }
  return {
    allowed: true,
    status: 'applied',
    applied: true,
    proxyApply: apply.proxyApply,
    proxyControl: apply.proxyControl,
  };

}

// Serialize UI Saved writes with the complete prepare/promote operation. The
// durable workflow/revision checks still protect worker recreation and refresh.
let configurationQueue = Promise.resolve();
let configurationApplying = false;
const CONFIGURATION_MUTATIONS = new Set([
  'setPacMods', 'setCurrentPacProvider', 'addCustomPacProvider',
  'updateCustomPacProvider', 'deleteCustomPacProvider', 'setProxyAuthEnabled',
  'updatePopupDraft', 'setCurrentSiteMode',
  'applyPopupChanges', 'applyCookedPac',
  'applySavedConfiguration', 'applySiteConfiguration',
  'importConfiguration', 'importLocalAntizapret',
]);

function configurationConflict(code = 'SAVED_REVISION_CHANGED') {

  return createProviderError(code, 'Settings changed elsewhere. Review the current settings.');

}

async function configurationStatus(saved = null, knownEffective = undefined) {

  saved = saved || await mv3State.loadState();
  const effective = knownEffective === undefined ? await mv3Effective.current() : knownEffective;
  const details = effective ? {levelOfControl: 'controlled_by_this_extension'} :
    await mv3ProxySettings.getProxySettings();
  const active = Boolean(effective);
  const blocked = !active && (saved.proxyApply.status === 'applied' ||
    details.levelOfControl === 'controlled_by_this_extension' ||
    ['not_controllable', 'controlled_by_other_extensions'].includes(details.levelOfControl));
  // The validated immutable generation carries the exact promoted Saved revision.
  const pending = active && saved.savedRevision !== effective.savedRevision;
  const categories = [];
  if (pending) {
    const old = effective.config.pacMods;
    const next = saved.pacMods;
    const differs = (keys) => keys.some((key) =>
      !mv3Effective.sameValue(old[key], next[key]));
    if (differs(['exceptions', 'rules', 'whitelist', 'rulePolicy'])) categories.push('siteRules');
    if (differs(['ownProxies', 'localTor', 'torBrowser', 'warp']) ||
        effective.config.proxyAuth.enabled !== saved.proxyAuth.enabled) {
      categories.push('proxyConnections');
    }
    // Categories are an allowlist, never values, hashes of credentials, or URLs.
    if (!categories.length || differs(['noDirect', 'replaceDirectWithProxy',
      'ownProxiesOnlyForOwnSites', 'usePacScriptProxies', 'useProxyRulesForAntifilter',
      'useRulistFallback']) ||
      effective.config.currentPacProviderKey !== saved.currentPacProviderKey ||
      !mv3Effective.sameValue(effective.config.customPacProviders, saved.customPacProviders)) {
      categories.push('routingSettings');
    }
  }
  return {savedRevision: saved.savedRevision, effectiveId: effective && effective.id,
    active, pending, blocked, applying: configurationApplying,
    reason: blocked ? details.levelOfControl : null, pendingCategories: categories};

}

async function applyUnifiedConfiguration(params, sitePatch) {

  const before = await configurationStatus();
  if (!Number.isSafeInteger(params.expectedRevision) ||
      params.expectedRevision !== before.savedRevision ||
      params.expectedEffectiveId !== before.effectiveId) throw configurationConflict();
  if (sitePatch && before.pending && params.applyAll !== true) {
    throw configurationConflict('PENDING_CONFIRMATION_REQUIRED');
  }
  if (sitePatch && before.pendingCategories.includes('siteRules')) {
    const target = normalizePopupTabUrl(params.tabUrl);
    const effective = await mv3Effective.current();
    if (effective && target.controllable) {
      const activeMods = effective.config.pacMods;
      const active = getPopupHostRuleState(activeMods, target.host);
      const saved = await mv3State.loadState();
      if (pendingSiteRoute(saved.pacMods, target.host, active, activeMods)) {
        throw configurationConflict();
      }
    }
  }
  if (sitePatch && (!['auto', 'proxy', 'direct'].includes(params.mode) ||
      !['host', 'domain'].includes(params.scope) || !normalizePopupTabUrl(params.tabUrl).controllable)) {
    throw new TypeError('Invalid site rule.');
  }
  configurationApplying = true;
  try {
    let result;
    try {
      result = await applyPopupChanges({
        tabUrl: params.tabUrl, operation: 'apply',
        expectedRevision: params.expectedRevision,
        expectedEffectiveId: params.expectedEffectiveId,
        draft: sitePatch ? {siteMode: params.mode, siteScope: params.scope} : {},
      });
    } catch (error) {
      let failure = error;
      if (error.code === 'RULE_STORAGE_FAILED' && !(error.details && error.details.stage)) {
        const unchanged = sitePatch &&
          (await mv3State.loadState()).savedRevision === before.savedRevision;
        const stage = unchanged ? 'save' : 'prepare';
        failure = mv3Storage.writeFailure(stage, error.details && error.details.reason || 'write');
      }
      const recognized = ['SAVED_REVISION_CHANGED', 'SITE_RULE_OVERLAP', 'RULE_COUNT_LIMIT',
        'RULE_BYTES_LIMIT', 'RULE_STORAGE_FAILED', 'RULE_PROFILE_REQUIRED', 'RULE_POLICY_INVALID']
          .includes(failure.code);
      if (!recognized) failure = createStructuredError('APPLY_FAILED', 'The saved configuration was not applied.');
      result = Object.assign(createErrorResponse(failure), {
        status: 'error', popupState: await createPopupState(params.tabUrl, await mv3State.loadState()),
      });
    }
    const after = await configurationStatus();
    after.applying = false;
    if (result.popupState) result.popupState.configuration.applying = false;
    return Object.assign({}, result, {configuration: after,
      saved: sitePatch && after.savedRevision !== before.savedRevision,
      previousActive: before.active && after.active && before.effectiveId === after.effectiveId});
  } finally {
    configurationApplying = false;
  }

}

async function handleRpcMessage(message, sender) {

  const handler = RPC_METHODS[message.method];
  if (!handler) {
    return {
      ok: false,
      error: {
        code: 'UNKNOWN_METHOD',
        message: 'Unknown RPC method',
      },
    };
  }

  try {
    const params = message.params || {};
    const invoke = async () => {
      if (params.expectedSourceId !== undefined &&
          ['downloadPac', 'cookPac', 'applyCookedPac'].includes(message.method) &&
          params.expectedSourceId !== await updateSourceId(await mv3State.loadState())) {
        return sourceChanged('manual');
      }
      if (params.expectedRevision !== undefined && CONFIGURATION_MUTATIONS.has(message.method) &&
          params.expectedRevision !== (await mv3State.loadState()).savedRevision) {
        throw configurationConflict();
      }
      return handler(params, sender);
    };
    let result;
    if (CONFIGURATION_MUTATIONS.has(message.method)) {
      const operation = configurationQueue.then(invoke, invoke);
      configurationQueue = operation.catch(() => undefined);
      result = await operation;
    } else {
      result = await invoke();
    }
    return {
      ok: true,
      result,
    };
  } catch (err) {
    return createErrorResponse(err);
  }

}

function createErrorResponse(err) {

  return {
    ok: false,
    error: {
      code: err && err.code ||
        (err instanceof TypeError ? 'INVALID_PARAMS' : 'INTERNAL_ERROR'),
      message: err && err.message || 'Internal RPC error',
      details: err && err.details || null,
    },
  };

}

function createPacDownloadFailure(code, message, metadata = {}) {

  return {
    ok: false,
    status: 'error',
    providerKey: metadata.providerKey || null,
    error: {
      code,
      message,
      details: metadata.details || null,
    },
  };

}

function createPacDownloadState(status, metadata = {}) {

  return {
    status,
    providerKey: metadata.providerKey || null,
    sourceId: metadata.sourceId || null,
    startedAt: metadata.startedAt || null,
    finishedAt: metadata.finishedAt || null,
    httpStatus: metadata.httpStatus || null,
    contentLength: metadata.contentLength || null,
    sha256: metadata.sha256 || null,
    error: metadata.error || null,
  };

}

function createPacCookFailure(code, message, metadata = {}) {

  return Object.assign({
    ok: false,
    status: 'error',
    providerKey: metadata.providerKey || null,
    sourceRawPacSha256: metadata.sourceRawPacSha256 || null,
    error: {
      code,
      message,
      details: metadata.details || null,
    },
    warnings: metadata.warnings || [],
  }, metadata);

}

function createPacCookState(status, metadata = {}) {

  return {
    status,
    providerKey: metadata.providerKey || null,
    sourceRawPacSha256: metadata.sourceRawPacSha256 || null,
    pacModsSha256: metadata.pacModsSha256 || null,
    startedAt: metadata.startedAt || null,
    finishedAt: metadata.finishedAt || null,
    cookedPacSha256: metadata.cookedPacSha256 || null,
    cookedContentLength: metadata.cookedContentLength || null,
    warnings: metadata.warnings || [],
    error: metadata.error || null,
  };

}

function createProxyFailure(code, message, metadata = {}) {

  return Object.assign({
    ok: false,
    status: 'error',
    providerKey: metadata.providerKey || null,
    cookedPacSha256: metadata.cookedPacSha256 || null,
    error: {
      code,
      message,
      details: metadata.details || null,
    },
    warnings: metadata.warnings || [],
  }, metadata);

}

function createPacApplyStaleError() {

  return createStructuredError(
      PAC_APPLY_STALE_ERROR.code,
      PAC_APPLY_STALE_ERROR.message,
  );

}

function createPacApplyStaleResult() {

  return {
    ok: false,
    status: 'stale',
    applied: false,
    error: PAC_APPLY_STALE_ERROR,
    warnings: [],
  };

}

async function assertPacApplyIsFresh(operation, fingerprint) {

  if (!ifPacApplyOperationIsFresh(operation)) {
    throw createPacApplyStaleError();
  }
  const latestState = await getFreshPacWorkflowState(operation.workflow);
  if (
    !latestState ||
    !ifPacApplyOperationIsFresh(operation) ||
    !ifPacWorkflowIsFresh(operation.workflow, latestState) ||
    !ifStartupProxyRestoreAuthorizationMatches(
        operation.startupAuthorization,
        latestState,
    ) ||
    !ifPacApplyFingerprintsMatch(
        fingerprint,
        createPacApplyFingerprint(latestState),
    )
  ) {
    throw createPacApplyStaleError();
  }

}

function normalizeProxyError(err, fallbackCode, fallbackMessage) {

  if (err && err.code && err.message) {
    return {
      code: err.code,
      message: err.message,
      details: err.details === undefined ? null : err.details,
    };
  }
  return {
    code: fallbackCode,
    message: err && err.message ? err.message : fallbackMessage,
    details: null,
  };

}

function createStructuredError(code, message, details) {

  const error = new Error(message);
  error.code = code;
  error.details = details === undefined ? null : details;
  return error;

}

function createProxyApplyState(status, metadata = {}) {

  return {
    status,
    providerKey: metadata.providerKey || null,
    cookedPacSha256: metadata.cookedPacSha256 || null,
    appliedAt: metadata.appliedAt || null,
    clearedAt: metadata.clearedAt || null,
    levelOfControl: metadata.levelOfControl || null,
    error: metadata.error || null,
    warnings: metadata.warnings || [],
  };

}

async function assertCookedPacArtifactMatchesCache(artifact, cache) {

  const metadataMatches = Boolean(
      artifact &&
      artifact.artifactRef === cache.artifactRef &&
      artifact.providerKey === cache.providerKey &&
      artifact.cookedPacSha256 === cache.cookedPacSha256 &&
      artifact.sourceRawPacSha256 === cache.sourceRawPacSha256 &&
      artifact.pacModsSha256 === cache.pacModsSha256 &&
      artifact.cookedPacSize === cache.cookedPacSize,
  );
  if (!metadataMatches) {
    throw createStructuredError(
        'PAC_ARTIFACT_MISMATCH',
        'Cooked PAC artifact provenance does not match current PAC metadata.',
        {
          providerKey: cache.providerKey,
          cookedPacSha256: cache.cookedPacSha256,
        },
    );
  }
  const actualSha256 = await mv3Hash.sha256Hex(artifact.cookedPacData);
  if (actualSha256 !== cache.cookedPacSha256) {
    throw createStructuredError(
        'PAC_ARTIFACT_MISMATCH',
        'Cooked PAC artifact content does not match its recorded hash.',
        {
          providerKey: cache.providerKey,
          cookedPacSha256: cache.cookedPacSha256,
        },
    );
  }

}

async function getAnticensoritySourceFloor(state, workflow) {
  // A refresh may use the Effective overlay while Saved holds other source data.
  const saved = workflow && workflow.effective ? await mv3State.loadState() : state;
  return Math.max(saved.anticensoritySourceFloor,
      mv3Providers.anticensorityCacheDate(saved.pacCache),
      mv3Providers.anticensorityCacheDate(state.pacCache),
      await mv3Effective.getAnticensoritySourceFloor());
}

async function loadVerifiedRawPacArtifact(cache) {

  if (!cache || !cache.artifactRef || !cache.rawPacSha256) return null;
  const artifact = await mv3PacArtifacts.getRawPacArtifact({
    providerKey: cache.providerKey,
    sha256: cache.rawPacSha256,
  });
  if (!artifact || artifact.artifactRef !== cache.artifactRef ||
      artifact.providerKey !== cache.providerKey ||
      artifact.rawPacSha256 !== cache.rawPacSha256 ||
      typeof artifact.rawPacData !== 'string' || !artifact.rawPacData ||
      await mv3Hash.sha256Hex(artifact.rawPacData) !== cache.rawPacSha256) return null;
  return artifact;

}

function summarizePacCache(cache) {

  return {
    providerKey: cache.providerKey,
    fetchedAt: cache.fetchedAt,
    rawPacSha256: cache.rawPacSha256,
    rawPacSize: cache.rawPacSize,
    artifactRef: cache.artifactRef,
    artifactPresent: Boolean(cache.artifactRef),
  };

}

async function summarizeCookedPacCache(cache) {

  const summary = Object.assign({}, cache);
  summary.artifactPresent = Boolean(cache.artifactRef);
  return summary;

}

function createPacCacheFromDownload(result, rawArtifact, finishedAt, definitionSha256 = null) {

  return {
    providerKey: result.providerKey,
    providerDefinitionSha256: definitionSha256,
    url: result.url,
    fetchedAt: finishedAt,
    sourceUpdatedAt: result.sourceUpdatedAt || null,
    rawPacSha256: result.sha256,
    rawPacSize: rawArtifact.rawPacSize,
    lastModified: result.lastModified,
    etag: result.etag,
    artifactRef: rawArtifact.artifactRef,
  };

}

function createCookedPacCacheFromCook(result, cookedArtifact, finishedAt) {

  return {
    providerKey: result.providerKey,
    cookedAt: finishedAt,
    sourceRawPacSha256: result.sourceRawPacSha256,
    pacModsSha256: result.pacModsSha256,
    cookedPacSha256: result.cookedPacSha256,
    cookedPacSize: cookedArtifact.cookedPacSize,
    warnings: result.warnings,
    artifactRef: cookedArtifact.artifactRef,
  };

}

async function getCookedPacStaleness(state, restorePrevious = false) {

  const cache = state.cookedPacCache;
  const reasons = [];
  if (!cache.cookedPacSha256) {
    return {
      stale: false,
      reasons,
    };
  }
  if (cache.providerKey !== state.currentPacProviderKey) {
    reasons.push('selected provider changed');
  }
  if (!state.pacCache.rawPacSha256) {
    reasons.push('raw PAC cache is missing');
  } else if (cache.sourceRawPacSha256 !== state.pacCache.rawPacSha256) {
    reasons.push('raw PAC cache changed');
  }

  const currentPacModsSha256 = await mv3PacCook.hashPacMods(state.pacMods);
  if (cache.pacModsSha256 !== currentPacModsSha256 &&
      !(restorePrevious && await mv3PacCook.matchesPreviousPacMods(
          cache.providerKey, state.pacMods, cache.pacModsSha256))) {
    reasons.push('PAC modifiers changed');
  }
  return {
    stale: reasons.length > 0,
    reasons,
    currentPacModsSha256,
  };

}

async function getProxyStatusFromState(state, cookedPacStale) {

  return {
    proxyApply: createUiProxyApplyRecord(state.proxyApply),
    proxyControl: state.proxyControl,
    stale: {
      cookedPac: cookedPacStale || await getCookedPacStaleness(state),
    },
    currentPacProviderKey: state.currentPacProviderKey,
    cookedPacCache: await summarizeCookedPacCache(state.cookedPacCache),
    proxyHealth: createUiProxyHealthRecord(state.proxyHealth),
  };

}

function getProxyHealthRelevance(state, options = {}) {

  const targetOrigin = mv3ProxyHealth.sanitizeOrigin(
      state.proxyHealth && state.proxyHealth.targetOrigin,
  );
  let host = '';
  if (targetOrigin) {
    host = new URL(targetOrigin).hostname.toLowerCase();
  }
  const candidate = mv3ProxyHealth.getCandidateSummary(state.pacMods, host);
  const control = state.proxyControl || {};
  const relevant = Boolean(
      candidate.type &&
      options.ifPacFresh !== false &&
      targetOrigin &&
      host &&
      getPopupHostRuleState(state.pacMods, host).mode === 'proxy' &&
      state.proxyApply.status === 'applied' &&
      control.controlledByThisExtension === true &&
      control.rawValue &&
      control.rawValue.mode === 'pac_script',
  );
  return {
    relevant,
    candidate,
    targetOrigin,
  };

}

function ifProxyHealthCheckIsActive(proxyHealth) {

  return Boolean(
      activeProxyHealthCheck &&
      !activeProxyHealthCheck.cancelled &&
      proxyHealth &&
      activeProxyHealthCheck.checkSequence === proxyHealth.checkSequence,
  );

}

function ifProxyHealthNeedsInvalidation(proxyHealth) {

  const health = proxyHealth || {};
  return health.status !== 'unknown' ||
    Boolean(
        health.candidateKey ||
        health.candidateRevision !== null &&
          health.candidateRevision !== undefined ||
        health.nextCheckAt ||
        health.sessionId ||
        health.lastErrorAt ||
        health.lastSuccessAt,
    );

}

function ifProxyHealthRecordsMatch(left, right) {

  return JSON.stringify(left) === JSON.stringify(right);

}

async function reconcileProxyHealthSupervisor(options = {}) {

  const sessionId = await mv3ProxyHealth.ensureSessionId();
  const now = Date.now();
  const evaluatedState = options.reconstructedState || await mv3State.loadState();
  const evaluatedRelevance = getProxyHealthRelevance(evaluatedState);
  const ifPacFresh = !evaluatedRelevance.relevant ||
    !(await getCookedPacStaleness(evaluatedState)).stale;
  const evaluatedRevision = evaluatedState.pacModsRevision;
  let scheduledAt = null;
  const state = await mv3State.updateStateAtomically((currentState) => {
    const relevance = getProxyHealthRelevance(currentState, {
      ifPacFresh:
        ifPacFresh && currentState.pacModsRevision === evaluatedRevision,
    });
    const current = currentState.proxyHealth || {};
    if (!relevance.relevant) {
      scheduledAt = null;
      if (!ifProxyHealthNeedsInvalidation(current)) {
        return mv3State.ATOMIC_NO_CHANGE;
      }
      return {
        proxyHealth: mv3State.createInvalidatedProxyHealth(current),
      };
    }

    const classification = mv3ProxyHealth.classifyFreshness(current, {
      candidate: relevance.candidate,
      candidateRevision: currentState.pacModsRevision,
      sessionId,
    }, {
      now,
      ifCheckingActive: ifProxyHealthCheckIsActive(current),
    });
    let next = Object.assign({}, current);
    if (classification.stale) {
      next = mv3State.createInvalidatedProxyHealth(current);
      Object.assign(next, {
        candidateType: relevance.candidate.type,
        candidateProxyType: relevance.candidate.proxyType,
        candidateEndpoint: relevance.candidate.endpoint,
        candidateKey: relevance.candidate.key,
        candidateRevision: currentState.pacModsRevision,
        targetOrigin: relevance.targetOrigin,
        sessionId,
      });
    } else if (classification.status !== current.status) {
      next.status = classification.status;
      next.lastCheckedAt = classification.status === 'error' ?
        current.lastErrorAt :
        current.lastSuccessAt;
    }

    if (classification.status === 'checking') {
      scheduledAt = null;
      next.nextCheckAt = null;
    } else if (classification.status === 'ok') {
      scheduledAt = next.lastSuccessAt + mv3ProxyHealth.HEALTHY_TTL_MS;
      next.nextCheckAt = scheduledAt;
    } else if (classification.status === 'error') {
      const persistedNext = Number(next.nextCheckAt) || 0;
      scheduledAt = persistedNext > now ?
        persistedNext :
        now + (
          options.startupDelay === true ?
            mv3ProxyHealth.STARTUP_DELAY_MS :
            mv3ProxyHealth.getFailureRetryMs(next.retryStep)
        );
      next.nextCheckAt = scheduledAt;
    } else {
      const persistedNext = Number(next.nextCheckAt) || 0;
      scheduledAt = persistedNext > now ?
        persistedNext :
        now + mv3ProxyHealth.STARTUP_DELAY_MS;
      next.nextCheckAt = scheduledAt;
    }
    return ifProxyHealthRecordsMatch(current, next) ?
      mv3State.ATOMIC_NO_CHANGE :
      {proxyHealth: next};
  });
  await mv3ProxyHealth.reconcileAlarm(scheduledAt);
  return state;

}

function initializeProxyHealthSupervisor(trigger, reconstructedState) {

  return reconcileProxyHealthSupervisor({
    reconstructedState,
    startupDelay: true,
    trigger,
  });

}

function cancelActiveProxyHealthCheck(reason) {

  const active = activeProxyHealthCheck;
  if (!active || active.cancelled) {
    return false;
  }
  active.cancelled = true;
  active.cancelReason = reason || 'superseded';
  if (active.controller) {
    active.controller.abort();
  }
  return true;

}

async function runAutomaticProxyHealthCheck(params = {}) {

  const state = await mv3State.loadState();
  const ifPacFresh = !(await getCookedPacStaleness(state)).stale;
  const relevance = getProxyHealthRelevance(state, {ifPacFresh});
  if (!relevance.relevant) {
    await reconcileProxyHealthSupervisor({startupDelay: false});
    return createProxyCheckResult(
        'inconclusive',
        'PROXY_CHECK_NOT_RELEVANT',
        'No current proxy-health target is available.',
        createUiProxyHealthRecord(state.proxyHealth),
    );
  }
  if (
    state.proxyHealth.nextCheckAt &&
    state.proxyHealth.nextCheckAt > Date.now() + 1000
  ) {
    await reconcileProxyHealthSupervisor({startupDelay: false});
    return createProxyCheckResult(
        'inconclusive',
        'PROXY_CHECK_ALARM_STALE',
        'The proxy-health alarm was superseded.',
        createUiProxyHealthRecord(state.proxyHealth),
    );
  }
  return runProxyHealthCheck({
    source: 'automatic',
    tabUrl: relevance.targetOrigin,
    trigger: params.trigger || 'alarm',
  });

}

function getChromeMessage(key, fallback) {

  if (
    chrome.i18n &&
    typeof chrome.i18n.getMessage === 'function'
  ) {
    return chrome.i18n.getMessage(key) || fallback;
  }
  return fallback;

}

function getProxyHealthMessage(candidateType, ifNotification) {

  if (candidateType === 'torBrowser') {
    return ifNotification ?
      getChromeMessage(
          'proxyHealthTorBrowserNotification',
          'Tor Browser is unavailable. Start Tor Browser and try again.',
      ) :
      getChromeMessage(
          'proxyHealthTorBrowserError',
          'Could not connect to Tor Browser. Make sure Tor Browser is running ' +
          'and localhost:9150 is available.',
      );
  }
  if (candidateType === 'localTor') {
    return ifNotification ?
      getChromeMessage(
          'proxyHealthLocalTorNotification',
          'The Tor service is unavailable. Start Tor and try again.',
      ) :
      getChromeMessage(
          'proxyHealthLocalTorError',
          'Could not connect to the Tor service. Make sure Tor is running and ' +
          'localhost:9050 is available.',
      );
  }
  return getChromeMessage(
      'proxyHealthGenericError',
      'Could not connect through the configured proxy.',
  );

}

async function recordProxyHealthFailure(details) {

  const errorCode = mv3ProxyHealth.normalizeErrorCode(details && details.error);
  if (!mv3ProxyHealth.isProxyError(errorCode)) {
    return {ok: false, status: 'ignored'};
  }
  const sessionId = await mv3ProxyHealth.ensureSessionId();
  const state = await mv3State.loadState();
  if (
    state.proxyApply.status !== 'applied' ||
    !state.proxyHealth ||
    state.proxyHealth.status !== 'checking'
  ) {
    return {ok: false, status: 'ignored'};
  }
  const pacStaleness = await getCookedPacStaleness(state);
  if (pacStaleness.stale) {
    return {ok: false, status: 'ignored'};
  }
  const effectiveId = state.proxyHealth.effectiveId;
  const live = effectiveId && await mv3Effective.confirmControl(effectiveId).catch(() => null);
  if (!live || !live.matches) {
    return {ok: false, status: 'ignored'};
  }

  const failureOrigin = mv3ProxyHealth.sanitizeOrigin(details && details.url);
  const failureHost = mv3ProxyHealth.sanitizeHostname(details && details.url);
  const ifExplicitProxyRule = failureHost &&
    getPopupHostRuleState(state.pacMods, failureHost).mode === 'proxy';
  const candidate = ifExplicitProxyRule ?
    mv3ProxyHealth.getCandidateSummary(state.pacMods, failureHost) :
    {type: null, endpoint: '', key: ''};
  if (
    !failureOrigin ||
    !candidate.type ||
    state.proxyHealth.targetOrigin !== failureOrigin
  ) {
    return {ok: false, status: 'ignored'};
  }
  const now = Date.now();
  let ifRecorded = false;
  let ifNotify = false;
  let latestCandidate = candidate;
  const committedState = await mv3State.updateStateAtomically((currentState) => {
    if (
      currentState.proxyApply.status !== 'applied' ||
      currentState.pacModsRevision !== state.pacModsRevision
    ) {
      return mv3State.ATOMIC_NO_CHANGE;
    }
    const ifLatestExplicitProxyRule = failureHost &&
      getPopupHostRuleState(currentState.pacMods, failureHost).mode === 'proxy';
    latestCandidate = ifLatestExplicitProxyRule ?
      mv3ProxyHealth.getCandidateSummary(currentState.pacMods, failureHost) :
      {type: null, endpoint: '', key: ''};
    if (!latestCandidate.type) {
      return mv3State.ATOMIC_NO_CHANGE;
    }
    const previous = currentState.proxyHealth || {};
    if (
      previous.status !== 'checking' ||
      previous.checkSequence !== state.proxyHealth.checkSequence ||
      previous.effectiveId !== effectiveId ||
      previous.targetOrigin !== failureOrigin ||
      previous.candidateKey !== latestCandidate.key ||
      previous.candidateRevision !== currentState.pacModsRevision ||
      previous.sessionId !== sessionId
    ) {
      return mv3State.ATOMIC_NO_CHANGE;
    }
    const eventAt = Number(details && details.timeStamp) || now;
    if (
      previous.lastCheckedAt &&
      eventAt < previous.lastCheckedAt &&
      ['checking', 'ok'].includes(previous.status)
    ) {
      return mv3State.ATOMIC_NO_CHANGE;
    }
    const retryStep = mv3ProxyHealth.normalizeRetryStep(previous.retryStep);
    ifNotify = mv3ProxyHealth.shouldNotify(
        previous,
        errorCode,
        latestCandidate.type,
        now,
    );
    const patch = {
      status: 'error',
      lastCheckedAt: now,
      lastErrorAt: now,
      lastErrorCode: errorCode,
      lastErrorMessage: errorCode,
      lastErrorUrl: failureHost,
      candidateType: latestCandidate.type,
      candidateProxyType: latestCandidate.proxyType,
      candidateEndpoint: latestCandidate.endpoint || null,
      candidateKey: latestCandidate.key,
      candidateRevision: currentState.pacModsRevision,
      targetOrigin: failureOrigin,
      sessionId,
      retryStep,
      nextCheckAt: now + mv3ProxyHealth.getFailureRetryMs(retryStep),
    };
    if (ifNotify) {
      patch.lastNotificationAt = now;
      patch.lastNotificationKey = mv3ProxyHealth.getNotificationKey(
          errorCode,
          latestCandidate.type,
      );
    }
    ifRecorded = true;
    return {proxyHealth: patch};
  });
  if (!ifRecorded) {
    return {ok: false, status: 'ignored'};
  }
  const proxyHealth = committedState.proxyHealth;
  if (ifNotify) {
    await mv3ActionStatus.notify({
      prefs: committedState.notificationPrefs,
      type: 'extError',
      title: getChromeMessage('proxyHealthNotificationTitle', 'Proxy error'),
      message: getProxyHealthMessage(latestCandidate.type, true),
    });
  }
  await reconcileProxyHealthSupervisor({startupDelay: false});
  await updateActionStatusFromStoredState({});
  return {
    ok: false,
    status: 'error',
    proxyHealth: createUiProxyHealthRecord(proxyHealth),
  };

}

function createProxyCheckResult(status, code, message, proxyHealth) {

  return {
    ok: status === 'ok',
    status,
    code,
    message,
    proxyHealth: proxyHealth ? createUiProxyHealthRecord(proxyHealth) : null,
  };

}

function runProxyHealthCheck(params = {}) {

  const source = params.source === 'automatic' ? 'automatic' : 'manual';
  if (activeProxyHealthCheck) {
    if (source === 'manual' && activeProxyHealthCheck.source === 'automatic') {
      cancelActiveProxyHealthCheck('superseded-by-manual');
    } else {
      return Promise.resolve(createProxyCheckResult(
          'checking',
          'PROXY_CHECK_IN_PROGRESS',
          'A proxy check is already running.',
          null,
      ));
    }
  }
  const task = {
    cancelled: false,
    cancelReason: null,
    checkSequence: null,
    controller: null,
    source,
  };
  activeProxyHealthCheck = task;
  task.promise = (async () => {
    if (source === 'manual') {
      await mv3ProxyHealth.reconcileAlarm(null);
    }
    const result = await runWithActionOperation(
        'check',
        () => runProxyHealthCheckInternal(params, task),
    );
    await reconcileProxyHealthSupervisor({startupDelay: false});
    return result;
  })().finally(() => {
    if (activeProxyHealthCheck === task) {
      activeProxyHealthCheck = null;
    }
  });
  return task.promise;

}

async function matchingHealthGeneration(state) {

  const effective = await mv3Effective.current().catch(() => null);
  // A saved authentication toggle does not replace the live route. Requests
  // still use the credentials bound to the proven Effective generation.
  return effective && effective.config.currentPacProviderKey === state.currentPacProviderKey &&
    mv3Effective.sameValue(effective.config.pacMods, state.pacMods) &&
    mv3Effective.sameValue(effective.config.customPacProviders, state.customPacProviders) &&
    effective.cookedPacCache.cookedPacSha256 === state.cookedPacCache.cookedPacSha256 ?
    effective.id : null;

}

async function runProxyHealthCheckInternal(params, task) {

  const sessionId = await mv3ProxyHealth.ensureSessionId();
  if (task.cancelled) {
    return Promise.resolve(createProxyCheckResult(
        'inconclusive',
        'PROXY_CHECK_SUPERSEDED',
        'The proxy check was superseded.',
        null,
    ));
  }
  const state = await mv3State.loadState();
  const requestedTarget = params.tabUrl === undefined ?
    state.proxyHealth && state.proxyHealth.targetOrigin : params.tabUrl;
  const targetOrigin = mv3ProxyHealth.sanitizeOrigin(requestedTarget);
  if (!targetOrigin) {
    return createProxyCheckResult(
        'inconclusive',
        'PROXY_CHECK_REQUIRES_PROXY_RULE',
        'Enable Proxy mode for the current site before checking.',
        state.proxyHealth,
    );
  }
  const host = new URL(targetOrigin).hostname.toLowerCase();
  if (getPopupHostRuleState(state.pacMods, host).mode !== 'proxy') {
    return createProxyCheckResult(
        'inconclusive',
        'PROXY_CHECK_REQUIRES_PROXY_RULE',
        'Enable Proxy mode for the current site before checking.',
        state.proxyHealth,
    );
  }
  if (state.proxyApply.status !== 'applied') {
    return createProxyCheckResult(
        'inconclusive',
        'PROXY_CHECK_NOT_APPLIED',
        'Apply proxy settings before checking.',
        state.proxyHealth,
    );
  }
  // A freshly cooked Saved PAC alone says nothing about the live route.
  const effectiveId = await matchingHealthGeneration(state);
  if (!effectiveId || (await getCookedPacStaleness(state)).stale) {
    return createProxyCheckResult(
        'inconclusive',
        'PROXY_CHECK_NOT_APPLIED',
        'Apply proxy settings before checking.',
        state.proxyHealth,
    );
  }
  const control = await refreshProxyControlAndPersist();
  if (
    control.controlledByThisExtension !== true ||
    !control.rawValue ||
    control.rawValue.mode !== 'pac_script'
  ) {
    return createProxyCheckResult(
        'inconclusive',
        'PROXY_CHECK_NOT_APPLIED',
        'Apply proxy settings before checking.',
        state.proxyHealth,
    );
  }

  let candidate = mv3ProxyHealth.getCandidateSummary(state.pacMods, host);
  if (!candidate.type) {
    return createProxyCheckResult(
        'inconclusive',
        'NO_PROXY_CANDIDATE',
        'No proxy candidate is enabled.',
        state.proxyHealth,
    );
  }
  const startedAt = Date.now();
  let startFailure = null;
  let candidateRevision = null;
  let checkSequence = null;
  const startedState = await mv3State.updateStateAtomically((currentState) => {
    if (task.cancelled) {
      startFailure = {
        code: 'PROXY_CHECK_SUPERSEDED',
        message: 'The proxy check was superseded.',
      };
      return mv3State.ATOMIC_NO_CHANGE;
    }
    if (currentState.pacModsRevision !== state.pacModsRevision ||
        currentState.savedRevision !== state.savedRevision) {
      startFailure = {
        code: 'PROXY_CHECK_SUPERSEDED',
        message: 'The proxy configuration changed before checking.',
      };
      return mv3State.ATOMIC_NO_CHANGE;
    }
    if (getPopupHostRuleState(currentState.pacMods, host).mode !== 'proxy') {
      startFailure = {
        code: 'PROXY_CHECK_REQUIRES_PROXY_RULE',
        message: 'Enable Proxy mode for the current site before checking.',
      };
      return mv3State.ATOMIC_NO_CHANGE;
    }
    if (currentState.proxyApply.status !== 'applied') {
      startFailure = {
        code: 'PROXY_CHECK_NOT_APPLIED',
        message: 'Apply proxy settings before checking.',
      };
      return mv3State.ATOMIC_NO_CHANGE;
    }
    const currentControl = currentState.proxyControl || {};
    if (
      currentControl.controlledByThisExtension !== true ||
      !currentControl.rawValue ||
      currentControl.rawValue.mode !== 'pac_script'
    ) {
      startFailure = {
        code: 'PROXY_CHECK_NOT_APPLIED',
        message: 'Apply proxy settings before checking.',
      };
      return mv3State.ATOMIC_NO_CHANGE;
    }
    candidate = mv3ProxyHealth.getCandidateSummary(currentState.pacMods, host);
    if (!candidate.type) {
      startFailure = {
        code: 'NO_PROXY_CANDIDATE',
        message: 'No proxy candidate is enabled.',
      };
      return mv3State.ATOMIC_NO_CHANGE;
    }
    const previous = currentState.proxyHealth;
    candidateRevision = currentState.pacModsRevision;
    checkSequence = mv3State.getNextProxyHealthCheckSequence(previous);
    task.checkSequence = checkSequence;
    const retry = previous.status === 'error' && previous.targetOrigin === targetOrigin &&
      (!previous.effectiveId || previous.effectiveId === effectiveId) &&
      previous.candidateKey === candidate.key &&
      previous.candidateRevision === candidateRevision && previous.sessionId === sessionId;
    return {
      proxyHealth: {
        status: 'checking',
        effectiveId,
        lastCheckedAt: startedAt,
        lastSuccessAt: null,
        lastErrorAt: null,
        lastErrorCode: null,
        lastErrorMessage: null,
        lastErrorUrl: null,
        retryStep: retry ? mv3ProxyHealth.getNextRetryStep(previous.retryStep) : 0,
        candidateType: candidate.type,
        candidateProxyType: candidate.proxyType,
        candidateEndpoint: candidate.endpoint || null,
        candidateKey: candidate.key,
        candidateRevision,
        targetOrigin,
        sessionId,
        checkSequence,
        nextCheckAt: null,
      },
    };
  });
  if (startFailure) {
    return createProxyCheckResult(
        'inconclusive',
        startFailure.code,
        startFailure.message,
        startedState.proxyHealth,
    );
  }
  const sameProbe = (health) => health.checkSequence === checkSequence &&
    health.effectiveId === effectiveId && health.targetOrigin === targetOrigin &&
    health.candidateKey === candidate.key && health.candidateRevision === candidateRevision &&
    health.sessionId === sessionId;
  const controller = new AbortController();
  task.controller = controller;
  if (task.cancelled) {
    controller.abort();
  }
  const timeoutId = setTimeout(
      () => controller.abort(),
      mv3ProxyHealth.CHECK_TIMEOUT_MS,
  );
  try {
    // Fetch cannot expose which PAC branch was used. The explicit Proxy rule
    // makes the target deterministic; webRequest proxy errors remain authoritative.
    const response = await fetch(targetOrigin, {
      method: 'GET',
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'follow',
      referrerPolicy: 'no-referrer',
      signal: controller.signal,
    });
    if (response.body && typeof response.body.cancel === 'function') {
      response.body.cancel().catch(() => {});
    }
    const checkedAt = Date.now();
    const live = await mv3Effective.confirmControl(effectiveId).catch(() => null);
    let ifSuperseded = false;
    const committedState = await mv3State.updateStateAtomically(
        (currentState) => {
          const currentHealth = currentState.proxyHealth;
          if (currentHealth.status !== 'checking' || !sameProbe(currentHealth) ||
              currentState.pacModsRevision !== candidateRevision) {
            ifSuperseded = true;
            return mv3State.ATOMIC_NO_CHANGE;
          }
          if (task.cancelled || !live || !live.matches ||
              currentState.savedRevision !== state.savedRevision) {
            ifSuperseded = true;
            return {proxyHealth: mv3State.createInvalidatedProxyHealth(currentHealth)};
          }
          return {
            proxyHealth: {
              status: 'ok',
              lastCheckedAt: checkedAt,
              lastSuccessAt: checkedAt,
              lastErrorAt: null,
              lastErrorCode: null,
              lastErrorMessage: null,
              lastErrorUrl: null,
              candidateType: candidate.type,
              candidateProxyType: candidate.proxyType,
              candidateEndpoint: candidate.endpoint || null,
              candidateKey: candidate.key,
              candidateRevision,
              targetOrigin,
              sessionId,
              retryStep: 0,
              nextCheckAt: checkedAt + mv3ProxyHealth.HEALTHY_TTL_MS,
              lastNotificationAt: null,
              lastNotificationKey: null,
            },
          };
        },
    );
    const proxyHealth = committedState.proxyHealth;
    if (ifSuperseded) {
      const ifBrowserError = sameProbe(proxyHealth) && proxyHealth.status === 'error' &&
        proxyHealth.lastErrorAt >= startedAt;
      return createProxyCheckResult(
          ifBrowserError ? 'error' : 'inconclusive',
          ifBrowserError ?
            proxyHealth.lastErrorCode :
            'PROXY_CHECK_SUPERSEDED',
          ifBrowserError ?
            getProxyHealthMessage(proxyHealth.candidateType, false) :
            'Proxy health changed while the check was running.',
          ifBrowserError ? proxyHealth : null,
      );
    }
    return createProxyCheckResult(
        'ok',
        null,
        'Proxy connectivity check succeeded.',
        proxyHealth,
    );
  } catch (err) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    const checkedAt = Date.now();
    const live = await mv3Effective.confirmControl(effectiveId).catch(() => null);
    let ifBrowserError = false;
    const committedState = await mv3State.updateStateAtomically((currentState) => {
      const current = currentState.proxyHealth;
      if (!sameProbe(current) || currentState.pacModsRevision !== candidateRevision) {
        return mv3State.ATOMIC_NO_CHANGE;
      }
      if (task.cancelled || !live || !live.matches ||
          currentState.savedRevision !== state.savedRevision) {
        return {proxyHealth: mv3State.createInvalidatedProxyHealth(current)};
      }
      if (current.status === 'error' && current.lastErrorAt >= startedAt) {
        ifBrowserError = true;
        return mv3State.ATOMIC_NO_CHANGE;
      }
      if (current.status !== 'checking') return mv3State.ATOMIC_NO_CHANGE;
      // A transport failure cannot confirm connectivity, even for the same site.
      return {proxyHealth: {
        status: 'unknown', lastCheckedAt: checkedAt, lastErrorAt: null, retryStep: 0,
        nextCheckAt: checkedAt + mv3ProxyHealth.INCONCLUSIVE_RETRY_MS,
      }};
    });
    const proxyHealth = committedState.proxyHealth;
    if (ifBrowserError) {
      return createProxyCheckResult(
          'error',
          proxyHealth.lastErrorCode,
          getProxyHealthMessage(proxyHealth.candidateType, false),
          proxyHealth,
      );
    }
    return createProxyCheckResult(
        'inconclusive',
        err && err.name === 'AbortError' ?
          'PROXY_CHECK_TIMEOUT' :
          'PROXY_CHECK_INCONCLUSIVE',
        'The request failed without a proxy-specific browser error.',
        sameProbe(proxyHealth) ? proxyHealth : null,
    );
  } finally {
    clearTimeout(timeoutId);
  }

}

function getProxyAuthStatusFromState(state) {

  return mv3ProxyAuth.getProxyAuthStatus(state);

}

async function refreshProxyControlAndPersist() {

  return (await refreshProxyControlAndPersistWithState()).proxyControl;

}

async function refreshProxyControlAndPersistWithState({startup = false} = {}) {

  const proxyControl = await mv3ProxySettings.getProxyControlState();
  let state;
  try {
    state = await mv3State.saveStatePatch({proxyControl});
  } catch (error) {
    if (!startup || error.code !== 'RULE_STORAGE_FAILED') throw error;
    // The control cache is advisory. Retry the verified read, never bypass
    // broken references or suppress a required Clear or generation write.
    state = Object.assign({}, await mv3State.loadState(), {proxyControl});
  }
  return {
    proxyControl: state.proxyControl,
    state,
  };

}

async function handleProxySettingsChanged() {

  const previous = await mv3State.loadState();
  const refreshed = await refreshProxyControlAndPersistWithState();
  let proxyControl = refreshed.proxyControl;
  let state = refreshed.state;
  if (
    previous.proxyControl &&
    previous.proxyControl.canControl &&
    proxyControl.canControl === false
  ) {
    await notifyErrorIfEnabled(
        'noControl',
        'Proxy control changed',
        'This extension cannot control Chromium proxy settings.',
    );
  }
  const cleared = await reconcileDurableProxyClearIntent(state);
  if (cleared.state) {
    state = cleared.state;
    proxyControl = state.proxyControl;
  }
  if (
    proxyControl.controlledByThisExtension !== true ||
    !proxyControl.rawValue ||
    proxyControl.rawValue.mode !== 'pac_script'
  ) {
    cancelActiveProxyHealthCheck('proxy-control-changed');
    await mv3State.resetProxyHealth();
    state = await mv3State.loadState();
  }
  state = await reconcileProxyHealthSupervisor({startupDelay: true});
  return requestActionStatusRefresh({state});

}

async function handlePacOperationResult(result, fallbackMessage) {

  if (result && result.error &&
      ['ANTIZAPRET_COOLDOWN', 'PROVIDER_TARGET_CHANGED'].includes(result.error.code)) return result;
  if (result && result.ok === false && result.status !== 'stale') {
    const error = result.error || {};
    await notifyErrorIfEnabled(
        'pacError',
        'PAC operation failed',
        error.message || fallbackMessage,
    );
  }
  return result;

}

async function handleProxyOperationResult(result, fallbackMessage) {

  if (result && result.error && result.error.code === 'PROVIDER_TARGET_CHANGED') return result;
  if (result && result.ok === false && result.status !== 'stale') {
    const error = result.error || {};
    await notifyErrorIfEnabled(
        'extError',
        'Proxy operation failed',
        error.message || fallbackMessage,
    );
  }
  return result;

}

function getNotificationTypeForResult(result) {

  const code = result && result.error && result.error.code || '';
  if (
    code.includes('PAC') ||
    code.includes('PROVIDER') ||
    code.includes('ARTIFACT')
  ) {
    return 'pacError';
  }
  return 'extError';

}

async function notifyErrorIfEnabled(type, title, message) {

  const state = await mv3State.loadState();
  return mv3ActionStatus.notify({
    prefs: state.notificationPrefs,
    type,
    title,
    message,
  });

}

async function clearPacCacheAndArtifacts() {

  await invalidatePacWorkflowFreshness();
  const result = await mv3State.clearPacCache();
  await collectPacArtifactsSafely();
  return result;

}

async function clearCookedPacCacheAndArtifacts() {

  await invalidatePacWorkflowFreshness();
  const result = await mv3State.clearCookedPacCache();
  await collectPacArtifactsSafely();
  return result;

}

async function persistProxyFailure(
    code,
    message,
    metadata = {},
    operation = null,
) {

  if (operation && !ifPacApplyOperationIsFresh(operation)) {
    return createPacApplyStaleResult();
  }
  if (operation && !await getFreshPacWorkflowState(operation.workflow)) {
    return createPacApplyStaleResult();
  }

  const error = {
    code,
    message,
    details: metadata.details || null,
  };
  if (await mv3Effective.current().catch(() => null)) {
    return Object.assign(createProxyFailure(code, message, metadata), {
      proxyApply: (await mv3State.loadState()).proxyApply,
    });
  }
  const proxyApplyState = createProxyApplyState(
      'error',
      Object.assign({}, metadata, {error}),
  );
  const nextState = operation ?
    await savePacWorkflowStatePatch(operation.workflow, {
      proxyApply: proxyApplyState,
    }) :
    await mv3State.saveStatePatch({proxyApply: proxyApplyState});
  if (!nextState) {
    return createPacApplyStaleResult();
  }
  const proxyApply = nextState.proxyApply;
  if (operation && !ifPacApplyOperationIsFresh(operation)) {
    return createPacApplyStaleResult();
  }
  return Object.assign(
      createProxyFailure(code, message, metadata),
      {proxyApply},
  );

}

async function applyCookedPacAndPersist(
    params = {},
    workflow = null,
    operationOptions = {},
) {

  const currentWorkflow = workflow || await beginPacWorkflow();
  if (!await getFreshPacWorkflowState(currentWorkflow) ||
      (operationOptions.periodicRefresh || operationOptions.startupRestore) &&
      isPacProxyOperationPending()) {
    return createPacApplyStaleResult();
  }
  const operation = beginPacApplyOperation(currentWorkflow, operationOptions);
  return enqueuePacProxyOperation(() =>
    applyCookedPacAndPersistForOperation(params, operation),
  ).finally(() => {
    if (activePacApplyOperation === operation) {
      activePacApplyOperation = null;
    }
  });

}

async function applyCookedPacAndPersistForOperation(params, operation) {
  if (params.expectedEffectiveId !== undefined &&
      await mv3Effective.currentId() !== params.expectedEffectiveId) {
    return createPacApplyStaleResult();
  }

  const state = await getFreshPacWorkflowState(operation.workflow);
  if (
    !state ||
    !ifPacApplyOperationIsFresh(operation) ||
    !ifStartupProxyRestoreAuthorizationMatches(
        operation.startupAuthorization,
        state,
    )
  ) {
    return createPacApplyStaleResult();
  }
  const providerKey = state.currentPacProviderKey;
  if (params.expectedSourceId !== undefined &&
      params.expectedSourceId !== await updateSourceId(state)) {
    return sourceChanged('manual');
  }
  if (params.expectedRevision !== undefined && params.expectedRevision !== state.savedRevision) {
    return createPacApplyStaleResult();
  }
  if (state.pacMods.ownProxies.some((proxy) => proxy.enabled && proxy.credentialsRequired)) {
    return {ok: false, error: {code: 'CREDENTIALS_REQUIRED',
      message: 'Enter the missing proxy credentials before applying settings.'}};
  }
  const cache = state.cookedPacCache;
  if (!providerKey) {
    return persistProxyFailure(
        'VALIDATION_ERROR',
        'Select a PAC provider before applying proxy settings.',
        {},
        operation,
    );
  }
  if (!cache.cookedPacSha256) {
    return persistProxyFailure(
        'COOKED_PAC_MISSING',
        'Cook PAC before applying proxy settings.',
        {providerKey},
        operation,
    );
  }
  if (cache.providerKey !== providerKey) {
    return persistProxyFailure(
        'PROVIDER_MISMATCH',
        'Cooked PAC belongs to another provider.',
        {
          providerKey,
          cookedPacSha256: cache.cookedPacSha256,
          details: {cachedProviderKey: cache.providerKey},
        },
        operation,
    );
  }

  const refreshId = operation.workflow.effective && operation.workflow.effective.id || null;
  const restoreEffective = operation.startupRestore && Boolean(refreshId);
  const provider = getProviderForState(state, providerKey);
  if (!restoreEffective && providerKey === 'Антицензорити' &&
      mv3Providers.anticensorityCacheDate(state.pacCache) <
      await getAnticensoritySourceFloor(state, operation.workflow)) {
    return createPacDownloadFailure('PAC_SOURCE_OLDER',
        'The available routing data is older than the local copy.', {providerKey});
  }
  if (!restoreEffective && (!provider || !ifPacCacheMatchesProvider(
      state.pacCache, provider, await mv3Hash.sha256Hex(getProviderDefinition(provider))) ||
      providerKey === 'antizapret-local' && (!state.localAntizapretCache ||
        state.localAntizapretCache.artifactRef !== state.pacCache.artifactRef))) {
    return persistProxyFailure('COOKED_PAC_STALE', 'PAC source changed. Download and cook PAC again.',
        {providerKey}, operation);
  }
  const stale = await getCookedPacStaleness(state, restoreEffective);
  if (!ifPacApplyOperationIsFresh(operation)) {
    return createPacApplyStaleResult();
  }
  const warnings = [];
  if (stale.stale) {
    if (!params.force) {
      return persistProxyFailure(
          'COOKED_PAC_STALE',
          'Cooked PAC is stale. Cook PAC again before applying.',
          {
            providerKey,
            cookedPacSha256: cache.cookedPacSha256,
            details: {reasons: stale.reasons},
          },
          operation,
      );
    }
    warnings.push(`Forced stale cooked PAC apply: ${stale.reasons.join(', ')}.`);
  }

  const control = await refreshProxyControlAndPersist();
  if (control.error && !control.canControl) {
    return persistProxyFailure(
        control.error.code || 'PROXY_READ_FAILED',
        control.error.message || 'Failed to read proxy settings.',
        {
          providerKey,
          cookedPacSha256: cache.cookedPacSha256,
          details: control.error.details,
        },
        operation,
    );
  }
  if (!control.canControl) {
    return persistProxyFailure(
        'PROXY_NOT_CONTROLLABLE',
        'This extension cannot control Chromium proxy settings.',
        {
          providerKey,
          cookedPacSha256: cache.cookedPacSha256,
          details: {
            levelOfControl: control.levelOfControl,
            error: control.error,
          },
        },
        operation,
    );
  }

  const fingerprint = createPacApplyFingerprint(state);
  let latestProxyControl = control;
  let candidate = null;
  let nativeSetCompleted = false;

  try {
    const cookedArtifact = await mv3PacArtifacts.getCookedPacArtifact({
      providerKey,
      sha256: cache.cookedPacSha256,
    });
    if (!cookedArtifact || !cookedArtifact.cookedPacData) {
      throw createStructuredError(
          'PAC_ARTIFACT_READ_FAILED',
          'Cooked PAC artifact is missing. Cook PAC again.',
          {providerKey, cookedPacSha256: cache.cookedPacSha256},
      );
    }
    await assertCookedPacArtifactMatchesCache(cookedArtifact, cache);
    if (!ifPacApplyOperationIsFresh(operation)) {
      return createPacApplyStaleResult();
    }
    candidate = await mv3Effective.prepare(state, state.savedRevision, refreshId, restoreEffective);
    await mv3ProxySettings.applyPacScript({
      cookedPacData: cookedArtifact.cookedPacData,
      beforeSet: async () => {
        await assertPacApplyIsFresh(operation, fingerprint);
        await mv3Effective.beginSwitch(candidate, refreshId, operation.startupRestore);
        await assertPacApplyIsFresh(operation, fingerprint);
      },
      ifCurrent: () => ifPacApplyOperationIsFresh(operation),
    });
    nativeSetCompleted = true;
    if (!ifPacApplyOperationIsFresh(operation)) {
      return createPacApplyStaleResult();
    }
    const appliedAt = Date.now();
    latestProxyControl = await refreshProxyControlAndPersist();
    if (!ifPacApplyOperationIsFresh(operation)) {
      return createPacApplyStaleResult();
    }
    if (
      latestProxyControl.controlledByThisExtension !== true ||
      !latestProxyControl.rawValue ||
      latestProxyControl.rawValue.mode !== 'pac_script'
    ) {
      throw createStructuredError(
          'PROXY_CONTROL_LOST',
          'Proxy control changed before PAC application could be confirmed.',
          {levelOfControl: latestProxyControl.levelOfControl},
      );
    }
    await mv3Effective.commit(candidate, refreshId);
    failureNotice.reset();
    const appliedState = await savePacWorkflowStatePatch(operation.workflow, {
      proxyApply: createProxyApplyState('applied', {
        providerKey,
        cookedPacSha256: cache.cookedPacSha256,
        appliedAt,
        levelOfControl: latestProxyControl.levelOfControl,
        warnings,
      }),
    });
    if (!appliedState) {
      return createPacApplyStaleResult();
    }
    const proxyApply = appliedState.proxyApply;
    if (operation.workflow.effective && !restoreEffective) {
      await mv3State.updateStateAtomically((latest) => {
        if (!ifPacWorkflowIsFresh(operation.workflow, latest) ||
            !mv3Effective.sameSaved(latest, candidate)) return mv3State.ATOMIC_NO_CHANGE;
        return {pacCache: candidate.pacCache, cookedPacCache: candidate.cookedPacCache};
      });
    }
    if (!ifPacApplyOperationIsFresh(operation)) {
      return createPacApplyStaleResult();
    }
    return {
      ok: true,
      status: 'applied',
      proxyApply,
      proxyControl: latestProxyControl,
      stale,
    };
  } catch (err) {
    if (candidate) {
      await mv3Effective.abortPrepared(candidate, err && err.code === 'PROXY_SET_FAILED')
          .catch(() => undefined);
    }
    if (
      (err && ['PAC_APPLY_STALE', 'SAVED_REVISION_CHANGED'].includes(err.code)) ||
      !ifPacApplyOperationIsFresh(operation)
    ) {
      return createPacApplyStaleResult();
    }
    if (err && err.code === 'RULE_STORAGE_FAILED') {
      if (nativeSetCompleted) await mv3Effective.recover().catch(() => null);
      const failure = mv3Storage.writeFailure(nativeSetCompleted ? 'recovery' : 'prepare',
          err.details && err.details.reason || 'write');
      return createProxyFailure(failure.code, failure.message, {details: failure.details,
        providerKey, cookedPacSha256: cache.cookedPacSha256});
    }
    const error = normalizeProxyError(
        err,
        'PROXY_SET_FAILED',
        'Failed to apply proxy settings.',
    );
    if (await mv3Effective.current().catch(() => null)) {
      return createProxyFailure(error.code, error.message, {
        providerKey, cookedPacSha256: cache.cookedPacSha256,
        proxyApply: (await mv3State.loadState()).proxyApply,
      });
    }
    const failedState = await savePacWorkflowStatePatch(operation.workflow, {
      proxyApply: createProxyApplyState('error', {
        providerKey,
        cookedPacSha256: cache.cookedPacSha256,
        levelOfControl: latestProxyControl.levelOfControl,
        error,
        warnings,
      }),
    }).catch((writeError) => {
      if (writeError.code !== 'RULE_STORAGE_FAILED') throw writeError;
      return {proxyApply: null};
    });
    if (!failedState) {
      return createPacApplyStaleResult();
    }
    const proxyApply = failedState.proxyApply;
    if (!ifPacApplyOperationIsFresh(operation)) {
      return createPacApplyStaleResult();
    }
    return Object.assign(
        createProxyFailure(error.code, error.message, {
          providerKey,
          cookedPacSha256: cache.cookedPacSha256,
          details: error.details,
          warnings,
        }),
        {proxyApply},
    );
  }

}

function clearProxyAndPersist(
    invalidation = invalidatePacWorkflowFreshness(),
) {

  invalidatePacApplyFreshness();
  return enqueuePacProxyOperation(async () => {
    await invalidation;
    return clearProxyAndPersistForOperation();
  });

}

async function clearProxyAndPersistForOperation() {

  const committed = await persistAuthoritativeProxyClearIntent();
  return reconcileDurableProxyClearIntentForOperation(committed.authorization);

}

function ifStateHasDurableProxyClearIntent(state) {

  const status = state && state.proxyApply && state.proxyApply.status;
  return status === 'cleared' || status === 'clearing';

}

function createProxyClearAuthorization(state) {

  const proxyApply = state.proxyApply || {};
  return Object.freeze({
    clearedAt: proxyApply.clearedAt || null,
    cookedPacSha256: proxyApply.cookedPacSha256 || null,
    pacWorkflowGeneration: state.pacWorkflowGeneration,
    providerKey: proxyApply.providerKey || null,
  });

}

function ifProxyClearAuthorizationMatches(authorization, state) {

  const proxyApply = state && state.proxyApply || {};
  return Boolean(
      authorization &&
      proxyApply.status === 'cleared' &&
      proxyApply.clearedAt === authorization.clearedAt &&
      proxyApply.providerKey === authorization.providerKey &&
      proxyApply.cookedPacSha256 === authorization.cookedPacSha256 &&
      state.pacWorkflowGeneration === authorization.pacWorkflowGeneration,
  );

}

async function persistAuthoritativeProxyClearIntent() {

  const clearedAt = Date.now();
  const state = await mv3State.updateStateAtomically((currentState) => ({
    proxyApply: createProxyApplyState('cleared', {
      providerKey: currentState.currentPacProviderKey,
      cookedPacSha256: currentState.cookedPacCache.cookedPacSha256,
      clearedAt,
      levelOfControl: currentState.proxyControl.levelOfControl,
    }),
    proxyHealth: mv3State.createInvalidatedProxyHealth(currentState.proxyHealth),
  }));
  await mv3Effective.recover();
  return {
    authorization: createProxyClearAuthorization(state),
    state,
  };

}

async function normalizeInterruptedProxyClearIntent() {

  let ifClearIntent = false;
  const normalizedAt = Date.now();
  const state = await mv3State.updateStateAtomically((currentState) => {
    if (!ifStateHasDurableProxyClearIntent(currentState)) {
      return mv3State.ATOMIC_NO_CHANGE;
    }
    ifClearIntent = true;
    if (currentState.proxyApply.status === 'cleared') {
      return mv3State.ATOMIC_NO_CHANGE;
    }
    const proxyApply = currentState.proxyApply;
    return {
      proxyApply: createProxyApplyState('cleared', {
        providerKey: proxyApply.providerKey,
        cookedPacSha256: proxyApply.cookedPacSha256,
        clearedAt: proxyApply.clearedAt || normalizedAt,
        levelOfControl: currentState.proxyControl.levelOfControl,
        error: proxyApply.error,
        warnings: proxyApply.warnings,
      }),
      proxyHealth: mv3State.createInvalidatedProxyHealth(currentState.proxyHealth),
    };
  });
  return {
    authorization: ifClearIntent ? createProxyClearAuthorization(state) : null,
    state,
  };

}

async function saveProxyClearOutcome(authorization, proxyControl, error = null) {

  let ifSaved = false;
  const state = await mv3State.updateStateAtomically((currentState) => {
    if (!ifProxyClearAuthorizationMatches(authorization, currentState)) {
      return mv3State.ATOMIC_NO_CHANGE;
    }
    ifSaved = true;
    const proxyApply = currentState.proxyApply;
    return {
      proxyApply: createProxyApplyState('cleared', {
        providerKey: proxyApply.providerKey,
        cookedPacSha256: proxyApply.cookedPacSha256,
        clearedAt: proxyApply.clearedAt,
        levelOfControl: proxyControl.levelOfControl,
        error,
        warnings: proxyApply.warnings,
      }),
    };
  });
  return {ifSaved, state};

}

function createProxyClearStaleResult(state) {

  return {
    ok: false,
    status: 'stale',
    cleanupStatus: 'skipped',
    proxyApply: state.proxyApply,
    proxyControl: state.proxyControl,
    error: PAC_APPLY_STALE_ERROR,
  };

}

async function createProxyClearFailure(
    authorization,
    proxyControl,
    error,
) {

  const saved = await saveProxyClearOutcome(
      authorization,
      proxyControl,
      error,
  );
  if (!saved.ifSaved) {
    return createProxyClearStaleResult(saved.state);
  }
  const proxyApply = saved.state.proxyApply;
  return Object.assign(
      createProxyFailure(error.code, error.message, {
        providerKey: proxyApply.providerKey,
        cookedPacSha256: proxyApply.cookedPacSha256,
        details: error.details,
      }),
      {
        cleanupStatus: 'pending',
        proxyApply,
        proxyControl,
      },
  );

}

async function createProxyClearSuccess(
    authorization,
    proxyControl,
    cleanupStatus,
) {

  const saved = await saveProxyClearOutcome(authorization, proxyControl);
  if (!saved.ifSaved) {
    return createProxyClearStaleResult(saved.state);
  }
  await mv3Effective.completeClear(proxyControl.levelOfControl);
  failureNotice.reset();
  return {
    ok: true,
    status: 'cleared',
    cleanupStatus,
    proxyApply: saved.state.proxyApply,
    proxyControl,
  };

}

async function reconcileDurableProxyClearIntentForOperation(authorization) {

  const refreshed = await refreshProxyControlAndPersistWithState();
  const control = refreshed.proxyControl;
  if (!ifProxyClearAuthorizationMatches(authorization, refreshed.state)) {
    return createProxyClearStaleResult(refreshed.state);
  }
  if (control.error && !control.canControl) {
    return createProxyClearFailure(
        authorization,
        control,
        normalizeProxyError(
            control.error,
            'PROXY_READ_FAILED',
            'Failed to read proxy settings.',
        ),
    );
  }
  if (!control.canControl) {
    return createProxyClearSuccess(authorization, control, 'deferred');
  }
  if (
    control.controlledByThisExtension !== true ||
    !control.rawValue ||
    control.rawValue.mode !== 'pac_script'
  ) {
    return createProxyClearSuccess(authorization, control, 'complete');
  }

  try {
    await mv3ProxySettings.clearProxySettings();
    const confirmed = await refreshProxyControlAndPersistWithState();
    if (!ifProxyClearAuthorizationMatches(authorization, confirmed.state)) {
      return createProxyClearStaleResult(confirmed.state);
    }
    if (confirmed.proxyControl.error && !confirmed.proxyControl.canControl) {
      return createProxyClearFailure(
          authorization,
          confirmed.proxyControl,
          normalizeProxyError(
              confirmed.proxyControl.error,
              'PROXY_READ_FAILED',
              'Failed to confirm cleared proxy settings.',
          ),
      );
    }
    if (
      confirmed.proxyControl.controlledByThisExtension === true &&
      confirmed.proxyControl.rawValue &&
      confirmed.proxyControl.rawValue.mode === 'pac_script'
    ) {
      throw createStructuredError(
          'PROXY_CLEAR_UNCONFIRMED',
          'Chromium still reports this extension controlling a PAC after Clear.',
          {levelOfControl: confirmed.proxyControl.levelOfControl},
      );
    }
    return createProxyClearSuccess(
        authorization,
        confirmed.proxyControl,
        'complete',
    );
  } catch (err) {
    const error = normalizeProxyError(
        err,
        'PROXY_CLEAR_FAILED',
        'Failed to clear proxy settings.',
    );
    const latest = await refreshProxyControlAndPersistWithState();
    if (!ifProxyClearAuthorizationMatches(authorization, latest.state)) {
      return createProxyClearStaleResult(latest.state);
    }
    if (
      error.code === 'PROXY_NOT_CONTROLLABLE' &&
      !latest.proxyControl.error &&
      latest.proxyControl.canControl === false
    ) {
      return createProxyClearSuccess(
          authorization,
          latest.proxyControl,
          'deferred',
      );
    }
    return createProxyClearFailure(
        authorization,
        latest.proxyControl,
        error,
    );
  }

}

function reconcileDurableProxyClearIntent(candidateState = null) {

  if (candidateState && !ifStateHasDurableProxyClearIntent(candidateState)) {
    return Promise.resolve({
      ok: true,
      status: 'skipped',
      state: candidateState,
    });
  }
  return enqueuePacProxyOperation(async () => {
    const normalized = await normalizeInterruptedProxyClearIntent();
    if (!normalized.authorization) {
      return {
        ok: true,
        status: 'skipped',
        state: normalized.state,
      };
    }
    const result = await reconcileDurableProxyClearIntentForOperation(
        normalized.authorization,
    );
    return Object.assign({}, result, {
      state: await mv3State.loadState(),
    });
  });

}

async function downloadPacAndPersist(params = {}, workflow = null) {

  const currentWorkflow = workflow || await beginPacWorkflow();
  const state = await getFreshPacWorkflowState(currentWorkflow);
  if (!state) {
    return createPacApplyStaleResult();
  }
  const providerKey = params.providerKey === undefined ?
    state.currentPacProviderKey :
    params.providerKey;
  if (params.expectedSourceId !== undefined && (providerKey !== state.currentPacProviderKey ||
      params.expectedSourceId !== await updateSourceId(state))) return sourceChanged('manual');
  if (providerKey === 'antizapret-local') {
    const cache = state.localAntizapretCache;
    if (!cache || !cache.artifactRef || cache.providerKey !== providerKey) {
      return createPacDownloadFailure('ANTIZAPRET_LOCAL_FILE_REQUIRED', 'Import a trusted PAC file first.',
          {providerKey});
    }
    const nextState = await savePacWorkflowStatePatch(currentWorkflow, {pacCache: cache});
    return nextState ? {ok: true, status: 'already_cached', providerKey} : createPacApplyStaleResult();
  }
  if (!providerKey) {
    const failure = createPacDownloadFailure(
        'PROVIDER_NOT_SELECTED',
        'Select a PAC provider before downloading.',
    );
    const nextState = await savePacWorkflowStatePatch(currentWorkflow, {
      pacDownload: createPacDownloadState('error', {
        finishedAt: Date.now(),
        error: failure.error,
      }),
    });
    return nextState ? failure : createPacApplyStaleResult();
  }

  const provider = getProviderForState(state, providerKey);
  if (!provider) {
    const failure = createPacDownloadFailure(
        'PROVIDER_NOT_FOUND',
        'PAC provider was not found.',
        {providerKey},
    );
    const nextState = await savePacWorkflowStatePatch(currentWorkflow, {
      pacDownload: createPacDownloadState('error', {
        providerKey,
        finishedAt: Date.now(),
        error: failure.error,
      }),
    });
    return nextState ? failure : createPacApplyStaleResult();
  }

  const startedAt = Date.now();
  const downloadingState = await savePacWorkflowStatePatch(currentWorkflow, {
    pacDownload: createPacDownloadState('downloading', {
      providerKey,
      startedAt,
    }),
  });
  if (!downloadingState) {
    return createPacApplyStaleResult();
  }

  const providerDefinitionSha256 = await mv3Hash.sha256Hex(getProviderDefinition(provider));
  const sourceId = retrievalId(providerKey, provider, providerDefinitionSha256);
  const matchingCache = ifPacCacheMatchesProvider(
      state.pacCache, provider, providerDefinitionSha256);
  const cacheForHeaders = !params.force && matchingCache ? state.pacCache : null;
  const downloadOptions = {verifyCache: loadVerifiedRawPacArtifact};
  const sourceFloor = providerKey === 'Антицензорити' ?
    await getAnticensoritySourceFloor(state, currentWorkflow) : 0;
  if (sourceFloor) downloadOptions.minimumSourceUpdatedAt = sourceFloor;
  const deadlineAt = Date.now() + mv3PacDownload.FETCH_TIMEOUT_MS;
  let result = providerKey === 'antifilter' ?
    await mv3DomainProviderPac.download(false, params.force === true, provider.useRulistFallback,
        allowSavedRulist) :
    await mv3PacDownload.downloadPac(provider, cacheForHeaders, deadlineAt, downloadOptions);
  if (providerKey === 'antifilter' && result.ok && result.notModified &&
      matchingCache && state.pacCache.url === result.url &&
      state.pacCache.rawPacSha256 === result.sha256) {
    // The verified compact candidate and the PAC artifact are separate stores.
    // Rebuild a missing raw document locally instead of treating a list as PAC.
    const raw = await loadVerifiedRawPacArtifact(state.pacCache).catch(() => null);
    if (raw && raw.rawPacData === result.rawPacData) result.status = 'not_modified';
  }
  if (providerKey !== 'antifilter' && result.ok && result.status === 'not_modified') {
    let reusable = null;
    if (cacheForHeaders && result.providerKey === providerKey &&
        result.url === cacheForHeaders.url &&
        (cacheForHeaders.etag || cacheForHeaders.lastModified)) {
      try {
        reusable = await loadVerifiedRawPacArtifact(cacheForHeaders);
      } catch (_error) {
        // A conditional response is useful only if we can read its prior body.
      }
      if (!reusable) {
        if (!await getFreshPacWorkflowState(currentWorkflow)) return createPacApplyStaleResult();
        // A custom registration retries exactly the address that returned
        // 304. Only fixed sources continue to the remaining pinned mirrors.
        const urls = mv3Providers.isFixedPacKey(providerKey) ?
          provider.urls.slice(provider.urls.indexOf(cacheForHeaders.url)) : [cacheForHeaders.url];
        result = await mv3PacDownload.downloadPac(
            Object.assign({}, provider, {urls}), null, deadlineAt, downloadOptions);
      }
    }
    if (!reusable && result.ok && result.status === 'not_modified') {
      result = createPacDownloadFailure('PAC_CACHE_MISSING',
          'PAC server returned 304 without a reusable raw artifact.', {providerKey});
    }
  }
  if (result.ok && result.status === 'success' &&
      (result.providerKey !== providerKey ||
        !mv3Providers.acceptsSourceUrl(provider, result.url))) {
    result = createPacDownloadFailure('PAC_DOWNLOAD_FAILED',
        'Downloaded PAC does not match the selected source.', {providerKey});
  }
  const receivedDate = result.status === 'not_modified' ?
    mv3Providers.anticensorityCacheDate(cacheForHeaders) : result.sourceUpdatedAt;
  if (result.ok && sourceFloor && !(receivedDate >= sourceFloor)) {
    result = createPacDownloadFailure('PAC_SOURCE_OLDER',
        'The available routing data is older than the local copy.', {providerKey});
  }
  if (!result.ok && result.error && result.error.code === 'ANTIZAPRET_COOLDOWN') {
    // A local wait is not a failed fetch. Keep the last actual download result.
    const restored = await savePacWorkflowStatePatch(currentWorkflow,
        {pacDownload: state.pacDownload});
    return restored ? result : createPacApplyStaleResult();
  }
  const finishedAt = result.checkedAt || Date.now();
  if (!await getFreshPacWorkflowState(currentWorkflow)) {
    return createPacApplyStaleResult();
  }

  if (result.ok && result.status === 'success') {
    let rawArtifact;
    if (
      matchingCache &&
      state.pacCache.rawPacSha256 === result.sha256 &&
      state.pacCache.artifactRef
    ) {
      let cachedArtifact;
      try {
        cachedArtifact = await mv3PacArtifacts.getRawPacArtifact({
          providerKey: result.providerKey,
          sha256: result.sha256,
        });
      } catch (err) {
        cachedArtifact = null;
      }
      if (!await getFreshPacWorkflowState(currentWorkflow)) {
        return createPacApplyStaleResult();
      }
      if (
        cachedArtifact &&
        cachedArtifact.rawPacSha256 === result.sha256 &&
        cachedArtifact.rawPacData === result.rawPacData
      ) {
        rawArtifact = cachedArtifact;
      }
    }
    try {
      if (!rawArtifact) {
        if (!await getFreshPacWorkflowState(currentWorkflow)) {
          return createPacApplyStaleResult();
        }
        rawArtifact = await mv3PacArtifacts.putRawPacArtifact({
          providerKey: result.providerKey,
          url: result.url,
          rawPacData: result.rawPacData,
          rawPacSha256: result.sha256,
          fetchedAt: finishedAt,
          lastModified: result.lastModified,
          etag: result.etag,
          contentLength: result.contentLength,
        });
        if (!await getFreshPacWorkflowState(currentWorkflow)) {
          return createPacApplyStaleResult();
        }
      }
    } catch (error) {
      const storageFailure = mv3Storage.isQuotaError(error) ? mv3Storage.writeFailure('prepare', 'quota') : null;
      const failure = createPacDownloadFailure(
          storageFailure ? storageFailure.code : 'PAC_ARTIFACT_STORE_FAILED',
          storageFailure ? storageFailure.message : 'Failed to store raw PAC artifact.',
          {providerKey, details: storageFailure && storageFailure.details},
      );
      const nextState = await savePacWorkflowStatePatch(currentWorkflow, {
        pacDownload: createPacDownloadState(
            'error',
            Object.assign({}, result, {
              startedAt,
              finishedAt,
              error: failure.error,
            }),
        ),
      });
      if (!nextState) {
        return createPacApplyStaleResult();
      }
      return Object.assign({}, failure, {pacDownload: nextState.pacDownload});
    }

    const nextPacCache = createPacCacheFromDownload(
        result,
        rawArtifact,
        finishedAt,
        providerDefinitionSha256,
    );
    const successPatch = {
      pacCache: nextPacCache,
      pacDownload: createPacDownloadState(
          'success',
          Object.assign({}, result, {
            sourceId,
            startedAt: Math.min(startedAt, finishedAt),
            finishedAt,
          }),
      ),
      lastPacUpdateStamp: finishedAt,
    };
    const acceptedDate = mv3Providers.anticensorityCacheDate(nextPacCache);
    if (acceptedDate) successPatch.anticensoritySourceFloor = acceptedDate;
    if (!matchingCache) successPatch.cookedPacCache = null;
    const nextState = await savePacWorkflowStatePatch(currentWorkflow, successPatch);
    if (!nextState) {
      return createPacApplyStaleResult();
    }
    return {
      ok: true,
      status: 'success',
      checkedAt: result.checkedAt,
      pacDownload: nextState.pacDownload,
      pacCache: summarizePacCache(nextState.pacCache),
    };
  }

  if (result.ok && result.status === 'not_modified') {
    const nextState = await savePacWorkflowStatePatch(currentWorkflow, {
      pacDownload: createPacDownloadState(
          'not_modified',
          Object.assign({}, result, {
            sourceId,
            startedAt,
            finishedAt,
          }),
      ),
    });
    if (!nextState) {
      return createPacApplyStaleResult();
    }
    return {
      ok: true,
      status: 'not_modified',
      pacDownload: nextState.pacDownload,
      pacCache: summarizePacCache(nextState.pacCache),
    };
  }

  const errorDownload = createPacDownloadState(
      'error',
      Object.assign({}, result, {
        startedAt,
        finishedAt,
        error: result.error,
      }),
  );
  const nextState = await savePacWorkflowStatePatch(currentWorkflow, {
    pacDownload: errorDownload,
  });
  return nextState ? {
    ok: false,
    status: 'error',
    providerKey,
    httpStatus: nextState.pacDownload.httpStatus,
    error: nextState.pacDownload.error,
    pacDownload: nextState.pacDownload,
  } : createPacApplyStaleResult();

}

async function cookPacAndPersist(params = {}, workflow = null) {

  const currentWorkflow = workflow || await beginPacWorkflow();
  const state = await getFreshPacWorkflowState(currentWorkflow);
  if (!state) {
    return createPacApplyStaleResult();
  }
  const providerKey = params.providerKey === undefined ?
    state.currentPacProviderKey :
    params.providerKey;
  if (params.expectedSourceId !== undefined && (providerKey !== state.currentPacProviderKey ||
      params.expectedSourceId !== await updateSourceId(state))) return sourceChanged('manual');
  if (!providerKey) {
    const failure = createPacCookFailure(
        'PROVIDER_NOT_SELECTED',
        'Select a PAC provider before cooking.',
    );
    const nextState = await savePacWorkflowStatePatch(currentWorkflow, {
      pacCook: createPacCookState('error', {
        finishedAt: Date.now(),
        error: failure.error,
      }),
    });
    return nextState ? failure : createPacApplyStaleResult();
  }

  const provider = getProviderForState(state, providerKey);
  if (!provider) {
    const failure = createPacCookFailure(
        'PROVIDER_NOT_FOUND',
        'PAC provider was not found.',
        {providerKey},
    );
    const nextState = await savePacWorkflowStatePatch(currentWorkflow, {
      pacCook: createPacCookState('error', {
        providerKey,
        finishedAt: Date.now(),
        error: failure.error,
      }),
    });
    return nextState ? failure : createPacApplyStaleResult();
  }

  if (!state.pacCache.rawPacSha256) {
    const failure = createPacCookFailure(
        'PAC_CACHE_MISSING',
        'Download PAC before cooking.',
        {providerKey},
    );
    const nextState = await savePacWorkflowStatePatch(currentWorkflow, {
      pacCook: createPacCookState('error', {
        providerKey,
        finishedAt: Date.now(),
        error: failure.error,
      }),
    });
    return nextState ? failure : createPacApplyStaleResult();
  }

  const providerDefinitionSha256 = await mv3Hash.sha256Hex(getProviderDefinition(provider));
  if (!ifPacCacheMatchesProvider(state.pacCache, provider, providerDefinitionSha256)) {
    const failure = createPacCookFailure(
        'PAC_CACHE_MISSING',
        'Download PAC for the selected source before cooking.',
        {
          providerKey,
          sourceRawPacSha256: state.pacCache.rawPacSha256,
          details: {cachedProviderKey: state.pacCache.providerKey},
        },
    );
    const nextState = await savePacWorkflowStatePatch(currentWorkflow, {
      pacCook: createPacCookState('error', {
        providerKey,
        sourceRawPacSha256: state.pacCache.rawPacSha256,
        finishedAt: Date.now(),
        error: failure.error,
      }),
    });
    return nextState ? failure : createPacApplyStaleResult();
  }

  let rawArtifact;
  try {
    rawArtifact = await loadVerifiedRawPacArtifact(state.pacCache);
    if (!await getFreshPacWorkflowState(currentWorkflow)) {
      return createPacApplyStaleResult();
    }
  } catch (err) {
    const error = normalizeProxyError(
        err,
        'PAC_ARTIFACT_READ_FAILED',
        'Failed to read raw PAC artifact.',
    );
    const failure = createPacCookFailure(
        error.code,
        error.message,
        {
          providerKey,
          sourceRawPacSha256: state.pacCache.rawPacSha256,
          details: error.details,
        },
    );
    const nextState = await savePacWorkflowStatePatch(currentWorkflow, {
      pacCook: createPacCookState('error', {
        providerKey,
        sourceRawPacSha256: state.pacCache.rawPacSha256,
        finishedAt: Date.now(),
        error: failure.error,
      }),
    });
    return nextState ? failure : createPacApplyStaleResult();
  }

  if (!rawArtifact) {
    const failure = createPacCookFailure(
        'PAC_ARTIFACT_READ_FAILED',
        'Raw PAC artifact is missing or its hash does not match. Download PAC again.',
        {
          providerKey,
          sourceRawPacSha256: state.pacCache.rawPacSha256,
        },
    );
    const nextState = await savePacWorkflowStatePatch(currentWorkflow, {
      pacCook: createPacCookState('error', {
        providerKey,
        sourceRawPacSha256: state.pacCache.rawPacSha256,
        finishedAt: Date.now(),
        error: failure.error,
      }),
    });
    return nextState ? failure : createPacApplyStaleResult();
  }

  const pacModsSha256 = await mv3PacCook.hashPacMods(state.pacMods);
  if (!await getFreshPacWorkflowState(currentWorkflow)) {
    return createPacApplyStaleResult();
  }
  const cachedCook = state.cookedPacCache || {};
  if (
    cachedCook.providerKey === providerKey &&
    cachedCook.sourceRawPacSha256 === state.pacCache.rawPacSha256 &&
    cachedCook.pacModsSha256 === pacModsSha256 &&
    cachedCook.cookedPacSha256 &&
    cachedCook.artifactRef &&
    (state.pacCook.status === 'success' || providerKey === 'antifilter' && currentWorkflow.effective)
  ) {
    let cachedArtifact;
    try {
      cachedArtifact = await mv3PacArtifacts.getCookedPacArtifact({
        providerKey,
        sha256: cachedCook.cookedPacSha256,
      });
    } catch (err) {
      // Fall through and reconstruct the cooked artifact from durable raw PAC.
      cachedArtifact = null;
    }
    const latestState = await getFreshPacWorkflowState(currentWorkflow);
    if (!latestState) {
      return createPacApplyStaleResult();
    }
    if (
      cachedArtifact &&
      cachedArtifact.cookedPacData &&
      cachedArtifact.cookedPacSha256 === cachedCook.cookedPacSha256 &&
      cachedArtifact.sourceRawPacSha256 === state.pacCache.rawPacSha256 &&
      cachedArtifact.pacModsSha256 === pacModsSha256 &&
      (providerKey !== 'antifilter' ||
       cachedArtifact.artifactRef === cachedCook.artifactRef &&
       await mv3Hash.sha256Hex(cachedArtifact.cookedPacData) === cachedCook.cookedPacSha256)
    ) {
      return {
        ok: true,
        status: 'not_modified',
        pacCook: state.pacCook,
        cookedPacCache: await summarizeCookedPacCache(cachedCook),
        stale: await getCookedPacStaleness(latestState),
      };
    }
  }

  const startedAt = Date.now();
  const cookingState = await savePacWorkflowStatePatch(currentWorkflow, {
    pacCook: createPacCookState('cooking', {
      providerKey,
      sourceRawPacSha256: state.pacCache.rawPacSha256,
      pacModsSha256,
      startedAt,
    }),
  });
  if (!cookingState) {
    return createPacApplyStaleResult();
  }

  const result = await mv3PacCook.cookPac({
    rawPacData: rawArtifact.rawPacData,
    pacMods: state.pacMods,
    pacModsSha256,
    provider,
    sourceRawPacSha256: state.pacCache.rawPacSha256,
  });
  const finishedAt = Date.now();
  if (!await getFreshPacWorkflowState(currentWorkflow)) {
    return createPacApplyStaleResult();
  }

  if (result.ok) {
    let cookedArtifact;
    try {
      cookedArtifact = await mv3PacArtifacts.putCookedPacArtifact({
        providerKey: result.providerKey,
        cookedPacData: result.cookedPacData,
        cookedPacSha256: result.cookedPacSha256,
        sourceRawPacSha256: result.sourceRawPacSha256,
        pacModsSha256: result.pacModsSha256,
        cookedAt: finishedAt,
        warnings: result.warnings,
        cookedPacSize: result.cookedContentLength,
      });
      if (!await getFreshPacWorkflowState(currentWorkflow)) {
        return createPacApplyStaleResult();
      }
    } catch (err) {
      const error = normalizeProxyError(
          mv3Storage.isQuotaError(err) ? mv3Storage.writeFailure('prepare', 'quota') : err,
          'PAC_ARTIFACT_STORE_FAILED',
          'Failed to store cooked PAC artifact.',
      );
      const nextState = await savePacWorkflowStatePatch(currentWorkflow, {
        pacCook: createPacCookState(
            'error',
            Object.assign({}, result, {
              startedAt,
              finishedAt,
              error,
            }),
        ),
      });
      if (!nextState) {
        return createPacApplyStaleResult();
      }
      return Object.assign(
          createPacCookFailure(error.code, error.message, {
            providerKey,
            sourceRawPacSha256: result.sourceRawPacSha256,
            details: error.details,
            warnings: result.warnings,
          }),
          {pacCook: nextState.pacCook},
      );
    }

    const nextCookedPacCache = createCookedPacCacheFromCook(
        result,
        cookedArtifact,
        finishedAt,
    );
    const nextState = await savePacWorkflowStatePatch(currentWorkflow, {
      cookedPacCache: nextCookedPacCache,
      pacCook: createPacCookState('success', Object.assign({}, result, {
        startedAt,
        finishedAt,
      })),
    });
    if (!nextState) {
      return createPacApplyStaleResult();
    }
    return {
      ok: true,
      status: 'success',
      pacCook: nextState.pacCook,
      cookedPacCache: await summarizeCookedPacCache(nextState.cookedPacCache),
      stale: await getCookedPacStaleness(nextState),
    };
  }

  const nextState = await savePacWorkflowStatePatch(currentWorkflow, {
    pacCook: createPacCookState(
        'error',
        Object.assign({}, result, {
          startedAt,
          finishedAt,
          error: result.error,
        }),
    ),
  });
  return nextState ? Object.assign({}, result, {
    pacCook: nextState.pacCook,
  }) : createPacApplyStaleResult();

}
