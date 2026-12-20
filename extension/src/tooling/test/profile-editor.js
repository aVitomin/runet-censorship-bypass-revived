'use strict';
const Assert = require('node:assert/strict');

describe('Profile editor operations', function() {
  const proxies = [8001, 8002].map((port) => ({host: '127.0.0.1', port, enabled: true, type: 'HTTP'}));
  const setup = () => ({rules: {proxy: [], direct: ['*.direct.example'], whitelist: []},
    ownProxies: proxies, rulePolicy: {profiles: proxies.map(({type, host, port}, i) =>
      ({type, host, port, kind: 'own', name: 'Proxy ' + i, id: 'p' + i})), assignments: [], groups: []}});
  it('creates one explicit assignment, rebinds it, then removes only the assignment', function() {
    const Editor = require('../../shared/profile-editor');
    const before = setup();
    const first = Editor.assign('firefox', before, 'Watch.Example.', 'p1');
    Assert.deepEqual(first.rules.proxy, ['watch.example']);
    Assert.deepEqual(first.rulePolicy.assignments, [{pattern: 'watch.example', profileId: 'p1'}]);
    const second = Editor.assign('firefox', first, 'watch.example', 'p0');
    Assert.equal(second.rulePolicy.assignments[0].profileId, 'p0');
    const after = Editor.assign('firefox', second, 'watch.example', '');
    Assert.deepEqual(after.rules.proxy, ['watch.example']);
    Assert.deepEqual(after.rulePolicy.assignments, []);
    Assert.deepEqual(before, setup());
    Assert.throws(() => Editor.assign('firefox', before, 'sub.direct.example', 'p1'));
    Assert.throws(() => Editor.assign('firefox', before, 'https://private.example/foo', 'p1'));
  });

  it('refuses to remove an in-use profile and updates dependencies atomically', function() {
    const Editor = require('../../shared/profile-editor');
    const before = Editor.assign('firefox', setup(), 'new.example', 'p0');
    before.rulePolicy.groups = [{id: 'g1', name: 'Work', domains: ['a.test'], enabled: false, profileId: 'p0'}];
    Assert.throws(() => Editor.removeProfile(before.rulePolicy, 'p0'), {code: 'RULE_PROFILE_REQUIRED'});
    const next = Editor.removeProfile(before.rulePolicy, 'p0', 'p1');
    Assert.equal(next.profiles.length, 1);
    Assert.equal(next.assignments[0].profileId, 'p1');
    Assert.equal(next.groups[0].profileId, 'p1');
    Assert.equal(before.rulePolicy.assignments[0].profileId, 'p0');
    Assert.throws(() => Editor.removeProfile(before.rulePolicy, 'p0', 'p0'));
    Assert.throws(() => Editor.removeProfile(before.rulePolicy, 'p0', 'missing'));
  });

  it('only assigns existing editable hosts or explicit, nonconflicting additions in Chrome', function() {
    const Editor = require('../../shared/profile-editor');
    const data = setup();
    const cfg = {...data, exceptions: [{pattern: 'disabled.example', action: 'PROXY', enabled: false}],
      rules: [{pattern: 'existing.example', action: 'PROXY', enabled: true, note: 'kept'}], whitelist: []};
    Assert.throws(() => Editor.assign('chromium', cfg, 'disabled.example', 'p1'));
    const next = Editor.assign('chromium', cfg, 'existing.example', 'p1');
    Assert.deepEqual(next.rules, cfg.rules);
    Assert.equal(next.exceptions.length, 1);
    Assert.equal(next.rulePolicy.assignments.length, 1);
    Assert.throws(() => Editor.assign('chromium', cfg, '*', 'p1'));
  });

  it('distinguishes oversized group input from invalid domains and counts duplicates', async function() {
    const Editor = require('../../shared/profile-editor');
    const Lists = require('../../shared/site-rule-list');
    await Assert.rejects(Editor.parseGroup('test.example\n'.repeat(Lists.MAX_LINES + 1)),
        {code: 'PROFILE_INPUT_LIMIT'});
    await Assert.rejects(Editor.parseGroup('bad host'), {code: 'PROFILE_GROUP_INVALID'});
    Assert.deepEqual(await Editor.parseGroup('test.example\ntest.example'),
        {domains: ['test.example'], duplicates: 1});
  });

  it('stops work on stale group reviews', async function() {
    const Editor = require('../../shared/profile-editor');
    let cancelled = false;
    const value = await Editor.parseGroup('test.example\n'.repeat(35000), {
      cancelled: () => cancelled, pause: () => { cancelled = true; },
    });
    Assert.equal(value, null);
  });

  it('counts changed ownership without changing order inside groups', function() {
    const Editor = require('../../shared/profile-editor');
    const before = setup().rulePolicy;
    const one = {id: 'g1', name: 'Work', enabled: true, profileId: 'p0', domains: ['*.both.test', 'a.test']};
    const two = {id: 'g2', name: 'Home', enabled: true, profileId: 'p1', domains: ['b.both.test']};
    before.groups = [one, two];
    const moved = Editor.move(before, 'g2', -1);
    Assert.equal(moved.groups[0].id, 'g2');
    Assert.equal(before.groups[0].id, 'g1');
    const changes = Editor.changes(before, moved);
    Assert.ok(changes.examples.includes('b.both.test'));
    Assert.equal(changes.count, 1);
  });

  it('warns before assigning a saved Proxy entry covered by Direct', function() {
    const Editor = require('../../shared/profile-editor');
    const settings = setup();
    settings.rules.proxy.push('already.direct.example');
    Assert.throws(() => Editor.assign('firefox', settings, 'already.direct.example', 'p1'),
        {code: 'PROFILE_HOST_CONFLICT'});
  });
});
