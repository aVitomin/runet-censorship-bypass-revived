'use strict';
/* global globalThis, module, require */

(function publishFirefoxOptions(root, factory) {

  const runtime = typeof module === 'object' && module.exports ?
    require('../shared/ui-runtime') : root.rucbFirefoxUi;
  const data = typeof module === 'object' && module.exports ?
    require('../../../shared/routing-data-status') : root.rucbRoutingDataStatus;
  const profiles = typeof module === 'object' && module.exports ?
    require('../../../shared/rule-policy') : root.rcbRulePolicy;
  const format = typeof module === 'object' && module.exports ?
    require('../../../shared/configuration-transfer') : root.rucbConfigurationTransfer;
  const api = factory(runtime, data, profiles, format);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
    return;
  }
  root.rucbFirefoxOptions = api;
  root.document.addEventListener('DOMContentLoaded', () => {
    api.mount(root.document, root.browser);
  });

})(typeof globalThis === 'object' ? globalThis : this, function(Ui, DataStatus, Policy, Format) {

  const SETTINGS_KEYS = Object.freeze([
    'flags', 'localTor', 'ownProxies', 'rules', 'schemaVersion', 'source',
    'torBrowser', 'warp',
  ]);
  const RULE_KEYS = Object.freeze(['direct', 'proxy', 'whitelist']);
  const FLAG_KEYS = Object.freeze([
    'noDirect', 'ownProxiesOnlyForOwnSites', 'replaceDirectWithProxy',
    'useProviderProxies',
  ]);
  const CANDIDATE_KEYS = Object.freeze([
    'failoverTimeoutSeconds', 'host', 'port', 'proxyDNS', 'type',
  ]);
  const OWN_PROXY_KEYS = Object.freeze(CANDIDATE_KEYS.concat([
    'credentials', 'enabled', 'id', 'useAsDirectReplacement',
  ]));
  const SCOPED_PROXY_KEYS = Object.freeze(CANDIDATE_KEYS.concat([
    'useAsDirectReplacement', 'useForOnion', 'useForProxyRules',
  ]));
  const WARP_KEYS = Object.freeze([
    'candidates', 'useAsDirectReplacement', 'useForProxyRules',
  ]);
  const WARP_CANDIDATE_KEYS = Object.freeze(CANDIDATE_KEYS.concat(['id']));
  const CANDIDATE_TYPES = Object.freeze([
    'HTTP', 'HTTPS', 'SOCKS4', 'SOCKS5',
  ]);
  const CONFLICT_CODES = new Set([
    'SETTINGS_REVISION_CONFLICT',
    'STALE_REVISION',
  ]);
  const SETUP_SOURCES = Object.freeze([
    ['antizapret-local', 'optionsAntizapretLocalSource', 'optionsAntizapretLocalHelp', 'setupListHelp'],
    ['anticensority', 'optionsAnticensoritySource', 'quickStartAnticensority'],
    ['antifilter', 'antifilterSourceLabel', 'setupAntifilterHelp'],
    ['manual', 'setupTaskManual', 'setupManualHelp'],
  ]);
  const NAV_ITEMS = Object.freeze([
    ['overview', 'optionsNavOverview'],
    ['automatic-routing', 'optionsNavAutomaticRouting'],
    ['site-rules', 'optionsNavSiteRules'],
    ['proxy-connections', 'optionsNavProxyConnections'],
    ['maintenance', 'optionsNavMaintenance'],
    ['import-export', 'transferTitle'],
    ['advanced', 'optionsNavAdvanced'],
    ['about', 'optionsNavAbout'],
  ]);
  const UPDATE_STATUS_KEYS = Object.freeze([
    'providerKey',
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
  const UPDATE_STATUSES = Object.freeze([
    'CHECK_FAILED', 'CHECKING', 'IDLE', 'NOT_CONFIGURED', 'UPDATED',
    'UPDATE_AVAILABLE', 'UP_TO_DATE',
  ]);
  const UPDATE_ERROR_CATEGORIES = Object.freeze([
    'AUTHENTICATION_FAILED', 'CAPACITY_EXCEEDED', 'DATASET_REJECTED', 'NETWORK_FAILED',
    'OLDER', 'STALE', 'BACKUP_FAILED', 'BACKUP_DISABLED',
    'ROLLBACK_REJECTED', 'SEQUENCE_CONFLICT', 'STORAGE_FAILED',
    'TRUST_NOT_CONFIGURED', 'UPDATE_INTERRUPTED', 'UPDATE_REJECTED',
  ]);
  const PUBLIC_DATASET_VERSION_PATTERN =
    /^[a-z0-9](?:[a-z0-9._-]{0,63})$/;

  function validCandidateFields(value, expected, requiresId = false) {

    return Ui.hasExactKeys(value, expected) &&
      CANDIDATE_TYPES.includes(value.type) &&
      typeof value.host === 'string' && Boolean(value.host.trim()) &&
      Number.isSafeInteger(value.port) && value.port >= 1 &&
      value.port <= 65535 && typeof value.proxyDNS === 'boolean' &&
      (value.failoverTimeoutSeconds === null ||
        (Number.isSafeInteger(value.failoverTimeoutSeconds) &&
          value.failoverTimeoutSeconds >= 1)) &&
      (!requiresId ||
        (typeof value.id === 'string' && Boolean(value.id.trim())));

  }

  function validRedactedSettings(value) {

    const optional = ['useProxyRulesForAntifilter', 'useRulistFallback'];
    const flagKeys = FLAG_KEYS.concat(optional.filter((key) =>
      value && value.flags && Object.prototype.hasOwnProperty.call(value.flags, key)));
    const settingsKeys = value && Object.prototype.hasOwnProperty.call(value, 'rulePolicy') ?
      SETTINGS_KEYS.concat('rulePolicy') : SETTINGS_KEYS;
    if (!Ui.hasExactKeys(value, settingsKeys) ||
        value.schemaVersion !== 1 ||
        !['anticensority', 'manual', 'antifilter', 'antizapret-local'].includes(value.source) ||
        !Ui.hasExactKeys(value.rules, RULE_KEYS) ||
        RULE_KEYS.some((key) => !Array.isArray(value.rules[key]) ||
          value.rules[key].some((rule) => typeof rule !== 'string')) ||
        !Ui.hasExactKeys(value.flags, flagKeys) ||
        flagKeys.some((key) => typeof value.flags[key] !== 'boolean') ||
        !Array.isArray(value.ownProxies) ||
        !validCandidateFields(
            value.localTor, SCOPED_PROXY_KEYS,
        ) ||
        !validCandidateFields(
            value.torBrowser, SCOPED_PROXY_KEYS,
        ) ||
        !Ui.hasExactKeys(value.warp, WARP_KEYS) ||
        !Array.isArray(value.warp.candidates) ||
        typeof value.warp.useAsDirectReplacement !== 'boolean' ||
        typeof value.warp.useForProxyRules !== 'boolean') {
      return false;
    }
    for (const proxy of value.ownProxies) {
      if (!validCandidateFields(proxy, OWN_PROXY_KEYS, true) ||
          typeof proxy.enabled !== 'boolean' ||
          typeof proxy.useAsDirectReplacement !== 'boolean' ||
          !proxy.credentials || typeof proxy.credentials !== 'object' ||
          Array.isArray(proxy.credentials)) {
        return false;
      }
      const credentialKeys = ['NONE', 'MISSING'].includes(proxy.credentials.mode) ? ['mode'] :
        proxy.credentials.mode === 'KEEP' ? ['mode', 'username'] : [];
      if (!credentialKeys.length ||
          !Ui.hasExactKeys(proxy.credentials, credentialKeys) ||
          (proxy.credentials.mode === 'KEEP' &&
            typeof proxy.credentials.username !== 'string')) {
        return false;
      }
    }
    if (value.warp.candidates.some((candidate) =>
      !validCandidateFields(candidate, WARP_CANDIDATE_KEYS, true))) {
      return false;
    }
    for (const scoped of [value.localTor, value.torBrowser]) {
      if (typeof scoped.useAsDirectReplacement !== 'boolean' ||
          typeof scoped.useForOnion !== 'boolean' ||
          typeof scoped.useForProxyRules !== 'boolean') {
        return false;
      }
    }
    if (settingsKeys !== SETTINGS_KEYS) {
      try {
        Policy.canonical('firefox', value);
      } catch (_error) {
        return false;
      }
    }
    return true;

  }

  function validateSettingsResult(value) {

    if (!Ui.hasExactKeys(value, ['revision', 'settings']) ||
        !Number.isSafeInteger(value.revision) || value.revision < 0 ||
        !validRedactedSettings(value.settings)) {
      throw Ui.rpcError('UI_RPC_FAILED');
    }
    return Object.freeze({
      revision: value.revision,
      settings: Ui.clone(value.settings),
    });

  }

  function publicVersion(version, providerKey) {
    return version === null || typeof version === 'string' &&
      (PUBLIC_DATASET_VERSION_PATTERN.test(version) ||
      providerKey === 'antifilter' && /^source-\d{17}-[0-9a-f]{64}$/.test(version));
  }

  function validateProviderUpdateStatus(value) {

    if (!Ui.hasExactKeys(value, UPDATE_STATUS_KEYS) ||
        !['anticensority', 'antifilter'].includes(value.providerKey) ||
        value.schemaVersion !== 1 ||
        typeof value.trustConfigured !== 'boolean' ||
        typeof value.updateConfigured !== 'boolean' ||
        !['NONE', 'HTTPS', 'SIGNED'].includes(value.updateChannel) ||
        value.trustConfigured !== (value.updateChannel === 'SIGNED') ||
        value.updateConfigured !== (value.updateChannel !== 'NONE') ||
        typeof value.automaticChecksEnabled !== 'boolean' ||
        !UPDATE_STATUSES.includes(value.status) ||
        typeof value.updateAvailable !== 'boolean' ||
        (value.sourceUpdatedAt !== null &&
          (!Number.isSafeInteger(value.sourceUpdatedAt) || value.sourceUpdatedAt < 1)) ||
        !publicVersion(value.currentDatasetVersion, value.providerKey) ||
        !publicVersion(value.stagedDatasetVersion, value.providerKey) ||
        (value.lastCheckAt !== null &&
          (!Number.isSafeInteger(value.lastCheckAt) ||
            value.lastCheckAt < 1)) ||
        (value.lastSuccessfulCheckAt !== null &&
          (!Number.isSafeInteger(value.lastSuccessfulCheckAt) ||
            value.lastSuccessfulCheckAt < 1)) ||
        typeof value.lastCheckStatus !== 'string' ||
        (value.errorCategory !== null &&
          !UPDATE_ERROR_CATEGORIES.includes(value.errorCategory))) {
      throw Ui.rpcError('UI_RPC_FAILED');
    }
    return Object.freeze(Ui.clone(value));

  }

  function editableFromCapabilities(value) {

    const capabilities = Ui.validateCapabilities(value);
    return capabilities.runtimeState === 'READY' ||
      capabilities.durableIntent === 'OFF' &&
      capabilities.runtimeState === 'OFF' && capabilities.recoveryStatus === 'OFF';

  }

  function showFirstRun(state, visibilityOverride = null) {

    if (visibilityOverride !== null) return visibilityOverride;
    if (state.errorCode === 'SAVED_REVISION_CHANGED') return false;

    const {configuration, revision} = state;
    return revision === 0 && configuration && !configuration.active &&
      !configuration.effectiveId && configuration.savedRevision === 0;

  }

  function applyBlockReason(state) {

    const {capabilities, configuration} = state;
    if (state.pending || configuration.applying) return 'setupWaiting';
    if (state.readFailed) return 'optionsReadFailed';
    if (state.stale) return 'unifiedConflict';
    if (state.dirty) return 'unifiedSaveFirst';
    if (capabilities.privateWindowAccess === 'DENIED') return 'popupErrorPrivateAccess';
    if (capabilities.privateWindowAccess !== 'GRANTED') return 'popupErrorPrivateAccessCheck';
    if (!state.editable || configuration.blocked || !capabilities.activationSupported) {
      const reason = firstRunBlockReason(state);
      return reason === 'setupBlocked' ? 'unifiedUnproven' : reason;
    }
    if (state.settings.source === 'manual' || capabilities.providerDatasetAvailable) return null;
    if (state.settings.source === 'antifilter') return 'antifilterPreparationRequired';
    if (state.settings.source === 'antizapret-local') return 'antizapretPreparationRequired';
    return 'setupRepairSource';

  }

  function canApplySaved(state) {

    return !applyBlockReason(state);

  }

  function proxyRequirement(setup) {

    if (!setup.proxyCandidateCount || setup.proxyCandidateCount > 32) return 'connections';
    if (!setup.sourceEnabled) return 'enableSource';
    if (setup.source === 'antifilter' && !setup.antifilterConsent) return 'consent';
    return null;

  }

  function sourceErrorStage(code, setup) {

    // The background decides whether Save is allowed. Only explain a rejection
    // for the source that is still selected in the form.
    if (setup.source === 'antifilter') {
      if (code === 'ANTIFILTER_PREPARATION_REQUIRED') return 'prepare';
      if (code === 'ANTIFILTER_PROXY_REQUIRED') return proxyRequirement(setup);
    }
    if (setup.source === 'antizapret-local') {
      if (code === 'ANTIZAPRET_PREPARATION_REQUIRED') return 'prepareAntizapret';
      if (code === 'ANTIZAPRET_PROXY_REQUIRED') return proxyRequirement(setup);
    }
    return null;

  }

  function firstRunReview(state, setup) {

    const {capabilities, configuration} = state;
    if (state.pending || configuration.applying) return 'waiting';
    if (state.readFailed) return 'reload';
    if (capabilities.privateWindowAccess !== 'GRANTED') return 'permission';
    if (!state.editable || configuration.blocked || !capabilities.activationSupported) return 'reload';
    if (state.stale) return 'conflict';
    if (setup.source === 'antifilter' || setup.source === 'antizapret-local') {
      if (setup.source === 'antifilter' && !setup.antifilterPrepared) return 'prepare';
      if (setup.source === 'antizapret-local' && !setup.antizapretPrepared) return 'prepareAntizapret';
      const requirement = proxyRequirement(setup);
      if (requirement) return requirement;
    }
    if (setup.source === 'anticensority' && !setup.sourceEnabled) return 'enableSource';
    if (setup.source === 'anticensority' && !setup.localServiceReady) return 'localService';
    if (state.dirty) return 'save';
    if (configuration.active && !configuration.pending) return 'verify';
    if (!canApplySaved(state)) return 'repairSource';
    return !configuration.active && !configuration.effectiveId &&
      needsRuleConnection(state.settings) ? 'ruleConnection' : 'apply';

  }

  function needsRuleConnection(settings) {

    return settings.rules.proxy.some((pattern) => pattern !== '*') &&
      !Policy.catalog('firefox', settings).length;

  }

  function firstRunBlockReason(state) {

    if (state.readFailed) return 'optionsReadFailed';
    const {capabilities, configuration, operational} = state;
    const controlLevel = operational && operational.diagnostics.controlLevel;
    const reason = configuration.reason || capabilities.recoveryFailureCode ||
      capabilities.recoveryStatus;
    if (['not_controllable', 'controlled_by_other_extensions'].includes(controlLevel) ||
        ['CONTROL_LOSS', 'BLOCKED_CONTROL_LOSS'].includes(reason)) {
      return 'unifiedControlLost';
    }
    if (!capabilities.activationSupported) return 'setupActivationUnavailable';
    if (capabilities.runtimeState === 'INITIALIZING') return 'popupStateInitializing';
    if (String(reason).includes('DATASET')) return 'popupErrorDataset';
    return 'setupBlocked';

  }

  function parseRuleLines(value) {

    return String(value || '').split(/\r?\n/g)
        .map((line) => line.trim())
        .filter(Boolean);

  }

  // A presentation adapter only: keep bucket order, overlaps, and legacy
  // patterns intact. In particular, an allowlist entry is not an Auto override.
  function ruleRowsFromRules(rules, policy) {

    const bindings = new Set((policy && policy.assignments || []).map((row) => row.pattern));
    return RULE_KEYS.flatMap((bucket) => rules[bucket].map((pattern) => {
      const item = {
        route: bucket === 'whitelist' ? 'WHITELIST' : bucket.toUpperCase(),
        scope: pattern.startsWith('*.') ? 'DOMAIN' : pattern.includes('*') ? 'PATTERN' : 'HOST',
        host: pattern.startsWith('*.') ? pattern.slice(2) : pattern,
      };
      if (bucket === 'proxy' && bindings.has(pattern)) item.boundPattern = pattern;
      return item;
    }));

  }

  function withRuleEdits(settings, rows, originals = []) {

    const renamed = new Map(originals.filter((row) => row.boundPattern)
        .map((row) => [row.boundPattern, null]));
    for (const row of rows) {
      if (row.boundPattern) {
        const name = row.scope === 'DOMAIN' ? '*.' + row.host : row.host;
        renamed.set(row.boundPattern, row.route === 'PROXY' ? name : null);
      }
    }
    const next = Object.assign({}, settings, {rules: rulesFromRuleRows(rows)});
    return Policy.prune('firefox', next, renamed);

  }

  function rulesFromRuleRows(rows) {

    const rules = {direct: [], proxy: [], whitelist: []};
    for (const row of rows) {
      if (!['AUTO', 'DIRECT', 'PROXY', 'WHITELIST'].includes(row.route) ||
          !['HOST', 'DOMAIN', 'PATTERN'].includes(row.scope) || typeof row.host !== 'string') {
        throw Ui.rpcError('UI_VALIDATION_FAILED');
      }
      if (row.route === 'AUTO') continue;
      const pattern = row.scope === 'DOMAIN' ? `*.${row.host}` : row.host;
      rules[row.route.toLowerCase()].push(pattern);
    }
    return rules;

  }

  function rulePattern(row) {

    return (row.scope === 'DOMAIN' ? '*.' : '') + row.host;

  }

  function normalizeRuleRow(row) {

    const pattern = Format.rulePattern(rulePattern(row));
    if (row.scope === 'HOST' && pattern.startsWith('*') ||
        row.scope === 'DOMAIN' && !pattern.startsWith('*.') ||
        row.scope === 'PATTERN' && !pattern.startsWith('*')) throw Ui.rpcError('UI_VALIDATION_FAILED');
    return Object.assign({}, row, {host: row.scope === 'DOMAIN' ? pattern.slice(2) : pattern});

  }

  function editedRuleRows(rows, originals) {

    const originalRows = new Set(originals);
    const changed = new Set();
    rows.forEach((row, i) => {
      const prior = row.original || row;
      if (!originalRows.has(prior) || row.host !== prior.host ||
          row.route !== prior.route || row.scope !== prior.scope) changed.add(i);
    });
    const issue = ruleIssue(rows, changed);
    return issue ? {issue} : {rows: rows.map((row, i) =>
      changed.has(i) && row.route !== 'AUTO' ? normalizeRuleRow(row) : row)};

  }

  function ruleIssue(rows, changed) {

    const seen = new Map();
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (row.route === 'AUTO') continue;
      let pattern;
      try {
        pattern = rulePattern(normalizeRuleRow(row));
      } catch (_error) {
        if (changed.has(i)) return {index: i, message: 'rulesInvalidHost'};
        continue;
      }
      const key = row.route + ':' + pattern;
      const first = seen.get(key);
      if (first !== undefined && (changed.has(first) || changed.has(i))) {
        return {index: changed.has(first) ? first : i, message: 'rulesDuplicate'};
      }
      seen.set(key, i);
    }
    return null;

  }

  function credentialPayload(existing, action, username, password) {

    if (['NONE', 'MISSING'].includes(action)) {
      return {mode: action};
    }
    if (action === 'KEEP' && existing && existing.mode === 'KEEP') {
      return {mode: 'KEEP', username: String(username)};
    }
    if (action === 'SET') {
      return {
        mode: 'SET',
        username: String(username),
        password: String(password),
      };
    }
    throw Ui.rpcError('UI_VALIDATION_FAILED');

  }

  function newOwnProxy(id) {

    return {
      id, type: 'HTTPS', host: '', port: '', proxyDNS: false, failoverTimeoutSeconds: null,
      enabled: true, useAsDirectReplacement: false, credentials: {mode: 'NONE'},
    };

  }

  function validateCandidate(value, requiresId = false) {

    if (!value || typeof value !== 'object' ||
        !CANDIDATE_TYPES.includes(value.type) ||
        typeof value.host !== 'string' || !value.host.trim() ||
        !Number.isSafeInteger(value.port) || value.port < 1 ||
        value.port > 65535 || typeof value.proxyDNS !== 'boolean' ||
        (value.failoverTimeoutSeconds !== null &&
          (!Number.isSafeInteger(value.failoverTimeoutSeconds) ||
            value.failoverTimeoutSeconds < 1)) ||
        (requiresId && (typeof value.id !== 'string' || !value.id.trim()))) {
      throw Ui.rpcError('UI_VALIDATION_FAILED');
    }
    return value;

  }

  function createController(options = {}) {

    const rpc = options.rpc;
    const changed = typeof options.changed === 'function' ?
      options.changed : () => {};
    if (!rpc || typeof rpc.call !== 'function') {
      throw Ui.rpcError('UI_RPC_FAILED');
    }
    const state = {
      capabilities: null,
      editable: false,
      errorCode: null,
      notice: null,
      operational: null,
      pending: false,
      providerUpdate: null,
      providerOperation: null,
      providerOperationFailed: false,
      revision: null,
      settings: null,
      configuration: null,
      activeSource: null,
      savedSource: null,
      readFailed: false,
      dirty: false,
      stale: false,
      applying: false,
    };

    let refreshRequested = false;

    function finish() {

      state.pending = false;
      emit();
      if (refreshRequested) void load(true);

    }

    function refresh() {

      refreshRequested = true;
      return load(true);

    }

    function snapshot() {

      return Object.freeze(Object.assign({}, state));

    }

    function emit() {

      changed(snapshot());

    }

    function unconfirmed(code) {

      state.readFailed = true;
      state.activeSource = null;
      state.notice = null;
      state.errorCode = code;
      state.providerOperationFailed = false;

    }

    async function loadNow() {

      // Every caller, including Save and Apply, needs the latest complete
      // read before announcing an outcome. Coalesce invalidations in flight.
      let result;
      do {
        refreshRequested = false;
        result = await rpc.call({type: 'firefox.options.get'});
      } while (refreshRequested);
      if (!Ui.hasExactKeys(result, ['capabilities', 'settings', 'operational',
        'providerUpdate', 'configuration', 'activeSource']) ||
        (result.activeSource !== null &&
          !SETUP_SOURCES.some(([key]) => key === result.activeSource))) {
        throw Ui.rpcError('UI_RPC_FAILED');
      }
      const capabilities = Ui.validateCapabilities(result.capabilities);
      const settings = validateSettingsResult(result.settings);
      const operational = Ui.validateOperationalStatus(result.operational);
      const providerUpdate = validateProviderUpdateStatus(result.providerUpdate);
      const configuration = Ui.validateConfiguration(result.configuration);
      if (configuration.active && !result.activeSource) throw Ui.rpcError('UI_RPC_FAILED');
      if (state.readFailed) state.errorCode = null;
      state.readFailed = false;
      const previous = state.configuration;
      if (previous && (previous.savedRevision !== configuration.savedRevision ||
          previous.effectiveId !== configuration.effectiveId ||
          previous.active !== configuration.active ||
          previous.blocked !== configuration.blocked)) state.notice = null;
      state.capabilities = capabilities;
      state.editable = editableFromCapabilities(capabilities);
      state.operational = operational;
      if (state.providerOperationFailed && state.providerUpdate &&
          state.providerUpdate.providerKey !== providerUpdate.providerKey) {
        state.providerOperationFailed = false;
        state.errorCode = 'PROVIDER_TARGET_CHANGED';
      }
      state.providerUpdate = providerUpdate;
      state.configuration = configuration;
      state.activeSource = configuration.active ? result.activeSource : null;
      state.savedSource = settings.settings.source;
      if (state.dirty) {
        state.stale = state.revision !== settings.revision;
      } else {
        state.revision = settings.revision;
        state.settings = settings.settings;
        state.stale = false;
      }

    }

    async function load(statusOnly = false) {

      if (state.pending) {
        return false;
      }
      // A failed read cannot resolve whether the preceding Save committed.
      const saveError = state.errorCode === 'SAVE_UNCONFIRMED' ? state.errorCode : null;
      state.pending = true;
      if (!statusOnly) {
        state.providerOperationFailed = false;
        state.errorCode = saveError;
        state.notice = null;
      }
      emit();
      try {
        await loadNow();
        return true;
      } catch (error) {
        unconfirmed(saveError || Ui.safeErrorCode(error));
        return false;
      } finally {
        finish();
      }

    }

    async function checkPrivateAccess() {

      if (state.pending) {
        return false;
      }
      state.pending = true;
      state.providerOperationFailed = false;
      state.errorCode = null;
      emit();
      try {
        const capabilities = Ui.validateCapabilities(await rpc.call({
          type: 'firefox.capabilities.get',
        }));
        state.capabilities = capabilities;
        state.editable = editableFromCapabilities(capabilities);
        const configuration = Ui.validateConfiguration(await rpc.call({type: 'firefox.configuration.get'}));
        if (state.readFailed || configuration.savedRevision !== state.configuration.savedRevision ||
            configuration.active && (!state.activeSource ||
              configuration.effectiveId !== state.configuration.effectiveId)) {
          await loadNow();
        } else {
          state.configuration = configuration;
          if (!configuration.active) state.activeSource = null;
        }
        return true;
      } catch (error) {
        state.errorCode = Ui.safeErrorCode(error);
        return false;
      } finally {
        finish();
      }

    }

    async function save(nextSettings, listRevision) {

      const batch = listRevision !== undefined;
      if (state.pending || batch && (state.dirty || listRevision !== state.revision)) {
        return false;
      }
      state.providerOperationFailed = false;
      if (state.stale) {
        state.notice = 'REVISION_CONFLICT';
        emit();
        return false;
      }
      if (state.readFailed) return false;
      if (!state.editable || state.revision === null) {
        state.errorCode = 'SETTINGS_READ_ONLY';
        emit();
        return false;
      }
      state.pending = true;
      state.errorCode = null;
      state.notice = null;
      emit();
      try {
        const replaced = validateSettingsResult(await rpc.call({
          type: 'firefox.settings.replace',
          expectedRevision: state.revision,
          settings: nextSettings,
        }));
        state.revision = replaced.revision;
        state.settings = replaced.settings;
        state.dirty = false;
        state.stale = false;
        try {
          await loadNow();
        } catch (_reloadError) {
          unconfirmed('SAVE_UNCONFIRMED');
          return false;
        }
        if (state.revision !== replaced.revision) {
          state.errorCode = 'SAVED_REVISION_CHANGED';
          return false;
        }
        state.notice = 'SAVED';
        return true;
      } catch (error) {
        const code = Ui.safeErrorCode(error);
        if (code === 'SETTINGS_TRANSACTION_INCOMPLETE') {
          unconfirmed(batch ? code : 'SAVE_UNCONFIRMED');
        } else if (CONFLICT_CODES.has(code)) {
          // A separate list dialog keeps its own text and can safely reload the clean form.
          state.dirty = state.stale = !batch;
          try {
            await loadNow();
            if (!batch) state.notice = 'REVISION_CONFLICT';
          } catch (_reloadError) {
            state.errorCode = 'UI_RPC_FAILED';
          }
        } else {
          state.notice = 'SAVE_FAILED';
          state.errorCode = code;
        }
        return false;
      } finally {
        finish();
      }

    }

    async function runAndRead(message) {

      let result;
      try {
        result = await rpc.call(message);
      } catch (error) {
        state.errorCode = Ui.safeErrorCode(error);
      }
      try {
        await loadNow();
      } catch (error) {
        if (state.errorCode) throw error;
        // A successful mutation can outlive its first readback. Retry only the read.
        await loadNow();
      }
      return result;

    }

    async function applySaved() {

      if (state.revision === null || !canApplySaved(state)) return false;
      const requestedRevision = state.revision;
      state.pending = true;
      state.providerOperationFailed = false;
      state.errorCode = null;
      state.notice = null;
      const {effectiveId: previousId, active: wasActive} = state.configuration;
      state.applying = true;
      emit();
      try {
        await runAndRead({
          type: 'firefox.activation.apply', expectedRevision: requestedRevision,
          expectedEffectiveId: previousId,
        });
        const current = state.configuration;
        if (current.savedRevision !== requestedRevision || state.revision !== requestedRevision) {
          state.errorCode = 'SAVED_REVISION_CHANGED';
          return false;
        }
        if (state.errorCode) {
          if (state.errorCode !== 'SAVED_REVISION_CHANGED') {
            state.notice = wasActive && previousId && current.active && !current.blocked &&
              !current.applying && current.effectiveId === previousId ? 'APPLY_FAILED_SAFE' : 'APPLY_FAILED';
          }
          return false;
        }
        if (!current.active || !current.effectiveId || current.pending ||
            current.blocked || current.applying || !state.activeSource) {
          state.errorCode = 'APPLY_UNCONFIRMED';
          return false;
        }
        state.notice = 'APPLIED';
        return true;
      } catch (_reloadError) {
        unconfirmed('APPLY_UNCONFIRMED');
        return false;
      } finally {
        state.applying = false;
        finish();
      }

    }

    async function checkHealth() {

      if (state.pending) {
        return false;
      }
      state.pending = true;
      state.providerOperationFailed = false;
      state.errorCode = null;
      state.notice = null;
      emit();
      try {
        const health = Ui.validateHealth(await rpc.call({
          type: 'firefox.health.check',
        }));
        await loadNow();
        state.notice = `HEALTH_${health.status}`;
        return true;
      } catch (error) {
        state.errorCode = Ui.safeErrorCode(error);
        return false;
      } finally {
        finish();
      }

    }

    async function providerUpdateAction(type, notice, useRulistFallback = false, expected) {

      if (state.pending) {
        return false;
      }
      const provider = state.providerUpdate && state.providerUpdate.providerKey;
      if (expected && expected !== provider) {
        state.errorCode = 'PROVIDER_TARGET_CHANGED';
        state.providerOperationFailed = false;
        state.notice = null;
        emit();
        return false;
      }
      state.pending = true;
      state.providerOperation = notice === 'UPDATE_INSTALLED' ? 'APPLYING' : 'CHECKING';
      state.providerOperationFailed = false;
      state.errorCode = null;
      state.notice = null;
      emit();
      try {
        const request = useRulistFallback ? {type, useRulistFallback: true} : {type};
        if (notice !== 'ANTIFILTER_PREPARED' && provider) request.expectedProviderKey = provider;
        const result = await runAndRead(request);
        if (state.errorCode === 'PROVIDER_TARGET_CHANGED' ||
            notice !== 'ANTIFILTER_PREPARED' && provider && provider !== state.providerUpdate.providerKey) {
          state.errorCode = 'PROVIDER_TARGET_CHANGED';
          return false;
        }
        if (state.errorCode) {
          state.providerOperationFailed = true;
          return false;
        }
        if (notice === 'ANTIFILTER_PREPARED') {
          state.notice = result && result.fallback === true ? 'RULIST_PREPARED' : notice;
        } else {
          const outcome = result && result.status;
          state.notice = outcome === 'INSTALLED' ? 'UPDATE_INSTALLED' :
            outcome === 'DEFERRED' ? 'UPDATE_DEFERRED' :
              outcome === 'UNCHANGED' ? 'UPDATE_UNCHANGED' : 'UPDATE_CHECKED';
        }
        return true;
      } catch (_statusError) {
        unconfirmed('UPDATE_UNCONFIRMED');
        return false;
      } finally {
        state.providerOperation = null;
        finish();
      }

    }

    function checkProviderUpdate(expected) {

      return providerUpdateAction(
          'firefox.provider.update.check',
          'UPDATE_CHECKED', false, expected,
      );

    }

    function installProviderUpdate(expected) {

      if (!state.editable || !state.providerUpdate || !state.providerUpdate.updateConfigured) {
        state.providerOperationFailed = false;
        state.errorCode = 'SETTINGS_READ_ONLY';
        emit();
        return Promise.resolve(false);
      }
      return providerUpdateAction(
          'firefox.provider.update.install',
          'UPDATE_INSTALLED', false, expected,
      );

    }

    return Object.freeze({
      refresh,
      prepareAntifilter: (allow) => providerUpdateAction(
          'firefox.antifilter.prepare', 'ANTIFILTER_PREPARED', allow === true),
      edit(dirty = true) {

        state.dirty = dirty;
        if (state.notice === 'SAVE_FAILED' || state.notice === 'APPLY_FAILED') {
          state.notice = null;
          state.errorCode = null;
        }
        if (dirty && ['APPLIED', 'SAVED'].includes(state.notice)) state.notice = null;

      },
      discard() {

        if (state.pending) return Promise.resolve(false);
        state.dirty = false;
        state.stale = false;
        return load();

      },
      applySaved,
      checkHealth,
      checkPrivateAccess,
      checkProviderUpdate,
      installProviderUpdate,
      load,
      save,
      snapshot,
    });

  }

  function updateErrorKey(category) {
    if (['STALE', 'OLDER', 'BACKUP_FAILED', 'BACKUP_DISABLED'].includes(category)) {
      return 'routingDataResult_' + category;
    }
    return category === 'CAPACITY_EXCEEDED' ? 'routingDataResult_CAPACITY' :
      `providerUpdateError_${category}`;
  }

  function savedListKey(state) {

    if (state.savedSource === 'manual') return 'optionsManualNoList';
    return state.capabilities.providerDatasetAvailable ?
      'optionsRoutingDataAvailable' : 'optionsRoutingDataUnavailable';

  }

  function separateList(state) {

    return state.providerUpdate.providerKey === 'anticensority' &&
      [state.activeSource, state.savedSource].some((source) =>
        source === 'manual' || source === 'antizapret-local');

  }

  function providerUpdateView(state) {

    const update = state.providerUpdate;
    const view = {label: 'providerLifecycleUnknown', help: 'providerLifecycleUnknownHelp'};
    if (state.readFailed) return view;
    // First-time preparation can fail while another source is still selected.
    if (state.providerOperationFailed && String(state.errorCode).startsWith('ANTIFILTER_')) {
      const help = DataStatus.issueKey(state.errorCode) || {
        ANTIFILTER_NETWORK_FAILED: 'providerUpdateError_NETWORK_FAILED',
        ANTIFILTER_DATA_REJECTED: 'providerUpdateError_DATASET_REJECTED',
      }[state.errorCode] || 'providerLifecyclePreparationFailed';
      return {label: 'providerLifecycleFailed', help};
    }
    if (!update) return view;
    if (!update.updateConfigured) {
      return {label: 'providerUpdateStatusUnavailable', help: 'providerUpdateError_TRUST_NOT_CONFIGURED'};
    }
    if (state.providerOperation) {
      return {label: state.providerOperation === 'APPLYING' ? 'providerLifecycleApplying' : 'providerLifecycleChecking',
        help: 'providerLifecycleBusyHelp'};
    }
    if (state.providerOperationFailed && state.configuration && state.configuration.blocked) {
      return {label: 'unifiedBlocked', help: firstRunBlockReason(state)};
    }
    if (state.providerOperationFailed || update.status === 'CHECK_FAILED' || update.lastCheckStatus === 'FAILED') {
      return {label: 'providerLifecycleFailed', help: update.errorCategory ?
        updateErrorKey(update.errorCategory) : 'providerLifecyclePreparationFailed'};
    }
    if (update.status === 'CHECKING') {
      return {label: 'providerLifecycleChecking', help: 'providerLifecycleBusyHelp'};
    }
    if (state.configuration && state.configuration.blocked) {
      return {label: 'unifiedBlocked', help: 'providerLifecycleControlHelp'};
    }
    if (update.status === 'UPDATE_AVAILABLE') {
      return {label: 'providerLifecyclePrepared', help: 'providerLifecyclePreparedHelp'};
    }
    if (update.status === 'UPDATED') {
      return state.configuration && state.configuration.active ?
        {label: 'providerLifecycleApplied', help: 'providerLifecycleAppliedHelp'} :
        {label: 'providerLifecycleAppliedOff', help: 'providerLifecycleAppliedOffHelp'};
    }
    if (update.status === 'UP_TO_DATE') {
      return {label: 'providerLifecycleVerified', help: 'providerLifecycleVerifiedHelp'};
    }
    return view;

  }

  function appendDefinition(parent, labelKey, value, translate) {

    // A div is valid grouping content in a definition list. Keeping each dt/dd
    // pair together avoids grid placement separating a label from its value.
    const fact = Ui.append(parent, 'div', 'overview-fact');
    Ui.appendText(fact, 'dt', translate(labelKey), 'muted');
    Ui.appendText(fact, 'dd', value || translate('optionsNone'));
    return fact;

  }

  function renderProviderUpdateStatus(parent, state, t) {

    const view = providerUpdateView(state);
    const status = Ui.appendText(parent, 'p', t(view.label), 'status');
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    Ui.appendText(parent, 'p', t(view.help), 'muted');
    return status;

  }

  function userErrorKey(code) {

    const issue = DataStatus.issueKey(code);
    if (issue) return issue;
    if (code === 'SELECTED_DATASET_UNAVAILABLE') return 'setupRepairSource';
    if (code === 'ANTIFILTER_PROXY_REQUIRED') return 'antifilterProxyRequired';
    if (code === 'ANTIZAPRET_PROXY_REQUIRED') return 'antizapretProxyRequired';
    if (code === 'ANTIFILTER_PREPARATION_REQUIRED') return 'antifilterPreparationRequired';
    if (code === 'ANTIZAPRET_PREPARATION_REQUIRED') return 'antizapretPreparationRequired';
    if (code === 'REQUIRED_CREDENTIAL_MISSING') return 'transferCredentialsRequired';
    if (code === 'SAVED_REVISION_CHANGED') return 'optionsApplyConflict';
    if (code === 'APPLY_UNCONFIRMED') return 'unifiedUnproven';
    if (code === 'UPDATE_UNCONFIRMED') return 'providerUpdateUnconfirmed';
    if (code === 'SAVE_UNCONFIRMED') return 'optionsSaveUnconfirmed';
    if (code === 'PROVIDER_TARGET_CHANGED') return 'providerTargetChanged';
    if (code === 'PRIVATE_ACCESS_REQUIRED') return 'popupErrorPrivateAccess';
    if (code === 'PRIVATE_ACCESS_CHECK_FAILED') return 'popupErrorPrivateAccessCheck';
    if (code === 'SETTINGS_READ_ONLY' ||
        code === 'SETTINGS_MUTATION_REQUIRES_OFF') {
      return 'optionsErrorReadOnly';
    }
    if (code === 'UI_VALIDATION_FAILED' ||
        code === 'SETTINGS_MALFORMED' ||
        code === 'SETTINGS_CREDENTIAL_AMBIGUOUS' ||
        code === 'SETTINGS_CREDENTIAL_STALE') {
      return 'optionsErrorValidation';
    }
    return 'optionsErrorGeneric';

  }

  function operationErrorKey(state, localError) {

    if (localError) return userErrorKey(localError);
    if (state.readFailed && !['APPLY_UNCONFIRMED', 'UPDATE_UNCONFIRMED',
      'SAVE_UNCONFIRMED'].includes(state.errorCode)) return 'optionsReadFailed';
    if (state.providerOperationFailed) return providerUpdateView(state).help;
    const key = userErrorKey(state.errorCode);
    if (state.notice === 'APPLY_FAILED') {
      const reason = applyBlockReason(state);
      if (reason) return reason;
      if (key === 'optionsErrorGeneric') return 'optionsApplyFailed';
    }
    if (state.notice === 'SAVE_FAILED' && key === 'optionsErrorGeneric') return 'optionsSaveFailed';
    return key;

  }

  function diagnosticsExport(value) {

    const operational = Ui.validateOperationalStatus(value);
    return JSON.stringify(operational.diagnostics, null, 2);

  }

  function mount(document, browserApi) {

    const root = document.getElementById('options-root');
    if (!root) {
      return null;
    }
    const t = (key, substitutions) =>
      Ui.translate(browserApi, key, substitutions);
    let draft = null;
    let renderedRevision = null;
    let localError = null;
    let draftFields = null;
    let baselineFields = null;
    let ruleRows = [];
    let originalRules = [];
    let ruleOffset = 0;
    let rulePager;
    const changedRules = new Set();
    let refreshView = null;
    let ruleSearch = '';
    let setupVisibilityOverride = null;
    let setupStep = 'choose';
    let setupSource = null;
    let localServiceReady = false;
    let antifilterPrepared = false;
    let antizapretPrepared = false;
    let antizapretBusy = false;
    let antizapretResult = '';
    let antizapretWait = '';
    let siteResult = null;
    let seenEffectiveId = null;
    const openProxyEditors = new Set();
    const view = document.defaultView;

    function activateSection(moveFocus = false) {

      const requested = view ? view.location.hash.slice(1) : '';
      const selected = NAV_ITEMS.some(([id]) => id === requested) ? requested : 'overview';
      const actions = root.querySelector('.form-actions');
      if (actions) {
        actions.hidden = selected === 'overview' &&
          showFirstRun(controller.snapshot(), setupVisibilityOverride);
      }
      root.querySelectorAll('.section[id]').forEach((section) => {
        section.hidden = section.id !== selected;
      });
      root.querySelectorAll('.options-nav a').forEach((link) => {
        if (link.getAttribute('href') === `#${selected}`) {
          link.setAttribute('aria-current', 'page');
        } else {
          link.removeAttribute('aria-current');
        }
      });
      const select = document.getElementById('options-section-select');
      if (select) select.value = selected;
      if (moveFocus) {
        const section = document.getElementById(selected);
        const heading = section && section.querySelector('h2');
        if (heading) {
          heading.tabIndex = -1;
          heading.focus();
        }
      }

    }

    function navigateTo(id) {

      if (view) view.location.hash = id;
      activateSection(true);

    }

    if (view) view.addEventListener('hashchange', () => activateSection(true));
    const log = document.defaultView.rcbSiteRuleList.activity();
    const background = Ui.createRpc(browserApi);
    const logged = {async call(message) {
      const result = await log.run(message.type, () => background.call(message));
      if (message.type === 'firefox.settings.replace' && result) {
        document.defaultView.rcbSiteRuleList.verifiedEdit(
            document, message.expectedRevision, result.revision,
        );
      }
      return result;
    }};
    const controller = createController({
      rpc: logged,
      changed: render,
    });
    let renderTransfer = () => {};
    const transferUi = document.defaultView && document.defaultView.rucbConfigurationTransferUi;
    const transferRpc = logged;
    const transferModel = transferUi && transferUi.createController({
      hasDraft: () => controller.snapshot().dirty,
      call: (action, params) => transferRpc.call(Object.assign({type: `firefox.transfer.${action}`}, params)),
      changed: () => renderTransfer(),
      onImported: () => {
        document.defaultView.rcbSiteRuleList.forget(document);
        return controller.load();
      },
      download: (value, support) => transferUi.download(document, value, support),
    });

    function field(parent, labelKey, name, value, type = 'text') {

      const label = Ui.append(parent, 'label', 'field');
      Ui.appendText(label, 'span', t(labelKey));
      const input = Ui.append(label, type === 'select' ? 'select' : 'input');
      input.name = name;
      if (type === 'select') {
        for (const candidateType of ['HTTP', 'HTTPS', 'SOCKS4', 'SOCKS4A', 'SOCKS5']) {
          const option = Ui.append(input, 'option');
          option.value = candidateType;
          option.textContent = candidateType;
        }
      } else {
        input.type = type;
      }
      input.value = value === null || value === undefined ? '' : String(value);
      return input;

    }

    function check(parent, labelKey, name, checked) {

      const label = Ui.append(parent, 'label', 'check');
      const input = Ui.append(label, 'input');
      input.type = 'checkbox';
      input.name = name;
      input.checked = checked === true;
      Ui.appendText(label, 'span', t(labelKey));
      return input;

    }

    function validateRuleRow(row) {

      const host = row.querySelector('[name="ruleHost"]');
      const scope = row.querySelector('[name="ruleScope"]');
      const route = row.querySelector('[name="ruleRoute"]');
      host.required = route.value !== 'AUTO';
      host.setCustomValidity(host.required && scope.value !== 'PATTERN' &&
        host.value.includes('*') ? t('rulesHostError') : '');

    }

    function updateRuleDirty(index) {

      const base = originalRules[index];
      const row = ruleRows[index];
      if (base && row.host === base.host && row.scope === base.scope && row.route === base.route) {
        changedRules.delete(index);
      } else changedRules.add(index);

    }

    function renderRuleList(parent) {

      Ui.appendText(parent, 'p', t('rulesEditorHelp'), 'muted');
      Ui.appendText(parent, 'p', t('rulesAllowlistHelp'), 'technical-note');
      const toolbar = parent.querySelector('.bulk-tools');
      const add = Ui.append(toolbar, 'button', 'primary');
      add.type = 'button';
      add.dataset.action = 'rule-add';
      add.textContent = t('rulesAdd');
      toolbar.insertBefore(add, toolbar.firstChild);
      const searchLabel = Ui.append(parent, 'label', 'field');
      Ui.appendText(searchLabel, 'span', t('rulesSearch'));
      const search = Ui.append(searchLabel, 'input');
      search.type = 'search';
      search.value = ruleSearch;
      search.dataset.ruleFilter = '';
      search.placeholder = 'example.com';
      const empty = Ui.appendText(parent, 'p', t('rulesEmpty'), 'muted');
      const list = Ui.append(parent, 'div', 'rule-list');
      rulePager = document.defaultView.rcbSiteRuleList.pager(list, {
        t, items: ruleRows, search, offset: ruleOffset,
        onPage: (offset) => {
          ruleOffset = offset;
        },
        onSearch: (value) => {
          ruleSearch = value;
        },
        matches: (rule, query) => ((rule.scope === 'DOMAIN' ? '*.' : '') + rule.host)
            .toLowerCase().includes(query),
        render: renderRow,
        rendered() {
          empty.hidden = Boolean(ruleRows.length);
        },
      });

      function renderRow(rule, index) {

        const row = Ui.append(list, 'article', 'rule-row');
        row.dataset.rule = String(index);
        const host = field(row, 'rulesHost', 'ruleHost', rule.host);
        host.required = rule.route !== 'AUTO';
        host.placeholder = 'example.com';
        const select = (key, name, value, choices) => {
          const label = Ui.append(row, 'label', 'field');
          Ui.appendText(label, 'span', t(key));
          const input = Ui.append(label, 'select');
          input.name = name;
          for (const [choice, message] of choices) {
            const option = Ui.append(input, 'option');
            option.value = choice;
            option.textContent = t(message);
          }
          input.value = value;
          return input;
        };
        const scope = select('rulesScope', 'ruleScope', rule.scope, [
          ['HOST', 'rulesScopeHost'], ['DOMAIN', 'rulesScopeDomain'],
          ...(rule.scope === 'PATTERN' ? [['PATTERN', 'rulesScopePattern']] : []),
        ]);
        const route = select('rulesRoute', 'ruleRoute', rule.route, [
          ['AUTO', 'rulesAuto'], ['PROXY', 'popupModePROXY'], ['DIRECT', 'popupModeDIRECT'],
          ['WHITELIST', 'rulesWhitelist'],
        ]);
        const remove = Ui.append(row, 'button');
        remove.type = 'button';
        remove.dataset.action = 'rule-remove';
        remove.dataset.index = String(index);
        remove.textContent = t('rulesDelete');
        const preview = Ui.append(row, 'p', 'muted rule-scope-preview');
        const updatePreview = () => {
          preview.hidden = true;
          const current = ruleRows[index];
          if (current.route === 'AUTO' || !current.host.trim()) return;
          try {
            const pattern = rulePattern(normalizeRuleRow(current));
            const prior = current.original || rule;
            const original = rulePattern(prior);
            if (pattern === original && current.scope === 'HOST') return;
            preview.textContent = pattern !== original && original ?
              t(current === prior ? 'rulesStoredScopePreview' : 'rulesScopeChangePreview',
                  [original, pattern]) :
              t('popupRulePreview', [pattern]);
            preview.hidden = false;
          } catch (_error) {
            // The form reports the field error when saving.
          }
        };
        const edit = () => {
          ruleRows[index] = Object.assign({}, rule, {
            host: host.value, route: route.value, scope: scope.value,
            original: rule.original || rule,
          });
          validateRuleRow(row);
          updateRuleDirty(index);
          updatePreview();
        };
        updatePreview();
        host.addEventListener('input', edit);
        host.addEventListener('change', edit);
        for (const select of [scope, route]) {
          select.addEventListener('input', edit);
          select.addEventListener('change', edit);
        }
        validateRuleRow(row);
        if (rule.route === 'PROXY' && draft.rulePolicy) {
          const key = rule.boundPattern || (rule.scope === 'DOMAIN' ? '*.' : '') + rule.host;
          const assignment = draft.rulePolicy.assignments.find((item) => item.pattern === key);
          const profile = assignment &&
            draft.rulePolicy.profiles.find((p) => p.id === assignment.profileId);
          if (profile) {
            Ui.appendText(row, 'p', t('profilesNameUsed', [
              Policy.displayName(profile, t),
            ]), 'profile-match muted');
          }
        }

      }

    }

    function formatTime(value) {

      if (!Number.isSafeInteger(value) || value < 1) {
        return t('optionsNone');
      }
      try {
        return new Date(value).toLocaleString();
      } catch (_error) {
        return t('optionsNone');
      }

    }

    function healthLabel(health) {

      const keys = {
        ERROR: 'healthStatusError',
        INCONCLUSIVE: 'healthStatusInconclusive',
        OK: 'healthStatusOk',
        UNKNOWN: 'healthStatusUnknown',
      };
      return t(keys[health.status] || keys.UNKNOWN);

    }

    function candidateLabel(type) {

      const keys = {
        localTor: 'optionsLocalTor',
        ownProxy: 'optionsOwnProxies',
        torBrowser: 'optionsTorBrowser',
        warp: 'optionsWarp',
      };
      return type && keys[type] ? t(keys[type]) : t('optionsNone');

    }

    function controlLabel(level) {

      const keys = {
        controlled_by_other_extensions: 'diagnosticsControlExternal',
        controlled_by_this_extension: 'diagnosticsControlOwned',
        controllable_by_this_extension: 'diagnosticsControlAvailable',
        not_controllable: 'diagnosticsControlPolicy',
        unknown: 'valueUnknown',
      };
      return t(keys[level] || keys.unknown);

    }

    function definition(parent, labelKey, value) {

      return appendDefinition(parent, labelKey, value, t);

    }

    function downloadDiagnostics(operational) {

      const view = document.defaultView;
      if (!view || typeof view.Blob !== 'function' || !view.URL ||
          typeof view.URL.createObjectURL !== 'function') {
        throw Ui.rpcError('UI_RPC_FAILED');
      }
      const blob = new view.Blob([diagnosticsExport(operational)], {
        type: 'application/json',
      });
      const href = view.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = href;
      link.download = 'runet-censorship-bypass-firefox-diagnostics.json';
      link.click();
      view.setTimeout(() => view.URL.revokeObjectURL(href), 0);

    }

    function candidateFields(parent, value, options = {}) {

      const grid = Ui.append(parent, 'div', 'grid');
      if (options.id) {
        field(grid, 'fieldId', 'id', value.id);
      }
      // SOCKS4A is the existing SOCKS4 + remote-DNS configuration, not a new
      // persisted protocol. Keep portable settings and the routing adapter stable.
      const type = field(grid, 'fieldType', 'type',
          value.type === 'SOCKS4' && value.proxyDNS ? 'SOCKS4A' : value.type, 'select');
      const host = field(grid, 'fieldHost', 'host', value.host);
      host.required = true;
      const port = field(grid, 'fieldPort', 'port', value.port, 'number');
      if (options.own) {
        host.placeholder = 'proxy.example';
        port.placeholder = '8080';
        const validateHost = () => {
          host.setCustomValidity(Policy.validProxyHost(host.value.trim()) ?
            '' : t('optionsProxyHostHint'));
        };
        host.addEventListener('input', validateHost);
        host.addEventListener('change', validateHost);
        if (!value.host) validateHost();
      }
      port.required = true;
      port.min = '1';
      port.max = '65535';
      port.step = '1';
      const timeout = field(
          grid,
          'fieldFailoverTimeout',
          'failoverTimeoutSeconds',
          value.failoverTimeoutSeconds,
          'number',
      );
      timeout.min = '1';
      timeout.step = '1';
      const proxyDns = check(grid, 'fieldProxyDns', 'proxyDNS', value.proxyDNS);
      const syncType = () => {
        if (type.value === 'SOCKS4' || type.value === 'SOCKS4A') {
          proxyDns.checked = type.value === 'SOCKS4A';
        }
      };
      const syncDns = () => {
        if (type.value === 'SOCKS4' || type.value === 'SOCKS4A') {
          type.value = proxyDns.checked ? 'SOCKS4A' : 'SOCKS4';
        }
      };
      for (const event of ['input', 'change']) {
        type.addEventListener(event, syncType);
        proxyDns.addEventListener(event, syncDns);
      }
      if (options.enabled) {
        check(grid, 'fieldEnabled', 'enabled', value.enabled);
      }
      if (options.proxyRules) {
        check(
            grid,
            'fieldUseForProxyRules',
            'useForProxyRules',
            value.useForProxyRules,
        );
      }
      if (options.onion) {
        check(grid, 'fieldUseForOnion', 'useForOnion', value.useForOnion);
      }
      if (options.directReplacement) {
        check(
            grid,
            'fieldUseAsDirectReplacement',
            'useAsDirectReplacement',
            value.useAsDirectReplacement,
        );
      }
      return grid;

    }

    function actionButton(parent, key, action, index, disabled) {

      const button = Ui.append(parent, 'button');
      button.type = 'button';
      button.textContent = t(key);
      button.dataset.action = action;
      button.dataset.index = String(index);
      button.disabled = disabled;
      return button;

    }

    function renderOrderedHeader(parent, title, group, index, length, disabled) {

      const header = Ui.append(parent, 'div', 'candidate-header');
      Ui.appendText(header, 'h3', title);
      const actions = Ui.append(header, 'div', 'candidate-actions');
      const up = actionButton(actions, 'actionMoveUp', `${group}-up`, index, disabled);
      const down = actionButton(actions, 'actionMoveDown', `${group}-down`, index, disabled);
      up.dataset.pageEdge = String(index === 0);
      down.dataset.pageEdge = String(index === length - 1);
      actionButton(actions, 'actionRemove', `${group}-remove`, index, disabled);

    }

    function renderOwnProxy(parent, proxy, index, length, disabled) {

      const row = Ui.append(parent, 'article', 'candidate');
      row.dataset.kind = 'own';
      row.dataset.index = String(index);
      const host = proxy.host.includes(':') && !proxy.host.startsWith('[') ?
        `[${proxy.host}]` : proxy.host;
      renderOrderedHeader(
          row,
          host && proxy.port ? `${proxy.type} ${host}:${proxy.port}` : t('optionsOwnProxyUntitled'),
          'own',
          index,
          length,
          disabled,
      );
      const editor = Ui.append(row, 'details', 'proxy-editor');
      editor.open = !proxy.host || openProxyEditors.has(proxy.id);
      Ui.appendText(editor, 'summary', t('optionsEditConnection'));
      editor.addEventListener('toggle', () => {
        if (editor.open) openProxyEditors.add(proxy.id);
        else openProxyEditors.delete(proxy.id);
      });
      candidateFields(editor, proxy, {
        directReplacement: true, enabled: true, own: true,
      });
      const credentialGrid = Ui.append(editor, 'div', 'grid credentials');
      const existing = proxy.credentials && proxy.credentials.mode === 'KEEP';
      const modeLabel = Ui.append(credentialGrid, 'label', 'field');
      Ui.appendText(modeLabel, 'span', t('fieldCredentials'));
      const mode = Ui.append(modeLabel, 'select');
      mode.name = 'credentialMode';
      const modes = proxy.credentials && proxy.credentials.mode === 'MISSING' ?
        ['MISSING', 'SET', 'NONE'] : existing ? ['KEEP', 'SET', 'NONE'] : ['NONE', 'SET'];
      for (const value of modes) {
        const option = Ui.append(mode, 'option');
        option.value = value;
        option.textContent = t(value === 'MISSING' ?
          'transferCredentialsMissingLabel' : `credential${value}`);
      }
      mode.value = proxy.credentials && proxy.credentials.mode || 'NONE';
      field(
          credentialGrid,
          'fieldUsername',
          'username',
          proxy.credentials && proxy.credentials.username || '',
      );
      const password = field(
          credentialGrid, 'fieldNewPassword', 'password', '', 'password',
      );
      password.autocomplete = 'new-password';
      Ui.appendText(
          editor,
          'p',
          existing ? t('optionsPasswordKept') : t('optionsPasswordEmpty'),
          'muted technical-note',
      );

    }

    function renderWarpCandidate(parent, candidate, index, length, disabled) {

      const row = Ui.append(parent, 'article', 'candidate');
      row.dataset.kind = 'warp';
      row.dataset.index = String(index);
      renderOrderedHeader(
          row,
          candidate.id || t('optionsWarpUntitled'),
          'warp',
          index,
          length,
          disabled,
      );
      candidateFields(row, candidate, {id: true});

    }

    function renderScoped(parent, titleKey, name, value) {

      const section = Ui.append(parent, 'article', 'subsection');
      Ui.appendText(section, 'h2', t(titleKey));
      const candidate = Ui.append(section, 'div', 'candidate');
      candidate.dataset.kind = name;
      candidateFields(candidate, value, {
        directReplacement: true,
        onion: true,
        proxyRules: true,
      });

    }

    function readNumber(row, name, allowEmpty = false) {

      const raw = row.querySelector(`[name="${name}"]`).value.trim();
      if (allowEmpty && !raw) {
        return null;
      }
      const number = Number(raw);
      if (!Number.isSafeInteger(number)) {
        throw Ui.rpcError('UI_VALIDATION_FAILED');
      }
      return number;

    }

    function readCandidate(row, requiresId, ownId) {

      const type = row.querySelector('[name="type"]').value;
      const value = {
        type: type === 'SOCKS4A' ? 'SOCKS4' : type,
        host: row.querySelector('[name="host"]').value,
        port: readNumber(row, 'port'),
        proxyDNS: type === 'SOCKS4A' ||
          (type !== 'SOCKS4' && row.querySelector('[name="proxyDNS"]').checked),
        failoverTimeoutSeconds: readNumber(
            row, 'failoverTimeoutSeconds', true,
        ),
      };
      if (requiresId) {
        value.id = ownId || row.querySelector('[name="id"]').value;
      }
      return validateCandidate(value, requiresId);

    }

    function collect(form, removingOwn = -1) {

      const next = Ui.clone(draft);
      next.source = form.elements.source.value;
      if (form.elements.useProxyRulesForAntifilter.checked) {
        next.flags.useProxyRulesForAntifilter = true;
      } else delete next.flags.useProxyRulesForAntifilter;
      if (form.elements.useRulistFallback.checked) next.flags.useRulistFallback = true;
      else delete next.flags.useRulistFallback;
      // Row edits are recorded as they happen, including edits on other pages.
      next.rules = rulesFromRuleRows(ruleRows);
      for (const key of [
        'noDirect',
        'ownProxiesOnlyForOwnSites',
        'replaceDirectWithProxy',
        'useProviderProxies',
      ]) {
        next.flags[key] = form.elements[key].checked;
      }
      next.ownProxies = Array.from(
          form.querySelectorAll('[data-kind="own"]'),
      ).map((row, index) => {
        // A discarded draft need not pass the checks for saving an endpoint.
        if (index === removingOwn) return draft.ownProxies[index];
        const candidate = readCandidate(row, true, draft.ownProxies[index].id);
        const existing = draft.ownProxies[index].credentials;
        return Object.assign(candidate, {
          enabled: row.querySelector('[name="enabled"]').checked,
          useAsDirectReplacement: row.querySelector(
              '[name="useAsDirectReplacement"]',
          ).checked,
          credentials: credentialPayload(
              existing,
              row.querySelector('[name="credentialMode"]').value,
              row.querySelector('[name="username"]').value,
              row.querySelector('[name="password"]').value,
          ),
        });
      });
      for (const name of ['localTor', 'torBrowser']) {
        const row = form.querySelector(`[data-kind="${name}"]`);
        next[name] = Object.assign(readCandidate(row, false), {
          useAsDirectReplacement: row.querySelector(
              '[name="useAsDirectReplacement"]',
          ).checked,
          useForOnion: row.querySelector('[name="useForOnion"]').checked,
          useForProxyRules: row.querySelector(
              '[name="useForProxyRules"]',
          ).checked,
        });
      }
      next.warp = {
        candidates: Array.from(
            form.querySelectorAll('[data-kind="warp"]'),
        ).map((row) => readCandidate(row, true)),
        useAsDirectReplacement:
          form.elements.warpUseAsDirectReplacement.checked,
        useForProxyRules: form.elements.warpUseForProxyRules.checked,
      };
      return next;

    }

    function uniqueId(prefix, values) {

      const used = new Set(values.map((value) => value.id));
      for (let number = 1; number <= 9999; number += 1) {
        const candidate = `${prefix}-${number}`;
        if (!used.has(candidate)) {
          return candidate;
        }
      }
      throw Ui.rpcError('UI_VALIDATION_FAILED');

    }

    function newWarpCandidate(id) {

      return {
        id,
        type: 'HTTPS',
        host: '127.0.0.1',
        port: 443,
        proxyDNS: false,
        failoverTimeoutSeconds: null,
      };

    }

    function move(list, index, direction) {

      const target = index + direction;
      if (index < 0 || target < 0 || index >= list.length ||
          target >= list.length) {
        return;
      }
      const temporary = list[index];
      list[index] = list[target];
      list[target] = temporary;

    }

    function render(state, preserveFields = true, focusOwn = null) {

      if (preserveFields && refreshView && state.settings && renderedRevision === state.revision) {
        refreshView(state);
        return;
      }

      const oldForm = document.getElementById('settings-form');
      const focused = document.activeElement;
      const focusedIndex = oldForm && focused && Array.from(oldForm.elements).indexOf(focused);
      let previousSetupFocus = focused && focused.closest('.first-run') ? focused : null;
      if (preserveFields && state.dirty && oldForm) draftFields = formValues(oldForm);
      if (state.settings && renderedRevision !== state.revision) {
        draft = Ui.clone(state.settings);
        ruleRows = ruleRowsFromRules(draft.rules, draft.rulePolicy);
        originalRules = ruleRows.slice();
        changedRules.clear();
        ruleOffset = 0;
        ruleSearch = '';
        renderedRevision = state.revision;
        if (!state.dirty) draftFields = null;
      }
      Ui.clear(root);
      root.setAttribute('aria-busy', state.pending ? 'true' : 'false');
      document.title = t('optionsTitle');
      const header = Ui.append(root, 'header', 'page-header');
      const heading = Ui.append(header, 'div', 'page-header-copy');
      const brand = Ui.appendText(heading, 'p', 'RCB', 'options-brand');
      Ui.appendText(brand, 'span', ' Revived', 'brand-edition');
      Ui.appendText(brand, 'span', t('brandFullName'), 'brand-subtitle');
      Ui.appendText(heading, 'h1', t('optionsSettingsHeading'));
      const theme = document.defaultView && document.defaultView.rucbTheme;
      if (theme) theme.mountControl(header, t);
      if (!draft) {
        const loading = Ui.append(root, 'section', 'card section');
        Ui.appendText(
            loading,
            'p',
            state.errorCode ? t('optionsLoadFailed') : t('optionsLoading'),
            `status ${state.errorCode ? 'error' : ''}`,
        );
        const retry = Ui.append(loading, 'button', 'primary');
        retry.type = 'button';
        retry.textContent = t('actionRetry');
        retry.disabled = state.pending;
        retry.addEventListener('click', () => controller.load());
        return;
      }
      let disabled = !state.editable || state.pending;
      const layout = Ui.append(root, 'div', 'options-layout');
      const nav = Ui.append(layout, 'nav', 'options-nav');
      nav.setAttribute('aria-label', t('optionsNavigationLabel'));
      for (const [id, labelKey] of NAV_ITEMS) {
        const link = Ui.append(nav, 'a');
        link.href = `#${id}`;
        link.textContent = t(labelKey);
        link.addEventListener('click', (event) => {
          event.preventDefault();
          navigateTo(id);
        });
      }
      const content = Ui.append(layout, 'div', 'options-content');
      const mobile = Ui.append(content, 'label', 'field mobile-nav');
      Ui.appendText(mobile, 'span', t('optionsNavigationLabel'));
      const sectionSelect = Ui.append(mobile, 'select');
      sectionSelect.id = 'options-section-select';
      for (const [id, labelKey] of NAV_ITEMS) {
        const option = Ui.append(sectionSelect, 'option');
        option.value = id;
        option.textContent = t(labelKey);
      }
      sectionSelect.addEventListener('change', () => navigateTo(sectionSelect.value));
      if (transferModel) {
        const section = Ui.append(content, 'section', 'card section');
        section.id = 'import-export';
        transferUi.mount(section, {t, model: transferModel, bind: (render) => {
          renderTransfer = render;
        }});
      }
      const messages = Ui.append(content, 'div', 'page-messages');
      function renderMessages() {

        Ui.clear(messages);
        if (!state.editable) {
          Ui.appendText(
              messages,
              'p',
              t('optionsReadOnlyHelp'),
              'status warning read-only',
          );
        }
        if (state.configuration && state.configuration.blocked) {
          Ui.appendText(messages, 'p', t(state.configuration.reason === 'PRIVATE_ACCESS_REQUIRED' ?
            'popupErrorPrivateAccess' : /CONTROL/.test(state.configuration.reason || '') ?
              'unifiedControlLost' : 'unifiedUnproven'), 'status warning');
        }

      }
      renderMessages();
      const form = Ui.append(content, 'form');
      form.id = 'settings-form';
      function revealControl(invalid) {

        const section = invalid.closest('.section[id]');
        if (section && view) {
          view.history.replaceState(null, '', `#${section.id}`);
          activateSection();
        }
        const row = invalid.closest('.rule-row');
        if (row && row.hidden) {
          ruleSearch = '';
          const search = section.querySelector('[data-rule-filter]');
          search.value = '';
          search.dispatchEvent(new view.Event('input', {bubbles: true}));
        }
        let ancestor = invalid.parentElement;
        while (ancestor && ancestor !== form) {
          if (ancestor.tagName === 'DETAILS') ancestor.open = true;
          ancestor = ancestor.parentElement;
        }

      }
      form.addEventListener('invalid', (event) => {
        // A submit may emit several invalid events; keep the first field visible.
        revealControl(form.querySelector(':invalid') || event.target);
      }, true);

      const overview = Ui.append(content, 'section', 'card section');
      content.insertBefore(overview, form);
      overview.id = 'overview';
      const overviewHeading = Ui.appendText(overview, 'h2', t('optionsNavOverview'));
      overviewHeading.id = 'overview-heading';
      overviewHeading.tabIndex = -1;
      const firstRun = Ui.append(overview, 'article', 'first-run');
      const overviewStatus = Ui.append(overview, 'div', 'overview-status');

      function renderOverview() {

        Ui.clear(overviewStatus);
        if (state.readFailed) return;
        const overviewFacts = Ui.append(overviewStatus, 'dl', 'overview-facts');
        const sources = DataStatus.sourceRows(
            state.configuration, state.activeSource, state.savedSource);
        const overviewRows = [
          ['optionsProtectionState', state.configuration.active ?
            'popupStateActive' : state.capabilities.runtimeState ===
              'INITIALIZING' ? 'popupStateInitializing' :
                state.configuration.blocked ?
                  'popupStateBlocked' : 'popupStateOff'],
          ...sources.map(([label, key]) => [
            label, SETUP_SOURCES.find(([source]) => source === key)[1],
          ]),
          [sources.length > 1 ? 'optionsSavedSourceData' : 'popupDataset', savedListKey(state)],
          ['popupPrivateAccess', state.capabilities.privateWindowAccess ===
            'GRANTED' ? 'valueGranted' : state.capabilities.privateWindowAccess ===
              'DENIED' ? 'valueDenied' : 'valueUnknown'],
        ];
        for (const [labelKey, valueKey] of overviewRows) {
          const row = Ui.append(overviewFacts, 'div', 'overview-fact');
          Ui.appendText(row, 'dt', t(labelKey), 'muted');
          Ui.appendText(row, 'dd', t(valueKey));
        }
        if (!showFirstRun(state, setupVisibilityOverride)) {
          Ui.renderPrivateAccessOnboarding(overviewStatus, state.capabilities, {
            checkAgain: () => controller.checkPrivateAccess(),
            pending: state.pending,
            translate: t,
          });
        }

      }
      const automatic = Ui.append(form, 'section', 'card section');
      automatic.id = 'automatic-routing';
      Ui.appendText(automatic, 'h2', t('optionsNavAutomaticRouting'));
      Ui.appendText(
          automatic, 'p', t('optionsAutomaticSourceHelp'), 'muted',
      );
      const sourceCard = Ui.append(automatic, 'div', 'source-card source-picker');
      const sourceLabel = Ui.append(sourceCard, 'label', 'field');
      Ui.appendText(sourceLabel, 'span', t('optionsSourceLabel'));
      const sourceSelect = Ui.append(sourceLabel, 'select');
      sourceSelect.name = 'source';
      for (const [value, label] of [
        ['anticensority', 'optionsAnticensoritySource'], ['manual', 'setupTaskManual'],
        ['antifilter', 'antifilterSourceLabel'], ['antizapret-local', 'optionsAntizapretLocalSource'],
      ]) {
        const option = Ui.append(sourceSelect, 'option');
        option.value = value;
        option.textContent = t(label);
      }
      sourceSelect.value = draft.source;
      const sourceTools = Ui.append(sourceCard, 'div', 'source-tools');
      const sourceAvailability = Ui.append(sourceTools, 'span');
      const showLocalAvailability = () => {
        const ready = state.capabilities.providerDatasetAvailable;
        sourceAvailability.textContent = t(ready ? 'sourceRulesPresent' : 'sourceRulesMissing');
        sourceAvailability.className = `pill ${ready ? 'success' : 'warning'}`;
        sourceAvailability.hidden = sourceSelect.value === 'manual' ||
          sourceSelect.value !== state.settings.source;
      };
      const checkSource = Ui.appendText(sourceTools, 'button', t('sourceCheckButton'));
      checkSource.type = 'button';
      const sourceCheckStatus = Ui.appendText(sourceCard, 'p', '', 'muted source-check-response');
      sourceCheckStatus.setAttribute('role', 'status');
      const clearSourceCheck = document.defaultView.rucbRoutingDataStatus.bindSourceCheck(
          checkSource, sourceCheckStatus, {
            t, selected: () => sourceSelect.value,
            check: (source) => {
              const request = {type: 'firefox.provider.source.check', source};
              if (source === 'antifilter' && reserve.checked) request.useRulistFallback = true;
              return transferRpc.call(request);
            },
          });
      sourceSelect.addEventListener('change', clearSourceCheck);
      const manualHelp = Ui.appendText(automatic, 'p', t('optionsManualSourceHelp'), 'muted');
      const serviceHelp = Ui.appendText(automatic, 'p', t('quickStartAnticensority'), 'muted');
      const antifilterHelp = Ui.appendText(automatic, 'p', t('antifilterSourceHelp'), 'muted');
      const reserveOptions = Ui.append(automatic, 'div', 'flags');
      const reserve = check(reserveOptions, 'rulistConsent', 'useRulistFallback',
          draft.flags.useRulistFallback === true);
      const reserveHelp = Ui.appendText(reserveOptions, 'p', t('rulistHelp'), 'muted');
      reserveHelp.id = 'rulist-help';
      reserve.setAttribute('aria-describedby', reserveHelp.id);
      reserve.addEventListener('change', clearSourceCheck);
      const prepareAntifilter = Ui.append(automatic, 'button', 'secondary');
      prepareAntifilter.type = 'button';
      prepareAntifilter.textContent = t('antifilterPrepare');
      prepareAntifilter.disabled = state.pending;
      prepareAntifilter.addEventListener('click', () => controller.prepareAntifilter(reserve.checked));
      const antizapretHelp = Ui.appendText(automatic, 'p', t('optionsAntizapretLocalHelp'), 'muted');
      const antizapretActions = Ui.append(automatic, 'div');
      const fileActions = Ui.append(antizapretActions, 'div', 'inline-actions');
      const fetchAntizapret = Ui.appendText(fileActions, 'button', t('antizapretDownload'), 'secondary');
      const importAntizapret = Ui.appendText(fileActions, 'button', t('antizapretImport'), 'secondary');
      fetchAntizapret.type = importAntizapret.type = 'button';
      const pacFile = Ui.append(antizapretActions, 'input');
      pacFile.type = 'file';
      pacFile.accept = '.pac,application/x-ns-proxy-autoconfig';
      pacFile.hidden = true;
      const antizapretStatus = Ui.appendText(antizapretActions, 'p', '', 'muted');
      antizapretStatus.setAttribute('role', 'status');
      function antizapretStatusText(configuration, fallback = '') {
        if (!antizapretBusy && antizapretWait) return antizapretWait;
        const label = antizapretBusy ? 'sourceCheckChecking' : antizapretResult || fallback;
        const failed = label === 'antizapretDownloadFailed' ||
          label === 'antizapretDownloadForbidden' || label === 'antizapretImportFailed';
        const message = label ? t(label) : '';
        return failed && configuration && configuration.active ?
          message + ' ' + t('antizapretActiveRulesContinue') : message;
      }
      function renderAntizapretStatus() {
        antizapretStatus.textContent = antizapretStatusText(controller.snapshot().configuration);
        fetchAntizapret.disabled = importAntizapret.disabled = antizapretBusy;
        renderFirstRun();
      }
      async function prepareAntizapret(file) {
        if (antizapretBusy) return;
        antizapretBusy = true;
        antizapretWait = '';
        renderAntizapretStatus();
        try {
          if (file && (!file.size || file.size > 2 * 1024 * 1024)) throw new Error('PAC_SIZE');
          const message = file ? {type: 'firefox.antizapret.import', text: await file.text()} :
            {type: 'firefox.antizapret.fetch'};
          const prepared = await transferRpc.call(message);
          if (!file && prepared.code === 'cooldown') {
            antizapretWait = DataStatus.antizapretWait(t, prepared.retryAfterSeconds);
            return;
          }
          if (!['staged', 'superseded'].includes(prepared.code)) throw Ui.rpcError('UI_RPC_FAILED');
          antizapretPrepared = true;
          antizapretResult = prepared.code === 'superseded' ?
            'antizapretImportRetained' : 'antizapretStaged';
        } catch (error) {
          antizapretResult = file ? 'antizapretImportFailed' :
            Ui.safeErrorCode(error) === 'ANTIZAPRET_HTTP_403' ?
              'antizapretDownloadForbidden' : 'antizapretDownloadFailed';
        } finally {
          antizapretBusy = false;
          renderAntizapretStatus();
        }
      }
      fetchAntizapret.addEventListener('click', () => prepareAntizapret(null));
      importAntizapret.addEventListener('click', () => pacFile.click());
      pacFile.addEventListener('change', () => {
        const file = pacFile.files[0];
        pacFile.value = '';
        if (file) prepareAntizapret(file);
      });
      const listOptions = Ui.append(automatic, 'div', 'flags');
      const consent = check(listOptions, 'antifilterProxyConsent', 'useProxyRulesForAntifilter',
          draft.flags.useProxyRulesForAntifilter === true);
      Ui.appendText(listOptions, 'p', t('antifilterProxyHelp'), 'muted');
      const renderSourceHints = () => {
        antizapretHelp.hidden = sourceSelect.value !== 'antizapret-local';
        antizapretActions.hidden = antizapretHelp.hidden;
        sourceProxyLabel.textContent = t(antizapretHelp.hidden ?
          'flagUseProviderProxies' : 'flagUseAntizapretProxy');
        serviceHelp.hidden = sourceSelect.value !== 'anticensority';
        manualHelp.hidden = sourceSelect.value !== 'manual';
        antifilterHelp.hidden = sourceSelect.value !== 'antifilter';
        prepareAntifilter.hidden = sourceSelect.value !== 'antifilter';
        // Let users review and revoke existing consent after changing source.
        reserveOptions.hidden = sourceSelect.value !== 'antifilter' && !reserve.checked &&
          !state.settings.flags.useRulistFallback;
        listOptions.hidden = sourceSelect.value !== 'antifilter' && !consent.checked &&
          !state.settings.flags.useProxyRulesForAntifilter;
        // Availability belongs to the verified Saved source, never a new draft.
        showLocalAvailability();
      };
      sourceSelect.addEventListener('change', renderSourceHints);
      const automaticFlags = Ui.append(automatic, 'div', 'flags');
      const useSourceProxy = check(automaticFlags, 'flagUseProviderProxies',
          'useProviderProxies', draft.flags.useProviderProxies);
      const sourceProxyLabel = useSourceProxy.nextElementSibling;
      const limitOwn = check(automaticFlags, 'flagOwnProxiesOnlyForOwnSites',
          'ownProxiesOnlyForOwnSites', draft.flags.ownProxiesOnlyForOwnSites);
      const limitNote = Ui.appendText(automaticFlags, 'p', t('ownProxyScopeHelp'), 'muted');
      limitNote.id = 'own-proxy-scope-help';
      limitOwn.setAttribute('aria-describedby', limitNote.id);
      document.defaultView.rucbRoutingDataStatus.appendAntizapretSetup(
          automatic, document.defaultView.rucbAntizapretPac.SOURCE_URL, t);

      const rules = Ui.append(form, 'section', 'card section');
      rules.id = 'site-rules';
      Ui.appendText(rules, 'h2', t('optionsRulesTitle'));
      Ui.appendText(rules, 'p', t('optionsRulesHelp'), 'muted');
      document.defaultView.rcbSiteRuleList.mount(rules, {
        family: 'firefox', t, refresh: () => controller.refresh(),
        profiles: document.defaultView.rcbProfileEditor,
        snapshot() {
          const current = controller.snapshot();
          if (current.dirty || current.stale) return {error: 'transferDraft'};
          if (current.pending || !current.editable || current.readFailed) {
            return {error: 'bulkNotReady'};
          }
          return {revision: current.revision, config: current.settings,
            canProxy: Policy.catalog('firefox', current.settings).length > 0};
        },
        async save(settings, expectedRevision) {
          if (await controller.save(settings, expectedRevision)) return true;
          const code = controller.snapshot().errorCode;
          if (code === 'SAVE_UNCONFIRMED' || code === 'SAVED_REVISION_CHANGED') return false;
          throw Ui.rpcError(code);
        },
      });
      renderRuleList(rules);

      const own = Ui.append(form, 'section', 'card section');
      own.id = 'proxy-connections';
      Ui.appendText(own, 'h2', t('optionsOwnProxies'));
      Ui.appendText(own, 'p', t('optionsOwnProxiesHelp'), 'muted');
      const shortcuts = Ui.append(own, 'div', 'candidate-actions');
      const profiles = document.defaultView.rcbProfileEditor;
      const available = profiles.uniqueConnections('firefox', state.settings);
      const addOwn = Ui.appendText(shortcuts, 'button', t('actionAddProxy'),
          available.length ? '' : 'primary');
      addOwn.type = 'button';
      addOwn.dataset.action = 'own-add';
      if (available.length) {
        const manage = Ui.appendText(shortcuts, 'button', t('profilesView'), 'quiet');
        manage.type = 'button';
        manage.onclick = () => {
          navigateTo('site-rules');
          root.querySelector('[data-rule-profiles]').click();
        };
      }
      Ui.appendText(own, 'a', t('optionsLocalProgramsLink'), 'local-programs').href = '#advanced';
      const ownList = Ui.append(own, 'div', 'candidate-list');
      draft.ownProxies.forEach((proxy, index) =>
        renderOwnProxy(
            ownList, proxy, index, draft.ownProxies.length, disabled,
        ));

      const maintenance = Ui.append(form, 'section', 'card section');
      let healthButton; let checkUpdate; let installUpdate; let download; let update;
      function renderMaintenance() {

        const previousDetails = maintenance.querySelector('details');
        const expanded = previousDetails && previousDetails.open;
        Ui.clear(maintenance);

        maintenance.id = 'maintenance';
        Ui.appendText(maintenance, 'h2', t('optionsNavMaintenance'));
        Ui.appendText(maintenance, 'p', t('optionsMaintenanceHelp'), 'muted');
        const maintenanceFacts = Ui.append(maintenance, 'div', 'source-card');
        Ui.appendText(
            maintenanceFacts, 'strong', t('optionsSavedSourceData'),
        );
        Ui.appendText(
            maintenanceFacts, 'span',
            t(savedListKey(state)),
            `pill ${state.capabilities.providerDatasetAvailable ?
              'success' : 'warning'}`,
        );
        update = state.providerUpdate;
        const updateCard = Ui.append(maintenance, 'article', 'subsection');
        const updateHeader = Ui.append(updateCard, 'div', 'section-row');
        Ui.appendText(updateHeader, 'h3', t('providerUpdateTitle'));
        renderProviderUpdateStatus(updateCard, state, t);
        const separate = separateList(state);
        Ui.appendText(updateCard, 'p', t(separate ? 'providerSeparateListHelp' :
          'providerLifecycleHelp'), 'muted');
        Ui.appendText(
            updateCard, 'p', t('providerUpdateHelp'), 'muted',
        );
        const listSource = (version) => update.providerKey === 'antifilter' &&
          version && version.startsWith('rulist-') ? 'rulist' : update.providerKey;
        const source = listSource(update.currentDatasetVersion);
        const date = update.sourceUpdatedAt;
        if (DataStatus.freshness({source, sourceUpdatedAt: date}) === 'OLD') {
          Ui.appendText(updateCard, 'p', t(DataStatus.ageKey(source)), 'muted');
        }
        const updateFacts = Ui.append(updateCard, 'dl', 'overview-facts');
        definition(updateFacts, 'providerLifecycleName', t(`routingDataSource_${source}`));
        definition(updateFacts, 'providerUpdateChannel', t(`providerUpdateChannel_${update.updateChannel}`));
        if (update.providerKey === 'antifilter') {
          if (update.stagedDatasetVersion) {
            definition(updateFacts, 'rulistStagedSource',
                t(`routingDataSource_${listSource(update.stagedDatasetVersion)}`));
          }
        } else {
          definition(updateFacts, 'providerUpdateCurrentVersion',
              update.currentDatasetVersion || t('providerLifecycleUnknown'));
          definition(updateFacts, 'providerUpdateAvailableVersion',
              update.stagedDatasetVersion || t('providerLifecycleUnknown'));
        }
        definition(
            updateFacts,
            'providerUpdateSourceDate',
            update.sourceUpdatedAt ? formatTime(update.sourceUpdatedAt) : t('providerLifecycleUnknown'),
        );
        if (update.lastCheckStatus === 'FAILED' && update.lastCheckAt) {
          definition(updateFacts, 'providerUpdateLastCheck', formatTime(update.lastCheckAt));
        }
        definition(updateFacts, 'routingDataLastCheck', update.lastSuccessfulCheckAt ?
          formatTime(update.lastSuccessfulCheckAt) : t('providerLifecycleUnknown'));
        const lastCheckKeys = {
          NEVER: 'providerLifecycleUnknown', CHECKING: 'providerLifecycleChecking',
          STAGED: 'providerLifecyclePrepared', UNCHANGED: 'providerLifecycleVerified',
          INSTALLED: 'providerLifecycleAppliedOff', FAILED: 'providerLifecycleFailed',
        };
        definition(updateFacts, 'providerLifecycleLastResult',
            t(lastCheckKeys[update.lastCheckStatus] || 'providerLifecycleUnknown'));
        if (update.errorCategory) {
          definition(
              updateFacts,
              'providerUpdateErrorCategory',
              t(updateErrorKey(update.errorCategory)),
          );
        }
        const updateActions = Ui.append(updateCard, 'div', 'inline-actions');
        checkUpdate = Ui.append(updateActions, 'button', 'primary');
        checkUpdate.type = 'button';
        checkUpdate.dataset.operational = 'true';
        checkUpdate.textContent = t(separate ?
          'providerCheckAnticensority' : 'providerUpdateCheck');
        checkUpdate.disabled = state.pending || !update.updateConfigured;
        checkUpdate.addEventListener('click', () =>
          controller.checkProviderUpdate(update.providerKey));
        installUpdate = Ui.append(updateActions, 'button');
        installUpdate.type = 'button';
        installUpdate.dataset.operational = 'true';
        installUpdate.textContent = t('providerUpdateInstall');
        installUpdate.hidden = separate;
        installUpdate.disabled = state.pending || !state.editable || !update.updateConfigured ||
          !update.updateAvailable;
        installUpdate.addEventListener('click', () =>
          controller.installProviderUpdate(update.providerKey));
        if (update.updateAvailable && !state.editable && !separate) {
          Ui.appendText(
              updateCard,
              'p',
              t('providerUpdateActionRequired'),
              'status warning',
          );
        }
        if (state.configuration && state.configuration.pending) {
          Ui.appendText(updateCard, 'p', t('providerUpdateActiveHelp'), 'muted');
        }
        const health = state.operational.health;
        const healthCard = Ui.append(maintenance, 'article', 'subsection');
        const healthHeader = Ui.append(healthCard, 'div', 'section-row');
        Ui.appendText(healthHeader, 'h3', t('healthConnectionTitle'));
        Ui.appendText(
            healthHeader,
            'span',
            healthLabel(health),
            `pill ${health.status === 'OK' ? 'success' :
              health.status === 'ERROR' ? 'error' : 'warning'}`,
        );
        Ui.appendText(
            healthCard, 'p', t('healthConnectionHelp'), 'muted',
        );
        const healthFacts = Ui.append(healthCard, 'dl', 'overview-facts');
        definition(
            healthFacts, 'healthLastChecked', formatTime(health.checkedAt),
        );
        definition(
            healthFacts, 'healthCheckedCandidate',
            candidateLabel(health.candidateType),
        );
        if (health.status === 'ERROR' ||
            health.status === 'INCONCLUSIVE') {
          Ui.appendText(
              healthCard,
              'p',
              t(health.code ? `healthCode_${health.code}` :
                'healthStatusInconclusive'),
              `status ${health.status === 'ERROR' ? 'error' : 'warning'}`,
          );
        }
        healthButton = Ui.append(healthCard, 'button', 'primary');
        healthButton.type = 'button';
        healthButton.dataset.operational = 'true';
        healthButton.textContent = t(health.status === 'ERROR' ?
          'healthCheckAgain' : 'healthCheckAction');
        healthButton.disabled = state.pending ||
          state.capabilities.runtimeState !== 'READY';
        healthButton.addEventListener('click', () => controller.checkHealth());

        const diagnostic = state.operational.diagnostics;
        const diagnostics = Ui.append(maintenance, 'details', 'subsection');
        diagnostics.open = Boolean(expanded);
        const diagnosticsSummary = Ui.append(diagnostics, 'summary');
        diagnosticsSummary.textContent = t('diagnosticsTitle');
        log.render(diagnostics, t);
        Ui.appendText(
            diagnostics, 'p', t('diagnosticsRedactionHelp'), 'muted',
        );
        const diagnosticFacts = Ui.append(
            diagnostics, 'dl', 'overview-facts diagnostics-facts',
        );
        definition(
            diagnosticFacts, 'diagnosticsExtensionVersion',
            diagnostic.extensionVersion,
        );
        definition(
            diagnosticFacts, 'diagnosticsBrowserVersion',
            [diagnostic.browserName, diagnostic.browserVersion]
                .filter(Boolean).join(' '),
        );
        definition(
            diagnosticFacts, 'diagnosticsRuntimeState',
            diagnostic.runtimeState,
        );
        definition(
            diagnosticFacts, 'diagnosticsRecoveryState',
            diagnostic.recoveryStatus,
        );
        definition(
            diagnosticFacts, 'diagnosticsControlState',
            controlLabel(diagnostic.controlLevel),
        );
        definition(
            diagnosticFacts, 'diagnosticsDatasetVersion',
            diagnostic.datasetVersion,
        );
        definition(
            diagnosticFacts, 'diagnosticsProxyCounts',
            `${diagnostic.enabledProxyCount}/${diagnostic.configuredProxyCount}`,
        );
        definition(
            diagnosticFacts, 'diagnosticsProxyTypes',
            diagnostic.proxyTypes.join(', ') || t('optionsNone'),
        );
        definition(
            diagnosticFacts, 'popupPrivateAccess',
            t(diagnostic.privateWindowAccess === 'GRANTED' ? 'valueGranted' :
              diagnostic.privateWindowAccess === 'DENIED' ? 'valueDenied' :
                'valueUnknown'),
        );
        const exported = Ui.append(
            diagnostics, 'pre', 'diagnostics-export technical-note',
        );
        exported.textContent = diagnosticsExport(state.operational);
        download = Ui.append(diagnostics, 'button');
        download.type = 'button';
        download.dataset.operational = 'true';
        download.textContent = t('diagnosticsDownload');
        download.addEventListener('click', () => {
          try {
            downloadDiagnostics(state.operational);
          } catch (_error) {
            localError = 'UI_RPC_FAILED';
            render(controller.snapshot());
          }
        });

        const notificationCard = Ui.append(
            maintenance, 'article', 'subsection',
        );
        Ui.appendText(
            notificationCard, 'h3', t('notificationsAttentionTitle'),
        );
        Ui.appendText(
            notificationCard,
            'p',
            t(diagnostic.notificationsAvailable ?
              'notificationsAttentionEnabled' :
              'notificationsAttentionUnavailable'),
            'muted',
        );

      }
      renderMaintenance();

      const advanced = Ui.append(form, 'section', 'card section');
      advanced.id = 'advanced';
      Ui.appendText(advanced, 'h2', t('optionsNavAdvanced'));
      Ui.appendText(advanced, 'p', t('optionsAdvancedHelp'), 'muted');
      const advancedFlags = Ui.append(advanced, 'div', 'flags');
      check(advancedFlags, 'flagReplaceDirectWithProxy',
          'replaceDirectWithProxy', draft.flags.replaceDirectWithProxy);
      const noDirect = check(advancedFlags, 'flagNoDirect', 'noDirect', draft.flags.noDirect);
      const directNote = Ui.appendText(advancedFlags, 'p', t('noDirectHelp'), 'muted');
      directNote.id = 'no-direct-help';
      noDirect.setAttribute('aria-describedby', directNote.id);

      renderScoped(advanced, 'optionsLocalTor', 'localTor', draft.localTor);
      renderScoped(
          advanced, 'optionsTorBrowser', 'torBrowser', draft.torBrowser,
      );

      const warp = Ui.append(advanced, 'article', 'subsection');
      Ui.appendText(warp, 'h2', t('optionsWarp'));
      const warpFlags = Ui.append(warp, 'div', 'flags');
      check(warpFlags, 'fieldUseForProxyRules', 'warpUseForProxyRules',
          draft.warp.useForProxyRules);
      check(
          warpFlags,
          'fieldUseAsDirectReplacement',
          'warpUseAsDirectReplacement',
          draft.warp.useAsDirectReplacement,
      );
      const warpList = Ui.append(warp, 'div', 'candidate-list');
      draft.warp.candidates.forEach((candidate, index) =>
        renderWarpCandidate(
            warpList, candidate, index, draft.warp.candidates.length, disabled,
        ));
      const addWarp = Ui.append(warp, 'button');
      addWarp.type = 'button';
      addWarp.textContent = t('actionAddWarp');
      addWarp.dataset.action = 'warp-add';

      const about = Ui.append(form, 'section', 'card section');
      about.id = 'about';
      Ui.appendText(about, 'h2', t('optionsNavAbout'));
      Ui.appendText(about, 'p', t('optionsAboutHelp'), 'muted');
      Ui.appendText(about, 'p', t('permissionRestrictedSitesInfo'), 'muted');
      const support = Ui.appendText(about, 'a', t('optionsSupportLink'));
      support.href = transferUi.supportPage(document.documentElement.lang);
      support.target = '_blank';
      support.rel = 'noopener noreferrer';
      const manifest = browserApi.runtime.getManifest();
      Ui.appendText(
          about, 'p', t('optionsVersion', [manifest.version]),
          'technical-note',
      );

      const actions = Ui.append(form, 'div', 'form-actions');

      function sourceSetup() {

        const proxyCandidateCount = form.querySelectorAll('[data-kind="own"] [name="enabled"]:checked, ' +
          '[data-kind="localTor"] [name="useForProxyRules"]:checked, ' +
          '[data-kind="torBrowser"] [name="useForProxyRules"]:checked').length +
          (form.elements.warpUseForProxyRules.checked ? form.querySelectorAll('[data-kind="warp"]').length : 0);
        return {source: sourceSelect.value, sourceEnabled: useSourceProxy.checked,
          antifilterConsent: consent.checked, proxyCandidateCount};

      }

      function sourceAction(stage, setup) {

        if (stage === 'prepare') return [prepareAntifilter, 'antifilterPreparationRequired'];
        if (stage === 'prepareAntizapret') return [fetchAntizapret, 'antizapretPreparationRequired'];
        if (stage === 'consent') return [consent, 'antifilterConsentRequired'];
        if (stage === 'enableSource') {
          return [useSourceProxy, setup.source === 'antizapret-local' ?
            'antizapretEnableSource' : 'setupEnableSource'];
        }
        if (stage === 'connections') {
          const first = ownList.querySelector('[name="enabled"]');
          if (setup.proxyCandidateCount > 32) {
            const enabled = ownList.querySelector('[name="enabled"]:checked') ||
              form.querySelector('[name="useForProxyRules"]:checked') || form.elements.warpUseForProxyRules;
            return [enabled, 'optionsTooManyConnections'];
          }
          return first ? [first, 'optionsEnableConnection'] : [addOwn, 'setupNeedProxy'];
        }
        return null;

      }

      function focusControl(control) {

        revealControl(control);
        control.focus({preventScroll: true});
        control.scrollIntoView({block: 'center'});

      }

      function renderFirstRun(focus = false) {

        const current = controller.snapshot();
        const configuration = current.configuration;
        const previousFocus = firstRun.contains(document.activeElement) ?
          document.activeElement : previousSetupFocus;
        previousSetupFocus = null;
        const focusedAction = previousFocus && previousFocus.dataset.setupAction;
        Ui.clear(firstRun);
        const currentSection = view && view.location.hash.slice(1);
        const setupVisible = showFirstRun(current, setupVisibilityOverride);
        firstRun.classList.toggle('setup-card', setupVisible);
        actions.hidden = setupVisible &&
          (currentSection === 'overview' || !NAV_ITEMS.some(([id]) => id === currentSection));
        overviewStatus.hidden = setupVisible && setupStep !== 'verify';
        if (!setupVisible) {
          const start = Ui.appendText(firstRun, 'button', t('setupOpen'));
          start.type = 'button';
          start.dataset.setupAction = 'setupOpen';
          start.disabled = current.pending;
          start.addEventListener('click', () => {
            setupVisibilityOverride = true;
            renderFirstRun(true);
            renderOverview();
          });
          if (!focus && focusedAction === 'setupOpen' && !start.disabled) start.focus();
          else if (focus || previousFocus) overviewHeading.focus();
          return;
        }

        if (setupStep === 'verify' && (!configuration.active || configuration.pending || current.dirty)) {
          setupStep = 'review';
        }
        overviewStatus.hidden = setupStep !== 'verify';
        const permissionRequired = current.capabilities.privateWindowAccess !== 'GRANTED';
        let title;
        if (permissionRequired) {
          const permission = Ui.renderPrivateAccessOnboarding(firstRun, current.capabilities, {
            checkAgain: () => controller.load(),
            pending: current.pending,
            translate: t,
          });
          permission.check.classList.add('primary');
          permission.check.dataset.setupAction = 'permissionCheckAgain';
          title = permission.notice.querySelector('h3');
        } else {
          const steps = Ui.append(firstRun, 'ol', 'setup-progress');
          for (const [step, label] of [
            ['choose', 'setupProgressSource'], ['review', 'setupProgressReview'],
            ['verify', 'setupProgressVerify'],
          ]) {
            const item = Ui.appendText(steps, 'li', t(label));
            if (step === setupStep) item.setAttribute('aria-current', 'step');
          }
          title = Ui.appendText(firstRun, 'h3', t({
            choose: 'setupChoose', review: 'setupReview', verify: 'setupVerify',
          }[setupStep]));
        }
        title.id = 'first-run-step-title';
        title.tabIndex = -1;
        const setupActions = document.createElement('div');
        setupActions.className = 'setup-actions';
        function button(key, handler, primary = false) {
          const control = Ui.appendText(setupActions, 'button', t(key), primary ? 'primary' : '');
          control.type = 'button';
          control.dataset.setupAction = key;
          control.disabled = current.pending;
          control.addEventListener('click', handler);
          return control;
        }
        function changeStep(step) {
          setupStep = step;
          renderFirstRun(true);
        }
        function close() {
          setupVisibilityOverride = false;
          renderOverview();
          renderFirstRun(true);
        }

        if (permissionRequired) {
          button('setupLater', close);
        } else if (setupStep === 'choose') {
          const intro = Ui.append(firstRun, 'div', 'setup-choice-intro');
          const help = Ui.appendText(intro, 'p', t('setupSourceHelp'), 'muted');
          help.id = 'first-run-source-help';
          const bring = Ui.appendText(intro, 'button', t('setupBringList'), 'quiet');
          bring.dataset.setupList = '';
          bring.type = 'button';
          bring.onclick = () => {
            navigateTo('site-rules');
            const add = root.querySelector('[data-bulk-open]');
            if (add) add.click();
          };
          const connections = Ui.append(intro, 'details', 'setup-connection-help');
          Ui.appendText(connections, 'summary', t('setupConnectionTitle'));
          Ui.appendText(connections, 'p', t('setupConnectionHelp'), 'muted');
          const choices = Ui.append(firstRun, 'fieldset', 'setup-choice-list');
          choices.setAttribute('aria-labelledby', title.id);
          choices.setAttribute('aria-describedby', help.id);
          const next = button('setupNext', () => {
            if (sourceSelect.value !== setupSource) {
              localServiceReady = false;
              sourceSelect.value = setupSource;
              sourceSelect.dispatchEvent(new view.Event('change', {bubbles: true}));
            }
            changeStep('review');
          }, true);
          next.disabled = current.pending || !setupSource;
          for (const [source, titleKey, helpKey, hint = helpKey] of SETUP_SOURCES) {
            const label = Ui.append(choices, 'label', 'setup-choice');
            const input = Ui.append(label, 'input');
            input.type = 'radio';
            input.name = 'first-run-source';
            input.value = source;
            input.dataset.setupAction = `source-${source}`;
            input.checked = setupSource === source;
            input.disabled = current.pending;
            input.addEventListener('change', () => {
              setupVisibilityOverride = true;
              setupSource = source;
              next.disabled = false;
            });
            const copy = Ui.append(label, 'span', 'setup-choice-copy');
            Ui.appendText(copy, 'strong', t(titleKey));
            Ui.appendText(copy, 'span', t(hint), 'muted');
          }
          button('setupSourceSettings', () => navigateTo('automatic-routing'));
          button('setupLater', close);
        } else if (setupStep === 'review') {
          setupSource = sourceSelect.value;
          const [, sourceTitle, sourceHelp] =
            SETUP_SOURCES.find(([source]) => source === setupSource);
          const antizapret = setupSource === 'antizapret-local';
          const antizapretDataReady = antizapretPrepared ||
            (current.settings.source === 'antizapret-local' && current.capabilities.providerDatasetAvailable);
          const setup = sourceSetup();
          const stage = firstRunReview(current, Object.assign({}, setup, {
            localServiceReady,
            antizapretPrepared: antizapretDataReady,
            antifilterPrepared: current.errorCode !== 'ANTIFILTER_PREPARATION_REQUIRED' &&
              (antifilterPrepared || ['ANTIFILTER_PREPARED', 'RULIST_PREPARED'].includes(current.notice) ||
                (current.settings.source === 'antifilter' && current.capabilities.providerDatasetAvailable)),
          }));
          Ui.appendText(firstRun, 'p', t('setupSourceSelected', [t(sourceTitle)]));
          const reviewHelp = antizapret && antizapretDataReady ? 'setupListHelp' : sourceHelp;
          Ui.appendText(firstRun, 'p', t(reviewHelp));
          const privacy = Ui.append(firstRun, 'details', 'proxy-editor');
          Ui.appendText(privacy, 'summary', t('setupProxyPrivacyTitle'));
          Ui.appendText(privacy, 'p', t('setupProxyPrivacy'));
          if (!current.pending && (current.errorCode || localError)) {
            const key = operationErrorKey(current, localError);
            const alreadyGuided = current.notice === 'APPLY_FAILED_SAFE' && key === 'optionsErrorGeneric' ||
              current.notice === 'SAVE_FAILED' && sourceErrorStage(current.errorCode, setup) === stage ||
              stage === 'reload' && key === firstRunBlockReason(current);
            if (!alreadyGuided) {
              Ui.appendText(firstRun, 'p', t(key), 'status error').setAttribute('role', 'alert');
            }
            if (current.notice === 'APPLY_FAILED_SAFE') {
              Ui.appendText(firstRun, 'p', t('unifiedApplyFailed'), 'status warning');
            }
          }
          const suggest = (text, action, handler) => {
            Ui.appendText(firstRun, 'p', t(text), 'status');
            button(action, handler, true);
          };
          if (stage === 'waiting') {
            Ui.appendText(firstRun, 'p', t(current.applying || configuration.applying ?
              'unifiedApplying' : 'setupWaiting'), 'status').setAttribute('role', 'status');
          } else if (stage === 'reload') {
            const reason = Ui.appendText(firstRun, 'p', t(firstRunBlockReason(current)), 'status warning');
            reason.id = 'first-run-block-reason';
            reason.setAttribute('role', 'status');
            const retry = button('actionRetry', () => controller.load(), true);
            retry.setAttribute('aria-describedby', reason.id);
          } else if (stage === 'conflict') {
            suggest('unifiedConflict', 'unifiedDiscard', () => {
              draftFields = null;
              renderedRevision = null;
              localError = null;
              controller.discard();
            });
          } else if (stage === 'prepare') {
            suggest('antifilterPreparationRequired', 'antifilterPrepare', async () => {
              if (await controller.prepareAntifilter(form.elements.useRulistFallback.checked)) {
                antifilterPrepared = true;
                renderFirstRun(true);
              }
            });
          } else if (stage === 'prepareAntizapret') {
            Ui.appendText(firstRun, 'p', antizapretStatusText(configuration, 'antizapretPreparationRequired'),
                'status').setAttribute('role', 'status');
            const download = button('antizapretDownload', () => prepareAntizapret(null), true);
            const importPac = button('antizapretImport', () => pacFile.click());
            download.disabled = importPac.disabled = antizapretBusy;
          } else if (['connections', 'consent', 'enableSource'].includes(stage)) {
            const [control, key] = sourceAction(stage, setup);
            const section = control.closest('.section').id;
            const action = NAV_ITEMS.find(([id]) => id === section)[1];
            suggest(stage === 'consent' ? 'setupAntifilterConsent' : key, action, () => focusControl(control));
            if (stage === 'connections' && section !== 'advanced') {
              button('optionsNavAdvanced', () => navigateTo('advanced'));
            }
          } else if (stage === 'ruleConnection') {
            suggest('rulesNeedConnection', 'rulesSetupConnection', () => navigateTo('proxy-connections'));
          } else if (stage === 'localService') {
            suggest('setupStartService', 'setupServiceReady', () => {
              localServiceReady = true;
              renderFirstRun(true);
            });
          } else if (stage === 'save') {
            suggest('setupSaveHelp', 'actionSave', () => form.requestSubmit());
          } else if (stage === 'repairSource') {
            suggest('setupRepairSource', 'optionsNavMaintenance', () => navigateTo('maintenance'));
            button('optionsNavAutomaticRouting', () => navigateTo('automatic-routing'));
          } else if (stage === 'verify') {
            button('setupVerify', () => changeStep('verify'), true);
          } else {
            suggest('setupApplyHelp', 'unifiedApply', async () => {
              if (await controller.applySaved()) {
                const applied = controller.snapshot().configuration;
                if (applied.active && !applied.pending &&
                    applied.savedRevision === current.revision) {
                  changeStep('verify');
                }
              }
            });
            for (const category of configuration.pendingCategories) {
              Ui.appendText(firstRun, 'p', t(`unifiedCategory_${category}`), 'pill warning');
            }
          }
          if (setupSource === 'manual' && stage !== 'ruleConnection') {
            if (setup.proxyCandidateCount) button('optionsNavSiteRules', () => navigateTo('site-rules'));
            else button('optionsNavProxyConnections', () => navigateTo('proxy-connections'));
          }
          button('setupBack', () => changeStep('choose'));
          button('setupLater', close);
        } else {
          if (seenEffectiveId !== configuration.effectiveId) siteResult = null;
          seenEffectiveId = configuration.effectiveId;
          const help = document.defaultView.rucbRoutingDataStatus.setupGuidance({
            result: siteResult, manual: current.settings.source === 'manual',
            hasProxy: current.operational.diagnostics.enabledProxyCount > 0,
            hasProxyRule: current.settings.rules.proxy.length > 0,
          });
          const status = {opened: 'setupSiteConfirmed', failed: 'setupSiteFailed',
            partial: 'setupSitePartial'};
          Ui.appendText(firstRun, 'p', t('setupApplied'), 'status success');
          if (!siteResult || help) Ui.appendText(firstRun, 'p', t(help || 'setupVerifyHelp'));
          Ui.appendText(firstRun, 'p', t(status[siteResult] || 'setupSiteUnchecked'), 'status')
              .setAttribute('role', 'status');
          const connections = help === 'setupManualConnectionHelp';
          if (connections) {
            button('optionsNavProxyConnections', () => navigateTo('proxy-connections'), true);
          } else if (help === 'optionsSetupSiteFailureHelp') {
            button('optionsNavSiteRules', () => navigateTo('site-rules'), true);
          }
          if (siteResult !== 'opened') {
            for (const [value, key] of [['opened', 'setupSiteOpened'],
              ['failed', 'setupSiteDidNotOpen'], ['partial', 'setupPartialAction']]) {
              if (value === siteResult) continue;
              button(key, () => {
                siteResult = value;
                renderFirstRun(true);
              }, !siteResult && !connections && value === 'opened');
            }
          }
          button('setupFinish', close);
        }
        firstRun.appendChild(setupActions);
        const replacement = focusedAction && firstRun.querySelector(`[data-setup-action="${focusedAction}"]`);
        if (focus || (previousFocus && (!replacement || replacement.disabled))) title.focus();
        else if (replacement) replacement.focus();

      }
      let status;
      let updateConfigurationActions;
      let describedControl = null;
      const fieldError = Ui.append(form, 'p', 'status error');
      fieldError.id = 'source-save-error';
      fieldError.hidden = true;
      fieldError.setAttribute('role', 'alert');

      function clearFieldError() {

        if (!describedControl) return;
        const ids = describedControl.getAttribute('aria-describedby').split(' ')
            .filter((id) => id !== fieldError.id);
        if (ids.length) describedControl.setAttribute('aria-describedby', ids.join(' '));
        else describedControl.removeAttribute('aria-describedby');
        describedControl = null;
        fieldError.hidden = true;
        fieldError.textContent = '';

      }

      function showSaveError() {

        if (!form.isConnected || state.notice !== 'SAVE_FAILED' ||
            state.pending || !state.editable) return;
        const setup = sourceSetup();
        const action = sourceAction(sourceErrorStage(state.errorCode, setup), setup);
        if (!action || action[0].disabled) return;
        const [control, key] = action;
        clearFieldError();
        describedControl = control;
        const prior = control.getAttribute('aria-describedby') || '';
        control.setAttribute('aria-describedby', (prior + ' ' + fieldError.id).trim());
        const anchor = control.closest('label') || control;
        anchor.after(fieldError);
        fieldError.hidden = false;
        fieldError.textContent = t(key);
        status.hidden = true;
        focusControl(control);

      }

      function renderActions() {

        Ui.clear(actions);
        actions.setAttribute('aria-label', t('unifiedActions'));
        const configurationStatus = Ui.appendText(actions, 'p', '', 'configuration-status');
        configurationStatus.id = 'configuration-status';
        configurationStatus.setAttribute('role', 'status');
        const buttons = Ui.append(actions, 'div', 'form-action-buttons');
        const save = Ui.append(buttons, 'button', 'primary');
        save.type = 'submit';
        save.textContent = t('actionSave');
        const apply = Ui.append(buttons, 'button');
        apply.type = 'button';
        apply.textContent = t('unifiedApply');
        apply.addEventListener('click', () => {
          controller.applySaved();
        });
        const connect = Ui.appendText(buttons, 'button', t('rulesSetupConnection'), 'setup-connection');
        connect.type = 'button';
        connect.setAttribute('aria-describedby', configurationStatus.id);
        connect.addEventListener('click', () => focusControl(addOwn));
        const reload = Ui.append(buttons, 'button');
        reload.type = 'button';
        reload.textContent = t('unifiedDiscard');
        reload.addEventListener('click', () => {
          draftFields = null;
          renderedRevision = null;
          localError = null;
          controller.discard();
        });
        let statusKey = 'optionsReady';
        let statusClass = 'status';
        if (state.notice === 'APPLY_FAILED_SAFE') {
          statusKey = 'unifiedApplyFailed';
          statusClass = 'status warning';
        } else if (localError || state.errorCode) {
          statusKey = operationErrorKey(state, localError);
          statusClass = 'status error';
        } else if (state.notice === 'REVISION_CONFLICT') {
          statusKey = 'unifiedConflict';
          statusClass = 'status warning';
        } else if (state.notice === 'SAVED') {
          statusKey = state.configuration.active && state.configuration.pending ? 'unifiedSavedActive' : 'optionsSaved';
          statusClass = 'status success';
        } else if (state.notice === 'APPLIED') {
          statusKey = 'optionsApplied';
          statusClass = 'status success';
        } else if (['ANTIFILTER_PREPARED', 'RULIST_PREPARED'].includes(state.notice)) {
          statusKey = state.notice === 'RULIST_PREPARED' ? 'rulistPrepared' : 'antifilterPrepared';
          statusClass = 'status success';
        } else if (state.notice === 'UPDATE_DEFERRED') {
          statusKey = 'providerUpdateDeferred';
          statusClass = 'status warning';
        } else if (state.notice === 'UPDATE_UNCHANGED') {
          statusKey = 'providerUpdateUnchanged';
          statusClass = 'status success';
        } else if (state.notice === 'UPDATE_CHECKED' || state.notice === 'UPDATE_INSTALLED') {
          statusKey = state.notice === 'UPDATE_INSTALLED' ? 'providerUpdateInstalled' : 'providerUpdateChecked';
          statusClass = 'status success';
        } else if (!state.editable) {
          statusKey = 'optionsReadOnlyShort';
          statusClass = 'status warning';
        }
        status = Ui.appendText(actions, 'p', t(statusKey),
            statusKey === 'optionsReady' ? 'muted technical-note' : statusClass);
        if (state.notice === 'APPLY_FAILED_SAFE' && userErrorKey(state.errorCode) !== 'optionsErrorGeneric') {
          status.textContent += ` ${t(userErrorKey(state.errorCode))}`;
        }
        status.setAttribute('aria-live', 'polite');
        if (state.notice !== 'SAVE_FAILED') clearFieldError();
        // A blocked Apply already has its reason next to the disabled control.
        status.hidden = !fieldError.hidden ||
          state.notice === 'APPLY_FAILED' && statusKey === applyBlockReason(state);
        if (state.readFailed) {
          const retry = Ui.appendText(buttons, 'button', t('actionRetry'), 'primary');
          retry.type = 'button';
          retry.disabled = state.pending;
          retry.dataset.operational = 'true';
          retry.addEventListener('click', () => controller.load());
        }
        apply.setAttribute('aria-describedby', configurationStatus.id);
        const categories = state.configuration && state.configuration.pendingCategories || [];
        for (const category of categories) Ui.appendText(actions, 'span', t(`unifiedCategory_${category}`), 'pill warning');

        for (const control of form.elements) {
          control.disabled = control.dataset.pageEdge === 'true' ||
            disabled && control.dataset.operational !== 'true';
        }
        healthButton.disabled = state.pending ||
          state.capabilities.runtimeState !== 'READY';
        checkUpdate.disabled = state.pending || state.readFailed || !update.updateConfigured;
        installUpdate.disabled = state.pending || state.readFailed || !state.editable ||
          !update.updateConfigured || !update.updateAvailable;
        download.disabled = state.pending;
        reload.disabled = state.pending;
        updateConfigurationActions = () => {

          const current = controller.snapshot();
          const configuration = current.configuration || {};
          antizapretStatus.textContent = antizapretStatusText(configuration);
          configurationStatus.textContent = t(current.applying || configuration.applying ? 'unifiedApplying' :
            current.readFailed ? 'optionsReadFailed' : current.stale ? 'unifiedConflict' :
              current.dirty ? 'unifiedUnsaved' : configuration.blocked ? 'unifiedBlocked' :
                !configuration.active ? 'unifiedInactive' :
                  configuration.pending ? 'unifiedPending' : 'unifiedActive');
          if (current.applying && configuration.active) configurationStatus.textContent += ` ${t('unifiedPreparing')}`;
          const reason = applyBlockReason(current);
          const missing = !reason && needsRuleConnection(current.settings);
          const firstConnection = missing && !configuration.active && !configuration.effectiveId;
          connect.hidden = !missing;
          connect.classList.toggle('primary', firstConnection);
          addOwn.classList.toggle('primary', !available.length && !current.dirty);
          apply.hidden = firstConnection;
          apply.disabled = Boolean(reason) || firstConnection;
          if (missing) configurationStatus.textContent += ` · ${t('rulesNeedConnection')}`;
          if (reason && !current.readFailed && !current.stale &&
              !current.pending && !configuration.applying) {
            configurationStatus.textContent += ` · ${t(reason)}`;
          }
          save.disabled = disabled || current.readFailed || current.stale || configuration.applying;
          save.classList.toggle('primary', current.dirty && !save.disabled);
          apply.classList.toggle('primary', !apply.disabled);
          renderFirstRun();

        };

      }
      renderActions();

      refreshView = (next) => {
        state = next;
        disabled = !state.editable || state.pending;
        root.setAttribute('aria-busy', state.pending ? 'true' : 'false');
        showLocalAvailability();
        renderMessages();
        renderOverview();
        renderMaintenance();
        renderActions();
        updateConfigurationActions();
      };
      if (!state.dirty) baselineFields = formValues(form);
      if (state.dirty && draftFields) restoreValues(form, draftFields);
      renderSourceHints();
      function recordEdit() {

        const previous = controller.snapshot().notice;
        clearFieldError();
        localError = null;
        status.hidden = false;
        draftFields = formValues(form);
        controller.edit(changedRules.size > 0 ||
          JSON.stringify(draftFields) !== JSON.stringify(baselineFields));
        if (previous && !controller.snapshot().notice) {
          status.textContent = t('optionsReady');
          status.className = 'muted technical-note';
        }
        updateConfigurationActions();

      }
      form.addEventListener('input', recordEdit);
      form.addEventListener('change', recordEdit);
      updateConfigurationActions();
      renderOverview();
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        localError = null;
        const {issue: problem, rows} = editedRuleRows(ruleRows, originalRules);
        if (problem) {
          rulePager.reveal(problem.index);
          const host = form.querySelector(`[data-rule="${problem.index}"] [name="ruleHost"]`);
          host.setCustomValidity(t(problem.message));
          host.reportValidity();
          return;
        }
        let submission;
        try {
          const values = collect(form);
          submission = withRuleEdits(values, rows, originalRules);
        } catch (error) {
          localError = error.code || 'UI_VALIDATION_FAILED';
          const invalid = form.querySelector(':invalid');
          if (invalid) invalid.reportValidity();
          status.textContent = t('optionsErrorValidation');
          renderFirstRun();
          return;
        }
        if (!await controller.save(submission)) showSaveError();
      });
      form.addEventListener('click', (event) => {
        const button = event.target.closest('button[data-action]');
        if (!button || disabled) {
          return;
        }
        localError = null;
        try {
          const action = button.dataset.action;
          const index = Number(button.dataset.index);
          if (action === 'rule-add' || action === 'rule-remove') {
            const removeButtons = () =>
              Array.from(rules.querySelectorAll('[data-action="rule-remove"]'));
            const position = removeButtons().indexOf(button);
            if (action === 'rule-add') {
              ruleRows.push({host: '', route: 'PROXY', scope: 'HOST'});
              rulePager.reveal(ruleRows.length - 1);
            } else {
              ruleRows.splice(index, 1);
              rulePager.filter(ruleOffset);
            }
            changedRules.clear();
            if (ruleRows.length !== originalRules.length) changedRules.add('length');
            ruleRows.forEach((_row, i) => updateRuleDirty(i));
            recordEdit();
            if (action === 'rule-add') {
              rules.querySelector(`[data-rule="${ruleRows.length - 1}"] [name="ruleHost"]`).focus();
            } else {
              const nearby = removeButtons();
              const target = nearby[Math.min(position, nearby.length - 1)] ||
                rules.querySelector(ruleRows.length ?
                  '[data-rule-filter]' : '[data-action="rule-add"]');
              target.focus();
            }
            return;
          }
          draft = collect(form, action === 'own-remove' ? index : -1);
          if (action === 'own-add') {
            draft.ownProxies.push(newOwnProxy(uniqueId('own', draft.ownProxies)));
          } else if (action === 'warp-add') {
            draft.warp.candidates.push(newWarpCandidate(
                uniqueId('warp', draft.warp.candidates),
            ));
          } else if (action === 'own-remove') {
            draft.ownProxies.splice(index, 1);
          } else if (action === 'warp-remove') {
            draft.warp.candidates.splice(index, 1);
          } else if (action === 'own-up' || action === 'own-down') {
            move(draft.ownProxies, index, action.endsWith('up') ? -1 : 1);
          } else if (action === 'warp-up' || action === 'warp-down') {
            move(
                draft.warp.candidates,
                index,
                action.endsWith('up') ? -1 : 1,
            );
          }
          draftFields = null;
          controller.edit();
          render(controller.snapshot(), false, action);
        } catch (error) {
          if (!form.reportValidity()) return;
          localError = error.code || 'UI_VALIDATION_FAILED';
          render(controller.snapshot());
        }
      });
      activateSection();
      if (focusOwn === 'own-add') {
        focusControl(ownList.lastElementChild.querySelector('[name="host"]'));
      } else if (focusOwn === 'own-remove') {
        recordEdit();
        focusControl(addOwn);
      } else if (Number.isInteger(focusedIndex) && focusedIndex >= 0 &&
          form.elements[focusedIndex]) {
        const editor = form.elements[focusedIndex].closest('details');
        if (editor) editor.open = true;
        form.elements[focusedIndex].focus();
      }

    }

    function nonRuleFields(form) {

      return Array.from(form.elements).filter((input) => input.name && !input.closest('[data-rule]'));

    }

    function formValues(form) {

      return nonRuleFields(form).map((input) =>
        ({name: input.name, value: input.value, checked: input.checked}));

    }

    function restoreValues(form, values) {

      nonRuleFields(form).forEach((input, index) => {
        const value = values[index];
        if (value && value.name === input.name) {
          input.value = value.value;
          input.checked = value.checked;
        }
      });

    }

    if (browserApi.storage && browserApi.storage.onChanged) {
      browserApi.storage.onChanged.addListener((_changes, area) => {
        if (area === 'local') controller.refresh();
      });
    }
    if (browserApi.runtime.onMessage) {
      browserApi.runtime.onMessage.addListener((message, sender) => {
        if (sender && sender.id === browserApi.runtime.id && message &&
            message.type === 'firefox.status.changed' && Object.keys(message).length === 1) {
          void controller.refresh();
        }
      });
    }
    controller.load();
    return controller;

  }

  return Object.freeze({
    CANDIDATE_TYPES,
    NAV_ITEMS,
    appendDefinition,
    applyBlockReason,
    canApplySaved,
    createController,
    credentialPayload,
    diagnosticsExport,
    editableFromCapabilities,
    editedRuleRows,
    firstRunBlockReason,
    firstRunReview,
    mount,
    newOwnProxy,
    operationErrorKey,
    parseRuleLines,
    providerUpdateView,
    renderProviderUpdateStatus,
    ruleIssue,
    ruleRowsFromRules,
    rulesFromRuleRows,
    withRuleEdits,
    savedListKey,
    separateList,
    showFirstRun,
    sourceErrorStage,
    userErrorKey,
    validateCandidate,
    validateProviderUpdateStatus,
    validateSettingsResult,
  });

});
