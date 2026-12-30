'use strict';
/* global require */

(function publishFirefoxSettingsControl(root, factory) {

  const productConfig = typeof module === 'object' && module.exports ?
    require('./product-config') : root.rucbFirefoxProductConfig;
  const productionProvider = typeof module === 'object' && module.exports ?
    require('./production-provider') : root.rucbFirefoxProductionProvider;
  const routing = typeof module === 'object' && module.exports ?
    require('../../shared/routing-contract') :
    root.mv3RoutingContract;
  const datasetRuntime = typeof module === 'object' && module.exports ?
    require('./dataset-runtime') : root.rucbFirefoxDatasetRuntime;
  const ruleBudget = typeof module === 'object' && module.exports ?
    require('../../shared/rule-budget') : root.rcbRuleBudget;
  const rulePolicy = typeof module === 'object' && module.exports ?
    require('../../shared/rule-policy') : root.rcbRulePolicy;
  const api = factory(
      productConfig, productionProvider, routing, datasetRuntime, ruleBudget, rulePolicy,
  );
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
    return;
  }
  root.rucbFirefoxSettingsControl = api;

})(typeof globalThis === 'object' ? globalThis : this,
    function(ProductConfig, ProductionProvider, Routing, DatasetRuntime, RuleBudget, RulePolicy) {

      const SCHEMA_VERSION = 1;
      const COMMIT_SCHEMA_VERSION = 1;
      const MUTATION_SCHEMA_VERSION = 1;
      const INITIAL_MUTATION_SCHEMA_VERSION = 2;
      const MAX_PUBLIC_PROXIES = 128;
      const MAX_IDENTIFIER_LENGTH = 96;
      const SETTINGS_KEYS = Object.freeze([
        'flags',
        'localTor',
        'ownProxies',
        'rules',
        'schemaVersion',
        'source',
        'torBrowser',
        'warp',
      ]);
      const RULE_KEYS = Object.freeze(['direct', 'proxy', 'whitelist']);
      const FLAG_KEYS = Object.freeze([
        'noDirect',
        'ownProxiesOnlyForOwnSites',
        'replaceDirectWithProxy',
        'useProviderProxies',
      ]);
      const OWN_PROXY_KEYS = Object.freeze([
        'credentials',
        'enabled',
        'failoverTimeoutSeconds',
        'host',
        'id',
        'port',
        'proxyDNS',
        'type',
        'useAsDirectReplacement',
      ]);
      const SCOPED_PROXY_KEYS = Object.freeze([
        'failoverTimeoutSeconds',
        'host',
        'port',
        'proxyDNS',
        'type',
        'useAsDirectReplacement',
        'useForOnion',
        'useForProxyRules',
      ]);
      const WARP_KEYS = Object.freeze([
        'candidates',
        'useAsDirectReplacement',
        'useForProxyRules',
      ]);
      const WARP_CANDIDATE_KEYS = Object.freeze([
        'failoverTimeoutSeconds',
        'host',
        'id',
        'port',
        'proxyDNS',
        'type',
      ]);
      const COMMIT_KEYS = Object.freeze([
        'revision',
        'routingDescriptor',
        'schemaVersion',
        'settings',
      ]);
      const MUTATION_KEYS = Object.freeze([
        'schemaVersion',
        'status',
      ]);
      const INITIAL_MUTATION_KEYS = Object.freeze([
        ...MUTATION_KEYS,
        'initialTupleSha256',
      ]);
      const ID_PATTERN = /^[A-Za-z0-9._:-]{1,96}$/;
      const SHA256_PATTERN = /^[a-f0-9]{64}$/;
      const SAVED_CONFIGURATION_VERSION_PATTERN = /^settings-[0-9]+$/;
      const ERRORS = Object.freeze({
        INVALID_SETTINGS_DEPENDENCIES: 'INVALID_SETTINGS_DEPENDENCIES',
        SETTINGS_CREDENTIAL_AMBIGUOUS: 'SETTINGS_CREDENTIAL_AMBIGUOUS',
        SETTINGS_CREDENTIAL_STALE: 'SETTINGS_CREDENTIAL_STALE',
        SETTINGS_DATASET_BINDING_FAILED: 'SETTINGS_DATASET_BINDING_FAILED',
        ANTIFILTER_BACKUP_DISABLED: 'ANTIFILTER_BACKUP_DISABLED',
        ANTIFILTER_PREPARATION_REQUIRED: 'ANTIFILTER_PREPARATION_REQUIRED',
        ANTIZAPRET_PREPARATION_REQUIRED: 'ANTIZAPRET_PREPARATION_REQUIRED',
        ANTIFILTER_PROXY_REQUIRED: 'ANTIFILTER_PROXY_REQUIRED',
        ANTIZAPRET_PROXY_REQUIRED: 'ANTIZAPRET_PROXY_REQUIRED',
        RULE_COUNT_LIMIT: 'RULE_COUNT_LIMIT',
        RULE_BYTES_LIMIT: 'RULE_BYTES_LIMIT',
        RULE_POLICY_INVALID: 'RULE_POLICY_INVALID',
        RULE_PROFILE_REQUIRED: 'RULE_PROFILE_REQUIRED',
        RULE_STORAGE_FAILED: 'RULE_STORAGE_FAILED',
        SETTINGS_MALFORMED: 'SETTINGS_MALFORMED',
        SETTINGS_MUTATION_REQUIRES_OFF: 'SETTINGS_MUTATION_REQUIRES_OFF',
        SETTINGS_REVISION_CONFLICT: 'SETTINGS_REVISION_CONFLICT',
        SETTINGS_STATE_UNAVAILABLE: 'SETTINGS_STATE_UNAVAILABLE',
        SETTINGS_STORAGE_FAILED: 'SETTINGS_STORAGE_FAILED',
        SETTINGS_TRANSACTION_INCOMPLETE: 'SETTINGS_TRANSACTION_INCOMPLETE',
        SETTINGS_VERSION_UNSUPPORTED: 'SETTINGS_VERSION_UNSUPPORTED',
      });
      const RULE_POLICY_ERRORS = [ERRORS.RULE_POLICY_INVALID, ERRORS.RULE_PROFILE_REQUIRED];

      function settingsError(code, options) {

        const error = new TypeError(code, options);
        error.code = code;
        return error;

      }

      function hasExactKeys(value, expected) {

        if (!value || typeof value !== 'object' || Array.isArray(value)) {
          return false;
        }
        const actual = Object.keys(value).sort();
        const wanted = [...expected].sort();
        return actual.length === wanted.length &&
          actual.every((key, index) => key === wanted[index]);

      }

      function cloneSettings(value) {

        const clone = JSON.parse(JSON.stringify(Object.assign({}, value, {rules: null})));
        clone.rules = Object.fromEntries(RULE_KEYS.map((key) => [key, value.rules[key].slice()]));
        return clone;

      }

      function sameDescriptor(left, right) {

        return Boolean(left && right &&
          left.schemaVersion === right.schemaVersion &&
          left.configurationKey === right.configurationKey &&
          left.configurationVersion === right.configurationVersion &&
          left.configurationSha256 === right.configurationSha256);

      }

      function sameCanonicalRoutingConfig(left, right) {

        for (const key of RULE_KEYS) {
          const a = left.rules[key];
          const b = right.rules[key];
          if (a.length !== b.length || a.findIndex((rule, index) => rule !== b[index]) !== -1) {
            return false;
          }
        }
        return JSON.stringify(Object.assign({}, left, {rules: null, rulePolicy: null})) ===
          JSON.stringify(Object.assign({}, right, {rules: null, rulePolicy: null}));

      }

      function canonicalPattern(value, storedOnly) {

        if (typeof value !== 'string') {
          throw settingsError(ERRORS.SETTINGS_MALFORMED);
        }
        let pattern = value.trim().toLowerCase();
        while (pattern.endsWith('.')) {
          pattern = pattern.slice(0, -1);
        }
        if (!pattern || (storedOnly && pattern !== value)) {
          throw settingsError(ERRORS.SETTINGS_MALFORMED);
        }
        return pattern;

      }

      function canonicalRules(value, storedOnly) {

        if (!hasExactKeys(value, RULE_KEYS)) {
          throw settingsError(ERRORS.SETTINGS_MALFORMED);
        }
        const result = {};
        let count = 0;
        for (const key of RULE_KEYS) {
          if (!Array.isArray(value[key])) {
            throw settingsError(ERRORS.SETTINGS_MALFORMED);
          }
          count += value[key].length;
          if (count > ProductConfig.MAX_STORED_RULES) {
            throw settingsError(storedOnly ? ERRORS.SETTINGS_MALFORMED : ERRORS.RULE_COUNT_LIMIT);
          }
          result[key] = value[key].map((pattern) =>
            canonicalPattern(pattern, storedOnly));
        }
        return result;

      }

      function canonicalFlags(value) {

        const optional = ['useProxyRulesForAntifilter', 'useRulistFallback'];
        const keys = FLAG_KEYS.concat(optional.filter((key) =>
          value && Object.prototype.hasOwnProperty.call(value, key)));
        if (!hasExactKeys(value, keys) || keys.some((key) => typeof value[key] !== 'boolean')) {
          throw settingsError(ERRORS.SETTINGS_MALFORMED);
        }
        return Object.assign({
          noDirect: value.noDirect,
          ownProxiesOnlyForOwnSites: value.ownProxiesOnlyForOwnSites,
          replaceDirectWithProxy: value.replaceDirectWithProxy,
          useProviderProxies: value.useProviderProxies,
        }, value.useProxyRulesForAntifilter ? {useProxyRulesForAntifilter: true} : {},
        value.useRulistFallback ? {useRulistFallback: true} : {});

      }

      function canonicalProxyFields(value, keys, storedOnly) {

        if (!hasExactKeys(value, keys) || typeof value.host !== 'string' ||
            typeof value.type !== 'string' ||
            !Routing.CANDIDATE_TYPES.includes(value.type) ||
            !Number.isSafeInteger(value.port) || value.port < 1 ||
            value.port > 65535 || typeof value.proxyDNS !== 'boolean' ||
            (value.failoverTimeoutSeconds !== null &&
              (!Number.isSafeInteger(value.failoverTimeoutSeconds) ||
               value.failoverTimeoutSeconds < 1))) {
          throw settingsError(ERRORS.SETTINGS_MALFORMED);
        }
        const host = value.host.trim().toLowerCase();
        if (!host || (storedOnly && host !== value.host)) {
          throw settingsError(ERRORS.SETTINGS_MALFORMED);
        }
        return {
          type: value.type,
          host,
          port: value.port,
          proxyDNS: value.proxyDNS,
          failoverTimeoutSeconds: value.failoverTimeoutSeconds,
        };

      }

      function canonicalCredentials(value, storedOnly) {

        if (!value || typeof value !== 'object' || Array.isArray(value) ||
            typeof value.mode !== 'string') {
          throw settingsError(ERRORS.SETTINGS_MALFORMED);
        }
        if (['NONE', 'MISSING'].includes(value.mode) && hasExactKeys(value, ['mode'])) {
          return {mode: value.mode};
        }
        if (value.mode === 'KEEP' &&
            hasExactKeys(value, ['mode', 'username']) &&
            typeof value.username === 'string') {
          return {mode: 'KEEP', username: value.username};
        }
        if (!storedOnly && value.mode === 'SET' &&
            hasExactKeys(value, ['mode', 'password', 'username']) &&
            typeof value.username === 'string' &&
            typeof value.password === 'string') {
          return {
            mode: 'SET',
            username: value.username,
            password: value.password,
          };
        }
        throw settingsError(ERRORS.SETTINGS_MALFORMED);

      }

      function canonicalOwnProxy(value, storedOnly) {

        const fields = canonicalProxyFields(value, OWN_PROXY_KEYS, storedOnly);
        if (typeof value.id !== 'string' || !ID_PATTERN.test(value.id) ||
            typeof value.enabled !== 'boolean' ||
            typeof value.useAsDirectReplacement !== 'boolean') {
          throw settingsError(ERRORS.SETTINGS_MALFORMED);
        }
        return Object.assign({
          id: value.id,
          enabled: value.enabled,
        }, fields, {
          useAsDirectReplacement: value.useAsDirectReplacement,
          credentials: canonicalCredentials(value.credentials, storedOnly),
        });

      }

      function canonicalScopedProxy(value, storedOnly) {

        const fields = canonicalProxyFields(value, SCOPED_PROXY_KEYS, storedOnly);
        for (const key of [
          'useAsDirectReplacement',
          'useForOnion',
          'useForProxyRules',
        ]) {
          if (typeof value[key] !== 'boolean') {
            throw settingsError(ERRORS.SETTINGS_MALFORMED);
          }
        }
        return Object.assign(fields, {
          useAsDirectReplacement: value.useAsDirectReplacement,
          useForOnion: value.useForOnion,
          useForProxyRules: value.useForProxyRules,
        });

      }

      function canonicalWarp(value, storedOnly) {

        if (!hasExactKeys(value, WARP_KEYS) ||
            !Array.isArray(value.candidates) ||
            typeof value.useAsDirectReplacement !== 'boolean' ||
            typeof value.useForProxyRules !== 'boolean') {
          throw settingsError(ERRORS.SETTINGS_MALFORMED);
        }
        return {
          candidates: value.candidates.map((candidate) => {
            const fields = canonicalProxyFields(
                candidate,
                WARP_CANDIDATE_KEYS,
                storedOnly,
            );
            if (typeof candidate.id !== 'string' ||
                !ID_PATTERN.test(candidate.id)) {
              throw settingsError(ERRORS.SETTINGS_MALFORMED);
            }
            return Object.assign({id: candidate.id}, fields);
          }),
          useAsDirectReplacement: value.useAsDirectReplacement,
          useForProxyRules: value.useForProxyRules,
        };

      }

      function canonicalSettings(value, storedOnly = false) {

        if (!value || typeof value !== 'object' || Array.isArray(value)) {
          throw settingsError(ERRORS.SETTINGS_MALFORMED);
        }
        if (value.schemaVersion !== SCHEMA_VERSION) {
          throw settingsError(Number.isSafeInteger(value.schemaVersion) ?
            ERRORS.SETTINGS_VERSION_UNSUPPORTED : ERRORS.SETTINGS_MALFORMED);
        }
        // Existing Saved generations predate explicit source selection.
        if (!Object.prototype.hasOwnProperty.call(value, 'source')) {
          value = Object.assign({source: 'anticensority'}, value);
        }
        const hasPolicy = Object.hasOwn(value, 'rulePolicy');
        const keys = hasPolicy ? [...SETTINGS_KEYS, 'rulePolicy'] : SETTINGS_KEYS;
        if (!hasExactKeys(value, keys) ||
            !['anticensority', 'manual', 'antifilter', 'antizapret-local'].includes(value.source) ||
            !Array.isArray(value.ownProxies) ||
            value.ownProxies.length > MAX_PUBLIC_PROXIES) {
          throw settingsError(ERRORS.SETTINGS_MALFORMED);
        }
        const ownProxies = value.ownProxies.map((proxy) =>
          canonicalOwnProxy(proxy, storedOnly));
        const localTor = canonicalScopedProxy(value.localTor, storedOnly);
        const torBrowser = canonicalScopedProxy(value.torBrowser, storedOnly);
        const warp = canonicalWarp(value.warp, storedOnly);
        if (ownProxies.length + warp.candidates.length > MAX_PUBLIC_PROXIES) {
          throw settingsError(ERRORS.SETTINGS_MALFORMED);
        }
        const identifiers = ownProxies.map((proxy) => proxy.id)
            .concat(warp.candidates.map((candidate) => candidate.id));
        if (new Set(identifiers).size !== identifiers.length) {
          throw settingsError(ERRORS.SETTINGS_MALFORMED);
        }
        const canonical = {
          schemaVersion: SCHEMA_VERSION,
          source: value.source,
          rules: canonicalRules(value.rules, storedOnly),
          ownProxies,
          localTor,
          torBrowser,
          warp,
          flags: canonicalFlags(value.flags),
        };
        if (hasPolicy) {
          canonical.rulePolicy = value.rulePolicy;
          canonical.rulePolicy = RulePolicy.canonical('firefox', canonical);
          if (!canonical.rulePolicy) throw settingsError(ERRORS.RULE_POLICY_INVALID);
        }
        return Object.freeze(canonical);

      }

      function publicCandidate(id, value, authRef = null) {

        return {
          id,
          type: value.type,
          host: value.host,
          port: value.port,
          proxyDNS: value.proxyDNS,
          authRef,
          failoverTimeoutSeconds: value.failoverTimeoutSeconds,
        };

      }

      function emptyGroup() {

        return {own: [], localTor: [], torBrowser: [], warp: []};

      }

      function endpointKey(candidate) {

        return `${candidate.type}\n${candidate.host.toLowerCase()}\n${candidate.port}`;

      }

      function buildRoutingSnapshot(settings, current = null) {

        const base = ProductionProvider.createProductionRoutingConfig();
        if (settings.source !== 'anticensority') base.providerCandidates = [];
        const configured = emptyGroup();
        const directReplacement = emptyGroup();
        const onion = emptyGroup();
        const credentialEntries = [];
        const sanitizedOwn = [];
        const currentById = new Map();
        if (current) {
          current.settings.ownProxies.forEach((proxy) =>
            currentById.set(proxy.id, proxy));
        }
        const currentCredentials = current ? current.credentials : new Map();
        const definitions = [];

        for (const proxy of settings.ownProxies) {
          if (!proxy.enabled && !['NONE', 'MISSING'].includes(proxy.credentials.mode)) {
            throw settingsError(ERRORS.SETTINGS_CREDENTIAL_AMBIGUOUS);
          }
          let authRef = null;
          let storedCredentials = {mode: proxy.credentials.mode === 'MISSING' ? 'MISSING' : 'NONE'};
          if (!['NONE', 'MISSING'].includes(proxy.credentials.mode)) {
            authRef = `own.${proxy.id}`;
            const username = proxy.credentials.username;
            let password;
            if (proxy.credentials.mode === 'SET') {
              password = proxy.credentials.password;
            } else {
              const previous = currentById.get(proxy.id);
              const previousCredentials = currentCredentials.get(authRef);
              if (!previous || !previousCredentials ||
                  previous.type !== proxy.type ||
                  previous.host !== proxy.host ||
                  previous.port !== proxy.port ||
                  previous.credentials.mode !== 'KEEP' ||
                  previous.credentials.username !== username ||
                  previousCredentials.username !== username) {
                throw settingsError(ERRORS.SETTINGS_CREDENTIAL_STALE);
              }
              password = previousCredentials.password;
            }
            credentialEntries.push({authRef, username, password});
            storedCredentials = {mode: 'KEEP', username};
          }
          const candidate = publicCandidate(proxy.id, proxy, authRef);
          definitions.push(candidate);
          if (proxy.enabled) {
            configured.own.push(candidate);
          }
          if (proxy.enabled && proxy.useAsDirectReplacement) {
            directReplacement.own.push(candidate);
          }
          sanitizedOwn.push(Object.assign({}, proxy, {
            credentials: storedCredentials,
          }));
        }

        const scoped = [
          ['localTor', 'anticensority-local-tor', settings.localTor],
          ['torBrowser', 'anticensority-tor-browser', settings.torBrowser],
        ];
        for (const [groupName, id, value] of scoped) {
          const candidate = publicCandidate(id, value);
          definitions.push(candidate);
          if (value.useForProxyRules) {
            configured[groupName].push(candidate);
          }
          if (value.useAsDirectReplacement) {
            directReplacement[groupName].push(candidate);
          }
          if (value.useForOnion) {
            onion[groupName].push(candidate);
          }
        }
        for (const value of settings.warp.candidates) {
          const candidate = publicCandidate(value.id, value);
          definitions.push(candidate);
          if (settings.warp.useForProxyRules) {
            configured.warp.push(candidate);
          }
          if (settings.warp.useAsDirectReplacement) {
            directReplacement.warp.push(candidate);
          }
        }
        const allDefinitions = definitions.concat(base.providerCandidates);
        const endpoints = new Map();
        for (const candidate of allDefinitions) {
          const endpoint = endpointKey(candidate);
          if (endpoints.has(endpoint)) {
            const previous = endpoints.get(endpoint);
            const duplicatesAllowed = candidate.authRef === null &&
              previous.authRef === null && previous.id === candidate.id &&
              ['anticensority-local-tor', 'anticensority-tor-browser']
                  .includes(candidate.id);
            if (!duplicatesAllowed) {
              throw settingsError(ERRORS.SETTINGS_CREDENTIAL_AMBIGUOUS);
            }
          }
          endpoints.set(endpoint, candidate);
        }
        const sanitizedSettings = Object.assign({}, settings, {
          ownProxies: sanitizedOwn,
        });
        if (['antifilter', 'antizapret-local'].includes(settings.source)) {
          base.providerCandidates = ['own', 'localTor', 'torBrowser', 'warp']
              .flatMap((key) => configured[key]);
          if ((settings.source === 'antifilter' && !settings.flags.useProxyRulesForAntifilter) ||
              !settings.flags.useProviderProxies ||
              !base.providerCandidates.length || base.providerCandidates.length > 32) {
            throw settingsError(settings.source === 'antifilter' ? ERRORS.ANTIFILTER_PROXY_REQUIRED :
              ERRORS.ANTIZAPRET_PROXY_REQUIRED);
          }
          base.providerFallback = 'FAIL_CLOSED';
        }
        const routingFlags = Object.assign({}, settings.flags);
        delete routingFlags.useProxyRulesForAntifilter;
        delete routingFlags.useRulistFallback;
        const routingConfig = {
          candidateGroups: {configured, directReplacement, onion},
          flags: routingFlags,
          providerCandidates: base.providerCandidates,
          providerFallback: base.providerFallback,
          rules: settings.rules,
        };
        if (Object.hasOwn(settings, 'rulePolicy')) routingConfig.rulePolicy = settings.rulePolicy;
        let canonicalRoutingConfig;
        try {
          canonicalRoutingConfig = ProductConfig.canonicalRoutingConfig(
              routingConfig,
          ).value;
        } catch (error) {
          if (error && RULE_POLICY_ERRORS.includes(error.code)) throw error;
          throw settingsError(ERRORS.SETTINGS_MALFORMED, {cause: error});
        }
        return Object.freeze({
          credentials: credentialEntries,
          routingConfig: canonicalRoutingConfig,
          settings: canonicalSettings(sanitizedSettings, true),
        });

      }

      function createDefaultSettings() {

        return cloneSettings(canonicalSettings({
          schemaVersion: SCHEMA_VERSION,
          source: 'anticensority',
          rules: {direct: [], proxy: [], whitelist: []},
          ownProxies: [],
          localTor: {
            type: 'SOCKS5',
            host: 'localhost',
            port: 9050,
            proxyDNS: true,
            failoverTimeoutSeconds: null,
            useForProxyRules: false,
            useForOnion: true,
            useAsDirectReplacement: false,
          },
          torBrowser: {
            type: 'SOCKS5',
            host: 'localhost',
            port: 9150,
            proxyDNS: true,
            failoverTimeoutSeconds: null,
            useForProxyRules: false,
            useForOnion: true,
            useAsDirectReplacement: false,
          },
          warp: {
            candidates: [
              {
                id: 'firefox-warp-socks5',
                type: 'SOCKS5',
                host: '127.0.0.1',
                port: 40000,
                proxyDNS: true,
                failoverTimeoutSeconds: null,
              },
              {
                id: 'firefox-warp-https',
                type: 'HTTPS',
                host: '127.0.0.1',
                port: 40000,
                proxyDNS: false,
                failoverTimeoutSeconds: null,
              },
            ],
            useForProxyRules: false,
            useAsDirectReplacement: false,
          },
          flags: {
            useProviderProxies: true,
            ownProxiesOnlyForOwnSites: true,
            replaceDirectWithProxy: false,
            noDirect: false,
          },
        }, true));

      }

      function canonicalCommit(value) {

        if (!hasExactKeys(value, COMMIT_KEYS) ||
            value.schemaVersion !== COMMIT_SCHEMA_VERSION ||
            !Number.isSafeInteger(value.revision) || value.revision < 1) {
          throw settingsError(ERRORS.SETTINGS_STATE_UNAVAILABLE);
        }
        const settings = canonicalSettings(value.settings, true);
        return Object.freeze({
          schemaVersion: COMMIT_SCHEMA_VERSION,
          revision: value.revision,
          routingDescriptor: value.routingDescriptor,
          settings,
        });

      }

      function validMutation(value) {

        if (!value || value.status !== 'WRITING') return false;
        if (value.schemaVersion === MUTATION_SCHEMA_VERSION) {
          return hasExactKeys(value, MUTATION_KEYS);
        }
        return value.schemaVersion === INITIAL_MUTATION_SCHEMA_VERSION &&
          hasExactKeys(value, INITIAL_MUTATION_KEYS) &&
          typeof value.initialTupleSha256 === 'string' &&
          SHA256_PATTERN.test(value.initialTupleSha256);

      }

      function sameStoredValue(left, right) {

        if (left === right) return true;
        if (!left || !right || typeof left !== 'object' || typeof right !== 'object' ||
            Array.isArray(left) !== Array.isArray(right)) return false;
        const keys = Object.keys(left);
        if (Array.isArray(left) && left.length !== right.length) return false;
        return keys.length === Object.keys(right).length && keys.every((key) =>
          Object.hasOwn(right, key) && sameStoredValue(left[key], right[key]));

      }

      function createController(options = {}) {

        const storageArea = options.storageArea;
        const sha256 = options.sha256;
        const activationSnapshot = options.activationSnapshot;
        const datasetIdentityAvailable = options.datasetIdentityAvailable;
        if (!storageArea || typeof storageArea.get !== 'function' ||
            typeof storageArea.set !== 'function' ||
            typeof storageArea.remove !== 'function' ||
            typeof sha256 !== 'function' ||
            typeof activationSnapshot !== 'function' ||
            typeof datasetIdentityAvailable !== 'function') {
          throw settingsError(ERRORS.INVALID_SETTINGS_DEPENDENCIES);
        }
        let queue = Promise.resolve();

        function enqueue(operation) {

          const result = queue.then(operation, operation);
          queue = result.catch(() => undefined);
          return result;

        }

        async function readStored() {

          try {
            return await storageArea.get([
              ProductConfig.CONFIG_STORAGE_KEY,
              ProductConfig.CREDENTIALS_STORAGE_KEY,
              ProductConfig.SETTINGS_COMMIT_STORAGE_KEY,
              ProductConfig.SETTINGS_TRANSACTION_STORAGE_KEY,
              ProductConfig.DATASET_PROMOTION_STORAGE_KEY,
            ]);
          } catch (_error) {
            throw settingsError(ERRORS.SETTINGS_STORAGE_FAILED);
          }

        }

        function credentialsMap(value, descriptor) {

          if (value === undefined) {
            return new Map();
          }
          let canonical;
          try {
            canonical = ProductConfig.canonicalCredentialConfig(value);
          } catch (_error) {
            throw settingsError(ERRORS.SETTINGS_STATE_UNAVAILABLE);
          }
          if (!sameDescriptor(canonical.routingDescriptor, descriptor)) {
            throw settingsError(ERRORS.SETTINGS_STATE_UNAVAILABLE);
          }
          return new Map(canonical.entries.map((entry) => [entry.authRef, entry]));

        }

        function initialTupleSha256(config, hasCredentials) {

          // The verified descriptor binds the routing content. Bind the dataset
          // and credential-record presence too without copying any stored values.
          return sha256(new TextEncoder().encode(JSON.stringify([
            config.routingDescriptor, config.datasetIdentity, hasCredentials,
          ])));

        }

        async function verifyStoredSnapshot(stored, options) {

          const rawCommit = stored[ProductConfig.SETTINGS_COMMIT_STORAGE_KEY];
          const rawConfig = stored[ProductConfig.CONFIG_STORAGE_KEY];
          if (rawConfig === undefined) {
            throw settingsError(ERRORS.SETTINGS_STATE_UNAVAILABLE);
          }
          let verified;
          try {
            verified = await ProductConfig.verifyProductConfig(rawConfig, sha256);
          } catch (error) {
            if (error && RULE_POLICY_ERRORS.includes(error.code)) throw error;
            throw settingsError(ERRORS.SETTINGS_STATE_UNAVAILABLE);
          }
          const config = verified.config;
          if (![ProductionProvider.PROVIDER_KEY, 'manual', 'antifilter', 'antizapret-local'].includes(config.providerKey)) {
            throw settingsError(ERRORS.SETTINGS_DATASET_BINDING_FAILED);
          }
          // Saved configuration is editable even when its provider data is
          // unavailable. Apply/recovery still verify the exact runtime input.
          if (config.providerKey !== 'manual') {
            let available = false;
            try {
              const verifyAvailability = options.verifyAvailability || datasetIdentityAvailable;
              available = await verifyAvailability(config.datasetIdentity);
            } catch (_error) {
              // Saved remains repairable after data loss.
            }
            if (options.requireDataset && available !== true) {
              throw settingsError(ERRORS.SETTINGS_DATASET_BINDING_FAILED);
            }
          }
          const credentials = credentialsMap(
              stored[ProductConfig.CREDENTIALS_STORAGE_KEY],
              config.routingDescriptor,
          );
          let commit;
          if (rawCommit === undefined) {
            const expected = await ProductionProvider.createProductionProductConfig(
                sha256,
            );
            // Older release defaults may have a different version label. The
            // config was verified above: only identical routing content/key
            // qualifies as revision zero, never changed defaults or credentials.
            if (!sameDescriptor(Object.assign({}, config.routingDescriptor, {
              configurationVersion: expected.routingDescriptor.configurationVersion,
            }),
            expected.routingDescriptor)) {
              throw settingsError(ERRORS.SETTINGS_STATE_UNAVAILABLE);
            }
            commit = {
              schemaVersion: COMMIT_SCHEMA_VERSION,
              revision: 0,
              routingDescriptor: config.routingDescriptor,
              settings: createDefaultSettings(),
            };
            if (credentials.size !== 0) {
              throw settingsError(ERRORS.SETTINGS_STATE_UNAVAILABLE);
            }
          } else {
            commit = canonicalCommit(rawCommit);
            if (commit.settings.source !== config.providerKey) {
              throw settingsError(ERRORS.SETTINGS_DATASET_BINDING_FAILED);
            }
            if (!sameDescriptor(commit.routingDescriptor,
                config.routingDescriptor)) {
              throw settingsError(ERRORS.SETTINGS_STATE_UNAVAILABLE);
            }
            if (JSON.stringify(commit.settings.rulePolicy) !==
                JSON.stringify(config.routingConfig.rulePolicy)) {
              throw settingsError(ERRORS.RULE_POLICY_INVALID);
            }
            const rebuilt = buildRoutingSnapshot(commit.settings, {
              settings: commit.settings,
              credentials,
            });
            // The stored routing digest is already verified. Compare the
            // rebuilt canonical routing directly with those exact inputs.
            const descriptor = config.routingDescriptor;
            if (descriptor.configurationKey !== ProductionProvider.CONFIGURATION_KEY ||
                descriptor.configurationVersion !== `settings-${commit.revision}` ||
                !sameCanonicalRoutingConfig(rebuilt.routingConfig, config.routingConfig)) {
              throw settingsError(ERRORS.SETTINGS_STATE_UNAVAILABLE);
            }
            if (rebuilt.credentials.length !== credentials.size ||
                rebuilt.credentials.some((entry) =>
                  !credentials.has(entry.authRef))) {
              throw settingsError(ERRORS.SETTINGS_STATE_UNAVAILABLE);
            }
          }
          return {commit, config, credentials, stored};

        }

        async function currentSnapshot(options = {}) {

          const stored = options.records || await readStored();
          const mutation = stored[ProductConfig.SETTINGS_TRANSACTION_STORAGE_KEY];
          const promotion = stored[ProductConfig.DATASET_PROMOTION_STORAGE_KEY];
          if (promotion !== undefined ||
              (mutation !== undefined && !validMutation(mutation))) {
            throw settingsError(ERRORS.SETTINGS_TRANSACTION_INCOMPLETE);
          }
          if (mutation === undefined) return verifyStoredSnapshot(stored, options);

          try {
            const snapshot = await verifyStoredSnapshot(stored, options);
            const {commit, config} = snapshot;
            const hasCredentials = stored[ProductConfig.CREDENTIALS_STORAGE_KEY] !== undefined;
            const hasInitialDigest = mutation.schemaVersion === INITIAL_MUTATION_SCHEMA_VERSION;
            if (commit.revision === 0) {
              // A config-only write of unchanged settings keeps the routing
              // digest, but uses a version reserved for committed settings.
              // A legacy marker supplies no proof of credential-record presence.
              const matchesInitial = hasInitialDigest ? mutation.initialTupleSha256 ===
                await initialTupleSha256(config, hasCredentials) : !hasCredentials;
              if (!matchesInitial || config.providerKey !== ProductionProvider.PROVIDER_KEY ||
                  SAVED_CONFIGURATION_VERSION_PATTERN.test(
                      config.routingDescriptor.configurationVersion)) {
                throw settingsError(ERRORS.SETTINGS_TRANSACTION_INCOMPLETE);
              }
            } else if (!hasCredentials || (hasInitialDigest && commit.revision !== 1)) {
              throw settingsError(ERRORS.SETTINGS_TRANSACTION_INCOMPLETE);
            }
            await storageArea.remove(ProductConfig.SETTINGS_TRANSACTION_STORAGE_KEY);
            return snapshot;
          } catch (_error) {
            throw settingsError(ERRORS.SETTINGS_TRANSACTION_INCOMPLETE);
          }

        }

        async function getUnchecked(records = null, verifyAvailability) {

          const current = await currentSnapshot({
            records, requireDataset: Boolean(records), verifyAvailability,
          });
          return Object.freeze({
            revision: current.commit.revision,
            settings: cloneSettings(current.commit.settings),
          });

        }

        async function getConfigurationSnapshot() {

          // Saved and Effective may bind different datasets. Reuse the proof
          // only for the same identity within this queued read.
          const verifications = new Map();
          function verifyAvailability(identity) {

            const key = JSON.stringify([
              identity.providerKey, identity.datasetVersion, identity.artifactSha256,
            ]);
            if (!verifications.has(key)) {
              verifications.set(key, Promise.resolve().then(() =>
                datasetIdentityAvailable(identity)));
            }
            return verifications.get(key);

          }

          const saved = await getUnchecked(null, verifyAvailability);
          const records = await ProductConfig.readEffectiveRecords(storageArea);
          const effective = records ? await getUnchecked(records, verifyAvailability) : null;
          return {saved, records, effective};

        }

        async function confirmInterruptedSave(before, intended, mutation, recordsAttempted) {

          try {
            const stored = await readStored();
            const marker = stored[ProductConfig.SETTINGS_TRANSACTION_STORAGE_KEY];
            if (marker !== undefined && !sameStoredValue(marker, mutation)) {
              throw settingsError(ERRORS.SETTINGS_TRANSACTION_INCOMPLETE);
            }
            // Compare the entire tuple, including credential values. A routing
            // descriptor alone cannot distinguish a different password.
            const keys = Object.keys(intended);
            const matches = (expected) => keys.every((key) =>
              sameStoredValue(stored[key], expected[key]));
            const committed = recordsAttempted && matches(intended);
            if (!committed && !matches(before)) {
              throw settingsError(ERRORS.SETTINGS_TRANSACTION_INCOMPLETE);
            }
            await currentSnapshot({records: stored});
            return committed;
          } catch (_error) {
            throw settingsError(ERRORS.SETTINGS_TRANSACTION_INCOMPLETE);
          }

        }

        async function replaceUnchecked(expectedRevision, proposed, antizapretIdentity = null) {

          const activation = activationSnapshot();
          if (!activation || !['OFF', 'READY'].includes(activation.runtimeState)) {
            throw settingsError(ERRORS.SETTINGS_STATE_UNAVAILABLE);
          }
          const settings = canonicalSettings(proposed, false);
          const current = await currentSnapshot();
          if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0 ||
              current.commit.revision !== expectedRevision ||
              !Number.isSafeInteger(expectedRevision + 1)) {
            throw settingsError(ERRORS.SETTINGS_REVISION_CONFLICT);
          }
          const issue = RuleBudget.issue('firefox', settings, current.commit.settings);
          if (issue) throw settingsError(issue);
          const nextRevision = expectedRevision + 1;
          const built = buildRoutingSnapshot(settings, {
            settings: current.commit.settings,
            credentials: current.credentials,
          });
          let datasetIdentity = current.config.datasetIdentity;
          if (settings.source === 'manual') {
            datasetIdentity = DatasetRuntime.MANUAL_IDENTITY;
          } else if (settings.source === 'antizapret-local' && antizapretIdentity) {
            if (antizapretIdentity.providerKey !== settings.source ||
                !(await datasetIdentityAvailable(antizapretIdentity))) {
              throw settingsError(ERRORS.ANTIZAPRET_PREPARATION_REQUIRED);
            }
            datasetIdentity = antizapretIdentity;
          } else if (settings.source === 'antizapret-local' && current.config.providerKey !== settings.source) {
            const latest = await options.currentProviderDatasetIdentity(settings.source);
            if (latest) datasetIdentity = latest;
            else if (current.config.providerKey !== settings.source) {
              throw settingsError(ERRORS.ANTIZAPRET_PREPARATION_REQUIRED);
            }
          } else if (current.config.providerKey !== settings.source) {
            datasetIdentity = typeof options.currentProviderDatasetIdentity === 'function' ?
              await options.currentProviderDatasetIdentity(settings.source) :
              settings.source === 'anticensority' ? ProductionProvider.datasetIdentity() : null;
            if (!datasetIdentity || datasetIdentity.providerKey !== settings.source) {
              throw settingsError(ERRORS.ANTIFILTER_PREPARATION_REQUIRED);
            }
          }
          if (settings.source === 'antifilter' && current.config.providerKey !== settings.source &&
              datasetIdentity.datasetVersion.startsWith('rulist-') && !settings.flags.useRulistFallback) {
            throw settingsError(ERRORS.ANTIFILTER_BACKUP_DISABLED);
          }
          const config = await ProductConfig.createProductConfig({
            configurationKey: ProductionProvider.CONFIGURATION_KEY,
            configurationVersion: `settings-${nextRevision}`,
            datasetIdentity,
            providerKey: settings.source,
            routingConfig: built.routingConfig,
            sha256,
          });
          const credentialConfig = ProductConfig.canonicalCredentialConfig({
            schemaVersion: ProductConfig.SCHEMA_VERSION,
            routingDescriptor: config.routingDescriptor,
            entries: built.credentials,
          });
          const commit = {
            schemaVersion: COMMIT_SCHEMA_VERSION,
            revision: nextRevision,
            routingDescriptor: config.routingDescriptor,
            settings: built.settings,
          };
          const records = {
            [ProductConfig.CONFIG_STORAGE_KEY]: config,
            [ProductConfig.CREDENTIALS_STORAGE_KEY]: credentialConfig,
            [ProductConfig.SETTINGS_COMMIT_STORAGE_KEY]: commit,
          };
          const mutation = {schemaVersion: MUTATION_SCHEMA_VERSION, status: 'WRITING'};
          if (expectedRevision === 0) {
            mutation.schemaVersion = INITIAL_MUTATION_SCHEMA_VERSION;
            mutation.initialTupleSha256 = await initialTupleSha256(current.config,
                current.stored[ProductConfig.CREDENTIALS_STORAGE_KEY] !== undefined);
          }
          // A legacy ON record must be pinned before Saved can overwrite the
          // only provable configuration/credential snapshot for recovery.
          try {
            await ProductConfig.checkSettingsCapacity(
                storageArea, records, mutation, current.commit.settings,
            );
            await ProductConfig.preserveLegacyEffective({
              storageArea,
              sha256,
              createDatasetStore: () => ({loadVerifications: datasetIdentityAvailable}),
            });
          } catch (error) {
            throw settingsError(ProductConfig.isStorageQuotaError(error) ?
              ERRORS.RULE_STORAGE_FAILED : ERRORS.SETTINGS_STATE_UNAVAILABLE);
          }
          let recordsAttempted = false;
          try {
            await storageArea.set({
              [ProductConfig.SETTINGS_TRANSACTION_STORAGE_KEY]: mutation,
            });
            recordsAttempted = true;
            await storageArea.set(records);
            await storageArea.remove(
                ProductConfig.SETTINGS_TRANSACTION_STORAGE_KEY,
            );
          } catch (error) {
            if (!await confirmInterruptedSave(
                current.stored, records, mutation, recordsAttempted)) {
              throw settingsError(ProductConfig.isStorageQuotaError(error) ?
                ERRORS.RULE_STORAGE_FAILED : ERRORS.SETTINGS_STORAGE_FAILED);
            }
          }
          return Object.freeze({
            revision: nextRevision,
            settings: cloneSettings(built.settings),
          });

        }

        return Object.freeze({
          initialize: () => enqueue(async () => {

            try {
              await currentSnapshot();
              return Object.freeze({ok: true});
            } catch (error) {
              return Object.freeze({
                ok: false,
                code: error && error.code ? error.code :
                  ERRORS.SETTINGS_STATE_UNAVAILABLE,
              });
            }

          }),
          get: () => enqueue(() => getUnchecked()),
          getConfigurationSnapshot: () => enqueue(getConfigurationSnapshot),
          getEffective: () => enqueue(async () => getUnchecked(
              await ProductConfig.readEffectiveRecords(storageArea),
          )),
          replace: (expectedRevision, settings, antizapretIdentity) =>
            enqueue(() => replaceUnchecked(expectedRevision, settings, antizapretIdentity)),
        });

      }

      return Object.freeze({
        COMMIT_SCHEMA_VERSION,
        ERRORS,
        MAX_IDENTIFIER_LENGTH,
        MAX_PUBLIC_PROXIES,
        MUTATION_SCHEMA_VERSION,
        SCHEMA_VERSION,
        buildRoutingSnapshot,
        canonicalSettings,
        createController,
        createDefaultSettings,
      });

    });
