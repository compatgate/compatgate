import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const read = file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const major = version => Number(/(\d+)/.exec(version)?.[1]);

// The lowest Node of the published packages, from `engines`. The Node of `.nvmrc` runs only the repository.
const lowest = () => {
  const manifests = readdirSync(new URL('../packages', import.meta.url))
    .map(name => JSON.parse(read(`packages/${name}/package.json`)))
    .filter(manifest => !manifest.private);
  const majors = new Set(manifests.map(manifest => major(manifest.engines.node)));
  assert.equal(majors.size, 1, `the published packages differ in the major of engines.node: ${[...majors]}`);
  return [...majors][0];
};

// The types describe the lowest Node that a project runs the packages on: with newer ones, TypeScript lets the code
// call an API that this Node lacks. Dependabot leaves the major of @types/node alone, so a move of `engines` raises
// it by hand.
test('the major of @types/node in the catalog is the lowest major of engines.node', () => {
  const entry = /^\s*'@types\/node':\s*(\S+)/m.exec(read('pnpm-workspace.yaml'))?.[1];
  assert.ok(entry, 'pnpm-workspace.yaml has no catalog entry for @types/node');
  assert.equal(major(entry), lowest());
});

// The release publishes with the npm of this Node. Trusted publishing needs npm 11.5.1, which Node 24 ships first:
// npm 10 sends no OIDC token, and the registry answers the publish with 404.
test('the Node of .nvmrc ships an npm with trusted publishing', () => {
  assert.ok(major(read('.nvmrc')) >= 24, `.nvmrc names Node ${read('.nvmrc').trim()}, whose npm cannot publish`);
});
