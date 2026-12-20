'use strict';

(function publish(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.rucbSiteResources = api;
})(typeof globalThis === 'object' ? globalThis : this, function() {
  const LIMITS = Object.freeze({hosts: 100, requests: 1000, pending: 256,
    captureMs: 120000, retentionMs: 600000});
  const TYPES = ['image', 'media', 'script', 'stylesheet', 'xmlhttprequest', 'sub_frame'];

  function hostFromUrl(value) {
    if (typeof value !== 'string' || value.length > 8192) return '';
    try {
      const url = new URL(value);
      const host = url.hostname.toLowerCase().replace(/\.+$/u, '');
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
          host.length > 253 || !host.split('.').every((label) =>
            /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u.test(label))) return '';
      return host;
    } catch (_error) {
      return '';
    }
  }

  function matches(host, pattern) {
    if (!host || typeof pattern !== 'string' || pattern.length > 255) return false;
    const value = pattern.trim().toLowerCase().replace(/\.+$/u, '');
    if (value === '*') return true;
    const wildcard = value.startsWith('*.');
    if (value.startsWith('*') && !wildcard) {
      const suffix = value.slice(1).trim();
      return Boolean(suffix) && host.endsWith(suffix);
    }
    const hostname = wildcard ? value.slice(2) : value;
    if (/[\s/@\\?#:%*]/u.test(hostname)) return false;
    const base = hostFromUrl(`https://${hostname}/`);
    return Boolean(base) && (host === base || wildcard && host.endsWith(`.${base}`));
  }

  // A stopped report can contain 100 rows. Index the immutable Saved read once
  // so displaying it never performs a full scan for each observed hostname.
  const indexes = new WeakMap();
  function indexOfPatterns(entries) {
    const exact = new Map(), domains = new Map(), legacy = [];
    let any = null;
    entries.forEach((value, order) => {
      const pattern = value.pattern;
      if (typeof pattern !== 'string' || pattern.length > 255) return;
      const name = pattern.trim().toLowerCase().replace(/\.+$/u, '');
      const record = {order, ...value};
      if (name === '*') {
        if (!any) any = record;
      } else if (name.startsWith('*') && !name.startsWith('*.')) legacy.push(record);
      else {
        const domain = name.startsWith('*.');
        const part = domain ? name.slice(2) : name;
        if (/[\s/@\\?#:%*]/u.test(part)) return;
        const key = hostFromUrl('https://' + part + '/');
        const index = domain ? domains : exact;
        if (key && !index.has(key)) index.set(key, record);
      }
    });
    return (host) => {
      let best = any;
      const compare = (entry) => {
        if (entry && (!best || entry.order < best.order)) best = entry;
      };
      compare(exact.get(host));
      let suffix = host;
      while (suffix && domains.size) {
        compare(domains.get(suffix));
        const first = suffix.indexOf('.');
        if (first < 0) break;
        suffix = suffix.slice(first + 1);
      }
      for (const entry of legacy) {
        if (matches(host, entry.pattern)) compare(entry);
      }
      return best;
    };
  }

  function indexSaved(rules, whitelist, policy) {
    if (!policy && rules.direct.length + rules.proxy.length < 128) return rules;
    const groups = [];
    for (const list of policy && policy.groups || []) {
      if (list.enabled) {
        for (const pattern of list.domains) groups.push({pattern, list: list.name});
      }
    }
    const lookup = (values) => indexOfPatterns(values.map((pattern) => ({pattern})));
    const direct = lookup(rules.direct);
    const proxy = lookup(rules.proxy);
    const allowed = lookup(whitelist);
    const group = indexOfPatterns(groups);
    indexes.set(rules, (host) => {
      const d = direct(host);
      if (d) return savedMatch('DIRECT', d.pattern);
      const p = proxy(host);
      if (p) return savedMatch('PROXY', p.pattern);
      if (host.endsWith('.onion') || whitelist.length && !allowed(host)) return null;
      const item = group(host);
      return item ? {...savedMatch('PROXY', item.pattern), list: item.list} : null;
    });
    return rules;
  }

  function savedMatch(action, saved) {
    const pattern = saved.trim();
    const name = pattern.replace(/\.+$/u, '');
    const scope = name === '*' ? 'all' : name.startsWith('*.') ? 'domain' :
      name.startsWith('*') ? 'legacy' : 'exact';
    return {action, pattern, scope};
  }

  function ruleMatch(host, rules) {
    const lookup = indexes.get(rules);
    if (lookup) return lookup(host);
    for (const action of ['DIRECT', 'PROXY']) {
      const saved = rules[action.toLowerCase()].find((pattern) => matches(host, pattern));
      if (saved !== undefined) return savedMatch(action, saved);
    }
    return null;
  }

  function ruleState(host, rules) {
    const match = ruleMatch(host, rules);
    return match ? match.action : 'NONE';
  }

  function selectedHosts(hosts, rows, rules) {
    if (!Array.isArray(hosts) || !hosts.length || hosts.length > LIMITS.hosts ||
        new Set(hosts).size !== hosts.length) throw new Error('RESOURCE_SELECTION_INVALID');
    const observed = new Set(rows.map((row) => row.host));
    if (hosts.some((host) => !observed.has(host) || hostFromUrl(`https://${host}/`) !== host ||
        ruleState(host, rules) !== 'NONE')) throw new Error('RESOURCE_SELECTION_INVALID');
    return hosts.slice();
  }

  function createCapture({tabId, host, now = Date.now}) {
    if (!Number.isSafeInteger(tabId) || tabId < 0 || hostFromUrl(`https://${host}/`) !== host) {
      throw new Error('RESOURCE_TARGET_INVALID');
    }
    const startedAt = now();
    const rows = new Map();
    const pending = new Map();
    let phase = 'CAPTURING';
    let reason = '';
    let count = 0;
    let pageRequestId = null;
    let pageIncomplete = false;

    function stop(why = 'STOPPED') {
      if (phase === 'CAPTURING') {
        phase = 'STOPPED';
        reason = why;
      }
      pending.clear();
      pageRequestId = null;
    }

    function clear(why = 'CLEARED') {
      stop(why);
      reason = why;
      rows.clear();
      pageIncomplete = false;
      phase = 'CLEARED';
    }

    function tick() {
      if (now() >= startedAt + LIMITS.retentionMs) clear('EXPIRED');
      else if (phase === 'CAPTURING' && now() >= startedAt + LIMITS.captureMs) stop('TIME');
    }

    function observe(kind, details) {
      tick();
      if (phase !== 'CAPTURING' || !details || details.tabId !== tabId ||
          details.incognito === true || !Number.isFinite(details.timeStamp) ||
          details.timeStamp < startedAt || details.timeStamp > now() + 1000) return;
      if (typeof details.requestId !== 'string' || details.requestId.length > 128) return;
      const target = hostFromUrl(details.url);
      const failed = kind === 'ERROR' || kind === 'DONE' && Number.isInteger(details.statusCode) &&
          details.statusCode >= 400;
      if (details.type === 'main_frame') {
        if (kind === 'START') {
          if (target !== host) {
            clear(target ? 'SITE_CHANGED' : 'NAVIGATED');
            return;
          }
          pageRequestId = details.requestId;
          pageIncomplete = true;
        } else if (target === host && pageRequestId === details.requestId &&
            (kind === 'DONE' || kind === 'ERROR')) {
          pageRequestId = null;
          pageIncomplete = failed;
        }
        return;
      }
      if (!target || target === host) return;
      if (kind === 'START') {
        if (++count > LIMITS.requests || !rows.has(target) && rows.size >= LIMITS.hosts ||
            !pending.has(details.requestId) && pending.size >= LIMITS.pending) {
          stop('LIMIT');
          return;
        }
        if (!rows.has(target)) rows.set(target, {host: target, requests: 0, failures: 0,
          types: new Set(), failedTypes: new Set()});
        const row = rows.get(target);
        const type = TYPES.includes(details.type) ? details.type : 'other';
        row.requests += 1;
        row.types.add(type);
        pending.set(details.requestId, {host: target, type});
        return;
      }
      const request = pending.get(details.requestId);
      if (request && request.host === target) {
        // A redirect ends this hop. The destination starts under the same request ID.
        pending.delete(details.requestId);
        if (failed) {
          const row = rows.get(target);
          row.failures += 1;
          row.failedTypes.add(request.type);
        }
      }
    }

    function snapshot() {
      tick();
      return {phase, reason, host, tabId, pageIncomplete, rows: Array.from(rows.values(), (row) =>
        ({host: row.host, requests: row.requests, failures: row.failures,
          types: Array.from(row.types).sort(),
          failedTypes: Array.from(row.failedTypes).sort()})).sort((a, b) => a.host.localeCompare(b.host))};
    }

    return Object.freeze({observe, stop, clear, snapshot});
  }

  function createAdapter({family, rpc, initLanguage = async () => {}}) {
    async function readSettings() {
      if (family === 'chromium') {
        const result = await rpc('getState');
        const config = result.state.pacMods;
        await initLanguage(result.state.uiLanguage);
        const rules = {direct: [], proxy: []};
        for (const rule of (config.exceptions || []).concat(config.rules || [])) {
          if (rule.enabled !== false && ['DIRECT', 'PROXY'].includes(rule.action)) {
            rules[rule.action.toLowerCase()].push(rule.pattern);
          }
        }
        const canProxy = Boolean(result.proxyCandidates && result.proxyCandidates.available);
        const whitelist = (config.whitelist || []).filter((row) => row.enabled !== false)
            .map((row) => row.pattern);
        indexSaved(rules, whitelist, config.rulePolicy);
        return {revision: result.state.savedRevision, config, rules, canProxy};
      }
      const result = await rpc({type: 'firefox.settings.get'});
      const config = result.settings;
      const canProxy = (config.ownProxies || []).some((proxy) => proxy.enabled === true) ||
        ['localTor', 'torBrowser'].some((key) => config[key] && config[key].useForProxyRules === true) ||
        config.warp && config.warp.useForProxyRules === true && config.warp.candidates.length > 0;
      const rules = {direct: config.rules.direct.slice(), proxy: config.rules.proxy.slice()};
      indexSaved(rules, config.rules.whitelist || [], config.rulePolicy);
      return {revision: result.revision, config, rules, canProxy: Boolean(canProxy)};
    }

    async function read() {
      const {revision, rules, canProxy} = await readSettings();
      return {revision, rules, canProxy};
    }

    async function save(snapshot, hosts, rows, isTargetCurrent) {
      if (!snapshot.canProxy) throw new Error('RESOURCE_PROXY_REQUIRED');
      const {revision, config, rules, canProxy} = await readSettings();
      if (!Number.isSafeInteger(revision) || revision !== snapshot.revision) {
        throw new Error('SAVED_REVISION_CHANGED');
      }
      if (!canProxy) throw new Error('RESOURCE_PROXY_REQUIRED');
      const selection = selectedHosts(hosts, rows, rules);
      if (!await isTargetCurrent()) return false;
      const next = JSON.parse(JSON.stringify(config));
      if (family === 'chromium') {
        next.exceptions.push(...selection.map((host) =>
          ({pattern: host, action: 'PROXY', enabled: true, note: ''})));
        await rpc('setPacMods', {expectedRevision: revision, pacMods: next});
      } else {
        next.rules.proxy.push(...selection);
        await rpc({type: 'firefox.settings.replace', expectedRevision: revision, settings: next});
      }
      return true;
    }
    return Object.freeze({read, save});
  }

  return Object.freeze({LIMITS, hostFromUrl, matches, ruleMatch, ruleState, selectedHosts, createCapture, createAdapter});
});
