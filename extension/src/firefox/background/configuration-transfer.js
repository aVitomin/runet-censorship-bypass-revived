'use strict';
/* global require */

(function(root, factory) {

  const api = typeof module === 'object' && module.exports ?
    factory(require('../../shared/configuration-transfer'), require('./settings-control')) :
    factory(root.rucbConfigurationTransfer, root.rucbFirefoxSettingsControl);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.rucbFirefoxConfigurationTransfer = api;

})(typeof globalThis === 'object' ? globalThis : this, function(Format, Settings) {

  function supportSettings(settings) {

    return {source: ['manual', 'anticensority', 'antifilter', 'antizapret-local'].includes(settings.source) ? settings.source : 'unknown',
      providerProxies: settings.flags.useProviderProxies,
      useProxyRulesForAntifilter: settings.flags.useProxyRulesForAntifilter === true,
      proxyAuthentication: true,
      ownProxiesOnlyForOwnSites: settings.flags.ownProxiesOnlyForOwnSites,
      replaceDirectWithProxy: settings.flags.replaceDirectWithProxy,
      noDirect: settings.flags.noDirect};

  }

  function projectSaved(settings) {

    const profile = (value, kind, index) => ({name: `${kind}-${index + 1}`, kind,
      type: value.type, host: value.host, port: value.port,
      enabled: kind === 'own' ? value.enabled : value.useForProxyRules,
      useForOnion: value.useForOnion === true, useAsDirectReplacement: value.useAsDirectReplacement,
      proxyDNS: value.proxyDNS, timeoutSeconds: value.failoverTimeoutSeconds,
      credentialsRequired: Boolean(value.credentials && value.credentials.mode !== 'NONE')});
    const proxies = settings.ownProxies.map((value, index) => profile(value, 'own', index));
    for (const kind of ['localTor', 'torBrowser']) proxies.push(profile(settings[kind], kind, 0));
    settings.warp.candidates.forEach((value, index) => proxies.push(profile(
        Object.assign({}, value, {useForProxyRules: settings.warp.useForProxyRules,
          useAsDirectReplacement: settings.warp.useAsDirectReplacement}), 'warp', index)));
    const routes = settings.rules.direct.map((rule) => Format.fromPattern(rule, 'direct'))
        .concat(settings.rules.proxy.map((rule) => Format.fromPattern(rule, 'proxy')));
    const projected = {routes,
      allowlist: settings.rules.whitelist.map((rule) => Format.fromPattern(rule)), proxies,
      routing: {providerProxies: settings.flags.useProviderProxies, proxyAuthentication: true,
        useProxyRulesForAntifilter: settings.flags.useProxyRulesForAntifilter === true,
        ownProxiesOnlyForOwnSites: settings.flags.ownProxiesOnlyForOwnSites,
        replaceDirectWithProxy: settings.flags.replaceDirectWithProxy,
        noDirect: settings.flags.noDirect},
      source: {kind: 'builtin', id: settings.source || 'anticensority'}};
    if (!projected.routing.useProxyRulesForAntifilter) {
      delete projected.routing.useProxyRulesForAntifilter;
    }
    return Format.projectRulePolicy('firefox', settings, projected);

  }

  function fromSettings(settings) {

    return Format.configuration(projectSaved(settings), {localExport: true});

  }

  function preview(settings, incoming, unsupported) {

    return Format.preview(projectSaved(settings), incoming, unsupported);

  }

  function toSettings(configuration) {

    const config = Format.configuration(configuration);
    // Firefox has never matched the bare star. Importing it as a no-op could
    // silently discard a Chromium-wide policy. Do not activate old rows either.
    if (config.routes.concat(config.allowlist).some((item) => Format.pattern(item) === '*')) {
      Format.fail('TRANSFER_GLOBAL_UNSUPPORTED');
    }
    const settings = Settings.createDefaultSettings();
    const unsupported = [];
    const endpoint = (value) => ({type: value.type, host: value.host, port: value.port,
      proxyDNS: value.proxyDNS === null ? value.type === 'SOCKS5' : value.proxyDNS,
      failoverTimeoutSeconds: value.timeoutSeconds});
    settings.ownProxies = config.proxies.filter((value) => value.kind === 'own').map((value, index) =>
      Object.assign(endpoint(value), {id: `import-own-${index + 1}`, enabled: value.enabled,
        useAsDirectReplacement: value.useAsDirectReplacement,
        credentials: {mode: value.credentialsRequired ? 'MISSING' : 'NONE'}}));
    for (const kind of ['localTor', 'torBrowser']) {
      const value = config.proxies.find((entry) => entry.kind === kind);
      settings[kind] = value ? Object.assign(endpoint(value), {useForProxyRules: value.enabled,
        useForOnion: value.useForOnion, useAsDirectReplacement: value.useAsDirectReplacement}) :
        Object.assign({}, settings[kind], {useForProxyRules: false, useForOnion: false,
          useAsDirectReplacement: false});
    }
    const warp = config.proxies.filter((value) => value.kind === 'warp');
    settings.warp = {candidates: warp.map((value, index) =>
      Object.assign({id: `import-warp-${index + 1}`}, endpoint(value))),
    useForProxyRules: warp.length > 0 && warp.every((value) => value.enabled),
    useAsDirectReplacement: warp.length > 0 && warp.every((value) => value.useAsDirectReplacement)};
    if (warp.some((value) => value.enabled !== settings.warp.useForProxyRules ||
        value.useAsDirectReplacement !== settings.warp.useAsDirectReplacement)) unsupported.push('warpScope');
    settings.rules = {direct: [], proxy: [], whitelist: []};
    for (const rule of config.routes) {
      if (!rule.enabled) unsupported.push('disabledRules');
      else if (rule.mode !== 'auto') settings.rules[rule.mode].push(Format.pattern(rule));
    }
    for (const rule of config.allowlist) {
      if (!rule.enabled) unsupported.push('disabledRules');
      else settings.rules.whitelist.push(Format.pattern(rule));
    }
    settings.flags = {useProviderProxies: config.routing.providerProxies,
      useProxyRulesForAntifilter: config.routing.useProxyRulesForAntifilter === true,
      ownProxiesOnlyForOwnSites: config.routing.ownProxiesOnlyForOwnSites,
      replaceDirectWithProxy: config.routing.replaceDirectWithProxy,
      noDirect: config.routing.noDirect};
    if (config.source.kind === 'builtin' && ['anticensority', 'manual', 'antifilter', 'antizapret-local'].includes(config.source.id)) {
      settings.source = config.source.id;
    } else {
      unsupported.push('source');
    }
    if (config.ui) unsupported.push('language');
    if (!config.routing.proxyAuthentication) unsupported.push('authentication');
    const canonical = Settings.canonicalSettings(Format.restoreRulePolicy(config, 'firefox', settings));
    // Both preview and import validate the same derived routing snapshot that
    // Saved uses, including entries copied into multiple groups.
    try {
      Settings.buildRoutingSnapshot(canonical);
    } catch (error) {
      const limit = error.cause && error.cause.routingLimit;
      if (limit === 'candidates') Format.fail('TRANSFER_FIREFOX_PROXY_ROLE_LIMIT');
      throw error;
    }
    return {settings: canonical, unsupported};

  }

  return Object.freeze({fromSettings, preview, toSettings, supportSettings});

});
