'use strict';
/* global require */

(function(root, factory) {

  const node = typeof module === 'object' && module.exports;
  const api = factory(node ? require('./configuration-transfer') : root.rucbConfigurationTransfer,
      node ? require('./rule-budget') : root.rcbRuleBudget);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.rucbConfigurationTransferUi = api;

})(typeof globalThis === 'object' ? globalThis : this, function(Format, Budget) {

  function exportMessage(file) {
    if (file.schemaVersion === 2) {
      // File recovery and a first import into empty settings have distinct limits.
      const config = Format.configuration(file.configuration, {compact: true});
      return Budget.issue('portable', config) ? 'transferExportRecovery' : 'transferExportCompact';
    }
    const config = file.configuration;
    // Firefox skips disabled rules and explicit Auto rows on import.
    if (config) {
      const routes = config.routes.filter((row) => row.enabled && row.mode !== 'auto').length;
      const allowed = config.allowlist.filter((row) => row.enabled).length;
      if (routes + allowed > 4096) return 'transferExportFirefoxLimit';
    }
    return 'transferExported';
  }

  // The preview captures a Saved revision; confirmation never substitutes a
  // newer revision. Draft ownership stays in the host Options controller.
  function createController(options) {

    const state = {busy: false, preview: null, text: null, message: null, error: null};
    const notify = () => options.changed && options.changed();
    async function run(operation, failureCode) {

      if (state.busy) return;
      state.busy = true;
      state.error = null;
      state.message = null;
      notify();
      try { return await operation(); } catch (error) {
        const code = error && error.code;
        state.error = failureCode === 'TRANSFER_SETTINGS_EXPORT_FAILED' &&
          code === 'TRANSFER_LIMIT' ? 'TRANSFER_EXPORT_LIMIT' :
          code === 'TRANSFER_SAVED_RULE_INVALID' ? code : failureCode || code || 'TRANSFER_INVALID';
      } finally { state.busy = false; notify(); }

    }
    function requireClean() {

      if (options.hasDraft()) {
        const error = new Error('TRANSFER_DRAFT');
        error.code = 'TRANSFER_DRAFT';
        throw error;
      }

    }
    return {
      state,
      preview: (file) => run(async () => {
        requireClean();
        state.preview = null;
        state.text = null;
        if (!file || file.size > Format.MAX_BYTES) {
          const error = new Error('TRANSFER_LIMIT');
          error.code = 'TRANSFER_LIMIT';
          throw error;
        }
        const text = await file.text();
        const preview = await options.call('preview', {text});
        requireClean();
        state.text = text;
        state.preview = preview;
      }),
      confirm: () => run(async () => {
        requireClean();
        if (!state.preview || state.text === null) return;
        await options.call('import', {text: state.text, expectedRevision: state.preview.expectedRevision});
        state.preview = null;
        state.text = null;
        state.message = 'transferImported';
        await options.onImported();
      }),
      export: (support) => run(async () => {
        const value = await options.call('export', {support});
        const message = support ? 'transferSupportExported' : exportMessage(value);
        await options.download(value, support);
        state.message = message;
      }, support ? 'TRANSFER_SUPPORT_EXPORT_FAILED' : 'TRANSFER_SETTINGS_EXPORT_FAILED'),
      cancel() { state.preview = null; state.text = null; notify(); },
    };

  }

  function mount(parent, options) {

    const document = parent.ownerDocument;
    const t = options.t;
    const model = options.model;
    const add = (tag, text, className, container = parent) => {
      const node = document.createElement(tag);
      if (text) node.textContent = text;
      if (className) node.className = className;
      container.appendChild(node);
      return node;
    };
    const button = (container, label, action) => {
      const node = add('button', t(label), 'ui-button', container);
      node.type = 'button';
      node.addEventListener('click', () => {
        if (!model.state.busy) return action();
      });
      return node;
    };

    if (options.heading !== false) {
      add('h2', t('transferTitle'));
      add('p', t('transferHelp'), 'muted');
    }
    const exports = add('div', null, 'action-row actions');
    const settings = button(exports, 'transferExport', () => model.export(false));
    const support = button(exports, 'transferSupport', () => model.export(true));
    const issue = add('a', t('transferSupportIssueLink'), null, exports);
    issue.href = 'https://github.com/aVitomin/runet-censorship-bypass-revived/issues/new/choose';
    issue.target = '_blank';
    issue.rel = 'noopener noreferrer';
    add('p', t('transferSupportHelp'), 'muted');

    const label = add('label', t('transferImport'));
    const file = document.createElement('input');
    label.appendChild(file);
    file.type = 'file';
    file.accept = '.json,application/json';
    file.setAttribute('aria-label', t('transferImport'));
    file.addEventListener('click', (event) => {
      if (model.state.busy) event.preventDefault();
    });
    file.addEventListener('change', () => {
      const selection = file.files[0];
      file.value = '';
      if (selection && !model.state.busy) return model.preview(selection);
    });

    const preview = add('div');
    add('h3', t('transferPreview'), null, preview);
    const details = add('div', null, null, preview);
    add('p', t('transferReplaceWarning'), 'warning', preview);
    const confirm = button(preview, 'transferConfirm', () => model.confirm());
    const cancel = button(preview, 'transferCancel', () => model.cancel());
    const status = add('p', null, 'status');
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    const errors = {
      TRANSFER_VERSION: 'transferVersion',
      TRANSFER_LIMIT: 'transferLimit',
      TRANSFER_EXPORT_LIMIT: 'transferExportLimit',
      TRANSFER_FIREFOX_RULE_LIMIT: 'transferFirefoxRuleLimit',
      TRANSFER_FIREFOX_PROXY_ROLE_LIMIT: 'transferFirefoxProxyRoleLimit',
      RULE_COUNT_LIMIT: 'ruleCountLimit',
      RULE_BYTES_LIMIT: 'ruleBytesLimit',
      RULE_STORAGE_FAILED: 'ruleStorageFailed',
      TRANSFER_SOCKS4A_UNSUPPORTED: 'transferSocks4aUnsupported',
      TRANSFER_POLICY_UNSUPPORTED: 'transferPolicyUnsupported',
      TRANSFER_GLOBAL_UNSUPPORTED: 'transferGlobalUnsupported',
      TRANSFER_DRAFT: 'transferDraft',
      TRANSFER_NO_CONFIGURATION: 'transferNoConfiguration',
      SAVED_REVISION_CHANGED: 'transferConflict',
      SETTINGS_REVISION_CONFLICT: 'transferConflict',
      STALE_REVISION: 'transferConflict',
      TRANSFER_SETTINGS_EXPORT_FAILED: 'transferSettingsExportFailed',
      TRANSFER_SAVED_RULE_INVALID: 'transferSavedRuleInvalid',
      TRANSFER_SUPPORT_EXPORT_FAILED: 'transferSupportExportFailed',
    };
    let renderedPreview = null;
    function renderPolicy(summary) {
      add('p', t('transferPolicyCounts', [String(summary.profileCount), String(summary.assignmentCount),
        String(summary.groupCount), String(summary.groupRuleCount)]), null, details);
      if (summary.profilesChanged) add('p', t('transferPolicyProfilesChanged'), null, details);
      if (summary.bindingsChanged) add('p', t('transferPolicyBindingsChanged'), null, details);
      if (summary.groupsChanged) add('p', t('transferPolicyGroupsChanged'), null, details);
      if (summary.groupOrder.length) {
        const groupDetails = add('details', null, null, details);
        add('summary', t('transferPolicyGroupOrder'), null, groupDetails);
        const orderedGroups = add('ol', null, null, groupDetails);
        for (const group of summary.groupOrder) {
          add('li', t('transferPolicyGroupRow', [t(group.enabled ? 'optionsEnabled' : 'optionsDisabled'),
            String(group.profileNumber), String(group.rules)]), null, orderedGroups);
        }
      }
      if (summary.profileCount || summary.groupCount) {
        add('p', t('transferPolicyGeneratedNames'), 'warning', details);
      }
      const mib = 1024 * 1024;
      add('p', t('transferPolicyLimits', [String(Format.MAX_RULES),
        String(Format.MAX_RULE_NAME_BYTES / mib), String(Format.MAX_BYTES / mib)]), null, details);
    }

    function render() {

      const state = model.state;
      // Busy controls keep their focus while their handlers reject another action.
      [settings, support, file, confirm, cancel].forEach((control) =>
        control.setAttribute('aria-disabled', String(state.busy)),
      );
      const restoreFileFocus = !state.preview && preview.contains(document.activeElement);
      preview.hidden = !state.preview;
      const previewChanged = state.preview !== renderedPreview;
      if (previewChanged) details.replaceChildren();
      if (previewChanged && state.preview) {
        const summary = state.preview.summary;
        add('p', t('transferCounts', [String(summary.rules), String(summary.rulesChanged),
          String(summary.proxies), String(summary.missing)]), null, details);
        if (summary.proxiesChanged) add('p', t('unifiedCategory_proxyConnections'), null, details);
        if (summary.routingChanged) add('p', t('unifiedCategory_routingSettings'), null, details);
        if (summary.profileCount !== undefined) renderPolicy(summary);
        for (const field of summary.unsupported) {
          add('p', t(`transferUnsupported_${field}`), 'warning', details);
        }
      }
      renderedPreview = state.preview;
      if (restoreFileFocus) file.focus();
      const message = state.error ? t(errors[state.error] || 'transferInvalid') :
        state.message ? t(state.message) : '';
      if (status.textContent !== message) status.textContent = message;

    }
    options.bind(render);
    render();

  }

  function download(document, value, support) {

    const view = document.defaultView;
    const anchor = document.createElement('a');
    const contents = new view.Blob([Format.stringifyExport(value)], {type: 'application/json'});
    const url = view.URL.createObjectURL(contents);
    try {
      anchor.href = url;
      anchor.download = support ? 'runet-support.json' : 'runet-settings.json';
      document.body.appendChild(anchor);
      anchor.click();
    } finally {
      anchor.remove();
      view.setTimeout(() => view.URL.revokeObjectURL(url), 0);
    }

  }

  function supportPage(language) {
    const page = 'https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/SUPPORT.md';
    return language === 'ru' ? page : page + '#english';
  }

  return Object.freeze({createController, mount, download, supportPage});

});
