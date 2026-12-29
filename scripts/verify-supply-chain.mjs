#!/usr/bin/env node

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { TOOLING_ROOT } from './repository-paths.mjs';
import { verifyEstablishedPatch } from './verify-supply-chain-patch.mjs';

const FALLBACK_HOURS = 168;
export const MIN_VERSION_AGE_MS = FALLBACK_HOURS * 60 * 60 * 1000;
export const AUTHORITATIVE_PACKAGE = TOOLING_ROOT;
export const DEPENDENCY_REVIEWS_PATH = 'scripts/reviewed-dependencies.json';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const expectedPackageRoots = new Set([AUTHORITATIVE_PACKAGE]);
const ignoredDirectories = new Set([
  '.git',
  '.local',
  '.tmp',
  'build',
  'coverage',
  'dist',
  'node_modules',
]);
const directSections = ['dependencies', 'devDependencies', 'optionalDependencies'];
const exactVersionPattern = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/u;
const commitShaPattern = /^[0-9a-f]{40}$/u;
const zeroSha = '0'.repeat(40);
const packageNameSource = '(?:@[a-z0-9][a-z0-9._-]*/)?[a-z0-9][a-z0-9._-]*';
const packageNamePattern = new RegExp(`^${packageNameSource}$`, 'u');
const lockPathPattern = new RegExp(`^(?:node_modules/${packageNameSource}/)*node_modules/(${packageNameSource})$`, 'u');
const integrityPattern = /^(?:sha512|sha384|sha256|sha1)-[A-Za-z0-9+/]+={0,2}$/u;
const acceptedLifecyclePackages = new Map([
  ['node_modules/fsevents', { name: 'fsevents', version: '2.3.3', optional: true }],
]);

export class SupplyChainVerificationError extends Error {
  constructor(errors) {
    super(errors.join(os.EOL));
    this.name = 'SupplyChainVerificationError';
    this.errors = errors;
  }
}

function toPosix(value) {
  return value.split(path.sep).join('/');
}

function readJson(absolutePath, relativePath, errors) {
  try {
    return JSON.parse(fs.readFileSync(absolutePath, 'utf8'));
  } catch (error) {
    errors.push(`${relativePath}: invalid JSON (${error.message})`);
    return null;
  }
}

function inventoryPackageRoots(rootDirectory) {
  const inventory = new Map();

  function walk(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (!ignoredDirectories.has(entry.name)) {
          walk(path.join(directory, entry.name));
        }
        continue;
      }
      if (!entry.isFile() || (entry.name !== 'package.json' && entry.name !== 'package-lock.json')) {
        continue;
      }
      const relativeDirectory = toPosix(path.relative(rootDirectory, directory)) || '.';
      const record = inventory.get(relativeDirectory) ?? { manifest: false, lockfile: false };
      record[entry.name === 'package.json' ? 'manifest' : 'lockfile'] = true;
      inventory.set(relativeDirectory, record);
    }
  }

  walk(rootDirectory);
  return inventory;
}

function packageNameFromLockPath(lockPath) {
  return lockPathPattern.exec(lockPath)?.[1];
}

function registryTarball(name, version) {
  const basename = name.split('/').at(-1);
  return `https://registry.npmjs.org/${name}/-/${basename}-${version}.tgz`;
}

function validIntegrity(value) {
  return typeof value === 'string'
    && value.trim() !== ''
    && value.trim().split(/\s+/u).every((token) => integrityPattern.test(token));
}

