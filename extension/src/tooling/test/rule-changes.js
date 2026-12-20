'use strict';

const Assert = require('node:assert/strict');
const Lists = require('../../shared/site-rule-list');

describe('Reviewed site rule changes', function() {
  const pattern = (name, action, attrs) => Object.assign({pattern: name, action, enabled: true, note: ''}, attrs);
  const chromium = () => ({
    exceptions: [pattern('saved.test', 'PROXY'), pattern('keep.test', 'PROXY', {note: 'private'}),
      pattern('disabled.test', 'PROXY', {enabled: false})],
    rules: [pattern('*.never.test', 'DIRECT'), pattern('original.test', 'PROXY')],
    whitelist: [{pattern: 'auto.test', enabled: true, note: ''}],
    unrelated: {preserve: true},
  });
  const firefox = () => ({rules: {direct: ['*.never.test'], proxy: ['saved.test', 'original.test'],
    whitelist: ['auto.test']}, unrelated: {preserve: true}});

  it('distinguishes a disabled entry from a conflict with the other route', async function() {
    const plan = await Lists.replaceSection('chromium', chromium(), 'proxy',
        'disabled.test\na.never.test');
    Assert.deepEqual(plan.conflicts, [1, 2]);
    Assert.deepEqual(plan.disabledLines, [1]);
    Assert.ok(!plan.add && !plan.remove);
  });

  for (const [family, create] of [['chromium', chromium], ['firefox', firefox]]) {
    it(family + ' replaces a reviewed section only and can restore it exactly', async function() {
      const current = create();
      const original = JSON.stringify(current);
      const plan = await Lists.replaceSection(family, current, 'proxy',
          'original.test\nadded.test\nadded.test');
      Assert.equal(plan.add.length, 1);
      Assert.equal(plan.remove.length, 1);
      Assert.equal(plan.duplicates, 1);
      const next = Lists.applyChanges(family, current, plan);
      Assert.equal(JSON.stringify(current), original);
      Assert.equal(next.unrelated.preserve, true);
      const names = Lists.rulesOf(family, next).map((x) => x.pattern);
      Assert.ok(names.includes('*.never.test') && names.includes('auto.test') && names.includes('added.test'));
      Assert.ok(!names.includes('saved.test'));
      if (family === 'chromium') Assert.deepEqual(next.exceptions.slice(0, 2), current.exceptions.slice(1));
      const undo = Lists.reverseChanges(family, next, plan);
      Assert.deepEqual(Lists.applyChanges(family, next, undo), current);
    });

    it(family + ' never clears a section after malformed, empty or conflicting input', async function() {
      const current = create();
      for (const text of ['', '#none', 'not a host', 'a.never.test', 'ok.test\n*.test', '====']) {
        const plan = await Lists.replaceSection(family, current, 'proxy', text);
        Assert.ok(plan.error && !plan.remove, text);
      }
    });

    it(family + ' reports physical lines across pages without offering a partial replacement', async function() {
      const current = create();
      const saved = JSON.stringify(current);
      const lines = Array.from({length: 5000}, (_, i) => 'example-' + i + '.test');
      lines[0] = '# Keep absolute line numbers';
      lines[1] = '';
      lines[1700] = 'https://bad.test/path';
      lines[3612] = 'sub.never.test';
      const rejected = await Lists.replaceSection(family, current, 'proxy', lines.join('\r\n'));
      Assert.deepEqual(rejected, {
        error: 'bulkConflictReplace', invalid: [1701], conflicts: [3613], disabledLines: [],
      });
      lines[1700] = 'corrected.test';
      lines[3612] = 'resolved.test';
      const plan = await Lists.replaceSection(family, current, 'proxy', lines.join('\n'));
      Assert.equal(plan.add.length, 4998);
      Assert.equal(plan.remove.length, 2);
      Assert.equal(JSON.stringify(current), saved);
    });

    it(family + ' keeps later edits and ignores newly hidden selections', function() {
      const current = create();
      const rows = Lists.rulesOf(family, current);
      const chosen = rows.filter((x) => x.group === 'proxy');
      const visible = chosen.filter((x) => x.pattern === 'saved.test');
      const plan = Lists.changeSelected(rows, chosen, visible, 'direct');
      Assert.equal(plan.add.length, 1);
      Assert.equal(plan.remove.length, 1);
      Assert.equal(plan.add[0].pattern, 'saved.test');
      const next = Lists.applyChanges(family, current, plan);
      Assert.deepEqual(Lists.applyChanges(family, next, Lists.reverseChanges(family, next, plan)), current);
      if (family === 'chromium') next.exceptions.find((x) => x.pattern === 'saved.test').note = 'later';
      else next.rules.direct = next.rules.direct.filter((x) => x !== 'saved.test');
      const undone = Lists.reverseChanges(family, next, plan);
      Assert.equal(undone.skipped, 1);
      Assert.deepEqual(Lists.applyChanges(family, next, undone), next);
    });

    it(family + ' undoes a paste without losing a later intentional opposite or a separate rule', function() {
      const plan = {add: [{pattern: 'new.test', group: 'proxy'}, {pattern: 'later.test', group: 'proxy'}],
        remove: []};
      const next = Lists.appendRules(family, create(), plan.add);
      if (family === 'chromium') {
        next.exceptions.at(-1).action = 'DIRECT';
        next.exceptions.push(pattern('elsewhere.test', 'DIRECT'));
      } else {
        next.rules.proxy.pop();
        next.rules.direct.push('later.test', 'elsewhere.test');
      }
      const undo = Lists.reverseChanges(family, next, plan);
      Assert.equal(undo.skipped, 1);
      const result = Lists.rulesOf(family, Lists.applyChanges(family, next, undo));
      Assert.equal(result.some((x) => x.pattern === 'new.test'), false);
      for (const host of ['elsewhere.test', 'later.test']) {
        Assert.ok(result.some((x) => x.pattern === host && x.group === 'direct'));
      }
    });

    it(family + ' restores the original overlap for an unchanged batch revision', function() {
      const current = create();
      const broad = '*.group.test';
      const child = 'one.group.test';
      if (family === 'chromium') current.rules.push(pattern(broad, 'PROXY'), pattern(child, 'DIRECT'));
      else {
        current.rules.proxy.push(broad);
        current.rules.direct.push(child);
      }
      for (const command of ['direct', 'remove']) {
        const rows = Lists.rulesOf(family, current);
        const plan = Lists.changeSelected(rows, rows.filter((r) => r.pattern === broad), rows, command);
        const next = Lists.applyChanges(family, current, plan);
        const undo = Lists.reverseChanges(family, next, {...plan, revision: 12}, 12);
        Assert.equal(undo.skipped, 0);
        Assert.deepEqual(Lists.applyChanges(family, next, undo), current);
      }
    });

    it(family + ' never removes half a move when a later Direct exception blocks restoration', function() {
      const current = create();
      const broad = '*.group.test';
      if (family === 'chromium') current.rules.push(pattern(broad, 'PROXY'));
      else current.rules.proxy.push(broad);
      const rows = Lists.rulesOf(family, current);
      const plan = Lists.changeSelected(rows, rows.filter((r) => r.pattern === broad), rows, 'direct');
      const moved = Lists.applyChanges(family, current, plan);
      const next = Lists.appendRules(family, moved, [{group: 'direct', pattern: 'one.group.test'}]);
      const undo = Lists.reverseChanges(family, next, {...plan, revision: 12}, 13);
      Assert.equal(undo.skipped, 1);
      Assert.deepEqual(Lists.applyChanges(family, next, undo), next);
    });

    it(family + ' refuses destructive undo when the rule may have been recreated', function() {
      const add = [{pattern: 'added.test', group: 'proxy'}];
      const original = {add, remove: [], revision: 8};
      const next = Lists.appendRules(family, create(), [{pattern: 'renamed.test', group: 'proxy'}, ...add]);
      const undo = Lists.reverseChanges(family, next, original, 10);
      Assert.equal(undo.remove.length, 0);
      Assert.equal(undo.skipped, 1);
      Assert.deepEqual(Lists.applyChanges(family, next, undo), next);
    });

    it(family + ' flags both conflicting legacy sections before download and before partial import', function() {
      const current = create();
      if (family === 'chromium') current.rules.push(pattern('one.never.test', 'PROXY'));
      else current.rules.proxy.push('one.never.test');
      const exported = Lists.textExport(Lists.rulesOf(family, current), 'legacy');
      Assert.equal(exported.conflicts, 2);
      const review = Lists.preview(exported.text, 'legacy', []);
      Assert.deepEqual(review.conflictGroups, {proxy: 1, direct: 1, whitelist: 0});
      Assert.equal(review.conflicts.length, 2);
      Assert.equal(review.whitelist, 1);
      const clean = Lists.textExport(Lists.rulesOf(family, create()), 'legacy');
      Assert.equal(clean.conflicts, 0);
    });

    it(family + ' accepts protected-only replacement while requiring removal review', async function() {
      const current = create();
      current.rulePolicy = {groups: [], assignments: [{profileId: 'target', pattern: 'original.test'}]};
      const edit = await Lists.replaceSection(family, current, 'proxy', 'original.test\noriginal.test');
      Assert.equal(edit.error, undefined);
      Assert.equal(edit.protectedOnly, true);
      Assert.equal(edit.add.length, 0);
      Assert.deepEqual(edit.remove.map((r) => r.pattern), ['saved.test']);
      const after = Lists.applyChanges(family, current, edit);
      Assert.deepEqual(after.rulePolicy, current.rulePolicy);
      Assert.ok(Lists.rulesOf(family, after).some((r) => r.pattern === 'original.test'));
      Assert.equal((await Lists.replaceSection(family, current, 'proxy', '# not a rule')).error,
          'bulkEmptyReplace');
    });

    it(family + ' binds undo to the saved slot and preserves a later unrelated addition', function() {
      const Actions = require('../../shared/rule-actions');
      const doc = {defaultView: {setTimeout() {}, clearTimeout() {}}};
      const current = create();
      const plan = {add: [{pattern: 'added.test', group: 'proxy'}], remove: []};
      const after = Lists.appendRules(family, current, plan.add);
      Actions.rememberBatch(doc, plan, 3, family, after);
      const delta = Actions.previous(doc);
      const edited = Lists.appendRules(family, after, [{pattern: 'unrelated.test', group: 'proxy'}]);
      // An import in another tab can leave a name in the exact same slot.
      const foreign = Lists.reverseChanges(family, edited, delta, 5);
      Assert.equal(foreign.remove.length, 0);
      Assert.equal(foreign.skipped, 1);
      Actions.verifiedEdit(doc, 4, 5);
      const inverse = Lists.reverseChanges(family, edited, delta, 5);
      const restored = Lists.rulesOf(family, Lists.applyChanges(family, edited, inverse));
      Assert.equal(restored.some((r) => r.pattern === 'added.test'), false);
      Assert.equal(restored.some((r) => r.pattern === 'unrelated.test'), true);
      const rows = family === 'chromium' ? edited.exceptions : edited.rules.proxy;
      [rows[rows.length - 1], rows[rows.length - 2]] = [rows[rows.length - 2], rows[rows.length - 1]];
      Assert.equal(Lists.reverseChanges(family, edited, delta, 5).remove.length, 0);
      Assert.doesNotMatch(JSON.stringify(delta), /private|unrelated|disabled/);
    });

    it(family + ' counts named lists during replacement and warns before an irreversible shrink', async function() {
      const current = create();
      const names = Array.from({length: 100000 - Lists.rulesOf(family, current).length},
          (_, n) => 'm' + n + '.test');
      current.rulePolicy = {assignments: [], groups: [{domains: names, enabled: false}]};
      const next = await Lists.replaceSection(family, current, 'proxy',
          'original.test\nsaved.test\nnew.test');
      Assert.equal(next.error, 'ruleCountLimit');
      names.push('extra.test');
      const reduced = await Lists.replaceSection(family, current, 'proxy', 'saved.test');
      Assert.equal(reduced.noUndo, true);
      const after = Lists.applyChanges(family, current, reduced);
      const undo = Lists.reverseChanges(family, after, reduced);
      Assert.equal(Lists.reviewChanges(family, after, undo).error, 'ruleCountLimit');
      const sameSize = await Lists.replaceSection(family, current, 'proxy', 'saved.test\nnew.test');
      Assert.equal(sameSize.add.length, 1);
      Assert.equal(sameSize.remove.length, 1);
      Assert.equal(sameSize.noUndo, undefined);
    });

    it(family + ' copies exact hosts and three sections without metadata', function() {
      const data = Lists.textExport(Lists.rulesOf(family, create()), 'legacy');
      Assert.ok(data.text.includes('*.never.test\n====\nauto.test'));
      Assert.ok(!/disabled|private|note|PROXY/.test(data.text));
      const parsed = Lists.preview(data.text, 'legacy', []);
      Assert.equal(parsed.invalid.length + parsed.conflicts.length, 0);
      Assert.equal(parsed.direct, 1);
      Assert.equal(parsed.whitelist, 1);
      Assert.equal(parsed.proxy, family === 'chromium' ? 3 : 2);
    });
  }

  it('protects disabled, annotated and assigned hosts and detects wider conflicts', function() {
    const current = chromium();
    current.rulePolicy = {assignments: [{profileId: 'p1', pattern: 'original.test'}]};
    const rows = Lists.rulesOf('chromium', current);
    const change = Lists.changeSelected(rows, rows, rows, 'remove');
    Assert.ok(change.remove.every((x) => !['keep.test', 'disabled.test', 'original.test'].includes(x.pattern)));
    current.rules.push(pattern('*.saved.test', 'PROXY'));
    const all = Lists.rulesOf('chromium', current);
    const chosen = all.filter((x) => x.pattern === 'saved.test');
    Assert.equal(Lists.changeSelected(all, chosen, chosen, 'direct').error, 'bulkConflictReplace');
  });
});
