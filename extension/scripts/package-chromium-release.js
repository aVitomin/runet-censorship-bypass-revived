'use strict';

const Assert = require('node:assert');
const ChildProcess = require('node:child_process');
const Crypto = require('node:crypto');
const Fs = require('node:fs');
const Path = require('node:path');
const Templates = require('../src/templates-data');
const FirefoxRelease = require('./package-firefox-release');
const {resolveRepositoryRoot} = require('../src/tooling/repository-root');

const PROJECT_ROOT = Path.resolve(__dirname, '..');
const REPOSITORY_ROOT = resolveRepositoryRoot(PROJECT_ROOT);
const BUILD_ROOT = Path.join(PROJECT_ROOT, 'build', 'chromium');
const RELEASE_ROOT = Path.join(PROJECT_ROOT, 'dist', 'chromium-release');

function runGit(args) {

  const result = ChildProcess.spawnSync('git', args, {
    cwd: REPOSITORY_ROOT,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    windowsHide: true,
  });
  if (result.status !== 0) {
    throw new Error('Git command failed while creating the Chromium release.');
  }
  return result.stdout.trim();

}

function assertCleanTrackedTree() {

  if (runGit(['status', '--porcelain=v1', '--untracked-files=normal']) !== '') {
    throw new Error('Chromium release packaging requires a clean tracked tree.');
  }

}

function runChromiumBuild() {

  for (const args of [
    ['./node_modules/gulp/bin/gulp.js', 'buildChromium'],
    ['./src/chromium/test/verify-runtime-icons.js'],
    ['./src/chromium/test/verify-package-integrity.js'],
  ]) {
    const result = ChildProcess.spawnSync(process.execPath, args, {
      cwd: PROJECT_ROOT,
      stdio: 'inherit',
      windowsHide: true,
    });
    if (result.status !== 0) {
      throw new Error('Chromium release build failed.');
    }
  }

}

function releaseIdentity() {

  const manifest = JSON.parse(Fs.readFileSync(
      Path.join(BUILD_ROOT, 'manifest.json'),
      'utf8',
  ));
  const expectedVersion = Templates.contexts.chromium.storeVersion;
  const expectedVersionName = Templates.contexts.chromium.version;
  Assert.strictEqual(manifest.version, expectedVersion);
  Assert.strictEqual(manifest.version_name, expectedVersionName);
  const shortSha = runGit(['rev-parse', '--short=7', 'HEAD']);
  return Object.freeze({shortSha, version: manifest.version});

}

function archiveName(version, shortSha) {

  // Git extends --short=7 when seven characters would be ambiguous.
  Assert.match(shortSha, /^[0-9a-f]{7,40}$/u);
  Assert.match(version, /^\d+(?:\.\d+){0,3}$/u);
  return `runet-censorship-bypass-chromium-${version}-${shortSha}.zip`;

}

function createRelease() {

  const identity = releaseIdentity();
  const filename = archiveName(identity.version, identity.shortSha);
  const archive = FirefoxRelease.createDeterministicZip(
      FirefoxRelease.listDirectoryEntries(BUILD_ROOT),
  );
  const sha256 = Crypto.createHash('sha256').update(archive).digest('hex');
  return Object.freeze({archive, filename, sha256, ...identity});

}

function writeRelease(release) {

  if (Fs.existsSync(RELEASE_ROOT) && Fs.readdirSync(RELEASE_ROOT).length !== 0) {
    throw new Error('Chromium release output already exists; refusing overwrite.');
  }
  Fs.mkdirSync(RELEASE_ROOT, {recursive: true});
  Fs.writeFileSync(
      Path.join(RELEASE_ROOT, release.filename),
      release.archive,
      {flag: 'wx'},
  );
  const checksumName = `${release.filename}.sha256.txt`;
  Fs.writeFileSync(
      Path.join(RELEASE_ROOT, checksumName),
      `${release.sha256}  ${release.filename}\n`,
      {flag: 'wx'},
  );
  return checksumName;

}

function main() {

  assertCleanTrackedTree();
  const first = FirefoxRelease.verifiedBuild(process.argv.slice(2), runChromiumBuild,
      createRelease, (left, right) => {
        Assert.deepStrictEqual(left.archive, right.archive,
            'Chromium release ZIP is not deterministic.');
        Assert.strictEqual(left.sha256, right.sha256);
      });
  const checksumName = writeRelease(first);
  console.log(JSON.stringify({
    deterministicRebuilds: 2,
    outputDirectory: Path.relative(REPOSITORY_ROOT, RELEASE_ROOT)
        .split(Path.sep).join('/'),
    release: {
      checksumFilename: checksumName,
      filename: first.filename,
      sha256: first.sha256,
      size: first.archive.length,
    },
    version: first.version,
  }, null, 2));

}

module.exports = Object.freeze({archiveName});

if (require.main === module) {
  try {
    main();
  } catch (error) {
    console.error(error && error.message ? error.message : 'Release build failed.');
    process.exitCode = 1;
  }
}
