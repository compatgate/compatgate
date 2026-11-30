import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createFilter } from '../src/options.ts';

// On Windows a backslash separates directories and cannot be part of a name.
test(
  'createFilter matches a project root whose name holds glob characters',
  { skip: process.platform === 'win32' },
  () => {
    for (const root of ['/work/app (1)', '/work/a\\b', '/work/[x]']) {
      const filter = createFilter({ include: 'src/**' }, root);
      assert.ok(filter(`${root}/src/a.js`), root);
      assert.ok(!filter(`${root}/lib/a.js`), root);
    }
  },
);
