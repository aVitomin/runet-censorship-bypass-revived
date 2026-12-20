'use strict';
const Assert = require('node:assert/strict');
const Routing = require('../../shared/routing-contract');
const Budget = require('../../shared/rule-budget');

describe('Explicit profiles and ordered groups', function() {
  const endpoint = (port) => ({kind: 'own', type: 'HTTP', host: '127.0.0.1', port});
  it('uses the same host syntax for new connections and assignable endpoints', function() {
    const Policy = require('../../shared/rule-policy');
    for (const host of ['proxy.example', 'LAN', '127.0.0.1', '::1', '[2001:db8::1]']) {
      Assert.equal(Policy.validProxyHost(host), true, host);
    }
    for (const host of ['', ' ', 'https://proxy.example/', 'host:123', 'host:port:x', 'bad..test', 'u@host']) {
      Assert.equal(Policy.validProxyHost(host), false, host);
    }
  });

  const first = endpoint(8011);
  const second = endpoint(8012);
  const policy = () => ({
    profiles: [{...first, id: 'p-11', name: 'Основной'}, {...second, id: 'p-12', name: 'Запасной'}],
    assignments: [{pattern: 'exact.test', profileId: 'p-12'}],
    groups: [
      {id: 'g-01', name: 'Работа', enabled: true, profileId: 'p-11', domains: ['*.both.test', 'only.test']},
      {id: 'g-02', name: 'Home', enabled: true, profileId: 'p-12', domains: ['sub.both.test']},
    ],
  });
  const settings = () => ({rules: {proxy: ['exact.test'], direct: [], whitelist: []},
    ownProxies: [first, second].map((e) => ({...e, enabled: true})), rulePolicy: policy()});

  it('uses stable profile identity after reorder and rename without storing credentials', function() {
    const Policy = require('../../shared/rule-policy');
    const config = settings();
    config.ownProxies.reverse();
    config.ownProxies[0].credentials = {username: 'private'};
    config.rulePolicy.profiles[1].name = 'Другой';
    const value = Policy.canonical('firefox', config);
    Assert.equal(Policy.choose(value, 'EXACT.test.', 'manual').port, second.port);
    Assert.equal(Policy.effectiveName('firefox', config, 'exact.test'), 'Другой');
    Assert.equal(Policy.choose(value, 'child.exact.test', 'manual'), null);
    Assert.doesNotMatch(JSON.stringify(Policy.catalog('firefox', config)), /credential|private/);
    Assert.ok(Policy.sameEndpoint({...first, type: 'PROXY'}, first));
  });

  it('keeps the first enabled list and independent plain and wildcard scopes', function() {
    const Policy = require('../../shared/rule-policy');
    const data = settings();
    const active = Policy.canonical('firefox', data);
    Assert.equal(Policy.choose(active, 'sub.both.test', 'group').port, first.port);
    Assert.equal(Policy.choose(active, 'both.test', 'group').port, first.port);
    Assert.equal(Policy.choose(active, 'other.only.test', 'group'), null);
    data.rulePolicy.groups[0].enabled = false;
    Assert.equal(Policy.choose(Policy.canonical('firefox', data), 'sub.both.test', 'group').port, second.port);
    data.rulePolicy.groups.reverse();
    data.rulePolicy.groups[1].enabled = true;
    Assert.equal(Policy.choose(Policy.canonical('firefox', data), 'sub.both.test', 'group').port, second.port);
    Assert.equal(Policy.choose(active, 'sub.both.test', 'group').port, first.port);
  });

  it('projects only the winning assignment and marks a real removal explicitly', function() {
    const Policy = require('../../shared/rule-policy');
    const data = settings();
    const host = 'sub.both.test';
    const project = (saved) => Policy.popupAssignments('firefox', data, saved, host);
    const group = {source: 'group', pattern: '*.both.test', groupName: 'Работа'};
    Assert.deepEqual(project(null), {effectiveProfileName: 'Основной', effectiveAssignment: group});
    const saved = settings();
    saved.rulePolicy.groups[0].enabled = false;
    saved.rulePolicy.groups[1].profileId = 'p-11';
    Assert.deepEqual(project(saved).savedAssignment,
        {source: 'group', pattern: host, groupName: 'Home'});
    Assert.equal(project(saved).profileRemoved, undefined);
    saved.rules.direct = [host];
    Assert.equal(project(saved).profileRemoved, true);
    data.rules.direct = [host];
    Assert.deepEqual(project(saved), {});
    data.rules.direct = [];
    data.rules.proxy = [host, '*.both.test'];
    data.rulePolicy.assignments = [{pattern: '*.both.test', profileId: 'p-12'}];
    Assert.deepEqual(project(null), {effectiveProfileName: 'Запасной',
      effectiveAssignment: {source: 'manual', pattern: '*.both.test'}});
    data.rulePolicy.assignments.push({pattern: host, profileId: 'p-11'});
    Assert.equal(project(null).effectiveAssignment.pattern, host);
  });

  it('localizes imported names in the popup but never translates user-chosen labels', function() {
    const Policy = require('../../shared/rule-policy');
    const Data = require('../../shared/routing-data-status');
    const config = settings();
    const profile = config.rulePolicy.profiles[0];
    const group = config.rulePolicy.groups[0];
    group.name = 'Group 1';
    profile.name = 'Profile 1';
    const project = () => Policy.popupAssignments('firefox', config, null, 'sub.both.test');
    const t = (key, args = []) => [key, ...args].join(' ');
    const first = project();
    Assert.equal(Data.profileLabel(t, first.effectiveProfileName, first.effectiveAssignment), 'Profile 1');
    Assert.match(Data.assignmentText(t, first.effectiveAssignment), /Group 1/u);
    profile.id = group.profileId = 'import-profile-1';
    group.id = 'import-group-1';
    const second = project();
    Assert.equal(Data.profileLabel(t, second.effectiveProfileName, second.effectiveAssignment),
        'profileImported 1');
    Assert.match(Data.assignmentText(t, second.effectiveAssignment), /groupImported 1/u);
    Assert.doesNotMatch(JSON.stringify(second), /import-|127\.0|own|port/u);
    Assert.equal(Data.validAssignment({...second.effectiveAssignment, extra: true}), false);
    profile.name = 'Home';
    group.name = 'Articles';
    const edited = project();
    Assert.equal(Data.profileLabel(t, edited.effectiveProfileName, edited.effectiveAssignment), 'Home');
    Assert.match(Data.assignmentText(t, edited.effectiveAssignment), /Articles/u);
  });

  it('respects disabled and historical rule forms in the browser that owns them', function() {
    const Policy = require('../../shared/rule-policy');
    for (const family of ['chromium', 'firefox']) {
      const host = 'sub.both.test';
      const row = (pattern) => ({pattern, action: 'DIRECT', enabled: true});
      const match = (direct, allow = []) => {
        const config = settings();
        if (family === 'chromium') {
          config.exceptions = direct.map(row);
          config.rules = [{...row('*'), enabled: false}];
          config.whitelist = allow.map(row);
        } else {
          config.rules.direct = direct;
          config.rules.whitelist = allow;
        }
        return Policy.effectiveName(family, config, host);
      };
      Assert.equal(match(['*[sub.both.test]']), null);
      Assert.equal(match(['*.']), 'Основной');
      Assert.equal(match([], ['*.']), 'Основной');
      Assert.equal(match(['*']), family === 'chromium' ? null : 'Основной');
      Assert.equal(match([], ['*']), family === 'chromium' ? 'Основной' : null);
      Assert.equal(match(['*.[both.test]']), family === 'chromium' ? null : 'Основной');
    }
  });

  it('rejects unknown, disabled, ambiguous and deleted connections even in a paused group', function() {
    const Policy = require('../../shared/rule-policy');
    for (const edit of [
      (s) => s.ownProxies.pop(),
      (s) => { s.ownProxies[1].enabled = false; },
      (s) => s.ownProxies.push({...s.ownProxies[1]}),
      (s) => { s.rulePolicy.groups[1].enabled = false; s.rulePolicy.groups[1].profileId = 'missing'; },
    ]) {
      const row = settings();
      edit(row);
      Assert.throws(() => Policy.canonical('firefox', row), {code: 'RULE_PROFILE_REQUIRED'});
    }
  });

  it('rejects unsupported domains, injected metadata and detached manual assignments', function() {
    const Policy = require('../../shared/rule-policy');
    for (const edit of [
      (s) => { s.rulePolicy.profiles[0].username = 'private'; },
      (s) => { s.rulePolicy.profiles[0].name = 'https://private.example'; },
      (s) => { s.rulePolicy.profiles[0].name = 'Home\n'; },
      (s) => { s.rulePolicy.groups[0].domains = ['*.test']; },
      (s) => { s.rulePolicy.groups[0].domains = ['*']; },
      (s) => { s.rulePolicy.groups[0].domains = ['a.test', 'a.test']; },
      (s) => { s.rulePolicy.groups[0].domains = ['*.192.0.2.1']; },
      (s) => { s.rulePolicy.groups[0].domains = ['one.example/test']; },
      (s) => { s.rules.proxy = []; },
      (s) => { s.rulePolicy.profiles[0].host = 'bad; DIRECT'; },
    ]) {
      const row = settings();
      edit(row);
      Assert.throws(() => Policy.canonical('firefox', row));
    }
  });

  it('preserves previous config and permits a deliberate removal of a manual override', function() {
    const Policy = require('../../shared/rule-policy');
    const data = settings();
    data.rules.proxy = [];
    const after = Policy.prune('firefox', data);
    Assert.equal(after.rulePolicy.assignments.length, 0);
    Assert.equal(data.rulePolicy.assignments.length, 1);
    Assert.equal(after.rulePolicy.groups.length, 2);
    Assert.equal(Policy.canonical('firefox', {rules: data.rules}), undefined);
    Assert.equal(Budget.measure('firefox', data).count, 3);
    const group = data.rulePolicy.groups[1];
    group.enabled = false;
    group.domains = Array(Budget.MAX_RULES).fill('foo.example');
    Assert.equal(Budget.issue('firefox', data), 'RULE_COUNT_LIMIT');
  });

  it('routes once to the assigned candidate and honors precedence when a rule overlaps', function() {
    const Policy = require('../../shared/rule-policy');
    const data = settings();
    const own = [first, second].map(({type, host, port}, i) => ({
      type, host, port, id: 'own' + i, authRef: 'ref' + i, proxyDNS: false, failoverTimeoutSeconds: null,
    }));
    const config = {rules: data.rules, candidateGroups: {configured: {own}},
      rulePolicy: Policy.canonical('firefox', data), provider: {kind: 'DIRECT'}};
    const decide = (hostname) => Routing.decideRoute({...config, hostname});
    const assigned = decide('exact.test');
    Assert.equal(assigned.fallback, 'FAIL_CLOSED');
    Assert.deepEqual(assigned.candidates.map((row) => row.authRef), ['ref1']);
    Assert.deepEqual(decide('sub.both.test').candidates.map((row) => row.port), [8011]);
    config.rules.proxy.push('sub.both.test');
    Assert.equal(decide('sub.both.test').candidates.length, 2);
    config.rules.direct.push('*.exact.test');
    Assert.equal(decide('exact.test').kind, 'DIRECT');
    config.rules.direct.pop();
    config.rules.whitelist.push('allow.test');
    Assert.equal(decide('both.test').kind, 'DIRECT');
    Assert.equal(decide('exact.test').candidates[0].port, second.port);
    config.candidateGroups.configured.own.pop();
    Assert.equal(decide('exact.test').kind, 'FAIL_CLOSED');
  });

  it('only signals a current, ordinary top-level proxy failure for one minute', async function() {
    const Policy = require('../../shared/rule-policy');
    let time = 10;
    const signal = Policy.failureNotice(() => time);
    const first = {type: 'main_frame', tabId: 7, error: 'net::ERR_PROXY_CONNECTION_FAILED'};
    const prove = async () => 'active-7';
    await signal.failed({...first, incognito: true}, prove);
    await signal.failed({...first, type: 'script'}, prove);
    await signal.failed({...first, error: 'net::ERR_NAME_NOT_RESOLVED'}, prove);
    Assert.equal(signal.matches(7, 'active-7'), false);
    await signal.failed(first, prove);
    Assert.equal(signal.matches(7, 'active-7'), true);
    Assert.equal(signal.matches(7, 'active-8'), false);
    Assert.equal(signal.matches(8, 'active-7'), false);
    signal.start({type: 'main_frame', tabId: 7});
    Assert.equal(signal.matches(7, 'active-7'), false);
    let resolve;
    const delayed = signal.failed(first, () => new Promise((ok) => { resolve = ok; }));
    signal.start(first);
    resolve('active-7');
    await delayed;
    Assert.equal(signal.matches(7, 'active-7'), false);
    await signal.failed({...first, error: 'NS_ERROR_PROXY_CONNECTION_REFUSED'}, prove);
    Assert.equal(signal.matches(7, 'active-7'), true);
    time += 60001;
    Assert.equal(signal.matches(7, 'active-7'), false);
  });

  it('identifies an explicitly selected health endpoint without confusing it with the first candidate', function() {
    const {mv3ProxyHealth} = require('../../chromium/test/background-modules').loadBackgroundModules();
    const settingsData = settings();
    const mods = {...settingsData,
      rules: [], exceptions: [{pattern: 'exact.test', action: 'PROXY', enabled: true}], whitelist: []};
    Assert.equal(mv3ProxyHealth.getCandidateSummary(mods, 'exact.test').endpoint, '127.0.0.1:8012');
    Assert.equal(mv3ProxyHealth.getCandidateSummary(mods, 'other.test').endpoint, '127.0.0.1:8011');
  });

  it('keeps verified failure notices independent across tabs and clears only a new navigation', async function() {
    const Policy = require('../../shared/rule-policy');
    const notice = Policy.failureNotice();
    const event = {type: 'main_frame', tabId: 7, error: 'net::ERR_PROXY_CONNECTION_FAILED'};
    await notice.failed(event, async () => 'first');
    await notice.failed({...event, tabId: 9}, async () => null);
    Assert.equal(notice.matches(7, 'first'), true);
    await notice.failed({...event, tabId: 8}, async () => 'second');
    Assert.equal(notice.matches(7, 'first'), true);
    Assert.equal(notice.matches(8, 'second'), true);
    notice.start(event);
    Assert.equal(notice.matches(7, 'first'), false);
    Assert.equal(notice.matches(8, 'second'), true);
    notice.start({...event, tabId: 8});
  });

  it('discards the terminal error from an earlier navigation or switched generation', async function() {
    const Policy = require('../../shared/rule-policy');
    const signal = Policy.failureNotice();
    const old = {type: 'main_frame', tabId: 7, requestId: 'old', error: 'net::ERR_PROXY_CONNECTION_FAILED'};
    const next = {...old, requestId: 'next'};
    signal.start(old);
    signal.start(next);
    await signal.failed(old, async () => 'active');
    Assert.equal(signal.matches(7, 'active'), false);
    await signal.failed(next, async () => 'active');
    Assert.equal(signal.matches(7, 'active'), true);
    signal.start(next);
    signal.reset();
    await signal.failed(next, async () => 'changed');
    Assert.equal(signal.matches(7, 'changed'), false);
  });
});
