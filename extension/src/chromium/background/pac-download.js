'use strict';

/* global mv3Hash, mv3Providers, mv3Storage, rucbAntizapretPac, rucbAnticensoritySource */

(function(exports) {

  // IndexedDB artifact storage supports provider PACs larger than storage.local.
  const MAX_PAC_BYTES = 16 * 1024 * 1024;
  const FETCH_TIMEOUT_MS = 30000;
  const PRIMARY_IDLE_MS = 5000;
  const LEGACY_IDLE_MS = 2000;

  function createError(code, message, details) {

    return {
      code,
      message,
      details: details === undefined ? null : details,
    };

  }

  function getHeader(headers, name) {

    return headers && headers.get(name) || null;

  }

  function parseContentLength(value) {

    if (!value) {
      return null;
    }
    const parsed = parseInt(value, 10);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;

  }

  function validatePacText(text) {

    if (!text || !text.trim()) {
      return createError('PAC_INVALID', 'PAC response is empty.');
    }
    if (!/FindProxyForURL/i.test(text)) {
      return createError(
          'PAC_INVALID',
          'PAC response does not contain FindProxyForURL.',
      );
    }
    return null;

  }

  // Check the two known source formats as data. This is not a JS interpreter
  // or an author signature. Custom PACs have their own compatibility contract.
  function inspectFixedSource(key, text) {

    const declaration = /^function[ \t]+FindProxyForURL[ \t]*\([ \t]*url[ \t]*,[ \t]*host(?:name)?[ \t]*\)[ \t]*\{/m;
    const entry = declaration.exec(text);
    // Both published formats end with the entry's own unindented brace.
    // A transfer ending at a nested return block must not replace the cache.
    if (!entry || !/\n}$/.test(text.trimEnd())) return null;
    const tail = text.slice(entry.index);
    const close = tail.indexOf('*/');
    const open = tail.indexOf('/*');
    if ((close >= 0 && (open < 0 || close < open)) || !/\breturn\b/.test(tail)) return null;
    try {
      if (key === 'Антизапрет') {
        rucbAntizapretPac.parsePac(text);
        return {};
      }
      const source = rucbAnticensoritySource;
      const parsed = source.extractPacData(new TextEncoder().encode(text));
      const sourceUpdatedAt = Date.parse(parsed.updatedAt);
      if (sourceUpdatedAt > Date.now() + source.MAX_FUTURE_SKEW_MS ||
          !source.countRules(source.createPayload(parsed.inputs))) return null;
      return {sourceUpdatedAt};
    } catch (_error) {
      return null;
    }

  }

  function createHeaders(cache) {

    const headers = {};
    if (cache && cache.lastModified) {
      headers['If-Modified-Since'] = cache.lastModified;
    }
    if (cache && cache.etag) {
      headers['If-None-Match'] = cache.etag;
    }
    return headers;

  }

  function createTimeoutError() {

    const error = new Error('PAC download timed out.');
    error.name = 'AbortError';
    return error;

  }

  function runCleanup(callback) {

    try {
      Promise.resolve(callback()).catch(() => undefined);
    } catch (err) {
      // Cleanup must not replace the primary download result.
    }

  }

  function createDownloadDeadline(expiresAt, idleMs) {

    const controller = typeof AbortController === 'undefined' ?
      null :
      new AbortController();
    let activeReader = null;
    let ifAbortRequested = false;
    let ifReaderCancelled = false;
    let ifTimedOut = false;
    let rejectTimeout;
    const timeoutPromise = new Promise((resolve, reject) => {
      rejectTimeout = reject;
    });

    const cancelReader = () => {
      if (
        !activeReader ||
        typeof activeReader.cancel !== 'function'
      ) {
        return;
      }
      if (ifReaderCancelled) {
        return;
      }
      ifReaderCancelled = true;
      runCleanup(() => activeReader.cancel());
    };
    const abort = () => {
      if (controller && !ifAbortRequested) {
        ifAbortRequested = true;
        runCleanup(() => controller.abort());
      }
      cancelReader();
    };
    let timeoutId;
    const expire = () => {
      ifTimedOut = true;
      abort();
      rejectTimeout(createTimeoutError());
    };
    // Only the two built-in network providers share a budget. A body making
    // progress may use the remaining time but can never extend that budget.
    const progress = () => {
      if (!expiresAt || ifTimedOut) return;
      clearTimeout(timeoutId);
      timeoutId = setTimeout(expire, Math.min(idleMs, Math.max(0, expiresAt - Date.now())));
    };
    if (expiresAt) progress();
    else timeoutId = setTimeout(expire, FETCH_TIMEOUT_MS);

    return {
      abort,
      progress,
      clear() {

        clearTimeout(timeoutId);
        activeReader = null;

      },
      setReader(reader) {

        activeReader = reader;
        ifReaderCancelled = false;
        if (ifTimedOut) {
          cancelReader();
        }

      },
      signal: controller && controller.signal,
      throwIfTimedOut() {

        if (ifTimedOut || expiresAt && Date.now() >= expiresAt) {
          throw createTimeoutError();
        }

      },
      wait(promise) {

        return Promise.race([promise, timeoutPromise]);

      },
    };

  }

  async function fetchWithDeadline(url, cache, exactAddress, expiresAt, idleMs) {

    const deadline = createDownloadDeadline(expiresAt, idleMs);
    const options = {
      headers: createHeaders(cache),
      cache: 'no-cache',
    };
    if (exactAddress) {
      Object.assign(options, {
        redirect: 'error', credentials: 'omit', referrerPolicy: 'no-referrer',
      });
    }
    if (deadline.signal) {
      options.signal = deadline.signal;
    }
    try {
      const response = await deadline.wait(fetch(url, options));
      deadline.throwIfTimedOut();
      deadline.progress();
      return {deadline, response};
    } catch (err) {
      deadline.abort();
      deadline.clear();
      throw err;
    }

  }

  function cancelResponseBody(response, deadline) {

    deadline.abort();
    if (
      response &&
      response.body &&
      typeof response.body.cancel === 'function'
    ) {
      runCleanup(() => response.body.cancel());
    }

  }

  function normalizeByteChunk(value) {

    if (value instanceof Uint8Array) {
      return value;
    }
    if (value instanceof ArrayBuffer) {
      return new Uint8Array(value);
    }
    if (ArrayBuffer.isView(value)) {
      return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    }
    throw createError(
        'PAC_DOWNLOAD_FAILED',
        'PAC response body could not be read.',
    );

  }

  function assertBodySize(byteLength) {

    if (byteLength > MAX_PAC_BYTES) {
      throw createError(
          'PAC_TOO_LARGE',
          'PAC response is larger than the MV3 cache limit.',
          {contentLength: byteLength, maxPacBytes: MAX_PAC_BYTES},
      );
    }

  }

  function decodeUtf8(decoder, bytes, options) {

    try {
      return decoder.decode(bytes, options);
    } catch (err) {
      throw createError(
          'PAC_INVALID_UTF8',
          'PAC response is not valid UTF-8.',
      );
    }

  }

  async function readStreamBody(response, deadline) {

    const decoder = new TextDecoder('utf-8', {fatal: true});
    const segments = [];
    const parts = [];
    let byteLength = 0;
    let ifDone = false;
    let reader = null;
    // Batch tiny decoded chunks, then join each representation only once.
    const appendDecoded = (text) => {
      if (!text) {
        return;
      }
      parts.push(text);
      if (parts.length >= 1024) {
        segments.push(parts.join(''));
        parts.length = 0;
      }
    };
    try {
      reader = response.body.getReader();
      deadline.setReader(reader);
      while (!ifDone) {
        const item = await deadline.wait(reader.read());
        if (!item || item.done) {
          ifDone = true;
          continue;
        }
        const chunk = normalizeByteChunk(item.value);
        if (chunk.byteLength) deadline.progress();
        const nextLength = byteLength + chunk.byteLength;
        assertBodySize(nextLength);
        byteLength = nextLength;
        appendDecoded(decodeUtf8(decoder, chunk, {stream: true}));
      }
      appendDecoded(decodeUtf8(decoder));
      if (parts.length > 0) {
        segments.push(parts.join(''));
        parts.length = 0;
      }
      const rawPacData = segments.join('');
      segments.length = 0;
      return {
        rawPacData,
        actualLength: byteLength,
      };
    } catch (err) {
      deadline.abort();
      throw err;
    } finally {
      deadline.setReader(null);
      if (reader && typeof reader.releaseLock === 'function') {
        runCleanup(() => reader.releaseLock());
      }
    }

  }

  async function readResponseBody(response, deadline) {

    // Body-bearing Chromium fetch responses expose a byte ReadableStream.
    // Buffering text/arrayBuffer fallbacks could allocate past the byte limit.
    if (
      !response ||
      !response.body ||
      typeof response.body.getReader !== 'function'
    ) {
      cancelResponseBody(response, deadline);
      throw createError(
          'PAC_BODY_UNAVAILABLE',
          'PAC response body is not available as a byte stream.',
      );
    }
    return readStreamBody(response, deadline);

  }

  function createFailure(providerKey, url, error, metadata = {}) {

    return Object.assign({
      ok: false,
      status: 'error',
      providerKey,
      url,
      error,
    }, metadata);

  }

  function isCustomProvider(provider) {

    return provider.type === 'custom' ||
      mv3Providers.isCustomProviderKey(provider.key);

  }

  function isTrustedBuiltInDataUrl(provider, url) {

    if (provider.type !== 'builtIn') {
      return false;
    }
    const builtIn = mv3Providers.getProviderByKey(provider.key);
    return Boolean(
        builtIn &&
        builtIn.readOnly &&
        builtIn.urls.includes(url) &&
        String(url).startsWith('data:'),
    );

  }

  function hasReusableRawArtifact(providerKey, url, cache) {

    return Boolean(
        cache &&
        cache.providerKey === providerKey &&
        cache.url === url &&
        typeof cache.artifactRef === 'string' &&
        cache.artifactRef &&
        typeof cache.rawPacSha256 === 'string' &&
        cache.rawPacSha256 &&
        (cache.etag || cache.lastModified),
    );

  }

  function validateDownloadUrl(url, ifResponseUrl) {

    try {
      mv3Providers.normalizeCustomPacUrl(url);
      return null;
    } catch (err) {
      return createError(
          ifResponseUrl ?
            'PAC_RESPONSE_URL_REJECTED' :
            'PAC_SOURCE_URL_REJECTED',
          ifResponseUrl ?
            'PAC response URL is not allowed.' :
            'PAC source URL is not allowed.',
      );
    }

  }

  async function downloadUrl(provider, url, cache, expiresAt) {

    const providerKey = provider.key;
    const ifCustom = isCustomProvider(provider);
    const ifTrustedData = isTrustedBuiltInDataUrl(provider, url);
    const exactAddress = mv3Providers.isFixedPacKey(providerKey);
    const approved = exactAddress && mv3Providers.getProviderByKey(providerKey);
    if (exactAddress && !approved.urls.includes(url)) {
      return createFailure(providerKey, null,
          createError('PAC_SOURCE_URL_REJECTED', 'Unrecognized provider address.'));
    }
    const failureUrl = ifCustom || ifTrustedData ? null : url;
    // An older cache may have only the HTTP validator. Fetch the source once
    // to obtain its own data timestamp, which can differ from Last-Modified.
    const reusableCache = hasReusableRawArtifact(providerKey, url, cache) &&
      (providerKey !== 'Антицензорити' || cache.sourceUpdatedAt) ?
      cache :
      null;
    if (!ifTrustedData) {
      const sourceUrlError = validateDownloadUrl(url, false);
      if (sourceUrlError) {
        return createFailure(providerKey, null, sourceUrlError);
      }
    }

    let accepted = null;
    let deadline = null;
    try {
      // Keep the older Antizapret endpoints available without paying a
      // full timeout for each. Anticensority has only one backup.
      const index = approved ? approved.urls.indexOf(url) : -1;
      const idleMs = index >= 2 ? LEGACY_IDLE_MS :
        index === 1 && providerKey === 'Антицензорити' ? FETCH_TIMEOUT_MS : PRIMARY_IDLE_MS;
      const download = await fetchWithDeadline(url, reusableCache, exactAddress, expiresAt, idleMs);
      const response = download.response;
      deadline = download.deadline;

      if (!ifTrustedData) {
        const responseUrlError = exactAddress && response &&
          (response.url !== url || response.redirected) ?
          createError('PAC_RESPONSE_URL_REJECTED', 'PAC response URL is not allowed.') :
          validateDownloadUrl(
              response && response.url,
              true,
          );
        if (responseUrlError) {
          cancelResponseBody(response, deadline);
          return createFailure(providerKey, null, responseUrlError);
        }
      }

      const lastModified = getHeader(response.headers, 'Last-Modified');
      const etag = getHeader(response.headers, 'ETag');
      const contentLength = parseContentLength(
          getHeader(response.headers, 'Content-Length'),
      );

      if (response.status === 304) {
        if (!reusableCache) {
          cancelResponseBody(response, deadline);
          return createFailure(
              providerKey,
              failureUrl,
              createError(
                  'PAC_CACHE_MISSING',
                  'PAC server returned 304 without a reusable raw artifact.',
              ),
          );
        }
        return {
          ok: true,
          status: 'not_modified',
          providerKey,
          url,
          httpStatus: response.status,
          lastModified,
          etag,
          contentLength,
        };
      }

      if (!response.ok || exactAddress && response.status !== 200) {
        cancelResponseBody(response, deadline);
        return createFailure(
            providerKey,
            failureUrl,
            createError(
                'PAC_DOWNLOAD_FAILED',
                `PAC download failed with HTTP ${response.status}.`,
                {httpStatus: response.status},
            ),
            {
              httpStatus: response.status,
              lastModified,
              etag,
              contentLength,
            },
        );
      }

      if (contentLength !== null && contentLength > MAX_PAC_BYTES) {
        cancelResponseBody(response, deadline);
        return createFailure(
            providerKey,
            failureUrl,
            createError(
                'PAC_TOO_LARGE',
                'PAC response is larger than the MV3 cache limit.',
                {contentLength, maxPacBytes: MAX_PAC_BYTES},
            ),
        );
      }

      const body = await readResponseBody(response, deadline);
      deadline.throwIfTimedOut();
      const sourceInfo = exactAddress ? inspectFixedSource(providerKey, body.rawPacData) : {};
      if (!sourceInfo || exactAddress && contentLength !== null &&
          !getHeader(response.headers, 'Content-Encoding') && contentLength !== body.actualLength) {
        return createFailure(providerKey, failureUrl,
            createError('PAC_INVALID', 'The response did not match the provider format.'));
      }
      const validationError = validatePacText(body.rawPacData);
      if (validationError) {
        return createFailure(providerKey, failureUrl, validationError);
      }

      accepted = Object.assign({
        ok: true,
        status: 'success',
        providerKey,
        url,
        httpStatus: response.status,
        rawPacData: body.rawPacData,
        lastModified,
        etag,
        contentLength: body.actualLength,
      }, sourceInfo);
    } catch (err) {
      const ifTimeout = err && err.name === 'AbortError';
      const ifSafeBodyError = err && [
        'PAC_BODY_UNAVAILABLE',
        'PAC_INVALID_UTF8',
        'PAC_TOO_LARGE',
      ].includes(err.code);
      return createFailure(
          providerKey,
          failureUrl,
          ifSafeBodyError ? err : createError(
            ifTimeout ? 'PAC_TIMEOUT' : 'PAC_DOWNLOAD_FAILED',
            ifTimeout ? 'PAC download timed out.' : 'PAC download failed.',
          ),
      );
    } finally {
      if (deadline) {
        deadline.clear();
      }
    }

    accepted.sha256 = await mv3Hash.sha256Hex(accepted.rawPacData);
    return accepted;

  }

  function resolveProvider(providerOrKey) {

    if (
      providerOrKey &&
      typeof providerOrKey === 'object' &&
      typeof providerOrKey.key === 'string' &&
      Array.isArray(providerOrKey.urls)
    ) {
      return {
        key: providerOrKey.key,
        urls: providerOrKey.urls.slice(),
        type: providerOrKey.type || (
          mv3Providers.isCustomProviderKey(providerOrKey.key) ?
            'custom' :
            'builtIn'
        ),
      };
    }
    return mv3Providers.getProviderByKey(providerOrKey);

  }

  let requestAntizapret;
  let recentCheck;

  function isAntizapretUrl(url) {

    try {
      const parsed = new URL(url);
      const endpoint = parsed.origin + parsed.pathname;
      return mv3Providers.getProviderByKey('Антизапрет').urls.includes(endpoint);
    } catch (_error) {
      return false;
    }

  }

  async function downloadAntizapret(provider, urls, cache, expiresAt, options) {

    const builtIn = provider.key === 'Антизапрет';
    const identity = builtIn && mv3Providers.cacheDefinition(provider);
    try {
      if (!requestAntizapret) {
        requestAntizapret = rucbAntizapretPac.createRequestGate(mv3Storage);
      }
      let index;
      const prepare = async (next) => {
        index = builtIn && Number.isSafeInteger(next) && next >= 0 && next < urls.length ?
          next : 0;
        // A 304 cannot be followed by an immediate second request. Omit
        // validators if we cannot verify the body behind this exact address.
        if (hasReusableRawArtifact(provider.key, urls[index], cache) && options.verifyCache &&
            !await options.verifyCache(cache).catch(() => null)) cache = null;
      };
      const attempt = await requestAntizapret(async () => {
        recentCheck = null;
        const value = await downloadUrl(provider, urls[index], cache, expiresAt);
        // All pinned addresses serve one PAC. Advance on the next eligible
        // attempt, never by starting a second fetch in the same minute.
        return {value, next: builtIn && !value.ok ? (index + 1) % urls.length : 0};
      }, prepare);
      if (attempt.retryAfterSeconds) {
        if (identity && recentCheck && recentCheck.identity === identity &&
            recentCheck.startedAt === attempt.startedAt) {
          const result = Object.assign({}, recentCheck.value, {checkedAt: recentCheck.checkedAt});
          if (!options.checkOnly) recentCheck = null;
          return result;
        }
        const error = createError('ANTIZAPRET_COOLDOWN', 'Wait before requesting Antizapret again.',
            {retryAfterSeconds: attempt.retryAfterSeconds});
        return createFailure(provider.key, null, error);
      }
      const value = attempt.value;
      if (identity && options.checkOnly && value.ok && value.status === 'success') {
        // Check never writes the body to storage. Apply still validates the
        // current workflow, source and digest before it can change routing.
        const {startedAt} = attempt;
        recentCheck = {identity, startedAt, checkedAt: Date.now(), value: Object.assign({}, value)};
        const timer = setTimeout(() => {
          if (recentCheck && recentCheck.startedAt === startedAt) recentCheck = null;
        }, 60000);
        if (timer.unref) timer.unref();
      }
      return value;
    } catch (_error) {
      return createFailure(provider.key, null,
          createError('PAC_ARTIFACT_STORE_FAILED', 'Could not verify the request interval.'));
    }

  }

  async function downloadPac(providerOrKey, cache, deadlineAt = Date.now() + FETCH_TIMEOUT_MS,
      options = {}) {

    const provider = resolveProvider(providerOrKey);
    const providerKey = provider ? provider.key : String(providerOrKey || '');
    if (!provider) {
      return createFailure(
          providerKey,
          null,
          createError('PROVIDER_NOT_FOUND', 'PAC provider was not found.'),
      );
    }

    const expiresAt = mv3Providers.isFixedPacKey(providerKey) ? deadlineAt : null;
    const floor = providerKey === 'Антицензорити' ? options.minimumSourceUpdatedAt || 0 : 0;
    const reusableCache = floor && (!cache || !(cache.sourceUpdatedAt >= floor)) ? null : cache;
    let failure = null;
    const urls = options.checkOnly && !expiresAt ? provider.urls.slice(0, 1) : provider.urls;
    for (const url of urls) {
      if (expiresAt && Date.now() >= expiresAt) {
        if (failure && failure.error.code === 'PAC_SOURCE_OLDER') return failure;
        return createFailure(providerKey, null,
            createError('PAC_TIMEOUT', 'PAC download timed out.'));
      }
      if (providerKey === 'Антизапрет') {
        return downloadAntizapret(provider, urls, cache, expiresAt, options);
      }
      const result = isAntizapretUrl(url) ?
        await downloadAntizapret(provider, [url], cache, expiresAt, options) :
        await downloadUrl(provider, url, reusableCache, expiresAt);
      if (result.ok && result.status === 'success' && floor && !(result.sourceUpdatedAt >= floor)) {
        // Both pinned endpoints serve the same source. Keep looking for a current copy.
        failure = createFailure(providerKey, null,
            createError('PAC_SOURCE_OLDER', 'The available routing data is older than the local copy.'));
        continue;
      }
      if (result.ok || result.error.code === 'ANTIZAPRET_COOLDOWN') return result;
      // Preserve the main server's diagnostic if every built-in mirror fails.
      if (!failure || !expiresAt) failure = result;
    }
    return failure || createFailure(
        providerKey,
        null,
        createError('PAC_DOWNLOAD_FAILED', 'PAC provider has no URLs.'),
    );

  }

  exports.mv3PacDownload = Object.freeze({
    MAX_PAC_BYTES,
    FETCH_TIMEOUT_MS,
    downloadPac,
    // Checks share the request interval but never install or persist PAC
    // bodies. Only the first address of a custom source is checked.
    checkPac: (provider, minimumSourceUpdatedAt) =>
      downloadPac(provider, null, undefined, {checkOnly: true, minimumSourceUpdatedAt}),
  });

})(self);
