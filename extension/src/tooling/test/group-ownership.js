'use strict';

const Assert = require('node:assert/strict');
const Policy = require('../../shared/rule-policy');
const Resources = require('../../shared/site-resources');
const Actions = require('../../shared/rule-actions');

describe('List ownership between editors', function() {
  const group = {id: 'g1', name: 'Work', enabled: true, profileId: 'p1', domains: ['*.both.test', 'only.test']};

  it('does not silently replace a saved group assignment with a global manual Proxy rule', async function() {
    for (const family of ['chromium', 'firefox']) {
      const common = {ownProxies: [{enabled: true}], rulePolicy: {groups: [group]}};
      const ff = {...common, rules: {direct: ['direct.both.test'], proxy: [], whitelist: []}};
      const chr = {...common, rules: [], exceptions: [{pattern: 'direct.both.test', action: 'DIRECT'}],
        whitelist: []};
      let writes = 0;
      const adapter = Resources.createAdapter({family, rpc: async (method) => {
        if (method === 'getState') return {state: {savedRevision: 7, pacMods: chr},
          proxyCandidates: {available: true}};
        if (method.type === 'firefox.settings.get') return {revision: 7, settings: ff};
        writes++;
      }});
      const view = await adapter.read();
      Assert.equal(Resources.ruleState('direct.both.test', view.rules), 'DIRECT');
      Assert.equal(Resources.ruleState('asset.both.test', view.rules), 'PROXY');
      Assert.equal(Resources.ruleState('assets.only.test', view.rules), 'NONE');
      await Assert.rejects(adapter.save(view, ['asset.both.test'], [{host: 'asset.both.test'}], () => true));
      Assert.equal(writes, 0);
    }
  });

  it('undoes a group change only while its reviewed state and bindings still exist', function() {
    const after = {...group, domains: ['other.test']};
    const policy = {profiles: [{id: 'p1'}], groups: [after], assignments: []};
    const plan = {before: [group], after: [after]};
    Assert.deepEqual(Actions.restoreGroups(policy, plan), [group]);
    Assert.equal(Actions.restoreGroups({...policy, groups: [{...after, enabled: false}]}, plan), null);
    Assert.equal(Actions.restoreGroups({...policy, profiles: []}, plan), null);
  });

  it('uses localized fallback labels only for generated identities', function() {
    const profile = {id: 'import-profile-1', name: 'Profile 1'};
    const label = (key, values) => key + ' ' + values[0];
    Assert.equal(Policy.displayName(profile, label), 'profileImported 1');
    Assert.equal(Policy.displayName({...profile, name: 'Custom'}, label), 'Custom');
    Assert.equal(Policy.displayName({...profile, id: 'my-profile'}, label), 'Profile 1');
  });
});
