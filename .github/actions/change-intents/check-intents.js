// Fails a PR that changes what a project gets from a published package without a change intent for it. An intent
// `none` records that the change needs no release. The action of this directory runs it in compatgate and in
// compatgate/core-js; each repository names its own files that do not ship.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, matchesGlob, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

// The fields of a manifest that a project that installs the package sees. `devDependencies` and `scripts` stay in
// the repository.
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
  const frontMatter = /^---\r?\n[\s\S]*?\r?\n---/.exec(text)?.[0] ?? '';
  return [...frontMatter.matchAll(/^\s*["']([^"']+)["']\s*:/gm)].map(([, name]) => name);
}

/** Whether the change of a manifest reaches a project; a package that the base lacks is new. */
export function consumerFieldsChanged(before, after) {
  return (
    before === undefined ||
    CONSUMER_FIELDS.some(field => JSON.stringify(before[field]) !== JSON.stringify(after[field]))
  );
}

// The fields of a manifest whose `catalog:` versions come from pnpm-workspace.yaml when pnpm packs the package.
const DEPENDENCY_FIELDS = ['dependencies', 'peerDependencies', 'optionalDependencies'];

/**
 * The default catalog of pnpm-workspace.yaml: the entries indented under `catalog:`. pnpm writes their versions into
 * the packed manifest, so a change there changes what a project gets as much as a change of package.json does.
 */
