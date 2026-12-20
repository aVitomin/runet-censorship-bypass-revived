'use strict';

/* global mv3PacMods, mv3RoutingContract, rcbRulePolicy, tldts */

(function(exports) {

  const DOMAIN_OPTIONS = Object.freeze({
    allowPrivateDomains: true,
    extractHostname: false,
  });

  function normalizeHost(value) {

    let host = String(value || '').trim().toLowerCase();
    while (host.endsWith('.')) {
      host = host.slice(0, -1);
    }
    if (host.startsWith('[') && host.endsWith(']')) {
      host = host.slice(1, -1);
    }
    return host;

  }

  function normalizeRulePattern(value) {

    return mv3RoutingContract.normalizePattern(value);

  }

  function getRegistrableDomain(host) {

    const normalizedHost = normalizeHost(host);
    if (!normalizedHost) {
      return '';
    }
    return tldts.getDomain(normalizedHost, DOMAIN_OPTIONS) || '';

  }

  function getLegacyWildcardPattern(host, wildcardPattern) {

    const labels = normalizeHost(host).split('.').filter(Boolean);
    if (labels.length < 2) {
      return '';
    }
    const legacyPattern = `*.${labels.slice(-2).join('.')}`;
    return legacyPattern === wildcardPattern ? '' : legacyPattern;

  }

  function getSitePatterns(host) {

    const exactPattern = normalizeHost(host);
    const registrableDomain = getRegistrableDomain(exactPattern);
    const wildcardPattern = registrableDomain ?
      `*.${registrableDomain}` :
      exactPattern;
    return {
      exactPattern,
      wildcardPattern,
      wildcardAvailable: Boolean(registrableDomain),
      registrableDomain,
      legacyWildcardPattern: getLegacyWildcardPattern(
          exactPattern,
          wildcardPattern,
      ),
      domainResolution: 'public-suffix-list',
    };

  }

  function resolveRule(mods, patterns) {

    const entries = mods.exceptions.concat(mods.rules);
    const match = mv3RoutingContract.matchingSiteRule(patterns.exactPattern, {
      direct: entries.filter((entry) => entry.action === 'DIRECT'),
      proxy: entries.filter((entry) => entry.action === 'PROXY'),
    }, true);
    if (!match) {
      return {
        mode: 'auto',
        scope: patterns.wildcardAvailable ? 'domain' : 'host',
        pattern: patterns.wildcardPattern,
        legacy: false,
      };
    }
    const wildcard = match.pattern.startsWith('*');
    const result = {
      mode: match.mode.toLowerCase(),
      scope: wildcard ? 'domain' : 'host',
      pattern: match.pattern,
      legacy: wildcard && match.pattern !== patterns.wildcardPattern,
    };
    if (match.overlap) result.overlap = true;
    return result;

  }

  function getHostRuleState(pacMods, host) {

    return resolveRule(mv3PacMods.normalizePacMods(pacMods), getSitePatterns(host));

  }

  function setHostMode(pacMods, host, mode, scope) {

    const normalized = mv3PacMods.normalizePacMods(pacMods);
    const patterns = getSitePatterns(host);
    const selectedPattern =
      scope === 'domain' && patterns.wildcardAvailable ?
        patterns.wildcardPattern :
        patterns.exactPattern;
    const current = resolveRule(normalized, patterns);
    if (current.overlap || current.pattern === '*') {
      throw Object.assign(new Error('SITE_RULE_OVERLAP'), {code: 'SITE_RULE_OVERLAP'});
    }
    // Preserve the bucket, annotations and disabled rows. A PSL change may
    // have made the original wildcard impossible to generate from this host.
    const matches = (entry) => current.mode !== 'auto' && entry.enabled &&
      normalizeRulePattern(entry.pattern) === current.pattern;
    const bucket = normalized.rules.some(matches) ? normalized.rules : normalized.exceptions;
    const index = bucket.findIndex(matches);
    if (mode === 'auto') {
      if (index >= 0) bucket.splice(index, 1);
    } else if (index >= 0) {
      const [original] = bucket.splice(index, 1);
      bucket.push(Object.assign({}, original, {
        pattern: selectedPattern, action: mode === 'proxy' ? 'PROXY' : 'DIRECT',
      }));
    } else {
      bucket.push({pattern: selectedPattern, action: mode === 'proxy' ? 'PROXY' : 'DIRECT',
        enabled: true, note: ''});
    }
    const renamed = current.mode === 'proxy' && mode === 'proxy' ?
      new Map([[current.pattern, selectedPattern]]) : null;
    return normalized.rulePolicy ? rcbRulePolicy.prune('chromium', normalized, renamed) : normalized;

  }

  function selfTest() {

    const coUk = getSitePatterns('a.b.example.co.uk');
    const github = getSitePatterns('user.github.io');
    const ipv4 = getSitePatterns('192.0.2.1');
    const ipv6 = getSitePatterns('[2001:db8::1]');
    return {
      standardDomainUsesRegistrableDomain:
        getSitePatterns('sub.example.com').wildcardPattern ===
          '*.example.com',
      multiLabelSuffixUsesRegistrableDomain:
        coUk.wildcardPattern === '*.example.co.uk',
      unsafeLegacyWildcardIsIdentified:
        coUk.legacyWildcardPattern === '*.co.uk',
      privateSuffixIsRespected:
        github.wildcardPattern === '*.user.github.io',
      localhostHasNoDomainScope:
        getSitePatterns('localhost').wildcardAvailable === false,
      ipv4HasNoDomainScope: ipv4.wildcardAvailable === false,
      ipv6HasNoDomainScope:
        ipv6.exactPattern === '2001:db8::1' &&
        ipv6.wildcardAvailable === false,
      trailingDotIsRemoved:
        getSitePatterns('Sub.Example.Com.').exactPattern ===
          'sub.example.com',
    };

  }

  exports.mv3SiteScope = Object.freeze({
    getHostRuleState,
    getRegistrableDomain,
    getSitePatterns,
    normalizeHost,
    normalizeRulePattern,
    selfTest,
    setHostMode,
  });

})(self);
