'use strict';


const {expect} = require('chai');
const Fs = require('fs');
const Path = require('path');
const Vm = require('vm');
const {createRuntimeHarness} = require('./runtime-performance-harness');

const CHROMIUM_DIRECTORY = Path.resolve(__dirname, '..');
const POPUP_SOURCE = Fs.readFileSync(
    Path.join(CHROMIUM_DIRECTORY, 'pages', 'popup', 'index.js'),
    'utf8',
);
const CATALOGS = Object.fromEntries(['en', 'ru'].map((language) => [
  language,
  JSON.parse(Fs.readFileSync(
      Path.join(CHROMIUM_DIRECTORY, '_locales', language, 'messages.json'),
      'utf8',
  )),
]));

class FakeClassList {

  constructor(node) {

    this.node = node;

  }

  add(...values) {

    const classes = new Set(this.node.className.split(/\s+/g).filter(Boolean));
    values.forEach((value) => classes.add(value));
    this.node.className = Array.from(classes).join(' ');

  }

  contains(value) {

    return this.node.className.split(/\s+/g).includes(value);

  }

}

class FakeNode {

  constructor(tagName, ownerDocument, textValue = null) {

    this.tagName = String(tagName || '').toUpperCase();
    this.ownerDocument = ownerDocument;
    this.parentNode = null;
    this.childNodes = [];
    this.attributes = {};
    this.dataset = {};
    this.className = '';
    this.classList = new FakeClassList(this);
    this._textValue = textValue;
    this.checked = false;
    this.disabled = false;
    this.open = false;
    this.value = '';
    this.type = '';
    this.name = '';
    this.title = '';
    this.id = '';
    this.onclick = null;
    this.onchange = null;
    this.ontoggle = null;

  }

  get children() {

    return this.childNodes.filter((node) => node.tagName !== '#TEXT');

  }

  get firstChild() {

    return this.childNodes[0] || null;

  }

  get textContent() {

    if (this.tagName === '#TEXT') {
      return this._textValue || '';
    }
    return (this._textValue || '') +
      this.childNodes.map((node) => node.textContent).join('');

  }

  set textContent(value) {

    this._textValue = value === null || value === undefined ?
      '' :
      String(value);
    this.childNodes = [];

  }

  appendChild(node) {

    node.parentNode = this;
    this.childNodes.push(node);
    return node;

  }

  removeChild(node) {

    const index = this.childNodes.indexOf(node);
    if (index >= 0) {
      this.childNodes.splice(index, 1);
      node.parentNode = null;
    }
    return node;

  }

  replaceChildren(...nodes) {

    this.childNodes.forEach((node) => {
      node.parentNode = null;
    });
    this.childNodes = [];
    nodes.forEach((node) => this.appendChild(node));

  }

  remove() {

    if (this.parentNode) {
      this.parentNode.removeChild(this);
    }

  }

  setAttribute(name, value) {

    this.attributes[name] = String(value);
    if (name === 'id') {
      this.id = String(value);
    }

  }

  getAttribute(name) {

    return Object.prototype.hasOwnProperty.call(this.attributes, name) ?
      this.attributes[name] :
      null;

  }

  contains(node) {

    return this === node || this.childNodes.some((child) => child.contains(node));

  }

  focus() {

    this.ownerDocument.activeElement = this;

  }

}

function createDocument() {

  const listeners = {};
  const document = {
    activeElement: null,
    title: '',
    addEventListener(type, listener) {

      listeners[type] = listeners[type] || [];
      listeners[type].push(listener);

    },
    createElement(tagName) {

      return new FakeNode(tagName, document);

    },
    createElementNS(namespace, tagName) {

      return new FakeNode(tagName, document);

    },
    createTextNode(value) {

      return new FakeNode('#text', document, String(value));

    },
    getElementById(id) {

      return findAll(document.root, (node) => node.id === id)[0] || null;

    },
    dispatch(type) {

      return (listeners[type] || []).map((listener) => listener());

    },
    listenerCount(type) {

      return (listeners[type] || []).length;

    },
  };
  document.root = new FakeNode('main', document);
  document.root.id = 'popup-root';
  return document;

}

function translate(catalog, key, substitutions) {

  const entry = catalog[key];
  if (!entry || typeof entry.message !== 'string') {
    return key;
  }
  const values = Array.isArray(substitutions) ?
    substitutions.map(String) :
    substitutions === undefined ? [] : [String(substitutions)];
  let message = entry.message;
  Object.entries(entry.placeholders || {}).forEach(([name, placeholder]) => {
    const match = String(placeholder.content || '').match(/^\$(\d+)$/);
    const value = match ? values[Number(match[1]) - 1] || '' : '';
    message = message.replace(new RegExp(`\\$${name}\\$`, 'gi'), value);
  });
  values.forEach((value, index) => {
    message = message.replace(new RegExp(`\\$${index + 1}`, 'g'), value);
  });
  return message;

}

function createPopupState(patch = {}) {

  const now = Date.now();
  const base = {
    uiLanguage: 'en',
    host: 'audit.example',
    controllable: true,
    reason: '',
    mode: 'auto',
    siteRule: {
      scope: 'domain',
      pattern: '*.audit.example',
    },
    sitePatterns: {
      exactPattern: 'audit.example',
      wildcardPattern: '*.audit.example',
      wildcardAvailable: true,
      registrableDomain: 'audit.example',
      domainResolution: 'public-suffix-list',
    },
    providers: [{
      key: 'Антизапрет',
      label: 'Antizapret',
      description: '',
      type: 'builtIn',
      readOnly: true,
    }],
    selectedProvider: 'Антизапрет',
    selectedProviderLabel: 'Antizapret',
    pacDownloaded: true,
    pacCooked: true,
    pacStale: false,
    pacStaleReasons: [],
    pacUpdatedAt: now - 60 * 60 * 1000,
    pacCookedAt: now - 60 * 60 * 1000,
    pacDownloadStatus: 'success',
    pacCookStatus: 'success',
    proxyApplied: true,
    proxyApplyStatus: 'applied',
    proxyControl: {
      levelOfControl: 'controlled_by_this_extension',
      canControl: true,
      controlledByThisExtension: true,
      controlsPac: true,
      checkedAt: now,
    },
    proxyHealth: {
      status: 'ok',
      lastCheckedAt: now - 5 * 60 * 1000,
      candidateType: 'localTor',
    },
    autoUpdate: {
      enabled: true,
      intervalHours: 12,
      lastSuccessfulUpdateAt: now - 60 * 60 * 1000,
      error: null,
    },
    proxyCandidates: {
      available: true,
      labels: ['Local Tor'],
    },
    quickProxies: {
      usePacScriptProxies: true,
      ownProxiesOnlyForOwnSites: true,
      localTorEnabled: true,
      torBrowserEnabled: false,
      warpEnabled: false,
      ownProxiesConfigured: false,
      ownProxiesEnabled: false,
      ownProxyCount: 0,
      enabledOwnProxyCount: 0,
    },
    warnings: [],
  };
  return Object.assign(base, patch);

}

