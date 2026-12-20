'use strict';

(function(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.rcbRuleBudget = api;
})(globalThis, function() {
  const MAX_RULES = 100000;
  const MAX_PATTERN_BYTES = 8 * 1024 * 1024;
  const EMPTY_BYTES = JSON.stringify({direct: [], proxy: [], whitelist: []}).length;

  // Measure only the serialized patterns. Storage and transfer have additional,
  // independent costs (metadata, saved/active generations and backup framing).
  function measure(family, config) {
    const seen = new Set();
    let count = 0;
    let bytes = EMPTY_BYTES;
    const add = (group, value) => {
      const pattern = typeof value === 'string' ? value : value.pattern;
      if (typeof pattern !== 'string') throw new TypeError('Invalid rule');
      bytes += /^[\x20-\x21\x23-\x5b\x5d-\x7e]*$/u.test(pattern) ?
        pattern.length + 2 : new TextEncoder().encode(JSON.stringify(pattern)).length;
      if (seen.has(group)) bytes++;
      else seen.add(group);
      count++;
    };
    if (family === 'chromium') {
      for (const list of [config.exceptions, config.rules]) {
        for (const row of list || []) add(row.action === 'DIRECT' ? 'direct' : 'proxy', row);
      }
      for (const row of config.whitelist || []) add('whitelist', row);
    } else if (family === 'firefox') {
      for (const group of ['direct', 'proxy', 'whitelist']) {
        for (const row of config.rules[group]) add(group, row);
      }
    } else if (family === 'portable') {
      const pattern = (row) => row.scope === 'domain' ? '*.' + row.host : row.host;
      for (const row of config.routes) add(row.mode === 'direct' ? 'direct' : 'proxy', pattern(row));
      for (const row of config.allowlist) add('whitelist', pattern(row));
    } else if (family === 'list') {
      for (const row of config) add(row.group, row);
    } else throw new TypeError('Unknown rule family');
    if (family !== 'list' && config.rulePolicy) {
      for (const group of config.rulePolicy.groups) {
        bytes += 2;
        for (const pattern of group.domains) add(group, pattern);
      }
    }
    return {count, bytes};
  }

  function issue(family, next, prior) {
    const {count, bytes} = measure(family, next);
    const tooMany = count > MAX_RULES;
    // The original Firefox schema accepted all structurally valid 4096-row sets.
    const tooLarge = bytes > MAX_PATTERN_BYTES && !(family === 'firefox' && count <= 4096);
    if (!tooMany && !tooLarge) return null;
    const old = prior && measure(family, prior);
    if (tooMany && (!old || count > old.count)) return 'RULE_COUNT_LIMIT';
    if (tooLarge && (!old || bytes > old.bytes)) return 'RULE_BYTES_LIMIT';
    return null;
  }

  return Object.freeze({measure, issue, MAX_RULES, MAX_PATTERN_BYTES});
});
