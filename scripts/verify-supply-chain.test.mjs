import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {execFileSync} from 'node:child_process';

import {
  AUTHORITATIVE_PACKAGE,
  MIN_VERSION_AGE_MS,
  SupplyChainVerificationError,
  changedLockedSelections,
  inspectRepository,
  readBasePackage,
  resolveBasePackageRoot,
  resolveDependencyReviewBase,
  verifyPublicationAges,
  validateDependencyReviews,
} from './verify-supply-chain.mjs';
import {inspectPatchArchive, patchOnlyGraph, verifyEstablishedPatch} from './verify-supply-chain-patch.mjs';
import {createHash} from 'node:crypto';

const integrity = `sha512-${Buffer.from('fixture-integrity').toString('base64')}`;

function signedPatch() {
  const name = 'safe-package';
  const selection = {name, version: '1.2.4'};
  const versions = {};
  const proofs = new Map();
  const workflow = {repository: 'https://github.com/example/project',
    path: '.github/workflows/release.yml', ref: 'refs/heads/main'};
  function release(version) {
    const bytes = Buffer.alloc(64, version === '1.2.3' ? 3 : 4);
    const resolved = `https://registry.npmjs.org/${name}/-/${name}-${version}.tgz`;
    const digest = 'sha512-' + bytes.toString('base64');
    const lock = packageDocuments({directSpecifier: version, selectedVersion: version,
      resolved, selectedIntegrity: digest}).lockfile;
    const url = `https://registry.npmjs.org/-/npm/v1/attestations/${name}@${version}`;
    versions[version] = {
      name, version, license: 'MIT', maintainers: [{name: 'maintainer'}],
      repository: {url: 'git+https://github.com/example/project.git'},
      _npmUser: {name: 'GitHub Actions', trustedPublisher: {id: 'github'}},
      dist: {integrity: digest, tarball: resolved, signatures: [{}], attestations: {url}},
    };
    proofs.set(url, {
      _type: 'https://in-toto.io/Statement/v1',
      predicateType: 'https://slsa.dev/provenance/v1',
      subject: [{name: `pkg:npm/${name}@${version}`, digest: {sha512: bytes.toString('hex')}}],
      predicate: {buildDefinition: {
        buildType: 'https://slsa-framework.github.io/github-actions-buildtypes/workflow/v1',
        externalParameters: {workflow: {...workflow}},
        resolvedDependencies: [{uri: 'git+' + workflow.repository + '@' + workflow.ref,
          digest: {gitCommit: 'a'.repeat(40)}}],
      }},
    });
    return lock;
  }
  const base = release('1.2.3');
  const next = release(selection.version);
  const read = async url => {
    const proof = proofs.get(url);
    const payload = Buffer.from(JSON.stringify(proof)).toString('base64');
    return {attestations: [{predicateType: proof.predicateType, bundle: {dsseEnvelope: {payload}}}]};
  };
  const signatures = [];
  const verify = async (bundle, identity) => signatures.push(identity);
  return {base, next, selection, entry: versions[selection.version], prior: versions['1.2.3'], signatures,
    proof: [...proofs.values()][1], slot: next.packages['node_modules/safe-package'],
    check: (checkSignature = verify, explain) =>
      verifyEstablishedPatch(base, next, selection, {versions}, read, checkSignature, explain)};
}

test('young stable patch needs both signed workflows and no per-version review', async () => {
  const fixture = signedPatch();
  const result = await verifyPublicationAges([fixture.selection], {
    getPublicationTime: async () => '2026-08-26T11:59:59Z',
    reviewTime: new Date('2026-08-26T12:00:00Z'), checkPatch: () => fixture.check(),
  });
  assert.equal(result[0].verifiedPatch, true);
  assert.equal(result[0].reviewed, false);
  assert.deepEqual(fixture.signatures, Array(2).fill(
    'https://github.com/example/project/.github/workflows/release.yml@refs/heads/main'));
});

