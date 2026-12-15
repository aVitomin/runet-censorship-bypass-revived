'use strict';

/* global rucbDomainBlockCodec, rucbAntifilterSource, rucbDomainCandidateStore, mv3Hash */

(function(exports) {

  // Reserve space above the compact data cap for the lookup and user rules.
  const MAX_PAC_BYTES = rucbDomainBlockCodec.MAX_BYTES + 2 * 1024 * 1024;

  function fail(code) {
    const error = new TypeError(code);
    error.code = code;
    throw error;
  }

  function validateCandidates(candidates) {
    // This API takes the explicit provider route, never credentials or Saved
    // settings. It does not infer permission to widen the scope of own proxies.
    if (!Array.isArray(candidates) || !candidates.length || candidates.length > 32) {
      fail('DOMAIN_PROVIDER_PROXY_REQUIRED');
    }
    return candidates.map((candidate) => {
      if (typeof candidate !== 'string' || candidate.length > 300) {
        fail('INVALID_DOMAIN_PROVIDER_PROXY');
      }
      const match = candidate.match(
          /^(PROXY|HTTPS|SOCKS|SOCKS4|SOCKS5) (\[[a-fA-F0-9:]+\]|[a-zA-Z0-9._-]+):([1-9][0-9]{0,4})$/,
      );
      if (!match || Number(match[3]) > 65535) {
        fail('INVALID_DOMAIN_PROVIDER_PROXY');
      }
      try {
        // Validate IPv6/IPv4 syntax with the platform parser. The preceding
        // grammar prevents credentials, paths and other URL syntax.
        const host = new URL(`http://${match[2]}:${match[3]}`).hostname;
        if (!host.startsWith('[') && (host.length > 253 ||
            !host.replace(/\.$/, '').split('.').every((label) =>
              /^[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?$/i.test(label)))) {
          fail('INVALID_DOMAIN_PROVIDER_PROXY');
        }
      } catch (_error) {
        fail('INVALID_DOMAIN_PROVIDER_PROXY');
      }
      return candidate;
    }).join('; ');
  }

  function createProviderPac(verification, proxyCandidates) {
    const dataset = verification && verification.dataset;
    if (!verification || !verification.ok || verification.status !== 'VERIFIED' ||
        verification.activationEligible !== true || !dataset ||
        !dataset.envelope || !dataset.identity ||
        dataset.identity.providerKey !== 'antifilter' ||
        dataset.envelope.providerKey !== 'antifilter' ||
        dataset.envelope.schemaVersion !== 2 || !dataset.payload ||
        dataset.payload.policy !== 'EXACT_HOST' ||
        dataset.payload.ruleCount !== dataset.envelope.ruleCount) {
      fail('INVALID_DOMAIN_PROVIDER_DATASET');
    }
    rucbDomainBlockCodec.validate(dataset.payload);
    const route = validateCandidates(proxyCandidates);
    // Only the package-owned factory is code. Untrusted input is validated JSON
    // with a bounded ASCII alphabet. It is never evaluated in the extension.
    const pac = [
      '// Package-generated exact-host provider; contains no downloaded code.',
      `var rucbDomainIndex = (${rucbDomainBlockCodec.factorySource})(true)`,
      `  .createLookup(${JSON.stringify(dataset.payload)});`,
      'function FindProxyForURL(url, host) {',
      `  return rucbDomainIndex.matches(host) ? ${JSON.stringify(route)} : "DIRECT";`,
      '}',
    ].join('\n');
    // All generated characters are ASCII. The normal cooker also checks its
    // final size after adding user rules; a near-full base must not bypass it.
    if (pac.length > MAX_PAC_BYTES) fail('ANTIFILTER_CAPACITY_EXCEEDED');
    return pac;
  }

  function createLocalAntizapretPac(rawData, proxyCandidates) {
    const dataset = JSON.parse(rawData);
    if (!dataset || !/^[a-f0-9]{64}$/.test(dataset.sourceSha256) ||
        !Array.isArray(dataset.addresses) || !Array.isArray(dataset.subnets) ||
        !dataset.addresses.every((value) =>
          Number.isInteger(value) && value >= 0 && value <= 0xffffffff) ||
        dataset.subnets.length > 4096 || !dataset.subnets.every((pair) =>
      Array.isArray(pair) && pair.length === 2 && pair.every((value) =>
        Number.isInteger(value) && value >= 0 && value <= 0xffffffff))) {
      fail('ANTIZAPRET_INVALID_PAC');
    }
    const route = validateCandidates(proxyCandidates);
    // Public hostnames keep the configured proxy even when the provider data
    // has no match. A DNS observation cannot authorize the actual connection.
    return [
      '// Generated from imported Antizapret data; provider code is not included.',
      `var azLocalAddresses = new Set(${JSON.stringify(dataset.addresses)});`,
      `var azLocalSubnets = ${JSON.stringify(dataset.subnets)};`,
      'function FindProxyForURL(url, host) {',
      '  if (/^(?:[0-9]{1,3}\\.){3}[0-9]{1,3}$/.test(host)) {',
      '    var bytes = host.split(".").map(Number);',
      '    if (bytes.every(function(byte) { return byte <= 255; })) {',
      '      var ip = bytes.reduce(function(value, byte) { return value * 256 + byte; }, 0);',
      '      if (!azLocalAddresses.has(ip) && !azLocalSubnets.some(function(pair) {',
      '        return (ip & pair[1]) === (pair[0] & pair[1]);',
      '      })) return "DIRECT";',
      '    }',
      '  }',
      `  return ${JSON.stringify(route)};`,
      '}',
    ].join('\n');
  }

  async function download(
      checkOnly = false, force = false, useRulistFallback = false, confirmRulist,
  ) {
    const store = rucbDomainCandidateStore.createStore();
    try {
      const updater = rucbAntifilterSource.createUpdater({store, confirmRulist});
      const options = {mode: 'QUARANTINE_INVALID_V1', force, useRulistFallback};
      if (checkOnly) return await updater.check(options);
      const result = await updater.fetchAndStage(options);
      if (!result.ok) {
        const {code, httpStatus} = result;
        if (code === 'ANTIFILTER_HTTP_REJECTED' && Number.isInteger(httpStatus) &&
            httpStatus >= 400 && httpStatus <= 599) {
          return {ok: false, status: 'error', providerKey: 'antifilter', httpStatus,
            error: {code, message: code, details: {httpStatus}}};
        }
        throw Object.assign(new Error(code), {code});
      }
      const candidate = result.cached || await store.loadCandidate();
      if (!candidate || candidate.candidate.envelope.artifactSha256 !== result.artifactSha256) {
        fail('ANTIFILTER_CANDIDATE_CHANGED');
      }
      const rawPacData = rucbAntifilterSource.serializeCandidate(candidate);
      return {ok: true, status: 'success', providerKey: 'antifilter',
        url: candidate.candidate.receipt.sourceUrl, rawPacData,
        notModified: result.notModified === true,
        httpStatus: result.notModified && !result.fallback ? 304 : 200,
        sha256: await mv3Hash.sha256Hex(rawPacData),
        contentLength: mv3Hash.getUtf8Length(rawPacData),
        sourceUpdatedAt: Date.parse(candidate.candidate.receipt.updatedAt),
        lastModified: result.fallback ? null : candidate.candidate.receipt.updatedAt, etag: null};
    } catch (failure) {
      const code = failure && /^ANTIFILTER_[A-Z_]+$/.test(failure.code) ?
        failure.code : 'ANTIFILTER_PREPARATION_FAILED';
      return {ok: false, status: 'error', providerKey: 'antifilter', error: {code, message: code}};
    } finally {
      store.close();
    }
  }

  exports.mv3DomainProviderPac = Object.freeze({
    MAX_PAC_BYTES, createProviderPac, createLocalAntizapretPac, download,
  });

})(self);
