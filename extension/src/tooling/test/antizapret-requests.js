'use strict';

const Assert = require('node:assert/strict');
const Pac = require('../../shared/antizapret-pac');

describe('Antizapret request interval', function() {
  const initial = 1780000000000;
  let now;
  let record;
  let storage;
  const start = () => Pac.createRequestGate(storage, () => now);

  beforeEach(function() {
    now = initial;
    record = {};
    storage = {
      async get(key) {
        return key in record ? {[key]: record[key]} : {};
      },
      async set(update) {
        Object.assign(record, update);
      },
    };
  });

  it('serializes overlapping calls and measures 60s from dispatch, including storage delay', async function() {
    let calls = 0;
    const run = start();
    const write = storage.set;
    storage.set = async (update) => {
      if (!calls) now += 777;
      await write(update);
    };
    const load = async () => ({value: ++calls});
    const [first, second] = await Promise.all([run(load), run(load)]);
    Assert.equal(first.value, 1);
    Assert.equal(first.startedAt, initial + 777);
    Assert.equal(second.retryAfterSeconds, 60);
    now += 59999;
    Assert.equal((await start()(load)).retryAfterSeconds, 1);
    Assert.equal(calls, 1);
    now++;
    Assert.equal((await start()(load)).value, 2);
    Assert.equal(calls, 2);
  });

  it('counts failures and keeps only timing and a numeric fallback index across restarts', async function() {
    const run = start();
    const op = async () => ({value: {body: 'synthetic-only'}, next: 2});
    const result = await run(op);
    Assert.equal(result.value.body, 'synthetic-only');
    Assert.deepEqual(Object.values(record), [{startedAt: initial, next: 2}]);
    now += 800;
    Assert.equal((await start()(op)).retryAfterSeconds, 60);
    now += 59200;
    let previous;
    await Assert.rejects(start()(async (index) => {
      previous = index;
      throw new Error('test network refusal');
    }), /refusal/);
    Assert.equal(previous, 2);
    Assert.equal((await start()(op)).retryAfterSeconds, 60);
  });

  it('requires a durable reservation and recovers a terminated or clock-reversed attempt', async function() {
    let calls = 0;
    const load = async () => ({value: ++calls});
    for (const method of ['get', 'set']) {
      const bad = Object.assign({}, storage, {[method]: async () => { throw new Error('offline'); }});
      await Assert.rejects(Pac.createRequestGate(bad)(load), /offline/);
    }
    Assert.equal(calls, 0);
    const write = storage.set;
    let count = 0;
    storage.set = async (update) => {
      if (++count === 2) throw new Error('interrupted');
      await write(update);
    };
    await Assert.rejects(start()(load), /interrupted/);
    Assert.equal((await start()(load)).retryAfterSeconds, 60);
    now -= 120000;
    Assert.equal((await start()(load)).retryAfterSeconds, 60);
    Assert.equal(calls, 1);
    now += 60000;
    Assert.equal((await start()(load)).value, 2);
  });
});
