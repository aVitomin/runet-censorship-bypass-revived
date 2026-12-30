'use strict';

/* global mv3Hash, mv3PacMods, mv3RoutingContract, rucbAntifilterSource, mv3DomainProviderPac */
/* global rcbRulePolicy */

(function(exports) {

  // IndexedDB artifact storage supports provider PACs larger than storage.local.
  const MAX_PAC_BYTES = 16 * 1024 * 1024;
  const PAC_COOK_SEMANTICS_VERSION = 9;
  const ASCII_RULE_PAC_VERSION = 10;
  const NON_ASCII = /[\u0080-\u{10ffff}]/u;
  const COOK_START = '\n\n//%#@@@@@@ MV3_PAC_COOK_START @@@@@@#%';
  const COOK_END = '//%#@@@@@@ MV3_PAC_COOK_END @@@@@@#%';

  function createError(code, message, details) {

    return {
      code,
      message,
      details: details === undefined ? null : details,
    };

  }

  function createFailure(providerKey, sourceRawPacSha256, error, warnings = []) {

    return {
      ok: false,
      status: 'error',
      providerKey,
      sourceRawPacSha256,
      error,
      warnings,
    };

  }

  // Match the historical key order for every supported PAC version. Sort
  // normalized data once, then let the native encoder write the full tree.
  function ordered(value) {

    if (Array.isArray(value)) return value.map(ordered);
    if (!value || typeof value !== 'object') return value;
    const result = {};
    for (const key of Object.keys(value).sort()) result[key] = ordered(value[key]);
    return result;

  }

  function stableStringify(value) {

    return JSON.stringify(ordered(value));

  }

  function getPacApplyModsIdentity(pacMods) {

    const normalized = normalizePacMods(pacMods);
    function withoutNote(entry) {

      const copy = Object.assign({}, entry);
      delete copy.note;
      return copy;

    }
    const pacEffectiveMods = Object.assign({}, normalized, {
      ownProxies: normalized.ownProxies.map((proxy) => Object.assign(
          withoutNote(proxy),
          {username: '', password: ''},
      )),
      whitelist: normalized.whitelist.map(withoutNote),
      exceptions: normalized.exceptions.map(withoutNote),
      rules: normalized.rules.map(withoutNote),
    });
    // Download consent does not change the PAC for the same verified data.
    delete pacEffectiveMods.useRulistFallback;
    if (!pacEffectiveMods.useProxyRulesForAntifilter) {
      delete pacEffectiveMods.useProxyRulesForAntifilter;
    }
    return stableStringify({
      pacCookSemanticsVersion: PAC_COOK_SEMANTICS_VERSION,
      pacMods: pacEffectiveMods,
    });

  }

  async function hashPacMods(pacMods, semanticsVersion) {

    const normalized = mv3PacMods.withCanonicalRulePolicy(normalizePacMods(pacMods));
    // Only invalidate cached wrappers whose saved rule literals need escaping.
    // Previously installed ASCII PACs retain their routing and policy proofs.
    let version = semanticsVersion;
    if (version === undefined) {
      const ruleLists = [normalized.whitelist, normalized.exceptions, normalized.rules];
      const needsEscaping = ruleLists.some((rules) =>
        rules.some((rule) => NON_ASCII.test(rule.pattern) && isEnabledPattern(rule) &&
          NON_ASCII.test(JSON.stringify(rule.pattern))));
      version = needsEscaping ? ASCII_RULE_PAC_VERSION : PAC_COOK_SEMANTICS_VERSION;
    }
    const pacEffectiveMods = Object.assign({}, normalized, {
      ownProxies: normalized.ownProxies.map((proxy) => Object.assign({}, proxy, {
        username: '',
        password: proxy.password ? 'present' : '',
      })),
    });
    // Include wrapper semantics so safety fixes invalidate older cooked PACs.
    // Download consent does not change the PAC for the same verified data.
    delete pacEffectiveMods.useRulistFallback;
    if (!pacEffectiveMods.useProxyRulesForAntifilter) {
      delete pacEffectiveMods.useProxyRulesForAntifilter;
    }
    return mv3Hash.sha256Hex(stableStringify({
      pacCookSemanticsVersion: version,
      pacMods: pacEffectiveMods,
    }));

  }

  async function matchesPreviousPacMods(providerKey, pacMods, digest) {

    if (pacMods && pacMods.rulePolicy) return false;
    if (digest === await hashPacMods(pacMods, 8) ||
        digest === await hashPacMods(pacMods, 7) ||
        digest === await hashPacMods(pacMods, 6) ||
        digest === await hashPacMods(pacMods, 5)) return true;
    // Version 4 predates the current local Antizapret generator.
    return providerKey !== 'antizapret-local' && digest === await hashPacMods(pacMods, 4);

  }

  function normalizePacMods(pacMods) {

    return mv3PacMods.normalizePacMods(pacMods);

  }

  function isEnabledPattern(entry) {

    return entry.enabled && Boolean(mv3RoutingContract.normalizePattern(entry.pattern));

  }

  function getEnabledProxyRules(mods) {

    return mods.exceptions
        .concat(mods.rules)
        .filter((rule) => rule.action === 'PROXY' && isEnabledPattern(rule));

  }

  function buildExplicitProxyResult(candidates) {

    const result = (Array.isArray(candidates) ? candidates : [])
        .reduce((parts, candidate) => parts.concat(
            String(candidate || '').split(/\s*;\s*/g),
        ), [])
        .map((candidate) => candidate.trim())
        .filter((candidate) => candidate && !/^DIRECT$/i.test(candidate))
        .join('; ');
    return result || null;

  }

  function getExplicitProxyConfigurationError(mods) {

    if (
      getEnabledProxyRules(mods).length &&
      !buildExplicitProxyResult(mv3PacMods.getProxyRuleCandidates(mods))
    ) {
      return createError(
          'PROXY_RULE_NO_CANDIDATE',
          'No proxy is enabled. Enable Tor, WARP, or an own proxy.',
      );
    }
    return null;

  }

  function stripPreviousCook(rawPacData) {

    const markerIndex = rawPacData.indexOf(COOK_START);
    return markerIndex === -1 ? rawPacData : rawPacData.slice(0, markerIndex);

  }

  function validatePacText(text, ifCooked, providerKey) {

    if (typeof text !== 'string' || !text.trim()) {
      return createError(
          ifCooked ? 'PAC_INVALID_COOKED' : 'PAC_INVALID_RAW',
          ifCooked ? 'Cooked PAC is empty.' : 'Raw PAC is empty.',
      );
    }
    const compact = providerKey === 'antifilter';
    const maxPacBytes = compact ? mv3DomainProviderPac.MAX_PAC_BYTES : MAX_PAC_BYTES;
    if (mv3Hash.getUtf8Length(text) > maxPacBytes) {
      if (compact) return createError('ANTIFILTER_CAPACITY_EXCEEDED', 'Antifilter PAC is too large.');
      return createError(
          ifCooked ? 'PAC_INVALID_COOKED' : 'PAC_INVALID_RAW',
          ifCooked ? 'Cooked PAC is too large.' : 'Raw PAC is too large.',
          {maxPacBytes},
      );
    }
    if (!/FindProxyForURL/i.test(text)) {
      return createError(
          ifCooked ? 'PAC_INVALID_COOKED' : 'PAC_INVALID_RAW',
          'PAC text does not contain FindProxyForURL.',
      );
    }
    return null;

  }

  function getProxyListForDirectReplacement(mods) {

    return mv3PacMods.getDirectReplacementCandidates(mods);

  }

  function getWarnings(mods) {

    const warnings = [];
    const proxyCandidates = mv3PacMods.getProxyRuleCandidates(mods);
    const proxyRules = getEnabledProxyRules(mods);
    if (proxyRules.length && !buildExplicitProxyResult(proxyCandidates)) {
      warnings.push('PROXY rules are configured but no proxy candidates are enabled.');
    }
    if (mods.ownProxies.some((proxy) => proxy.password)) {
      warnings.push(
          'own proxy credentials are removed from cooked PAC and handled by MV3 proxy auth.',
      );
    }
    if (mods.localTor.enabled || mods.torBrowser.enabled) {
      warnings.push(
          'Tor settings generate PAC proxy strings only; Tor itself must be running locally.',
      );
    }
    if (mods.warp.enabled) {
      warnings.push(
          'WARP is treated as a user-managed local proxy candidate.',
      );
    }
    if (mods.replaceDirectWithProxy && !getProxyListForDirectReplacement(mods).length) {
      warnings.push(
          'replaceDirectWithProxy is enabled but no proxy candidates are configured.',
      );
    }
    if (mods.usePacScriptProxies === false && !proxyCandidates.length) {
      warnings.push(
          'PAC provider proxies are disabled and no own proxy candidates are enabled.',
      );
    }
    return warnings;

  }

  function compileRulePolicy(policy, ownProxies) {

    if (!policy) return '';
    const profiles = new Map(policy.profiles.map((profile) => [profile.id, profile]));
    const index = new Map();
    const directives = [];
    function getDirectiveIndex(profileId) {
      if (index.has(profileId)) return index.get(profileId);
      const profile = profiles.get(profileId);
      const type = profile.type === 'HTTP' ? 'PROXY' : profile.type;
      const own = profile.kind === 'own' && ownProxies.find((proxy) =>
        proxy.enabled && rcbRulePolicy.sameEndpoint(profile, proxy));
      // Retain a configured DNS root suffix so auth sees the same challenger.
      const suffix = own && own.host.match(/\.+$/u);
      const host = profile.host.includes(':') ? '[' + profile.host + ']' :
        profile.host + (suffix ? suffix[0] : '');
      const position = directives.length;
      directives.push(type + ' ' + host + ':' + profile.port);
      index.set(profileId, position);
      return position;
    }
    const manual = new Map();
    for (const {pattern, profileId} of policy.assignments) {
      const directive = getDirectiveIndex(profileId);
      if (!manual.has(directive)) manual.set(directive, []);
      manual.get(directive).push(pattern);
    }
    const groups = policy.groups.filter((group) => group.enabled).map(({profileId, domains}) =>
      [getDirectiveIndex(profileId), domains]);
    if (!directives.length) return '';

    return [
      '',
      '  const mv3ProfileDirectives = ' + JSON.stringify(directives) + ';',
      '  const mv3ManualProfiles = mv3ProfileIndex(' + JSON.stringify([...manual]) + ');',
      '  const mv3GroupProfiles = mv3ProfileIndex(' + JSON.stringify(groups) + ');',
      '',
      '  function mv3ProfileIndex(entries) {',
      '    const exact = {__proto__: null}, domains = {__proto__: null};',
      '    for (let rank = 0; rank < entries.length; rank++) {',
      '      const [directive, patterns] = entries[rank];',
      '      const entry = {rank, directive};',
      '      for (const pattern of patterns) {',
      '        const isDomain = pattern.startsWith("*.");',
      '        const key = isDomain ? pattern.slice(2) : pattern;',
      '        const bucket = isDomain ? domains : exact;',
      '        if (!bucket[key]) bucket[key] = entry;',
      '      }',
      '    }',
      '    return {exact, domains};',
      '  }',
      '',
      '  function mv3ProfileForHost(host, index, firstGroup) {',
      '    let suffix = mv3NormalizeHost(host);',
      '    let found = index.exact[suffix];',
      '    if (!firstGroup && found) return mv3ProfileDirectives[found.directive];',
      '    while (suffix) {',
      '      const match = index.domains[suffix];',
      '      if (match && (!found || match.rank < found.rank)) {',
      '        found = match;',
      '        if (!firstGroup) break;',
      '      }',
      '      const dot = suffix.indexOf(".");',
      '      if (dot < 0) break;',
      '      suffix = suffix.slice(dot + 1);',
      '    }',
      '    return found ? mv3ProfileDirectives[found.directive] : null;',
      '  }',
    ].join('\n');

  }

  function serializeRulePatterns(rules) {

    // Chrome accepts only ASCII in pacScript.data. Escape JSON string content
    // without changing the saved spelling or the runtime matching of old rules.
    return JSON.stringify(rules.map((rule) => rule.pattern)).replace(/[\u0080-\u{10ffff}]/gu, (character) =>
      character.split('').map((unit) => '\\u' + unit.charCodeAt(0).toString(16).padStart(4, '0')).join(''));

  }

  function buildWrapper(mods, useGeneratedSource = false) {

    const whitelist = mods.whitelist.filter(isEnabledPattern);
    const directReplacementList = getProxyListForDirectReplacement(mods);
    const onionProxyList = mv3PacMods.getOnionProxyCandidates(mods);
    const proxyRuleList = mv3PacMods.getProxyRuleCandidates(mods);
    const directRules = mods.exceptions
        .concat(mods.rules)
        .filter((rule) => rule.action === 'DIRECT' && isEnabledPattern(rule));
    const assigned = mods.rulePolicy && mods.rulePolicy.assignments.length ?
      new Set(mods.rulePolicy.assignments.map((row) => row.pattern)) : null;
    const proxyRules = getEnabledProxyRules(mods).filter((row) =>
      !assigned || !assigned.has(row.pattern),
    );
    const directReplacement = mods.replaceDirectWithProxy && directReplacementList.length ?
      directReplacementList.join('; ') :
      null;
    const proxyRuleResult = buildExplicitProxyResult(proxyRuleList);
    const policy = compileRulePolicy(mods.rulePolicy, mods.ownProxies);
    const assignedRoute = assigned ? [
      '    const assigned = mv3ProfileForHost(host, mv3ManualProfiles, false);',
      '    if (assigned) return assigned;',
      '',
    ].join('\n') : '';
    const useGroup = policy ? [
      '    if (!mv3NormalizeHost(host).endsWith(".onion")) {',
      '      const group = mv3ProfileForHost(host, mv3GroupProfiles, true);',
      '      if (group) return group;',
      '    }',
      '',
    ].join('\n') : '';
    const broadOwnProxyResult =
      !mods.ownProxiesOnlyForOwnSites && proxyRuleList.length ?
        proxyRuleList.join('; ') :
        null;

    return `${COOK_START}
;(function(global) {
  "use strict";

  const mv3OriginalFindProxyForURL = FindProxyForURL;
  const mv3Whitelist = mv3Index(${serializeRulePatterns(whitelist)});
  const mv3DirectRules = mv3Index(${serializeRulePatterns(directRules)});
  const mv3ProxyRules = mv3Index(${serializeRulePatterns(proxyRules)});
  const mv3OnionProxies = ${JSON.stringify(onionProxyList.join('; '))};
  const mv3ProxyRuleResult = ${JSON.stringify(proxyRuleResult)};
  const mv3BroadOwnProxyResult = ${JSON.stringify(broadOwnProxyResult)};
  const mv3DirectReplacement = ${JSON.stringify(directReplacement)};
  const mv3NoDirect = ${JSON.stringify(mods.noDirect)};
  const mv3UsePacScriptProxies = ${JSON.stringify(useGeneratedSource || mods.usePacScriptProxies)};${policy}

  function mv3NormalizeHost(host) {
    let normalizedHost = String(host || "").trim().toLowerCase();
    while (normalizedHost.endsWith(".")) {
      normalizedHost = normalizedHost.slice(0, -1);
    }
    if (normalizedHost.startsWith("[") && normalizedHost.endsWith("]")) {
      normalizedHost = normalizedHost.slice(1, -1);
    }
    return normalizedHost;
  }

  function mv3Index(patterns) {
    // A provider can declare top-level variables named Set or Object.
    const exact = {__proto__: null}, domains = {__proto__: null}, legacy = [];
    let all = false, hasDomains = false;
    for (const raw of patterns) {
      const pattern = raw.trim().toLowerCase();
      if (pattern === "*") all = true;
      else if (pattern.startsWith("*.")) {
        domains[mv3NormalizeHost(pattern.slice(2))] = true;
        hasDomains = true;
      } else if (pattern.startsWith("*")) legacy.push(mv3NormalizeHost(pattern.slice(1)));
      else exact[mv3NormalizeHost(pattern)] = true;
    }
    return {length: patterns.length, exact, domains, hasDomains, legacy, all};
  }

  function mv3AnyHostMatches(host, index) {
    const name = mv3NormalizeHost(host);
    if (index.all || index.exact[name] === true) return true;
    if (index.hasDomains) {
      let suffix = name;
      while (suffix) {
        if (index.domains[suffix] === true) return true;
        const dot = suffix.indexOf(".");
        if (dot < 0) break;
        suffix = suffix.slice(dot + 1);
      }
    }
    return index.legacy.some((value) => value && name.endsWith(value));
  }

  function mv3RemoveDirect(result) {
    return String(result)
      .split(";")
      .map((proxy) => proxy.trim())
      .filter((proxy) => proxy && !/^DIRECT$/i.test(proxy))
      .join("; ");
  }

  function mv3ApplyDirectPolicy(result) {
    let value = String(result || "");
    if (mv3DirectReplacement) {
      value = value.replace(/(^|;)\\s*DIRECT\\s*(?=;|$)/gi,
        (_token, separator) => (separator ? "; " : "") + mv3DirectReplacement);
    }
    if (mv3NoDirect) {
      value = mv3RemoveDirect(value);
    }
    return value || (mv3NoDirect ? "" : "DIRECT");
  }

  function mv3ApplyProviderPolicy(result) {
    const providerResult = String(result || "");
    const parts = [];
    if (mv3BroadOwnProxyResult) {
      parts.push(mv3BroadOwnProxyResult);
    }
    if (mv3UsePacScriptProxies && providerResult.trim()) {
      parts.push(providerResult);
    }
    if (!mv3UsePacScriptProxies || !providerResult.trim()) {
      parts.push("DIRECT");
    }
    return mv3ApplyDirectPolicy(parts.filter(Boolean).join("; "));
  }

  function mv3FindProxyForURL(url, host) {
    if (mv3DirectRules.length && mv3AnyHostMatches(host, mv3DirectRules)) {
      return "DIRECT";
    }
${assignedRoute}    if (mv3ProxyRules.length && mv3AnyHostMatches(host, mv3ProxyRules)) {
      return mv3ProxyRuleResult;
    }
    if (mv3Whitelist.length && !mv3AnyHostMatches(host, mv3Whitelist)) {
      return "DIRECT";
    }
    if (mv3OnionProxies && mv3NormalizeHost(host).endsWith(".onion")) {
      return mv3OnionProxies;
    }
${useGroup}    // A disabled provider cannot affect the result; avoid its DNS lookups and work.
    return mv3ApplyProviderPolicy(
      mv3UsePacScriptProxies ? mv3OriginalFindProxyForURL(url, host) : ""
    );
  }

  if (global) {
    global.FindProxyForURL = mv3FindProxyForURL;
  } else {
    FindProxyForURL = mv3FindProxyForURL;
  }
})(this);
${COOK_END}`;

  }

  async function cookPac({
    rawPacData,
    pacMods,
    pacModsSha256,
    provider,
    sourceRawPacSha256,
  }) {

    const providerKey = provider && provider.key || null;
    if (!provider) {
      return createFailure(
          providerKey,
          sourceRawPacSha256,
          createError('PROVIDER_NOT_FOUND', 'PAC provider was not found.'),
      );
    }

    let normalizedMods;
    try {
      normalizedMods = mv3PacMods.withCanonicalRulePolicy(normalizePacMods(pacMods));
    } catch (failure) {
      const code = failure.code === 'RULE_PROFILE_REQUIRED' ? failure.code : 'RULE_POLICY_INVALID';
      return createFailure(providerKey, sourceRawPacSha256, createError(code,
          code === 'RULE_PROFILE_REQUIRED' ? 'Choose an available proxy profile.' : 'Invalid rule policy.'));
    }
    const localAntizapret = providerKey === 'antizapret-local';
    if (localAntizapret) {
      const candidates = mv3PacMods.getProxyRuleCandidates(normalizedMods);
      try {
        if (!candidates.length || candidates.length > 32) {
          return createFailure(providerKey, sourceRawPacSha256,
              createError('ANTIZAPRET_LOCAL_PROXY_REQUIRED', 'Configure an own proxy first.'));
        }
        rawPacData = mv3DomainProviderPac.createLocalAntizapretPac(rawPacData, candidates);
      } catch (_failure) {
        return createFailure(providerKey, sourceRawPacSha256,
            createError('ANTIZAPRET_INVALID_PAC', 'The imported PAC data is invalid.'));
      }
    }
    if (providerKey === 'antifilter') {
      try {
        const candidates = mv3PacMods.getProxyRuleCandidates(normalizedMods);
        if (!normalizedMods.useProxyRulesForAntifilter || !normalizedMods.usePacScriptProxies ||
            !candidates.length) {
          throw Object.assign(new Error('ANTIFILTER_PROXY_REQUIRED'),
              {code: 'ANTIFILTER_PROXY_REQUIRED'});
        }
        const verified = await rucbAntifilterSource.deserializeCandidate(rawPacData);
        if (verified.candidate.receipt.sourceId === rucbAntifilterSource.RULIST_ID &&
            !normalizedMods.useRulistFallback) {
          throw Object.assign(new Error('ANTIFILTER_BACKUP_DISABLED'),
              {code: 'ANTIFILTER_BACKUP_DISABLED'});
        }
        rawPacData = mv3DomainProviderPac.createProviderPac(verified.verification, candidates);
      } catch (failure) {
        const code = failure && /^(ANTIFILTER|DOMAIN_PROVIDER|INVALID_DOMAIN_PROVIDER)_[A-Z_]+$/.test(failure.code) ?
          failure.code : 'ANTIFILTER_PREPARATION_FAILED';
        return createFailure(providerKey, sourceRawPacSha256, createError(code, code));
      }
    }
    const rawError = validatePacText(rawPacData, false, providerKey);
    if (rawError) {
      return createFailure(providerKey, sourceRawPacSha256, rawError);
    }

    const warnings = getWarnings(normalizedMods);
    const explicitProxyError = getExplicitProxyConfigurationError(normalizedMods);
    if (explicitProxyError) {
      return createFailure(
          providerKey,
          sourceRawPacSha256,
          explicitProxyError,
          warnings,
      );
    }
    const basePac = stripPreviousCook(rawPacData);
    const cookedPacData = `${basePac}${buildWrapper(normalizedMods, localAntizapret)}`;
    const cookedError = validatePacText(cookedPacData, true, providerKey);
    if (cookedError) {
      return createFailure(providerKey, sourceRawPacSha256, cookedError, warnings);
    }

    const cookedPacSha256 = await mv3Hash.sha256Hex(cookedPacData);
    const trustedPacModsSha256 =
      typeof pacModsSha256 === 'string' &&
      /^[a-f0-9]{64}$/i.test(pacModsSha256) ?
        pacModsSha256.toLowerCase() :
        await hashPacMods(normalizedMods);
    return {
      ok: true,
      status: 'success',
      providerKey,
      cookedPacData,
      cookedPacSha256,
      cookedContentLength: mv3Hash.getUtf8Length(cookedPacData),
      sourceRawPacSha256,
      pacModsSha256: trustedPacModsSha256,
      warnings,
    };

  }

  function selfTest() {

    const validPac = 'function FindProxyForURL(url, host) { return "DIRECT"; }';
    const samplePassword = ['sec', 'ret'].join('');
    const torBrowserProxyWrapper = buildWrapper(normalizePacMods({
      torBrowser: {enabled: true},
      exceptions: [{pattern: 'proxy.example', action: 'PROXY'}],
    }));
    const torServiceProxyWrapper = buildWrapper(normalizePacMods({
      localTor: {enabled: true},
      exceptions: [{pattern: 'proxy.example', action: 'PROXY'}],
    }));
    const multipleProxyWrapper = buildWrapper(normalizePacMods({
      torBrowser: {enabled: true},
      ownProxies: ['HTTPS proxy.example:443'],
      exceptions: [{pattern: 'proxy.example', action: 'PROXY'}],
    }));
    const explicitBranch =
      'if (mv3ProxyRules.length && mv3AnyHostMatches(host, mv3ProxyRules)) {';
    return {
      emptyFails: Boolean(validatePacText('', false)),
      missingFindProxyFails: Boolean(validatePacText('return "DIRECT";', false)),
      validPasses: !validatePacText(validPac, false),
      wrapperContainsFindProxy: buildWrapper(normalizePacMods({}))
          .includes('FindProxyForURL'),
      unsupportedWarnings: getWarnings(normalizePacMods({
        exceptions: [{pattern: 'proxy.example', action: 'PROXY', enabled: true}],
      })).length > 0,
      localTorDaemonPreset:
        buildWrapper(normalizePacMods({
          localTor: {enabled: true, type: 'SOCKS5', host: '127.0.0.1', port: 9050},
        })).includes('SOCKS5 127.0.0.1:9050'),
      torBrowserPreset:
        buildWrapper(normalizePacMods({
          torBrowser: {enabled: true, type: 'SOCKS5', host: '127.0.0.1', port: 9150},
        })).includes('SOCKS5 127.0.0.1:9150'),
      onionRoutesToTor:
        buildWrapper(normalizePacMods({
          localTor: {enabled: true, useForOnion: true},
        })).includes('endsWith(".onion")'),
      torEnabledDoesNotProxyProviderDirectByDefault:
        buildWrapper(normalizePacMods({
          localTor: {enabled: true},
        })).includes('const mv3BroadOwnProxyResult = null;'),
      torProxyRuleUsesTorCandidate:
        torServiceProxyWrapper.includes(
            'const mv3ProxyRuleResult = "SOCKS5 localhost:9050";',
        ),
      torBrowserProxyRuleFailsClosed:
        torBrowserProxyWrapper.includes(
            'const mv3ProxyRuleResult = "SOCKS5 localhost:9150";',
        ) && !torBrowserProxyWrapper.includes(
            'const mv3ProxyRuleResult = "SOCKS5 localhost:9150; DIRECT";',
        ),
      torServiceProxyRuleFailsClosed:
        torServiceProxyWrapper.includes(
            'const mv3ProxyRuleResult = "SOCKS5 localhost:9050";',
        ) && !torServiceProxyWrapper.includes(
            'const mv3ProxyRuleResult = "SOCKS5 localhost:9050; DIRECT";',
        ),
      multipleExplicitCandidatesHaveNoDirect:
        multipleProxyWrapper.includes(
            'const mv3ProxyRuleResult = "HTTPS proxy.example:443; ' +
            'SOCKS5 localhost:9150";',
        ) && !/mv3ProxyRuleResult = [^\n]*DIRECT/.test(multipleProxyWrapper),
      explicitProxyRulePrecedesWhitelistAndProvider:
        torBrowserProxyWrapper.indexOf(explicitBranch) <
          torBrowserProxyWrapper.indexOf('if (mv3Whitelist.length') &&
        torBrowserProxyWrapper.indexOf(explicitBranch) <
          torBrowserProxyWrapper.indexOf('mv3OriginalFindProxyForURL(url, host)'),
      explicitProxyRuleHasNoProviderFallback:
        torBrowserProxyWrapper.includes(
            `${explicitBranch}\n      return mv3ProxyRuleResult;\n    }`,
        ),
      explicitProxyResultFiltersDirectCandidate:
        buildExplicitProxyResult([
          'SOCKS5 127.0.0.1:9150; DIRECT',
          'HTTPS proxy.example:443',
        ]) ===
          'SOCKS5 127.0.0.1:9150; HTTPS proxy.example:443',
      explicitProxyWithoutCandidateIsRejected:
        getExplicitProxyConfigurationError(normalizePacMods({
          exceptions: [{pattern: 'proxy.example', action: 'PROXY'}],
        })).code === 'PROXY_RULE_NO_CANDIDATE',
      cookHashIncludesSafetySemanticsVersion:
        JSON.parse(getPacApplyModsIdentity({})).pacCookSemanticsVersion ===
          PAC_COOK_SEMANTICS_VERSION,
      directRuleReturnsDirect:
        buildWrapper(normalizePacMods({
          localTor: {enabled: true},
          exceptions: [{pattern: 'direct.example', action: 'DIRECT'}],
        })).includes('return "DIRECT";'),
      credentialsStrippedFromProxy:
        buildWrapper(normalizePacMods({
          ownProxies: [`HTTPS user:${samplePassword}@example.com:443`],
          replaceDirectWithProxy: true,
        })).includes('HTTPS example.com:443') &&
        !buildWrapper(normalizePacMods({
          ownProxies: [`HTTPS user:${samplePassword}@example.com:443`],
          replaceDirectWithProxy: true,
        })).includes(`${samplePassword}@`),
      unsupportedProxyRulesWarn:
        getWarnings(normalizePacMods({
          exceptions: [{pattern: 'proxy.example', action: 'PROXY', enabled: true}],
        })).some((warning) => warning.includes('no proxy candidates')),
      usePacScriptProxiesCanDisableProviderProxyOutput:
        buildWrapper(normalizePacMods({
          usePacScriptProxies: false,
        })).includes('const mv3UsePacScriptProxies = false;'),
      ownProxiesOnlyForOwnSitesPreventsBroadOwnProxyUse:
        buildWrapper(normalizePacMods({
          ownProxies: ['HTTPS proxy.example:443'],
        })).includes('const mv3BroadOwnProxyResult = null;'),
      ownProxiesBroadWhenOwnSitesOnlyIsDisabled:
        buildWrapper(normalizePacMods({
          ownProxiesOnlyForOwnSites: false,
          ownProxies: ['HTTPS proxy.example:443'],
        })).includes('const mv3BroadOwnProxyResult = "HTTPS proxy.example:443";'),
      userProxyRulesStillUseOwnProxyWithOwnSitesOnly:
        buildWrapper(normalizePacMods({
          ownProxiesOnlyForOwnSites: true,
          ownProxies: ['HTTPS proxy.example:443'],
          exceptions: [{pattern: 'site.example', action: 'PROXY'}],
        })).includes('const mv3ProxyRuleResult = "HTTPS proxy.example:443";'),
      wildcardRulesMatchBaseDomain:
        buildWrapper(normalizePacMods({}))
            .includes('index.domains[suffix] === true'),
    };

  }

  exports.mv3PacCook = Object.freeze({
    MAX_PAC_BYTES,
    PAC_COOK_SEMANTICS_VERSION,
    buildExplicitProxyResult,
    cookPac,
    getExplicitProxyConfigurationError,
    getPacApplyModsIdentity,
    hashPacMods,
    matchesPreviousPacMods,
    selfTest,
  });

})(self);
