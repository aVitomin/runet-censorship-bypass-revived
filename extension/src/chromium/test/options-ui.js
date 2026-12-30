'use strict';


const {expect} = require('chai');
const Fs = require('fs');
const Path = require('path');
const Vm = require('vm');

const CHROMIUM_DIRECTORY = Path.resolve(__dirname, '..');
const OPTIONS_SOURCE = Fs.readFileSync(
    Path.join(CHROMIUM_DIRECTORY, 'pages', 'options', 'index.js'),
    'utf8',
);
const OPTIONS_HTML = Fs.readFileSync(
    Path.join(CHROMIUM_DIRECTORY, 'pages', 'options', 'index.html'),
    'utf8',
);
const OPTIONS_CSS = Fs.readFileSync(
    Path.join(CHROMIUM_DIRECTORY, 'pages', 'options', 'options.css'),
    'utf8',
);
const POPUP_CSS = Fs.readFileSync(
    Path.join(CHROMIUM_DIRECTORY, 'pages', 'popup', 'popup.css'),
    'utf8',
);
const UI_TOKENS = Fs.readFileSync(
    Path.join(CHROMIUM_DIRECTORY, '..', 'shared', 'ui-theme.css'),
    'utf8',
) + Fs.readFileSync(
    Path.join(CHROMIUM_DIRECTORY, 'pages', 'shared', 'ui-tokens.css'),
    'utf8',
);
const CATALOGS = Object.fromEntries(['en', 'ru'].map((language) => [
  language,
  JSON.parse(Fs.readFileSync(
      Path.join(
          CHROMIUM_DIRECTORY,
          '_locales',
          language,
          'messages.json',
      ),
      'utf8',
  )),
]));

function getCssColorToken(source, name) {

  const match = source.match(new RegExp(
      `${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*:\\s*(#[0-9a-f]{6})`,
      'i',
  ));
  return match && match[1];

}

