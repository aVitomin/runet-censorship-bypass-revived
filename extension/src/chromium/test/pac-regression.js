'use strict';


const Chai = require('chai');
const Mocha = require('mocha');
const vm = require('vm');
const {loadBackgroundModules} = require('./background-modules');
const {Codec, Dataset, compactArtifact} = require('../../tooling/test-support/domain-dataset');

const PROVIDER = Object.freeze({key: 'test-provider'});
const PROVIDER_PROXY_RESULT = 'PROXY 192.0.2.10:8080';

function createProviderPac(proxyResult) {

  return [
    'function FindProxyForURL(url, host) {',
    '  if (host === "provider-proxy.test") {',
    `    return ${JSON.stringify(proxyResult)};`,
    '  }',
    '  return "DIRECT";',
    '}',
  ].join('\n');

}

const RAW_PROVIDER_PAC = createProviderPac(PROVIDER_PROXY_RESULT);
const RAW_ALWAYS_PROXY_PAC = [
  'function FindProxyForURL() {',
  `  return ${JSON.stringify(PROVIDER_PROXY_RESULT)};`,
  '}',
].join('\n');
const RAW_INVALID_RESULT_PAC = [
  'function FindProxyForURL(url, host) {',
  '  return "INVALID";',
  '}',
].join('\n');
const RAW_THROWING_PAC = [
  'function FindProxyForURL(url, host) {',
  '  throw new Error("synthetic provider failure");',
  '}',
].join('\n');
const RAW_INITIALIZATION_THROW_PAC = [
  'throw new Error("synthetic initialization failure");',
  'function FindProxyForURL(url, host) { return "DIRECT"; }',
].join('\n');
const RAW_SYNTAX_ERROR_PAC = [
  'function FindProxyForURL(url, host) { return "DIRECT"; }',
  ')',
].join('\n');

async function cook(pacMods, rawPacData = RAW_PROVIDER_PAC) {

  return global.mv3PacCook.cookPac({
    rawPacData,
    pacMods,
    provider: PROVIDER,
    sourceRawPacSha256: 'raw-test-sha256',
  });

}

function evaluatePac(cookedPacData, host) {

  const context = {};
  vm.createContext(context);
  vm.runInContext(cookedPacData, context);
  const findProxyForUrl = context.FindProxyForURL;
  return findProxyForUrl(`https://${host}/`, host);

}

function ownProxy(host, port) {

  return {
    enabled: true,
    type: 'HTTPS',
    host,
    port,
  };

}