test('rejects publisher, provenance, dependency and install surface drift', async () => {
  for (const change of [
    f => {f.entry.maintainers = [{name: 'other'}];},
    f => {f.entry._npmUser.trustedPublisher.id = 'other';},
    f => {f.entry.repository.url = 'git+https://github.com/example/other.git';},
    f => {f.entry.license = 'unknown';},
    f => {f.entry.scripts = {postinstall: 'changed'};},
    f => {f.entry.bin = {extra: 'cli.js'};},
    f => {f.entry.dependencies = {extra: '1.2.3'};},
    f => {f.entry.dist.attestations.url = 'https://other.invalid/';},
    f => {f.entry.dist.signatures = [];},
    f => {f.entry.dist.integrity = 'sha512-different';},
    f => {f.proof.subject[0].name = 'pkg:npm/different@1.2.4';},
    f => {f.proof.subject[0].digest.sha512 = '0'.repeat(128);},
    f => {f.proof.predicate.buildDefinition.externalParameters.workflow.repository += '-other';},
    f => {f.proof.predicate.buildDefinition.externalParameters.workflow.path = '.github/workflows/other.yml';},
    f => {f.proof.predicate.buildDefinition.resolvedDependencies = [];},
    f => {f.proof.predicate.buildDefinition.resolvedDependencies[0].digest.gitCommit = 'short';},
    f => {
      const build = f.proof.predicate.buildDefinition;
      build.externalParameters.workflow.ref = 'refs/heads/other';
      build.resolvedDependencies[0].uri = 'git+https://github.com/example/project@refs/heads/other';
    },
    f => {f.next.packages['node_modules/extra'] = f.slot;},
    f => {f.slot.hasInstallScript = true;},
    f => {f.slot.dev = true;},
    f => {f.slot.dependencies = {extra: '^1.2.4'};},
  ]) {
    const fixture = signedPatch();
    change(fixture);
    assert.equal(await fixture.check(), false, String(change));
  }
});

test('automated patch path rejects minor, major, pre-release, zero-major and backwards moves', () => {
  for (const [a, b] of [['1.2.3', '1.3.0'], ['1.2.3', '2.2.4'], ['1.2.3', '1.2.4-rc.1'],
    ['0.1.3', '0.1.4'], ['1.2.4', '1.2.3']]) {
    const old = packageDocuments({directSpecifier: a, selectedVersion: a}).lockfile;
    const next = packageDocuments({directSpecifier: b, selectedVersion: b}).lockfile;
    assert.equal(Boolean(patchOnlyGraph(old, next)), false);
  }
});

test('early archive inspection checks digest, implicit node-gyp and hidden install scripts', async () => {
  const entry = {name: 'sample', version: '1.2.3', scripts: {}};
  function archive(manifest, native = false) {
    let bytes;
    withFixture(undefined, root => {
      const git = (...args) => execFileSync('git', ['-c', 'core.autocrlf=false', ...args], {cwd: root});
      git('init', '-q');
      writeJson(root, 'package/package.json', manifest);
      if (native) writeJson(root, 'package/binding.gyp', {});
      git('add', '--', 'package');
      bytes = git('archive', '--format=tar', git('write-tree').toString().trim());
    });
    const integrity = 'sha512-' + createHash('sha512').update(bytes).digest('base64');
    return [{...entry, dist: {integrity}}, bytes];
  }
  const [metadata, bytes] = archive(entry);
  assert.equal(await inspectPatchArchive(metadata, bytes), true);
  assert.equal(await inspectPatchArchive(metadata, Buffer.from('other')), false);
  assert.equal(await inspectPatchArchive(...archive(entry, true)), false);
  assert.equal(await inspectPatchArchive(...archive({...entry, scripts: {install: 'unexpected'}})), false);
});

test('a sibling patch may advance its existing range without widening the operator', () => {
  const {base, next} = signedPatch();
  const key = 'node_modules/safe-package';
  for (const lock of [base, next]) {
    const parent = lock.packages[key];
    lock.packages['node_modules/child'] = {...parent};
    parent.dependencies = {child: '^' + parent.version};
  }
  assert.equal(patchOnlyGraph(base, next), true);
  next.packages[key].dependencies.child = '~1.2.4';
  assert.equal(patchOnlyGraph(base, next), false);
  next.packages[key].dependencies.child = '^1.2.5';
  assert.equal(patchOnlyGraph(base, next), false);
});

test('explain the first failed patch check without printing private values or changing the deadline', async () => {
  const noPublisher = signedPatch();
  delete noPublisher.prior._npmUser.trustedPublisher;
  const changedId = signedPatch();
  changedId.prior._npmUser.trustedPublisher.oidcConfigId = 'private-old';
  changedId.entry._npmUser.trustedPublisher.oidcConfigId = 'private-new';
  const changedScripts = signedPatch();
  changedScripts.entry.scripts = {test: 'private-script'};
  const missingProof = signedPatch();
  delete missingProof.entry.dist.attestations;
  const changedGraph = signedPatch();
  changedGraph.slot.dev = true;
  const badSignature = signedPatch();
  for (const [fixture, expected] of [
    [noPublisher, 'previous release lacks a GitHub trusted publisher'],
    [changedId, 'trusted publisher configuration ID changed'],
    [changedScripts, 'changed package metadata: scripts'],
    [missingProof, 'new release lacks qualifying provenance'],
    [changedGraph, 'lock graph or dependency roles changed'],
    [badSignature, "could not validate the patch's provenance or archive"],
  ]) {
    const verify = fixture === badSignature ? async () => { throw new Error('private-error'); } : undefined;
    await assert.rejects(verifyPublicationAges([fixture.selection], {
      reviewTime: new Date('2026-08-26T12:00:00Z'),
      getPublicationTime: async () => '2026-08-26T11:00:00.123Z',
      checkPatch: (_, explain) => fixture.check(verify, explain),
    }), error => {
      assert.ok(error instanceof SupplyChainVerificationError);
      assert.equal(error.errors.length, 1);
      assert.ok(error.message.includes('Early patch check: ' + expected + '.'));
      assert.match(error.message, /retry at 2026-09-02T11:00:00\.123Z \(168 full hours\)/u);
      assert.doesNotMatch(error.message, /private-/u);
      return true;
    });
  }
});