export function parseCatalog(workspace) {
  const catalog = {};
  let inside = false;
  for (const line of workspace.split(/\r?\n/)) {
    if (/^\S/.test(line)) {
      inside = /^catalog:\s*$/.test(line);
    } else if (inside) {
      const entry = /^\s+(['"]?)([^'"\s]+)\1:\s*(\S+)/.exec(line);
      if (entry) {
        catalog[entry[2]] = entry[3].replace(/^(['"])(.*)\1$/, '$2');
      }
    }
  }
  return catalog;
}

/** The manifest as pnpm packs it: each `catalog:` version of a dependency field replaced by its catalog entry. */
export function withCatalog(manifest, catalog) {
  const resolved = { ...manifest };
  for (const field of DEPENDENCY_FIELDS) {
    if (manifest[field] !== undefined) {
      resolved[field] = Object.fromEntries(
        Object.entries(manifest[field]).map(([name, version]) => [
          name,
          version === 'catalog:' || version === 'catalog:default' ? (catalog[name] ?? version) : version,
        ]),
      );
    }
  }
  return resolved;
}

/**
 * The published packages that own a changed file which ships: each file belongs to the deepest package directory
 * that holds it, `''` being the root of the repository. A file of a private package counts for nobody.
 */
export function changedByFiles(projects, files, ignore) {
  const changed = new Set();
  for (const file of files) {
    if (ignore.some(glob => matchesGlob(file, glob))) {
      continue;
    }
    const owner = projects
      .filter(project => project.dir === '' || file.startsWith(`${project.dir}/`))
      .reduce(
        (best, project) => (best === undefined || project.dir.length > best.dir.length ? project : best),
        undefined,
      );
    if (owner !== undefined && !owner.private) {
      changed.add(owner.name);
    }
  }
  return [...changed];
}

/** The packages that a changed file outside their directory builds into, such as the crates of a native binary. */
export function extraPackages(extra, files) {
  return Object.entries(extra)
    .filter(([, { include, exclude = [] }]) =>
      files.some(
        file => include.some(glob => matchesGlob(file, glob)) && !exclude.some(glob => matchesGlob(file, glob)),
      ),
    )
    .map(([name]) => name);
}

/**
 * The changed packages that neither an intent of the PR nor a new version (the version PR) covers, sorted. A package
 * changes by a shipped file in its directory, by a field of its manifest that a project sees, or by a file of its
 * extra paths.
 */
export function decide({ changedByPath, manifests, intentTexts, extra, files }) {
  const changed = new Set([...changedByPath, ...extraPackages(extra, files)]);
  const versioned = new Set();
  for (const { before, after } of manifests) {
    if (consumerFieldsChanged(before, after)) {
      changed.add(after.name);
    }
    if (before !== undefined && before.version !== after.version) {
      versioned.add(after.name);
    }
  }
  const intents = new Set(intentTexts.flatMap(parseIntent));
  return [...changed].filter(name => !intents.has(name) && !versioned.has(name)).sort();
}

const globs = value => Array.isArray(value) && value.every(item => typeof item === 'string');

/** Whether `extra` maps each package to globs: `include` required, `exclude` optional. */
function validExtra(extra) {
  return (
    typeof extra === 'object' &&
    extra !== null &&
    !Array.isArray(extra) &&
    Object.values(extra).every(
      entry =>
        typeof entry === 'object' &&
        entry !== null &&
        globs(entry.include) &&
        (entry.exclude === undefined || globs(entry.exclude)),
    )
  );
}

/**
 * The settings of the action: `BASE`, the branch that the PR targets; `IGNORE`, globs of files that do not ship, one
 * per line; `EXTRA`, JSON `{"<package>": {"include": [globs], "exclude": [globs]}}`.
 */
export function readConfig(env) {
  if (!env.BASE) {
    throw new Error('BASE names no branch to compare with');
  }
  const extra = JSON.parse(env.EXTRA || '{}');
  if (!validExtra(extra)) {
    throw new Error('EXTRA must map package names to {"include": [globs], "exclude": [globs]}');
  }
  const ignore = (env.IGNORE || '')
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean);
  return { target: env.BASE, ignore, extra };
}

/** Gathers the changes of the PR through `io` and prints the decision; returns the exit code. */
export function main(env, io, out = console) {
  const { target, ignore, extra } = readConfig(env);
  const base = io.git(['merge-base', target, 'HEAD']).trim();
  // The base lacks a file that the PR adds: then it has no package or no catalog there.
  const atBase = file => {
    try {
      return io.git(['show', `${base}:${file}`]);
    } catch {
      return undefined;
    }
  };
  const read = file => {
    try {
      return io.read(join(io.root, file));
    } catch {
      return undefined;
    }
  };
  const catalogBefore = parseCatalog(atBase('pnpm-workspace.yaml') ?? '');
  const catalogAfter = parseCatalog(read('pnpm-workspace.yaml') ?? '');
  const projects = io.projects().map(project => ({
    ...project,
    dir: relative(io.root, project.path).split(sep).join('/'),
  }));
  const manifests = projects
    .filter(project => !project.private)
    .map(project => {
      const file = project.dir === '' ? 'package.json' : `${project.dir}/package.json`;
      const before = atBase(file);
      return {
        before: before === undefined ? undefined : withCatalog(JSON.parse(before), catalogBefore),
        after: withCatalog(JSON.parse(read(file)), catalogAfter),
      };
    });
  const lines = output => output.split('\n').filter(Boolean);
  const files = lines(io.git(['diff', '--name-only', `${base}...HEAD`]));
  const changedByPath = changedByFiles(projects, files, ignore);
  const intentTexts = lines(
    io.git(['diff', '--name-only', '--diff-filter=A', `${base}...HEAD`, '--', '.changeset/*.md']),
  )
    .filter(file => file !== '.changeset/README.md')
    .map(read);
  const missing = decide({ changedByPath, manifests, intentTexts, extra, files });
  if (missing.length === 0) {
    out.log('Every changed package has a change intent.');
    return 0;
  }
  out.error(
    `These packages change what a project gets, and this PR has no change intent for them: ${missing.join(', ')}.\n` +
      'Run `pnpm change <package>` and commit the file in .changeset/. For a change that needs no release, ' +
      'record `pnpm change <package> --bump none`.',
  );
  return 1;
}

/** git and pnpm of the repository in the working directory. */
function repositoryIo(root) {
  const run = (command, args) => execFileSync(command, args, { cwd: root, encoding: 'utf8' });
  return {
    root,
    git: args => run('git', args),
    projects: () => JSON.parse(run('pnpm', ['ls', '-r', '--depth', '-1', '--json'])),
    read: file => readFileSync(file, 'utf8'),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.env, repositoryIo(process.cwd()));
}
