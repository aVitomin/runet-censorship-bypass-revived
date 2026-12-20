'use strict';

const Assert = require('node:assert/strict');

describe('Batch edit history', function() {
  it('only keeps the reviewed delta in the current Options document', function() {
    const Actions = require('../../shared/rule-actions');
    const page = {};
    let cancel;
    const clock = {
      setTimeout(handler, ms) {
        Assert.equal(ms, 30 * 60 * 1000);
        cancel = handler;
        return 2;
      },
      clearTimeout() {},
    };
    const plan = {add: [{pattern: 'added.test', group: 'proxy'}],
      remove: [], draft: {note: 'future', password: 'discard'}};
    Actions.remember(page, plan, clock);
    Assert.deepEqual(Actions.previous(page), {add: plan.add, remove: []});
    Assert.equal(Actions.previous({}), undefined);
    cancel();
    Assert.equal(Actions.previous(page), undefined);
  });

  it('does not drop the newer operation when an old timeout fires late', function() {
    const Actions = require('../../shared/rule-actions');
    const handlers = [];
    const clock = {setTimeout(fn) { handlers.push(fn); }, clearTimeout() {}};
    const page = {};
    for (const host of ['one.test', 'two.test']) {
      Actions.remember(page, {add: [{pattern: host, group: 'direct'}], remove: []}, clock);
    }
    handlers[0]();
    Assert.equal(Actions.previous(page).add[0].pattern, 'two.test');
    Actions.forget(page);
    Assert.equal(Actions.previous(page), undefined);
  });

  it('reports the check outcome even when the request completed successfully', async function() {
    const Actions = require('../../shared/rule-actions');
    const log = Actions.activity();
    for (const method of ['checkRoutingSource', 'firefox.provider.source.check']) {
      for (const [code, result] of [
        ['ready', 'actionLogDone'], ['manual', 'actionLogNotNeeded'],
        ['network', 'actionLogNetwork'], ['timeout', 'actionLogNetwork'],
        ['unavailable', 'actionLogUnavailable'], ['http', 'actionLogFailed'],
        ['cooldown', 'actionLogLater'], ['busy', 'actionLogLater'],
        ['private.example', 'actionLogFailed'], [undefined, 'actionLogFailed'],
      ]) {
        const response = {code, httpStatus: 403, detail: 'private.example'};
        Assert.equal(await log.run(method, async () => response), response);
        const row = log.entries()[0];
        Assert.deepEqual(Object.keys(row).sort(), ['key', 'result', 'time']);
        Assert.equal(row.key, 'actionLogCheck');
        Assert.equal(row.result, result);
      }
      await log.run(method, async () => ({ok: false, code: 'ready'}));
      Assert.equal(log.entries()[0].result, 'actionLogFailed');
      Assert.doesNotMatch(JSON.stringify(log.entries()), /private|httpStatus/);
    }
  });

  it('keeps only safe, recent operation outcomes and propagates the actual error', async function() {
    const Actions = require('../../shared/rule-actions');
    const log = Actions.activity();
    await log.run('getState', async () => ({status: 'private.example'}));
    Assert.equal(log.entries().length, 0);
    for (let i = 0; i < 10; i++) {
      await log.run('firefox.settings.replace', async () => ({settings: {password: 'secret'}}));
    }
    const error = Object.assign(new Error('secret private.example'), {code: 'RULE_BYTES_LIMIT'});
    await Assert.rejects(log.run('setPacMods', async () => { throw error; }), (seen) => seen === error);
    await log.run('applySavedConfiguration', async () => ({ok: false, error: {code: 'secret'}}));
    Assert.equal(log.entries().length, 8);
    Assert.equal(log.entries()[0].key, 'actionLogApply');
    Assert.equal(log.entries()[0].result, 'actionLogFailed');
    Assert.equal(log.entries()[1].result, 'ruleBytesLimit');
    Assert.doesNotMatch(JSON.stringify(log.entries()), /secret|private|password/);
  });
});
