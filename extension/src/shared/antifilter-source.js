'use strict';
/* global require */

(function publish(root, factory) {
  const commonJs = typeof module === 'object' && module.exports;
  const api = factory(
      commonJs ? require('./provider-dataset') : root.mv3ProviderDataset,
      commonJs ? require('./domain-stream-import') : root.rucbDomainStreamImporter,
      commonJs ? require('./domain-source-policy') : root.rucbDomainSourcePolicy, root);
  if (commonJs) module.exports = api;
  else root.rucbAntifilterSource = api;
})(typeof globalThis === 'object' ? globalThis : this, function(Dataset, Importer, Policy, root) {
  const SOURCE_ID = 'antifilter-domains';
  const SOURCE_URL = 'https://antifilter.download/list/domains.lst';
  const RULIST_ID = 'rulist-domains';
  const RULIST_HEAD = 'https://api.github.com/repos/bol-van/rulist/commits?path=reestr_hostname.txt&per_page=1';
  const RULIST_BASE = 'https://raw.githubusercontent.com/bol-van/rulist/';
  const RULIST_FILE = '/reestr_hostname.txt';
  const LIMITS = Object.freeze({sourceBytes: Importer.LIMITS.sourceBytes, timeoutMs: 120000,
    runRecords: Importer.LIMITS.runRecords, pageRecords: Importer.LIMITS.pageRecords,
    maxAgeMs: 7 * 86400000, backupAgeMs: 14 * 86400000, futureSkewMs: 86400000,
    revisionBytes: 65536, primaryIdleMs: 10000});
  const RECEIPT_FIELDS = ['schemaVersion', 'sourceId', 'sourceUrl', 'sourceSha256',
    'sourceBytes', 'updatedAt', 'checkedAt', 'ruleCount', 'lines', 'excludedRows',
    'policy', 'rejections'];
  const ROW_CODES = ['INVALID_DNS_HOSTNAME', 'NON_HOST_SYNTAX', 'IP_OR_PUBLIC_SUFFIX'];
  const ENVELOPE_FIELDS = ['schemaVersion', 'providerKey', 'datasetVersion', 'generatedAt',
    'sourceRevisions', 'ruleCount', 'artifactByteCount', 'artifactSha256', 'routeTableVersion'];

  function error(code) { return Object.assign(new Error(code), {code}); }
  function exact(value, fields) {
    return value && typeof value === 'object' && !Array.isArray(value) &&
      Object.keys(value).length === fields.length && fields.every(key =>
        Object.prototype.hasOwnProperty.call(value, key));
  }
  function hash(value) { return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value); }
  function timestamp(value) {
    return typeof value === 'string' && Number.isFinite(Date.parse(value)) &&
      new Date(Date.parse(value)).toISOString() === value;
  }
  // Only these fixed labels may leave the updater. No response text or URL.
  function problem(code) {
    if (code === 'ANTIFILTER_CAPACITY_EXCEEDED') return 'CAPACITY';
    if (code === 'ANTIFILTER_BACKUP_OLDER' || code === 'ANTIFILTER_PRIMARY_OLDER') return 'OLDER';
    if (code === 'ANTIFILTER_STALE') return 'STALE';
    if (code === 'ANTIFILTER_BACKUP_FAILED') return 'BACKUP_FAILED';
    if (code === 'ANTIFILTER_BACKUP_DISABLED') return 'BACKUP_DISABLED';
    return null;
  }
  function rulistRevision(url) {
    if (typeof url !== 'string' || !url.startsWith(RULIST_BASE) || !url.endsWith(RULIST_FILE)) return null;
    const sha = url.slice(RULIST_BASE.length, -RULIST_FILE.length);
    return /^[a-f0-9]{40}$/.test(sha) ? sha : null;
  }
  function datasetVersion(source) {
    return source.sourceId === RULIST_ID ? 'rulist-' + rulistRevision(source.sourceUrl) :
      `source-${source.updatedAt.replace(/\D/g, '')}-${source.sourceSha256}`;
  }
  function validateReceipt(value) {
    if (!exact(value, RECEIPT_FIELDS) || value.schemaVersion !== 1 ||
        !(value.sourceId === SOURCE_ID && value.sourceUrl === SOURCE_URL ||
          value.sourceId === RULIST_ID && rulistRevision(value.sourceUrl)) ||
        !hash(value.sourceSha256) || !timestamp(value.updatedAt) ||
        !timestamp(value.checkedAt) || !Number.isSafeInteger(value.sourceBytes) ||
        value.sourceBytes < 1 || value.sourceBytes > LIMITS.sourceBytes ||
        !Number.isSafeInteger(value.ruleCount) || value.ruleCount > Dataset.LIMITS.MAX_COMPACT_RULES ||
        value.ruleCount < Policy.QUARANTINE.minimumRules ||
        !Number.isSafeInteger(value.lines) || value.lines > Importer.LIMITS.lines ||
        !Number.isSafeInteger(value.excludedRows) || value.excludedRows < 0 ||
        value.ruleCount + value.excludedRows > value.lines ||
        !['STRICT', 'QUARANTINE_INVALID_V1'].includes(value.policy) ||
        !exact(value.rejections, ROW_CODES) || ROW_CODES.some(key =>
          !Number.isSafeInteger(value.rejections[key]) || value.rejections[key] < 0) ||
        ROW_CODES.reduce((n, key) => n + value.rejections[key], 0) !== value.excludedRows ||
        Date.parse(value.updatedAt) > Date.parse(value.checkedAt) + LIMITS.futureSkewMs) {
      throw error('ANTIFILTER_RECEIPT_INVALID');
    }
    const assessment = Policy.assess({lines: value.lines, ruleCount: value.ruleCount,
      rejectedLines: value.excludedRows}, value.policy);
    if (!assessment.accepted) throw error('ANTIFILTER_QUALITY_REJECTED');
    return Object.freeze(Object.assign({}, value,
      {rejections: Object.freeze(Object.assign({}, value.rejections))}));
  }
  function validateBinding(envelope, receipt) {
    const source = validateReceipt(receipt);
    if (!exact(envelope, ENVELOPE_FIELDS) || envelope.schemaVersion !== 2 ||
        envelope.providerKey !== 'antifilter' || envelope.routeTableVersion !== 1 ||
        !Number.isSafeInteger(envelope.artifactByteCount) || envelope.artifactByteCount < 1 ||
        envelope.artifactByteCount > Dataset.LIMITS.MAX_COMPACT_BYTES ||
        envelope.datasetVersion !== datasetVersion(source) ||
        envelope.ruleCount !== source.ruleCount || envelope.generatedAt !== source.updatedAt ||
        !Array.isArray(envelope.sourceRevisions) || envelope.sourceRevisions.length !== 1 ||
        !exact(envelope.sourceRevisions[0], ['sourceId', 'revision']) ||
        envelope.sourceRevisions[0].sourceId !== source.sourceId ||
        envelope.sourceRevisions[0].revision !== `sha256=${source.sourceSha256}` ||
        !hash(envelope.artifactSha256)) throw error('ANTIFILTER_RECEIPT_MISMATCH');
    return source;
  }
  function checkContinuity(candidate, previous) {
    const next = validateBinding(candidate.envelope, candidate.receipt);
    if (!previous) return;
    const old = validateBinding(previous.envelope, previous.receipt);
    if (next.checkedAt < old.checkedAt || next.updatedAt < old.updatedAt) {
      throw error('ANTIFILTER_ROLLBACK_REJECTED');
    }
    if ((next.updatedAt === old.updatedAt && next.sourceSha256 !== old.sourceSha256) ||
        (next.sourceSha256 === old.sourceSha256 && (next.updatedAt !== old.updatedAt ||
          candidate.envelope.artifactSha256 !== previous.envelope.artifactSha256))) {
      throw error('ANTIFILTER_SOURCE_CONFLICT');
    }
    if (next.ruleCount / old.ruleCount < Policy.QUARANTINE.minimumRetainedRatio) {
      throw error('ANTIFILTER_RULE_LOSS');
    }
  }
  async function sha256Bytes(bytes) {
    const digest = await root.crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, '0')).join('');
  }
  async function verifyCandidate(candidate, sha256 = sha256Bytes) {
    const receipt = validateBinding(candidate && candidate.envelope, candidate && candidate.receipt);
    if (!(candidate.artifactBytes instanceof Uint8Array) ||
        candidate.artifactBytes.length > Dataset.LIMITS.MAX_COMPACT_BYTES) {
      throw error('ANTIFILTER_ARTIFACT_INVALID');
    }
    const artifactBytes = candidate.artifactBytes.slice();
    const verification = await Dataset.verifyProviderDataset({envelope: candidate.envelope,
      artifactBytes, sha256, trust: Dataset.TRUST.REMOTE_HTTPS_VALIDATED});
    if (!verification.ok) throw error('ANTIFILTER_ARTIFACT_INVALID');
    // This channel authenticates transport only; it never asserts an author signature.
    return {candidate: {envelope: verification.dataset.envelope, artifactBytes, receipt}, verification};
  }

  // Chromium's immutable raw-artifact store holds this data document, not a
  // downloaded PAC. Reverification binds all bytes and the receipt on every cook.
  function serializeCandidate(verified) {
    if (!verified || !verified.verification || !verified.verification.ok) {
      throw error('ANTIFILTER_ARTIFACT_INVALID');
    }
    const {envelope, receipt, artifactBytes} = verified.candidate;
    validateBinding(envelope, receipt);
    return JSON.stringify({envelope, receipt,
      artifact: new TextDecoder('utf-8', {fatal: true}).decode(artifactBytes)});
  }
  async function deserializeCandidate(text, sha256 = sha256Bytes) {
    // Escaping a JSON artifact can at most double its bytes, plus fixed metadata.
    if (typeof text !== 'string' || text.length > 2 * Dataset.LIMITS.MAX_COMPACT_BYTES + 8192) {
      throw error('ANTIFILTER_ARTIFACT_INVALID');
    }
    let value;
    try { value = JSON.parse(text); } catch (_error) { throw error('ANTIFILTER_ARTIFACT_INVALID'); }
    if (!exact(value, ['envelope', 'receipt', 'artifact']) || typeof value.artifact !== 'string' ||
        value.artifact.length > Dataset.LIMITS.MAX_COMPACT_BYTES) {
      throw error('ANTIFILTER_ARTIFACT_INVALID');
    }
    return verifyCandidate({envelope: value.envelope, receipt: value.receipt,
      artifactBytes: new TextEncoder().encode(value.artifact)}, sha256);
  }

  function createUpdater(options = {}) {
    const fetchImpl = options.fetchImpl || root.fetch.bind(root);
    const sha256 = options.sha256 || sha256Bytes;
    const importStream = options.importStream || Importer.importStream;
    const now = options.now || Date.now;
    const store = options.store;
    const timeoutMs = options.timeoutMs === undefined ? LIMITS.timeoutMs : options.timeoutMs;
    if (!store || typeof store.begin !== 'function' || !Number.isSafeInteger(timeoutMs) ||
        timeoutMs < 1 || timeoutMs > LIMITS.timeoutMs) throw error('ANTIFILTER_UPDATER_INVALID');

    async function fetchAndStage({mode = 'STRICT', signal, force = false,
      useRulistFallback = false} = {}, checkOnly = false) {
      if (!['STRICT', 'QUARANTINE_INVALID_V1'].includes(mode)) {
        return {ok: false, code: 'ANTIFILTER_POLICY_INVALID'};
      }
      let controller = new root.AbortController();
      let reason;
      let rejectAbort;
      let reader;
      let response;
      let session;
      const aborted = new Promise((resolve, reject) => { rejectAbort = reject; });
      // Handle a pre-aborted signal without an unhandled rejection.
      aborted.catch(() => {});
      const abort = code => {
        if (reason) return;
        reason = code;
        controller.abort();
        if (reader) Promise.resolve(reader.cancel()).catch(() => {});
        rejectAbort(error(code));
      };
      const externalAbort = () => abort('ANTIFILTER_CANCELLED');
      if (signal) signal.addEventListener('abort', externalAbort, {once: true});
      if (signal && signal.aborted) externalAbort();
      const timer = setTimeout(() => abort('ANTIFILTER_TIMEOUT'), timeoutMs);
      const wait = promise => Promise.race([promise, aborted]);
      const check = () => { if (reason) throw error(reason); };
      let backup = false;
      const allowed = useRulistFallback === true;
      const network = async operation => {
        let idle;
        try {
          const pending = operation();
          if (!allowed || backup) return await wait(pending);
          // Budget only time spent waiting for network bytes, never CPU or IDB.
          return await wait(Promise.race([pending, new Promise((resolve, reject) => {
            idle = setTimeout(() => reject(error('ANTIFILTER_FETCH_FAILED')),
                Math.min(LIMITS.primaryIdleMs, Math.floor(timeoutMs / 3)));
          })]));
        } catch (_failure) {
          check();
          throw error('ANTIFILTER_FETCH_FAILED');
        } finally {
          clearTimeout(idle);
        }
      };
      function releaseBody() {
        try {
          if (reader) Promise.resolve(reader.cancel()).catch(() => {});
          else if (response && response.body) Promise.resolve(response.body.cancel()).catch(() => {});
        } catch (_error) { /* Preserve the original outcome. */ }
        if (reader) {
          try { reader.releaseLock(); } catch (_error) { /* Already released. */ }
        }
        reader = null;
        response = null;
      }
      const header = name => response.headers && response.headers.get(name);
      async function confirmBackup() {
        if (backup && options.confirmRulist &&
            await wait(options.confirmRulist()) !== true) throw error('ANTIFILTER_BACKUP_DISABLED');
        check();
      }
      async function request(url, headers = {}, conditional = false) {
        await confirmBackup();
        response = await network(() => fetchImpl(url, {method: 'GET', redirect: 'manual',
          credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer',
          headers, signal: controller.signal}));
        check();
        if (!response || response.url !== url || response.redirected || response.type === 'opaqueredirect') {
          throw error('ANTIFILTER_URL_REJECTED');
        }
        if (response.status !== 200 && !(conditional && response.status === 304)) {
          const failure = error('ANTIFILTER_HTTP_REJECTED');
          if (Number.isInteger(response.status) && response.status >= 400 && response.status <= 599) {
            failure.httpStatus = response.status;
          }
          throw failure;
        }
      }
      async function readRevision() {
        // The raw list has no Last-Modified header. Pin the exact file revision
        // locally. Never accept a URL supplied by metadata or an RPC caller.
        await request(RULIST_HEAD);
        if (Number(header('content-length')) > LIMITS.revisionBytes || !response.body) {
          throw error('ANTIFILTER_REVISION_INVALID');
        }
        const buffer = new Uint8Array(LIMITS.revisionBytes);
        let size = 0;
        reader = response.body.getReader();
        while (true) {
          const part = await network(() => reader.read());
          if (part.done) break;
          if (!(part.value instanceof Uint8Array) || size + part.value.byteLength > buffer.length) {
            throw error('ANTIFILTER_REVISION_INVALID');
          }
          buffer.set(part.value, size);
          size += part.value.byteLength;
        }
        releaseBody();
        const items = JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(buffer.subarray(0, size)));
        const item = Array.isArray(items) && items.length === 1 && items[0];
        const stamp = item && item.commit && item.commit.committer && item.commit.committer.date;
        const modifiedMs = Date.parse(stamp);
        if (!item || typeof item.sha !== 'string' || !/^[a-f0-9]{40}$/.test(item.sha) ||
            !Number.isFinite(modifiedMs) || new Date(modifiedMs).toISOString().replace('.000Z', 'Z') !== stamp) {
          throw error('ANTIFILTER_REVISION_INVALID');
        }
        return {url: RULIST_BASE + item.sha + RULIST_FILE, modifiedMs};
      }
      async function reuse(floor) {
        let cached;
        try {
          // The candidate store verifies bytes, digest, schema and the entire floor.
          cached = await wait(store.loadCandidate());
        } catch (_error) {
          check();
        }
        if (!cached || !cached.verification.ok ||
            JSON.stringify(cached.candidate.envelope) !== JSON.stringify(floor.envelope) ||
            JSON.stringify(cached.candidate.receipt) !== JSON.stringify(floor.receipt)) return null;
        const receipt = floor.receipt;
        const result = {ok: true, notModified: true, fallback: backup,
          sourceUpdatedAt: Date.parse(receipt.updatedAt)};
        if (checkOnly) return result;
        return Object.assign(result, {status: 'PREPARED_INACTIVE', activationEligible: false,
          receipt, artifactSha256: floor.envelope.artifactSha256, unchanged: true, cached});
      }
      async function prepare() {
        const floor = session.floor;
        const sourceId = backup ? RULIST_ID : SOURCE_ID;
        const maxAge = backup ? LIMITS.backupAgeMs : LIMITS.maxAgeMs;
        const old = floor && floor.receipt.sourceId === sourceId && floor.receipt.policy === mode &&
          !force ? validateBinding(floor.envelope, floor.receipt) : null;
        const date = old && Date.parse(old.updatedAt);
        const conditional = old && now() >= Date.parse(old.checkedAt) &&
          now() - date <= maxAge && date <= now();
        let sourceUrl = SOURCE_URL;
        let modifiedMs;
        if (backup) {
          const revision = await readRevision();
          sourceUrl = revision.url;
          modifiedMs = revision.modifiedMs;
        } else {
          await request(sourceUrl, conditional ?
            {'If-Modified-Since': new Date(date).toUTCString()} : {}, Boolean(conditional));
          if (response.status === 304) {
            const stamp = header('last-modified');
            releaseBody();
            const cached = (!stamp || Date.parse(stamp) === date) && now() - date <= maxAge &&
              await reuse(floor);
            if (cached) return {result: cached};
            // Missing, corrupt or unbound cache. Only one unconditional retry.
            await request(sourceUrl);
          }
          modifiedMs = Date.parse(header('last-modified'));
        }
        const checkedMs = now();
        if (!Number.isSafeInteger(checkedMs) || !Number.isFinite(modifiedMs) ||
            modifiedMs > checkedMs + LIMITS.futureSkewMs) throw error('ANTIFILTER_DATE_REJECTED');
        if (checkedMs - modifiedMs > maxAge) throw error('ANTIFILTER_STALE');
        if (backup) {
          if (floor && modifiedMs < Date.parse(floor.receipt.updatedAt)) throw error('ANTIFILTER_BACKUP_OLDER');
          if (conditional && old.sourceUrl === sourceUrl && date === modifiedMs) {
            const cached = await reuse(floor);
            if (cached) return {result: cached};
          }
          await request(sourceUrl);
        }
        const length = header('content-length');
        if (length !== null && length !== undefined) {
          if (!/^\d+$/.test(length) || !Number.isSafeInteger(Number(length)) || Number(length) < 1) {
            throw error('ANTIFILTER_SIZE_REJECTED');
          }
          if (Number(length) > LIMITS.sourceBytes) throw error('ANTIFILTER_CAPACITY_EXCEEDED');
        }
        if (floor && modifiedMs < Date.parse(floor.receipt.updatedAt)) {
          if (backup) throw error('ANTIFILTER_BACKUP_OLDER');
          if (floor.receipt.sourceId === RULIST_ID) throw error('ANTIFILTER_PRIMARY_OLDER');
          throw error('ANTIFILTER_ROLLBACK_REJECTED');
        }
        if (!response.body || typeof response.body.getReader !== 'function') {
          throw error('ANTIFILTER_STREAM_REQUIRED');
        }
        reader = response.body.getReader();
        let sourceBytes = 0;
        let sourceSha256;
        // WebCrypto has no streaming SHA256. One capped byte buffer avoids
        // retained text/chunk arrays. Hash and release it before sorting merges.
        let hashInput = new Uint8Array(LIMITS.sourceBytes);
        async function* chunks() {
          try {
            while (true) {
              const part = await network(() => reader.read());
              check();
              if (part.done) break;
              if (!(part.value instanceof Uint8Array)) throw error('ANTIFILTER_SIZE_REJECTED');
              if (sourceBytes + part.value.byteLength > LIMITS.sourceBytes) {
                throw error('ANTIFILTER_CAPACITY_EXCEEDED');
              }
              hashInput.set(part.value, sourceBytes);
              sourceBytes += part.value.byteLength;
              yield part.value;
            }
            if (!sourceBytes || (length && !header('content-encoding') &&
                sourceBytes !== Number(length))) throw error('ANTIFILTER_SIZE_REJECTED');
            sourceSha256 = await wait(sha256(hashInput.subarray(0, sourceBytes)));
          } finally { hashInput = null; }
        }
        const imported = await importStream(chunks(), session, {mode,
          previousRules: session.floor ? session.floor.receipt.ruleCount : undefined,
          signal: controller.signal});
        check();
        if (!imported.payload || !imported.assessment.accepted) {
          throw error('ANTIFILTER_QUALITY_REJECTED');
        }
        const receipt = validateReceipt({schemaVersion: 1, sourceId,
          sourceUrl, sourceSha256, sourceBytes,
          updatedAt: new Date(modifiedMs).toISOString(), checkedAt: new Date(checkedMs).toISOString(),
          ruleCount: imported.stats.ruleCount, lines: imported.stats.lines,
          excludedRows: imported.stats.rejectedLines, policy: mode,
          rejections: Object.fromEntries(ROW_CODES.map(key => [key, imported.stats.rejected[key] || 0]))});
        const artifactBytes = new TextEncoder().encode(JSON.stringify(imported.payload));
        const artifactSha256 = await wait(sha256(artifactBytes));
        const envelope = {schemaVersion: 2, providerKey: 'antifilter',
          datasetVersion: datasetVersion(receipt),
          generatedAt: receipt.updatedAt, sourceRevisions: [{sourceId,
            revision: `sha256=${sourceSha256}`}], ruleCount: receipt.ruleCount,
          artifactByteCount: artifactBytes.byteLength, artifactSha256, routeTableVersion: 1};
        const candidate = {envelope, artifactBytes, receipt};
        checkContinuity(candidate, session.floor);
        check();
        return {candidate};
      }
      try {
        check();
        session = await store.begin();
        check();
        let prepared;
        try {
          prepared = await prepare();
        } catch (failure) {
          check();
          const unavailable = failure.code === 'ANTIFILTER_FETCH_FAILED' ||
            failure.code === 'ANTIFILTER_STALE' ||
            failure.code === 'ANTIFILTER_HTTP_REJECTED' && Number.isInteger(failure.httpStatus);
          if (!allowed || !unavailable) throw failure;
          controller.abort();
          releaseBody();
          controller = new root.AbortController();
          backup = true;
          prepared = await prepare();
        }
        await confirmBackup();
        if (prepared.result) return prepared.result;
        const {candidate} = prepared;
        const {receipt, envelope: {artifactSha256}} = candidate;
        if (checkOnly) return {ok: true, fallback: backup, sourceUpdatedAt: Date.parse(receipt.updatedAt)};
        const result = await session.stage(candidate, controller.signal);
        return {ok: true, status: 'PREPARED_INACTIVE', activationEligible: false,
          receipt, artifactSha256, fallback: backup, unchanged: result.unchanged};
      } catch (failure) {
        const limited = failure && ['ARTIFACT_TOO_LARGE', 'TOO_MANY_RULES', 'TOO_MANY_LINES',
          'SOURCE_TOO_LARGE'].includes(failure.code);
        const backupFailure = backup && !['ANTIFILTER_BACKUP_OLDER', 'ANTIFILTER_STALE',
          'ANTIFILTER_BACKUP_DISABLED', 'ANTIFILTER_CAPACITY_EXCEEDED',
          'ANTIFILTER_CANCELLED', 'ANTIFILTER_TIMEOUT'].includes(failure && failure.code);
        const code = reason || (limited && 'ANTIFILTER_CAPACITY_EXCEEDED') ||
          (backupFailure && 'ANTIFILTER_BACKUP_FAILED') ||
          (failure && /^ANTIFILTER_[A-Z_]+$/.test(failure.code) && failure.code) ||
          'ANTIFILTER_PREPARATION_FAILED';
        const rejection = {ok: false, status: 'REJECTED', code};
        if (code === 'ANTIFILTER_HTTP_REJECTED' && Number.isInteger(failure.httpStatus) &&
            failure.httpStatus >= 400 && failure.httpStatus <= 599) rejection.httpStatus = failure.httpStatus;
        return rejection;
      } finally {
        clearTimeout(timer);
        if (signal) signal.removeEventListener('abort', externalAbort);
        controller.abort();
        releaseBody();
        if (session) {
          try { await session.release(); }
          catch (_error) { /* Next lease claim clears scratch after context/storage recovery. */ }
        }
      }
    }
    return Object.freeze({fetchAndStage: (options) => fetchAndStage(options),
      check: (options) => fetchAndStage(options, true)});
  }
  return Object.freeze({SOURCE_ID, SOURCE_URL, RULIST_ID, RULIST_HEAD, rulistRevision,
    LIMITS, problem, validateReceipt, validateBinding,
    checkContinuity, sha256Bytes, verifyCandidate, serializeCandidate, deserializeCandidate, createUpdater});
});
