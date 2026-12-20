'use strict';

const Assert = require('node:assert/strict');
const Lists = require('../../shared/site-rule-list');
const Budget = require('../../shared/rule-budget');

describe('Large personal lists', function() {
  it('keeps duplicates outside the final count and yields while reviewing a pasted list', async function() {
    this.timeout(15000);
    const names = Array.from({length: 100000}, (_, i) =>
      i === 1 ? '*.family.example' : i % 20 ? 'item-' + i + '.example' : 'пример' + i + '.example');
    const seen = [];
    const result = await Lists.reviewText(names.concat(names.slice(0, 1000)).join('\r\n'), 'proxy', [], {
      pause: async (count) => { seen.push(count); },
    });
    Assert.equal(result.add.length, 100000);
    Assert.equal(result.add[1].pattern, '*.family.example');
    Assert.equal(result.duplicates, 1000);
    Assert.ok(seen.length > 10);
    Assert.equal(Budget.issue('list', result.add), null);
    Assert.equal(Budget.issue('list', result.add.concat({pattern: 'more.example', group: 'proxy'})),
        'RULE_COUNT_LIMIT');
  });

  it('displays bounded windows of large pasted text and edits only the displayed rows', function() {
    const input = Array.from({length: 100001}, (_, i) => 'example' + i + '.test');
    const page = Lists.textPages(input.join('\r\n'));
    Assert.ok(page);
    const start = page.show(1);
    Assert.equal(start.first, 1);
    Assert.equal(start.last, 100);
    Assert.equal(start.text.split('\n').length, 100);
    const target = page.show(40001);
    Assert.equal(target.text.split('\n')[0], 'example40000.test');
    page.change(target.text.replace('example40000.test', 'updated.test'));
    input[40000] = 'updated.test';
    Assert.equal(page.value(), input.join('\n'));
    const end = page.show(100001);
    Assert.equal(end.text, input[100000]);
    Assert.equal(end.last, end.total);
    page.change('first.test\nsecond.test');
    input.splice(-1, 1, 'first.test', 'second.test');
    Assert.equal(page.value(), input.join('\n'));
    Assert.equal(page.show(100001).last, 100002);
    Assert.equal(Lists.textPages('example.org'), null);
  });

  it('never applies an excerpt as the complete text on large or malformed input', function() {
    const names = 'a.example\n'.repeat(250001);
    const page = Lists.textPages(names);
    Assert.ok(page.show(1).text.length < 65537);
    Assert.equal(Lists.preview(page.value(), 'proxy', []).error, 'bulkInputLimit');
    const single = '#' + 'x'.repeat(512 * 1024);
    const huge = Lists.textPages(single);
    Assert.equal(huge.show(1).locked, true);
    Assert.equal(huge.value(), single);
    Assert.throws(() => huge.change('truncated'), /READ_ONLY/u);
  });

  it('checks a large replacement against the previous size without waiving new growth limits', async function() {
    this.timeout(15000);
    const proxy = Array.from({length: 100001}, (_, i) => 'grand-' + i + '.test');
    const config = {rules: {proxy, direct: [], whitelist: []}};
    const reviewed = await Lists.replaceSection('firefox', config, 'proxy', proxy.join('\n'));
    Assert.equal(reviewed.error, undefined);
    Assert.equal(reviewed.add.length + reviewed.remove.length, 0);
    Assert.equal(Lists.preview(proxy.join('\n'), 'proxy', []).error, 'ruleCountLimit');
  });

  it('retains the entire paste after a middle page exceeds the input limit', function() {
    const rows = Array.from({length: 5000}, (_, i) => 'example' + i + '.test');
    const page = Lists.textPages(rows.join('\n'));
    const chunk = page.show(101);
    const paste = 'a.example\n'.repeat(Lists.MAX_LINES + 5) + 'last.example\n';
    const changed = page.change(paste + chunk.text);
    Assert.ok(changed.locked);
    const value = page.value();
    Assert.equal(value.length, rows.join('\n').length + paste.length);
    Assert.ok(value.endsWith('last.example\n' + rows.slice(100).join('\n')));
    Assert.equal(Lists.preview(value, 'proxy', []).error, 'bulkInputLimit');
  });

  it('cancels a superseded review before returning stale results', async function() {
    let cancelled = false;
    const result = await Lists.reviewText('ignore.example\n'.repeat(12000), 'direct', [], {
      pause: async () => { cancelled = true; },
      cancelled: () => cancelled,
    });
    Assert.equal(cancelled, true);
    Assert.equal(result, null);
  });

  it('rebases text pages after inserting or deleting lines without losing the edited start', function() {
    for (const add of [true, false]) {
      const rows = Array.from({length: 5000}, (_, i) => 'example' + i + '.test');
      const pages = Lists.textPages(rows.join('\n'));
      const prior = pages.show(101);
      const chunk = prior.text.split('\n');
      if (add) {
        chunk.unshift('new.example');
        rows.splice(100, 0, 'new.example');
      } else {
        chunk.shift();
        rows.splice(100, 1);
      }
      const updated = pages.change(chunk.join('\n'));
      Assert.equal(updated.last, 200);
      Assert.equal(updated.text.split('\n').length, 100);
      const next = pages.show(updated.last + 1);
      const back = pages.show(next.first - 100);
      Assert.equal(back.first, 101);
      Assert.equal(back.text, rows.slice(100, 200).join('\n'));
      Assert.equal(pages.value(), rows.join('\n'));
    }
  });

  it('reads split UTF-8 input and rejects invalid text or late size overflow', async function() {
    const text = 'дом.рф\r\n*.site.example\n# note\nexample.test';
    const bytes = new TextEncoder().encode(text);
    const file = (data) => ({size: data.length, slice: (i, end) => ({
      arrayBuffer: async () => data.slice(i, end).buffer,
    })});
    Assert.equal(await Lists.readFile(file(bytes), () => false, 3), text);
    await Assert.rejects(Lists.readFile(file(Uint8Array.from([0xc3, 0x28]))));
    await Assert.rejects(Lists.readFile({size: Lists.MAX_INPUT_BYTES + 1}), /bulkInputLimit/u);
    Assert.equal(await Lists.readFile(file(bytes), () => true, 3), null);
  });

  it('prevents review of stale text during a file read and restores controls on error', async function() {
    const review = {disabled: false};
    const editor = {querySelectorAll: () => [review]};
    const file = (data) => ({size: data.length, slice: () => ({
      arrayBuffer: async () => {
        Assert.equal(review.disabled, true);
        return data.buffer;
      },
    })});
    const text = new TextEncoder().encode('domain.example');
    const pending = Lists.readEditorFile(file(text), editor);
    Assert.equal(review.disabled, true);
    Assert.equal(await pending, 'domain.example');
    Assert.equal(review.disabled, false);
    await Assert.rejects(Lists.readEditorFile(file(Uint8Array.from([0xc3])), editor), TypeError);
    Assert.equal(review.disabled, false);
    Assert.equal(await Lists.readEditorFile(file(text), editor, () => true), null);
    Assert.equal(review.disabled, false);
  });

  it('preserves section and conflict semantics in asynchronous review', async function() {
    const input = 'site.example\n*.blog.example\n====\nsub.blog.example\n====\nsite.example';
    Assert.deepEqual(await Lists.reviewText(input, 'legacy', []), Lists.preview(input, 'legacy', []));
    Assert.equal((await Lists.reviewText('#\n'.repeat(Lists.MAX_LINES + 1), 'direct', [])).error,
        'bulkInputLimit');
  });
});
