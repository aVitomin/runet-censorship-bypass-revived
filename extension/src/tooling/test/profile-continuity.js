'use strict';
const Assert = require('node:assert/strict');
const {loadBackgroundModules} = require('../../chromium/test/background-modules');
const Site = require('../../firefox/background/site-control');
const Options = require('../../firefox/pages/options');
const Settings = require('../../firefox/background/settings-control');
const FF = require('../../firefox/background/configuration-transfer');
const Format = require('../../shared/configuration-transfer');

describe('Profile continuity during explicit site edits', function() {
  const pattern = 'www.example.org';
  const binding = {pattern, profileId: 'p1'};
  const policy = {profiles: [{id: 'p1', name: 'Only', kind: 'own', type: 'HTTP', host: '127.0.0.1', port: 8910}],
    assignments: [binding], groups: []};

  it('carries the same endpoint to an expanded and narrowed scope in both popup writers', function() {
    const {mv3SiteScope} = loadBackgroundModules();
    const chrome = {exceptions: [{pattern, action: 'PROXY', enabled: true}], rulePolicy: policy};
    const settings = {rules: {proxy: [pattern], direct: [], whitelist: []}, rulePolicy: policy};
    const patterns = Site.patternsForHost(pattern);
    const domain = mv3SiteScope.setHostMode(chrome, pattern, 'proxy', 'domain');
    const ff = Site.applyRoute(settings, patterns, 'PROXY', 'DOMAIN');
    const expected = [{pattern: '*.example.org', profileId: 'p1'}];
    Assert.deepEqual(domain.rulePolicy.assignments, expected);
    Assert.deepEqual(ff.rulePolicy.assignments, expected);
    Assert.deepEqual(mv3SiteScope.setHostMode(domain, pattern, 'proxy', 'host').rulePolicy, policy);
    Assert.deepEqual(Site.applyRoute(ff, patterns, 'PROXY', 'HOST').rulePolicy, policy);
    Assert.deepEqual(Site.applyRoute(ff, patterns, 'DIRECT', 'HOST').rulePolicy.assignments, []);
    Assert.deepEqual(mv3SiteScope.setHostMode(domain, pattern, 'auto', 'host').rulePolicy.assignments, []);
    Assert.deepEqual(policy.assignments, [binding]);
  });

  it('keeps canonical case and scope edits attached to their Firefox row after removals', function() {
    const rules = {proxy: ['first.example', pattern], direct: [], whitelist: []};
    const rows = Options.ruleRowsFromRules(rules, policy);
    rows.shift();
    rows[0].host = 'WWW.EXAMPLE.ORG.';
    const current = {rules, rulePolicy: policy};
    Assert.deepEqual(Options.withRuleEdits(current, rows).rulePolicy, policy);
    rows[0].host = 'example.org';
    rows[0].scope = 'DOMAIN';
    Assert.deepEqual(Options.withRuleEdits(current, rows).rulePolicy.assignments,
        [{pattern: '*.example.org', profileId: 'p1'}]);
    rows[0].route = 'AUTO';
    Assert.deepEqual(Options.withRuleEdits(current, rows).rulePolicy.assignments, []);
    Assert.deepEqual(current.rulePolicy.assignments, [binding]);
  });

  it('retains the Firefox timeout through portable settings without truncation', function() {
    const settings = Settings.createDefaultSettings();
    settings.localTor.failoverTimeoutSeconds = 3601;
    const candidate = FF.fromSettings(settings);
    const backup = Format.create(candidate, {exportedAt: '2026-01-01T00:00:00Z',
      browser: {family: 'firefox', version: '159'}, extensionVersion: '1.3.1', locale: 'ru', platform: 'win'});
    Assert.equal(backup.schemaVersion, 2);
    const read = Format.parse(Format.stringifyExport(backup));
    Assert.equal(FF.toSettings(read.configuration).settings.localTor.failoverTimeoutSeconds, 3601);
  });
});
