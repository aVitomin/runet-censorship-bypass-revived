'use strict';

const Assert = require('node:assert/strict');

describe('Personal rule admission', function() {
  const pattern = (n) => 's' + n + '.example';
  const ff = (direct, proxy = [], whitelist = []) => ({rules: {direct, proxy, whitelist}});
  const ch = (exceptions, rules = [], whitelist = []) => ({exceptions, rules, whitelist});
  it('uses the same budget for a single addition and mixed buckets on both targets', function() {
    const budget = require('../../shared/rule-budget');
    const names = Array.from({length: budget.MAX_RULES - 1}, (_, i) => pattern(i));
    const a = ff(names, [], ['one.example']);
    const entries = names.map((value) => ({pattern: value, enabled: false}));
    const b = ch([], entries, [{pattern: 'one.example'}]);
    Assert.equal(budget.issue('firefox', a), null);
    Assert.equal(budget.issue('chromium', b), null);
    Assert.equal(budget.issue('firefox', ff(names, ['two.example'], ['one.example']), a),
        'RULE_COUNT_LIMIT');
    Assert.equal(budget.issue('chromium', ch([{pattern: 'two.example'}], entries, b.whitelist), b),
        'RULE_COUNT_LIMIT');
    Assert.deepEqual(budget.measure('chromium', b), budget.measure('firefox', a));
  });

  it('measures serialized names rather than visible letters or notes', function() {
    const budget = require('../../shared/rule-budget');
    const hosts = ['*.домен.пример', 'foo.example', 'user"input.test'];
    const ffData = ff(hosts);
    const chData = ch(hosts.map((value) => ({pattern: value, note: 'note'.repeat(100)})));
    const bytes = Buffer.byteLength(JSON.stringify(ffData.rules));
    Assert.equal(budget.measure('firefox', ffData).bytes, bytes);
    Assert.equal(budget.measure('chromium', chData).bytes, bytes);
  });

  it('keeps grandfathered profiles usable and declines further growth', function() {
    const budget = require('../../shared/rule-budget');
    const long = ['a'.repeat(63), 'a'.repeat(63), 'a'.repeat(63), 'a'.repeat(61)].join('.');
    const names = Array(Math.max(4097, Math.ceil(budget.MAX_PATTERN_BYTES / 256))).fill(long);
    Assert.equal(budget.issue('firefox', ff(names.slice(0, 4096))), null);
    Assert.equal(budget.issue('firefox', ff(names)), 'RULE_BYTES_LIMIT');
    const old = ch(names.map((value) => ({pattern: value})));
    const reduced = ch(old.exceptions.slice(1));
    Assert.equal(budget.issue('chromium', old, old), null);
    Assert.equal(budget.issue('chromium', reduced, old), null);
    Assert.equal(budget.issue('chromium', old, reduced), 'RULE_BYTES_LIMIT');
  });
});
