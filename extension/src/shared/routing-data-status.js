'use strict';

(function(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.rucbRoutingDataStatus = api;
})(globalThis, function() {

  const SOURCES = ['none', 'manual', 'antifilter', 'rulist', 'anticensority', 'antizapret', 'antizapret-local', 'custom'];
  const ISSUES = ['CAPACITY', 'STALE', 'OLDER', 'BACKUP_FAILED', 'BACKUP_DISABLED'];
  const RESULTS = ['UNCHANGED', 'APPLIED', 'PREPARED', 'DEFERRED', 'FAILED', 'COOLDOWN',
    ...ISSUES, 'UNAVAILABLE', 'CHANGED'];

  // A saved choice is not proof of an active route, even when the editor has no draft.
  function sourceRows(configuration, active, saved, definitionChanged = false) {
    if (!configuration || !configuration.active || configuration.blocked ||
        !configuration.effectiveId || !active) return [['optionsSavedRoutingSource', saved]];
    const rows = [['optionsActiveRoutingSource', active]];
    if (saved !== active || definitionChanged) rows.push(['optionsPendingRoutingSource', saved]);
    return rows;
  }

  function antizapretWait(t, seconds) {
    if (!Number.isInteger(seconds) || seconds < 1 || seconds > 60) return t('routingDataResult_COOLDOWN');
    const retryTime = new Date(Date.now() + seconds * 1000).toTimeString().slice(0, 8);
    return t('antizapretRetryAt', [retryTime]);
  }

  function issueKey(code) {
    if (code === 'RULE_PROFILE_REQUIRED') return 'ruleProfileRequired';
    if (code === 'RULE_POLICY_INVALID') return 'rulePolicyInvalid';
    if (code === 'RULE_COUNT_LIMIT') return 'ruleCountLimit';
    if (code === 'RULE_BYTES_LIMIT') return 'ruleBytesLimit';
    if (code === 'RULE_STORAGE_FAILED' || code === 'SETTINGS_STORAGE_FAILED') return 'ruleStorageFailed';
    if (code === 'ACTIVATION_PREPARATION_FAILED') return 'rulePreparationFailed';
    if (code === 'ANTIZAPRET_COOLDOWN') return 'routingDataResult_COOLDOWN';
    if (code === 'ANTIFILTER_CAPACITY_EXCEEDED') return 'routingDataResult_CAPACITY';
    if (code === 'ANTIFILTER_BACKUP_OLDER' || code === 'ANTIFILTER_PRIMARY_OLDER' ||
        code === 'PAC_SOURCE_OLDER') {
      return 'routingDataResult_OLDER';
    }
    if (code === 'ANTIFILTER_STALE') return 'routingDataResult_STALE';
    if (code === 'ANTIFILTER_BACKUP_FAILED') return 'routingDataResult_BACKUP_FAILED';
    if (code === 'ANTIFILTER_BACKUP_DISABLED') return 'routingDataResult_BACKUP_DISABLED';
    return null;
  }
  const KEYS = ['source', 'sourceUpdatedAt', 'lastCheckedAt', 'canCheck', 'updating', 'active'];
  const OLD_AFTER_MS = 30 * 24 * 60 * 60 * 1000;

  function validAssignment(value) {
    if (!value || typeof value.pattern !== 'string' || value.pattern.length > 255 ||
        !/^(?:\*\.)?[a-z0-9.-]+$/u.test(value.pattern)) return false;
    let fields = 2;
    if (value.profileNumber !== undefined) {
      if (!Number.isSafeInteger(value.profileNumber) || value.profileNumber < 1) return false;
      fields++;
    }
    if (value.source === 'group') {
      if (!value.groupName || typeof value.groupName !== 'string' || value.groupName.length > 64) return false;
      fields++;
      if (value.groupNumber !== undefined) {
        if (!Number.isSafeInteger(value.groupNumber) || value.groupNumber < 1) return false;
        fields++;
      }
    } else if (value.source !== 'manual') return false;
    return Object.keys(value).length === fields;
  }

  function profileLabel(t, name, assignment) {
    return validAssignment(assignment) && assignment.profileNumber ?
      t('profileImported', [String(assignment.profileNumber)]) : name;
  }

  function assignmentText(t, assignment) {
    if (!validAssignment(assignment)) return '';
    const {pattern, groupNumber} = assignment;
    const groupName = groupNumber ? t('groupImported', [String(groupNumber)]) : assignment.groupName;
    const origin = groupName ? t('popupAssignmentList', [groupName, pattern]) :
      t('popupAssignmentRule', [pattern]);
    const scope = pattern.startsWith('*.') ? t('popupAssignmentDomain', [pattern.slice(2)]) :
      t('popupAssignmentHost');
    return origin + ' ' + scope;
  }

  function timestamp(value) {
    return value === null || Number.isSafeInteger(value) && value > 0;
  }

  function validate(value) {
    if (!value || Object.keys(value).length !== KEYS.length ||
        !KEYS.every((key) => Object.prototype.hasOwnProperty.call(value, key)) ||
        !SOURCES.includes(value.source) || !timestamp(value.sourceUpdatedAt) ||
        !timestamp(value.lastCheckedAt) ||
        ['canCheck', 'updating', 'active'].some((key) => typeof value[key] !== 'boolean')) {
      throw new TypeError('INVALID_ROUTING_DATA_STATUS');
    }
    return Object.freeze(Object.assign({}, value));
  }

  function freshness(status, now = Date.now()) {
    if (['manual', 'none'].includes(status.source)) return 'NONE';
    // An unknown/future date is not evidence of freshness. This is a display
    // warning only: it never disables routing or replaces verified data.
    if (!status.sourceUpdatedAt || status.sourceUpdatedAt > now + 5 * 60 * 1000) return 'UNKNOWN';
    const limit = status.source === 'antifilter' ? 7 * 86400000 :
      status.source === 'rulist' ? 14 * 86400000 : OLD_AFTER_MS;
    return now - status.sourceUpdatedAt > limit ? 'OLD' : 'DATED';
  }

  function ageKey(source) {
    return source === 'antifilter' ? 'routingDataAge_ANTIFILTER' :
      source === 'rulist' ? 'routingDataAge_RULIST' : 'routingDataAge_OLD';
  }

  function sourceLabel(status, t) {
    return t(status.source === 'antizapret-local' ?
      'optionsLocalAntizapretTitle' : `routingDataSource_${status.source}`);
  }

  function autoDescription(status, t) {
    if (!status || !status.active || status.source === 'none') return t('popupAutoModeDescription');
    if (status.source === 'manual') return t('popupManualMode');
    return t('popupAutoSource', [sourceLabel(status, t)]);
  }

  // A setup answer is the user's observation. It never starts a check or captures traffic.
  function setupGuidance({manual, hasProxy, hasProxyRule, result}) {
    if (result === 'opened') return null;
    if (result === 'partial') return 'setupPartialHelp';
    if (manual && !hasProxy) return 'setupManualConnectionHelp';
    if (manual && !hasProxyRule) return 'setupManualSiteHelp';
    return result === 'failed' ? 'optionsSetupSiteFailureHelp' : null;
  }

  function appendAntizapretSetup(parent, url, t) {
    const doc = parent.ownerDocument;
    const add = (where, tag, text) => {
      const element = doc.createElement(tag);
      if (text) element.textContent = text;
      where.appendChild(element);
      return element;
    };
    const details = add(parent, 'details');
    details.className = 'setup-connection-help native-pac';
    add(details, 'summary', t('optionsAntizapretNativeSetup'));
    add(details, 'p', t('optionsAntizapretNativeHelp'));
    const field = add(details, 'label', t('optionsAntizapretAddress'));
    field.className = 'field';
    const input = add(field, 'input');
    input.type = 'text';
    input.className = 'ui-input';
    input.dir = 'ltr';
    input.readOnly = true;
    input.spellcheck = false;
    input.value = url;
    input.onfocus = input.onclick = () => input.select();
    const link = add(details, 'a', t('optionsAntizapretGuide'));
    link.href = 'https://antizapret.prostovpn.org/';
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
  }

  function sourceCheckSuccess(source, reply, status, t) {
    const anticensority = source === 'anticensority' || source === 'Антицензорити';
    const backup = reply.fallback === true && (anticensority || source === 'Антизапрет');
    if (source === 'Антизапрет' && reply.reused === true) {
      return t(backup ? 'sourceCheckRecentBackup' : 'sourceCheckRecent');
    }
    const list = source === 'antifilter';
    let outcome = t(backup ? 'sourceCheck_fallback' : 'sourceCheck_ready');
    if (list) {
      source = reply.fallback === true ? 'rulist' : 'antifilter';
      const key = source === 'rulist' ? 'sourceCheckRulist' : 'sourceCheckAntifilter';
      outcome = t(reply.notModified === true ? key + 'Unchanged' : key);
    }
    const parts = [];
    if (anticensority || list) {
      const date = reply.sourceUpdatedAt;
      const age = freshness({source, sourceUpdatedAt: timestamp(date) ? date : null});
      if (age !== 'UNKNOWN') {
        const root = status.ownerDocument && status.ownerDocument.documentElement;
        const lang = root && root.lang || undefined;
        parts.push(t('sourceCheckRevision', [new Date(date).toLocaleDateString(lang)]));
      }
      if (age === 'OLD') parts.push(t(ageKey(source)));
      if (age === 'UNKNOWN') parts.push(t('routingDataAge_UNKNOWN'));
    }
    return parts.length ? outcome + '\n' + parts.join(' ') : outcome;
  }

  // A probe never applies settings. Keep text and HTTP status bounded, and
  // invalidate the result even when a selection changes away and back.
  function bindSourceCheck(button, status, {t, selected, check}) {

    let revision = 0;
    let checking = false;
    button.onclick = async () => {
      if (checking || button.disabled) return;
      const source = selected();
      if (!source) {
        status.textContent = t('sourceCheck_unavailable');
        return;
      }
      const started = revision;
      // A native disabled button drops keyboard focus for the entire download.
      checking = true;
      button.setAttribute('aria-disabled', 'true');
      status.textContent = t('sourceCheckChecking');
      let message = t('sourceCheck_failed');
      try {
        const reply = await check(source) || {};
        const {code, httpStatus} = reply;
        if (code === 'changed') {
          message = t('providerTargetChanged');
        } else if (source === 'antizapret-local') {
          if (['ready', 'unavailable'].includes(code)) message = t(`sourceCheckLocal_${code}`);
        } else if (code === 'cooldown') {
          message = antizapretWait(t, reply.retryAfterSeconds);
        } else if (((source === 'anticensority' || source === 'Антицензорити') && code === 'older') ||
            (source === 'antifilter' && ISSUES.some(issue => issue.toLowerCase() === code))) {
          message = t('routingDataResult_' + code.toUpperCase());
        } else if (code === 'http' && Number.isInteger(httpStatus) && httpStatus >= 400 && httpStatus <= 599) {
          message = t('sourceCheck_http', [String(httpStatus)]);
        } else if (code === 'ready') {
          message = sourceCheckSuccess(source, reply, status, t);
        } else if (['manual', 'network', 'timeout', 'unavailable', 'busy', 'invalid'].includes(code)) {
          message = t(`sourceCheck_${code}`);
        }
      } catch (_error) {
        // Never expose arbitrary errors, URLs or response text to the page.
      } finally {
        checking = false;
        button.removeAttribute('aria-disabled');
        status.textContent = started === revision && selected() === source ? message : '';
      }
    };
    return () => {
      revision++;
      status.textContent = '';
    };

  }

  function render(parent, options) {
    const {status, pending, result, onCheck, translate: t} = options;
    const doc = parent.ownerDocument;
    function append(tag, text, className = '') {
      const element = doc.createElement(tag);
      element.className = className;
      element.textContent = text;
      parent.appendChild(element);
      return element;
    }
    parent.classList.add('routing-data-card');
    const title = t(status && status.active ? 'routingDataActiveTitle' : 'routingDataTitle');
    parent.setAttribute('aria-label', title);
    append('h2', title);
    if (!status) {
      append('p', t('routingDataUnavailable'), 'routing-data-note');
      return;
    }
    append('p', sourceLabel(status, t), 'routing-data-source');
    const locale = doc.documentElement && doc.documentElement.lang || undefined;
    const date = (value) => value ? new Date(value).toLocaleString(locale) :
      t('routingDataUnknown');
    if (!['none', 'manual'].includes(status.source)) {
      const facts = doc.createElement('dl');
      facts.className = 'routing-data-facts';
      parent.appendChild(facts);
      for (const [key, value] of [['routingDataSourceDate', status.sourceUpdatedAt],
        ['routingDataLastCheck', status.lastCheckedAt]]) {
        const term = doc.createElement('dt'); term.textContent = t(key);
        const detail = doc.createElement('dd'); detail.textContent = date(value);
        facts.appendChild(term); facts.appendChild(detail);
      }
    }
    const age = freshness(status);
    if (['UNKNOWN', 'OLD'].includes(age)) {
      append('p', t(age === 'OLD' ? ageKey(status.source) : 'routingDataAge_UNKNOWN'), 'routing-data-warning');
    }
    const button = append('button', t(status.updating || pending ? 'routingDataChecking' :
      'routingDataCheck'), 'routing-data-button ui-button');
    button.type = 'button';
    button.disabled = !status.canCheck || pending || status.updating;
    button.dataset.focusKey = 'routing-data-check';
    button.onclick = onCheck;
    if (!status.canCheck) {
      const help = status.source === 'antizapret-local' ? 'optionsLocalAntizapretUpdate' :
        ['none', 'manual'].includes(status.source) ? 'routingDataNoSource' : 'routingDataUnavailable';
      append('p', t(help), 'routing-data-note');
    }
    if (RESULTS.includes(result)) {
      const failed = result === 'FAILED' || ISSUES.includes(result);
      const message = append('p', t(`routingDataResult_${result}`),
          failed ? 'routing-data-error' : 'routing-data-note');
      message.setAttribute('role', failed ? 'alert' : 'status');
    }
  }

  return Object.freeze({validate, freshness, render, autoDescription, bindSourceCheck, appendAntizapretSetup,
    sourceRows, setupGuidance, ageKey, issueKey, antizapretWait, RESULTS, OLD_AFTER_MS,
    validAssignment, profileLabel, assignmentText});
});
