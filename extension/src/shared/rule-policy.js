'use strict';

/* global require */
(function(root, factory) {
  const node = typeof module === 'object' && module.exports;
  // Only Chromium serializes WARP as a directive chain.
  const api = factory(() => node ? require('../chromium/pages/shared/warp-proxy') : root.mv3WarpProxy);
  if (node) module.exports = api;
  else root.rcbRulePolicy = api;
})(globalThis, function(getWarp) {
  const KINDS = ['own', 'localTor', 'torBrowser', 'warp'];
  const TYPES = ['HTTP', 'HTTPS', 'SOCKS4', 'SOCKS5'];
  const INDEX = new WeakMap();
  const MAX_PROFILES = 130;
  const MAX_GROUPS = 128;
  const MAX_STORED = 200000;
  const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

  function fail(code = 'RULE_POLICY_INVALID') {
    throw Object.assign(new TypeError(code), {code});
  }

  function exact(value, fields) {
    if (!value || typeof value !== 'object' || Array.isArray(value) ||
        Object.keys(value).length !== fields.length || !fields.every((name) => has(value, name))) fail();
  }

  function bounded(values, max) {
    if (!Array.isArray(values) || values.length > max || Object.keys(values).length !== values.length) fail();
    return values;
  }

  function label(value) {
    if (typeof value !== 'string' || value !== value.trim() || !value || value.length > 64 ||
        Array.from(value).some((c) => c.charCodeAt(0) < 32) ||
        /[\u007f-\u009f\u202a-\u202e\u2066-\u2069@/\\:?#]/u.test(value)) fail();
    return value;
  }

  function identify(value, ids, names) {
    const {id, name} = value;
    const folded = label(name).normalize('NFKC').toLowerCase();
    if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/u.test(id) || ids.has(id) || names.has(folded)) fail();
    ids.add(id);
    names.add(folded);
    return {id, name};
  }

  function normalizeHost(value) {
    return typeof value === 'string' ?
      value.toLowerCase().replace(/\.+$/u, '').replace(/^\[(.*)\]$/u, '$1') : '';
  }

  function normalizePattern(value) {

    let pattern = String(value || '').trim().toLowerCase();
    if (pattern === '*') return pattern;
    while (pattern.endsWith('.')) {
      pattern = pattern.slice(0, -1);
    }
    if (pattern.startsWith('[') && pattern.endsWith(']')) {
      pattern = pattern.slice(1, -1);
    }
    return /^\*[.\s]*$/.test(pattern) ? '' : pattern;

  }

  // Match the owning engine. Chromium normalizes suffixes after separating
  // a wildcard. Firefox preserves bracketed domain patterns and ignores '*'.
  function hostMatchesPattern(host, value, pac = false) {
    let pattern = normalizePattern(value);
    if (!pattern) return false;
    if (pac) {
      pattern = String(value).trim().toLowerCase();
      if (pattern === '*') return true;
      if (!pattern.startsWith('*')) return host === normalizeHost(pattern);
    }
    if (pattern.startsWith('*.')) {
      const suffix = pac ? normalizeHost(pattern.slice(2).trim()) : pattern.slice(2);
      return Boolean(suffix) && (host === suffix || host.endsWith('.' + suffix));
    }
    if (pattern.startsWith('*')) {
      const suffix = pac ? normalizeHost(pattern.slice(1).trim()) : normalizePattern(pattern.slice(1));
      return Boolean(suffix) && host.endsWith(suffix);
    }
    return host === pattern;
  }

  function proxyType(type) {
    return type === 'PROXY' ? 'HTTP' : type === 'SOCKS' ? 'SOCKS4' : type;
  }

  function sameEndpoint(a, b) {
    return proxyType(a.type) === proxyType(b.type) && a.port === b.port &&
      normalizeHost(a.host) === normalizeHost(b.host);
  }

  function allowedHost(host) {
    if (!host || host.length > 253 || host !== normalizeHost(host)) return false;
    if (host.includes(':')) {
      if (!/^[\da-f:]+$/u.test(host)) return false;
      try { return Boolean(new URL('http://[' + host + ']/').hostname); } catch (_error) { return false; }
    }
    return host.split('.').every((part) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u.test(part));
  }

  function validProxyHost(value) {
    return allowedHost(normalizeHost(value));
  }

  function validPattern(pattern) {
    if (typeof pattern !== 'string') return false;
    const wild = pattern.startsWith('*.');
    const host = wild ? pattern.slice(2) : pattern;
    if (!allowedHost(host) || host.includes(':') || !host.includes('.') && (wild || host !== 'localhost')) {
      return false;
    }
    // Never reinterpret numeric shorthand as a different host.
    if (/^[\d.]+$/u.test(host)) {
      return !wild && host.split('.').length === 4 &&
        host.split('.').every((n) => +n <= 255 && String(+n) === n);
    }
    return true;
  }

  function catalog(family, config) {
    const result = [];
    function add(kind, value) {
      if (!value) return;
      const item = {kind, type: proxyType(value.type), host: normalizeHost(value.host), port: value.port};
      if (KINDS.includes(kind) && TYPES.includes(item.type) && allowedHost(item.host) &&
          Number.isInteger(item.port) && item.port > 0 && item.port <= 65535) result.push(item);
    }
    if (family === 'portable') {
      for (const item of config.proxies) if (item.enabled) add(item.kind, item);
    } else if (family === 'firefox' && config.candidateGroups) {
      for (const kind of KINDS) {
        for (const item of config.candidateGroups.configured[kind] || []) add(kind, item);
      }
    } else if (family === 'chromium' || family === 'firefox') {
      for (const item of config.ownProxies || []) if (item.enabled) add('own', item);
      for (const kind of ['localTor', 'torBrowser']) {
        const item = config[kind];
        if (item && item.useForProxyRules && (family === 'firefox' || item.enabled)) add(kind, item);
      }
      const warp = config.warp;
      if (warp && warp.useForProxyRules && (family === 'firefox' || warp.enabled)) {
        const items = family === 'firefox' ? warp.candidates : getWarp().parseList(warp.proxyString);
        for (const item of items) add('warp', item);
      }
    } else fail();
    return result;
  }

  function patterns(family, config) {
    if (family === 'portable') {
      return config.routes.filter((row) => row.mode === 'proxy' && row.enabled)
          .map((row) => row.scope === 'domain' ? '*.' + row.host : row.host);
    }
    if (family === 'firefox') return config.rules.proxy;
    return (config.exceptions || []).concat(config.rules || [])
        .filter((row) => row.enabled !== false && row.action === 'PROXY').map((row) => row.pattern);
  }

  function validate(policy, available, proxyPatterns) {
    exact(policy, ['profiles', 'assignments', 'groups']);
    const ids = new Set();
    const names = new Set();
    const used = [];
    const profiles = Array.from(bounded(policy.profiles, MAX_PROFILES), (item) => {
      exact(item, ['id', 'name', 'kind', 'type', 'host', 'port']);
      const identity = identify(item, ids, names);
      const {kind, type, host, port} = item;
      if (!KINDS.includes(kind) || !TYPES.includes(type) || typeof host !== 'string' || !allowedHost(host) ||
          !Number.isInteger(port) || port < 1 || port > 65535) fail();
      const candidates = available.filter((entry) => sameEndpoint(entry, item));
      if (candidates.length !== 1 || candidates[0].kind !== kind ||
          used.some((entry) => sameEndpoint(entry, item))) fail('RULE_PROFILE_REQUIRED');
      used.push(item);
      return Object.freeze({...identity, kind, type, host, port});
    });
    const manual = new Set();
    const duplicate = new Set();
    if (policy.assignments && policy.assignments.length) {
      for (const pattern of proxyPatterns) {
        if (manual.has(pattern)) duplicate.add(pattern);
        manual.add(pattern);
      }
    }
    const assignments = Array.from(bounded(policy.assignments, MAX_STORED), (item) => {
      exact(item, ['pattern', 'profileId']);
      const {pattern, profileId} = item;
      if (!ids.has(profileId)) fail('RULE_PROFILE_REQUIRED');
      if (!validPattern(pattern) || duplicate.has(pattern) || !manual.delete(pattern)) fail();
      return Object.freeze({pattern, profileId});
    });
    const groupIds = new Set();
    const groupNames = new Set();
    let remaining = MAX_STORED;
    const groups = Array.from(bounded(policy.groups, MAX_GROUPS), (item) => {
      exact(item, ['id', 'name', 'profileId', 'enabled', 'domains']);
      const identity = identify(item, groupIds, groupNames);
      const {profileId, enabled} = item;
      if (!ids.has(profileId)) fail('RULE_PROFILE_REQUIRED');
      if (typeof enabled !== 'boolean') fail();
      const domains = bounded(item.domains, remaining).slice();
      if (!domains.length || new Set(domains).size !== domains.length ||
          !domains.every(validPattern)) fail();
      remaining -= domains.length;
      return Object.freeze({...identity, profileId, enabled, domains: Object.freeze(domains)});
    });
    return Object.freeze({profiles: Object.freeze(profiles), assignments: Object.freeze(assignments),
      groups: Object.freeze(groups)});
  }

  function canonical(family, config) {
    if (!has(config, 'rulePolicy')) return undefined;
    return validate(config.rulePolicy, catalog(family, config), patterns(family, config));
  }

  function prune(family, config, renamed) {
    const policy = config.rulePolicy;
    if (!policy || !policy.assignments || !policy.assignments.length) return config;
    const canonicalName = (value) => value.trim().toLowerCase().replace(/\.+$/u, '');
    const active = new Set(patterns(family, config).map(canonicalName));
    const assignments = [];
    let changed = false;
    for (const item of policy.assignments) {
      const key = renamed && renamed.has(item.pattern) ? renamed.get(item.pattern) : item.pattern;
      const pattern = key && canonicalName(key);
      if (pattern && active.has(pattern)) {
        if (pattern !== item.pattern) changed = true;
        assignments.push(pattern === item.pattern ? item : {...item, pattern});
      } else {
        if (key && key !== item.pattern) fail();
        changed = true;
      }
    }
    return changed ? {...config, rulePolicy: {...policy, assignments}} : config;
  }

  function profileChanged(prior, next) {
    if (prior === next) return false;
    return !prior || !next || prior.id !== next.id || prior.kind !== next.kind ||
      prior.name !== next.name || !sameEndpoint(prior, next);
  }

  function compile(policy) {
    const byId = new Map(policy.profiles.map((entry) => [entry.id, entry]));
    const table = () => ({exact: new Map(), wildcard: new Map()});
    const tables = {manual: table(), group: table()};
    const put = (target, pattern, index, profileId) => {
      const item = byId.get(profileId);
      if (!item) fail('RULE_PROFILE_REQUIRED');
      const wildcard = pattern.startsWith('*.');
      const key = wildcard ? pattern.slice(2) : pattern;
      const map = wildcard ? target.wildcard : target.exact;
      if (!map.has(key)) map.set(key, {index, item, pattern});
    };
    for (const entry of policy.assignments) put(tables.manual, entry.pattern, 0, entry.profileId);
    policy.groups.forEach((group, i) => {
      if (group.enabled) {
        for (const domain of group.domains) put(tables.group, domain, i, group.profileId);
      }
    });
    if (Object.isFrozen(policy)) INDEX.set(policy, tables);
    return tables;
  }

  function chooseMatch(policy, hostname, tier) {
    if (!policy) return null;
    const table = (INDEX.get(policy) || compile(policy))[tier];
    let suffix = normalizeHost(hostname);
    let match = table.exact.get(suffix);
    while (suffix && (!match || match.index > 0)) {
      const candidate = table.wildcard.get(suffix);
      if (candidate && (!match || candidate.index < match.index)) match = candidate;
      const dot = suffix.indexOf('.');
      if (dot === -1) break;
      suffix = suffix.slice(dot + 1);
    }
    return match || null;
  }

  function choose(policy, hostname, tier) {
    const match = chooseMatch(policy, hostname, tier);
    return match && match.item;
  }

  function assignment(family, config, hostname) {
    if (!config || !config.rulePolicy || !hostname) return null;
    const host = normalizeHost(hostname);
    const ff = family === 'firefox';
    const value = (entry) => typeof entry === 'string' ? entry : entry.pattern;
    const matches = (entry) => entry.enabled !== false && hostMatchesPattern(host, value(entry), !ff);
    const rows = ff ? null : config.exceptions.concat(config.rules);
    if (ff ? config.rules.direct.some(matches) : rows.some((r) => r.action === 'DIRECT' && matches(r))) {
      return null;
    }
    if (ff ? config.rules.proxy.some(matches) : rows.some((r) => r.action === 'PROXY' && matches(r))) {
      const match = chooseMatch(config.rulePolicy, host, 'manual');
      return match && {profile: match.item, pattern: match.pattern, group: null};
    }
    const allow = ff ? config.rules.whitelist : config.whitelist;
    if ((allow.some((item) => item.enabled !== false && normalizePattern(value(item))) &&
        !allow.some(matches)) || host.endsWith('.onion')) return null;
    const match = chooseMatch(config.rulePolicy, host, 'group');
    return match && {profile: match.item, pattern: match.pattern, group: config.rulePolicy.groups[match.index]};
  }

  function effectiveProfile(family, config, hostname) {
    const match = assignment(family, config, hostname);
    return match && match.profile;
  }

  function popupAssignments(family, active, saved, hostname) {
    // Never pass a connection, list contents or storage IDs into the popup.
    const number = (_key, [ordinal]) => Number(ordinal);
    const describe = ({pattern, group, profile}) => {
      const match = group ?
        {source: 'group', pattern, groupName: group.name} : {source: 'manual', pattern};
      // Localize generated names on the page, where the UI language is known.
      // An identical name explicitly chosen by the user stays verbatim.
      const profileNumber = displayName(profile, number);
      const groupNumber = group && displayName(group, number);
      if (Number.isSafeInteger(profileNumber)) match.profileNumber = profileNumber;
      if (Number.isSafeInteger(groupNumber)) match.groupNumber = groupNumber;
      return match;
    };
    const before = assignment(family, active, hostname);
    const result = before ?
      {effectiveProfileName: before.profile.name, effectiveAssignment: describe(before)} : {};
    if (!saved) return result;
    const after = assignment(family, saved, hostname);
    if (!after) {
      if (before) result.profileRemoved = true;
    } else if (!before || profileChanged(before.profile, after.profile) ||
        before.pattern !== after.pattern || (before.group && before.group.id) !== (after.group && after.group.id) ||
        (before.group && before.group.name) !== (after.group && after.group.name)) {
      result.savedProfileName = after.profile.name;
      result.savedAssignment = describe(after);
    }
    return result;
  }

  function displayName(row, t) {
    const match = /^import-(profile|group)-([1-9][0-9]*)$/u.exec(row.id);
    if (!match || row.name !== (match[1] === 'profile' ? 'Profile ' : 'Group ') + match[2]) return row.name;
    return t(match[1] === 'profile' ? 'profileImported' : 'groupImported', [match[2]]);
  }

  function effectiveName(family, config, hostname) {
    const profile = effectiveProfile(family, config, hostname);
    return profile ? profile.name : null;
  }

  // One short-lived flag per failed top-level tab. No URL,
  // hostname, raw error, credential, page history or extra listener is retained.
  function failureNotice(now = Date.now) {
    const errors = new Set([
      'net::ERR_PROXY_CONNECTION_FAILED', 'net::ERR_SOCKS_CONNECTION_FAILED',
      'net::ERR_TUNNEL_CONNECTION_FAILED', 'net::ERR_NO_SUPPORTED_PROXIES',
      'net::ERR_PROXY_CERTIFICATE_INVALID', 'net::ERR_PROXY_AUTH_UNSUPPORTED',
      'NS_ERROR_PROXY_CONNECTION_REFUSED', 'NS_ERROR_UNKNOWN_PROXY_HOST',
      'NS_ERROR_PROXY_BAD_GATEWAY', 'NS_ERROR_PROXY_AUTHENTICATION_FAILED',
      'NS_ERROR_PROXY_GATEWAY_TIMEOUT', 'NS_ERROR_CONNECTION_REFUSED',
    ]);
    const pending = new Map();
    const navigating = new Map();
    function clear(tab) {
      const current = pending.get(tab);
      if (current) clearTimeout(current.timer);
      pending.delete(tab);
    }
    function start(details) {
      if (!details || details.type !== 'main_frame' || details.incognito ||
          !Number.isSafeInteger(details.tabId) || details.tabId < 0) return;
      clear(details.tabId);
      // Keep only the current top-level request identifier until its terminal
      // callback. A stale completion cannot invalidate a newer navigation.
      if (details.requestId !== undefined) navigating.set(details.tabId, details.requestId);
    }
    function finish(details) {
      if (!details || details.type !== 'main_frame') return false;
      if (details.requestId !== undefined && navigating.get(details.tabId) !== details.requestId) return false;
      navigating.delete(details.tabId);
      return true;
    }
    function reset() {
      navigating.clear();
      for (const tab of pending.keys()) clear(tab);
    }
    async function failed(details, verify) {
      if (!finish(details) || !Number.isSafeInteger(details.tabId) ||
          details.tabId < 0 || details.incognito || !errors.has(details.error)) return;
      const tab = details.tabId;
      clear(tab);
      const item = {until: now() + 60000};
      pending.set(tab, item);
      item.timer = setTimeout(() => {
        if (pending.get(tab) === item) pending.delete(tab);
      }, 60000);
      if (item.timer && typeof item.timer.unref === 'function') item.timer.unref();
      let id;
      try { id = await verify(); } catch (_error) { id = null; }
      if (pending.get(tab) !== item) return;
      if (!id || now() >= item.until) clear(tab);
      else item.id = id;
    }
    function matches(tab, generation) {
      const item = pending.get(tab);
      if (item && now() >= item.until) clear(tab);
      return Boolean(item && item.id && item.until > now() && item.id === generation);
    }
    return Object.freeze({start, finish, failed, matches, reset});
  }

  return Object.freeze({MAX_GROUPS, MAX_PROFILES, catalog, sameEndpoint, validPattern, validate,
    canonical, prune, choose, effectiveProfile, effectiveName, failureNotice, displayName, profileChanged,
    normalizePattern, hostMatchesPattern, validProxyHost, popupAssignments});
});
