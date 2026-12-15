'use strict';

const Assert = require('node:assert/strict');
const Fs = require('node:fs');
const Path = require('node:path');
const {ESLint} = require('eslint');
const packageJson = require('../../../package.json');

describe('Lint source coverage', function() {

  const project = Path.resolve(__dirname, '../../..');
  const eslint = new ESLint({cwd: project});
  const shared = 'src/shared';

  it('passes whole source directories to ESLint without shell-dependent glob expansion', function() {

    const groups = {
      chromium: ['src/chromium', shared],
      firefox: ['src/firefox', shared],
      tooling: ['src/tooling', 'scripts', 'gulpfile.js', 'build-cleanup.js'],
    };
    for (const target of [...Object.keys(groups), 'all']) {
      const command = target === 'all' ? 'lint' : 'lint:' + target;
      const [program, ...args] = packageJson.scripts[command].split(/\s+/);
      Assert.equal(program, 'eslint');
      const required = target === 'all' ? Object.values(groups).flat() : groups[target];
      for (const file of new Set(required)) {
        const covered = args.filter((arg) => ('./' + file + '/').startsWith(arg + '/'));
        Assert.equal(covered.length, 1, command + ' must cover ' + file + ' exactly once');
      }
    }

  });

  it('applies actual correctness rules to every shared module', async function() {

    const modules = Fs.readdirSync(Path.join(project, shared), {recursive: true})
        .filter((name) => name.endsWith('.js'));
    Assert.ok(modules.length > 0);
    for (const filename of modules) {
      const filePath = Path.join(project, shared, filename);
      Assert.equal(await eslint.isPathIgnored(filePath), false, filename);
      const config = await eslint.calculateConfigForFile(filePath);
      Assert.equal(config.rules['no-undef'][0], 2, filename);
      const [result] = await eslint.lintText(
          "'use strict';\nunknownSharedBinding();\n", {filePath},
      );
      Assert.ok(result.messages.some((message) => message.ruleId === 'no-undef'), filename);
    }

  });

  it('checks top-level build scripts, packaging and nested tooling with Node globals', async function() {

    for (const relative of ['gulpfile.js', 'build-cleanup.js', 'scripts/package-chromium-release.js',
      'src/tooling/package-source.js', 'src/tooling/test/lint-coverage.js']) {
      const filePath = Path.join(project, relative);
      const [result] = await eslint.lintText(
          "'use strict';\nmodule.exports = unknownBuildBinding();\n", {filePath},
      );
      Assert.deepEqual(result.messages.map((entry) => entry.ruleId), ['no-undef'], relative);
    }

  });

  it('preserves browser runtime and test rule coverage', async function() {

    for (const relative of [
      'src/chromium/background/service-worker.js',
      'src/firefox/background/event-page.js',
      'src/chromium/pages/options/index.js',
      'src/firefox/pages/options/index.js',
      'src/chromium/test/saved-effective.js',
      'src/firefox/test/saved-effective.test.js',
    ]) {
      const config = await eslint.calculateConfigForFile(Path.join(project, relative));
      Assert.equal(config.rules['no-undef'][0], 2, relative);
      Assert.equal(config.rules.strict[0], 2, relative);
      Assert.equal(config.rules['max-len'][0], 2, relative);
    }

  });

});