test('signature validation errors block early use and fallback age requires no provenance request', async () => {
  const f = signedPatch();
  const options = {reviewTime: new Date('2026-08-26T12:00:00Z'),
    getPublicationTime: async () => '2026-08-26T11:00:00Z',
    checkPatch: () => f.check(async () => {throw new Error('invalid signature');})};
  await assert.rejects(verifyPublicationAges([f.selection], options), /could not validate.*provenance/u);
  const [aged] = await verifyPublicationAges([f.selection], {
    ...options, getPublicationTime: async () => '2026-08-19T12:00:00Z',
  });
  assert.equal(aged.verifiedPatch, false);
});
const retiredOptionsPackage =
  'extension/src/chromium-compat/pages/options';

function packageDocuments({
  directSpecifier = '1.2.3',
  selectedVersion = '1.2.3',
  resolved = 'https://registry.npmjs.org/safe-package/-/safe-package-1.2.3.tgz',
  selectedIntegrity = integrity,
  extraPackages = {},
} = {}) {
  return {
    manifest: {
      name: 'fixture',
      version: '1.0.0',
      private: true,
      dependencies: {
        'safe-package': directSpecifier,
      },
    },
    lockfile: {
      name: 'fixture',
      version: '1.0.0',
      lockfileVersion: 2,
      requires: true,
      packages: {
        '': {
          name: 'fixture',
          version: '1.0.0',
          dependencies: {
            'safe-package': directSpecifier,
          },
        },
        'node_modules/safe-package': {
          version: selectedVersion,
          resolved,
          integrity: selectedIntegrity,
        },
        'node_modules/fsevents': {
          version: '2.3.3',
          resolved: 'https://registry.npmjs.org/fsevents/-/fsevents-2.3.3.tgz',
          integrity,
          hasInstallScript: true,
          optional: true,
        },
        ...extraPackages,
      },
    },
  };
}

function writeJson(root, relativePath, value) {
  const target = path.join(root, ...relativePath.split('/'));
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

function fixtureRepository(authoritative = packageDocuments(), configure) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rucb-supply-chain-'));
  writeJson(root, `${AUTHORITATIVE_PACKAGE}/package.json`, authoritative.manifest);
  writeJson(root, `${AUTHORITATIVE_PACKAGE}/package-lock.json`, authoritative.lockfile);
  configure?.(root);
  return root;
}

