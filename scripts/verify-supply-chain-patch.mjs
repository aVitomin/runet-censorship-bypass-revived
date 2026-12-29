import {createHash} from 'node:crypto';
import {once} from 'node:events';
import {createRequire} from 'node:module';
import path from 'node:path';
import {isDeepStrictEqual as equal} from 'node:util';

const stable = /^([1-9]\d*\.(?:0|[1-9]\d*))\.(0|[1-9]\d*)$/u;
const registry = 'https://registry.npmjs.org/';

function patch(before, after) {
  const a = stable.exec(before);
  const b = stable.exec(after);
  return a && b && a[1] === b[1] && BigInt(a[2]) < BigInt(b[2]);
}

// Keep slots and dependency roles fixed. A range may follow a sibling patch
// only if both endpoints match the actual lock and its operator stays the same.
export function patchOnlyGraph(base, next) {
  const a = base.packages;
  const b = next.packages;
  if (!equal(Object.keys(a).sort(), Object.keys(b).sort())) return false;
  for (const [slot, old] of Object.entries(a)) {
    const current = b[slot];
    if (equal(old, current)) continue;
    const expected = structuredClone(old);
    if (slot) {
      if (!patch(old.version, current.version) || old.hasInstallScript) return false;
      for (const field of ['version', 'integrity', 'resolved']) expected[field] = current[field];
    }
    for (const group of slot ? ['dependencies'] : ['dependencies', 'devDependencies']) {
      for (const [name, range] of Object.entries(old[group] ?? {})) {
        const updated = current[group]?.[name];
        if (range === updated) continue;
        const key = 'node_modules/' + name;
        const op = range.match(/^[~^]?/u)[0];
        if (!a[key] || range !== op + a[key].version || updated !== op + b[key].version ||
            !patch(a[key].version, b[key].version)) return false;
        expected[group][name] = updated;
      }
    }
    if (!equal(expected, current)) return false;
  }
  return true;
}

// Load only the tools distributed with the Node toolchain's npm.
// No project dependency is installed or loaded to decide its own eligibility.
function npmTool(name) {
  const prefix = process.platform === 'win32' ? '.' : '../lib';
  const npm = path.resolve(path.dirname(process.execPath), prefix, 'node_modules/npm');
  return createRequire(import.meta.url)(path.join(npm, 'node_modules', name));
}

export async function inspectPatchArchive(entry, bytes) {
  if ('sha512-' + createHash('sha512').update(bytes).digest('base64') !== entry.dist.integrity) return false;
  // npm can synthesize an install command for binding.gyp. List only, never extract.
  let valid = true;
  let count = 0;
  const chunks = [];
  const parser = npmTool('tar').list({strict: true, onentry(file) {
    if (!['File', 'Directory'].includes(file.type) || !file.path.startsWith('package/') ||
        /[\\]|(?:^|\/)\.{1,2}(?:\/|$)|^package\/+binding\.gyp$/iu.test(file.path)) valid = false;
    if (file.path === 'package/package.json') {
      count++;
      file.on('data', chunk => chunks.push(chunk));
    }
  }});
  const done = once(parser, 'end');
  parser.end(bytes);
  await done;
  if (!valid || count !== 1) return false;
  const manifest = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  const bin = typeof manifest.bin === 'string' ? {[manifest.name]: manifest.bin} : manifest.bin;
  return !manifest.gypfile && equal(bin, entry.bin) &&
    ['name', 'version', 'license', 'scripts', 'dependencies', 'optionalDependencies',
      'peerDependencies', 'bundleDependencies', 'bundledDependencies'].every(k => equal(manifest[k], entry[k]));
}

async function verifyBundle(bundle, identity, entry) {
  await npmTool('sigstore').verify(bundle, {
    certificateIssuer: 'https://token.actions.githubusercontent.com',
    certificateIdentityURI: identity,
  });
  const response = await fetch(entry.dist.tarball, {redirect: 'error', signal: AbortSignal.timeout(30_000)});
  if (!response.ok || !await inspectPatchArchive(entry, Buffer.from(await response.arrayBuffer()))) {
    throw new Error('Unverified archive or install surface');
  }
}

