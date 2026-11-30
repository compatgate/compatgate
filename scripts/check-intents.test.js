import { test } from 'node:test';
import assert from 'node:assert/strict';
import { consumerFieldsChanged, coreByRust, missingIntents, parseIntent } from './check-intents.js';

test('parseIntent gives the packages of the front matter of an intent', () => {
  const text = '---\n"@compatgate/core": patch\n\'@compatgate/bundler\': none\n---\n\nA fix.\n';
  assert.deepEqual(parseIntent(text), ['@compatgate/core', '@compatgate/bundler']);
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

test('coreByRust counts the Rust sources and the lockfile of the binary, not the tests of the crates', () => {
  assert.equal(coreByRust(['crates/compatgate/src/lib.rs']), true);
  assert.equal(coreByRust(['Cargo.lock']), true);
  assert.equal(coreByRust(['about.toml']), true);
  assert.equal(coreByRust(['crates/compatgate/tests/corpus/methods.js', 'scripts/smoke.js', 'README.md']), false);
});

test('missingIntents names the changed packages that neither an intent nor a new version covers', () => {
  assert.deepEqual(
    missingIntents({
      changed: ['@c/b', '@c/a', '@c/v', '@c/i', '@c/a'],
      intents: new Set(['@c/i', '@c/other']),
      versioned: new Set(['@c/v']),
    }),
    ['@c/a', '@c/b'],
  );
});
