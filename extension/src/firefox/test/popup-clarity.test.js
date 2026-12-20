'use strict';

const Assert = require('node:assert/strict');
const Popup = require('../pages/popup');

function mountPopup(options = {}) {

  const nodes = (node) => [node, ...node.children.flatMap(nodes)];
  const document = {
    createElement(tagName) {
      return {
        tagName, ownerDocument: document, children: [], dataset: {}, listeners: {},
        classList: {add() {}},
        setAttribute(name, value) {
          this[name] = value;
        },
        addEventListener(type, handler) {
          this.listeners[type] = handler;
        },
        appendChild(node) {
          node.parentNode = this; this.children.push(node);
        },
        removeChild(node) {
          this.children.splice(this.children.indexOf(node), 1);
        },
        remove() {
          this.parentNode.removeChild(this);
        },
        contains(node) {
          return nodes(this).includes(node);
        },
        get firstChild() {
          return this.children[0];
        },
        querySelector(selector) {
          if (selector === 'details') return nodes(this).find((node) => node.tagName === 'details');
          return null;
        },
      };
    },
  };
  const root = document.createElement('main');
  document.getElementById = (id) => id === 'popup-root' ? root : null;

  const configuration = {savedRevision: 3, effectiveId: 'generation-a', active: true,
    pending: true, blocked: false, applying: false, reason: null, pendingCategories: ['siteRules']};
  const site = {schemaVersion: 1, revision: 3, proxyCandidateAvailable: true,
    target: {controllable: true, host: 'sub.example.com', reasonCode: null},
    route: {mode: options.mode || 'DIRECT', scope: 'HOST', pattern: 'sub.example.com'},
    patterns: {exact: 'sub.example.com', wildcard: '*.example.com', wildcardAvailable: true}};
  const capabilities = {apiVersion: 2, browser: 'FIREFOX', manifestVersion: 3,
    runtimeModel: 'BACKGROUND_EVENT_PAGE', runtimeState: 'READY', durableIntent: 'ON',
    recoveryStatus: 'ACTIVE', recoveryFailureCode: null, privateWindowAccess: 'GRANTED',
    routingImplemented: true, activationSupported: true, providerDatasetImplemented: true,
    providerDatasetAvailable: true, providerUpdateImplemented: true,
    providerUpdateConfigured: false};
  const operational = {schemaVersion: 1,
    health: {status: 'UNKNOWN', code: null, checkedAt: null, candidateType: null},
    diagnostics: {schemaVersion: 1, generatedAt: 1000, extensionVersion: '1.0',
      browserName: 'Firefox', browserVersion: '1.0', runtimeState: 'READY', durableIntent: 'ON',
      recoveryStatus: 'ACTIVE', recoveryFailureCode: null,
      controlLevel: 'controlled_by_this_extension',
      datasetAvailable: true, datasetVersion: 'public-v1', configuredProxyCount: 0,
      enabledProxyCount: 0, proxyTypes: [], privateWindowAccess: 'GRANTED', notificationsAvailable: true}};
  const state = {capabilities, site, operational, configuration,
    routingData: {source: 'none', sourceUpdatedAt: null, lastCheckedAt: null,
      canCheck: false, updating: false, active: true}};
  if (options.savedRoute) state.savedRoute = options.savedRoute;
  if (options.effectiveProfileName) state.effectiveProfileName = options.effectiveProfileName;
  if (options.profileFailure) state.profileFailure = true;
  if (options.savedProfileName) state.savedProfileName = options.savedProfileName;
  for (const key of ['effectiveAssignment', 'savedAssignment', 'profileRemoved']) {
    if (options[key]) state[key] = options[key];
  }
  const reloaded = [];
  const updates = [];
  let activeTab = {id: 42, windowId: 1, url: 'https://sub.example.com/first'};
  Popup.mount(document, {
    i18n: {getMessage: (key, values) => [key].concat(values || []).join(' ')},
    runtime: {
      async sendMessage(message) {
        if (message.type === 'firefox.activation.apply') {
          if (options.applyError) return {ok: false, error: {code: options.applyError}};
          Object.assign(configuration, {pending: false, pendingCategories: [], effectiveId: 'generation-b'});
        }
        return {ok: true, result: message.type === 'firefox.configuration.get' ? configuration : state};
      },
    },
    tabs: {
      query: async () => [Object.assign({}, activeTab)],
      reload: async (id) => {
        reloaded.push(id);
      },
      onUpdated: {addListener: (listener) => updates.push(listener)},
    },
  });
  return {reloaded,
    content: () => nodes(root),
    action: (key) => nodes(root).find((node) => node.dataset.action === key),
    navigate(url) {
      activeTab = Object.assign({}, activeTab, {url});
      updates.forEach((listener) => listener(activeTab.id, {url}, activeTab));
    },
  };

}

