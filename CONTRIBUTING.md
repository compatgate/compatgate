# Contributing

## Setup

- Node.js of `.nvmrc` and pnpm 12: `devEngines.packageManager` names pnpm, and pnpm downloads the locked version when another
  one runs. npm and npx refuse to run in the root of the repository.
- Rust: rustup installs the toolchain of `rust-toolchain.toml`.
- cargo-about 0.9.2, only for `pnpm third-party`, which writes the licenses of the crates of the binary:
  `cargo install cargo-about@0.9.2 --features cli --locked`. CI pins the same version.

```sh
pnpm install
pnpm run check
```

`pnpm run check` runs everything that CI runs: the check of the generated data, the format, the linters, the tests
of Rust and JavaScript and the type check.

## Compatibility data

`crates/compatgate/src/data/generated.rs` comes from `@mdn/browser-compat-data`. After an update of the package,
run `pnpm generate` and commit the result. Dependabot brings `@mdn/browser-compat-data` and `@types/web` in a PR of
their own: push the generated data, the reviewed expectations and a change intent of `@compatgate/core` to it.

## Dependencies

Dependabot updates the actions, the npm packages and the crates once a week. A release waits before Dependabot
offers it: 3 days for a patch, 7 for a minor, 30 for a major. pnpm refuses a release younger than a day and, through
`trustPolicy`, a release that proves its origin less than the ones before it; CI checks the registry signatures of
every package. A PR of Dependabot merges by itself when CI passes and every update in it is a patch or a minor of a
stable version, with the same maintainers, outside the production dependencies of npm. Majors, versions 0.x,
prereleases and production dependencies wait for the owner; a crate update also needs a change intent of
`@compatgate/core`.

## Changes

- A change of a published package records a change intent: run `pnpm change`, pick the packages and the bump, and
  commit the file in `.changeset/` with the change. The release workflow turns the intents into versions and
  changelogs. For a change of a package that needs no release, record the bump `none`. The check Change intents of
  CI fails a PR that changes a package without one; tests, `devDependencies` and the files outside the packages do
  not count, except the crates, the Cargo files and the license templates, which build into `@compatgate/core`.
- Commit messages follow [Conventional Commits](https://www.conventionalcommits.org).