function createPopupHarness(options = {}) {

  const document = createDocument();
  const calls = [];
  const createdTabs = [];
  const reloadedTabs = [];
  let activeTab = Object.assign({id: 77, incognito: false,
    url: options.tabUrl || 'https://audit.example/'}, options.tab);
  const tabListeners = {onActivated: [], onUpdated: [], onRemoved: []};
  const storageListeners = [];
  const proxyListeners = [];
  let activeLanguage = options.language || 'en';
  const handler = options.rpcHandler || (async (method) => {
    if (method === 'getPopupState') {
      return options.state || createPopupState({uiLanguage: activeLanguage});
    }
    return {ok: true};
  });
  const context = Vm.createContext({
    URL,
    chrome: {
      i18n: {
        getMessage(key, substitutions) {

          return translate(CATALOGS[activeLanguage], key, substitutions);

        },
      },
      runtime: {
        lastError: null,
        getURL(path) {

          return `chrome-extension://popup-test/${path}`;

        },
        openOptionsPage() {},
      },
      storage: {
        onChanged: {
          addListener(listener) {

            storageListeners.push(listener);

          },
        },
      },
      proxy: {
        settings: {
          onChange: {
            addListener(listener) {

              proxyListeners.push(listener);

            },
          },
        },
      },
      tabs: {
        query(query, callback) {

          callback([Object.assign({}, activeTab)]);

        },
        create(value) {

          createdTabs.push(value);

        },
        reload(tabId, callback) {

          reloadedTabs.push(tabId);
          if (callback) callback();

        },
        onActivated: {addListener: (listener) => tabListeners.onActivated.push(listener)},
        onUpdated: {addListener: (listener) => tabListeners.onUpdated.push(listener)},
        onRemoved: {addListener: (listener) => tabListeners.onRemoved.push(listener)},
      },
    },
    console: {error() {}, warn() {}},
    document,
    setTimeout,
  });
  context.window = context;
  context.close = () => undefined;
  context.rucbRoutingDataStatus = require('../../shared/routing-data-status');
  context.mv3Rpc = {
    async callBackground(method, params) {

      calls.push({method, params});
      return handler(method, params, calls);

    },
  };
  context.mv3I18n = {
    async init(language) {

      activeLanguage = language === 'ru' ? 'ru' : 'en';

    },
    t(key, substitutions) {

      return translate(CATALOGS[activeLanguage], key, substitutions);

    },
  };
  Vm.runInContext(POPUP_SOURCE, context, {filename: 'pages/popup/index.js'});
  return {
    calls,
    createdTabs,
    reloadedTabs,
    switchTab(tab) {

      activeTab = Object.assign({}, tab);
      tabListeners.onActivated.forEach((listener) => listener({tabId: tab.id}));

    },
    navigate(url) {

      activeTab = Object.assign({}, activeTab, {url});
      tabListeners.onUpdated.forEach((listener) => listener(activeTab.id, {url}, activeTab));

    },
    context,
    document,
    root: document.root,
    emitProxyChange() {

      return Promise.all(proxyListeners.map((listener) => listener()));

    },
    emitStorageChange(oldValue, newValue = {}) {

      return Promise.all(storageListeners.map((listener) => listener(
          {mv3State: {oldValue, newValue}},
          'local',
      )));

    },
    extensionListenerCount(type) {

      return type === 'storage' ? storageListeners.length : proxyListeners.length;

    },
    start() {

      return document.dispatch('DOMContentLoaded');

    },
  };

}

function findAll(root, predicate) {

  const matches = predicate(root) ? [root] : [];
  root.childNodes.forEach((child) => {
    matches.push(...findAll(child, predicate));
  });
  return matches;

}

function findButton(root, text) {

  return findAll(root, (node) =>
    node.tagName === 'BUTTON' && node.textContent.trim() === text,
  )[0] || null;

}

function findLink(root, text) {

  return findAll(root, (node) =>
    node.tagName === 'A' && node.textContent === text,
  )[0] || null;

}

function getRadios(root, name) {

  return findAll(root, (node) =>
    node.tagName === 'INPUT' &&
    node.type === 'radio' &&
    node.name === name,
  );

}

function flushUi() {

  return new Promise((resolve) => {
    setImmediate(() => setImmediate(resolve));
  });

}

function createDeferred() {

  let resolve;
  let reject;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return {promise, resolve, reject};

}

