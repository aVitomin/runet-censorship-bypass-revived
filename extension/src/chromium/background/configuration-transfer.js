'use strict';

(function(root, factory) {

  root.mv3ConfigurationTransfer = factory(
      root.rucbConfigurationTransfer, root.mv3PacMods, root.mv3WarpProxy, root.rcbRulePolicy,
  );

})(self, function(Format, Mods, Warp, Policy) {

  const PROVIDERS = {'anticensority': 'Антицензорити', 'antizapret': 'Антизапрет',
    'manual': 'onlyOwnSites', 'antifilter': 'antifilter', 'antizapret-local': 'antizapret-local'};
  const type = (value) => value === 'PROXY' ? 'HTTP' : value === 'SOCKS' ? 'SOCKS4' : value;
  const chromiumType = (value) => value === 'HTTP' ? 'PROXY' : value;

  function supportSettings(state) {

    const mods = Mods.normalizePacMods(state.pacMods);
    const selected = Object.keys(PROVIDERS).find((key) =>
      PROVIDERS[key] === state.currentPacProviderKey);
    // Never export custom provider keys, labels, URLs or connection details.
    return {source: selected || (state.currentPacProviderKey ? 'custom' : 'none'),
      providerProxies: selected !== 'antizapret-local' && mods.usePacScriptProxies,
      useProxyRulesForAntifilter: mods.useProxyRulesForAntifilter === true,
      proxyAuthentication: !state.proxyAuth || state.proxyAuth.enabled !== false,
      ownProxiesOnlyForOwnSites: mods.ownProxiesOnlyForOwnSites,
      replaceDirectWithProxy: mods.replaceDirectWithProxy, noDirect: mods.noDirect};

  }

  function projectSaved(state) {

    const mods = Mods.normalizePacMods(state.pacMods);
    const profile = (value, kind, index) => ({name: `${kind}-${index + 1}`, kind,
      type: type(value.type), host: value.host, port: value.port,
      enabled: value.enabled !== false &&
        (kind === 'own' || value.useForProxyRules),
      useForOnion: kind === 'localTor' || kind === 'torBrowser' ?
        value.enabled && value.useForOnion : false,
      useAsDirectReplacement: value.enabled !== false && value.useAsDirectReplacement === true,
      proxyDNS: null, timeoutSeconds: null,
      credentialsRequired: Boolean(value.username || value.password || value.credentialsRequired)});
    const proxies = mods.ownProxies.map((value, index) => profile(value, 'own', index));
    for (const kind of ['localTor', 'torBrowser']) proxies.push(profile(mods[kind], kind, 0));
    const warpProxies = Warp.parseList(mods.warp.proxyString);
    warpProxies.forEach((value, index) => {
      proxies.push(profile(Object.assign({}, value, {enabled: mods.warp.enabled,
        useForProxyRules: mods.warp.useForProxyRules,
        useAsDirectReplacement: mods.warp.useAsDirectReplacement}), 'warp', index));
    });
    const selected = Object.keys(PROVIDERS).find((key) =>
      PROVIDERS[key] === state.currentPacProviderKey);
    // Custom PAC addresses may carry access tokens even in their path. Do not
    // export them or arbitrary labels/notes; the receiver explicitly chooses a source.
    const source = selected ? {kind: 'builtin', id: selected} :
      {kind: state.currentPacProviderKey ? 'omitted' : 'none'};
    // Split the scope before stripping trailing dots, exactly as the PAC
    // does. An empty domain must never turn into the global "*" rule.
    const projectRule = (rule) => {
      const row = Format.fromPattern(rule.pattern.trim().toLowerCase(),
          rule.action && rule.action.toLowerCase(), rule.enabled);
      row.host = row.host.replace(/\.+$/, '');
      if (row.scope === 'host' && row.host.includes(':')) {
        row.host = row.host.replace(/^\[(.*)\]$/, '$1');
      }
      return row;
    };
    const projected = {routes: mods.exceptions.concat(mods.rules).map(projectRule),
      allowlist: mods.whitelist.map(projectRule),
      proxies, routing: {providerProxies: mods.usePacScriptProxies,
        useProxyRulesForAntifilter: mods.useProxyRulesForAntifilter === true,
        proxyAuthentication: !state.proxyAuth || state.proxyAuth.enabled !== false,
        ownProxiesOnlyForOwnSites: mods.ownProxiesOnlyForOwnSites,
        replaceDirectWithProxy: mods.replaceDirectWithProxy, noDirect: mods.noDirect},
      source, ui: {language: ['ru', 'en'].includes(state.uiLanguage) ? state.uiLanguage : 'auto'}};
    if (!projected.routing.useProxyRulesForAntifilter) {
      delete projected.routing.useProxyRulesForAntifilter;
    }
    return Format.projectRulePolicy('chromium', state.pacMods, projected);

  }

  function fromState(state) {

    const before = projectSaved(state);
    const portable = Format.configuration(before);
    for (const key of ['routes', 'allowlist']) {
      // URL parsing can expand shorthand IPv4 or transform an inert literal.
      // Refuse to export a rule that would match a different set of hosts.
      if (portable[key].some((row, i) => row.host !== before[key][i].host)) Format.fail();
    }
    return portable;

  }

  function preview(state, incoming, unsupported) {

    // The local side of a diff may predate the portable format or exceed
    // its limits. Only counts reach the UI. Both import and export stay strict.
    return Format.preview(projectSaved(state), incoming, unsupported);

  }

  function toPatch(configuration) {

    const config = Format.configuration(configuration);
    // Chromium cannot request SOCKS4 remote DNS. Never silently downgrade a
    // portable SOCKS4A connection to local DNS, even when currently disabled.
    if (config.proxies.some((value) => value.type === 'SOCKS4' && value.proxyDNS === true)) {
      Format.fail('TRANSFER_SOCKS4A_UNSUPPORTED');
    }
    if (config.rulePolicy && config.rulePolicy.profiles.some((profile) => {
      const connection = config.proxies.find((value) => value.enabled &&
        value.kind === profile.kind && Policy.sameEndpoint(value, profile));
      return !connection || connection.timeoutSeconds !== null ||
        (connection.type === 'SOCKS5' && connection.proxyDNS === false);
    })) Format.fail('TRANSFER_POLICY_UNSUPPORTED');
    const unsupported = [];
    const mods = Mods.normalizePacMods({});
    const endpoint = (value) => ({type: chromiumType(value.type),
      host: value.host, port: value.port});
    mods.ownProxies = config.proxies.filter((value) => value.kind === 'own').map((value) =>
      Object.assign(endpoint(value), {enabled: value.enabled, username: '', password: '',
        credentialsRequired: value.credentialsRequired,
        useAsDirectReplacement: value.useAsDirectReplacement}));
    for (const kind of ['localTor', 'torBrowser']) {
      const value = config.proxies.find((entry) => entry.kind === kind);
      mods[kind] = value ? Object.assign(endpoint(value), {
        enabled: value.enabled || value.useForOnion || value.useAsDirectReplacement,
        useForProxyRules: value.enabled,
        useForOnion: value.useForOnion, useAsDirectReplacement: value.useAsDirectReplacement}) :
        Object.assign({}, mods[kind], {enabled: false});
    }
    const warp = config.proxies.filter((value) => value.kind === 'warp');
    if (warp.length) {
      const useForProxyRules = warp.every((value) => value.enabled);
      const useAsDirectReplacement = warp.every((value) => value.useAsDirectReplacement);
      mods.warp = {enabled: useForProxyRules || useAsDirectReplacement,
        useForProxyRules, useAsDirectReplacement,
        proxyString: warp.map((value) => Warp.toPacString(endpoint(value))).join('; ')};
      if (warp.some((value) => value.enabled !== mods.warp.useForProxyRules ||
          value.useAsDirectReplacement !== mods.warp.useAsDirectReplacement)) unsupported.push('warpScope');
    } else {
      mods.warp = {enabled: false, useForProxyRules: false,
        useAsDirectReplacement: false, proxyString: ''};
    }
    if (config.proxies.some((value) => value.proxyDNS !== null || value.timeoutSeconds !== null)) {
      unsupported.push('proxyOptions');
    }
    mods.rules = config.routes.filter((rule) => rule.mode !== 'auto').map((rule) =>
      ({pattern: Format.pattern(rule), action: rule.mode.toUpperCase(), enabled: rule.enabled}));
    mods.exceptions = [];
    mods.whitelist = config.allowlist.map((rule) =>
      ({pattern: Format.pattern(rule), enabled: rule.enabled}));
    Object.assign(mods, {usePacScriptProxies: config.routing.providerProxies,
      useProxyRulesForAntifilter: config.routing.useProxyRulesForAntifilter === true,
      ownProxiesOnlyForOwnSites: config.routing.ownProxiesOnlyForOwnSites,
      replaceDirectWithProxy: config.routing.replaceDirectWithProxy,
      noDirect: config.routing.noDirect});
    let currentPacProviderKey = null;
    const customPacProviders = [];
    if (config.source.kind === 'builtin') currentPacProviderKey = PROVIDERS[config.source.id];
    else if (config.source.kind === 'custom') {
      currentPacProviderKey = 'custom:imported-source';
      customPacProviders.push({key: currentPacProviderKey, label: 'Imported source', description: '',
        urls: config.source.urls, order: 100, enabled: true});
    } else if (config.source.kind === 'omitted') unsupported.push('source');
    const pacMods = Format.restoreRulePolicy(config, 'chromium', Mods.normalizePacMods(mods));
    return {patch: Object.assign({pacMods, currentPacProviderKey,
      proxyAuth: {enabled: config.routing.proxyAuthentication},
      customPacProviders}, config.ui ? {uiLanguage: config.ui.language} : {}), unsupported};

  }

  return Object.freeze({fromState, preview, toPatch, supportSettings});

});
