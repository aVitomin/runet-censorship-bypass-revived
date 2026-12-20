'use strict';

(function(root) {
  const GROUP_TYPES = {
    media: ['media'],
    content: ['script', 'xmlhttprequest', 'sub_frame'],
    image: ['image'],
    other: ['stylesheet', 'other'],
  };

  async function openConnections(api, section) {
    const page = api.runtime.getURL('pages/options/index.html');
    // Look only at RCB's own tabs in this window. A hash change preserves the
    // existing form, including edits that have not been saved yet.
    try {
      const current = await api.tabs.getCurrent();
      const options = api.extension.getViews({type: 'tab', windowId: current.windowId})
          .find((view) => view.location.href.split('#')[0] === page);
      if (options) {
        const tab = await (options.browser || options.chrome).tabs.getCurrent();
        if (tab && !tab.incognito && tab.windowId === current.windowId &&
            options.location.href.split('#')[0] === page) {
          options.location.hash = section;
          await api.tabs.update(tab.id, {active: true});
          return;
        }
      }
    } catch (_error) {
      // The matching tab can close before activation. Open the same section anew.
    }
    await api.tabs.create({url: page + '#' + section});
  }

  function mount({browserApi, connectionsSection, adapter, translate: t, document: doc = document,
    window: win = window}) {
    const Core = root.rucbSiteResources;
    const container = doc.getElementById('resources-root');
    const tabId = /^#[0-9]+$/u.test(win.location.hash) ? Number(win.location.hash.slice(1)) : -1;
    let host = '';
    let capture = null;
    let snapshot = null;
    let busy = false;
    let listening = false;
    let lastPhase = '';
    let noticeKey = '';
    let savedForTarget = false;
    const selection = new Set();
    const hiddenHosts = new Set();
    const visibleSelection = () => Array.from(selection).filter((item) => !hiddenHosts.has(item));
    let filterButton = null;
    let typeFilter = null;
    let errorsOnly = false;
    let category = 'all';
    let selectionStatus = null;
    const append = (parent, tag, text = '', className = '') => {
      const node = doc.createElement(tag);
      node.textContent = text;
      if (className) node.className = className;
      parent.appendChild(node);
      return node;
    };
    container.replaceChildren();
    const header = append(container, 'header', '', 'resource-header');
    const brand = append(header, 'p', 'RCB', 'resource-brand');
    append(brand, 'span', ' Revived', 'brand-edition');
    const subtitle = append(brand, 'span', t('brandFullName'), 'brand-subtitle');
    const title = append(header, 'h1', t('resourcesTitle'));
    title.tabIndex = -1;
    doc.title = title.textContent + ' · RCB';
    const target = append(header, 'p', '', 'resource-target');
    const intro = append(header, 'p', t('resourcesIntro'), 'resource-intro');
    const privacySummary = append(header, 'p', t('resourcesPrivacySummary'), 'resource-note');
    const prerequisite = append(container, 'p', '', 'resource-feedback resource-feedback--warning');
    prerequisite.id = 'proxy-prerequisite';
    const controls = append(container, 'div', '', 'resource-actions');
    const status = append(container, 'p', '', 'resource-status');
    status.setAttribute('role', 'status');
    const results = append(container, 'section', '', 'resource-results');
    const notice = append(container, 'p', '', 'resource-feedback');
    notice.setAttribute('role', 'status');
    const resultActions = append(container, 'div', '', 'resource-actions resource-result-actions');
    const privacyDetails = append(container, 'details', '', 'resource-privacy');
    const privacyHeading = append(privacyDetails, 'summary', t('resourcesDetails'));
    const privacy = append(privacyDetails, 'p', t('resourcesPrivacy'), 'resource-note');
    const button = (parent, text, action) => {
      const node = append(parent, 'button', text);
      node.type = 'button';
      node.addEventListener('click', action);
      return node;
    };
    const start = button(controls, t('resourcesStart'), startCapture);
    const stop = button(controls, t('resourcesStop'), () => finish());
    const reload = button(controls, t('resourcesReload'), async () => {
      message(savedForTarget ? 'resourcesSaved' : '', 'success');
      if (!await keepTarget()) return;
      try {
        await browserApi.tabs.reload(tabId);
      } catch (_error) {
        if (host) message('resourcesReloadFailed');
      }
    });
    const settings = button(controls, t('resourcesSettings'), async () => {
      if (snapshot && !snapshot.canProxy) {
        try {
          await openConnections(browserApi, connectionsSection);
          return;
        } catch (_error) {
          // Keep the browser's built-in settings entry point if tab creation fails.
        }
      }
      await browserApi.runtime.openOptionsPage();
    });
    settings.setAttribute('aria-describedby', prerequisite.id);
    const clear = button(resultActions, t('resourcesClear'), () => discard('CLEARED'));
    let saveButton = null;

    function message(key, tone = 'error') {
      noticeKey = key;
      notice.className = key ? `resource-feedback resource-feedback--${tone}` : 'resource-feedback';
      notice.textContent = key ? t(key) : '';
    }

    function showStatus(key, values, tone = '') {
      const text = t(key, values);
      if (status.textContent !== text) status.textContent = text;
      status.className = tone ? `resource-status resource-status--${tone}` : 'resource-status';
    }

    function ownsFocus(node) {
      return [start, stop, reload, clear, settings].includes(node) || results.contains(node);
    }

    function restoreFocus(previous, next) {
      if (doc.activeElement === previous || doc.activeElement === doc.body) {
        (next.disabled || next.hidden ? title : next).focus();
      }
    }

    function resetResults(keepFilter = false) {
      if (!keepFilter) {
        errorsOnly = false;
        category = 'all';
      }
      snapshot = null;
      prerequisite.textContent = '';
      selection.clear();
      hiddenHosts.clear();
      filterButton = null;
      typeFilter = null;
      selectionStatus = null;
      results.replaceChildren();
      saveButton = null;
    }

    function unlisten() {
      if (!listening) return;
      for (const [event, callback] of listeners) event.removeListener(callback);
      listening = false;
    }

    const receive = (kind) => (details) => {
      if (!capture) return;
      capture.observe(kind, details);
      const {phase, reason} = capture.snapshot();
      if (phase === 'CLEARED') discard(reason);
      else if (phase === 'STOPPED') unlisten();
    };
    const listeners = [
      [browserApi.webRequest.onBeforeRequest, receive('START')],
      [browserApi.webRequest.onBeforeRedirect, receive('REDIRECT')],
      [browserApi.webRequest.onCompleted, receive('DONE')],
      [browserApi.webRequest.onErrorOccurred, receive('ERROR')],
    ];

    async function readTargetHost() {
      try {
        const tab = await browserApi.tabs.get(tabId);
        if (browserApi.extension && browserApi.extension.inIncognitoContext ||
            !tab || tab.incognito !== false) return '';
        return Core.hostFromUrl(tab.url);
      } catch (_error) {
        return '';
      }
    }

    async function keepTarget() {
      const currentHost = await readTargetHost();
      if (host && currentHost === host) return true;
      if (host) discard(currentHost ? 'SITE_CHANGED' : 'NAVIGATED');
      return false;
    }

    function updateControls() {
      const view = capture && capture.snapshot();
      const phase = view && view.phase;
      const active = phase === 'CAPTURING';
      const retry = phase === 'STOPPED' && ['resourcesReadFailed', 'resourcesSaveFailed'].includes(noticeKey);
      intro.hidden = !host || active || phase === 'STOPPED';
      privacySummary.hidden = intro.hidden;
      start.hidden = !host || active;
      stop.hidden = !active && !(phase === 'STOPPED' && view.rows.length);
      stop.textContent = t(!active && !retry && phase === 'STOPPED' ? 'resourcesReviewAgain' : 'resourcesStop');
      reload.hidden = !active && !savedForTarget;
      clear.hidden = !capture || phase === 'CLEARED';
      resultActions.hidden = clear.hidden;
      start.disabled = busy || active || !host;
      stop.disabled = busy || stop.hidden;
      reload.disabled = busy || reload.hidden;
      clear.disabled = busy || clear.hidden;
      settings.disabled = busy;
      if (filterButton) filterButton.disabled = busy;
      if (typeFilter) typeFilter.disabled = busy;
      if (saveButton) {
        const visibleCount = visibleSelection().length;
        saveButton.disabled = busy || !snapshot || !snapshot.canProxy || !visibleCount;
        const text = selection.size ? t('resourcesVisibleSelection', [String(visibleCount),
          String(selection.size)]) : '';
        if (selectionStatus.textContent !== text) selectionStatus.textContent = text;
      }
      const needsConnection = snapshot && !snapshot.canProxy;
      settings.textContent = t(needsConnection ? 'resourcesOpenConnections' : 'resourcesSettings');
      if (controls.children[0] !== (needsConnection ? settings : start)) {
        // Keep keyboard order aligned with the next step without replacing the results.
        if (needsConnection) controls.replaceChildren(settings, stop, start, reload);
        else controls.replaceChildren(start, stop, reload, settings);
      }
      const needsSettings = needsConnection || noticeKey === 'resourcesSaved';
      const primary = active || retry ? stop : needsSettings ? settings : saveButton || start;
      for (const control of [start, stop, reload, settings, clear, saveButton]) {
        if (!control) continue;
        if (control === primary) control.className = 'resource-primary';
        else control.className = control === settings || control === clear || control === stop ? 'resource-quiet' : '';
      }
    }

    async function startCapture() {
      if (busy) return;
      const previous = doc.activeElement;
      busy = true;
      message('');
      updateControls();
      try {
        if (!await keepTarget()) return;
        unlisten();
        if (capture) capture.clear();
        capture = Core.createCapture({tabId, host});
        savedForTarget = false;
        resetResults();
        listening = true;
        for (const [event, callback] of listeners) {
          event.addListener(callback, {urls: ['http://*/*', 'https://*/*'], tabId});
        }
        lastPhase = 'CAPTURING';
        showStatus('resourcesCapturing', ['0'], 'active');
      } catch (_error) {
        unlisten();
        if (capture) capture.clear();
        message('resourcesUnavailable');
      } finally {
        busy = false;
        updateControls();
        if (previous === start) restoreFocus(previous, reload.disabled ? start : reload);
      }
    }

    function discard(reason) {
      const previous = doc.activeElement;
      const restore = ownsFocus(previous);
      if (capture) capture.clear(reason);
      unlisten();
      savedForTarget = false;
      resetResults();
      lastPhase = 'CLEARED';
      const messages = {SITE_CHANGED: 'resourcesDifferentSite', NAVIGATED: 'resourcesNavigated',
        EXPIRED: 'resourcesExpired', CLEARED: 'resourcesCleared'};
      showStatus(messages[reason]);
      message('');
      if (reason === 'SITE_CHANGED' || reason === 'NAVIGATED') {
        host = '';
        target.textContent = '';
      }
      updateControls();
      if (restore) restoreFocus(previous, previous === settings ? settings : start);
    }

    async function finish() {
      if (!capture || busy) return;
      const current = capture;
      const previous = doc.activeElement;
      const restore = ownsFocus(previous);
      let next = stop;
      current.stop();
      unlisten();
      lastPhase = 'STOPPED';
      busy = true;
      // Re-read settings for the same stopped capture. Never carry selections over.
      resetResults(true);
      message('');
      updateControls();
      try {
        if (!await keepTarget() || capture !== current) return;
        const view = current.snapshot();
        if (view.phase !== 'STOPPED') return;
        const statusKey = view.reason === 'LIMIT' ? 'resourcesLimited' :
          view.reason === 'TIME' ? 'resourcesTimedOut' : 'resourcesStopped';
        showStatus(statusKey, [String(view.rows.length)], view.reason === 'LIMIT' ? 'warning' : '');
        const saved = view.rows.length ? await adapter.read() : null;
        if (current.snapshot().phase !== 'STOPPED' || !host) return;
        snapshot = saved;
        next = renderResults(view);
      } catch (_error) {
        if (current.snapshot().phase === 'STOPPED') {
          status.textContent = '';
          message('resourcesReadFailed');
        }
      } finally {
        busy = false;
        updateControls();
        if (restore) restoreFocus(previous, previous === settings || previous === clear ? previous : next);
      }
    }

    function renderResults(view) {
      const heading = append(results, 'h2', t('resourcesResults'));
      heading.tabIndex = -1;
      if (view.pageIncomplete) {
        append(results, 'h3', t('resourcesMainDocument'), 'resource-main-document');
        append(results, 'p', t('resourcesPageIncomplete'), 'resource-feedback resource-feedback--warning');
      }
      if (!view.rows.length) {
        if (!view.pageIncomplete) append(results, 'p', t('resourcesEmpty'), 'resource-note');
        return heading;
      }
      if (!snapshot.canProxy) {
        prerequisite.textContent = t('resourcesProxyRequired');
        heading.setAttribute('aria-describedby', prerequisite.id);
      }
      const groups = Object.keys(GROUP_TYPES).filter((group) =>
        view.rows.some((row) => row.types.some((type) => GROUP_TYPES[group].includes(type))));
      const filterByError = view.rows.some((row) => row.failures > 0) &&
        view.rows.some((row) => row.types.some((type) => !row.failedTypes.includes(type)));
      const renderedRows = [];
      let filterStatus;
      let loginHint;
      function applyFilters() {
        hiddenHosts.clear();
        for (const {row, element} of renderedRows) {
          const types = errorsOnly ? row.failedTypes : row.types;
          element.hidden = category === 'all' ? !types.length :
            !types.some((type) => GROUP_TYPES[category].includes(type));
          if (element.hidden) hiddenHosts.add(row.host);
        }
        if (filterButton) filterButton.setAttribute('aria-pressed', String(errorsOnly));
        if (filterStatus) {
          const visible = view.rows.length - hiddenHosts.size;
          filterStatus.textContent = errorsOnly || category !== 'all' ?
            t('resourcesFiltered', [String(visible), String(view.rows.length)]) : '';
        }
        if (loginHint) loginHint.hidden = groups.length > 1 && category !== 'content';
        updateControls();
      }
      if (!filterByError) errorsOnly = false;
      if (groups.length < 2 || !groups.includes(category)) category = 'all';
      if (groups.length > 1 || filterByError) {
        const tools = append(results, 'div', '', 'resource-filter');
        if (groups.length > 1) {
          const label = append(tools, 'label', '', 'resource-category');
          append(label, 'span', t('resourcesTypeFilter'));
          typeFilter = append(label, 'select');
          typeFilter.setAttribute('aria-controls', 'resource-table');
          for (const group of ['all'].concat(groups)) {
            append(typeFilter, 'option', t(`resourcesGroup_${group}`)).value = group;
          }
          typeFilter.value = category;
          typeFilter.addEventListener('change', () => {
            if (busy) return;
            category = typeFilter.value;
            applyFilters();
          });
        }
        if (filterByError) {
          filterButton = button(tools, t('resourcesOnlyErrors'), () => {
            if (busy) return;
            errorsOnly = !errorsOnly;
            applyFilters();
          });
          filterButton.setAttribute('aria-controls', 'resource-table');
        }
        filterStatus = append(results, 'p', '', 'resource-note resource-filter-status');
        filterStatus.setAttribute('role', 'status');
      }
      if (groups.includes('content')) {
        loginHint = append(results, 'p', t('resourcesLoginHint'), 'resource-note resource-filter-status');
      }
      const table = append(results, 'table', '', 'resource-table');
      table.id = 'resource-table';
      const columns = append(append(table, 'thead'), 'tr');
      append(columns, 'th', t('resourcesDomainColumn')).setAttribute('scope', 'col');
      for (const key of ['resourcesRequestsColumn', 'resourcesFailuresColumn']) {
        append(columns, 'th', t(key), 'resource-number').setAttribute('scope', 'col');
      }
      const body = append(table, 'tbody');
      let selectable = false;
      for (const row of view.rows) {
        const match = Core.ruleMatch(row.host, snapshot.rules);
        const canSelect = !match && snapshot.canProxy;
        const tr = append(body, 'tr', '', 'resource-row');
        renderedRows.push({row, element: tr});
        const cell = append(tr, 'td');
        const domain = append(cell, canSelect ? 'label' : 'div', '', 'resource-domain');
        if (canSelect) {
          selectable = true;
          const checkbox = append(domain, 'input');
          checkbox.type = 'checkbox';
          checkbox.addEventListener('change', () => {
            if (checkbox.checked) selection.add(row.host);
            else selection.delete(row.host);
            updateControls();
          });
        }
        const detail = append(domain, 'span');
        append(detail, 'strong', row.host);
        append(detail, 'small', row.types.map((type) => t(`resourcesType_${type}`)).join(' · '));
        if (row.failedTypes.length) {
          append(detail, 'small', t('resourcesFailedTypes',
              [row.failedTypes.map((type) => t(`resourcesType_${type}`)).join(', ')]), 'resource-failures');
        }
        if (match) {
          const mode = t(`resourcesRule${match.action}`);
          const scope = t(`resourcesRuleScope_${match.scope}`);
          append(detail, 'small', t('resourcesSavedRuleMatch', [mode, match.pattern, scope]));
          if (match.list) append(detail, 'small', t('resourcesSavedGroup', [match.list]));
        }
        append(tr, 'td', String(row.requests), 'resource-number');
        append(tr, 'td', String(row.failures), row.failures ? 'resource-number resource-failures' : 'resource-number');
      }
      append(results, 'p', t('resourcesCaution'), 'resource-note');
      if (selectable) {
        const scope = append(results, 'p', t('resourcesGlobalScope'), 'resource-note resource-scope');
        scope.id = 'resource-scope';
        selectionStatus = append(results, 'p', '', 'resource-note resource-filter-status');
        selectionStatus.id = 'resource-selection-status';
        selectionStatus.setAttribute('role', 'status');
        saveButton = button(results, t('resourcesSave'), save);
        saveButton.setAttribute('aria-describedby', `${scope.id} ${selectionStatus.id}`);
      }
      applyFilters();
      return heading;
    }

    async function save() {
      if (busy || !snapshot || !capture || capture.snapshot().phase !== 'STOPPED') return;
      const current = capture;
      // Keep choices when toggling the filter but commit only visible rows.
      const selected = visibleSelection();
      if (!selected.length) return;
      const previous = doc.activeElement;
      const restore = previous === saveButton;
      let next = stop;
      busy = true;
      updateControls();
      message('');
      try {
        const saved = await adapter.save(snapshot, selected, current.snapshot().rows, async () =>
          await keepTarget() && capture === current && current.snapshot().phase === 'STOPPED');
        if (saved && current.snapshot().phase === 'STOPPED') {
          status.textContent = '';
          savedForTarget = true;
          message('resourcesSaved', 'success');
          next = settings;
        }
      } catch (error) {
        // A stale revision is not merged or retried automatically.
        if (current.snapshot().phase === 'STOPPED') {
          status.textContent = '';
          const issue = root.rucbRoutingDataStatus && root.rucbRoutingDataStatus.issueKey(error.code);
          message(issue || 'resourcesSaveFailed');
          if (issue) next = saveButton;
        }
      } finally {
        if (next !== saveButton) resetResults(noticeKey === 'resourcesSaveFailed');
        busy = false;
        updateControls();
        if (restore) restoreFocus(previous, next);
      }
    }

    const onUpdated = (id, change) => {
      if (id !== tabId || !change.url || !host) return;
      const currentHost = Core.hostFromUrl(change.url);
      if (currentHost !== host) discard(currentHost ? 'SITE_CHANGED' : 'NAVIGATED');
    };
    const onRemoved = (id) => {
      if (id === tabId) discard('NAVIGATED');
    };
    browserApi.tabs.onUpdated.addListener(onUpdated);
    browserApi.tabs.onRemoved.addListener(onRemoved);
    const timer = win.setInterval(() => {
      if (!capture) return;
      const view = capture.snapshot();
      if (view.phase === 'CAPTURING') {
        showStatus('resourcesCapturing', [String(view.rows.length)], 'active');
      } else if (view.phase !== lastPhase) {
        if (view.phase === 'CLEARED') discard(view.reason);
        else finish();
      }
    }, 1000);
    win.addEventListener('pagehide', () => {
      host = '';
      if (capture) capture.clear();
      unlisten();
      win.clearInterval(timer);
      browserApi.tabs.onUpdated.removeListener(onUpdated);
      browserApi.tabs.onRemoved.removeListener(onRemoved);
      resetResults();
    }, {once: true});

    const ready = (async () => {
      busy = true;
      updateControls();
      try {
        // Load the selected UI language even if the source tab has closed.
        await adapter.read();
        subtitle.textContent = t('brandFullName');
        title.textContent = t('resourcesTitle');
        doc.title = title.textContent + ' · RCB';
        intro.textContent = t('resourcesIntro');
        privacySummary.textContent = t('resourcesPrivacySummary');
        privacyHeading.textContent = t('resourcesDetails');
        privacy.textContent = t('resourcesPrivacy');
        [start, stop, reload, clear, settings].forEach((node, index) => {
          node.textContent = t(['resourcesStart', 'resourcesStop', 'resourcesReload',
            'resourcesClear', 'resourcesSettings'][index]);
        });
        if (!Number.isSafeInteger(tabId) || tabId < 0) throw new Error('RESOURCE_TARGET_INVALID');
        host = await readTargetHost();
        if (!host) throw new Error('RESOURCE_TARGET_INVALID');
        target.textContent = host;
      } catch (_error) {
        host = '';
        message('resourcesUnavailable');
      } finally {
        busy = false;
        updateControls();
      }
    })();
    return Object.freeze({ready});
  }
  root.rucbSiteResourcesUi = Object.freeze({mount});
})(typeof globalThis === 'object' ? globalThis : this);
