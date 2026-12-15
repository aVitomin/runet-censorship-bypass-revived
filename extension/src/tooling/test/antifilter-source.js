'use strict';

const Assert = require('node:assert/strict');
const Crypto = require('node:crypto');
const Source = require('../../shared/antifilter-source');
const NOW = Date.parse('2026-10-29T12:00:00.000Z');
const UPDATED = '2026-10-29T11:40:00.000Z';
const sha256 = bytes => Crypto.createHash('sha256').update(bytes).digest('hex');
const BYTES = new TextEncoder().encode('example.com\n');

function metadata(overrides = {}) {
  const receipt = Object.assign({schemaVersion: 1, sourceId: Source.SOURCE_ID,
    sourceUrl: Source.SOURCE_URL, sourceSha256: 'a'.repeat(64), sourceBytes: 34000000,
    updatedAt: UPDATED, checkedAt: new Date(NOW).toISOString(), ruleCount: 1760000,
    lines: 1760100, excludedRows: 34, policy: 'QUARANTINE_INVALID_V1',
    rejections: {INVALID_DNS_HOSTNAME: 13, NON_HOST_SYNTAX: 12, IP_OR_PUBLIC_SUFFIX: 9}}, overrides);
  return {receipt, envelope: {schemaVersion: 2, providerKey: 'antifilter',
    datasetVersion: `source-${receipt.updatedAt.replace(/\D/g, '')}-${receipt.sourceSha256}`,
    generatedAt: receipt.updatedAt, sourceRevisions: [{sourceId: Source.SOURCE_ID,
      revision: `sha256=${receipt.sourceSha256}`}], ruleCount: receipt.ruleCount,
    artifactByteCount: 15000000, artifactSha256: 'b'.repeat(64), routeTableVersion: 1}};
}

function harness(options = {}) {
  const state = {reads: 0, cancel: 0, begin: 0, release: 0, stage: 0, requests: []};
  const headers = new Map(Object.entries(Object.assign({
    'last-modified': 'Thu, 29 Oct 2026 11:40:00 GMT', 'content-length': String(BYTES.length),
  }, options.headers)));
  const reader = {
    async read() {
      state.reads++;
      if (options.hangBody) return new Promise(() => {});
      return state.reads === 1 ? {value: options.chunk || BYTES, done: false} : {done: true};
    },
    async cancel() {state.cancel++;}, releaseLock() {},
  };
  const response = Object.assign({url: Source.SOURCE_URL, status: 200,
    headers: {get: name => headers.has(name) ? headers.get(name) : null},
    body: {getReader: () => reader, cancel: () => reader.cancel()}}, options.response);
  const session = {floor: options.floor || null, async release() {state.release++;},
    async cleanup() {}, async stage(candidate, signal) {
      Assert.equal(signal.aborted, false);
      state.stage++; state.candidate = candidate;
      if (options.stageError) throw Object.assign(new Error(), {code: options.stageError});
      return {unchanged: false};
    }};
  const updater = Source.createUpdater({
    now: () => NOW, timeoutMs: options.timeoutMs || 1000, sha256, confirmRulist: options.confirmRulist,
    store: {async begin() {state.begin++; return session;},
      async loadCandidate() {
        if (options.cached === 'corrupt') throw new Error('test corruption');
        return options.cached ? {candidate: options.cached, verification: {ok: true}} : null;
      }},
    async fetchImpl(url, args) {
      state.requests.push({url, headers: args.headers || {}});
      Assert.equal(args.redirect, 'manual'); Assert.equal(args.credentials, 'omit');
      Assert.equal(args.referrerPolicy, 'no-referrer'); Assert.equal(args.cache, 'no-store');
      state.signal = args.signal;
      if (options.respond) return options.respond(url, args);
      Assert.equal(url, Source.SOURCE_URL);
      if (options.hangFetch) return new Promise(() => {});
      if (options.fetchError) throw new Error('Sensitive response detail must not escape');
      const next = options.responses && options.responses[state.requests.length - 1];
      return Object.assign({}, response, next);
    },
    // Transport-boundary double only. Real import/store validation is covered
    // by codec tests and full-source browser QA; this is deliberately not a dataset.
    async importStream(chunks, store, config) {
      for await (const chunk of chunks) Assert.ok(chunk instanceof Uint8Array);
      state.mode = config.mode; state.previousRules = config.previousRules;
      if (options.importError) throw Object.assign(new Error(), {code: options.importError});
      return {payload: {transportTestOnly: true}, assessment: {accepted: !options.blocked},
        stats: {ruleCount: 1760000, lines: 1760100, rejectedLines: 0, rejected: {}}};
    },
  });
  return {state, updater};
}

