import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  changedByFiles,
  consumerFieldsChanged,
  decide,
  extraPackages,
  main,
  parseCatalog,
  parseIntent,
  readConfig,
  withCatalog,
} from './check-intents.js';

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

test('parseCatalog reads the default catalog of pnpm-workspace.yaml, quoted or not', () => {
  const workspace = [
    'packages:',
    '  - packages/*',
    '',
    'catalog:',
    "  '@types/node': ^22",
    '  browserslist: "^4.28.0"',
    '  eslint: ^10.12.0',
    '',
    'allowBuilds:',
    '  esbuild: true',
  ].join('\r\n');
  assert.deepEqual(parseCatalog(workspace), { '@types/node': '^22', browserslist: '^4.28.0', eslint: '^10.12.0' });
  assert.deepEqual(parseCatalog('packages:\n  - a\n'), {});
  // An indented line before any key belongs to no catalog.
  assert.deepEqual(parseCatalog('  x: ^1\ncatalog:\n  y: ^2\n'), { y: '^2' });
});

test('withCatalog writes the catalog versions into the dependency fields, as pnpm packs them', () => {
  const pkg = {
    name: 'a',
    dependencies: { b: 'catalog:', c: '^1.0.0', d: 'catalog:default', e: 'catalog:' },
    peerDependencies: { f: 'catalog:' },
    devDependencies: { g: 'catalog:' },
  };
  assert.deepEqual(withCatalog(pkg, { b: '^2.0.0', d: '^3.0.0', f: '^4.0.0', g: '^5.0.0' }), {
    name: 'a',
    // An entry that the catalog lacks keeps its reference; devDependencies stay as written.
    dependencies: { b: '^2.0.0', c: '^1.0.0', d: '^3.0.0', e: 'catalog:' },
    peerDependencies: { f: '^4.0.0' },
    devDependencies: { g: 'catalog:' },
  });
  assert.deepEqual(withCatalog({ name: 'a' }, { b: '1' }), { name: 'a' });
});

const PROJECTS = [
  { name: 'root', dir: '', private: true },
  { name: 'a', dir: 'packages/a' },
  { name: 'ab', dir: 'packages/ab' },
  { name: 'nested', dir: 'packages/a/nested' },
];

test('changedByFiles gives each shipped file to the deepest package that holds it', () => {
  assert.deepEqual(
    changedByFiles(PROJECTS, ['packages/a/src/x.ts', 'packages/a/nested/y.ts', 'packages/ab/z.ts'], []).sort(),
    ['a', 'ab', 'nested'],
  );
  // The private root owns the files outside the packages; ignored files count for nobody.
  assert.deepEqual(changedByFiles(PROJECTS, ['README.md', 'packages/a/test/x.test.ts'], ['**/test/**']), []);
  // A published root package owns every file that no deeper package holds.
  assert.deepEqual(changedByFiles([{ name: 'solo', dir: '' }], ['src/x.ts', 'test/y.ts'], ['test/**']), ['solo']);
});

/** A repository in memory: what git and pnpm would answer for a PR. */
function fakeIo({ files = [], added = [], head = {}, before = {} }) {
  const calls = [];
  return {
    calls,
    root: '/repo',
    git: args => {
      calls.push(args.join(' '));
      if (args[0] === 'merge-base') return 'abc123\n';
      if (args[0] === 'show') {
        const file = args[1].replace(/^abc123:/, '');
        if (!(file in before)) throw new Error(`no ${file}`);
        return before[file];
      }
      return (args.includes('--diff-filter=A') ? added : files).join('\n');
    },
    projects: () =>
      Object.keys(head)
        .filter(file => file.endsWith('package.json'))
        .map(file => {
          const { name, private: hidden } = JSON.parse(head[file]);
          const dir = file === 'package.json' ? '' : file.slice(0, -'/package.json'.length);
          return { name, path: dir === '' ? '/repo' : `/repo/${dir}`, private: hidden };
        }),
    read: file => {
      const relative = file.slice('/repo/'.length);
      if (!(relative in head)) throw new Error(`no ${relative}`);
      return head[relative];
    },
  };
}

const json = value => JSON.stringify(value);
const WORKSPACE = { 'package.json': json({ name: 'root', private: true }) };

test('main passes a PR whose changed packages have intents, and reads only the intents that the PR adds', () => {
  const io = fakeIo({
    files: ['packages/a/src/x.ts', 'packages/a/test/x.test.ts', 'package.json'],
    added: ['.changeset/x.md', '.changeset/README.md'],
    head: {
      ...WORKSPACE,
      'packages/a/package.json': json(manifest('a', '1.0.0')),
      '.changeset/x.md': '---\n"a": patch\n---\n',
    },
    before: { 'packages/a/package.json': json(manifest('a', '1.0.0')), 'package.json': WORKSPACE['package.json'] },
  });
  const logs = [];
  const code = main({ BASE: 'origin/main', IGNORE: '**/test/**' }, io, { log: m => logs.push(m), error: assert.fail });
  assert.equal(code, 0);
  assert.deepEqual(logs, ['Every changed package has a change intent.']);
  assert.ok(io.calls.includes('merge-base origin/main HEAD'));
});

test('main counts a catalog change for a dependency, not for a devDependency', () => {
  const pkg = { name: 'a', version: '1.0.0', dependencies: { b: 'catalog:' }, devDependencies: { t: 'catalog:' } };
  const setup = catalogAfter =>
    fakeIo({
      files: ['pnpm-workspace.yaml'],
      head: {
        ...WORKSPACE,
        'packages/a/package.json': json(pkg),
        'pnpm-workspace.yaml': `catalog:\n${catalogAfter}\n`,
      },
      before: {
        ...WORKSPACE,
        'packages/a/package.json': json(pkg),
        'pnpm-workspace.yaml': 'catalog:\n  b: ^1.0.0\n  t: ^22\n',
      },
    });
  const out = { log: () => {}, error: () => {} };
  assert.equal(main({ BASE: 'origin/main' }, setup('  b: ^1.0.0\n  t: ^24'), out), 0);
  assert.equal(main({ BASE: 'origin/main' }, setup('  b: ^2.0.0\n  t: ^22'), out), 1);
});

test('main fails a PR without an intent and names the packages and the commands', () => {
  const io = fakeIo({
    files: ['crates/x/src/lib.rs', 'packages/b/src/y.ts'],
    head: { 'packages/b/package.json': json(manifest('b', '1.0.0')) },
    before: { 'packages/b/package.json': json(manifest('b', '1.0.0')) },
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

test('main takes a package that the base lacks as new', () => {
  const io = fakeIo({
    files: ['packages/n/src/a.ts'],
    head: { 'packages/n/package.json': json(manifest('n', '0.0.0')) },
  });
  const errors = [];
  assert.equal(main({ BASE: 'origin/main' }, io, { log: assert.fail, error: m => errors.push(m) }), 1);
  assert.match(errors[0], /for them: n\./);
});
