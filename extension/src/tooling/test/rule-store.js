'use strict';

const Assert = require('node:assert/strict');
const {webcrypto} = require('node:crypto');

const STATE = 'mv3State';
const EFFECTIVE = 'mv3EffectiveConfigurations';
const CONFIG = 'firefoxMv3ProductRoutingConfig';
const COMMIT = 'firefoxMv3SettingsCommit';
const CREDENTIALS = 'firefoxMv3ProxyCredentials';
const GENERATIONS = 'firefoxMv3EffectiveConfigurations';
const JOURNAL = 'firefoxMv3DatasetPromotionJournal';
const MUTATION = 'firefoxMv3SettingsMutation';

function domains(prefix, count = 5000) {
  return Array.from({length: count}, (_, i) => prefix + i + '.example');
}

function storage() {
  const values = {};
  return {
    values,
    async get(keys = null) {
      if (keys === null) return structuredClone(values);
      const defaults = typeof keys === 'object' && !Array.isArray(keys) ? keys : {};
      const requested = typeof keys === 'string' ? [keys] :
        Array.isArray(keys) ? keys : Object.keys(keys);
      const result = {...defaults};
      for (const key of requested) {
        if (Object.hasOwn(values, key)) result[key] = values[key];
      }
      return structuredClone(result);
    },
    async set(items) {
      Object.assign(values, structuredClone(items));
    },
    async remove(keys) {
      for (const key of [].concat(keys)) delete values[key];
    },
    async clear() {
      await this.remove(Object.keys(values));
    },
  };
}

function database() {
  const blocks = new Map();
  let exists = false;
  const counters = {added: 0, reads: 0, keyScans: 0};
  const faults = {quota: false, loseWrite: false};
  const db = {
    createObjectStore() {},
    close() {},
    transaction(name, mode) {
      const writable = mode === 'readwrite';
      const pending = writable ? new Map(blocks) : blocks;
      let active = true;
      let requests = 0;
      const transaction = {
        abort() {
          active = false;
          queueMicrotask(() => transaction.onabort());
        },
        objectStore() {
          function request(operation) {
            requests++;
            const result = {};
            queueMicrotask(() => {
              if (!active) return;
              try {
                result.result = operation();
                result.onsuccess?.();
                requests--;
                finish();
              } catch {
                transaction.abort();
              }
            });
            return result;
          }
          return {
            get: (key) => request(() => {
              counters.reads++;
              return pending.get(key);
            }),
            getAllKeys: () => request(() => {
              counters.keyScans++;
              return [...pending.keys()];
            }),
            add: (value, key) => request(() => {
              if (!writable || pending.has(key) || faults.quota) throw new Error('test data');
              counters.added++;
              if (!faults.loseWrite) pending.set(key, value);
            }),
            delete: (key) => request(() => pending.delete(key)),
          };
        },
      };
      function finish() {
        if (!active || requests) return;
        active = false;
        if (writable) {
          blocks.clear();
          for (const [key, value] of pending) blocks.set(key, value);
        }
        transaction.oncomplete();
      }
      queueMicrotask(() => {
        if (!requests) finish();
      });
      return transaction;
    },
  };
  return {
    faults, blocks, counters,
    async databases() {
      return exists ? [{name: exists}] : [];
    },
    open(name) {
      const request = {result: db};
      queueMicrotask(() => {
        if (!exists) request.onupgradeneeded();
        exists = name;
        request.onsuccess();
      });
      return request;
    },
  };
}

function fixture(family = 'chromium', raw = storage(), indexedDB = database()) {
  const {wrap} = require('../../shared/rule-store');
  const wrapped = wrap(raw, {family, indexedDB, crypto: webcrypto});
  return {wrapped, raw, indexedDB};
}

function isSafeError(error) {
  return error.code === 'RULE_STORAGE_FAILED' &&
    error.message === 'RULE_STORAGE_FAILED' && !error.cause;
}

