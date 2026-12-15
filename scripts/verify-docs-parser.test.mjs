import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync, spawnSync} from 'node:child_process';

import {
  inlineMarkdownLinkPattern,
  stripHtmlTags,
} from './verify-docs-parser.mjs';

test('inline Markdown links retain supported escaping and nested parentheses', () => {
  const source = String.raw`[one](docs/a\ file.md) [two](docs/(nested).md "title")`;
  const matches = [...source.matchAll(inlineMarkdownLinkPattern)];

  assert.deepEqual(matches.map((match) => match[2] ?? match[3]), [
    String.raw`docs/a\ file.md`,
    'docs/(nested).md',
  ]);
});

test('inline Markdown link matching handles a long unmatched escape sequence', () => {
  const source = `[label](${String.raw`\!`.repeat(20_000)}`;

  assert.deepEqual([...source.matchAll(inlineMarkdownLinkPattern)], []);
});

test('documentation preflight checks a renamed guide and new files without staging', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rucb-docs-'));
  t.after(() => fs.rmSync(root, {recursive: true, force: true}));
  const write = (name, text) => fs.writeFileSync(path.join(root, name), text);
  const git = (...args) => execFileSync('git', args, {cwd: root});
  fs.mkdirSync(path.join(root, 'scripts'));
  for (const file of ['verify-docs.mjs', 'verify-docs-parser.mjs']) {
    fs.copyFileSync(new URL(file, import.meta.url), path.join(root, 'scripts', file));
  }
  git('init', '--quiet');
  write('.gitignore', '.local/\n');
  write('old.md', '# Guide');
  write('removed.md', '# Removed');
  git('add', '--', '.');
  const index = git('ls-files', '--stage', '-z');
  fs.renameSync(path.join(root, 'old.md'), path.join(root, 'new guide.md'));
  fs.unlinkSync(path.join(root, 'removed.md'));
  // The fixture has no product release docs. Their baseline diagnostics stay the same.
  function findings() {
    const result = spawnSync(process.execPath, ['scripts/verify-docs.mjs'], {cwd: root, encoding: 'utf8'});
    assert.match(result.stderr, /Documentation integrity failed/u);
    return result.stderr.split(/\r?\n/u).filter((line) => line.startsWith('- '));
  }
  const baseline = findings();
  fs.mkdirSync(path.join(root, '.local'));
  write('.local/private.md', '[missing](ignored-target.md)');
  write('report.md', '[old](old.md) and [missing](missing.md)');
  assert.deepEqual(findings(), [
    ...baseline,
    '- report.md:1: old.md — relative target does not exist',
    '- report.md:1: missing.md — relative target does not exist',
  ]);
  write('report.md', '[guide](<new guide.md>#guide)');
  assert.deepEqual(findings(), baseline);
  // The paths stay fixed when the release changes. Keep immutable historical references valid.
  fs.mkdirSync(path.join(root, 'docs', 'user'), { recursive: true });
  const repo = 'aVitomin/runet-censorship-bypass-revived';
  const page = 'docs/user/SCREENSHOTS.md';
  write('README.md', '[Report](report.md)');
  const beforeGallery = findings();
  const web = `https://github.com/${repo}/blob/main/${page}`;
  const raw = `https://raw.githubusercontent.com/${repo}/main/${page}`;
  write(page, '# Screenshots 1.3.0\n## English');
  write('report.md', `[English](${web}#english)\n${raw}\n[Old](https://github.com/${repo}/blob/v1.0.0/docs/old.md)`);
  const current = findings();
  assert.ok(current.every((line) => beforeGallery.includes(line)));
  write(page, '# Screenshots 2.0.0\n## English');
  assert.deepEqual(findings(), current);
  write(page, '# Screenshots');
  assert.ok(findings().some((line) => line.includes('heading anchor does not exist')));
  write('report.md', raw.replace('SCREENSHOTS', 'Screenshots'));
  assert.ok(findings().some((line) => line.includes('incorrect filename case')));
  write('report.md', web.replace('/main/', '/development/'));
  assert.ok(findings().some((line) => line.includes('default branch is main')));
  fs.mkdirSync(path.join(root, '.github'));
  write('.github/links.yml', `url: ${raw.replace('SCREENSHOTS', 'GONE')}`);
  // An isolated cycle must fail even though every individual link resolves.
  write('README.md', '[Index](docs/index.md)');
  write('docs/index.md', '[Screenshots](user/SCREENSHOTS.md)');
  write('docs/a.md', '[B](b.md)');
  write('docs/b.md', '[A](a.md)');
  const unreachable = () => findings().filter((line) => line.includes('no path from README'));
  assert.deepEqual(unreachable().map((line) => line.split(':')[0]), ['- docs/a.md', '- docs/b.md']);
  write('docs/index.md', '[Screenshots](user/SCREENSHOTS.md) and [A](a.md)');
  assert.deepEqual(unreachable(), []);
  fs.mkdirSync(path.join(root, 'docs', 'assets'));
  write('docs/assets/rcb-header.png', 'fixture');
  write('docs/assets/panel.png', 'fixture');
  write('docs/assets/unused.png', 'fixture');
  write('docs/a.md', '<img src="assets/rcb-header.png" alt="Cover">\n[Panel](assets/panel.png)\n[B](b.md)');
  write('report.md', '[Preview](.local/private.md)');
  const visual = findings();
  assert.ok(visual.some((line) => line.includes('private workspace files')));
  const missingBanner = (line) => line.includes('embed the current README banner');
  assert.ok(visual.some(missingBanner));
  write('README.md', '[Index](docs/index.md) and [Cover](docs/assets/rcb-header.png)');
  assert.ok(findings().some(missingBanner));
  write('README.md', '<img src="docs/assets/rcb-header.png" alt="Cover">\n[Index](docs/index.md)');
  assert.ok(!findings().some(missingBanner));
  write('README.md', '[Index](docs/index.md)');
  assert.deepEqual(visual.filter((line) => line.includes('unreferenced documentation asset'))
    .map((line) => line.split(':')[0]), ['- docs/assets/unused.png']);
  write('docs/a.md', '[B](b.md)');
  write('docs/b.md', '[Panel](assets/panel.png)');
  write('docs/index.md', '[Screenshots](user/SCREENSHOTS.md)');
  assert.equal(findings().filter((line) => line.includes('unreferenced documentation asset')).length, 3);

  const copies = ['docs/PRIVACY_1_0.md', 'docs/user/Guide.1.2.0.md', 'docs/legacy/README.md'];
  fs.mkdirSync(path.join(root, 'docs', 'legacy'));
  for (const copy of copies) write(copy, '# Duplicate');
  const stale = findings();
  assert.ok(stale.some((line) => line.includes('links.yml') && line.includes('GONE.md')));
  assert.equal(stale.filter((line) => line.includes('stable documentation path')).length, copies.length);
  assert.deepEqual(git('ls-files', '--stage', '-z'), index);
});

test('HTML tag stripping cannot recreate a nested tag sequence', () => {
  assert.equal(stripHtmlTags('<scr<script>ipt>alert</script>'), 'ipt>alert');
  assert.equal(stripHtmlTags('before <em>inside</em> after'), 'before inside after');
});
