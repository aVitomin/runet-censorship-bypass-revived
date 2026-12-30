'use strict';
/* global require */

(function(root, factory) {

  const api = factory(typeof module === 'object' && module.exports ?
    require('./rule-policy') : root.rcbRulePolicy);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.rucbConfigurationTransfer = api;

})(typeof globalThis === 'object' ? globalThis : this, function(Policy) {

  // 1.3.1 accepts this envelope. Keep the more permissive reader below for
  // copies produced while the large-list editor was being developed.
  const WRITE_V1_BYTES = 1024 * 1024;
  const WRITE_V1_RULES = 5000;
  const MAX_V1_BYTES = 4 * 1024 * 1024;
  const MAX_V1_RULES = 25000;
  const MAX_BYTES = 16 * 1024 * 1024;
  const MAX_RULES = 200000;
  const MAX_RULE_NAME_BYTES = 12 * 1024 * 1024;
  // These are file recovery limits. Saved writes have their own rule budget.
  const MAX_V1_NODES = MAX_V1_RULES * 9 + 5000;
  const MAX_NODES = MAX_RULES * 8 + 5000;
  const MAX_OWN_AND_WARP_PROXIES = 128;
  const MAX_PROXIES = MAX_OWN_AND_WARP_PROXIES + 2;
  const MAX_GROUPS = 128;
  // Indices on the wire are stable in v2.
  const SCOPES = ['host', 'domain', 'pattern'];
  const MODES = ['auto', 'proxy', 'direct'];
  const CATEGORIES = ['siteRules', 'proxyConnections', 'routingSettings'];
  const SUPPORT_FLAGS = ['providerProxies', 'useProxyRulesForAntifilter',
    'proxyAuthentication', 'ownProxiesOnlyForOwnSites', 'replaceDirectWithProxy', 'noDirect'];
  const fail = (code = 'TRANSFER_INVALID') => {
    const error = new TypeError(code);
    error.code = code;
    throw error;
  };
  const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
  const keys = (value, required, optional = []) => {
    if (!object(value) || required.some((key) => !Object.hasOwn(value, key)) ||
        Object.keys(value).some((key) => !required.includes(key) && !optional.includes(key))) fail();
  };
  const string = (value, max = 256) => {
    if (typeof value !== 'string' || !value.length || value.length > max || /[\u0000-\u001f\u007f]/.test(value)) fail();
    return value;
  };
  const choice = (value, values) => { if (!values.includes(value)) fail(); return value; };
  const bool = (value) => { if (typeof value !== 'boolean') fail(); return value; };
  const array = (value, max) => {
    if (!Array.isArray(value)) fail();
    if (value.length > max) fail('TRANSFER_LIMIT');
    return value;
  };

  function inspectTree(root, maxNodes) {

    let count = 0;
    function inspect(value, depth) {
      if (++count > maxNodes || depth > 12) fail('TRANSFER_LIMIT');
      if (typeof value === 'string' && value.length > 4096) fail('TRANSFER_LIMIT');
      if (value && typeof value === 'object') {
        if (Array.isArray(value) && value.length > maxNodes - count) fail('TRANSFER_LIMIT');
        for (const key of Object.keys(value)) {
          if (key === '__proto__' || key === 'prototype' || key === 'constructor') fail();
          inspect(value[key], depth + 1);
        }
      }
    }
    inspect(root, 0);

  }

  function host(value) {

    const text = string(value, 253).trim().toLowerCase().replace(/\.$/, '');
    if (!text || /[\s/@?#\\%]/.test(text)) fail();
    try {
      if (text.includes(':')) {
        const parsed = new URL(`http://[${text.replace(/^\[|\]$/g, '')}]/`);
        return parsed.hostname.replace(/^\[|\]$/g, '');
      }
      const normalized = new URL(`http://${text}/`).hostname;
      if (!normalized || normalized.length > 253 || normalized.split('.').some((label) =>
        !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) fail();
      return normalized;
    } catch (_error) {
      return fail();
    }

  }

  function rulePattern(value) {

    const text = value.trim();
    if (text === '*') return text;
    const prefix = text.startsWith('*.') ? '*.' : text.startsWith('*') ? '*' : '';
    const raw = text.slice(prefix.length);
    if (raw.startsWith('[') !== raw.endsWith(']')) fail();
    const name = host(raw);
    const ipv4 = /^[\d.]+$/u.test(name);
    if ((prefix && (ipv4 || !name.includes('.') || name.includes(':'))) ||
        (ipv4 && raw.replace(/\.$/u, '') !== name)) fail();
    return prefix + name;

  }

  function target(value, route = false) {

    keys(value, route ? ['host', 'scope', 'mode', 'enabled'] : ['host', 'scope', 'enabled']);
    const scope = choice(value.scope, SCOPES);
    let name;
    if (scope === 'pattern') {
      const raw = string(value.host, 255);
      if (raw === '*') name = '*';
      else if (raw.startsWith('*') && !raw.slice(1).includes('*')) {
        name = `*${host(raw.slice(1))}`;
      } else fail();
    } else {
      name = host(value.host);
      if (scope === 'domain' && name.includes(':')) fail();
    }
    return Object.assign({host: name, scope, enabled: bool(value.enabled)},
        route ? {mode: choice(value.mode, MODES)} : {});

  }

  // V2 keeps the order of both lists. A route is [host, scope, mode, enabled];
  // an allowlist row omits mode. Indices and enabled (0 or 1) must be integers.
  function unpackTarget(value, route) {

    if (!Array.isArray(value) || value.length !== (route ? 4 : 3)) fail();
    const scope = Number.isInteger(value[1]) && SCOPES[value[1]];
    const enabled = value[route ? 3 : 2];
    if (!scope || (enabled !== 0 && enabled !== 1)) fail();
    const row = {host: value[0], scope, enabled: enabled === 1};
    if (route) {
      const mode = Number.isInteger(value[2]) && MODES[value[2]];
      if (!mode) fail();
      row.mode = mode;
    }
    return row;

  }

  function packTarget(row) {

    const encoded = [row.host, SCOPES.indexOf(row.scope)];
    if (Object.hasOwn(row, 'mode')) encoded.push(MODES.indexOf(row.mode));
    encoded.push(Number(row.enabled));
    return encoded;

  }

  function proxy(value) {

    keys(value, ['name', 'kind', 'type', 'host', 'port', 'enabled', 'useForOnion',
      'useAsDirectReplacement', 'proxyDNS', 'timeoutSeconds', 'credentialsRequired']);
    if (!Number.isSafeInteger(value.port) || value.port < 1 || value.port > 65535 ||
        (value.proxyDNS !== null && typeof value.proxyDNS !== 'boolean') ||
        (value.timeoutSeconds !== null && (!Number.isSafeInteger(value.timeoutSeconds) ||
          value.timeoutSeconds < 1))) fail();
    const kind = choice(value.kind, ['own', 'localTor', 'torBrowser', 'warp']);
    if (kind !== 'own' && value.credentialsRequired) fail();
    if (['own', 'warp'].includes(kind) && value.useForOnion) fail();
    return {name: string(value.name, 80), kind,
      type: choice(value.type, ['HTTP', 'HTTPS', 'SOCKS4', 'SOCKS5']),
      host: host(value.host), port: value.port, enabled: bool(value.enabled),
      useForOnion: bool(value.useForOnion), useAsDirectReplacement: bool(value.useAsDirectReplacement),
      proxyDNS: value.proxyDNS, timeoutSeconds: value.timeoutSeconds,
      credentialsRequired: bool(value.credentialsRequired)};

  }

  function source(value) {

    if (!object(value)) fail();
    if (value.kind === 'builtin') {
      keys(value, ['kind', 'id']);
      return {kind: 'builtin', id: choice(value.id, ['anticensority', 'antizapret', 'manual', 'antifilter', 'antizapret-local'])};
    }
    if (value.kind === 'custom') {
      keys(value, ['kind', 'urls']);
      const urls = array(value.urls, 10).map((text) => {
        string(text, 2048);
        let url;
        try { url = new URL(text); } catch (_error) { fail(); }
        const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
        if (!(url.protocol === 'https:' || url.protocol === 'http:' && loopback) ||
            url.username || url.password || url.search || url.hash) fail();
        return url.href;
      });
      if (!urls.length) fail();
      return {kind: 'custom', urls};
    }
    keys(value, ['kind']);
    return {kind: choice(value.kind, ['none', 'omitted'])};

  }

  function proxyRouteIndices(routes) {

    const indices = new Map();
    routes.forEach((rule, index) => {
      if (rule.mode !== 'proxy' || !rule.enabled) return;
      const key = pattern(rule);
      indices.set(key, indices.has(key) ? -1 : index);
    });
    return indices;

  }

  function indexed(values, index) {

    if (!Number.isSafeInteger(index) || index < 0 || index >= values.length) fail();
    return values[index];

  }

  function importedIdentity(kind, index) {

    const number = index + 1;
    return {id: `import-${kind}-${number}`, name: `${kind === 'profile' ? 'Profile' : 'Group'} ${number}`};

  }

  // Profiles point to connections in the file. Assignments point to a unique
  // enabled Proxy row. Group domains retain their order without local labels.
  function unpackRulePolicy(value, config) {

    keys(value, ['profiles', 'assignments', 'groups']);
    const profileRows = array(value.profiles, MAX_PROXIES);
    if (new Set(profileRows).size !== profileRows.length) fail();
    const profiles = Array.from(profileRows, (connectionIndex, index) => {
      const connection = indexed(config.proxies, connectionIndex);
      if (!connection.enabled) fail();
      const {kind, type, host, port} = connection;
      return Object.assign(importedIdentity('profile', index), {kind, type, host, port});
    });
    const assignmentRows = array(value.assignments, MAX_RULES);
    const routeIndices = assignmentRows.length ? proxyRouteIndices(config.routes) : null;
    const assignments = Array.from(assignmentRows, (row) => {
      if (!Array.isArray(row) || row.length !== 2) fail();
      const routePattern = pattern(indexed(config.routes, row[0]));
      if (routeIndices.get(routePattern) !== row[0]) fail();
      return {pattern: routePattern, profileId: indexed(profiles, row[1]).id};
    });
    const groups = Array.from(array(value.groups, MAX_GROUPS), (row, index) => {
      if (!Array.isArray(row) || row.length !== 3 || (row[1] !== 0 && row[1] !== 1)) fail();
      return Object.assign(importedIdentity('group', index), {profileId: indexed(profiles, row[0]).id,
        enabled: row[1] === 1, domains: array(row[2], MAX_RULES)});
    });
    return {profiles, assignments, groups};

  }

  function packRulePolicy(config) {

    const policy = config.rulePolicy;
    const profileIndices = new Map(policy.profiles.map(({id}, index) => [id, index]));
    const routeIndices = policy.assignments.length ? proxyRouteIndices(config.routes) : null;
    const profiles = policy.profiles.map((profile) => {
      const index = config.proxies.findIndex((entry) =>
        entry.enabled && entry.kind === profile.kind && Policy.sameEndpoint(entry, profile));
      if (index < 0) fail();
      return index;
    });
    const assignments = policy.assignments.map(({pattern, profileId}) => {
      const index = routeIndices.get(pattern);
      if (index === undefined || index < 0) fail();
      return [index, profileIndices.get(profileId)];
    });
    const groups = policy.groups.map(({profileId, enabled, domains}) =>
      [profileIndices.get(profileId), Number(enabled), domains]);
    return {profiles, assignments, groups};

  }

  function requireRulePolicy(family, config, code = 'TRANSFER_INVALID') {

    try {
      const policy = Policy.canonical(family, config);
      if (!policy) fail(code);
      return policy;
    } catch (error) {
      if (error.code === 'RULE_POLICY_INVALID' || error.code === 'RULE_PROFILE_REQUIRED') fail(code);
      throw error;
    }

  }

  function projectRulePolicy(family, saved, config) {

    if (!Object.hasOwn(saved, 'rulePolicy')) return config;
    const policy = requireRulePolicy(family, saved);
    const profileIds = new Map();
    const profiles = policy.profiles.map((profile, index) => {
      const identity = importedIdentity('profile', index);
      profileIds.set(profile.id, identity.id);
      return Object.assign({}, profile, identity, {host: host(profile.host)});
    });
    const assignments = policy.assignments.map(({pattern, profileId}) =>
      ({pattern, profileId: profileIds.get(profileId)}));
    const groups = policy.groups.map(({enabled, profileId, domains}, index) =>
      Object.assign(importedIdentity('group', index), {enabled, profileId: profileIds.get(profileId), domains}));
    return Object.assign(config, {rulePolicy: {profiles, assignments, groups}});

  }

  function restoreRulePolicy(config, family, target) {

    if (!config.rulePolicy) return target;
    const candidate = Object.assign({}, target, {rulePolicy: config.rulePolicy});
    candidate.rulePolicy = requireRulePolicy(family, candidate, 'TRANSFER_POLICY_UNSUPPORTED');
    return candidate;

  }

  function configuration(value, {legacy = false, compact = false, localExport = false} = {}) {

    keys(value, ['routes', 'allowlist', 'proxies', 'routing', 'source'],
        legacy ? ['ui'] : ['ui', 'rulePolicy']);
    const max = legacy ? MAX_V1_RULES : MAX_RULES;
    const routeValues = array(value.routes, max);
    const allowlistValues = array(value.allowlist, max);
    if (!legacy && routeValues.length + allowlistValues.length > MAX_RULES) fail('TRANSFER_LIMIT');
    let ruleNameBytes = 0;
    const readTarget = (value, route) => {
      let row;
      try {
        row = target(compact ? unpackTarget(value, route) : value, route);
      } catch (error) {
        if (localExport && error.code === 'TRANSFER_INVALID') fail('TRANSFER_SAVED_RULE_INVALID');
        throw error;
      }
      // Do not turn a nonmatching Saved name into an active route through backup and restore.
      // Brackets on an exact IPv6 literal are already ignored by the routing matcher.
      if (localExport && row.host !== (value.scope === 'host' ?
        value.host.replace(/^\[(.*)\]$/u, '$1') : value.host)) fail('TRANSFER_SAVED_RULE_INVALID');
      // Canonical names are ASCII. Include the implicit wildcard prefix.
      ruleNameBytes += row.host.length + (row.scope === 'domain' ? 2 : 0);
      if (!legacy && ruleNameBytes > MAX_RULE_NAME_BYTES) fail('TRANSFER_LIMIT');
      return row;
    };
    const routes = Array.from(routeValues, (entry) => readTarget(entry, true));
    const allowlist = Array.from(allowlistValues, (entry) => readTarget(entry, false));
    const proxies = Array.from(array(value.proxies, MAX_PROXIES), proxy);
    if (legacy && proxies.some((item) => item.timeoutSeconds > 3600)) fail();
    if (proxies.filter(({kind}) => kind === 'own' || kind === 'warp').length > MAX_OWN_AND_WARP_PROXIES) {
      fail('TRANSFER_LIMIT');
    }
    if (new Set(proxies.map((entry) => entry.name)).size !== proxies.length ||
        ['localTor', 'torBrowser'].some((kind) => proxies.filter((entry) => entry.kind === kind).length > 1)) fail();
    keys(value.routing, ['providerProxies', 'ownProxiesOnlyForOwnSites', 'replaceDirectWithProxy',
      'noDirect', 'proxyAuthentication'], ['useProxyRulesForAntifilter']);
    const routing = Object.fromEntries(Object.keys(value.routing).map((key) => [key, bool(value.routing[key])]));
    if (!routing.useProxyRulesForAntifilter) delete routing.useProxyRulesForAntifilter;
    let ui;
    if (value.ui !== undefined) {
      keys(value.ui, ['language']);
      ui = {language: choice(value.ui.language, ['auto', 'ru', 'en'])};
    }
    const selectedSource = source(value.source);
    if (compact && selectedSource.kind === 'custom') fail();
    const config = Object.assign({routes, allowlist, proxies, routing, source: selectedSource}, ui ? {ui} : {});
    if (Object.hasOwn(value, 'rulePolicy')) {
      config.rulePolicy = compact ? unpackRulePolicy(value.rulePolicy, config) : value.rulePolicy;
      if (!object(config.rulePolicy)) fail();
      let totalRules = routes.length + allowlist.length;
      for (const group of array(config.rulePolicy.groups, MAX_GROUPS)) {
        if (!object(group)) fail();
        const domains = array(group.domains, MAX_RULES);
        totalRules += domains.length;
        if (totalRules > MAX_RULES) fail('TRANSFER_LIMIT');
        for (const name of domains) {
          ruleNameBytes += string(name, 255).length;
          if (ruleNameBytes > MAX_RULE_NAME_BYTES) fail('TRANSFER_LIMIT');
        }
      }
      config.rulePolicy = requireRulePolicy('portable', config);
    }
    return config;

  }

  function validate(value) {

    inspectTree(value, value && value.schemaVersion === 2 ? MAX_NODES : MAX_V1_NODES);
    if (!object(value) || !Number.isSafeInteger(value.schemaVersion)) fail();
    const legacy = value.schemaVersion === 1;
    if (!legacy && value.schemaVersion !== 2) fail('TRANSFER_VERSION');
    keys(value, ['schemaVersion', 'metadata', 'configuration', 'credentials', 'diagnostics']);
    if (!legacy && (value.configuration === null || value.diagnostics !== null)) fail();
    const config = value.configuration === null ? null :
      configuration(value.configuration, {legacy, compact: !legacy});
    return validateEnvelope(value, config);

  }

  function validateEnvelope(value, config) {

    keys(value.metadata, ['exportedAt', 'browser', 'extensionVersion', 'locale', 'platform']);
    keys(value.metadata.browser, ['family', 'version']);
    choice(value.metadata.browser.family, ['chromium', 'firefox']);
    for (const item of [value.metadata.exportedAt, value.metadata.browser.version,
      value.metadata.extensionVersion, value.metadata.locale, value.metadata.platform]) string(item, 80);
    if (!Number.isFinite(Date.parse(value.metadata.exportedAt))) fail();
    keys(value.credentials, ['included', 'missing']);
    if (value.credentials.included !== false) fail();
    array(value.credentials.missing, MAX_PROXIES).forEach((item) => string(item, 80));
    const missing = config ? config.proxies.filter((entry) => entry.credentialsRequired).map((entry) => entry.name) : [];
    if (JSON.stringify(value.credentials.missing) !== JSON.stringify(missing)) fail();
    // Diagnostics are schema-checked but NEVER consulted when building settings.
    if (value.diagnostics !== null) {
      keys(value.diagnostics, ['active', 'pending', 'pendingCategories', 'sourceAvailable'], ['settings']);
      bool(value.diagnostics.active); bool(value.diagnostics.pending); bool(value.diagnostics.sourceAvailable);
      array(value.diagnostics.pendingCategories, 3).forEach((item) => choice(item, CATEGORIES));
      if (Object.hasOwn(value.diagnostics, 'settings')) {
        if (config !== null) fail();
        const settings = value.diagnostics.settings;
        keys(settings, ['saved', 'effective']);
        validateSupportSettings(settings.saved);
        if (settings.effective !== null) {
          if (!value.diagnostics.active) fail();
          validateSupportSettings(settings.effective);
        }
      }
    }
    return {schemaVersion: value.schemaVersion, metadata: value.metadata, configuration: config,
      credentials: {included: false, missing}, diagnostics: value.diagnostics};

  }

  function validateSupportSettings(value) {

    keys(value, ['source'].concat(SUPPORT_FLAGS));
    choice(value.source, ['none', 'manual', 'antizapret', 'anticensority', 'antifilter', 'custom', 'unknown', 'antizapret-local']);
    SUPPORT_FLAGS.forEach((key) => bool(value[key]));

  }

  function parse(text) {

    if (typeof text !== 'string') fail();
    if (text.length > MAX_BYTES) fail('TRANSFER_LIMIT');
    const bytes = byteLength(text);
    if (bytes > MAX_BYTES) fail('TRANSFER_LIMIT');
    let parsed;
    try { parsed = JSON.parse(text); } catch (_error) { fail(); }
    if (parsed && parsed.schemaVersion === 1 && bytes > MAX_V1_BYTES) fail('TRANSFER_LIMIT');
    return validate(parsed);

  }

  const byteLength = (text) => new TextEncoder().encode(text).length;
  const stringifyExport = (value) => JSON.stringify(value, null, value.schemaVersion === 2 ? 0 : 2);

  function create(config, metadata, status = null, settings = null) {

    const diagnostics = status ? {active: status.active === true, pending: status.pending === true,
      pendingCategories: (status.pendingCategories || []).filter((item) => CATEGORIES.includes(item)),
      sourceAvailable: status.sourceAvailable === true} : null;
    if (settings !== null) {
      if (!diagnostics || config !== null) fail();
      diagnostics.settings = {saved: settings.saved, effective: settings.effective};
    }
    const portable = config === null ? null : configuration(config);
    if (portable) {
      if (portable.source.kind === 'custom') portable.source = {kind: 'omitted'};
      // Connection names only associate rows with missing-credential markers.
      const indices = new Map();
      for (const entry of portable.proxies) {
        const index = (indices.get(entry.kind) || 0) + 1;
        entry.name = `${entry.kind}-${index}`;
        indices.set(entry.kind, index);
      }
    }
    const result = validateEnvelope({schemaVersion: 1, metadata,
      credentials: {included: false,
        missing: portable ? portable.proxies.filter((entry) => entry.credentialsRequired).map((entry) => entry.name) : []},
      diagnostics}, portable);
    if ((!portable || (!portable.rulePolicy && !portable.proxies.some((entry) => entry.timeoutSeconds > 3600) &&
        portable.routes.length <= WRITE_V1_RULES &&
        portable.allowlist.length <= WRITE_V1_RULES)) && byteLength(stringifyExport(result)) <= WRITE_V1_BYTES) {
      return result;
    }
    if (!portable || diagnostics !== null) fail('TRANSFER_LIMIT');
    result.schemaVersion = 2;
    if (portable.rulePolicy) portable.rulePolicy = packRulePolicy(portable);
    portable.routes = portable.routes.map(packTarget);
    portable.allowlist = portable.allowlist.map(packTarget);
    if (byteLength(stringifyExport(result)) > MAX_BYTES) fail('TRANSFER_LIMIT');
    return result;

  }

  function preview(before, after, unsupported = []) {

    const changed = (left, right) => JSON.stringify(left) !== JSON.stringify(right);
    // Only the validated incoming side is bounded by the transfer limits.
    const rules = after.routes.length + after.allowlist.length;
    const counts = new Map();
    const add = (rule) => {
      const key = JSON.stringify(rule);
      counts.set(key, (counts.get(key) || 0) + 1);
    };
    after.routes.forEach(add);
    after.allowlist.forEach((rule) => add({...rule, mode: 'allowlist'}));
    let matched = 0;
    const match = (rule) => {
      const key = JSON.stringify(rule);
      if (counts.get(key)) {
        counts.set(key, counts.get(key) - 1);
        matched++;
      }
    };
    before.routes.forEach(match);
    before.allowlist.forEach((rule) => match({...rule, mode: 'allowlist'}));
    const summary = {rules,
      rulesChanged: rules + before.routes.length + before.allowlist.length - 2 * matched,
      proxies: after.proxies.length, proxiesChanged: changed(before.proxies, after.proxies),
      routingChanged: changed([before.routing, before.source], [after.routing, after.source]),
      missing: after.proxies.filter((entry) => entry.credentialsRequired).length,
      unsupported: [...new Set(unsupported)]};
    if (before.rulePolicy || after.rulePolicy) Object.assign(summary, previewRulePolicy(before, after, changed));
    return summary;

  }

  function previewRulePolicy(before, after, changed) {

    const empty = {profiles: [], assignments: [], groups: []};
    const previous = before.rulePolicy || empty;
    const incoming = after.rulePolicy || empty;
    const endpoints = (policy) => new Map(policy.profiles.map(({id, kind, type, host, port}) =>
      [id, [kind, type, host, port]]));
    const oldEndpoints = endpoints(previous);
    const newEndpoints = endpoints(incoming);
    const bindings = (policy, connections) => policy.assignments.map(({pattern, profileId}) =>
      [pattern, connections.get(profileId)]);
    const groups = (policy, connections) => policy.groups.map(({enabled, profileId, domains}) =>
      [enabled, connections.get(profileId), domains]);
    const profileNumbers = new Map(incoming.profiles.map(({id}, index) => [id, index + 1]));
    const groupOrder = incoming.groups.map(({enabled, profileId, domains}) =>
      ({enabled, profileNumber: profileNumbers.get(profileId), rules: domains.length}));
    return {
      profileCount: incoming.profiles.length,
      assignmentCount: incoming.assignments.length,
      groupCount: groupOrder.length,
      groupRuleCount: groupOrder.reduce((count, item) => count + item.rules, 0),
      profilesChanged: changed(Array.from(oldEndpoints.values()), Array.from(newEndpoints.values())),
      bindingsChanged: changed(bindings(previous, oldEndpoints), bindings(incoming, newEndpoints)),
      groupsChanged: changed(groups(previous, oldEndpoints), groups(incoming, newEndpoints)),
      groupOrder,
    };

  }

  function pattern(entry) {

    return entry.scope === 'domain' ? `*.${entry.host}` : entry.host;

  }

  function fromPattern(value, mode, enabled = true) {

    return Object.assign({host: value.startsWith('*.') ? value.slice(2) : value,
      scope: value.startsWith('*.') ? 'domain' : value.includes('*') ? 'pattern' : 'host', enabled},
        mode ? {mode} : {});

  }

  return Object.freeze({MAX_BYTES, MAX_V1_RULES, MAX_RULES, MAX_RULE_NAME_BYTES, MAX_PROXIES, parse,
    stringifyExport, validate, create, configuration, preview, host, rulePattern, pattern, fromPattern, fail,
    projectRulePolicy, restoreRulePolicy});

});
