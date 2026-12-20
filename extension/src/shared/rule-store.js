'use strict';

(function(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.rcbRuleStore = api;
})(globalThis, function() {
  const DATABASE = 'rcbPersonalRuleBlocks';
  const STORE = 'blocks';
  const VERSION = 1;
  const MARKER = '$rcbRuleBlocks';
  const ROWS_PER_BLOCK = 4096;
  const MIN_ROWS = 2048;
  const MIN_BYTES = 64 * 1024;
  const HASH = /^[a-f0-9]{64}$/;
  const CONFIG = 'firefoxMv3ProductRoutingConfig';
  const COMMIT = 'firefoxMv3SettingsCommit';
  const MUTATION = 'firefoxMv3SettingsMutation';
  const FAILURE = 'RULE_STORAGE_FAILED';
  const LEGACY_FIELDS = new Set(['pattern', 'host', 'domain', 'enabled', 'action', 'note', 'comment']);
  const has = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
  const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
  const string = (value) => typeof value === 'string';
  // A configuration can own 128 separate lists. Bound the total inline cost
  // of their contents to 512 KiB per snapshot even when no single list is large.
  const groupDomain = (value) => string(value);

  function failure() {
    return Object.assign(new Error(FAILURE), {code: FAILURE});
  }

  function legacyRow(value) {
    if (string(value)) return true;
    if (!object(value) || !(
      has(value, 'pattern') && string(value.pattern) ||
      has(value, 'host') && string(value.host) ||
      has(value, 'domain') && string(value.domain)
    )) return false;
    for (const key of Object.keys(value)) {
      if (!LEGACY_FIELDS.has(key) || (key === 'enabled' ? typeof value[key] !== 'boolean' : !string(value[key]))) {
        return false;
      }
    }
    return true;
  }

  function assignmentRow(value) {
    return object(value) && Object.keys(value).length === 2 &&
      has(value, 'pattern') && has(value, 'profileId') &&
      string(value.pattern) && string(value.profileId);
  }

  function validRows(values, row) {
    if (!Array.isArray(values) || Object.keys(values).length !== values.length) return false;
    for (let i = 0; i < values.length; i++) {
      if (!has(values, i) || !row(values[i])) return false;
    }
    return true;
  }

  function policy(prefix) {
    return [
      [[...prefix, 'rulePolicy', 'assignments'], assignmentRow],
      [[...prefix, 'rulePolicy', 'groups', null, 'domains'], groupDomain],
    ];
  }

  function chromium(prefix) {
    return [
      ...['exceptions', 'rules', 'whitelist'].map((key) => [[...prefix, key], legacyRow]),
      ...policy(prefix),
    ];
  }

  function firefox(prefix) {
    return [
      ...['direct', 'proxy', 'whitelist'].map((key) => [[...prefix, 'rules', key], string]),
      ...policy(prefix),
    ];
  }

  const paths = {
    chromium: {
      mv3State: chromium(['pacMods']),
      mv3EffectiveConfigurations: chromium(['records', null, 'config', 'pacMods']),
    },
    firefox: {
      [CONFIG]: firefox(['routingConfig']),
      [COMMIT]: firefox(['settings']),
      // The settings mutation journal holds revision/tuple metadata only.
      [MUTATION]: [],
      firefoxMv3EffectiveConfigurations: [
        ...firefox(['records', null, CONFIG, 'routingConfig']),
        ...firefox(['records', null, COMMIT, 'settings']),
      ],
      firefoxMv3DatasetPromotionJournal: [
        ...firefox(['oldConfig', 'routingConfig']),
        ...firefox(['newConfig', 'routingConfig']),
      ],
    },
  };

  function updatePath(value, path, visit, depth = 0) {
    if (depth === path.length) return visit(value);
    const key = path[depth];
    if (key === null) {
      if (!Array.isArray(value)) return value;
      let next = value;
      value.forEach((entry, index) => {
        const updated = updatePath(entry, path, visit, depth + 1);
        if (updated === entry) return;
        if (next === value) next = value.slice();
        next[index] = updated;
      });
      return next;
    }
    if (!object(value) || !has(value, key)) return value;
    const updated = updatePath(value[key], path, visit, depth + 1);
    return updated === value[key] ? value : {...value, [key]: updated};
  }

  function references(value) {
    return object(value) && has(value, MARKER);
  }

  function validateReference(value) {
    if (value[MARKER] !== VERSION || Object.keys(value).length !== 4 ||
        !Number.isSafeInteger(value.length) || value.length < 1 ||
        !validRows(value.hashes, (hash) => string(hash) && HASH.test(hash)) ||
        value.hashes.length !== Math.ceil(value.length / ROWS_PER_BLOCK) ||
        !string(value.digest) || !HASH.test(value.digest)) {
      throw failure();
    }
  }

  function transact(db, mode, operation) {
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE, mode);
      transaction.onabort = () => reject(failure());
      transaction.oncomplete = resolve;
      try {
        operation(transaction.objectStore(STORE), transaction);
      } catch (error) {
        transaction.abort();
      }
    });
  }

  function wrap(raw, {family, indexedDB = globalThis.indexedDB, crypto = globalThis.crypto}) {
    if (!has(paths, family)) throw failure();
    const registry = Object.entries(paths[family]);
    const ownedKeys = registry.map(([key]) => key);
    const canStore = Boolean(indexedDB && typeof indexedDB.open === 'function' &&
      crypto && crypto.subtle && typeof crypto.subtle.digest === 'function');
    const encoder = canStore ? new TextEncoder() : null;
    let queue = Promise.resolve();
    let connection;
    let knownPins = new Map();
    let sweepPending = false;
    let lastVerified = new Map();

    function enqueue(operation) {
      const result = queue.then(operation);
      queue = result.catch(() => {});
      return result;
    }

    async function digest(text) {
      const hash = await crypto.subtle.digest('SHA-256', encoder.encode(text));
      return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('');
    }

    function manifestDigest(length, hashes) {
      return digest(JSON.stringify([length, hashes]));
    }

    async function openDB() {
      if (!canStore) throw failure();
      if (!connection) {
        connection = new Promise((resolve, reject) => {
          const request = indexedDB.open(DATABASE, VERSION);
          let blocked = false;
          request.onupgradeneeded = () => request.result.createObjectStore(STORE);
          request.onerror = () => reject(failure());
          request.onblocked = () => {
            blocked = true;
            reject(failure());
          };
          request.onsuccess = () => {
            const db = request.result;
            if (blocked) {
              db.close();
              return;
            }
            db.onversionchange = () => {
              db.close();
              connection = undefined;
            };
            db.onclose = () => {
              connection = undefined;
            };
            resolve(db);
          };
        }).catch(() => {
          connection = undefined;
          throw failure();
        });
      }
      return connection;
    }

    function transform(items, visit) {
      let next = items;
      for (const [key, specs] of registry) {
        if (!has(items, key)) continue;
        let value = items[key];
        for (const [path, row] of specs) {
          value = updatePath(value, path, (entry) => visit(entry, row, key));
        }
        if (value === items[key]) continue;
        if (next === items) next = {...items};
        next[key] = value;
      }
      return next;
    }

    function inspect(items) {
      const refs = [];
      const pins = new Map(ownedKeys.map((key) => [key, []]));
      transform(items, (value, row, key) => {
        if (references(value)) {
          validateReference(value);
          refs.push({value, row});
          pins.get(key).push(value.digest);
        }
        return value;
      });
      return {refs, pins: new Map([...pins].map(([key, markers]) => [key, markers.join(',')]))};
    }

    async function readBlocks(db, hashes) {
      const texts = new Map();
      if (hashes.size) {
        await transact(db, 'readonly', (store) => {
          for (const hash of hashes) {
            const request = store.get(hash);
            request.onsuccess = () => texts.set(hash, request.result);
          }
        });
      }
      return texts;
    }

    async function verify(refs, sweeping = false) {
      const blocks = new Map();
      if (!refs.length) return blocks;
      const hashes = new Set();
      for (const {value} of refs) {
        for (const hash of value.hashes) hashes.add(hash);
      }
      const texts = await readBlocks(await openDB(), hashes);
      const verified = new Map();
      let reused = true;
      await Promise.all([...hashes].map(async (hash) => {
        const text = texts.get(hash);
        let entry = lastVerified.get(hash);
        // A hit still requires the current IndexedDB body to exist and match.
        if (!entry || entry.text !== text) {
          reused = false;
          if (!string(text) || await digest(text) !== hash) throw failure();
          entry = {text, rows: JSON.parse(text), validators: new Set()};
        }
        verified.set(hash, entry);
        blocks.set(hash, entry.rows);
      }));
      const manifests = new Map();
      for (const {value, row} of refs) {
        const key = JSON.stringify([value.length, value.hashes]);
        if (!manifests.has(key)) manifests.set(key, manifestDigest(value.length, value.hashes));
        if (await manifests.get(key) !== value.digest) throw failure();
        for (const [index, hash] of value.hashes.entries()) {
          const block = verified.get(hash);
          const length = Math.min(ROWS_PER_BLOCK, value.length - index * ROWS_PER_BLOCK);
          if (!block.validators.has(row)) {
            if (!validRows(block.rows, row)) throw failure();
            block.validators.add(row);
          }
          if (block.rows.length !== length) throw failure();
        }
      }
      // Reading just Saved or Effective must not evict the other half of
      // the last verified set. A sweep always drops unreferenced blocks.
      if (sweeping || !reused) lastVerified = verified;
      return blocks;
    }

    async function prepare(list, blocks, digests) {
      const hashes = [];
      for (let i = 0; i < list.length; i += ROWS_PER_BLOCK) {
        const text = JSON.stringify(list.slice(i, i + ROWS_PER_BLOCK));
        if (!digests.has(text)) digests.set(text, digest(text));
        hashes.push((async () => {
          const hash = await digests.get(text);
          if (blocks.has(hash) && blocks.get(hash) !== text) throw failure();
          blocks.set(hash, text);
          return hash;
        })());
      }
      const ordered = await Promise.all(hashes);
      return {
        [MARKER]: VERSION,
        length: list.length,
        hashes: ordered,
        digest: await manifestDigest(list.length, ordered),
      };
    }

    async function stage(blocks) {
      if (!blocks.size) return;
      const db = await openDB();
      const added = new Set();
      await transact(db, 'readwrite', (store, transaction) => {
        for (const [hash, text] of blocks) {
          const request = store.get(hash);
          request.onsuccess = () => {
            if (request.result === text) return;
            if (request.result !== undefined) {
              transaction.abort();
              return;
            }
            store.add(text, hash);
            added.add(hash);
          };
        }
      });
      // A raw state write may publish references only after the committed bodies
      // read back byte-for-byte. Existing blocks were compared in the transaction.
      const persisted = await readBlocks(db, added);
      for (const hash of added) {
        if (persisted.get(hash) !== blocks.get(hash)) throw failure();
      }
    }

    async function encode(items) {
      const replacements = new Map();
      const blocks = new Map();
      const digests = new Map();
      transform(items, (value, row) => {
        if (references(value)) throw failure();
        if (!canStore) return value;
        const existing = replacements.get(value);
        if (existing && existing.validators.has(row) || !validRows(value, row)) return value;
        if (existing) existing.validators.add(row);
        else {
          const threshold = row === groupDomain ? 4096 : MIN_BYTES;
          if (value.length >= MIN_ROWS || encoder.encode(JSON.stringify(value)).length >= threshold) {
            replacements.set(value, {validators: new Set([row])});
          }
        }
        return value;
      });
      // Only byte-identical verified blocks can reuse a digest. stage() still
      // checks their live contents or writes and reads back the missing body.
      if (replacements.size) {
        for (const [hash, entry] of lastVerified) digests.set(entry.text, hash);
      }
      await Promise.all([...replacements].map(async ([value, replacement]) => {
        replacement.marker = await prepare(value, blocks, digests);
      }));
      await stage(blocks);
      return transform(items, (value, row) => {
        const replacement = replacements.get(value);
        return replacement && replacement.validators.has(row) ? replacement.marker : value;
      });
    }

    async function decode(items) {
      const {refs} = inspect(items);
      if (!refs.length) return items;
      const blocks = await verify(refs);
      return transform(items, (value) => {
        if (!references(value)) return value;
        const rows = new Array(value.length);
        let index = 0;
        for (const hash of value.hashes) {
          for (const row of blocks.get(hash)) {
            rows[index++] = object(row) ? {...row} : row;
          }
        }
        return rows;
      });
    }

    async function existingDB() {
      if (!canStore) return false;
      if (connection) return true;
      if (typeof indexedDB.databases !== 'function') return false;
      return (await indexedDB.databases()).some(({name}) => name === DATABASE);
    }

    async function sweep(explicit = false) {
      const {refs, pins} = inspect(await raw.get(ownedKeys));
      const hasDatabase = connection || !refs.length && await existingDB();
      if (refs.length || hasDatabase || explicit && canStore && typeof indexedDB.databases !== 'function') {
        const live = await verify(refs, true);
        const db = await openDB();
        await transact(db, 'readwrite', (store) => {
          const request = store.getAllKeys();
          request.onsuccess = () => {
            for (const key of request.result) {
              if (!live.has(key)) store.delete(key);
            }
          };
        });
      }
      knownPins = pins;
      if (!refs.length) lastVerified = new Map();
      sweepPending = false;
    }

    async function afterMutation(keys, pins = new Map()) {
      if (!canStore || !keys.some((key) => ownedKeys.includes(key) &&
          (sweepPending || knownPins.get(key) !== (pins.get(key) || '')))) return;
      try {
        if (await existingDB()) await sweep();
        else {
          knownPins = new Map(ownedKeys.map((key) => [key, '']));
          sweepPending = false;
        }
      } catch (error) {
        // The raw operation committed. Retry cleanup separately; a failure here
        // must never look like a failed settings write to the caller.
        sweepPending = true;
      }
    }

    return Object.freeze({
      get(keys) {
        return enqueue(async () => {
          const items = await raw.get(keys);
          try {
            return await decode(items);
          } catch (error) {
            throw failure();
          }
        });
      },
      set(items, ...options) {
        return enqueue(async () => {
          const keys = Object.keys(items);
          if (sweepPending) await afterMutation(keys);
          let stored;
          let pins;
          try {
            stored = await encode(items);
            ({pins} = inspect(stored));
          } catch (error) {
            sweepPending = sweepPending || Boolean(connection);
            throw failure();
          }
          let result;
          try {
            result = await raw.set(stored, ...options);
          } catch (error) {
            sweepPending = sweepPending || Boolean(connection);
            throw error;
          }
          await afterMutation(keys, pins);
          return result;
        });
      },
      remove(keys) {
        return enqueue(async () => {
          const result = await raw.remove(keys);
          await afterMutation([].concat(keys));
          return result;
        });
      },
      clear() {
        return enqueue(async () => {
          const result = await raw.clear();
          await afterMutation(ownedKeys);
          return result;
        });
      },
      collect() {
        return enqueue(async () => {
          try {
            await sweep(true);
          } catch (error) {
            sweepPending = true;
            throw failure();
          }
        });
      },
    });
  }

  return Object.freeze({wrap});
});
