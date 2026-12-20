'use strict';
/* global require */

(function publishFirefoxRoutingAdapter(root, factory) {

  const routingContract = typeof module === 'object' && module.exports ?
    require('../../shared/routing-contract') :
    root.mv3RoutingContract;
  const api = factory(routingContract);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
    return;
  }
  root.rucbFirefoxRoutingAdapter = api;

})(typeof globalThis === 'object' ? globalThis : this, function(Routing) {

  const STATES = Object.freeze({
    OFF: 'OFF',
    INITIALIZING: 'INITIALIZING',
    READY: 'READY',
    FAILED: 'FAILED',
  });
  const MAX_AUTHORIZATIONS = 256;
  const BACKGROUND_CALLBACK_GRACE_MS = 5000;
  const MAX_CALLBACK_BUDGET = 256;
  const MAX_ORIGIN_AUTH_RETRIES = 2;
  const AUTH_REF_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/;
  const ALLOW = Object.freeze({cancel: false});
  const CANCEL = Object.freeze({cancel: true});
  const DEFAULT_ROUTE = Object.freeze({type: 'direct'});
  const BLOCKED_ROUTE = Object.freeze([Object.freeze({type: 'http', host: '127.0.0.1', port: 9}), null]);
  const DEGRADATION_CODES = Object.freeze({
    PROXY_DIRECT_FALLBACK_STRIPPED: 'PROXY_DIRECT_FALLBACK_STRIPPED',
  });
  const FIREFOX_TYPES = Object.freeze({
    HTTP: 'http',
    HTTPS: 'https',
    SOCKS4: 'socks4',
    SOCKS5: 'socks',
  });

  function isRequestId(value) {

    return (typeof value === 'string' || typeof value === 'number') &&
      String(value).length > 0;

  }

  // Firefox channel IDs are decimal integers. Unknown formats stay in the normal
  // bounded maps and cannot be retired by the numeric cutoff.
  function channelNumber(requestId) {
    if (!isRequestId(requestId)) return 0;
    const n = Number(requestId);
    return Number.isSafeInteger(n) && n > 0 && String(n) === String(requestId) ? n : 0;
  }

  function validCandidateHost(value) {

    return typeof value === 'string' && value.length > 0 &&
      !Array.from(value).some((character) => character.charCodeAt(0) <= 32) &&
      !/[/\\?#@]/.test(value);

  }

  function normalizeHost(value) {

    return String(value || '').trim().replace(/^\[|\]$/g, '').toLowerCase();

  }

  function normalizeProxyType(value) {

    const type = String(value || '').trim().toLowerCase();
    if (type === 'socks5') {
      return 'socks';
    }
    return Object.values(FIREFOX_TYPES).includes(type) ? type : null;

  }

  function validAuthRef(value) {

    return value === null ||
      (typeof value === 'string' && AUTH_REF_PATTERN.test(value));

  }

  function endpointKey(host, port) {

    const normalizedHost = normalizeHost(host);
    const normalizedPort = Number(port);
    return normalizedHost && Number.isSafeInteger(normalizedPort) &&
      normalizedPort >= 1 && normalizedPort <= 65535 ?
      `${normalizedHost}:${normalizedPort}` :
      null;

  }

  function requestOrigin(details) {

    try {
      const url = new URL(details && details.url);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        return null;
      }
      return url.origin;
    } catch (_error) {
      return null;
    }

  }

  function candidateToProxyInfo(candidate) {

    if (!candidate || typeof candidate !== 'object' ||
        Array.isArray(candidate) ||
        ['credentials', 'password', 'username'].some((key) =>
          Object.prototype.hasOwnProperty.call(candidate, key)) ||
        !Object.prototype.hasOwnProperty.call(FIREFOX_TYPES, candidate.type) ||
        !validCandidateHost(candidate.host) ||
        !Number.isSafeInteger(candidate.port) ||
        candidate.port < 1 || candidate.port > 65535 ||
        typeof candidate.proxyDNS !== 'boolean' ||
        !validAuthRef(candidate.authRef) ||
        typeof candidate.id !== 'string' || !candidate.id) {
      return null;
    }
    if (candidate.failoverTimeoutSeconds !== null &&
        (!Number.isSafeInteger(candidate.failoverTimeoutSeconds) ||
        candidate.failoverTimeoutSeconds < 1)) {
      return null;
    }
    const proxyInfo = {
      type: FIREFOX_TYPES[candidate.type],
      host: candidate.host,
      port: candidate.port,
    };
    if (candidate.type === 'SOCKS4' || candidate.type === 'SOCKS5') {
      proxyInfo.proxyDNS = candidate.proxyDNS;
    }
    if (candidate.failoverTimeoutSeconds !== null) {
      proxyInfo.failoverTimeout = candidate.failoverTimeoutSeconds;
    }
    return proxyInfo;

  }

  function convertDecisionDetails(decision) {

    if (!decision || typeof decision !== 'object' || Array.isArray(decision)) {
      return null;
    }
    if (decision.kind === Routing.KINDS.DIRECT) {
      return {proxyResult: null, callbackBudget: 1, authCandidates: []};
    }
    if (decision.kind === Routing.KINDS.FAIL_CLOSED) {
      return null;
    }
    if (decision.kind !== Routing.KINDS.PROXY ||
        !Array.isArray(decision.candidates) ||
        decision.candidates.length < 1 ||
        decision.candidates.length > MAX_CALLBACK_BUDGET ||
        !Object.values(Routing.FALLBACKS).includes(decision.fallback)) {
      return null;
    }
    const proxies = [];
    const authCandidates = [];
    const authRefsByEndpoint = new Map();
    for (const candidate of decision.candidates) {
      const proxyInfo = candidateToProxyInfo(candidate);
      const key = endpointKey(candidate && candidate.host, candidate && candidate.port);
      if (!proxyInfo || !key) {
        return null;
      }
      if (authRefsByEndpoint.has(key) &&
          authRefsByEndpoint.get(key) !== candidate.authRef) {
        return null;
      }
      authRefsByEndpoint.set(key, candidate.authRef);
      proxies.push(proxyInfo);
      authCandidates.push(Object.freeze({
        type: proxyInfo.type,
        host: normalizeHost(proxyInfo.host),
        port: proxyInfo.port,
        endpointKey: key,
        authRef: candidate.authRef,
      }));
    }
    // A trailing null terminates Firefox proxy fallback and does not produce
    // another webRequest callback, so it is intentionally outside the budget.
    proxies.push(null);
    const converted = {
      proxyResult: proxies,
      callbackBudget: proxies.length - 1,
      authCandidates: Object.freeze(authCandidates),
    };
    if (decision.fallback === Routing.FALLBACKS.DIRECT) {
      // Firefox arrays cannot express a true terminal Direct route. Preserve
      // every validated proxy candidate but deliberately fail closed after
      // exhaustion, and keep the availability degradation observable to the
      // pure conversion caller without mutable global diagnostics.
      converted.degradationCode =
        DEGRADATION_CODES.PROXY_DIRECT_FALLBACK_STRIPPED;
    }
    return converted;

  }

  function convertDecision(decision) {

    const converted = convertDecisionDetails(decision);
    if (!converted) {
      return null;
    }
    const result = {
      proxyResult: converted.proxyResult,
      callbackBudget: converted.callbackBudget,
    };
    if (converted.degradationCode) {
      result.degradationCode = converted.degradationCode;
    }
    return result;

  }

  function createAdapter(options = {}) {

    const initialState = options.initialState || STATES.OFF;
    if (!Object.values(STATES).includes(initialState)) {
      throw new TypeError('INVALID_FIREFOX_RUNTIME_STATE');
    }
    const runtimeStateForRequest = options.runtimeStateForRequest ||
      (() => initialState);
    const decideRoute = options.decideRoute || Routing.decideRoute;
    const routingInputForRequest = options.routingInputForRequest;
    const credentialResolverForRequest = options.credentialResolverForRequest;
    const antizapretSession = options.antizapretSession || (() => null);
    const strictRequests = new Map();
    const now = options.now || (() => performance.now());
    let retiredStrictThrough = 0;
    let authorizations = options.authorizations || new Map();
    let requestAuthContexts = options.requestAuthContexts || new Map();

    function currentRuntimeState() {

      const runtimeState = runtimeStateForRequest();
      if (!Object.values(STATES).includes(runtimeState)) {
        throw new TypeError('INVALID_FIREFOX_RUNTIME_STATE');
      }
      return runtimeState;

    }

    function resetEphemeralState() {

      authorizations = new Map();
      requestAuthContexts = new Map();

    }

    function clearAllAuthorizations() {

      resetEphemeralState();

    }

    function clearAuthorization(requestId) {

      try {
        authorizations.delete(requestId);
        requestAuthContexts.delete(requestId);
      } catch (_error) {
        resetEphemeralState();
      }

    }

    function isRetiredStrictRequest(requestId) {
      if (!retiredStrictThrough || strictRequests.has(requestId)) return false;
      const id = channelNumber(requestId);
      return id > 0 && id <= retiredStrictThrough;
    }

    // Firefox can consult proxy.onRequest for internal DNS channels without
    // exposing them to webRequest. Reclaim only aged, unobserved background
    // decisions under pressure. An active page, auth exchange or pending lookup
    // must retain its own grant.
    function reclaimBackgroundRequests() {
      if (strictRequests.size < MAX_AUTHORIZATIONS && authorizations.size < MAX_AUTHORIZATIONS &&
          requestAuthContexts.size < MAX_AUTHORIZATIONS) return;
      const cutoff = now() - BACKGROUND_CALLBACK_GRACE_MS;
      for (const [id, attempt] of strictRequests) {
        if (attempt.awaitingBeforeSince === undefined || attempt.awaitingBeforeSince > cutoff) {
          continue;
        }
        const number = channelNumber(id);
        if (!number) continue;
        // This cutoff can only deny. Keep it across Clear so a late callback
        // cannot be mistaken for a new OFF request, even if events arrive out of order.
        retiredStrictThrough = Math.max(retiredStrictThrough, number);
        strictRequests.delete(id);
        clearAuthorization(id);
      }
      for (const [id, context] of requestAuthContexts) {
        if (context.awaitingBeforeSince <= cutoff && !strictRequests.has(id)) {
          clearAuthorization(id);
        }
      }
    }

    function authorize(requestId, callbackBudget, authCandidates, resolver,
        origin, tabId) {

      if (!isRequestId(requestId) ||
          !Number.isSafeInteger(callbackBudget) || callbackBudget < 1 ||
          callbackBudget > MAX_CALLBACK_BUDGET ||
          !Array.isArray(authCandidates)) {
        return false;
      }
      try {
        authorizations.delete(requestId);
        requestAuthContexts.delete(requestId);
        if (authorizations.size >= MAX_AUTHORIZATIONS ||
            requestAuthContexts.size >= MAX_AUTHORIZATIONS) {
          return false;
        }
        authorizations.set(requestId, callbackBudget);
        if (authCandidates.length || origin) {
          requestAuthContexts.set(requestId, {
            candidates: authCandidates,
            selected: null,
            awaitingBeforeSince: tabId === -1 ? now() : undefined,
            resolver,
            originAuthentication: origin ? {
              origin,
              authorizedRoute: null,
              retries: 0,
              pending: false,
            } : null,
          });
        }
        return authorizations.size <= MAX_AUTHORIZATIONS &&
          requestAuthContexts.size <= MAX_AUTHORIZATIONS;
      } catch (_error) {
        resetEphemeralState();
        return false;
      }

    }

    async function onAntizapretProxyRequest(details, session) {
      const requestId = details.requestId;
      clearAuthorization(requestId);
      if (!isRequestId(requestId) || (strictRequests.size >= MAX_AUTHORIZATIONS &&
          !strictRequests.has(requestId))) return BLOCKED_ROUTE;
      const attempt = {session, url: details.url, authorized: false};
      strictRequests.set(requestId, attempt);
      try {
        const input = await session.datasetRuntime.routingInputForRequest(details);
        const converted = convertDecisionDetails(decideRoute(input));
        if (!converted || !await options.verifyAntizapretSession(session) ||
            strictRequests.get(requestId) !== attempt ||
            antizapretSession() !== session) return BLOCKED_ROUTE;
        if (!authorize(requestId, converted.callbackBudget, converted.authCandidates,
            session.resolveCredentials, requestOrigin(details))) return BLOCKED_ROUTE;
        attempt.authorized = true;
        return converted.proxyResult;
      } catch (_error) {
        return BLOCKED_ROUTE;
      } finally {
        if (details.tabId === -1) attempt.awaitingBeforeSince = now();
      }
    }

    function onProxyRequest(details) {

      const requestId = details && details.requestId;
      try {
        const runtimeState = currentRuntimeState();
        // A speculative connection can lack webRequest callbacks. While
        // protected, block it before allocating a request or credential grant.
        if (runtimeState !== STATES.OFF && details && details.type === 'speculative') {
          return BLOCKED_ROUTE;
        }
        if (runtimeState === STATES.READY) reclaimBackgroundRequests();
        if (isRetiredStrictRequest(requestId)) return BLOCKED_ROUTE;
        const session = antizapretSession();
        if (session && runtimeState === STATES.READY) {
          return onAntizapretProxyRequest(details, session);
        }
        if (strictRequests.has(requestId)) return BLOCKED_ROUTE;
        if (runtimeState === STATES.OFF) {
          return undefined;
        }
        clearAuthorization(requestId);
        if (runtimeState !== STATES.READY ||
            typeof routingInputForRequest !== 'function') {
          return DEFAULT_ROUTE;
        }
        const decision = decideRoute(routingInputForRequest(details));
        if (decision && decision.kind === Routing.KINDS.FAIL_CLOSED &&
            decision.code === 'RULE_PROFILE_REQUIRED') return BLOCKED_ROUTE;
        const converted = convertDecisionDetails(decision);
        if (!converted || !authorize(
            requestId,
            converted.callbackBudget,
            converted.authCandidates,
            credentialResolverForRequest ? credentialResolverForRequest() : null,
            requestOrigin(details), details.tabId,
        )) {
          clearAuthorization(requestId);
          return DEFAULT_ROUTE;
        }
        return converted.proxyResult;
      } catch (_error) {
        clearAuthorization(requestId);
        return DEFAULT_ROUTE;
      }

    }

    function routeForRequest(context, details) {

      if (!context) {
        return null;
      }
      if (context.candidates.length === 0) {
        return !details.proxyInfo ? DEFAULT_ROUTE : null;
      }
      const proxyInfo = details && details.proxyInfo;
      const key = endpointKey(
          proxyInfo && proxyInfo.host,
          proxyInfo && proxyInfo.port,
      );
      const type = normalizeProxyType(proxyInfo && proxyInfo.type);
      return key && type ?
        context.candidates.find((candidate) =>
          candidate.endpointKey === key && candidate.type === type,
        ) || null :
        null;

    }

    function onBeforeRequest(details) {

      try {
        if (isRetiredStrictRequest(details && details.requestId)) return CANCEL;
        const runtimeState = currentRuntimeState();
        if (runtimeState === STATES.OFF) {
          return strictRequests.has(details && details.requestId) ? CANCEL : ALLOW;
        }
        if (runtimeState !== STATES.READY) {
          return CANCEL;
        }
        const requestId = details.requestId;
        const context = requestAuthContexts.get(requestId);
        const selectedRoute = routeForRequest(context, details);
        const strict = strictRequests.get(requestId);
        if ((strict && (!strict.authorized || strict.session !== antizapretSession() ||
              strict.url !== details.url || !selectedRoute)) ||
            (!strict && antizapretSession())) return CANCEL;
        if (strict) delete strict.awaitingBeforeSince;
        if (context) {
          delete context.awaitingBeforeSince;
          context.selected = selectedRoute;
        }
        const originAuth = context && context.originAuthentication;
        const origin = originAuth && requestOrigin(details);
        if (originAuth && originAuth.pending && (!origin ||
            origin !== originAuth.origin ||
            !selectedRoute || selectedRoute !== originAuth.authorizedRoute)) {
          clearAuthorization(requestId);
          return CANCEL;
        }
        const remaining = authorizations.get(requestId);
        if (!Number.isSafeInteger(remaining) || remaining < 1 ||
            remaining > MAX_CALLBACK_BUDGET) {
          authorizations.delete(requestId);
          return CANCEL;
        }
        if (remaining === 1) {
          authorizations.delete(requestId);
        } else {
          authorizations.set(requestId, remaining - 1);
        }
        if (originAuth) {
          originAuth.authorizedRoute = origin &&
            origin === originAuth.origin ? selectedRoute : null;
          originAuth.pending = false;
        }
        return ALLOW;
      } catch (_error) {
        resetEphemeralState();
        return CANCEL;
      }

    }

    function authenticationForChallenge(details) {

      try {
        if (currentRuntimeState() !== STATES.READY ||
            !details || details.isProxy !== true ||
            !isRequestId(details.requestId)) {
          return null;
        }
        const context = requestAuthContexts.get(details.requestId);
        const selected = context && context.selected;
        const challenger = details.challenger;
        const key = endpointKey(
            challenger && challenger.host,
            challenger && challenger.port,
        );
        if (!selected || !Array.isArray(context.candidates) ||
            !context.candidates.includes(selected) ||
            !validAuthRef(selected.authRef) || selected.authRef === null ||
            typeof selected.endpointKey !== 'string' ||
            key !== selected.endpointKey) {
          return null;
        }
        return Object.freeze({
          authRef: selected.authRef,
          endpointKey: selected.endpointKey,
        });
      } catch (_error) {
        resetEphemeralState();
        return null;
      }

    }

    function authorizeAuthenticationRetry(details, expectedAuthRef) {

      try {
        const authentication = authenticationForChallenge(details);
        if (!authentication || authentication.authRef !== expectedAuthRef) {
          return false;
        }
        const current = authorizations.get(details.requestId);
        const remaining = current === undefined ? 0 : current;
        if (!Number.isSafeInteger(remaining) || remaining < 0 ||
            remaining >= MAX_CALLBACK_BUDGET) {
          resetEphemeralState();
          return false;
        }
        authorizations.set(details.requestId, remaining + 1);
        return true;
      } catch (_error) {
        resetEphemeralState();
        return false;
      }

    }

    function resolveCredentialsForChallenge(details) {

      const authentication = authenticationForChallenge(details);
      const context = authentication && requestAuthContexts.get(details.requestId);
      return context && typeof context.resolver === 'function' ?
        context.resolver(authentication.authRef) : null;

    }

    function onHeadersReceived(details) {

      try {
        if (currentRuntimeState() !== STATES.READY ||
            !details || details.statusCode !== 401 ||
            !isRequestId(details.requestId) ||
            !Array.isArray(details.responseHeaders) ||
            !details.responseHeaders.some((header) => header &&
              typeof header.name === 'string' &&
              header.name.toLowerCase() === 'www-authenticate')) {
          return undefined;
        }
        const context = requestAuthContexts.get(details.requestId);
        const originAuth = context && context.originAuthentication;
        const origin = requestOrigin(details);
        if (!originAuth || !originAuth.authorizedRoute || originAuth.pending ||
            !origin || origin !== originAuth.origin ||
            routeForRequest(context, details) !== originAuth.authorizedRoute ||
            !Number.isSafeInteger(originAuth.retries) || originAuth.retries < 0 ||
            originAuth.retries >= MAX_ORIGIN_AUTH_RETRIES) {
          return undefined;
        }
        const current = authorizations.get(details.requestId);
        const remaining = current === undefined ? 0 : current;
        if (!Number.isSafeInteger(remaining) || remaining < 0 ||
            remaining >= MAX_CALLBACK_BUDGET) {
          resetEphemeralState();
          return undefined;
        }
        // Firefox repeats onBeforeRequest when the browser supplies a site's
        // credentials, possibly without onAuthRequired. Observe only the 401
        // challenge header's name; keep no response headers or credentials.
        // Permit only this request's same-origin, same-route retry.
        authorizations.set(details.requestId, remaining + 1);
        originAuth.retries += 1;
        originAuth.pending = true;
      } catch (_error) {
        resetEphemeralState();
      }
      return undefined;

    }

    function onRequestTerminal(details) {

      const requestId = details && details.requestId;
      const strict = strictRequests.get(requestId);
      if (strict && strict.url !== details.url) return;
      strictRequests.delete(requestId);
      clearAuthorization(requestId);

    }

    function authorizationCount() {

      try {
        return authorizations.size;
      } catch (_error) {
        resetEphemeralState();
        return 0;
      }

    }

    function authContextCount() {

      try {
        return requestAuthContexts.size;
      } catch (_error) {
        resetEphemeralState();
        return 0;
      }

    }

    const api = {
      authenticationForChallenge,
      authorizeAuthenticationRetry,
      authorizationCount,
      authContextCount,
      clearAllAuthorizations,
      currentRuntimeState,
      onBeforeRequest,
      onHeadersReceived,
      onProxyRequest,
      onRequestTerminal,
      resolveCredentialsForChallenge,
    };
    Object.defineProperty(api, 'runtimeState', {
      enumerable: true,
      get: currentRuntimeState,
    });
    return Object.freeze(api);

  }

  return Object.freeze({
    ALLOW,
    CANCEL,
    DEGRADATION_CODES,
    MAX_AUTHORIZATIONS,
    MAX_CALLBACK_BUDGET,
    MAX_ORIGIN_AUTH_RETRIES,
    STATES,
    candidateToProxyInfo,
    convertDecision,
    createAdapter,
    validAuthRef,
  });

});
