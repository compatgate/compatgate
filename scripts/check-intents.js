// Fails a PR that changes what a project gets from a published package without a change intent for it. An intent
// `none` records that the change needs no release. The argument is the branch that the PR targets, such as
// `origin/main`; the comparison starts at the point where the PR branched off it.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, matchesGlob, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

// Files of a package that do not reach a project. `package.json` is compared by its fields instead:
// `devDependencies` and `scripts` stay in the repository.
const NOT_SHIPPED = ['**/test/**', '**/CHANGELOG.md', '**/tsconfig.test.json', '**/package.json'];

// The binary of @compatgate/core comes from the crates of the workspace, and its THIRD-PARTY-LICENSE from cargo-about:
// a change there reaches the core though it is outside packages/core. The lockfile counts too: a binary links the
// versions it pins.
const CORE_SOURCES = [
  'crates/**',
  'Cargo.toml',
  'Cargo.lock',
  'rust-toolchain.toml',
  '.cargo/**',
  'about.toml',
  'about.hbs',
];
const CORE_NOT_SHIPPED = ['crates/**/tests/**', 'crates/**/benches/**'];

// The fields of a manifest that a project that installs the package sees.
const CONSUMER_FIELDS = [
  'name',
  'type',
  'main',
  'module',
  'types',
  'typings',
  'exports',
  'imports',
  'bin',
  'files',
  'sideEffects',
  'engines',
  'os',
  'cpu',
  'dependencies',
  'peerDependencies',
  'peerDependenciesMeta',
  'optionalDependencies',
  'bundleDependencies',
];

/** The package names of the front matter of a change intent: the lines `"<name>": <bump>`. */
export function parseIntent(text) {
  const match = /^---\n([\s\S]*?)\n---/.exec(text);
  return match === null ? [] : [...match[1].matchAll(/^\s*["']([^"']+)["']\s*:/gm)].map(entry => entry[1]);
}

/** Whether the change of a manifest reaches a project; a package that the base lacks is new. */
export function consumerFieldsChanged(base, head) {
  return (
    base === undefined || CONSUMER_FIELDS.some(field => JSON.stringify(base[field]) !== JSON.stringify(head[field]))
  );
}

/** Whether a changed file of the repository builds into the binary of @compatgate/core. */
export function coreByRust(files) {
  return files.some(
    file =>
      CORE_SOURCES.some(glob => matchesGlob(file, glob)) && !CORE_NOT_SHIPPED.some(glob => matchesGlob(file, glob)),
  );
}

/** The changed packages that neither an intent of the PR nor a new version (the version PR) covers, sorted. */
export function missingIntents({ changed, intents, versioned }) {
  return [...new Set(changed)].filter(name => !intents.has(name) && !versioned.has(name)).sort();
}

const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' });

function projects(...filter) {
  const output = execFileSync('pnpm', ['ls', '-r', '--depth', '-1', '--json', ...filter], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  return JSON.parse(output).filter(project => project.private !== true);
}

function baseManifest(base, project) {
  const file = relative(ROOT, join(project.path, 'package.json')).split(sep).join('/');
  try {
    return JSON.parse(git('show', `${base}:${file}`));
  } catch {
    return undefined;
  }
}

export function main(argv) {
  const [target = 'origin/main'] = argv;
  const base = git('merge-base', target, 'HEAD').trim();
  const changed = projects(
    '--filter',
    `[${base}]`,
    ...NOT_SHIPPED.flatMap(glob => ['--changed-files-ignore-pattern', glob]),
  ).map(project => project.name);
  const files = git('diff', '--name-only', `${base}...HEAD`).split('\n').filter(Boolean);
  if (coreByRust(files)) {
    changed.push('@compatgate/core');
  }
  const versioned = new Set();
  for (const project of projects()) {
    const before = baseManifest(base, project);
    const after = JSON.parse(readFileSync(join(project.path, 'package.json'), 'utf8'));
    if (consumerFieldsChanged(before, after)) {
      changed.push(project.name);
    }
    if (before !== undefined && before.version !== after.version) {
      versioned.add(project.name);
    }
  }
  const added = git('diff', '--name-only', '--diff-filter=A', `${base}...HEAD`, '--', '.changeset/*.md')
    .split('\n')
    .filter(file => file !== '' && file !== '.changeset/README.md');
  const intents = new Set(added.flatMap(file => parseIntent(readFileSync(join(ROOT, file), 'utf8'))));
  const missing = missingIntents({ changed, intents, versioned });
  if (missing.length === 0) {
    console.log('Every changed package has a change intent.');
    return 0;
  }
  console.error(
    `These packages change what a project gets, and this PR has no change intent for them: ${missing.join(', ')}.\n` +
      'Run `pnpm change <package>` and commit the file in .changeset/. For a change that needs no release, ' +
      'record `pnpm change <package> --bump none`.',
  );
  return 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