function getRelativeLuminance(hexColor) {

  const channels = hexColor.slice(1).match(/../g).map((value) =>
    Number.parseInt(value, 16) / 255,
  ).map((value) => value <= 0.04045 ?
    value / 12.92 :
    ((value + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * channels[0] + 0.7152 * channels[1] +
    0.0722 * channels[2];

}

function getContrastRatio(firstColor, secondColor) {

  const first = getRelativeLuminance(firstColor);
  const second = getRelativeLuminance(secondColor);
  return (Math.max(first, second) + 0.05) /
    (Math.min(first, second) + 0.05);

}

class FakeClassList {

  constructor(node) {

    this.node = node;

  }

  add(...classes) {

    const values = new Set(
        this.node.className.split(/\s+/g).filter(Boolean),
    );
    classes.forEach((value) => values.add(value));
    this.node.className = Array.from(values).join(' ');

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
    this.listeners = {};
    this._textValue = textValue;
    this.textContentWrites = 0;
    this.id = '';
    this.name = '';
    this.type = '';
    this.value = '';
    this.checked = false;
    this.disabled = false;
    this.hidden = false;
    this.open = false;
    this.required = false;
    this.href = '';
    this.title = '';
    this.placeholder = '';
    this.autocomplete = '';
    this.onclick = null;
    this.onchange = null;
    this.onsubmit = null;

  }

  get nextSibling() {

    if (!this.parentNode) return null;
    const siblings = this.parentNode.childNodes;
    return siblings[siblings.indexOf(this) + 1] || null;

  }

  get textContent() {

    if (this.tagName === '#TEXT') {
      return this._textValue || '';
    }
    return (this._textValue || '') +
      this.childNodes.map((node) => node.textContent).join('');

  }

  set textContent(value) {

    this.textContentWrites += 1;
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

  insertBefore(node, reference) {

    if (node.parentNode) {
      node.parentNode.removeChild(node);
    }
    const index = this.childNodes.indexOf(reference);
    node.parentNode = this;
    if (index < 0) {
      this.childNodes.push(node);
    } else {
      this.childNodes.splice(index, 0, node);
    }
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

  removeAttribute(name) {

    delete this.attributes[name];

  }

  addEventListener(type, listener) {

    this.listeners[type] = this.listeners[type] || [];
    this.listeners[type].push(listener);

  }

  dispatch(type) {

    const event = {
      type,
      target: this,
      currentTarget: this,
      preventDefault() {},
    };
    (this.listeners[type] || []).forEach((listener) => listener(event));
    const property = `on${type}`;
    if (typeof this[property] === 'function') {
      this[property](event);
    }
    if (this.parentNode) {
      this.parentNode.dispatchFromChild(type, this);
    }

  }

  dispatchFromChild(type, target) {

    const event = {
      type,
      target,
      currentTarget: this,
      preventDefault() {},
    };
    (this.listeners[type] || []).forEach((listener) => listener(event));
    if (this.parentNode) {
      this.parentNode.dispatchFromChild(type, target);
    }

  }

  focus() {

    this.ownerDocument.activeElement = this;

  }

  contains(target) {

    return target === this || this.childNodes.some((node) =>
      node.contains && node.contains(target),
    );

  }

  closest(selector) {

    let node = this;
    while (node) {
      if (matchesSelector(node, selector)) {
        return node;
      }
      node = node.parentNode;
    }
    return null;

  }

  querySelectorAll(selector) {

    return findAll(this, (node) => matchesSelector(node, selector));

  }

  querySelector(selector) {

    return this.querySelectorAll(selector)[0] || null;

  }

}

function findAll(root, predicate) {

  const result = [];
  root.childNodes.forEach((child) => {
    if (predicate(child)) {
      result.push(child);
    }
    result.push(...findAll(child, predicate));
  });
  return result;

}

function matchesSimple(node, selector) {

  if (!node || node.tagName === '#TEXT') {
    return false;
  }
  let token = selector.trim();
  const attributes = [];
  token = token.replace(/\[([^\]=]+)(?:="([^"]*)")?\]/g,
      (match, name, value) => {
        attributes.push({name, value});
        return '';
      });
  const idMatch = token.match(/#([a-z0-9_-]+)/i);
  if (idMatch && node.id !== idMatch[1]) {
    return false;
  }
  token = token.replace(/#[a-z0-9_-]+/ig, '');
  const classes = Array.from(token.matchAll(/\.([a-z0-9_-]+)/ig))
      .map((match) => match[1]);
  if (classes.some((className) => !node.classList.contains(className))) {
    return false;
  }
  token = token.replace(/\.[a-z0-9_-]+/ig, '');
  if (token && node.tagName !== token.toUpperCase()) {
    return false;
  }
  return attributes.every(({name, value}) => {
    let actual;
    if (name.startsWith('data-')) {
      const key = name.slice(5).replace(/-([a-z])/g, (match, letter) =>
        letter.toUpperCase(),
      );
      actual = node.dataset[key];
    } else if (['id', 'name', 'type'].includes(name)) {
      actual = node[name];
    } else {
      actual = node.getAttribute(name);
    }
    return value === undefined ? actual !== undefined && actual !== null :
      String(actual) === value;
  });

}

function matchesSelector(node, selector) {

  return selector.split(',').some((part) => {
    const tokens = part.trim().split(/\s+/g);
    if (!matchesSimple(node, tokens[tokens.length - 1])) {
      return false;
    }
    let ancestor = node.parentNode;
    for (let index = tokens.length - 2; index >= 0; --index) {
      while (ancestor && !matchesSimple(ancestor, tokens[index])) {
        ancestor = ancestor.parentNode;
      }
      if (!ancestor) {
        return false;
      }
      ancestor = ancestor.parentNode;
    }
    return true;
  });

}

function createDocument() {

  const listeners = {};
  const document = {
    activeElement: null,
    title: '',
    visibilityState: 'visible',
    documentElement: {lang: ''},
    addEventListener(type, listener) {

      listeners[type] = listeners[type] || [];
      listeners[type].push(listener);

    },
    createElement(tagName) {

      return new FakeNode(tagName, document);

    },
    createTextNode(value) {

      return new FakeNode('#text', document, String(value));

    },
    getElementById(id) {

      return id === 'app-root' ? document.root : null;

    },
    dispatch(type, event = {}) {

      return (listeners[type] || []).map((listener) => listener(event));

    },
    listenerCount(type) {

      return (listeners[type] || []).length;

    },
  };
  document.root = new FakeNode('main', document);
  document.root.id = 'app-root';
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

function createSnapshot(patch = {}) {

  const now = Date.now();
  const pacMods = {
    credentialRevision: 4,
    exceptions: [{
      pattern: 'proxy.example',
      action: 'PROXY',
      enabled: true,
      note: 'Main rule',
    }],
    rules: [],
    whitelist: [],
    usePacScriptProxies: true,
    ownProxiesOnlyForOwnSites: true,
    localTor: {
      enabled: true,
      type: 'SOCKS5',
      host: '127.0.0.1',
      port: 9050,
      useForOnion: true,
      useAsDirectReplacement: false,
    },
    torBrowser: {
      enabled: false,
      type: 'SOCKS5',
      host: '127.0.0.1',
      port: 9150,
      useForOnion: true,
      useAsDirectReplacement: false,
    },
    warp: {
      enabled: false,
      proxyString: 'SOCKS5 127.0.0.1:40000',
      useAsDirectReplacement: false,
    },
    ownProxies: [],
    replaceDirectWithProxy: false,
    noDirect: false,
  };
  const base = {
    status: 'ready',
    providers: [{
      key: 'Антизапрет',
      label: 'Antizapret',
      description: '',
      urls: ['https://example.test/proxy.pac'],
      enabled: true,
      type: 'builtIn',
    }],
    state: {
      savedRevision: 4,
      uiLanguage: 'en',
      currentPacProviderKey: 'Антизапрет',
      pacMods,
      notificationPrefs: {
        pacError: true,
        extError: true,
        noControl: true,
      },
      pacDownload: {status: 'success'},
      pacCache: {rawPacSha256: 'hidden'},
      pacCook: {status: 'success'},
      cookedPacCache: {cookedPacSha256: 'hidden'},
      proxyApply: {status: 'applied', providerKey: 'Антизапрет', cookedPacSha256: 'hidden'},
      proxyControl: {
        levelOfControl: 'controlled_by_this_extension',
        canControl: true,
        controlledByThisExtension: true,
        rawValue: {mode: 'pac_script'},
      },
    },
    proxy: {
      proxyApply: {status: 'applied'},
      proxyControl: {
        levelOfControl: 'controlled_by_this_extension',
        canControl: true,
        controlledByThisExtension: true,
        rawValue: {mode: 'pac_script'},
      },
      stale: {cookedPac: {stale: false, reasons: []}},
    },
    stale: {cookedPac: {stale: false, reasons: []}},
    reliability: {
      autoUpdate: {
        enabled: true,
        lastSuccessfulUpdateAt: now - 1000,
        nextUpdateAt: now + 1000,
      },
      proxyHealth: {
        status: 'ok',
        lastCheckedAt: now - 500,
        candidateType: 'localTor',
      },
    },
    periodicUpdate: {
      periodicUpdate: {status: 'scheduled', nextRunAt: now + 1000},
    },
  };
  return Object.assign(base, patch);

}

function createInitialSetupSnapshot() {

  const snapshot = createSnapshot();
  snapshot.providers = [{
    key: 'Антизапрет',
    label: 'Antizapret',
    description: '',
    urls: ['https://example.test/antizapret.pac'],
    enabled: true,
    type: 'builtIn',
  }, {
    key: 'Антицензорити',
    label: 'Anticensority',
    description: '',
    urls: ['https://example.test/anticensority.pac'],
    enabled: true,
    type: 'builtIn',
  }, {
    key: 'onlyOwnSites',
    label: 'Only own sites and only own proxies',
    description: '',
    urls: ['data:application/x-ns-proxy-autoconfig,DIRECT'],
    enabled: true,
    type: 'builtIn',
  }];
  snapshot.state.currentPacProviderKey = null;
  // A fresh install has no explicit Proxy rule from the active fixture.
  snapshot.state.pacMods.exceptions = [];
  snapshot.state.pacMods.localTor.enabled = false;
  snapshot.state.proxyApply = {
    status: 'idle',
    providerKey: null,
    cookedPacSha256: null,
    appliedAt: null,
    clearedAt: null,
    error: null,
  };
  snapshot.state.proxyControl = {
    levelOfControl: 'controllable_by_this_extension',
    canControl: true,
    controlledByThisExtension: false,
    rawValue: {mode: 'system'},
  };
  snapshot.proxy.proxyApply = snapshot.state.proxyApply;
  snapshot.proxy.proxyControl = snapshot.state.proxyControl;
  snapshot.proxy.stale = {cookedPac: {stale: false, reasons: []}};
  snapshot.stale = snapshot.proxy.stale;
  snapshot.reliability.proxyHealth = {status: 'unknown'};
  return snapshot;

}

function deferred() {

  let resolve;
  let reject;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return {promise, resolve, reject};

}

async function flush() {

  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));

}

async function createHarness(options = {}) {

  const document = createDocument();
  const calls = [];
  const windowListeners = {};
  const storageListeners = [];
  const proxyListeners = [];
  let activeLanguage = options.language || 'en';
  let snapshot = options.snapshot || createSnapshot();
  const handler = options.rpcHandler || (async (method) => {
    if (method === 'getState') {
      return snapshot;
    }
    return {ok: true};
  });
  const location = {
    hash: options.hash || '',
    reloadCalls: 0,
    reload() {

      this.reloadCalls += 1;

    },
  };
  const context = Vm.createContext({
    URL,
    chrome: {
      runtime: {
        getManifest() {

          return {version: '0.0.3.0', version_name: '0.0.3.00'};

        },
      },
      i18n: {
        getMessage(key, substitutions) {

          return translate(CATALOGS[activeLanguage], key, substitutions);

        },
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
    },
    console: {error() {}, warn() {}},
    document,
    location,
    setTimeout,
  });
  context.window = context;
  context.mv3WarpProxy = require('../pages/shared/warp-proxy');
  context.rucbRoutingDataStatus = require('../../shared/routing-data-status');
  context.rcbSiteRuleList = require('../../shared/site-rule-list');
  context.rcbRulePolicy = require('../../shared/rule-policy');
  context.rcbProfileEditor = require('../../shared/profile-editor');
  context.rucbAntizapretPac = require('../../shared/antizapret-pac');
  context.rucbConfigurationTransfer = require('../../shared/configuration-transfer');
  context.rucbConfigurationTransferUi = require('../../shared/configuration-transfer-ui');
  context.window.location = location;
  context.window.confirm = options.confirm || (() => true);
  context.window.addEventListener = (type, listener) => {
    windowListeners[type] = windowListeners[type] || [];
    windowListeners[type].push(listener);
  };
  context.window.dispatch = (type, event = {}) =>
    (windowListeners[type] || []).map((listener) => listener(event));
  context.mv3Rpc = {
    async callBackground(method, params) {

      calls.push({method, params});
      const result = await handler(method, params, calls);
      if (method === 'getState' && !result.configuration) {
        const active = result.proxy.proxyControl.controlledByThisExtension === true;
        const activeSource = active ? result.state.proxyApply.providerKey : null;
        return Object.assign({}, result, {activeSource, configuration: {
          savedRevision: result.state.savedRevision, effectiveId: active ? 'generation-a' : null,
          active, pending: active && result.stale.cookedPac.stale, blocked: false,
          applying: false, pendingCategories: [],
        }});
      }
      return result;

    },
  };
  context.mv3I18n = {
    async init(language) {

      activeLanguage = language === 'ru' ? 'ru' :
        language === 'en' ? 'en' : activeLanguage;
      document.documentElement.lang = activeLanguage;

    },
    t(key, substitutions) {

      return translate(CATALOGS[activeLanguage], key, substitutions);

    },
  };
  Vm.runInContext(OPTIONS_SOURCE, context, {filename: 'options/index.js'});
  await flush();
  return {
    calls,
    context,
    document,
    location,
    root: document.root,
    setSnapshot(value) {

      snapshot = value;

    },
    dispatchStorageChange(changes = {mv3State: {newValue: {}}}) {

      storageListeners.forEach((listener) => listener(changes, 'local'));

    },
    dispatchProxyChange(details = {}) {

      proxyListeners.forEach((listener) => listener(details));

    },
    listenerCounts: {
      storage: storageListeners.length,
      proxy: proxyListeners.length,
    },
  };

}

function findButton(root, text) {

  return root.querySelectorAll('button').find((button) =>
    button.textContent === text,
  );

}

function getInput(root, name) {

  return root.querySelector(`[name="${name}"]`);

}

function getSection(root, id) {

  return root.querySelector(`[data-options-section="${id}"]`);

}

describe('Chromium options UI', function() {

  it('distinguishes the live routing source from a saved choice across draft refreshes', async function() {
    for (const language of ['ru', 'en']) {
      const t = (key) => translate(CATALOGS[language], key);
      const snapshot = createSnapshot();
      snapshot.state.uiLanguage = language;
      snapshot.providers = createInitialSetupSnapshot().providers;
      snapshot.activeSource = 'Антизапрет';
      snapshot.configuration = {active: true, effectiveId: 'generation-a', blocked: false,
        savedRevision: 4, pending: false, pendingCategories: []};
      const h = await createHarness({snapshot, language});
      const summary = () => h.root.querySelector('#overview-summary').textContent;
      expect(summary()).to.include(t('optionsActiveRoutingSource') + 'Antizapret');
      expect(summary()).not.to.include(t('optionsPendingRoutingSource'));
      const form = h.root.querySelector('form[data-draft-key="proxy-methods"]');
      const host = getInput(form, 'localTor.host');
      host.value = 'draft.example';
      host.dispatch('input');
      snapshot.configuration.pending = true;
      snapshot.state.currentPacProviderKey = 'Антицензорити';
      h.dispatchStorageChange();
      await flush();
      expect(summary()).to.include(t('optionsActiveRoutingSource') + 'Antizapret');
      expect(summary()).to.include(t('optionsPendingRoutingSource') + 'Anticensority');
      expect(host.value).to.equal('draft.example');
      Object.assign(snapshot.configuration, {active: false, blocked: true});
      h.dispatchProxyChange();
      await flush();
      expect(summary()).not.to.include(t('optionsActiveRoutingSource'));
      expect(summary()).to.include(t('optionsSavedRoutingSource') + 'Anticensority');
      expect(summary()).not.to.include('draft.example');
      expect(h.calls.every((call) => call.method === 'getState')).to.equal(true);
    }
  });

  it('shows both definitions after renaming or editing the active custom source', async function() {
    const snapshot = createSnapshot();
    const key = 'custom:edited';
    snapshot.providers.push({key, label: 'New label', enabled: true, type: 'custom', urlCount: 1});
    snapshot.activeSource = snapshot.state.currentPacProviderKey = key;
    snapshot.activeCustomSource = {label: 'Old label', addressesChanged: true, renamed: true};
    snapshot.configuration = {active: true, effectiveId: 'generation-a', blocked: false,
      savedRevision: 4, pending: true, pendingCategories: []};
    const h = await createHarness({snapshot});
    const summary = () => h.root.querySelector('#overview-summary').textContent;
    expect(summary()).to.include('Active nowOld label');
    expect(summary()).to.include('Saved but not appliedNew label (addresses changed)');
    snapshot.activeCustomSource = {label: 'New label', renamed: false, addressesChanged: true};
    h.dispatchStorageChange();
    await flush();
    expect(summary()).to.include('Saved but not appliedNew label (addresses changed)');
    snapshot.activeCustomSource.addressesChanged = false;
    h.dispatchStorageChange();
    await flush();
    expect(summary()).not.to.include('Saved but not applied');
  });

  it('does not attribute a completed or failed rules lookup to a new source', async function() {
    for (const ok of [false, true]) {
      const snapshot = createSnapshot();
      snapshot.providers = createInitialSetupSnapshot().providers;
      snapshot.activeSource = 'Антизапрет';
      snapshot.configuration = {active: true, effectiveId: 'a', pending: false, blocked: false};
      const h = await createHarness({snapshot, hash: '#maintenance', rpcHandler(method) {
        if (method === 'getState') return snapshot;
        if (method === 'runPeriodicUpdateNow') {
          snapshot.activeSource = snapshot.state.currentPacProviderKey = 'Антицензорити';
          snapshot.configuration.effectiveId = 'b';
          return {ok, status: ok ? 'success' : 'error', providerKey: 'Антизапрет',
            error: ok ? null : {code: 'PAC_TIMEOUT'}};
        }
        throw new Error(method);
      }});
      await findButton(h.root, 'Update routing rules').onclick();
      const banner = h.root.querySelector('#options-message');
      expect(banner.textContent).to.include(CATALOGS.en.providerTargetChanged.message);
      expect(findButton(banner, 'Retry')).not.to.exist;
      expect(h.root.querySelector('#provider-data-status').textContent).not.to.include('timed out');
    }
  });

  it('pins maintenance and Retry to the rendered address even if the source key stays the same', async function() {
    for (const change of ['rename', 'replace']) {
      const first = 'a'.repeat(64);
      const second = 'b'.repeat(64);
      const key = 'custom:edited';
      let snapshot = createSnapshot();
      snapshot.providers.push({key, label: 'Original', enabled: true, type: 'custom', urlCount: 1});
      snapshot.activeSource = snapshot.state.currentPacProviderKey = key;
      snapshot.sourceId = first;
      snapshot.activeCustomSource = {label: 'Original', addressesChanged: false, renamed: false};
      snapshot.configuration = {active: true, effectiveId: 'generation-a', blocked: false,
        savedRevision: 4, pending: false, pendingCategories: []};
      const requests = [];
      const h = await createHarness({snapshot, hash: '#maintenance', rpcHandler(method, params) {
        if (method === 'getState') return snapshot;
        if (method === 'runPeriodicUpdateNow') {
          requests.push(params);
          snapshot = JSON.parse(JSON.stringify(snapshot));
          snapshot.activeCustomSource.label = 'Replacement';
          snapshot.sourceId = change === 'replace' ? second : first;
          snapshot.periodicUpdate.periodicUpdate = {status: 'error', lastFailureCode: 'PAC_TIMEOUT',
            lastResult: {providerKey: key, sourceId: first}};
          return {ok: false, status: 'error', providerKey: key, error: {code: 'PAC_TIMEOUT'}};
        }
        throw new Error(method);
      }});
      await findButton(h.root, 'Update routing rules').onclick();
      const banner = h.root.querySelector('#options-message');
      const retry = findButton(banner, 'Retry');
      expect(requests[0]).to.deep.equal({applyIfSafe: true, expectedSourceId: first});
      if (change === 'replace') {
        expect(banner.textContent).to.include(CATALOGS.en.providerTargetChanged.message);
        expect(retry).not.to.exist;
        expect(h.root.querySelector('#provider-data-status').textContent).not.to.include('timed out');
      } else {
        expect(retry).to.exist;
        await retry.onclick();
        expect(requests[1]).to.deep.equal(requests[0]);
      }
    }
  });

  it('keeps Advanced downloads and source checks bound to Saved, including Retry', async function() {
    const snapshot = createSnapshot();
    snapshot.sourceId = 'active';
    snapshot.savedSourceId = 'original';
    const sent = [];
    const h = await createHarness({snapshot, hash: '#advanced', rpcHandler(method, params) {
      if (method === 'getState') return snapshot;
      sent.push({method, params});
      if (method === 'checkRoutingSource') return {code: 'changed'};
      if (method === 'downloadPac') {
        return {ok: false, error: {code: 'PAC_TIMEOUT'}};
      }
      throw new Error(method);
    }});
    const download = findButton(h.root, CATALOGS.en.optionsDownloadPac.message);
    await download.onclick();
    const banner = h.root.querySelector('#options-message');
    const retry = findButton(banner, 'Retry');
    expect(retry).to.exist;
    expect(sent[0].params).to.deep.equal({expectedSourceId: 'original'});
    snapshot.savedSourceId = 'replacement';
    h.dispatchStorageChange();
    await flush();
    await retry.onclick();
    expect(sent).to.have.length(1);
    expect(h.root.querySelector('#options-message').textContent)
        .to.include(CATALOGS.en.providerTargetChanged.message);
    expect(findButton(h.root.querySelector('#options-message'), 'Retry')).not.to.exist;
    const sources = getSection(h.root, 'routing-sources');
    await findButton(sources, CATALOGS.en.sourceCheckButton.message).onclick();
    expect(sent[1].params.expectedSourceId).to.equal('replacement');
    expect(sources.textContent).to.include(CATALOGS.en.providerTargetChanged.message);
  });

  it('keeps an unreadable rules result unconfirmed until a new snapshot arrives', async function() {
    const snapshot = createSnapshot();
    let interrupted = false;
    const h = await createHarness({snapshot, hash: '#maintenance', rpcHandler(method) {
      if (method === 'getState' && !interrupted) return snapshot;
      if (method === 'runPeriodicUpdateNow') {
        interrupted = true;
        return {ok: true, status: 'success', providerKey: 'Антизапрет'};
      }
      throw new Error('test interruption');
    }});
    await findButton(h.root, 'Update routing rules').onclick();
    const banner = () => h.root.querySelector('#options-message');
    expect(banner().textContent).to.include(CATALOGS.en.optionsRefreshFailedDraftsKept.message);
    expect(h.root.querySelector('#overview-summary').textContent).not.to.include('Active now');
    interrupted = false;
    await findButton(banner(), 'Retry').onclick();
    expect(h.root.querySelector('#overview-summary').textContent).to.include('Active now');
    expect(banner().textContent).not.to.include(CATALOGS.en.optionsRefreshFailedDraftsKept.message);
    expect(h.calls.filter((call) => call.method === 'runPeriodicUpdateNow')).to.have.length(1);
  });

  it('keeps proxy Save separate and offers only the next available routing action', async function() {
    for (const language of ['ru', 'en']) {
      const t = (key) => translate(CATALOGS[language], key);
      for (const mode of ['unselected', 'selected', 'external', 'pending']) {
        const snapshot = mode === 'pending' ? createSnapshot() : createInitialSetupSnapshot();
        snapshot.state.uiLanguage = language;
        if (mode === 'selected') snapshot.state.currentPacProviderKey = 'Антизапрет';
        if (mode === 'external') {
          snapshot.proxy.proxyControl = {canControl: false, controlledByThisExtension: false,
            levelOfControl: 'controlled_by_other_extensions'};
        }
        const h = await createHarness({snapshot, language, hash: '#proxy-methods', rpcHandler(method, params) {
          if (method === 'getState') return snapshot;
          if (method === 'setPacMods') {
            snapshot.state.pacMods = params.pacMods;
            snapshot.state.savedRevision++;
            if (mode === 'pending') snapshot.stale.cookedPac.stale = true;
            return {ok: true};
          }
          throw new Error(method);
        }});
        const form = getSection(h.root, 'proxy-methods');
        const field = getInput(form, 'torBrowser.enabled');
        field.checked = true;
        field.dispatch('change');
        await findButton(form, t('optionsSaveProxySettings')).onclick();
        const bar = h.root.querySelector('#global-action-bar');
        const next = {unselected: 'optionsGoToRoutingSources', external: 'optionsCheckAgain',
          selected: 'unifiedApplyOn', pending: 'unifiedApply'}[mode];
        expect(findButton(bar, t(next)), mode).to.exist;
        expect(h.root.querySelector('#options-message').textContent).not.to.include(t('unifiedApply'));
        expect(h.calls.map((call) => call.method)).to.deep.equal(['getState', 'setPacMods', 'getState']);
      }
    }
  });

  it('puts the only action bar by the selected built-in source, preserving radio focus and draft guards',
      async function() {
        const snapshot = createInitialSetupSnapshot();
        const h = await createHarness({snapshot, hash: '#routing-sources', rpcHandler(method, params) {
          if (method === 'getState') return snapshot;
          if (method === 'setCurrentPacProvider') {
            snapshot.state.currentPacProviderKey = params.providerKey;
            snapshot.state.savedRevision++;
            return {ok: true};
          }
          throw new Error(method);
        }});
        const radio = () => h.root.querySelectorAll('input[name="automatic-routing-source"]')[1];
        radio().focus();
        radio().checked = true;
        radio().dispatch('change');
        await flush();
        const bar = h.root.querySelector('#global-action-bar');
        expect(h.document.activeElement === radio()).to.equal(true);
        const group = radio().parentNode.parentNode;
        expect(group.childNodes.indexOf(bar))
            .to.equal(group.childNodes.indexOf(radio().parentNode) + 1);
        expect(findButton(bar, 'Apply and turn on')).to.exist;
        h.location.hash = '#proxy-methods';
        h.context.window.dispatch('hashchange');
        expect(h.root.querySelectorAll('#global-action-bar')).to.have.length(1);
        expect(getSection(h.root, 'routing-sources').contains(bar)).to.equal(false);
        const host = getInput(h.root, 'localTor.host');
        host.value = 'changed.example';
        host.dispatch('input');
        expect(findButton(bar, 'Apply').disabled).to.equal(true);
        expect(h.calls.some((c) => c.method === 'applySavedConfiguration')).to.equal(false);
      });

  it('shows Antifilter consent for the source, explicit link and existing consent only', async function() {
    const snapshot = createInitialSetupSnapshot();
    snapshot.providers.push({key: 'antifilter', label: 'Antifilter', type: 'builtIn'});
    const h = await createHarness({snapshot, hash: '#proxy-methods'});
    const field = () => h.root.querySelector('#proxy-source-consent');
    expect(field().parentNode.hidden).to.equal(true);
    h.location.hash = '#proxy-source-consent';
    h.context.window.dispatch('hashchange');
    expect(field().parentNode.hidden).to.equal(false);
    expect(h.document.activeElement === field()).to.equal(true);
    h.location.hash = '#proxy-methods';
    h.context.window.dispatch('hashchange');
    expect(field().parentNode.hidden).to.equal(true);
    snapshot.state.currentPacProviderKey = 'antifilter';
    h.dispatchStorageChange();
    await flush();
    expect(field().parentNode.hidden).to.equal(false);
    snapshot.state.currentPacProviderKey = 'onlyOwnSites';
    snapshot.state.pacMods.useProxyRulesForAntifilter = true;
    h.dispatchStorageChange();
    await flush();
    expect(field().parentNode.hidden).to.equal(false);
    expect(field().checked).to.equal(true);
    expect(h.calls.every((call) => call.method === 'getState')).to.equal(true);
  });

  it('keeps the Rulist opt-in independent of proxy consent and reachable for revocation', async function() {
    const snapshot = createInitialSetupSnapshot();
    snapshot.providers.push({key: 'antifilter', label: 'Antifilter', type: 'builtIn', enabled: true});
    snapshot.state.currentPacProviderKey = 'antifilter';
    snapshot.state.pacMods.useProxyRulesForAntifilter = true;
    const h = await createHarness({snapshot, hash: '#routing-sources'});
    const reserve = () => h.root.querySelector('#proxy-rulist');
    expect(reserve().checked).to.equal(false);
    findButton(h.root, 'Rulist backup').onclick();
    expect(h.document.activeElement === reserve()).to.equal(true);
    expect(reserve().parentNode.hidden).to.equal(false);
    snapshot.state.currentPacProviderKey = 'onlyOwnSites';
    snapshot.state.pacMods.useRulistFallback = true;
    h.dispatchStorageChange();
    await flush();
    h.location.hash = '#proxy-methods';
    h.context.window.dispatch('hashchange');
    expect(reserve().checked).to.equal(true);
    expect(reserve().parentNode.hidden).to.equal(false);
    expect(h.calls.every((call) => call.method === 'getState')).to.equal(true);
  });

  it('offers setup for an enabled Proxy rule without a connection, never for Direct alone', async function() {
    for (const bucket of ['rules', 'exceptions']) {
      const snapshot = createInitialSetupSnapshot();
      snapshot.state.currentPacProviderKey = 'onlyOwnSites';
      const mods = snapshot.state.pacMods;
      mods.exceptions = [{pattern: 'keep.example', action: 'DIRECT', enabled: true}];
      const rule = {pattern: 'one.example', action: 'PROXY', enabled: true};
      mods[bucket].push(rule);
      const h = await createHarness({snapshot});
      const card = () => h.root.querySelector('#initial-setup-card');
      expect(findButton(card(), 'Apply')).not.to.exist;
      const link = findButton(card(), 'Set up a connection');
      expect(link).to.exist;
      expect(findButton(card(), 'Configure proxy connections')).not.to.exist;
      rule.enabled = false;
      h.dispatchStorageChange();
      await flush();
      expect(findButton(card(), 'Apply')).to.exist;
      rule.enabled = true;
      mods.torBrowser.enabled = true;
      mods.torBrowser.useForProxyRules = true;
      h.dispatchStorageChange();
      await flush();
      expect(findButton(card(), 'Apply')).to.exist;
      expect(h.calls.every((call) => call.method === 'getState')).to.equal(true);
    }
  });

  it('offers a connection before a doomed Apply without replacing Turn off', async function() {
    const snapshot = createSnapshot();
    snapshot.state.pacMods.localTor.enabled = false;
    snapshot.stale.cookedPac.stale = true;
    const h = await createHarness({snapshot, hash: '#site-rules'});
    const bar = h.root.querySelector('#global-action-bar');
    expect(findButton(bar, 'Apply')).not.to.exist;
    expect(findButton(bar, 'Turn off extension proxy')).to.exist;
    findButton(bar, 'Set up a connection').onclick();
    const section = getSection(h.root, 'proxy-methods');
    expect(section.hidden).to.equal(false);
    expect(findButton(section, translate(CATALOGS.en, 'profilesView'))).not.to.exist;
    findButton(section, 'Add custom proxy server').onclick();
    expect(h.document.activeElement.name).to.equal('proxy.host');
    expect(h.calls.map((call) => call.method)).to.deep.equal(['getState']);
  });

  it('uses the setup prerequisite for a saved list source outside the wizard and preserves Turn off', async function() {
    for (const key of ['antifilter', 'antizapret-local']) {
      const snapshot = createSnapshot();
      snapshot.providers.push({key, label: key, type: 'builtIn', enabled: true});
      snapshot.state.currentPacProviderKey = key;
      snapshot.state.pacMods.localTor.enabled = false;
      snapshot.stale.cookedPac.stale = true;
      const h = await createHarness({snapshot, hash: '#routing-sources'});
      const bar = h.root.querySelector('#global-action-bar');
      expect(findButton(bar, 'Apply')).not.to.exist;
      expect(findButton(bar, 'Turn off extension proxy')).to.exist;
      findButton(bar, 'Configure proxy connections').onclick();
      expect(getSection(h.root, 'proxy-methods').hidden).to.equal(false);
      expect(h.calls.map((call) => call.method)).to.deep.equal(['getState']);
      snapshot.state.pacMods.localTor.enabled = true;
      h.dispatchStorageChange();
      await flush();
      const updated = h.root.querySelector('#global-action-bar');
      if (key === 'antifilter') {
        findButton(updated, 'Configure proxy connections').onclick();
        expect(h.document.activeElement.id).to.equal('proxy-source-consent');
      } else {
        expect(findButton(updated, 'Apply')).to.exist;
      }
    }
  });

  it('preserves the live draft action while typing, including edits after refresh', async function() {
    const snapshot = createInitialSetupSnapshot();
    const h = await createHarness({snapshot, hash: '#proxy-methods'});
    const form = h.root.querySelector('form[data-draft-key="proxy-methods"]');
    const host = getInput(form, 'localTor.host');
    const baseline = host.value;
    const bar = h.root.querySelector('#global-action-bar');
    host.value = 'first.example';
    host.dispatch('input');
    const save = findButton(bar, 'Save settings');
    expect(save).to.exist;
    host.value = 'last.example';
    host.dispatch('input');
    host.dispatch('change');
    expect(findButton(bar, 'Save settings') === save).to.equal(true);
    h.dispatchStorageChange();
    await flush();
    expect(host.value).to.equal('last.example');
    host.value = baseline;
    host.dispatch('input');
    expect(form.dataset.dirty).to.equal('false');
    expect(findButton(bar, 'Choose source')).to.exist;
  });

  it('separates source probe and update errors from activation, including malformed replies', async function() {
    for (const language of ['ru', 'en']) {
      const snapshot = createInitialSetupSnapshot();
      snapshot.state.uiLanguage = language;
      snapshot.state.currentPacProviderKey = 'Антизапрет';
      snapshot.providers[0].urlCount = 2;
      const t = (key) => translate(CATALOGS[language], key);
      let result = {code: 'network'};
      const h = await createHarness({snapshot, language, hash: '#routing-sources', rpcHandler(method) {
        if (method === 'getState') return snapshot;
        if (method === 'checkRoutingSource') return result;
        if (method === 'runPeriodicUpdateNow') {
          return {ok: false, error: {code: 'PAC_TIMEOUT', message: 'untrusted text'}};
        }
        throw new Error(method);
      }});
      const sources = getSection(h.root, 'routing-sources');
      const check = findButton(sources, t('sourceCheckButton'));
      await check.onclick();
      expect(sources.textContent).to.include(t('sourceCheckAntizapretHelp'));
      expect(sources.textContent).to.include(t('sourceCheck_network'));
      const address = sources.querySelectorAll('input').find((input) =>
        input.value === require('../../shared/antizapret-pac').SOURCE_URL);
      expect(address.readOnly).to.equal(true);
      expect(address.name).to.equal('');
      result = {code: 'ready', fallback: true};
      await check.onclick();
      expect(sources.textContent).to.include(t('sourceCheck_fallback'));
      result = {code: 'ready', fallback: true, reused: true};
      await check.onclick();
      expect(sources.textContent).to.include(t('sourceCheckRecentBackup'));
      result = {code: 'cooldown', retryAfterSeconds: 42};
      await check.onclick();
      expect(sources.textContent).to.match(/\d\d:\d\d:\d\d/);
      expect(sources.textContent).not.to.match(/VPN/);
      result = {code: 'http', httpStatus: 'untrusted text'};
      await check.onclick();
      expect(sources.textContent).to.include(t('sourceCheck_failed'));
      expect(sources.textContent).not.to.include('untrusted text');
      const update = findButton(h.root, t('routingDataCheck'));
      await update.onclick();
      expect(h.root.querySelector('#provider-data-status').textContent).to.include(translate(CATALOGS[language], 'providerDownloadTimeout', ['Antizapret']));
      const setup = h.root.querySelector('#initial-setup-card');
      expect(findButton(setup, t('optionsApplyConfiguration'))).to.exist;
      expect(setup.textContent).not.to.include(t('optionsSetupApplyError'));
      expect(h.calls.some((c) => c.method === 'applySavedConfiguration')).to.equal(false);
    }
  });

  it('renders provider phases from existing records without internal data or connection claims', async function() {

    for (const language of ['en', 'ru']) {
      const cases = [
        ['providerLifecycleChecking', {status: 'running'}, 'downloading', 'idle'],
        ['providerLifecyclePreparing', {status: 'running'}, 'success', 'cooking'],
        ['providerLifecycleVerified', {}, 'success', 'idle'],
        ['providerLifecyclePrepared', {status: 'success', lastResult: {
          ok: true, providerKey: 'Антизапрет', cookStatus: 'success', cookedPacSha256: 'private-hash',
          autoApply: {status: 'skipped'},
        }}, 'success', 'success'],
        ['providerLifecycleFailed', {status: 'error', lastFailureCode: 'PAC_INVALID',
          lastResult: {providerKey: 'Антизапрет', error: {message: 'private-exception'}}}, 'error', 'idle'],
      ];
      for (const [label, periodic, download, preparation] of cases) {
        const snapshot = createInitialSetupSnapshot();
        snapshot.state.uiLanguage = language;
        snapshot.state.currentPacProviderKey = 'Антизапрет';
        snapshot.state.pacCache = {providerKey: 'Антизапрет', rawPacSha256: 'private-hash'};
        snapshot.state.pacDownload = {status: download};
        snapshot.state.pacCook = {status: preparation};
        snapshot.periodicUpdate.periodicUpdate = periodic;
        const harness = await createHarness({snapshot, language, hash: '#maintenance'});
        const card = harness.root.querySelector('#provider-data-status');
        expect(card.textContent).to.include(CATALOGS[language][label].message);
        expect(card.textContent).to.not.match(/private-hash|private-exception|pac cooking|journal|generation/i);
        expect(card.querySelector('[data-provider-status]').textContent).to.not.match(/healthy|connected|anonymous/i);
        expect(card.textContent).to.include(CATALOGS[language].providerLifecycleUnknown.message);
      }
    }

  });

  it('checks without Apply and refreshes provider progress while keeping a local Draft', async function() {

    const snapshot = createSnapshot();
    const pending = deferred();
    const harness = await createHarness({snapshot, hash: '#maintenance', rpcHandler: async (method) => {
      if (method === 'getState') return snapshot;
      if (method === 'runPeriodicUpdateNow') return pending.promise;
      throw new Error('Unexpected mutation');
    }});
    const enabled = getInput(harness.root, 'updates.enabled');
    enabled.checked = false;
    enabled.dispatch('change');
    const checking = findButton(harness.root, 'Prepare routing rules').onclick();
    await flush();
    expect(harness.root.querySelector('#provider-data-status').textContent).to.include('Checking');
    snapshot.periodicUpdate.periodicUpdate.status = 'running';
    snapshot.state.pacCook.status = 'cooking';
    harness.dispatchStorageChange();
    await flush();
    expect(harness.root.querySelector('#provider-data-status').textContent).to.include('Preparing');
    expect(getInput(harness.root, 'updates.enabled')).to.equal(enabled);
    expect(enabled.checked).to.equal(false);
    const result = {ok: true, status: 'success', providerKey: 'Антизапрет',
      cookStatus: 'success', cookedPacSha256: 'new-data', autoApply: {status: 'skipped'}};
    snapshot.periodicUpdate.periodicUpdate = {status: 'success', lastResult: result};
    snapshot.state.pacCook.status = 'success';
    pending.resolve(result);
    await checking;
    expect(harness.calls.filter((call) => call.method !== 'getState')).to.deep.equal([
      {method: 'runPeriodicUpdateNow', params: {applyIfSafe: false}},
    ]);
    expect(harness.root.querySelector('#provider-data-status').textContent).to.include('Ready to apply');

  });

  it('uses the existing safe provider Apply without applying Saved, including while OFF', async function() {

    for (const active of [true, false]) {
      const snapshot = active ? createSnapshot() : createInitialSetupSnapshot();
      snapshot.state.currentPacProviderKey = 'Антизапрет';
      const result = {ok: true, status: 'success', providerKey: 'Антизапрет',
        cookStatus: 'success', cookedPacSha256: 'new-data',
        autoApply: {status: active ? 'applied' : 'skipped'}};
      snapshot.activeSource = active ? 'Антизапрет' : null;
      snapshot.configuration = {active, pending: active, savedRevision: 8,
        effectiveId: active ? 'private-generation' : null, blocked: false, applying: false, pendingCategories: []};
      const harness = await createHarness({snapshot, rpcHandler: async (method) => {
        if (method === 'getState') return snapshot;
        if (method === 'runPeriodicUpdateNow') {
          snapshot.periodicUpdate.periodicUpdate = {status: 'success', lastResult: result};
          if (active) snapshot.state.proxyApply.cookedPacSha256 = 'new-data';
          return result;
        }
        throw new Error('Unexpected mutation');
      }});
      await findButton(harness.root, 'Update routing rules').onclick();
      expect(harness.calls.filter((call) => call.method !== 'getState')).to.deep.equal([
        {method: 'runPeriodicUpdateNow', params: {applyIfSafe: true}},
      ]);
      const card = harness.root.querySelector('#provider-data-status');
      expect(card.textContent).to.include(active ? 'Applied' : 'Routing stays off');
      expect(card.textContent).to.not.include('private-generation');
      expect(snapshot.configuration.pending).to.equal(active);
    }

  });

  it('shows fixed provider failure text instead of a raw exception', async function() {

    const snapshot = createSnapshot();
    const harness = await createHarness({snapshot, rpcHandler: async (method) => {
      if (method === 'getState') return snapshot;
      throw Object.assign(new Error('secret-path?token=private'), {code: 'PAC_COOK_FAILED'});
    }});
    await findButton(harness.root, 'Update routing rules').onclick();
    expect(harness.root.textContent)
        .to.include(CATALOGS.en.providerLifecyclePreparationFailed.message);
    expect(harness.root.textContent).to.not.include('secret-path');
    snapshot.periodicUpdate.periodicUpdate = {status: 'success', lastAttemptAt: 5000, lastResult: {
      ok: true, providerKey: 'Антизапрет', cookStatus: 'success', cookedPacSha256: 'new-data',
    }};
    harness.dispatchStorageChange();
    await flush();
    expect(harness.root.querySelector('#provider-data-status [data-provider-status]').textContent)
        .to.equal('Ready to apply');

  });

  it('does not describe blocked protection as inactive or applied provider routing', async function() {

    const snapshot = createSnapshot();
    snapshot.configuration = {active: false, blocked: true, pending: true};
    snapshot.periodicUpdate.periodicUpdate = {status: 'success', lastResult: {
      ok: true, providerKey: 'Антизапрет', cookStatus: 'success', cookedPacSha256: 'new-data',
    }};
    const harness = await createHarness({snapshot});
    const card = harness.root.querySelector('#provider-data-status');
    expect(card.querySelector('[data-provider-status]').textContent).to.equal('Action required');
    expect(card.textContent).to.not.include('Routing stays off');
    expect(card.textContent).to.not.include('current provider data is active');

  });

  it('keeps provider lifecycle translations complete in both languages', function() {

    for (const [key, value] of Object.entries(CATALOGS.en)) {
      if (!key.startsWith('providerLifecycle')) continue;
      expect(value.message).to.be.a('string').and.not.equal('');
      expect(CATALOGS.ru[key].message).to.be.a('string').and.not.equal('');
      expect(value.message).to.not.match(/must.*(?:disable|turn off)|guarantee.*(?:access|connectivity)/i);
    }

  });
  it('shows credential-only pending status even when PAC is fresh and applies exact Saved', async function() {

    const snapshot = createSnapshot();
    snapshot.configuration = {savedRevision: 4, effectiveId: 'generation-a', active: true,
      pending: true, blocked: false, applying: false, pendingCategories: ['proxyConnections']};
    const harness = await createHarness({snapshot});
    const bar = harness.root.querySelector('#global-action-bar');
    expect(bar.textContent).to.include('Routing on — saved changes pending');
    expect(bar.textContent).to.include('Proxy connections changed');
    await findButton(bar, 'Apply').onclick();
    expect(harness.calls.find((entry) => entry.method === 'applySavedConfiguration').params)
        .to.deep.equal({expectedRevision: 4, expectedEffectiveId: 'generation-a'});
    expect(harness.calls.some((entry) => entry.method === 'clearProxy')).to.equal(false);

  });

  it('keeps an Options Draft stale when a popup changes Saved but the PAC revision stays old', async function() {

    const snapshot = createSnapshot();
    const harness = await createHarness({snapshot});
    const form = harness.root.querySelector('form[data-draft-key="proxy-methods"]');
    const host = getInput(form, 'localTor.host');
    host.value = 'draft.example';
    host.dispatch('input');
    expect(findButton(harness.root.querySelector('#global-action-bar'), 'Apply').disabled).to.equal(true);
    snapshot.state.savedRevision += 1;
    harness.dispatchStorageChange();
    await flush();
    expect(host.value).to.equal('draft.example');
    expect(form.dataset.conflict).to.equal('true');
    await form.saveDraft.onclick();
    expect(harness.calls.some((entry) => entry.method === 'setPacMods')).to.equal(false);

  });

  it('coalesces same-revision Apply notices and still reads the final result', async function() {
    for (const ok of [true, false]) {
      const snapshot = createSnapshot({configuration: {savedRevision: 4, effectiveId: 'generation-a',
        active: true, pending: true, blocked: false, applying: false, pendingCategories: ['siteRules']}});
      const request = deferred();
      const harness = await createHarness({rpcHandler(method) {
        if (method === 'getState') return snapshot;
        if (method === 'applySavedConfiguration') return request.promise;
        throw new Error(method);
      }});
      const reads = () => harness.calls.filter((call) => call.method === 'getState').length;
      const applying = findButton(harness.root.querySelector('#global-action-bar'), 'Apply').onclick();
      await flush();
      for (let i = 0; i < 3; i++) {
        harness.dispatchStorageChange({mv3State: {newValue: {savedRevision: 4}}});
        harness.dispatchProxyChange({levelOfControl: 'controlled_by_this_extension'});
        await flush();
      }
      expect(reads()).to.equal(1);
      snapshot.configuration.pending = !ok;
      request.resolve({ok});
      await applying;
      expect(reads()).to.equal(2);
      harness.dispatchStorageChange({mv3State: {newValue: {savedRevision: 4}}});
      await flush();
      expect(reads()).to.equal(3);
    }
  });

  it('still observes external takeover and a newer Saved revision during Apply', async function() {
    const snapshot = createSnapshot({configuration: {savedRevision: 4, effectiveId: 'generation-a',
      active: true, pending: true, blocked: false, applying: false, pendingCategories: ['siteRules']}});
    const request = deferred();
    const h = await createHarness({rpcHandler(method) {
      if (method === 'getState') return structuredClone(snapshot);
      if (method === 'applySavedConfiguration') return request.promise;
      throw new Error(method);
    }});
    const applying = findButton(h.root.querySelector('#global-action-bar'), 'Apply').onclick();
    await flush();
    h.dispatchProxyChange({levelOfControl: 'controlled_by_other_extensions'});
    await flush();
    expect(h.calls.filter((call) => call.method === 'getState')).to.have.length(2);
    snapshot.state.savedRevision = 5;
    snapshot.configuration.savedRevision = 5;
    h.dispatchStorageChange({mv3State: {newValue: {savedRevision: 5}}});
    await flush();
    expect(h.calls.filter((call) => call.method === 'getState')).to.have.length(3);
    request.resolve({ok: true});
    await applying;
    expect(h.root.textContent).to.include(CATALOGS.en.unifiedPopupConflict.message);
  });

  it('coalesces refresh bursts while preserving the latest Draft and revision conflict', async function() {

    const snapshot = createSnapshot();
    const pending = deferred();
    let current = snapshot;
    let reads = 0;
    const harness = await createHarness({rpcHandler(method) {

      if (method === 'getState') {
        reads += 1;
        return reads === 2 ? pending.promise : current;
      }
      return {ok: true};

    }});
    const form = harness.root.querySelector('form[data-draft-key="proxy-methods"]');
    const host = getInput(form, 'localTor.host');
    host.value = 'draft.example';
    host.dispatch('input');
    harness.dispatchStorageChange();
    await flush();
    current = createSnapshot();
    current.state.savedRevision += 1;
    for (let index = 0; index < 10; index += 1) {
      harness.dispatchStorageChange();
      harness.dispatchProxyChange();
    }
    host.value = 'latest-draft.example';
    host.dispatch('input');
    expect(reads).to.equal(2);
    pending.resolve(snapshot);
    await flush();

    expect(reads).to.equal(3);
    expect(host.value).to.equal('latest-draft.example');
    expect(form.dataset.conflict).to.equal('true');
    await form.saveDraft.onclick();
    expect(harness.calls.some((entry) => entry.method === 'setPacMods')).to.equal(false);

  });

  it('never announces successful activation after a newer unconfirmed snapshot', async function() {
    const snapshot = createInitialSetupSnapshot();
    snapshot.state.currentPacProviderKey = 'Антизапрет';
    const h = await createHarness({snapshot, hash: '#routing-sources', rpcHandler(method) {
      if (method === 'getState') return snapshot;
      if (method === 'applySavedConfiguration') {
        snapshot.state.savedRevision += 1;
        return {ok: true, status: 'applied'};
      }
      throw new Error(method);
    }});
    await findButton(h.root.querySelector('#global-action-bar'), 'Apply and turn on').onclick();
    const banner = h.root.querySelector('#options-message');
    expect(banner.textContent).not.to.include(CATALOGS.en.optionsConfigurationApplied.message);
    expect(banner.textContent).to.include(CATALOGS.en.unifiedPopupConflict.message);
    expect(h.calls.filter((c) => c.method === 'applySavedConfiguration')).to.have.length(1);
  });

  it('distinguishes no source, local data and an HTTP refusal without exposing details', async function() {
    for (const key of [null, 'onlyOwnSites', 'antizapret-local', 'Антизапрет']) {
      const snapshot = createInitialSetupSnapshot();
      snapshot.state.currentPacProviderKey = key;
      snapshot.periodicUpdate.periodicUpdate = {status: 'error',
        lastFailureCode: 'PAC_DOWNLOAD_FAILED', lastResult: {providerKey: key,
          error: {details: {httpStatus: 403, message: 'do not display'}}}};
      const h = await createHarness({snapshot, hash: '#maintenance'});
      const panel = getSection(h.root, 'maintenance');
      for (const label of ['Prepare routing rules', 'Update routing rules']) {
        expect(findButton(panel, label).disabled).to.equal(key !== 'Антизапрет');
      }
      if (key === 'Антизапрет') {
        expect(panel.textContent).to.include('HTTP 403');
        expect(panel.textContent).not.to.include('do not display');
      }
      if (key === 'antizapret-local') {
        expect(panel.textContent).to.include(CATALOGS.en.optionsLocalAntizapretUpdate.message);
      }
    }
  });

  it('retries the same rules action for the active source without checking the pending choice', async function() {
    for (const language of ['ru', 'en']) {
      const t = (key, values) => translate(CATALOGS[language], key, values);
      for (const applyIfSafe of [false, true]) {
        const snapshot = createSnapshot();
        snapshot.state.uiLanguage = language;
        snapshot.providers = createInitialSetupSnapshot().providers;
        snapshot.activeSource = 'Антизапрет';
        snapshot.configuration = {active: true, effectiveId: 'generation-a', blocked: false,
          savedRevision: 4, pending: true, pendingCategories: []};
        snapshot.state.currentPacProviderKey = 'Антицензорити';
        const h = await createHarness({snapshot, language, hash: '#maintenance', rpcHandler(method) {
          if (method === 'getState') return snapshot;
          if (method === 'runPeriodicUpdateNow') {
            return {ok: false, error: {code: 'PAC_DOWNLOAD_FAILED', message: 'private-error'}};
          }
          throw new Error(method);
        }});
        const action = t(applyIfSafe ? 'routingDataCheck' : 'providerLifecycleCheck');
        await findButton(getSection(h.root, 'maintenance'), action).onclick();
        for (const id of ['#provider-data-status', '#options-message']) {
          const message = h.root.querySelector(id).textContent;
          expect(message).to.include(t('providerDownloadFailed', ['Antizapret']));
          expect(message).to.include(t('providerPendingChoice', ['Anticensority']));
          expect(message).to.include(t('providerRepeatAction', [action]));
          expect(message).not.to.include(t('sourceCheckButton'));
          expect(message).not.to.include('private-error');
        }
        expect(h.calls.filter((call) => call.method !== 'getState')).to.deep.equal([
          {method: 'runPeriodicUpdateNow', params: {applyIfSafe}},
        ]);
      }
    }
  });

  it('does not confirm the previous configuration if Apply and its readback both fail', async function() {
    const snapshot = createSnapshot();
    snapshot.activeSource = 'Антизапрет';
    snapshot.configuration = {active: true, effectiveId: 'generation-a', blocked: false,
      savedRevision: 4, pending: true, pendingCategories: []};
    let failed = false;
    const h = await createHarness({snapshot, rpcHandler(method) {
      if (method === 'getState' && !failed) return snapshot;
      if (method === 'applySavedConfiguration') failed = true;
      throw new Error('redacted');
    }});
    await findButton(h.root.querySelector('#global-action-bar'), 'Apply').onclick();
    const message = h.root.querySelector('#options-message').textContent;
    expect(message).to.include(CATALOGS.en.optionsRefreshFailedDraftsKept.message);
    expect(message).not.to.include(CATALOGS.en.unifiedApplyFailed.message);
  });

  it('keeps an operation completion message through a queued refresh burst', async function() {

    const snapshot = createSnapshot();
    snapshot.configuration = {savedRevision: 4, effectiveId: 'generation-a', active: true,
      pending: true, blocked: false, applying: false, pendingCategories: ['routingSettings']};
    const pending = deferred();
    let reads = 0;
    const harness = await createHarness({rpcHandler(method) {

      if (method === 'getState') {
        reads += 1;
        return reads === 2 ? pending.promise : snapshot;
      }
      return {ok: true};

    }});
    const applying = findButton(harness.root.querySelector('#global-action-bar'), 'Apply').onclick();
    await flush();
    for (let index = 0; index < 10; index += 1) harness.dispatchStorageChange();
    expect(reads).to.equal(2);
    snapshot.configuration.pending = false;
    snapshot.configuration.effectiveId = 'generation-b';
    pending.resolve(snapshot);
    await applying;
    await flush();

    expect(reads).to.equal(3);
    expect(harness.root.textContent).to.include(CATALOGS.en.optionsConfigurationApplied.message);

  });

  it('reports safe Apply failure only when the previous Effective is confirmed', async function() {

    for (const lost of [false, true]) {
      const snapshot = createSnapshot();
      snapshot.configuration = {savedRevision: 4, effectiveId: 'generation-a', active: true,
        pending: true, blocked: false, applying: false, pendingCategories: ['routingSettings']};
      const harness = await createHarness({snapshot, rpcHandler(method) {

        if (method === 'getState') return snapshot;
        if (method === 'applySavedConfiguration') {
          if (lost) {
            snapshot.configuration = Object.assign({}, snapshot.configuration, {
              active: false, blocked: true, effectiveId: null,
            });
          }
          return {ok: false, error: {code: 'PROXY_SET_FAILED'}};
        }
        return {ok: true};

      }});
      await findButton(harness.root.querySelector('#global-action-bar'), 'Apply').onclick();
      expect(harness.root.textContent.includes('Changes were not applied. Previous settings remain active.'))
          .to.equal(!lost);
      snapshot.configuration = Object.assign({}, snapshot.configuration, {
        active: false, blocked: true, effectiveId: null,
      });
      harness.dispatchProxyChange();
      await flush();
      expect(harness.root.textContent).not.to.include(CATALOGS.en.unifiedApplyFailed.message);
    }

  });

  it('explains who supplies a connection and respects disabled source routes', async () => {
    for (const enabled of [true, false]) {
      const snapshot = createInitialSetupSnapshot();
      snapshot.state.pacMods.usePacScriptProxies = enabled;
      const h = await createHarness({snapshot});
      const card = h.root.querySelector('#initial-setup-card');
      const title = card.querySelectorAll('.setup-choice-copy').map((item) =>
        item.querySelector('strong').textContent);
      expect(title).to.deep.equal(['Antizapret', 'Anticensority', 'Choose sites yourself']);
      expect(card.textContent.includes('No separate proxy')).to.equal(enabled);
      expect(card.textContent.includes('Antizapret proxies are turned off')).to.equal(!enabled);
      const intro = card.querySelector('.setup-choice-intro');
      expect(intro).to.exist;
      expect(intro.querySelector('[data-setup-list]')).to.exist;
      expect(intro.querySelector('summary').textContent).to.equal('What can I use as my connection?');
      expect(card.textContent).to.include('Tor Browser');
      expect(card.textContent).to.include('WARP');
      expect(h.calls.map((call) => call.method)).to.deep.equal(['getState']);
    }
  });

  it('lets a pristine setup be skipped and resumed without saving or applying',
      async function() {

        const snapshot = createInitialSetupSnapshot();
        const harness = await createHarness({snapshot});
        const setup = harness.root.querySelector('#initial-setup-card');
        expect(setup).to.exist;
        expect(setup.textContent).to.include('Which sites should use a proxy?');
        expect(setup.textContent).to.include('Choose sites yourself');
        const description = setup.querySelector('.setup-choice-list').getAttribute('aria-describedby');
        expect(setup.querySelector(`#${description}`).textContent).to.equal(
            'No proxy of your own? Try Antizapret. If you have a connection, choose sites yourself or use a list.',
        );
        expect(findButton(setup, 'Continue').disabled).to.equal(true);
        expect(harness.root.querySelector('#global-action-bar').hidden).to.equal(true);

        findButton(setup, 'Set up later').dispatch('click');
        expect(harness.root.querySelector('#initial-setup-card')).not.to.exist;
        expect(harness.document.activeElement.id).to.equal('overview-heading');
        expect(harness.document.activeElement.tabIndex).to.equal(-1);
        findButton(harness.root, 'Resume setup').dispatch('click');
        expect(harness.root.querySelector('#initial-setup-card')).to.exist;
        expect(harness.document.activeElement.id).to.equal('initial-setup-heading');
        expect(harness.calls.map((call) => call.method)).to.deep.equal(['getState']);

      });

  it('saves Antizapret from quick setup while waiting for explicit Apply',
      async function() {

        const snapshot = createInitialSetupSnapshot();
        snapshot.state.pacMods.usePacScriptProxies = true;
        const harness = await createHarness({snapshot, rpcHandler(method, params) {
          if (method === 'getState') return snapshot;
          if (method === 'setCurrentPacProvider') {
            snapshot.state.currentPacProviderKey = params.providerKey;
            return {ok: true};
          }
          throw new Error(method);
        }});
        const setup = harness.root.querySelector('#initial-setup-card');
        const choice = setup.querySelectorAll('input[name="setup-source"]')
            .find((input) => input.value === 'Антизапрет');
        choice.checked = true;
        choice.dispatch('change');
        expect(harness.calls.map((call) => call.method)).to.deep.equal(['getState']);
        findButton(setup, 'Continue').dispatch('click');
        const draft = harness.root.querySelector('#initial-setup-card');
        expect(harness.calls.map((call) => call.method)).to.deep.equal(['getState']);
        expect(findButton(draft, 'Save')).to.exist;
        expect(draft.querySelector('[data-setup-apply-action]')).to.equal(null);
        await findButton(draft, 'Save').onclick();
        const updated = harness.root.querySelector('#initial-setup-card');
        expect(updated.textContent).to.include('Keep the site in Auto');
        expect(findButton(updated, 'Apply')).to.exist;
        expect(harness.calls.map((call) => call.method)).to.deep.equal([
          'getState', 'setCurrentPacProvider', 'getState',
        ]);

      });

  it('keeps Antifilter Save guidance while saving and on refresh without a saved source',
      async function() {

        const snapshot = createInitialSetupSnapshot();
        snapshot.providers.push({key: 'antifilter', label: 'Antifilter', type: 'builtIn'});
        const saving = deferred();
        const harness = await createHarness({snapshot, rpcHandler(method) {
          if (method === 'getState') return snapshot;
          if (method === 'setCurrentPacProvider') return saving.promise;
          throw new Error(method);
        }});
        const setup = () => harness.root.querySelector('#initial-setup-card');
        const status = () => setup().querySelector('#options-setup-apply-status').textContent;
        const choice = setup().querySelectorAll('input[name="setup-source"]')
            .find((input) => input.value === 'antifilter');
        choice.checked = true;
        choice.dispatch('change');
        findButton(setup(), 'Continue').dispatch('click');
        const saveHelp = translate(CATALOGS.en, 'optionsSetupSaveHelp');
        expect(status()).to.equal(saveHelp);
        harness.dispatchStorageChange();
        await flush();
        expect(status()).to.equal(saveHelp);
        expect(findButton(setup(), 'Save').disabled).to.equal(false);

        const save = findButton(setup(), 'Save').onclick();
        expect(status()).to.equal(saveHelp);
        expect(findButton(setup(), 'Save').disabled).to.equal(true);
        saving.resolve({ok: false});
        await save;

      });

  it('shows Antifilter proxy and consent guidance after Save and before Apply',
      async function() {

        const snapshot = createInitialSetupSnapshot();
        snapshot.providers.push({key: 'antifilter', label: 'Antifilter', type: 'builtIn'});
        const mods = snapshot.state.pacMods;
        mods.useProxyRulesForAntifilter = false;
        const harness = await createHarness({snapshot, rpcHandler(method, params) {
          if (method === 'getState') return snapshot;
          if (method === 'setCurrentPacProvider') {
            snapshot.state.currentPacProviderKey = params.providerKey;
            return {ok: true};
          }
          throw new Error(method);
        }});
        const setup = () => harness.root.querySelector('#initial-setup-card');
        const status = () => setup().querySelector('#options-setup-apply-status').textContent;
        const refresh = async () => {
          harness.dispatchStorageChange();
          await flush();
        };
        const choice = setup().querySelectorAll('input[name="setup-source"]')
            .find((input) => input.value === 'antifilter');
        choice.checked = true;
        choice.dispatch('change');
        findButton(setup(), 'Continue').dispatch('click');
        await findButton(setup(), 'Save').onclick();
        const configureHelp = translate(CATALOGS.en, 'optionsSetupConfigureProxiesHelp');
        expect(status()).to.equal(configureHelp);
        expect(harness.root.textContent).to.include(translate(CATALOGS.en, 'optionsSetupSourceSaved'));
        expect(harness.root.textContent).not.to.include('Select Apply to activate it.');
        expect(findButton(setup(), 'Apply')).not.to.exist;
        await refresh();
        expect(status()).to.equal(configureHelp);
        expect(findButton(setup(), 'Configure proxy connections').getAttribute('aria-describedby'))
            .to.equal('options-setup-apply-status');

        const note = getInput(harness.root, 'siteRule.note');
        note.value = 'Preserve this draft';
        note.dispatch('input');
        mods.localTor.enabled = true;
        await refresh();
        const draftNote = getInput(harness.root, 'siteRule.note');
        expect(draftNote.value).to.equal('Preserve this draft');
        draftNote.value = '';
        draftNote.dispatch('input');
        expect(status()).to.equal(translate(CATALOGS.en, 'optionsSetupEnableProxyOption', [
          translate(CATALOGS.en, 'antifilterProxyConsent'),
        ]));
        findButton(setup(), 'Configure proxy connections').dispatch('click');
        expect(harness.location.hash).to.equal('proxy-source-consent');
        expect(harness.document.activeElement.name).to.equal('useProxyRulesForAntifilter');
        expect(harness.document.activeElement.getAttribute('tabindex')).not.to.equal('-1');

        mods.useProxyRulesForAntifilter = true;
        mods.usePacScriptProxies = false;
        await refresh();
        expect(status()).to.equal(translate(CATALOGS.en, 'optionsSetupEnableProxyOption', [
          translate(CATALOGS.en, 'optionsUseSourceProvidedProxies'),
        ]));

        mods.usePacScriptProxies = true;
        await refresh();
        expect(status()).to.equal(translate(CATALOGS.en, 'optionsSetupApplyHelp'));
        expect(findButton(setup(), 'Apply').disabled).to.equal(false);
        expect(harness.calls.filter(({method}) => method !== 'getState').map(({method}) => method))
            .to.deep.equal(['setCurrentPacProvider']);

      });

  it('keeps focus on the same setup source when a background refresh rebuilds Options',
      async function() {

        const harness = await createHarness({snapshot: createInitialSetupSnapshot()});
        const choice = harness.root.querySelector('#initial-setup-card')
            .querySelectorAll('input[name="setup-source"]')
            .find((input) => input.value === 'onlyOwnSites');
        choice.focus();
        harness.dispatchStorageChange();
        await flush();

        expect(harness.document.activeElement).not.to.equal(choice);
        expect(harness.document.activeElement.name).to.equal('setup-source');
        expect(harness.document.activeElement.value).to.equal('onlyOwnSites');

      });

  it('uses semantic source choices without selecting or applying automatically',
      async function() {

        const snapshot = createInitialSetupSnapshot();
        const harness = await createHarness({
          snapshot,
          hash: '#routing-sources',
          rpcHandler: async (method, params) => {
            if (method === 'getState') {
              return snapshot;
            }
            if (method === 'setCurrentPacProvider') {
              snapshot.state.currentPacProviderKey = params.providerKey;
              return {ok: true};
            }
            return {ok: true};
          },
        });
        const choices = harness.root.querySelectorAll(
            'input[name="automatic-routing-source"]',
        );
        expect(choices).to.have.length(3);
        expect(choices.map((input) => input.type))
            .to.deep.equal(['radio', 'radio', 'radio']);
        expect(choices.every((input) => input.parentNode.tagName === 'LABEL'))
            .to.equal(true);
        expect(choices.filter((input) => input.checked)).to.have.length(0);
        const routing = getSection(harness.root, 'routing-sources');
        expect(routing.textContent).to.include('Antizapret');
        expect(routing.textContent).to.include('Anticensority');
        expect(routing.textContent).to.include('Choose sites yourself');
        expect(routing.textContent).to.include(
            'Manual mode uses no provider list.',
        );
        expect(routing.textContent).to.include('Add custom source');
        expect(harness.calls.map((call) => call.method)).to.deep.equal([
          'getState',
        ]);

        const anticensority = choices.find((input) =>
          input.value === 'Антицензорити',
        );
        anticensority.checked = true;
        anticensority.dispatch('change');
        await flush();

        expect(harness.calls.filter((call) =>
          call.method === 'setCurrentPacProvider',
        )).to.have.length(1);
        expect(harness.calls.find((call) =>
          call.method === 'setCurrentPacProvider',
        ).params).to.deep.equal({providerKey: 'Антицензорити', expectedRevision: 4});
        expect(harness.calls.some((call) =>
          call.method === 'applySavedConfiguration',
        )).to.equal(false);
        const refreshedSetup = harness.root.querySelector(
            '#initial-setup-card',
        );
        expect(refreshedSetup.textContent).to.include(
            'Selected: Anticensority',
        );
        expect(refreshedSetup.textContent).to.include('Review and apply');
        const setupApply = findButton(
            refreshedSetup,
            'Apply',
        );
        expect(setupApply).to.exist;
        expect(setupApply.getAttribute('aria-describedby'))
            .to.equal('options-setup-apply-status');
        const selectedChoice = harness.root.querySelectorAll(
            'input[name="automatic-routing-source"]',
        ).find((input) => input.value === 'Антицензорити');
        expect(selectedChoice.checked).to.equal(true);
        expect(selectedChoice.parentNode.textContent).to.include('Selected');

        harness.location.hash = '#proxy-methods';
        harness.context.window.dispatch('hashchange');
        const host = getInput(harness.root, 'localTor.host');
        host.value = '127.0.0.2';
        host.dispatch('change');
        harness.location.hash = '#overview';
        harness.context.window.dispatch('hashchange');
        const setupWithDraft = harness.root.querySelector(
            '#initial-setup-card',
        );
        expect(setupWithDraft.textContent).to.include(
            'Save pending changes first',
        );
        expect(findButton(setupWithDraft, 'Apply').disabled)
            .to.equal(true);
        expect(findButton(
            setupWithDraft,
            'Apply',
        ).getAttribute('aria-describedby'))
            .to.equal('options-setup-apply-status');
        expect(getInput(harness.root, 'localTor.host').value)
            .to.equal('127.0.0.2');

      });

  it('hands manual users from a saved connection to one site without assuming success', async () => {
    for (const connected of [false, true]) {
      const snapshot = createInitialSetupSnapshot();
      snapshot.state.currentPacProviderKey = 'onlyOwnSites';
      snapshot.state.pacMods.exceptions = [];
      snapshot.state.pacMods.rules = [];
      snapshot.state.pacMods.ownProxies = connected ? [{
        enabled: true, type: 'HTTPS', host: 'proxy.example', port: 443,
      }] : [];
      const h = await createHarness({snapshot, rpcHandler: async (method) => {
        if (method === 'getState') return snapshot;
        expect(method).to.equal('applySavedConfiguration');
        snapshot.state.proxyApply = {status: 'applied', providerKey: 'onlyOwnSites',
          cookedPacSha256: 'controlled', appliedAt: Date.now()};
        snapshot.state.proxyControl = {controlledByThisExtension: true, canControl: true,
          levelOfControl: 'controlled_by_this_extension', rawValue: {mode: 'pac_script'}};
        snapshot.proxy.proxyApply = snapshot.state.proxyApply;
        snapshot.proxy.proxyControl = snapshot.state.proxyControl;
        return {ok: true, status: 'applied'};
      }});
      const card = () => h.root.querySelector('#initial-setup-card');
      await findButton(card(), 'Apply').onclick();
      await flush();
      const guidance = connected ? 'setupManualSiteHelp' : 'setupManualConnectionHelp';
      expect(card().textContent).to.include(translate(CATALOGS.en, guidance));
      if (!connected) expect(findButton(card(), 'Configure proxy connections')).to.exist;
      findButton(card(), 'Only part loaded').dispatch('click');
      expect(card().textContent).to.include('Website resources');
      expect(h.document.activeElement.id).to.equal('initial-setup-heading');
      findButton(card(), 'The site did not open').dispatch('click');
      expect(card().textContent).not.to.include('Website resources');
      expect(h.calls.filter((call) => call.method !== 'getState')).to.have.length(1);
    }
  });

  it('runs exact-revision Apply and keeps verification separate from activation',
      async function() {

        const snapshot = createInitialSetupSnapshot();
        snapshot.state.currentPacProviderKey = 'Антизапрет';
        const harness = await createHarness({
          snapshot,
          rpcHandler: async (method, params) => {
            if (method === 'getState') {
              return snapshot;
            }
            if (method === 'applySavedConfiguration') {
              expect(params).to.deep.equal({expectedRevision: 4, expectedEffectiveId: null});
              snapshot.state.proxyApply = {
                status: 'applied',
                providerKey: 'Антизапрет',
                cookedPacSha256: 'safe-sha',
                appliedAt: Date.now(),
              };
              snapshot.state.proxyControl = {
                levelOfControl: 'controlled_by_this_extension',
                canControl: true,
                controlledByThisExtension: true,
                rawValue: {mode: 'pac_script'},
              };
              snapshot.proxy.proxyApply = snapshot.state.proxyApply;
              snapshot.proxy.proxyControl = snapshot.state.proxyControl;
              return {ok: true, status: 'applied'};
            }
            return {ok: true};
          },
        });
        const setup = harness.root.querySelector('#initial-setup-card');
        const apply = findButton(setup, 'Apply');
        await apply.onclick();
        await flush();

        expect(harness.calls.filter((call) =>
          call.method === 'applySavedConfiguration',
        )).to.have.length(1);
        const verification = harness.root.querySelector('#initial-setup-card');
        expect(verification.textContent).to.include('Routing applied · Site not checked');
        expect(verification.textContent).to.include('Check the site mode in the extension popup');
        findButton(verification, 'The site did not open').dispatch('click');
        const failedSite = harness.root.querySelector('#initial-setup-card');
        expect(failedSite.textContent).to.include('Site did not open in your check');
        findButton(failedSite, 'The site opened').dispatch('click');
        const checked = harness.root.querySelector('#initial-setup-card');
        expect(checked.textContent).to.include('Site opened in your check');
        expect(harness.calls.filter((call) => call.method !== 'getState'))
            .to.have.length(1);
        findButton(checked, 'Return to Overview').dispatch('click');
        expect(harness.root.querySelector('#initial-setup-card')).not.to.exist;
        expect(harness.document.activeElement.id).to.equal('overview-heading');
        expect(harness.document.activeElement.tabIndex).to.equal(-1);
        expect(harness.root.textContent).to.include('Routing is active');

      });

  it('keeps setup errors contextual but never reclassifies off or external state',
      async function() {

        const initial = createInitialSetupSnapshot();
        initial.state.currentPacProviderKey = 'Антизапрет';
        const failed = await createHarness({
          snapshot: initial,
          rpcHandler: async (method) => {
            if (method === 'getState') {
              return initial;
            }
            if (method === 'applySavedConfiguration') {
              return {
                ok: false,
                status: 'error',
                error: {code: 'PROXY_SET_FAILED'},
              };
            }
            return {ok: true};
          },
        });
        await findButton(
            failed.root.querySelector('#initial-setup-card'),
            'Apply',
        ).onclick();
        expect(failed.root.querySelector('#initial-setup-card').textContent)
            .to.include('Apply needs attention');

        const clearedSnapshot = createInitialSetupSnapshot();
        clearedSnapshot.state.currentPacProviderKey = 'Антизапрет';
        clearedSnapshot.state.proxyApply = {
          status: 'cleared',
          providerKey: 'Антизапрет',
          cookedPacSha256: 'safe-sha',
          clearedAt: Date.now(),
        };
        clearedSnapshot.proxy.proxyApply = clearedSnapshot.state.proxyApply;
        const cleared = await createHarness({snapshot: clearedSnapshot});
        expect(cleared.root.querySelector('#initial-setup-card')).not.to.exist;
        expect(cleared.root.textContent).to.include('Routing is turned off');

        const externalSnapshot = createInitialSetupSnapshot();
        externalSnapshot.state.proxyControl = {
          levelOfControl: 'controlled_by_other_extensions',
          canControl: false,
          controlledByThisExtension: false,
          rawValue: {mode: 'fixed_servers'},
        };
        externalSnapshot.proxy.proxyControl =
          externalSnapshot.state.proxyControl;
        const external = await createHarness({snapshot: externalSnapshot});
        expect(external.root.querySelector('#initial-setup-card')).not.to.exist;
        expect(external.root.textContent).to.include(
            'Another extension or browser policy controls proxy settings',
        );

      });

  it('opens read-only with task navigation and one selected section',
      async function() {

        const harness = await createHarness();
        expect(harness.calls.map((call) => call.method)).to.deep.equal([
          'getState',
        ]);
        expect(harness.root.textContent).to.include('Overview');
        expect(harness.root.textContent).to.include('Routing source');
        expect(harness.root.textContent).to.include('0.0.3.00');
        expect(harness.root.textContent).to.include('Stable release');
        expect(harness.root.textContent).not.to.include('Legacy MV2 migration');
        const navigation = harness.root.querySelectorAll('.options-nav a');
        expect(navigation.map((link) => link.textContent)).to.deep.equal([
          'Overview',
          'Routing source',
          'Site rules',
          'Proxy connections',
          'Maintenance',
          'Import / Export',
          'Advanced',
          'About',
        ]);
        expect(navigation.map((link) => link.dataset.section)).to.deep.equal([
          'overview',
          'routing-sources',
          'site-rules',
          'proxy-methods',
          'maintenance',
          'import-export',
          'advanced',
          'about',
        ]);
        const aboutLinks = harness.root.querySelectorAll('.about-links a');
        expect(aboutLinks.map((link) => link.textContent)).to.deep.equal([
          'GitHub repository',
          'What\'s new',
          'Help and troubleshooting',
          'Report an issue',
          'GNU GPL v3 license',
          'Original project',
        ]);
        expect(aboutLinks.map((link) => link.href)).to.deep.equal([
          'https://github.com/aVitomin/runet-censorship-bypass-revived',
          'https://github.com/aVitomin/runet-censorship-bypass-revived/releases',
          'https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/SUPPORT.md#english',
          'https://github.com/aVitomin/runet-censorship-bypass-revived/issues/new/choose',
          'https://github.com/aVitomin/runet-censorship-bypass-revived/blob/main/LICENSE',
          'https://github.com/anticensority/runet-censorship-bypass',
        ]);
        expect(aboutLinks.every((link) =>
          link.target === '_blank' && link.rel === 'noopener noreferrer',
        )).to.equal(true);
        expect(getSection(harness.root, 'overview').hidden).to.equal(false);
        expect(getSection(harness.root, 'site-rules').hidden).to.equal(true);
        expect(getSection(harness.root, 'about').querySelectorAll(
            '.about-links a',
        )).to.have.length(6);
        expect(getSection(harness.root, 'advanced').querySelectorAll(
            '.about-links a',
        )).to.have.length(0);
        const current = harness.root.querySelector(
            '.options-nav a[aria-current="page"]',
        );
        expect(current.textContent).to.equal('Overview');
        current.dispatch('click');
        expect(harness.document.activeElement.id).to.equal('overview-heading');

      });

  it('loads and activates every primary section hash without reloading',
      async function() {

        const sections = [
          'overview',
          'routing-sources',
          'site-rules',
          'proxy-methods',
          'maintenance',
          'advanced',
          'about',
        ];
        for (const sectionId of sections) {
          const harness = await createHarness({hash: `#${sectionId}`});
          expect(getSection(harness.root, sectionId).hidden).to.equal(false);
          expect(harness.root.querySelectorAll(
              '[data-options-section]',
          ).filter((section) => !section.hidden)).to.have.length(1);
          expect(harness.root.querySelector(
              '.options-nav a[aria-current="page"]',
          ).dataset.section).to.equal(sectionId);
          expect(harness.root.querySelector(
              '#options-section-select',
          ).value).to.equal(sectionId);
          expect(harness.location.reloadCalls).to.equal(0);
        }

        const harness = await createHarness();
        for (const sectionId of sections) {
          const link = harness.root.querySelector(
              `.options-nav a[data-section="${sectionId}"]`,
          );
          link.dispatch('click');
          expect(harness.location.hash).to.equal(sectionId);
          expect(getSection(harness.root, sectionId).hidden).to.equal(false);
          expect(harness.document.activeElement.id)
              .to.equal(`${sectionId}-heading`);
        }
        harness.location.hash = '#unknown-section';
        harness.context.window.dispatch('hashchange');
        expect(getSection(harness.root, 'overview').hidden).to.equal(false);
        expect(harness.root.querySelector(
            '.options-nav a[aria-current="page"]',
        ).dataset.section).to.equal('overview');
        harness.location.hash = '#site-rules';
        harness.context.window.dispatch('hashchange');
        harness.location.hash = '#routing-sources';
        harness.context.window.dispatch('hashchange');
        harness.location.hash = '#site-rules';
        harness.context.window.dispatch('hashchange');
        expect(getSection(harness.root, 'site-rules').hidden).to.equal(false);
        expect(harness.location.reloadCalls).to.equal(0);

      });

  it('keeps legacy maintenance hashes compatible and history-safe',
      async function() {

        const harness = await createHarness({hash: '#diagnostics'});
        const maintenance = getSection(harness.root, 'maintenance');
        const diagnostics = maintenance.querySelector('#diagnostics');
        expect(maintenance.hidden).to.equal(false);
        expect(diagnostics.open).to.equal(true);
        expect(harness.location.hash).to.equal('#diagnostics');
        expect(harness.root.querySelector(
            '.options-nav a[aria-current="page"]',
        ).dataset.section).to.equal('maintenance');
        expect(harness.root.querySelector('#options-section-select').value)
            .to.equal('maintenance');

        for (const legacyHash of ['#updates-health', '#updates']) {
          harness.location.hash = legacyHash;
          harness.context.window.dispatch('hashchange');
          expect(maintenance.hidden).to.equal(false);
          expect(harness.location.hash).to.equal(legacyHash);
          expect(harness.document.activeElement.id)
              .to.equal('maintenance-updates-heading');
        }
        harness.location.hash = '#about';
        harness.context.window.dispatch('hashchange');
        expect(getSection(harness.root, 'about').hidden).to.equal(false);
        harness.location.hash = '#diagnostics';
        harness.context.window.dispatch('hashchange');
        expect(maintenance.hidden).to.equal(false);
        expect(diagnostics.open).to.equal(true);
        expect(harness.document.activeElement.id)
            .to.equal('maintenance-diagnostics-heading');
        expect(harness.location.reloadCalls).to.equal(0);

      });

  it('groups each existing task once under its intended primary section',
      async function() {

        const harness = await createHarness();
        const routing = getSection(harness.root, 'routing-sources');
        const rules = getSection(harness.root, 'site-rules');
        const proxies = getSection(harness.root, 'proxy-methods');
        const maintenance = getSection(harness.root, 'maintenance');
        const about = getSection(harness.root, 'about');

        expect(routing.textContent).to.include('Built-in sources');
        expect(getInput(rules, 'siteRule.pattern')).to.exist;
        expect(getInput(proxies, 'localTor.host')).to.exist;
        expect(getInput(maintenance, 'updates.enabled')).to.exist;
        expect(findButton(maintenance, 'Update routing rules')).to.exist;
        expect(findButton(maintenance, 'Check connection')).to.exist;
        expect(maintenance.querySelector('#diagnostics')).to.exist;
        expect(about.querySelectorAll('.about-links a')).to.have.length(6);

        [
          'siteRule.pattern',
          'localTor.host',
          'updates.enabled',
        ].forEach((name) => {
          expect(harness.root.querySelectorAll(`[name="${name}"]`))
              .to.have.length(1);
        });
        expect(harness.root.querySelectorAll('#diagnostics')).to.have.length(1);
        expect(harness.root.querySelectorAll('.about-links')).to.have.length(1);

      });

  it('groups source, local, custom, and advanced Proxy connections once',
      async function() {

        const snapshot = createSnapshot();
        snapshot.state.pacMods.localTor.enabled = false;
        snapshot.state.pacMods.torBrowser.enabled = false;
        snapshot.state.pacMods.warp.enabled = false;
        snapshot.state.pacMods.ownProxies = [];
        const harness = await createHarness({snapshot});
        const proxies = getSection(harness.root, 'proxy-methods');
        expect(proxies.querySelectorAll('[data-proxy-group]')
            .map((group) => group.dataset.proxyGroup)).to.deep.equal([
          'source',
          'local',
          'custom',
          'advanced',
        ]);
        expect(proxies.textContent).to.include('Automatic routes');
        expect(proxies.textContent).to.include('Local proxy applications');
        expect(proxies.textContent).to.include('Custom proxy servers');
        expect(proxies.textContent).to.include(
            'Advanced proxy-routing policies',
        );
        expect(getInput(proxies, 'usePacScriptProxies').checked)
            .to.equal(true);
        expect(proxies.querySelectorAll(
            '[name="ownProxiesOnlyForOwnSites"]',
        )).to.have.length(1);
        expect(harness.root.querySelectorAll(
            '[name="replaceDirectWithProxy"]',
        )).to.have.length(1);
        expect(harness.root.querySelectorAll('[name="noDirect"]'))
            .to.have.length(1);
        const policies = proxies.querySelector(
            '[data-proxy-group="advanced"]',
        );
        expect(policies.tagName).to.equal('DETAILS');
        findButton(policies, 'Open Advanced routing settings').onclick();
        expect(getSection(harness.root, 'advanced').hidden).to.equal(false);
        expect(harness.root.querySelector(
            '[data-disclosure-key="advanced-routing"]',
        ).open).to.equal(true);

      });

  it('keeps disabled local applications compact and exposes exact endpoints',
      async function() {

        const snapshot = createSnapshot();
        snapshot.state.pacMods.localTor.enabled = false;
        snapshot.state.pacMods.torBrowser.enabled = false;
        snapshot.state.pacMods.warp.enabled = false;
        const harness = await createHarness({snapshot});
        const proxies = getSection(harness.root, 'proxy-methods');
        const tor = proxies.querySelector('[data-connection-key="localTor"]');
        const browser = proxies.querySelector(
            '[data-connection-key="torBrowser"]',
        );
        const warp = proxies.querySelector('[data-connection-key="warp"]');
        [tor, browser, warp].forEach((card) => {
          expect(card.querySelector('[data-connection-editor]').hidden)
              .to.equal(true);
          expect(card.querySelector('[data-connection-edit]')
              .getAttribute('aria-expanded')).to.equal('false');
          expect(card.textContent).to.include('Disabled');
        });
        expect(tor.textContent).to.include('127.0.0.1:9050');
        expect(tor.textContent).to.include(
            'The local Tor service must be running.',
        );
        expect(browser.textContent).to.include('127.0.0.1:9150');
        expect(browser.textContent).to.include('Tor Browser must be running.');
        expect(warp.textContent).to.include('WARP');
        expect(warp.textContent).to.not.include('WARP/custom proxy');
        expect(getInput(warp, 'warp.proxyString').value)
            .to.equal('SOCKS5 127.0.0.1:40000');

        getInput(tor, 'localTor.enabled').checked = true;
        getInput(tor, 'localTor.enabled').dispatch('change');
        expect(tor.querySelector('[data-connection-editor]').hidden)
            .to.equal(false);
        expect(getInput(tor, 'localTor.host').value).to.equal('127.0.0.1');
        expect(getInput(tor, 'localTor.port').value).to.equal('9050');
        expect(harness.calls.map((call) => call.method))
            .to.deep.equal(['getState']);
        expect(proxies.querySelector('[data-proxy-draft-status]').hidden)
            .to.equal(false);

        getInput(browser, 'torBrowser.enabled').checked = true;
        getInput(browser, 'torBrowser.enabled').dispatch('change');
        expect(getInput(tor, 'localTor.enabled').checked).to.equal(true);
        expect(tor.querySelector('[data-connection-editor]').hidden)
            .to.equal(false);
        expect(browser.querySelector('[data-connection-editor]').hidden)
            .to.equal(false);
        expect(getInput(browser, 'torBrowser.port').value).to.equal('9150');

        getInput(warp, 'warp.enabled').checked = true;
        getInput(warp, 'warp.enabled').dispatch('change');
        expect(warp.querySelector('[data-connection-editor]').hidden)
            .to.equal(false);
        expect(proxies.querySelector('[data-proxy-availability]').textContent)
            .to.include('3 connections selected');

        harness.dispatchProxyChange();
        await flush();
        const refreshed = getSection(harness.root, 'proxy-methods');
        const refreshedBrowser = refreshed.querySelector(
            '[data-connection-key="torBrowser"]',
        );
        expect(getInput(refreshedBrowser, 'torBrowser.enabled').checked)
            .to.equal(true);
        expect(refreshedBrowser.querySelector(
            '[data-connection-editor]',
        ).hidden).to.equal(false);
        expect(refreshedBrowser.textContent).to.include('Enabled');
        expect(getInput(refreshed, 'localTor.enabled').checked).to.equal(true);
        expect(refreshed.querySelector('[data-proxy-availability]').textContent)
            .to.include('3 connections selected');
        await findButton(refreshed, 'Save proxy settings').onclick();
        const save = harness.calls.find((call) => call.method === 'setPacMods');
        expect(save.params.pacMods.localTor.enabled).to.equal(true);
        expect(save.params.pacMods.torBrowser.enabled).to.equal(true);
        expect(harness.calls.some((call) => call.method === 'applySavedConfiguration'))
            .to.equal(false);

      });

  it('never substitutes the Tor and Tor Browser endpoint values',
      async function() {

        const snapshot = createSnapshot();
        snapshot.state.pacMods.localTor = Object.assign(
            {},
            snapshot.state.pacMods.localTor,
            {enabled: false, port: 9150},
        );
        snapshot.state.pacMods.torBrowser = Object.assign(
            {},
            snapshot.state.pacMods.torBrowser,
            {enabled: false, port: 9050},
        );
        const harness = await createHarness({snapshot});
        expect(getInput(harness.root, 'localTor.port').value).to.equal('9150');
        expect(getInput(harness.root, 'torBrowser.port').value).to.equal('9050');

      });

  it('edits Tor Proxy scope independently and counts only usable Proxy methods', async function() {

    const snapshot = createSnapshot();
    snapshot.state.pacMods.ownProxies = [];
    snapshot.state.pacMods.warp.enabled = false;
    Object.assign(snapshot.state.pacMods.localTor,
        {enabled: true, useForProxyRules: false, useForOnion: true, useAsDirectReplacement: false});
    Object.assign(snapshot.state.pacMods.torBrowser,
        {enabled: true, useForProxyRules: true, useForOnion: false, useAsDirectReplacement: true});
    const harness = await createHarness({snapshot});
    const proxies = getSection(harness.root, 'proxy-methods');
    expect(getInput(proxies, 'localTor.useForProxyRules').checked).to.equal(false);
    expect(getInput(proxies, 'torBrowser.useForProxyRules').checked).to.equal(true);
    expect(proxies.querySelector('[data-proxy-availability]').textContent)
        .to.include('1 connection selected');
    getInput(proxies, 'localTor.useForProxyRules').checked = true;
    getInput(proxies, 'localTor.useForProxyRules').dispatch('change');
    expect(proxies.querySelector('[data-proxy-availability]').textContent)
        .to.include('2 connections selected');
    getInput(proxies, 'torBrowser.useForProxyRules').checked = false;
    getInput(proxies, 'torBrowser.useForProxyRules').dispatch('change');
    expect(getInput(proxies, 'localTor.enabled').checked).to.equal(true);
    expect(getInput(proxies, 'torBrowser.enabled').checked).to.equal(true);
    expect(harness.calls.map((call) => call.method)).to.deep.equal(['getState']);
    await findButton(proxies, 'Save proxy settings').onclick();
    const saved = harness.calls.find((call) => call.method === 'setPacMods').params.pacMods;
    expect(saved.localTor.useForProxyRules).to.equal(true);
    expect(saved.localTor.useForOnion).to.equal(true);
    expect(saved.localTor.useAsDirectReplacement).to.equal(false);
    expect(saved.torBrowser.useForProxyRules).to.equal(false);
    expect(saved.torBrowser.useForOnion).to.equal(false);
    expect(saved.torBrowser.useAsDirectReplacement).to.equal(true);
    expect(harness.calls.some((call) => call.method === 'applySavedConfiguration')).to.equal(false);

  });

  it('edits WARP Proxy scope independently without activating its replacement-only draft', async function() {

    const snapshot = createSnapshot();
    snapshot.state.pacMods.ownProxies = [];
    snapshot.state.pacMods.localTor.enabled = false;
    snapshot.state.pacMods.torBrowser.enabled = false;
    Object.assign(snapshot.state.pacMods.warp,
        {enabled: true, useForProxyRules: false, useAsDirectReplacement: true});
    const harness = await createHarness({snapshot});
    const proxies = getSection(harness.root, 'proxy-methods');
    expect(getInput(proxies, 'warp.useForProxyRules').checked).to.equal(false);
    expect(getInput(proxies, 'warp.useAsDirectReplacement').checked).to.equal(true);
    expect(proxies.querySelector('[data-proxy-availability]').textContent)
        .to.include('0 connections selected');
    getInput(proxies, 'warp.useForProxyRules').checked = true;
    getInput(proxies, 'warp.useForProxyRules').dispatch('change');
    expect(proxies.querySelector('[data-proxy-availability]').textContent)
        .to.include('1 connection selected');
    getInput(proxies, 'warp.useForProxyRules').checked = false;
    getInput(proxies, 'warp.useForProxyRules').dispatch('change');
    expect(getInput(proxies, 'warp.enabled').checked).to.equal(true);
    expect(getInput(proxies, 'warp.useAsDirectReplacement').checked).to.equal(true);
    expect(harness.calls.map((call) => call.method)).to.deep.equal(['getState']);
    await findButton(proxies, 'Save proxy settings').onclick();
    const saved = harness.calls.find((call) => call.method === 'setPacMods').params.pacMods.warp;
    expect(saved.enabled).to.equal(true);
    expect(saved.useForProxyRules).to.equal(false);
    expect(saved.useAsDirectReplacement).to.equal(true);
    expect(harness.calls.some((call) => call.method === 'applySavedConfiguration')).to.equal(false);

  });

  it('counts valid WARP candidates in Saved and in the local Draft', async function() {

    const snapshot = createSnapshot();
    snapshot.state.pacMods.localTor.enabled = false;
    snapshot.state.pacMods.torBrowser.enabled = false;
    Object.assign(snapshot.state.pacMods.warp,
        {enabled: true, useForProxyRules: true, proxyString: 'INVALID invalid.example:443'});
    const harness = await createHarness({snapshot});
    const proxies = getSection(harness.root, 'proxy-methods');
    const count = proxies.querySelector('[data-proxy-availability]');
    expect(count.textContent).to.include('0 connections selected');
    const input = getInput(proxies, 'warp.proxyString');
    input.value = 'INVALID invalid.example:443; SOCKS localhost:40000; HTTPS [::1]:40000';
    input.dispatch('input');
    expect(count.textContent).to.include('2 connections selected');
    input.value = '';
    input.dispatch('input');
    expect(count.textContent).to.include('0 connections selected');
    expect(harness.calls.map((call) => call.method)).to.deep.equal(['getState']);

  });

  it('renders compact custom summaries and opens new or invalid editors',
      async function() {

        const snapshot = createSnapshot();
        snapshot.state.pacMods.ownProxies = [{
          enabled: true,
          type: 'HTTPS',
          host: 'first.example',
          port: 443,
          username: 'stored-user',
          hasPassword: true,
          credentialRef: {
            index: 0,
            revision: 4,
            type: 'HTTPS',
            host: 'first.example',
            port: 443,
            username: 'stored-user',
          },
          note: '',
        }, {
          enabled: false,
          type: 'SOCKS5',
          host: 'second.example',
          port: 1080,
          username: '',
          hasPassword: false,
          note: '',
        }];
        const harness = await createHarness({snapshot});
        const proxies = getSection(harness.root, 'proxy-methods');
        let rows = proxies.querySelectorAll('.proxy-row');
        expect(rows).to.have.length(2);
        expect(rows.every((row) => row.querySelector(
            '[data-proxy-editor]',
        ).hidden)).to.equal(true);
        expect(rows[0].textContent).to.include('HTTPS · first.example:443');
        expect(rows[0].textContent).to.include('Authentication configured');
        expect(rows[0].textContent).to.not.include('stored-user');
        expect(getInput(rows[0], 'proxy.password').value).to.equal('');

        rows[0].querySelector('[data-proxy-edit]').onclick();
        expect(rows[0].querySelector('[data-proxy-editor]').hidden)
            .to.equal(false);
        expect(rows[0].querySelector('[data-proxy-edit]')
            .getAttribute('aria-expanded')).to.equal('true');

        findButton(proxies, 'Add custom proxy server').onclick();
        rows = proxies.querySelectorAll('.proxy-row');
        expect(rows).to.have.length(3);
        expect(rows[2].querySelector('[data-proxy-editor]').hidden)
            .to.equal(false);
        expect(getInput(rows[2], 'proxy.type').value).to.equal('PROXY');
        expect(getInput(rows[2], 'proxy.port').value).to.equal('8080');
        await findButton(proxies, 'Save proxy settings').onclick();
        const invalidHost = getInput(rows[2], 'proxy.host');
        expect(invalidHost.getAttribute('aria-invalid')).to.equal('true');
        expect(harness.document.activeElement).to.equal(invalidHost);
        expect(rows[2].textContent).to.include('Needs attention');
        expect(harness.calls.some((call) =>
          call.method === 'applySavedConfiguration',
        )).to.equal(false);

      });

  it('separates applied, cleared, and external ownership actions',
      async function() {

        const applied = await createHarness();
        expect(applied.root.textContent).to.include('Routing is active');
        expect(findButton(applied.root, 'Turn off extension proxy')).to.exist;
        const clearedSnapshot = createSnapshot();
        clearedSnapshot.state.proxyApply = {status: 'cleared'};
        clearedSnapshot.state.proxyControl = {
          levelOfControl: 'controllable_by_this_extension',
          canControl: true,
          controlledByThisExtension: false,
        };
        clearedSnapshot.proxy.proxyApply = clearedSnapshot.state.proxyApply;
        clearedSnapshot.proxy.proxyControl =
          clearedSnapshot.state.proxyControl;
        const cleared = await createHarness({snapshot: clearedSnapshot});
        expect(cleared.root.textContent).to.include('Routing is turned off');
        expect(findButton(cleared.root, 'Apply and turn on')).to.exist;
        const externalSnapshot = createSnapshot();
        externalSnapshot.state.proxyApply = {status: 'idle'};
        externalSnapshot.state.proxyControl = {
          levelOfControl: 'controlled_by_other_extensions',
          canControl: false,
          controlledByThisExtension: false,
        };
        externalSnapshot.proxy.proxyControl =
          externalSnapshot.state.proxyControl;
        externalSnapshot.proxy.proxyApply = externalSnapshot.state.proxyApply;
        const external = await createHarness({
          snapshot: externalSnapshot,
          rpcHandler: async (method) => {
            if (method === 'getState') {
              return externalSnapshot;
            }
            if (method === 'clearProxy') {
              externalSnapshot.state.proxyApply = {status: 'cleared'};
              externalSnapshot.proxy.proxyApply =
                externalSnapshot.state.proxyApply;
              return {
                ok: true,
                status: 'cleared',
                cleanupStatus: 'deferred',
              };
            }
            return {ok: true};
          },
        });
        expect(external.root.textContent).to.include(
            'Another extension or browser policy controls proxy settings',
        );
        expect(findButton(external.root, 'Apply')).not.to.exist;
        const turnOff = findButton(external.root, 'Turn off extension proxy');
        expect(turnOff).to.exist;

        await turnOff.onclick();
        await flush();

        expect(external.calls.map((call) => call.method)).to.include('clearProxy');
        expect(external.root.textContent).to.include('Routing is turned off');
        expect(external.root.textContent).to.include(
            'The other extension or policy remains in control',
        );
        expect(findButton(external.root, 'Turn off extension proxy')).not.to.exist;

      });

  it('updates external ownership after the page is already open',
      async function() {

        const harness = await createHarness();
        expect(findButton(harness.root, 'Turn off extension proxy')).to.exist;
        const external = createSnapshot();
        external.state.proxyControl = {
          levelOfControl: 'controlled_by_other_extensions',
          canControl: false,
          controlledByThisExtension: false,
        };
        external.proxy.proxyControl = external.state.proxyControl;
        harness.setSnapshot(external);
        harness.dispatchProxyChange();
        await flush();
        expect(harness.root.textContent).to.include(
            'Another extension or browser policy controls proxy settings',
        );
        expect(findButton(harness.root, 'Apply')).not.to.exist;
        expect(findButton(harness.root, 'Turn off extension proxy')).to.exist;
        expect(harness.calls.filter((call) => call.method === 'getState'))
            .to.have.length(2);

      });

  it('uses one guarded normal apply workflow', async function() {

    const snapshot = createSnapshot();
    snapshot.state.proxyApply = {status: 'cleared'};
    snapshot.proxy.proxyApply = snapshot.state.proxyApply;
    snapshot.state.proxyControl = {
      levelOfControl: 'controllable_by_this_extension',
      canControl: true,
      controlledByThisExtension: false,
    };
    snapshot.proxy.proxyControl = snapshot.state.proxyControl;
    const gate = deferred();
    const harness = await createHarness({
      snapshot,
      rpcHandler(method) {

        if (method === 'getState') {
          return snapshot;
        }
        if (method === 'applySavedConfiguration') {
          return gate.promise;
        }
        return {ok: true};

      },
    });
    const apply = findButton(harness.root, 'Apply and turn on');
    const first = apply.onclick();
    const second = apply.onclick();
    expect(harness.calls.filter((call) =>
      call.method === 'applySavedConfiguration',
    )).to.have.length(1);
    gate.resolve({ok: true, status: 'applied'});
    await Promise.all([first, second]);
    expect(harness.calls.find((call) =>
      call.method === 'applySavedConfiguration',
    ).params).to.deep.equal({expectedRevision: 4, expectedEffectiveId: null});

  });

  it('prevents duplicate clear workflows', async function() {

    const snapshot = createSnapshot();
    const gate = deferred();
    const harness = await createHarness({
      snapshot,
      rpcHandler(method) {

        if (method === 'getState') {
          return snapshot;
        }
        if (method === 'clearProxy') {
          return gate.promise;
        }
        return {ok: true};

      },
    });
    const clear = findButton(harness.root, 'Turn off extension proxy');
    const first = clear.onclick();
    const second = clear.onclick();
    expect(harness.calls.filter((call) => call.method === 'clearProxy'))
        .to.have.length(1);
    gate.resolve({ok: true, status: 'cleared'});
    await Promise.all([first, second]);

  });

  it('preserves a provider draft after field validation fails',
      async function() {

        const harness = await createHarness();
        const name = getInput(harness.root, 'newProvider.label');
        const urls = getInput(harness.root, 'newProvider.urls');
        name.value = 'Draft source';
        name.dispatch('input');
        urls.value = 'http://remote.example/private.pac?token=secret';
        urls.dispatch('input');
        await findButton(harness.root, 'Save and select').onclick();
        expect(name.value).to.equal('Draft source');
        expect(urls.value).to.include('token=secret');
        expect(urls.getAttribute('aria-invalid')).to.equal('true');
        expect(harness.calls.some((call) =>
          call.method === 'addCustomPacProvider',
        )).to.equal(false);

      });

  it('preserves a provider draft after a stale RPC rejection',
      async function() {

        const harness = await createHarness({
          rpcHandler(method) {

            if (method === 'getState') {
              return createSnapshot();
            }
            const error = new Error('Proxy credential state is stale.');
            error.code = 'RPC_FAILED';
            throw error;

          },
        });
        const name = getInput(harness.root, 'newProvider.label');
        const urls = getInput(harness.root, 'newProvider.urls');
        name.value = 'Preserved source';
        name.dispatch('input');
        urls.value = 'https://pac.example/proxy.pac';
        urls.dispatch('input');
        await findButton(harness.root, 'Save and select').onclick();
        expect(name.value).to.equal('Preserved source');
        expect(harness.root.textContent).to.include('older settings');

      });

  it('adds, selects, edits, and deletes custom providers explicitly',
      async function() {

        const snapshot = createSnapshot();
        const sourceUrl = 'https://pac.example/one.pac?token=synthetic-editor';
        const custom = {
          key: 'custom:one',
          label: 'Custom one',
          description: 'Private source',
          urlCount: 1,
          enabled: true,
          type: 'custom',
        };
        snapshot.providers.push(custom);
        const harness = await createHarness({
          snapshot,
          hash: '#routing-sources',
          rpcHandler(method) {

            if (method === 'getState') {
              return snapshot;
            }
            if (method === 'addCustomPacProvider') {
              return {ok: true, savedRevision: 7, provider: {key: 'custom:new'}};
            }
            if (method === 'getCustomPacProviderEditor') {
              return {urls: [sourceUrl]};
            }
            if (method === 'updateCustomPacProvider') {
              return {ok: true, status: 'updated'};
            }
            if (method === 'deleteCustomPacProvider') {
              return {ok: true, selectedProviderCleared: false};
            }
            return {ok: true};

          },
        });
        const newName = getInput(harness.root, 'newProvider.label');
        const newUrls = getInput(harness.root, 'newProvider.urls');
        newName.value = 'New source';
        newName.dispatch('input');
        newUrls.value = 'https://pac.example/new.pac';
        newUrls.dispatch('input');
        await findButton(harness.root, 'Save and select').onclick();
        expect(harness.calls.map((call) => call.method)).to.include.members([
          'addCustomPacProvider',
          'setCurrentPacProvider',
        ]);
        expect(harness.calls.find((call) => call.method === 'setCurrentPacProvider')
            .params.expectedRevision).to.equal(7);
        expect(harness.calls.some((call) => call.method === 'getCustomPacProviderEditor'))
            .to.equal(false);
        const editor = harness.root.querySelector('[data-disclosure-key="provider-custom:one"]');
        editor.open = true;
        editor.dispatch('toggle');
        await flush();
        const customUrls = getInput(harness.root, 'provider.custom:one.urls');
        expect(customUrls.value).to.equal(sourceUrl);
        expect(harness.calls.filter((call) => call.method === 'getCustomPacProviderEditor')
            .map((call) => call.params.key)).to.deep.equal(['custom:one']);
        const customName = getInput(
            harness.root,
            'provider.custom:one.label',
        );
        customName.value = 'Edited source';
        customName.dispatch('input');
        customUrls.value = 'https://pac.example/draft.pac?token=synthetic-editor';
        customUrls.dispatch('input');
        harness.dispatchStorageChange();
        await flush();
        expect(getInput(harness.root, 'provider.custom:one.urls').value).to.equal(customUrls.value);
        await findButton(harness.root, 'Save source').onclick();
        expect(harness.calls.some((call) =>
          call.method === 'updateCustomPacProvider' &&
          call.params.label === 'Edited source' &&
          call.params.urls[0] === customUrls.value,
        )).to.equal(true);
        await findButton(harness.root, 'Delete source').onclick();
        expect(harness.calls.some((call) =>
          call.method === 'deleteCustomPacProvider' &&
          call.params.key === 'custom:one',
        )).to.equal(true);

      });

  it('warns and clears selection when deleting the selected source',
      async function() {

        const snapshot = createSnapshot();
        snapshot.providers = [{
          key: 'custom:selected',
          label: 'Selected custom',
          description: '',
          urls: ['https://pac.example/selected.pac'],
          enabled: true,
          type: 'custom',
        }];
        snapshot.state.currentPacProviderKey = 'custom:selected';
        let confirmation = '';
        const harness = await createHarness({
          snapshot,
          confirm(message) {

            confirmation = message;
            return true;

          },
          rpcHandler(method) {

            if (method === 'getState') {
              return snapshot;
            }
            if (method === 'deleteCustomPacProvider') {
              return {ok: true, selectedProviderCleared: true};
            }
            return {ok: true};

          },
        });
        await findButton(harness.root, 'Delete source').onclick();
        expect(confirmation).to.include('source selection will be cleared');
        expect(harness.calls.some((call) =>
          call.method === 'deleteCustomPacProvider',
        )).to.equal(true);

      });

  it('does not overwrite a dirty draft during a background refresh',
      async function() {

        const first = createSnapshot();
        const second = createSnapshot();
        second.state.pacMods.credentialRevision = 5;
        let current = first;
        const harness = await createHarness({
          rpcHandler(method) {

            if (method === 'getState') {
              return current;
            }
            return {ok: true};

          },
        });
        const pattern = getInput(harness.root, 'siteRule.pattern');
        pattern.value = 'draft.example';
        pattern.dispatch('input');
        current = second;
        harness.document.dispatch('visibilitychange');
        await flush();
        expect(pattern.value).to.equal('draft.example');
        expect(harness.root.textContent).to.include(
            'Saved settings changed while you were editing',
        );

      });

  it('marks a custom-source draft conflicted after a remote edit',
      async function() {

        const first = createSnapshot();
        first.providers.push({
          key: 'custom-1',
          label: 'Original source',
          description: '',
          urlCount: 1,
          updatedAt: 1,
          enabled: true,
          type: 'custom',
        });
        const second = createSnapshot();
        second.providers.push(Object.assign({}, first.providers[1], {
          updatedAt: 2,
        }));
        let current = first;
        const harness = await createHarness({
          hash: '#routing-sources',
          rpcHandler(method) {

            if (method === 'getCustomPacProviderEditor') {
              return {urls: ['https://source.example/proxy.pac']};
            }
            return method === 'getState' ? current : {ok: true};

          },
        });
        const editor = harness.root.querySelector('[data-disclosure-key="provider-custom-1"]');
        editor.open = true;
        editor.dispatch('toggle');
        await flush();
        const label = getInput(harness.root, 'provider.custom-1.label');
        label.value = 'Local source';
        label.dispatch('input');
        current = second;
        harness.dispatchStorageChange();
        await flush();
        expect(label.value).to.equal('Local source');
        expect(harness.root.textContent).to.include(
            'Saved settings changed while you were editing',
        );

      });

  it('preserves a stale PAC draft across section navigation',
      async function() {

        const snapshot = createSnapshot();
        const harness = await createHarness({
          snapshot,
          rpcHandler(method) {

            if (method === 'getState') {
              return snapshot;
            }
            if (method === 'setPacMods') {
              const error = new Error('Proxy credential state is stale.');
              error.code = 'RPC_FAILED';
              throw error;
            }
            return {ok: true};

          },
        });
        const host = getInput(harness.root, 'localTor.host');
        host.value = 'stale-draft.example';
        host.dispatch('input');
        harness.location.hash = '#diagnostics';
        harness.context.window.dispatch('hashchange');
        await findButton(harness.root, 'Save proxy settings').onclick();
        harness.location.hash = '#proxy-methods';
        harness.context.window.dispatch('hashchange');
        expect(getInput(harness.root, 'localTor.host').value)
            .to.equal('stale-draft.example');
        expect(harness.root.textContent).to.include('older settings');

      });

  it('updates the baseline after a successful site-rule save',
      async function() {

        const snapshot = createSnapshot();
        const harness = await createHarness({
          snapshot,
          rpcHandler(method, params) {

            if (method === 'getState') {
              return snapshot;
            }
            if (method === 'setPacMods') {
              snapshot.state.pacMods = params.pacMods;
              snapshot.state.pacMods.credentialRevision += 1;
              return {ok: true};
            }
            return {ok: true};

          },
        });
        const pattern = getInput(harness.root, 'siteRule.pattern');
        pattern.value = 'new.example';
        pattern.dispatch('input');
        await findButton(harness.root, 'Add rule').onclick();
        expect(harness.calls.some((call) =>
          call.method === 'setPacMods' &&
          call.params.pacMods.exceptions.some((rule) =>
            rule.pattern === 'new.example',
          ),
        )).to.equal(true);
        expect(harness.root.textContent).not.to.include(
            'section has unsaved changes',
        );

      });

  it('explains a full list without losing a one-site draft', async function() {
    const snapshot = createSnapshot();
    const harness = await createHarness({
      snapshot,
      rpcHandler(method) {
        if (method === 'getState') return snapshot;
        if (method === 'setPacMods') {
          throw Object.assign(new Error('sensitive internal message'), {code: 'RULE_COUNT_LIMIT'});
        }
        return {ok: true};
      },
    });
    const field = getInput(harness.root, 'siteRule.pattern');
    field.value = 'new.example';
    field.dispatch('input');
    await findButton(harness.root, 'Add rule').onclick();
    expect(harness.root.textContent).to.include('rule limit');
    expect(harness.root.textContent).not.to.include('sensitive internal message');
    expect(getInput(harness.root, 'siteRule.pattern').value).to.equal('new.example');
  });

  it('rejects empty site masks and accepts global, wildcard and exact site rules',
      async function() {

        for (const [value, valid] of [
          ['*..', false], ['*.', false], ['*...', false], ['*', true],
          ['*.example.org.', true], ['example.org', true],
          ['bad..example', false], ['one.example:443', false], ['*.localhost', false],
        ]) {
          const harness = await createHarness({snapshot: createSnapshot()});
          const pattern = getInput(harness.root, 'siteRule.pattern');
          pattern.value = value;
          pattern.dispatch('input');
          await findButton(harness.root, 'Add rule').onclick();
          const save = harness.calls.find(({method}) => method === 'setPacMods');
          if (valid) {
            expect(save.params.pacMods.exceptions.some((rule) => rule.pattern === value.replace(/\.$/u, '')))
                .to.equal(true, value);
          } else {
            expect(save, value).not.to.exist;
            expect(pattern.getAttribute('aria-invalid'), value).to.equal('true');
          }
        }

      });

  it('normalizes an internationalized site scope without losing the draft',
      async function() {

        const snapshot = createSnapshot();
        const harness = await createHarness({snapshot});
        const pattern = getInput(harness.root, 'siteRule.pattern');
        pattern.value = 'пример.рф';
        pattern.dispatch('input');
        expect(harness.root.textContent).to.include(
            'xn--e1afmkfd.xn--p1ai',
        );
        await findButton(harness.root, 'Add rule').onclick();
        const save = harness.calls.find((call) =>
          call.method === 'setPacMods',
        );
        expect(save.params.pacMods.exceptions.some((rule) =>
          rule.pattern === 'xn--e1afmkfd.xn--p1ai',
        )).to.equal(true);

      });

  it('edits and removes one site rule without changing unrelated rules',
      async function() {

        const snapshot = createSnapshot();
        snapshot.state.pacMods.exceptions.push({
          pattern: 'keep.example',
          action: 'DIRECT',
          enabled: true,
          note: '',
        });
        const saved = [];
        const harness = await createHarness({
          snapshot,
          rpcHandler(method, params) {

            if (method === 'getState') {
              return snapshot;
            }
            if (method === 'setPacMods') {
              saved.push(params.pacMods);
              return {ok: true};
            }
            return {ok: true};

          },
        });
        const action = getInput(
            harness.root,
            'site-rule:0:proxy.example.action',
        );
        action.value = 'DIRECT';
        action.dispatch('change');
        await findButton(harness.root, 'Save rule').onclick();
        expect(saved[0].exceptions[0].action).to.equal('DIRECT');
        expect(saved[0].exceptions[1].pattern).to.equal('keep.example');
        await findButton(harness.root, 'Remove rule').onclick();
        expect(saved[1].exceptions).to.deep.equal([{
          pattern: 'keep.example',
          action: 'DIRECT',
          enabled: true,
          note: '',
        }]);

      });

  it('lists imported rules and edits only the chosen row without duplicating a bucket',
      async function() {

        const snapshot = createSnapshot();
        const mods = snapshot.state.pacMods;
        mods.exceptions = [];
        mods.rules = [
          {pattern: '*', action: 'DIRECT', enabled: true, note: 'global'},
          {pattern: 'sub.example.com', action: 'PROXY', enabled: true, note: 'one'},
        ];
        const writes = [];
        const harness = await createHarness({
          snapshot,
          rpcHandler(method, params) {
            if (method === 'getState') return snapshot;
            if (method === 'setPacMods') writes.push(params.pacMods);
            return {ok: true};
          },
        });
        expect(getInput(harness.root, 'site-rule:1:sub.example.com.action').value)
            .to.equal('PROXY');
        const action = getInput(harness.root, 'site-rule:0:*.action');
        action.value = 'AUTO';
        action.dispatch('change');
        await findButton(harness.root, 'Save rule').onclick();
        expect(writes[0].rules).to.deep.equal([mods.rules[1]]);
        expect(writes[0].exceptions).to.deep.equal([]);
        await findButton(harness.root, 'Remove rule').onclick();
        expect(writes[1].rules).to.deep.equal([mods.rules[1]]);
        expect(writes[1].exceptions).to.deep.equal([]);

      });

  it('keeps Apply unavailable until the just-saved rules have been read back', async function() {
    const current = createSnapshot();
    current.configuration = {active: true, effectiveId: 'generation-a', savedRevision: 7,
      pending: true, blocked: false, applying: false, pendingCategories: ['siteRules']};
    current.state.savedRevision = 7;
    const refreshed = deferred();
    let reads = 0;
    const h = await createHarness({rpcHandler(method) {
      if (method === 'getState') return ++reads === 1 ? current : refreshed.promise;
      return {ok: true};
    }});
    const oldButton = findButton(h.root.querySelector('#global-action-bar'), 'Apply');
    const field = getInput(h.root, 'siteRule.pattern');
    field.value = 'new.example';
    field.dispatch('input');
    const save = findButton(h.root, 'Add rule').onclick();
    await flush();
    h.location.hash = '#overview';
    h.context.window.dispatch('hashchange');
    const during = findButton(h.root.querySelector('#global-action-bar'), 'Apply');
    expect(!during || during.disabled).to.equal(true);
    await oldButton.onclick();
    expect(h.calls.some((item) => item.method === 'applySavedConfiguration')).to.equal(false);
    const fresh = createSnapshot();
    fresh.state.savedRevision = 8;
    fresh.configuration = Object.assign({}, current.configuration, {savedRevision: 8});
    refreshed.resolve(fresh);
    await save;
    const next = findButton(h.root.querySelector('#global-action-bar'), 'Apply');
    expect(next.disabled).to.equal(false);
    await next.onclick();
    expect(h.calls.find((item) => item.method === 'applySavedConfiguration')
        .params.expectedRevision).to.equal(8);
  });

  it('prevents duplicate site-rule mutations while one is pending',
      async function() {

        const gate = deferred();
        const snapshot = createSnapshot();
        const harness = await createHarness({
          snapshot,
          rpcHandler(method) {

            if (method === 'getState') {
              return snapshot;
            }
            if (method === 'setPacMods') {
              return gate.promise;
            }
            return {ok: true};

          },
        });
        const pattern = getInput(harness.root, 'siteRule.pattern');
        pattern.value = 'pending.example';
        pattern.dispatch('input');
        const add = findButton(harness.root, 'Add rule');
        const first = add.onclick();
        const second = add.onclick();
        expect(harness.calls.filter((call) =>
          call.method === 'setPacMods',
        )).to.have.length(1);
        gate.resolve({ok: true});
        await Promise.all([first, second]);

      });

  it('keeps a large site-rule list deterministic and filterable',
      async function() {

        const snapshot = createSnapshot();
        snapshot.state.pacMods.exceptions = Array.from(
            {length: 400},
            (unused, index) => ({
              pattern: `site-${String(index).padStart(3, '0')}.example`,
              action: index % 2 ? 'DIRECT' : 'PROXY',
              enabled: true,
              note: `Rule ${index}`,
            }),
        );
        const harness = await createHarness({snapshot});
        const section = getSection(harness.root, 'site-rules');
        const rows = section.querySelectorAll('[data-rule-search]');
        const size = require('../../shared/site-rule-list').PAGE_SIZE;
        expect(rows).to.have.length(size);
        expect(rows.map((row) => row.dataset.ruleSearch))
            .to.deep.equal(rows.map((row) => row.dataset.ruleSearch).sort());
        const note = getInput(section, 'site-rule:0:site-000.example.note');
        note.value = 'draft';
        note.dispatch('input');
        findButton(section, 'Next').onclick();
        expect(section.querySelectorAll('[data-rule-search]')[0].dataset.ruleSearch)
            .to.include('site-040.example');
        const filter = getInput(section, 'siteRule.filter');
        filter.value = 'site-399.example';
        filter.dispatch('input');
        const filtered = section.querySelectorAll('[data-rule-search]');
        expect(filtered).to.have.length(1);
        expect(filtered[0].dataset.ruleSearch).to.include('site-399.example');
        filter.value = '';
        filter.dispatch('input');
        expect(getInput(section, 'site-rule:0:site-000.example.note').value).to.equal('draft');
        expect(harness.calls.every((call) => call.method === 'getState')).to.equal(true);

      });

  it('does not rebase a newly paged editor onto a different saved rule', async function() {
    const snapshot = createSnapshot();
    snapshot.state.pacMods.exceptions = Array.from({length: 55}, (_, i) =>
      ({pattern: 'before-' + i + '.test', action: 'DIRECT', enabled: true, note: ''}));
    const h = await createHarness({snapshot, hash: '#site-rules'});
    const form = getSection(h.root, 'site-rules');
    const first = getInput(form, 'site-rule:0:before-0.test.note');
    first.value = 'local';
    first.dispatch('input');
    snapshot.state.savedRevision++;
    snapshot.state.pacMods.exceptions = snapshot.state.pacMods.exceptions.slice(1);
    h.dispatchStorageChange();
    await flush();
    findButton(form, 'Next').onclick();
    const row = form.querySelectorAll('[data-rule-search]')[0];
    const last = getInput(row, 'site-rule:40:before-40.test.note');
    last.value = 'do not overwrite';
    last.dispatch('input');
    await findButton(row, CATALOGS.en.optionsSaveRule.message).onclick();
    expect(h.calls.every((call) => call.method === 'getState')).to.equal(true);
  });

  it('retains off-page allowlist rows and flags when saving an edited result', async function() {
    const snapshot = createSnapshot();
    const entries = Array.from({length: 91}, (_, i) =>
      ({pattern: 'entry-' + i + '.test', note: 'note' + i, enabled: i !== 0}));
    snapshot.state.pacMods.whitelist = entries;
    const h = await createHarness({snapshot, hash: '#advanced'});
    const form = getSection(h.root, 'advanced');
    const filter = getInput(form, 'whitelist.filter');
    const note = getInput(form, 'whitelist.note');
    note.value = 'off-page edit';
    note.dispatch('input');
    filter.value = 'entry-90.test';
    filter.dispatch('input');
    const last = getInput(form, 'whitelist.pattern');
    expect(last.value).to.equal('entry-90.test');
    last.value = 'edited.example';
    last.dispatch('input');
    await findButton(form, CATALOGS.en.optionsSaveAdvancedPacRules.message).onclick();
    const list = h.calls.find((call) => call.method === 'setPacMods').params.pacMods.whitelist;
    expect(list.length).to.equal(entries.length);
    expect(list[0]).to.deep.equal({pattern: 'entry-0.test', note: 'off-page edit', enabled: false});
    expect(list[90].pattern).to.equal('edited.example');
    expect(list[1]).to.deep.equal(entries[1]);
  });

  it('normalizes only the edited allowlist row when it shares a legacy spelling', async function() {
    const snapshot = createSnapshot();
    const legacy = {pattern: 'пример.рф', note: 'keep', enabled: false};
    snapshot.state.pacMods.whitelist = [{pattern: 'old.example', note: '', enabled: true}, legacy];
    const h = await createHarness({snapshot, hash: '#advanced'});
    const form = getSection(h.root, 'advanced');
    const first = getInput(form, 'whitelist.pattern');
    first.value = legacy.pattern;
    first.dispatch('input');
    await findButton(form, CATALOGS.en.optionsSaveAdvancedPacRules.message).onclick();
    const list = h.calls.find((call) => call.method === 'setPacMods').params.pacMods.whitelist;
    expect(list).to.deep.equal([
      {pattern: 'xn--e1afmkfd.xn--p1ai', note: '', enabled: true},
      legacy,
    ]);
  });

  it('uses explicit password preservation without rendering a password',
      async function() {

        const snapshot = createSnapshot();
        const credentialRef = {
          index: 0,
          revision: 4,
          type: 'HTTPS',
          host: 'proxy.example',
          port: 443,
          username: 'proxy-user',
        };
        snapshot.state.pacMods.ownProxies = [{
          enabled: true,
          type: 'HTTPS',
          host: 'proxy.example',
          port: 443,
          username: 'proxy-user',
          hasPassword: true,
          credentialRef,
          note: '',
        }];
        const harness = await createHarness({snapshot});
        const username = getInput(harness.root, 'proxy.username');
        const password = getInput(harness.root, 'proxy.password');
        expect(password.type).to.equal('password');
        expect(password.value).to.equal('');
        expect(password.autocomplete).to.equal('new-password');
        expect(harness.root.textContent).not.to.include('***');
        username.value = 'updated-user';
        username.dispatch('input');
        await findButton(harness.root, 'Save proxy settings').onclick();
        const save = harness.calls.find((call) => call.method === 'setPacMods');
        expect(save.params.pacMods.ownProxies[0]).to.include({
          password: '***',
          hasPassword: true,
          username: 'updated-user',
        });
        expect(save.params.pacMods.ownProxies[0].credentialRef)
            .to.deep.equal(credentialRef);

      });

  it('supports explicit password replacement and removal intents',
      async function() {

        const snapshot = createSnapshot();
        snapshot.state.pacMods.ownProxies = [{
          enabled: true,
          type: 'HTTPS',
          host: 'proxy.example',
          port: 443,
          username: 'proxy-user',
          hasPassword: true,
          credentialRef: {
            index: 0,
            revision: 4,
            type: 'HTTPS',
            host: 'proxy.example',
            port: 443,
            username: 'proxy-user',
          },
          note: '',
        }];
        const harness = await createHarness({snapshot});
        const mode = getInput(harness.root, 'proxy.passwordMode');
        const password = getInput(harness.root, 'proxy.password');
        mode.value = 'replace';
        mode.dispatch('change');
        password.value = 'synthetic replacement';
        password.dispatch('input');
        await findButton(harness.root, 'Save proxy settings').onclick();
        const save = harness.calls.find((call) => call.method === 'setPacMods');
        expect(save.params.pacMods.ownProxies[0].password)
            .to.equal('synthetic replacement');
        expect(save.params.pacMods.ownProxies[0]).not.to.have.property(
            'credentialRef',
        );
        expect(getInput(harness.root, 'proxy.password').value).to.equal('');

        const removalSnapshot = createSnapshot();
        removalSnapshot.state.pacMods.ownProxies = JSON.parse(JSON.stringify(
            snapshot.state.pacMods.ownProxies,
        ));
        const removal = await createHarness({snapshot: removalSnapshot});
        const removeMode = getInput(removal.root, 'proxy.passwordMode');
        removeMode.value = 'remove';
        removeMode.dispatch('change');
        await findButton(removal.root, 'Save proxy settings').onclick();
        const removalSave = removal.calls.find((call) =>
          call.method === 'setPacMods',
        );
        expect(removalSave.params.pacMods.ownProxies[0].password).to.equal('');
        expect(removalSave.params.pacMods.ownProxies[0]).not.to.have.property(
            'credentialRef',
        );
        expect(removalSave.params.pacMods.ownProxies[0]).not.to.have.property(
            'hasPassword',
        );

      });

  it('reorders own proxies with keyboard-operable buttons',
      async function() {

        const snapshot = createSnapshot();
        snapshot.state.pacMods.ownProxies = [
          {
            enabled: true,
            type: 'HTTPS',
            host: 'first.example',
            port: 443,
            username: '',
            hasPassword: false,
            note: '',
          },
          {
            enabled: true,
            type: 'HTTPS',
            host: 'second.example',
            port: 443,
            username: '',
            hasPassword: false,
            note: '',
          },
        ];
        const harness = await createHarness({snapshot});
        const up = harness.root.querySelectorAll('[data-proxy-move="up"]');
        const down = harness.root.querySelectorAll(
            '[data-proxy-move="down"]',
        );
        expect(up[0].disabled).to.equal(true);
        expect(down[1].disabled).to.equal(true);
        down[0].onclick();
        await findButton(harness.root, 'Save proxy settings').onclick();
        const save = harness.calls.find((call) =>
          call.method === 'setPacMods',
        );
        expect(save.params.pacMods.ownProxies.map((proxy) => proxy.host))
            .to.deep.equal(['second.example', 'first.example']);

      });

  it('requires a password decision when a credential endpoint changes',
      async function() {

        const snapshot = createSnapshot();
        snapshot.state.pacMods.ownProxies = [{
          enabled: true,
          type: 'HTTPS',
          host: 'proxy.example',
          port: 443,
          username: 'proxy-user',
          hasPassword: true,
          credentialRef: {
            index: 0,
            revision: 4,
            type: 'HTTPS',
            host: 'proxy.example',
            port: 443,
            username: 'proxy-user',
          },
          note: '',
        }];
        const harness = await createHarness({snapshot});
        const host = getInput(harness.root, 'proxy.host');
        host.value = 'new-proxy.example';
        host.dispatch('input');
        await findButton(harness.root, 'Save proxy settings').onclick();
        const mode = getInput(harness.root, 'proxy.passwordMode');
        expect(mode.getAttribute('aria-invalid')).to.equal('true');
        expect(harness.calls.some((call) => call.method === 'setPacMods'))
            .to.equal(false);

      });

  it('discards dirty drafts only after explicit confirmation',
      async function() {

        let confirmations = 0;
        const harness = await createHarness({
          confirm() {

            confirmations += 1;
            return true;

          },
        });
        const name = getInput(harness.root, 'newProvider.label');
        name.value = 'Discard me';
        name.dispatch('input');
        await findButton(harness.root, 'Discard edits').onclick();
        expect(confirmations).to.equal(1);
        expect(getInput(harness.root, 'newProvider.label').value).to.equal('');
        expect(harness.calls.map((call) => call.method)).to.deep.equal([
          'getState',
        ]);

      });

  it('renders hostile text as text and keeps diagnostics redacted',
      async function() {

        const snapshot = createSnapshot();
        snapshot.proxyAuthBinding = {status: 'unavailable', reason: 'storage_unavailable'};
        snapshot.providers.push({
          key: 'custom:hostile',
          label: '<img src=x onerror=alert(1)>',
          description: '<script>bad()</script>',
          urls: ['https://pac.example/private.pac?token=private'],
          enabled: true,
          type: 'custom',
        });
        snapshot.state.currentPacProviderKey = 'custom:hostile';
        snapshot.state.pacMods.ownProxies = [{
          enabled: true,
          type: 'HTTPS',
          host: '<svg/onload=host()>',
          port: 443,
          username: '"><img src=x onerror=user()>',
          hasPassword: false,
          note: '<script>note()</script>',
        }];
        const harness = await createHarness({
          snapshot,
          rpcHandler(method) {

            if (method === 'getState') {
              return snapshot;
            }
            if (method === 'checkProxyHealth') {
              throw new Error(
                  'https://private.example/pac?token=synthetic-secret',
              );
            }
            return {ok: true};

          },
        });
        expect(harness.root.querySelectorAll('script')).to.have.length(0);
        expect(getInput(harness.root, 'proxy.host').value)
            .to.equal('<svg/onload=host()>');
        expect(getInput(harness.root, 'proxy.username').value)
            .to.equal('"><img src=x onerror=user()>');
        const diagnostics = getSection(
            harness.root,
            'maintenance',
        ).querySelector('#diagnostics');
        expect(harness.root.textContent).to.include(
            '<img src=x onerror=alert(1)>',
        );
        expect(diagnostics.textContent).not.to.include('token=private');
        expect(diagnostics.textContent).not.to.include('hidden');
        expect(diagnostics.textContent).not.to.match(/artifact(?:Ref|:)/i);
        expect(diagnostics.textContent).not.to.match(/sha-?256/i);
        expect(diagnostics.textContent).to.include('Proxy sign-in');
        expect(diagnostics.textContent).to.include('could not be verified');
        expect(diagnostics.textContent).to.include('Restart the browser');
        await findButton(harness.root, 'Check connection').onclick();
        expect(harness.root.textContent).not.to.include('synthetic-secret');
        expect(harness.document.title).not.to.include('synthetic-secret');

      });

  it('discards an older response before processing the queued visibility refresh',
      async function() {

        const oldGate = deferred();
        const initial = createSnapshot();
        const old = createSnapshot();
        old.providers[0].label = 'Old source';
        const newer = createSnapshot();
        newer.providers[0].label = 'Newer source';
        let calls = 0;
        const harness = await createHarness({
          rpcHandler(method) {

            if (method !== 'getState') {
              return {ok: true};
            }
            calls += 1;
            if (calls === 1) {
              return initial;
            }
            return calls === 2 ? oldGate.promise : newer;

          },
        });
        harness.document.dispatch('visibilitychange');
        await flush();
        harness.document.dispatch('visibilitychange');
        await flush();
        expect(calls).to.equal(2);
        expect(harness.root.textContent).not.to.include('Old source');
        oldGate.resolve(old);
        await flush();
        expect(calls).to.equal(3);
        expect(harness.root.textContent).to.include('Newer source');
        expect(harness.root.textContent).not.to.include('Old source');

      });

  it('recovers from a worker restart without writing or losing the page',
      async function() {

        const snapshot = createSnapshot();
        let reads = 0;
        const harness = await createHarness({
          rpcHandler(method) {

            if (method === 'getState') {
              reads += 1;
              if (reads === 1) {
                throw new Error('Worker stopped');
              }
              return snapshot;
            }
            return {ok: true};

          },
        });
        expect(harness.root.textContent).to.include('Could not load settings');
        await findButton(harness.root, 'Retry').onclick();
        await flush();
        expect(harness.root.textContent).to.include('Overview');
        expect(harness.calls.map((call) => call.method)).to.deep.equal([
          'getState',
          'getState',
        ]);

      });

  it('installs global listeners once and warns on unsaved page exit',
      async function() {

        const harness = await createHarness();
        expect(harness.document.listenerCount('visibilitychange')).to.equal(1);
        expect(harness.listenerCounts).to.deep.equal({
          storage: 1,
          proxy: 1,
        });
        const routingLink = harness.root.querySelector(
            '.options-nav a[data-section="routing-sources"]',
        );
        routingLink.focus();
        harness.dispatchStorageChange();
        await flush();
        expect(harness.document.activeElement.dataset.focusKey)
            .to.equal('nav-routing-sources');
        const controlButton = findButton(
            harness.root,
            'Turn off extension proxy',
        );
        controlButton.focus();
        harness.dispatchProxyChange();
        await flush();
        expect(harness.document.activeElement.textContent)
            .to.equal('Turn off extension proxy');
        const name = getInput(harness.root, 'newProvider.label');
        name.value = 'Unsaved';
        name.dispatch('input');
        const live = harness.root.querySelector('.ui-sr-only[aria-live="polite"]');
        expect(live.textContentWrites).to.equal(1);
        name.value = 'Unsaved again';
        name.dispatch('input');
        expect(live.textContentWrites).to.equal(1);
        name.value = '';
        name.dispatch('input');
        expect(live.textContent).to.equal('');
        expect(live.textContentWrites).to.equal(2);
        name.value = 'Unsaved';
        name.dispatch('input');
        let prevented = false;
        const event = {
          preventDefault() {

            prevented = true;

          },
          returnValue: null,
        };
        harness.context.window.dispatch('beforeunload', event);
        expect(prevented).to.equal(true);
        expect(event.returnValue).to.equal('');
        harness.dispatchStorageChange();
        harness.dispatchStorageChange();
        await flush();
        expect(harness.document.listenerCount('visibilitychange')).to.equal(1);
        expect(harness.listenerCounts).to.deep.equal({
          storage: 1,
          proxy: 1,
        });

      });

  it('keeps English and Russian options localization complete', function() {

    const keys = Array.from(OPTIONS_SOURCE.matchAll(
        /['"]((?:options|popup|provider|proxyHealth)[A-Z][A-Za-z0-9]+)['"]/g,
    ))
        .map((match) => match[1]);
    const enKeys = Object.keys(CATALOGS.en).sort();
    const ruKeys = Object.keys(CATALOGS.ru).sort();
    expect(ruKeys).to.deep.equal(enKeys);
    expect(keys.filter((key) => !CATALOGS.en[key])).to.deep.equal([]);
    expect(keys.filter((key) => !CATALOGS.ru[key])).to.deep.equal([]);
    enKeys.forEach((key) => {
      const enPlaceholders = Object.keys(
          CATALOGS.en[key].placeholders || {},
      ).sort();
      const ruPlaceholders = Object.keys(
          CATALOGS.ru[key].placeholders || {},
      ).sort();
      expect(ruPlaceholders, key).to.deep.equal(enPlaceholders);
    });
    expect(CATALOGS.ru.optionsPageSubtitle.message)
        .not.to.match(/[A-Za-z]{4,}/);
    expect(CATALOGS.en.unifiedSaveSection.message).to.equal('Save settings');
    expect(CATALOGS.ru.unifiedSaveSection.message)
        .to.equal('Сохранить настройки');
    expect(CATALOGS.en.optionsDiscardAllChanges.message)
        .to.equal('Discard edits');
    expect(CATALOGS.ru.optionsDiscardAllChanges.message)
        .to.equal('Отменить несохранённые правки');
    expect(CATALOGS.en.optionsApplyConfiguration.message).to.equal('Apply');
    expect(CATALOGS.ru.optionsApplyConfiguration.message)
        .to.equal('Применить');
    expect(CATALOGS.en.optionsNavRoutingSources.message)
        .to.equal('Routing source');
    expect(CATALOGS.ru.optionsNavRoutingSources.message)
        .to.equal('Источник правил');
    expect(CATALOGS.en.popupCheckProxy.message)
        .to.equal('Check connection');
    expect(CATALOGS.ru.popupCheckProxy.message)
        .to.equal('Проверить подключение');
    expect(CATALOGS.en.providerLifecycleName.message)
        .to.equal('Routing data');
    expect(CATALOGS.ru.providerLifecycleName.message)
        .to.equal('Данные маршрутизации');
    for (const key of [
      'popupPeriodicUpdateRunning',
      'popupPacOperationRunning',
      'popupCredentialsRedactedWarning',
      'optionsNotifyPacError',
      'optionsAutoUpdateEveryTwelveHours',
      'optionsLastSuccessfulPacUpdate',
      'optionsNextAutomaticPacUpdate',
      'periodicUpdateNotificationTitle',
      'periodicUpdateNotificationBody',
    ]) {
      expect(CATALOGS.en[key].message, key).not.to.match(/\bPAC\b/);
      expect(CATALOGS.ru[key].message, key).not.to.match(/\bPAC\b/);
    }
    for (const key of [
      'optionsAdvancedPacRulesHint',
      'optionsExpertOperationsHelp',
      'optionsApplyWorkflowHelp',
    ]) {
      expect(CATALOGS.en[key].message, key)
          .not.to.include('Apply configuration');
      expect(CATALOGS.ru[key].message, key)
          .not.to.include('Применить конфигурацию');
    }
    expect(Object.values(CATALOGS.en).map(({message}) => message).join('\n'))
        .not.to.match(/(?:Apply|applying) (?:the )?configuration/i);
    expect(Object.values(CATALOGS.ru).map(({message}) => message).join('\n'))
        .not.to.match(/примен(?:ите|ением|ить) конфигураци/i);
    for (const key of [
      'popupTurnOffProxyHelp',
      'popupRefreshRoutingDataHelp',
      'popupBrowserProxyControl',
      'popupRoutingDataUpdated',
      'actionTitleOff',
      'optionsSetupIntro',
      'optionsSetupApplyHelp',
    ]) {
      expect(CATALOGS.en[key].message, key).not.to.match(/\b(?:Chrome|Chromium)\b/);
      expect(CATALOGS.ru[key].message, key).not.to.match(/\b(?:Chrome|Chromium)\b/);
    }

  });

  it('renders natural Russian navigation and long task labels',
      async function() {

        const snapshot = createSnapshot();
        snapshot.state.uiLanguage = 'ru';
        const harness = await createHarness({language: 'ru', snapshot});
        expect(harness.root.querySelectorAll(
            '.options-nav a',
        ).map((link) => link.textContent)).to.deep.equal([
          'Обзор',
          'Источник правил',
          'Правила сайтов',
          'Прокси-подключения',
          'Обслуживание',
          'Импорт / Экспорт',
          'Дополнительно',
          'О расширении',
        ]);
        expect(harness.root.textContent).to.include('Диагностика');
        expect(harness.root.textContent).to.include(
            'Стабильный выпуск',
        );
        expect(harness.root.textContent).to.include(
            'Сообщить о проблеме',
        );
        expect(
            harness.root.textContent.includes('Применить') ||
            harness.root.textContent.includes('Выключить прокси расширения'),
        ).to.equal(true);
        expect(harness.root.textContent).not.to.include(
            'Automatic routing',
        );

        const initialSnapshot = createInitialSetupSnapshot();
        initialSnapshot.state.uiLanguage = 'ru';
        const initial = await createHarness({
          language: 'ru',
          snapshot: initialSnapshot,
        });
        expect(initial.root.querySelector('h1').textContent).to.equal('Настройки маршрутизации');
        const wizard = initial.root.querySelector('#initial-setup-card');
        expect(wizard.querySelector('h3').textContent).to.equal('Какие сайты открывать через прокси?');
        expect(findButton(wizard, 'Продолжить')).to.exist;
        expect(wizard.textContent).to.include('Нет своего прокси? Попробуйте Antizapret.');
        expect(findButton(wizard, 'У меня есть список сайтов')).to.exist;
        expect(wizard.textContent).to.include('Выбирать сайты вручную');
        expect(getSection(initial.root, 'routing-sources').textContent).to.include('Выбирать сайты вручную');
        expect(initial.root.textContent).not.to.include('Set up routing');

      });

  it('associates navigation, sections, fields, and errors accessibly',
      async function() {

        const harness = await createHarness();
        expect(OPTIONS_HTML).to.include('<main id="app-root"');
        expect(OPTIONS_SOURCE).not.to.match(
            /setAttribute\('role', 'main'\)/,
        );
        const nav = harness.root.querySelector('nav');
        expect(nav.getAttribute('aria-label')).to.equal('Settings sections');
        const section = getSection(harness.root, 'site-rules');
        expect(section.getAttribute('aria-labelledby'))
            .to.equal('site-rules-heading');
        const pattern = getInput(harness.root, 'siteRule.pattern');
        expect(pattern.parentNode.tagName).to.equal('LABEL');
        expect(pattern.getAttribute('aria-describedby')).to.be.a('string');
        await findButton(harness.root, 'Add rule').onclick();
        expect(pattern.getAttribute('aria-invalid')).to.equal('true');
        expect(pattern.getAttribute('aria-describedby')).to.include('-error');
        const details = harness.root.querySelector('details');
        expect(details.querySelector('summary')).to.exist;
        const mobile = harness.root.querySelector('#options-section-select');
        expect(mobile.parentNode.tagName).to.equal('LABEL');
        expect(mobile.querySelectorAll('option').map((option) => option.value))
            .to.deep.equal([
              'overview',
              'routing-sources',
              'site-rules',
              'proxy-methods',
              'maintenance',
              'import-export',
              'advanced',
              'about',
            ]);
        for (const option of mobile.querySelectorAll('option')) {
          mobile.value = option.value;
          mobile.dispatch('change');
          expect(getSection(harness.root, option.value).hidden).to.equal(false);
          expect(harness.document.activeElement.id)
              .to.equal(`${option.value}-heading`);
        }

        const initial = await createHarness({
          snapshot: createInitialSetupSnapshot(),
          hash: '#maintenance',
        });
        const update = findButton(initial.root, 'Update routing rules');
        expect(update.disabled).to.equal(true);
        expect(update.getAttribute('aria-describedby'))
            .to.equal('options-update-requires-source');
        expect(initial.root.querySelector(
            '#options-update-requires-source',
        ).textContent).to.include('Choose a routing source');

        const disabledSourceSnapshot = createInitialSetupSnapshot();
        disabledSourceSnapshot.providers[0].enabled = false;
        const disabledSource = await createHarness({
          snapshot: disabledSourceSnapshot,
          hash: '#routing-sources',
        });
        const unavailable = disabledSource.root.querySelectorAll(
            'input[name="automatic-routing-source"]',
        ).find((input) => input.value === 'Антизапрет');
        expect(unavailable.disabled).to.equal(true);
        const statusId = unavailable.getAttribute('aria-describedby');
        expect(statusId).to.match(/^options-source-status-/);
        expect(disabledSource.root.querySelector(`#${statusId}`).textContent)
            .to.equal('Disabled');

      });

  it('uses shared tokens and responsive accessible navigation', function() {

    expect(OPTIONS_HTML).to.include('../shared/ui-tokens.css');
    expect(OPTIONS_HTML).to.include('name="viewport"');
    expect(OPTIONS_CSS).to.include('@media (max-width: 900px)');
    expect(OPTIONS_CSS).to.include('@media (forced-colors: active)');
    expect(OPTIONS_CSS).to.include('@media (prefers-reduced-motion: reduce)');
    expect(OPTIONS_CSS).to.include(
        '.source-choice-input:focus-visible + .source-choice-content',
    );
    expect(OPTIONS_CSS).to.include(
        '.section-header h2[tabindex="-1"]:focus',
    );
    expect(UI_TOKENS).to.include('a:focus-visible');
    expect(UI_TOKENS).to.include('.ui-input::placeholder');
    expect(UI_TOKENS).not.to.include('opacity: 0.72');
    expect(OPTIONS_CSS).not.to.match(/#[0-9a-f]{3,8}/i);
    expect(UI_TOKENS).to.include('--ui-color-accent-surface:');
    expect(OPTIONS_CSS).to.include('var(--ui-color-accent-surface)');
    expect(POPUP_CSS).to.include('var(--ui-color-accent)');
    expect(POPUP_CSS).to.include('@media (forced-colors: active)');
    expect(POPUP_CSS).to.include(
        '.route-option input:checked + .route-label::before',
    );
    expect(POPUP_CSS).not.to.include('--ui-color-accent-surface:');

    const muted = getCssColorToken(UI_TOKENS, '--ui-color-text-muted');
    const backgrounds = [
      '--ui-color-canvas',
      '--ui-color-surface',
      '--ui-color-surface-subtle',
      '--ui-color-accent-surface',
      '--ui-color-success-surface',
      '--ui-color-warning-surface',
      '--ui-color-error-surface',
    ].map((name) => getCssColorToken(UI_TOKENS, name));
    expect(muted).to.match(/^#[0-9a-f]{6}$/i);
    backgrounds.forEach((background) => {
      expect(background).to.match(/^#[0-9a-f]{6}$/i);
      expect(getContrastRatio(muted, background)).to.be.at.least(4.5);
    });

  });

});