Mocha.describe('Chromium PAC routing regressions', function() {

  Mocha.before(function() {

    loadBackgroundModules();

  });

  Mocha.it('escapes historical rule literals in native PAC data without changing routes', async function() {
    const mods = {
      ownProxies: [ownProxy('own.example', 443)],
      rules: [
        {pattern: 'пример.site.test', action: 'PROXY'},
        {pattern: 'напрямую.site.test', action: 'DIRECT'},
      ],
      whitelist: ['напрямую.site.test', 'разрешён.site.test'],
    };
    const result = await cook(mods, RAW_ALWAYS_PROXY_PAC);
    Chai.expect(result.ok).to.equal(true);
    Chai.expect(/[\u0080-\u{10ffff}]/u.test(result.cookedPacData)).to.equal(false);
    Chai.expect(result.pacModsSha256).to.equal(await global.mv3PacCook.hashPacMods(mods));
    Chai.expect(result.pacModsSha256).not.to.equal(await global.mv3PacCook.hashPacMods(mods, 9));
    Chai.expect(evaluatePac(result.cookedPacData, 'пример.site.test')).to.equal('HTTPS own.example:443');
    Chai.expect(evaluatePac(result.cookedPacData, 'xn--e1afmkfd.site.test')).to.equal('DIRECT');
    Chai.expect(evaluatePac(result.cookedPacData, 'напрямую.site.test')).to.equal('DIRECT');
    Chai.expect(evaluatePac(result.cookedPacData, 'разрешён.site.test')).to.equal(PROVIDER_PROXY_RESULT);
  });

  Mocha.it('avoids a second copy of assigned domains in the cooked PAC', async function() {
    const endpoint = ownProxy('chosen.proxy.example', 9000);
    const rules = Array.from({length: 1000}, (_, i) => ({
      action: 'PROXY', enabled: true, pattern: 'site-' + i + '.named.test',
    }));
    const profiles = [{id: 'p', name: 'Local', kind: 'own', type: endpoint.type,
      host: endpoint.host, port: endpoint.port}];
    const assignments = rules.map(({pattern}) => ({pattern, profileId: 'p'}));
    const result = await cook({ownProxies: [endpoint], rules,
      rulePolicy: {profiles, groups: [], assignments}});
    Chai.expect(result.ok).to.equal(true);
    Chai.expect(evaluatePac(result.cookedPacData, 'site-999.named.test')).to.equal('HTTPS chosen.proxy.example:9000');
    Chai.expect(evaluatePac(result.cookedPacData, 'sub.site-999.named.test')).to.equal('DIRECT');
    Chai.expect(result.cookedPacData.split('site-999.named.test').length - 1).to.equal(1);
  });

  Mocha.it('compiles profiles and group precedence into strict single-endpoint routes', async function() {
    const first = ownProxy('first-proxy.test', 9443);
    const second = ownProxy('second-proxy.test.', 9444);
    const profiles = [
      {id: 'selected-a', name: 'Private profile A', kind: 'own', type: first.type,
        host: first.host, port: first.port},
      {id: 'selected-b', name: 'Private profile B', kind: 'own', type: second.type,
        host: 'second-proxy.test', port: second.port},
    ];
    const direct = (pattern) => ({pattern, action: 'DIRECT', enabled: true});
    const proxy = (pattern) => ({pattern, action: 'PROXY', enabled: true});
    const result = await cook({
      ownProxies: [first, Object.assign({}, second, {username: 'synthetic-user', password: 'synthetic-key'})],
      rules: [direct('direct.bindings.test'), proxy('*.bindings.test'),
        proxy('exact.bindings.test'), proxy('unassigned.test')],
      whitelist: [{pattern: 'inside.test', enabled: true}, {pattern: '*.groups.test', enabled: true},
        {pattern: 'provider-proxy.test', enabled: true}, {pattern: '*.onion', enabled: true}],
      rulePolicy: {profiles, assignments: [
        {pattern: '*.bindings.test', profileId: 'selected-b'},
        {pattern: 'exact.bindings.test', profileId: 'selected-a'},
      ], groups: [
        {id: 'group-off', name: 'Disabled group', enabled: false,
          profileId: 'selected-a', domains: ['*.groups.test']},
        {id: 'group-one', name: 'Group one', enabled: true,
          profileId: 'selected-b', domains: ['*.groups.test', 'outside.test', '*.hidden.onion']},
        {id: 'group-two', name: 'Group two', enabled: true,
          profileId: 'selected-a', domains: ['exact.groups.test', 'inside.test']},
      ]},
    });
    Chai.expect(result.ok, result.error && result.error.code).to.equal(true);
    const route = (host) => evaluatePac(result.cookedPacData, host);
    const a = 'HTTPS first-proxy.test:9443';
    const b = 'HTTPS second-proxy.test.:9444';
    const expected = {
      'direct.bindings.test': 'DIRECT',
      'exact.bindings.test': a,
      'deep.exact.bindings.test': b,
      'bindings.test': b,
      'unassigned.test': a + '; ' + b,
      'exact.groups.test': b,
      'groups.test': b,
      'inside.test': a,
      'child.inside.test': 'DIRECT',
      'outside.test': 'DIRECT',
      'a.hidden.onion': 'SOCKS5 localhost:9050; SOCKS5 localhost:9150',
      'provider-proxy.test': PROVIDER_PROXY_RESULT,
    };
    for (const [host, value] of Object.entries(expected)) {
      Chai.expect(route(host), host).to.equal(value);
    }
    Chai.expect(result.cookedPacData).not.to.match(/Private profile|selected-[ab]|Group (one|two)|synthetic/);
  });

  Mocha.it('rejects a bound target that is missing or ambiguous instead of cooking a fallback', async function() {
    const endpoint = ownProxy('unique-proxy.test', 9443);
    const base = {
      rules: [{pattern: 'bound.test', action: 'PROXY', enabled: true}],
      rulePolicy: {
        profiles: [{id: 'selected', name: 'Selected', kind: 'own',
          type: endpoint.type, host: endpoint.host, port: endpoint.port}],
        assignments: [{pattern: 'bound.test', profileId: 'selected'}],
        groups: [],
      },
    };
    const ambiguousCredentialPeer = Object.assign({}, endpoint,
        {type: 'PROXY', username: 'synthetic-user', password: 'synthetic-password'});
    for (const ownProxies of [[ownProxy('ordinary-proxy.test', 9444)], [endpoint, endpoint],
      [endpoint, ambiguousCredentialPeer]]) {
      const result = await cook(Object.assign({}, base, {ownProxies}));
      Chai.expect(result.ok).to.equal(false);
      Chai.expect(result.error.code).to.equal('RULE_PROFILE_REQUIRED');
    }
  });

  Mocha.it('rejects a combined provider PAC and policy above the native PAC budget', async function() {
    const endpoint = ownProxy('unique-proxy.test', 9443);
    const label = 'a'.repeat(60);
    const domains = Array.from({length: 27000}, (_value, index) =>
      ['rule' + index, label, label, label, 'test'].join('.'));
    const rulePolicy = {profiles: [{id: 'selected', name: 'Selected', kind: 'own',
      type: endpoint.type, host: endpoint.host, port: endpoint.port}], assignments: [],
    groups: [{id: 'large-group', name: 'Large group', enabled: true, profileId: 'selected', domains}]};
    const provider = RAW_PROVIDER_PAC + '\n//' + 'x'.repeat(12 * 1024 * 1024);
    const result = await cook({ownProxies: [endpoint], rulePolicy}, provider);
    Chai.expect(result.ok).to.equal(false);
    Chai.expect(result.error.code).to.equal('PAC_INVALID_COOKED');
  }).timeout(15000);

  Mocha.it('routes compact exact-host data through the existing rule cooker', async function() {
    const verified = await Dataset.verifyProviderDataset(compactArtifact());
    const raw = global.mv3DomainProviderPac.createProviderPac(verified, [
      'PROXY 192.0.2.10:8080', 'SOCKS5 127.0.0.1:9050',
    ]);
    const cases = [
      [{}, 'blocked.example', 'PROXY 192.0.2.10:8080; SOCKS5 127.0.0.1:9050'],
      [{}, 'child.blocked.example', 'DIRECT'],
      [{}, 'blocked.example..', 'DIRECT'],
      [{}, 'BLOCKED.EXAMPLE.', 'PROXY 192.0.2.10:8080; SOCKS5 127.0.0.1:9050'],
      [{}, 'ordinary.example', 'DIRECT'],
      [{exceptions: [{pattern: 'blocked.example', action: 'DIRECT'}]},
        'blocked.example', 'DIRECT'],
      [{whitelist: ['elsewhere.example']}, 'blocked.example', 'DIRECT'],
      [{localTor: {enabled: true}}, 'service.onion', 'SOCKS5 localhost:9050; SOCKS5 localhost:9150'],
      [{noDirect: true}, 'ordinary.example', ''],
      [{noDirect: true, exceptions: [{pattern: 'blocked.example', action: 'DIRECT'}]},
        'blocked.example', 'DIRECT'],
      [{usePacScriptProxies: false}, 'blocked.example', 'DIRECT'],
      [{ownProxies: [ownProxy('192.0.2.20', 443)],
        exceptions: [{pattern: 'ordinary.example', action: 'PROXY'}]},
      'ordinary.example', 'HTTPS 192.0.2.20:443'],
    ];
    for (const [mods, host, expected] of cases) {
      const cooked = await cook(mods, raw);
      Chai.expect(cooked.ok).to.equal(true);
      Chai.expect(evaluatePac(cooked.cookedPacData, host)).to.equal(expected);
    }
  });

  Mocha.it('checks all blocks before constructing the native PAC index', async function() {
    const hosts = Array.from({length: Codec.BLOCK_SIZE * 3 + 2}, (_, i) => `host${i}.test`);
    const payload = Codec.encode(hosts);
    const verified = await Dataset.verifyProviderDataset(compactArtifact({payload}));
    const make = (value) => global.mv3DomainProviderPac.createProviderPac(
        value, [PROVIDER_PROXY_RESULT]);
    const context = {};
    vm.runInNewContext(make(verified), context);
    const route = context.FindProxyForURL;
    for (const host of hosts) {
      Chai.expect(route('', host)).to.equal(PROVIDER_PROXY_RESULT);
      Chai.expect(route('', 'child.' + host)).to.equal('DIRECT');
    }
    const altered = structuredClone(verified);
    altered.dataset.payload.blocks[1] += '!';
    Chai.expect(() => make(altered)).to.throw();
    Chai.expect(() => Codec.createLookup(altered.dataset.payload)).to.throw();
  });

  Mocha.it('requires an explicit credential-free route for compact provider PAC', async function() {
    const verified = await Dataset.verifyProviderDataset(compactArtifact());
    for (const candidates of [[], ['DIRECT'], ['PROXY user:password@proxy.test:80'],
      ['PROXY proxy.test:80; DIRECT'], ['PROXY proxy.test:65536'], ['SOCKS4A proxy.test:1080'],
      ['PROXY [bad]:1080'], ['PROXY 999.999.999.999:1080'], ['PROXY bad..test:80']]) {
      Chai.expect(() => global.mv3DomainProviderPac.createProviderPac(verified, candidates))
          .to.throw();
    }
    const untrusted = await Dataset.verifyProviderDataset(compactArtifact({
      trust: Dataset.TRUST.REMOTE_UNAUTHENTICATED,
    }));
    Chai.expect(() => global.mv3DomainProviderPac.createProviderPac(untrusted,
        ['PROXY 127.0.0.1:8000'])).to.throw('INVALID_DOMAIN_PROVIDER_DATASET');
  });

  Mocha.it('fresh defaults route only onion through both local Tor endpoints', async function() {

    for (const noDirect of [false, true]) {
      const result = await cook({noDirect}, RAW_ALWAYS_PROXY_PAC);
      Chai.expect(result.ok).to.equal(true);
      for (const host of ['service.onion', 'service.onion.', 'child.service.onion']) {
        Chai.expect(evaluatePac(result.cookedPacData, host))
            .to.equal('SOCKS5 localhost:9050; SOCKS5 localhost:9150');
      }
      Chai.expect(evaluatePac(result.cookedPacData, 'provider-proxy.test'))
          .to.equal(PROVIDER_PROXY_RESULT);
      const explicit = await cook({noDirect,
        rules: [{pattern: '*.service.onion', action: 'PROXY'}]}, RAW_ALWAYS_PROXY_PAC);
      Chai.expect(explicit.ok).to.equal(false);
      Chai.expect(explicit.error.code).to.equal('PROXY_RULE_NO_CANDIDATE');
    }
    const direct = await cook({rules: [{pattern: 'service.onion', action: 'DIRECT'}]});
    Chai.expect(evaluatePac(direct.cookedPacData, 'service.onion')).to.equal('DIRECT');
    Chai.expect(evaluatePac(direct.cookedPacData, 'service.onion.')).to.equal('DIRECT');
    const whitelist = await cook({whitelist: ['allowed.test']});
    Chai.expect(evaluatePac(whitelist.cookedPacData, 'service.onion')).to.equal('DIRECT');

  });

  Mocha.it('keeps exact-host rules exact and wildcard rules domain-wide', async function() {

    const exact = await cook({
      ownProxies: [ownProxy('own.example', 443)],
      exceptions: [{pattern: 'api.example.com', action: 'PROXY'}],
    });
    const wildcard = await cook({
      ownProxies: [ownProxy('own.example', 443)],
      exceptions: [{pattern: '*.example.com', action: 'PROXY'}],
    });

    Chai.expect(evaluatePac(exact.cookedPacData, 'api.example.com'))
        .to.equal('HTTPS own.example:443');
    Chai.expect(evaluatePac(exact.cookedPacData, 'sub.api.example.com'))
        .not.to.include('own.example');
    Chai.expect(evaluatePac(wildcard.cookedPacData, 'example.com'))
        .to.equal('HTTPS own.example:443');
    Chai.expect(evaluatePac(wildcard.cookedPacData, 'sub.example.com'))
        .to.equal('HTTPS own.example:443');

  });

  Mocha.it('keeps global names from a custom provider separate from the rule index', async function() {
    const raw = 'var Set = [], Object = {};\n' + RAW_PROVIDER_PAC;
    const cooked = await cook({
      ownProxies: [ownProxy('own.example', 443)],
      rules: [{pattern: 'exact.example', action: 'PROXY'},
        {pattern: '*.family.example', action: 'PROXY'}],
    }, raw);
    for (const host of ['exact.example', 'family.example', 'sub.family.example']) {
      Chai.expect(evaluatePac(cooked.cookedPacData, host)).to.equal('HTTPS own.example:443');
    }
    for (const host of ['constructor', '__proto__', 'unrelated.example']) {
      Chai.expect(evaluatePac(cooked.cookedPacData, host)).to.equal('DIRECT');
    }
    Chai.expect(global.mv3PacCook.selfTest().cookHashIncludesSafetySemanticsVersion).to.equal(true);
  });

  Mocha.it('keeps canonical modifier hashes and the activation fingerprint compatible', async function() {
    const mods = {
      rules: [{pattern: '*.site.example', action: 'PROXY', note: 'Тест "1"'},
        {pattern: 'direct.example', action: 'DIRECT', enabled: false}],
      whitelist: ['*.site.example'], exceptions: ['keep.example'],
      ownProxies: [{type: 'HTTPS', host: 'proxy.example', enabled: true, port: 8443}],
    };
    // Persisted digests from the original canonical encoder, including row order.
    Chai.expect(await global.mv3PacCook.hashPacMods(mods, 8))
        .to.equal('9ede3dae278682ae5fef7e4524489f333fddf31a73c7a83cfec070dd6940cb2b');
    const current = await global.mv3PacCook.hashPacMods(mods, 9);
    Chai.expect(await global.mv3PacCook.hashPacMods(mods)).to.equal(current);
    Chai.expect(current).to.equal('d0d0401ed1ee02a41a5bd3650471c5aefe5847cd2297ead4069d3794eb79b886');
    const fingerprint = global.mv3PacCook.getPacApplyModsIdentity(mods);
    Chai.expect(await global.mv3Hash.sha256Hex(fingerprint))
        .to.equal('137d1388d4165a86e93d369a4c4ca17571b4c8f714d4f574244df4a846b0e26b');
    mods.rules[0].note = 'local edit';
    Chai.expect(global.mv3PacCook.getPacApplyModsIdentity(mods)).to.equal(fingerprint);
    Chai.expect(await global.mv3PacCook.hashPacMods(mods, 9)).not.to.equal(current);
    mods.rules.reverse();
    Chai.expect(global.mv3PacCook.getPacApplyModsIdentity(mods)).not.to.equal(fingerprint);
  });

  Mocha.it('indexes large rule lists without widening an exact host or changing precedence', async function() {
    const rules = Array.from({length: 20000}, (_, i) =>
      ({pattern: 'site-' + i + '.example', action: 'PROXY', note: 'local-note'}));
    rules.push({pattern: '*.family.example', action: 'PROXY'},
        {pattern: 'direct.family.example', action: 'DIRECT'},
        {pattern: '*legacy.example', action: 'PROXY'},
        {pattern: 'disabled.example', action: 'PROXY', enabled: false});
    const result = await cook({ownProxies: [ownProxy('own.example', 443)], exceptions: rules});
    Chai.expect(result.ok).to.equal(true);
    Chai.expect(result.cookedPacData).not.to.include('local-note');
    const ctx = vm.createContext({});
    vm.runInContext(result.cookedPacData, ctx);
    const evaluate = ctx.FindProxyForURL;
    const route = (host) => evaluate('https://' + host + '/', host);
    for (const host of ['site-0.example', 'SITE-19999.EXAMPLE.', 'family.example',
      'a.b.family.example', 'also-legacy.example']) {
      Chai.expect(route(host), host).to.equal('HTTPS own.example:443');
    }
    for (const host of ['missing.example', 'sub.site-19999.example', 'direct.family.example',
      'notfamily.example', 'disabled.example']) {
      Chai.expect(route(host), host).to.equal('DIRECT');
    }
    const previous = await global.mv3PacCook.hashPacMods({}, 8);
    Chai.expect(await global.mv3PacCook.matchesPreviousPacMods('manual', {}, previous)).to.equal(true);
    Chai.expect(previous).not.to.equal(await global.mv3PacCook.hashPacMods({}));
  });

  Mocha.it('applies whitelist precedence only when an enabled row exists', async function() {

    const disabled = {pattern: 'disabled.example', enabled: false};
    const active = {pattern: 'active.example', enabled: true};
    const direct = 'direct.example';
    const proxy = 'proxy.example';
    const mods = {
      ownProxies: [ownProxy('own.example', 443)],
      exceptions: [{pattern: direct, action: 'DIRECT'}, {pattern: proxy, action: 'PROXY'}],
    };
    for (const [whitelist, ordinary, onion] of [
      [[], PROVIDER_PROXY_RESULT, 'SOCKS5 localhost:9050; SOCKS5 localhost:9150'],
      [[disabled], PROVIDER_PROXY_RESULT, 'SOCKS5 localhost:9050; SOCKS5 localhost:9150'],
      [[disabled, active], 'DIRECT', 'DIRECT'],
    ]) {
      const cooked = await cook(Object.assign({}, mods, {whitelist}), RAW_ALWAYS_PROXY_PAC);
      Chai.expect(cooked.ok).to.equal(true);
      Chai.expect(evaluatePac(cooked.cookedPacData, disabled.pattern)).to.equal(ordinary);
      Chai.expect(evaluatePac(cooked.cookedPacData, active.pattern))
          .to.equal(PROVIDER_PROXY_RESULT);
      Chai.expect(evaluatePac(cooked.cookedPacData, 'service.onion')).to.equal(onion);
      Chai.expect(evaluatePac(cooked.cookedPacData, direct)).to.equal('DIRECT');
      Chai.expect(evaluatePac(cooked.cookedPacData, proxy)).to.equal('HTTPS own.example:443');
    }

  });

  Mocha.it('keeps replacement-only WARP out of Proxy candidates and explicit Direct', async function() {

    for (const noDirect of [false, true]) {
      const warp = {enabled: true, useForProxyRules: false, useAsDirectReplacement: true};
      const result = await cook({warp, noDirect, replaceDirectWithProxy: true,
        ownProxies: [ownProxy('own.example', 443)],
        rules: [{pattern: '*.proxy.example', action: 'PROXY'},
          {pattern: 'direct.example', action: 'DIRECT'}]});
      Chai.expect(result.ok).to.equal(true);
      Chai.expect(evaluatePac(result.cookedPacData, 'example.test'))
          .to.equal('SOCKS5 127.0.0.1:40000; HTTPS 127.0.0.1:40000');
      for (const host of ['proxy.example', 'child.proxy.example']) {
        Chai.expect(evaluatePac(result.cookedPacData, host)).to.equal('HTTPS own.example:443');
      }
      Chai.expect(evaluatePac(result.cookedPacData, 'direct.example')).to.equal('DIRECT');
      Chai.expect(evaluatePac(result.cookedPacData, 'provider-proxy.test'))
          .to.equal(PROVIDER_PROXY_RESULT);
      const rejected = await cook({warp, noDirect,
        rules: [{pattern: '*.proxy.example', action: 'PROXY'}]}, RAW_ALWAYS_PROXY_PAC);
      Chai.expect(rejected.ok).to.equal(false);
      Chai.expect(rejected.error.code).to.equal('PROXY_RULE_NO_CANDIDATE');
    }

  });

  Mocha.it('derives current-site scope at public suffix boundaries', function() {

    const cases = [
      {
        url: 'https://sub.example.com/path',
        exact: 'sub.example.com',
        wildcard: '*.example.com',
        available: true,
      },
      {
        url: 'https://a.b.example.co.uk/path',
        exact: 'a.b.example.co.uk',
        wildcard: '*.example.co.uk',
        available: true,
      },
      {
        url: 'https://user.github.io/path',
        exact: 'user.github.io',
        wildcard: '*.user.github.io',
        available: true,
      },
      {
        url: 'https://localhost/path',
        exact: 'localhost',
        wildcard: 'localhost',
        available: false,
      },
      {
        url: 'https://intranet/path',
        exact: 'intranet',
        wildcard: 'intranet',
        available: false,
      },
      {
        url: 'https://192.0.2.1/path',
        exact: '192.0.2.1',
        wildcard: '192.0.2.1',
        available: false,
      },
      {
        url: 'https://[2001:db8::1]/path',
        exact: '2001:db8::1',
        wildcard: '2001:db8::1',
        available: false,
      },
      {
        url: 'https://Sub.BÜCHER.de./path',
        exact: 'sub.xn--bcher-kva.de',
        wildcard: '*.xn--bcher-kva.de',
        available: true,
      },
    ];

    cases.forEach((testCase) => {
      const hostname = new URL(testCase.url).hostname;
      const patterns = global.mv3SiteScope.getSitePatterns(hostname);
      Chai.expect(patterns, testCase.url).to.include({
        exactPattern: testCase.exact,
        wildcardPattern: testCase.wildcard,
        wildcardAvailable: testCase.available,
        domainResolution: 'public-suffix-list',
      });
    });

  });

  Mocha.it('does not proxy an entire multi-label public suffix', async function() {

    const host = 'a.b.example.co.uk';
    const pacMods = global.mv3SiteScope.setHostMode({
      ownProxies: [ownProxy('own.example', 443)],
    }, host, 'proxy', 'domain');
    const result = await cook(pacMods, RAW_ALWAYS_PROXY_PAC);

    Chai.expect(pacMods.exceptions).to.deep.include({
      pattern: '*.example.co.uk',
      action: 'PROXY',
      enabled: true,
      note: '',
    });
    Chai.expect(evaluatePac(result.cookedPacData, host))
        .to.equal('HTTPS own.example:443');
    Chai.expect(evaluatePac(result.cookedPacData, 'sub.example.co.uk'))
        .to.equal('HTTPS own.example:443');
    Chai.expect(evaluatePac(result.cookedPacData, 'unrelated.co.uk'))
        .to.equal(PROVIDER_PROXY_RESULT);

  });

  Mocha.it('respects private suffix boundaries in evaluated PAC routing',
      async function() {

        const pacMods = global.mv3SiteScope.setHostMode({
          ownProxies: [ownProxy('own.example', 443)],
        }, 'user.github.io', 'proxy', 'domain');
        const result = await cook(pacMods, RAW_ALWAYS_PROXY_PAC);

        Chai.expect(evaluatePac(result.cookedPacData, 'user.github.io'))
            .to.equal('HTTPS own.example:443');
        Chai.expect(evaluatePac(result.cookedPacData, 'child.user.github.io'))
            .to.equal('HTTPS own.example:443');
        Chai.expect(evaluatePac(result.cookedPacData, 'other.github.io'))
            .to.equal(PROVIDER_PROXY_RESULT);

      });

  Mocha.it('switches domain, exact-host, Direct, and Auto rules cleanly',
      async function() {

        const host = 'a.b.example.co.uk';
        let pacMods = {
          ownProxies: [ownProxy('own.example', 443)],
          exceptions: [{pattern: 'preserve.test', action: 'DIRECT'}],
        };

        pacMods = global.mv3SiteScope.setHostMode(
            pacMods,
            host,
            'direct',
            'domain',
        );
        let result = await cook(pacMods, RAW_ALWAYS_PROXY_PAC);
        Chai.expect(evaluatePac(result.cookedPacData, host)).to.equal('DIRECT');
        Chai.expect(evaluatePac(result.cookedPacData, 'sub.example.co.uk'))
            .to.equal('DIRECT');
        Chai.expect(evaluatePac(result.cookedPacData, 'unrelated.co.uk'))
            .to.equal(PROVIDER_PROXY_RESULT);

        pacMods = global.mv3SiteScope.setHostMode(
            pacMods,
            host,
            'proxy',
            'host',
        );
        result = await cook(pacMods, RAW_ALWAYS_PROXY_PAC);
        Chai.expect(evaluatePac(result.cookedPacData, host))
            .to.equal('HTTPS own.example:443');
        Chai.expect(evaluatePac(result.cookedPacData, `sub.${host}`))
            .to.equal(PROVIDER_PROXY_RESULT);
        Chai.expect(pacMods.exceptions.map((rule) => rule.pattern))
            .not.to.include('*.example.co.uk');

        pacMods = global.mv3SiteScope.setHostMode(
            pacMods,
            host,
            'auto',
            'domain',
        );
        result = await cook(pacMods, RAW_ALWAYS_PROXY_PAC);
        Chai.expect(evaluatePac(result.cookedPacData, host))
            .to.equal(PROVIDER_PROXY_RESULT);
        Chai.expect(pacMods.exceptions).to.deep.equal([{
          pattern: 'preserve.test',
          action: 'DIRECT',
          enabled: true,
          note: '',
        }]);

      });

  Mocha.it('recognizes and removes unsafe legacy popup wildcards', function() {

    const host = 'a.b.example.co.uk';
    const legacy = {
      ownProxies: [ownProxy('own.example', 443)],
      exceptions: [
        {pattern: '*.co.uk', action: 'PROXY'},
        {pattern: 'preserve.test', action: 'DIRECT'},
      ],
    };
    const state = global.mv3SiteScope.getHostRuleState(legacy, host);
    const corrected = global.mv3SiteScope.setHostMode(
        legacy,
        host,
        'proxy',
        'domain',
    );
    const auto = global.mv3SiteScope.setHostMode(
        corrected,
        host,
        'auto',
        'domain',
    );

    Chai.expect(state).to.include({
      mode: 'proxy',
      scope: 'domain',
      pattern: '*.co.uk',
      legacy: true,
    });
    Chai.expect(corrected.exceptions.map((rule) => rule.pattern))
        .to.deep.equal(['preserve.test', '*.example.co.uk']);
    Chai.expect(auto.exceptions.map((rule) => rule.pattern))
        .to.deep.equal(['preserve.test']);

  });

  Mocha.it('normalizes exact rules without broadening exact-host scope',
      async function() {

        const result = await cook({
          exceptions: [
            {pattern: 'Sub.Example.Com.', action: 'DIRECT'},
            {pattern: '[2001:DB8::1]', action: 'DIRECT'},
          ],
        }, RAW_ALWAYS_PROXY_PAC);

        Chai.expect(evaluatePac(result.cookedPacData, 'sub.example.com.'))
            .to.equal('DIRECT');
        Chai.expect(evaluatePac(result.cookedPacData, 'child.sub.example.com'))
            .to.equal(PROVIDER_PROXY_RESULT);
        Chai.expect(evaluatePac(result.cookedPacData, '2001:db8::1'))
            .to.equal('DIRECT');

      });

  Mocha.it('preserves the exact provider proxy result with safe defaults', async function() {

    const result = await cook({
      ownProxies: [ownProxy('own.example', 443)],
    });
    const defaults = global.mv3PacMods.normalizePacMods({});

    Chai.expect(defaults).to.include({
      usePacScriptProxies: true,
      ownProxiesOnlyForOwnSites: true,
      replaceDirectWithProxy: false,
      noDirect: false,
    });
    Chai.expect(evaluatePac(result.cookedPacData, 'provider-proxy.test'))
        .to.equal(PROVIDER_PROXY_RESULT);

  });

  Mocha.it('preserves the exact provider Direct result with no manual rule',
      async function() {

        const result = await cook({});

        Chai.expect(evaluatePac(result.cookedPacData, 'provider-direct.test'))
            .to.equal('DIRECT');

      });

  Mocha.it('does not call a disabled provider and preserves the remaining routing policy',
      async function() {

        const broadProxy = {
          ownProxiesOnlyForOwnSites: false,
          ownProxies: [ownProxy('own.example', 443)],
        };
        const cases = [
          [{}, 'DIRECT'],
          [{noDirect: true}, ''],
          [broadProxy, 'HTTPS own.example:443; DIRECT'],
          [Object.assign({}, broadProxy, {noDirect: true}), 'HTTPS own.example:443'],
          [{
            replaceDirectWithProxy: true,
            ownProxies: [Object.assign(ownProxy('replacement.example', 443), {
              useAsDirectReplacement: true,
            })],
          }, 'HTTPS replacement.example:443'],
          [{
            noDirect: true,
            exceptions: [{pattern: 'ordinary.example', action: 'DIRECT'}],
          }, 'DIRECT'],
        ];
        for (const [mods, expected] of cases) {
          const result = await cook(Object.assign({
            usePacScriptProxies: false,
          }, mods), RAW_THROWING_PAC);

          Chai.expect(result.ok).to.equal(true);
          Chai.expect(evaluatePac(result.cookedPacData, 'ordinary.example'))
              .to.equal(expected);
        }

      });

  Mocha.it('lets an explicit Proxy rule override the provider result', async function() {

    const result = await cook({
      ownProxies: [ownProxy('explicit-proxy.test', 8443)],
      exceptions: [{pattern: 'provider-proxy.test', action: 'PROXY'}],
    });

    Chai.expect(evaluatePac(result.cookedPacData, 'provider-proxy.test'))
        .to.equal('HTTPS explicit-proxy.test:8443');

  });

  Mocha.it('lets an explicit Direct rule override the provider result', async function() {

    const result = await cook({
      exceptions: [{pattern: 'provider-proxy.test', action: 'DIRECT'}],
    });

    Chai.expect(evaluatePac(result.cookedPacData, 'provider-proxy.test'))
        .to.equal('DIRECT');

  });

  Mocha.it('restores the exact provider result after a manual rule returns to Auto',
      async function() {

        const manualMods = {
          ownProxies: [ownProxy('explicit-proxy.test', 8443)],
          exceptions: [{pattern: 'provider-proxy.test', action: 'PROXY'}],
        };
        const manual = await cook(manualMods);
        const auto = await cook(Object.assign({}, manualMods, {exceptions: []}));

        Chai.expect(evaluatePac(manual.cookedPacData, 'provider-proxy.test'))
            .to.equal('HTTPS explicit-proxy.test:8443');
        Chai.expect(evaluatePac(auto.cookedPacData, 'provider-proxy.test'))
            .to.equal(PROVIDER_PROXY_RESULT);

      });

  Mocha.it('does not broaden enabled candidates onto provider-Direct traffic',
      async function() {

        const cases = {
          ownProxy: {
            ownProxies: [ownProxy('own-proxy.test', 8443)],
          },
          tor: {
            localTor: {enabled: true},
          },
          warp: {
            warp: {
              enabled: true,
              proxyString: 'HTTPS warp-proxy.test:8443',
            },
          },
        };
        const actual = {};
        for (const [name, pacMods] of Object.entries(cases)) {
          const result = await cook(Object.assign({
            ownProxiesOnlyForOwnSites: true,
          }, pacMods));
          actual[name] = evaluatePac(
              result.cookedPacData,
              'provider-direct.test',
          );
        }

        Object.entries(actual).forEach(([name, result]) => {
          Chai.expect(result, name).to.equal('DIRECT');
        });

      });

  Mocha.it('gives explicit Direct precedence over explicit Proxy', async function() {

    const result = await cook({
      ownProxies: [ownProxy('own.example', 443)],
      exceptions: [
        {pattern: 'conflict.example', action: 'PROXY'},
        {pattern: 'conflict.example', action: 'DIRECT'},
      ],
    });

    Chai.expect(evaluatePac(result.cookedPacData, 'conflict.example'))
        .to.equal('DIRECT');

  });

  Mocha.it('rejects an explicit Proxy rule with no usable candidate', async function() {

    const result = await cook({
      exceptions: [{pattern: 'proxy.example', action: 'PROXY'}],
    });

    Chai.expect(result.ok).to.equal(false);
    Chai.expect(result.error.code).to.equal('PROXY_RULE_NO_CANDIDATE');

  });

  Mocha.it('preserves multiple candidate order without Direct or provider fallback',
      async function() {

        const result = await cook({
          ownProxies: [
            ownProxy('first.example', 443),
            {
              enabled: true,
              type: 'SOCKS5',
              host: 'second.example',
              port: 1080,
            },
          ],
          localTor: {enabled: true},
          warp: {enabled: true},
          exceptions: [{pattern: 'proxy.example', action: 'PROXY'}],
        });
        const routed = evaluatePac(result.cookedPacData, 'proxy.example');

        Chai.expect(routed).to.equal([
          'HTTPS first.example:443',
          'SOCKS5 second.example:1080',
          'SOCKS5 localhost:9050',
          'SOCKS5 127.0.0.1:40000',
          'HTTPS 127.0.0.1:40000',
        ].join('; '));
        Chai.expect(routed).not.to.include('DIRECT');
        Chai.expect(routed).not.to.include('provider.example');

      });

  Mocha.it('keeps explicit Proxy ahead of failing provider result paths',
      async function() {

        for (const rawPacData of [
          createProviderPac(''),
          RAW_INVALID_RESULT_PAC,
          RAW_THROWING_PAC,
        ]) {
          const result = await cook({
            ownProxies: [ownProxy('own.example', 443)],
            exceptions: [{pattern: 'proxy.example', action: 'PROXY'}],
          }, rawPacData);

          Chai.expect(result.ok).to.equal(true);
          Chai.expect(evaluatePac(result.cookedPacData, 'proxy.example'))
              .to.equal('HTTPS own.example:443');
        }

      });

  Mocha.it('keeps both Tor connections ordered without provider or Direct fallback',
      async function() {

        const expected = [
          'HTTPS own.example:8443',
          'SOCKS5 localhost:9050',
          'SOCKS5 localhost:9150',
          'SOCKS5 127.0.0.1:40000',
          'HTTPS 127.0.0.1:40000',
        ].join('; ');
        for (const noDirect of [false, true]) {
          const result = await cook({
            ownProxies: [ownProxy('own.example', 8443)],
            localTor: {enabled: true},
            torBrowser: {enabled: true},
            warp: {enabled: true},
            exceptions: [{pattern: 'proxy.example', action: 'PROXY'}],
            noDirect,
          }, RAW_ALWAYS_PROXY_PAC);
          Chai.expect(result.ok).to.equal(true);
          Chai.expect(evaluatePac(result.cookedPacData, 'proxy.example')).to.equal(expected);
        }

      });

  Mocha.it('keeps the two Tor onion and Direct-replacement scopes independent',
      async function() {

        const result = await cook({
          localTor: {enabled: true, useForOnion: false, useAsDirectReplacement: true},
          torBrowser: {enabled: true, useForOnion: true, useAsDirectReplacement: false},
          replaceDirectWithProxy: true,
          noDirect: true,
        });
        Chai.expect(result.ok).to.equal(true);
        Chai.expect(evaluatePac(result.cookedPacData, 'service.onion'))
            .to.equal('SOCKS5 localhost:9150');
        Chai.expect(evaluatePac(result.cookedPacData, 'provider-direct.test'))
            .to.equal('SOCKS5 localhost:9050');

      });

  Mocha.it('keeps Tor Proxy, onion and Direct-replacement scopes independent', async function() {

    for (const noDirect of [false, true]) {
      const result = await cook({
        localTor: {enabled: true, useForProxyRules: false, useForOnion: true},
        torBrowser: {enabled: true, useForProxyRules: false, useForOnion: false,
          useAsDirectReplacement: true},
        replaceDirectWithProxy: true, noDirect,
      });
      Chai.expect(result.ok).to.equal(true);
      Chai.expect(evaluatePac(result.cookedPacData, 'service.onion'))
          .to.equal('SOCKS5 localhost:9050');
      Chai.expect(evaluatePac(result.cookedPacData, 'provider-direct.test'))
          .to.equal('SOCKS5 localhost:9150');
      const empty = await cook({
        localTor: {enabled: true, useForProxyRules: false, useForOnion: true},
        torBrowser: {enabled: true, useForProxyRules: false, useAsDirectReplacement: true},
        rules: [{pattern: 'explicit.example', action: 'PROXY', enabled: true}], noDirect,
      });
      Chai.expect(empty.ok).to.equal(false);
      Chai.expect(empty.error.code).to.equal('PROXY_RULE_NO_CANDIDATE');
    }

  });

  Mocha.it('omits onion-only Tor from ordered explicit candidates without provider fallback',
      async function() {

        const result = await cook({
          ownProxies: [ownProxy('own.example', 8443)],
          localTor: {enabled: true, useForProxyRules: false, useForOnion: true},
          torBrowser: {enabled: true, useForProxyRules: true}, warp: {enabled: true},
          rules: [{pattern: '*.explicit.example', action: 'PROXY', enabled: true}],
        }, RAW_ALWAYS_PROXY_PAC);
        Chai.expect(result.ok).to.equal(true);
        for (const host of ['explicit.example', 'child.explicit.example']) {
          Chai.expect(evaluatePac(result.cookedPacData, host)).to.equal(
              'HTTPS own.example:8443; SOCKS5 localhost:9150; SOCKS5 127.0.0.1:40000; HTTPS 127.0.0.1:40000');
        }
        Chai.expect(evaluatePac(result.cookedPacData, 'service.onion'))
            .to.equal('SOCKS5 localhost:9050; SOCKS5 localhost:9150');

      });

  Mocha.it('characterizes malformed Auto results without simulating Chromium fallback',
      async function() {

        const invalid = await cook({}, RAW_INVALID_RESULT_PAC);
        const throwing = await cook({}, RAW_THROWING_PAC);

        Chai.expect(evaluatePac(invalid.cookedPacData, 'auto.example'))
            .to.equal('INVALID');
        Chai.expect(() => evaluatePac(throwing.cookedPacData, 'auto.example'))
            .to.throw('synthetic provider failure');

      });

  Mocha.it('cannot install the explicit wrapper after PAC initialization fails',
      async function() {

        const result = await cook({
          ownProxies: [ownProxy('own.example', 443)],
          exceptions: [{pattern: 'proxy.example', action: 'PROXY'}],
        }, RAW_INITIALIZATION_THROW_PAC);

        Chai.expect(result.ok).to.equal(true);
        Chai.expect(() => evaluatePac(result.cookedPacData, 'proxy.example'))
            .to.throw('synthetic initialization failure');

      });

  Mocha.it('accepts non-empty PAC text without pre-parsing its syntax',
      async function() {

        const syntaxError = await cook({}, RAW_SYNTAX_ERROR_PAC);

        Chai.expect(syntaxError.ok).to.equal(true);
        Chai.expect(() => evaluatePac(syntaxError.cookedPacData, 'auto.example'))
            .to.throw();

      });

  Mocha.it('rejects explicit Proxy when WARP contains only unusable candidates',
      async function() {

        for (const proxyString of [
          'INVALID',
          '',
          '   ',
          ' direct ; DiReCt warp-proxy.test:443',
          'UNKNOWN warp-proxy.test:443',
          'PROXY warp-proxy.test',
          'HTTPS warp-proxy.test:65536; SOCKS5 localhost:0; PROXY localhost:1e2',
          'HTTPS bad host:443; PROXY [2001:db8:::1]:8080',
          'HTTPS warp-proxy.test:443/path',
        ]) {
          const result = await cook({
            warp: {enabled: true, proxyString},
            exceptions: [{pattern: 'proxy.example', action: 'PROXY'}],
          });

          Chai.expect(result.ok, proxyString).to.equal(false);
          Chai.expect(result.error.code, proxyString).to.equal('PROXY_RULE_NO_CANDIDATE');
        }

      });

  Mocha.it('uses only valid ordered WARP entries for explicit Proxy and Direct replacement',
      async function() {

        const result = await cook({
          warp: {
            enabled: true,
            proxyString: [
              'INVALID',
              ' socks5 [2001:DB8::2]:1080 ',
              'DIRECT',
              'https synthetic:placeholder@warp.test:443',
              'socks localhost:1080',
            ].join('; '),
            useAsDirectReplacement: true,
          },
          replaceDirectWithProxy: true,
          exceptions: [
            {pattern: 'proxy.example', action: 'PROXY'},
            {pattern: 'direct.example', action: 'DIRECT'},
          ],
        });

        Chai.expect(result.ok).to.equal(true);
        const expected = 'SOCKS5 [2001:DB8::2]:1080; HTTPS warp.test:443; SOCKS4 localhost:1080';
        Chai.expect(evaluatePac(result.cookedPacData, 'proxy.example')).to.equal(expected);
        Chai.expect(evaluatePac(result.cookedPacData, 'provider-direct.test')).to.equal(expected);
        Chai.expect(evaluatePac(result.cookedPacData, 'direct.example')).to.equal('DIRECT');
        Chai.expect(result.cookedPacData).not.to.include('synthetic:placeholder');

      });

  Mocha.it('preserves Direct policy when WARP offers no replacement candidate',
      async function() {

        const warp = {enabled: true, useAsDirectReplacement: true, proxyString: 'INVALID; DIRECT'};
        for (const noDirect of [false, true]) {
          const result = await cook({warp, noDirect, replaceDirectWithProxy: true});
          Chai.expect(result.ok).to.equal(true);
          Chai.expect(evaluatePac(result.cookedPacData, 'provider-direct.test'))
              .to.equal(noDirect ? '' : 'DIRECT');
        }

      });

  Mocha.it('replaces an implicit provider fallback before omitting Direct', async function() {

    const replacement = 'SOCKS5 warp.test:1080';
    const warp = {enabled: true, useAsDirectReplacement: true, useForProxyRules: false,
      proxyString: replacement};
    const mods = {warp, noDirect: true, replaceDirectWithProxy: true,
      exceptions: [{pattern: 'explicit.example', action: 'DIRECT'}]};
    for (const [providerResult, flags, expected] of [
      [PROVIDER_PROXY_RESULT, {usePacScriptProxies: false}, replacement],
      [PROVIDER_PROXY_RESULT, {usePacScriptProxies: false, noDirect: false}, replacement],
      [' DiReCt ', {}, replacement],
      ['', {}, replacement],
      [' \t ', {}, replacement],
      ['', {warp: {}}, ''],
      [PROVIDER_PROXY_RESULT, {usePacScriptProxies: false, warp: {}}, ''],
      [PROVIDER_PROXY_RESULT, {}, PROVIDER_PROXY_RESULT],
    ]) {
      const cooked = await cook(Object.assign({}, mods, flags), createProviderPac(providerResult));
      Chai.expect(cooked.ok).to.equal(true);
      Chai.expect(evaluatePac(cooked.cookedPacData, 'provider-proxy.test')).to.equal(expected);
      Chai.expect(evaluatePac(cooked.cookedPacData, 'explicit.example')).to.equal('DIRECT');
    }

  });

  Mocha.it('separates the new cooking hash from the previous recoverable PAC hash',
      async function() {

        const mods = {noDirect: true};
        const result = await cook(mods);
        for (const version of [6, 7]) {
          const oldHash = await global.mv3PacCook.hashPacMods(mods, version);
          Chai.expect(result.pacModsSha256).not.to.equal(oldHash);
          Chai.expect(await global.mv3PacCook.matchesPreviousPacMods('test-provider', mods, oldHash))
              .to.equal(true);
        }

      });

  Mocha.it('strips structured credentials from cooked PAC', async function() {

    const password = ['test', 'credential'].join('-');
    const result = await cook({
      ownProxies: [{
        enabled: true,
        type: 'HTTPS',
        host: 'credential-proxy.example',
        port: 443,
        username: 'test-user',
        password,
      }],
      exceptions: [{pattern: 'proxy.example', action: 'PROXY'}],
    });

    Chai.expect(result.ok).to.equal(true);
    Chai.expect(result.cookedPacData).not.to.include(password);
    Chai.expect(result.cookedPacData).not.to.include('test-user@');
    Chai.expect(evaluatePac(result.cookedPacData, 'proxy.example'))
        .to.equal('HTTPS credential-proxy.example:443');

  });

  Mocha.it('synthesizes Direct only for an empty provider result', async function() {

    const result = await cook({}, createProviderPac(''));

    Chai.expect(evaluatePac(result.cookedPacData, 'provider-proxy.test'))
        .to.equal('DIRECT');

  });

  Mocha.it('removes padded and lowercase Direct without altering provider candidate order',
      async function() {

        const providerProxies = [PROVIDER_PROXY_RESULT, 'SOCKS5 [2001:db8::11]:1080'];
        for (const [providerResult, expected] of [
          [' \tdirect  ', ''],
          [`  direct  ; ${providerProxies.join('; ')}`, providerProxies.join('; ')],
          [`${providerProxies.join('; DiReCt; ')};  direct  `, providerProxies.join('; ')],
        ]) {
          const result = await cook({noDirect: true}, createProviderPac(providerResult));
          Chai.expect(result.ok).to.equal(true);
          Chai.expect(evaluatePac(result.cookedPacData, 'provider-proxy.test'))
              .to.equal(expected);
        }

      });

  Mocha.it('replaces padded and lowercase Direct in place with or without noDirect',
      async function() {

        const replacement = 'SOCKS5 [2001:db8::21]:1080; HTTPS warp.test:443';
        const firstProxy = PROVIDER_PROXY_RESULT;
        const lastProxy = 'SOCKS5 [2001:db8::22]:1080';
        const warp = {enabled: true, useAsDirectReplacement: true, proxyString: replacement};
        for (const noDirect of [false, true]) {
          for (const [providerResult, expected] of [
            [' \tdirect  ', replacement],
            [`  direct  ; ${firstProxy}`, `${replacement}; ${firstProxy}`],
            [`${firstProxy}; dIrEcT ; ${lastProxy};  direct  `,
              `${firstProxy}; ${replacement}; ${lastProxy}; ${replacement}`],
          ]) {
            const result = await cook({warp, noDirect, replaceDirectWithProxy: true},
                createProviderPac(providerResult));
            Chai.expect(result.ok).to.equal(true);
            Chai.expect(evaluatePac(result.cookedPacData, 'provider-proxy.test'))
                .to.equal(expected);
          }
        }

      });

  async function cookWithDirectReplacement() {

    return cook({
      ownProxies: [{
        enabled: true,
        type: 'HTTPS',
        host: 'direct-replacement.test',
        port: 8443,
        useAsDirectReplacement: true,
      }],
      replaceDirectWithProxy: true,
    });

  }

  Mocha.it('replaces a provider Direct result exactly once when opted in',
      async function() {

        const result = await cookWithDirectReplacement();

        Chai.expect(evaluatePac(result.cookedPacData, 'provider-direct.test'))
            .to.equal('HTTPS direct-replacement.test:8443');

      });

  Mocha.it('does not alter a provider Proxy result during Direct replacement',
      async function() {

        const result = await cookWithDirectReplacement();

        Chai.expect(evaluatePac(result.cookedPacData, 'provider-proxy.test'))
            .to.equal(PROVIDER_PROXY_RESULT);

      });

});