describe('Firefox popup route clarity', function() {
  it('explains the Effective Direct rule and links to Site rules', async function() {
    const h = mountPopup({effectiveProfileName: 'Work',
      savedRoute: {mode: 'PROXY', scope: 'DOMAIN', pattern: '*.example.com'}});
    await new Promise((resolve) => setImmediate(resolve));
    const explanation = h.content().find((node) => node.dataset.area === 'route-explanation');
    Assert.ok(explanation);
    Assert.ok(explanation.children.some((node) => node.textContent === 'popupWhyDirect sub.example.com'));
    Assert.ok(explanation.children.some((node) => node.textContent === 'popupWhyConfigured'));
    Assert.ok(explanation.children.some((node) => node.textContent === 'popupWhyProfile Work'));
    const link = explanation.children.find((node) => node.tagName === 'a');
    Assert.match(link.href, /#site-rules$/);
    Assert.equal(h.action('popupReloadTab'), undefined);
  });

  it('explains a profile list and distinguishes a proxy failure from an application failure', async function() {
    const h = mountPopup({mode: 'AUTO', effectiveProfileName: 'Media', profileFailure: true});
    await new Promise((resolve) => setImmediate(resolve));
    Assert.ok(h.content().some((node) => node.textContent === 'popupWhyList'));
    Assert.ok(h.content().some((node) => node.textContent === 'profileConnectionFailed Media'));
    const links = h.content().filter((node) => node.tagName === 'a' && /#site-rules$/.test(node.href));
    Assert.equal(links.length, 1);
    const alert = h.content().find((node) => node.role === 'alert');
    Assert.ok(alert && links[0].parentNode === alert.parentNode);
    Assert.equal(links[0].rel, 'noopener noreferrer');
  });

  it('keeps a single route action on an already saved rule after a profile failure', async function() {
    const h = mountPopup({mode: 'PROXY', profileFailure: true, effectiveProfileName: 'Home',
      savedRoute: {mode: 'DIRECT', scope: 'HOST', pattern: 'sub.example.com'}});
    await new Promise((resolve) => setImmediate(resolve));
    Assert.ok(h.action('optionsNavSiteRules'));
    Assert.ok(h.action('unifiedReview'));
    Assert.ok(!h.action('popupReviewSaved'));
    Assert.ok(!h.content().some((node) => node.tagName === 'a' && /#site-rules$/.test(node.href)));
  });

  it('renders imported profile and list names in the language of the popup', async function() {
    const h = mountPopup({mode: 'AUTO', effectiveProfileName: 'Profile 2',
      effectiveAssignment: {source: 'group', groupName: 'Group 1', pattern: '*.example.com',
        profileNumber: 2, groupNumber: 1}, profileFailure: true});
    await new Promise((resolve) => setImmediate(resolve));
    const content = h.content().map((node) => node.textContent).join(' ');
    Assert.match(content, /popupWhyProfile profileImported 2/u);
    Assert.match(content, /profileConnectionFailed profileImported 2/u);
    Assert.match(content, /popupAssignmentList groupImported 1/u);
  });

  it('shows the pending profile even when the displayed rule has not changed', async function() {
    const h = mountPopup({mode: 'PROXY', savedProfileName: 'Work', effectiveProfileName: 'Media',
      savedRoute: {mode: 'PROXY', scope: 'HOST', pattern: 'sub.example.com'}});
    await new Promise((resolve) => setImmediate(resolve));
    Assert.ok(h.content().some((node) => String(node.textContent).includes('popupProfilePending Work')));
  });

  it('names the winning list and does not mistake a new overlap for a removed profile', async function() {
    const shown = mountPopup({mode: 'AUTO', effectiveProfileName: 'Home',
      effectiveAssignment: {source: 'group', groupName: 'Video', pattern: '*.example.com'}});
    const overlap = mountPopup({mode: 'PROXY',
      savedRoute: {mode: 'PROXY', scope: 'HOST', pattern: 'sub.example.com', overlap: true}});
    await new Promise((resolve) => setImmediate(resolve));
    Assert.ok(shown.content().some((node) => String(node.textContent).includes('Video *.example.com')));
    Assert.ok(overlap.content().some((node) => node.textContent === 'popupRuleOverlap'));
    Assert.ok(!overlap.content().some((node) => node.textContent === 'popupProfileRemoved'));
  });

  it('labels automatic routing as configured and links to Automatic routing', async function() {
    const h = mountPopup({mode: 'AUTO', applyError: 'SAVED_REVISION_CHANGED'});
    await new Promise((resolve) => setImmediate(resolve));
    const explanation = h.content().find((node) => node.dataset.area === 'route-explanation');
    Assert.ok(explanation.children.some((node) => node.textContent === 'popupWhyAutomatic'));
    Assert.ok(explanation.children.some((node) => node.textContent === 'popupWhyConfigured'));
    Assert.match(explanation.children.find((node) => node.tagName === 'a').href, /#automatic-routing$/);
    await h.action('unifiedApplyAll').listeners.click();
    Assert.equal(h.action('popupReloadTab'), undefined);
  });

  it('reloads only the original tab when explicitly requested after Apply', async function() {
    const h = mountPopup();
    await new Promise((resolve) => setImmediate(resolve));
    await h.action('unifiedApplyAll').listeners.click();
    const button = h.action('popupReloadTab');
    Assert.ok(button);
    Assert.deepEqual(h.reloaded, []);
    await button.listeners.click();
    await button.listeners.click();
    Assert.deepEqual(h.reloaded, [42]);
  });

  it('offers reload explicitly after Apply and revokes it on navigation', async function() {
    const h = mountPopup();
    await new Promise((resolve) => setImmediate(resolve));
    await h.action('unifiedApplyAll').listeners.click();
    const button = h.action('popupReloadTab');
    Assert.ok(button);
    Assert.deepEqual(h.reloaded, []);
    h.navigate('https://sub.example.com/another');
    await button.listeners.click();
    Assert.deepEqual(h.reloaded, []);
    Assert.equal(h.action('popupReloadTab'), undefined);
  });
});
