import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const major = version => /(\d+)/.exec(version)?.[1];

// The types describe the Node that runs the repository: with newer ones, TypeScript lets the code call an API that
// this Node lacks. Dependabot leaves the major of @types/node alone, so a move of `.nvmrc` raises it by hand.
test('the major of @types/node in the catalog is the major of the Node of .nvmrc', () => {
  const entry = /^\s*'@types\/node':\s*(\S+)/m.exec(read('pnpm-workspace.yaml'))?.[1];
  assert.ok(entry, 'pnpm-workspace.yaml has no catalog entry for @types/node');
  assert.equal(major(entry), major(read('.nvmrc')));
});
