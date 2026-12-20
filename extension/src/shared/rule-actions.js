'use strict';

(function(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.rcbRuleActions = api;
})(globalThis, function() {
  // Undo belongs to one open Options tab. Rerenders are frequent, navigation
  // out of Options and explicit settings import must end the undo scope.
  const history = new WeakMap();
  const previous = (doc) => (history.get(doc) || {}).plan;

  function forget(doc) {
    const item = history.get(doc);
    if (!item) return;
    item.clock.clearTimeout(item.timer);
    history.delete(doc);
    const undo = doc.querySelector && doc.querySelector('[data-rule-undo]');
    if (undo) undo.hidden = true;
  }

  function remember(doc, plan, clock = doc.defaultView) {
    forget(doc);
    const fields = ({group, pattern, bucket, index}) => ({
      group, pattern, ...(bucket ? {bucket, index} : {}),
    });
    const changes = plan.before && plan.after ? {before: plan.before, after: plan.after} :
      {add: plan.add.map(fields), remove: plan.remove.map(fields)};
    if (Number.isSafeInteger(plan.revision)) changes.revision = plan.revision;
    const item = {clock, plan: changes};
    history.set(doc, item);
    item.timer = clock.setTimeout(() => {
      if (history.get(doc) === item) forget(doc);
    }, 30 * 60 * 1000);
    const undo = doc.querySelector && doc.querySelector('[data-rule-undo]');
    if (undo) undo.hidden = false;
  }

  function verifiedEdit(doc, before, after) {
    const plan = previous(doc);
    if (plan && Number.isSafeInteger(before) && plan.revision === before && after === before + 1) {
      plan.localEdit = after;
    }
  }

  function rememberBatch(doc, plan, beforeRevision, family, next) {
    // New rows are appended per bucket. Retain the slot, never the source
    // settings, so a later rename and reuse of the name is not mistaken for it.
    const buckets = family === 'firefox' ? next.rules : next;
    const ends = new Map();
    const add = new Array(plan.add.length);
    for (let i = plan.add.length - 1; i >= 0; i--) {
      const {group, pattern} = plan.add[i];
      const bucket = family === 'firefox' || group === 'whitelist' ? group : 'exceptions';
      const index = (ends.has(bucket) ? ends.get(bucket) : buckets[bucket].length) - 1;
      ends.set(bucket, index);
      add[i] = {group, pattern, bucket, index};
    }
    remember(doc, {add, remove: plan.remove, revision: beforeRevision + 1});
  }

  function restoreGroups(policy, plan) {
    if (!policy || JSON.stringify(policy.groups) !== JSON.stringify(plan.after) ||
        plan.before.some((group) => !policy.profiles.some((p) => p.id === group.profileId))) return null;
    return plan.before;
  }

  function mount(toolbar, options, api) {
    const {t, family, snapshot, save} = options;
    const {element, button, pager, rulesOf, applyChanges, reverseChanges, reviewChanges,
      changeSelected, replaceSection, textExport, readEditorFile, textWindow, issueKey, check,
      reportSave, lineLocator} = api;
    const doc = toolbar.ownerDocument;
    const win = doc.defaultView;
    const fmt = (n) => n.toLocaleString(doc.documentElement.lang || undefined);
    const routes = [['proxy', 'bulkProxy'], ['direct', 'bulkDirect']];
    const sections = [...routes, ['whitelist', 'rulesAllowlist'], ['legacy', 'rulesLegacyExport']];
    const title = {manage: 'rulesManage', export: 'rulesExport', undo: 'rulesRollback'};

    function start(intent) {
      const current = snapshot();
      if (current.error) return reportSave(doc, options, t(current.error));
      const dialog = element(doc.body, 'dialog', '', 'bulk-dialog');
      dialog.setAttribute('aria-labelledby', 'batch-title');
      const body = element(dialog, 'div', '', 'bulk-content');
      element(body, 'h2', t(title[intent])).id = 'batch-title';
      const rows = rulesOf(family, current.config);
      const pane = element(body, 'div', '', 'batch-pane');
      const summary = element(body, 'div', '', 'bulk-summary');
      summary.setAttribute('role', 'status');
      summary.tabIndex = -1;
      summary.hidden = true;
      const agreement = element(body, 'label', '', 'bulk-agreement');
      const confirm = element(agreement, 'input');
      confirm.type = 'checkbox';
      element(agreement, 'span', t('rulesBatchConfirm'));
      agreement.hidden = true;
      const notice = element(body, 'p', '', 'bulk-feedback');
      notice.setAttribute('role', 'alert');
      notice.tabIndex = -1;
      const locator = lineLocator(body, t);
      const footer = element(body, 'div', '', 'bulk-row bulk-actions');
      const cancel = button(footer, t('bulkCancel'), () => dialog.close());
      const primary = button(footer, t('rulesCommit'), commit, true);
      primary.id = 'batch-save';
      primary.disabled = primary.hidden = true;
      let plan;
      let token = 0;
      let writing = false;

      function select(parent, label, pairs, id) {
        const field = element(parent, 'label', '', 'bulk-field');
        element(field, 'span', t(label));
        const control = element(field, 'select');
        control.id = id;
        for (const [value, key] of pairs) element(control, 'option', t(key)).value = value;
        return control;
      }

      function invalidate() {
        token++;
        plan = null;
        confirm.checked = false;
        primary.disabled = primary.hidden = summary.hidden = agreement.hidden = true;
        summary.replaceChildren();
        locator.reset();
        notice.textContent = '';
      }

      function reveal(target, previousFocus) {
        if (!dialog.open || doc.activeElement !== previousFocus &&
            doc.activeElement !== doc.body && doc.activeElement !== dialog) return;
        target.focus({preventScroll: true});
        // Firefox can finish scrolling the previous control after a zoom.
        // Align the result on the next frame, unless the user has moved on.
        const version = token;
        win.requestAnimationFrame(() => {
          if (!dialog.open || version !== token || doc.activeElement !== target) return;
          const anchor = agreement.hidden ? target : agreement;
          anchor.scrollIntoView({block: 'center', behavior: 'instant'});
        });
      }

      function present(result, previousFocus = doc.activeElement, editor, group) {
        invalidate();
        if (result.error) {
          if (editor && result.invalid) {
            notice.textContent = t('rulesReplaceIssues', [fmt(result.invalid.length), fmt(result.conflicts.length)]);
            locator.show(editor, result, group === 'proxy' ? 'bulkDirect' : 'bulkProxy');
          } else notice.textContent = t(result.error);
          reveal(notice, previousFocus);
          return;
        }
        const {add, remove, skipped, protectedCount, duplicates} = result;
        const changed = Boolean(add.length || remove.length);
        const info = (key, values) => element(summary, 'p', t(key, values));
        summary.hidden = false;
        if (changed) {
          plan = result;
          if (duplicates) info('bulkCount', [fmt(add.length), fmt(duplicates)]);
          if (result.protectedOnly) info('rulesOnlyProtected');
          else if (protectedCount) info('rulesReplaceLocked', [fmt(protectedCount)]);
          const examples = element(summary, 'details');
          element(examples, 'summary', t('rulesReviewExamples'));
          for (const [batch, sign] of [[remove, '−'], [add, '+']]) {
            for (const row of batch.slice(0, 5)) {
              element(examples, 'p', sign + ' ' + row.pattern + ' · ' +
                t(sections.find(([key]) => key === row.group)[1]));
            }
          }
          if (add.some((row) => row.group === 'proxy') && !current.canProxy) info('bulkNoProxy');
          if (plan.noUndo && intent !== 'undo') info('rulesNoUndo');
          info(remove.length ? 'rulesCheckRemoval' : 'rulesBulkReady');
          agreement.hidden = !remove.length;
          primary.hidden = false;
          primary.disabled = Boolean(remove.length);
        } else info('rulesUnchanged');
        if (skipped) info('rulesUndoSkipped', [fmt(skipped)]);
        if (changed) {
          const totals = element(summary, 'strong', t('rulesDifference', [fmt(add.length), fmt(remove.length)]));
          totals.id = 'batch-impact';
        }
        reveal(summary, previousFocus);
      }

      confirm.onchange = () => { primary.disabled = !confirm.checked; };

      async function commit() {
        if (writing || !plan || primary.disabled || !agreement.hidden && !confirm.checked) return;
        const latest = snapshot();
        if (latest.error || latest.revision !== current.revision ||
            intent === 'undo' && plan.original !== previous(doc)) {
          invalidate();
          notice.textContent = t(latest.error || 'rulesStale');
          return;
        }
        const next = plan.groups ? {...latest.config,
          rulePolicy: {...latest.config.rulePolicy, groups: plan.groups}} :
          applyChanges(family, latest.config, plan);
        const issue = check(family, next, latest.config);
        if (issue) {
          notice.textContent = t(issueKey(issue));
          return;
        }
        writing = true;
        const inputs = Array.from(dialog.querySelectorAll('button, input, select, textarea'))
            .filter((node) => !node.disabled);
        for (const control of inputs) control.disabled = true;
        primary.textContent = t('bulkSaving');
        try {
          const read = await save(next, current.revision);
          if (intent === 'undo' || plan.noUndo || !read) forget(doc);
          else rememberBatch(doc, plan, current.revision, family, next);
          dialog.close();
          const setup = read && !latest.canProxy && !plan.groups &&
            plan.add.some((row) => row.group === 'proxy');
          const message = !read ? 'bulkReadFailed' : intent === 'undo' ? 'rulesRollbackDone' :
            setup ? 'rulesSavedPending' : 'rulesBatchSaved';
          reportSave(doc, options, t(message), intent !== 'undo' && !plan.noUndo && read, setup);
        } catch (error) {
          const changed = snapshot().revision !== current.revision;
          notice.textContent = t(changed ? 'rulesStale' : issueKey(error.code) || 'bulkFailed');
        } finally {
          writing = false;
          primary.textContent = t('rulesCommit');
          for (const control of inputs) control.disabled = false;
        }
      }

      function exportText() {
        const group = select(pane, 'rulesSectionName', sections, 'batch-export-group');
        element(pane, 'p', t('rulesExportHelp'), 'bulk-help');
        const text = element(pane, 'textarea');
        text.readOnly = true;
        text.rows = 7;
        const editor = textWindow(text, t);
        text.setAttribute('aria-label', t('rulesFileName'));
        const count = element(pane, 'p');
        count.setAttribute('role', 'status');
        const copy = button(footer, t('rulesCopy'), async () => {
          try {
            await win.navigator.clipboard.writeText(editor.value());
            count.textContent = t('rulesCopied');
          } catch (_error) {
            if (editor.paged()) count.textContent = t('rulesCopyDownload');
            else {
              text.focus();
              text.select();
              count.textContent = t('rulesCopyManual');
            }
          }
        });
        const download = button(footer, t('rulesDownload'), () => {
          const blob = new win.Blob([editor.value()], {type: 'text/plain;charset=utf-8'});
          const url = win.URL.createObjectURL(blob);
          const link = element(body, 'a');
          link.href = url;
          link.download = 'rcb-' + group.value + '.txt';
          link.click();
          link.remove();
          win.setTimeout(() => win.URL.revokeObjectURL(url), 1000);
        }, true);
        group.onchange = () => {
          const output = textExport(rows, group.value);
          count.textContent = t('rulesExportSkip', [fmt(output.count), fmt(output.skipped)]);
          notice.textContent = output.conflicts ? t('rulesExportOverlap', [fmt(output.conflicts)]) : '';
          editor.set(output.text);
          download.disabled = copy.disabled = !output.count;
        };
        group.onchange();
        return group;
      }

      function replaceForm(parent) {
        const group = select(parent, 'rulesSectionName', routes, 'batch-replace-group');
        element(parent, 'p', t('rulesSectionHint'), 'bulk-help');
        const file = element(parent, 'input');
        const choose = button(parent, t('bulkFile'), () => file.click());
        file.type = 'file';
        file.hidden = true;
        file.accept = '.txt,text/plain';
        file.setAttribute('aria-label', t('bulkFile'));
        const text = element(parent, 'textarea');
        text.id = 'batch-text';
        text.spellcheck = false;
        text.rows = 6;
        const editor = textWindow(text, t);
        text.placeholder = 'example.com\n*.example.org';
        text.setAttribute('aria-label', t('bulkDomains'));
        element(parent, 'p', t('bulkHelp'), 'bulk-help');
        const review = button(parent, t('rulesPreview'), async () => {
          invalidate();
          const own = token;
          const cancelled = () => token !== own;
          const previousFocus = doc.activeElement;
          review.disabled = true;
          notice.textContent = '';
          summary.hidden = false;
          summary.textContent = t('bulkPreparing');
          try {
            const result = await replaceSection(family, current.config, group.value, editor.value(), {cancelled});
            if (result && !cancelled()) present(result, previousFocus, editor, group.value);
          } finally {
            review.disabled = false;
          }
        });
        review.id = 'batch-review';
        text.oninput = () => { invalidate(); choose.disabled = file.disabled = editor.paged() || Boolean(text.value); };
        group.onchange = invalidate;
        file.onchange = async () => {
          const chosen = file.files[0];
          file.value = '';
          if (!chosen || editor.paged() || text.value) return;
          invalidate();
          const own = token;
          summary.hidden = false;
          summary.textContent = t('bulkPreparing');
          try {
            const result = await readEditorFile(chosen, parent, () => token !== own);
            if (result === null) return;
            editor.set(result);
            choose.disabled = file.disabled = true;
          } catch (error) {
            if (token !== own) return;
            notice.textContent = t(error.message === 'bulkInputLimit' ? 'bulkInputLimit' : 'bulkFileFailed');
          } finally {
            if (token === own) summary.hidden = true;
          }
        };
      }

      function selectionForm(parent) {
        const filters = element(parent, 'div', '', 'batch-filters');
        const route = select(filters, 'bulkRoute', [['all', 'rulesChooseAll'], ...routes], 'batch-group');
        const scope = select(filters, 'rulesFilterScope', [['all', 'rulesEveryScope'],
          ['exact', 'rulesOnlyHost'], ['domain', 'rulesWithSubs']], 'batch-scope');
        const searchField = element(parent, 'label', '', 'bulk-field');
        element(searchField, 'span', t('rulesSearchBatch'));
        const search = element(searchField, 'input');
        search.type = 'search';
        search.id = 'batch-search';
        element(parent, 'p', t('rulesSelectHint'), 'bulk-help');
        const controls = element(parent, 'div', '', 'bulk-row');
        const bulk = element(controls, 'label', '', 'bulk-agreement batch-item');
        const checkAll = element(bulk, 'input');
        checkAll.type = 'checkbox';
        checkAll.id = 'batch-all';
        element(bulk, 'span', t('rulesSelection'));
        const count = element(controls, 'span');
        count.setAttribute('role', 'status');
        const list = element(parent, 'div', '', 'batch-list');
        const command = select(parent, 'rulesEditAction', [...routes, ['remove', 'rulesRemoveSelected']],
            'batch-operation');
        const items = rows.filter((row) => row.group !== 'whitelist' && !row.locked);
        const shown = new Map();
        const selected = new Set();
        const review = button(parent, t('rulesPreview'), () =>
          present(reviewChanges(family, current.config,
              changeSelected(rows, selected, [...shown.keys()], command.value))));
        review.id = 'batch-review';
        const resetReview = () => {
          invalidate();
          count.textContent = t('rulesChangeCount', [fmt(selected.size)]);
          checkAll.indeterminate = Boolean(selected.size && selected.size !== shown.size);
          checkAll.disabled = !shown.size;
          checkAll.checked = Boolean(shown.size && selected.size === shown.size);
          review.disabled = !selected.size;
        };
        checkAll.onchange = () => {
          selected.clear();
          for (const [row, check] of shown) {
            check.checked = checkAll.checked;
            if (check.checked) selected.add(row);
          }
          resetReview();
        };
        command.onchange = resetReview;
        const paging = pager(list, {
          t, items, search, onPage() { shown.clear(); selected.clear(); },
          matches(row, query) {
            return (route.value === 'all' || row.group === route.value) &&
              (scope.value === 'all' || row.pattern.startsWith('*.') === (scope.value === 'domain')) &&
              row.pattern.toLowerCase().includes(query);
          },
          alwaysMatch: true,
          render(row) {
            const label = element(list, 'label', '', 'bulk-agreement batch-item');
            const check = element(label, 'input');
            check.type = 'checkbox';
            element(label, 'span', row.pattern);
            element(label, 'small', t(row.group === 'direct' ? 'bulkDirect' : 'bulkProxy'));
            shown.set(row, check);
            check.onchange = () => {
              if (check.checked) selected.add(row);
              else selected.delete(row);
              resetReview();
            };
          },
          rendered() {
            list.scrollTop = 0;
            if (!shown.size) element(list, 'p', t('rulesEmptyFilter'), 'bulk-help');
            resetReview();
          },
        });
        scope.onchange = route.onchange = () => paging.filter();
      }

      function manage() {
        const kind = select(pane, 'rulesBatchPickAction', [['selection', 'rulesPick'],
          ['replace', 'rulesSection']], 'batch-kind');
        element(pane, 'p', t('rulesKeepLocked'), 'bulk-help');
        const edit = element(pane, 'div', '', 'batch-pane');
        kind.onchange = () => {
          invalidate();
          edit.replaceChildren();
          if (kind.value === 'replace') replaceForm(edit);
          else selectionForm(edit);
        };
        kind.onchange();
        return kind;
      }

      let focus;
      if (intent === 'export') focus = exportText();
      else if (intent === 'manage') focus = manage();
      else {
        const original = previous(doc);
        if (!original) { dialog.remove(); return; }
        if (original.before) {
          const stale = Number.isSafeInteger(original.revision) && current.revision !== original.revision &&
            current.revision !== original.localEdit;
          const groups = !stale && restoreGroups(current.config.rulePolicy, original);
          if (!groups) notice.textContent = t('profilesUndoStale');
          else {
            plan = {groups, original};
            summary.hidden = primary.hidden = agreement.hidden = false;
            primary.disabled = true;
            summary.textContent = t('profilesUndoGroups', [fmt(groups.length)]);
          }
        } else {
          const undo = reverseChanges(family, current.config, original, current.revision);
          present(reviewChanges(family, current.config, {...undo, original}));
        }
        focus = agreement.hidden ? cancel : confirm;
      }
      dialog.addEventListener('cancel', (event) => {
        if (writing) event.preventDefault();
      });
      dialog.addEventListener('close', () => {
        ++token;
        dialog.remove();
        if (doc.activeElement === doc.body) {
          const trigger = doc.querySelector('[data-rule-' + intent + ']');
          if (trigger && !trigger.hidden) trigger.focus();
        }
      }, {once: true});
      dialog.showModal();
      focus.focus();
    }

    for (const intent of ['manage', 'export', 'undo']) {
      const trigger = button(toolbar, t(title[intent]), () => start(intent));
      trigger.setAttribute('aria-haspopup', 'dialog');
      trigger.setAttribute('data-rule-' + intent, '');
      if (intent === 'undo') trigger.hidden = !previous(doc);
    }
  }

  function activity() {
    // Record operations initiated here, never requests, arguments or error text.
    const kinds = new Map([
      ['setPacMods', 'actionLogSave'], ['setCurrentPacProvider', 'actionLogSave'],
      ['firefox.settings.replace', 'actionLogSave'],
      ['applySavedConfiguration', 'actionLogApply'], ['firefox.activation.apply', 'actionLogApply'],
      ['checkRoutingSource', 'actionLogCheck'], ['firefox.provider.source.check', 'actionLogCheck'],
      ['firefox.provider.update.check', 'actionLogUpdate'],
      ['firefox.provider.update.install', 'actionLogUpdate'], ['runPeriodicUpdateNow', 'actionLogUpdate'],
      ['firefox.transfer.import', 'actionLogImport'], ['importConfiguration', 'actionLogImport'],
    ]);
    const results = new Map([
      ['RULE_COUNT_LIMIT', 'ruleCountLimit'], ['RULE_BYTES_LIMIT', 'ruleBytesLimit'],
      ['RULE_STORAGE_FAILED', 'ruleStorageFailed'], ['SETTINGS_STORAGE_FAILED', 'ruleStorageFailed'],
      ['SAVED_REVISION_CHANGED', 'unifiedConflict'], ['SETTINGS_REVISION_CONFLICT', 'unifiedConflict'],
    ]);
    const checks = new Map([
      ['ready', 'actionLogDone'], ['manual', 'actionLogNotNeeded'],
      ['busy', 'actionLogLater'], ['cooldown', 'actionLogLater'],
      ['network', 'actionLogNetwork'], ['timeout', 'actionLogNetwork'],
      ['unavailable', 'actionLogUnavailable'], ['changed', 'actionLogLater'],
    ]);
    const recent = [];
    let paint;
    function add(key, result) {
      recent.unshift({time: Date.now(), key, result});
      if (recent.length > 8) recent.pop();
      if (paint) paint();
    }
    function run(method, send) {
      const key = kinds.get(method);
      if (!key) return send();
      return send().then((value) => {
        const failed = value && (value.ok === false || value.status === 'FAILED' || value.status === 'error');
        if (failed) add(key, results.get(value.error && value.error.code || value.code) || 'actionLogFailed');
        else if (key === 'actionLogCheck') add(key, checks.get(value && value.code) || 'actionLogFailed');
        else add(key, 'actionLogDone');
        return value;
      }, (error) => {
        add(key, results.get(error && error.code) || 'actionLogFailed');
        throw error;
      });
    }
    function render(parent, t) {
      const doc = parent.ownerDocument;
      const title = doc.createElement('h4');
      const list = doc.createElement('ol');
      title.textContent = t('actionLogTitle');
      parent.appendChild(title);
      parent.appendChild(list);
      paint = () => {
        title.hidden = list.hidden = !recent.length;
        list.replaceChildren();
        for (const item of recent) {
          const row = doc.createElement('li');
          const when = new Date(item.time).toLocaleTimeString(doc.documentElement.lang || undefined);
          row.textContent = [when, t(item.key), t(item.result)].join(' · ');
          list.appendChild(row);
        }
      };
      paint();
    }
    return Object.freeze({run, render, entries: () => recent.slice()});
  }

  return Object.freeze({mount, previous, remember, rememberBatch, verifiedEdit, forget, activity, restoreGroups});
});
