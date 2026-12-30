'use strict';

(function() {

  const savedMethods = new Set(['setPacMods', 'setCurrentPacProvider', 'addCustomPacProvider',
    'updateCustomPacProvider', 'deleteCustomPacProvider', 'setProxyAuthEnabled']);
  const activity = window.rcbSiteRuleList.activity();
  const rpc = {
    callBackground(method, params = {}) {

      if (savedMethods.has(method)) {
        params = Object.assign({}, params, {
          expectedRevision: state.operationRevision === undefined ?
            savedRevision() : state.operationRevision,
        });
      }
      const sent = activity.run(method, () => window.mv3Rpc.callBackground(method, params));
      if (method !== 'setPacMods') return sent;
      return sent.then((result) => {
        if (result && result.ok) {
          window.rcbSiteRuleList.verifiedEdit(
              document, params.expectedRevision, result.savedRevision,
          );
        }
        return result;
      });

    },
  };
  const root = document.getElementById('app-root');
  const REDACTED_PASSWORD = '***';
  const NAV_ITEMS = Object.freeze([
    ['overview', 'optionsNavOverview'],
    ['routing-sources', 'optionsNavRoutingSources'],
    ['site-rules', 'optionsNavSiteRules'],
    ['proxy-methods', 'optionsNavProxyMethods'],
    ['maintenance', 'optionsNavMaintenance'],
    ['import-export', 'transferTitle'],
    ['advanced', 'optionsNavAdvanced'],
    ['about', 'optionsAbout'],
  ]);
  const HASH_ALIASES = Object.freeze({
    'proxy-rulist': Object.freeze({
      section: 'proxy-methods',
      focusId: 'proxy-rulist',
    }),
    'proxy-source-consent': Object.freeze({
      section: 'proxy-methods',
      focusId: 'proxy-source-consent',
    }),
    'proxy-source-enabled': Object.freeze({
      section: 'proxy-methods',
      focusId: 'proxy-source-enabled',
    }),
    'updates-health': Object.freeze({
      section: 'maintenance',
      focusId: 'maintenance-updates-heading',
    }),
    'updates': Object.freeze({
      section: 'maintenance',
      focusId: 'maintenance-updates-heading',
    }),
    'diagnostics': Object.freeze({
      section: 'maintenance',
      focusId: 'maintenance-diagnostics-heading',
      openDisclosure: 'diagnostics-expert',
    }),
  });
  const state = {
    snapshot: null,
    requestSerial: 0,
    readback: null,
    readFailed: false,
    drafts: new Map(),
    pending: new Set(),
    providerUpdateError: null,
    openDisclosures: new Set(),
    activeSection: 'overview',
    message: null,
    retry: null,
    listenersInstalled: false,
    setupEligibilityInitialized: false,
    setupEligible: false,
    setupStep: null,
    setupSource: null,
    setupDismissed: false,
    setupSiteResult: null,
    setupSiteEffectiveId: null,
  };
  let refreshPromise = null;
  let activeRefreshOptions = null;
  let pendingRefreshOptions = null;
  let fieldId = 0;
  let proxyEditorId = 0;
  let statusId = 0;
  let renderTransfer = () => {};
  const transferUi = window.rucbConfigurationTransferUi;
  const transferModel = transferUi && transferUi.createController({
    hasDraft: hasDirtyDrafts,
    call: (action, params) => rpc.callBackground({export: 'exportConfiguration',
      preview: 'previewConfigurationImport', import: 'importConfiguration'}[action], params),
    changed: () => renderTransfer(),
    onImported: () => {
      window.rcbSiteRuleList.forget(document);
      return readSaved();
    },
    download: (value, support) => transferUi.download(document, value, support),
  });

  function t(key, substitutions) {

    return window.mv3I18n ?
      window.mv3I18n.t(key, substitutions) :
      chrome.i18n.getMessage(key, substitutions) || key;

  }

  function append(parent, tagName, className) {

    const node = document.createElement(tagName);
    if (className) {
      node.className = className;
    }
    parent.appendChild(node);
    return node;

  }

  function appendText(parent, tagName, text, className) {

    const node = append(parent, tagName, className);
    node.textContent = text === null || text === undefined ? '' : String(text);
    return node;

  }

  function clone(value) {

    return JSON.parse(JSON.stringify(value));

  }

  function isObject(value) {

    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);

  }

  function formatTime(value) {

    if (!value) {
      return t('optionsNone');
    }
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ?
      t('optionsNone') :
      date.toLocaleString();

  }

  function formatCount(count, singularKey, pluralKey) {

    const value = Number(count) || 0;
    return t(value === 1 ? singularKey : pluralKey, [String(value)]);

  }

  function setMessage(text, tone = 'info', retry) {

    state.message = text ? {text: String(text), tone} : null;
    state.retry = typeof retry === 'function' ? retry : null;
    updateMessageBanner();

  }

  function getSafeError(error, context) {

    const code = error && error.code || '';
    if (code === 'ANTIZAPRET_COOLDOWN') {
      return window.rucbRoutingDataStatus.antizapretWait(t, error.retryAfterSeconds);
    }
    const issue = window.rucbRoutingDataStatus.issueKey(code);
    if (issue) return t(issue);
    if (code === 'ANTIFILTER_PROXY_REQUIRED' || code === 'DOMAIN_PROVIDER_PROXY_REQUIRED') {
      return t('antifilterProxyRequired');
    }
    const localPacErrors = {
      ANTIZAPRET_INVALID_PAC: 'optionsLocalAntizapretInvalid',
      ANTIZAPRET_LOCAL_PROXY_REQUIRED: 'optionsLocalAntizapretProxyRequired',
      ANTIZAPRET_LOCAL_FILE_REQUIRED: 'optionsLocalAntizapretFileRequired',
    };
    if (localPacErrors[code]) return t(localPacErrors[code]);
    const message = String(error && error.message || '');
    const keys = {
      CUSTOM_PROVIDER_LABEL_REQUIRED: 'optionsProviderNameRequired',
      CUSTOM_PROVIDER_URL_REQUIRED: 'optionsProviderUrlRequired',
      CUSTOM_PROVIDER_URL_INVALID: 'optionsProviderUrlInvalid',
      CUSTOM_PROVIDER_URL_SCHEME: 'optionsProviderUrlScheme',
      CUSTOM_PROVIDER_URL_CREDENTIALS: 'optionsProviderUrlCredentials',
      CUSTOM_PROVIDER_TOO_MANY_URLS: 'optionsProviderTooManyUrls',
      CUSTOM_PROVIDER_NOT_FOUND: 'optionsProviderNotFound',
      BUILT_IN_PROVIDER_READ_ONLY: 'optionsProviderBuiltInReadOnly',
      PROXY_RULE_NO_CANDIDATE: 'popupNoProxyCandidate',
      CREDENTIALS_REQUIRED: 'transferCredentialsRequired',
      PAC_APPLY_STALE: 'optionsConflictError',
    };
    if (keys[code]) {
      return t(keys[code]);
    }
    if (/stale|revision/i.test(message)) {
      return t('optionsConflictError');
    }
    if (context === 'provider') {
      return t('optionsProviderSaveFailed');
    }
    if (context === 'validation') {
      return t('optionsValidationFailed');
    }
    if (context === 'apply') {
      return t('optionsApplyFailedSafe');
    }
    return t('optionsOperationFailedSafe');

  }

  function getPacRevision(snapshot = state.snapshot) {

    const pacMods = snapshot && snapshot.state && snapshot.state.pacMods;
    return Number.isSafeInteger(pacMods && pacMods.credentialRevision) ?
      pacMods.credentialRevision :
      null;

  }

  function savedRevision(snapshot = state.snapshot) {

    return snapshot && snapshot.state && snapshot.state.savedRevision;

  }

  function getDraftRemoteSignature(key, snapshot = state.snapshot) {

    if (!snapshot) {
      return null;
    }
    if (key.startsWith('provider:') && key !== 'provider:add') {
      const providerKey = key.slice('provider:'.length);
      const provider = (snapshot.providers || []).find((entry) =>
        entry.key === providerKey,
      );
      return JSON.stringify(provider ? {
        key: provider.key,
        label: provider.label,
        description: provider.description || '',
        updatedAt: provider.updatedAt,
        enabled: provider.enabled !== false,
      } : {missing: true});
    }
    if (key === 'updates') {
      const autoUpdate = snapshot.reliability &&
        snapshot.reliability.autoUpdate || {};
      return JSON.stringify({enabled: autoUpdate.enabled === true});
    }
    if (key === 'notifications') {
      return JSON.stringify(
          snapshot.state && snapshot.state.notificationPrefs || {},
      );
    }
    return null;

  }

  function hasDirtyDrafts() {

    return Array.from(state.drafts.values()).some((draft) => draft.dirty);

  }

  function getDirtyDrafts() {

    return Array.from(state.drafts.entries())
        .filter((entry) => entry[1].dirty);

  }

  function serializeForm(form) {

    if (form.readDraft) return form.readDraft();
    return Array.from(form.querySelectorAll('input, select, textarea'))
        .filter((input) => !['button', 'submit'].includes(input.type))
        .map((input) => ({
          name: input.name || '',
          type: input.type || input.tagName.toLowerCase(),
          value: input.value,
          checked: input.checked === true,
        }));

  }

  function restoreForm(form, values) {

    if (form.restoreDraft) return form.restoreDraft(values);
    const inputs = Array.from(
        form.querySelectorAll('input, select, textarea'),
    ).filter((input) => !['button', 'submit'].includes(input.type));
    (values || []).forEach((saved, index) => {
      const input = inputs[index];
      if (!input || input.name !== saved.name || input.type !== saved.type) {
        return;
      }
      if (['checkbox', 'radio'].includes(input.type)) {
        input.checked = saved.checked === true;
      } else {
        input.value = saved.value;
      }
    });

  }

  function bindDraftForm(form, key, options = {}) {

    form.dataset.draftKey = key;
    form.saveDraft = options.save;
    let draft = state.drafts.get(key);
    const baseline = serializeForm(form);
    if (!draft) {
      draft = {
        savedRevision: savedRevision(),
        baseline,
        values: baseline,
        dirty: false,
        conflict: false,
        pacRevision: options.usesPacMods ? getPacRevision() : null,
        usesPacMods: options.usesPacMods === true,
        remoteSignature: getDraftRemoteSignature(key),
      };
      state.drafts.set(key, draft);
    } else if (draft.dirty) {
      restoreForm(form, draft.values);
    } else {
      draft.baseline = baseline;
      draft.values = baseline;
      draft.pacRevision = options.usesPacMods ? getPacRevision() : null;
      draft.conflict = false;
      draft.remoteSignature = getDraftRemoteSignature(key);
      draft.savedRevision = savedRevision();
    }
    const record = () => {
      const wasDirty = draft.dirty;
      const current = serializeForm(form);
      draft.values = current;
      draft.dirty = JSON.stringify(current) !== JSON.stringify(draft.baseline);
      if (!draft.dirty) {
        draft.conflict = false;
      }
      // Keep every edit, but don't replace focused controls on each keystroke.
      if (draft.dirty !== wasDirty) updateDraftPresentation();
    };
    form.addEventListener('input', record);
    form.addEventListener('change', record);
    return draft;

  }

  function markDraftDirty(form) {

    const key = form && form.dataset && form.dataset.draftKey;
    const draft = key && state.drafts.get(key);
    if (!draft) {
      return;
    }
    draft.values = serializeForm(form);
    draft.dirty = true;
    updateDraftPresentation();

  }

  function markDraftClean(key, form) {

    const values = form ? serializeForm(form) : [];
    state.drafts.set(key, {
      baseline: values,
      values,
      dirty: false,
      conflict: false,
      pacRevision: getPacRevision(),
      savedRevision: savedRevision(),
      usesPacMods: state.drafts.get(key) &&
        state.drafts.get(key).usesPacMods === true,
      remoteSignature: getDraftRemoteSignature(key),
    });
    updateDraftPresentation();

  }

  function discardAllDrafts() {

    state.drafts.clear();
    setMessage(t('optionsDraftsDiscarded'), 'info');
    render();

  }

  function captureDraftForms() {

    if (typeof root.querySelectorAll !== 'function') {
      return;
    }
    root.querySelectorAll('form[data-draft-key]').forEach((form) => {
      const draft = state.drafts.get(form.dataset.draftKey);
      if (draft && draft.dirty) {
        draft.values = serializeForm(form);
      }
    });

  }

  function markRemoteConflicts(previousRevision, nextRevision, nextSnapshot) {

    const pacChanged = previousRevision !== null &&
      nextRevision !== null && previousRevision !== nextRevision;
    state.drafts.forEach((draft, key) => {
      if (!draft.dirty) {
        return;
      }
      if (draft.savedRevision !== undefined &&
          draft.savedRevision !== savedRevision(nextSnapshot)) {
        draft.conflict = true;
        return;
      }
      if (draft.usesPacMods && pacChanged) {
        draft.conflict = true;
        return;
      }
      const nextSignature = getDraftRemoteSignature(key, nextSnapshot);
      if (
        draft.remoteSignature !== null &&
        nextSignature !== null &&
        draft.remoteSignature !== nextSignature
      ) {
        draft.conflict = true;
      }
    });

  }

  function getFocusToken() {

    const active = document.activeElement;
    if (!active || !root.contains(active)) {
      return null;
    }
    const stableKey = active.dataset.focusKey || active.id ||
      active.name || null;
    if (stableKey) {
      return {stableKey};
    }
    const form = active.closest('form[data-draft-key]');
    const section = active.closest('[data-options-section]');
    const scope = form || section || root;
    const label = String(active.textContent || '').trim();
    const matches = Array.from(scope.querySelectorAll('button, summary, a'))
        .filter((node) =>
          node.tagName === active.tagName &&
          String(node.type || '') === String(active.type || '') &&
          String(node.textContent || '').trim() === label,
        );
    const index = matches.indexOf(active);
    return index === -1 ? null : {
      draftKey: form && form.dataset.draftKey || null,
      section: section && section.dataset.optionsSection || null,
      tagName: active.tagName,
      type: String(active.type || ''),
      label,
      index,
    };

  }

  function restoreFocus(token) {

    if (!token) {
      return;
    }
    let target = null;
    if (token.stableKey) {
      const candidates = root.querySelectorAll(
          '[data-focus-key], [id], [name]',
      );
      target = Array.from(candidates).find((node) =>
        node.dataset.focusKey === token.stableKey ||
        node.id === token.stableKey ||
        node.name === token.stableKey,
      );
    } else {
      let scope = root;
      if (token.draftKey) {
        scope = Array.from(root.querySelectorAll('form[data-draft-key]'))
            .find((form) => form.dataset.draftKey === token.draftKey) || root;
      } else if (token.section) {
        scope = Array.from(root.querySelectorAll('[data-options-section]'))
            .find((section) =>
              section.dataset.optionsSection === token.section,
            ) || root;
      }
      target = Array.from(scope.querySelectorAll('button, summary, a'))
          .filter((node) =>
            node.tagName === token.tagName &&
            String(node.type || '') === token.type &&
            String(node.textContent || '').trim() === token.label,
          )[token.index] || null;
    }
    if (target && !target.hidden && !target.disabled) {
      target.focus();
    }

  }

  // A large Save may finish seconds before the refreshed model arrives.
  // Never send the old revision from a newly rendered Apply button.
  async function readSaved(options) {

    const token = {};
    state.readback = token;
    updateDraftPresentation();
    try {
      return await refresh(options);
    } finally {
      if (state.readback === token) {
        state.readback = null;
        updateDraftPresentation();
      }
    }

  }

  function refresh(options = {}) {

    ++state.requestSerial;
    // Keep one latest refresh behind the active RPC. Retain an operation's
    // completion message when a later storage/proxy event carries no message.
    pendingRefreshOptions = Object.assign({},
        pendingRefreshOptions || activeRefreshOptions, options);
    if (!refreshPromise) {
      refreshPromise = Promise.resolve().then(async () => {
        try {
          let refreshed;
          while (pendingRefreshOptions) {
            activeRefreshOptions = pendingRefreshOptions;
            pendingRefreshOptions = null;
            refreshed = await performRefresh(activeRefreshOptions, state.requestSerial);
          }
          return refreshed;
        } finally {
          refreshPromise = null;
          activeRefreshOptions = null;
        }
      });
    }
    return refreshPromise;

  }

  async function performRefresh(options, serial) {

    const focusToken = options.restoreFocus === false ? null : getFocusToken();
    captureDraftForms();
    const previousRevision = getPacRevision();
    try {
      const snapshot = await rpc.callBackground('getState');
      if (serial !== state.requestSerial) {
        return;
      }
      await window.mv3I18n.init(snapshot.state && snapshot.state.uiLanguage);
      if (serial !== state.requestSerial) {
        return;
      }
      markRemoteConflicts(
          previousRevision,
          getPacRevision(snapshot),
          snapshot,
      );
      if (state.readFailed && state.message && state.message.readFailed) {
        state.message = null;
        state.retry = null;
      }
      state.readFailed = false;
      state.snapshot = snapshot;
      const config = snapshot.configuration || {};
      const message = state.message;
      if (message && message.effectiveId && (!config.active || config.blocked ||
          config.effectiveId !== message.effectiveId ||
          config.pending && message.tone === 'success')) {
        state.message = null;
      }
      if (message && (message.savedSourceId && message.savedSourceId !== snapshot.savedSourceId ||
          message.providerKey && (message.providerKey !== updateSourceKey() ||
            message.sourceId !== snapshot.sourceId ||
            message.choice !== snapshot.state.currentPacProviderKey))) {
        state.message = state.retry ? {text: t('providerTargetChanged'), tone: 'warning'} : null;
        state.retry = null;
      }
      if (options.appliedRevision !== undefined) {
        const changed = config.savedRevision !== options.appliedRevision || config.pending;
        const confirmed = !changed && config.active && config.effectiveId &&
          !config.blocked && !config.applying;
        state.message = confirmed ?
          {text: t('optionsConfigurationApplied'), tone: 'success', effectiveId: config.effectiveId} :
          {text: t(changed ? 'unifiedPopupConflict' : 'unifiedUnproven'), tone: 'warning'};
        if (confirmed && options.fromSetup) {
          state.setupStep = 'verify';
          state.setupSiteResult = null;
        }
      }
      updateSetupEligibility();
      if (options.message) {
        state.message = {
          text: options.message,
          tone: options.tone || 'success',
        };
      }
      if (hasDirtyDrafts() && root.querySelector('.options-shell') && !setupReviewChanged()) {
        updateLiveState();
        updateDraftPresentation();
      } else {
        render();
        restoreFocus(focusToken);
      }
      return true;
    } catch (error) {
      if (serial !== state.requestSerial) {
        return;
      }
      if (state.snapshot) {
        state.readFailed = true;
        setMessage(t('optionsRefreshFailedDraftsKept'), 'error', () => refresh());
        state.message.readFailed = true;
        updateLiveState();
        updateDraftPresentation();
      } else {
        renderLoadError();
      }
    }

  }

  async function runOperation(key, button, action, options = {}) {

    if (state.pending.size || state.readback && key !== 'configuration:clear') {
      return null;
    }
    const base = options.draftKey && state.drafts.get(options.draftKey);
    if (base && base.conflict) {
      setMessage(t('unifiedConflict'), 'warning');
      return null;
    }
    state.operationRevision = options.expectedRevision === undefined ?
      base ? base.savedRevision : savedRevision() : options.expectedRevision;
    state.pending.add(key);
    state.lastErrorCode = null;
    state.lastErrorContext = null;
    if (button) {
      button.disabled = true;
      button.setAttribute('aria-busy', 'true');
      if (button.dataset.busyText) {
        button.textContent = button.dataset.busyText;
      }
    }
    updateDraftPresentation();
    try {
      const result = await action();
      const acceptedStatuses = options.acceptStatuses || [];
      if (
        result &&
        result.ok === false &&
        !acceptedStatuses.includes(result.status)
      ) {
        const operationError = new Error('Operation rejected.');
        operationError.code = result.error && result.error.code ||
          result.code || result.status;
        if (operationError.code === 'ANTIZAPRET_COOLDOWN' && result.error && result.error.details) {
          operationError.retryAfterSeconds = result.error.details.retryAfterSeconds;
        }
        throw operationError;
      }
      state.retry = null;
      return result;
    } catch (error) {
      state.lastErrorCode = error && error.code;
      state.lastErrorContext = options.context;
      if (options.onError) {
        options.onError(error);
        return null;
      }
      const message = getSafeError(error, options.context);
      setMessage(
          message,
          state.lastErrorCode === 'ANTIZAPRET_COOLDOWN' ? 'warning' : 'error',
          options.retry && state.lastErrorCode !== 'ANTIZAPRET_COOLDOWN' ?
            () => options.retry() : null,
      );
      if (/stale|revision/i.test(String(error && error.code || '')) ||
          /stale|revision/i.test(String(error && error.message || '')) ||
          error && error.code === 'PAC_APPLY_STALE') {
        const draft = options.draftKey &&
          state.drafts.get(options.draftKey);
        if (draft) {
          draft.conflict = true;
        }
      }
      return null;
    } finally {
      state.pending.delete(key);
      state.operationRevision = undefined;
      if (button && button.parentNode) {
        button.removeAttribute('aria-busy');
        button.disabled = false;
        if (button.dataset.idleText) {
          button.textContent = button.dataset.idleText;
        }
      }
      updateDraftPresentation();
    }

  }

  function installGlobalListeners() {

    if (state.listenersInstalled) {
      return;
    }
    state.listenersInstalled = true;
    if (typeof window.addEventListener === 'function') {
      window.addEventListener('hashchange', () => {
        activateHashTarget(true);
      });
      window.addEventListener('beforeunload', (event) => {
        if (!hasDirtyDrafts()) {
          return;
        }
        event.preventDefault();
        event.returnValue = '';
      });
    }
    if (typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          refresh();
        }
      });
    }
    if (
      chrome.storage && chrome.storage.onChanged &&
      typeof chrome.storage.onChanged.addListener === 'function'
    ) {
      chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName === 'local' && changes && changes.mv3State) {
          const saved = changes.mv3State.newValue;
          // This tab reads the full snapshot on both success and failure. Do
          // not keep loading the same rules for each intermediate status write.
          if (state.pending.has('configuration:apply') && saved &&
              saved.savedRevision === savedRevision()) return;
          if (state.snapshot && saved && saved.savedRevision > savedRevision()) readSaved();
          else refresh();
        }
      });
    }
    if (
      chrome.proxy && chrome.proxy.settings &&
      chrome.proxy.settings.onChange &&
      typeof chrome.proxy.settings.onChange.addListener === 'function'
    ) {
      chrome.proxy.settings.onChange.addListener((details) => {
        if (state.pending.has('configuration:apply') && details &&
            details.levelOfControl === 'controlled_by_this_extension') return;
        refresh();
      });
    }

  }

  function getHashTarget() {

    const section = String(window.location.hash || '').replace(/^#/, '');
    if (NAV_ITEMS.some((item) => item[0] === section)) {
      return {section};
    }
    return HASH_ALIASES[section] || {section: 'overview'};

  }

  function activateHashTarget(moveFocus) {

    const target = getHashTarget();
    activateSection(target.section, moveFocus, target);

  }

  function activateSection(sectionId, moveFocus, target = {}) {

    const next = NAV_ITEMS.some((item) => item[0] === sectionId) ?
      sectionId :
      'overview';
    state.activeSection = next;
    root.querySelectorAll('[data-options-section]').forEach((section) => {
      section.hidden = section.dataset.optionsSection !== next;
    });
    root.querySelectorAll('.options-nav a').forEach((link) => {
      if (link.dataset.section === next) {
        link.setAttribute('aria-current', 'page');
      } else {
        link.removeAttribute('aria-current');
      }
    });
    const select = root.querySelector('#options-section-select');
    if (select) {
      select.value = next;
    }
    if (next === 'proxy-methods') {
      const saved = state.snapshot.state;
      // Do not hide a prior grant, an active source or the wizard target.
      for (const id of ['proxy-source-consent', 'proxy-rulist']) {
        const input = root.querySelector('#' + id);
        input.parentNode.hidden = target.focusId !== id && !input.checked &&
          !saved.pacMods[input.name] && saved.currentPacProviderKey !== 'antifilter' &&
          !(saved.proxyApply && saved.proxyApply.providerKey === 'antifilter');
      }
    }
    const actionBar = root.querySelector('#global-action-bar');
    if (actionBar && state.snapshot) {
      // Keep a single set of revision-checked controls. A source radio should
      // lead to the next action before diagnostics, custom sources or imports.
      const choice = next === 'routing-sources' && root.querySelector('.source-choice.selected');
      const parent = choice ? choice.parentNode : root.querySelector('.options-main');
      if (actionBar.parentNode !== parent) {
        parent.insertBefore(actionBar, choice ? choice.nextSibling : null);
      }
      if (moveFocus) {
        actionBar.replaceChildren();
        renderGlobalActionBarContents(actionBar);
      }
    }
    if (target.openDisclosure) {
      state.openDisclosures.add(target.openDisclosure);
      const details = root.querySelector(
          `[data-disclosure-key="${target.openDisclosure}"]`,
      );
      if (details) {
        details.open = true;
      }
    }
    if (moveFocus) {
      const focusTarget = root.querySelector(
          `#${target.focusId || `${next}-heading`}`,
      );
      if (focusTarget) {
        if (focusTarget.tagName !== 'INPUT') focusTarget.setAttribute('tabindex', '-1');
        focusTarget.focus();
      }
    }

  }

  function renderLoading() {

    root.replaceChildren();
    root.setAttribute('aria-busy', 'true');
    const card = append(root, 'section', 'loading-shell ui-card');
    appendText(card, 'h1', t('popupTitle'));
    appendText(card, 'p', t('optionsLoadingPage'));
    append(card, 'div', 'loading-line short');
    append(card, 'div', 'loading-line');
    append(card, 'div', 'loading-line');

  }

  function renderLoadError() {

    root.replaceChildren();
    root.removeAttribute('aria-busy');
    const card = append(root, 'section', 'loading-shell ui-card');
    appendText(card, 'h1', t('optionsLoadFailedTitle'));
    appendText(card, 'p', t('optionsLoadFailedHelp'));
    const button = createButton(
        card,
        t('popupRetry'),
        'primary',
    );
    button.onclick = () => refresh({restoreFocus: false});

  }

  function render() {

    if (!state.snapshot) {
      renderLoading();
      return;
    }
    fieldId = 0;
    proxyEditorId = 0;
    root.replaceChildren();
    root.removeAttribute('aria-busy');
    document.title = t('optionsPageTitle');
    const shell = append(root, 'div', 'options-shell');
    renderHeader(shell);
    renderMessageBanner(shell);
    const layout = append(shell, 'div', 'options-layout');
    renderNavigation(layout);
    const main = append(layout, 'div', 'options-main');
    renderMobileNavigation(main);
    renderOverviewSection(main);
    renderRoutingSourcesSection(main);
    renderSiteRulesSection(main);
    renderProxyMethodsSection(main);
    renderMaintenanceSection(main);
    if (transferModel) {
      const section = createPageSection(main, 'import-export', 'transferTitle', 'transferHelp');
      transferUi.mount(append(section, 'div'), {t, heading: false, model: transferModel,
        bind: (render) => {
          renderTransfer = render;
        }});
    }
    renderAdvancedSection(main);
    renderAboutSection(main);
    renderGlobalActionBar(main);
    append(shell, 'div', 'ui-sr-only').setAttribute('aria-live', 'polite');
    activateHashTarget(false);
    updateDraftPresentation();

  }

  function renderHeader(parent) {

    const header = append(parent, 'header', 'options-header');
    const copy = append(header, 'div', 'options-header-copy');
    const brand = appendText(copy, 'p', 'RCB', 'options-brand');
    appendText(brand, 'span', ' Revived', 'brand-edition');
    appendText(brand, 'span', t('brandFullName'), 'brand-subtitle');
    appendText(copy, 'h1', t('optionsSettingsHeading'));
    const preferences = append(header, 'div', 'appearance-controls');
    if (window.rucbTheme) window.rucbTheme.mountControl(preferences, t);
    const language = append(preferences, 'label', 'language-field');
    appendText(language, 'span', t('optionsLanguage'));
    const select = append(language, 'select', 'ui-input');
    select.setAttribute('aria-label', t('optionsLanguage'));
    [
      ['auto', t('optionsLanguageAuto')],
      ['ru', t('optionsLanguageRu')],
      ['en', t('optionsLanguageEn')],
    ].forEach(([value, label]) => {
      const option = appendText(select, 'option', label);
      option.value = value;
    });
    select.value = state.snapshot.state.uiLanguage || 'auto';
    select.onchange = async () => {
      if (hasDirtyDrafts() && !window.confirm(
          t('optionsConfirmLanguageWithDrafts'),
      )) {
        select.value = state.snapshot.state.uiLanguage || 'auto';
        return;
      }
      const result = await runOperation(
          'language',
          select,
          () => rpc.callBackground('setUiLanguage', {
            language: select.value,
          }),
      );
      if (result) {
        window.location.reload();
      }
    };

  }

  function renderNavigation(parent) {

    const nav = append(parent, 'nav', 'options-nav');
    nav.setAttribute('aria-label', t('optionsNavigationLabel'));
    NAV_ITEMS.forEach(([id, labelKey]) => {
      const link = appendText(nav, 'a', t(labelKey));
      link.href = `#${id}`;
      link.dataset.section = id;
      link.dataset.focusKey = `nav-${id}`;
      link.onclick = (event) => {
        event.preventDefault();
        navigateTo(id);
      };
    });

  }

  function renderMobileNavigation(parent) {

    const label = append(parent, 'label', 'mobile-nav');
    appendText(label, 'span', t('optionsNavigationLabel'), 'field-label');
    const select = append(label, 'select', 'ui-input');
    select.id = 'options-section-select';
    NAV_ITEMS.forEach(([id, labelKey]) => {
      const option = appendText(select, 'option', t(labelKey));
      option.value = id;
    });
    select.value = state.activeSection;
    select.onchange = () => {
      navigateTo(select.value);
    };

  }

  function createPageSection(parent, id, titleKey, descriptionKey) {

    const section = append(parent, 'section', 'page-section');
    section.dataset.optionsSection = id;
    section.id = id;
    section.setAttribute('aria-labelledby', `${id}-heading`);
    const header = append(section, 'header', 'section-header');
    const heading = appendText(header, 'h2', t(titleKey));
    heading.id = `${id}-heading`;
    heading.tabIndex = -1;
    appendText(header, 'p', t(descriptionKey), 'section-description');
    return section;

  }

  function createButton(parent, label, variant = '', busyText) {

    const button = appendText(
        parent,
        'button',
        label,
        `ui-button${variant ? ` ${variant}` : ''}`,
    );
    button.type = 'button';
    button.dataset.idleText = label;
    button.dataset.busyText = busyText || label;
    return button;

  }

  function createDetails(parent, key, summary) {

    const details = append(parent, 'details', 'disclosure');
    details.dataset.disclosureKey = key;
    details.open = state.openDisclosures.has(key);
    const summaryNode = appendText(details, 'summary', summary);
    details.addEventListener('toggle', () => {
      if (details.open) {
        state.openDisclosures.add(key);
      } else {
        state.openDisclosures.delete(key);
      }
    });
    const content = append(details, 'div', 'disclosure-content');
    return {details, summary: summaryNode, content};

  }

  function renderMessageBanner(parent) {

    const banner = append(parent, 'div', 'status-banner info');
    banner.id = 'options-message';
    banner.setAttribute('role', 'status');
    populateMessageBanner(banner);

  }

  function updateMessageBanner() {

    const banner = root.querySelector('#options-message');
    if (!banner) {
      return;
    }
    banner.replaceChildren();
    populateMessageBanner(banner);

  }

  function populateMessageBanner(banner) {

    if (!state.message) {
      banner.hidden = true;
      return;
    }
    banner.hidden = false;
    banner.className = `status-banner ${state.message.tone}`;
    appendText(banner, 'span', state.message.text);
    if (state.retry) {
      const retry = createButton(banner, t('popupRetry'), 'quiet');
      retry.onclick = () => state.retry && state.retry();
    }

  }

  function deriveControlView() {

    const snapshot = state.snapshot || {};
    const stored = snapshot.state || {};
    const proxy = snapshot.proxy || {};
    const control = proxy.proxyControl || stored.proxyControl || {};
    const apply = proxy.proxyApply || stored.proxyApply || {};
    const stale = proxy.stale && proxy.stale.cookedPac ||
      snapshot.stale && snapshot.stale.cookedPac || {};
    const rawMode = control.rawValue && control.rawValue.mode;
    const controlsPac = control.controlledByThisExtension === true &&
      rawMode === 'pac_script';
    const external = control.controlledByThisExtension !== true &&
      control.canControl !== true &&
      ['controlled_by_other_extensions', 'not_controllable']
          .includes(control.levelOfControl);
    const busyStatus = String(apply.status || 'idle');
    if (external) {
      const ifCleared = busyStatus === 'cleared';
      return {
        kind: 'external',
        tone: 'error',
        title: t(ifCleared ? 'popupControlOff' : 'popupControlExternal'),
        help: t(ifCleared ?
          'popupControlExternalClearedHelp' :
          'popupControlExternalHelp'),
        controlsPac: false,
        external: true,
        clearAvailable: busyStatus !== 'cleared',
        clearDeferred: ifCleared,
        busy: false,
        stale: Boolean(stale.stale),
      };
    }
    if (busyStatus === 'applying') {
      return {
        kind: 'applying',
        tone: 'warning',
        title: t('popupControlApplying'),
        help: t('popupControlApplyingHelp'),
        controlsPac,
        external: false,
        busy: true,
        stale: Boolean(stale.stale),
      };
    }
    if (busyStatus === 'clearing') {
      return {
        kind: 'clearing',
        tone: 'warning',
        title: t('popupControlClearing'),
        help: t('popupControlClearingHelp'),
        controlsPac,
        external: false,
        busy: true,
        stale: Boolean(stale.stale),
      };
    }
    if (busyStatus === 'error') {
      return {
        kind: 'error',
        tone: 'error',
        title: t('popupControlError'),
        help: t('optionsControlErrorHelp'),
        controlsPac,
        external: false,
        busy: false,
        stale: Boolean(stale.stale),
      };
    }
    if (stale.stale) {
      return {
        kind: 'stale',
        tone: 'warning',
        title: t('popupControlStale'),
        help: controlsPac ?
          t('popupControlStaleActiveHelp') :
          t('popupControlStaleOffHelp'),
        controlsPac,
        external: false,
        busy: false,
        stale: true,
      };
    }
    if (apply.status === 'applied' && controlsPac) {
      return {
        kind: 'active',
        tone: 'success',
        title: t('popupControlActive'),
        help: t('popupControlActiveShort'),
        controlsPac: true,
        external: false,
        busy: false,
        stale: false,
      };
    }
    return {
      kind: 'off',
      tone: 'neutral',
      title: t('popupControlOff'),
      help: t('popupControlOffHelp'),
      controlsPac: false,
      external: false,
      busy: false,
      stale: false,
    };

  }

  function getProviders() {

    return Array.isArray(state.snapshot && state.snapshot.providers) ?
      state.snapshot.providers :
      [];

  }

  function getProviderLabel(provider) {

    if (!provider) {
      return t('popupNotSelected');
    }
    if (provider.key === 'onlyOwnSites') {
      return t('setupTaskManual');
    }
    if (provider.key === 'antizapret-local') return t('optionsLocalAntizapretTitle');
    return provider.label || provider.key;

  }

  function getSelectedProvider() {

    const key = state.snapshot.state.currentPacProviderKey;
    return getProviders().find((provider) => provider.key === key) || null;

  }

  function getProviderDescription(provider) {

    if (provider.key === 'antifilter') return t('antifilterSourceHelp');
    if (provider.key === 'antizapret-local') return t('optionsLocalAntizapretHelp');
    if (provider.key === 'Антизапрет') {
      return t('providerAntizapretDescription');
    }
    if (provider.key === 'Антицензорити') {
      return t('providerAnticensorityDescription');
    }
    if (provider.key === 'onlyOwnSites') {
      return t('providerOnlyOwnSitesDescription');
    }
    return provider.description || t('optionsNoDescription');

  }

  function getDurableProxyApply() {

    return state.snapshot && state.snapshot.state &&
      state.snapshot.state.proxyApply || {};

  }

  function ifPristineInitialSetup() {

    const apply = getDurableProxyApply();
    return String(apply.status || 'idle') === 'idle' &&
      !apply.providerKey &&
      !apply.cookedPacSha256 &&
      !apply.appliedAt &&
      !apply.clearedAt &&
      !apply.error;

  }

  function updateSetupEligibility() {

    if (!state.setupEligibilityInitialized) {
      state.setupEligible = ifPristineInitialSetup();
      state.setupEligibilityInitialized = true;
    }
    const view = deriveControlView();
    const apply = getDurableProxyApply();
    if (state.setupSiteResult && (view.kind !== 'active' ||
      state.setupSiteEffectiveId !== getSetupEffectiveId())) {
      state.setupSiteResult = null;
    }
    if (
      view.controlsPac ||
      ['applied', 'cleared'].includes(String(apply.status || 'idle'))
    ) {
      state.setupEligible = false;
    }

  }

  function ifShowInitialSetup() {

    const view = deriveControlView();
    if (state.setupDismissed) return false;
    if (state.setupStep === 'verify') return view.kind === 'active';
    return state.setupEligible && !view.external && !view.controlsPac;

  }

  function getHealthView() {

    const health = state.snapshot.reliability &&
      state.snapshot.reliability.proxyHealth || {};
    if (health.status === 'ok') {
      return {tone: 'success', text: t('popupProxyHealthOk')};
    }
    if (health.status === 'error') {
      return {tone: 'error', text: t('popupProxyHealthError')};
    }
    if (health.status === 'checking') {
      return {tone: 'warning', text: t('popupProxyHealthChecking')};
    }
    return {tone: '', text: t('popupProxyHealthUnknown')};

  }

  function appendSummaryItem(parent, label, value) {

    const item = append(parent, 'div', 'summary-item');
    appendText(item, 'span', label, 'compact-label');
    return appendText(item, 'span', value, 'summary-value');

  }

  function sourceName(key, active = false) {

    const provider = getProviders().find((item) => item.key === key);
    const custom = key === state.snapshot.activeSource && state.snapshot.activeCustomSource;
    const label = active && custom ? custom.label || t('routingDataSource_custom') :
      key && !provider ? t('routingDataSource_custom') : getProviderLabel(provider);
    return /:\/\/|@/.test(label) ? t('routingDataSource_custom') : label;

  }

  function savedSourceName() {

    const {state: saved, activeCustomSource} = state.snapshot;
    const label = sourceName(saved.currentPacProviderKey);
    return activeCustomSource && activeCustomSource.addressesChanged ?
      t('optionsSourceAddressesChanged', [label]) : label;

  }

  function savedDefinitionChanged() {

    const custom = state.snapshot.activeCustomSource;
    return Boolean(custom && (custom.renamed || custom.addressesChanged));

  }

  function renderSourceSummary(grid, view) {

    grid.replaceChildren();
    if (state.readFailed) return;
    const {configuration, activeSource, state: saved} = state.snapshot;
    const rows = window.rucbRoutingDataStatus.sourceRows(
        configuration, activeSource, saved.currentPacProviderKey,
        savedDefinitionChanged());
    for (const [label, key] of rows) {
      const active = label === 'optionsActiveRoutingSource';
      appendSummaryItem(grid, t(label), active ? sourceName(key, true) : savedSourceName());
    }
    if (rows.length === 1) {
      appendSummaryItem(grid, t('optionsSavedConfiguration'), t(getOverviewFreshness(view)));
    }
    appendSummaryItem(grid, t('popupProxyHealth'), getHealthView().text);
    const autoUpdate = state.snapshot.reliability && state.snapshot.reliability.autoUpdate || {};
    appendSummaryItem(grid, t('optionsLastSuccessfulPacUpdate'), formatTime(autoUpdate.lastSuccessfulUpdateAt));

  }

  function renderOverviewSection(parent) {

    const section = createPageSection(
        parent,
        'overview',
        'optionsNavOverview',
        'optionsOverviewDescription',
    );
    renderInitialSetupCard(section);
    if (ifShowInitialSetup()) return;
    const view = deriveControlView();
    const card = append(section, 'div', `settings-card ui-card status-card ${
      view.tone
    }`);
    const heading = append(card, 'div', 'status-heading');
    const titleWrap = append(heading, 'div');
    const title = appendText(titleWrap, 'div', view.title, 'status-title');
    title.dataset.liveValue = 'control-title';
    const help = appendText(titleWrap, 'p', view.help, 'status-copy');
    help.dataset.liveValue = 'control-help';
    const pill = appendText(
        heading,
        'span',
        getControlPillLabel(view),
        `ui-pill ${view.tone === 'neutral' ? '' : view.tone}`,
    );
    pill.dataset.liveValue = 'control-pill';
    const grid = append(card, 'div', 'summary-grid');
    grid.id = 'overview-summary';
    renderSourceSummary(grid, view);
    if (view.controlsPac) {
      appendText(card, 'p', t('optionsSetupVerifyHelp'), 'section-description');
    }
    if (!getSelectedProvider() && !state.setupEligible) {
      const warning = append(card, 'div', 'status-banner warning');
      warning.setAttribute('role', 'status');
      appendText(warning, 'strong', t('optionsChooseSourceTitle'));
      appendText(warning, 'p', t('optionsChooseSourceHelp'));
      const button = createButton(
          warning,
          t('optionsGoToRoutingSources'),
          'quiet',
      );
      button.onclick = () => navigateTo('routing-sources');
    }

  }

  function getOverviewFreshness(view) {

    const {configuration, activeSource} = state.snapshot;
    if (configuration && (configuration.blocked ||
        configuration.active && (!configuration.effectiveId || !activeSource))) return 'unifiedUnproven';
    if (configuration && !configuration.active) return 'optionsStateOff';
    if (view.stale || configuration && configuration.pending) return 'optionsApplyRequired';
    return view.controlsPac ? 'optionsConfigurationCurrent' : 'optionsStateOff';

  }

  function renderInitialSetupCard(parent) {

    if (!ifShowInitialSetup()) {
      if (state.setupDismissed && state.setupEligible && !deriveControlView().external) {
        const resume = createButton(parent, t('optionsSetupResume'), 'quiet');
        resume.onclick = () => {
          state.setupDismissed = false;
          focusSetup();
        };
      }
      return;
    }
    const {provider, action} = getSetupReview();
    const step = state.setupStep === 'verify' ? 'verify' :
      provider && state.setupStep !== 'source' ? 'review' : 'source';
    const view = deriveControlView();
    const card = append(parent, 'section', 'settings-card ui-card setup-card');
    card.id = 'initial-setup-card';
    card.setAttribute('aria-labelledby', 'initial-setup-heading');
    const steps = append(card, 'ol', 'setup-progress');
    ['source', 'review', 'verify'].forEach((name, index) => {
      const item = appendText(steps, 'li', t([
        'optionsSetupProgressSource', 'optionsSetupProgressReview', 'optionsSetupProgressVerify',
      ][index]));
      if (name === step) item.setAttribute('aria-current', 'step');
    });
    const heading = appendText(card, 'h3', t({
      source: 'optionsSetupSourceTitle',
      review: 'optionsSetupReviewTitle',
      verify: 'optionsSetupVerifyTitle',
    }[step]));
    heading.id = 'initial-setup-heading';
    heading.tabIndex = -1;

    if (step === 'source') {
      renderSetupSource(card, provider);
    } else if (step === 'review') {
      renderSetupReview(card, provider, view, action);
    } else {
      renderSetupVerification(card);
    }
    const skip = createButton(card.querySelector('.setup-actions'), t(step === 'verify' ?
      'optionsSetupFinish' : 'optionsSetupSkip'), 'quiet');
    skip.onclick = () => {
      if (state.pending.size) return;
      state.setupDismissed = true;
      focusSetup();
    };

  }

  function renderSetupVerification(card) {

    const result = state.setupSiteResult;
    const manual = getDurableProxyApply().providerKey === 'onlyOwnSites' &&
      !(state.snapshot.configuration || {}).pending;
    const help = window.rucbRoutingDataStatus.setupGuidance({
      result, manual, hasProxy: getProxyCandidateCount() > 0,
      hasProxyRule: manual && getSiteRules().some((rule) =>
        rule.enabled !== false && rule.action === 'PROXY'),
    });
    const status = {opened: 'optionsSetupSiteOpened', failed: 'optionsSetupSiteFailed',
      partial: 'setupSitePartial'};
    appendText(card, 'p', t(status[result] || 'optionsSetupSiteUnchecked'), 'ui-pill')
        .setAttribute('role', 'status');
    if (!result || help) {
      appendText(card, 'p', t(help || 'optionsSetupVerifyHelp'), 'section-description');
    }
    const actions = append(card, 'div', 'setup-actions');
    const connections = help === 'setupManualConnectionHelp';
    if (connections || help === 'optionsSetupSiteFailureHelp') {
      const review = createButton(actions,
          t(connections ? 'optionsSetupConfigureProxies' : 'optionsNavSiteRules'), 'primary');
      review.onclick = () => navigateTo(connections ? 'proxy-methods' : 'site-rules');
    }
    if (result === 'opened') return;
    for (const [value, key] of [['opened', 'optionsSetupMarkOpened'],
      ['failed', 'optionsSetupMarkFailed'], ['partial', 'setupPartialAction']]) {
      if (value === result) continue;
      const button = createButton(actions, t(key), !result && !connections &&
        value === 'opened' ? 'primary' : 'quiet');
      button.onclick = () => {
        state.setupSiteResult = value;
        state.setupSiteEffectiveId = getSetupEffectiveId();
        focusSetup();
      };
    }

  }

  function getSetupEffectiveId() {

    return (state.snapshot.configuration || {}).effectiveId ||
      getDurableProxyApply().cookedPacSha256 || null;

  }

  function focusSetup() {

    render();
    const target = root.querySelector('#initial-setup-heading') ||
      root.querySelector('#overview-heading');
    if (target && !root.querySelector('#overview').hidden) target.focus();

  }

  function renderSetupSource(card, provider) {

    const intro = append(card, 'div', 'setup-choice-intro');
    const help = appendText(intro, 'p', t('optionsSetupSourceHelp'), 'section-description');
    help.id = 'options-setup-source-help';
    const bring = createButton(intro, t('setupBringList'), 'quiet');
    bring.dataset.setupList = '';
    bring.onclick = () => {
      navigateTo('site-rules');
      const add = root.querySelector('[data-bulk-open]');
      if (add) add.click();
    };
    const connections = append(intro, 'details', 'setup-connection-help');
    appendText(connections, 'summary', t('setupConnectionTitle'));
    appendText(connections, 'p', t('setupConnectionHelp'), 'section-description');
    const sourceProxies = state.snapshot.state.pacMods.usePacScriptProxies !== false;
    const list = append(card, 'fieldset', 'source-choice-group setup-choice-list');
    list.setAttribute('aria-describedby', help.id);
    appendText(list, 'legend', t('optionsChooseAutomaticSource'), 'ui-sr-only');
    const sources = getProviders().filter((entry) => entry.enabled !== false);
    const choice = sources.find((entry) => entry.key === state.setupSource) ||
      sources.find((entry) => provider && entry.key === provider.key);
    const actions = append(card, 'div', 'setup-actions');
    const next = createButton(actions, t('optionsSetupContinue'), 'primary');
    sources.forEach((entry) => {
      const label = append(list, 'label', 'source-choice setup-choice');
      const radio = append(label, 'input', 'source-choice-input');
      radio.type = 'radio';
      radio.name = 'setup-source';
      radio.value = entry.key;
      radio.dataset.focusKey = `setup-source-${entry.key}`;
      radio.checked = Boolean(choice && choice.key === entry.key);
      const content = append(label, 'div', 'source-choice-content setup-choice-copy');
      const hint = entry.type === 'builtIn' && {
        Антизапрет: sourceProxies ? 'optionsSetupSourceAntizapret' : 'setupSourceProxiesOff',
        Антицензорити: 'optionsSetupSourceAnticensority',
        antifilter: 'optionsSetupSourceAntifilter',
        onlyOwnSites: 'optionsSetupSourceManual',
      }[entry.key];
      const title = getProviderLabel(entry);
      appendText(content, 'strong', title);
      appendText(content, 'p', hint ? t(hint) : getProviderDescription(entry), 'item-meta');
      radio.onchange = () => {
        if (!radio.checked) return;
        state.setupSource = entry.key;
        next.disabled = false;
      };
    });
    next.disabled = !choice;
    next.onclick = () => {
      if (state.pending.size || next.disabled) return;
      state.setupSource = (sources.find((entry) => entry.key === state.setupSource) || choice).key;
      state.setupStep = 'review';
      focusSetup();
    };
    const other = createButton(actions, t('optionsSetupSourceSettings'), 'quiet');
    other.onclick = () => navigateTo('routing-sources');

  }

  function getSetupReview() {

    const savedProvider = getSelectedProvider();
    const draftProvider = state.setupStep === 'review' &&
      getProviders().find((entry) => entry.enabled !== false && entry.key === state.setupSource);
    const provider = draftProvider || savedProvider;
    if (!provider) return {provider, action: null};
    const action = savedProvider && provider.key === savedProvider.key ?
      getSetupProxyRequirement(provider.key) || 'apply' : 'save';
    return {provider, action};

  }

  function setupReviewChanged() {

    const status = root.querySelector('[data-setup-apply-status]');
    if (!status) return false;
    const {provider, action} = getSetupReview();
    return !ifShowInitialSetup() || !provider ||
      provider.key !== status.dataset.setupProvider || action !== status.dataset.setupApplyStatus;

  }

  function getSetupProxyRequirement(providerKey, wizard = true) {

    const mods = state.snapshot.state.pacMods;
    const count = getProxyCandidateCount(mods);
    const sourceProxies = mods.usePacScriptProxies !== false;
    if (providerKey === 'antifilter') {
      if (!count || count > 32) return 'connections';
      if (!sourceProxies) return 'sourceProxies';
      if (!mods.useProxyRulesForAntifilter) return 'consent';
    }
    if ((wizard && providerKey === 'Антизапрет' && !sourceProxies && !count) ||
        (providerKey === 'antizapret-local' && (!count || count > 32))) {
      return 'connections';
    }
    if (!count && hasProxyRules(mods)) return 'ruleConnection';
    return null;

  }

  function hasProxyRules(mods) {

    return [mods.exceptions, mods.rules].some((rows) =>
      rows && rows.some((rule) => rule.enabled !== false && rule.action === 'PROXY'));

  }

  function configureProxyAction(parent, requirement) {

    const button = createButton(parent, t(requirement === 'ruleConnection' ?
      'rulesSetupConnection' : 'optionsSetupConfigureProxies'), 'primary');
    button.onclick = () => navigateTo({
      consent: 'proxy-source-consent',
      sourceProxies: 'proxy-source-enabled',
    }[requirement] || 'proxy-methods');
    return button;

  }

  function renderSetupReview(card, provider, view, action) {

    const mods = state.snapshot.state.pacMods;
    const antifilter = provider.key === 'antifilter';
    const antizapret = provider.key === 'Антизапрет';
    const localAntizapret = provider.key === 'antizapret-local';
    const sourceProxies = mods.usePacScriptProxies !== false;
    appendText(card, 'p', t('optionsSetupSourceSelected', [getProviderLabel(provider)]));
    const description = localAntizapret ? 'optionsLocalAntizapretHelp' :
      antifilter ? 'antifilterProxyRequired' :
      antizapret ? (sourceProxies ? 'optionsSetupAntizapretProxyHelp' : 'optionsSetupAntizapretProxyOffHelp') :
        provider.key === 'Антицензорити' ? 'optionsSetupAnticensorityProxyHelp' : 'optionsSetupProxyHelp';
    appendText(card, 'p', t(description), 'section-description');
    const privacy = append(card, 'details');
    appendText(privacy, 'summary', t('optionsSetupProxyPrivacyTitle'));
    appendText(privacy, 'p', t('optionsSetupProxyPrivacy'), 'section-description');
    const status = appendText(card, 'p', getSetupReviewStatus(provider, view, action), 'field-help');
    status.dataset.setupApplyStatus = action;
    status.dataset.setupProvider = provider.key;
    status.id = 'options-setup-apply-status';
    const actions = append(card, 'div', 'setup-actions');
    if (action === 'save') {
      const save = createButton(actions, t('optionsSetupSave'), 'primary');
      save.disabled = state.pending.size > 0;
      save.setAttribute('aria-describedby', status.id);
      save.onclick = async () => {
        if (state.pending.size) return;
        await selectProvider(provider.key, save, () => {
          state.setupSource = null;
        });
        if (state.activeSection === 'overview') focusSetup();
      };
    } else if (action !== 'apply') {
      const configure = configureProxyAction(actions, action);
      configure.setAttribute('aria-describedby', status.id);
    } else {
      const apply = createButton(actions, t(state.lastErrorContext === 'apply' ?
        'popupRetry' : 'optionsApplyConfiguration'), 'primary', t('optionsApplyingConfiguration'));
      apply.dataset.setupApplyAction = 'true';
      apply.dataset.focusKey = 'setup-apply';
      apply.disabled = state.pending.size > 0 || Boolean(state.readback) || hasDirtyDrafts();
      apply.setAttribute('aria-describedby', status.id);
      apply.onclick = () => applyConfiguration(apply, true);
    }
    if (provider.key === 'onlyOwnSites' && action !== 'ruleConnection') {
      const connect = !getProxyCandidateCount();
      const link = createButton(actions,
          t(connect ? 'optionsSetupConfigureProxies' : 'optionsNavSiteRules'), 'quiet');
      link.onclick = () => navigateTo(connect ? 'proxy-methods' : 'site-rules');
    }
    const back = createButton(actions, t('optionsSetupBack'), 'quiet');
    back.onclick = () => {
      if (state.pending.size) return;
      state.setupSource = provider.key;
      state.setupStep = 'source';
      focusSetup();
    };

  }

  function getSetupReviewStatus(provider, view, action) {

    if (action === 'save') return t('optionsSetupSaveHelp');
    if (action === 'connections') return t('optionsSetupConfigureProxiesHelp');
    if (action === 'ruleConnection') return t('rulesNeedConnection');
    if (action === 'consent' || action === 'sourceProxies') {
      return t('optionsSetupEnableProxyOption', [t(action === 'consent' ?
        'antifilterProxyConsent' : 'optionsUseSourceProvidedProxies')]);
    }
    if (!provider) return t('optionsSetupWaitingForSource');
    if (state.readback) return t('optionsReadSaved');
    if (state.pending.has('configuration:apply') || view.kind === 'applying') {
      return t('optionsSetupApplying');
    }
    const applyError = state.lastErrorContext === 'apply' && state.lastErrorCode;
    const issue = window.rucbRoutingDataStatus.issueKey(applyError);
    if (issue && (provider.key === 'antifilter' || applyError === 'ANTIZAPRET_COOLDOWN' ||
      applyError === 'PAC_SOURCE_OLDER')) return t(issue);
    if (provider.key === 'Антизапрет' &&
        ['PAC_DOWNLOAD_FAILED', 'PAC_TIMEOUT'].includes(applyError)) {
      return t('optionsSetupAntizapretUnavailable');
    }
    if (['PAC_DOWNLOAD_FAILED', 'PAC_TIMEOUT', 'PAC_INVALID'].includes(applyError)) {
      return t('optionsSetupSourceUnavailable');
    }
    if (view.kind === 'error' || state.lastErrorContext === 'apply') {
      return t('optionsSetupApplyError');
    }
    if (hasDirtyDrafts()) return t('optionsSetupSaveChangesFirst');
    return t('optionsSetupApplyHelp');

  }
  function getControlPillLabel(view) {

    const keys = {
      active: 'optionsStateActive',
      off: 'optionsStateOff',
      external: 'optionsStateExternal',
      applying: 'optionsStateApplying',
      clearing: 'optionsStateApplying',
      stale: 'optionsStateNeedsApply',
      error: 'optionsStateNeedsAttention',
    };
    return t(keys[view.kind] || 'optionsStateOff');

  }

  function navigateTo(section) {

    window.location.hash = section;
    activateHashTarget(true);

  }

  function updateLiveState() {

    renderProviderDataStatus();
    const view = deriveControlView();
    const grid = root.querySelector('#overview-summary');
    if (grid) renderSourceSummary(grid, view);
    const values = {
      'control-title': state.readFailed ? t('optionsStateNeedsAttention') : view.title,
      'control-help': state.readFailed ? t('unifiedUnproven') : view.help,
      'control-pill': state.readFailed ? t('providerLifecycleUnknown') : getControlPillLabel(view),
    };
    root.querySelectorAll('[data-live-value]').forEach((node) => {
      if (Object.prototype.hasOwnProperty.call(
          values,
          node.dataset.liveValue,
      )) {
        node.textContent = values[node.dataset.liveValue];
      }
    });
    updateMessageBanner();

  }

  function renderRoutingSourcesSection(parent) {

    const section = createPageSection(
        parent,
        'routing-sources',
        'optionsNavRoutingSources',
        'optionsRoutingSourcesDescription',
    );
    const providers = getProviders();
    const builtIn = providers.filter((provider) =>
      provider.type === 'builtIn',
    );
    const custom = providers.filter((provider) =>
      provider.type === 'custom',
    );
    const builtInCard = append(section, 'div', 'settings-card ui-card source-panel');
    appendText(builtInCard, 'h3', t('optionsBuiltInProviders'));
    appendText(
        builtInCard,
        'p',
        t('optionsBuiltInProvidersHelp'),
        'section-description',
    );
    const list = append(builtInCard, 'fieldset', 'source-choice-group');
    appendText(list, 'legend', t('optionsChooseAutomaticSource'));
    builtIn.forEach((provider) => renderProviderChoice(list, provider));
    const customCard = append(section, 'div', 'settings-card ui-card');
    const customHeader = append(customCard, 'div', 'card-header');
    appendText(customHeader, 'h3', t('optionsCustomProviders'));
    if (!custom.length) {
      const empty = append(customCard, 'div', 'empty-state');
      appendText(empty, 'p', t('optionsNoCustomProviders'), 'item-title');
      appendText(empty, 'p', t('optionsNoCustomProvidersHelp'));
    } else {
      const customList = append(customCard, 'div', 'settings-list');
      custom.forEach((provider) =>
        renderCustomProviderEditor(customList, provider),
      );
    }
    renderAddProviderEditor(customCard);

    const selectedProvider = getSelectedProvider();
    const checkParent = selectedProvider && selectedProvider.type === 'custom' ?
      customCard : builtInCard;
    const checkCard = append(checkParent, 'div', 'source-check-actions');
    const check = createButton(checkCard, t('sourceCheckButton'));
    if (selectedProvider && selectedProvider.key === 'antifilter') {
      const reserve = createButton(checkCard, t('rulistSettings'), 'quiet');
      reserve.onclick = () => navigateTo('proxy-rulist');
    }
    if (selectedProvider && selectedProvider.urlCount > 1) {
      const help = selectedProvider.type === 'custom' ? 'sourceCheckPrimaryHelp' :
        selectedProvider.key === 'Антизапрет' ? 'sourceCheckAntizapretHelp' : 'sourceCheckMirrorsHelp';
      appendText(checkCard, 'p', t(help), 'field-help');
    }
    const status = appendText(checkCard, 'p', '', 'source-check-response');
    status.setAttribute('role', 'status');
    const expectedSourceId = state.snapshot.savedSourceId;
    window.rucbRoutingDataStatus.bindSourceCheck(check, status, {
      t,
      selected: () => state.snapshot.state.currentPacProviderKey,
      check: (providerKey) => {
        if (expectedSourceId !== state.snapshot.savedSourceId) return {code: 'changed'};
        const params = {providerKey};
        if (expectedSourceId) params.expectedSourceId = expectedSourceId;
        return rpc.callBackground('checkRoutingSource', params);
      },
    });
    window.rucbRoutingDataStatus.appendAntizapretSetup(
        builtInCard, window.rucbAntizapretPac.SOURCE_URL, t);
    const importCard = append(section, 'div', 'settings-card ui-card');
    appendText(importCard, 'h3', t('optionsLocalAntizapretTitle'));
    appendText(importCard, 'p', t('optionsLocalAntizapretHelp'), 'field-help');
    const label = append(importCard, 'label', 'field');
    appendText(label, 'span', t('optionsLocalAntizapretImport'));
    const input = append(label, 'input');
    input.type = 'file';
    input.accept = '.pac,application/x-ns-proxy-autoconfig';
    input.onchange = async () => {
      const file = input.files[0];
      input.value = '';
      if (!file) return;
      const expectedRevision = savedRevision();
      const result = await runOperation('import-local-antizapret', input, async () => {
        let text;
        try {
          if (!file.size || file.size > 2 * 1024 * 1024) throw new TypeError();
          text = new TextDecoder('utf-8', {fatal: true}).decode(await file.arrayBuffer());
        } catch (_error) {
          throw Object.assign(new TypeError(), {code: 'ANTIZAPRET_INVALID_PAC'});
        }
        return rpc.callBackground('importLocalAntizapret', {text, expectedRevision});
      });
      if (result) await readSaved({message: t('optionsLocalAntizapretSaved'), tone: 'success'});
    };

  }

  function renderProviderChoice(parent, provider) {

    const selected = state.snapshot.state.currentPacProviderKey === provider.key;
    const choice = append(
        parent,
        'label',
        `source-choice${selected ? ' selected' : ''}`,
    );
    const input = append(choice, 'input', 'source-choice-input');
    input.type = 'radio';
    input.name = 'automatic-routing-source';
    input.dataset.focusKey = `source-choice-${provider.key}`;
    input.value = provider.key;
    input.checked = selected;
    input.disabled = provider.enabled === false;
    const content = append(choice, 'div', 'source-choice-content');
    const header = append(content, 'div', 'source-choice-header');
    const copy = append(header, 'div');
    appendText(copy, 'div', getProviderLabel(provider), 'item-title');
    appendText(content, 'p', getProviderDescription(provider), 'item-meta');
    if (selected || input.disabled) {
      const status = appendText(header, 'span',
          t(input.disabled ? 'optionsDisabled' : 'optionsSelected'), 'scope-badge');
      statusId += 1;
      status.id = `options-source-status-${statusId}`;
      if (input.disabled) input.setAttribute('aria-describedby', status.id);
    }
    input.onchange = () => {
      if (!input.checked) {
        return;
      }
      selectProvider(provider.key, input);
    };

  }

  async function selectProvider(providerKey, button, onSaved) {

    const keepFocus = button.type === 'radio' && document.activeElement === button;
    const result = await runOperation(
        'select-provider',
        button,
        () => rpc.callBackground('setCurrentPacProvider', {providerKey}),
        {context: 'provider'},
    );
    if (result) {
      if (onSaved) onSaved();
      await readSaved({
        message: t(onSaved ? 'optionsSetupSourceSaved' : 'optionsRoutingSourceSaved'),
        tone: 'success',
      });
      if (state.activeSection === 'routing-sources' &&
          state.snapshot.state.currentPacProviderKey === providerKey) {
        if (keepFocus && (!document.activeElement || document.activeElement === document.body ||
            document.activeElement === button)) {
          restoreFocus({stableKey: button.dataset.focusKey});
        }
        revealConfigurationActions();
      }
      return;
    }
    root.querySelectorAll('input[name="automatic-routing-source"]')
        .forEach((input) => {
          input.checked = input.value ===
            state.snapshot.state.currentPacProviderKey;
        });

  }

  function renderCustomProviderEditor(parent, provider) {

    const disclosure = createDetails(
        parent,
        `provider-${provider.key}`,
        getProviderLabel(provider),
    );
    const summary = append(disclosure.content, 'div', 'item-header');
    appendText(
        summary,
        'span',
        formatCount(
            provider.urlCount || 0,
            'optionsOneSourceAddress',
            'optionsManySourceAddresses',
        ),
        'item-meta',
    );
    const providerStatus = appendText(
        summary,
        'span',
        provider.enabled ? t('optionsEnabled') : t('optionsDisabled'),
        provider.enabled ? 'ui-pill success' : 'scope-badge',
    );
    statusId += 1;
    providerStatus.id = `options-custom-source-status-${statusId}`;
    const form = append(disclosure.content, 'form', 'field-grid');
    form.onsubmit = (event) => event.preventDefault();
    const key = `provider:${provider.key}`;
    const name = appendField(
        form,
        'text',
        `provider.${provider.key}.label`,
        t('optionsProviderName'),
        provider.label,
        {required: true},
    );
    const description = appendField(
        form,
        'text',
        `provider.${provider.key}.description`,
        t('optionsProviderDescription'),
        provider.description || '',
    );
    const urls = appendField(
        form,
        'textarea',
        `provider.${provider.key}.urls`,
        t('optionsPacUrls'),
        '',
        {
          full: true,
          help: t('optionsPacUrlsSafeHelp'),
          required: true,
        },
    );
    const enabled = appendCheckbox(
        form,
        `provider.${provider.key}.enabled`,
        t('optionsCustomProviderEnabled'),
        provider.enabled !== false,
        t('optionsCustomProviderEnabledHelp'),
        'full',
    );
    const actions = append(form, 'div', 'provider-actions full');
    const save = createButton(
        actions,
        t('optionsSaveSource'),
        'primary',
        t('optionsSaving'),
    );
    save.onclick = () => saveCustomProvider({
      provider,
      form,
      draftKey: key,
      name,
      urls,
      enabled,
      button: save,
    });
    const duplicate = createButton(
        actions,
        t('optionsDuplicateSource'),
        'quiet',
    );
    let storedUrls = null;
    duplicate.onclick = () => copyProviderToAddDraft(provider, storedUrls);
    const use = createButton(
        actions,
        state.snapshot.state.currentPacProviderKey === provider.key ?
          t('optionsSelected') :
          t('optionsUseSource'),
        'quiet',
        t('optionsSaving'),
    );
    use.disabled = state.snapshot.state.currentPacProviderKey === provider.key ||
      provider.enabled === false;
    if (use.disabled) {
      use.setAttribute('aria-describedby', providerStatus.id);
    }
    use.onclick = () => selectProvider(provider.key, use);
    const remove = createButton(
        actions,
        t('optionsDeleteSource'),
        'danger quiet',
        t('optionsDeleting'),
    );
    remove.onclick = () => deleteCustomProvider(provider, remove);
    const editorInputs = [name, description, urls, enabled, save, duplicate];
    editorInputs.forEach((input) => {
      input.disabled = true;
    });
    let loadingAddresses = false;
    const loadAddresses = async () => {
      if (!disclosure.details.open || storedUrls || loadingAddresses) {
        return;
      }
      loadingAddresses = true;
      try {
        const editor = await rpc.callBackground('getCustomPacProviderEditor', {
          key: provider.key,
          expectedRevision: savedRevision(),
        });
        if (!disclosure.details.open || !root.contains(form)) {
          return;
        }
        storedUrls = editor.urls;
        urls.value = storedUrls.join('\n');
        editorInputs.forEach((input) => {
          input.disabled = false;
        });
        bindDraftForm(form, key, {save});
        renderDraftConflict(form, key);
        updateDraftPresentation();
      } catch (_error) {
        if (disclosure.details.open && root.contains(form)) {
          setMessage(t('optionsRefreshFailedDraftsKept'), 'error', () => refresh());
        }
      } finally {
        loadingAddresses = false;
      }
    };
    disclosure.details.addEventListener('toggle', loadAddresses);
    loadAddresses();

  }

  function renderAddProviderEditor(parent) {

    const disclosure = createDetails(
        parent,
        'provider-add',
        t('optionsAddCustomProvider'),
    );
    appendText(
        disclosure.content,
        'p',
        t('optionsCustomSourceTrustHelp'),
        'status-banner warning',
    );
    const form = append(disclosure.content, 'form', 'field-grid');
    form.onsubmit = (event) => event.preventDefault();
    const name = appendField(
        form,
        'text',
        'newProvider.label',
        t('optionsProviderName'),
        '',
        {required: true},
    );
    appendField(
        form,
        'text',
        'newProvider.description',
        t('optionsProviderDescription'),
        '',
    );
    const urls = appendField(
        form,
        'textarea',
        'newProvider.urls',
        t('optionsPacUrls'),
        '',
        {
          full: true,
          help: t('optionsPacUrlsSafeHelp'),
          required: true,
          placeholder: 'https://example.com/proxy.pac',
        },
    );
    const actions = append(form, 'div', 'provider-actions full');
    const saveAndSelect = createButton(
        actions,
        t('optionsSaveAndUse'),
        'primary',
        t('optionsSaving'),
    );
    const saveOnly = createButton(
        actions,
        t('optionsSaveOnly'),
        '',
        t('optionsSaving'),
    );
    saveAndSelect.onclick = () => addCustomProvider(
        form,
        name,
        urls,
        saveAndSelect,
        true,
    );
    saveOnly.onclick = () => addCustomProvider(
        form,
        name,
        urls,
        saveOnly,
        false,
    );
    bindDraftForm(form, 'provider:add', {save: saveOnly});

  }

  function splitProviderUrls(value) {

    return String(value || '').split(/[\n,]+/g)
        .map((url) => url.trim())
        .filter(Boolean);

  }

  function validateProviderForm(form, nameInput, urlsInput) {

    clearValidation(form);
    let valid = true;
    if (!nameInput.value.trim()) {
      showFieldError(nameInput, t('optionsProviderNameRequired'));
      valid = false;
    }
    const urls = splitProviderUrls(urlsInput.value);
    if (!urls.length) {
      showFieldError(urlsInput, t('optionsProviderUrlRequired'));
      return null;
    }
    const seen = new Set();
    for (const value of urls) {
      try {
        const parsed = new URL(value);
        const loopback = parsed.hostname === 'localhost' ||
          parsed.hostname === '::1' ||
          parsed.hostname.startsWith('127.');
        if (parsed.username || parsed.password) {
          showFieldError(urlsInput, t('optionsProviderUrlCredentials'));
          return null;
        }
        if (parsed.protocol !== 'https:' &&
            !(parsed.protocol === 'http:' && loopback)) {
          showFieldError(urlsInput, t('optionsProviderUrlScheme'));
          return null;
        }
      } catch (error) {
        showFieldError(urlsInput, t('optionsProviderUrlInvalid'));
        return null;
      }
      if (seen.has(value)) {
        showFieldError(urlsInput, t('optionsProviderDuplicateUrls'));
        return null;
      }
      seen.add(value);
    }
    if (!valid) {
      nameInput.focus();
      return null;
    }
    return urls;

  }

  async function saveCustomProvider(options) {

    const urls = validateProviderForm(
        options.form,
        options.name,
        options.urls,
    );
    if (!urls) {
      setMessage(t('optionsValidationFailed'), 'error');
      return;
    }
    const description = options.form.querySelector(
        `[name="provider.${options.provider.key}.description"]`,
    );
    const result = await runOperation(
        `provider:${options.provider.key}:save`,
        options.button,
        () => rpc.callBackground('updateCustomPacProvider', {
          key: options.provider.key,
          label: options.name.value.trim(),
          description: description.value.trim(),
          urls,
          enabled: options.enabled.checked,
        }),
        {
          context: 'provider',
          draftKey: options.draftKey,
          retry: () => saveCustomProvider(options),
        },
    );
    if (result) {
      markDraftClean(options.draftKey, options.form);
      await readSaved({
        message: result.selectedProviderCleared ?
          t('optionsSelectedProviderCleared') :
          t('optionsCustomProviderUpdated'),
        tone: 'success',
      });
    }

  }

  async function addCustomProvider(form, name, urlsInput, button, ifUse) {

    const urls = validateProviderForm(form, name, urlsInput);
    if (!urls) {
      setMessage(t('optionsValidationFailed'), 'error');
      return;
    }
    const description = form.querySelector(
        '[name="newProvider.description"]',
    );
    const result = await runOperation(
        'provider:add',
        button,
        () => rpc.callBackground('addCustomPacProvider', {
          label: name.value.trim(),
          description: description.value.trim(),
          urls,
        }),
        {
          context: 'provider',
          draftKey: 'provider:add',
          retry: () => addCustomProvider(
              form,
              name,
              urlsInput,
              button,
              ifUse,
          ),
        },
    );
    if (!result) {
      return;
    }
    if (ifUse && result.provider && result.provider.key) {
      const selected = await runOperation(
          'select-provider',
          button,
          () => rpc.callBackground('setCurrentPacProvider', {
            providerKey: result.provider.key,
          }),
          {context: 'provider', expectedRevision: result.savedRevision},
      );
      if (!selected) {
        state.drafts.delete('provider:add');
        await readSaved({
          message: t('optionsSourceSavedNotSelected'),
          tone: 'warning',
        });
        return;
      }
    }
    state.drafts.delete('provider:add');
    state.openDisclosures.delete('provider-add');
    await readSaved({
      message: ifUse ?
        t('optionsSourceSavedAndSelected') :
        t('optionsCustomProviderAdded'),
      tone: 'success',
    });

  }

  function copyProviderToAddDraft(provider, urls) {

    state.openDisclosures.add('provider-add');
    const baseline = [
      {
        name: 'newProvider.label',
        type: 'text',
        value: t('optionsProviderCopyName', [provider.label]),
        checked: false,
      },
      {
        name: 'newProvider.description',
        type: 'text',
        value: provider.description || '',
        checked: false,
      },
      {
        name: 'newProvider.urls',
        type: 'textarea',
        value: urls.join('\n'),
        checked: false,
      },
    ];
    state.drafts.set('provider:add', {
      baseline: [],
      values: baseline,
      dirty: true,
      conflict: false,
      pacRevision: null,
      usesPacMods: false,
    });
    render();
    navigateTo('routing-sources');

  }

  async function deleteCustomProvider(provider, button) {

    const selected = state.snapshot.state.currentPacProviderKey === provider.key;
    const message = selected ?
      t('optionsConfirmDeleteSelectedSource', [provider.label]) :
      t('optionsConfirmDeleteCustomProvider', [provider.label]);
    if (!window.confirm(message)) {
      return;
    }
    const result = await runOperation(
        `provider:${provider.key}:delete`,
        button,
        () => rpc.callBackground('deleteCustomPacProvider', {
          key: provider.key,
        }),
        {context: 'provider'},
    );
    if (result) {
      state.drafts.delete(`provider:${provider.key}`);
      await readSaved({
        message: result.selectedProviderCleared ?
          t('optionsSelectedProviderDeleted') :
          t('optionsCustomProviderDeleted'),
        tone: 'success',
      });
    }

  }

  function appendField(parent, type, name, labelText, value, options = {}) {

    const group = append(
        parent,
        'label',
        `field-group${options.full ? ' full' : ''}`,
    );
    const label = appendText(group, 'span', labelText, 'field-label');
    const input = append(
        group,
        type === 'textarea' ? 'textarea' : 'input',
        'ui-input',
    );
    fieldId += 1;
    input.id = `options-field-${fieldId}`;
    label.setAttribute('for', input.id);
    input.name = name;
    if (type !== 'textarea') {
      input.type = type;
    }
    input.value = value === null || value === undefined ? '' : String(value);
    if (options.required) {
      input.required = true;
      input.setAttribute('aria-required', 'true');
    }
    if (options.placeholder) {
      input.placeholder = options.placeholder;
    }
    if (options.autocomplete) {
      input.autocomplete = options.autocomplete;
    }
    if (options.min !== undefined) {
      input.min = String(options.min);
    }
    if (options.max !== undefined) {
      input.max = String(options.max);
    }
    if (options.help) {
      const help = appendText(group, 'span', options.help, 'field-help');
      help.id = `${input.id}-help`;
      input.setAttribute('aria-describedby', help.id);
    }
    return input;

  }

  function appendSelect(parent, name, labelText, entries, value, options = {}) {

    const group = append(
        parent,
        'label',
        `field-group${options.full ? ' full' : ''}`,
    );
    const label = appendText(group, 'span', labelText, 'field-label');
    const select = append(group, 'select', 'ui-input');
    fieldId += 1;
    select.id = `options-field-${fieldId}`;
    label.setAttribute('for', select.id);
    select.name = name;
    entries.forEach((entry) => {
      const option = appendText(
          select,
          'option',
          Array.isArray(entry) ? entry[1] : entry,
      );
      option.value = Array.isArray(entry) ? entry[0] : entry;
    });
    select.value = value;
    if (options.help) {
      const help = appendText(group, 'span', options.help, 'field-help');
      help.id = `${select.id}-help`;
      select.setAttribute('aria-describedby', help.id);
    }
    return select;

  }

  function appendCheckbox(
      parent,
      name,
      labelText,
      checked,
      help,
      className = '',
  ) {

    const label = append(
        parent,
        'label',
        `check-row${className ? ` ${className}` : ''}`,
    );
    const input = append(label, 'input');
    input.type = 'checkbox';
    input.name = name;
    input.checked = checked === true;
    const copy = append(label, 'span', 'check-row-copy');
    appendText(copy, 'span', labelText);
    if (help) {
      appendText(copy, 'small', help);
    }
    return input;

  }

  function clearValidation(form) {

    form.querySelectorAll('.validation-message').forEach((message) => {
      message.remove();
    });
    form.querySelectorAll('[aria-invalid="true"]').forEach((input) => {
      input.removeAttribute('aria-invalid');
      const described = String(input.getAttribute('aria-describedby') || '')
          .split(/\s+/g)
          .filter((id) => id && !id.endsWith('-error'));
      if (described.length) {
        input.setAttribute('aria-describedby', described.join(' '));
      } else {
        input.removeAttribute('aria-describedby');
      }
    });

  }

  function showFieldError(input, message) {

    input.setAttribute('aria-invalid', 'true');
    const error = appendText(
        input.parentNode,
        'span',
        message,
        'validation-message',
    );
    error.id = `${input.id}-error`;
    const described = String(input.getAttribute('aria-describedby') || '')
        .split(/\s+/g)
        .filter(Boolean);
    described.push(error.id);
    input.setAttribute('aria-describedby', described.join(' '));

  }

  function renderDraftConflict(form, key) {

    const draft = state.drafts.get(key);
    if (!draft || !draft.conflict) {
      return;
    }
    const banner = append(form, 'div', 'status-banner warning full');
    banner.setAttribute('role', 'alert');
    appendText(banner, 'strong', t('optionsConflictTitle'));
    appendText(banner, 'p', t('optionsConflictHelp'));

  }

  function normalizeSiteRuleInput(value) {

    const input = String(value || '').trim();
    if (!input) {
      throw new Error('EMPTY_SITE');
    }
    try {
      let host = input;
      if (!input.startsWith('*') && (/^[a-z][a-z0-9+.-]*:\/\//i.test(input) || input.includes('/'))) {
        const url = new URL(input.includes('://') ? input : 'https://' + input);
        if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
          throw new Error('INVALID_SITE');
        }
        host = url.hostname;
        if (host.includes('*')) throw new Error('INVALID_SITE');
      }
      if (host.startsWith('*') && host !== '*' && !host.startsWith('*.')) throw new Error('INVALID_SITE');
      return window.rucbConfigurationTransfer.rulePattern(host);
    } catch (_error) {
      throw new Error('INVALID_SITE');
    }

  }

  function comparableSitePattern(value) {

    try {
      return window.rucbConfigurationTransfer.rulePattern(value);
    } catch (_error) {
      return value;
    }

  }

  function getSiteRules(pacMods = state.snapshot.state.pacMods) {

    return (pacMods.exceptions || []).concat(pacMods.rules || []);

  }

  // Imported rules stay in their original bucket. Never copy the combined
  // editor list back into exceptions or a second, hidden rule would survive.
  function patchSiteRule(index, replacement) {

    const mods = createPacModsPatch({});
    const split = mods.exceptions.length;
    const entries = index < split ? mods.exceptions : mods.rules;
    const offset = index < split ? index : index - split;
    const old = entries[offset];
    const renamed = replacement && replacement.enabled && replacement.action === 'PROXY' &&
      old.enabled !== false && old.action === 'PROXY' ?
      new Map([[old.pattern, replacement.pattern]]) : null;
    if (replacement) entries[offset] = replacement;
    else entries.splice(offset, 1);
    return window.rcbRulePolicy.prune('chromium', mods, renamed);

  }

  function createPacModsPatch(patch) {

    return Object.assign({}, clone(state.snapshot.state.pacMods), patch);

  }

  function renderSiteRulesSection(parent) {

    const section = createPageSection(
        parent,
        'site-rules',
        'optionsNavSiteRules',
        'optionsSiteRulesDescription',
    );
    window.rcbSiteRuleList.mount(section, {
      family: 'chromium', t, refresh, profiles: window.rcbProfileEditor,
      snapshot() {
        if (hasDirtyDrafts()) return {error: 'transferDraft'};
        if (state.readFailed || state.pending.size || state.readback) return {error: 'bulkNotReady'};
        return {revision: savedRevision(), config: state.snapshot.state.pacMods,
          canProxy: getProxyCandidateCount() > 0};
      },
      async save(pacMods, expectedRevision) {
        const result = await activity.run('setPacMods', () =>
          window.mv3Rpc.callBackground('setPacMods', {pacMods, expectedRevision}));
        if (!result || !result.ok) throw new Error('RULES_NOT_SAVED');
        return readSaved().catch(() => false);
      },
    });
    const rules = getSiteRules();
    renderAddSiteRuleCard(section, rules.length > window.rcbSiteRuleList.PAGE_SIZE);
    const listCard = append(section, 'div', 'settings-card ui-card');
    const header = append(listCard, 'div', 'card-header');
    appendText(header, 'h3', t('optionsNavSiteRules'));
    appendText(
        header,
        'span',
        formatCount(
            rules.length,
            'optionsOneSiteRule',
            'optionsManySiteRules',
        ),
        'scope-badge',
    );
    if (!rules.length) {
      const empty = append(listCard, 'div', 'empty-state');
      appendText(empty, 'p', t('optionsNoSiteRules'), 'item-title');
      appendText(empty, 'p', t('optionsNoSiteRulesHelp'));
      return;
    }
    const filter = appendField(
        listCard,
        'search',
        'siteRule.filter',
        t('optionsFilterSiteRules'),
        '',
        {placeholder: t('optionsFilterSiteRulesPlaceholder')},
    );
    const list = append(listCard, 'div', 'settings-list');
    const revision = savedRevision();
    window.rcbSiteRuleList.pager(list, {
      items: rules, search: filter, t,
      matches: (rule, query) => [rule.pattern, rule.note || '', rule.action]
          .join(' ').toLowerCase().includes(query),
      render: (rule, index) => renderSiteRuleEditor(list, rule, index, revision),
    });
    if (getProxyCandidateCount() === 0 && hasProxyRules(state.snapshot.state.pacMods)) {
      const warning = append(listCard, 'div', 'status-banner warning');
      appendText(warning, 'strong', t('optionsProxyRuleNoCandidate'));
      const button = createButton(
          warning,
          t('optionsGoToProxyMethods'),
          'quiet',
      );
      button.onclick = () => navigateTo('proxy-methods');
    }

  }

  function renderAddSiteRuleCard(parent, compact) {

    const panel = append(parent, 'div', 'settings-card ui-card');
    const card = compact ?
      createDetails(panel, 'single-rule', t('optionsAddSiteRule')).content : panel;
    if (!compact) appendText(card, 'h3', t('optionsAddSiteRule'));
    appendText(
        card,
        'p',
        t('optionsAddSiteRuleTaskHelp'),
        'section-description',
    );
    appendText(
        card,
        'p',
        t('optionsSiteLimitationsHelp'),
        'technical-note',
    );
    const form = append(card, 'form', 'field-grid');
    form.onsubmit = (event) => event.preventDefault();
    const pattern = appendField(
        form,
        'text',
        'siteRule.pattern',
        t('optionsSiteOrDomain'),
        '',
        {
          help: t('optionsSiteScopeHelp'),
          placeholder: t('optionsSiteExample'),
          required: true,
        },
    );
    const route = appendSelect(
        form,
        'siteRule.action',
        t('optionsRoute'),
        [
          ['PROXY', t('optionsProxyThisSite')],
          ['DIRECT', t('optionsOpenDirectly')],
        ],
        'PROXY',
        {help: t('optionsSiteRouteHelp')},
    );
    appendField(
        form,
        'text',
        'siteRule.note',
        t('optionsNote'),
        '',
        {full: true, placeholder: t('optionsOptional')},
    );
    const preview = appendText(
        form,
        'p',
        t('optionsNormalizedScopePending'),
        'field-help full',
    );
    pattern.addEventListener('input', () => {
      try {
        preview.textContent = t('optionsNormalizedScopePreview', [
          normalizeSiteRuleInput(pattern.value),
        ]);
      } catch (error) {
        preview.textContent = t('optionsNormalizedScopePending');
      }
    });
    const actions = append(form, 'div', 'action-row full');
    const addButton = createButton(
        actions,
        t('optionsAddRule'),
        'primary',
        t('optionsAdding'),
    );
    addButton.onclick = () => addSiteRule(
        form,
        pattern,
        route,
        addButton,
    );
    bindDraftForm(form, 'site-rule:add', {usesPacMods: true, save: addButton});
    renderDraftConflict(form, 'site-rule:add');

  }

  async function addSiteRule(form, patternInput, routeInput, button) {

    clearValidation(form);
    let pattern;
    try {
      pattern = normalizeSiteRuleInput(patternInput.value);
    } catch (error) {
      showFieldError(
          patternInput,
          error.message === 'EMPTY_SITE' ?
            t('optionsEnterSite') :
            t('optionsEnterValidSite'),
      );
      patternInput.focus();
      setMessage(t('optionsValidationFailed'), 'error');
      return;
    }
    if (getSiteRules().some((rule) =>
      comparableSitePattern(rule.pattern) === pattern,
    )) {
      showFieldError(patternInput, t('optionsDuplicateSiteRule'));
      patternInput.focus();
      setMessage(t('optionsValidationFailed'), 'error');
      return;
    }
    const note = form.querySelector('[name="siteRule.note"]');
    const rules = state.snapshot.state.pacMods.exceptions.concat({
      pattern,
      action: routeInput.value,
      enabled: true,
      note: note.value.trim(),
    });
    const result = await savePacMods(
        'site-rule:add',
        button,
        createPacModsPatch({exceptions: rules}),
        () => addSiteRule(form, patternInput, routeInput, button),
    );
    if (result) {
      state.drafts.delete('site-rule:add');
      await readSaved({
        message: t('optionsRuleSavedApplyRequired'),
        tone: 'success',
      });
    }

  }

  function renderSiteRuleEditor(parent, rule, index, revision) {

    const key = `site-rule:${index}:${rule.pattern}`;
    const disclosure = createDetails(
        parent,
        key,
        rule.pattern,
    );
    disclosure.details.dataset.ruleSearch = [
      rule.pattern,
      rule.note || '',
      rule.action,
    ].join(' ').toLowerCase();
    const meta = append(disclosure.content, 'div', 'item-header');
    appendText(
        meta,
        'span',
        rule.pattern.startsWith('*.') ? t('optionsDomainScope') :
          rule.pattern.startsWith('*') ? t('optionsStoredPattern') : t('optionsExactHostScope'),
        'scope-badge',
    );
    appendText(
        meta,
        'span',
        rule.action === 'PROXY' ?
          t('optionsProxyThisSite') :
          t('optionsOpenDirectly'),
        rule.action === 'PROXY' ? 'ui-pill warning' : 'ui-pill',
    );
    const policy = state.snapshot.state.pacMods.rulePolicy;
    const binding = policy && rule.action === 'PROXY' && rule.enabled !== false &&
      policy.assignments.find((entry) => entry.pattern === rule.pattern);
    const profile = binding && policy.profiles.find((item) => item.id === binding.profileId);
    if (profile) {
      appendText(meta, 'span', t('profilesNameUsed', [
        window.rcbRulePolicy.displayName(profile, t),
      ]), 'item-meta');
    }
    const form = append(disclosure.content, 'form', 'field-grid');
    form.onsubmit = (event) => event.preventDefault();
    const pattern = appendField(
        form,
        'text',
        `${key}.pattern`,
        t('optionsNormalizedScope'),
        rule.pattern,
        {help: t('optionsSiteScopeHelp'), required: true},
    );
    const preview = appendText(form, 'p', '', 'field-help full');
    const showPreview = () => {
      preview.hidden = pattern.value === rule.pattern;
      if (preview.hidden) return;
      try {
        preview.textContent = t('optionsNormalizedScopePreview', [normalizeSiteRuleInput(pattern.value)]);
      } catch (_error) {
        preview.textContent = t('optionsNormalizedScopePending');
      }
    };
    pattern.addEventListener('input', showPreview);
    showPreview();
    const route = appendSelect(
        form,
        `${key}.action`,
        t('optionsRoute'),
        [
          ['PROXY', t('optionsProxyThisSite')],
          ['DIRECT', t('optionsOpenDirectly')],
          ['AUTO', t('popupAutoMode')],
        ],
        rule.action,
        {help: t('optionsAutoRemovesRuleHelp')},
    );
    const note = appendField(
        form,
        'text',
        `${key}.note`,
        t('optionsNote'),
        rule.note || '',
        {full: true},
    );
    const enabled = appendCheckbox(
        form,
        `${key}.enabled`,
        t('optionsEnabled'),
        rule.enabled !== false,
        t(profile ? 'profileDisableHelp' : 'optionsDisabledRuleHelp'),
        'full',
    );
    if (profile) enabled.disabled = true;
    const actions = append(form, 'div', 'rule-actions full');
    const save = createButton(
        actions,
        t('optionsSaveRule'),
        'primary',
        t('optionsSaving'),
    );
    save.onclick = () => updateSiteRule({
      form,
      revision,
      draftKey: key,
      index,
      pattern,
      route,
      note,
      enabled,
      button: save,
    });
    const remove = createButton(
        actions,
        t('optionsRemoveRule'),
        'danger quiet',
        t('optionsDeleting'),
    );
    remove.onclick = () => removeSiteRule(rule, index, key, remove);
    bindDraftForm(form, key, {usesPacMods: true, save});
    renderDraftConflict(form, key);

  }

  async function updateSiteRule(options) {

    clearValidation(options.form);
    const rules = getSiteRules();
    const original = rules[options.index];
    // Paging a stale list must not bind its old index to a newer Saved revision.
    if (!original || options.revision !== savedRevision()) {
      setMessage(t('optionsConflictError'), 'error');
      return;
    }
    let pattern;
    try {
      pattern = options.pattern.value === original.pattern ?
        original.pattern : normalizeSiteRuleInput(options.pattern.value);
    } catch (error) {
      showFieldError(options.pattern, t('optionsEnterValidSite'));
      options.pattern.focus();
      return;
    }
    if (pattern !== original.pattern && rules.some((rule, index) =>
      index !== options.index &&
      comparableSitePattern(rule.pattern) === pattern,
    )) {
      showFieldError(options.pattern, t('optionsDuplicateSiteRule'));
      options.pattern.focus();
      return;
    }
    const replacement = options.route.value === 'AUTO' ? null : {
      pattern,
      action: options.route.value,
      enabled: options.enabled.checked,
      note: options.note.value.trim(),
    };
    const result = await savePacMods(
        options.draftKey,
        options.button,
        patchSiteRule(options.index, replacement),
        () => updateSiteRule(options),
    );
    if (result) {
      state.drafts.delete(options.draftKey);
      await readSaved({
        message: t('optionsRuleSavedApplyRequired'),
        tone: 'success',
      });
    }

  }

  async function removeSiteRule(rule, index, draftKey, button) {

    if (!window.confirm(t('optionsConfirmRemoveRule', [rule.pattern]))) {
      return;
    }
    if (getSiteRules()[index] !== rule) {
      setMessage(t('optionsConflictError'), 'error');
      return;
    }
    const result = await savePacMods(
        draftKey,
        button,
        patchSiteRule(index, null),
    );
    if (result) {
      state.drafts.delete(draftKey);
      await readSaved({
        message: t('optionsRuleRemovedApplyRequired'),
        tone: 'success',
      });
    }

  }

  async function savePacMods(draftKey, button, pacMods, retry) {

    return runOperation(
        `save:${draftKey}`,
        button,
        () => rpc.callBackground('setPacMods', {pacMods}),
        {
          context: 'validation',
          draftKey,
          retry,
        },
    );

  }

  function getProxyCandidateCount(pacMods = state.snapshot.state.pacMods) {

    const own = Array.isArray(pacMods.ownProxies) ?
      pacMods.ownProxies.filter((proxy) =>
        proxy && proxy.enabled !== false && proxy.host && proxy.port,
      ).length :
      0;
    const localTor = isObject(pacMods.localTor) &&
      pacMods.localTor.enabled === true && pacMods.localTor.useForProxyRules !== false ? 1 : 0;
    const torBrowser = isObject(pacMods.torBrowser) &&
      pacMods.torBrowser.enabled === true && pacMods.torBrowser.useForProxyRules !== false ? 1 : 0;
    const warp = isObject(pacMods.warp) &&
      pacMods.warp.enabled === true && pacMods.warp.useForProxyRules !== false ?
      window.mv3WarpProxy.parseList(pacMods.warp.proxyString).length : 0;
    return own + localTor + torBrowser + warp;

  }

  function renderProxyMethodsSection(parent) {

    const section = createPageSection(
        parent,
        'proxy-methods',
        'optionsNavProxyMethods',
        'optionsProxyMethodsDescription',
    );
    const pacMods = state.snapshot.state.pacMods;
    const candidateCount = getProxyCandidateCount(pacMods);
    const summary = append(section, 'div', 'settings-card ui-card compact');
    const summaryHeader = append(summary, 'div', 'card-header');
    appendText(summaryHeader, 'h3', t('optionsProxyMethodAvailability'));
    const availability = appendText(
        summaryHeader,
        'span',
        formatCount(
            candidateCount,
            'optionsOneProxyMethod',
            'optionsManyProxyMethods',
        ),
        candidateCount ? 'ui-pill success' : 'ui-pill warning',
    );
    availability.dataset.proxyAvailability = '';
    appendText(
        summary,
        'p',
        t('optionsProxyAvailabilityHelp'),
        'section-description',
    );
    const card = append(section, 'div', 'settings-card ui-card');
    const shortcuts = append(summary, 'div', 'split-actions');
    const add = createButton(shortcuts, t('optionsAddProxyRow'), candidateCount ? '' : 'primary');
    if (window.rcbProfileEditor.uniqueConnections('chromium', pacMods).length) {
      const manage = createButton(shortcuts, t('profilesView'), 'quiet');
      manage.onclick = () => {
        navigateTo('site-rules');
        root.querySelector('[data-rule-profiles]').click();
      };
    }
    const form = append(card, 'form', 'proxy-connections-form');
    form.onsubmit = (event) => event.preventDefault();
    const formHeader = append(form, 'div', 'proxy-form-header');
    appendText(formHeader, 'h3', t('optionsConfigureProxyConnections'));
    const pending = appendText(
        formHeader,
        'span',
        t('popupNotApplied'),
        'ui-pill warning',
    );
    pending.dataset.proxyDraftStatus = '';
    pending.hidden = true;
    renderSourceProxyBlock(form, pacMods);
    const localGroup = createProxyConnectionGroup(
        form,
        'local',
        t('optionsLocalProxyApplications'),
        t('optionsLocalProxyApplicationsHelp'),
    );
    const methods = append(localGroup, 'div', 'connection-list');
    renderTorMethod(
        methods,
        'localTor',
        t('popupLocalTor'),
        pacMods.localTor || {},
        9050,
    );
    renderTorMethod(
        methods,
        'torBrowser',
        t('popupTorBrowser'),
        pacMods.torBrowser || {},
        9150,
    );
    renderWarpMethod(methods, pacMods.warp || {});
    renderOwnProxyMethods(form, pacMods.ownProxies || [], add);
    renderProxyPolicy(form, pacMods);
    const actions = append(form, 'div', 'split-actions');
    const save = createButton(
        actions,
        t('optionsSaveProxySettings'),
        'primary',
        t('optionsSaving'),
    );
    save.onclick = () => saveProxyMethods(form, pacMods, save);
    const discard = createButton(
        actions,
        t('optionsDiscardAllChanges'),
        'quiet',
    );
    discard.onclick = () => confirmDiscardAll();
    bindDraftForm(form, 'proxy-methods', {usesPacMods: true, save});
    syncProxyFormPresentation(form);
    const updateAvailability = () => updateProxyAvailabilitySummary(form);
    form.addEventListener('input', updateAvailability);
    form.addEventListener('change', updateAvailability);
    renderDraftConflict(form, 'proxy-methods');

  }

  function createProxyConnectionGroup(parent, key, title, description) {

    const group = append(parent, 'section', 'proxy-connection-group');
    group.dataset.proxyGroup = key;
    const header = append(group, 'div', 'proxy-group-header');
    appendText(header, 'h3', title);
    if (description) {
      appendText(header, 'p', description, 'section-description');
    }
    return group;

  }

  function renderSourceProxyBlock(parent, pacMods) {

    const group = createProxyConnectionGroup(
        parent,
        'source',
        t('optionsSourceProvidedProxies'),
        t('optionsSourceProvidedProxiesHelp'),
    );
    const block = append(group, 'div', 'connection-card source-connection');
    const header = append(block, 'div', 'connection-summary');
    const copy = append(header, 'div', 'connection-summary-copy');
    appendText(copy, 'h4', t('optionsAutomaticRoutingSourceProxies'));
    appendText(
        copy,
        'p',
        t('optionsAutomaticRoutingSourceProxiesHelp'),
        'connection-requirement',
    );
    const controls = append(header, 'div', 'connection-summary-controls');
    const enabled = pacMods.usePacScriptProxies !== false;
    const status = appendText(
        controls,
        'span',
        t(enabled ? 'optionsEnabled' : 'optionsDisabled'),
        `ui-pill ${enabled ? 'success' : ''}`.trim(),
    );
    status.dataset.sourceConnectionStatus = '';
    const input = appendCheckbox(
        controls,
        'usePacScriptProxies',
        t('optionsUseSourceProvidedProxies'),
        enabled,
        '',
        'connection-toggle',
    );
    input.id = 'proxy-source-enabled';
    input.onchange = () => updateEnabledStatus(status, input.checked);

    appendCheckbox(block, 'useProxyRulesForAntifilter', t('antifilterProxyConsent'),
        pacMods.useProxyRulesForAntifilter === true, t('antifilterProxyHelp')).id = 'proxy-source-consent';
    appendCheckbox(block, 'useRulistFallback', t('rulistConsent'),
        pacMods.useRulistFallback === true, t('rulistHelp')).id = 'proxy-rulist';

  }

  function renderProxyPolicy(parent, pacMods) {

    const disclosure = createDetails(
        parent,
        'proxy-routing-policies',
        t('optionsAdvancedProxyPolicies'),
    );
    disclosure.details.dataset.proxyGroup = 'advanced';
    appendText(
        disclosure.content,
        'p',
        t('optionsAdvancedProxyPoliciesHelp'),
        'section-description',
    );
    appendCheckbox(
        disclosure.content,
        'ownProxiesOnlyForOwnSites',
        t('popupOwnProxiesOnlyForOwnSites'),
        pacMods.ownProxiesOnlyForOwnSites === true,
        t('popupOwnProxiesOnlyForOwnSitesHelp'),
    );
    const advanced = createButton(
        disclosure.content,
        t('optionsOpenAdvancedRouting'),
        'quiet compact-action',
    );
    advanced.onclick = () => {
      state.openDisclosures.add('advanced-routing');
      navigateTo('advanced');
      const routing = root.querySelector(
          '[data-disclosure-key="advanced-routing"]',
      );
      if (routing) {
        routing.open = true;
      }
    };

  }

  function renderTorMethod(parent, key, title, config, defaultPort) {

    const healthError = getProxyConnectionHealthError(key);
    const connection = createProxyConnectionCard(parent, {
      key,
      title,
      enabled: config.enabled === true,
      requirement: key === 'torBrowser' ?
        t('optionsTorBrowserRequirement') :
        t('optionsTorRequirement'),
      endpoint: formatProxyEndpoint(
          config.type || 'SOCKS5',
          config.host || 'localhost',
          config.port || defaultPort,
      ),
      healthError,
      forceOpen: Boolean(healthError),
    });
    const enabled = connection.enabled;
    enabled.name = `${key}.enabled`;
    enabled.onchange = () => {
      updateEnabledStatus(connection.status, enabled.checked);
      setConnectionEditorExpanded(connection.card, enabled.checked, true);
    };
    appendSelect(
        connection.editor,
        `${key}.type`,
        t('optionsType'),
        ['SOCKS5', 'SOCKS4', 'PROXY', 'HTTPS'],
        config.type || 'SOCKS5',
        {full: true},
    );
    appendField(
        connection.editor,
        'text',
        `${key}.host`,
        t('optionsHost'),
        config.host || 'localhost',
        {full: true},
    );
    appendField(
        connection.editor,
        'number',
        `${key}.port`,
        t('optionsPort'),
        config.port || defaultPort,
        {full: true, min: 1, max: 65535},
    );
    appendCheckbox(
        connection.editor,
        `${key}.useForProxyRules`,
        t('optionsUseForProxyRules'),
        config.useForProxyRules !== false,
        '',
    );
    appendCheckbox(
        connection.editor,
        `${key}.useForOnion`,
        t('optionsUseForOnion'),
        config.useForOnion !== false,
        '',
    );
    appendCheckbox(
        connection.editor,
        `${key}.useAsDirectReplacement`,
        t('optionsUseAsDirectReplacement'),
        config.useAsDirectReplacement === true,
        t('optionsDirectReplacementHelp'),
    );

  }

  function renderWarpMethod(parent, warp) {

    const proxyString = typeof warp.proxyString === 'string' ? warp.proxyString :
      'SOCKS5 127.0.0.1:40000; HTTPS 127.0.0.1:40000';
    const healthError = getProxyConnectionHealthError('warp');
    const connection = createProxyConnectionCard(parent, {
      key: 'warp',
      title: t('optionsWarpConnection'),
      enabled: warp.enabled === true,
      requirement: t('optionsWarpRequirement'),
      endpoint: proxyString,
      healthError,
      forceOpen: Boolean(healthError),
    });
    connection.enabled.name = 'warp.enabled';
    connection.enabled.onchange = () => {
      updateEnabledStatus(connection.status, connection.enabled.checked);
      setConnectionEditorExpanded(
          connection.card,
          connection.enabled.checked,
          true,
      );
    };
    appendField(
        connection.editor,
        'text',
        'warp.proxyString',
        t('optionsProxyString'),
        proxyString,
        {full: true, help: t('optionsProxyStringHelp')},
    );
    appendCheckbox(
        connection.editor,
        'warp.useForProxyRules',
        t('optionsUseForProxyRules'),
        warp.useForProxyRules !== false,
        '',
    );
    appendCheckbox(
        connection.editor,
        'warp.useAsDirectReplacement',
        t('optionsUseAsDirectReplacement'),
        warp.useAsDirectReplacement === true,
        t('optionsDirectReplacementHelp'),
    );

  }

  function createProxyConnectionCard(parent, options) {

    const card = append(parent, 'div', 'connection-card');
    card.dataset.connectionKey = options.key;
    card.mv3ExpandLabel = t('optionsEditConnection');
    card.mv3CollapseLabel = t('optionsHideConnectionDetails');
    const summary = append(card, 'div', 'connection-summary');
    const copy = append(summary, 'div', 'connection-summary-copy');
    appendText(copy, 'h4', options.title);
    appendText(
        copy,
        'p',
        options.requirement,
        'connection-requirement',
    );
    appendText(
        copy,
        'p',
        options.endpoint,
        'connection-endpoint',
    );
    const controls = append(summary, 'div', 'connection-summary-controls');
    const status = appendText(controls, 'span', '', 'ui-pill');
    status.dataset.connectionStatus = '';
    updateEnabledStatus(status, options.enabled);
    const enabled = appendCheckbox(
        controls,
        '',
        t('optionsEnabled'),
        options.enabled,
        '',
        'connection-toggle',
    );
    const toggle = createButton(
        controls,
        card.mv3ExpandLabel,
        'quiet compact-action',
    );
    toggle.dataset.connectionEdit = options.key;
    toggle.dataset.focusKey = `proxy-connection-${options.key}`;
    const editor = append(card, 'div', 'connection-editor field-grid');
    editor.dataset.connectionEditor = '';
    proxyEditorId += 1;
    editor.id = `proxy-connection-editor-${proxyEditorId}`;
    toggle.setAttribute('aria-controls', editor.id);
    toggle.onclick = () => setConnectionEditorExpanded(
        card,
        toggle.getAttribute('aria-expanded') !== 'true',
        true,
    );
    const expanded = options.enabled || options.forceOpen ||
      state.openDisclosures.has(`connection:${options.key}`);
    setConnectionEditorExpanded(card, expanded, false);
    if (options.healthError) {
      const warning = append(
          card,
          'div',
          'connection-error status-banner error',
      );
      warning.setAttribute('role', 'status');
      appendText(warning, 'p', options.healthError);
      const maintenance = createButton(
          warning,
          t('popupOpenConnectionCheck'),
          'quiet compact-action',
      );
      maintenance.onclick = () => navigateTo('maintenance');
    }
    return {card, editor, enabled, status, toggle};

  }

  function setConnectionEditorExpanded(card, expanded, remember) {

    const editor = card.querySelector('[data-connection-editor]');
    const toggle = card.querySelector('[data-connection-edit]');
    if (!editor || !toggle) {
      return;
    }
    editor.hidden = !expanded;
    toggle.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    toggle.textContent = expanded ?
      card.mv3CollapseLabel :
      card.mv3ExpandLabel;
    if (remember) {
      const key = `connection:${card.dataset.connectionKey}`;
      if (expanded) {
        state.openDisclosures.add(key);
      } else {
        state.openDisclosures.delete(key);
      }
    }

  }

  function updateEnabledStatus(status, enabled) {

    status.textContent = t(enabled ? 'optionsEnabled' : 'optionsDisabled');
    status.className = `ui-pill${enabled ? ' success' : ''}`;

  }

  function formatProxyEndpoint(type, host, port) {

    const endpoint = `${String(host || '').trim()}:` +
      String(port || '').trim();
    return `${String(type || '').trim()} · ${endpoint}`;

  }

  function getProxyConnectionHealthError(key) {

    const health = state.snapshot.reliability &&
      state.snapshot.reliability.proxyHealth || {};
    if (health.status !== 'error' || health.candidateType !== key) {
      return '';
    }
    return getLocalizedProxyHealthError(health);

  }

  function updateProxyAvailabilitySummary(form) {

    const own = Array.from(form.querySelectorAll('.proxy-row'))
        .filter((row) => getChecked(row, 'proxy.enabled') &&
          getValue(row, 'proxy.host') && getValue(row, 'proxy.port'))
        .length;
    const count = own +
      (getChecked(form, 'localTor.enabled') && getChecked(form, 'localTor.useForProxyRules') ? 1 : 0) +
      (getChecked(form, 'torBrowser.enabled') && getChecked(form, 'torBrowser.useForProxyRules') ? 1 : 0) +
      (getChecked(form, 'warp.enabled') && getChecked(form, 'warp.useForProxyRules') ?
        window.mv3WarpProxy.parseList(getValue(form, 'warp.proxyString')).length : 0);
    const status = root.querySelector('[data-proxy-availability]');
    if (!status) {
      return;
    }
    status.textContent = formatCount(
        count,
        'optionsOneProxyMethod',
        'optionsManyProxyMethods',
    );
    status.className = `ui-pill ${count ? 'success' : 'warning'}`;

  }

  function syncProxyFormPresentation(form) {

    const sourceStatus = form.querySelector('[data-source-connection-status]');
    if (sourceStatus) {
      updateEnabledStatus(
          sourceStatus,
          getChecked(form, 'usePacScriptProxies'),
      );
    }
    form.querySelectorAll('[data-connection-key]').forEach((card) => {
      const enabled = card.querySelector('.connection-toggle input');
      const status = card.querySelector('[data-connection-status]');
      if (enabled && status) {
        updateEnabledStatus(status, enabled.checked);
        if (enabled.checked) {
          setConnectionEditorExpanded(card, true, false);
        }
      }
    });
    form.querySelectorAll('.proxy-row').forEach(updateOwnProxySummary);
    updateProxyAvailabilitySummary(form);

  }

  function renderOwnProxyMethods(parent, proxies, add) {

    const section = createProxyConnectionGroup(
        parent,
        'custom',
        t('popupOwnProxies'),
        t('optionsOwnProxyEditorHelp'),
    );
    const rows = append(section, 'div', 'own-proxy-rows');
    proxies.forEach((proxy, index) => renderOwnProxyRow(
        rows,
        proxy,
        {index, open: false},
    ));
    if (!proxies.length) {
      const empty = append(rows, 'div', 'empty-state proxy-empty-state');
      appendText(empty, 'p', t('optionsNoOwnProxies'), 'item-title');
      appendText(empty, 'p', t('optionsNoOwnProxiesHelp'));
    }
    add.onclick = () => {
      const empty = rows.querySelector('.proxy-empty-state');
      if (empty) {
        empty.remove();
      }
      const host = renderOwnProxyRow(
          rows,
          createEmptyProxy(),
          {index: rows.querySelectorAll('.proxy-row').length, open: true},
      );
      markDraftDirty(parent);
      host.focus();
    };
    const healthError = getProxyConnectionHealthError('ownProxy');
    if (healthError) {
      const warning = append(
          section,
          'div',
          'connection-error status-banner error',
      );
      warning.setAttribute('role', 'status');
      appendText(warning, 'p', healthError);
      const maintenance = createButton(
          warning,
          t('popupOpenConnectionCheck'),
          'quiet compact-action',
      );
      maintenance.onclick = () => navigateTo('maintenance');
    }

  }

  function createEmptyProxy() {

    return {
      enabled: true,
      type: 'PROXY',
      host: '',
      port: 8080,
      username: '',
      hasPassword: false,
      useAsDirectReplacement: false,
      note: '',
    };

  }

  function renderOwnProxyRow(parent, proxy, options = {}) {

    const row = append(parent, 'div', 'proxy-row compact-proxy-row');
    row.mv3CredentialRef = proxy.credentialRef ?
      clone(proxy.credentialRef) :
      null;
    row.mv3HasPassword = proxy.hasPassword === true;
    row.mv3ExpandLabel = t('optionsEditConnection');
    row.mv3CollapseLabel = t('optionsHideConnectionDetails');
    const summary = append(row, 'div', 'proxy-row-summary');
    const copy = append(summary, 'div', 'proxy-summary-copy');
    const title = appendText(
        copy,
        'h4',
        t('optionsCustomProxyNumber', [String((options.index || 0) + 1)]),
    );
    title.dataset.proxyRowTitle = '';
    const endpoint = appendText(copy, 'p', '', 'connection-endpoint');
    endpoint.dataset.proxyEndpointSummary = '';
    const authentication = appendText(
        copy,
        'p',
        '',
        'connection-authentication',
    );
    authentication.dataset.proxyAuthenticationSummary = '';
    const controls = append(summary, 'div', 'connection-summary-controls');
    const status = appendText(controls, 'span', '', 'ui-pill');
    status.dataset.connectionStatus = '';
    const enabled = appendCheckbox(
        controls,
        'proxy.enabled',
        t('optionsEnabled'),
        proxy.enabled !== false,
        '',
        'connection-toggle',
    );
    const edit = createButton(
        controls,
        row.mv3ExpandLabel,
        'quiet compact-action',
    );
    edit.dataset.proxyEdit = '';
    edit.dataset.focusKey = `proxy-row-edit-${proxyEditorId + 1}`;
    const editor = append(row, 'div', 'proxy-editor field-grid');
    editor.dataset.proxyEditor = '';
    proxyEditorId += 1;
    editor.id = `proxy-editor-${proxyEditorId}`;
    edit.setAttribute('aria-controls', editor.id);
    edit.onclick = () => setOwnProxyEditorExpanded(
        row,
        edit.getAttribute('aria-expanded') !== 'true',
    );
    const type = appendSelect(
        editor,
        'proxy.type',
        t('optionsType'),
        ['PROXY', 'HTTPS', 'SOCKS4', 'SOCKS5'],
        proxy.type || 'PROXY',
    );
    const host = appendField(
        editor,
        'text',
        'proxy.host',
        t('optionsHost'),
        proxy.host || '',
        {required: true},
    );
    const port = appendField(
        editor,
        'number',
        'proxy.port',
        t('optionsPort'),
        proxy.port || 8080,
        {min: 1, max: 65535, required: true},
    );
    appendField(
        editor,
        'text',
        'proxy.username',
        t('optionsUsername'),
        proxy.username || '',
        {autocomplete: 'username'},
    );
    const passwordMode = appendSelect(
        editor,
        'proxy.passwordMode',
        t('optionsPasswordAction'),
        proxy.credentialsRequired ? [
          ['missing', t('transferCredentialsMissingLabel')],
          ['replace', t('optionsSetPassword')],
          ['none', t('optionsNoPassword')],
        ] : proxy.hasPassword ? [
          ['preserve', t('optionsKeepSavedPassword')],
          ['replace', t('optionsReplacePassword')],
          ['remove', t('optionsRemovePassword')],
        ] : [
          ['none', t('optionsNoPassword')],
          ['replace', t('optionsSetPassword')],
        ],
        proxy.credentialsRequired ? 'missing' : proxy.hasPassword ? 'preserve' : 'none',
        {help: t('optionsPasswordIntentHelp')},
    );
    const password = appendField(
        editor,
        'password',
        'proxy.password',
        t('optionsNewPassword'),
        '',
        {
          autocomplete: 'new-password',
          help: t('optionsPasswordNotShownHelp'),
        },
    );
    password.disabled = passwordMode.value !== 'replace';
    passwordMode.onchange = () => {
      password.disabled = passwordMode.value !== 'replace';
      if (password.disabled) {
        password.value = '';
      }
      updateOwnProxySummary(row);
    };
    appendCheckbox(
        editor,
        'proxy.useAsDirectReplacement',
        t('optionsDirectReplacement'),
        proxy.useAsDirectReplacement === true,
        t('optionsDirectReplacementHelp'),
        'full',
    );
    appendField(
        editor,
        'text',
        'proxy.note',
        t('optionsNote'),
        proxy.note || '',
        {full: true},
    );
    const actions = append(row, 'div', 'rule-actions proxy-row-actions');
    const moveUp = createButton(
        actions,
        t('optionsMoveUp'),
        'quiet',
    );
    moveUp.dataset.proxyMove = 'up';
    moveUp.onclick = () => moveOwnProxyRow(parent, row, -1);
    const moveDown = createButton(
        actions,
        t('optionsMoveDown'),
        'quiet',
    );
    moveDown.dataset.proxyMove = 'down';
    moveDown.onclick = () => moveOwnProxyRow(parent, row, 1);
    const remove = createButton(
        actions,
        t('optionsRemove'),
        'danger quiet row-remove',
    );
    remove.onclick = () => {
      row.remove();
      updateOwnProxyOrderButtons(parent);
      const form = parent.closest('form');
      if (form) {
        markDraftDirty(form);
      }
    };
    enabled.onchange = () => updateOwnProxySummary(row);
    type.onchange = () => updateOwnProxySummary(row);
    host.oninput = () => updateOwnProxySummary(row);
    port.oninput = () => updateOwnProxySummary(row);
    password.oninput = () => updateOwnProxySummary(row);
    const invalid = !String(proxy.host || '').trim() ||
      !Number.isInteger(Number(proxy.port)) || Number(proxy.port) < 1 ||
      Number(proxy.port) > 65535;
    setOwnProxyEditorExpanded(row, options.open === true || invalid);
    updateOwnProxySummary(row);
    updateOwnProxyOrderButtons(parent);
    return host;

  }

  function setOwnProxyEditorExpanded(row, expanded) {

    const editor = row.querySelector('[data-proxy-editor]');
    const edit = row.querySelector('[data-proxy-edit]');
    if (!editor || !edit) {
      return;
    }
    editor.hidden = !expanded;
    edit.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    edit.textContent = expanded ?
      row.mv3CollapseLabel :
      row.mv3ExpandLabel;

  }

  function updateOwnProxySummary(row) {

    const type = getValue(row, 'proxy.type') || 'PROXY';
    const host = getValue(row, 'proxy.host');
    const port = getValue(row, 'proxy.port');
    const endpoint = row.querySelector('[data-proxy-endpoint-summary]');
    endpoint.textContent = host && port ?
      formatProxyEndpoint(type, host, port) :
      t('optionsEndpointNotConfigured');
    const passwordMode = getValue(row, 'proxy.passwordMode');
    const hasReplacement = passwordMode === 'replace' &&
      Boolean(getRawValue(row, 'proxy.password'));
    const hasAuthentication = (
      row.mv3HasPassword && passwordMode === 'preserve'
    ) || hasReplacement;
    row.querySelector('[data-proxy-authentication-summary]').textContent =
      t(hasAuthentication ?
        'optionsAuthenticationConfigured' :
        'optionsNoAuthenticationConfigured');
    const invalid = Boolean(row.querySelector('[aria-invalid="true"]'));
    const status = row.querySelector('[data-connection-status]');
    if (invalid) {
      status.textContent = t('optionsNeedsAttention');
      status.className = 'ui-pill error';
    } else {
      updateEnabledStatus(status, getChecked(row, 'proxy.enabled'));
    }

  }

  function moveOwnProxyRow(parent, row, offset) {

    const rows = Array.from(parent.querySelectorAll('.proxy-row'));
    const index = rows.indexOf(row);
    const target = rows[index + offset];
    if (!target) {
      return;
    }
    if (offset < 0) {
      parent.insertBefore(row, target);
    } else {
      parent.insertBefore(target, row);
    }
    updateOwnProxyOrderButtons(parent);
    const form = parent.closest('form');
    if (form) {
      markDraftDirty(form);
    }

  }

  function updateOwnProxyOrderButtons(parent) {

    const rows = Array.from(parent.querySelectorAll('.proxy-row'));
    rows.forEach((row, index) => {
      const title = row.querySelector('[data-proxy-row-title]');
      if (title) {
        title.textContent = t('optionsCustomProxyNumber', [String(index + 1)]);
      }
      const up = row.querySelector('[data-proxy-move="up"]');
      const down = row.querySelector('[data-proxy-move="down"]');
      if (up) {
        up.disabled = index === 0;
      }
      if (down) {
        down.disabled = index === rows.length - 1;
      }
    });

  }

  function collectTorConfig(form, key) {

    return {
      enabled: getChecked(form, `${key}.enabled`),
      type: getValue(form, `${key}.type`),
      host: getValue(form, `${key}.host`),
      port: Number(getValue(form, `${key}.port`)),
      useForProxyRules: getChecked(form, `${key}.useForProxyRules`),
      useForOnion: getChecked(form, `${key}.useForOnion`),
      useAsDirectReplacement: getChecked(
          form,
          `${key}.useAsDirectReplacement`,
      ),
    };

  }

  function collectOwnProxyRows(form) {

    return Array.from(form.querySelectorAll('.proxy-row'))
        .map((row) => {
          const passwordMode = getValue(row, 'proxy.passwordMode');
          const proxy = {
            enabled: getChecked(row, 'proxy.enabled'),
            type: getValue(row, 'proxy.type'),
            host: getValue(row, 'proxy.host'),
            port: Number(getValue(row, 'proxy.port')),
            username: getValue(row, 'proxy.username'),
            useAsDirectReplacement: getChecked(
                row,
                'proxy.useAsDirectReplacement',
            ),
            note: getValue(row, 'proxy.note'),
          };
          if (passwordMode === 'missing') proxy.credentialsRequired = true;
          if (passwordMode === 'preserve' && row.mv3CredentialRef) {
            proxy.password = REDACTED_PASSWORD;
            proxy.hasPassword = true;
            proxy.credentialRef = clone(row.mv3CredentialRef);
          } else {
            proxy.password = passwordMode === 'replace' ?
              getRawValue(row, 'proxy.password') :
              '';
          }
          return proxy;
        })
        .filter((proxy) => proxy.host);

  }

  function validateProxyMethods(form) {

    clearValidation(form);
    let firstInvalid = null;
    form.querySelectorAll('.proxy-row').forEach((row) => {
      let rowInvalid = false;
      const host = row.querySelector('[name="proxy.host"]');
      const port = row.querySelector('[name="proxy.port"]');
      const passwordMode = row.querySelector(
          '[name="proxy.passwordMode"]',
      );
      const password = row.querySelector('[name="proxy.password"]');
      const type = row.querySelector('[name="proxy.type"]');
      if (!host.value.trim()) {
        showFieldError(host, t('optionsProxyHostRequired'));
        firstInvalid = firstInvalid || host;
        rowInvalid = true;
      }
      const portValue = Number(port.value);
      if (!Number.isInteger(portValue) || portValue < 1 || portValue > 65535) {
        showFieldError(port, t('optionsProxyPortInvalid'));
        firstInvalid = firstInvalid || port;
        rowInvalid = true;
      }
      if (passwordMode.value === 'replace' && !password.value) {
        showFieldError(password, t('optionsPasswordRequiredForReplace'));
        firstInvalid = firstInvalid || password;
        rowInvalid = true;
      }
      const ref = row.mv3CredentialRef;
      const endpointChanged = ref && (
        ref.type !== type.value ||
        ref.host.toLowerCase() !== host.value.trim().toLowerCase() ||
        ref.port !== portValue
      );
      if (passwordMode.value === 'preserve' && endpointChanged) {
        showFieldError(
            passwordMode,
            t('optionsPasswordEndpointChanged'),
        );
        firstInvalid = firstInvalid || passwordMode;
        rowInvalid = true;
      }
      if (rowInvalid) {
        setOwnProxyEditorExpanded(row, true);
      }
      updateOwnProxySummary(row);
    });
    if (firstInvalid) {
      firstInvalid.focus();
      return false;
    }
    return true;

  }

  async function saveProxyMethods(form, originalPacMods, button) {

    if (!validateProxyMethods(form)) {
      setMessage(t('optionsValidationFailed'), 'error');
      return;
    }
    const localTor = collectTorConfig(form, 'localTor');
    const torBrowser = collectTorConfig(form, 'torBrowser');
    const pacMods = Object.assign({}, clone(originalPacMods), {
      localTor,
      torBrowser,
      usePacScriptProxies: getChecked(form, 'usePacScriptProxies'),
      useProxyRulesForAntifilter: getChecked(form, 'useProxyRulesForAntifilter'),
      useRulistFallback: getChecked(form, 'useRulistFallback'),
      ownProxiesOnlyForOwnSites: getChecked(
          form,
          'ownProxiesOnlyForOwnSites',
      ),
      warp: {
        enabled: getChecked(form, 'warp.enabled'),
        useForProxyRules: getChecked(form, 'warp.useForProxyRules'),
        proxyString: getValue(form, 'warp.proxyString'),
        useAsDirectReplacement: getChecked(
            form,
            'warp.useAsDirectReplacement',
        ),
      },
      ownProxies: collectOwnProxyRows(form),
    });
    const result = await savePacMods(
        'proxy-methods',
        button,
        pacMods,
        () => saveProxyMethods(form, originalPacMods, button),
    );
    if (result) {
      markDraftClean('proxy-methods', form);
      await readSaved({
        message: t('optionsProxyMethodsSavedApplyRequired'),
        tone: 'success',
      });
      if (state.activeSection === 'proxy-methods') revealConfigurationActions();
    }

  }

  function getValue(parent, name) {

    const input = parent.querySelector(`[name="${name}"]`);
    return input ? String(input.value || '').trim() : '';

  }

  function getRawValue(parent, name) {

    const input = parent.querySelector(`[name="${name}"]`);
    return input ? String(input.value || '') : '';

  }

  function getChecked(parent, name) {

    const input = parent.querySelector(`[name="${name}"]`);
    return Boolean(input && input.checked);

  }

  function providerUpdateErrorKey(code) {

    const issue = window.rucbRoutingDataStatus.issueKey(code);
    if (issue) return issue;
    if (['PROVIDER_NOT_SELECTED', 'PROVIDER_NOT_FOUND'].includes(code)) {
      return 'optionsUpdateRequiresSource';
    }
    if (['PAC_INVALID', 'PAC_INVALID_RAW', 'PAC_INVALID_COOKED',
      'PAC_INVALID_UTF8', 'PAC_TOO_LARGE'].includes(code)) return 'providerLifecycleInvalid';
    if (['PAC_SOURCE_URL_REJECTED', 'PAC_RESPONSE_URL_REJECTED'].includes(code)) {
      return 'providerLifecycleVerificationFailed';
    }
    const timeout = ['PAC_TIMEOUT', 'ANTIFILTER_TIMEOUT'].includes(code);
    const failed = ['PAC_DOWNLOAD_FAILED', 'ANTIFILTER_FETCH_FAILED', 'ANTIFILTER_HTTP_REJECTED'];
    if (timeout) return 'providerDownloadTimeout';
    if (failed.includes(code)) return 'providerDownloadFailed';
    if (code === 'PAC_COOK_FAILED') return 'providerLifecyclePreparationFailed';
    return 'providerLifecycleFailedHelp';

  }

  function updateSourceKey() {

    const {configuration, activeSource, state: saved} = state.snapshot;
    return configuration && configuration.active ? activeSource : saved.currentPacProviderKey;

  }

  function matchesUpdate(result, providerKey) {

    const sourceId = state.snapshot.sourceId;
    return Boolean(providerKey && result.providerKey === providerKey &&
      (!sourceId || (result.sourceId ? result.sourceId === sourceId :
        sourceId === providerKey && providerKey !== 'antifilter')));

  }

  function providerUpdateHelp(key, applyIfSafe) {

    if (!['providerDownloadFailed', 'providerDownloadTimeout'].includes(key)) return t(key);
    const providerKey = updateSourceKey();
    const saved = state.snapshot.state.currentPacProviderKey;
    if (!providerKey) return t('providerLifecycleFailedHelp');
    const name = sourceName(providerKey, true);
    const parts = [t(key, [name])];
    // Repeat the exact operation. Checking a saved source is a separate action.
    parts.push(t('providerRepeatAction', [t(applyIfSafe ? 'routingDataCheck' : 'providerLifecycleCheck')]));
    if (saved && (saved !== providerKey || savedDefinitionChanged())) {
      parts.push(t('providerPendingChoice', [savedSourceName()]));
    }
    return parts.join(' ');

  }

  function providerDataView() {

    const snapshot = state.snapshot;
    const stored = snapshot.state;
    const active = snapshot.configuration && snapshot.configuration.active === true;
    const applied = stored.proxyApply || {};
    const providerKey = updateSourceKey();
    const periodic = snapshot.periodicUpdate && snapshot.periodicUpdate.periodicUpdate || {};
    const result = periodic.lastResult || {};
    const sameResult = matchesUpdate(result, providerKey);
    const error = state.providerUpdateError;
    const localError = error && matchesUpdate(error, providerKey) &&
      error.attemptAt === periodic.lastAttemptAt ? error.code : null;
    const cache = stored.pacCache || {};
    const cooked = stored.cookedPacCache || {};
    const download = stored.pacDownload || {};
    const preparation = stored.pacCook || {};
    const view = {providerKey, label: 'providerLifecycleUnknown', help: 'providerLifecycleUnknownHelp'};
    if (!providerKey || providerKey === 'antizapret-local' || providerKey === 'onlyOwnSites') {
      view.help = providerKey === 'antizapret-local' ? 'optionsLocalAntizapretUpdate' :
        providerKey ? 'sourceCheck_manual' : 'optionsUpdateRequiresSource';
      view.localOnly = true;
      return view;
    }
    if (localError || periodic.status === 'error' && sameResult) {
      view.label = 'providerLifecycleFailed';
      view.help = providerUpdateErrorKey(localError || periodic.lastFailureCode);
      const details = sameResult && result.error && result.error.details;
      const status = details && details.httpStatus;
      view.applyIfSafe = localError ? error.applyIfSafe : true;
      if (view.help === 'providerDownloadFailed' &&
          Number.isInteger(status) && status >= 400 && status <= 599) view.httpStatus = status;
    } else if (periodic.status === 'running' || state.pending.has('updates:run')) {
      // Only display phases that the existing operation records actually expose.
      view.label = applied.status === 'applying' ? 'providerLifecycleApplying' :
        preparation.status === 'cooking' ? 'providerLifecyclePreparing' : 'providerLifecycleChecking';
      view.help = 'providerLifecycleBusyHelp';
    } else if (periodic.status === 'skipped' && sameResult) {
      view.help = 'optionsUpdateSkipped';
    } else if (snapshot.configuration && snapshot.configuration.blocked) {
      view.label = 'unifiedBlocked';
      view.help = 'providerLifecycleControlHelp';
    } else if (sameResult && result.ok === true && result.cookStatus === 'success') {
      const current = active && applied.status === 'applied' &&
        result.cookedPacSha256 && result.cookedPacSha256 === applied.cookedPacSha256;
      view.label = current ? 'providerLifecycleApplied' : 'providerLifecyclePrepared';
      view.help = current ? 'providerLifecycleAppliedHelp' :
        active ? 'providerLifecyclePreparedHelp' : 'providerLifecyclePreparedOffHelp';
    } else if (active && applied.status === 'applied') {
      view.label = 'providerLifecycleApplied';
      view.help = 'providerLifecycleAppliedHelp';
    } else if (cooked.providerKey === providerKey && cooked.cookedPacSha256 &&
        snapshot.stale && snapshot.stale.cookedPac && !snapshot.stale.cookedPac.stale) {
      view.label = 'providerLifecyclePrepared';
      view.help = 'providerLifecyclePreparedOffHelp';
    } else if (cache.providerKey === providerKey && cache.rawPacSha256 &&
        ['success', 'not_modified'].includes(download.status)) {
      view.label = 'providerLifecycleVerified';
      view.help = 'providerLifecycleVerifiedHelp';
    }
    return view;

  }

  function renderProviderDataStatus() {

    const card = root.querySelector('#provider-data-status');
    if (!card || !state.snapshot) return;
    if (state.readFailed) {
      card.replaceChildren();
      appendText(card, 'p', t('unifiedUnproven'), 'field-help');
      root.querySelectorAll('[data-provider-update]').forEach((button) => {
        button.disabled = true;
      });
      return;
    }
    const view = providerDataView();
    const periodic = state.snapshot.periodicUpdate &&
      state.snapshot.periodicUpdate.periodicUpdate || {};
    const result = periodic.lastResult || {};
    const applied = state.snapshot.state.proxyApply || {};
    const matching = matchesUpdate(result, view.providerKey);
    card.replaceChildren();
    const label = view.httpStatus ? `${t(view.label)} · HTTP ${view.httpStatus}` : t(view.label);
    const status = appendText(card, 'p', label, 'status-banner');
    status.dataset.providerStatus = 'true';
    appendText(card, 'p', providerUpdateHelp(view.help, view.applyIfSafe), 'field-help');
    const facts = append(card, 'dl', 'technical-list');
    const {autoUpdate} = state.snapshot.reliability || {};
    const source = view.providerKey === 'antifilter' && autoUpdate && autoUpdate.rulist ?
      'rulist' : view.providerKey;
    appendDefinition(facts, t('providerLifecycleName'), source === 'rulist' ?
      t('routingDataSource_rulist') : sourceName(view.providerKey, true));
    const sourceUpdatedAt = autoUpdate && autoUpdate.sourceUpdatedAt;
    appendDefinition(facts, t('routingDataSourceDate'), sourceUpdatedAt ?
      formatTime(sourceUpdatedAt) : t('providerLifecycleUnknown'));
    const data = window.rucbRoutingDataStatus;
    if (data.freshness({source, sourceUpdatedAt}) === 'OLD') {
      appendText(card, 'p', t(data.ageKey(source)), 'field-help');
    }
    if (view.providerKey === 'antifilter') {
      appendDefinition(facts, t('routingDataLastCheck'), autoUpdate && autoUpdate.lastSuccessfulUpdateAt ?
        formatTime(autoUpdate.lastSuccessfulUpdateAt) : t('providerLifecycleUnknown'));
    }
    if (view.providerKey !== 'antifilter' || matching && periodic.status === 'error') {
      appendDefinition(facts, t('providerLifecycleLastCheck'), matching ?
        formatTime(periodic.lastAttemptAt) : t('providerLifecycleUnknown'));
    }
    appendDefinition(facts, t('providerLifecycleLastApplied'),
        applied.providerKey === view.providerKey ? formatTime(applied.appliedAt) : t('providerLifecycleUnknown'));
    const target = {providerKey: view.providerKey, sourceId: state.snapshot.sourceId};
    root.querySelectorAll('[data-provider-update]').forEach((button) => {
      button.onclick = () => runUpdateNow(button, button.dataset.providerUpdate === 'apply', target);
      button.disabled = state.pending.size > 0 || periodic.status === 'running' || Boolean(view.localOnly);
    });

  }

  function renderMaintenanceSection(parent) {

    const section = createPageSection(
        parent,
        'maintenance',
        'optionsNavMaintenance',
        'optionsMaintenanceDescription',
    );
    const reliability = state.snapshot.reliability || {};
    const autoUpdate = reliability.autoUpdate || {};
    const health = reliability.proxyHealth || {};
    const settings = append(section, 'div', 'settings-card ui-card');
    settings.id = 'updates-health';
    const updatesHeading = appendText(
        settings,
        'h3',
        t('optionsAutomaticUpdates'),
    );
    updatesHeading.id = 'maintenance-updates-heading';
    appendText(settings, 'p', t('providerLifecycleHelp'), 'field-help');
    appendText(settings, 'p', t('providerLifecycleSafetyHelp'), 'field-help');
    const providerStatus = append(settings, 'div');
    providerStatus.id = 'provider-data-status';
    providerStatus.setAttribute('role', 'status');
    providerStatus.setAttribute('aria-live', 'polite');
    const form = append(settings, 'form');
    form.onsubmit = (event) => event.preventDefault();
    const enabled = appendCheckbox(
        form,
        'updates.enabled',
        t('optionsAutoUpdateEveryTwelveHours'),
        autoUpdate.enabled === true,
        t('optionsAutoUpdateSafetyHelp'),
    );
    const grid = append(form, 'div', 'summary-grid');
    appendSummaryItem(
        grid,
        t('optionsLastSuccessfulPacUpdate'),
        formatTime(autoUpdate.lastSuccessfulUpdateAt),
    );
    appendSummaryItem(
        grid,
        t('optionsNextAutomaticPacUpdate'),
        autoUpdate.enabled ?
          formatTime(autoUpdate.nextUpdateAt) :
          t('optionsDisabled'),
    );
    const actions = append(form, 'div', 'action-row');
    const save = createButton(
        actions,
        t('optionsSaveUpdateSettings'),
        'primary',
        t('optionsSaving'),
    );
    save.onclick = () => saveUpdateSettings(form, enabled, save);
    const checkUpdate = createButton(actions, t('providerLifecycleCheck'), '', t('providerLifecycleChecking'));
    checkUpdate.dataset.providerUpdate = 'check';
    const update = createButton(
        actions,
        t('routingDataCheck'),
        '',
        t('optionsUpdatingRoutingRules'),
    );
    update.dataset.providerUpdate = 'apply';
    update.disabled = !providerDataView().providerKey;
    if (update.disabled) {
      const unavailable = appendText(
          form,
          'p',
          t('optionsUpdateRequiresSource'),
          'field-help action-help',
      );
      unavailable.id = 'options-update-requires-source';
      update.setAttribute('aria-describedby', unavailable.id);
    }
    appendText(form, 'p', t('providerLifecycleApplyRechecks'), 'field-help');
    renderProviderDataStatus();
    bindDraftForm(form, 'updates', {save});
    const healthCard = append(section, 'div', 'settings-card ui-card');
    const healthHeader = append(healthCard, 'div', 'card-header');
    appendText(healthHeader, 'h3', t('optionsConnectionHealth'));
    const healthView = getHealthView();
    appendText(
        healthHeader,
        'span',
        healthView.text,
        `ui-pill ${healthView.tone}`,
    );
    const healthGrid = append(healthCard, 'div', 'summary-grid');
    appendSummaryItem(
        healthGrid,
        t('optionsLastProxyCheck'),
        formatTime(health.lastCheckedAt),
    );
    appendSummaryItem(
        healthGrid,
        t('optionsCheckedMethod'),
        getCandidateTypeLabel(health.candidateType),
    );
    appendText(
        healthCard,
        'p',
        t('optionsHealthCheckNeedsProxyRuleHelp'),
        'section-description',
    );
    if (health.status === 'error') {
      appendText(
          healthCard,
          'p',
          getLocalizedProxyHealthError(health),
          'status-banner error',
      );
    }
    const check = createButton(
        healthCard,
        health.status === 'error' ?
          t('popupCheckProxyAgain') :
          t('popupCheckProxy'),
        'primary',
        t('popupProxyHealthChecking'),
    );
    check.onclick = () => runHealthCheck(check);
    renderMaintenanceDiagnostics(section);

  }

  async function saveUpdateSettings(form, enabled, button) {

    const result = await runOperation(
        'updates:save',
        button,
        () => rpc.callBackground('setPeriodicUpdateEnabled', {
          enabled: enabled.checked,
        }),
        {
          draftKey: 'updates',
          retry: () => saveUpdateSettings(form, enabled, button),
        },
    );
    if (result) {
      markDraftClean('updates', form);
      await refresh({
        message: t('optionsPeriodicSettingsSaved'),
        tone: 'success',
      });
    }

  }

  async function runUpdateNow(button, applyIfSafe, target) {

    if (state.pending.size) return;
    const {providerKey, sourceId} = target;
    const changed = () => providerKey !== updateSourceKey() || sourceId !== state.snapshot.sourceId;
    if (changed()) {
      setMessage(t('providerTargetChanged'), 'warning');
      return;
    }
    state.providerUpdateError = null;
    let failure;
    const result = await runOperation(
        'updates:run',
        button,
        async () => {
          renderProviderDataStatus();
          const params = {applyIfSafe};
          if (sourceId) params.expectedSourceId = sourceId;
          return rpc.callBackground('runPeriodicUpdateNow', params);
        },
        {
          context: 'provider-update',
          acceptStatuses: ['skipped'],
          onError: (error) => {
            failure = error;
          },
        },
    );
    // A concurrent Apply can change the target. Never offer to repeat A on B,
    // or replace the readback warning with a success based on an old snapshot.
    if (!await refresh()) return;
    const error = failure || result && result.error;
    if (changed() || error && error.code === 'PROVIDER_TARGET_CHANGED' ||
        result && result.providerKey && result.providerKey !== providerKey) {
      setMessage(t('providerTargetChanged'), 'warning');
      return;
    }
    const periodic = state.snapshot.periodicUpdate &&
      state.snapshot.periodicUpdate.periodicUpdate || {};
    if (error && error.code === 'ANTIZAPRET_COOLDOWN') {
      const seconds = error.retryAfterSeconds || error.details && error.details.retryAfterSeconds;
      setMessage(window.rucbRoutingDataStatus.antizapretWait(t, seconds), 'warning');
    } else if (!result) {
      state.providerUpdateError = {code: state.lastErrorCode || 'UPDATE_FAILED',
        providerKey, sourceId, applyIfSafe, attemptAt: periodic.lastAttemptAt};
      const view = providerDataView();
      setMessage(providerUpdateHelp(view.help, applyIfSafe), 'error',
          view.localOnly ? null : () => runUpdateNow(button, applyIfSafe, target));
    } else if (result.status === 'skipped') {
      setMessage(t('optionsUpdateSkipped'), 'warning');
    } else {
      const view = providerDataView();
      const ready = ['providerLifecyclePrepared', 'providerLifecycleApplied'].includes(view.label);
      setMessage(providerUpdateHelp(view.help, view.applyIfSafe), ready ? 'success' : 'warning');
    }
    if (state.message) {
      state.message.providerKey = providerKey;
      state.message.sourceId = sourceId;
      state.message.choice = state.snapshot.state.currentPacProviderKey;
    }
    renderProviderDataStatus();

  }

  function getLocalizedProxyHealthError(health) {

    if (health.candidateType === 'torBrowser') {
      return t('proxyHealthTorBrowserError');
    }
    if (health.candidateType === 'localTor') {
      return t('proxyHealthLocalTorError');
    }
    return t('proxyHealthGenericError');

  }

  function getCandidateTypeLabel(type) {

    const keys = {
      localTor: 'popupLocalTor',
      torBrowser: 'popupTorBrowser',
      warp: 'optionsWarpConnection',
      ownProxy: 'popupOwnProxies',
    };
    return keys[type] ? t(keys[type]) : t('optionsNone');

  }

  async function runHealthCheck(button) {

    const result = await runOperation(
        'health:check',
        button,
        () => rpc.callBackground('checkProxyHealth', {}),
        {
          acceptStatuses: ['checking', 'error', 'inconclusive'],
          retry: () => runHealthCheck(button),
        },
    );
    if (!result) {
      return;
    }
    const messages = {
      ok: t('popupProxyCheckSucceeded'),
      error: getLocalizedProxyHealthError(result.proxyHealth || {}),
      inconclusive: t(result.code === 'PROXY_CHECK_NOT_APPLIED' ? 'popupProxyCheckNotApplied' :
        result.code === 'PROXY_CHECK_REQUIRES_PROXY_RULE' ? 'optionsHealthCheckNeedsProxyRuleHelp' :
          'popupProxyCheckInconclusive'),
      checking: t('popupProxyHealthChecking'),
    };
    await refresh({
      message: messages[result.status] || t('popupProxyCheckInconclusive'),
      tone: result.status === 'ok' ? 'success' : 'warning',
    });

  }

  function renderMaintenanceDiagnostics(parent) {

    const details = createDetails(
        parent,
        'diagnostics-expert',
        t('optionsNavDiagnostics'),
    );
    details.details.id = 'diagnostics';
    details.summary.id = 'maintenance-diagnostics-heading';
    appendText(
        details.content,
        'p',
        t('optionsDiagnosticsDescriptionNew'),
        'section-description',
    );
    activity.render(details.content, t);
    renderSafeExpertDetails(details.content);

  }

  function renderSafeExpertDetails(parent) {

    appendText(
        parent,
        'p',
        t('optionsExpertDetailsRedactionHelp'),
        'technical-note',
    );
    const snapshot = state.snapshot;
    const stored = snapshot.state;
    const periodic = snapshot.periodicUpdate &&
      snapshot.periodicUpdate.periodicUpdate || {};
    const health = snapshot.reliability &&
      snapshot.reliability.proxyHealth || {};
    const list = append(parent, 'dl', 'technical-list');
    appendDefinition(
        list,
        t('optionsControlLevel'),
        localizeControlLevel(
            stored.proxyControl && stored.proxyControl.levelOfControl,
        ),
    );
    appendDefinition(
        list,
        t('optionsApplyStatus'),
        localizeStatusValue(stored.proxyApply && stored.proxyApply.status),
    );
    appendDefinition(
        list,
        t('optionsAuthBindingStatus'),
        localizeAuthBindingStatus(snapshot.proxyAuthBinding),
    );
    if (snapshot.proxyAuthBinding && snapshot.proxyAuthBinding.status === 'unavailable') {
      appendText(parent, 'p', t('optionsAuthBindingUnavailableHelp'), 'status-banner warning');
    }
    appendDefinition(
        list,
        t('optionsDownloadStatus'),
        localizeStatusValue(stored.pacDownload && stored.pacDownload.status),
    );
    appendDefinition(
        list,
        t('optionsCookStatus'),
        localizeStatusValue(stored.pacCook && stored.pacCook.status),
    );
    appendDefinition(
        list,
        t('optionsHealthCode'),
        localizeHealthCode(health.lastErrorCode),
    );
    appendDefinition(
        list,
        t('optionsLastProxyCheck'),
        formatTime(health.lastCheckedAt),
    );
    appendDefinition(
        list,
        t('optionsUpdateStatus'),
        localizeStatusValue(periodic.status),
    );
    appendDefinition(
        list,
        t('optionsNextRun'),
        formatTime(periodic.nextRunAt),
    );

  }

  function appendDefinition(parent, label, value) {

    appendText(parent, 'dt', label);
    appendText(parent, 'dd', value || t('optionsNone'));

  }

  function localizeControlLevel(level) {

    const keys = {
      controlled_by_this_extension: 'optionsControlLevelThisExtension',
      controllable_by_this_extension: 'optionsControlLevelAvailable',
      controlled_by_other_extensions: 'optionsControlLevelOther',
      not_controllable: 'optionsControlLevelPolicy',
    };
    return keys[level] ? t(keys[level]) : t('optionsNone');

  }

  function localizeAuthBindingStatus(status) {

    if (!status) return t('optionsAuthBindingUnknown');
    if (status.status === 'available') return t('optionsAuthBindingAvailable');
    if (status.reason === 'session_blocked') return t('optionsAuthBindingSessionBlocked');
    return t('optionsAuthBindingStorageUnavailable');

  }

  function localizeHealthCode(code) {

    if (!code) {
      return t('optionsNone');
    }
    const safeCodes = {
      ERR_PROXY_CONNECTION_FAILED: t('optionsHealthCodeConnection'),
      ERR_TUNNEL_CONNECTION_FAILED: t('optionsHealthCodeTunnel'),
      ERR_SOCKS_CONNECTION_FAILED: t('optionsHealthCodeConnection'),
      ERR_PROXY_AUTH_UNSUPPORTED: t('optionsHealthCodeAuthentication'),
      ERR_PROXY_AUTH_REQUESTED: t('optionsHealthCodeAuthentication'),
    };
    return safeCodes[code] || t('optionsHealthCodeGeneric');

  }

  function localizeStatusValue(value) {

    const status = String(value || 'idle');
    const keys = {
      idle: 'optionsStatusIdle',
      downloading: 'optionsStatusDownloading',
      success: 'optionsStatusSuccess',
      error: 'optionsStatusError',
      not_modified: 'optionsStatusNotModified',
      cooking: 'optionsStatusCooking',
      applying: 'optionsStatusApplying',
      applied: 'popupApplied',
      clearing: 'optionsStatusClearing',
      cleared: 'optionsStatusCleared',
      scheduled: 'optionsStatusScheduled',
      running: 'optionsStatusRunning',
      skipped: 'optionsStatusSkipped',
    };
    return keys[status] ? t(keys[status]) : t('optionsStatusUnknown');

  }

  function renderAdvancedSection(parent) {

    const section = createPageSection(
        parent,
        'advanced',
        'optionsNavAdvanced',
        'optionsAdvancedDescriptionNew',
    );
    renderAdvancedPacRules(section);
    renderNotificationSettings(section);
    renderExpertOperations(section);

  }

  function renderAdvancedPacRules(parent) {

    const disclosure = createDetails(
        parent,
        'advanced-routing',
        t('optionsAdvancedPacRules'),
    );
    appendText(
        disclosure.content,
        'p',
        t('optionsAdvancedPacRulesHint'),
        'status-banner warning',
    );
    const form = append(disclosure.content, 'form');
    form.onsubmit = (event) => event.preventDefault();
    const pacMods = state.snapshot.state.pacMods;
    const whitelist = append(form, 'fieldset', 'editor-panel');
    appendText(whitelist, 'legend', t('optionsWhitelist'), 'item-title');
    appendText(
        whitelist,
        'p',
        t('optionsWhitelistHelpNew'),
        'section-description',
    );
    const items = (pacMods.whitelist || []).map((entry) =>
      Object.assign({}, entry, {originalPattern: entry.pattern}));
    const search = appendField(whitelist, 'search', 'whitelist.filter',
        t('optionsFilterSiteRules'), '', {placeholder: 'example.com'});
    const rows = append(whitelist, 'div', 'pattern-rows');
    const page = window.rcbSiteRuleList.pager(rows, {
      t, items, search,
      matches: (entry, query) => [entry.pattern, entry.note || '']
          .join(' ').toLowerCase().includes(query),
      render: (entry, index) => {
        renderPatternRow(rows, entry, (next) => {
          if (next) items[index] = Object.assign(next, {originalPattern: entry.originalPattern});
          else {
            items.splice(index, 1);
            page.filter();
            markDraftDirty(form);
          }
        });
      },
      rendered() {
        search.parentNode.hidden = items.length <= window.rcbSiteRuleList.PAGE_SIZE &&
          !search.value;
        if (!items.length) {
          appendText(rows, 'p', t('optionsNoWhitelistRules'), 'empty-state pattern-empty-state');
        }
      },
    });
    const add = createButton(whitelist, t('optionsAddWhitelistRow'));
    add.onclick = () => {
      items.push({pattern: '', enabled: true, note: ''});
      page.reveal(items.length - 1);
      markDraftDirty(form);
      const inputs = rows.querySelectorAll('[name="whitelist.pattern"]');
      inputs[inputs.length - 1].focus();
    };
    const policy = append(form, 'fieldset', 'editor-panel');
    appendText(policy, 'legend', t('optionsDirectPolicy'), 'item-title');
    appendCheckbox(
        policy,
        'replaceDirectWithProxy',
        t('optionsReplaceDirectWithProxy'),
        pacMods.replaceDirectWithProxy === true,
        t('optionsReplaceDirectWarningNew'),
    );
    appendCheckbox(
        policy,
        'noDirect',
        t('optionsRemoveDirectFallbacks'),
        pacMods.noDirect === true,
        t('optionsNoDirectWarningNew'),
    );
    const actions = append(form, 'div', 'split-actions');
    const save = createButton(
        actions,
        t('optionsSaveAdvancedPacRules'),
        'primary',
        t('optionsSaving'),
    );
    // A paged form must save its entire model, including off-screen edits.
    form.readDraft = () => ({
      whitelist: items.slice(),
      replaceDirectWithProxy: getChecked(form, 'replaceDirectWithProxy'),
      noDirect: getChecked(form, 'noDirect'),
    });
    form.restoreDraft = (values) => {
      items.length = 0;
      for (const entry of values.whitelist) items.push(entry);
      page.filter();
      for (const key of ['replaceDirectWithProxy', 'noDirect']) {
        form.querySelector(`[name="${key}"]`).checked = values[key];
      }
    };
    save.onclick = () => saveAdvancedRules(form, pacMods, save, page);
    const discard = createButton(
        actions,
        t('optionsDiscardAllChanges'),
        'quiet',
    );
    discard.onclick = () => confirmDiscardAll();
    bindDraftForm(form, 'advanced-routing', {usesPacMods: true, save});
    renderDraftConflict(form, 'advanced-routing');

  }

  function renderPatternRow(parent, entry, update) {

    const row = append(parent, 'div', 'rule-row');
    appendCheckbox(
        row,
        'whitelist.enabled',
        t('optionsEnabled'),
        entry.enabled !== false,
        '',
        'full',
    );
    appendField(
        row,
        'text',
        'whitelist.pattern',
        t('optionsPattern'),
        entry.pattern || '',
        {required: true, full: true},
    );
    appendField(
        row,
        'text',
        'whitelist.note',
        t('optionsNote'),
        entry.note || '',
        {full: true},
    );
    const remove = createButton(
        row,
        t('optionsRemove'),
        'danger quiet row-remove',
    );
    const change = () => update({
      pattern: getValue(row, 'whitelist.pattern'),
      enabled: getChecked(row, 'whitelist.enabled'),
      note: getValue(row, 'whitelist.note'),
    });
    row.addEventListener('input', change);
    row.addEventListener('change', change);
    remove.onclick = () => update(null);

  }

  async function saveAdvancedRules(form, originalPacMods, button, page) {

    clearValidation(form);
    const edited = form.readDraft();
    const normalize = ({originalPattern, pattern, enabled, note}) => {
      if (!pattern.trim()) return null;
      if (pattern === originalPattern) return {pattern, enabled, note};
      try {
        return {pattern: window.rucbConfigurationTransfer.rulePattern(pattern), enabled, note};
      } catch (_error) {
        return null;
      }
    };
    const whitelist = edited.whitelist.map(normalize);
    const invalid = whitelist.indexOf(null);
    if (invalid >= 0) {
      page.reveal(invalid);
      const input = form.querySelectorAll('[name="whitelist.pattern"]')[
          invalid % window.rcbSiteRuleList.PAGE_SIZE];
      showFieldError(input, t(edited.whitelist[invalid].pattern.trim() ?
        'optionsEnterValidSite' : 'optionsPatternRequired'));
      input.focus();
      setMessage(t('optionsValidationFailed'), 'error');
      return;
    }
    const pacMods = Object.assign({}, clone(originalPacMods), edited, {whitelist});
    const result = await savePacMods(
        'advanced-routing',
        button,
        pacMods,
        () => saveAdvancedRules(form, originalPacMods, button, page),
    );
    if (result) {
      markDraftClean('advanced-routing', form);
      await readSaved({
        message: t('optionsAdvancedRulesSavedApplyRequired'),
        tone: 'success',
      });
    }

  }

  function renderNotificationSettings(parent) {

    const disclosure = createDetails(
        parent,
        'notifications',
        t('optionsNotifications'),
    );
    const form = append(disclosure.content, 'form');
    form.onsubmit = (event) => event.preventDefault();
    const prefs = state.snapshot.state.notificationPrefs || {};
    appendCheckbox(
        form,
        'notification.pacError',
        t('optionsNotifyPacError'),
        prefs.pacError === true,
        '',
    );
    appendCheckbox(
        form,
        'notification.extError',
        t('optionsNotifyExtensionError'),
        prefs.extError === true,
        '',
    );
    appendCheckbox(
        form,
        'notification.noControl',
        t('optionsNotifyNoControl'),
        prefs.noControl === true,
        '',
    );
    const save = createButton(
        form,
        t('optionsSaveNotifications'),
        'primary',
        t('optionsSaving'),
    );
    save.onclick = () => saveNotifications(form, save);
    bindDraftForm(form, 'notifications', {save});

  }

  async function saveNotifications(form, button) {

    const result = await runOperation(
        'notifications:save',
        button,
        () => rpc.callBackground('setNotificationPrefs', {
          prefs: {
            pacError: getChecked(form, 'notification.pacError'),
            extError: getChecked(form, 'notification.extError'),
            noControl: getChecked(form, 'notification.noControl'),
          },
        }),
        {
          draftKey: 'notifications',
          retry: () => saveNotifications(form, button),
        },
    );
    if (result) {
      markDraftClean('notifications', form);
      await refresh({
        message: t('optionsNotificationPrefsSaved'),
        tone: 'success',
      });
    }

  }

  function renderExpertOperations(parent) {

    const disclosure = createDetails(
        parent,
        'expert-operations',
        t('optionsExpertOperations'),
    );
    appendText(
        disclosure.content,
        'p',
        t('optionsExpertOperationsHelp'),
        'status-banner warning',
    );
    const actions = append(disclosure.content, 'div', 'action-row');
    const download = createButton(
        actions,
        t('optionsDownloadPac'),
        '',
        t('optionsDownloading'),
    );
    const savedSourceId = state.snapshot.savedSourceId;
    download.onclick = () => runExpertOperation(
        'expert:download',
        download,
        'downloadPac',
        t('optionsRoutingRulesDownloaded'),
        savedSourceId,
    );
    const cook = createButton(
        actions,
        t('optionsRebuildRoutingRules'),
        '',
        t('optionsCooking'),
    );
    cook.onclick = () => runExpertOperation(
        'expert:cook',
        cook,
        'cookPac',
        t('optionsRoutingRulesRebuilt'),
        savedSourceId,
    );
    const apply = createButton(
        actions,
        t('optionsActivatePreparedRules'),
        '',
        t('optionsApplying'),
    );
    apply.onclick = () => runExpertOperation(
        'expert:apply',
        apply,
        'applyCookedPac',
        t('optionsPreparedRulesActivated'),
        savedSourceId,
    );

  }

  async function runExpertOperation(key, button, method, message, savedSourceId) {

    const changed = () => savedSourceId !== state.snapshot.savedSourceId;
    if (changed()) {
      setMessage(t('providerTargetChanged'), 'warning');
      return;
    }
    const params = savedSourceId !== undefined ? {expectedSourceId: savedSourceId} : {};
    const result = await runOperation(
        key,
        button,
        () => rpc.callBackground(method, params),
        {
          context: 'apply',
          retry: () => runExpertOperation(key, button, method, message, savedSourceId),
        },
    );
    const mismatch = state.lastErrorCode === 'PROVIDER_TARGET_CHANGED';
    if (!await refresh()) return;
    if (mismatch || changed()) {
      setMessage(t('providerTargetChanged'), 'warning');
      return;
    }
    if (result) setMessage(message, 'success');
    if (state.message) state.message.savedSourceId = savedSourceId;

  }

  function renderAboutSection(parent) {

    const section = createPageSection(
        parent,
        'about',
        'optionsAbout',
        'optionsAboutDescription',
    );
    const card = append(section, 'div', 'settings-card ui-card compact');
    const manifest = chrome.runtime.getManifest();
    const details = append(card, 'dl', 'technical-list');
    appendDefinition(
        details,
        t('optionsVersion'),
        manifest.version_name || manifest.version,
    );
    appendDefinition(
        details,
        t('optionsReleaseChannel'),
        t('optionsLimitedBeta'),
    );
    const links = append(card, 'ul', 'about-links');
    [
      [
        'optionsGitHubRepository',
        'https://github.com/aVitomin/runet-censorship-bypass-revived',
      ],
      [
        'optionsWhatsNew',
        'https://github.com/aVitomin/runet-censorship-bypass-revived/releases',
      ],
      [
        'optionsSupportLink',
        transferUi.supportPage(document.documentElement.lang),
      ],
      [
        'optionsReportIssue',
        'https://github.com/aVitomin/runet-censorship-bypass-revived/issues/new/choose',
      ],
      [
        'optionsLicense',
        'https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/LICENSE',
      ],
      [
        'optionsUpstreamProject',
        'https://github.com/anticensority/runet-censorship-bypass',
      ],
    ].forEach(([labelKey, href]) => {
      const item = append(links, 'li');
      const link = appendText(item, 'a', t(labelKey));
      link.href = href;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
    });

  }

  function revealConfigurationActions() {

    const bar = root.querySelector('#global-action-bar');
    if (bar && !bar.hidden && bar.scrollIntoView) bar.scrollIntoView({block: 'nearest'});

  }

  function renderGlobalActionBar(parent) {

    const bar = append(parent, 'aside', 'global-action-bar');
    bar.id = 'global-action-bar';
    bar.setAttribute('aria-label', t('optionsConfigurationActions'));

  }

  function renderGlobalActionBarContents(bar) {

    bar.hidden = false;
    const dirty = getDirtyDrafts();
    if (!dirty.length && state.activeSection === 'overview' && ifShowInitialSetup()) {
      bar.hidden = true;
      return;
    }
    const conflicts = dirty.filter((entry) => entry[1].conflict);
    const view = deriveControlView();
    const configuration = state.snapshot.configuration || {};
    const copy = append(bar, 'div', 'global-action-copy');
    copy.setAttribute('role', 'status');
    const buttons = append(bar, 'div', 'global-action-buttons');
    if (conflicts.length) {
      appendText(copy, 'strong', t('optionsConflictTitle'));
      appendText(copy, 'span', t('optionsConflictActionHelp'));
      const review = createButton(
          buttons,
          t('optionsReviewConflict'),
          'primary',
      );
      review.onclick = () => navigateTo(getSectionForDraft(conflicts[0][0]));
      const discard = createButton(
          buttons,
          t('optionsDiscardAllChanges'),
          'danger quiet',
      );
      discard.onclick = () => confirmDiscardAll();
      const apply = createButton(buttons, t('unifiedApply'));
      apply.disabled = true;
      apply.title = t('unifiedSaveFirst');
      return;
    }
    if (dirty.length) {
      appendText(
          copy,
          'strong',
          formatCount(
              dirty.length,
              'optionsOneUnsavedDraft',
              'optionsManyUnsavedDrafts',
          ),
      );
      appendText(copy, 'span', t('optionsSaveSectionBeforeApply'));
      const current = dirty.find(([key]) => getSectionForDraft(key) === state.activeSection) ||
        dirty[0];
      const form = Array.from(root.querySelectorAll('form[data-draft-key]'))
          .find((entry) => entry.dataset.draftKey === current[0]);
      if (form && form.saveDraft) {
        const save = createButton(buttons, t('unifiedSaveSection'), 'primary');
        save.disabled = state.pending.size > 0;
        save.onclick = () => form.saveDraft.onclick();
      }
      const review = createButton(
          buttons,
          t('optionsReviewChanges'),
          'primary',
      );
      review.onclick = () => navigateTo(getSectionForDraft(dirty[0][0]));
      const discard = createButton(
          buttons,
          t('optionsDiscardAllChanges'),
          'danger quiet',
      );
      discard.onclick = () => confirmDiscardAll();
      const apply = createButton(buttons, t('unifiedApply'));
      apply.disabled = true;
      apply.title = t('unifiedSaveFirst');
      return;
    }
    if (state.readFailed) {
      appendText(copy, 'strong', t('unifiedUnproven'));
      createButton(buttons, t('optionsCheckAgain')).onclick = () => refresh();
      return;
    }
    if (view.external) {
      appendText(copy, 'strong', view.title);
      appendText(
          copy,
          'span',
          t(view.clearDeferred ?
            'popupControlExternalClearedHelp' :
            'optionsExternalActionHelp'),
      );
      if (view.clearAvailable) {
        const clear = createButton(
            buttons,
            t('popupTurnOffProxy'),
            '',
            t('popupClearing'),
        );
        clear.onclick = () => clearConfiguration(clear);
      }
      const refreshButton = createButton(
          buttons,
          t('optionsCheckAgain'),
          '',
          t('optionsLoading'),
      );
      refreshButton.onclick = () => refresh({restoreFocus: false});
      return;
    }
    if (view.busy || state.pending.has('configuration:apply') ||
        state.pending.has('configuration:clear')) {
      appendText(copy, 'strong', t('unifiedApplying'));
      appendText(copy, 'span', t(configuration.active ? 'unifiedPreparing' : 'optionsOperationInProgressHelp'));
      const busy = createButton(
          buttons,
          view.kind === 'clearing' ?
            t('popupControlClearing') :
            t('popupControlApplying'),
          'primary',
      );
      busy.disabled = true;
      busy.setAttribute('aria-busy', 'true');
      return;
    }
    const provider = getSelectedProvider();
    const current = configuration.active && !configuration.pending;
    // Outside setup, only show prerequisites that would actually prevent Apply.
    const requirement = provider && !current && getSetupProxyRequirement(provider.key, false);
    if (!provider || provider.enabled === false) {
      appendText(copy, 'strong', t('optionsChooseSourceTitle'));
      appendText(copy, 'span', t('optionsChooseSourceBeforeApply'));
      const choose = createButton(buttons, t('optionsGoToRoutingSources'), 'primary');
      choose.onclick = () => navigateTo('routing-sources');
    } else if (current) {
      appendText(copy, 'strong', t('unifiedActive'));
      appendText(copy, 'span', t('optionsTurnOffKeepsSettings'));
    } else if (requirement) {
      appendText(copy, 'strong', t(configuration.blocked ? 'unifiedBlocked' :
        configuration.active ? 'unifiedPending' : 'unifiedInactive'));
      const help = appendText(copy, 'span', getSetupReviewStatus(provider, view, requirement));
      help.id = 'proxy-requirement-help';
      configureProxyAction(buttons, requirement).setAttribute('aria-describedby', help.id);
    } else {
      appendText(copy, 'strong', t(configuration.blocked ? 'unifiedBlocked' :
        configuration.active ? 'unifiedPending' : 'unifiedInactive'));
      appendText(copy, 'span', t(configuration.blocked ? 'unifiedUnproven' :
        configuration.active ? 'unifiedSavedActive' : 'optionsApplyWorkflowHelp'));
      for (const category of configuration.pendingCategories || []) {
        appendText(copy, 'span', t(`unifiedCategory_${category}`));
      }
      const apply = createButton(buttons,
          t(configuration.active || configuration.blocked ? 'unifiedApply' : 'unifiedApplyOn'),
          'primary', t('optionsApplyingConfiguration'));
      apply.disabled = Boolean(state.readback);
      if (state.readback) {
        apply.setAttribute('aria-busy', 'true');
        apply.textContent = t('optionsReadSaved');
      }
      apply.onclick = () => applyConfiguration(apply);
    }
    if (view.controlsPac || current) {
      const clear = createButton(buttons, t('popupTurnOffProxy'),
          current ? '' : 'quiet', t('popupClearing'));
      clear.onclick = () => clearConfiguration(clear);
    }

  }

  function getSectionForDraft(key) {

    if (key.startsWith('provider:')) {
      return 'routing-sources';
    }
    if (key.startsWith('site-rule:')) {
      return 'site-rules';
    }
    if (key === 'proxy-methods') {
      return 'proxy-methods';
    }
    if (key === 'updates') {
      return 'maintenance';
    }
    return 'advanced';

  }

  function confirmDiscardAll() {

    if (!hasDirtyDrafts()) {
      return;
    }
    if (window.confirm(t('optionsConfirmDiscardAll'))) {
      discardAllDrafts();
    }

  }

  async function applyConfiguration(button, fromSetup = false) {

    if (state.readback || state.readFailed) return;
    if (hasDirtyDrafts()) {
      setMessage(t('optionsSaveSectionBeforeApply'), 'warning');
      return;
    }
    const configuration = state.snapshot.configuration;
    const requestedRevision = savedRevision();
    const previousDownload = state.snapshot.state.pacDownload;
    const result = await runOperation(
        'configuration:apply',
        button,
        () => rpc.callBackground('applySavedConfiguration', {
          expectedRevision: requestedRevision,
          expectedEffectiveId: configuration && configuration.effectiveId || null,
        }),
        {
          context: 'apply',
          retry: fromSetup ? null : () => applyConfiguration(button),
        },
    );
    if (result) {
      await refresh({appliedRevision: requestedRevision, fromSetup});
      if (fromSetup && state.activeSection === 'overview' && ifShowInitialSetup()) focusSetup();
    } else {
      if (!await refresh()) return;
      const download = state.snapshot.state.pacDownload;
      if (fromSetup && state.lastErrorCode === 'APPLY_FAILED' &&
          download && download.providerKey === 'Антизапрет' && download.status === 'error' &&
          download.finishedAt !== (previousDownload && previousDownload.finishedAt) &&
          download.error && ['PAC_DOWNLOAD_FAILED', 'PAC_TIMEOUT'].includes(download.error.code)) {
        state.lastErrorCode = download.error.code;
        updateDraftPresentation();
      }
      const current = state.snapshot.configuration;
      if (state.lastErrorCode === 'SAVED_REVISION_CHANGED' || state.lastErrorCode === 'PAC_APPLY_STALE') {
        setMessage(t('unifiedConflict'), 'warning');
      } else if (current && current.blocked) {
        setMessage(t(deriveControlView().external ? 'unifiedControlLost' : 'unifiedUnproven'), 'warning');
      } else if (configuration && current && configuration.active && current.active &&
          !current.applying && configuration.effectiveId &&
          configuration.effectiveId === current.effectiveId) {
        const addDetail = state.lastErrorCode === 'CREDENTIALS_REQUIRED' ||
          window.rucbRoutingDataStatus.issueKey(state.lastErrorCode) ||
          String(state.lastErrorCode).startsWith('ANTIZAPRET_LOCAL_');
        setMessage(t('unifiedApplyFailed') + (addDetail ?
          ` ${getSafeError({code: state.lastErrorCode}, 'apply')}` : ''), 'warning');
        state.message.effectiveId = current.effectiveId;
      }
    }

  }

  async function clearConfiguration(button) {

    const result = await runOperation(
        'configuration:clear',
        button,
        () => rpc.callBackground('clearProxy', {}),
        {
          context: 'apply',
          retry: () => clearConfiguration(button),
        },
    );
    if (result) {
      await refresh({
        message: t(result.cleanupStatus === 'deferred' ?
          'popupProxyClearDeferred' :
          'optionsConfigurationTurnedOff'),
        tone: 'success',
      });
    }

  }

  function updateDraftPresentation() {

    const dirty = getDirtyDrafts();
    root.querySelectorAll('form[data-draft-key]').forEach((form) => {
      const draft = state.drafts.get(form.dataset.draftKey);
      form.dataset.dirty = draft && draft.dirty ? 'true' : 'false';
      form.dataset.conflict = draft && draft.conflict ? 'true' : 'false';
      if (form.dataset.draftKey === 'proxy-methods') {
        const pending = form.querySelector('[data-proxy-draft-status]');
        if (pending) {
          pending.hidden = !(draft && draft.dirty);
        }
      }
    });
    const bar = root.querySelector('#global-action-bar');
    if (bar && state.snapshot) {
      bar.replaceChildren();
      renderGlobalActionBarContents(bar);
    }
    const setupStatus = root.querySelector('[data-setup-apply-status]');
    if (setupStatus && state.snapshot) {
      const {provider} = getSetupReview();
      setupStatus.textContent = getSetupReviewStatus(
          provider,
          deriveControlView(),
          setupStatus.dataset.setupApplyStatus,
      );
    }
    const setupApply = root.querySelector('[data-setup-apply-action]');
    if (setupApply) {
      setupApply.disabled = hasDirtyDrafts() || state.pending.size > 0 || Boolean(state.readback);
    }
    const live = root.querySelector('.ui-sr-only[aria-live="polite"]');
    if (live) {
      const message = dirty.length ? formatCount(
          dirty.length,
          'optionsOneUnsavedDraft',
          'optionsManyUnsavedDrafts',
      ) : '';
      if (live.textContent !== message) {
        live.textContent = message;
      }
    }

  }

  installGlobalListeners();
  renderLoading();
  refresh({restoreFocus: false});

})();
