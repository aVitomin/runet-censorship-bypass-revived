'use strict';

const Assert = require('node:assert/strict');
const Fs = require('node:fs');
const Os = require('node:os');
const Path = require('node:path');
const {TLDTS_BUNDLE_PATH, distributionNoticeSources, verifyDistributionNotices,
  verifyTldtsProvenance} = require('../distribution-notices');
const {createDeterministicZip, listDirectoryEntries} =
  require('../../../scripts/package-firefox-release');

describe('Distribution license notices', function() {

  let root;

  function fixture(target) {

    root = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'runet-license-notices-'));
    const sources = Object.assign({}, distributionNoticeSources(target), {
      'background/vendor/tldts/LICENSE':
        Path.resolve(__dirname, '../../../node_modules/tldts/LICENSE'),
    });
    for (const [name, source] of Object.entries(sources)) {
      const destination = Path.join(root, name);
      Fs.mkdirSync(Path.dirname(destination), {recursive: true});
      Fs.copyFileSync(source, destination);
    }
    const bundle = Path.join(root, TLDTS_BUNDLE_PATH);
    Fs.mkdirSync(Path.dirname(bundle), {recursive: true});
    Fs.copyFileSync(Path.resolve(__dirname, '../../../node_modules/tldts/dist/index.umd.min.js'), bundle);
    return sources;

  }

  afterEach(function() {

    if (root) {
      Fs.rmSync(root, {recursive: true, force: true});
      root = null;
    }

  });

  it('rejects an unknown browser target', function() {

    Assert.throws(() => distributionNoticeSources('other'), /Unknown browser/);

  });

  it('packages the required licenses and a browser-specific notice for each target', function() {

    const chromium = distributionNoticeSources('chromium');
    const firefox = distributionNoticeSources('firefox');
    const expected = ['LICENSE', 'THIRD_PARTY_NOTICES/MPL-2.0.txt', 'THIRD_PARTY_NOTICES/NOTICE.txt'];
    Assert.deepEqual(Object.keys(chromium).sort(), expected);
    Assert.deepEqual(Object.keys(firefox).sort(), expected);
    Assert.notEqual(chromium['THIRD_PARTY_NOTICES/NOTICE.txt'],
        firefox['THIRD_PARTY_NOTICES/NOTICE.txt']);

  });

  for (const target of ['chromium', 'firefox']) {
    it(`${target}: preserves every required notice in the archive`, function() {

      const sources = fixture(target);
      Assert.equal(verifyDistributionNotices(root, target), Object.keys(sources).length);
      const archive = createDeterministicZip(listDirectoryEntries(root));
      for (const [name, source] of Object.entries(sources)) {
        // The release writer uses stored ZIP entries, so full bytes must survive.
        Assert.ok(archive.includes(Buffer.from(name)), name);
        Assert.ok(archive.includes(Fs.readFileSync(source)), name);
      }

    });

    it(`${target}: rejects each missing notice or license`, function() {

      const sources = fixture(target);
      for (const [name, source] of Object.entries(sources)) {
        const destination = Path.join(root, name);
        Fs.unlinkSync(destination);
        Assert.throws(() => verifyDistributionNotices(root, target));
        Fs.copyFileSync(source, destination);
      }

    });

    it(`${target}: rejects empty, truncated and substituted license text`, function() {

      const sources = fixture(target);
      for (const [name, source] of Object.entries(sources)) {
        const destination = Path.join(root, name);
        for (const bytes of [Buffer.alloc(0), Fs.readFileSync(source).subarray(0, 30),
          Buffer.from('License')]) {
          Fs.writeFileSync(destination, bytes);
          Assert.throws(() => verifyDistributionNotices(root, target),
              /Changed distribution license bytes/);
        }
        Fs.copyFileSync(source, destination);
      }

    });

    it(`${target}: checks the reviewed metadata even when the archive copied the notice exactly`, function() {

      const sources = fixture(target);
      const path = sources['THIRD_PARTY_NOTICES/NOTICE.txt'];
      const notice = Fs.readFileSync(path, 'utf8');
      const inventory = Fs.readFileSync(Path.resolve(__dirname, '../../../assets/README.md'), 'utf8');
      const lockPath = Path.resolve(__dirname, '../../../package-lock.json');
      const lock = JSON.parse(Fs.readFileSync(lockPath, 'utf8'));
      const bundle = Fs.readFileSync(Path.join(root, TLDTS_BUNDLE_PATH));
      const input = {notice, inventory, lock, bundle};
      verifyTldtsProvenance(input);
      const wrongHeading = notice.replace(/tldts \/ tldts-core \d+\.\d+\.\d+/u, 'tldts / tldts-core 7.6.8');
      const dataRef = /(https:\/\/raw\.githubusercontent\.com\/publicsuffix\/list\/)[a-f0-9]{40}/u;
      const wrongData = notice.replace(dataRef, (_match, prefix) => prefix + '0'.repeat(40));
      Assert.notEqual(wrongHeading, notice);
      Assert.notEqual(wrongData, notice);
      Assert.throws(() => verifyTldtsProvenance({...input, notice: wrongHeading}), /tldts \/ tldts-core/);
      Assert.throws(() => verifyTldtsProvenance({...input, notice: wrongData}), /Source form/);
      const wrongInventory = inventory.replace(/\[tldts \d+\.\d+\.\d+\]/u, '[tldts 7.6.8]');
      Assert.throws(() => verifyTldtsProvenance({...input, inventory: wrongInventory}), /inventory/);
      for (const name of ['tldts', 'tldts-core']) {
        const changed = structuredClone(lock);
        changed.packages[`node_modules/${name}`].version = '7.6.8';
        Assert.throws(() => verifyTldtsProvenance({...input, lock: changed}), /lockfile/);
      }

    });

    it(`${target}: rejects a modified tldts bundle with otherwise matching notices`, function() {

      fixture(target);
      Fs.appendFileSync(Path.join(root, TLDTS_BUNDLE_PATH), '\n');
      Assert.throws(() => verifyDistributionNotices(root, target), /tldts UMD SHA-256/);

    });

    it(`${target}: rejects unrelated files in the notice directory`, function() {

      fixture(target);
      Fs.writeFileSync(Path.join(root, 'THIRD_PARTY_NOTICES/qa-evidence.txt'), 'fixture');
      Assert.throws(() => verifyDistributionNotices(root, target),
          /Unexpected or missing distribution notice/);

    });
  }

});
