'use strict';


const Assert = require('assert');
const Fs = require('fs');
const Os = require('os');
const Path = require('path');
const Templates = require('../../templates-data');
const {TLDTS_BUNDLE_PATH, distributionNoticeSources, verifyDistributionNotices} =
  require('../../tooling/distribution-notices');

const PACKAGED_CHROMIUM_ROOT = Path.resolve(
    __dirname,
    '..',
    '..',
    '..',
    'build',
    'chromium',
);

const CHROMIUM_SOURCE_ROOT = Path.resolve(__dirname, '..');
const CHROMIUM_LOCALES = Object.freeze(['en', 'ru']);
const EXPECTED_CHROMIUM_VERSION = Templates.contexts.chromium.storeVersion;
const EXPECTED_CHROMIUM_VERSION_NAME = Templates.contexts.chromium.version;
const NOTICE_SOURCES = distributionNoticeSources('chromium');
const PACKAGE_SOURCE_COPIES = Object.freeze({
  'background/common/anticensority-source.js': '../shared/anticensority-source.js',
  'background/common/rule-policy.js': '../shared/rule-policy.js',
  'background/common/rule-store.js': '../shared/rule-store.js',
  'background/common/rule-budget.js': '../shared/rule-budget.js',
  'background/common/routing-contract.js': '../shared/routing-contract.js',
  'pages/shared/popup-surface.css': '../shared/popup-surface.css',
  'pages/shared/rule-actions.js': '../shared/rule-actions.js',
  'pages/shared/profile-editor.js': '../shared/profile-editor.js',
  'pages/shared/site-rule-list.js': '../shared/site-rule-list.js',
  'pages/shared/site-rule-list.css': '../shared/site-rule-list.css',
  'pages/shared/warp-proxy.js': 'pages/shared/warp-proxy.js',
});
const EXPECTED_ICONS = ['active', 'busy', 'external', 'loading', 'off', 'warning']
    .flatMap((state) => [16, 19, 20, 32, 38].map((size) =>
      `icons/action-${state}-${size}.png`,
    )).concat([
      'icons/action-active-48.png',
      'icons/action-active-64.png',
      'icons/action-active-128.png',
    ]);
const EXPECTED_FILES = new Set([
  ...CHROMIUM_LOCALES.map((locale) => `_locales/${locale}/messages.json`),
  ...EXPECTED_ICONS,
  ...Object.keys(NOTICE_SOURCES),
  ...Object.keys(PACKAGE_SOURCE_COPIES),
  'background/action-status.js',
  'background/common/antifilter-source.js',
  'background/common/antizapret-pac.js',
  'background/common/configuration-transfer-ui.js',
  'background/common/configuration-transfer.js',
  'background/common/domain-block-codec.js',
  'background/common/domain-candidate-store.js',
  'background/common/domain-source-policy.js',
  'background/common/domain-stream-import.js',
  'background/common/provider-dataset.js',
  'background/configuration-transfer.js',
  'background/domain-provider-pac.js',
  'background/effective-config.js',
  'background/hash.js',
  'background/pac-artifacts.js',
  'background/pac-cook.js',
  'background/pac-download.js',
  'background/pac-mods.js',
  'background/pac-providers.js',
  'background/periodic-update.js',
  'background/proxy-auth.js',
  'background/proxy-health.js',
  'background/proxy-settings.js',
  `background/${Templates.contexts.chromium.workerFile}`,
  'background/site-scope.js',
  'background/state.js',
  'background/storage.js',
  'background/vendor/tldts/LICENSE',
  'background/vendor/tldts/dist/index.umd.min.js',
  'manifest.json',
  'pages/options/index.html',
  'pages/options/index.js',
  'pages/options/options.css',
  'pages/popup/index.html',
  'pages/popup/index.js',
  'pages/popup/popup.css',
  'pages/resources/index.html',
  'pages/resources/index.js',
  'pages/shared/i18n.js',
  'pages/shared/options-setup.css',
  'pages/shared/routing-data-status.css',
  'pages/shared/routing-data-status.js',
  'pages/shared/rpc-client.js',
  'pages/shared/site-resources-ui.js',
  'pages/shared/site-resources.css',
  'pages/shared/site-resources.js',
  'pages/shared/ui-theme.css',
  'pages/shared/ui-theme.js',
  'pages/shared/ui-tokens.css',
]);

