'use strict';

const Assert = require('node:assert/strict');
const Fs = require('node:fs');
const Path = require('node:path');
const Vm = require('node:vm');
const Resources = require('../../shared/site-resources');

describe('Opt-in website resource discovery', function() {
  let time;
  let capture;
  const details = (patch = {}) => Object.assign({tabId: 4, incognito: false,
    timeStamp: 1000, requestId: 'request-1', url: 'https://cdn.example/video?q=private',
    type: 'media'}, patch);
  beforeEach(function() {
    time = 1000;
    capture = Resources.createCapture({tabId: 4, host: 'site.example', now: () => time});
  });

  async function mountResources(adapter = {}, reload = async () => {}) {
    const sourceUrl = 'https://site.example/redirected';
    let activeUrl = sourceUrl;
    const listeners = new Map();
    const pageEvents = new Map();
    let tick;
    const tabEvents = {addListener() {}, removeListener() {}};
    const browserApi = {webRequest: {}, tabs: {onUpdated: tabEvents, onRemoved: tabEvents, reload,
      get: async () => ({incognito: false, url: activeUrl})}};
    for (const name of ['onBeforeRequest', 'onBeforeRedirect', 'onCompleted', 'onErrorOccurred']) {
      browserApi.webRequest[name] = {
        addListener(callback, filter) {
          Assert.equal(filter.tabId, 4);
          Assert.deepEqual([...filter.urls], ['http://*/*', 'https://*/*']);
          listeners.set(name, callback);
        },
        removeListener(callback) {
          Assert.equal(listeners.get(name), callback);
          listeners.delete(name);
        },
      };
    }
    const elements = [];
    const document = {body: {}, activeElement: null};
    const node = (tag) => {
      let disabled = false;
      const element = {tag, children: [], events: new Map(), attributes: new Map(),
        appendChild(child) { this.children.push(child); },
        replaceChildren(...children) {
          if (this.children.some((child) => child.contains(document.activeElement))) {
            document.activeElement = document.body;
          }
          this.children = children;
        },
        contains(candidate) {
          return this === candidate || this.children.some((child) => child.contains(candidate));
        },
        get disabled() { return disabled; },
        set disabled(value) {
          disabled = value;
          if (value && document.activeElement === this) document.activeElement = document.body;
        },
        setAttribute(name, value) { this.attributes.set(name, value); },
        focus() { if (!disabled) document.activeElement = this; },
        addEventListener(event, callback) { this.events.set(event, callback); },
      };
      elements.push(element);
      return element;
    };
    const root = node('main');
    document.activeElement = document.body;
    document.getElementById = () => root;
    document.createElement = node;
    const file = Path.resolve(__dirname, '../../shared/site-resources-ui.js');
    const context = Vm.createContext({rucbSiteResources: {...Resources, createCapture(target) {
      capture = Resources.createCapture({...target, now: () => time});
      return capture;
    }}});
    Vm.runInContext(Fs.readFileSync(file, 'utf8'), context, {filename: file});
    await context.rucbSiteResourcesUi.mount({browserApi, translate: (key) => key,
      adapter: {read: async () => ({rules: {direct: [], proxy: []}, canProxy: true}), ...adapter},
      document,
      window: {location: {hash: '#4'}, setInterval(callback) { tick = callback; }, clearInterval() {},
        addEventListener: (event, callback) => pageEvents.set(event, callback)},
    }).ready;
    const find = (text, tag) => elements.find((element) => root.contains(element) &&
      (!text || element.textContent === text) && (!tag || element.tag === tag));
    return {sourceUrl, listeners, find, tick,
      controls: () => root.children.find((child) => child.className === 'resource-actions').children
          .filter((child) => !child.hidden).map((child) => child.textContent),
      navigate: (url) => { activeUrl = url; },
      active: () => document.activeElement,
      primary: () => elements.filter((element) => root.contains(element) && !element.hidden &&
        element.className === 'resource-primary').map((element) => element.textContent),
      dispatch: (name, request) => listeners.get(name)?.(request),
      press: (text) => {
        const element = find(text, 'button');
        Assert.equal(Boolean(element.hidden), false);
        Assert.equal(element.disabled, false);
        element.focus();
        return element.events.get('click')();
      },
      hide: pageEvents.get('pagehide'),
    };
  }

  it('retains only host counts and bounded types, never paths, queries or error text', function() {
    capture.observe('START', details());
    capture.observe('ERROR', details({error: 'private error text'}));
    Assert.deepEqual(capture.snapshot().rows, [{host: 'cdn.example', requests: 1,
      failures: 1, types: ['media']}]);
    Assert.doesNotMatch(JSON.stringify(capture.snapshot()), /private|video\?|request-1/u);
  });

  it('ignores stale cross-host main-frame terminal events without losing captured rows', function() {
    capture.observe('START', details());
    const navigation = details({type: 'main_frame', requestId: 'current-page',
      url: 'https://site.example/'});
    capture.observe('START', navigation);
    for (const kind of ['ERROR', 'DONE', 'REDIRECT']) {
      capture.observe(kind, {...navigation, requestId: 'earlier-page', url: 'https://other.example/'});
    }
    capture.observe('DONE', {...navigation, statusCode: 200});
    Assert.equal(capture.snapshot().phase, 'CAPTURING');
    Assert.equal(capture.snapshot().pageIncomplete, false);
    Assert.equal(capture.snapshot().rows.length, 1);
  });

  it('rejects credentials, unsupported URLs, malformed hosts and oversized input', function() {
    for (const url of ['https://user:password@site.example/', 'file:///private',
      'chrome://settings', 'https://-bad.example', 'https://' + 'a'.repeat(9000)]) {
      Assert.equal(Resources.hostFromUrl(url), '');
      capture.observe('START', details({url}));
    }
    Assert.deepEqual(capture.snapshot().rows, []);
    Assert.equal(Resources.hostFromUrl('https://CDN.example./path'), 'cdn.example');
    Assert.equal(Resources.hostFromUrl('https://пример.рф/'), 'xn--e1afmkfd.xn--p1ai');
  });

  it('ignores private/other tabs, requests predating consent and future timestamps', function() {
    for (const patch of [{incognito: true}, {tabId: -1}, {tabId: 5},
      {timeStamp: 999}, {timeStamp: 999999}, {timeStamp: undefined}]) {
      capture.observe('START', details(patch));
    }
    Assert.deepEqual(capture.snapshot().rows, []);
  });

  it('counts only failures correlated to a captured request and ignores duplicate completions', function() {
    capture.observe('ERROR', details());
    capture.observe('START', details());
    capture.observe('DONE', details({statusCode: 403}));
    capture.observe('ERROR', details());
    Assert.equal(capture.snapshot().rows[0].failures, 1);
  });

  it('keeps capturing after 260 external redirects back to the source site', async function() {
    const {sourceUrl, listeners, dispatch, press, hide, active, primary} = await mountResources();
    Assert.equal(listeners.size, 0);
    Assert.deepEqual(primary(), ['resourcesStart']);
    await press('resourcesStart');
    Assert.deepEqual(primary(), ['resourcesStop']);
    Assert.equal(active().textContent, 'resourcesReload');
    for (let n = 0; n < 260; n++) {
      const request = details({requestId: String(n)});
      const destination = {...request, url: sourceUrl};
      dispatch('onBeforeRequest', request);
      dispatch('onBeforeRedirect', {...request, statusCode: 302, redirectUrl: sourceUrl});
      dispatch('onBeforeRequest', destination);
      dispatch('onCompleted', {...destination, statusCode: 200});
    }
    const failure = details({requestId: 'late-failure'});
    dispatch('onBeforeRequest', failure);
    dispatch('onCompleted', {...failure, statusCode: 503});
    const {phase, rows} = capture.snapshot();
    Assert.equal(phase, 'CAPTURING');
    Assert.deepEqual(rows, [{host: 'cdn.example', requests: 261, failures: 1, types: ['media']}]);
    Assert.equal(listeners.size, 4);
    await press('resourcesStop');
    Assert.equal(active().textContent, 'resourcesResults');
    Assert.equal(active().tabIndex, -1);
    Assert.deepEqual(primary(), ['resourcesSave']);
    Assert.equal(listeners.size, 0);
    await press('resourcesStart');
    Assert.equal(listeners.size, 4);
    await press('resourcesClear');
    Assert.equal(active().textContent, 'resourcesStart');
    Assert.equal(listeners.size, 0);
    await press('resourcesStart');
    Assert.equal(listeners.size, 4);
    hide();
    Assert.equal(listeners.size, 0);
  });

  it('distinguishes a failed main page from an empty successful load without reading rules', async function() {
    let reads = 0;
    const ui = await mountResources({read: async () => {
      reads += 1;
      return {rules: {direct: [], proxy: []}, canProxy: true};
    }});
    const page = details({type: 'main_frame', url: `${ui.sourceUrl}?private=synthetic`});
    await ui.press('resourcesStart');
    ui.dispatch('onBeforeRequest', page);
    await ui.press('resourcesStop');
    Assert.ok(ui.find('resourcesPageIncomplete'));
    Assert.equal(ui.find('resourcesEmpty'), undefined);

    await ui.press('resourcesStart');
    ui.dispatch('onBeforeRequest', page);
    ui.dispatch('onCompleted', {...page, statusCode: 503});
    await ui.press('resourcesStop');
    Assert.ok(ui.find('resourcesPageIncomplete'));
    Assert.equal(ui.find('resourcesEmpty'), undefined);
    Assert.equal(ui.find('resourcesSave'), undefined);
    Assert.doesNotMatch(JSON.stringify(capture.snapshot()), /private|request-1|503/u);

    await ui.press('resourcesStart');
    ui.dispatch('onBeforeRequest', page);
    ui.dispatch('onCompleted', {...page, statusCode: 200});
    await ui.press('resourcesStop');
    Assert.ok(ui.find('resourcesEmpty'));
    Assert.equal(ui.find('resourcesPageIncomplete'), undefined);
    Assert.equal(reads, 1);
  });

  it('filters only the visible results and never saves hidden checked hosts', async function() {
    let reads = 0;
    let saved;
    const ui = await mountResources({
      read: async () => {
        reads++;
        return {rules: {direct: [], proxy: []}, canProxy: true};
      },
      save: async (_state, hosts) => { saved = [...hosts]; return true; },
    });
    await ui.press('resourcesStart');
    for (const [name, statusCode] of [['a.example', 200], ['b.example', 503]]) {
      const event = details({url: 'https://' + name + '/test', requestId: name});
      ui.dispatch('onBeforeRequest', event);
      ui.dispatch('onCompleted', {...event, statusCode});
    }
    await ui.press('resourcesStop');
    const before = reads;
    const table = ui.find(null, 'table');
    const rows = table.children.find((child) => child.tag === 'tbody').children;
    const select = (row) => {
      const checkbox = row.children[0].children[0].children[0];
      checkbox.checked = true;
      checkbox.events.get('change')();
    };
    select(rows[0]);
    const filter = ui.find('resourcesOnlyErrors', 'button');
    Assert.ok(filter);
    Assert.equal(filter.attributes.get('aria-pressed'), 'false');
    await ui.press('resourcesOnlyErrors');
    Assert.equal(filter.attributes.get('aria-pressed'), 'true');
    Assert.equal(ui.active(), filter);
    Assert.equal(rows[0].hidden, true);
    Assert.equal(rows[1].hidden, false);
    Assert.equal(ui.find('resourcesSave').disabled, true);
    Assert.equal(ui.listeners.size, 0);
    Assert.equal(reads, before);
    await ui.press('resourcesOnlyErrors');
    Assert.equal(rows[0].hidden, false);
    Assert.equal(ui.find('resourcesSave').disabled, false);
    await ui.press('resourcesOnlyErrors');
    select(rows[1]);
    await ui.press('resourcesSave');
    Assert.deepEqual(saved, ['b.example']);
    Assert.equal(ui.find('resourcesOnlyErrors'), undefined);
  });

  it('keeps the domain count accurate when the pending request limit stops capture', function() {
    for (const domains of [1, 2, 5, 21, 100]) {
      const session = Resources.createCapture({tabId: 4, host: 'site.example', now: () => time});
      for (let i = 0; i <= Resources.LIMITS.pending; i++) {
        session.observe('START', details({requestId: String(i), url: `https://cdn${i % domains}.example/`}));
      }
      const result = session.snapshot();
      Assert.equal(result.reason, 'LIMIT');
      Assert.equal(result.rows.length, domains);
    }
  });

  it('keeps the most recent matching main-frame outcome and clears it with the capture', function() {
    const page = details({type: 'main_frame', url: 'https://site.example/'});
    capture.observe('ERROR', page);
    Assert.equal(capture.snapshot().pageIncomplete, false);
    capture.observe('START', page);
    const latest = {...page, requestId: 'newer-page'};
    capture.observe('START', latest);
    capture.observe('DONE', {...latest, statusCode: 200});
    capture.observe('ERROR', page);
    Assert.equal(capture.snapshot().pageIncomplete, false);
    capture.observe('START', latest);
    capture.observe('ERROR', latest);
    capture.stop();
    Assert.equal(capture.snapshot().pageIncomplete, true);
    capture.clear();
    Assert.equal(capture.snapshot().pageIncomplete, false);
  });

  it('announces navigation to another host and preserves a keyboard focus target', async function() {
    const ui = await mountResources();
    await ui.press('resourcesStart');
    ui.dispatch('onBeforeRequest', details());
    ui.dispatch('onBeforeRequest', details({type: 'main_frame', url: 'https://landing.example/'}));
    Assert.ok(ui.find('resourcesDifferentSite'));
    Assert.equal(ui.find('resourcesSave'), undefined);
    Assert.equal(ui.active().textContent, 'resourcesTitle');
    Assert.equal(ui.active().tabIndex, -1);
    Assert.equal(ui.listeners.size, 0);
  });

  it('keeps capture usable after a failed reload and presents timed-out results', async function() {
    const ui = await mountResources({}, async () => { throw new Error('RELOAD_FAILED'); });
    await ui.press('resourcesStart');
    await ui.press('resourcesReload');
    Assert.ok(ui.find('resourcesReloadFailed'));
    Assert.equal(ui.active().textContent, 'resourcesReload');
    Assert.equal(capture.snapshot().phase, 'CAPTURING');
    ui.dispatch('onBeforeRequest', details());
    time += Resources.LIMITS.captureMs;
    ui.tick();
    await new Promise(setImmediate);
    Assert.ok(ui.find('resourcesTimedOut'));
    Assert.ok(ui.find('resourcesCaution'));
    Assert.equal(ui.active().textContent, 'resourcesResults');
    Assert.equal(ui.listeners.size, 0);
  });

  it('offers a retry after settings read errors and disables saving without a proxy candidate', async function() {
    let reads = 0;
    const ui = await mountResources({read: async () => {
      reads += 1;
      if (reads === 2) throw new Error('SETTINGS_READ_FAILED');
      return {rules: {direct: [], proxy: []}, canProxy: reads > 3};
    }});
    await ui.press('resourcesStart');
    ui.dispatch('onBeforeRequest', details());
    await ui.press('resourcesStop');
    Assert.ok(ui.find('resourcesReadFailed'));
    Assert.equal(ui.active().textContent, 'resourcesStop');
    Assert.deepEqual(ui.primary(), ['resourcesStop']);
    await ui.press('resourcesStop');
    const required = ui.find('resourcesProxyRequired');
    Assert.ok(required);
    Assert.equal(ui.find('resourcesSettings').attributes.get('aria-describedby'), required.id);
    Assert.equal(ui.find('resourcesResults').attributes.get('aria-describedby'), required.id);
    Assert.equal(ui.find('resourcesSave'), undefined);
    Assert.equal(ui.find(null, 'input'), undefined);
    Assert.equal(ui.find('resourcesSettings').disabled, false);
    Assert.deepEqual(ui.primary(), ['resourcesSettings']);
    Assert.deepEqual(ui.controls(), ['resourcesSettings', 'resourcesReviewAgain', 'resourcesStart']);
    Assert.equal(ui.active().textContent, 'resourcesResults');
    Assert.equal(ui.listeners.size, 0);
    await ui.press('resourcesReviewAgain');
    Assert.deepEqual(ui.controls(), ['resourcesStart', 'resourcesReviewAgain', 'resourcesSettings']);
    Assert.equal(ui.active().textContent, 'resourcesResults');
    Assert.equal(ui.listeners.size, 0);
    Assert.ok(ui.find('cdn.example'));
    Assert.equal(required.textContent, '');
    Assert.ok(ui.find(null, 'input'));
    Assert.deepEqual(ui.primary(), ['resourcesSave']);
  });

  for (const shouldFail of [false, true]) {
    it(`moves focus to the next action after ${shouldFail ? 'an unsuccessful' : 'a successful'} save`, async function() {
      const saved = [];
      const ui = await mountResources({save: async (snapshot, hosts, rows, isTargetCurrent) => {
        Assert.equal(await isTargetCurrent(), true);
        saved.push({snapshot, hosts: [...hosts], rows});
        if (shouldFail) throw new Error('SAVED_REVISION_CHANGED');
        return true;
      }});
      await ui.press('resourcesStart');
      ui.dispatch('onBeforeRequest', details());
      ui.dispatch('onCompleted', details({statusCode: 503}));
      await ui.press('resourcesStop');
      const checkbox = ui.find(null, 'input');
      Assert.equal(ui.find('resourcesDomainColumn', 'th').attributes.get('scope'), 'col');
      Assert.equal(ui.find('resourcesRequestsColumn', 'th').attributes.get('scope'), 'col');
      Assert.equal(ui.find('resourcesFailuresColumn', 'th').attributes.get('scope'), 'col');
      const table = ui.find(null, 'table');
      const row = table.children.find((child) => child.tag === 'tbody').children[0];
      Assert.deepEqual(row.children.slice(1).map((cell) => cell.textContent), ['1', '1']);
      Assert.match(row.children[2].className, /\bresource-failures\b/u);
      checkbox.checked = true;
      checkbox.events.get('change')();
      Assert.ok(ui.find('resourcesCaution'));
      Assert.ok(ui.find('resourcesGlobalScope'));
      const saving = ui.press('resourcesSave');
      checkbox.checked = false;
      checkbox.events.get('change')();
      await saving;
      Assert.equal(saved.length, 1);
      Assert.deepEqual(saved[0].hosts, ['cdn.example']);
      Assert.equal(ui.find('resourcesSave'), undefined);
      Assert.ok(ui.find(shouldFail ? 'resourcesSaveFailed' : 'resourcesSaved'));
      Assert.equal(ui.active().textContent, shouldFail ? 'resourcesStop' : 'resourcesSettings');
    });
  }

  it('rechecks the source tab after the Saved reread and cancels a stale-host save', async function() {
    let signalRead;
    let resumeRead;
    let reads = 0;
    let writes = 0;
    const reading = new Promise((resolve) => { signalRead = resolve; });
    const blocked = new Promise((resolve) => { resumeRead = resolve; });
    const adapter = Resources.createAdapter({family: 'chromium', rpc: async (method) => {
      if (method === 'getState') {
        if (++reads === 3) {
          signalRead();
          await blocked;
        }
        return {state: {savedRevision: 4, pacMods: {exceptions: []}},
          proxyCandidates: {available: true}};
      }
      writes += 1;
    }});
    const ui = await mountResources(adapter);
    await ui.press('resourcesStart');
    ui.dispatch('onBeforeRequest', details());
    await ui.press('resourcesStop');
    const checkbox = ui.find(null, 'input');
    checkbox.checked = true;
    checkbox.events.get('change')();
    const saving = ui.press('resourcesSave');
    await reading;
    ui.navigate('https://different.example/');
    resumeRead();
    await saving;
    Assert.equal(writes, 0);
    Assert.ok(ui.find('resourcesDifferentSite'));
    Assert.equal(ui.find('resourcesSave'), undefined);
    Assert.equal(capture.snapshot().rows.length, 0);
  });

  it('correlates an external redirect destination separately and counts cancellation once', function() {
    const request = details();
    const destination = {...request, url: 'https://media.example/'};
    capture.observe('START', request);
    capture.observe('REDIRECT', {...request, statusCode: 307, redirectUrl: destination.url});
    capture.observe('ERROR', request);
    capture.observe('START', destination);
    capture.observe('ERROR', {...destination, error: 'net::ERR_ABORTED'});
    capture.observe('ERROR', destination);
    Assert.deepEqual(capture.snapshot().rows, [
      {host: 'cdn.example', requests: 1, failures: 0, types: ['media']},
      {host: 'media.example', requests: 1, failures: 1, types: ['media']},
    ]);
  });

  it('does not release a pending hop for an out-of-scope redirect event', function() {
    capture.observe('START', details());
    for (const patch of [{tabId: 5}, {incognito: true}, {timeStamp: 999},
      {url: 'https://site.example/'}, {requestId: 'unmatched'}]) {
      capture.observe('REDIRECT', details(patch));
    }
    capture.observe('DONE', details({statusCode: 503}));
    Assert.equal(capture.snapshot().rows[0].failures, 1);
  });

  it('clears collected domains on cross-site or protected top-level navigation', function() {
    capture.observe('START', details());
    capture.observe('START', details({type: 'main_frame', url: 'https://site.example/reload'}));
    Assert.equal(capture.snapshot().phase, 'CAPTURING');
    capture.observe('START', details({type: 'main_frame', url: 'about:blank'}));
    Assert.deepEqual(capture.snapshot().rows, []);
    Assert.equal(capture.snapshot().reason, 'NAVIGATED');
  });

  it('clears collected domains when a same-site top-level request redirects to another host', function() {
    capture.observe('START', details());
    const navigation = details({requestId: 'navigation', type: 'main_frame', url: 'https://site.example/'});
    const url = 'https://landing.example/';
    capture.observe('START', navigation);
    capture.observe('REDIRECT', {...navigation, statusCode: 302, redirectUrl: url});
    capture.observe('START', {...navigation, url});
    capture.observe('DONE', details({statusCode: 503}));
    const {phase, reason, rows} = capture.snapshot();
    Assert.equal(phase, 'CLEARED');
    Assert.equal(reason, 'SITE_CHANGED');
    Assert.deepEqual(rows, []);
  });

  it('stops after two minutes and erases the result after ten minutes', function() {
    capture.observe('START', details());
    time += Resources.LIMITS.captureMs;
    Assert.equal(capture.snapshot().phase, 'STOPPED');
    capture.observe('START', details({requestId: 'late', timeStamp: time}));
    Assert.equal(capture.snapshot().rows[0].requests, 1);
    time = 1000 + Resources.LIMITS.retentionMs;
    Assert.equal(capture.snapshot().reason, 'EXPIRED');
    Assert.deepEqual(capture.snapshot().rows, []);
  });

  it('bounds host count and preserves the limit explanation when presenting results', function() {
    for (let n = 0; n <= Resources.LIMITS.hosts; n++) {
      capture.observe('START', details({url: `https://host${n}.example`, requestId: String(n)}));
    }
    capture.stop();
    Assert.equal(capture.snapshot().rows.length, Resources.LIMITS.hosts);
    Assert.equal(capture.snapshot().reason, 'LIMIT');
  });

  it('bounds request count and pending correlations independently', function() {
    for (let n = 0; n <= Resources.LIMITS.requests; n++) {
      const request = details({requestId: String(n)});
      capture.observe('START', request);
      capture.observe('DONE', request);
    }
    Assert.equal(capture.snapshot().rows[0].requests, Resources.LIMITS.requests);
    Assert.equal(capture.snapshot().reason, 'LIMIT');
    capture = Resources.createCapture({tabId: 4, host: 'site.example', now: () => time});
    for (let n = 0; n <= Resources.LIMITS.pending; n++) {
      capture.observe('START', details({requestId: String(n)}));
    }
    Assert.equal(capture.snapshot().rows[0].requests, Resources.LIMITS.pending);
    Assert.equal(capture.snapshot().reason, 'LIMIT');
  });

  it('preserves explicit Direct and Proxy scope without changing wildcard semantics', function() {
    const rules = {direct: ['*.cdn.example'], proxy: ['proxy.example']};
    Assert.equal(Resources.ruleState('video.cdn.example', rules), 'DIRECT');
    Assert.equal(Resources.ruleState('cdn.example', rules), 'DIRECT');
    Assert.equal(Resources.ruleState('notcdn.example', rules), 'NONE');
    Assert.equal(Resources.ruleState('proxy.example', rules), 'PROXY');
    Assert.equal(Resources.ruleState('sub.proxy.example', rules), 'NONE');
    Assert.equal(Resources.ruleState('outside.example', {direct: ['*'], proxy: ['outside.example']}), 'DIRECT');
    Assert.equal(Resources.ruleState('media-cdn.example', {direct: ['*-cdn.example'], proxy: []}), 'DIRECT');
    Assert.equal(Resources.ruleState('media-cdn.example', {direct: [], proxy: ['*cdn.example']}), 'PROXY');
    Assert.equal(Resources.ruleState('cdn.example', {direct: ['*.cdn.example/path'], proxy: []}), 'NONE');
    Assert.equal(Resources.ruleState('xn--e1afmkfd.xn--p1ai',
        {direct: ['*.пример.рф'], proxy: []}), 'DIRECT');
    for (const hosts of [[], ['cdn.example'], ['unseen.example'], ['ok.example', 'ok.example']]) {
      Assert.throws(() => Resources.selectedHosts(hosts,
          [{host: 'cdn.example'}, {host: 'ok.example'}], rules));
    }
  });

  it('uses the Chromium candidate result even for a nonempty invalid WARP setting', async function() {
    const state = {savedRevision: 1, pacMods: {exceptions: [],
      warp: {enabled: true, useForProxyRules: true, proxyString: 'invalid'}}};
    for (const proxyCandidates of [undefined, {available: false}]) {
      const adapter = Resources.createAdapter({family: 'chromium',
        rpc: async () => ({state, proxyCandidates})});
      Assert.equal((await adapter.read()).canProxy, false);
    }
  });

  for (const family of ['chromium', 'firefox']) {
    it(`${family}: saves selected exact hosts through one revision-bound Saved call only`, async function() {
      const calls = [];
      const proxy = {enabled: true, host: 'proxy.example', port: 1080,
        password: '***', credentials: {mode: 'KEEP', username: 'synthetic'}};
      const config = family === 'chromium' ? {exceptions: [{pattern: 'direct.example',
        action: 'DIRECT', enabled: true}], rules: [{pattern: '*.legacy.example', action: 'DIRECT'}],
        ownProxies: [proxy], credentialRevision: 17} :
        {rules: {direct: ['direct.example'], proxy: []}, ownProxies: [proxy]};
      const original = JSON.stringify(config);
      const adapter = Resources.createAdapter({family, rpc: async (method, params) => {
        calls.push([method, params]);
        if (method === 'getState') return {state: {savedRevision: 12, pacMods: config},
          proxyCandidates: {available: true}};
        if (method.type === 'firefox.settings.get') return {revision: 12, settings: config};
        return {};
      }});
      const saved = await adapter.read();
      Assert.deepEqual(Object.keys(saved).sort(), ['canProxy', 'revision', 'rules']);
      Assert.doesNotMatch(JSON.stringify(saved), /proxy\.example|credentialRevision|synthetic/u);
      if (family === 'chromium') Assert.equal(Resources.ruleState('x.legacy.example', saved.rules), 'DIRECT');
      await adapter.save(saved, ['cdn.example'], [{host: 'cdn.example'}], async () => true);
      Assert.equal(calls.length, 3);
      Assert.deepEqual(calls[0], calls[1]);
      const payload = family === 'chromium' ? calls[2][1] : calls[2][0];
      Assert.equal(payload.expectedRevision, 12);
      Assert.equal(family === 'chromium' ? calls[2][0] : payload.type,
          family === 'chromium' ? 'setPacMods' : 'firefox.settings.replace');
      const next = payload.pacMods || payload.settings;
      Assert.deepEqual(next.ownProxies, [proxy]);
      Assert.equal(JSON.stringify(config), original);
      Assert.deepEqual(family === 'chromium' ? next.exceptions.at(-1) : next.rules.proxy,
          family === 'chromium' ? {pattern: 'cdn.example', action: 'PROXY', enabled: true, note: ''} : ['cdn.example']);
    });

    it(`${family}: refuses missing proxy candidates and does not retry revision conflicts`, async function() {
      let writes = 0;
      let revision = 2;
      const config = {exceptions: [], rules: {direct: [], proxy: []},
        ownProxies: [{enabled: true}]};
      const adapter = Resources.createAdapter({family, rpc: async (method) => {
        if (method === 'getState') return {state: {savedRevision: revision, pacMods: config},
          proxyCandidates: {available: true}};
        if (method.type === 'firefox.settings.get') return {revision, settings: config};
        writes += 1;
        throw new Error('SAVED_REVISION_CHANGED');
      }});
      const snapshot = {revision: 1, canProxy: false};
      const save = () => adapter.save(snapshot, ['cdn.example'], [{host: 'cdn.example'}], async () => true);
      await Assert.rejects(save(), /RESOURCE_PROXY_REQUIRED/u);
      Assert.equal(writes, 0);
      snapshot.canProxy = true;
      await Assert.rejects(save(), /SAVED_REVISION_CHANGED/u);
      Assert.equal(writes, 0);
      revision = 1;
      await Assert.rejects(save(), /SAVED_REVISION_CHANGED/u);
      Assert.equal(writes, 1);
    });
  }

  it('has matching localized messages and only local entrypoint scripts in both browsers', function() {
    let expected;
    for (const target of ['chromium', 'firefox']) for (const locale of ['ru', 'en']) {
      const dir = Path.resolve(__dirname, '../../', target);
      const catalog = JSON.parse(Fs.readFileSync(Path.join(dir, '_locales', locale, 'messages.json')));
      const keys = Object.keys(catalog).filter((key) => key.startsWith('resources')).sort();
      if (expected) Assert.deepEqual(keys, expected);
      expected = keys;
      Assert.equal(keys.length, 47);
      Assert.ok(keys.includes('resourcesOnlyErrors') && keys.includes('resourcesFiltered'));
      for (const key of keys) Assert.ok(catalog[key].message.trim());
      const html = Fs.readFileSync(Path.join(dir, 'pages/resources/index.html'), 'utf8');
      Assert.doesNotMatch(html, /https?:|onload=|onclick=/u);
      Assert.match(html, /site-resources-ui\.js/u);
    }
  });
});