function sectionObject(document, section) {
  const value = document?.[section];
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

function sortedKeys(value) {
  return Object.keys(value).sort((left, right) => left.localeCompare(right));
}

function sameKeys(left, right) {
  const leftKeys = sortedKeys(left);
  const rightKeys = sortedKeys(right);
  return leftKeys.length === rightKeys.length
    && leftKeys.every((value, index) => value === rightKeys[index]);
}

function directSelectionsFromDocuments(manifest, lockfile) {
  const errors = [];
  const selections = new Map();
  const lockPackages = lockfile?.packages;
  const lockRoot = lockPackages?.[''];
  if (!lockRoot || typeof lockRoot !== 'object') {
    throw new SupplyChainVerificationError(['package-lock.json: packages[""] is required']);
  }

  for (const section of directSections) {
    const manifestDependencies = sectionObject(manifest, section);
    const lockDependencies = sectionObject(lockRoot, section);
    if (!sameKeys(manifestDependencies, lockDependencies)) {
      errors.push(`package-lock.json: root ${section} package set does not match package.json`);
    }
    for (const [name, specifier] of Object.entries(manifestDependencies)) {
      if (!packageNamePattern.test(name)) {
        errors.push(`package.json: unsupported package identity in ${section}`);
        continue;
      }
      if (typeof specifier !== 'string' || !exactVersionPattern.test(specifier)) {
        errors.push(`package.json: ${name} in ${section} must use an exact version pin`);
        continue;
      }
      if (selections.has(name)) {
        errors.push(`package.json: ${name} appears in more than one direct dependency section`);
        continue;
      }
      const selected = lockPackages[`node_modules/${name}`];
      if (!selected || typeof selected.version !== 'string') {
        errors.push(`package-lock.json: selected version for ${name} is required`);
        continue;
      }
      if (selected.version !== specifier) {
        errors.push(`package-lock.json: selected version for ${name} must equal package.json ${specifier}`);
        continue;
      }
      selections.set(name, { name, version: selected.version, section });
    }
  }

  if (errors.length > 0) {
    throw new SupplyChainVerificationError(errors);
  }
  return selections;
}

function validateAuthoritativeDocuments(manifest, lockfile, errors) {
  if (!Number.isInteger(lockfile?.lockfileVersion) || lockfile.lockfileVersion < 2) {
    errors.push(`${AUTHORITATIVE_PACKAGE}/package-lock.json: lockfileVersion 2 or newer is required`);
    return { selections: new Map(), packageCount: 0, lifecyclePackages: [] };
  }
  if (!lockfile.packages || typeof lockfile.packages !== 'object') {
    errors.push(`${AUTHORITATIVE_PACKAGE}/package-lock.json: packages map is required`);
    return { selections: new Map(), packageCount: 0, lifecyclePackages: [] };
  }

  let selections = new Map();
  try {
    selections = directSelectionsFromDocuments(manifest, lockfile);
  } catch (error) {
    if (error instanceof SupplyChainVerificationError) {
      errors.push(...error.errors.map((message) => `${AUTHORITATIVE_PACKAGE}/${message}`));
    } else {
      throw error;
    }
  }

  const lifecyclePackages = [];
  for (const [lockPath, entry] of Object.entries(lockfile.packages)) {
    if (lockPath === '') {
      continue;
    }
    const name = packageNameFromLockPath(lockPath);
    const identity = name && entry?.version ? `${name}@${entry.version}` : lockPath;
    if (!name || typeof entry?.version !== 'string' || !exactVersionPattern.test(entry.version)) {
      errors.push(`${AUTHORITATIVE_PACKAGE}/package-lock.json: invalid package entry ${lockPath}`);
      continue;
    }
    if (entry.name !== undefined && entry.name !== name) {
      errors.push(`${AUTHORITATIVE_PACKAGE}/package-lock.json: package aliases are not allowed for ${identity}`);
    }
    if (entry.link === true) {
      errors.push(`${AUTHORITATIVE_PACKAGE}/package-lock.json: link source is not allowed for ${identity}`);
    }
    if (typeof entry.resolved !== 'string' || entry.resolved === '') {
      errors.push(`${AUTHORITATIVE_PACKAGE}/package-lock.json: resolved registry source is required for ${identity}`);
    } else if (entry.resolved !== registryTarball(name, entry.version)) {
      errors.push(`${AUTHORITATIVE_PACKAGE}/package-lock.json: unexpected registry source for ${identity}`);
    }
    if (!validIntegrity(entry.integrity)) {
      errors.push(`${AUTHORITATIVE_PACKAGE}/package-lock.json: valid integrity is required for ${identity}`);
    }
    if (entry.hasInstallScript !== undefined && typeof entry.hasInstallScript !== 'boolean') {
      errors.push(`${AUTHORITATIVE_PACKAGE}/package-lock.json: malformed lifecycle metadata for ${identity}`);
    }
    if (entry.hasInstallScript === true) {
      const accepted = acceptedLifecyclePackages.get(lockPath);
      if (!accepted
        || accepted.name !== name
        || accepted.version !== entry.version
        || entry.optional !== accepted.optional) {
        errors.push(`${AUTHORITATIVE_PACKAGE}/package-lock.json: unexpected lifecycle-install metadata for ${identity}`);
      } else {
        lifecyclePackages.push(identity);
      }
    }
  }

  return {
    selections,
    packageCount: Math.max(0, Object.keys(lockfile.packages).length - 1),
    lifecyclePackages: lifecyclePackages.sort(),
  };
}

export function inspectRepository(rootDirectory = repoRoot) {
  const errors = [];
  const inventory = inventoryPackageRoots(rootDirectory);

  for (const [directory, record] of inventory) {
    if (!expectedPackageRoots.has(directory)) {
      errors.push(`${directory}: unexpected package manifest or lockfile; dependency review is required`);
    }
    if (record.manifest !== record.lockfile) {
      errors.push(`${directory}: package.json and package-lock.json must both be present`);
    }
  }
  for (const directory of expectedPackageRoots.keys()) {
    const record = inventory.get(directory);
    if (!record?.manifest || !record?.lockfile) {
      const discovered = [...inventory.keys()].sort().join(', ') || 'none';
      errors.push(`${directory}: expected package.json and package-lock.json are missing; discovered roots: ${discovered}. If moved, review repository-paths.mjs, build/CI paths and paired manifest/lockfile history; automatic root adoption is forbidden`);
    }
  }

  const documents = new Map();
  for (const directory of expectedPackageRoots) {
    const manifestPath = path.join(rootDirectory, directory, 'package.json');
    const lockfilePath = path.join(rootDirectory, directory, 'package-lock.json');
    if (fs.existsSync(path.join(rootDirectory, directory, 'npm-shrinkwrap.json'))) {
      errors.push(`${directory}/npm-shrinkwrap.json: alternate lockfile would take precedence over package-lock.json`);
    }
    if (!fs.existsSync(manifestPath) || !fs.existsSync(lockfilePath)) {
      continue;
    }
    const manifest = readJson(manifestPath, `${directory}/package.json`, errors);
    const lockfile = readJson(lockfilePath, `${directory}/package-lock.json`, errors);
    if (manifest && lockfile) {
      documents.set(directory, { manifest, lockfile });
    }
  }

  const authoritative = documents.get(AUTHORITATIVE_PACKAGE);
  let authoritativeSummary = { selections: new Map(), packageCount: 0, lifecyclePackages: [] };
  if (authoritative) {
    authoritativeSummary = validateAuthoritativeDocuments(
      authoritative.manifest,
      authoritative.lockfile,
      errors,
    );
  }

  if (errors.length > 0) {
    throw new SupplyChainVerificationError(errors);
  }
  return {
    inventory: [...inventory.keys()].sort(),
    documents,
    directSelections: authoritativeSummary.selections,
    packageCount: authoritativeSummary.packageCount,
    lifecyclePackages: authoritativeSummary.lifecyclePackages,
  };
}

function lockedSelections(lockfile) {
  if (!lockfile?.packages?.[''] || typeof lockfile.packages[''] !== 'object') {
    throw new SupplyChainVerificationError(['package-lock.json: packages[""] is required']);
  }
  const selections = [];
  for (const [lockPath, entry] of Object.entries(lockfile.packages)) {
    const name = packageNameFromLockPath(lockPath);
    if (name && entry && (entry.name === undefined || entry.name === name)) {
      selections.push({ name, version: entry.version, resolved: entry.resolved, integrity: entry.integrity });
    }
  }
  return selections;
}

export function changedLockedSelections(currentLockfile, baseLockfile) {
  // npm may move a release between slots. Each release has one registry
  // tarball, so its established source and integrity must survive a move.
  const releaseKey = ({name, version}) => `${name}@${version}`;
  const base = new Map(lockedSelections(baseLockfile).map((entry) => [releaseKey(entry), entry]));
  const changed = new Map();
  const current = new Map();
  const errors = new Set();
  for (const selection of lockedSelections(currentLockfile)) {
    const key = releaseKey(selection);
    const before = base.get(key) ?? current.get(key);
    if (before && (before.resolved !== selection.resolved || before.integrity !== selection.integrity)) {
      errors.add(`${key}: locked source or integrity differs for the same release`);
    }
    if (!base.has(key)) {
      changed.set(key, { name: selection.name, version: selection.version });
    }
    current.set(key, selection);
  }
  if (errors.size > 0) {
    throw new SupplyChainVerificationError([...errors].sort());
  }
  return [...changed.values()].sort((left, right) => left.name.localeCompare(right.name)
    || left.version.localeCompare(right.version));
}

async function registryJson(endpoint) {
  let response;
  try {
    response = await fetch(endpoint, {
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
      headers: {
        Accept: 'application/json',
        'User-Agent': 'runet-censorship-bypass-supply-chain-verifier',
      },
    });
  } catch (error) {
    throw new Error(`registry request failed (${error.name})`);
  }
  if (!response.ok) {
    throw new Error(`registry request failed (HTTP ${response.status})`);
  }
  try {
    return await response.json();
  } catch {
    throw new Error('registry returned malformed JSON');
  }
}

const registryPackage = name => registryJson(`https://registry.npmjs.org/${encodeURIComponent(name)}`);

// This record preserves a maintainer's exact-version review. It is not an
// automatic reputation score or proof that the recorded review was sufficient.
export function validateDependencyReviews(document, lockfile, now = Date.now()) {
  const reviewed = new Map();
  const seen = new Set();
  if (document?.schemaVersion !== 1 || !Array.isArray(document.reviews)) {
    throw new SupplyChainVerificationError(['Dependency reviews must use schemaVersion 1 and a reviews array']);
  }
  const requiredChecks = ['source', 'maintainers', 'license', 'contents', 'code-diff',
    'registry-signature', 'provenance', 'advisories', 'lock-delta'];
  const selections = lockedSelections(lockfile);
  for (const entry of document.reviews) {
    const key = `${entry?.name}@${entry?.version}`;
    const reviewedAt = Date.parse(entry?.reviewedAt);
    const matching = selections.filter(({name, version}) => name === entry?.name && version === entry?.version);
    if (!packageNamePattern.test(entry?.name ?? '') ||
        !exactVersionPattern.test(entry?.version ?? '') || seen.has(key) ||
        !integrityPattern.test(entry.integrity ?? '') ||
        matching.some((selected) => selected.integrity !== entry.integrity ||
          selected.resolved !== registryTarball(entry.name, entry.version)) ||
        !/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/commit\/[0-9a-f]{40}$/u.test(entry.source ?? '') ||
        typeof entry.reviewedAt !== 'string' || !Number.isFinite(reviewedAt) || reviewedAt > now ||
        (!matching.length && now - reviewedAt < MIN_VERSION_AGE_MS) ||
        typeof entry.reason !== 'string' || entry.reason.trim().length < 40 ||
        !Array.isArray(entry.checks) || !requiredChecks.every((check) => entry.checks.includes(check))) {
      throw new SupplyChainVerificationError([`Invalid or stale dependency review for ${key}; exact locked identity, source and complete review evidence are required`]);
    }
    seen.add(key);
    // A retired selection past the fallback window has no authority over a new release.
    if (matching.length) reviewed.set(key, reviewedAt);
  }
  return reviewed;
}

export async function verifyPublicationAges(selections, {
  reviewTime = new Date(),
  getPublicationTime = async (name, version) => (await registryPackage(name))?.time?.[version],
  checkPatch = async () => false,
  reviewedVersions = new Map(),
} = {}) {
  const reviewTimestamp = reviewTime instanceof Date
    ? reviewTime.getTime()
    : Date.parse(reviewTime);
  if (!Number.isFinite(reviewTimestamp)) {
    throw new SupplyChainVerificationError(['review time is invalid']);
  }

  const errors = [];
  const results = [];
  for (const selection of [...selections].sort((left, right) => left.name.localeCompare(right.name))) {
    let publicationValue;
    try {
      publicationValue = await getPublicationTime(selection.name, selection.version);
    } catch (error) {
      errors.push(`${selection.name}@${selection.version}: publication metadata unavailable (${error.message})`);
      continue;
    }
    if (typeof publicationValue !== 'string' || !Number.isFinite(Date.parse(publicationValue))) {
      errors.push(`${selection.name}@${selection.version}: publication timestamp is missing or malformed`);
      continue;
    }
    const publicationTimestamp = Date.parse(publicationValue);
    const ageMilliseconds = reviewTimestamp - publicationTimestamp;
    const key = `${selection.name}@${selection.version}`;
    const reviewedAt = reviewedVersions.get(key);
    const reviewed = reviewedAt !== undefined;
    if (ageMilliseconds < 0) {
      errors.push(`${selection.name}@${selection.version}: publication timestamp is in the future`);
      continue;
    }
    if (reviewed && (!Number.isFinite(reviewedAt) ||
        reviewedAt < publicationTimestamp || reviewedAt > reviewTimestamp)) {
      errors.push(`${key}: review predates publication or is later than the verification time`);
      continue;
    }
    let verifiedPatch = false;
    let reason = 'no matching automatic verification';
    if (!reviewed && ageMilliseconds < MIN_VERSION_AGE_MS) {
      try {
        verifiedPatch = await checkPatch(selection, message => { reason = message; }) === true;
      } catch {
        reason = "could not validate the patch's provenance or archive";
      }
    }
    if (!reviewed && !verifiedPatch && ageMilliseconds < MIN_VERSION_AGE_MS) {
      const eligible = new Date(publicationTimestamp + MIN_VERSION_AGE_MS).toISOString();
      const hours = Math.floor(ageMilliseconds / (60 * 60 * 1000));
      errors.push(`${key}: ${hours}h since publication. Early patch check: ${reason}. ` +
        `Record a verified exact-version review in ${DEPENDENCY_REVIEWS_PATH} ` +
        `or retry at ${eligible} (${FALLBACK_HOURS} full hours)`);
      continue;
    }
    results.push({
      ...selection,
      publicationTime: publicationValue,
      ageHours: Math.floor(ageMilliseconds / (60 * 60 * 1000)),
      reviewed,
      verifiedPatch,
    });
  }

  if (errors.length > 0) {
    throw new SupplyChainVerificationError(errors);
  }
  return results;
}

function gitJson(baseSha, relativePath, rootDirectory) {
  try {
    const content = execFileSync('git', ['show', `${baseSha}:${relativePath}`], {
      cwd: rootDirectory,
      encoding: 'utf8',
      maxBuffer: 20 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return JSON.parse(content);
  } catch {
    throw new SupplyChainVerificationError([
      `${relativePath}: unable to read the dependency base version; dependency age review cannot continue`,
    ]);
  }
}

// A moved tooling root must have explicit Git rename evidence for BOTH documents.
// Never select a similarly named package, accept a copy, or skip the base age check.
export function resolveBasePackageRoot(packageRoot, baseFiles, nameStatus) {
  const filenames = ['package.json', 'package-lock.json'];
  if (filenames.every((name) => baseFiles.includes(`${packageRoot}/${name}`))) return packageRoot;
  const tokens = nameStatus.split('\0');
  const sources = new Map();
  for (let index = 0; index < tokens.length && tokens[index];) {
    const status = tokens[index++];
    const before = tokens[index++];
    const after = /^[RC]\d+$/u.test(status) ? tokens[index++] : null;
    if (/^R\d+$/u.test(status) && after) {
      if (sources.has(after)) {
        throw new SupplyChainVerificationError([
          `${packageRoot}: ambiguous duplicate Git rename destination; dependency age review cannot continue`,
        ]);
      }
      sources.set(after, before);
    }
  }
  const roots = filenames.map((name) => {
    const source = sources.get(`${packageRoot}/${name}`);
    return source && source.endsWith(`/${name}`) && baseFiles.includes(source)
      ? source.slice(0, -name.length - 1) : null;
  });
  if (roots[0] && roots[0] === roots[1]) return roots[0];
  throw new SupplyChainVerificationError([
    `${packageRoot}: PR base package pair is absent; a paired package.json/package-lock.json Git rename from one root is required. Partial, copied or ambiguous moves cannot skip dependency age review`,
  ]);
}

export function readBasePackage(baseSha, currentManifest, rootDirectory = repoRoot,
  packageRoot = AUTHORITATIVE_PACKAGE) {
  if (!commitShaPattern.test(baseSha) || baseSha === zeroSha) {
    throw new SupplyChainVerificationError(['SUPPLY_CHAIN_BASE_SHA must be a lowercase 40-character Git SHA']);
  }
  const options = {cwd: rootDirectory, encoding: 'utf8', maxBuffer: 20 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'ignore']};
  let baseFiles;
  let changes;
  try {
    baseFiles = execFileSync('git', ['ls-tree', '-r', '--name-only', '-z', baseSha], options).split('\0');
    // Script-path rewrites can change most manifest lines while the lockfile is
    // identical. Similarity is evidence only: require a paired origin below,
    // unique package identity, and the unchanged dependency/age policy.
    changes = execFileSync('git', ['diff', '--name-status', '-z', '--find-renames=40%', baseSha, '--'], options);
  } catch {
    throw new SupplyChainVerificationError(['Unable to inspect dependency base/path history; fetch the base commit before dependency review']);
  }
  // Keep the explicit dependency base. When the recorded release changes,
  // also verify that future dispatches can use its tag as their baseline.
  if (changes.split('\0').includes('docs/release-current.json')) publishedDependencyBase(rootDirectory);
  const directory = resolveBasePackageRoot(packageRoot, baseFiles, changes);
  const manifest = gitJson(baseSha, `${directory}/package.json`, rootDirectory);
  const lockfile = gitJson(baseSha, `${directory}/package-lock.json`, rootDirectory);
  if (manifest.name !== currentManifest.name || lockfile.packages?.['']?.name !== manifest.name) {
    throw new SupplyChainVerificationError(['PR base package identity does not match the current tooling package; explicit dependency review is required']);
  }
  if (directory !== packageRoot) {
    const matchingRoots = baseFiles.filter((file) => /(?:^|\/)package\.json$/u.test(file))
      .filter((file) => gitJson(baseSha, file, rootDirectory).name === currentManifest.name);
    if (matchingRoots.length !== 1 || matchingRoots[0] !== `${directory}/package.json`) {
      throw new SupplyChainVerificationError([
        'Ambiguous PR base package identity; a unique paired source is required',
      ]);
    }
  }
  return {directory, manifest, lockfile};
}

function publishedDependencyBase(rootDirectory = repoRoot) {
  const options = { cwd: rootDirectory, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] };
  try {
    const { tag, targetCommit } = JSON.parse(
      fs.readFileSync(path.join(rootDirectory, 'docs/release-current.json'), 'utf8'));
    if (typeof tag === 'string' && /^v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u.test(tag) &&
        typeof targetCommit === 'string' && commitShaPattern.test(targetCommit) &&
        execFileSync('git', ['rev-parse', '--verify', `refs/tags/${tag}^{commit}`], options).trim() === targetCommit) {
      execFileSync('git', ['merge-base', '--is-ancestor', targetCommit, 'HEAD'], options);
      return targetCommit;
    }
  } catch {
    // Both the tag and its ancestry must be available in the checkout.
  }
  throw new SupplyChainVerificationError(['Published dependency base must match the release tag and be an ancestor of HEAD']);
}

export function resolveDependencyReviewBase(eventName, baseSha = '', getPublishedBase = publishedDependencyBase) {
  const explicitBase = baseSha.trim();
  if (eventName === 'workflow_dispatch' || (eventName === 'push' && explicitBase === zeroSha)) {
    return getPublishedBase();
  }
  if (!eventName && !explicitBase) {
    return '';
  }
  if (!commitShaPattern.test(explicitBase) || explicitBase === zeroSha) {
    throw new SupplyChainVerificationError([`${eventName || 'Local'} dependency review requires a valid non-zero SUPPLY_CHAIN_BASE_SHA`]);
  }
  return explicitBase;
}

async function main() {
  if (process.argv.length > 2) {
    throw new SupplyChainVerificationError(['verify-supply-chain.mjs accepts no command-line bypasses']);
  }
  const summary = inspectRepository(repoRoot);
  console.log(`Supply-chain static verification passed: ${summary.packageCount} authoritative lock packages, ${summary.directSelections.size} exact direct pins.`);
  console.log(`Accepted authoritative lifecycle baseline: ${summary.lifecyclePackages.join(', ') || 'none present'}.`);
  const reviewPath = path.join(repoRoot, DEPENDENCY_REVIEWS_PATH);
  const reviewedVersions = fs.existsSync(reviewPath)
    ? validateDependencyReviews(JSON.parse(fs.readFileSync(reviewPath, 'utf8')),
      summary.documents.get(AUTHORITATIVE_PACKAGE).lockfile)
    : new Map();
  console.log(`Matching exact-version dependency reviews: ${reviewedVersions.size}.`);

  const baseSha = resolveDependencyReviewBase(process.env.GITHUB_EVENT_NAME, process.env.SUPPLY_CHAIN_BASE_SHA);
  if (baseSha) {
    const authoritative = summary.documents.get(AUTHORITATIVE_PACKAGE);
    const base = readBasePackage(baseSha, authoritative.manifest);
    if (base.directory !== AUTHORITATIVE_PACKAGE) {
      console.log(`Reviewed package path comparison: ${base.directory} -> ${AUTHORITATIVE_PACKAGE}.`);
    }
    const changedSelections = changedLockedSelections(authoritative.lockfile, base.lockfile);
    if (changedSelections.length === 0) {
      console.log('Dependency age verification passed: no newly selected locked releases; registry was not queried.');
    } else {
      const metadata = new Map();
      const ages = await verifyPublicationAges(changedSelections, {
        reviewedVersions,
        async getPublicationTime(name, version) {
          if (!metadata.has(name)) metadata.set(name, await registryPackage(name));
          return metadata.get(name)?.time?.[version];
        },
        checkPatch: (selection, explain) => verifyEstablishedPatch(base.lockfile, authoritative.lockfile,
          selection, metadata.get(selection.name), registryJson, undefined, explain),
      });
      for (const item of ages) {
        const pathTaken = item.reviewed ? 'exact review' : item.verifiedPatch ? 'verified patch' : 'age fallback';
        console.log(`${item.name}@${item.version}: ${pathTaken} (${item.ageHours}h since publication).`);
      }
    }
  } else {
    console.log('Dependency age verification not requested: no local base SHA was supplied.');
  }
  console.log('These checks are defense-in-depth gates, not proof that a dependency is safe.');
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invokedPath === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    if (error instanceof SupplyChainVerificationError) {
      console.error(`Supply-chain verification failed with ${error.errors.length} error(s):`);
      for (const message of error.errors) {
        console.error(`- ${message}`);
      }
    } else {
      console.error(`Supply-chain verification failed: ${error.message}`);
    }
    process.exitCode = 1;
  });
}
