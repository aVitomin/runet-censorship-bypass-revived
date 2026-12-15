'use strict';
/* global globalThis, module, require */

(function publishFirefoxPopup(root, factory) {

  const runtime = typeof module === 'object' && module.exports ?
    require('../shared/ui-runtime') : root.rucbFirefoxUi;
  const dataStatus = typeof module === 'object' && module.exports ?
    require('../../../shared/routing-data-status') : root.rucbRoutingDataStatus;
  const api = factory(runtime, dataStatus);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
    return;
  }
  root.rucbFirefoxPopup = api;
  root.document.addEventListener('DOMContentLoaded', () => {
    api.mount(root.document, root.browser);
  });

})(typeof globalThis === 'object' ? globalThis : this, function(Ui, DataStatus) {

  const SITE_KEYS = Object.freeze([
    'patterns', 'proxyCandidateAvailable', 'revision', 'route',
    'schemaVersion', 'target',
  ]);
  const TARGET_KEYS = Object.freeze(['controllable', 'host', 'reasonCode']);
  const ROUTE_KEYS = Object.freeze(['mode', 'pattern', 'scope']);
  const PATTERN_KEYS = Object.freeze([
    'exact', 'wildcard', 'wildcardAvailable',
  ]);
  const MODES = Object.freeze(['AUTO', 'PROXY', 'DIRECT']);
  const SCOPES = Object.freeze(['HOST', 'DOMAIN']);

  function presentation(capabilities, controlLevel) {

    const value = Ui.validateCapabilities(capabilities);
    const privateRequired = value.privateWindowAccess !== 'GRANTED';
    const privateHelp = value.privateWindowAccess === 'DENIED' ?
      'popupHelpPrivateRequired' : 'permissionPrivateAccessUnknown';
    const ownsProtectedIntent = value.durableIntent === 'ON' ||
      value.runtimeState === 'READY';
    const disable = value.durableIntent === 'ON' ? 'DISABLE' : 'NONE';
    if (value.recoveryStatus === 'BLOCKED_CONTROL_LOSS' ||
        value.recoveryFailureCode === 'CONTROL_LOSS') {
      return Object.freeze({
        kind: 'EXTERNAL', tone: 'error',
        action: disable,
        titleKey: 'popupStateExternal', helpKey: 'popupHelpExternal',
      });
    }
    if (privateRequired && ownsProtectedIntent) {
      return Object.freeze({
        kind: 'BLOCKED', tone: 'error', action: disable,
        titleKey: 'popupStateUnavailable', helpKey: privateHelp,
      });
    }
    if (value.runtimeState === 'READY') {
      const recovered = value.recoveryStatus === 'RECOVERED';
      return Object.freeze({
        kind: recovered ? 'RECOVERED' : 'ACTIVE',
        tone: 'success',
        action: 'DISABLE',
        titleKey: recovered ? 'popupStateRecovered' : 'popupStateActive',
        helpKey: recovered ? 'popupHelpRecovered' : 'popupHelpActive',
      });
    }
    if (value.runtimeState === 'INITIALIZING' ||
        value.recoveryStatus === 'INITIALIZING') {
      return Object.freeze({
        kind: 'INITIALIZING', tone: 'warning', action: 'NONE',
        titleKey: 'popupStateInitializing', helpKey: 'popupHelpInitializing',
      });
    }
    if (value.runtimeState === 'FAILED' ||
        value.recoveryStatus.startsWith('BLOCKED') ||
        value.recoveryStatus.includes('FAILED')) {
      // This describes only the webRequest guard, not ownership of the exact floor.
      const guarded = value.runtimeState === 'FAILED' && value.durableIntent === 'ON' &&
        controlLevel === 'controlled_by_this_extension' && !privateRequired;
      return Object.freeze({
        kind: 'BLOCKED', tone: 'error',
        action: disable,
        titleKey: guarded ? 'popupStateBlocked' : 'popupStateUnavailable',
        helpKey: guarded ? 'popupHelpBlocked' : 'popupHelpRecoveryFailed',
      });
    }
    return Object.freeze({
      kind: 'OFF', tone: '', action: privateRequired ? 'NONE' : 'ENABLE',
      titleKey: 'popupStateOff',
      helpKey: privateRequired ? privateHelp :
        !value.providerDatasetAvailable ? 'popupHelpDatasetMissing' :
          'popupHelpOff',
    });

  }

  function userErrorKey(code) {

    if (code === 'PRIVATE_ACCESS_REQUIRED') {
      return 'popupErrorPrivateAccess';
    }
    if (code === 'PRIVATE_ACCESS_CHECK_FAILED') {
      return 'popupErrorPrivateAccessCheck';
    }
    if (String(code).includes('DATASET')) {
      return 'popupErrorDataset';
    }
    if (code === 'SITE_PROXY_CANDIDATE_UNAVAILABLE') {
      return 'popupErrorProxyCandidate';
    }
    if (code === 'SETTINGS_REVISION_CONFLICT' ||
        code === 'STALE_REVISION') {
      return 'popupErrorRevision';
    }
    if (String(code).includes('PRODUCT_CONFIG') ||
        String(code).includes('SETTINGS') ||
        code === 'REQUIRED_CREDENTIAL_MISSING') {
      return 'popupErrorSettings';
    }
    return 'popupErrorGeneric';

  }

  function validRoute(route) {

    return Ui.hasExactKeys(route, route && route.overlap === true ?
      [...ROUTE_KEYS, 'overlap'] : ROUTE_KEYS) && MODES.includes(route.mode) &&
      SCOPES.includes(route.scope) && typeof route.pattern === 'string';

  }

  function validateSiteState(value) {

    if (!Ui.hasExactKeys(value, SITE_KEYS) || value.schemaVersion !== 1 ||
        !Number.isSafeInteger(value.revision) || value.revision < 0 ||
        !Ui.hasExactKeys(value.target, TARGET_KEYS) ||
        typeof value.target.controllable !== 'boolean' ||
        typeof value.target.host !== 'string' ||
        (value.target.reasonCode !== null &&
          typeof value.target.reasonCode !== 'string') ||
        typeof value.proxyCandidateAvailable !== 'boolean') {
      throw Ui.rpcError('UI_RPC_FAILED');
    }
    if (!value.target.controllable) {
      if (value.route !== null || value.patterns !== null ||
          value.target.host !== '') {
        throw Ui.rpcError('UI_RPC_FAILED');
      }
    } else if (!validRoute(value.route) ||
        !Ui.hasExactKeys(value.patterns, value.patterns && value.patterns.domainHasRules === true ?
          [...PATTERN_KEYS, 'domainHasRules'] : PATTERN_KEYS) ||
        typeof value.patterns.exact !== 'string' ||
        typeof value.patterns.wildcard !== 'string' ||
        typeof value.patterns.wildcardAvailable !== 'boolean') {
      throw Ui.rpcError('UI_RPC_FAILED');
    }
    return Object.freeze(Ui.clone(value));

  }

  function isDraftDirty(site, draft) {

    return Boolean(site && site.target.controllable && draft &&
      (site.route.mode !== draft.mode ||
        draft.mode !== 'AUTO' && site.route.scope !== draft.scope));

  }

  function activationAllowed(capabilities) {

    const value = Ui.validateCapabilities(capabilities);
    return value.activationSupported && value.providerDatasetAvailable &&
      value.privateWindowAccess === 'GRANTED';

  }

  function createController(options = {}) {

    const rpc = options.rpc;
    const getActiveTabUrl = options.getActiveTabUrl;
    const changed = typeof options.changed === 'function' ?
      options.changed : () => {};
    if (!rpc || typeof rpc.call !== 'function' ||
        typeof getActiveTabUrl !== 'function') {
      throw Ui.rpcError('UI_RPC_FAILED');
    }
    let state = {
      capabilities: null,
      errorCode: null,
      operation: null,
      operational: null,
      pending: false,
      site: null,
      savedRoute: null,
      tabUrl: '',
      configuration: null,
      notice: null,
      routingData: null,
      routingUpdateResult: null,
      recoveryCanClear: null,
    };

    function snapshot() {

      return Object.freeze(Object.assign({}, state));

    }

    function emit() {

      changed(snapshot());

    }

    async function readAll() {

      let tabUrl = '';
      try {
        const candidate = await getActiveTabUrl();
        tabUrl = typeof candidate === 'string' ? candidate : '';
      } catch (_error) {
        // An unreadable privileged tab is represented as uncontrollable.
      }
      if (state.recoveryCanClear !== null) state.recoveryCanClear = false;
      let result;
      try {
        result = await rpc.call({type: 'firefox.popup.get', tabUrl});
      } catch (error) {
        if (Ui.safeErrorCode(error) === 'SETTINGS_STATE_UNAVAILABLE') {
          state.recoveryCanClear = false;
          try {
            const capabilities = await rpc.call({type: 'firefox.capabilities.get'});
            state.recoveryCanClear = presentation(capabilities).action === 'DISABLE';
          } catch (_capabilityError) {
            // Retry stays available without a verified activation state.
          }
        }
        throw error;
      }
      const keys = ['capabilities', 'site', 'operational', 'configuration', 'routingData'];
      if (result && result.savedRoute && validRoute(result.savedRoute)) keys.push('savedRoute');
      if (!Ui.hasExactKeys(result, keys)) throw Ui.rpcError('UI_RPC_FAILED');
      const capabilities = Ui.validateCapabilities(result.capabilities);
      const site = validateSiteState(result.site);
      const operational = Ui.validateOperationalStatus(result.operational);
      const configuration = Ui.validateConfiguration(result.configuration);
      const routingData = DataStatus.validate(result.routingData);
      state.capabilities = capabilities;
      state.site = site;
      state.savedRoute = result.savedRoute ? Ui.clone(result.savedRoute) : null;
      state.operational = operational;
      state.configuration = configuration;
      state.routingData = routingData;
      state.tabUrl = tabUrl;
      state.recoveryCanClear = null;

    }

    async function refresh() {

      if (state.pending) {
        return false;
      }
      state = Object.assign({}, state, {
        errorCode: null, operation: 'REFRESH', pending: true,
      });
      emit();
      try {
        await readAll();
        return true;
      } catch (error) {
        state.errorCode = Ui.safeErrorCode(error);
        return false;
      } finally {
        state.operation = null;
        state.pending = false;
        emit();
      }

    }

    async function checkPrivateAccess() {

      if (state.pending) {
        return false;
      }
      state = Object.assign({}, state, {
        errorCode: null, operation: 'PRIVATE_ACCESS', pending: true,
      });
      emit();
      try {
        state.capabilities = Ui.validateCapabilities(await rpc.call({
          type: 'firefox.capabilities.get',
        }));
        state.configuration = Ui.validateConfiguration(await rpc.call({type: 'firefox.configuration.get'}));
        return true;
      } catch (error) {
        state.errorCode = Ui.safeErrorCode(error);
        return false;
      } finally {
        state.operation = null;
        state.pending = false;
        emit();
      }

    }

    async function operate(kind, draft = null, applyAll = false) {

      if (state.pending ||
          (kind === 'ENABLE' && (!state.configuration || state.recoveryCanClear !== null)) ||
          (kind === 'DISABLE' && state.recoveryCanClear === false)) {
        return false;
      }
      state = Object.assign({}, state, {
        errorCode: null, notice: null, operation: kind, pending: true,
      });
      emit();
      try {
        if (kind === 'ENABLE' && isDraftDirty(state.site, draft)) {
          const result = await rpc.call({
            type: 'firefox.site.apply',
            tabUrl: state.tabUrl,
            expectedRevision: state.configuration.savedRevision,
            expectedEffectiveId: state.configuration.effectiveId,
            mode: draft.mode,
            scope: draft.scope,
            applyAll,
          });
          if (!result.applied) {
            state.errorCode = Ui.safeErrorCode(result.errorCode);
            if (result.saved === true) {
              state.notice = result.previousActive === true ?
                'SITE_SAVED_NOT_APPLIED' : 'SITE_SAVED_APPLY_FAILED';
            }
            await readAll();
            return false;
          }
          await readAll();
        } else {
          const type = kind === 'ENABLE' ?
            'firefox.activation.apply' : 'firefox.activation.clear';
          await rpc.call(kind === 'ENABLE' ?
            {type, expectedRevision: state.configuration.savedRevision,
              expectedEffectiveId: state.configuration.effectiveId} : {type});
          await readAll();
        }
        state.notice = 'APPLIED';
        return true;
      } catch (error) {
        state.errorCode = state.errorCode || Ui.safeErrorCode(error);
        try {
          await readAll();
        } catch (_refreshError) {
          // Keep the original sanitized operation error.
        }
        return false;
      } finally {
        state.operation = null;
        state.pending = false;
        emit();
      }

    }

    async function checkHealth() {

      if (state.pending) {
        return false;
      }
      state = Object.assign({}, state, {
        errorCode: null, operation: 'HEALTH', pending: true,
      });
      emit();
      try {
        Ui.validateHealth(await rpc.call({
          type: 'firefox.health.check',
          tabUrl: state.tabUrl,
        }));
        await readAll();
        return true;
      } catch (error) {
        state.errorCode = Ui.safeErrorCode(error);
        try {
          await readAll();
        } catch (_refreshError) {
          // Keep the original sanitized health error.
        }
        return false;
      } finally {
        state.operation = null;
        state.pending = false;
        emit();
      }

    }

    async function refreshRoutingData() {

      if (state.pending || !state.routingData || !state.routingData.canCheck ||
          state.routingData.updating) return false;
      state = Object.assign({}, state, {
        operation: 'DATA_UPDATE', pending: true, routingUpdateResult: null,
      });
      emit();
      try {
        const result = await rpc.call({type: 'firefox.routingData.refresh'});
        state.routingUpdateResult = result && DataStatus.RESULTS.includes(result.status) ?
          result.status : 'FAILED';
        await readAll();
        return state.routingUpdateResult !== 'FAILED';
      } catch (_error) {
        state.routingUpdateResult = 'FAILED';
        return false;
      } finally {
        state.operation = null;
        state.pending = false;
        emit();
      }

    }

    return Object.freeze({
      apply: (draft, applyAll) => operate('ENABLE', draft, applyAll),
      refreshRoutingData,
      checkHealth,
      checkPrivateAccess,
      clear: () => operate('DISABLE'),
      refresh,
      snapshot,
    });

  }

  function mount(document, browserApi) {

    const root = document.getElementById('popup-root');
    // Keep the native action popup's intrinsic width independent of its viewport.
    if (browserApi.tabs && typeof browserApi.tabs.getCurrent === 'function') {
      browserApi.tabs.getCurrent().then((tab) => {
        if (tab) document.body.classList.add('standalone');
      }).catch(() => undefined);
    }
    if (!root) {
      return null;
    }
    const t = (key, substitutions) =>
      Ui.translate(browserApi, key, substitutions);
    let draft = null;
    let renderedRevision = null;
    let resourceTab = null;
    const live = document.getElementById('popup-live');
    let lastAction = '';

    function finishRender(text, displaced) {

      if (live && live !== root) live.textContent = text;
      if (!displaced) return;
      let previous = lastAction && root.querySelector(`[data-action="${lastAction}"]`);
      if (!previous && lastAction === 'permissionCheckAgain') {
        previous = root.querySelector('[data-action="setupOpen"]');
      }
      const fallback = root.querySelector('.site-host') || root.querySelector('h1');
      const target = previous && !previous.disabled ? previous : fallback;
      if (target) {
        if (target === fallback) target.tabIndex = -1;
        target.focus();
      }

    }
    const controller = createController({
      rpc: Ui.createRpc(browserApi),
      async getActiveTabUrl() {

        if (!browserApi.tabs || typeof browserApi.tabs.query !== 'function') {
          return '';
        }
        const tabs = await browserApi.tabs.query({
          active: true,
          currentWindow: true,
        });
        resourceTab = tabs && tabs[0] || null;
        return tabs && tabs[0] && typeof tabs[0].url === 'string' ?
          tabs[0].url : '';

      },
      changed: render,
    });

    function openSettings(section = '') {

      if (section) {
        const url = browserApi.runtime.getURL(
            `pages/options/index.html#${section}`,
        );
        browserApi.tabs.create({url});
        return;
      }
      browserApi.runtime.openOptionsPage();

    }

    function modeDescription(mode, routingData) {

      if (mode === 'AUTO') return DataStatus.autoDescription(routingData, t);
      return t(mode === 'PROXY' ? 'popupProxyModeDescription' : 'popupDirectModeDescription');

    }

    function healthText(health) {

      if (health.status === 'OK') {
        return t('healthStatusOk');
      }
      if (health.status === 'ERROR') {
        return t('healthStatusError');
      }
      if (health.status === 'INCONCLUSIVE') {
        return t('healthStatusInconclusive');
      }
      return t('healthStatusUnknown');

    }

    function renderRoute(card, state, editable) {

      const site = state.site;
      if (!site.target.controllable) {
        Ui.appendText(
            card, 'p', t('popupPageCannotBeControlledHelp'), 'muted',
        );
        return;
      }
      const fieldset = Ui.append(card, 'fieldset', 'route-fieldset');
      const review = Boolean(state.savedRoute || site.route.overlap);
      const legacy = site.route.scope === 'DOMAIN' && site.route.pattern !== site.patterns.wildcard;
      if (review || legacy) {
        if (state.savedRoute && state.configuration.active) {
          const mode = t(`popupMode${site.route.mode}`);
          Ui.appendText(card, 'p', t('popupAppliedMode', [
            site.route.mode === 'AUTO' ? mode : mode + ' · ' + site.route.pattern,
          ]), 'pattern-preview');
        } else if (site.route.mode !== 'AUTO') {
          const mode = t(`popupMode${site.route.mode}`);
          Ui.appendText(card, 'p', t('popupRulePreview', [mode + ' · ' + site.route.pattern]),
              'pattern-preview');
        }
        if (site.route.overlap || state.savedRoute && state.savedRoute.overlap) {
          Ui.appendText(card, 'p', t('popupRuleOverlap'), 'status warning');
        }
        if (state.savedRoute) {
          const {mode, pattern} = state.savedRoute;
          const label = t(`popupMode${mode}`);
          Ui.appendText(card, 'p', t('popupSavedMatch', [mode === 'AUTO' ? label : label + ' · ' + pattern]),
              'status warning');
        }
        if (legacy && !review) {
          Ui.appendText(card, 'p', t('popupStoredScope'), 'muted');
        }
        action(card, 'optionsNavSiteRules', () => openSettings('site-rules'), state.pending);
      }
      Ui.appendText(
          fieldset, 'legend', t('popupSiteModeGroup', [site.target.host]),
          'sr-only',
      );
      const choices = Ui.append(fieldset, 'div', 'route-segments');
      for (const mode of MODES) {
        const label = Ui.append(choices, 'label', 'route-option');
        const input = Ui.append(label, 'input');
        input.type = 'radio';
        input.name = 'site-mode';
        input.value = mode;
        input.checked = draft.mode === mode;
        input.disabled = !editable || review;
        input.addEventListener('change', () => {
          if (input.checked) {
            draft.mode = mode;
            render(state, 'site-mode', mode);
          }
        });
        Ui.appendText(label, 'span', t(`popupMode${mode}`));
      }
      if (!review) {
        const description = draft.mode === 'AUTO' && site.route.mode !== 'AUTO' ?
          t('popupRemoveOverride') : modeDescription(draft.mode, state.routingData);
        Ui.appendText(card, 'p', description, 'muted route-help');
      }
      if (draft.mode !== 'AUTO' && !review) {
        const scope = Ui.append(card, 'fieldset', 'scope-fieldset');
        Ui.appendText(scope, 'legend', t('popupScope'));
        for (const value of SCOPES) {
          const label = Ui.append(scope, 'label', 'scope-option');
          const input = Ui.append(label, 'input');
          input.type = 'radio';
          input.name = 'site-scope';
          input.value = value;
          input.checked = draft.scope === value;
          input.disabled = !editable ||
            value === 'DOMAIN' && !site.patterns.wildcardAvailable;
          input.addEventListener('change', () => {
            if (input.checked) {
              draft.scope = value;
              render(state, 'site-scope', value);
            }
          });
          Ui.appendText(label, 'span', t(value === 'HOST' ?
            'popupHostOnly' : 'popupDomainAndSubdomains'));
        }
        const pattern = legacy && !isDraftDirty(site, draft) ? site.route.pattern :
          draft.scope === 'DOMAIN' &&
          site.patterns.wildcardAvailable ?
          site.patterns.wildcard : site.patterns.exact;
        Ui.appendText(
            card, 'p', t('popupRulePreview', [pattern]), 'pattern-preview',
        );
      }
    }

    function action(parent, label, callback, disabled, primary = false) {

      const button = Ui.appendText(parent, 'button', t(label), primary ? 'primary' : '');
      button.type = 'button';
      button.disabled = disabled;
      button.dataset.action = label;
      button.addEventListener('click', callback);
      return button;

    }

    function renderOperationError(parent, state) {

      if (!state.errorCode) return;
      const detail = ['SAVED_REVISION_CHANGED', 'SETTINGS_REVISION_CONFLICT', 'PENDING_CONFIRMATION_REQUIRED']
          .includes(state.errorCode) ? 'unifiedPopupConflict' : userErrorKey(state.errorCode);
      const summary = state.notice === 'SITE_SAVED_NOT_APPLIED' ? 'unifiedSiteSaved' :
        state.notice === 'SITE_SAVED_APPLY_FAILED' ? 'unifiedSiteSavedApplyFailed' : null;
      const text = summary ?
        [t(summary), detail === 'popupErrorGeneric' ? '' : t(detail)].filter(Boolean).join(' ') : t(detail);
      const error = Ui.appendText(parent, 'p', text, 'status error message');
      error.setAttribute('role', 'alert');

    }

    function healthAction(parent, health, pending, primary = false) {

      const button = action(parent, health.status === 'ERROR' ? 'healthCheckAgain' : 'healthCheckAction',
          () => controller.checkHealth(), pending, primary);
      button.dataset.action = 'checkHealth';

    }

    function renderDetails(state, health, showHealthAction, detailsOpen) {

      const tools = Ui.append(root, 'footer', 'panel-tools');
      const details = Ui.append(tools, 'details', 'facts-card');
      details.open = detailsOpen;
      Ui.appendText(details, 'summary', t('popupDetails')).dataset.action = 'popupDetails';
      const facts = Ui.append(details, 'div', 'details-body');
      if (health && showHealthAction) {
        Ui.appendText(facts, 'p', healthText(health), 'muted');
        healthAction(facts, health, state.pending);
      }
      DataStatus.render(facts, {
        status: state.routingData, pending: state.pending,
        result: state.routingUpdateResult, translate: t,
        onCheck: () => controller.refreshRoutingData(),
      });
      const resources = action(tools, 'resourcesTitle', () => {
        browserApi.tabs.create({url: browserApi.runtime.getURL(`pages/resources/index.html#${resourceTab.id}`)});
      }, !resourceTab || resourceTab.incognito !== false ||
        !Number.isSafeInteger(resourceTab.id) || !state.site.target.controllable);
      resources.classList.add('resource-action');

    }

    function render(state, focusName, focusValue) {

      if (state.site && state.site.target.controllable &&
          (!draft || state.savedRoute || state.site.route.overlap ||
            state.notice === 'APPLIED' && renderedRevision !== state.site.revision)) {
        draft = {
          mode: state.site.route.mode,
          scope: state.site.route.scope,
        };
        renderedRevision = state.site.revision;
      }
      const focused = document.activeElement;
      const displaced = focused && root.contains(focused);
      if (displaced && ['BUTTON', 'SUMMARY'].includes(focused.tagName)) lastAction = focused.dataset.action || '';
      const previousDetails = root.querySelector('details');
      Ui.clear(root);
      root.setAttribute('aria-busy', state.pending ? 'true' : 'false');
      document.title = t('popupTitle');
      const header = Ui.append(root, 'header', 'popup-header');
      const title = Ui.appendText(header, 'h1', 'RCB', 'popup-title');
      Ui.appendText(title, 'span', ' Revived', 'brand-edition');
      Ui.appendText(title, 'span', t('brandFullName'), 'brand-subtitle');
      Ui.appendText(title, 'span', ' · ' + t('popupCurrentSiteRouting'), 'sr-only');
      const settings = action(header, 'actionSettings', () => openSettings(), state.pending);
      settings.className = 'settings-button';
      const recovering = state.recoveryCanClear !== null;
      if (recovering || !state.capabilities || !state.site || !state.operational) {
        const loading = Ui.append(root, 'section', 'card control-card');
        const failed = recovering || Boolean(state.errorCode);
        Ui.appendText(loading, 'p', t(failed ? 'popupLoadFailed' : 'popupLoading'),
            failed ? 'status error' : 'status');
        if (state.notice === 'SITE_SAVED_NOT_APPLIED' || state.notice === 'SITE_SAVED_APPLY_FAILED') {
          renderOperationError(loading, state);
        }
        if (failed && !state.pending) {
          const actions = Ui.append(loading, 'div', 'actions');
          action(actions, 'actionRetry', () => controller.refresh(), false, true);
          if (state.recoveryCanClear) {
            action(actions, 'popupTurnOff', () => controller.clear(), false);
          }
        }
        finishRender(t(failed ? 'popupLoadFailed' : 'popupLoading'), displaced);
        return;
      }
      const view = presentation(state.capabilities, state.operational.diagnostics.controlLevel);
      const configuration = state.configuration;
      const ready = view.kind === 'ACTIVE' || view.kind === 'RECOVERED';
      const canEdit = ready || view.kind === 'OFF';
      const canApply = !configuration.blocked && activationAllowed(state.capabilities);
      const privateRequired = state.capabilities.privateWindowAccess !== 'GRANTED';
      const dirty = isDraftDirty(state.site, draft);
      const proxyUnavailable = state.site.target.controllable && draft.mode === 'PROXY' &&
        !state.site.proxyCandidateAvailable && (dirty || !configuration.pending);
      const health = ready && state.site.route && state.site.route.mode === 'PROXY' ?
        state.operational.health : null;
      const savedPending = configuration.pending && canEdit;
      const sourceUnavailable = !state.capabilities.providerDatasetAvailable;
      const needsSetup = view.kind === 'OFF' && !configuration.effectiveId &&
        configuration.savedRevision === 0 && !dirty;
      const checkAtTop = health && !privateRequired && !proxyUnavailable &&
        !savedPending && canApply && !dirty && configuration.active;
      const card = Ui.append(root, 'section', 'card site-card');
      Ui.appendText(card, 'h2', state.site.target.controllable ? state.site.target.host :
        t('popupCurrentTabUnavailable'), 'site-host');
      const statusKey = state.operation === 'ENABLE' || configuration.applying ? 'unifiedApplying' :
        configuration.blocked && (ready || view.kind === 'OFF' && !privateRequired) ?
          'unifiedBlocked' : view.titleKey;
      const tone = statusKey === 'unifiedApplying' ? 'warning' :
        configuration.blocked ? 'error' : view.tone;
      Ui.appendText(card, 'p', t(statusKey), `pill ${tone}`);
      if ((!canEdit || view.kind === 'RECOVERED') &&
          !(privateRequired && view.kind === 'BLOCKED')) {
        Ui.appendText(card, 'p', t(view.helpKey), 'muted');
      }
      if (statusKey === 'unifiedApplying' && configuration.active) {
        Ui.appendText(card, 'p', t('unifiedPreparing'), 'muted');
      }
      renderRoute(card, state, canEdit && !state.pending);
      const permissionNotice = Ui.renderPrivateAccessOnboarding(card, state.capabilities, {
        checkAgain: () => controller.checkPrivateAccess(), pending: state.pending, translate: t,
      });
      if (permissionNotice) {
        permissionNotice.check.dataset.action = 'permissionCheckAgain';
        if (view.kind !== 'EXTERNAL') permissionNotice.check.classList.add('primary');
      }
      if (canEdit && !privateRequired && sourceUnavailable) {
        Ui.appendText(card, 'p', t('popupHelpDatasetMissing'), 'status warning');
      }
      if (dirty && canEdit) {
        const oldMode = t(`popupMode${state.site.route.mode}`);
        const newMode = t(`popupMode${draft.mode}`);
        const change = oldMode === newMode ? t('popupScopeNotApplied') :
          configuration.blocked || ready && !configuration.active ? t('popupDraftSelection', [newMode]) :
            t(ready ? 'unifiedTransition' : 'unifiedOfflineTransition', [oldMode, newMode]);
        Ui.appendText(card, 'p', change, 'status warning');
      }
      if (proxyUnavailable) {
        Ui.appendText(card, 'p', t('popupProxyRouteNeedsMethod'), 'status warning');
      }
      if (savedPending && !state.savedRoute) {
        Ui.appendText(card, 'p', t(dirty ? 'unifiedPopupPending' : 'popupPendingOnly'),
            'status warning pending-note');
      }
      if (checkAtTop) Ui.appendText(card, 'p', healthText(health), 'muted');
      renderOperationError(card, state);
      const actions = Ui.append(card, 'div', 'actions');
      function applyAction(key, applyAll, primary = false) {
        const {route, patterns} = state.site;
        let confirm;
        const creatingDomain = route.mode === 'AUTO' && draft.scope === 'DOMAIN' &&
          patterns.domainHasRules;
        if (dirty && (creatingDomain || route.mode !== 'AUTO' && (route.scope === 'DOMAIN' ||
            draft.mode !== 'AUTO' && draft.scope === 'DOMAIN'))) {
          const next = draft.scope === 'DOMAIN' && patterns.wildcardAvailable ?
            patterns.wildcard : patterns.exact;
          const message = creatingDomain ? 'popupConfirmAffected' :
            draft.mode === 'AUTO' ? 'popupConfirmRemoval' :
            route.pattern === next ? 'popupConfirmDomain' : 'popupConfirmScope';
          const label = Ui.append(actions, 'label', 'scope-option');
          confirm = Ui.append(label, 'input');
          confirm.type = 'checkbox';
          confirm.disabled = state.pending;
          Ui.appendText(label, 'span', t(message, [route.pattern, next]));
        }
        const button = action(actions, key, () => controller.apply(draft, applyAll),
            state.pending || Boolean(confirm), primary);
        if (confirm) {
          confirm.addEventListener('change', () => {
            button.disabled = state.pending || !confirm.checked;
          });
        }
      }
      if (canEdit && !privateRequired) {
        if (proxyUnavailable) {
          action(actions, 'popupConfigureProxyMethods', () => openSettings('proxy-connections'), state.pending, true);
        } else if (sourceUnavailable) {
          action(actions, 'optionsNavAutomaticRouting',
              () => openSettings('automatic-routing'), state.pending, true);
        } else if (needsSetup) {
          action(actions, 'setupOpen', () => openSettings('overview'), state.pending, true);
        } else if (savedPending || !canApply) {
          action(actions, 'unifiedReview', () => openSettings(), state.pending, true);
          if (savedPending && canApply) {
            applyAction('unifiedApplyAll', true);
          }
        } else if (dirty || !configuration.active) {
          applyAction(configuration.active ? 'unifiedApply' : 'unifiedApplyOn', false, true);
        } else if (checkAtTop) {
          healthAction(actions, health, state.pending, true);
        }
      }
      if (view.action === 'DISABLE') {
        const clear = action(actions, 'popupTurnOff', () => controller.clear(), state.pending);
        clear.classList.add('turn-off');
      }
      renderDetails(state, health, !checkAtTop, Boolean(previousDetails && previousDetails.open));
      let announcement = t(statusKey);
      if (state.pending) {
        announcement = t('popupOperationPending');
      } else if (lastAction === 'checkHealth' && health && !state.errorCode) {
        announcement = healthText(health);
      } else if (lastAction === 'permissionCheckAgain' && !state.errorCode) {
        announcement = privateRequired ? t(state.capabilities.privateWindowAccess === 'UNKNOWN' ?
          'permissionPrivateAccessUnknown' : 'permissionPrivateAccessTitle') :
          [t('popupPrivateAccess'), t('valueGranted'), needsSetup && !sourceUnavailable ? t('setupOpen') : '']
              .filter(Boolean).join(' · ');
      }
      finishRender(announcement, displaced && !focusName);
      if (!state.pending) lastAction = '';
      if (focusName) {
        root.querySelector(`input[name="${focusName}"][value="${focusValue}"]`).focus();
      }

    }

    controller.refresh();
    return controller;

  }

  return Object.freeze({
    activationAllowed,
    createController,
    isDraftDirty,
    mount,
    presentation,
    userErrorKey,
    validateSiteState,
  });

});
