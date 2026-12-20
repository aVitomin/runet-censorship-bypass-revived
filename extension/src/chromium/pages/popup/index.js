'use strict';

(function() {

  const rpc = window.mv3Rpc;
  const root = document.getElementById('popup-root');
  const BUSY_PRESENTATION_KEYS = Object.freeze({
    apply: ['applying', 'popupControlApplying', 'popupControlApplyingHelp'],
    clear: ['clearing', 'popupControlClearing', 'popupControlClearingHelp'],
    check: ['checking', 'popupControlChecking', 'popupControlCheckingHelp'],
    updatePac: [
      'updating',
      'popupControlUpdating',
      'popupControlUpdatingHelp',
    ],
  });
  let activeTabUrl = '';
  let resourceTab = null;
  let latestState = null;
  let draft = null;
  let busyOperation = '';
  let lastOperation = null;
  let scopeOpen = false;
  let detailsOpen = false;
  let routeExplanationOpen = false;
  let tabEpoch = 0;
  let reloadTarget = null;
  let reloadButton = null;
  let requestedFocus = '';
  let initPromise = null;
  let refreshAfterInit = false;
  let openingSettings = false;
  let surfaceConfigured = false;
  let routingUpdateResult = null;

  document.addEventListener('DOMContentLoaded', init);

  function t(key, substitutions) {

    return window.mv3I18n ?
      window.mv3I18n.t(key, substitutions) :
      chrome.i18n.getMessage(key, substitutions) || key;

  }

  function init() {

    configureSurface();
    if (initPromise) {
      return initPromise;
    }
    initPromise = loadPopup().finally(() => {
      initPromise = null;
      if (refreshAfterInit) {
        refreshAfterInit = false;
        requestPopupRefresh();
      }
    });
    return initPromise;

  }

  function requestPopupRefresh() {

    if (busyOperation) {
      return;
    }
    if (initPromise) {
      refreshAfterInit = true;
      return initPromise;
    }
    initPromise = loadPopup(true).finally(() => {
      initPromise = null;
      if (refreshAfterInit) {
        refreshAfterInit = false;
        requestPopupRefresh();
      }
    });
    return initPromise;

  }

  function configureSurface() {

    if (surfaceConfigured) {
      return;
    }
    surfaceConfigured = true;
    if (
      chrome.storage && chrome.storage.onChanged &&
      typeof chrome.storage.onChanged.addListener === 'function'
    ) {
      chrome.storage.onChanged.addListener(handleStoredStateChange);
    }
    if (
      chrome.proxy && chrome.proxy.settings &&
      chrome.proxy.settings.onChange &&
      typeof chrome.proxy.settings.onChange.addListener === 'function'
    ) {
      chrome.proxy.settings.onChange.addListener(requestPopupRefresh);
    }
    if (chrome.tabs) {
      watchTabChange(chrome.tabs.onActivated, invalidateReload);
      watchTabChange(chrome.tabs.onReplaced, (_addedTabId, removedTabId) => {
        if (resourceTab && removedTabId === resourceTab.id) invalidateReload();
      });
      watchTabChange(chrome.tabs.onRemoved, (tabId) => {
        if (resourceTab && tabId === resourceTab.id) invalidateReload();
      });
      watchTabChange(chrome.tabs.onUpdated, (tabId, change) => {
        if (resourceTab && tabId === resourceTab.id && (change.url || change.status === 'loading')) {
          invalidateReload();
        }
      });
    }
    if (chrome.windows) {
      watchTabChange(chrome.windows.onFocusChanged, (windowId) => {
        if (resourceTab && windowId !== resourceTab.windowId) invalidateReload();
      });
    }
    if (!chrome.tabs || typeof chrome.tabs.getCurrent !== 'function') {
      return;
    }
    chrome.tabs.getCurrent((tab) => {
      if (chrome.runtime.lastError) {
        return;
      }
      if (tab) {
        document.documentElement.classList.add('standalone-popup-page');
        return;
      }
      updatePopupZoomLayout();
      window.addEventListener('resize', updatePopupZoomLayout);
    });

  }

  function handleStoredStateChange(changes, areaName) {

    const stateChange = changes && changes.mv3State;
    const previousHealth = stateChange && stateChange.oldValue &&
      stateChange.oldValue.proxyHealth;
    const nextHealth = stateChange && stateChange.newValue &&
      stateChange.newValue.proxyHealth;
    const ifHealthChanged = JSON.stringify(previousHealth || null) !==
      JSON.stringify(nextHealth || null);
    if (
      areaName === 'local' &&
      (stateChange || changes.mv3EffectiveConfigurations) &&
      (!latestState || isOperationBusy(latestState) || ifHealthChanged ||
        changes.mv3EffectiveConfigurations ||
        (stateChange.oldValue || {}).savedRevision !== (stateChange.newValue || {}).savedRevision)
    ) {
      requestPopupRefresh();
    }

  }

  function updatePopupZoomLayout() {

    const html = document.documentElement;
    const ifZoomed = window.devicePixelRatio > 1 && window.innerWidth < 392;
    if (ifZoomed && !html.classList.contains('zoomed-popup-surface')) {
      const availableWidth = Math.max(
          200,
          Math.min(window.innerWidth, html.clientWidth),
      );
      html.style.setProperty(
          '--popup-zoomed-min-width',
          `${availableWidth}px`,
      );
      html.classList.add('zoomed-popup-surface');
      return;
    }
    if (!ifZoomed) {
      html.classList.remove('zoomed-popup-surface');
      html.style.removeProperty('--popup-zoomed-min-width');
    }

  }

  async function loadPopup(ifPreserveUi = false) {

    if (!ifPreserveUi) {
      renderLoading();
    }
    try {
      const tab = await getActiveTab();
      resourceTab = tab;
      activeTabUrl = tab && tab.url || '';
      const previousDraft = ifPreserveUi && latestState && isSiteDraftDirty(latestState) ?
        draft : null;
      const request = {tabUrl: activeTabUrl};
      if (tab && tab.incognito === false && Number.isSafeInteger(tab.id)) request.tabId = tab.id;
      latestState = await rpc.callBackground('getPopupState', request);
      await window.mv3I18n.init(latestState.uiLanguage);
      draft = previousDraft || createDraft(latestState);
      lastOperation = null;
      renderPopup(latestState);
      return true;
    } catch (err) {
      routingUpdateResult = null;
      renderLoadError();
      return false;
    }

  }

  async function getActiveTab() {

    return new Promise((resolve, reject) => {
      chrome.tabs.query({active: true, currentWindow: true}, (tabs) => {
        const error = chrome.runtime.lastError;
        if (error) {
          reject(new Error(error.message));
          return;
        }
        resolve(tabs && tabs[0] || null);
      });
    });

  }

  function watchTabChange(event, listener) {

    if (event && typeof event.addListener === 'function') event.addListener(listener);

  }

  function clearReload() {

    reloadTarget = null;
    if (reloadButton && reloadButton.parentNode) reloadButton.remove();
    reloadButton = null;

  }

  function invalidateReload() {

    tabEpoch++;
    clearReload();

  }

  function sameReloadTab(original, tab) {

    return Boolean(original && tab && Number.isSafeInteger(original.id) && original.id >= 0 &&
      /^https?:\/\//u.test(original.url) && !original.pendingUrl && !tab.pendingUrl &&
      tab.id === original.id && tab.windowId === original.windowId && tab.url === original.url);

  }

  function reloadMatchesConfiguration(target, configuration) {

    return configuration && configuration.active === true && !configuration.pending &&
      !configuration.blocked && !configuration.applying &&
      configuration.savedRevision === target.savedRevision &&
      configuration.effectiveId === target.effectiveId;

  }

  async function offerReload(originalTab, epoch) {

    const config = latestState.configuration;
    if (typeof chrome.tabs.reload !== 'function' || !latestState.controllable || !config ||
        typeof config.effectiveId !== 'string' || !Number.isSafeInteger(config.savedRevision)) return;
    const target = {tab: originalTab, savedRevision: config.savedRevision,
      effectiveId: config.effectiveId};
    if (!reloadMatchesConfiguration(target, config) || epoch !== tabEpoch) return;
    const tab = await getActiveTab().catch(() => null);
    if (epoch === tabEpoch && sameReloadTab(originalTab, tab)) reloadTarget = target;

  }

  async function reloadOriginalTab() {

    const target = reloadTarget;
    if (!target || busyOperation || isSiteDraftDirty(latestState)) return;
    const epoch = tabEpoch;
    clearReload();
    try {
      const configuration = await rpc.callBackground('getConfigurationStatus');
      if (!reloadMatchesConfiguration(target, configuration)) return;
      const tab = await getActiveTab();
      if (epoch === tabEpoch && !busyOperation && !isSiteDraftDirty(latestState) &&
          sameReloadTab(target.tab, tab)) {
        chrome.tabs.reload(tab.id, () => {
          // A tab may close while Chromium dispatches the requested reload.
          if (chrome.runtime.lastError) return;
        });
      }
    } catch (_error) {
      // A stale or inaccessible tab cannot be reloaded safely.
    }

  }

  function createDraft(state) {

    const quick = state.quickProxies || {};
    return {
      providerKey: state.selectedProvider || '',
      siteMode: state.mode || 'auto',
      siteScope: state.siteRule && state.siteRule.scope || 'domain',
      quickProxies: {
        usePacScriptProxies: quick.usePacScriptProxies !== false,
        ownProxiesOnlyForOwnSites: quick.ownProxiesOnlyForOwnSites === true,
        localTorEnabled: quick.localTorEnabled === true,
        torBrowserEnabled: quick.torBrowserEnabled === true,
        warpEnabled: quick.warpEnabled === true,
        ownProxiesEnabled: quick.ownProxiesEnabled === true,
      },
    };

  }

  function renderLoading() {

    clear(root);
    root.setAttribute('aria-busy', 'true');
    document.title = t('popupTitle');
    renderHeader(root, {
      kind: 'loading',
      title: t('popupControlLoading'),
      pillText: t('popupStatusWorkingPill'),
      pillClass: '',
    });
    const card = append(root, 'section', 'ui-card card loading-card');
    card.setAttribute('role', 'status');
    card.setAttribute('aria-live', 'polite');
    appendText(card, 'p', t('popupLoadingState'), 'card-copy');
    const lines = append(card, 'div', 'loading-lines');
    append(lines, 'span', 'loading-line');
    append(lines, 'span', 'loading-line short');

  }

  function renderLoadError() {

    clear(root);
    root.setAttribute('aria-busy', 'false');
    document.title = t('popupTitle');
    const presentation = {
      kind: 'error',
      tone: 'error',
      title: t('popupLoadErrorTitle'),
      description: t('popupLoadErrorHelp'),
      pillText: t('popupStatusErrorPill'),
      pillClass: 'error',
    };
    renderHeader(root, presentation);
    const card = append(root, 'section', 'ui-card card global-card error');
    card.setAttribute('role', 'alert');
    appendText(card, 'h2', presentation.title, 'card-title');
    appendText(card, 'p', presentation.description, 'card-copy');
    const actions = append(card, 'div', 'global-actions');
    const retry = appendButton(
        actions,
        t('popupRetry'),
        'ui-button primary',
    );
    retry.onclick = init;

  }

  function sourceTarget(state) {

    const data = state.routingData;
    return data ? JSON.stringify([state.sourceId || data.source, data.active]) : '';

  }

  function renderPopup(state) {

    if (routingUpdateResult && routingUpdateResult.target !== sourceTarget(state)) {
      routingUpdateResult = null;
    }
    const focused = document.activeElement;
    const displaced = focused && root.contains && root.contains(focused);
    if (displaced && !requestedFocus) requestedFocus = focused.dataset.focusKey || '';
    if (state.savedRoute || state.siteRule && state.siteRule.overlap) draft = createDraft(state);
    clear(root);
    reloadButton = null;
    root.setAttribute('aria-busy', isOperationBusy(state) ? 'true' : 'false');
    document.title = t('popupTitle');
    const presentation = getGlobalPresentation(state, lastOperation);
    if (state.configuration && state.configuration.active === true &&
        state.proxyAuthBinding && state.proxyAuthBinding.status === 'unavailable') {
      presentation.description = t('popupAuthBindingUnavailableHelp');
      presentation.tone = 'warning';
      presentation.pillText = t('popupAuthBindingUnavailablePill');
      presentation.pillClass = 'warning';
    }
    renderHeader(root);
    renderGlobalCard(root, state, presentation, lastOperation);
    renderDailyDetails(root, state, presentation);
    renderLiveAnnouncement(state, presentation, lastOperation);
    if (!focusRequestedControl() && displaced) {
      document.getElementById('popup-global-heading').focus();
    }

  }

  function renderHeader(parent, presentation) {

    const header = append(parent, 'header', 'popup-header');
    const titleGroup = append(header, 'div');
    const title = appendText(titleGroup, 'h1', 'RCB', 'popup-title');
    appendText(title, 'span', ' Revived', 'brand-edition');
    appendText(title, 'span', t('brandFullName'), 'brand-subtitle');
    appendText(title, 'span', ' · ' + t('popupCurrentSiteRouting'), 'ui-sr-only');
    if (presentation && presentation.pillText) {
      const statusRow = append(titleGroup, 'div', 'header-status-row');
      appendText(
          statusRow,
          'span',
          presentation.pillText,
          `ui-pill ${presentation.pillClass || ''}`.trim(),
      );
    }
    const settings = appendButton(header, t('popupSettingsAction'), 'ui-button settings-button');
    settings.dataset.focusKey = 'settings';
    settings.setAttribute('aria-label', t('popupOpenSettings'));
    settings.onclick = openFullSettings;

  }

  function renderGlobalCard(parent, state, presentation, operation) {

    const tone = presentation.tone ? ` ${presentation.tone}` : '';
    const card = append(
        parent,
        'section',
        `ui-card card global-card compact${tone}`,
    );
    card.dataset.area = 'global-status';
    const headingId = 'popup-global-heading';
    const site = presentation.kind !== 'setup';
    card.setAttribute('aria-labelledby', site ? 'popup-site-heading' : headingId);
    if (site) {
      const host = appendText(card, 'h2', state.controllable ?
        state.host : t('popupCurrentTabUnavailable'), 'site-host');
      host.id = 'popup-site-heading';
    }
    const status = append(card, 'div', 'popup-control-status');
    const heading = appendText(
        status,
        site ? 'h3' : 'h2',
        presentation.title,
        'card-title',
    );
    heading.id = headingId;
    heading.tabIndex = -1;
    const description = appendText(
        status,
        'p',
        presentation.description,
        presentation.kind === 'active' && presentation.tone === 'success' ?
          'ui-sr-only' : 'card-copy',
    );
    description.id = 'popup-global-description';
    if (presentation.pillText && (presentation.tone === 'warning' ||
        state.mode === 'proxy' && presentation.pillText === t('popupHealthWorkingPill')) &&
        presentation.pillText !== presentation.title &&
        presentation.pillText !== t('popupStatusActivePill')) {
      appendText(status, 'span', presentation.pillText,
          `ui-pill ${presentation.pillClass || ''}`.trim());
    }

    renderOperationMessage(card, operation);
    if (site) {
      const rulesShown = renderSiteCard(card, state);
      renderRouteExplanation(card, state, rulesShown);
    }
    renderGlobalActions(card, state, presentation, operation);
    if (reloadTarget && !isOperationBusy(state) && !isSiteDraftDirty(state) &&
        reloadMatchesConfiguration(reloadTarget, state.configuration) &&
        sameReloadTab(reloadTarget.tab, resourceTab)) {
      const actions = append(card, 'div', 'global-actions');
      reloadButton = appendButton(actions, t('popupReloadTab'), 'ui-button quiet');
      reloadButton.dataset.focusKey = 'reload-tab';
      reloadButton.onclick = reloadOriginalTab;
    }

  }

  function renderRouteExplanation(parent, state, rulesShown) {

    if (!state.controllable || !state.configuration || !state.configuration.active) return;
    const rule = state.siteRule;
    const automatic = state.mode === 'auto';
    if (!automatic && (!rule || !rule.pattern || !['direct', 'proxy'].includes(state.mode))) return;
    const details = append(parent, 'details', 'popup-route-explanation');
    details.dataset.area = 'route-explanation';
    details.open = routeExplanationOpen;
    details.ontoggle = () => {
      routeExplanationOpen = details.open;
    };
    const summary = appendText(details, 'summary', t('popupWhyRoute'));
    summary.dataset.focusKey = 'route-explanation';
    const profile = window.rucbRoutingDataStatus.profileLabel(
        t, state.effectiveProfileName, state.effectiveAssignment,
    );
    if (typeof profile === 'string' && profile && profile.length <= 80) {
      appendText(details, 'p', t('popupWhyProfile', [profile]));
      const origin = window.rucbRoutingDataStatus.assignmentText(t, state.effectiveAssignment);
      if (origin) appendText(details, 'p', origin);
    }
    const fromList = automatic && Boolean(profile);
    const failed = state.profileFailure && profile;
    if (failed) {
      const warning = appendText(parent, 'p', t('profileConnectionFailed',
          [profile]), 'status-message error');
      warning.setAttribute('role', 'alert');
    }
    appendText(details, 'p', automatic ? t(fromList ? 'popupWhyList' : 'popupWhyAutomatic') :
      t(state.mode === 'direct' ? 'popupWhyDirect' : 'popupWhyProxy', [rule.pattern]));
    if (!automatic) {
      const scope = rule.pattern === '*' ? 'popupWhyRuleGlobal' :
        rule.scope === 'domain' ? 'popupWhyRuleDomain' : 'popupWhyRuleHost';
      appendText(details, 'p', t(scope));
    }
    appendText(details, 'p', t('popupWhyConfigured'));
    const showSource = automatic && !fromList;
    if (failed && rulesShown) return;
    appendOptionsLink(failed ? parent : details,
        t(showSource ? 'optionsNavRoutingSources' : 'optionsNavSiteRules'),
        showSource ? 'routing-sources' : 'site-rules', failed ? 'settings-link profile-recovery' : '');

  }

  function renderOperationMessage(parent, operation) {

    if (!operation || operation.status === 'pending') {
      return;
    }
    if (operation.ok === false) {
      const message = appendText(
          parent,
          'p',
          getOperationFailureText(operation),
          operation.status === 'stale' ?
            'status-message warning' :
            'status-message error',
      );
      message.setAttribute('role', 'alert');
      return;
    }
    if (operation.message) {
      const message = appendText(
          parent,
          'p',
          localizeOperationMessage(operation.message),
          'status-message success',
      );
      message.setAttribute('role', 'status');
    }

  }

  function renderGlobalActions(parent, state, presentation, operation) {

    if (areGlobalActionsBlocked(presentation)) {
      return;
    }
    const actions = append(parent, 'div', 'global-actions');
    let ifActionAdded = false;
    const primaryAction = getPrimaryAction(state, operation);
    const siteChangePending = isSiteDraftDirty(state);

    if (primaryAction === 'retry') {
      const retry = appendButton(
          actions,
          t('popupRetry'),
          'ui-button primary',
      );
      retry.onclick = () => retryLastOperation();
      ifActionAdded = true;
    } else if (primaryAction === 'retry-apply') {
      const retry = appendButton(
          actions,
          t('popupRetry'),
          'ui-button primary',
      );
      retry.onclick = () => runPopupOperation('apply');
      ifActionAdded = true;
    } else if (primaryAction === 'choose-provider') {
      const choose = appendButton(
          actions,
          t('popupChooseRoutingSource'),
          'ui-button primary',
      );
      choose.dataset.focusKey = 'choose-provider';
      choose.onclick = openFullSettings;
      ifActionAdded = true;
    } else if (primaryAction === 'apply' && !siteChangePending) {
      renderPendingWarning(actions, state);
      const applyButton = appendButton(
          actions,
          t(state.configuration && state.configuration.pending ? 'unifiedApplyAll' :
            (state.configuration ? state.configuration.active : controlsPac(state)) ? 'unifiedApply' : 'unifiedApplyOn'),
          'ui-button primary',
      );
      const candidateMissing = !(state.configuration && state.configuration.pending) &&
        draft.siteMode === 'proxy' &&
        getDraftProxyMethodCount(state) === 0;
      applyButton.dataset.focusKey = 'apply-routing';
      applyButton.disabled = candidateMissing;
      if (candidateMissing) {
        applyButton.title = t('popupNoProxyCandidate');
        applyButton.setAttribute('aria-describedby', 'popup-site-warning');
      }
      applyButton.onclick = () => runPopupOperation('apply', Boolean(state.configuration && state.configuration.pending));
      if (state.configuration && state.configuration.pending) applyButton.className = 'ui-button quiet';
      ifActionAdded = true;
    } else if (primaryAction === 'connection-check') {
      appendOptionsLink(
          actions,
          t('popupOpenConnectionCheck'),
          'maintenance',
          'ui-button primary',
      );
      ifActionAdded = true;
    }

    if (canTurnOffProxy(state)) {
      const clearButton = appendButton(
          actions,
          t('popupTurnOffProxy'),
          'ui-button quiet',
      );
      clearButton.dataset.focusKey = 'turn-off';
      clearButton.className = 'ui-button quiet turn-off';
      clearButton.title = t('popupTurnOffProxyHelp');
      clearButton.onclick = clearProxy;
      ifActionAdded = true;
    }

    if (!ifActionAdded) {
      actions.remove();
    }

  }

  function areGlobalActionsBlocked(presentation) {

    return Boolean(
        busyOperation ||
        ['applying', 'clearing', 'updating', 'checking']
            .includes(presentation.kind),
    );

  }

  function getPrimaryAction(state, operation) {

    if (isExternallyControlled(state)) {
      return '';
    }
    if (state.configuration && state.configuration.pending) return 'apply';
    if (canRetryOperation(operation)) {
      return 'retry';
    }
    if (state.proxyApplyStatus === 'error' && draft.providerKey) {
      return 'retry-apply';
    }
    if (!draft.providerKey) {
      return 'choose-provider';
    }
    if (
      controlsPac(state) &&
      state.proxyHealth &&
      state.proxyHealth.status === 'error'
    ) {
      return 'connection-check';
    }
    return shouldOfferApply(state, operation) ? 'apply' : '';

  }

  function renderSiteCard(parent, state) {

    const card = append(parent, 'div', 'site-card');
    card.dataset.area = 'site-routing';

    if (!state.controllable) {
      appendText(
          card,
          'p',
          t('popupPageCannotBeControlledHelp'),
          'card-copy',
      );
      return;
    }

    const fieldset = append(card, 'fieldset', 'route-fieldset');
    const globalRule = state.siteRule.pattern === '*';
    const review = Boolean(state.savedRoute || state.siteRule.overlap || globalRule);
    if (review || state.siteRule.legacy) {
      if (state.savedRoute && state.configuration && state.configuration.active) {
        const applied = t(`popup${state.mode[0].toUpperCase()}${state.mode.slice(1)}Mode`);
        appendText(card, 'p', t('popupAppliedMode', [
          state.mode === 'auto' ? applied : applied + ' · ' + state.siteRule.pattern,
        ]), 'pattern-detail');
      } else if (state.mode !== 'auto') {
        const mode = t(state.mode === 'direct' ? 'popupDirectMode' : 'popupProxyMode');
        appendText(card, 'p', t('popupRulePreview', [mode + ' · ' + state.siteRule.pattern]), 'pattern-detail');
      }
      if (state.siteRule.overlap || state.savedRoute && state.savedRoute.overlap) {
        appendText(card, 'p', t('popupRuleOverlap'), 'status-message warning');
      }
      if (state.savedRoute) {
        const {mode, pattern} = state.savedRoute;
        const label = t(`popup${mode[0].toUpperCase()}${mode.slice(1)}Mode`);
        const sameRule = mode === state.mode && pattern === state.siteRule.pattern;
        if (!sameRule) {
          appendText(card, 'p', t('popupSavedMatch', [mode === 'auto' ? label : label + ' · ' + pattern]),
              'status-message warning');
        }
        if (state.savedProfileName) {
          const data = window.rucbRoutingDataStatus;
          const origin = data.assignmentText(t, state.savedAssignment);
          const profile = data.profileLabel(t, state.savedProfileName, state.savedAssignment);
          appendText(card, 'p', [t('popupProfilePending', [profile]), origin]
              .filter(Boolean).join(' '), 'status-message warning');
        } else if (state.profileRemoved && state.effectiveProfileName) {
          appendText(card, 'p', t('popupProfileRemoved'), 'status-message warning');
        }
      }
      if (globalRule) appendText(card, 'p', t('popupGlobalRule'), 'status-message warning');
      if (state.siteRule.legacy && !review) {
        appendText(card, 'p', t('popupStoredScope'), 'helper-text');
      }
      appendOptionsLink(card, t('optionsNavSiteRules'), 'site-rules', 'ui-button quiet');
    }
    const legend = appendText(
        fieldset,
        'legend',
        t('popupSiteModeGroup', [state.host]),
        'ui-sr-only',
    );
    legend.id = 'popup-site-mode-legend';
    const modes = append(fieldset, 'div', 'route-segments');
    const ifDisabled = review || isOperationBusy(state) || isExternallyControlled(state);
    const changed = isSiteDraftDirty(state) && !isOperationBusy(state);
    [
      ['auto', t('popupAutoMode')],
      ['proxy', t('popupProxyMode')],
      ['direct', t('popupDirectMode')],
    ].forEach(([mode, labelText]) => {
      const label = append(modes, 'label', 'route-option');
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = 'site-mode';
      input.value = mode;
      input.checked = draft.siteMode === mode;
      input.disabled = ifDisabled;
      input.setAttribute('aria-describedby', [
        'popup-route-description',
        ...(changed ? ['popup-site-pending-status'] : []),
        ...(ifDisabled ? ['popup-global-description'] : []),
      ].join(' '));
      input.onchange = () => {
        if (input.disabled || !input.checked) {
          return;
        }
        // A new rule may cover subdomains. Expose both scopes before Apply.
        if (draft.siteMode === 'auto' && state.mode === 'auto') scopeOpen = true;
        if (mode === 'auto') scopeOpen = false;
        draft.siteMode = mode;
        markDraftPending(`mode-${mode}`);
      };
      label.appendChild(input);
      appendText(label, 'span', labelText, 'route-label');
      input.dataset.focusKey = `mode-${mode}`;
    });

    if (changed) renderSiteSelection(card, state);
    const description = appendText(
        card,
        'p',
        draft.siteMode === 'auto' && state.mode !== 'auto' ?
          t('popupRemoveOverride') : getSiteModeDescription(draft.siteMode, state.routingData),
        'route-description',
    );
    description.id = 'popup-route-description';
    if (review || changed && draft.siteMode !== 'auto' &&
        state.configuration && state.configuration.pending) {
      description.className = 'ui-sr-only';
    }

    if (draft.siteMode === 'proxy' && getDraftProxyMethodCount(state) === 0) {
      const sourceProxy = state.routingData && state.routingData.source === 'antizapret' &&
        state.routingData.active && draft.quickProxies.usePacScriptProxies &&
        !(state.configuration && state.configuration.pending);
      const warning = appendText(
          card,
          'p',
          t(sourceProxy ? 'popupAntizapretAuto' : 'popupProxyRouteNeedsMethod'),
          'status-message warning',
      );
      warning.id = 'popup-site-warning';
      appendOptionsLink(
          card,
          t('popupConfigureProxyMethods'),
          'proxy-methods',
          ifDisabled ? 'ui-button quiet compact-link' : 'ui-button primary compact-link',
      );
    }

    if (draft.siteMode !== 'auto' && !review) {
      renderScopeControl(card, state, ifDisabled);
    }

    if (changed) renderPendingSiteChange(card, state, ifDisabled);
    return review || state.siteRule.legacy;

  }

  function renderScopeControl(parent, state, ifDisabled) {

    const patterns = state.sitePatterns || {};
    const scopeHelpId = 'popup-scope-help';
    const scopeHelp = !patterns.wildcardAvailable ? 'popupHostScopeOnly' :
      draft.siteScope === 'domain' ? 'popupDomainScopeSafeHelp' : null;
    const details = append(parent, 'details', 'scope-disclosure');
    details.open = scopeOpen;
    const selectedScope = draft.siteScope === 'host' ?
      t('popupHostOnly') :
      t('popupDomainAndSubdomains');
    const summary = appendText(
        details,
        'summary',
        t('popupScopeSummary', [selectedScope]),
    );
    summary.dataset.focusKey = 'scope';
    summary.setAttribute('aria-controls', 'popup-scope-content');
    details.ontoggle = () => {
      scopeOpen = details.open;
    };
    const fieldset = append(details, 'fieldset', 'scope-fieldset');
    fieldset.id = 'popup-scope-content';
    appendText(fieldset, 'legend', t('popupScope'), 'ui-sr-only');
    const options = append(fieldset, 'div', 'scope-options');
    [
      ['host', t('popupHostOnly')],
      ['domain', t('popupDomainAndSubdomains')],
    ].forEach(([value, labelText]) => {
      const label = append(options, 'label', 'scope-option');
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = 'site-scope';
      input.value = value;
      input.checked = draft.siteScope === value;
      input.disabled = ifDisabled ||
        value === 'domain' && !patterns.wildcardAvailable;
      const descriptions = [];
      if (ifDisabled) {
        descriptions.push('popup-global-description');
      }
      if (value === 'domain' && scopeHelp) {
        descriptions.push(scopeHelpId);
      }
      if (descriptions.length) {
        input.setAttribute('aria-describedby', descriptions.join(' '));
      }
      input.onchange = () => {
        if (input.disabled || !input.checked) {
          return;
        }
        draft.siteScope = value;
        markDraftPending(`scope-${value}`);
      };
      input.dataset.focusKey = `scope-${value}`;
      label.appendChild(input);
      label.appendChild(document.createTextNode(labelText));
    });
    appendText(
        fieldset,
        'p',
        t('popupRulePreview', [getDraftPattern(state)]),
        'pattern-detail',
    );
    if (scopeHelp) {
      appendText(fieldset, 'p', t(scopeHelp), 'helper-text').id = scopeHelpId;
    }

  }

  function renderSiteSelection(parent, state) {

    const active = state.configuration ? state.configuration.active : controlsPac(state);
    const uncertain = isExternallyControlled(state) ||
      Boolean(state.configuration && state.configuration.blocked);
    const selectedMode = t(`popup${draft.siteMode[0].toUpperCase()}${draft.siteMode.slice(1)}Mode`);
    const status = appendText(
        parent,
        'span',
        state.mode === draft.siteMode ? t('popupScopeNotApplied') :
          uncertain ? t('popupDraftSelection', [selectedMode]) :
            t(active ? 'unifiedTransition' : 'unifiedOfflineTransition', [
              t(`popup${state.mode[0].toUpperCase()}${state.mode.slice(1)}Mode`), selectedMode,
            ]),
        'site-change',
    );
    status.id = 'popup-site-pending-status';

  }

  function renderPendingSiteChange(parent, state, ifDisabled) {

    const pending = append(parent, 'div', 'site-pending');
    const active = state.configuration ? state.configuration.active : controlsPac(state);
    renderPendingWarning(pending, state);
    const current = state.siteRule;
    let confirmation;
    const creatingDomain = state.mode === 'auto' && draft.siteScope === 'domain' &&
      state.sitePatterns.domainHasRules;
    if (creatingDomain || state.mode !== 'auto' && (current.scope === 'domain' ||
        draft.siteMode !== 'auto' && draft.siteScope === 'domain')) {
      const next = getDraftPattern(state);
      const key = creatingDomain ? 'popupConfirmAffected' :
        draft.siteMode === 'auto' ? 'popupConfirmRemoval' :
        current.pattern === next ? 'popupConfirmDomain' : 'popupConfirmScope';
      const label = append(pending, 'label', 'scope-option');
      confirmation = append(label, 'input');
      confirmation.type = 'checkbox';
      confirmation.dataset.focusKey = 'confirm-scope';
      confirmation.disabled = ifDisabled;
      appendText(label, 'span', t(key, [current.pattern, next]));
    }
    const applyButton = appendButton(
        pending,
        t(state.configuration && state.configuration.pending ? 'popupApplyTogether' :
          active ? 'unifiedApply' : 'unifiedApplyOn'),
        'ui-button primary compact-action',
    );
    const candidateMissing = draft.siteMode === 'proxy' &&
      getDraftProxyMethodCount(state) === 0;
    applyButton.dataset.focusKey = 'apply-site';
    applyButton.disabled = ifDisabled || candidateMissing || Boolean(confirmation);
    if (confirmation) {
      confirmation.onchange = () => {
        applyButton.disabled = ifDisabled || candidateMissing || !confirmation.checked;
      };
    }
    applyButton.setAttribute('aria-describedby', candidateMissing ?
      'popup-site-warning' :
      isExternallyControlled(state) ?
        'popup-global-description' :
        'popup-site-pending-status');
    applyButton.onclick = () => !applyButton.disabled &&
      runPopupOperation('apply', Boolean(state.configuration && state.configuration.pending));
    if (state.configuration && state.configuration.pending) applyButton.className = 'ui-button quiet';

  }

  function renderPendingWarning(parent, state) {

    if (!state.configuration || !state.configuration.pending) return;
    const dirty = !state.savedRoute && isSiteDraftDirty(state);
    if (!state.savedRoute) {
      appendText(parent, 'p', t(dirty ? 'unifiedPopupPending' : 'popupPendingOnly'),
          'status-message warning pending-note').id = 'popup-review-note';
    }
    const review = appendOptionsLink(parent, t(dirty ? 'popupReviewSaved' : 'unifiedReview'),
        dirty ? 'overview' : '', 'ui-button primary');
    if (!state.savedRoute) review.setAttribute('aria-describedby', 'popup-review-note');

  }

  function renderDailyDetails(parent, state, presentation) {

    const tools = append(parent, 'footer', 'panel-tools');
    const details = append(tools, 'details', 'daily-details');
    details.dataset.area = 'details';
    details.open = detailsOpen;
    details.ontoggle = () => {
      detailsOpen = details.open;
    };
    const summary = appendText(
        details,
        'summary',
        t('popupDetails'),
    );
    summary.dataset.focusKey = 'details';
    summary.setAttribute('aria-controls', 'popup-details-content');
    const content = append(details, 'div', 'daily-details-content');
    content.id = 'popup-details-content';
    const customSource = (state.providers || []).some((provider) =>
      provider.key === draft.providerKey && provider.type === 'custom',
    );
    if (customSource || state.configuration && state.configuration.pending) {
      const source = append(content, 'div', 'daily-detail-row');
      appendText(source, 'span', t('popupSavedRoutingSource'));
      appendText(source, 'strong', getDraftProviderLabel(state));
    }
    const links = append(content, 'div', 'daily-detail-links');
    appendOptionsLink(
        links,
        t('popupAutomaticRoutingSettings'),
        'routing-sources',
    );
    appendOptionsLink(
        links,
        t('popupConfigureProxyMethods'),
        'proxy-methods',
    );
    if (presentation.kind === 'degraded') {
      appendOptionsLink(
          links,
          t('popupOpenConnectionCheck'),
          'maintenance',
      );
    }
    const routing = append(content, 'div', 'routing-details');
    window.rucbRoutingDataStatus.render(routing, {
      status: state.routingData ? window.rucbRoutingDataStatus.validate(state.routingData) : null,
      pending: isOperationBusy(state), result: routingUpdateResult && routingUpdateResult.status,
      translate: t, onCheck: refreshRoutingData,
    });
    const resources = appendButton(tools, t('resourcesTitle'), 'resource-action');
    resources.dataset.focusKey = 'resources';
    resources.disabled = !resourceTab || resourceTab.incognito !== false ||
      !Number.isSafeInteger(resourceTab.id) || !/^https?:\/\//u.test(activeTabUrl);
    resources.onclick = () => {
      chrome.tabs.create({url: chrome.runtime.getURL(`pages/resources/index.html#${resourceTab.id}`)});
    };

  }

  function markDraftPending(focusKey) {

    lastOperation = {
      kind: 'draft',
      ok: true,
      status: 'pending',
    };
    requestedFocus = focusKey || '';
    renderPopup(latestState);

  }

  function renderLiveAnnouncement(state, presentation, operation) {

    let text = '';
    if (busyOperation) {
      text = presentation.title;
    } else if (operation && operation.status === 'pending') {
      text = t('popupChangesPending');
    } else if (operation && operation.message) {
      text = operation.ok === false ?
        getOperationFailureText(operation) :
        localizeOperationMessage(operation.message);
    } else if (!state.controllable) {
      text = t('popupPageCannotBeControlledHelp');
    }
    const live = document.getElementById('popup-live');
    if (live) live.textContent = text;

  }

  function getGlobalPresentation(state, operation) {

    const reconstructedBusy = getReconstructedBusyOperation(state);
    const activeBusy = busyOperation || reconstructedBusy;
    if (activeBusy) {
      return getBusyPresentation(activeBusy);
    }
    if (isExternallyControlled(state)) {
      const ifCleared = state.proxyApplyStatus === 'cleared';
      return createPresentation(
          'external',
          'warning',
          ifCleared ? 'popupControlOff' : 'popupControlExternal',
          t(ifCleared ?
            'popupControlExternalClearedHelp' :
            'popupControlExternalHelp'),
          'popupStatusExternalPill',
      );
    }
    if (state.configuration) {
      const configuration = state.configuration;
      if (configuration.blocked) {
        return createPresentation('error', 'error', 'unifiedBlocked',
            t('popupControlErrorOffHelp'), 'popupStatusErrorPill');
      }
      if (configuration.active) {
        const unhealthy = state.proxyHealth && state.proxyHealth.status === 'error';
        const failure = operation && operation.ok === false && operation.previousActive;
        return createPresentation('active', unhealthy || failure ? 'warning' : 'success',
            'unifiedActive',
          unhealthy ? getProxyHealthErrorText(state.proxyHealth) : t('popupControlActiveHelp'),
          unhealthy ? 'popupHealthWarningPill' :
            state.proxyHealth && state.proxyHealth.status === 'ok' ? 'popupHealthWorkingPill' : 'popupStatusActivePill');
      }
    }
    if (operation && operation.ok === false && operation.status === 'stale') {
      return createPresentation(
          'stale-operation',
          'warning',
          'popupControlStaleOperation',
          t('popupControlStaleOperationHelp'),
          'popupStatusStalePill',
      );
    }
    if (
      operation && operation.ok === false ||
      state.proxyApplyStatus === 'error'
    ) {
      return createPresentation(
          'error',
          'error',
          'popupControlError',
          t(controlsPac(state) ?
            'popupControlErrorActiveHelp' :
            'popupControlErrorOffHelp'),
          'popupStatusErrorPill',
      );
    }
    if (state.pacStale) {
      return createPresentation(
          'stale',
          'warning',
          'popupControlStale',
          controlsPac(state) ?
          t('popupControlStaleActiveHelp') :
          t('popupControlStaleOffHelp'),
          'popupStatusStalePill',
      );
    }
    if (controlsPac(state)) {
      if (state.proxyHealth && state.proxyHealth.status === 'error') {
        return createPresentation(
            'degraded',
            'warning',
            'popupControlActive',
            getProxyHealthErrorText(state.proxyHealth),
            'popupHealthWarningPill',
        );
      }
      return createPresentation(
          'active',
          'success',
          'popupControlActive',
          t('popupControlActiveHelp'),
          state.proxyHealth && state.proxyHealth.status === 'ok' ?
            'popupHealthWorkingPill' :
            'popupStatusActivePill',
      );
    }
    if (!state.selectedProvider) {
      return createPresentation(
          'setup',
          '',
          'popupControlSetup',
          t('popupControlSetupHelp'),
          'popupStatusOffPill',
      );
    }
    return createPresentation(
        'off',
        '',
        'popupControlOff',
        t('popupControlOffHelp'),
        'popupStatusOffPill',
    );

  }

  function createPresentation(
      kind,
      tone,
      titleKey,
      description,
      pillKey,
  ) {

    return {
      kind,
      tone,
      title: t(titleKey),
      description,
      pillText: t(pillKey),
      pillClass: tone,
    };

  }

  function getBusyPresentation(operation) {

    const keys = BUSY_PRESENTATION_KEYS[operation] ||
      BUSY_PRESENTATION_KEYS.apply;
    return createPresentation(
        keys[0],
        '',
        keys[1],
        t(keys[2]),
        'popupStatusWorkingPill',
    );

  }

  function getReconstructedBusyOperation(state) {

    if (state.configuration && state.configuration.applying) return 'apply';
    if (state.proxyApplyStatus === 'applying') {
      return 'apply';
    }
    if (state.proxyApplyStatus === 'clearing') {
      return 'clear';
    }
    if (
      state.pacDownloadStatus === 'downloading' ||
      state.pacCookStatus === 'cooking'
    ) {
      return 'updatePac';
    }
    if (state.proxyHealth && state.proxyHealth.status === 'checking') {
      return 'check';
    }
    return '';

  }

  function isOperationBusy(state) {

    return Boolean(busyOperation || getReconstructedBusyOperation(state));

  }

  function controlsPac(state) {

    const control = state.proxyControl || {};
    return state.proxyApplied === true || control.controlsPac === true;

  }

  function canTurnOffProxy(state) {

    if (controlsPac(state)) {
      return true;
    }
    return isExternallyControlled(state) &&
      state.proxyApplyStatus !== 'cleared';

  }

  function isExternallyControlled(state) {

    const control = state.proxyControl || {};
    const level = control.levelOfControl || '';
    return Boolean(level) && (
      level === 'controlled_by_other_extensions' ||
      level === 'not_controllable' ||
      control.canControl === false
    );

  }

  function shouldOfferApply(state, operation) {

    if (isExternallyControlled(state) || busyOperation) {
      return false;
    }
    if (operation && operation.ok === false) {
      return false;
    }
    return isDraftDirty(state) ||
      !controlsPac(state) ||
      state.pacStale === true ||
      state.proxyApplyStatus === 'error';

  }

  function isDraftDirty(state) {

    if (!draft) {
      return false;
    }
    const persisted = createDraft(state);
    const ifModeChanged = draft.siteMode !== persisted.siteMode;
    const ifScopeChanged = draft.siteMode !== 'auto' &&
      draft.siteScope !== persisted.siteScope;
    return draft.providerKey !== persisted.providerKey ||
      ifModeChanged ||
      ifScopeChanged ||
      JSON.stringify(draft.quickProxies) !==
        JSON.stringify(persisted.quickProxies);

  }

  function isSiteDraftDirty(state) {

    if (!draft) {
      return false;
    }
    const persisted = createDraft(state);
    return draft.siteMode !== persisted.siteMode ||
      draft.siteMode !== 'auto' && draft.siteScope !== persisted.siteScope;

  }

  function getSiteModeDescription(mode, routingData) {

    if (mode === 'proxy') {
      return t('popupProxyModeDescription');
    }
    if (mode === 'direct') {
      return t('popupDirectModeDescription');
    }
    return window.rucbRoutingDataStatus.autoDescription(routingData, t);

  }

  function getDraftPattern(state) {

    if (state.siteRule.legacy && !isSiteDraftDirty(state)) return state.siteRule.pattern;
    const patterns = state.sitePatterns || {};
    if (draft.siteScope === 'domain' && patterns.wildcardAvailable) {
      return patterns.wildcardPattern || state.host || '';
    }
    return patterns.exactPattern || state.host || '';

  }

  function getDraftProxyMethodCount(state) {

    const quick = state.quickProxies || {};
    let count = 0;
    if (draft.quickProxies.localTorEnabled) {
      ++count;
    }
    if (draft.quickProxies.torBrowserEnabled) {
      ++count;
    }
    if (draft.quickProxies.warpEnabled) {
      ++count;
    }
    if (draft.quickProxies.ownProxiesEnabled) {
      count += Number(quick.enabledOwnProxyCount || quick.ownProxyCount || 0);
    }
    return count;

  }

  function getDraftProviderLabel(state) {

    if (!draft.providerKey) {
      return t('popupNotSelected');
    }
    const provider = (state.providers || []).find((item) =>
      item.key === draft.providerKey,
    );
    return provider ? getProviderLabel(provider) : draft.providerKey;

  }

  function getProviderLabel(provider) {

    if (provider.type === 'custom') {
      return t('popupCustomProviderLabel', [provider.label || provider.key]);
    }
    if (provider.key === 'onlyOwnSites') {
      return t('setupTaskManual');
    }
    if (provider.key === 'antizapret-local') return t('optionsLocalAntizapretTitle');
    return provider.label || provider.key;

  }

  function getProxyHealthErrorText(proxyHealth) {

    if (proxyHealth.candidateType === 'torBrowser') {
      return t('proxyHealthTorBrowserError');
    }
    if (proxyHealth.candidateType === 'localTor') {
      return t('proxyHealthLocalTorError');
    }
    return t('proxyHealthGenericError');

  }

  function canRetryOperation(operation) {

    if (!operation || operation.ok !== false || busyOperation) {
      return false;
    }
    const code = operation.error && operation.error.code || '';
    if (
      code === 'ANTIFILTER_CAPACITY_EXCEEDED' ||
      code === 'PROXY_RULE_NO_CANDIDATE' ||
      code === 'PROVIDER_NOT_SELECTED' ||
      !draft.providerKey && ['apply', 'updatePac'].includes(operation.kind)
    ) {
      return false;
    }
    return ['apply', 'updatePac', 'clear'].includes(operation.kind);

  }

  function retryLastOperation() {

    if (!canRetryOperation(lastOperation)) {
      return;
    }
    if (lastOperation.kind === 'clear') {
      return clearProxy();
    }
    return runPopupOperation(lastOperation.kind);

  }

  async function runPopupOperation(operation, applyAll = false) {

    if (busyOperation) {
      return;
    }
    invalidateReload();
    const epoch = tabEpoch;
    const originalTab = resourceTab;
    busyOperation = operation;
    lastOperation = null;
    renderPopup(latestState);
    try {
      const configuration = latestState.configuration || {};
      const request = {tabUrl: activeTabUrl, expectedRevision: configuration.savedRevision,
        expectedEffectiveId: configuration.effectiveId || null};
      const editSite = latestState.controllable && isSiteDraftDirty(latestState);
      if (editSite) {
        if (latestState.savedRoute || latestState.siteRule.overlap) {
          throw Object.assign(new Error('SAVED_REVISION_CHANGED'), {code: 'SAVED_REVISION_CHANGED'});
        }
        Object.assign(request, {mode: draft.siteMode, scope: draft.siteScope, applyAll});
      }
      const method = editSite ? 'applySiteConfiguration' : 'applySavedConfiguration';
      const result = await rpc.callBackground(method, request);
      latestState = result.popupState || latestState;
      lastOperation = Object.assign({kind: operation}, result);
      if (result.ok !== false) {
        scopeOpen = false;
        draft = createDraft(latestState);
        if (result.ok === true && result.popupState) await offerReload(originalTab, epoch);
      }
    } catch (err) {
      lastOperation = createOperationError(operation, err);
      if (['SAVED_REVISION_CHANGED', 'PENDING_CONFIRMATION_REQUIRED'].includes(err.code)) {
        latestState = await rpc.callBackground('getPopupState', {tabUrl: activeTabUrl});
        lastOperation = {kind: operation, ok: false, status: 'stale', message: t('unifiedPopupConflict')};
      }
    } finally {
      busyOperation = '';
      renderPopup(latestState);
    }

  }

  async function refreshRoutingData() {

    if (isOperationBusy(latestState) || !latestState.routingData ||
        !latestState.routingData.canCheck) return;
    busyOperation = 'updatePac';
    routingUpdateResult = null;
    const expectedSourceId = latestState.sourceId;
    const target = sourceTarget(latestState);
    let status = 'FAILED';
    renderPopup(latestState);
    try {
      const params = expectedSourceId ? {expectedSourceId} : {};
      const result = await rpc.callBackground('refreshRoutingData', params);
      if (result && window.rucbRoutingDataStatus.RESULTS.includes(result.status)) {
        status = result.status;
      }
    } catch (_error) {
      // Preserve only a safe failure category.
    }
    // A failed readback has its own Retry control. Never repaint the old state over it.
    const confirmed = await loadPopup(true);
    busyOperation = '';
    if (!confirmed) return;
    const current = sourceTarget(latestState);
    routingUpdateResult = {target: current, status: target === current ? status : 'CHANGED'};
    requestedFocus = 'routing-data-check';
    renderPopup(latestState);

  }

  async function clearProxy() {

    if (busyOperation) {
      return;
    }
    invalidateReload();
    busyOperation = 'clear';
    lastOperation = null;
    renderPopup(latestState);
    try {
      const result = await rpc.callBackground('clearProxy');
      latestState = await rpc.callBackground('getPopupState', {
        tabUrl: activeTabUrl,
      });
      lastOperation = Object.assign({
        kind: 'clear',
        message: result.ok === false ?
          t('popupClearProxyFailed') :
          t(result.cleanupStatus === 'deferred' ?
            'popupProxyClearDeferred' :
            'popupProxyCleared'),
      }, result);
      if (result.ok !== false) {
        draft = createDraft(latestState);
      }
    } catch (err) {
      lastOperation = createOperationError('clear', err);
    } finally {
      busyOperation = '';
      renderPopup(latestState);
    }

  }

  function createOperationError(kind, err) {

    return {
      kind,
      ok: false,
      status: err && err.code === 'PAC_APPLY_STALE' ? 'stale' : 'error',
      message: '',
      error: {
        code: err && err.code || 'POPUP_OPERATION_FAILED',
      },
    };

  }

  function getSafeOperationMessage(operation) {

    if (operation.status === 'stale') {
      return t('popupStaleOperation');
    }
    const code = operation.error && operation.error.code || '';
    const issue = window.rucbRoutingDataStatus.issueKey(code);
    if (issue) return t(issue);
    if (code === 'PROXY_RULE_NO_CANDIDATE') {
      return t('popupNoProxyCandidate');
    }
    if (operation.kind === 'clear') {
      return t('popupClearProxyFailed');
    }
    if (operation.kind === 'check') {
      return t('popupProxyCheckInconclusive');
    }
    if (operation.kind === 'updatePac') {
      return t('popupRoutingUpdateFailed');
    }
    return t('popupOperationFailed');

  }

  function getOperationFailureText(operation) {

    if (operation.saved === true) {
      const summary = t(operation.previousActive === true ? 'unifiedSiteSaved' : 'unifiedSiteSavedApplyFailed');
      const detail = getSafeOperationMessage(operation);
      return detail === t('popupOperationFailed') ? summary : summary + ' ' + detail;
    }
    if (operation.previousActive === true) {
      const issue = operation.error && window.rucbRoutingDataStatus.issueKey(operation.error.code);
      return t('unifiedApplyFailed') + (issue ? ' ' + t(issue) : '');
    }
    return operation.status === 'stale' ? t('unifiedPopupConflict') : getSafeOperationMessage(operation);

  }

  function localizeOperationMessage(message) {

    const text = String(message || '');
    const exact = {
      'PAC settings changed. Apply changes to activate.':
        t('popupChangesPending'),
      'PAC downloaded and cooked.': t('popupRoutingDataUpdated'),
      'Settings applied.': t('popupSettingsApplied'),
      'No proxy is enabled. Enable Tor, WARP, or an own proxy.':
        t('popupNoProxyCandidate'),
      'No proxy candidate enabled. Enable Local Tor, Tor Browser, WARP, or own proxy.':
        t('popupNoProxyCandidate'),
      'No proxy candidate enabled.': t('popupNoProxyCandidate'),
      'Select a PAC provider first.': t('popupSelectPacProviderFirst'),
      'Periodic PAC update is already running.':
        t('popupPeriodicUpdateRunning'),
      'Another PAC operation is already running.':
        t('popupPacOperationRunning'),
      'PAC application was superseded by newer PAC settings or an operation.':
        t('popupStaleOperation'),
    };
    return exact[text] || t('popupOperationCompleted');

  }

  function focusRequestedControl() {

    if (!requestedFocus) {
      return;
    }
    const target = findByFocusKey(root, requestedFocus);
    requestedFocus = '';
    if (target && !target.disabled && typeof target.focus === 'function') {
      target.focus();
      return true;
    }
    return false;

  }

  function findByFocusKey(parent, focusKey) {

    if (parent.dataset && parent.dataset.focusKey === focusKey) {
      return parent;
    }
    const children = Array.from(parent.children || []);
    for (const child of children) {
      const match = findByFocusKey(child, focusKey);
      if (match) {
        return match;
      }
    }
    return null;

  }

  async function openFullSettings() {

    if (openingSettings) {
      return;
    }
    openingSettings = true;
    try {
      await rpc.callBackground('openOptionsPage');
      window.close();
    } catch (err) {
      chrome.runtime.openOptionsPage();
    } finally {
      openingSettings = false;
    }

  }

  function appendOptionsLink(parent, text, section, className) {

    const link = append(parent, 'a', className || 'settings-link');
    link.textContent = text;
    link.dataset.focusKey = `options-${section}-${className || 'link'}`;
    link.href = `${chrome.runtime.getURL('pages/options/index.html')}#${section}`;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    return link;

  }

  function appendButton(parent, text, className) {

    const button = append(parent, 'button', className || 'ui-button');
    button.type = 'button';
    button.textContent = text;
    return button;

  }

  function append(parent, tagName, className) {

    const element = document.createElement(tagName);
    if (className) {
      element.className = className;
    }
    parent.appendChild(element);
    return element;

  }

  function appendText(parent, tagName, text, className) {

    const element = append(parent, tagName, className);
    element.textContent = text;
    return element;

  }

  function clear(element) {

    while (element.firstChild) {
      element.removeChild(element.firstChild);
    }

  }

})();