function withFixture(authoritative, assertion, configure) {
  const root = fixtureRepository(authoritative, configure);
  try {
    assertion(root);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

function assertSupplyChainFailure(callback, pattern) {
  assert.throws(callback, (error) => {
    assert.ok(error instanceof SupplyChainVerificationError);
    assert.match(error.message, pattern);
    return true;
  });
}

test('accepts only the authoritative package and its reviewed lifecycle baseline', () => {
  withFixture(packageDocuments(), (root) => {
    const summary = inspectRepository(root);
    assert.equal(summary.packageCount, 2);
    assert.deepEqual(summary.lifecyclePackages, ['fsevents@2.3.3']);
    assert.deepEqual(summary.inventory, [AUTHORITATIVE_PACKAGE]);
  });
});

test('unchanged selections require no lookup after specifier changes or hoisting', () => {
  const current = packageDocuments();
  const base = structuredClone(current);
  base.manifest.dependencies['safe-package'] = '^1.2.3';
  base.lockfile.packages[''].dependencies['safe-package'] = '^1.2.3';
  const packageEntry = {
    version: '4.5.6',
    resolved: 'https://registry.npmjs.org/example/-/example-4.5.6.tgz',
    integrity,
  };
  base.lockfile.packages['node_modules/safe-package/node_modules/example'] = packageEntry;
  current.lockfile.packages['node_modules/example'] = packageEntry;
  assert.deepEqual(changedLockedSelections(current.lockfile, base.lockfile), []);
});

test('age-checks new transitive and override selections once per release', async () => {
  const base = packageDocuments();
  const current = structuredClone(base);
  const nested = 'node_modules/safe-package/node_modules/@scope/transitive';
  const oldEntry = {
    version: '4.5.5',
    resolved: 'https://registry.npmjs.org/@scope/transitive/-/transitive-4.5.5.tgz',
    integrity,
  };
  const updatedEntry = {
    ...oldEntry,
    version: '4.5.6',
    resolved: 'https://registry.npmjs.org/@scope/transitive/-/transitive-4.5.6.tgz',
  };
  base.manifest.overrides = { 'safe-package': { '@scope/transitive': '4.5.5' } };
  base.lockfile.packages['node_modules/safe-package'].dependencies = { '@scope/transitive': '^4.5.0' };
  base.lockfile.packages[nested] = oldEntry;
  current.manifest.overrides = { 'safe-package': { '@scope/transitive': '4.5.6' } };
  current.lockfile.packages['node_modules/safe-package'].dependencies = {
    '@scope/transitive': '^4.5.0',
    'new-transitive': '^1.0.0',
  };
  current.lockfile.packages[nested] = updatedEntry;
  current.lockfile.packages['node_modules/@scope/transitive'] = updatedEntry;
  current.lockfile.packages['node_modules/new-transitive'] = {
    version: '1.0.0',
    resolved: 'https://registry.npmjs.org/new-transitive/-/new-transitive-1.0.0.tgz',
    integrity,
  };
  withFixture(current, (root) => assert.equal(inspectRepository(root).packageCount, 5));
  const changed = changedLockedSelections(current.lockfile, base.lockfile);
  const lookups = [];
  await assert.rejects(verifyPublicationAges(changed, {
    reviewTime: new Date('2026-08-26T12:00:00Z'),
    getPublicationTime: async (name, version) => {
      lookups.push({ name, version });
      return '2026-08-26T11:00:00Z';
    },
  }), /@scope\/transitive@4\.5\.6: 1h since publication.*retry at 2026-09-02T11:00:00\.000Z/u);
  assert.deepEqual(lookups, [
    { name: '@scope/transitive', version: '4.5.6' },
    { name: 'new-transitive', version: '1.0.0' },
  ]);
});

test('changed integrity for an existing release is rejected before any age lookup', () => {
  const base = packageDocuments();
  const current = packageDocuments({ selectedIntegrity: 'sha512-different=' });
  assertSupplyChainFailure(() => changedLockedSelections(current.lockfile, base.lockfile),
    /safe-package@1.2.3: locked source or integrity differs for the same release/u);
});

test('conflicting copies of a newly selected release fail age review', () => {
  const base = packageDocuments();
  const top = 'node_modules/safe-package';
  const added = {
    version: '4.5.6',
    resolved: 'https://registry.npmjs.org/example/-/example-4.5.6.tgz',
    integrity,
  };
  const current = packageDocuments({ extraPackages: {
    'node_modules/example': added,
    [`${top}/node_modules/example`]: { ...added, integrity: 'sha512-different=' },
  } });
  assertSupplyChainFailure(() => changedLockedSelections(current.lockfile, base.lockfile),
    /example@4.5.6: locked source or integrity differs for the same release/u);
});

test('PR and ordinary push use the supplied base and local static checks remain available', () => {
  const base = 'a'.repeat(40);
  const noFallback = () => assert.fail('Unexpected fallback');
  for (const event of ['pull_request', 'push', undefined]) {
    assert.equal(resolveDependencyReviewBase(event, base, noFallback), base);
  }
  assert.equal(resolveDependencyReviewBase(undefined, '', noFallback), '');
});

test('a changed release record must point to its tag even with an explicit PR base', () => {
  const pkg = packageDocuments();
  withFixture(pkg, (root) => {
    const git = (...args) => execFileSync('git', [
      '-c', 'core.autocrlf=false', '-c', `core.hooksPath=${path.join(root, '.no-hooks')}`,
      '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid',
      '-c', 'commit.gpgsign=false', '-c', 'tag.gpgSign=false', ...args,
    ], {cwd: root, encoding: 'utf8'}).trim();
    git('init', '--quiet');
    const record = (commit) => writeJson(root, 'docs/release-current.json',
      {tag: 'v1.0.0', targetCommit: commit, firefoxTag: 'v0.9.9'});
    record('0'.repeat(40));
    git('add', '--', '.');
    git('commit', '--quiet', '-m', 'fixture');
    const base = git('rev-parse', 'HEAD');
    // Unchanged documentation does not add a dependency on old tags.
    assert.equal(readBasePackage(base, pkg.manifest, root).directory, AUTHORITATIVE_PACKAGE);
    git('tag', 'v1.0.0');
    record(base);
    assert.equal(readBasePackage(base, pkg.manifest, root).directory, AUTHORITATIVE_PACKAGE);
    record('f'.repeat(40));
    assertSupplyChainFailure(() => readBasePackage(base, pkg.manifest, root), /release tag/u);
    const unrelated = git('commit-tree', 'HEAD^{tree}', '-m', 'unrelated fixture history');
    git('tag', 'v2.0.0', unrelated);
    writeJson(root, 'docs/release-current.json', {tag: 'v2.0.0', targetCommit: unrelated});
    assertSupplyChainFailure(() => readBasePackage(base, pkg.manifest, root), /ancestor/u);
  });
});

test('manual dispatch and an initial push use the published dependency base', () => {
  const published = 'b'.repeat(40);
  assert.equal(resolveDependencyReviewBase('workflow_dispatch', '', () => published), published);
  assert.equal(resolveDependencyReviewBase('push', '0'.repeat(40), () => published), published);
});

test('missing or malformed CI base does not skip age review', () => {
  const noFallback = () => assert.fail('Unexpected fallback');
  for (const [event, base] of [
    ['pull_request', '0'.repeat(40)], ['pull_request', ''], ['push', ''], ['push', 'not-a-sha'],
  ]) {
    assertSupplyChainFailure(() => resolveDependencyReviewBase(event, base, noFallback),
      /requires a valid non-zero SUPPLY_CHAIN_BASE_SHA/u);
  }
});

for (const [label, resolved] of [
  ['a git dependency', 'git+https://github.com/example/safe-package.git'],
  ['a file dependency', 'file:../safe-package'],
  ['an arbitrary tarball source', 'https://example.test/safe-package-1.2.3.tgz'],
  ['a different npm package at the selected version', 'https://registry.npmjs.org/unrelated/-/unrelated-1.2.3.tgz'],
  ['an npm package under a different scope', 'https://registry.npmjs.org/@unrelated/safe-package/-/safe-package-1.2.3.tgz'],
  ['a different version of the same npm package', 'https://registry.npmjs.org/safe-package/-/safe-package-1.2.4.tgz'],
  ['a URL with a query', 'https://registry.npmjs.org/safe-package/-/safe-package-1.2.3.tgz?source=other'],
]) {
  test(`rejects ${label}`, () => {
    withFixture(packageDocuments({ resolved }), (root) => {
      assertSupplyChainFailure(() => inspectRepository(root), /registry source/u);
    });
  });
}

test('rejects alias metadata even when the tarball matches the lock slot', () => {
  const documents = packageDocuments();
  documents.lockfile.packages['node_modules/safe-package'].name = 'alias-target';
  withFixture(documents, (root) => {
    assertSupplyChainFailure(() => inspectRepository(root), /package aliases are not allowed/u);
  });
});

test('rejects an invalid nested lock slot', () => {
  const documents = packageDocuments();
  documents.lockfile.packages['node_modules/parent/node_modules/safe-package/subpath'] =
    documents.lockfile.packages['node_modules/safe-package'];
  withFixture(documents, (root) => {
    assertSupplyChainFailure(() => inspectRepository(root), /invalid package entry/u);
  });
});

test('rejects missing integrity metadata', () => {
  withFixture(packageDocuments({ selectedIntegrity: null }), (root) => {
    assertSupplyChainFailure(() => inspectRepository(root), /valid integrity/u);
  });
});

test('rejects an npm shrinkwrap that would replace the reviewed install lockfile', () => {
  const documents = packageDocuments();
  withFixture(documents, (root) => {
    writeJson(root, `${AUTHORITATIVE_PACKAGE}/npm-shrinkwrap.json`, documents.lockfile);
    assertSupplyChainFailure(() => inspectRepository(root), /alternate lockfile would take precedence/u);
  });
});

test('rejects newly introduced lifecycle-install metadata', () => {
  withFixture(packageDocuments({
    extraPackages: {
      'node_modules/new-installer': {
        version: '4.5.6',
        resolved: 'https://registry.npmjs.org/new-installer/-/new-installer-4.5.6.tgz',
        integrity,
        hasInstallScript: true,
      },
    },
  }), (root) => {
    assertSupplyChainFailure(() => inspectRepository(root), /unexpected lifecycle-install metadata/u);
  });
});

test('rejects an unexpected package manifest and lockfile', () => {
  withFixture(packageDocuments(), (root) => {
    writeJson(root, 'unexpected/package.json', { name: 'unexpected', version: '1.0.0' });
    writeJson(root, 'unexpected/package-lock.json', {
      name: 'unexpected',
      version: '1.0.0',
      lockfileVersion: 3,
      packages: {},
    });
    assertSupplyChainFailure(
      () => inspectRepository(root),
      /unexpected package manifest or lockfile/u,
    );
  });
});

test('rejects reintroducing the retired legacy Options compiler package', () => {
  withFixture(packageDocuments(), (root) => {
    writeJson(root, `${retiredOptionsPackage}/package.json`, {
      name: 'retired-options-compiler',
      version: '1.0.0',
    });
    writeJson(root, `${retiredOptionsPackage}/package-lock.json`, {
      name: 'retired-options-compiler',
      version: '1.0.0',
      lockfileVersion: 3,
      packages: {},
    });
    assertSupplyChainFailure(() => inspectRepository(root), /unexpected package manifest or lockfile/u);
  });
});

test('accepts a selected version exactly 168 hours old', async () => {
  const reviewTime = new Date('2026-08-26T12:00:00Z');
  const publicationTime = new Date(reviewTime.getTime() - MIN_VERSION_AGE_MS).toISOString();
  const result = await verifyPublicationAges(
    [{ name: 'safe-package', version: '1.2.3', section: 'dependencies' }],
    { reviewTime, getPublicationTime: async () => publicationTime },
  );
  assert.equal(result[0].ageHours, 168);
});

test('rejects a selected version 167h59m59s old', async () => {
  const reviewTime = new Date('2026-08-26T12:00:00Z');
  const publicationTime = new Date(reviewTime.getTime() - MIN_VERSION_AGE_MS + 1_000).toISOString();
  await assert.rejects(
    verifyPublicationAges(
      [{ name: 'safe-package', version: '1.2.3', section: 'dependencies' }],
      { reviewTime, getPublicationTime: async () => publicationTime },
    ),
    (error) => {
      assert.ok(error instanceof SupplyChainVerificationError);
      assert.match(error.message, /168 full hours/u);
      assert.match(error.message, /2026-08-26T12:00:01\.000Z/u);
      assert.match(error.message, /reviewed-dependencies\.json/u);
      return true;
    },
  );
});

function reviewedRelease(overrides = {}) {
  return {name: 'safe-package', version: '1.2.3', integrity,
    source: `https://github.com/example/safe-package/commit/${'a'.repeat(40)}`,
    reviewedAt: '2026-08-26T11:00:00Z',
    reason: 'Established package update with unchanged ownership and reviewed code, contents and provenance.',
    checks: ['source', 'maintainers', 'license', 'contents', 'code-diff',
      'registry-signature', 'provenance', 'advisories', 'lock-delta'], ...overrides};
}

test('a complete exact-version review permits a young update, not the next version', async () => {
  const reviewedVersions = validateDependencyReviews({schemaVersion: 1, reviews: [reviewedRelease()]}, packageDocuments().lockfile);
  const options = {reviewedVersions, reviewTime: new Date('2026-08-26T12:00:00Z'),
    getPublicationTime: async () => '2026-08-26T11:00:00Z'};
  const result = await verifyPublicationAges([{name: 'safe-package', version: '1.2.3'}], options);
  assert.equal(result[0].reviewed, true);
  assert.equal(result[0].ageHours, 1);
  await assert.rejects(verifyPublicationAges([{name: 'safe-package', version: '1.2.4'}], options), /168 full hours/u);
});

test('review cannot authorize changed bytes, stale versions, duplicates or incomplete evidence', () => {
  for (const reviews of [
    [reviewedRelease({integrity: 'sha512-different='})],
    [reviewedRelease({version: '1.2.4'})],
    [reviewedRelease({checks: ['source']})],
    [reviewedRelease(), reviewedRelease()],
  ]) {
    assertSupplyChainFailure(() => validateDependencyReviews({schemaVersion: 1, reviews},
      packageDocuments().lockfile, Date.parse('2026-08-26T12:00:00Z')), /Invalid or stale dependency review/u);
  }
});

test('a review must follow publication and cannot be future-dated', async () => {
  const {lockfile} = packageDocuments();
  const now = Date.parse('2026-08-26T12:00:00Z');
  const review = (reviewedAt) => validateDependencyReviews({
    schemaVersion: 1, reviews: [reviewedRelease({reviewedAt})],
  }, lockfile, now);
  assertSupplyChainFailure(() => review('2026-08-26T12:00:01Z'), /review/u);
  const input = [{name: 'safe-package', version: '1.2.3'}];
  const options = {reviewTime: new Date(now), getPublicationTime: async () => '2026-08-26T11:59:30Z'};
  await assert.rejects(verifyPublicationAges(input, {
    ...options, reviewedVersions: review('2026-08-26T11:59:29Z'),
  }), /predates publication/u);
  const [accepted] = await verifyPublicationAges(input, {
    ...options, reviewedVersions: review('2026-08-26T11:59:45Z'),
  });
  assert.equal(accepted.ageHours, 0);
  assert.equal(accepted.reviewed, true);
});

test('an old record for a removed version never authorizes its replacement', async () => {
  const now = Date.parse('2026-08-26T12:00:00Z');
  const record = reviewedRelease({version: '1.2.2', reviewedAt: '2026-08-19T12:00:00Z'});
  const document = {schemaVersion: 1, reviews: [record]};
  const {lockfile} = packageDocuments();
  assertSupplyChainFailure(() => validateDependencyReviews(document, lockfile, now - 1), /stale/u);
  const reviewedVersions = validateDependencyReviews(document, lockfile, now);
  assert.equal(reviewedVersions.size, 0);
  await assert.rejects(verifyPublicationAges([{name: 'safe-package', version: '1.2.3'}], {
    reviewTime: new Date(now), reviewedVersions, getPublicationTime: async () => '2026-08-26T11:59:59Z',
  }), /168 full hours/u);
  const altered = {schemaVersion: 1, reviews: [{...record, version: '1.2.3', integrity: 'sha512-different='}]};
  assertSupplyChainFailure(() => validateDependencyReviews(altered, lockfile, now), /exact locked identity/u);
});

test('a nested selection can use a review bound to every copy of the exact release', () => {
  const { lockfile } = packageDocuments();
  const nested = 'node_modules/parent/node_modules/safe-package';
  const top = 'node_modules/safe-package';
  lockfile.packages[nested] = lockfile.packages[top];
  delete lockfile.packages[top];
  const document = { schemaVersion: 1, reviews: [reviewedRelease()] };
  assert.deepEqual(validateDependencyReviews(document, lockfile),
    new Map([['safe-package@1.2.3', Date.parse('2026-08-26T11:00:00Z')]]));
  lockfile.packages[top] = { ...lockfile.packages[nested], integrity: 'sha512-different=' };
  assertSupplyChainFailure(() => validateDependencyReviews(document, lockfile), /Invalid or stale dependency review/u);
});

test('review does not bypass missing, failed or future registry metadata', async () => {
  const reviewedVersions = new Map([['safe-package@1.2.3', Date.parse('2026-08-26T11:00:00Z')]]);
  for (const getPublicationTime of [async () => undefined, async () => '2026-08-27T12:00:00Z', async () => { throw new Error('offline'); }]) {
    await assert.rejects(verifyPublicationAges([{name: 'safe-package', version: '1.2.3'}], {
      reviewedVersions, reviewTime: new Date('2026-08-26T12:00:00Z'), getPublicationTime,
    }), SupplyChainVerificationError);
  }
});

test('fails closed on malformed publication metadata', async () => {
  await assert.rejects(
    verifyPublicationAges(
      [{ name: 'safe-package', version: '1.2.3', section: 'devDependencies' }],
      { reviewTime: new Date('2026-08-26T12:00:00Z'), getPublicationTime: async () => 'not-a-date' },
    ),
    (error) => {
      assert.ok(error instanceof SupplyChainVerificationError);
      assert.match(error.message, /publication timestamp is missing or malformed/u);
      return true;
    },
  );
});

test('reports a moved current root explicitly without adopting it', () => {
  withFixture(packageDocuments(), (root) => {
    const moved = path.join(root, 'future-tooling');
    fs.renameSync(path.join(root, AUTHORITATIVE_PACKAGE), moved);
    assertSupplyChainFailure(() => inspectRepository(root), /discovered roots: future-tooling.*automatic root adoption is forbidden/u);
  });
});

test('reports a partial manifest/lock pair without confusing JSON read errors', () => {
  withFixture(packageDocuments(), (root) => {
    fs.unlinkSync(path.join(root, AUTHORITATIVE_PACKAGE, 'package-lock.json'));
    assertSupplyChainFailure(() => inspectRepository(root), /must both be present/u);
  });
});

test('uses explicit paired rename evidence for a relocated PR base package', () => {
  const names = ['package.json', 'package-lock.json'];
  const baseFiles = names.map((name) => `old-tooling/${name}`);
  const changes = names.map((name) => `${name === 'package.json' ? 'R049' : 'R100'}\0old-tooling/${name}\0${AUTHORITATIVE_PACKAGE}/${name}\0`).join('');
  assert.equal(resolveBasePackageRoot(AUTHORITATIVE_PACKAGE, baseFiles, changes), 'old-tooling');
  assert.equal(resolveBasePackageRoot(AUTHORITATIVE_PACKAGE,
    names.map((name) => `${AUTHORITATIVE_PACKAGE}/${name}`), ''), AUTHORITATIVE_PACKAGE);
});

for (const [label, changes] of [
  ['missing history', ''],
  ['copy, not rename', `C100\0old/package.json\0${AUTHORITATIVE_PACKAGE}/package.json\0C100\0old/package-lock.json\0${AUTHORITATIVE_PACKAGE}/package-lock.json\0`],
  ['partial move', `R100\0old/package.json\0${AUTHORITATIVE_PACKAGE}/package.json\0`],
  ['split origins', `R100\0old/package.json\0${AUTHORITATIVE_PACKAGE}/package.json\0R100\0other/package-lock.json\0${AUTHORITATIVE_PACKAGE}/package-lock.json\0`],
]) {
  test(`rejects ambiguous base path selection: ${label}`, () => {
    assertSupplyChainFailure(() => resolveBasePackageRoot(AUTHORITATIVE_PACKAGE,
      ['old/package.json', 'old/package-lock.json', 'other/package-lock.json'], changes),
    /paired.*Git rename.*cannot skip dependency age review/u);
  });
}

test('compares actual Git-renamed base documents and still detects newly selected versions', () => {
  withFixture(packageDocuments(), (root) => {
    const git = (...args) => execFileSync('git', [
      '-c', 'core.autocrlf=false', '-c', `core.hooksPath=${path.join(root, '.no-hooks')}`, ...args,
    ], {cwd: root, encoding: 'utf8'}).trim();
    git('init', '--quiet'); git('add', '--', '.');
    git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid',
      '-c', 'commit.gpgsign=false', 'commit', '--quiet', '-m', 'fixture');
    const baseSha = git('rev-parse', 'HEAD');
    git('mv', '--', AUTHORITATIVE_PACKAGE, 'future-tooling');
    const current = packageDocuments({directSpecifier: '1.2.4', selectedVersion: '1.2.4',
      resolved: 'https://registry.npmjs.org/safe-package/-/safe-package-1.2.4.tgz'});
    writeJson(root, 'future-tooling/package.json', current.manifest);
    writeJson(root, 'future-tooling/package-lock.json', current.lockfile);
    const base = readBasePackage(baseSha, current.manifest, root, 'future-tooling');
    assert.equal(base.directory, AUTHORITATIVE_PACKAGE);
    assert.deepEqual(changedLockedSelections(current.lockfile, base.lockfile), [
      {name: 'safe-package', version: '1.2.4'},
    ]);
    assertSupplyChainFailure(() => readBasePackage(baseSha, {...current.manifest, name: 'impostor'},
      root, 'future-tooling'), /package identity does not match/u);
    assertSupplyChainFailure(() => readBasePackage('f'.repeat(40), current.manifest,
      root, 'future-tooling'), /fetch the base commit/u);
  });
});

test('rejects duplicate destinations in package rename evidence', () => {
  const names = ['package.json', 'package-lock.json'];
  const baseFiles = names.flatMap((name) => [`old/${name}`, `other/${name}`]);
  const changes = names.flatMap((name) => [
    `R100\0old/${name}\0${AUTHORITATIVE_PACKAGE}/${name}\0`,
    `R100\0other/${name}\0${AUTHORITATIVE_PACKAGE}/${name}\0`,
  ]).join('');
  assertSupplyChainFailure(() => resolveBasePackageRoot(AUTHORITATIVE_PACKAGE,
    baseFiles, changes), /ambiguous duplicate Git rename/u);
});

test('rejects a rename when another base root has the same package identity', () => {
  const documents = packageDocuments();
  withFixture(documents, (root) => {
    writeJson(root, 'other/package.json', documents.manifest);
    const git = (...args) => execFileSync('git', [
      '-c', 'core.autocrlf=false', '-c', `core.hooksPath=${path.join(root, '.no-hooks')}`, ...args,
    ], {cwd: root, encoding: 'utf8'}).trim();
    git('init', '--quiet'); git('add', '--', '.');
    git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid',
      '-c', 'commit.gpgsign=false', 'commit', '--quiet', '-m', 'fixture');
    const baseSha = git('rev-parse', 'HEAD');
    git('mv', '--', AUTHORITATIVE_PACKAGE, 'future-tooling');
    assertSupplyChainFailure(() => readBasePackage(baseSha, documents.manifest,
      root, 'future-tooling'), /Ambiguous PR base package identity/u);
  });
});
