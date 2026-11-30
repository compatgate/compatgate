import { test } from 'node:test';
import assert from 'node:assert/strict';
import { consumerFieldsChanged, decide, extraPackages, main, parseIntent, readConfig } from './check-intents.js';

test('parseIntent gives the packages of the front matter, with LF or CRLF line ends', () => {
  const text = '---\n"@compatgate/core": patch\n\'@compatgate/bundler\': none\n---\n\nA fix.\n';
  assert.deepEqual(parseIntent(text), ['@compatgate/core', '@compatgate/bundler']);
  assert.deepEqual(parseIntent(text.replaceAll('\n', '\r\n')), ['@compatgate/core', '@compatgate/bundler']);
  assert.deepEqual(parseIntent('No front matter.\n'), []);
});

test('consumerFieldsChanged sees the fields that reach a project, not the ones of the repository', () => {
  const base = { name: 'a', version: '1.0.0', dependencies: { x: '^1.0.0' }, devDependencies: { t: '^5.0.0' } };
  assert.equal(
    consumerFieldsChanged(base, { ...base, devDependencies: { t: '^6.0.0' }, scripts: { b: 'tsc' } }),
    false,
  );
  assert.equal(consumerFieldsChanged(base, { ...base, version: '1.0.1' }), false);
  assert.equal(consumerFieldsChanged(base, { ...base, dependencies: { x: '^2.0.0' } }), true);
  assert.equal(consumerFieldsChanged(base, { ...base, optionalDependencies: { y: '1.0.0' } }), true);
  assert.equal(consumerFieldsChanged(undefined, base), true);
});

const RUST = { '@c/core': { include: ['crates/**', 'Cargo.lock'], exclude: ['crates/**/tests/**'] } };

test('extraPackages names the packages that a changed file outside their directory builds into', () => {
  assert.deepEqual(extraPackages(RUST, ['crates/x/src/lib.rs']), ['@c/core']);
  assert.deepEqual(extraPackages(RUST, ['Cargo.lock', 'README.md']), ['@c/core']);
  assert.deepEqual(extraPackages(RUST, ['crates/x/tests/corpus.js', 'scripts/a.js']), []);
  assert.deepEqual(extraPackages({ '@c/x': { include: ['a/**'] } }, ['a/b.js']), ['@c/x']);
  assert.deepEqual(extraPackages({}, ['crates/x/src/lib.rs']), []);
});

const manifest = (name, version, dependencies = {}) => ({ name, version, dependencies });

test('decide names the changed packages that neither an intent nor a new version covers, sorted', () => {
  assert.deepEqual(
    decide({ changedByPath: ['@c/b', '@c/a', '@c/b'], manifests: [], intentTexts: [], extra: {}, files: [] }),
    ['@c/a', '@c/b'],
  );
});

test('decide counts a manifest change and a file of an extra path, and an intent or a new version covers them', () => {
  const input = {
    changedByPath: [],
    manifests: [
      { before: manifest('@c/dep', '1.0.0'), after: manifest('@c/dep', '1.0.0', { x: '^2.0.0' }) },
      { before: manifest('@c/dev', '1.0.0'), after: { ...manifest('@c/dev', '1.0.0'), devDependencies: { t: '1' } } },
      { before: manifest('@c/released', '1.0.0'), after: manifest('@c/released', '1.1.0', { x: '^2.0.0' }) },
      { before: undefined, after: manifest('@c/new', '0.0.0') },
    ],
    intentTexts: [],
    extra: RUST,
    files: ['crates/x/src/lib.rs'],
  };
  // The version PR covers @c/released; the change of devDependencies does not count.
  assert.deepEqual(decide(input), ['@c/core', '@c/dep', '@c/new']);
  const intents = ['---\n"@c/core": none\n"@c/dep": patch\n---\n', '---\r\n"@c/new": minor\r\n---\r\n'];
  assert.deepEqual(decide({ ...input, intentTexts: intents }), []);
});