describe('Antifilter HTTPS download and source receipts', function() {
  it('accepts growth beyond the old record and artifact caps with finite upper bounds', function() {
    const {receipt, envelope} = metadata({ruleCount: 3000000, lines: 3000100});
    envelope.artifactByteCount = 28 * 1024 * 1024;
    Assert.equal(Source.validateBinding(envelope, receipt).ruleCount, 3000000);
    Assert.throws(() => Source.validateReceipt({...receipt, ruleCount: 3000001}),
        {code: 'ANTIFILTER_RECEIPT_INVALID'});
    Assert.throws(() => Source.validateBinding({...envelope, artifactByteCount: 32 * 1024 * 1024}, receipt),
        {code: 'ANTIFILTER_RECEIPT_MISMATCH'});
  });

  it('distinguishes a capacity limit from a malformed or incomplete list', async function() {
    for (const importError of ['ARTIFACT_TOO_LARGE', 'TOO_MANY_RULES', 'TOO_MANY_LINES']) {
      const {state, updater} = harness({importError});
      Assert.equal((await updater.fetchAndStage()).code, 'ANTIFILTER_CAPACITY_EXCEEDED');
      Assert.equal(state.stage, 0);
      Assert.equal(state.release, 1);
    }
    const large = harness({headers: {'content-length': String(Source.LIMITS.sourceBytes + 1)}});
    Assert.equal((await large.updater.check()).code, 'ANTIFILTER_CAPACITY_EXCEEDED');
    Assert.equal(large.state.reads, 0);
    for (const params of [{importError: 'INVALID_RULE_COUNT'}, {headers: {'content-length': '1'}}]) {
      const failure = await harness(params).updater.check();
      Assert.equal(failure.ok, false);
      Assert.notEqual(failure.code, 'ANTIFILTER_CAPACITY_EXCEEDED');
    }
  });

  const approved = {mode: 'QUARANTINE_INVALID_V1', useRulistFallback: true};
  const rev = '9'.repeat(40);
  const github = 'https://api.github.com/repos/bol-van/rulist/commits?path=reestr_hostname.txt&per_page=1';
  const pinned = 'https://raw.githubusercontent.com/bol-van/rulist/' + rev + '/reestr_hostname.txt';
  const reply = (url, body, status = 200, headers = {}) => Object.defineProperty(
      new Response(body, {status, headers}), 'url', {value: url});
  const commits = (date = UPDATED, sha = rev) => JSON.stringify([
    {sha, commit: {committer: {date: date.replace('.000Z', 'Z')}}},
  ]);

  function network(options = {}) {
    return harness({...options, respond(url, args) {
      if (url === Source.SOURCE_URL) {
        if (options.primary) return options.primary(url, args);
        return reply(url, null, 503);
      }
      Assert.deepEqual(args.headers || {}, {});
      if (url === github) return reply(github, options.metadata || commits());
      Assert.equal(url, pinned);
      return options.backup ? options.backup(url) : reply(url, BYTES);
    }});
  }

  it('only uses the pinned Rulist revision on explicit consent and a recoverable failure', async function() {
    for (const useRulistFallback of [false, undefined, 'true', 1]) {
      const t = network();
      Assert.equal((await t.updater.fetchAndStage({useRulistFallback})).ok, false);
      Assert.deepEqual(t.state.requests.map(x => x.url), [Source.SOURCE_URL]);
    }
    const test = network();
    const res = await test.updater.fetchAndStage(approved);
    Assert.equal(res.ok, true, res.code);
    Assert.deepEqual(test.state.requests.map(x => x.url), [Source.SOURCE_URL, github, pinned]);
    Assert.equal(res.receipt.sourceId, 'rulist-domains');
    Assert.equal(res.receipt.sourceUrl, pinned);
    Assert.equal(res.receipt.updatedAt, UPDATED);
    Assert.equal(res.receipt.sourceSha256, sha256(BYTES));
    Assert.match(test.state.candidate.envelope.datasetVersion, /^rulist-/);
    Assert.doesNotThrow(() => Source.validateBinding(test.state.candidate.envelope, res.receipt));
    for (const url of [pinned + '?extra', pinned.replace(rev, 'main'), pinned.replace('com/', 'com/x/')]) {
      Assert.throws(() => Source.validateReceipt({...res.receipt, sourceUrl: url}));
    }
    Assert.throws(() => Source.validateBinding(test.state.candidate.envelope, {
      ...res.receipt, sourceUrl: pinned.replace(rev, 'a'.repeat(40)),
    }));
  });

  it('stops the backup before each request and staging when consent is withdrawn', async function() {
    for (const limit of [0, 1, 2]) {
      let checks = 0;
      const test = network({confirmRulist: async () => ++checks <= limit});
      const result = await test.updater.fetchAndStage(approved);
      Assert.equal(result.code, 'ANTIFILTER_BACKUP_DISABLED');
      Assert.equal(test.state.requests.length, 1 + limit);
      Assert.equal(test.state.stage, 0);
      Assert.equal(test.state.release, 1);
    }
  });

  it('uses the backup for connection loss, stalled primary or stale list, never a bad format', async function() {
    const ok = (url, when = UPDATED) => reply(url, BYTES, 200, {'Last-Modified': when});
    for (const primary of [() => { throw new Error('test network'); },
      () => new Promise(() => {}), url => ok(url, '2026-10-10T00:00:00Z')]) {
      const t = network({primary, timeoutMs: 180});
      const result = await t.updater.check(approved);
      Assert.equal(result.ok, true, result.code);
      Assert.equal(result.fallback, true);
      Assert.equal(t.state.stage, 0);
    }
    for (const primary of [url => reply(url, null, 302), () => ok('https://other.invalid'),
      url => ok(url, '2030-01-01T00:00:00Z'), url => ok(url, 'not a date')]) {
      const t = network({primary});
      Assert.equal((await t.updater.check(approved)).ok, false);
      Assert.equal(t.state.requests.length, 1);
    }
    const invalid = network({primary: url => ok(url), blocked: true});
    Assert.equal((await invalid.updater.fetchAndStage(approved)).ok, false);
    Assert.equal(invalid.state.requests.length, 1);
  });

  it('never sends a primary validator to GitHub or treats a failed backup as a fresh check', async function() {
    const floor = metadata({updatedAt: '2026-10-28T00:00:00.000Z'});
    const t = network({floor, backup: url => reply(url, null, 503)});
    const result = await t.updater.fetchAndStage(approved);
    Assert.equal(result.code, 'ANTIFILTER_BACKUP_FAILED');
    Assert.ok(t.state.requests[0].headers['If-Modified-Since']);
    Assert.deepEqual(t.state.requests.slice(1).map(item => item.headers), [{}, {}]);
    Assert.equal(t.state.stage, 0);
    Assert.equal(result.sourceUpdatedAt, undefined);
  });

  it('refuses stale, untrusted or oversized Rulist metadata without downloading list bytes', async function() {
    for (const revision of [commits('2026-09-10T00:00:00Z'), commits('2030-01-01T00:00:00Z'),
      commits(UPDATED, '../untrusted'), commits('2026-02-30T12:30:00Z'), 'not json', ' '.repeat(65537)]) {
      const t = network({metadata: revision});
      const result = await t.updater.fetchAndStage(approved);
      Assert.equal(result.ok, false);
      Assert.equal(t.state.requests.length, 2);
      Assert.equal(t.state.stage, 0);
      Assert.doesNotMatch(JSON.stringify(result), /untrusted/);
    }
    const stale = network({floor: metadata(), metadata: commits('2026-10-28T00:00:00Z')});
    Assert.equal((await stale.updater.fetchAndStage(approved)).code, 'ANTIFILTER_BACKUP_OLDER');
    Assert.equal(stale.state.requests.length, 2);
  });

  it('keeps the previous data on unexpected backup responses or quality loss', async function() {
    for (const backup of [() => reply(Source.SOURCE_URL, BYTES), url => reply(url, null, 403),
      url => reply(url, BYTES, 206)]) {
      const t = network({backup});
      Assert.equal((await t.updater.fetchAndStage(approved)).ok, false);
      Assert.equal(t.state.stage, 0);
    }
    const rejected = network({blocked: true});
    Assert.equal((await rejected.updater.fetchAndStage(approved)).ok, false);
    Assert.equal(rejected.state.stage, 0);
  });

  it('never sends a backup validator to the primary and returns on a fresh primary revision', async function() {
    const test = network({metadata: commits('2026-10-28T00:00:00Z'),
      backup: url => reply(url, 'a.example\n')});
    Assert.ok((await test.updater.fetchAndStage(approved)).ok);
    const floor = test.state.candidate;
    const available = network({floor, primary: url => reply(url, BYTES, 200, {'Last-Modified': UPDATED})});
    const result = await available.updater.fetchAndStage(approved);
    Assert.equal(result.ok, true, result.code);
    Assert.equal(result.receipt.sourceId, Source.SOURCE_ID);
    Assert.deepEqual(available.state.requests, [{url: Source.SOURCE_URL, headers: {}}]);
    const same = network({floor, cached: floor, metadata: commits('2026-10-28T00:00:00Z')});
    const repeated = await same.updater.fetchAndStage(approved);
    Assert.ok(repeated.notModified);
    Assert.equal(same.state.requests.length, 2);
    Assert.equal(same.state.stage, 0);
  });

  it('revalidates only the exact stored snapshot and never refreshes its revision on 304', async function() {
    const floor = metadata();
    for (const checkOnly of [true, false]) {
      const {state, updater} = harness({floor, cached: floor, responses: [{status: 304}]});
      const result = await updater[checkOnly ? 'check' : 'fetchAndStage']({mode: floor.receipt.policy});
      Assert.equal(result.ok, true);
      Assert.equal(result.notModified, true);
      Assert.equal(result.sourceUpdatedAt, Date.parse(UPDATED));
      Assert.equal(state.requests.length, 1);
      Assert.equal(state.requests[0].headers['If-Modified-Since'], new Date(UPDATED).toUTCString());
      Assert.equal(state.reads + state.stage, 0);
      Assert.equal(state.release, 1);
      if (!checkOnly) {
        Assert.deepEqual(result.receipt, floor.receipt);
        Assert.equal(result.artifactSha256, floor.envelope.artifactSha256);
      }
    }
  });

  it('repairs a lost, corrupt or mismatched 304 candidate exactly once without a validator', async function() {
    const floor = metadata({updatedAt: '2026-10-28T08:00:00.000Z',
      checkedAt: '2026-10-28T08:01:00.000Z'});
    const unchanged = {status: 304, headers: new Headers({'Last-Modified': floor.receipt.updatedAt})};
    for (const cached of [null, 'corrupt', metadata(), floor]) {
      // Exercise readback failures with a valid validator, and separately
      // reject a conflicting 304 date even if the cached data is intact.
      const first = cached === floor ? {status: 304} : unchanged;
      const {state, updater} = harness({floor, cached, responses: [first, {status: 200}]});
      Assert.equal((await updater.fetchAndStage({mode: floor.receipt.policy})).ok, true);
      Assert.ok(state.requests[0].headers['If-Modified-Since']);
      Assert.equal(state.requests.length, 2);
      Assert.deepEqual(state.requests[1].headers, {});
      Assert.equal(state.stage, 1);
    }
    const retry = harness({floor, responses: [unchanged, {status: 304}]});
    Assert.equal((await retry.updater.fetchAndStage({mode: floor.receipt.policy})).ok, false);
    Assert.equal(retry.state.requests.length, 2);
    Assert.equal(retry.state.stage, 0);
  });

  it('never promotes an unbound, redirected, expired or cross-policy 304', async function() {
    const mode = 'QUARANTINE_INVALID_V1';
    for (const [floor, policy] of [[null, {}], [metadata(), {}], [metadata(), {mode, force: true}],
      [metadata({updatedAt: '2026-10-17T00:00:00.000Z'}), {mode}]]) {
      const {state, updater} = harness({floor, cached: floor, responses: [{status: 304}]});
      Assert.equal((await updater.fetchAndStage(policy)).ok, false);
      Assert.deepEqual(state.requests[0].headers, {});
      Assert.equal(state.stage, 0);
    }
    const floor = metadata();
    for (const reply of [{status: 304, redirected: true}, {status: 304, url: 'https://other.invalid/'}]) {
      const {state, updater} = harness({floor, cached: floor, responses: [reply]});
      Assert.equal((await updater.fetchAndStage({mode: floor.receipt.policy})).ok, false);
      Assert.equal(state.requests.length, 1);
      Assert.equal(state.stage, 0);
    }
  });

  it('diagnoses response failures and releases scratch data without staging', async function() {
    const valid = harness();
    Assert.deepEqual(await valid.updater.check(), {ok: true, fallback: false,
      sourceUpdatedAt: Date.parse(UPDATED)});
    Assert.equal(valid.state.stage, 0);
    Assert.equal(valid.state.release, 1);
    const denied = harness({response: {status: 403}});
    Assert.equal((await denied.updater.check()).httpStatus, 403);
    Assert.equal(denied.state.stage, 0);
    const offline = harness({fetchError: true});
    Assert.equal((await offline.updater.check()).code, 'ANTIFILTER_FETCH_FAILED');
  });
  it('retains only bounded network diagnostics on an actual update', async function() {
    const denied = harness({response: {status: 503}});
    Assert.deepEqual(await denied.updater.fetchAndStage(), {
      ok: false, status: 'REJECTED', code: 'ANTIFILTER_HTTP_REJECTED', httpStatus: 503,
    });
    const offline = harness({fetchError: true});
    Assert.deepEqual(await offline.updater.fetchAndStage(), {
      ok: false, status: 'REJECTED', code: 'ANTIFILTER_FETCH_FAILED',
    });
    Assert.equal(offline.state.stage + denied.state.stage, 0);
  });

  it('binds source metadata, exclusions and compact identity without asserting a signature', function() {
    const good = metadata();
    Assert.equal(Source.validateBinding(good.envelope, good.receipt).excludedRows, 34);
    for (const overrides of [{sourceUrl: Source.SOURCE_URL + '?token=x'}, {sourceId: 'anticensority-pac'},
      {sourceBytes: Source.LIMITS.sourceBytes + 1}, {policy: 'STRICT'}, {ruleCount: 1499999},
      {excludedRows: 35}, {rejections: {INVALID_DNS_HOSTNAME: 34}}, {updatedAt: 'invalid'}]) {
      Assert.throws(() => Source.validateReceipt(Object.assign({}, good.receipt, overrides)));
    }
    Assert.throws(() => Source.validateBinding(Object.assign({}, good.envelope,
      {providerKey: 'anticensority'}), good.receipt));
    Assert.throws(() => Source.validateBinding(Object.assign({}, good.envelope,
      {sourceRevisions: [{sourceId: Source.SOURCE_ID, revision: 'sha256=' + 'c'.repeat(64)}]}),
    good.receipt));
  });

  it('rejects rollback, timestamp conflicts, reinterpretation and large rule loss', function() {
    const old = metadata({updatedAt: '2026-10-28T11:40:00.000Z', checkedAt: '2026-10-28T12:00:00.000Z'});
    Assert.doesNotThrow(() => Source.checkContinuity(metadata({sourceSha256: 'c'.repeat(64)}), old));
    Assert.doesNotThrow(() => Source.checkContinuity(old, old));
    for (const receipt of [
      {updatedAt: '2026-10-27T00:00:00.000Z'},
      {updatedAt: old.receipt.updatedAt, sourceSha256: 'c'.repeat(64)},
      {updatedAt: UPDATED},
      {updatedAt: UPDATED, sourceSha256: 'c'.repeat(64), ruleCount: 1500000},
    ]) Assert.throws(() => Source.checkContinuity(metadata(receipt), old));
    const conflicting = metadata(Object.assign({}, old.receipt));
    conflicting.envelope.artifactSha256 = 'd'.repeat(64);
    Assert.throws(() => Source.checkContinuity(conflicting, old), /ANTIFILTER_SOURCE_CONFLICT/);
  });

  it('hashes bounded bytes and stages without changing any active state', async function() {
    const {state, updater} = harness();
    const result = await updater.fetchAndStage();
    Assert.equal(result.ok, true, result.code);
    Assert.equal(state.mode, 'STRICT');
    Assert.equal(result.status, 'PREPARED_INACTIVE');
    Assert.equal(result.activationEligible, false);
    Assert.equal(result.receipt.sourceSha256, sha256(BYTES));
    Assert.equal(result.receipt.sourceBytes, BYTES.length);
    Assert.equal(state.stage, 1); Assert.equal(state.release, 1);
    Assert.equal(state.signal.aborted, true);
    Assert.equal(state.candidate.envelope.artifactSha256, sha256(state.candidate.artifactBytes));
  });

  it('requires explicit quarantine and passes prior rule count to the importer', async function() {
    const floor = metadata({updatedAt: '2026-10-28T11:40:00.000Z',
      checkedAt: '2026-10-28T12:00:00.000Z'});
    const {state, updater} = harness({floor});
    const result = await updater.fetchAndStage({mode: 'QUARANTINE_INVALID_V1'});
    Assert.equal(result.ok, true, result.code);
    Assert.equal(state.mode, 'QUARANTINE_INVALID_V1');
    Assert.equal(state.previousRules, floor.receipt.ruleCount);
  });

  it('rejects redirects, alternate URLs, status, size and date before accepting data', async function() {
    const cases = [
      {response: {status: 302}}, {response: {status: 304}}, {response: {redirected: true}},
      {response: {type: 'opaqueredirect', url: ''}},
      {response: {url: 'https://untrusted.example/list'}},
      {response: {url: 'https://user:password@antifilter.download/list/domains.lst'}},
      {headers: {'content-length': String(Source.LIMITS.sourceBytes + 1)}},
      {headers: {'content-length': 'invalid'}}, {headers: {'last-modified': null}},
      {headers: {'last-modified': 'Sat, 31 Oct 2026 12:00:00 GMT'}},
      {headers: {'last-modified': 'Thu, 01 Oct 2026 12:00:00 GMT'}},
    ];
    for (const options of cases) {
      const {state, updater} = harness(options);
      const result = await updater.fetchAndStage();
      Assert.equal(result.ok, false);
      Assert.equal(state.reads, 0); Assert.equal(state.stage, 0); Assert.equal(state.release, 1);
      Assert.doesNotMatch(JSON.stringify(result), /password|untrusted\.example/);
    }
  });

  it('catches truncated, oversized, blocked and storage-failed preparations', async function() {
    for (const options of [{headers: {'content-length': String(BYTES.length + 1)}},
      {chunk: new Uint8Array(Source.LIMITS.sourceBytes + 1)}, {blocked: true},
      {fetchError: true}, {stageError: 'ANTIFILTER_STORE_FAILED'}]) {
      const {state, updater} = harness(options);
      const result = await updater.fetchAndStage();
      Assert.equal(result.ok, false); Assert.equal(state.release, 1);
      Assert.doesNotMatch(JSON.stringify(result), /Sensitive/);
    }
  });

  it('bounds fetch/body hangs and observes cancellation without staging', async function() {
    for (const options of [{hangFetch: true}, {hangBody: true}]) {
      const {state, updater} = harness(Object.assign({timeoutMs: 10}, options));
      const result = await updater.fetchAndStage();
      Assert.equal(result.code, 'ANTIFILTER_TIMEOUT');
      Assert.equal(state.stage, 0); Assert.equal(state.release, 1);
    }
    const controller = new AbortController(); controller.abort();
    const {state, updater} = harness();
    Assert.equal((await updater.fetchAndStage({signal: controller.signal})).code, 'ANTIFILTER_CANCELLED');
    Assert.equal(state.begin, 0);
    Assert.equal((await updater.fetchAndStage({mode: 'UNKNOWN'})).code, 'ANTIFILTER_POLICY_INVALID');
  });
});