describe('Personal rule storage', function() {
  it('keeps an aggregate of medium-sized groups out of the three configuration copies', async function() {
    const {wrapped, raw} = fixture();
    const groups = Array.from({length: 100}, (_, i) => ({
      id: 'group-' + i, profileId: 'target', enabled: i % 2 === 0, name: 'Group ' + i,
      domains: domains('s' + i + '-' + 'x'.repeat(43), 750),
    }));
    const current = {pacMods: {rulePolicy: {profiles: [], groups, assignments: []}}};
    await wrapped.set({[STATE]: current, [EFFECTIVE]: {records: [{config: current}, {config: current}]}});
    Assert.ok(Buffer.byteLength(JSON.stringify(raw.values)) < 512 * 1024);
    Assert.deepEqual((await wrapped.get(STATE))[STATE], current);
  });

  it('leaves legacy reads, small arrays, API defaults and unrelated keys inline', async function() {
    const {wrapped, raw, indexedDB} = fixture();
    const old = {pacMods: {exceptions: {'legacy.example': true}, whitelist: ['one.example']}};
    await raw.set({[STATE]: old});
    Assert.deepEqual(await wrapped.get({[STATE]: null, missing: 'default'}),
        {[STATE]: old, missing: 'default'});
    const next = {pacMods: {exceptions: ['old.example']}, unrelated: domains('private')};
    const unrelated = {pacMods: {rules: domains('foreign')}};
    const set = raw.set.bind(raw);
    const get = raw.get.bind(raw);
    let additionalGets = 0;
    raw.get = (...args) => {
      additionalGets++;
      return get(...args);
    };
    const options = {stage: 'fixture', preflight: true};
    raw.set = (items, passedOptions) => {
      Assert.equal(passedOptions, options);
      return set(items);
    };
    await wrapped.set({[STATE]: next, unrelated}, options);
    Assert.equal(additionalGets, 0);
    Assert.deepEqual(raw.values, {[STATE]: next, unrelated});
    Assert.deepEqual(await wrapped.get(null), raw.values);
    Assert.deepEqual(await indexedDB.databases(), []);
  });

  it('shares unchanged blocks across revisions and retained Chromium generations', async function() {
    const {wrapped, raw, indexedDB} = fixture();
    const rules = domains('chrome').map((pattern, i) => ({
      pattern, note: i === 4095 ? 'Примечание 🎏' : '', enabled: i % 2 === 0, action: 'PROXY',
    }));
    const saved = {pacMods: {rules, ownProxies: [{password: 'fixture-only'}]}};
    const effective = {effectiveId: 'old', transaction: {candidateId: 'new'}, records: [
      {id: 'old', config: saved}, {id: 'new', config: saved},
    ]};
    await raw.set({[STATE]: saved});
    Assert.deepEqual((await wrapped.get(STATE))[STATE], saved);
    Assert.equal(indexedDB.blocks.size, 0);
    await wrapped.set({[STATE]: saved, [EFFECTIVE]: effective});
    Assert.equal(indexedDB.blocks.size, 2);
    Assert.ok(JSON.stringify(raw.values[STATE]).length < 400);
    Assert.deepEqual(raw.values[STATE].pacMods.ownProxies, saved.pacMods.ownProxies);
    Assert.ok([...indexedDB.blocks.values()].every((text) => !text.includes('fixture-only')));

    const edited = {pacMods: {rules: [...rules]}};
    edited.pacMods.rules[0] = {...rules[0], note: 'new'};
    await wrapped.set({[STATE]: edited});
    Assert.equal(indexedDB.counters.added, 3);

    const restarted = fixture('chromium', raw, indexedDB).wrapped;
    const before = indexedDB.counters.reads;
    const actual = await restarted.get([STATE, EFFECTIVE]);
    Assert.equal(indexedDB.counters.reads - before, 3);
    Assert.deepEqual(actual, {[STATE]: edited, [EFFECTIVE]: effective});
    actual[EFFECTIVE].records[0].config.pacMods.rules[0].note = 'local mutation';
    Assert.equal(actual[EFFECTIVE].records[1].config.pacMods.rules[0].note, rules[0].note);

    await restarted.remove(EFFECTIVE);
    Assert.equal(indexedDB.blocks.size, 2);
    Assert.deepEqual((await restarted.get(STATE))[STATE], edited);
    await restarted.clear();
    Assert.equal(indexedDB.blocks.size, 0);
  });

  it('offloads wide rule rows but leaves rows with unrelated fields inline', async function() {
    const {wrapped, raw, indexedDB} = fixture();
    const wide = [{pattern: 'wide.example', note: 'ж'.repeat(32768)}];
    const foreign = domains('legacy', 2048).map((pattern) => ({pattern, password: 'fixture-only'}));
    const sparse = domains('sparse', 2048);
    delete sparse[1];
    sparse.extra = 'legacy value';
    const input = {[STATE]: {pacMods: {whitelist: wide, rules: foreign, exceptions: sparse}}};
    await wrapped.set(input);
    Assert.deepEqual(raw.values[STATE].pacMods.rules, foreign);
    Assert.deepEqual(raw.values[STATE].pacMods.exceptions, sparse);
    Assert.ok(!Array.isArray(raw.values[STATE].pacMods.whitelist));
    Assert.equal(indexedDB.blocks.size, 1);
    Assert.ok([...indexedDB.blocks.values()].every((text) => !text.includes('fixture-only')));
    Assert.deepEqual(await wrapped.get(STATE), input);
  });

  it('hydrates Firefox saved, promotion and auth-retained snapshots plus future rule policy exactly', async function() {
    const {wrapped, raw, indexedDB} = fixture('firefox');
    const names = domains('firefox');
    const assignments = names.map((pattern, i) => ({pattern, profileId: 'proxy-' + i}));
    const rules = {proxy: names, direct: ['direct.example'], whitelist: []};
    const rulePolicy = {assignments, groups: [{id: 'group', domains: names}]};
    const config = {routingConfig: {rules, rulePolicy}};
    const commit = {settings: {rules, rulePolicy}};
    const credentials = {entries: [{user: 'fixture-only', password: 'fixture-pass'}]};
    const mutation = {schemaVersion: 1, status: 'WRITING'};
    const values = {[CONFIG]: config, [COMMIT]: commit, [CREDENTIALS]: credentials,
      [JOURNAL]: {oldConfig: config, newConfig: config}, [MUTATION]: mutation,
      [GENERATIONS]: {records: [{[CONFIG]: config, [COMMIT]: commit, [CREDENTIALS]: credentials}]}};
    await wrapped.set(values);
    Assert.equal(indexedDB.blocks.size, 4);
    Assert.deepEqual(raw.values[CREDENTIALS], credentials);
    Assert.deepEqual(raw.values[MUTATION], mutation);
    Assert.ok(JSON.stringify(raw.values[GENERATIONS]).length < 2000);
    const hydrated = await wrapped.get();
    Assert.deepEqual(hydrated, values);
    hydrated[CONFIG].routingConfig.rulePolicy.assignments[0].profileId = 'local mutation';
    Assert.equal(hydrated[COMMIT].settings.rulePolicy.assignments[0].profileId, 'proxy-0');
    Assert.ok([...indexedDB.blocks.values()].every((text) => !text.includes('fixture-only')));
    await wrapped.remove([CONFIG, COMMIT, GENERATIONS]);
    Assert.equal(indexedDB.blocks.size, 4, 'both promotion tuples still pin their bodies');
    await wrapped.remove(JOURNAL);
    Assert.equal(indexedDB.blocks.size, 0);
  });

  it('keeps IDB off when APIs are absent but rejects a referenced read', async function() {
    const {wrap} = require('../../shared/rule-store');
    const {wrapped, raw} = fixture();
    const legacy = wrap(raw, {family: 'chromium', indexedDB: null, crypto: null});
    const old = {pacMods: {rules: domains('inline')}};
    await legacy.set({[STATE]: old});
    Assert.deepEqual(await legacy.get(STATE), {[STATE]: old});
    await wrapped.set({[STATE]: old});
    await Assert.rejects(legacy.get(STATE), isSafeError);
  });

  it('keeps the previous revision after quota failure, missing write and raw commit rejection', async function() {
    const {wrapped, raw, indexedDB} = fixture();
    const first = {[STATE]: {pacMods: {rules: domains('first')}}};
    const second = {[STATE]: {pacMods: {rules: domains('second')}}};
    await wrapped.set(first);
    const previous = structuredClone(raw.values);
    indexedDB.faults.quota = true;
    await Assert.rejects(wrapped.set(second), isSafeError);
    Assert.deepEqual(raw.values, previous);
    indexedDB.faults.quota = false;
    indexedDB.faults.loseWrite = true;
    await Assert.rejects(wrapped.set(second), isSafeError);
    Assert.deepEqual(raw.values, previous);
    indexedDB.faults.loseWrite = false;
    raw.set = async () => {
      const error = new Error('test app error');
      error.code = 'APP_STORAGE_FAILURE';
      throw error;
    };
    await Assert.rejects(wrapped.set(second), {code: 'APP_STORAGE_FAILURE'});
    Assert.deepEqual(raw.values, previous);
    Assert.deepEqual(await wrapped.get(STATE), first);
    Assert.equal(indexedDB.blocks.size, 4);
    const restarted = fixture('chromium', raw, indexedDB).wrapped;
    await restarted.collect();
    Assert.equal(indexedDB.blocks.size, 2);
  });

  it('reuses verified blocks across alternating Saved and Effective reads and rechecks every body', async function() {
    const {wrap} = require('../../shared/rule-store');
    const raw = storage();
    const indexedDB = database();
    let largeDigests = 0;
    const crypto = {subtle: {digest(algorithm, bytes) {
      if (bytes.length > 4096) largeDigests++;
      return webcrypto.subtle.digest(algorithm, bytes);
    }}};
    const wrapped = wrap(raw, {family: 'chromium', indexedDB, crypto});
    const saved = {pacMods: {rules: domains('saved', 2500)}};
    const active = {records: [{config: {pacMods: {rules: domains('active', 2500)}}}]};
    await wrapped.set({[STATE]: saved, [EFFECTIVE]: active});
    const before = indexedDB.counters.reads;
    largeDigests = 0;
    for (const key of [STATE, EFFECTIVE, STATE]) {
      const current = (await wrapped.get(key))[key];
      Assert.deepEqual(current, key === STATE ? saved : active);
    }
    Assert.equal(indexedDB.counters.reads - before, 3);
    Assert.equal(largeDigests, 0);
    await wrapped.set({[STATE]: {...saved, status: 'pending'}});
    Assert.equal(largeDigests, 0);
    const hash = raw.values[EFFECTIVE].records[0].config.pacMods.rules.hashes[0];
    const original = indexedDB.blocks.get(hash);
    indexedDB.blocks.set(hash, original.replace('active', 'edited'));
    await Assert.rejects(wrapped.get(EFFECTIVE), isSafeError);
    await Assert.rejects(wrapped.set({[EFFECTIVE]: active}), isSafeError);
    Assert.notEqual(indexedDB.blocks.get(hash), original);
    indexedDB.blocks.set(hash, original);
    await wrapped.remove(STATE);
    Assert.equal(indexedDB.blocks.size, 1);
    const restarted = wrap(raw, {family: 'chromium', indexedDB, crypto});
    largeDigests = 0;
    Assert.deepEqual((await restarted.get(EFFECTIVE))[EFFECTIVE], active);
    Assert.equal(largeDigests, 1);
  });

  it('fails closed on missing/corrupt references and never sweeps around them', async function() {
    const {wrapped, raw, indexedDB} = fixture();
    await wrapped.set({[STATE]: {pacMods: {rules: domains('first')}}});
    await wrapped.set({[EFFECTIVE]: {records: [{config: {pacMods: {rules: domains('pinned')}}}]}});
    const key = indexedDB.blocks.keys().next().value;
    const original = indexedDB.blocks.get(key);
    indexedDB.blocks.delete(key);
    await Assert.rejects(wrapped.get(STATE), isSafeError);
    indexedDB.blocks.set(key, '["different.example"]');
    await Assert.rejects(wrapped.get(STATE), isSafeError);
    indexedDB.blocks.set('orphan', '[]');
    await Assert.rejects(wrapped.collect(), isSafeError);
    Assert.ok(indexedDB.blocks.has('orphan'));
    indexedDB.blocks.set(key, original);
    await wrapped.collect();
    Assert.ok(!indexedDB.blocks.has('orphan'));
    raw.values[STATE].pacMods.rules.$rcbRuleBlocks = 9;
    await Assert.rejects(wrapped.get(STATE), isSafeError);
  });

  it('rejects reordered complete blocks and cleans up a pointer-less restart', async function() {
    const {wrapped, raw, indexedDB} = fixture();
    const values = {[STATE]: {pacMods: {rules: domains('order', 8192)}}};
    await wrapped.set(values);
    raw.values[STATE].pacMods.rules.hashes.reverse();
    await Assert.rejects(wrapped.get(STATE), isSafeError);
    Assert.equal(indexedDB.blocks.size, 2);
    await raw.clear();
    const restarted = fixture('chromium', raw, indexedDB).wrapped;
    await restarted.collect();
    Assert.equal(indexedDB.blocks.size, 0);
  });

  it('serializes competing writes/removal and avoids sweeping unchanged root references', async function() {
    const {wrapped, raw, indexedDB} = fixture();
    const first = {[STATE]: {pacMods: {rules: domains('first')}}};
    const second = {[STATE]: {pacMods: {rules: domains('second')}}};
    await Promise.all([wrapped.set(first), wrapped.remove(STATE), wrapped.set(second)]);
    Assert.deepEqual(await wrapped.get(STATE), second);
    Assert.equal(indexedDB.blocks.size, 2);
    const scans = indexedDB.counters.keyScans;
    await wrapped.set({[STATE]: {...second[STATE], unrelatedMetadata: true}});
    Assert.equal(indexedDB.counters.keyScans, scans);
    Assert.equal(raw.values[STATE].unrelatedMetadata, true);
  });
});
