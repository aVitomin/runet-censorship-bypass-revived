'use strict';

const Assert = require('node:assert/strict');
const Lists = require('../../shared/site-rule-list');
const Format = require('../../shared/configuration-transfer');
const Budget = require('../../shared/rule-budget');
const Firefox = require('../../firefox/background/settings-control');
const Transfer = require('../../firefox/background/configuration-transfer');

describe('Additive site lists', function() {
  const unrelated = {direct: ['keep.example'], proxy: [], whitelist: ['allowed.example']};

  it('recognizes saved IDN aliases without rewriting the existing row', function() {
    const site = 'пример.рф';
    for (const group of ['proxy', 'direct']) {
      const row = {pattern: site, group};
      const preview = Lists.preview('xn--e1afmkfd.xn--p1ai', 'proxy', [row]);
      Assert.deepEqual(preview.add, []);
      Assert.equal(preview.duplicates, group === 'proxy' ? 1 : 0);
      Assert.deepEqual(preview.conflicts, group === 'direct' ? [1] : []);
      Assert.equal(row.pattern, site);
    }
  });

  it('uses the same host syntax for individual rules and portable names', function() {
    Assert.equal(Format.rulePattern('*.Пример.рф.'), '*.xn--e1afmkfd.xn--p1ai');
    Assert.equal(Format.rulePattern('[2001:0db8::1]'), '2001:db8::1');
    Assert.equal(Format.rulePattern('localhost'), 'localhost');
    for (const invalid of ['a.test:443', 'bad..test', '127.1', '*.[::1]', '[::1', 'host.test/path']) {
      Assert.throws(() => Format.rulePattern(invalid), {code: 'TRANSFER_INVALID'});
    }
  });

  it('ignores comments and counts repeated canonical hosts without widening them', function() {
    const input = '\ufeff  Пример.рф. # label\r\nxn--e1afmkfd.xn--p1ai\r\n\n# note\n' +
      'WWW.Example.org.\nwww.example.org\n*.example.org\n*.example.org\n';
    const result = Lists.preview(input, 'proxy', []);
    Assert.deepEqual(result.add.map((r) => r.pattern),
        ['xn--e1afmkfd.xn--p1ai', 'www.example.org', '*.example.org']);
    Assert.equal(result.duplicates, 3);
    Assert.deepEqual(result.conflicts, []);
    Assert.deepEqual(result.invalid, []);
  });

  it('never sends URL credentials, malformed data or unrestricted wildcards to the preview', function() {
    const rows = ['*', '*.com', '*legacy.test', 'some host', '<tag>', 'try@example.com',
      'https://user:pass@private.example/secret', 'a.example?token=hidden', 'bad..test',
      '*.127.0.0.1', 'a.example:8080', '127.1', 'x*evil.net', '.foo.example'];
    const preview = Lists.preview(rows.join('\n'), 'direct', []);
    Assert.deepEqual(preview.invalid, rows.map((_, i) => i + 1));
    Assert.deepEqual(preview.add, []);
    Assert.doesNotMatch(JSON.stringify(preview), /user|pass|secret|hidden|private/);
  });

  it('preserves disabled and imported rules, notes and unrelated settings in both Chrome buckets', function() {
    const config = {exceptions: [{pattern: 'disabled.example', action: 'DIRECT', enabled: false}],
      rules: [{pattern: 'keep.example', action: 'PROXY', enabled: true, note: 'preserve'},
        {pattern: '*.direct.example', action: 'DIRECT', enabled: true}],
      whitelist: [{pattern: 'allow.example', enabled: true}], unrelated: 'unchanged'};
    const original = JSON.stringify(config);
    const input = 'KEEP.example\nchild.direct.example\nDISABLED.example.\nnew.example';
    const preview = Lists.preview(input, 'proxy', Lists.rulesOf('chromium', config));
    Assert.equal(preview.duplicates, 1);
    Assert.deepEqual(preview.conflicts.sort(), [2, 3]);
    const next = Lists.appendRules('chromium', config, preview.add);
    Assert.equal(JSON.stringify(config), original);
    Assert.deepEqual(next.rules, config.rules);
    Assert.deepEqual(next.whitelist, config.whitelist);
    Assert.equal(next.unrelated, 'unchanged');
    Assert.equal(next.exceptions.length, 2);
    Assert.equal(next.exceptions[0].enabled, false);
    Assert.equal(next.exceptions[1].pattern, 'new.example');
  });

  it('requires the legacy format explicitly and skips conflicting lines on both sides', function() {
    const input = 'via.example\npair.example\n*.family.example\n====\n' +
      'direct.example\npair.example\nsub.family.example\n====\nallow.example\nallow.example';
    Assert.equal(Lists.preview(input, 'proxy', []).error, 'bulkSections');
    Assert.equal(Lists.preview('alone.example', 'legacy', []).proxy, 1);
    Assert.equal(Lists.preview(input + '\n====', 'legacy', []).error, 'bulkSections');
    const preview = Lists.preview(input, 'legacy', []);
    Assert.deepEqual(preview.conflicts, [2, 3, 6, 7]);
    Assert.equal(preview.duplicates, 1);
    Assert.equal(preview.whitelist, 1);
    const merged = Lists.appendRules('firefox', {rules: unrelated}, preview.add);
    Assert.deepEqual(merged.rules, {direct: ['keep.example', 'direct.example'],
      proxy: ['via.example'], whitelist: ['allowed.example', 'allow.example']});
    Assert.deepEqual(unrelated.proxy, []);
  });

  it('does not let a rejected legacy wildcard hide another valid direct entry', function() {
    const saved = [{group: 'direct', pattern: 'a.example.test'}];
    const value = Lists.preview('*.example.test\n====\na.example.test\nb.example.test', 'legacy', saved);
    Assert.deepEqual(value.conflicts, [1]);
    Assert.equal(value.duplicates, 1);
    Assert.deepEqual(value.add, [{group: 'direct', pattern: 'b.example.test'}]);
  });

  it('retains the browser-specific meaning of a previously stored bare star', function() {
    const ff = Lists.rulesOf('firefox', {rules: {proxy: ['*'], direct: [], whitelist: []}});
    const ch = Lists.rulesOf('chromium', {exceptions: [{pattern: '*', action: 'PROXY'}],
      rules: [], whitelist: []});
    Assert.equal(Lists.preview('new.example', 'direct', ff).direct, 1);
    Assert.deepEqual(Lists.preview('new.example', 'direct', ch).conflicts, [1]);
    const old = [{pattern: '*legacy.family.test', group: 'proxy'}];
    Assert.deepEqual(Lists.preview('*.family.test', 'direct', old).conflicts, [1]);
  });

  it('does not shadow another saved host with a wildcard or ignore legacy suffixes', function() {
    const saved = ['a.family.example', '*protected.test', '*.wild.example'].map((pattern) =>
      ({pattern, group: 'proxy'}));
    const result = Lists.preview('*.family.example\nnotfamily.example\nanyprotected.test\n' +
      'wild.example\nchild.wild.example\n*.example', 'direct', saved);
    Assert.deepEqual(result.conflicts, [1, 3, 4, 5]);
    Assert.deepEqual(result.add, [{group: 'direct', pattern: 'notfamily.example'}]);
    Assert.deepEqual(result.invalid, [6]);
  });

  it('round-trips 20,000 rules and skips 1,000 repeats without touching existing groups', function() {
    const settings = Object.assign(Firefox.createDefaultSettings(), {rules: unrelated});
    const names = Array.from({length: 20000}, (_, i) => 's' + i + '.example');
    const text = names.concat(names.slice(0, 1000)).join('\r\n');
    const result = Lists.preview(text, 'proxy', Lists.rulesOf('firefox', settings));
    Assert.equal(result.proxy, 20000);
    Assert.equal(result.duplicates, 1000);
    const next = Lists.appendRules('firefox', settings, result.add);
    const repeat = Lists.preview(text, 'proxy', Lists.rulesOf('firefox', next));
    Assert.equal(repeat.duplicates, 21000);
    Assert.equal(repeat.add.length, 0);
    const file = Format.create(Transfer.fromSettings(next), {
      exportedAt: '2026-09-20T00:00:00.000Z', browser: {family: 'firefox', version: '154'},
      extensionVersion: '1.3.1', locale: 'ru', platform: 'win',
    });
    const parsed = Format.parse(JSON.stringify(file, null, 2));
    Assert.deepEqual(Transfer.toSettings(parsed.configuration).settings.rules, next.rules);
    Assert.deepEqual(next.rules.direct, unrelated.direct);
    Assert.deepEqual(next.rules.whitelist, unrelated.whitelist);
  });

  it('rejects oversize input, total pattern bytes and count without offering a partial save', function() {
    Assert.equal(Lists.preview('a\n'.repeat(Lists.MAX_LINES + 1), 'proxy', []).error, 'bulkInputLimit');
    Assert.equal(Lists.preview('ы'.repeat(Lists.MAX_INPUT_BYTES / 2 + 1), 'proxy', []).error, 'bulkInputLimit');
    const rows = Array.from({length: Budget.MAX_RULES}, (_, i) => 'h' + i + '.example');
    Assert.equal(Lists.preview(rows.join('\n'), 'direct', []).direct, Budget.MAX_RULES);
    Assert.equal(Lists.preview(rows.join('\n'), 'direct', [{group: 'direct', pattern: 'saved.test'}]).error,
        'ruleCountLimit');
    const long = rows.map((host) => 'a'.repeat(58) + '.' + 'b'.repeat(35) + '.' + host).join('\n');
    Assert.deepEqual(Lists.preview(long, 'direct', []), {error: 'ruleBytesLimit'});
  });
});
