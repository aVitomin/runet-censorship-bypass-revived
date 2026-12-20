'use strict';

(function(exports) {

  const storageArea = chrome.storage.local;

  function rejectIfLastError(reject) {

    const error = chrome.runtime.lastError;
    if (!error) {
      return false;
    }
    reject(new Error(error.message));
    return true;

  }

  function get(keysOrDefaults) {

    return new Promise((resolve, reject) => {
      storageArea.get(keysOrDefaults === undefined ? null : keysOrDefaults, (items) => {
        if (rejectIfLastError(reject)) {
          return;
        }
        resolve(items);
      });
    });

  }

  function isQuotaError(error) {

    return Boolean(error && (error.name === 'QuotaExceededError' ||
      /\bQUOTA_BYTES\b|\bquota (?:has been )?exceeded\b|\bexceeded (?:the )?quota\b/i.test(error.message)));

  }

  function writeFailure(stage, reason) {

    const error = new Error(reason === 'quota' ?
      'Extension storage has insufficient space for this change.' :
      'Could not write the configuration to extension storage.');
    error.code = 'RULE_STORAGE_FAILED';
    error.details = {stage, reason};
    return error;

  }

  function getBytesInUse(keys) {

    return new Promise((resolve) => {
      storageArea.getBytesInUse(keys, (bytes) =>
        resolve(chrome.runtime.lastError ? null : bytes));
    }).catch(() => null);

  }

  async function checkCapacity(values, stage) {

    const quota = storageArea.QUOTA_BYTES;
    if (!Number.isSafeInteger(quota) || quota <= 0 ||
        typeof storageArea.getBytesInUse !== 'function') return;
    const keys = Object.keys(values);
    const encoder = new TextEncoder();
    const size = keys.reduce((sum, key) =>
      sum + encoder.encode(key).byteLength +
      encoder.encode(JSON.stringify(values[key])).byteLength, 0);
    const [used, replaced] = await Promise.all([getBytesInUse(null), getBytesInUse(keys)]);
    if (!Number.isSafeInteger(used) || !Number.isSafeInteger(replaced)) return;
    const growth = size - replaced;
    if (growth > 0 && used + growth > quota) throw writeFailure(stage, 'quota');

  }

  async function set(values, {stage = null, preflight = false} = {}) {

    if (preflight) await checkCapacity(values, stage);
    try {
      await new Promise((resolve, reject) => {
        storageArea.set(values, () => {
          if (!rejectIfLastError(reject)) resolve();
        });
      });
    } catch (error) {
      throw writeFailure(stage, isQuotaError(error) ? 'quota' : 'write');
    }

  }

  function remove(keys) {

    return new Promise((resolve, reject) => {
      storageArea.remove(keys, () => {
        if (rejectIfLastError(reject)) {
          return;
        }
        resolve();
      });
    });

  }

  function clear() {

    return new Promise((resolve, reject) => {
      storageArea.clear(() => {
        if (rejectIfLastError(reject)) {
          return;
        }
        resolve();
      });
    });

  }

  const store = exports.rcbRuleStore.wrap({get, set, remove, clear}, {family: 'chromium'});
  exports.mv3Storage = Object.freeze(Object.assign({}, store, {isQuotaError, writeFailure}));

})(self);
