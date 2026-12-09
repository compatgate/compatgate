# @compatgate/core

## 0.3.2

### Patch Changes

- The native binary builds with serde_json 1.0.157, which fixes RUSTSEC-2026-0649 and RUSTSEC-2026-0650, and with serde 1.0.230: crates.io yanked 1.0.229.

- The core parses code with oxc 0.161.

- The core resolves browserslist queries with browserslist-rs 0.23.0 and browserslist-data 0.4.1.

- The support data comes from @mdn/browser-compat-data 8.1.12 and @types/web 0.0.368.

## 0.3.1

### Patch Changes

- The native binary builds with pin-project-lite 0.2.19: crates.io yanked 0.2.17.

## 0.3.0

### Minor Changes

- The `extends` option of the core, of the bundler plugin and of `settings.compatgate` takes `{ allow: [...] }` objects too: base entries without a file, such as a list that a build tool computes.

## 0.2.2

### Patch Changes

- The support data comes from @mdn/browser-compat-data 8.1.11 and @types/web 0.0.367.

- The native binary builds with napi 3.16.3, napi-derive 3.7.2, globset 0.4.22 and serde_json 1.0.154.

- The native binary builds with napi 3.16.3.

- The core resolves browserslist queries with browserslist-rs 0.22.0 and its newer data of browser releases.

- The core parses with oxc 0.160.

- The package depends on browserslist ^4.29.6. The loader of the native binding comes from @napi-rs/cli 3.11.1: it knows FreeBSD on ppc64 and reports the WASI build that a fallback of another package puts in place of the native one.

## 0.2.1

## 0.2.0

### Minor Changes

- The package ships a JSON Schema of compatgate.jsonc, @compatgate/core/compatgate.schema.json, and the core accepts the key "$schema" in the file.

## 0.1.0

### Minor Changes

- The first release: the checker of JavaScript syntax and APIs against browserslist targets, the rules for ESLint and oxlint and the plugin for webpack, rspack, Vite, Rollup, Rolldown and esbuild.

## 0.1.0-next.0

### Minor Changes

- The first release: the checker of JavaScript syntax and APIs against browserslist targets, the rules for ESLint and oxlint and the plugin for webpack, rspack, Vite, Rollup, Rolldown and esbuild.
