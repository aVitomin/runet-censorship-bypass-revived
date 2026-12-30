'use strict';

/* global require */
(function(root, factory) {
  const node = typeof module === 'object' && module.exports;
  const api = factory(node ? require('./configuration-transfer') : root.rucbConfigurationTransfer,
      node ? require('./rule-budget') : root.rcbRuleBudget,
      node ? require('./routing-data-status') : root.rucbRoutingDataStatus,
      node ? require('./rule-actions') : root.rcbRuleActions);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.rcbSiteRuleList = api;
})(globalThis, function(Format, Budget, DataStatus, Actions) {
  const GROUPS = ['proxy', 'direct', 'whitelist'];
  const MAX_LINES = 250000;
  const MAX_INPUT_BYTES = 16 * 1024 * 1024;
  const PAGE_SIZE = 40;

  function normalize(value) {
    const domain = value.startsWith('*.');
    const raw = domain ? value.slice(2) : value;
    if (!raw || /[*/\\:@?#\s%]/u.test(raw)) return null;
    try {
      const host = Format.rulePattern(raw);
      if (host.length > 253 || (!host.includes('.') && host !== 'localhost')) return null;
      // Do not turn numeric shorthand into a different address.
      if (/^[\d.]+$/u.test(host) && (domain || host !== raw.replace(/\.$/u, ''))) return null;
      if (domain && !host.includes('.')) return null;
      return domain ? '*.' + host : host;
    } catch (_error) {
      return null;
    }
  }

  function rulesOf(family, config) {
    const assigned = new Set((config.rulePolicy && config.rulePolicy.assignments || []).map((row) => row.pattern));
    const buckets = family === 'firefox' ? GROUPS : ['exceptions', 'rules', 'whitelist'];
    return buckets.flatMap((bucket) => {
      const entries = family === 'firefox' ? config.rules[bucket] : config[bucket];
      return entries.map((entry, index) => {
        const pattern = typeof entry === 'string' ? entry : entry.pattern;
        const group = family === 'firefox' || bucket === 'whitelist' ?
          bucket : entry.action.toLowerCase();
        const disabled = entry.enabled === false;
        const locked = disabled || Boolean(entry.note) || group === 'proxy' && assigned.has(pattern) ||
          !GROUPS.includes(group) || pattern.startsWith('*') && !pattern.startsWith('*.');
        return {bucket, index, group, pattern, disabled, locked,
          inert: family === 'firefox' && pattern === '*'};
      });
    });
  }

  function textExport(rows, section) {
    const groups = section === 'legacy' ? GROUPS : [section];
    const byGroup = new Map(groups.map((group) => [group, new Set()]));
    let skipped = 0;
    for (const row of rows) {
      if (!byGroup.has(row.group)) continue;
      const name = normalize(row.pattern);
      if (row.disabled || !name || row.pattern !== name) skipped++;
      else byGroup.get(row.group).add(name);
    }
    let conflicts = 0;
    if (section === 'legacy') {
      const lookup = {direct: coverage(), proxy: coverage()};
      for (const group of Object.keys(lookup)) {
        for (const pattern of byGroup.get(group)) lookup[group].add(pattern);
      }
      for (const group of Object.keys(lookup)) {
        for (const pattern of byGroup.get(group)) {
          if (overlapsOpposite(lookup, {group, pattern})) conflicts++;
        }
      }
    }
    const parts = [...byGroup.values()];
    return {conflicts, text: parts.map((items) => [...items].join('\n')).join('\n====\n'),
      count: parts.reduce((total, items) => total + items.size, 0), skipped};
  }

  // Group is part of the key: membership in Auto and a manual route are independent.
  const keyOf = (row) => row.group + ':' + row.pattern;
  function removable(rows) {
    const first = new Map();
    const eligible = new Set();
    for (const row of rows) {
      const key = keyOf(row);
      if (first.has(key)) eligible.delete(first.get(key));
      else {
        first.set(key, row);
        if (!row.locked) eligible.add(row);
      }
    }
    return eligible;
  }

  async function replaceSection(family, config, group, text, options) {
    if (!['direct', 'proxy'].includes(group)) return {error: 'bulkSections'};
    const rows = rulesOf(family, config);
    const editable = removable(rows);
    const previous = new Map();
    const kept = rows.filter((row) => {
      if (row.group !== group || !editable.has(row) || normalize(row.pattern) !== row.pattern) return true;
      previous.set(row.pattern, row);
      return false;
    });
    const parsed = await reviewText(text, group, kept, options, true);
    if (!parsed || parsed.error) return parsed;
    const {invalid, conflicts, disabledLines} = parsed;
    if (invalid.length || conflicts.length) {
      return {error: 'bulkConflictReplace', invalid, conflicts, disabledLines};
    }
    // A valid line can already belong to a protected row in this section.
    // The conflict and error guards above still reject disabled or invalid input.
    if (!parsed.add.length && !parsed.duplicates) return {error: 'bulkEmptyReplace'};
    const add = parsed.add.filter(({pattern}) => !previous.delete(pattern));
    return reviewChanges(family, config, {add, remove: [...previous.values()], duplicates: parsed.duplicates,
      protectedOnly: !parsed.add.length,
      protectedCount: kept.filter((row) => row.group === group).length});
  }

  function reviewChanges(family, config, plan) {
    if (plan.error || !plan.add.length && !plan.remove.length) return plan;
    const next = applyChanges(family, config, plan);
    const issue = Budget.issue(family, next, config);
    if (issue) return {error: DataStatus.issueKey(issue)};
    // A profile beyond the current budget may shrink, but may not grow back.
    return Budget.issue(family, config, next) ? {...plan, noUndo: true} : plan;
  }

  function comparisonPattern(value) {
    // Compare aliases without changing the saved pattern or its row identity.
    return /[\u0080-\u{10ffff}]/u.test(value) ? normalize(value) || value : value;
  }

  function indexes(rows) {
    const lookup = {direct: coverage(), proxy: coverage()};
    for (const row of rows) {
      if (lookup[row.group] && !row.disabled && !row.inert) lookup[row.group].add(comparisonPattern(row.pattern));
    }
    return lookup;
  }

  function overlapsOpposite(lookup, row) {
    return row.group !== 'whitelist' &&
      lookup[row.group === 'direct' ? 'proxy' : 'direct'].overlaps(comparisonPattern(row.pattern));
  }

  function changeSelected(rows, chosen, visible, operation) {
    if (!['direct', 'proxy', 'remove'].includes(operation)) throw new TypeError('Unknown rule edit');
    const editable = removable(rows);
    const selection = new Set(chosen);
    const remove = visible.filter((row) => editable.has(row) && selection.has(row) &&
      row.group !== operation && row.group !== 'whitelist' && normalize(row.pattern) === row.pattern);
    if (operation === 'remove' || !remove.length) return {remove, add: []};
    const omit = new Set(remove);
    const other = rows.filter((row) => !omit.has(row));
    const lookup = indexes(other);
    const occupied = new Set(other.filter((row) => row.group !== 'whitelist').map((row) => comparisonPattern(row.pattern)));
    const add = remove.map(({pattern}) => ({group: operation, pattern}));
    if (add.some((row) => occupied.has(row.pattern) || overlapsOpposite(lookup, row))) {
      return {error: 'bulkConflictReplace'};
    }
    return {remove, add};
  }

  function applyChanges(family, config, change) {
    const fox = family === 'firefox';
    const current = fox ? config.rules : config;
    const updated = {...current};
    const buckets = fox ? GROUPS : ['exceptions', 'rules', 'whitelist'];
    for (const bucket of buckets) {
      const dropped = new Set(change.remove.filter((row) => row.bucket === bucket).map((row) => row.index));
      const inserted = change.add.filter((row) => (row.bucket || (fox ? row.group :
        row.group === 'whitelist' ? 'whitelist' : 'exceptions')) === bucket);
      if (!dropped.size && !inserted.length) continue;
      const values = current[bucket].filter((_row, index) => !dropped.has(index));
      const result = [];
      let cursor = 0;
      const position = (row) => row.index === undefined ? Infinity : row.index;
      for (const row of inserted.sort((a, b) => position(a) - position(b))) {
        const target = position(row);
        while (result.length < target && cursor < values.length) result.push(values[cursor++]);
        const entry = fox ? row.pattern : {pattern: row.pattern, enabled: true, note: ''};
        if (!fox && bucket !== 'whitelist') entry.action = row.group.toUpperCase();
        result.push(entry);
      }
      while (cursor < values.length) result.push(values[cursor++]);
      updated[bucket] = result;
    }
    return fox ? {...config, rules: updated} : updated;
  }

  // Keep the inverse operation small and private. Never retain entire settings
  // objects, proxy addresses, credentials or notes in the editor's undo entry.
  function reverseChanges(family, config, change, revision) {
    // A single import from another tab can replace every row, even when a
    // name remains at the same index. Only our own confirmed edit is known.
    const tracked = Number.isSafeInteger(change.revision);
    const exact = tracked && revision === change.revision;
    const uncertain = tracked && !exact && (revision !== change.revision + 1 ||
      revision !== change.localEdit);
    const rows = rulesOf(family, config);
    const editable = removable(rows);
    const current = new Map(rows.filter((row) => editable.has(row)).map((row) => [keyOf(row), row]));
    const remove = [];
    const skipped = new Set();
    for (const row of change.add) {
      const found = current.get(keyOf(row));
      const moved = found && row.bucket && (row.bucket !== found.bucket || row.index !== found.index);
      if (found && !uncertain && !moved) remove.push(found);
      else skipped.add(keyOf(row));
    }
    if (exact && !skipped.size) return {remove, add: change.remove, skipped: 0};

    const previous = new Set(change.remove.map((row) => row.pattern));
    const moves = new Set(change.add.filter((row) => previous.has(row.pattern)).map((row) => row.pattern));
    const reverted = new Set(remove.map((row) => row.pattern));
    const omitted = new Set(remove);
    const remaining = rows.filter((row) => !omitted.has(row));
    const lookup = indexes(remaining);
    const occupied = new Set(remaining.map((row) =>
      (row.group === 'whitelist' ? 'list:' : 'route:') + comparisonPattern(row.pattern)));
    const add = change.remove.filter((row) => {
      if (moves.has(row.pattern) && !reverted.has(row.pattern)) return false;
      const key = (row.group === 'whitelist' ? 'list:' : 'route:') + comparisonPattern(row.pattern);
      if (uncertain || occupied.has(key) ||
          overlapsOpposite(lookup, row)) {
        skipped.add(keyOf(row));
        return false;
      }
      return true;
    });
    // A selection move is one operation. Partially moving a wildcard and its
    // descendants could invalidate the checks above for the rows that remain.
    if (moves.size && skipped.size) return {remove: [], add: [], skipped: moves.size};
    return {remove, add, skipped: skipped.size};
  }

  // A new wildcard can cover an existing exact rule, and vice versa. Index both
  // directions so large pastes never compare every row with every other row.
  function coverage() {
    const names = new Set();
    const domains = new Set();
    const descendants = new Set();
    const legacy = new Set();
    function visit(name, callback) {
      for (let part = name; part;) {
        if (callback(part)) return true;
        const dot = part.indexOf('.');
        if (dot < 0) break;
        part = part.slice(dot + 1);
      }
      return false;
    }
    return {
      add(pattern) {
        const name = pattern.replace(/^\*\./u, '');
        if (name.startsWith('*')) {
          const suffix = name.slice(1);
          legacy.add(suffix);
          visit(suffix, (part) => { descendants.add(part); });
          return;
        }
        names.add(name);
        if (name !== pattern) domains.add(name);
        visit(name, (part) => { descendants.add(part); });
      },
      overlaps(pattern) {
        const name = pattern.replace(/^\*\./u, '');
        if (names.has(name) || name !== pattern && descendants.has(name)) return true;
        if (visit(name, (part) => domains.has(part))) return true;
        if (legacy.size) {
          for (let pos = 0; pos <= name.length; pos++) {
            if (legacy.has(name.slice(pos))) return true;
          }
        }
        return false;
      },
    };
  }

  // The synchronous view and the cancellable editor drain the same parser.
  function* scan(text, mode, existing, replacement = false) {
    if (!['proxy', 'direct', 'legacy'].includes(mode)) throw new TypeError('Unknown rule mode');
    const encoder = new TextEncoder();
    if (text.length > MAX_INPUT_BYTES || encoder.encode(text).length > MAX_INPUT_BYTES) {
      return {error: 'bulkInputLimit'};
    }
    const lines = text.split(/\r\n?|\n/u, MAX_LINES + 2);
    if (lines.length > MAX_LINES && (lines.length > MAX_LINES + 1 || lines[MAX_LINES])) {
      return {error: 'bulkInputLimit'};
    }
    const seen = new Set();
    const blocked = new Set();
    const index = {proxy: coverage(), direct: coverage()};
    const overlaps = (group, pattern) => group !== 'whitelist' &&
      index[group === 'direct' ? 'proxy' : 'direct'].overlaps(pattern);
    const result = {add: [], duplicates: 0, conflicts: [], invalid: [],
      proxy: 0, direct: 0, whitelist: 0};
    if (mode === 'legacy') result.conflictGroups = {proxy: 0, direct: 0, whitelist: 0};
    if (replacement) result.disabledLines = [];
    const pending = [];
    let processed = 0;
    for (const entry of existing) {
      if (++processed % 2048 === 0) yield 0;
      const pattern = comparisonPattern(entry.pattern.toLowerCase().trim().replace(/\.+$/u, ''));
      const group = entry.group;
      if (entry.disabled) {
        blocked.add((group === 'whitelist' ? 'list:' : 'route:') + pattern);
        continue;
      }
      seen.add(group + ':' + pattern);
      if (index[group] && !entry.inert) index[group].add(pattern);
    }
    let section = 0;
    for (const [i, raw] of lines.entries()) {
      if (i && i % 2048 === 0) yield i;
      const value = raw.split('#', 1)[0].trim();
      if (!value) continue;
      if (/^={2,}$/u.test(value)) {
        if (mode !== 'legacy' || ++section > 2) return {error: 'bulkSections'};
        continue;
      }
      const pattern = normalize(value);
      if (!pattern) {
        result.invalid.push(i + 1);
        continue;
      }
      const group = mode === 'legacy' ? GROUPS[section] : mode;
      const key = group + ':' + pattern;
      if (seen.has(key)) {
        result.duplicates++;
        continue;
      }
      seen.add(key);
      const disabled = blocked.has((group === 'whitelist' ? 'list:' : 'route:') + pattern);
      if (disabled || overlaps(group, pattern)) {
        result.conflicts.push(i + 1);
        if (replacement && disabled) result.disabledLines.push(i + 1);
        if (result.conflictGroups) result.conflictGroups[group]++;
        continue;
      }
      pending.push({pattern, group, line: i + 1});
    }
    // A row rejected by Saved must not disqualify an unrelated row in the paste.
    if (mode === 'legacy') {
      for (const {group, pattern} of pending) {
        if (++processed % 2048 === 0) yield lines.length;
        if (index[group]) index[group].add(pattern);
      }
    }
    for (const {pattern, group, line} of pending) {
      if (++processed % 2048 === 0) yield lines.length;
      if (mode === 'legacy' && overlaps(group, pattern)) {
        result.conflicts.push(line);
        result.conflictGroups[group]++;
        continue;
      }
      result.add.push({pattern, group});
      result[group]++;
    }
    // Replacement checks the full post-edit configuration, including paused
    // lists, against the previous size in reviewChanges.
    if (!replacement && result.add.length) {
      const issue = Budget.issue('list', existing.concat(result.add));
      if (issue) return {error: DataStatus.issueKey(issue)};
    }
    return result;
  }

  function preview(text, mode, existing) {
    const iterator = scan(text, mode, existing);
    let next;
    do { next = iterator.next(); } while (!next.done);
    return next.value;
  }

  async function reviewText(text, mode, existing, options = {}, replacement = false) {
    const iterator = scan(text, mode, existing, replacement);
    let slice = Date.now();
    while (!options.cancelled || !options.cancelled()) {
      const next = iterator.next();
      if (next.done) return next.value;
      if (options.progress) options.progress(next.value);
      if (options.pause) await options.pause(next.value);
      else if (Date.now() - slice >= 14) {
        await new Promise((resolve) => setTimeout(resolve, 0));
        slice = Date.now();
      }
    }
    return null;
  }

  async function readFile(file, cancelled = () => false, chunkSize = 256 * 1024) {
    if (file.size > MAX_INPUT_BYTES) throw new Error('bulkInputLimit');
    const decoder = new TextDecoder('utf-8', {fatal: true});
    const pieces = [];
    let bytes = 0;
    for (let offset = 0; offset < file.size; offset += chunkSize) {
      if (cancelled()) return null;
      const data = await file.slice(offset, offset + chunkSize).arrayBuffer();
      bytes += data.byteLength;
      if (bytes > MAX_INPUT_BYTES) throw new Error('bulkInputLimit');
      pieces.push(decoder.decode(data, {stream: true}));
    }
    pieces.push(decoder.decode());
    if (bytes !== file.size) throw new Error('bulkFileFailed');
    return cancelled() ? null : pieces.join('');
  }

  // A review started while the file is in flight would accept the old text
  // and invalidate the new read. Keep Cancel and switching editors available.
  async function readEditorFile(file, pane, cancelled) {
    const controls = [...pane.querySelectorAll('button:enabled, input:enabled, select:enabled, textarea:enabled')];
    for (const control of controls) control.disabled = true;
    try {
      return await readFile(file, cancelled);
    } finally {
      for (const control of controls) control.disabled = false;
    }
  }

  function appendRules(family, config, additions) {
    if (family === 'firefox') {
      const rules = {};
      for (const group of GROUPS) rules[group] = config.rules[group].slice();
      for (const {pattern, group} of additions) rules[group].push(pattern);
      return Object.assign({}, config, {rules});
    }
    const exceptions = config.exceptions.slice();
    const whitelist = config.whitelist.slice();
    for (const {pattern, group} of additions) {
      if (group === 'whitelist') whitelist.push({pattern, enabled: true, note: ''});
      else exceptions.push({pattern, action: group.toUpperCase(), enabled: true, note: ''});
    }
    return Object.assign({}, config, {exceptions, whitelist});
  }

  function element(parent, tag, text = '', className = '') {
    const node = parent.ownerDocument.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    parent.appendChild(node);
    return node;
  }

  function button(parent, label, action, primary = false) {
    const control = element(parent, 'button', label, primary ? 'ui-button primary' : 'ui-button');
    control.type = 'button';
    control.onclick = action;
    return control;
  }

  // Lay out at most a page of text. Browsers can spend considerably longer
  // painting 100k lines in a textarea than validating the same list in slices.
  const WINDOW_ROWS = 100;
  const WINDOW_CHARS = 65536;

  function textPages(value) {
    if (value.length < WINDOW_CHARS) return null;
    const source = value.replace(/\r\n?/gu, '\n');
    const rows = source.split('\n', MAX_LINES + 2);
    let overflow = rows.length > MAX_LINES + 1 || source.length > MAX_INPUT_BYTES ? source : null;
    let data = rows;
    let start = 0;
    let size = 0;
    let locked = false;
    function page() {
      return {first: start + 1, last: start + size, total: data.length, locked};
    }
    function show(first) {
      start = Math.min(Math.max(0, first - 1), data.length - 1);
      const slice = data.slice(start, start + WINDOW_ROWS);
      size = slice.length;
      const text = slice.join('\n');
      locked = overflow !== null || text.length > WINDOW_CHARS;
      return {...page(), text: locked ? text.slice(0, 2048) : text};
    }
    function change(next) {
      if (locked) throw new Error('READ_ONLY');
      const normalized = next.replace(/\r\n?/gu, '\n');
      const replacement = normalized.split('\n', MAX_LINES + 2);
      const before = data.slice(0, start);
      const after = data.slice(start + size);
      if (before.length + replacement.length + after.length > MAX_LINES + 1 ||
          normalized.length > MAX_INPUT_BYTES) {
        // Splitting is bounded for display. Keep the entire input for validation.
        overflow = before.concat(normalized, after).join('\n');
      }
      data = before.concat(replacement, after);
      // Refill a shortened page or carry excess lines onto the next page.
      // Both navigation directions keep the same 100-row anchors.
      if (replacement.length !== size || next.length > WINDOW_CHARS) return show(start + 1);
      return page();
    }
    return {show, change, value: () => overflow === null ? data.join('\n') : overflow};
  }

  function textWindow(field, t) {
    const doc = field.ownerDocument;
    const wrapper = field.closest('label') || field;
    const navigation = element(wrapper.parentNode, 'div', '', 'rule-pager bulk-pages');
    wrapper.after(navigation);
    navigation.hidden = true;
    const readOnly = field.readOnly;
    const fmt = (n) => n.toLocaleString(doc.documentElement.lang || undefined);
    const note = element(navigation, 'p', '', 'bulk-help');
    const prev = button(navigation, t('bulkPrevious'), () => show(range.first - WINDOW_ROWS));
    const status = element(navigation, 'span');
    status.setAttribute('role', 'status');
    const next = button(navigation, t('bulkNext'), () => show(range.last + 1));
    let pages = null;
    let range = null;
    let notifying = false;

    function describe(view) {
      range = view;
      prev.disabled = view.first === 1;
      next.disabled = view.last === view.total;
      field.readOnly = readOnly || view.locked;
      note.textContent = t(view.locked ? 'bulkTextLocked' : readOnly ? 'bulkExportPaged' : 'bulkTextPaged');
      status.textContent = t('bulkPage', [fmt(view.first), fmt(view.last), fmt(view.total)]);
    }

    function show(first) {
      if (field.disabled || !pages) return;
      const view = pages.show(first);
      field.value = view.text;
      field.scrollTop = 0;
      describe(view);
      field.focus();
    }

    function set(value, notify = false, first = 1) {
      pages = textPages(value);
      navigation.hidden = !pages;
      field.readOnly = readOnly;
      if (pages) {
        const view = pages.show(first);
        field.value = view.text;
        describe(view);
      } else field.value = value;
      if (notify) {
        notifying = true;
        try { field.dispatchEvent(new doc.defaultView.Event('input', {bubbles: true})); }
        finally { notifying = false; }
      }
    }

    if (!readOnly) {
      button(navigation, t('bulkClearText'), () => {
        if (field.disabled) return;
        set('', true);
        field.focus();
      });
      field.addEventListener('paste', (event) => {
        if (field.disabled || field.readOnly || !event.clipboardData) return;
        const text = event.clipboardData.getData('text/plain');
        const value = field.value;
        if (text.length + value.length < WINDOW_CHARS) return;
        event.preventDefault();
        const splice = value.slice(0, field.selectionStart) + text + value.slice(field.selectionEnd);
        if (pages) {
          pages.change(splice);
          set(pages.value(), true, range.first);
        } else set(splice, true);
        field.focus();
      });
      field.addEventListener('input', () => {
        if (notifying) return;
        if (pages && !range.locked) {
          const value = field.value;
          const cursor = field.selectionStart;
          let view = pages.change(value);
          if (view.text !== undefined && view.text !== value) {
            let offset = 0;
            if (!view.locked && cursor > view.text.length) {
              const lines = value.slice(0, cursor).split('\n');
              const skip = Math.floor((lines.length - 1) / WINDOW_ROWS) * WINDOW_ROWS;
              offset = skip ? lines.slice(0, skip).join('\n').length + 1 : 0;
              view = pages.show(view.first + skip);
            }
            field.value = view.text;
            if (!view.locked) field.setSelectionRange(cursor - offset, cursor - offset);
          }
          describe(view);
        } else if (pages || field.value.length >= WINDOW_CHARS) set(field.value);
      });
    }
    return {
      set,
      value: () => pages ? pages.value() : field.value,
      paged: () => Boolean(pages),
      locate(line) {
        if (pages) {
          show(Math.floor((line - 1) / WINDOW_ROWS) * WINDOW_ROWS + 1);
          if (range.locked) return;
          line -= range.first - 1;
        }
        let start = 0;
        for (let i = 1; i < line; i++) start = field.value.indexOf('\n', start) + 1;
        const end = field.value.indexOf('\n', start);
        field.focus();
        field.setSelectionRange(start, end < 0 ? field.value.length : end);
        field.scrollIntoView({block: 'center'});
        field.scrollTop = (line - 2) * parseFloat(doc.defaultView.getComputedStyle(field).lineHeight);
      },
    };
  }

  function lineLocator(parent, t) {
    const control = button(parent, '', null);
    control.dataset.lineLocator = '';
    function reset() {
      control.hidden = true;
      control.textContent = '';
      control.onclick = null;
    }
    function show(editor, {invalid, conflicts, disabledLines}, opposite) {
      const lines = conflicts.concat(invalid).sort((a, b) => a - b);
      if (!lines.length) return reset();
      let index = 0;
      const label = () => {
        const n = lines[index];
        const line = n.toLocaleString(parent.ownerDocument.documentElement.lang || undefined);
        if (!conflicts.includes(n)) return t('bulkInvalidLine', [line]);
        if (!opposite) return t('bulkLine', [line]);
        if (disabledLines.includes(n)) return t('rulesDisabledLine', [line]);
        return t('rulesOppositeLine', [line, t(opposite)]);
      };
      control.hidden = false;
      control.textContent = label();
      control.onclick = () => {
        editor.locate(lines[index]);
        index = (index + 1) % lines.length;
        control.textContent = label();
      };
    }
    reset();
    return {control, show, reset};
  }

  function reportSave(doc, {family, t}, message, undo, needsConnection) {
    const status = doc.querySelector('[data-bulk-status]');
    if (!status) return;
    status.textContent = message + (needsConnection ? ' ' + t('rulesNeedConnection') : '') +
      (undo ? ' ' + t('rulesUndoHelp') : '');
    const link = element(status, 'a', t(needsConnection ? 'rulesSetupConnection' : 'bulkOverview'));
    link.href = needsConnection ? (family === 'firefox' ? '#proxy-connections' : '#proxy-methods') : '#overview';
    status.focus();
  }

  function mount(parent, options) {
    const {t, snapshot} = options;
    const toolbar = element(parent, 'div', '', 'bulk-tools');
    const trigger = button(toolbar, t('bulkOpen'), () => {
      const current = snapshot();
      if (current.error) {
        status.textContent = t(current.error);
        status.focus();
        return;
      }
      openDialog(toolbar.ownerDocument, options, current);
    });
    trigger.dataset.bulkOpen = '';
    trigger.setAttribute('aria-haspopup', 'dialog');
    Actions.mount(toolbar, options, {element, button, pager, rulesOf, applyChanges, reverseChanges, reviewChanges,
      changeSelected, replaceSection, textExport, readEditorFile, textWindow,
      issueKey: DataStatus.issueKey, check: Budget.issue, reportSave, lineLocator});
    if (options.profiles) options.profiles.mount(toolbar, options);
    const status = element(toolbar, 'p', '', 'bulk-status');
    status.setAttribute('role', 'status');
    status.tabIndex = -1;
    status.dataset.bulkStatus = '';
    return trigger;
  }

  function openDialog(doc, options, current) {
    const {family, t, snapshot, save, refresh} = options;
    const dialog = element(doc.body, 'dialog', '', 'bulk-dialog');
    dialog.setAttribute('aria-labelledby', 'bulk-title');
    const content = element(dialog, 'div', '', 'bulk-content');
    element(content, 'h2', t('bulkTitle')).id = 'bulk-title';
    const label = element(content, 'label', '', 'bulk-field');
    element(label, 'span', t('bulkRoute'));
    const mode = element(label, 'select');
    mode.id = 'bulk-route';
    for (const [value, key] of [['proxy', 'bulkProxy'], ['direct', 'bulkDirect'], ['legacy', 'bulkLegacy']]) {
      element(mode, 'option', t(key)).value = value;
    }
    const header = element(content, 'div', '', 'bulk-row');
    const inputLabel = element(header, 'label', t('bulkDomains'));
    inputLabel.htmlFor = 'bulk-text';
    const reader = element(header, 'input');
    reader.type = 'file';
    reader.accept = '.txt,text/plain';
    reader.hidden = true;
    const file = button(header, t('bulkFile'), () => reader.click());
    const help = element(content, 'p', '', 'bulk-help');
    help.id = 'bulk-help';
    const input = element(content, 'textarea');
    input.id = 'bulk-text';
    input.setAttribute('aria-describedby', help.id);
    input.rows = 6;
    input.spellcheck = false;
    input.autocomplete = 'off';
    input.setAttribute('autocapitalize', 'none');
    input.placeholder = 'example.com\n*.example.org';
    const editor = textWindow(input, t);
    const progress = element(content, 'p', '', 'bulk-help');
    progress.setAttribute('role', 'status');
    const stats = element(content, 'div', '', 'bulk-summary');
    stats.setAttribute('role', 'status');
    stats.setAttribute('aria-atomic', 'true');
    const count = element(stats, 'strong');
    const breakdown = element(stats, 'p');
    const scope = element(stats, 'p');
    const issues = element(stats, 'p');
    const locator = lineLocator(content, t);
    const agreement = element(content, 'label', '', 'bulk-agreement');
    const confirm = element(agreement, 'input');
    confirm.type = 'checkbox';
    element(agreement, 'span', t('bulkAllowlist'));
    const note = element(content, 'p', t('bulkSaveHint'), 'bulk-help');
    const warning = element(content, 'p', '', 'bulk-feedback');
    warning.setAttribute('role', 'alert');
    const actions = element(content, 'div', '', 'bulk-row bulk-actions');
    const cancel = button(actions, t('bulkCancel'), () => dialog.close());
    const submit = button(actions, t('bulkSave'), commit, true);
    submit.id = 'bulk-save';

    let existing = rulesOf(family, current.config);
    let result;
    let timer;
    let busy = false;
    let reading = false;
    let revision = 0;

    function enable() {
      submit.disabled = busy || reading || !result || !result.add || !result.add.length ||
        Boolean(result.whitelist && !confirm.checked);
      cancel.disabled = busy;
      input.disabled = mode.disabled = confirm.disabled = busy || reading;
      file.disabled = busy || reading || editor.paged() || Boolean(input.value);
      locator.control.disabled = busy || reading;
    }

    async function review(hint = '') {
      const own = ++revision;
      clearTimeout(timer);
      submit.disabled = true;
      result = null;
      help.textContent = t(mode.value === 'legacy' ? 'bulkLegacyHelp' : 'bulkHelp');
      const text = editor.value();
      const reviewed = await reviewText(text, mode.value, text ? existing : [], {
        cancelled: () => revision !== own,
        progress(n) {
          if (!n || n % 16384 === 0) progress.textContent = n ?
            t('bulkProgress', [n.toLocaleString(doc.documentElement.lang || undefined)]) : t('bulkPreparing');
        },
      });
      if (!reviewed || own !== revision) return;
      result = reviewed;
      if (result.add && result.add.length && current.config.rulePolicy) {
        const issue = Budget.issue(family, appendRules(family, current.config, result.add), current.config);
        if (issue) result = {error: DataStatus.issueKey(issue)};
      }
      progress.textContent = '';
      warning.textContent = result.error ? t(result.error) : hint;
      if (result.conflictGroups && result.conflicts.length) {
        const skipped = t('bulkLegacyOmitted', GROUPS.map((group) =>
          result.conflictGroups[group].toLocaleString(doc.documentElement.lang || undefined)));
        const onlyAuto = result.whitelist && !result.proxy && !result.direct;
        warning.textContent = [hint, skipped, onlyAuto && t('bulkLegacyOnlyAuto')].filter(Boolean).join(' ');
      }
      stats.hidden = !text.trim() || Boolean(result.error);
      agreement.hidden = !result.whitelist;
      locator.reset();
      if (!stats.hidden) {
        const fmt = (n) => n.toLocaleString(doc.documentElement.lang || undefined);
        count.textContent = t('bulkCount', [fmt(result.add.length), fmt(result.duplicates)]);
        breakdown.textContent = mode.value === 'legacy' ?
          t('bulkGroups', [fmt(result.proxy), fmt(result.direct), fmt(result.whitelist)]) : '';
        const domains = result.add.filter((row) => row.pattern.startsWith('*.')).length;
        scope.textContent = domains ? t('bulkScopeCount', [fmt(domains)]) : '';
        issues.textContent = result.conflicts.length || result.invalid.length ?
          t('bulkSkipped', [fmt(result.conflicts.length), fmt(result.invalid.length)]) : '';
        locator.show(editor, result);
      }
      note.textContent = t(result.proxy && !current.canProxy ? 'bulkNoProxy' : 'bulkSaveHint');
      enable();
    }

    function schedule() {
      ++revision;
      clearTimeout(timer);
      progress.textContent = '';
      confirm.checked = false;
      result = null;
      submit.disabled = true;
      locator.reset();
      agreement.hidden = stats.hidden = true;
      warning.textContent = '';
      timer = setTimeout(review, 120);
    }

    function updateReview(latest) {
      if (latest.error || latest.revision === current.revision) return false;
      current = latest;
      existing = rulesOf(family, current.config);
      confirm.checked = false;
      review(t('bulkChanged'));
      return true;
    }

    async function commit() {
      if (busy || submit.disabled) return;
      busy = true;
      enable();
      warning.textContent = '';
      submit.textContent = t('bulkSaving');
      const amount = result.add.length;
      let read;
      let needsConnection;
      try {
        const latest = snapshot();
        if (latest.error) {
          warning.textContent = t(latest.error);
          return;
        }
        if (updateReview(latest)) return;
        needsConnection = result.proxy > 0 && !latest.canProxy;
        const next = appendRules(family, latest.config, result.add);
        read = await save(next, current.revision);
        if (read) Actions.rememberBatch(doc, {add: result.add, remove: []}, current.revision, family, next);
        else Actions.forget(doc);
      } catch (error) {
        // Keep the text, but never retry a write with an unseen revision.
        await refresh().catch(() => false);
        if (!updateReview(snapshot())) warning.textContent = t(DataStatus.issueKey(error.code) || 'bulkFailed');
        return;
      } finally {
        busy = false;
        submit.textContent = t('bulkSave');
        enable();
      }
      dialog.close();
      const count = amount.toLocaleString(doc.documentElement.lang || undefined);
      reportSave(doc, options, read ? t('bulkSaved', [count]) : t('bulkReadFailed'),
          read, read && needsConnection);
    }

    reader.addEventListener('change', async () => {
      const chosen = reader.files[0];
      reader.value = '';
      if (!chosen || busy || editor.paged() || input.value) return;
      if (chosen.size > MAX_INPUT_BYTES) {
        warning.textContent = t('bulkInputLimit');
        return;
      }
      const own = ++revision;
      clearTimeout(timer);
      reading = true;
      progress.textContent = t('bulkPreparing');
      enable();
      try {
        const text = await readFile(chosen, () => own !== revision);
        if (text === null) return;
        editor.set(text);
        review();
      } catch (error) {
        progress.textContent = '';
        warning.textContent = t(error.message === 'bulkInputLimit' ? 'bulkInputLimit' : 'bulkFileFailed');
      } finally {
        reading = false;
        enable();
        if (dialog.open) input.focus();
      }
    });
    input.addEventListener('input', schedule);
    mode.addEventListener('change', () => {
      clearTimeout(timer);
      confirm.checked = false;
      review();
    });
    confirm.addEventListener('change', enable);
    dialog.addEventListener('cancel', (event) => {
      if (busy) event.preventDefault();
    });
    dialog.addEventListener('close', () => {
      ++revision;
      clearTimeout(timer);
      dialog.remove();
      const trigger = doc.querySelector('[data-bulk-open]');
      if (trigger && doc.activeElement === doc.body) trigger.focus();
    }, {once: true});
    review();
    dialog.showModal();
    input.focus();
  }

  // Page by original indices. Search always covers the entire model, including
  // entries without a DOM node. Only the visible slice needs form controls.
  function pager(list, options) {
    const {items, search, matches, render, t} = options;
    const nav = element(list.parentNode, 'div', '', 'rule-pager');
    list.parentNode.insertBefore(nav, list);
    let offset = options.offset || 0;
    let indices = [];
    const previous = button(nav, t('bulkPrevious'), () => show(offset - PAGE_SIZE));
    const status = element(nav, 'span');
    status.tabIndex = -1;
    status.setAttribute('role', 'status');
    const next = button(nav, t('bulkNext'), () => show(offset + PAGE_SIZE));
    function show(start) {
      const focused = nav.ownerDocument.activeElement;
      const last = Math.max(0, Math.floor((indices.length - 1) / PAGE_SIZE) * PAGE_SIZE);
      offset = Math.min(Math.max(0, start), last);
      if (options.onPage) options.onPage(offset);
      const end = Math.min(offset + PAGE_SIZE, indices.length);
      previous.disabled = offset === 0;
      next.disabled = end === indices.length;
      previous.dataset.pageEdge = String(previous.disabled);
      next.dataset.pageEdge = String(next.disabled);
      previous.hidden = next.hidden = indices.length <= PAGE_SIZE;
      nav.hidden = !items.length || items.length <= PAGE_SIZE && !search.value;
      const fmt = (n) => n.toLocaleString(nav.ownerDocument.documentElement.lang || undefined);
      status.textContent = indices.length ?
        t('bulkPage', [fmt(offset + 1), fmt(end), fmt(indices.length)]) : t('bulkNoMatches');
      if ((focused === previous || focused === next) && focused.disabled && !nav.hidden) status.focus();
      list.replaceChildren();
      for (let i = offset; i < end; i++) render(items[indices[i]], indices[i]);
      if (options.rendered) options.rendered();
    }
    function filter(start = 0) {
      const query = search.value.trim().toLowerCase();
      const ascii = /[\u0080-\u{10ffff}]/u.test(query) ? normalize(query) : null;
      indices = [];
      items.forEach((item, index) => {
        if (!query && !options.alwaysMatch || matches(item, query) || ascii && matches(item, ascii)) indices.push(index);
      });
      show(start);
    }
    search.addEventListener('input', (event) => {
      if (event.stopPropagation) event.stopPropagation();
      if (options.onSearch) options.onSearch(search.value);
      filter();
    });
    search.addEventListener('change', (event) => event.stopPropagation());
    search.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') event.preventDefault();
    });
    filter(offset);
    return {filter, reveal(index) {
      search.value = '';
      if (options.onSearch) options.onSearch('');
      filter(Math.floor(index / PAGE_SIZE) * PAGE_SIZE);
    }};
  }

  return Object.freeze({activity: Actions.activity, forget: Actions.forget, verifiedEdit: Actions.verifiedEdit,
    textExport, replaceSection, reviewChanges, changeSelected, applyChanges, reverseChanges,
    preview, reviewText, readFile, readEditorFile, textPages, textWindow, rulesOf, appendRules, mount, pager,
    PAGE_SIZE, MAX_INPUT_BYTES, MAX_LINES});
});