async function provenance(entry, repository, read, verify) {
  const id = entry.name + '@' + entry.version;
  const url = registry + '-/npm/v1/attestations/' + id;
  if (entry.dist.attestations?.url !== url) return false;
  const {attestations} = await read(url);
  const slsa = 'https://slsa.dev/provenance/v1';
  const matches = attestations.filter(a => a.predicateType === slsa);
  if (matches.length !== 1) return false;
  const {bundle} = matches[0];
  const claim = JSON.parse(Buffer.from(bundle.dsseEnvelope.payload, 'base64'));
  const subject = claim.subject[0];
  const build = claim.predicate.buildDefinition;
  const workflow = build.externalParameters.workflow;
  if (claim._type !== 'https://in-toto.io/Statement/v1' || claim.predicateType !== slsa ||
      build.buildType !== 'https://slsa-framework.github.io/github-actions-buildtypes/workflow/v1' ||
      !build.resolvedDependencies?.some(source => source.uri === 'git+' + repository + '@' + workflow.ref &&
        /^[0-9a-f]{40}$/u.test(source.digest?.gitCommit)) || claim.subject.length !== 1 ||
      subject.name !== 'pkg:npm/' + id || !/^[a-f0-9]{128}$/u.test(subject.digest.sha512) ||
      'sha512-' + Buffer.from(subject.digest.sha512, 'hex').toString('base64') !== entry.dist.integrity ||
      workflow.repository !== repository || !/^\.github\/workflows\/[\w.-]+\.ya?ml$/u.test(workflow.path) ||
      !/^refs\/(heads|tags)\/[\w./-]+$/u.test(workflow.ref)) return false;
  const identity = repository + '/' + workflow.path + '@' + workflow.ref;
  await verify(bundle, identity, entry);
  return identity;
}

export async function verifyEstablishedPatch(base, next, selection, metadata, read, verify = verifyBundle,
  explain = () => {}) {
  // Only report fixed labels. Never include a registry value, URL or publisher ID.
  function reject(reason) {
    explain(reason);
    return false;
  }
  const {name, version} = selection;
  // Ambiguous nested copies and scoped publication identities use the normal review path.
  const key = 'node_modules/' + name;
  if (name.startsWith('@')) return reject('scoped package');
  if (!base.packages[key] || next.packages[key]?.version !== version ||
      Object.keys(next.packages).some(slot => slot.endsWith('/' + key))) {
    return reject('no unique existing top-level lock entry');
  }
  const prior = base.packages[key];
  if (!patch(prior.version, version)) return reject('not a stable forward patch');
  if (!patchOnlyGraph(base, next)) return reject('lock graph or dependency roles changed');
  const old = metadata.versions[prior.version];
  const current = metadata.versions[version];
  const repo = /^(?:git\+ssh:\/\/git@|(?:git\+)?https:\/\/)github\.com\/([\w.-]+\/[\w.-]+)\.git$/u.exec(old?.repository?.url);
  if (!repo || !old.maintainers?.length || !old.license || !current || current.deprecated) {
    return reject('incomplete source metadata or deprecated release');
  }
  if (old._npmUser?.trustedPublisher?.id !== 'github') {
    return reject('previous release lacks a GitHub trusted publisher');
  }
  for (const field of ['maintainers', '_npmUser', 'repository', 'license', 'scripts', 'bin',
    'peerDependencies', 'optionalDependencies', 'bundleDependencies', 'bundledDependencies']) {
    if (!equal(old[field], current[field])) {
      if (field === '_npmUser') {
        return reject(old._npmUser.trustedPublisher.oidcConfigId !== current._npmUser?.trustedPublisher?.oidcConfigId
          ? 'trusted publisher configuration ID changed' : 'npm publisher metadata changed');
      }
      return reject(`changed package metadata: ${field}`);
    }
  }
  if (['preinstall', 'install', 'postinstall', 'prepare'].some(k => Object.hasOwn(current.scripts ?? {}, k))) {
    return reject('install or prepare hook present');
  }
  for (const [entry, slot] of [[old, prior], [current, next.packages[key]]]) {
    if (entry.name !== name || entry.version !== slot.version || !entry.dist.signatures?.length ||
        entry.dist.integrity !== slot.integrity || entry.dist.tarball !== slot.resolved ||
        slot.resolved !== registry + name + '/-/' + name + '-' + slot.version + '.tgz' ||
        !equal(entry.dependencies ?? {}, slot.dependencies ?? {})) {
      return reject('missing registry signature or release metadata does not match the lock');
    }
  }
  const repository = 'https://github.com/' + repo[1];
  const before = await provenance(old, repository, read, verify);
  if (!before) return reject('previous release lacks qualifying provenance');
  const after = await provenance(current, repository, read, verify);
  if (!after) return reject('new release lacks qualifying provenance');
  if (before !== after) return reject('GitHub workflow identity changed');
  return true;
}