const ALLOWED_RUNTIME_DIRECTORIES = new Set([
  'background/vendor/tldts/dist',
]);

const FORBIDDEN_DIRECTORIES = new Set([
  '.git',
  '.github',
  '.idea',
  '.tmp',
  '.vscode',
  '__tests__',
  'browser-profile',
  'browser-profiles',
  'build',
  'coverage',
  'dist',
  'fixture',
  'fixtures',
  'log',
  'logs',
  'netlog',
  'netlogs',
  'node_modules',
  'profile',
  'profiles',
  'temp',
  'test',
  'tests',
  'tmp',
]);

const FORBIDDEN_EXTENSIONS = new Set([
  '.bak',
  '.crx',
  '.key',
  '.log',
  '.map',
  '.markdown',
  '.md',
  '.orig',
  '.p12',
  '.pem',
  '.pfx',
  '.rej',
  '.swo',
  '.swp',
  '.temp',
  '.tmp',
  '.xpi',
  '.zip',
]);

const FORBIDDEN_FILES = new Set([
  '.ds_store',
  '.editorconfig',
  '.env',
  '.gitattributes',
  '.gitignore',
  'desktop.ini',
  'thumbs.db',
]);

function isLicenseFile(fileName) {

  return /^(?:copying|licen[cs]e|notice)(?:[._-].*)?$/i.test(fileName);

}

function getForbiddenDirectoryReason(relativePath) {

  const normalized = relativePath.replace(/\\/g, '/').toLowerCase();
  if (ALLOWED_RUNTIME_DIRECTORIES.has(normalized)) {
    return null;
  }
  const directoryName = normalized.split('/').filter(Boolean).pop() || '';
  if (FORBIDDEN_DIRECTORIES.has(directoryName)) {
    return `repository-only directory: ${directoryName}`;
  }
  return null;

}

function getForbiddenReason(relativePath) {

  const normalized = relativePath.replace(/\\/g, '/');
  const parts = normalized.split('/').filter(Boolean);
  const fileName = parts[parts.length - 1] || '';
  const lowerFileName = fileName.toLowerCase();

  for (let index = 0; index < parts.length - 1; index += 1) {
    const directoryPath = parts.slice(0, index + 1).join('/');
    const reason = getForbiddenDirectoryReason(directoryPath);
    if (reason) {
      return reason;
    }
  }

  if (isLicenseFile(fileName)) {
    return null;
  }
  if (FORBIDDEN_FILES.has(lowerFileName) || lowerFileName.startsWith('.git')) {
    return `repository or editor metadata: ${fileName}`;
  }
  if (/^net-?log(?:\.|-|_|$)/i.test(fileName)) {
    return `network log: ${fileName}`;
  }
  if (fileName.endsWith('~')) {
    return `temporary editor file: ${fileName}`;
  }

  const extension = Path.extname(lowerFileName);
  if (FORBIDDEN_EXTENSIONS.has(extension)) {
    return `repository-only file type: ${extension}`;
  }
  return null;

}

function listPackageEntries(root) {

  const entries = [];

  function visit(directory, relativeDirectory = '') {

    const children = Fs.readdirSync(directory, {withFileTypes: true})
        .sort((left, right) => left.name.localeCompare(right.name, 'en'));
    for (const child of children) {
      const relativePath = relativeDirectory ?
        `${relativeDirectory}/${child.name}` : child.name;
      const absolutePath = Path.join(directory, child.name);
      if (child.isSymbolicLink()) {
        entries.push({path: relativePath, reason: 'symbolic link'});
      } else if (child.isDirectory()) {
        const reason = getForbiddenDirectoryReason(relativePath);
        if (reason) {
          entries.push({path: relativePath, reason});
        } else {
          visit(absolutePath, relativePath);
        }
      } else if (child.isFile()) {
        entries.push({path: relativePath, reason: getForbiddenReason(relativePath)});
      } else {
        entries.push({path: relativePath, reason: 'unsupported filesystem entry'});
      }
    }

  }

  visit(root);
  return entries;

}

