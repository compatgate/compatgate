// A local npm registry with the packages of a release, so that a check installs them by name and version, as a user
// installs them from npmjs.com. npm then picks the platform package of the core through its optionalDependencies, which
// an install of tarballs by path skips. The other packages come from npmjs.com through the registry.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const windows = process.platform === 'win32';
const npm = windows ? 'npm.cmd' : 'npm';

function freePort() {
  return new Promise((done, fail) => {
    const server = createServer();
    server.once('error', fail);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => done(port));
    });
  });
}

async function waitFor(url) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      if ((await fetch(url)).ok) {
        return;
      }
    } catch {
      // The server is not listening yet.
    }
    await new Promise(next => setTimeout(next, 200));
  }
  throw new Error(`the local registry does not answer at ${url}`);
}

/**
 * The core with its optionalDependencies: as `napi pre-publish` wrote them, or, for a check with the tarball of one
 * platform, the platform packages of the directory. Gives the path of the tarball.
 */
function withPlatformPackages(core, platforms, directory) {
  const work = mkdtempSync(join(directory, 'core-'));
  execFileSync('tar', ['-xzf', core, '-C', work]);
  const manifest = join(work, 'package', 'package.json');
  const pkg = JSON.parse(readFileSync(manifest, 'utf8'));
  if (pkg.optionalDependencies !== undefined) {
    return core;
  }
  pkg.optionalDependencies = Object.fromEntries(platforms.map(name => [name, pkg.version]));
  writeFileSync(manifest, `${JSON.stringify(pkg, null, 2)}\n`);
  const out = mkdtempSync(join(directory, '.core-'));
  execFileSync(npm, ['pack', '--ignore-scripts', '--pack-destination', out], {
    cwd: join(work, 'package'),
    stdio: 'ignore',
    shell: windows,
  });
  return join(out, readdirSync(out)[0]);
}

/**
 * Removes a temporary directory. Windows holds the files of a process that has just been killed for a moment, so
 * the removal tries again, and a failure is a warning: the check has its result already.
 */
export function remove(directory) {
  try {
    rmSync(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  } catch (error) {
    console.warn(`cannot remove ${directory}: ${error.message}`);
  }
}

/** Starts the registry and publishes the tarballs of `directory`. Gives its address and a function that stops it. */
export async function startRegistry(directory) {
  const root = mkdtempSync(join(tmpdir(), 'compatgate-registry-'));
  const config = join(root, 'config.yaml');
  copyFileSync(fileURLToPath(new URL('verdaccio.yaml', import.meta.url)), config);
  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;
  // The package exports neither `bin` nor its package.json: the script comes from the link of the root dependency.
  const bin = fileURLToPath(new URL('../node_modules/verdaccio/bin/verdaccio', import.meta.url));
  // The registry is a tool of the repository and needs the Node of `.nvmrc`; the check of the packages may run on
  // the lowest Node of `engines`, which REGISTRY_NODE then leaves to the project.
  const node = process.env.REGISTRY_NODE || process.execPath;
  const server = spawn(node, [bin, '--config', config, '--listen', `127.0.0.1:${port}`], {
    stdio: 'inherit',
  });
  // The registry, its storage and the repacked core live in `root`: stopping removes them, unless SMOKE_KEEP=1 keeps
  // them to look into a failure.
  const stop = () => {
    server.kill();
    if (process.env.SMOKE_KEEP === '1') {
      console.log(`kept the local registry in ${root}`);
    } else {
      remove(root);
    }
  };
  try {
    await waitFor(`${url}/-/ping`);
    const user = await fetch(`${url}/-/user/org.couchdb.user:smoke`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'smoke', password: 'smoke-password' }),
    });
    const { token } = await user.json();
    const npmrc = join(root, '.npmrc');
    writeFileSync(npmrc, `registry=${url}/\n//127.0.0.1:${port}/:_authToken=${token}\n`);

    const files = readdirSync(directory).filter(file => file.endsWith('.tgz'));
    const platforms = files.filter(file => /^compatgate-core-[a-z]/.test(file));
    const names = platforms.map(file => `@compatgate/${file.replace(/^compatgate-/, '').replace(/-\d.*$/, '')}`);
    const core = files.find(file => /^compatgate-core-\d/.test(file));
    const others = files.filter(file => /^compatgate-(eslint|bundler)-\d/.test(file));
    if (!core || others.length !== 2) {
      throw new Error(`expected the tarballs of core, eslint and bundler in ${directory}`);
    }
    const publish = path => {
      // npm takes a prerelease such as 0.1.0-next.0 only with a tag; the check installs by version, so any tag will do.
      const args = ['publish', path, '--userconfig', npmrc, '--registry', url, '--ignore-scripts', '--tag', 'smoke'];
      const run = spawnSync(npm, args, {
        // Outside the repository: npm refuses to run under the root package.json, whose devEngines names pnpm.
        cwd: root,
        encoding: 'utf8',
        shell: windows,
      });
      if (run.status !== 0) {
        throw new Error(`npm publish ${path} failed:\n${run.stdout}${run.stderr}`);
      }
    };
    for (const file of [...platforms, ...others]) {
      publish(resolve(directory, file));
    }
    publish(withPlatformPackages(resolve(directory, core), names, root));
    return { url, stop };
  } catch (error) {
    stop();
    throw error;
  }
}