describe('Chromium popup UI', () => {

  it('explains only the confirmed Direct rule when a wildcard Proxy rule is pending', async () => {
    const state = createPopupState({
      mode: 'direct',
      configuration: pendingConfiguration(),
      siteRule: {scope: 'host', pattern: 'audit.example', overlap: true},
      savedRoute: {mode: 'proxy', scope: 'domain', pattern: '*.audit.example'},
      effectiveProfileName: 'Work',
    });
    const h = createPopupHarness({state});
    h.start();
    await flushUi();
    const why = findAll(h.root, (node) => node.dataset.area === 'route-explanation')[0];
    expect(why).to.exist;
    expect(why.textContent).to.include(translate(CATALOGS.en, 'popupWhyDirect', ['audit.example']));
    expect(why.textContent).to.include(translate(CATALOGS.en, 'popupWhyProfile', ['Work']));
    expect(why.textContent).to.not.include('*.audit.example');
    expect(findLink(why, 'Site rules').href).to.match(/#site-rules$/);
    expect(findButton(h.root, translate(CATALOGS.en, 'popupReloadTab'))).to.be.null;
  });

  it('explains an automatic profile choice and directs a failed tab back to site rules', async () => {
    const state = createPopupState({configuration: pendingConfiguration(),
      effectiveProfileName: 'Media', profileFailure: true});
    const h = createPopupHarness({state});
    h.start();
    await flushUi();
    const detail = findAll(h.root, (node) => node.dataset.area === 'route-explanation')[0];
    expect(detail.textContent).to.include(translate(CATALOGS.en, 'popupWhyList'));
    expect(detail.textContent).not.to.include(translate(CATALOGS.en, 'popupWhyAutomatic'));
    const links = findAll(h.root, (n) => n.tagName === 'A' && /#site-rules$/.test(n.href));
    expect(links).to.have.length(1);
    expect(links[0].parentNode).to.equal(detail.parentNode);
    expect(findLink(detail, 'Site rules')).to.equal(null);
    expect(h.root.textContent).to.include(translate(CATALOGS.en, 'profileConnectionFailed', ['Media']));
  });

  it('distinguishes a reassigned profile from a pending duplicate of the same mode', async () => {
    const state = createPopupState({configuration: pendingConfiguration(),
      mode: 'proxy', siteRule: {scope: 'host', pattern: 'audit.example'},
      savedRoute: {mode: 'proxy', scope: 'host', pattern: 'audit.example'},
      effectiveProfileName: 'Media', savedProfileName: 'Work', profileFailure: true});
    const h = createPopupHarness({state});
    h.start();
    await flushUi();
    expect(h.root.textContent).to.include(translate(CATALOGS.en, 'popupProfilePending', ['Work']));
    expect(findAll(h.root, (n) => n.tagName === 'A' && /#site-rules$/.test(n.href))).to.have.length(1);
    expect(findLink(h.root, 'Review in Settings')).to.exist;
    expect(h.root.textContent).not.to.include('Closing the popup');
  });

  it('uses localized imported labels including pending assignments', async function() {
    for (const language of ['ru', 'en']) {
      const state = createPopupState({configuration: pendingConfiguration(),
        uiLanguage: language, mode: 'proxy', siteRule: {scope: 'host', pattern: 'audit.example'},
        savedRoute: {mode: 'proxy', scope: 'host', pattern: 'audit.example'},
        effectiveProfileName: 'Profile 1', savedProfileName: 'Profile 2',
        effectiveAssignment: {source: 'manual', pattern: 'audit.example', profileNumber: 1},
        savedAssignment: {source: 'manual', pattern: 'audit.example', profileNumber: 2}});
      const h = createPopupHarness({state, language});
      h.start();
      await flushUi();
      for (const n of ['1', '2']) {
        expect(h.root.textContent).to.include(translate(CATALOGS[language], 'profileImported', [n]));
      }
    }
  });

  it('explains a broader assignment and never infers removal from overlap alone', async () => {
    for (const removed of [false, true]) {
      const state = createPopupState({configuration: pendingConfiguration(),
        mode: 'proxy', siteRule: {scope: 'host', pattern: 'audit.example'},
        savedRoute: {mode: 'proxy', scope: 'host', pattern: 'audit.example', overlap: true}});
      if (removed) {
        Object.assign(state, {effectiveProfileName: 'Work', profileRemoved: true,
          effectiveAssignment: {source: 'manual', pattern: '*.audit.example'}});
      }
      const h = createPopupHarness({state});
      h.start();
      await flushUi();
      expect(h.root.textContent.includes(translate(CATALOGS.en, 'popupProfileRemoved'))).to.equal(removed);
      if (removed) expect(h.root.textContent).to.include('*.audit.example');
    }
  });

  it('describes automatic routing without implying an observed source or connection', async () => {
    const state = createPopupState({configuration: pendingConfiguration(), routingData: null});
    const h = createPopupHarness({state});
    h.start();
    await flushUi();
    const why = findAll(h.root, (node) => node.dataset.area === 'route-explanation')[0];
    expect(why.textContent).to.include(translate(CATALOGS.en, 'popupWhyAutomatic'));
    expect(why.textContent).to.include(translate(CATALOGS.en, 'popupWhyConfigured'));
    const link = findLink(why, translate(CATALOGS.en, 'optionsNavRoutingSources'));
    expect(link.href).to.match(/#routing-sources$/);
  });

  it('offers an explicit reload only for the original tab after a successful Apply', async () => {
    const initial = createPopupState({configuration: pendingConfiguration()});
    const applied = createPopupState({configuration: Object.assign({}, initial.configuration, {
      effectiveId: 'generation-new', pending: false, pendingCategories: [],
    })});
    const h = createPopupHarness({rpcHandler: async (method) => {
      if (method === 'applySavedConfiguration') return {ok: true, popupState: applied};
      return method === 'getConfigurationStatus' ? applied.configuration : initial;
    }});
    h.start();
    await flushUi();
    const label = translate(CATALOGS.en, 'popupReloadTab');
    expect(findButton(h.root, label)).to.be.null;
    await findButton(h.root, translate(CATALOGS.en, 'unifiedApplyAll')).onclick();
    const reload = findButton(h.root, label);
    expect(reload).to.exist;
    expect(h.reloadedTabs).to.deep.equal([]);
    await reload.onclick();
    expect(h.reloadedTabs).to.deep.equal([77]);
    await reload.onclick();
    expect(h.reloadedTabs).to.deep.equal([77]);
  });

  it('suppresses reload when navigation happens before Apply resolves', async () => {
    const state = createPopupState({configuration: pendingConfiguration()});
    const applied = createPopupState({configuration: Object.assign({}, state.configuration, {
      effectiveId: 'generation-new', pending: false, pendingCategories: [],
    })});
    const waiting = createDeferred();
    const h = createPopupHarness({rpcHandler: async (method) =>
      method === 'applySavedConfiguration' ? waiting.promise : state});
    h.start();
    await flushUi();
    const apply = findButton(h.root, translate(CATALOGS.en, 'unifiedApplyAll')).onclick();
    h.navigate('https://audit.example/next');
    waiting.resolve({ok: true, popupState: applied});
    await apply;
    expect(findButton(h.root, translate(CATALOGS.en, 'popupReloadTab'))).to.be.null;
    expect(h.reloadedTabs).to.deep.equal([]);
  });

  it('revokes an offer on navigation or activation before the guarded reload', async () => {
    for (const change of [(h) => h.navigate('https://audit.example/next'),
      (h) => h.switchTab({id: 79, url: 'https://audit.example/'})]) {
      const initial = createPopupState({configuration: pendingConfiguration()});
      const applied = createPopupState({configuration: Object.assign({}, initial.configuration, {
        effectiveId: 'generation-new', pending: false, pendingCategories: [],
      })});
      const h = createPopupHarness({rpcHandler: async (method) => method === 'applySavedConfiguration' ?
        {ok: true, popupState: applied} : initial});
      h.start();
      await flushUi();
      await findButton(h.root, translate(CATALOGS.en, 'unifiedApplyAll')).onclick();
      const offered = findButton(h.root, translate(CATALOGS.en, 'popupReloadTab'));
      expect(offered).to.exist;
      change(h);
      await offered.onclick();
      expect(h.reloadedTabs).to.deep.equal([]);
      expect(findButton(h.root, translate(CATALOGS.en, 'popupReloadTab'))).to.be.null;
    }
  });
  it('opens resource discovery by tab ID only and disables private or unsupported targets',
      async () => {

        for (const tab of [
          {id: 77, incognito: false, url: 'https://audit.example/private?token=synthetic'},
          {id: 78, incognito: true, url: 'https://audit.example/'},
          {id: 79, incognito: false, url: 'chrome://settings/'},
        ]) {
          const harness = createPopupHarness({tab});
          harness.start();
          await flushUi();
          const button = findButton(harness.root, 'Website resources');
          expect(button.disabled).to.equal(tab.id !== 77);
          if (!button.disabled) {
            button.onclick();
            expect(harness.createdTabs.map((value) => value.url)).to.deep.equal([
              'chrome-extension://popup-test/pages/resources/index.html#77',
            ]);
          }
          expect(harness.calls.map((call) => call.method)).to.deep.equal(['getPopupState']);
        }

      });

  it('keeps focus on popup controls when browser state refreshes', async () => {
    const harness = createPopupHarness();
    harness.start();
    await flushUi();
    for (const key of ['settings', 'details', 'resources']) {
      const current = () => findAll(harness.root, (node) => node.dataset.focusKey === key)[0];
      const previous = current();
      previous.focus();
      await harness.emitProxyChange();
      await flushUi();
      expect(current()).not.to.equal(previous);
      expect(harness.document.activeElement).to.equal(current());
    }
  });

  it('distinguishes active routing from unavailable proxy sign-in', async () => {

    const harness = createPopupHarness({state: createPopupState({
      configuration: {active: true, pending: false, blocked: false},
      proxyAuthBinding: {status: 'unavailable', reason: 'session_blocked'},
    })});
    harness.start();
    await flushUi();
    expect(harness.root.textContent).to.include('Routing on');
    expect(harness.root.textContent).to.include('Proxy sign-in unavailable');
    expect(harness.root.textContent).to.include('Restart the browser');

  });

  it('checks routing data once, preserves the site draft, and renders only sanitized outcomes', async function() {
    const state = createPopupState({routingData: {source: 'antizapret',
      sourceUpdatedAt: Date.UTC(2025, 0, 1), lastCheckedAt: Date.now(),
      canCheck: true, updating: false, active: true}});
    const deferred = createDeferred();
    const harness = createPopupHarness({rpcHandler: async (method) =>
      method === 'refreshRoutingData' ? deferred.promise : state});
    harness.start(); await flushUi();
    expect(harness.root.textContent).to.include('over 30 days old');
    expect(harness.root.textContent).to.include('Current source: Antizapret');
    const direct = getRadios(harness.root, 'site-mode').find((input) => input.value === 'direct');
    direct.checked = true; direct.onchange();
    const button = findButton(harness.root, 'Update routing rules');
    const first = button.onclick(); button.onclick();
    expect(findButton(harness.root, 'Updating routing rules…').disabled).to.equal(true);
    deferred.resolve({status: 'DEFERRED', privateValue: 'synthetic-secret'});
    await first;
    expect(harness.calls.filter((call) => call.method === 'refreshRoutingData')).to.have.length(1);
    expect(harness.calls.some((call) => /apply|save|set/i.test(call.method))).to.equal(false);
    expect(getRadios(harness.root, 'site-mode').find((input) => input.value === 'direct').checked).to.equal(true);
    expect(harness.root.textContent).to.include('Applying it is unavailable right now');
    expect(harness.root.textContent).not.to.include('synthetic-secret');
  });

  it('discards a stale update receipt on a new source or failed readback', async function() {
    for (const fail of [false, true]) {
      const current = createPopupState({sourceId: 'original', routingData: {
        source: 'custom', sourceUpdatedAt: null, lastCheckedAt: null,
        canCheck: true, updating: false, active: true}});
      let finished = false;
      const h = createPopupHarness({rpcHandler: async (method) => {
        if (method === 'refreshRoutingData') {
          finished = true;
          return {status: 'APPLIED'};
        }
        if (finished && fail) throw new Error('test readback');
        return current;
      }});
      h.start();
      await flushUi();
      await findButton(h.root, 'Update routing rules').onclick();
      const text = CATALOGS.en.routingDataResult_APPLIED.message;
      if (fail) {
        expect(findButton(h.root, CATALOGS.en.popupRetry.message)).to.exist;
      } else {
        expect(h.root.textContent).to.include(text);
        current.sourceId = 'replacement';
        await h.emitStorageChange({savedRevision: 7}, {savedRevision: 8});
        await flushUi();
      }
      expect(h.root.textContent).not.to.include(text);
    }
  });

  function pendingConfiguration() {

    return {savedRevision: 5, effectiveId: 'generation-a', active: true, pending: true,
      applying: false, blocked: false, pendingCategories: ['proxyConnections']};

  }

  it('applies Saved without sending the untouched Effective site mode', async function() {

    const state = createPopupState({configuration: pendingConfiguration()});
    const harness = createPopupHarness({state});
    harness.start();
    await flushUi();
    await findButton(harness.root, 'Apply all saved changes').onclick();
    const mutations = harness.calls.filter((call) => call.method.startsWith('apply'));
    expect(mutations).to.deep.equal([{method: 'applySavedConfiguration', params: {
      tabUrl: 'https://audit.example/', expectedRevision: 5, expectedEffectiveId: 'generation-a',
    }}]);

  });

  it('requires explicit Apply all for pending Saved and sends only the site patch', async function() {

    const state = createPopupState({
      configuration: pendingConfiguration(),
      providers: [{key: 'antifilter', label: 'Antifilter', type: 'builtIn'}],
      selectedProvider: 'antifilter',
      routingData: {source: 'anticensority', sourceUpdatedAt: null, lastCheckedAt: null,
        canCheck: true, updating: false, active: true},
    });
    const harness = createPopupHarness({state});
    harness.start();
    await flushUi();
    expect(harness.root.textContent).to.include('Routing on');
    expect(harness.root.textContent).to.include('Saved sourceAntifilter');
    expect(harness.root.textContent).to.include('Active routing dataAnticensority');
    const direct = getRadios(harness.root, 'site-mode').find((input) => input.value === 'direct');
    direct.checked = true;
    direct.onchange();
    expect(findButton(harness.root, 'Apply choice and all saved changes')).to.exist;
    expect(findButton(harness.root, 'Apply all saved changes')).not.to.exist;
    expect(harness.root.textContent).to.include('Closing the popup');
    const review = findLink(harness.root, 'Review saved changes');
    expect(review.href).to.match(/#overview$/);
    const nodes = findAll(harness.root, () => true);
    const index = nodes.findIndex((n) => n.id === 'popup-site-pending-status');
    expect(index).to.be.greaterThan(nodes.indexOf(getRadios(harness.root, 'site-mode')[2]));
    expect(index).to.be.lessThan(nodes.indexOf(getRadios(harness.root, 'site-scope')[0]));
    expect(harness.calls.some((entry) => entry.method === 'applySiteConfiguration')).to.equal(false);
    await findButton(harness.root, 'Apply choice and all saved changes').onclick();
    const sent = harness.calls.find((entry) => entry.method === 'applySiteConfiguration');
    expect(sent.params).to.deep.equal({tabUrl: 'https://audit.example/',
      mode: 'direct', scope: 'domain', expectedRevision: 5,
      expectedEffectiveId: 'generation-a', applyAll: true});
    expect(harness.calls.some((entry) => entry.method === 'updatePopupDraft')).to.equal(false);

  });

  it('discards the local route Draft when the popup closes without Apply', async function() {

    const state = createPopupState({configuration:
      Object.assign(pendingConfiguration(), {pending: false})});
    const first = createPopupHarness({state});
    first.start();
    await flushUi();
    const direct = getRadios(first.root, 'site-mode').find((input) => input.value === 'direct');
    direct.checked = true;
    direct.onchange();
    const reopened = createPopupHarness({state});
    reopened.start();
    await flushUi();
    expect(getRadios(reopened.root, 'site-mode').find((input) => input.value === 'auto').checked).to.equal(true);
    expect(reopened.root.textContent).not.to.include('Check passed');
    expect(first.calls.map((entry) => entry.method)).to.deep.equal(['getPopupState']);

  });

  it('refreshes stale confirmation without replaying it against newer settings', async function() {

    let state = createPopupState({configuration: pendingConfiguration()});
    const harness = createPopupHarness({rpcHandler(method) {

      if (method === 'getPopupState') return state;
      if (method === 'applySavedConfiguration') {
        state = createPopupState({configuration:
          Object.assign(pendingConfiguration(), {savedRevision: 6})});
        const error = new Error('Settings changed elsewhere.');
        error.code = 'SAVED_REVISION_CHANGED';
        throw error;
      }
      return {ok: true};

    }});
    harness.start();
    await flushUi();
    await findButton(harness.root, 'Apply all saved changes').onclick();
    expect(harness.calls.filter((entry) => entry.method === 'applySavedConfiguration')).to.have.length(1);
    expect(harness.root.textContent).to.include('Settings changed in another window');
    expect(findButton(harness.root, 'Apply all saved changes')).to.exist;

  });

  it('shows saved-not-applied for a confirmed active previous generation', async function() {

    const state = createPopupState({configuration: pendingConfiguration()});
    const harness = createPopupHarness({rpcHandler(method) {

      if (method === 'getPopupState') return state;
      return {ok: false, saved: true, previousActive: true, popupState: state,
        error: {code: 'APPLY_FAILED'}, status: 'error'};

    }});
    harness.start();
    await flushUi();
    await findButton(harness.root, 'Apply all saved changes').onclick();
    expect(harness.root.textContent).to.include('Site rule saved, but not applied. Previous settings remain active.');

  });

  it('distinguishes a first apply failure after saving a site rule from a failure before saving', async function() {

    for (const saved of [true, false]) {
      const state = createPopupState({
        configuration: {savedRevision: 3, effectiveId: null, active: false, pending: false,
          applying: false, blocked: false, pendingCategories: []},
        proxyApplied: false,
        proxyApplyStatus: 'cleared',
        proxyControl: {levelOfControl: 'controllable_by_this_extension', canControl: true,
          controlledByThisExtension: false, controlsPac: false},
      });
      const harness = createPopupHarness({rpcHandler(method) {

        if (method === 'getPopupState') return state;
        return {ok: false, saved, previousActive: false, popupState: state,
          error: {code: 'PROXY_RULE_NO_CANDIDATE'}, status: 'error'};

      }});
      harness.start();
      await flushUi();
      const selected = getRadios(harness.root, 'site-mode').find((radio) => radio.value === 'direct');
      selected.checked = true;
      selected.onchange();
      await findButton(harness.root, 'Apply and turn on').onclick();
      const error = findAll(harness.root, (node) => node.getAttribute('role') === 'alert')[0];
      const savedNotice = translate(CATALOGS.en, 'unifiedSiteSavedApplyFailed');
      expect(error.textContent.includes(savedNotice)).to.equal(saved);
      expect(error.textContent).to.not.include('Previous settings remain active');
      expect(error.textContent).to.include(translate(CATALOGS.en, 'popupNoProxyCandidate'));
    }

  });

  it('describes the changed choice while routing is off and clears it on undo', async function() {

    const state = createPopupState({
      configuration: {savedRevision: 3, effectiveId: null, active: false, pending: false,
        applying: false, blocked: false, pendingCategories: []},
      proxyApplied: false,
      proxyApplyStatus: 'cleared',
      proxyControl: {levelOfControl: 'controllable_by_this_extension', canControl: true,
        controlledByThisExtension: false, controlsPac: false},
    });
    const harness = createPopupHarness({state});
    harness.start();
    await flushUi();
    const choose = (value) => {
      const radio = getRadios(harness.root, 'site-mode').find((item) => item.value === value);
      radio.checked = true;
      radio.onchange();
    };
    choose('direct');
    const description = translate(CATALOGS.en, 'unifiedOfflineTransition', ['Auto', 'Direct']);
    expect(harness.root.textContent).to.include(description);
    expect(harness.root.textContent).to.not.include('Currently: Auto');
    choose('auto');
    expect(harness.root.textContent).to.not.include(description);
    expect(harness.calls.map((call) => call.method)).to.deep.equal(['getPopupState']);

  });

  it('loads with one read-only RPC and separates global control from site route',
      async () => {

        const harness = createPopupHarness();
        harness.start();
        await flushUi();

        expect(harness.calls.map((call) => call.method))
            .to.deep.equal(['getPopupState']);
        expect(harness.root.textContent).to.include('Routing is active');
        expect(harness.root.textContent).to.include('This site');
        expect(harness.root.textContent)
            .to.include('The selected source and your site rules determine the route.');
        expect(findButton(harness.root, 'Turn off extension proxy')).to.exist;
        expect(findButton(harness.root, 'Apply')).to.equal(null);
        expect(harness.root.textContent).to.not.include('Connection summary');
        expect(harness.root.textContent).to.not.include('Advanced routing settings');
        expect(harness.root.textContent).to.not.include('Last connection check');
        expect(findAll(harness.root, (node) =>
          node.dataset.area === 'global-status',
        )).to.have.length(1);
        const sitePanel = findAll(harness.root, (node) =>
          node.dataset.area === 'global-status',
        )[0];
        expect(sitePanel.textContent).to.include('audit.example');
        expect(getRadios(sitePanel, 'site-mode')).to.have.length(3);
        expect(findButton(sitePanel, 'Turn off extension proxy')).to.exist;

        const radios = getRadios(harness.root, 'site-mode');
        expect(radios).to.have.length(3);
        expect(radios.find((radio) => radio.value === 'auto').checked).to.equal(true);
        expect(radios.every((radio) => !radio.disabled)).to.equal(true);

        const settings = findAll(harness.root, (node) =>
          node.tagName === 'BUTTON' &&
          node.getAttribute('aria-label') === 'Open settings',
        );
        expect(settings).to.have.length(1);

      });

  it('keeps a single Settings action and allows retry after an initial read error', async () => {
    for (const language of ['en', 'ru']) {
      let reads = 0;
      const harness = createPopupHarness({language, rpcHandler: async (method) => {
        if (method === 'getPopupState' && !reads++) throw new Error('fixture');
        return createPopupState({uiLanguage: language});
      }});
      harness.start();
      await flushUi();
      const catalog = CATALOGS[language];
      const settings = () => findAll(harness.root, (node) =>
        node.tagName === 'BUTTON' && node.getAttribute('aria-label') === catalog.popupOpenSettings.message);
      expect(settings()).to.have.length(1);
      const headings = findAll(harness.root, (node) => node.tagName === 'H1');
      expect(headings).to.have.length(1);
      expect(headings[0].textContent).to.include('RCB Revived');
      expect(headings[0].textContent).to.include(catalog.brandFullName.message);
      await findButton(harness.root, catalog.popupRetry.message).onclick();
      expect(settings()).to.have.length(1);
      expect(harness.root.textContent).to.include('audit.example');
      expect(reads).to.equal(2);
    }
  });

  it('renders a stable accessible loading state before the model resolves',
      async () => {

        const stateRequest = createDeferred();
        const harness = createPopupHarness({
          rpcHandler: async (method) => {
            if (method === 'getPopupState') {
              return stateRequest.promise;
            }
            return {ok: true};
          },
        });
        harness.start();

        expect(harness.root.getAttribute('aria-busy')).to.equal('true');
        expect(harness.root.textContent)
            .to.include('Loading current proxy and site routing status');
        expect(findAll(harness.root, (node) =>
          node.getAttribute('role') === 'status',
        )).to.have.length(1);

        stateRequest.resolve(createPopupState());
        await flushUi();
        expect(harness.root.getAttribute('aria-busy')).to.equal('false');

      });

  it('coalesces repeated startup events while the original state RPC is pending',
      async () => {

        const stateRequest = createDeferred();
        const harness = createPopupHarness({
          rpcHandler: async (method) => method === 'getPopupState' ?
            stateRequest.promise :
            {ok: true},
        });
        harness.start();
        harness.start();
        await flushUi();

        expect(harness.document.listenerCount('DOMContentLoaded')).to.equal(1);
        expect(harness.extensionListenerCount('storage')).to.equal(1);
        expect(harness.extensionListenerCount('proxy')).to.equal(1);
        expect(harness.calls.filter((call) => call.method === 'getPopupState'))
            .to.have.length(1);

        stateRequest.resolve(createPopupState());
        await flushUi();
        expect(harness.root.textContent).to.include('Routing is active');

      });

  it('queues an ownership refresh behind an older popup-state response',
      async () => {

        const initialRequest = createDeferred();
        const initialState = createPopupState();
        const externalState = createPopupState({
          proxyApplied: false,
          proxyControl: {
            levelOfControl: 'controlled_by_other_extensions',
            canControl: false,
            controlledByThisExtension: false,
            controlsPac: false,
          },
        });
        let stateReads = 0;
        const harness = createPopupHarness({
          rpcHandler: async (method) => {
            if (method !== 'getPopupState') {
              return {ok: true};
            }
            stateReads += 1;
            return stateReads === 1 ? initialRequest.promise : externalState;
          },
        });
        harness.start();
        const refresh = harness.emitProxyChange();
        initialRequest.resolve(initialState);
        await refresh;
        await flushUi();

        expect(stateReads).to.equal(2);
        expect(harness.root.textContent)
            .to.include('Another extension or browser policy controls proxy settings');
        expect(findButton(harness.root, 'Apply')).to.equal(null);
        expect(getRadios(harness.root, 'site-mode').every((radio) => radio.disabled))
            .to.equal(true);

      });

  it('shows Apply when cleared and allows deferred Turn off under external ownership',
      async () => {

        const cleared = createPopupHarness({
          state: createPopupState({
            proxyApplied: false,
            proxyApplyStatus: 'cleared',
            proxyControl: {
              levelOfControl: 'controllable_by_this_extension',
              canControl: true,
              controlledByThisExtension: false,
              controlsPac: false,
            },
          }),
        });
        cleared.start();
        await flushUi();
        expect(cleared.root.textContent).to.include('Routing is turned off');
        expect(findButton(cleared.root, 'Apply and turn on')).to.exist;
        expect(findButton(cleared.root, 'Turn off extension proxy')).to.equal(null);

        let externalState = createPopupState({
          proxyApplied: false,
          proxyApplyStatus: 'idle',
          proxyControl: {
            levelOfControl: 'controlled_by_other_extensions',
            canControl: false,
            controlledByThisExtension: false,
            controlsPac: false,
          },
        });
        const external = createPopupHarness({
          rpcHandler: async (method) => {
            if (method === 'getPopupState') {
              return externalState;
            }
            if (method === 'clearProxy') {
              externalState = createPopupState({
                proxyApplied: false,
                proxyApplyStatus: 'cleared',
                proxyControl: externalState.proxyControl,
              });
              return {
                ok: true,
                status: 'cleared',
                cleanupStatus: 'deferred',
              };
            }
            return {ok: true};
          },
        });
        external.start();
        await flushUi();
        expect(external.root.textContent)
            .to.include('Another extension or browser policy controls proxy settings');
        expect(findButton(external.root, 'Apply')).to.equal(null);
        const turnOff = findButton(external.root, 'Turn off extension proxy');
        expect(turnOff).to.exist;
        expect(getRadios(external.root, 'site-mode').every((radio) => radio.disabled))
            .to.equal(true);
        expect(getRadios(external.root, 'site-mode').every((radio) =>
          radio.getAttribute('aria-describedby') ===
            'popup-route-description popup-global-description',
        )).to.equal(true);

        await turnOff.onclick();
        await flushUi();

        expect(external.calls.map((call) => call.method)).to.include('clearProxy');
        expect(external.root.textContent).to.include('Routing is turned off');
        expect(external.root.textContent)
            .to.include('Another extension or a browser policy still controls the proxy');
        expect(findButton(external.root, 'Turn off extension proxy')).to.equal(null);

      });

  it('shows Retry for a reconstructed recoverable apply error', async () => {

    const harness = createPopupHarness({
      state: createPopupState({
        proxyApplied: false,
        proxyApplyStatus: 'error',
        proxyControl: {
          levelOfControl: 'controllable_by_this_extension',
          canControl: true,
          controlledByThisExtension: false,
          controlsPac: false,
        },
      }),
    });
    harness.start();
    await flushUi();

    expect(harness.root.textContent)
        .to.include('Routing needs attention');
    expect(harness.root.textContent)
        .to.include('Routing is off because the requested change failed');
    expect(findButton(harness.root, 'Retry')).to.exist;
    expect(findButton(harness.root, 'Apply')).to.equal(null);
    expect(findButton(harness.root, 'Turn off extension proxy')).to.equal(null);

  });

  it('renders health degradation without confusing it with global ownership',
      async () => {

        const state = createPopupState({
          mode: 'proxy',
          siteRule: {
            mode: 'proxy',
            scope: 'domain',
            pattern: '*.audit.example',
            legacy: false,
          },
          proxyHealth: {
            status: 'error',
            lastCheckedAt: Date.now(),
            candidateType: 'localTor',
          },
        });
        const harness = createPopupHarness({state});
        harness.start();
        await flushUi();

        expect(harness.root.textContent).to.include('Routing is active');
        expect(harness.root.textContent).to.include('Proxy problem');
        expect(harness.root.textContent)
            .to.include('Could not connect to the Tor service');
        expect(findButton(harness.root, 'Turn off extension proxy')).to.exist;
        const connectionCheck = findLink(
            harness.root,
            'Open connection check',
        );
        expect(connectionCheck).to.exist;
        expect(connectionCheck.href).to.match(/#maintenance$/);
        connectionCheck.focus();
        await harness.emitProxyChange();
        await flushUi();
        expect(harness.document.activeElement.href).to.match(/#maintenance$/);
        expect(harness.calls.map((call) => call.method))
            .to.deep.equal(['getPopupState', 'getPopupState']);

      });

  it('renders setup and missing-proxy-method blockers with contextual actions',
      async () => {

        const setup = createPopupHarness({
          state: createPopupState({
            selectedProvider: '',
            selectedProviderLabel: '',
            proxyApplied: false,
            proxyApplyStatus: 'idle',
            proxyControl: {
              levelOfControl: 'controllable_by_this_extension',
              canControl: true,
              controlledByThisExtension: false,
              controlsPac: false,
            },
          }),
        });
        setup.start();
        await flushUi();
        expect(setup.root.textContent).to.include('Setup is required');
        const openSetup = findButton(setup.root, 'Set up extension');
        expect(openSetup).to.exist;
        expect(findButton(setup.root, 'Apply')).to.equal(null);
        expect(getRadios(setup.root, 'site-mode')).to.have.length(0);
        const details = findAll(setup.root, (node) =>
          node.dataset.area === 'details',
        )[0];
        expect(details.open).to.equal(false);

        await openSetup.onclick();
        await flushUi();
        expect(setup.calls.filter((call) =>
          call.method === 'openOptionsPage',
        )).to.have.length(1);

        const noCandidateState = createPopupState({
          mode: 'auto',
          proxyApplied: false,
          proxyApplyStatus: 'cleared',
          proxyControl: {
            levelOfControl: 'controllable_by_this_extension',
            canControl: true,
            controlledByThisExtension: false,
            controlsPac: false,
          },
          proxyCandidates: {available: false, labels: []},
          quickProxies: {
            usePacScriptProxies: true,
            ownProxiesOnlyForOwnSites: true,
            localTorEnabled: false,
            torBrowserEnabled: false,
            warpEnabled: false,
            ownProxiesConfigured: false,
            ownProxiesEnabled: false,
            ownProxyCount: 0,
            enabledOwnProxyCount: 0,
          },
        });
        const noCandidate = createPopupHarness({state: noCandidateState});
        noCandidate.start();
        await flushUi();
        const proxyRadio = getRadios(noCandidate.root, 'site-mode')
            .find((radio) => radio.value === 'proxy');
        proxyRadio.checked = true;
        proxyRadio.onchange();
        expect(noCandidate.root.textContent)
            .to.include('Enable a proxy connection in Settings first.');
        expect(noCandidate.root.textContent).to.include(
            translate(CATALOGS.en, 'unifiedOfflineTransition', ['Auto', 'Proxy']),
        );
        const proxySettings = findLink(
            noCandidate.root,
            'Configure proxy connections',
        );
        expect(proxySettings).to.exist;
        expect(proxySettings.href).to.match(/#proxy-methods$/);
        const apply = findButton(noCandidate.root, 'Apply and turn on');
        expect(apply.disabled).to.equal(true);
        expect(apply.getAttribute('aria-describedby'))
            .to.equal('popup-site-warning');
        expect(noCandidate.calls.map((call) => call.method))
            .to.deep.equal(['getPopupState']);

      });

  it('distinguishes online Antizapret in Auto from an explicit proxy rule', async () => {
    for (const source of ['antizapret', 'antizapret-local', 'manual']) {
      const state = createPopupState({
        proxyCandidates: {available: false, labels: []},
        routingData: {active: true, source, sourceUpdatedAt: null, lastCheckedAt: null,
          canCheck: false, updating: false},
      });
      state.quickProxies.localTorEnabled = false;
      const h = createPopupHarness({state});
      h.start();
      await flushUi();
      const proxy = getRadios(h.root, 'site-mode').find((el) => el.value === 'proxy');
      proxy.checked = true;
      proxy.onchange();
      expect(h.root.textContent.includes('To use Antizapret’s proxies, choose Auto.'))
          .to.equal(source === 'antizapret');
      expect(h.calls.map((call) => call.method)).to.deep.equal(['getPopupState']);
    }
  });

  it('adopts external ownership returned by a pending operation without races',
      async () => {

        const applyRequest = createDeferred();
        const initialState = createPopupState();
        const externalState = createPopupState({
          proxyApplied: false,
          proxyApplyStatus: 'error',
          proxyControl: {
            levelOfControl: 'controlled_by_other_extensions',
            canControl: false,
            controlledByThisExtension: false,
            controlsPac: false,
          },
        });
        const harness = createPopupHarness({
          state: initialState,
          rpcHandler: async (method) => {
            if (method === 'getPopupState') {
              return initialState;
            }
            if (method === 'applySiteConfiguration') {
              return applyRequest.promise;
            }
            return {ok: true};
          },
        });
        harness.start();
        await flushUi();

        const directRadio = getRadios(harness.root, 'site-mode')
            .find((radio) => radio.value === 'direct');
        directRadio.checked = true;
        directRadio.onchange();
        const apply = findButton(harness.root, 'Apply').onclick();

        applyRequest.resolve({
          ok: false,
          status: 'error',
          error: {code: 'PROXY_NOT_CONTROLLABLE'},
          popupState: externalState,
        });
        await apply;
        await flushUi();

        expect(harness.root.textContent)
            .to.include('Another extension or browser policy controls proxy settings');
        expect(findButton(harness.root, 'Apply and turn on').disabled).to.equal(true);
        expect(findButton(harness.root, 'Retry')).to.equal(null);
        expect(findButton(harness.root, 'Turn off extension proxy')).to.exist;
        expect(getRadios(harness.root, 'site-mode').every((radio) => radio.disabled))
            .to.equal(true);
        expect(harness.root.textContent).to.include(
            translate(CATALOGS.en, 'popupDraftSelection', ['Direct']),
        );

      });

  it('reconstructs in-progress apply and clear states without contradictory actions',
      async () => {

        for (const [status, text] of [
          ['applying', 'Applying changes'],
          ['clearing', 'Turning off extension proxy'],
        ]) {
          const harness = createPopupHarness({
            state: createPopupState({proxyApplyStatus: status}),
          });
          harness.start();
          await flushUi();
          expect(harness.root.textContent).to.include(text);
          expect(findButton(harness.root, 'Apply')).to.equal(null);
          expect(findButton(harness.root, 'Turn off extension proxy')).to.equal(null);
          expect(findButton(harness.root, 'Retry')).to.equal(null);
          expect(getRadios(harness.root, 'site-mode').every((radio) => radio.disabled))
              .to.equal(true);
        }

      });

  it('refreshes a reconstructed operation when durable state completes',
      async () => {

        let currentState = createPopupState({
          proxyHealth: {
            status: 'checking',
            lastCheckedAt: Date.now(),
            candidateType: 'localTor',
          },
        });
        const harness = createPopupHarness({
          rpcHandler: async (method) => method === 'getPopupState' ?
            currentState : {ok: true},
        });
        harness.start();
        await flushUi();
        expect(harness.root.textContent).to.include('Testing proxy connection');
        expect(findButton(harness.root, 'Turn off extension proxy')).to.equal(null);

        currentState = createPopupState();
        await harness.emitStorageChange();
        await flushUi();

        expect(harness.root.textContent).to.include('Routing is active');
        expect(harness.root.textContent).to.not.include('Testing proxy connection');
        expect(findButton(harness.root, 'Turn off extension proxy')).to.exist;
        expect(harness.calls.filter((call) => call.method === 'getPopupState'))
            .to.have.length(2);

      });

  it('refreshes an open popup after automatic proxy-health recovery',
      async () => {

        const failedHealth = {
          status: 'error',
          lastCheckedAt: Date.now() - 1000,
          candidateType: 'torBrowser',
        };
        const healthyHealth = {
          status: 'ok',
          lastCheckedAt: Date.now(),
          candidateType: 'torBrowser',
        };
        let currentState = createPopupState({proxyHealth: failedHealth});
        const harness = createPopupHarness({
          rpcHandler: async (method) => method === 'getPopupState' ?
            currentState : {ok: true},
        });
        harness.start();
        await flushUi();
        expect(harness.root.textContent).to.include(
            'Could not connect to Tor Browser',
        );

        currentState = createPopupState({mode: 'proxy', proxyHealth: healthyHealth});
        await harness.emitStorageChange(
            {proxyHealth: failedHealth},
            {proxyHealth: healthyHealth},
        );
        await flushUi();

        expect(harness.root.textContent).to.include('Check passed');
        expect(harness.root.textContent).to.not.include(
            'Could not connect to Tor Browser',
        );
        expect(harness.calls.filter((call) => call.method === 'getPopupState'))
            .to.have.length(2);

      });

  it('prevents duplicate clear mutations while a clear is pending', async () => {

    const clearRequest = createDeferred();
    const initialState = createPopupState();
    const clearedState = createPopupState({
      proxyApplied: false,
      proxyApplyStatus: 'cleared',
      proxyControl: {
        levelOfControl: 'controllable_by_this_extension',
        canControl: true,
        controlledByThisExtension: false,
        controlsPac: false,
      },
    });
    const harness = createPopupHarness({
      state: initialState,
      rpcHandler: async (method) => {
        if (method === 'getPopupState') {
          return harness.calls.filter((call) => call.method === 'clearProxy').length ?
            clearedState :
            initialState;
        }
        if (method === 'clearProxy') {
          return clearRequest.promise;
        }
        return {ok: true};
      },
    });
    harness.start();
    await flushUi();

    const clearButton = findButton(harness.root, 'Turn off extension proxy');
    const firstClear = clearButton.onclick();
    clearButton.onclick();
    expect(harness.calls.filter((call) => call.method === 'clearProxy'))
        .to.have.length(1);
    expect(harness.root.textContent).to.include('Turning off extension proxy');

    clearRequest.resolve({ok: true, status: 'cleared'});
    await firstClear;
    await flushUi();
    expect(harness.root.textContent).to.include('Routing is turned off');

  });

  it('keeps site changes pending locally and prevents duplicate apply calls',
      async () => {

        const applyRequest = createDeferred();
        const initialState = createPopupState();
        const appliedState = createPopupState({
          mode: 'proxy',
          siteRule: {scope: 'domain', pattern: '*.audit.example'},
        });
        const harness = createPopupHarness({
          state: initialState,
          rpcHandler: async (method) => {
            if (method === 'getPopupState') {
              return initialState;
            }
            if (method === 'applySiteConfiguration') {
              return applyRequest.promise;
            }
            return {ok: true};
          },
        });
        harness.start();
        await flushUi();

        const proxyRadio = getRadios(harness.root, 'site-mode')
            .find((radio) => radio.value === 'proxy');
        proxyRadio.checked = true;
        proxyRadio.onchange();
        expect(harness.calls.map((call) => call.method))
            .to.deep.equal(['getPopupState']);
        expect(harness.root.textContent).to.include('Currently: Auto. Selected: Proxy.');

        const applyButton = findButton(harness.root, 'Apply');
        const firstApply = applyButton.onclick();
        applyButton.onclick();
        expect(harness.calls.filter((call) =>
          call.method === 'applySiteConfiguration',
        )).to.have.length(1);
        expect(harness.root.textContent).to.include('Applying changes');
        expect(findButton(harness.root, 'Apply')).to.equal(null);
        expect(getRadios(harness.root, 'site-mode').every((radio) => radio.disabled))
            .to.equal(true);

        applyRequest.resolve({
          ok: true,
          status: 'applied',
          message: 'Settings applied.',
          popupState: appliedState,
        });
        await firstApply;
        await flushUi();
        expect(getRadios(harness.root, 'site-mode')
            .find((radio) => radio.value === 'proxy').checked).to.equal(true);

      });

  it('preserves the selected site route after a stale apply rejection',
      async () => {

        const initialState = createPopupState();
        const appliedState = createPopupState({
          mode: 'proxy',
          siteRule: {scope: 'domain', pattern: '*.audit.example'},
        });
        let applyCount = 0;
        const harness = createPopupHarness({
          state: initialState,
          rpcHandler: async (method) => {
            if (method === 'getPopupState') {
              return initialState;
            }
            if (method === 'applySiteConfiguration') {
              ++applyCount;
              if (applyCount > 1) {
                return {
                  ok: true,
                  status: 'applied',
                  message: 'Settings applied.',
                  popupState: appliedState,
                };
              }
              return {
                ok: false,
                status: 'stale',
                error: {code: 'PAC_APPLY_STALE'},
                popupState: initialState,
              };
            }
            return {ok: true};
          },
        });
        harness.start();
        await flushUi();
        const proxyRadio = getRadios(harness.root, 'site-mode')
            .find((radio) => radio.value === 'proxy');
        proxyRadio.checked = true;
        proxyRadio.onchange();
        await findButton(harness.root, 'Apply').onclick();
        await flushUi();

        expect(harness.root.textContent)
            .to.include('The proxy state changed during the operation');
        expect(findButton(harness.root, 'Retry')).to.exist;
        expect(getRadios(harness.root, 'site-mode')
            .find((radio) => radio.value === 'proxy').checked).to.equal(true);

        await findButton(harness.root, 'Retry').onclick();
        await flushUi();
        expect(harness.root.textContent)
            .to.not.include('The proxy state changed during the operation');
        expect(harness.root.textContent).to.include('Settings applied');
        expect(findButton(harness.root, 'Retry')).to.equal(null);

      });

  it('renders unsupported tabs without site mutation controls', async () => {

    const harness = createPopupHarness({
      tabUrl: 'chrome://extensions/',
      state: createPopupState({
        host: '',
        controllable: false,
        reason: 'This page cannot be controlled.',
        mode: 'auto',
      }),
    });
    harness.start();
    await flushUi();

    expect(harness.root.textContent).to.include('Site rules unavailable');
    expect(harness.root.textContent)
        .to.include('A site-specific route cannot be set');
    expect(getRadios(harness.root, 'site-mode')).to.have.length(0);

  });

  it('keeps daily details compact, links to Options, and renders no secrets',
      async () => {

        const secret = ['do-not', '-render'].join('');
        const state = createPopupState();
        state.quickProxies.password = secret;
        state.proxyCandidates.credentials = secret;
        const harness = createPopupHarness({state});
        harness.start();
        await flushUi();

        const details = findAll(harness.root, (node) =>
          node.tagName === 'DETAILS' && node.dataset.area === 'details',
        )[0];
        const summary = details.children.find((node) => node.tagName === 'SUMMARY');
        expect(details.open).to.equal(false);
        expect(summary.getAttribute('aria-controls'))
            .to.equal('popup-details-content');
        expect(findAll(details, (node) =>
          node.id === 'popup-details-content',
        )).to.have.length(1);
        expect(harness.root.textContent).to.not.include(secret);
        expect(findAll(harness.root, (node) =>
          ['SELECT'].includes(node.tagName) ||
          node.tagName === 'INPUT' && node.type === 'checkbox',
        )).to.have.length(0);
        expect(findLink(harness.root, 'Routing source settings').href)
            .to.match(/#routing-sources$/);
        expect(findLink(harness.root, 'Configure proxy connections').href)
            .to.match(/#proxy-methods$/);

      });

  it('uses text-only DOM construction for hostile provider and error strings',
      async () => {

        const hostileProvider = '<img src=x onerror=credentialProbe()>Provider';
        const hostileError = '<script>credentialProbe()</script>';
        const state = createPopupState({
          providers: [{
            key: 'custom-safe-id',
            label: hostileProvider,
            description: hostileError,
            type: 'custom',
            readOnly: false,
          }],
          selectedProvider: 'custom-safe-id',
          selectedProviderLabel: hostileProvider,
          mode: 'direct',
        });
        const harness = createPopupHarness({
          state,
          rpcHandler: async (method) => {
            if (method === 'getPopupState') {
              return state;
            }
            if (method === 'applySiteConfiguration') {
              return {
                ok: false,
                status: 'error',
                message: hostileError,
                error: {code: 'POPUP_OPERATION_FAILED'},
                popupState: state,
              };
            }
            return {ok: true};
          },
        });
        harness.start();
        await flushUi();

        expect(harness.root.textContent).to.include(hostileProvider);
        expect(findAll(harness.root, (node) =>
          ['IMG', 'SCRIPT'].includes(node.tagName),
        )).to.have.length(0);

        const hostRadio = getRadios(harness.root, 'site-scope')
            .find((radio) => radio.value === 'host');
        hostRadio.checked = true;
        hostRadio.onchange();
        const apply = findButton(harness.root, 'Apply');
        expect(apply.disabled).to.equal(true);
        const confirm = findAll(harness.root, (node) => node.type === 'checkbox')[0];
        expect(harness.root.textContent).to.include('*.audit.example');
        confirm.checked = true;
        confirm.onchange();
        expect(apply.disabled).to.equal(false);
        await apply.onclick();
        await flushUi();
        expect(harness.root.textContent).to.include('requested change failed');
        expect(harness.root.textContent).to.not.include(hostileError);
        expect(findAll(harness.root, (node) => node.tagName === 'SCRIPT'))
            .to.have.length(0);

      });

  it('shows the original wildcard and directs conflicting edits to Site rules', async () => {

    const state = createPopupState({
      mode: 'direct',
      configuration: pendingConfiguration(),
      siteRule: {mode: 'direct', scope: 'domain', pattern: '*.example', overlap: true},
      savedRoute: {mode: 'proxy', scope: 'host', pattern: 'audit.example'},
    });
    const harness = createPopupHarness({state});
    harness.start();
    await flushUi();
    expect(harness.root.textContent).to.include('*.example');
    expect(harness.root.textContent).to.include(
        translate(CATALOGS.en, 'popupAppliedMode', ['Direct · *.example']),
    );
    expect(harness.root.textContent).to.include('Saved but not applied: Proxy');
    expect(findLink(harness.root, 'Site rules').href).to.match(/#site-rules$/);
    expect(getRadios(harness.root, 'site-mode').every((radio) => radio.disabled)).to.equal(true);

  });

  it('shows the scope when drafting a new rule without selecting a wider scope', async () => {
    const harness = createPopupHarness();
    harness.start();
    await flushUi();
    const mode = (value) => getRadios(harness.root, 'site-mode').find((el) => el.value === value);
    const choose = (value) => {
      const radio = mode(value);
      radio.checked = true;
      radio.onchange();
    };
    choose('proxy');
    const disclosure = findAll(harness.root, (el) => el.className === 'scope-disclosure')[0];
    expect(disclosure.open).to.equal(true);
    const host = getRadios(harness.root, 'site-scope').find((el) => el.value === 'host');
    host.checked = true;
    host.onchange();
    expect(getRadios(harness.root, 'site-scope').find((el) => el.value === 'host').checked)
        .to.equal(true);
    choose('auto');
    expect(getRadios(harness.root, 'site-scope')).to.have.length(0);
    expect(harness.calls.map((call) => call.method)).to.deep.equal(['getPopupState']);
  });

  it('shows the subdomain hint only for a domain and keeps the host-only explanation', async () => {
    for (const language of ['ru', 'en']) {
      const t = (key) => translate(CATALOGS[language], key);
      for (const available of [true, false]) {
        const state = createPopupState({uiLanguage: language});
        state.sitePatterns.wildcardAvailable = available;
        if (!available) state.siteRule = {scope: 'host', pattern: state.host};
        const h = createPopupHarness({state, language});
        h.start();
        await flushUi();
        const choose = (group, value) => {
          const radio = getRadios(h.root, group).find((el) => el.value === value);
          radio.checked = true;
          radio.onchange();
        };
        choose('site-mode', 'proxy');
        const domain = () => getRadios(h.root, 'site-scope').find((el) => el.value === 'domain');
        const help = available ? 'popupDomainScopeSafeHelp' : 'popupHostScopeOnly';
        expect(h.root.textContent).to.include(t(help));
        expect(domain().getAttribute('aria-describedby')).to.equal('popup-scope-help');
        if (available) {
          choose('site-scope', 'host');
          expect(h.root.textContent).not.to.include(t('popupDomainScopeSafeHelp'));
          expect(domain().getAttribute('aria-describedby')).to.equal(null);
          choose('site-scope', 'domain');
          expect(h.root.textContent).to.include(t('popupDomainScopeSafeHelp'));
        } else {
          expect(domain().disabled).to.equal(true);
        }
        expect(h.calls.map((call) => call.method)).to.deep.equal(['getPopupState']);
      }
    }
  });

  it('requires a decision before covering another saved host from Auto', async () => {

    const state = createPopupState();
    state.sitePatterns.domainHasRules = true;
    const harness = createPopupHarness({state});
    harness.start();
    await flushUi();
    const direct = getRadios(harness.root, 'site-mode').find((input) => input.value === 'direct');
    direct.checked = true;
    direct.onchange();
    const apply = findButton(harness.root, 'Apply');
    expect(apply.disabled).to.equal(true);
    apply.onclick();
    expect(harness.calls.length).to.equal(1);
    const host = getRadios(harness.root, 'site-scope').find((input) => input.value === 'host');
    host.checked = true;
    host.onchange();
    expect(findButton(harness.root, 'Apply').disabled).to.equal(false);

  });

  it('renders natural Russian status copy without English popup fallbacks',
      async () => {

        const harness = createPopupHarness({
          language: 'ru',
          state: createPopupState({uiLanguage: 'ru'}),
        });
        harness.start();
        await flushUi();

        expect(harness.root.textContent).to.include('Маршрутизация включена');
        expect(harness.root.textContent).to.include('Этот сайт');
        expect(harness.root.textContent).not.to.include('Проверка пройдена');
        expect(harness.root.textContent).to.not.include('Routing is active');

        const setup = createPopupHarness({
          language: 'ru',
          state: createPopupState({
            uiLanguage: 'ru',
            selectedProvider: '',
            selectedProviderLabel: '',
            proxyApplied: false,
            proxyApplyStatus: 'idle',
            proxyControl: {
              levelOfControl: 'controllable_by_this_extension',
              canControl: true,
              controlledByThisExtension: false,
              controlsPac: false,
            },
          }),
        });
        setup.start();
        await flushUi();
        expect(setup.root.textContent).to.include('Требуется настройка');
        expect(findButton(setup.root, 'Настроить расширение')).to.exist;
        expect(setup.root.textContent).not.to.include('Set up extension');

      });

  it('keeps popup localization keys complete and aligned', () => {

    const popupKeys = Array.from(
        POPUP_SOURCE.matchAll(/'(popup[A-Z][A-Za-z0-9]+)'/g),
        (match) => match[1],
    );
    const missing = Array.from(new Set(popupKeys)).filter((key) =>
      !CATALOGS.en[key] || !CATALOGS.ru[key],
    );
    const parity = Array.from(new Set([
      ...Object.keys(CATALOGS.en),
      ...Object.keys(CATALOGS.ru),
    ])).filter((key) => !CATALOGS.en[key] || !CATALOGS.ru[key]);
    const placeholderMismatches = Object.keys(CATALOGS.en)
        .filter((key) => CATALOGS.ru[key])
        .filter((key) => JSON.stringify(
            Object.keys(CATALOGS.en[key].placeholders || {}).sort(),
        ) !== JSON.stringify(
            Object.keys(CATALOGS.ru[key].placeholders || {}).sort(),
        ));

    expect(missing).to.deep.equal([]);
    expect(parity).to.deep.equal([]);
    expect(placeholderMismatches).to.deep.equal([]);

  });

  it('exposes only the safe proxy-control summary in popup RPC state',
      async () => {

        const runtime = await createRuntimeHarness();
        const popup = await runtime.callRpc('getPopupState', {
          tabUrl: 'https://audit.example/',
        });

        expect(popup.proxyControl).to.have.keys([
          'levelOfControl',
          'canControl',
          'controlledByThisExtension',
          'controlsPac',
          'checkedAt',
        ]);
        expect(popup.proxyControl).to.not.have.property('rawValue');
        expect(popup.proxyControl).to.not.have.property('error');

      });

});
