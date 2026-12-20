'use strict';
/* global require */

(function publishFirefoxActivationController(root, factory) {

  const datasetRuntime = typeof module === 'object' && module.exports ?
    require('./dataset-runtime') : root.rucbFirefoxDatasetRuntime;
  const offState = typeof module === 'object' && module.exports ?
    require('./off-state') : root.rucbFirefoxOffState;
  const proxyControl = typeof module === 'object' && module.exports ?
    require('./proxy-control') : root.rucbFirefoxProxyControl;
  const productConfig = typeof module === 'object' && module.exports ?
    require('./product-config') : root.rucbFirefoxProductConfig;
  const api = factory(datasetRuntime, offState, proxyControl, productConfig);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
    return;
  }
  root.rucbFirefoxActivationController = api;

})(typeof globalThis === 'object' ? globalThis : this,
    function(DatasetRuntime, OffState, ProxyControl, ProductConfig) {

      const PREPARED_KEYS = Object.freeze([
        'datasetIdentity',
        'datasetStore',
        'providerKey',
        'resolveCredentials',
        'routingBaseInputForRequest',
        'routingDescriptor',
      ]);
      const RECOVERY_KEYS = Object.freeze([
        'datasetStore',
        'resolveCredentials',
        'routingBaseInputForRequest',
        'routingDescriptor',
      ]);
      const RESULTS = Object.freeze({
        ACTIVE: 'ACTIVE',
        CONTROL_RETAINED: 'CONTROL_RETAINED',
        OFF: 'OFF',
        RECOVERED: 'RECOVERED',
        RESURFACED_FLOOR_RECONCILED: 'RESURFACED_FLOOR_RECONCILED',
      });
      const RECOVERY_STATUS = Object.freeze({
        ACTIVE: 'ACTIVE',
        BLOCKED_CONTROL_LOSS: 'BLOCKED_CONTROL_LOSS',
        BLOCKED_PRIVATE_ACCESS: 'BLOCKED_PRIVATE_ACCESS',
        FAILED: 'FAILED',
        INITIALIZING: 'INITIALIZING',
        OFF: 'OFF',
        OFF_RECONCILIATION_FAILED: 'OFF_RECONCILIATION_FAILED',
        RECOVERED: 'RECOVERED',
      });
      const ERRORS = Object.freeze({
        ACTIVATION_FAILED: 'ACTIVATION_FAILED',
        ACTIVATION_ALREADY_ACTIVE: 'ACTIVATION_ALREADY_ACTIVE',
        ACTIVATION_INTERRUPTED: 'ACTIVATION_INTERRUPTED',
        ACTIVATION_ROLLBACK_FAILED: 'ACTIVATION_ROLLBACK_FAILED',
        BOOT_NOT_READY: 'BOOT_NOT_READY',
        CONTROL_LOSS: 'CONTROL_LOSS',
        DATASET_IDENTITY_MISMATCH: 'DATASET_IDENTITY_MISMATCH',
        DATASET_INITIALIZATION_FAILED: 'DATASET_INITIALIZATION_FAILED',
        DATASET_NOT_READY: 'DATASET_NOT_READY',
        DURABLE_OFF_PERSIST_FAILED: 'DURABLE_OFF_PERSIST_FAILED',
        DURABLE_ON_PERSIST_FAILED: 'DURABLE_ON_PERSIST_FAILED',
        DURABLE_STATE_UNAVAILABLE: 'DURABLE_STATE_UNAVAILABLE',
        EPHEMERAL_CLEAR_FAILED: 'EPHEMERAL_CLEAR_FAILED',
        INVALID_CONTROLLER_DEPENDENCIES: 'INVALID_CONTROLLER_DEPENDENCIES',
        INVALID_PREPARED_ACTIVATION: 'INVALID_PREPARED_ACTIVATION',
        INVALID_RECOVERY_RESULT: 'INVALID_RECOVERY_RESULT',
        RECOVERY_FACTORY_FAILED: 'RECOVERY_FACTORY_FAILED',
        RECOVERY_FLOOR_MISMATCH: 'RECOVERY_FLOOR_MISMATCH',
        RECOVERY_UNAVAILABLE: 'RECOVERY_UNAVAILABLE',
        ROUTING_DESCRIPTOR_MISMATCH: 'ROUTING_DESCRIPTOR_MISMATCH',
      });
      const RECOVERY_FACTORY_ERROR_CODES = Object.freeze([
        'CREDENTIAL_CONFIG_DESCRIPTOR_MISMATCH',
        'CREDENTIAL_CONFIG_MALFORMED',
        'CREDENTIAL_CONFIG_VERSION_UNSUPPORTED',
        'DATASET_STORE_UNAVAILABLE',
        'PRODUCT_CONFIG_DATASET_MISMATCH',
        'PRODUCT_CONFIG_DESCRIPTOR_MISMATCH',
        'PRODUCT_CONFIG_HASH_MISMATCH',
        'PRODUCT_CONFIG_MALFORMED',
        'PRODUCT_CONFIG_MISSING',
        'PRODUCT_CONFIG_PROVIDER_MISMATCH',
        'PRODUCT_CONFIG_STORAGE_UNAVAILABLE',
        'PRODUCT_CONFIG_VERSION_UNSUPPORTED',
        'REQUIRED_CREDENTIAL_MISSING',
        'RULE_POLICY_INVALID',
        'RULE_PROFILE_REQUIRED',
        'ROUTING_CONFIG_TOO_LARGE',
        'EFFECTIVE_CONFIG_UNAVAILABLE',
      ]);

      function hasExactKeys(value, expected) {

        if (!value || typeof value !== 'object' || Array.isArray(value)) {
          return false;
        }
        const actual = Object.keys(value).sort();
        const required = [...expected].sort();
        return actual.length === required.length &&
          actual.every((key, index) => key === required[index]);

      }

      function errorResult(code, extras = null) {

        return Object.assign({ok: false, error: {code}}, extras || {});

      }

      function isSynchronousCallable(value) {

        return typeof value === 'function' &&
          Object.prototype.toString.call(value) !== '[object AsyncFunction]';

      }

      function recoveryFactoryErrorCode(error) {

        return error && RECOVERY_FACTORY_ERROR_CODES.includes(error.code) ?
          error.code : ERRORS.RECOVERY_FACTORY_FAILED;

      }

      function sameDatasetIdentity(leftValue, rightValue) {

        function identityFields(value) {

          return value && typeof value === 'object' ? {
            providerKey: value.providerKey,
            datasetVersion: value.datasetVersion,
            artifactSha256: value.artifactSha256,
          } : value;

        }
        const left = OffState.canonicalizeDatasetIdentity(
            identityFields(leftValue),
        );
        const right = OffState.canonicalizeDatasetIdentity(
            identityFields(rightValue),
        );
        return Boolean(left && right &&
          OffState.DATASET_IDENTITY_KEYS.every((key) =>
            left[key] === right[key]));

      }

      function sameRoutingDescriptor(leftValue, rightValue) {

        const left = OffState.canonicalizeRoutingDescriptor(leftValue);
        const right = OffState.canonicalizeRoutingDescriptor(rightValue);
        return Boolean(left && right &&
          OffState.ROUTING_DESCRIPTOR_KEYS.every((key) =>
            left[key] === right[key]));

      }

      function validatePreparedActivation(value) {

        try {
          const hasGuards = value &&
            typeof value.retainSnapshot === 'function' &&
            typeof value.checkSavedRevision === 'function';
          if (!hasExactKeys(value, hasGuards ?
            [...PREPARED_KEYS, 'retainSnapshot', 'checkSavedRevision'] : PREPARED_KEYS) ||
              (!DatasetRuntime.isManualIdentity(value.datasetIdentity) &&
                (!value.datasetStore || typeof value.datasetStore.loadVerifications !== 'function')) ||
              !isSynchronousCallable(value.routingBaseInputForRequest) ||
              !isSynchronousCallable(value.resolveCredentials)) {
            return null;
          }
          const datasetIdentity = OffState.canonicalizeDatasetIdentity(
              value.datasetIdentity,
          );
          const routingDescriptor = OffState.canonicalizeRoutingDescriptor(
              value.routingDescriptor,
          );
          if (!datasetIdentity || !routingDescriptor ||
              value.providerKey !== datasetIdentity.providerKey) {
            return null;
          }
          const prepared = {
            datasetIdentity: Object.freeze(datasetIdentity),
            datasetStore: value.datasetStore,
            providerKey: datasetIdentity.providerKey,
            resolveCredentials: value.resolveCredentials,
            routingBaseInputForRequest: value.routingBaseInputForRequest,
            routingDescriptor: Object.freeze(routingDescriptor),
          };
          if (hasGuards) {
            prepared.retainSnapshot = value.retainSnapshot;
            prepared.checkSavedRevision = value.checkSavedRevision;
          }
          return Object.freeze(prepared);
        } catch (_error) {
          return null;
        }

      }

      function validateRecoveryResult(value, datasetIdentity = null) {

        try {
          if (!hasExactKeys(value, RECOVERY_KEYS) ||
              (!DatasetRuntime.isManualIdentity(datasetIdentity) &&
                (!value.datasetStore || typeof value.datasetStore.loadVerifications !== 'function')) ||
              !isSynchronousCallable(value.routingBaseInputForRequest) ||
              !isSynchronousCallable(value.resolveCredentials)) {
            return null;
          }
          const routingDescriptor = OffState.canonicalizeRoutingDescriptor(
              value.routingDescriptor,
          );
          if (!routingDescriptor) {
            return null;
          }
          return Object.freeze({
            datasetStore: value.datasetStore,
            resolveCredentials: value.resolveCredentials,
            routingBaseInputForRequest: value.routingBaseInputForRequest,
            routingDescriptor: Object.freeze(routingDescriptor),
          });
        } catch (_error) {
          return null;
        }

      }

      function createController(options = {}) {

        const floorControl = options.proxyControl;
        const routingAdapter = options.routingAdapter;
        const proxyAuth = options.proxyAuth;
        const storageArea = options.storageArea;
        const createDatasetRuntime = options.createDatasetRuntime ||
          DatasetRuntime.createRuntime;
        const recoveryFactory = options.recoveryFactory;
        const afterFloorAcquired = options.afterFloorAcquired;
        const afterDurableOnPersisted = options.afterDurableOnPersisted;
        if (!floorControl ||
            typeof floorControl.acquireRandomFloor !== 'function' ||
            typeof floorControl.checkPrivateAccess !== 'function' ||
            typeof floorControl.clearFloor !== 'function' ||
            typeof floorControl.inspectOwnedFloor !== 'function' ||
            !routingAdapter ||
            typeof routingAdapter.clearAllAuthorizations !== 'function' ||
            !proxyAuth || typeof proxyAuth.clearAllAttempts !== 'function' ||
            !storageArea || typeof storageArea.get !== 'function' ||
            typeof storageArea.set !== 'function' ||
            typeof createDatasetRuntime !== 'function' ||
            (recoveryFactory !== undefined &&
              typeof recoveryFactory !== 'function') ||
            (afterFloorAcquired !== undefined &&
              typeof afterFloorAcquired !== 'function') ||
            (afterDurableOnPersisted !== undefined &&
              typeof afterDurableOnPersisted !== 'function')) {
          throw new TypeError(ERRORS.INVALID_CONTROLLER_DEPENDENCIES);
        }

        let activeSession = null;
        let durableState = null;
        let runtimeState = DatasetRuntime.STATES.INITIALIZING;
        let recoveryStatus = RECOVERY_STATUS.INITIALIZING;
        let failureCode = null;
        let operationQueue = Promise.resolve();
        let pendingControlLossState = null;
        let resurfacedReconciliationPending = false;
        let pendingFloor = null;

        function enqueue(operation) {

          const result = operationQueue.then(operation, operation);
          operationQueue = result.catch(() => {});
          return result;

        }

        function enqueuePublication(operation) {
          return enqueue(async () => {
            try {
              return await operation();
            } finally {
              pendingFloor = null;
            }
          });
        }

        function watchFloor(floorIdentity, alternateFloor = null) {
          pendingFloor = {
            floorIdentity,
            alternateFloor,
            lost: Boolean(pendingFloor && pendingFloor.lost),
          };
        }

        function matchesOwnedFloor(change, floorIdentity) {
          try {
            return Boolean(floorIdentity && ProxyControl.isExactOwnedFloor(change, floorIdentity));
          } catch (_error) {
            return false;
          }
        }

        async function readPrivateAccess() {
          try {
            return await floorControl.checkPrivateAccess();
          } catch (_error) {
            return null;
          }
        }

        async function readOwnedFloor(floorIdentity) {
          try {
            return await floorControl.inspectOwnedFloor(floorIdentity);
          } catch (_error) {
            return null;
          }
        }

        async function readFloorAccess(floorIdentity) {
          const owned = await readOwnedFloor(floorIdentity);
          // Private-access revocation has no proxy-settings change event.
          return {owned, privateAccess: await readPrivateAccess()};
        }

        function privateAccessError(access) {
          if (access && access.ok === true) return null;
          const error = access && access.error;
          return error && error.code === ProxyControl.ERRORS.PRIVATE_ACCESS_REQUIRED ?
            ProxyControl.ERRORS.PRIVATE_ACCESS_REQUIRED :
            ProxyControl.ERRORS.PRIVATE_ACCESS_CHECK_FAILED;
        }

        function floorAccessError({privateAccess, owned}) {
          if (pendingFloor && pendingFloor.lost) return ERRORS.CONTROL_LOSS;
          if (!owned || owned.ok !== true) {
            return (owned && owned.error && owned.error.code) ||
              ProxyControl.ERRORS.PROXY_READ_FAILED;
          }
          return privateAccessError(privateAccess);
        }

        function clearEphemeralState() {

          let cleared = true;
          try {
            routingAdapter.clearAllAuthorizations();
          } catch (_error) {
            cleared = false;
          }
          try {
            proxyAuth.clearAllAttempts();
          } catch (_error) {
            cleared = false;
          }
          return cleared;

        }

        function setUnavailable(code, status = RECOVERY_STATUS.FAILED) {

          activeSession = null;
          runtimeState = DatasetRuntime.STATES.FAILED;
          recoveryStatus = status;
          failureCode = code;

        }

        function setOff(state, status = RECOVERY_STATUS.OFF, code = null) {

          activeSession = null;
          durableState = state;
          runtimeState = DatasetRuntime.STATES.OFF;
          recoveryStatus = status;
          failureCode = code;

        }

        function publishSession(runtime, resolveCredentials, status) {

          pendingFloor = null;
          activeSession = Object.freeze({
            datasetRuntime: runtime,
            resolveCredentials,
          });
          runtimeState = DatasetRuntime.STATES.READY;
          recoveryStatus = status;
          failureCode = null;

        }

        function currentRuntimeState() {

          const session = activeSession;
          if (!session) {
            return runtimeState;
          }
          try {
            return session.datasetRuntime.getState() ===
              DatasetRuntime.STATES.READY ?
              DatasetRuntime.STATES.READY : DatasetRuntime.STATES.FAILED;
          } catch (_error) {
            return DatasetRuntime.STATES.FAILED;
          }

        }

        function routingInputForRequest(details) {

          const session = activeSession;
          if (!session || currentRuntimeState() !== DatasetRuntime.STATES.READY) {
            throw new TypeError('FIREFOX_ACTIVATION_SESSION_UNAVAILABLE');
          }
          return session.datasetRuntime.routingInputForRequest(details);

        }

        function antizapretSession() {
          return durableState && durableState.providerKey === 'antizapret-local' ? activeSession : null;
        }

        async function verifyAntizapretSession(session) {
          if (session !== antizapretSession() || !session) return false;
          try {
            const owned = await floorControl.inspectOwnedFloor(durableState.floorIdentity);
            return owned && owned.ok === true && session === antizapretSession();
          } catch (_error) {
            return false;
          }
        }

        function resolveCredentials(authRef) {

          const session = activeSession;
          if (!session || currentRuntimeState() !== DatasetRuntime.STATES.READY) {
            return null;
          }
          try {
            return session.resolveCredentials(authRef);
          } catch (_error) {
            return null;
          }

        }

        function credentialResolverForRequest() {

          const session = activeSession;
          return session && currentRuntimeState() === DatasetRuntime.STATES.READY ?
            session.resolveCredentials : () => null;

        }

        async function buildExactRuntime(input) {

          let runtime;
          try {
            runtime = createDatasetRuntime({
              protectionIntended: true,
              providerKey: input.providerKey,
              datasetIdentity: input.datasetIdentity,
              store: input.datasetStore,
              baseInputForRequest: input.routingBaseInputForRequest,
            });
          } catch (_error) {
            return errorResult(ERRORS.DATASET_INITIALIZATION_FAILED);
          }
          if (!runtime || typeof runtime.initialize !== 'function' ||
              typeof runtime.getState !== 'function' ||
              typeof runtime.routingInputForRequest !== 'function') {
            return errorResult(ERRORS.DATASET_INITIALIZATION_FAILED);
          }
          let initialized;
          try {
            initialized = await runtime.initialize();
          } catch (_error) {
            return errorResult(ERRORS.DATASET_INITIALIZATION_FAILED);
          }
          if (!initialized ||
              initialized.state !== DatasetRuntime.STATES.READY ||
              runtime.getState() !== DatasetRuntime.STATES.READY) {
            return errorResult(
                initialized && initialized.failureCode ?
                  initialized.failureCode : ERRORS.DATASET_NOT_READY,
            );
          }
          if (!sameDatasetIdentity(initialized.selected, input.datasetIdentity)) {
            return errorResult(ERRORS.DATASET_IDENTITY_MISMATCH);
          }
          return {ok: true, runtime, selected: initialized.selected};

        }

        async function rollback(code) {

          activeSession = null;
          runtimeState = DatasetRuntime.STATES.INITIALIZING;
          clearEphemeralState();
          try {
            durableState = await OffState.writeOffState(
                storageArea,
                durableState && durableState.floorIdentity || null,
            );
          } catch (_error) {
            // The exact proxy-control Clear below makes the same durable OFF
            // transition before releasing the floor and may still recover it.
          }
          let cleared;
          try {
            cleared = await floorControl.clearFloor();
          } catch (_error) {
            cleared = null;
          }
          if (!cleared || cleared.ok !== true) {
            if (cleared && cleared.durableState) {
              durableState = cleared.durableState;
            }
            setUnavailable(ERRORS.ACTIVATION_ROLLBACK_FAILED);
            return errorResult(ERRORS.ACTIVATION_ROLLBACK_FAILED, {
              cause: {code},
              floorRetained: true,
            });
          }
          setOff(cleared.durableState || OffState.canonicalOffState());
          return errorResult(code, {
            rollback: {ok: true, status: cleared.status},
          });

        }

        async function persistOn(prepared, floorIdentity) {

          try {
            return await OffState.writeOnState(storageArea, {
              floorIdentity,
              providerKey: prepared.providerKey,
              datasetIdentity: prepared.datasetIdentity,
              routingDescriptor: prepared.routingDescriptor,
            });
          } catch (error) {
            const code = ProductConfig.isStorageQuotaError(error) ?
              ProductConfig.ERRORS.RULE_STORAGE_FAILED : ERRORS.DURABLE_ON_PERSIST_FAILED;
            throw Object.assign(new Error(code), {code});
          }

        }

        async function activatePreparedNow(input) {

          if (activeSession) {
            return errorResult(ERRORS.ACTIVATION_ALREADY_ACTIVE);
          }
          if (!durableState || durableState.intent !== OffState.OFF ||
              runtimeState !== DatasetRuntime.STATES.OFF) {
            return errorResult(ERRORS.BOOT_NOT_READY);
          }
          const prepared = validatePreparedActivation(input);
          if (!prepared) {
            return errorResult(ERRORS.INVALID_PREPARED_ACTIVATION);
          }
          const exactRuntime = await buildExactRuntime(prepared);
          if (!exactRuntime.ok) {
            return exactRuntime;
          }
          try {
            if (prepared.retainSnapshot) await prepared.retainSnapshot();
            if (prepared.checkSavedRevision) await prepared.checkSavedRevision();
          } catch (error) {
            return errorResult(error && error.code || ERRORS.ACTIVATION_FAILED);
          }

          let acquired;
          try {
            acquired = await floorControl.acquireRandomFloor(prepared.providerKey !== 'antizapret-local');
          } catch (_error) {
            setUnavailable(ProxyControl.ERRORS.PROXY_SET_FAILED);
            return errorResult(ProxyControl.ERRORS.PROXY_SET_FAILED);
          }
          if (!acquired || acquired.ok !== true) {
            const code = acquired && acquired.error && acquired.error.code ?
              acquired.error.code : ProxyControl.ERRORS.PROXY_SET_FAILED;
            if (acquired && acquired.durableState) {
              durableState = acquired.durableState;
              runtimeState = DatasetRuntime.STATES.INITIALIZING;
              recoveryStatus = RECOVERY_STATUS.INITIALIZING;
              return rollback(code);
            }
            return errorResult(code);
          }
          const acquiredFloor = ProxyControl.canonicalizeFloorIdentity(
              acquired.floorIdentity,
          );
          if (!acquiredFloor ||
              acquired.assurance !== ProxyControl.FLOOR_ASSURANCE ||
              !OffState.isCanonicalOffState(acquired.durableState) ||
              !ProxyControl.sameFloorIdentity(
                  acquired.durableState.floorIdentity,
                  acquiredFloor,
              )) {
            if (acquired.durableState) {
              durableState = acquired.durableState;
            }
            return rollback(ProxyControl.ERRORS.OWNERSHIP_MISMATCH);
          }
          durableState = acquired.durableState;
          runtimeState = DatasetRuntime.STATES.INITIALIZING;
          recoveryStatus = RECOVERY_STATUS.INITIALIZING;
          watchFloor(acquiredFloor);

          try {
            if (afterFloorAcquired) {
              await afterFloorAcquired();
            }
            if (prepared.checkSavedRevision) await prepared.checkSavedRevision();
            if (pendingFloor.lost) {
              return rejectFloorAccess(durableState, ERRORS.CONTROL_LOSS);
            }
            try {
              durableState = await persistOn(prepared, acquiredFloor);
            } catch (error) {
              return rollback(error.code);
            }
            if (afterDurableOnPersisted) {
              await afterDurableOnPersisted();
            }
            if (!clearEphemeralState()) {
              return rollback(ERRORS.EPHEMERAL_CLEAR_FAILED);
            }
            const access = await readFloorAccess(acquiredFloor);
            const accessError = floorAccessError(access);
            if (accessError) return rejectFloorAccess(durableState, accessError);
            if (exactRuntime.runtime.getState() !==
                DatasetRuntime.STATES.READY) {
              return rollback(ERRORS.DATASET_NOT_READY);
            }
            publishSession(
                exactRuntime.runtime,
                prepared.resolveCredentials,
                RECOVERY_STATUS.ACTIVE,
            );
            return {
              ok: true,
              status: RESULTS.ACTIVE,
              dataset: exactRuntime.selected,
            };
          } catch (_error) {
            return rollback(ERRORS.ACTIVATION_INTERRUPTED);
          }

        }

        async function replacePreparedNow(input) {

          const previousSession = activeSession;
          const previousState = durableState;
          if (!previousSession || currentRuntimeState() !== DatasetRuntime.STATES.READY ||
              !previousState || previousState.intent !== OffState.ON) {
            return errorResult(ERRORS.BOOT_NOT_READY);
          }
          const prepared = validatePreparedActivation(input);
          if (!prepared) return errorResult(ERRORS.INVALID_PREPARED_ACTIVATION);
          const exactRuntime = await buildExactRuntime(prepared);
          if (!exactRuntime.ok) return exactRuntime;
          try {
            if (prepared.retainSnapshot) await prepared.retainSnapshot();
            if (prepared.checkSavedRevision) await prepared.checkSavedRevision();
          } catch (error) {
            return errorResult(error && error.code || ERRORS.ACTIVATION_FAILED);
          }

          async function checkPromotionAccess() {

            const owned = await readOwnedFloor(previousState.floorIdentity);
            if (activeSession !== previousSession || durableState !== previousState) {
              return errorResult(ERRORS.CONTROL_LOSS);
            }
            if (!owned || owned.ok !== true) {
              const code = (owned && owned.error && owned.error.code) ||
                ProxyControl.ERRORS.PROXY_READ_FAILED;
              if (code === ProxyControl.ERRORS.OWNERSHIP_MISMATCH) {
                observeControlLoss(previousState);
                return errorResult(ERRORS.CONTROL_LOSS);
              }
              return rejectFloorAccess(previousState, code);
            }
            const code = privateAccessError(await readPrivateAccess());
            if (activeSession !== previousSession || durableState !== previousState) {
              return errorResult(ERRORS.CONTROL_LOSS);
            }
            if (code) {
              clearEphemeralState();
              setUnavailable(code, RECOVERY_STATUS.BLOCKED_PRIVATE_ACCESS);
              return errorResult(code);
            }
            return {ok: true};

          }

          let writing = false;
          let committed = false;
          try {
            const access = await checkPromotionAccess();
            if (!access.ok) return access;
            if (prepared.checkSavedRevision) await prepared.checkSavedRevision();
            if (activeSession !== previousSession ||
                exactRuntime.runtime.getState() !== DatasetRuntime.STATES.READY) {
              return errorResult(ERRORS.CONTROL_LOSS);
            }
            if (previousState.floorIdentity.proxyDNS !== (prepared.providerKey !== 'antizapret-local')) {
              return replaceFloorAndSession(previousState, prepared, exactRuntime);
            }
            // Retain the owned floor throughout. The ON record is the commit
            // point; a restart selects exactly its retained generation.
            writing = true;
            const nextState = await persistOn(prepared, previousState.floorIdentity);
            committed = true;
            if (prepared.checkSavedRevision) await prepared.checkSavedRevision();
            const finalAccess = await checkPromotionAccess();
            if (!finalAccess.ok) return finalAccess;
            if (activeSession !== previousSession || durableState !== previousState) {
              return errorResult(ERRORS.CONTROL_LOSS);
            }
            if (exactRuntime.runtime.getState() !== DatasetRuntime.STATES.READY) {
              throw new Error(ERRORS.CONTROL_LOSS);
            }
            durableState = nextState;
            // One synchronous pointer swap publishes routing + credentials.
            // Existing request authorizations retain their original resolver.
            publishSession(exactRuntime.runtime, prepared.resolveCredentials,
                RECOVERY_STATUS.ACTIVE);
            return {ok: true, status: RESULTS.ACTIVE, dataset: exactRuntime.selected};
          } catch (error) {
            if (writing && !committed && ProductConfig.isStorageQuotaError(error)) {
              // A failed reply alone cannot prove that the old ON record survived.
              let stored;
              try {
                stored = (await storageArea.get(OffState.STORAGE_KEY))[OffState.STORAGE_KEY];
              } catch (_error) {
                // Fall through to the existing fail-closed recovery path.
              }
              if (OffState.isCanonicalOnState(stored) &&
                  JSON.stringify(stored) === JSON.stringify(previousState)) {
                const access = await checkPromotionAccess();
                return access.ok ? errorResult(ProductConfig.ERRORS.RULE_STORAGE_FAILED) : access;
              }
            }
            if (writing) {
              clearEphemeralState();
              setUnavailable(ERRORS.DURABLE_ON_PERSIST_FAILED);
            }
            return errorResult(writing ? ERRORS.DURABLE_ON_PERSIST_FAILED :
              error && error.code || ERRORS.ACTIVATION_FAILED);
          }

        }

        async function replaceFloorAndSession(previousState, prepared, exactRuntime) {
          const floor = Object.assign({}, previousState.floorIdentity, {
            proxyDNS: prepared.providerKey !== 'antizapret-local',
          });
          const rollbackState = Object.assign({}, previousState, {floorTransition: true});
          let targetWriteAttempted = false;
          activeSession = null;
          runtimeState = DatasetRuntime.STATES.INITIALIZING;
          recoveryStatus = RECOVERY_STATUS.INITIALIZING;
          watchFloor(floor, previousState.floorIdentity);
          try {
            if (!clearEphemeralState()) throw new Error(ERRORS.EPHEMERAL_CLEAR_FAILED);
            durableState = await OffState.writeOnState(storageArea, rollbackState);
            if (pendingFloor.lost) throw new Error(ERRORS.CONTROL_LOSS);
            if (!(await floorControl.updateOwnedFloorDns(floor)).ok) {
              throw new Error(ERRORS.CONTROL_LOSS);
            }
            watchFloor(floor);
            if (pendingFloor.lost) throw new Error(ERRORS.CONTROL_LOSS);
            if (prepared.checkSavedRevision) await prepared.checkSavedRevision();
            const accessError = floorAccessError(await readFloorAccess(floor));
            if (accessError) throw new Error(accessError);
            if (exactRuntime.runtime.getState() !== DatasetRuntime.STATES.READY) {
              throw new Error(ERRORS.DATASET_NOT_READY);
            }
            targetWriteAttempted = true;
            durableState = await persistOn(prepared, floor);
            const finalError = floorAccessError(await readFloorAccess(floor));
            if (finalError) throw new Error(finalError);
            if (exactRuntime.runtime.getState() !== DatasetRuntime.STATES.READY) {
              throw new Error(ERRORS.DATASET_NOT_READY);
            }
            publishSession(
                exactRuntime.runtime, prepared.resolveCredentials, RECOVERY_STATUS.ACTIVE,
            );
            return {ok: true, status: RESULTS.ACTIVE, dataset: exactRuntime.selected};
          } catch (error) {
            if (targetWriteAttempted) {
              // The write may have reached storage even if its reply failed.
              // Leave only the previous generation eligible for boot recovery.
              try {
                durableState = await OffState.writeOnState(storageArea, rollbackState);
              } catch (_error) {
                setUnavailable(ERRORS.DURABLE_ON_PERSIST_FAILED);
                return errorResult(ERRORS.DURABLE_ON_PERSIST_FAILED, {floorRetained: true});
              }
            }
            const code = pendingFloor.lost ? ERRORS.CONTROL_LOSS :
              error && (error.code || error.message) || ERRORS.ACTIVATION_FAILED;
            return rejectFloorAccess(rollbackState, code);
          }
        }

        async function commitFloorTransition(state) {
          const access = await readFloorAccess(state.floorIdentity);
          if (floorAccessError(access)) return access;
          const committed = Object.assign({}, state);
          delete committed.floorTransition;
          durableState = await OffState.writeOnState(storageArea, committed);
          return readFloorAccess(state.floorIdentity);
        }

        async function rejectCommittedFloorTransition(state, code, recovery = false) {
          if (durableState !== state) {
            try {
              durableState = await OffState.writeOnState(storageArea, state);
            } catch (_error) {
              setUnavailable(ERRORS.DURABLE_ON_PERSIST_FAILED);
              return errorResult(ERRORS.DURABLE_ON_PERSIST_FAILED, {floorRetained: true});
            }
          }
          return rejectFloorAccess(state, code, recovery);
        }

        async function transitionLostFloorToOff(floorIdentity) {

          let next;
          try {
            next = await OffState.writeOffState(
                storageArea,
                floorIdentity,
            );
          } catch (_error) {
            setUnavailable(ERRORS.DURABLE_OFF_PERSIST_FAILED, RECOVERY_STATUS.BLOCKED_CONTROL_LOSS);
            return false;
          }
          clearEphemeralState();
          setOff(next);
          pendingFloor = null;
          // A matching ownership event may already have arrived while the
          // publication watch was active. Later events take the usual OFF path.
          const owned = await readOwnedFloor(floorIdentity);
          if (owned && owned.ok === true) await reconcileResurfacedFloorNow(floorIdentity);
          return true;

        }

        async function holdAntizapretControlLoss(state) {
          try {
            durableState = await OffState.writeOnState(storageArea,
                Object.assign({}, state, {controlLossBlocked: true}));
          } catch (_error) {
            // Remain blocked in memory and keep the previous ON identity for recovery.
            return errorResult(ERRORS.DURABLE_OFF_PERSIST_FAILED, {floorRetained: true});
          }
          return errorResult(ERRORS.CONTROL_LOSS, {floorRetained: true});
        }

        function withdrawForControlLoss() {
          setUnavailable(ERRORS.CONTROL_LOSS, RECOVERY_STATUS.BLOCKED_CONTROL_LOSS);
          clearEphemeralState();
        }

        async function persistControlLoss(state, recovery = false) {
          if (state.floorTransition) {
            return errorResult(ERRORS.CONTROL_LOSS, {floorRetained: true});
          }
          if (state.providerKey === 'antizapret-local') return holdAntizapretControlLoss(state);
          const transitioned = await transitionLostFloorToOff(state.floorIdentity);
          return errorResult(transitioned ?
            (recovery ? ERRORS.RECOVERY_FLOOR_MISMATCH : ERRORS.CONTROL_LOSS) :
            ERRORS.DURABLE_OFF_PERSIST_FAILED, {
            transitionedToOff: transitioned,
            floorRetained: Boolean(durableState.floorIdentity),
          });
        }

        async function rejectFloorAccess(state, code, recovery = false) {
          if (code === ERRORS.CONTROL_LOSS || code === ProxyControl.ERRORS.OWNERSHIP_MISMATCH) {
            withdrawForControlLoss();
            return persistControlLoss(state, recovery);
          }
          clearEphemeralState();
          const denied = code === ProxyControl.ERRORS.PRIVATE_ACCESS_REQUIRED;
          const reportedCode = denied && recovery ? RECOVERY_STATUS.BLOCKED_PRIVATE_ACCESS : code;
          setUnavailable(reportedCode, denied ?
            RECOVERY_STATUS.BLOCKED_PRIVATE_ACCESS : RECOVERY_STATUS.FAILED);
          return errorResult(reportedCode, {floorRetained: true});
        }

        async function recoverOnState(state) {

          if (state.controlLossBlocked) {
            setUnavailable(ERRORS.CONTROL_LOSS, RECOVERY_STATUS.BLOCKED_CONTROL_LOSS);
            return errorResult(ERRORS.CONTROL_LOSS, {floorRetained: true});
          }

          watchFloor(state.floorIdentity, state.floorTransition ?
            Object.assign({}, state.floorIdentity, {proxyDNS: !state.floorIdentity.proxyDNS}) :
            null);
          if (state.floorTransition) {
            let restored;
            try {
              const accessError = privateAccessError(await readPrivateAccess());
              if (pendingFloor.lost) return rejectFloorAccess(state, ERRORS.CONTROL_LOSS, true);
              if (accessError) return rejectFloorAccess(state, accessError, true);
              restored = await floorControl.updateOwnedFloorDns(state.floorIdentity);
            } catch (_error) {
              setUnavailable(ERRORS.ACTIVATION_FAILED);
              return errorResult(ERRORS.ACTIVATION_FAILED, {floorRetained: true});
            }
            if (!restored || restored.ok !== true) {
              return rejectFloorAccess(state, ERRORS.CONTROL_LOSS, true);
            }
            watchFloor(state.floorIdentity);
          }

          const access = await readFloorAccess(state.floorIdentity);
          const accessError = floorAccessError(access);
          if (accessError) return rejectFloorAccess(state, accessError, true);
          if (state.providerKey === 'antizapret-local' && state.floorIdentity.proxyDNS) {
            // The earlier local-helper build persisted this same source with remote DNS.
            durableState = await OffState.writeOnState(storageArea, Object.assign({}, state, {
              floorIdentity: Object.assign({}, state.floorIdentity, {proxyDNS: false}),
              floorTransition: true,
            }));
            return recoverOnState(durableState);
          }
          if (typeof recoveryFactory !== 'function') {
            setUnavailable(ERRORS.RECOVERY_UNAVAILABLE);
            return errorResult(ERRORS.RECOVERY_UNAVAILABLE, {
              floorRetained: true,
            });
          }

          let recovered;
          try {
            recovered = validateRecoveryResult(await recoveryFactory(
                OffState.canonicalOnState(state),
            ), state.datasetIdentity);
          } catch (error) {
            const code = recoveryFactoryErrorCode(error);
            setUnavailable(code);
            return errorResult(code, {
              floorRetained: true,
            });
          }
          if (!recovered) {
            setUnavailable(ERRORS.INVALID_RECOVERY_RESULT);
            return errorResult(ERRORS.INVALID_RECOVERY_RESULT, {
              floorRetained: true,
            });
          }
          if (!sameRoutingDescriptor(
              recovered.routingDescriptor,
              state.routingDescriptor,
          )) {
            setUnavailable(ERRORS.ROUTING_DESCRIPTOR_MISMATCH);
            return errorResult(ERRORS.ROUTING_DESCRIPTOR_MISMATCH, {
              floorRetained: true,
            });
          }
          const exactRuntime = await buildExactRuntime({
            datasetIdentity: state.datasetIdentity,
            datasetStore: recovered.datasetStore,
            providerKey: state.providerKey,
            routingBaseInputForRequest: recovered.routingBaseInputForRequest,
          });
          if (!exactRuntime.ok) {
            setUnavailable(exactRuntime.error.code);
            return errorResult(exactRuntime.error.code, {floorRetained: true});
          }
          if (!clearEphemeralState()) {
            setUnavailable(ERRORS.EPHEMERAL_CLEAR_FAILED);
            return errorResult(ERRORS.EPHEMERAL_CLEAR_FAILED, {
              floorRetained: true,
            });
          }
          let finalAccess;
          try {
            finalAccess = state.floorTransition ?
              await commitFloorTransition(state) : await readFloorAccess(state.floorIdentity);
          } catch (_error) {
            setUnavailable(ERRORS.DURABLE_ON_PERSIST_FAILED);
            return errorResult(ERRORS.DURABLE_ON_PERSIST_FAILED, {floorRetained: true});
          }
          const finalError = floorAccessError(finalAccess);
          if (finalError) {
            return state.floorTransition ?
              rejectCommittedFloorTransition(state, finalError, true) :
              rejectFloorAccess(state, finalError, true);
          }
          if (exactRuntime.runtime.getState() !== DatasetRuntime.STATES.READY) {
            setUnavailable(ERRORS.DATASET_NOT_READY);
            return errorResult(ERRORS.DATASET_NOT_READY, {floorRetained: true});
          }
          publishSession(
              exactRuntime.runtime,
              recovered.resolveCredentials,
              RECOVERY_STATUS.RECOVERED,
          );
          return {
            ok: true,
            status: RESULTS.RECOVERED,
            dataset: exactRuntime.selected,
          };

        }

        async function initializeFromDurableNow() {

          if (activeSession &&
              currentRuntimeState() === DatasetRuntime.STATES.READY) {
            return {ok: true, status: recoveryStatus};
          }
          activeSession = null;
          runtimeState = DatasetRuntime.STATES.INITIALIZING;
          recoveryStatus = RECOVERY_STATUS.INITIALIZING;
          failureCode = null;
          clearEphemeralState();
          let state;
          try {
            state = await OffState.initialize(storageArea);
          } catch (_error) {
            durableState = null;
            setUnavailable(ERRORS.DURABLE_STATE_UNAVAILABLE);
            return errorResult(ERRORS.DURABLE_STATE_UNAVAILABLE);
          }
          durableState = state;
          if (state.intent === OffState.ON) {
            return recoverOnState(state);
          }
          let reconciliation;
          try {
            reconciliation = await floorControl.reconcileOffOnStartup();
          } catch (_error) {
            reconciliation = null;
          }
          if (reconciliation && reconciliation.durableState) {
            durableState = reconciliation.durableState;
          }
          if (!reconciliation || reconciliation.ok !== true) {
            const code = reconciliation && reconciliation.error &&
              reconciliation.error.code ? reconciliation.error.code :
              ProxyControl.ERRORS.PROXY_CLEAR_FAILED;
            setOff(
                durableState || state,
                RECOVERY_STATUS.OFF_RECONCILIATION_FAILED,
                code,
            );
            return errorResult(code, {intent: OffState.OFF});
          }
          setOff(reconciliation.durableState || state);
          return {ok: true, status: RESULTS.OFF};

        }

        async function clearNow() {

          let state = durableState;
          if (!state) {
            try {
              state = await OffState.initialize(storageArea);
            } catch (_error) {
              return errorResult(ERRORS.DURABLE_STATE_UNAVAILABLE);
            }
          }
          let persistedOff;
          try {
            let floorToClear = state.floorIdentity;
            if (state.floorTransition) {
              const alternate = Object.assign({}, floorToClear, {proxyDNS: !floorToClear.proxyDNS});
              if ((await floorControl.inspectOwnedFloor(alternate)).ok) floorToClear = alternate;
            }
            persistedOff = await OffState.writeOffState(
                storageArea,
                floorToClear || null,
            );
          } catch (_error) {
            return errorResult(ERRORS.DURABLE_OFF_PERSIST_FAILED);
          }
          durableState = persistedOff;
          activeSession = null;
          runtimeState = DatasetRuntime.STATES.INITIALIZING;
          recoveryStatus = RECOVERY_STATUS.INITIALIZING;
          const ephemeralCleared = clearEphemeralState();
          let cleared;
          try {
            cleared = await floorControl.clearFloor();
          } catch (_error) {
            cleared = null;
          }
          if (!cleared || cleared.ok !== true) {
            const code = cleared && cleared.error && cleared.error.code ?
              cleared.error.code : ProxyControl.ERRORS.PROXY_CLEAR_FAILED;
            if (cleared && cleared.durableState) {
              durableState = cleared.durableState;
            }
            setOff(durableState, RECOVERY_STATUS.OFF_RECONCILIATION_FAILED,
                code);
            return errorResult(code, {floorRetained: true});
          }
          setOff(cleared.durableState || OffState.canonicalOffState());
          if (!ephemeralCleared) {
            return errorResult(ERRORS.EPHEMERAL_CLEAR_FAILED);
          }
          return {ok: true, status: cleared.status};

        }

        function observeControlLoss(state) {
          withdrawForControlLoss();
          pendingControlLossState = state;
        }

        async function persistObservedControlLoss(state) {
          if (pendingControlLossState !== state) return errorResult(ERRORS.CONTROL_LOSS);
          try {
            return durableState === state ? await persistControlLoss(state) :
              errorResult(ERRORS.CONTROL_LOSS);
          } finally {
            pendingControlLossState = null;
          }

        }

        async function reconcileResurfacedFloorNow(expectedFloorIdentity) {

          if (activeSession || !durableState ||
              durableState.intent !== OffState.OFF ||
              !ProxyControl.sameFloorIdentity(
                  durableState.floorIdentity,
                  expectedFloorIdentity,
              )) {
            return {ok: true, status: RESULTS.OFF};
          }
          let reconciled;
          try {
            reconciled = await floorControl.clearFloor();
          } catch (_error) {
            reconciled = null;
          }
          if (!reconciled || reconciled.ok !== true) {
            const code = reconciled && reconciled.error &&
              reconciled.error.code ? reconciled.error.code :
              ProxyControl.ERRORS.PROXY_CLEAR_FAILED;
            if (reconciled && reconciled.durableState) {
              durableState = reconciled.durableState;
            }
            setOff(
                durableState,
                RECOVERY_STATUS.OFF_RECONCILIATION_FAILED,
                code,
            );
            return errorResult(code, {floorRetained: true});
          }
          setOff(reconciled.durableState || OffState.canonicalOffState());
          return {
            ok: true,
            status: RESULTS.RESURFACED_FLOOR_RECONCILED,
          };

        }

        function queueResurfacedFloorReconciliation(floorIdentity) {

          if (resurfacedReconciliationPending) {
            return operationQueue;
          }
          resurfacedReconciliationPending = true;
          const reconciliation = enqueue(() =>
            reconcileResurfacedFloorNow(floorIdentity));
          reconciliation.then(
              () => {

                resurfacedReconciliationPending = false;

              },
              () => {

                resurfacedReconciliationPending = false;

              },
          );
          return reconciliation;

        }

        function handleProxySettingsChange(change) {

          if (pendingFloor) {
            // A later matching observation must not revive this publication.
            if (!matchesOwnedFloor(change, pendingFloor.floorIdentity) &&
                !matchesOwnedFloor(change, pendingFloor.alternateFloor)) {
              pendingFloor.lost = true;
              return errorResult(ERRORS.CONTROL_LOSS);
            }
            return {ok: true, status: recoveryStatus};
          }
          const state = durableState;
          const floorIdentity = state && state.floorIdentity;
          const exactOwnedFloor = matchesOwnedFloor(change, floorIdentity);
          if (state && state.intent === OffState.ON &&
              !state.floorTransition && !state.controlLossBlocked) {
            if (exactOwnedFloor) {
              return {ok: true, status: activeSession ? RESULTS.CONTROL_RETAINED : recoveryStatus};
            }
            if (pendingControlLossState === state) {
              return errorResult(ERRORS.CONTROL_LOSS, {
                reconciliation: operationQueue,
              });
            }
            // Withdraw synchronously before queuing storage or proxy work.
            observeControlLoss(state);
            return errorResult(ERRORS.CONTROL_LOSS, {
              reconciliation: enqueue(() => persistObservedControlLoss(state)),
            });
          }

          const mayReconcileResurfacedFloor = Boolean(
              floorIdentity &&
              state.intent === OffState.OFF &&
              exactOwnedFloor,
          );
          if (mayReconcileResurfacedFloor) {
            return {
              ok: true,
              status: RECOVERY_STATUS.OFF,
              reconciliation: queueResurfacedFloorReconciliation(
                  floorIdentity,
              ),
            };
          }
          return {ok: true, status: recoveryStatus};

        }

        function snapshot() {

          return Object.freeze({
            runtimeState: currentRuntimeState(),
            active: activeSession !== null,
            durableIntent: durableState ? durableState.intent : null,
            recoveryStatus,
            failureCode,
          });

        }

        return Object.freeze({
          activatePrepared(input) {

            return enqueuePublication(() => activatePreparedNow(input));

          },
          replacePrepared(input) {

            return enqueuePublication(async () => {
              const state = durableState;
              const result = await replacePreparedNow(input);
              // An event can interrupt the replacement after its ON write.
              // Persist the loss here before promotion recovery reads storage.
              if (state && pendingControlLossState === state) {
                return persistObservedControlLoss(state);
              }
              return result;
            });

          },
          requireRecovery() {

            return enqueue(() => {
              clearEphemeralState();
              setUnavailable(ERRORS.ACTIVATION_FAILED);
              return errorResult(ERRORS.ACTIVATION_FAILED);
            });

          },
          clear() {

            return enqueue(clearNow);

          },
          currentRuntimeState,
          antizapretSession,
          verifyAntizapretSession,
          credentialResolverForRequest,
          initializeFromDurable() {

            return enqueuePublication(initializeFromDurableNow);

          },
          handleProxySettingsChange,
          resolveCredentials,
          routingInputForRequest,
          snapshot,
        });

      }

      return Object.freeze({
        ERRORS,
        RECOVERY_FACTORY_ERROR_CODES,
        PREPARED_KEYS,
        RECOVERY_KEYS,
        RECOVERY_STATUS,
        RESULTS,
        createController,
        sameDatasetIdentity,
        sameRoutingDescriptor,
        validatePreparedActivation,
        validateRecoveryResult,
      });

    });