function verifyPackageIntegrity(root) {

  Assert.ok(Fs.existsSync(root), `Missing Chromium package directory: ${root}`);
  Assert.ok(Fs.lstatSync(root).isDirectory(), `Not a regular directory: ${root}`);
  const entries = listPackageEntries(root);
  const forbidden = entries.filter(({reason}) => reason);
  if (forbidden.length > 0) {
    const details = forbidden
        .map(({path, reason}) => `- ${path} (${reason})`)
        .join('\n');
    throw new Error(`Forbidden Chromium package entries:\n${details}`);
  }
  const actual = new Set(entries.map(({path}) => path));
  const missing = [...EXPECTED_FILES].filter((path) => !actual.has(path)).sort();
  const unexpected = [...actual].filter((path) => !EXPECTED_FILES.has(path)).sort();
  if (missing.length || unexpected.length) {
    const details = [
      ...missing.map((path) => `- missing ${path}`),
      ...unexpected.map((path) => `- unexpected ${path}`),
    ].join('\n');
    throw new Error(`Chromium package inventory mismatch:\n${details}`);
  }
  verifyDistributionNotices(root, 'chromium');
  for (const [relativePath, sourcePath] of Object.entries(PACKAGE_SOURCE_COPIES)) {
    const source = Fs.readFileSync(Path.resolve(CHROMIUM_SOURCE_ROOT, sourcePath));
    const packaged = Fs.readFileSync(Path.join(root, relativePath));
    Assert.ok(packaged.equals(source),
        `Packaged Chromium file differs from its source: ${relativePath}`);
  }
  return entries.length;

}

function verifyPackagedLocalesMatchSources(
    root,
    sourceRoot = CHROMIUM_SOURCE_ROOT,
) {

  for (const locale of CHROMIUM_LOCALES) {
    const relativePath = `_locales/${locale}/messages.json`;
    const sourcePath = Path.join(sourceRoot, ...relativePath.split('/'));
    const packagedPath = Path.join(root, ...relativePath.split('/'));
    Assert.ok(Fs.existsSync(sourcePath), `Missing Chromium locale source: ${sourcePath}`);
    Assert.ok(
        Fs.existsSync(packagedPath),
        `Missing packaged Chromium locale: ${packagedPath}`,
    );
    Assert.ok(
        Fs.readFileSync(packagedPath).equals(Fs.readFileSync(sourcePath)),
        `Packaged Chromium locale does not match its Chromium source: ${relativePath}`,
    );
  }
  return CHROMIUM_LOCALES.length;

}

function verifyPackagedManifestIdentity(root) {

  const manifestPath = Path.join(root, 'manifest.json');
  Assert.ok(
      Fs.existsSync(manifestPath),
      `Missing Chromium manifest: ${manifestPath}`,
  );
  const manifest = JSON.parse(Fs.readFileSync(manifestPath, 'utf8'));
  Assert.strictEqual(manifest.version, EXPECTED_CHROMIUM_VERSION);
  Assert.strictEqual(manifest.version_name, EXPECTED_CHROMIUM_VERSION_NAME);
  Assert.strictEqual(manifest.minimum_chrome_version, '108');
  const worker = `background/service-worker-${manifest.version}.js`;
  Assert.strictEqual(manifest.background.service_worker, worker);
  const source = Fs.readFileSync(Path.join(CHROMIUM_SOURCE_ROOT, 'background', 'service-worker.js'));
  Assert.ok(Fs.readFileSync(Path.join(root, worker)).equals(source),
      'Versioned Chromium worker differs from its source');
  return {
    version: manifest.version,
    versionName: manifest.version_name,
  };

}