test('readConfig reads the target, the ignored globs and the extra paths, and rejects bad input', () => {
  assert.deepEqual(readConfig({ BASE: 'origin/main', IGNORE: '**/test/**\n\n  CHANGELOG.md \n', EXTRA: '' }), {
    target: 'origin/main',
    ignore: ['**/test/**', 'CHANGELOG.md'],
    extra: {},
  });
  assert.deepEqual(readConfig({ BASE: 'origin/main', EXTRA: JSON.stringify(RUST) }).extra, RUST);
  assert.throws(() => readConfig({ BASE: 'origin/main', EXTRA: '[1]' }), /EXTRA must map package names/);
  assert.throws(() => readConfig({ BASE: 'origin/main', EXTRA: '{"a": {"include": "x"}}' }), /EXTRA must map/);
  assert.deepEqual(readConfig({ BASE: 'origin/main', EXTRA: '{"a": {"include": ["x"]}}' }).extra, {
    a: { include: ['x'] },
  });
  for (const bad of ['{"a": null}', '{"a": {"exclude": ["x"]}}', '{"a": {"include": ["x"], "exclude": "y"}}', 'null']) {
    assert.throws(() => readConfig({ BASE: 'origin/main', EXTRA: bad }), /EXTRA must map/, bad);
  }
  assert.deepEqual(readConfig({ BASE: 'origin/main' }).ignore, []);
  assert.throws(() => readConfig({ EXTRA: '' }), /BASE names no branch/);
});

/** A repository in memory: what git and pnpm would answer for a PR. */
function fakeIo({ changedByPath = [], files = [], added = [], manifests = {}, before = {}, texts = {} }) {
  const calls = [];
  return {
    calls,
    root: '/repo',
    git: args => {
      calls.push(['git', ...args]);
      if (args[0] === 'merge-base') return 'abc123\n';
      if (args[0] === 'show') {
        const file = args[1].replace(/^abc123:/, '');
        if (!(file in before)) throw new Error(`no ${file}`);
        return JSON.stringify(before[file]);
      }
      return (args.includes('--diff-filter=A') ? added : files).join('\n');
    },
    projects: filter => {
      calls.push(['pnpm', ...filter]);
      const names = filter.length === 0 ? Object.keys(manifests) : changedByPath;
      return names.map(name => ({ name, path: `/repo/${name}`, private: name === 'root' }));
    },
    read: file => (file.endsWith('/package.json') ? JSON.stringify(manifests[file.split('/')[2]]) : texts[file]),
  };
}

test('main passes a PR whose changed packages have intents, and reads only the intents that the PR adds', () => {
  const io = fakeIo({
    changedByPath: ['a', 'root'],
    added: ['.changeset/x.md', '.changeset/README.md'],
    // The private root changes its dependencies: it publishes nothing, so it needs no intent.
    manifests: { a: manifest('a', '1.0.0'), root: manifest('root', '1.0.0', { x: '^2.0.0' }) },
    before: { 'a/package.json': manifest('a', '1.0.0'), 'root/package.json': manifest('root', '1.0.0') },
    texts: { '/repo/.changeset/x.md': '---\n"a": patch\n---\n' },
  });
  const logs = [];
  const code = main({ BASE: 'origin/main', IGNORE: '**/test/**' }, io, { log: m => logs.push(m), error: assert.fail });
  assert.equal(code, 0);
  assert.deepEqual(logs, ['Every changed package has a change intent.']);
  // The changed-since filter starts at the merge base of the target and ignores the given globs.
  const commands = io.calls.map(call => call.join(' '));
  assert.ok(commands.includes('git merge-base origin/main HEAD'));
  assert.ok(commands.includes('pnpm --filter [abc123] --changed-files-ignore-pattern **/test/**'));
});

test('main fails a PR without an intent and names the packages and the commands', () => {
  const io = fakeIo({
    changedByPath: ['b'],
    files: ['crates/x/src/lib.rs'],
    manifests: { b: manifest('b', '1.0.0') },
    before: { 'b/package.json': manifest('b', '1.0.0') },
  });
  const errors = [];
  const code = main({ BASE: 'origin/main', EXTRA: JSON.stringify(RUST) }, io, {
    log: assert.fail,
    error: m => errors.push(m),
  });
  assert.equal(code, 1);
  assert.match(errors[0], /no change intent for them: @c\/core, b\./);
  assert.match(errors[0], /pnpm change <package> --bump none/);
});
