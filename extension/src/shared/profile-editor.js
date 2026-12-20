'use strict';

/* global require */
(function(root, factory) {
  const node = typeof module === 'object' && module.exports;
  const api = factory(node ? require('./rule-policy') : root.rcbRulePolicy,
      node ? require('./site-rule-list') : root.rcbSiteRuleList,
      node ? require('./rule-budget') : root.rcbRuleBudget,
      node ? require('./routing-data-status') : root.rucbRoutingDataStatus);
  if (node) module.exports = api;
  else root.rcbProfileEditor = api;
})(globalThis, function(Policy, Lists, Budget, DataStatus) {
  const empty = () => ({profiles: [], assignments: [], groups: []});
  function fail(code = 'RULE_POLICY_INVALID') {
    throw Object.assign(new TypeError(code), {code});
  }

  function identify(text) {
    if (!text || /[#\r\n]/u.test(text)) fail('PROFILE_HOST_INVALID');
    const one = Lists.preview(text, 'proxy', []);
    if (!one.add || one.add.length !== 1) fail('PROFILE_HOST_INVALID');
    return one.add[0].pattern;
  }

  function assign(family, config, text, profileId) {
    const pattern = identify(text);
    const policy = config.rulePolicy || empty();
    const assignments = policy.assignments.filter((item) => item.pattern !== pattern);
    let next = config;
    if (profileId) {
      const current = Lists.rulesOf(family, config);
      const old = current.filter((entry) => entry.group !== 'whitelist' && entry.pattern === pattern);
      if (old.some((entry) => entry.disabled || entry.group !== 'proxy')) fail('PROFILE_HOST_CONFLICT');
      if (old.length) {
        const other = Lists.preview(pattern, 'proxy', current.filter((entry) => entry.group === 'direct'));
        if (other.error || other.conflicts.length) fail('PROFILE_HOST_CONFLICT');
      }
      if (!old.length) {
        const check = Lists.preview(pattern, 'proxy', current);
        if (check.error || check.conflicts.length || check.add.length !== 1) {
          if (check.error === 'ruleCountLimit') fail('RULE_COUNT_LIMIT');
          if (check.error === 'ruleBytesLimit') fail('RULE_BYTES_LIMIT');
          fail('PROFILE_HOST_CONFLICT');
        }
        next = Lists.appendRules(family, config, check.add);
      }
      assignments.push({pattern, profileId});
    } else if (assignments.length === policy.assignments.length) fail('PROFILE_HOST_MISSING');
    const result = {...next, rulePolicy: {...policy, assignments}};
    Policy.canonical(family, result);
    return result;
  }

  function removeProfile(policy, id, replacement) {
    if (!policy.profiles.some((row) => row.id === id)) fail();
    const profiles = policy.profiles.filter((row) => row.id !== id);
    if (replacement && !profiles.some((row) => row.id === replacement)) fail();
    function reassign(item) {
      if (item.profileId !== id) return item;
      if (!replacement) fail('RULE_PROFILE_REQUIRED');
      return {...item, profileId: replacement};
    }
    return {profiles, groups: policy.groups.map(reassign), assignments: policy.assignments.map(reassign)};
  }

  function move(policy, id, delta) {
    const index = policy.groups.findIndex((group) => group.id === id);
    const target = index + delta;
    if (index < 0 || ![-1, 1].includes(delta) || target < 0 || target >= policy.groups.length) fail();
    const groups = policy.groups.slice();
    groups[target] = policy.groups[index];
    groups[index] = policy.groups[target];
    return {...policy, groups};
  }

  function changes(before, after) {
    // Count listed names, not an imaginary number of sites behind a wildcard.
    const probes = new Set();
    for (const policy of [before, after]) {
      for (const group of policy.groups) {
        for (const name of group.domains) probes.add(name.replace(/^\*\./u, ''));
      }
    }
    const a = Object.freeze({...before});
    const b = Object.freeze({...after});
    const examples = [];
    let count = 0;
    for (const host of probes) {
      const prior = Policy.choose(a, host, 'group');
      const now = Policy.choose(b, host, 'group');
      if ((prior && prior.id) !== (now && now.id)) {
        count++;
        if (examples.length < 5) examples.push(host);
      }
    }
    return {count, examples};
  }

  function parseGroup(text, options) {
    return Lists.reviewText(text, 'proxy', [], options).then((result) => {
      if (!result) return null;
      if (result.error === 'bulkInputLimit') fail('PROFILE_INPUT_LIMIT');
      if (result.error === 'ruleCountLimit') fail('RULE_COUNT_LIMIT');
      if (result.error === 'ruleBytesLimit') fail('RULE_BYTES_LIMIT');
      if (result.error || result.invalid.length || !result.add.length) fail('PROFILE_GROUP_INVALID');
      return {domains: result.add.map((item) => item.pattern), duplicates: result.duplicates};
    });
  }

  function titleFor(connection) {
    const host = connection.host.includes(':') ? '[' + connection.host + ']' : connection.host;
    return connection.type + ' ' + host + ':' + connection.port;
  }

  function uniqueConnections(family, source) {
    const available = Policy.catalog(family, source);
    return available.filter((entry) =>
      available.filter((other) => Policy.sameEndpoint(entry, other)).length === 1);
  }

  function mount(toolbar, options) {
    const {snapshot, family, t} = options;
    const doc = toolbar.ownerDocument;
    const win = doc.defaultView;
    const number = (n) => n.toLocaleString(doc.documentElement.lang || undefined);
    const display = (row) => Policy.displayName(row, t);
    const status = () => doc.querySelector('[data-bulk-status]');
    const add = (parent, tag, text, style) => {
      const node = doc.createElement(tag);
      if (text) node.textContent = text;
      if (style) node.className = style;
      parent.appendChild(node);
      return node;
    };
    const btn = (parent, key, handler, primary = false) => {
      const node = add(parent, 'button', t(key), 'ui-button' + (primary ? ' primary' : ''));
      node.type = 'button';
      node.onclick = handler;
      return node;
    };
    const trigger = btn(toolbar, 'profilesOpen', open);
    trigger.dataset.ruleProfiles = '';
    trigger.setAttribute('aria-haspopup', 'dialog');

    function open() {
      const initial = snapshot();
      if (initial.error) {
        status().textContent = t(initial.error);
        status().focus();
        return;
      }
      const source = initial.config;
      const policy = source.rulePolicy || empty();
      const unique = uniqueConnections(family, source);
      const dialog = add(doc.body, 'dialog', '', 'bulk-dialog');
      dialog.id = 'profiles-dialog';
      const body = add(dialog, 'div', '', 'bulk-content');
      add(body, 'h2', t('profilesOpen')).id = 'profiles-title';
      dialog.setAttribute('aria-labelledby', 'profiles-title');
      let version = 0;
      let pending = null;
      let groupChange = false;
      let busy = false;
      const field = (parent, key, id, tag = 'input') => {
        const label = add(parent, 'label', '', 'bulk-field');
        add(label, 'span', t(key));
        const control = add(label, tag);
        control.id = id;
        if (tag === 'input' || tag === 'textarea') {
          control.autocomplete = 'off';
          control.spellcheck = false;
        }
        return control;
      };
      const select = (parent, key, id, items) => {
        const control = field(parent, key, id, 'select');
        for (const [value, name] of items) add(control, 'option', name).value = value;
        return control;
      };
      const list = (items) => items.map((item) => [item.id, display(item)]);
      const mode = select(body, 'profilesTask', 'profiles-mode', [
        ['site', t('profilesAssign')], ['group', t('profilesGroups')], ['profile', t('profilesNames')],
      ]);
      mode.value = policy.profiles.length ? 'site' : 'profile';
      const pane = add(body, 'div', '', 'batch-pane');
      const notice = add(body, 'p', '', 'bulk-feedback');
      notice.setAttribute('role', 'alert');
      const preview = add(body, 'div', '', 'bulk-summary');
      preview.setAttribute('role', 'status');
      const footer = add(body, 'div', '', 'bulk-row bulk-actions');
      btn(footer, 'bulkCancel', () => dialog.close());
      const save = btn(footer, 'rulesCommit', commit, true);
      save.id = 'profiles-save';

      function reset() {
        version++;
        pending = null;
        notice.textContent = '';
        preview.replaceChildren();
        save.hidden = preview.hidden = true;
        save.disabled = true;
      }

      function showError(error) {
        const key = DataStatus.issueKey(error.code) || {
          PROFILE_HOST_INVALID: 'profilesHostInvalid', PROFILE_HOST_CONFLICT: 'profilesConflict',
          PROFILE_GROUP_INVALID: 'profilesGroupInvalid', PROFILE_HOST_MISSING: 'profilesHostMissing',
          PROFILE_INPUT_LIMIT: 'bulkInputLimit',
          PROFILE_NAME_INVALID: 'profilesNameInvalid', PROFILE_REPLACE_REQUIRED: 'profilesReassign',
          PROFILE_NO_CHANGE: 'rulesUnchanged',
        }[error.code];
        notice.textContent = t(key || 'bulkFailed');
      }

      async function review(build) {
        reset();
        const token = version;
        preview.hidden = false;
        preview.textContent = t('bulkPreparing');
        try {
          const proposal = await build(() => token !== version);
          if (token !== version) return;
          const {next, summary, group, extra} = proposal;
          const rulePolicy = Policy.canonical(family, next);
          const issue = Budget.issue(family, next, source);
          if (issue) fail(issue);
          preview.replaceChildren();
          add(preview, 'strong', summary);
          if (extra) add(preview, 'p', extra);
          if (group) {
            const diff = changes(policy, rulePolicy);
            add(preview, 'p', t('profilesImpact', [number(diff.count)]));
            if (diff.examples.length) add(preview, 'p', diff.examples.join(' · '));
            add(preview, 'p', t('profilesManualWins'));
          }
          add(preview, 'p', t('rulesBulkReady'));
          groupChange = Boolean(group);
          pending = {...next, rulePolicy};
          preview.hidden = save.hidden = save.disabled = false;
          save.focus();
        } catch (error) {
          if (token !== version) return;
          preview.hidden = true;
          showError(error);
        }
      }

      async function commit() {
        if (!pending || busy) return;
        const latest = snapshot();
        if (initial.revision !== latest.revision || latest.error) {
          reset();
          notice.textContent = t(latest.error || 'rulesStale');
          return;
        }
        busy = true;
        const active = [...dialog.querySelectorAll('button, input, select, textarea')].filter((n) => !n.disabled);
        for (const node of active) node.disabled = true;
        save.textContent = t('bulkSaving');
        try {
          const confirmed = await options.save(pending, initial.revision);
          if (confirmed && groupChange) {
            win.rcbRuleActions.remember(doc, {before: policy.groups, after: pending.rulePolicy.groups,
              revision: initial.revision + 1});
          }
          if (!confirmed) win.rcbRuleActions.forget(doc);
          dialog.close();
          const anchor = status();
          anchor.textContent = t(confirmed ? 'rulesBatchSaved' : 'bulkReadFailed');
          if (confirmed && groupChange) anchor.textContent += ' ' + t('rulesUndoHelp');
          add(anchor, 'a', t('bulkOverview')).href = '#overview';
          anchor.focus();
        } catch (error) {
          showError(error);
        } finally {
          busy = false;
          save.textContent = t('rulesCommit');
          for (const node of active) node.disabled = false;
        }
      }

      function missing() {
        add(pane, 'p', t('profilesNoConnection'), 'bulk-help');
        const go = btn(pane, 'profilesConnections', () => {
          dialog.close();
          win.location.hash = family === 'firefox' ? 'proxy-connections' : 'proxy-methods';
        });
        go.id = 'profiles-connections';
      }

      function newId(prefix) {
        return prefix + '-' + win.crypto.randomUUID();
      }

      function profilePanel() {
        if (!unique.length) return missing();
        add(pane, 'p', t('profilesNamesHelp'), 'bulk-help');
        const profileFor = (item) => policy.profiles.find((p) => p.kind === item.kind &&
          Policy.sameEndpoint(item, p));
        const current = select(pane, 'profilesConnection', 'profiles-connection',
            unique.map((c, i) => {
              const profile = profileFor(c);
              return [String(i), (profile ? display(profile) + ' · ' : '') + titleFor(c)];
            }));
        const editor = add(pane, 'div', '', 'batch-pane');
        function load() {
          reset();
          editor.replaceChildren();
          const connection = unique[Number(current.value)];
          const profile = profileFor(connection);
          const name = field(editor, 'profilesName', 'profiles-name');
          name.maxLength = 64;
          name.value = profile ? display(profile) : '';
          name.placeholder = t('profilesNameExample');
          btn(editor, 'rulesPreview', () => review(() => {
            const title = name.value.trim();
            if (!title) fail('PROFILE_NAME_INVALID');
            if (profile && display(profile) === title) fail('PROFILE_NO_CHANGE');
            const profiles = profile ? policy.profiles.map((item) =>
              item.id === profile.id ? {...item, name: title} : item) :
              [...policy.profiles, {...connection, id: newId('p'), name: title}];
            return {next: {...source, rulePolicy: {...policy, profiles}},
              summary: title + ' · ' + titleFor(connection)};
          })).id = 'profile-review';
          if (!profile) return;
          const sites = policy.assignments.filter((entry) => entry.profileId === profile.id).length;
          const groups = policy.groups.filter((entry) => entry.profileId === profile.id).length;
          const removal = add(editor, 'details');
          add(removal, 'summary', t('profilesRemove'));
          add(removal, 'p', t('profilesUsed', [number(sites), number(groups)]));
          const choices = policy.profiles.filter((p) => p.id !== profile.id);
          const replacement = sites || groups ? select(removal, 'profilesSwitchTo', 'profiles-reassign',
              [['', t('profilesPick')], ...list(choices)]) : null;
          if (replacement && !choices.length) add(removal, 'p', t('profilesReassign'), 'bulk-help');
          btn(removal, 'profilesReviewRemove', () => review(() => {
            const to = replacement && replacement.value;
            if (replacement && !to) fail('PROFILE_REPLACE_REQUIRED');
            const next = removeProfile(policy, profile.id, to);
            return {next: {...source, rulePolicy: next},
              summary: t('profilesRemoving', [display(profile)]),
              extra: to ? t('profilesReplacing', [display(choices.find((item) => item.id === to))]) :
                t('profilesConnectionKept')};
          })).id = 'profile-remove';
        }
        current.onchange = load;
        load();
      }

      function sitePanel() {
        const host = field(pane, 'profilesHostname', 'profiles-site');
        host.placeholder = 'example.com';
        const chosen = select(pane, 'profilesChoose', 'profiles-site-target',
            [['', t('profilesGeneral')], ...list(policy.profiles)]);
        const info = add(pane, 'p', '', 'bulk-help');
        const assigned = new Map(policy.assignments.map((entry) => [entry.pattern, entry.profileId]));
        function sync() {
          let name;
          try { name = identify(host.value); } catch (_error) { name = ''; }
          const id = name && assigned.get(name);
          chosen.options[0].textContent = t(id ? 'profilesGeneral' : 'profilesPick');
          chosen.value = id || (policy.profiles.length === 1 ? policy.profiles[0].id : '');
          info.textContent = id ? t('profilesCurrent', [display(policy.profiles.find((p) => p.id === id))]) :
            t('profilesSiteHelp');
        }
        host.oninput = sync;
        sync();
        btn(pane, 'rulesPreview', () => review(() => {
          const selected = chosen.value;
          const name = identify(host.value);
          if (selected && assigned.get(name) === selected) fail('PROFILE_NO_CHANGE');
          const next = assign(family, source, name, selected);
          const picked = policy.profiles.find((p) => p.id === selected);
          const inherited = !picked && Policy.effectiveProfile(family, next, name.replace(/^\*\./u, ''));
          return {next, summary: name + ' → ' + (picked ? display(picked) : t('profilesGeneral')),
            extra: picked ? t('profilesStrict') : inherited ?
              t('profilesInherited', [display(inherited)]) : t('profilesGeneralHelp')};
        })).id = 'profiles-review-site';
        if (policy.assignments.length) {
          const search = field(pane, 'profilesSearch', 'profiles-search');
          search.type = 'search';
          const rows = add(pane, 'div', '', 'batch-list');
          const byId = new Map(policy.profiles.map((profile) => [profile.id, display(profile)]));
          Lists.pager(rows, {
            t, items: policy.assignments, search,
            matches: (item, query) => item.pattern.includes(query) ||
              byId.get(item.profileId).toLowerCase().includes(query),
            render(item) {
              const action = add(rows, 'button', item.pattern + ' · ' + byId.get(item.profileId), 'profile-item');
              action.type = 'button';
              action.onclick = () => {
                reset();
                host.value = item.pattern;
                sync();
                host.focus();
              };
            },
          });
        }
      }

      function groupPanel() {
        add(pane, 'p', t('profilesPriority'), 'bulk-help');
        const selectGroup = select(pane, 'profilesGroup', 'profiles-group',
            [['', t('profilesNewGroup')], ...policy.groups.map((g, i) =>
              [g.id, (i + 1) + '. ' + display(g) + (g.enabled ? '' : ' · ' + t('profilesPaused'))])]);
        const editor = add(pane, 'div', '', 'batch-pane');
        function load() {
          reset();
          editor.replaceChildren();
          const index = policy.groups.findIndex((g) => g.id === selectGroup.value);
          const current = policy.groups[index];
          const create = (groups) => ({...source, rulePolicy: {...policy, groups}});
          if (current) {
            const order = add(editor, 'div', '', 'bulk-row');
            for (const [direction, key] of [[-1, 'profilesUp'], [1, 'profilesDown']]) {
              const change = btn(order, key, () => review(() => ({
                next: {...source, rulePolicy: move(policy, current.id, direction)},
                summary: t('profilesPosition', [display(current), String(index + 1 + direction)]),
                group: true,
              })));
              change.disabled = index + direction < 0 || index + direction >= policy.groups.length;
              change.id = direction < 0 ? 'profiles-up' : 'profiles-down';
            }
            const remove = btn(order, 'profilesRemoveGroup', () => review(() => ({
              next: create(policy.groups.filter((g) => g.id !== current.id)),
              summary: t('profilesDeletingGroup', [display(current), number(current.domains.length)]),
              group: true,
            })));
            remove.id = 'profiles-group-remove';
          }
          const name = field(editor, 'profilesGroupName', 'profiles-group-name');
          name.maxLength = 64;
          name.value = current ? display(current) : '';
          const profile = select(editor, 'profilesChoose', 'profiles-group-target',
              [['', t('profilesPick')], ...list(policy.profiles)]);
          profile.value = current ? current.profileId : '';
          add(editor, 'p', t('profilesStrict'), 'bulk-help');
          const enabled = add(editor, 'label', '', 'bulk-agreement batch-item');
          const check = add(enabled, 'input');
          check.type = 'checkbox';
          check.id = 'profiles-enabled';
          check.checked = current ? current.enabled : true;
          add(enabled, 'span', t('profilesEnabled'));
          const text = field(editor, 'bulkDomains', 'profiles-domains', 'textarea');
          text.rows = 6;
          text.placeholder = 'example.com\n*.example.org';
          const sourceText = Lists.textWindow(text, t);
          sourceText.set(current ? current.domains.join('\n') : '');
          const actions = add(editor, 'div', '', 'bulk-row');
          const file = add(actions, 'input');
          file.type = 'file';
          file.hidden = true;
          btn(actions, 'bulkFile', () => file.click());
          file.accept = '.txt,text/plain';
          file.setAttribute('aria-label', t('bulkFile'));
          const hint = add(editor, 'p', t('bulkHelp'), 'bulk-help');
          if (current) {
            btn(actions, 'rulesDownload', () => {
              const url = win.URL.createObjectURL(new win.Blob([current.domains.join('\n')],
                  {type: 'text/plain;charset=utf-8'}));
              const link = add(editor, 'a');
              link.href = url;
              link.download = 'rcb-group.txt';
              link.click();
              link.remove();
              win.setTimeout(() => win.URL.revokeObjectURL(url), 1000);
            });
          }
          file.onchange = async () => {
            const selected = file.files[0];
            file.value = '';
            if (!selected) return;
            reset();
            const token = version;
            hint.textContent = t('bulkPreparing');
            try {
              const value = await Lists.readEditorFile(selected, editor, () => token !== version);
              if (value !== null) {
                sourceText.set(value);
                hint.textContent = t('profilesFileReady');
              }
            } catch (error) {
              if (token !== version) return;
              hint.textContent = t('bulkHelp');
              notice.textContent = t(error.message === 'bulkInputLimit' ? 'bulkInputLimit' : 'bulkFileFailed');
            }
          };
          const reviewGroup = btn(editor, 'rulesPreview', () => review(async (cancelled) => {
            if (!name.value.trim()) fail('PROFILE_NAME_INVALID');
            if (!profile.value) fail('PROFILE_REPLACE_REQUIRED');
            const parsed = await parseGroup(sourceText.value(), {cancelled});
            if (!parsed) return null;
            const entry = {id: current ? current.id : newId('g'), name: name.value.trim(),
              enabled: check.checked, profileId: profile.value, domains: parsed.domains};
            const before = new Set(current ? current.domains : []);
            const additions = entry.domains.reduce((sum, host) => sum + Number(!before.delete(host)), 0);
            const groups = policy.groups.slice();
            if (current) groups[index] = entry;
            else groups.push(entry);
            const title = display(policy.profiles.find((p) => p.id === entry.profileId));
            return {next: create(groups), group: true,
              summary: entry.name + ' → ' + title + ' · ' + t(entry.enabled ? 'profilesEnabled' : 'profilesPaused'),
              extra: t('rulesDifference', [number(additions), number(before.size)]) + ' ' +
                t('profilesGroupCounts', [number(entry.domains.length), number(parsed.duplicates)])};
          }));
          reviewGroup.id = 'profiles-review-group';
        }
        selectGroup.onchange = load;
        load();
      }

      function showMode() {
        reset();
        pane.replaceChildren();
        if (mode.value === 'profile') profilePanel();
        else if (!policy.profiles.length) {
          add(pane, 'p', t('profilesStart'), 'bulk-help');
          btn(pane, 'profilesNames', () => {
            mode.value = 'profile';
            showMode();
            mode.focus();
          });
        } else if (mode.value === 'site') sitePanel();
        else groupPanel();
      }

      mode.onchange = showMode;
      pane.addEventListener('input', reset);
      dialog.addEventListener('cancel', (event) => {
        if (busy) event.preventDefault();
      });
      dialog.addEventListener('close', () => {
        ++version;
        dialog.remove();
        if (doc.activeElement === doc.body) {
          const button = doc.querySelector('[data-rule-profiles]');
          if (button) button.focus();
        }
      }, {once: true});
      showMode();
      dialog.showModal();
      mode.focus();
    }
  }

  return Object.freeze({assign, removeProfile, move, changes, parseGroup, uniqueConnections, mount});
});