if (typeof describe === 'function') {
  describe('Chromium package integrity', function() {

    function writePackageFixture(root) {

      const sourceFiles = Object.assign({}, NOTICE_SOURCES, {
        'background/vendor/tldts/LICENSE':
          Path.resolve(__dirname, '../../../node_modules/tldts/LICENSE'),
        [TLDTS_BUNDLE_PATH]: Path.resolve(__dirname, '../../../node_modules/tldts/dist/index.umd.min.js'),
      });
      for (const name of EXPECTED_FILES) {
        const destination = Path.join(root, name);
        Fs.mkdirSync(Path.dirname(destination), {recursive: true});
        if (sourceFiles[name]) {
          Fs.copyFileSync(sourceFiles[name], destination);
        } else if (PACKAGE_SOURCE_COPIES[name]) {
          Fs.copyFileSync(
              Path.resolve(CHROMIUM_SOURCE_ROOT, PACKAGE_SOURCE_COPIES[name]),
              destination,
          );
        } else {
          Fs.writeFileSync(destination, '');
        }
      }

    }

    it('rejects repository-only QA and audit documents', function() {

      const paths = [
        'ACTION_STATUS_BROWSER_QA.md',
        'PAC_FAILURE_BROWSER_QA.md',
        'PERFORMANCE_AUDIT.md',
        'docs/architecture-audit.markdown',
      ];
      for (const relativePath of paths) {
        Assert.ok(getForbiddenReason(relativePath), relativePath);
      }

    });

    it('rejects tests, logs, profiles, source maps, and metadata', function() {

      const paths = [
        'test/pac-fixture.js',
        'fixtures/provider.pac',
        'logs/browser.log',
        'browser-profile/Default/Preferences',
        'pages/popup/index.js.map',
        'pages/dist/runtime.js',
        '.git/config',
        '.vscode/settings.json',
        'NetLog.json',
        'temporary.tmp',
      ];
      for (const relativePath of paths) {
        Assert.ok(getForbiddenReason(relativePath), relativePath);
      }

    });

    it('allows the required tldts runtime distribution', function() {

      Assert.strictEqual(
          getForbiddenReason('background/vendor/tldts/dist/index.umd.min.js'),
          null,
      );

    });

    it('allows required license files', function() {

      Assert.strictEqual(getForbiddenReason('vendor/LICENSE'), null);
      Assert.strictEqual(getForbiddenReason('vendor/LICENSE.md'), null);
      Assert.strictEqual(getForbiddenReason('NOTICE.txt'), null);

    });

    it('requires complete distribution notices in the package gate', function() {

      const packageRoot = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'chromium-notices-'));
      try {
        writePackageFixture(packageRoot);
        Assert.strictEqual(verifyPackageIntegrity(packageRoot), EXPECTED_FILES.size);
        Fs.appendFileSync(Path.join(packageRoot, 'THIRD_PARTY_NOTICES/MPL-2.0.txt'), '\n');
        Assert.throws(() => verifyPackageIntegrity(packageRoot), /Changed distribution license bytes/);
      } finally {
        Fs.rmSync(packageRoot, {recursive: true, force: true});
      }

    });

    it('rejects unexpected runtime files and requires the shared routing contract', function() {

      const packageRoot = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'chromium-inventory-'));
      try {
        writePackageFixture(packageRoot);
        const unexpected = Path.join(packageRoot, 'pages/unexpected.json');
        Fs.writeFileSync(unexpected, '{}');
        Assert.throws(() => verifyPackageIntegrity(packageRoot), /unexpected pages\/unexpected\.json/);
        Fs.unlinkSync(unexpected);
        Fs.unlinkSync(Path.join(packageRoot, 'background/common/routing-contract.js'));
        Assert.throws(
            () => verifyPackageIntegrity(packageRoot),
            /missing background\/common\/routing-contract\.js/,
        );
      } finally {
        Fs.rmSync(packageRoot, {recursive: true, force: true});
      }

    });

    for (const relativePath of [
      'background/common/rule-policy.js',
      'background/common/rule-store.js',
      'background/common/rule-budget.js',
      'background/common/routing-contract.js',
      'pages/shared/popup-surface.css',
      'pages/shared/rule-actions.js',
      'pages/shared/profile-editor.js',
      'pages/shared/site-rule-list.js',
      'pages/shared/site-rule-list.css',
      'pages/shared/warp-proxy.js',
    ]) {
      it(`rejects different bytes at the expected package path ${relativePath}`, function() {

        const packageRoot = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'chromium-source-copy-'));
        try {
          writePackageFixture(packageRoot);
          Assert.strictEqual(verifyPackageIntegrity(packageRoot), EXPECTED_FILES.size);
          const packagedPath = Path.join(packageRoot, relativePath);
          const bytes = Fs.readFileSync(packagedPath);
          bytes[0] ^= 0x01;
          Fs.writeFileSync(packagedPath, bytes);
          Assert.throws(() => verifyPackageIntegrity(packageRoot), {
            message: `Packaged Chromium file differs from its source: ${relativePath}`,
          });
        } finally {
          Fs.rmSync(packageRoot, {recursive: true, force: true});
        }

      });
    }

    it('rejects stale worker URLs and code in a new Chromium release', function() {

      const root = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'chromium-worker-'));
      try {
        const file = Path.join(root, 'manifest.json');
        const worker = `background/service-worker-${EXPECTED_CHROMIUM_VERSION}.js`;
        const manifest = {
          version: EXPECTED_CHROMIUM_VERSION,
          version_name: EXPECTED_CHROMIUM_VERSION_NAME,
          minimum_chrome_version: '108',
          background: {service_worker: 'background/service-worker.js'},
        };
        Fs.writeFileSync(file, JSON.stringify(manifest));
        Assert.throws(() => verifyPackagedManifestIdentity(root), Assert.AssertionError);
        manifest.background.service_worker = worker;
        Fs.writeFileSync(file, JSON.stringify(manifest));
        Fs.mkdirSync(Path.join(root, 'background'));
        Fs.writeFileSync(Path.join(root, worker), '// old entrypoint');
        Assert.throws(() => verifyPackagedManifestIdentity(root), /differs from its source/);
        Fs.copyFileSync(Path.join(CHROMIUM_SOURCE_ROOT, 'background/service-worker.js'), Path.join(root, worker));
        verifyPackagedManifestIdentity(root);
      } finally {
        Fs.rmSync(root, {recursive: true, force: true});
      }

    });

    it('requires packaged locales to match the Chromium sources', function() {

      const packageRoot = Fs.mkdtempSync(
          Path.join(Os.tmpdir(), 'runet-chromium-locales-'),
      );
      try {
        for (const locale of CHROMIUM_LOCALES) {
          const relativePath = `_locales/${locale}/messages.json`;
          const sourcePath = Path.join(
              CHROMIUM_SOURCE_ROOT,
              ...relativePath.split('/'),
          );
          const packagedPath = Path.join(
              packageRoot,
              ...relativePath.split('/'),
          );
          Fs.mkdirSync(Path.dirname(packagedPath), {recursive: true});
          Fs.copyFileSync(sourcePath, packagedPath);
        }

        Assert.strictEqual(
            verifyPackagedLocalesMatchSources(packageRoot),
            CHROMIUM_LOCALES.length,
        );

        Fs.appendFileSync(
            Path.join(packageRoot, '_locales', 'en', 'messages.json'),
            '\n',
        );
        Assert.throws(
            () => verifyPackagedLocalesMatchSources(packageRoot),
            /does not match its Chromium source/,
        );
      } finally {
        Fs.rmSync(packageRoot, {recursive: true, force: true});
      }

    });

  });
}

if (require.main === module) {
  const fileCount = verifyPackageIntegrity(PACKAGED_CHROMIUM_ROOT);
  const manifestIdentity = verifyPackagedManifestIdentity(PACKAGED_CHROMIUM_ROOT);
  const localeCount = verifyPackagedLocalesMatchSources(PACKAGED_CHROMIUM_ROOT);
  console.log(`Verified Chromium package integrity: ${fileCount} files.`);
  console.log(
      'Verified packaged Chromium version: ' +
      `${manifestIdentity.version} (${manifestIdentity.versionName}).`,
  );
  console.log(
      `Verified packaged Chromium locales: ${localeCount} source-identical files.`,
  );
}

module.exports = {
  getForbiddenDirectoryReason,
  getForbiddenReason,
  listPackageEntries,
  PACKAGED_CHROMIUM_ROOT,
  verifyPackageIntegrity,
  verifyPackagedManifestIdentity,
  verifyPackagedLocalesMatchSources,
};
