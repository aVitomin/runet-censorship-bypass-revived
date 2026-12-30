'use strict';

const Assert = require('node:assert/strict');
const Crypto = require('node:crypto');
const Fs = require('node:fs');
const Path = require('node:path');

const PROJECT_ROOT = Path.resolve(__dirname, '../..');
const TLDTS_BUNDLE_PATH = 'background/vendor/tldts/dist/index.umd.min.js';

// Reviewed npm distribution and the source of its generated suffix data.
// Update these pins only after verifying the exact package and PSL revision.
const TLDTS_PROVENANCE = Object.freeze({
  version: '7.6.10',
  sourceCommit: '2dba77d4f3e4c6bfd2cba221c824248e19f1ec60',
  pslCommit: '12c041cdee5e0c1f58bbb79e9b5bb8866d556023',
  bundleSha256: 'd1cfbe24bbda052f3d560a8e5151412971116f43b1456877a57d1b0b061f7320',
});

// Explicit package inputs only. Do not copy the assets/docs directories wholesale.
function distributionNoticeSources(target) {

  Assert.ok(['chromium', 'firefox'].includes(target), 'Unknown browser target');
  const sources = {
    LICENSE: Path.resolve(PROJECT_ROOT, '../LICENSE'),
    'THIRD_PARTY_NOTICES/NOTICE.txt':
      Path.join(PROJECT_ROOT, 'assets/notices', `${target}.txt`),
    'THIRD_PARTY_NOTICES/MPL-2.0.txt':
      Path.join(PROJECT_ROOT, 'assets/licenses/MPL-2.0.txt'),
  };
  return Object.freeze(sources);

}

function verifyTldtsProvenance({notice, inventory, lock, bundle}) {

  const {version, sourceCommit, pslCommit, bundleSha256} = TLDTS_PROVENANCE;
  for (const name of ['tldts', 'tldts-core']) {
    Assert.equal(lock.packages[`node_modules/${name}`]?.version, version,
        `Reviewed tldts provenance disagrees with the lockfile for ${name}`);
  }
  Assert.equal(Crypto.createHash('sha256').update(bundle).digest('hex'), bundleSha256,
      'Packaged tldts UMD SHA-256 disagrees with the reviewed bundle');

  const source = `https://github.com/remusao/tldts/tree/${sourceCommit}`;
  const pslSource = `https://github.com/publicsuffix/list/tree/${pslCommit}`;
  const pslData = `https://raw.githubusercontent.com/publicsuffix/list/${pslCommit}/public_suffix_list.dat`;
  const lines = notice.split(/\r?\n/u);
  for (const [prefix, expected] of [
    ['tldts / tldts-core ', `tldts / tldts-core ${version}`],
    ['Source: https://github.com/remusao/tldts/', `Source: ${source}`],
    ['Source: https://github.com/publicsuffix/list/', `Source: ${pslSource}`],
    ['Source form: ', `Source form: ${pslData}`],
    ['This is the publicsuffix submodule revision selected by tldts ',
      `This is the publicsuffix submodule revision selected by tldts v${version}.`],
  ]) {
    Assert.deepEqual(lines.filter((line) => line.startsWith(prefix)), [expected],
        `Packaged notice disagrees with reviewed provenance: ${prefix.trim()}`);
  }
  const normalizedInventory = inventory.replace(/\r\n/gu, '\n');
  for (const expected of [
    `[tldts ${version}](${source})`,
    `[Pinned PSL source](${pslData})`,
    `The tldts \`v${version}\` publicsuffix submodule pins\n\`${pslCommit}\`.`,
    `[LICENSE](https://github.com/publicsuffix/list/blob/${pslCommit}/LICENSE)`,
  ]) {
    Assert.ok(normalizedInventory.includes(expected),
        'Distribution inventory disagrees with reviewed tldts provenance');
  }

}

function verifyDistributionNotices(packageRoot, target) {

  const sources = distributionNoticeSources(target);
  const expectedNames = Object.keys(sources)
      .filter((name) => name.startsWith('THIRD_PARTY_NOTICES/'))
      .map((name) => Path.basename(name)).sort();
  const directory = Path.join(packageRoot, 'THIRD_PARTY_NOTICES');
  Assert.ok(Fs.existsSync(directory), 'Missing distribution notice directory');
  Assert.equal(Fs.lstatSync(directory).isSymbolicLink(), false);
  Assert.deepEqual(Fs.readdirSync(directory).sort(), expectedNames,
      'Unexpected or missing distribution notice');

  // tldts already ships its own license; verify it without duplicating the text.
  const required = Object.assign({}, sources, {
    'background/vendor/tldts/LICENSE':
      Path.join(PROJECT_ROOT, 'node_modules/tldts/LICENSE'),
  });
  for (const [relativePath, source] of Object.entries(required)) {
    const file = Path.join(packageRoot, relativePath);
    Assert.ok(Fs.existsSync(file), `Missing distribution license: ${relativePath}`);
    Assert.equal(Fs.lstatSync(file).isFile(), true,
        `Distribution license must be a regular file: ${relativePath}`);
    const expected = Fs.readFileSync(source);
    Assert.ok(expected.length > 0, `Empty license source: ${relativePath}`);
    Assert.ok(Fs.readFileSync(file).equals(expected),
        `Changed distribution license bytes: ${relativePath}`);
  }
  const bundle = Path.join(packageRoot, TLDTS_BUNDLE_PATH);
  Assert.ok(Fs.lstatSync(bundle).isFile(), 'Packaged tldts UMD must be a regular file');
  verifyTldtsProvenance({
    notice: Fs.readFileSync(Path.join(directory, 'NOTICE.txt'), 'utf8'),
    inventory: Fs.readFileSync(Path.join(PROJECT_ROOT, 'assets/README.md'), 'utf8'),
    lock: JSON.parse(Fs.readFileSync(Path.join(PROJECT_ROOT, 'package-lock.json'), 'utf8')),
    bundle: Fs.readFileSync(bundle),
  });
  return Object.keys(required).length;

}

module.exports = Object.freeze({
  TLDTS_BUNDLE_PATH, distributionNoticeSources, verifyDistributionNotices, verifyTldtsProvenance,
});
