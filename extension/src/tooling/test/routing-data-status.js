'use strict';

const Assert = require('node:assert/strict');
const Fs = require('node:fs');
const Path = require('node:path');
const Status = require('../../shared/routing-data-status');

describe('Routing data freshness presentation', function() {
  const now = Date.UTC(2026, 10, 2);
  const base = {source: 'antifilter', sourceUpdatedAt: null, lastCheckedAt: now,
    canCheck: true, updating: false, active: false};

  it('distinguishes a partial page, an unassigned manual site and an ordinary failure', function() {
    const manual = {manual: true, hasProxy: true, hasProxyRule: false};
    Assert.equal(Status.setupGuidance(manual), 'setupManualSiteHelp');
    Assert.equal(Status.setupGuidance({...manual, hasProxy: false}), 'setupManualConnectionHelp');
    Assert.equal(Status.setupGuidance({...manual, hasProxyRule: true}), null);
    Assert.equal(Status.setupGuidance({...manual, result: 'opened'}), null);
    Assert.equal(Status.setupGuidance({...manual, result: 'partial'}), 'setupPartialHelp');
    Assert.equal(Status.setupGuidance({...manual, result: 'failed'}), 'setupManualSiteHelp');
    Assert.equal(Status.setupGuidance({manual: false, result: 'failed'}), 'optionsSetupSiteFailureHelp');
    Assert.equal(Status.setupGuidance({manual: false, result: 'partial'}), 'setupPartialHelp');
  });

  it('does not turn a successful recent check into fresh source data', function() {
    Assert.equal(Status.freshness(base, now), 'UNKNOWN');
    Assert.equal(Status.freshness({...base, sourceUpdatedAt: now - Status.OLD_AFTER_MS - 1}, now), 'OLD');
    Assert.equal(Status.freshness({...base, sourceUpdatedAt: now + 3600000}, now), 'UNKNOWN');
    Assert.equal(Status.freshness({...base, sourceUpdatedAt: now - 1000}, now), 'DATED');
    Assert.equal(Status.freshness({...base, source: 'manual'}, now), 'NONE');
  });

  it('shows a real list revision, not the time of the check, with bounded mirror text', async function() {
    const button = {setAttribute() {}, removeAttribute() {}};
    const status = {ownerDocument: {documentElement: {lang: 'ru'}}};
    const reply = {code: 'ready', fallback: true, sourceUpdatedAt: Date.UTC(2025, 10, 11, 12)};
    for (const source of ['anticensority', 'Антицензорити']) {
      const probe = {...reply};
      Status.bindSourceCheck(button, status, {
        t: (key, values) => [key, ...(values || [])].join(' '),
        selected: () => source, check: () => probe,
      });
      await button.onclick();
      Assert.match(status.textContent, /sourceCheck_fallback\s+sourceCheckRevision .*2025 routingDataAge_OLD/);
      probe.sourceUpdatedAt = 'private untrusted value';
      probe.fallback = 'not a flag';
      await button.onclick();
      Assert.equal(status.textContent, 'sourceCheck_ready\nroutingDataAge_UNKNOWN');
      probe.code = 'older';
      await button.onclick();
      Assert.equal(status.textContent, 'routingDataResult_OLDER');
    }
  });

  it('uses the age and name of the actual list even after a successful check', async function() {
    for (const [source, days] of [['antifilter', 7], ['rulist', 14], ['anticensority', 30]]) {
      const current = Status.validate({...base, source, sourceUpdatedAt: now - days * 86400000});
      Assert.equal(Status.freshness(current, now), 'DATED');
      Assert.equal(Status.freshness(current, now + 1), 'OLD');
      Assert.equal(Status.ageKey(source), 'routingDataAge_' +
        (days === 30 ? 'OLD' : source.toUpperCase()));
    }
    const button = {setAttribute() {}, removeAttribute() {}};
    const status = {};
    let reply = {code: 'ready', fallback: true, sourceUpdatedAt: Date.now(), notModified: true};
    Status.bindSourceCheck(button, status, {
      t: (key) => key, selected: () => 'antifilter', check: () => reply,
    });
    await button.onclick();
    Assert.equal(status.textContent, 'sourceCheckRulistUnchanged\nsourceCheckRevision');
    reply.fallback = false;
    await button.onclick();
    Assert.equal(status.textContent, 'sourceCheckAntifilterUnchanged\nsourceCheckRevision');
    for (const code of ['older', 'stale', 'backup_failed', 'backup_disabled']) {
      reply = {code};
      await button.onclick();
      Assert.equal(status.textContent, 'routingDataResult_' + code.toUpperCase());
    }
    reply = {code: 'not_a_public_error'};
    await button.onclick();
    Assert.equal(status.textContent, 'sourceCheck_failed');
  });

  it('renders only a local retry time for a bounded Antizapret wait', function() {
    const t = (key, args) => [key, ...(args || [])].join(' ');
    Assert.match(Status.antizapretWait(t, 1), /^antizapretRetryAt \d\d:\d\d:\d\d$/);
    for (const bad of [0, -1, 61, 0.1, null, 'raw text', undefined]) {
      Assert.equal(Status.antizapretWait(t, bad), 'routingDataResult_COOLDOWN');
    }
    Assert.equal(Status.issueKey('ANTIZAPRET_COOLDOWN'), 'routingDataResult_COOLDOWN');
    Assert.ok(Status.RESULTS.includes('COOLDOWN'));
  });

  it('rejects extra payloads and invalid timestamps instead of exposing them', function() {
    Assert.deepEqual(Status.validate(base), base);
    const local = {...base, source: 'antizapret-local', canCheck: false};
    Assert.deepEqual(Status.validate(local), local);
    for (const patch of [{url: 'https://private.invalid/?secret=synthetic'},
      {sourceUpdatedAt: 'not-a-date'}, {lastCheckedAt: -1}, {source: 'untrusted'}, {active: 1}]) {
      Assert.throws(() => Status.validate({...base, ...patch}), /INVALID_ROUTING_DATA_STATUS/);
    }
  });

  it('provides equal nonempty routing-data messages in RU and EN for both targets', function() {
    let keys;
    for (const browser of ['chromium', 'firefox']) for (const locale of ['en', 'ru']) {
      const catalog = JSON.parse(Fs.readFileSync(Path.resolve(__dirname,
          `../../${browser}/_locales/${locale}/messages.json`), 'utf8'));
      const current = Object.keys(catalog).filter((key) => key.startsWith('routingData')).sort();
      if (keys) Assert.deepEqual(current, keys);
      keys = current;
      Assert.ok(current.length > 15);
      for (const key of current) Assert.ok(catalog[key].message.trim(), key);
    }
  });
});
