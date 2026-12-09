# @compatgate/bundler

## 0.3.2

### Patch Changes

- From Vite 8.4.2 a build without `build.sourcemap` gives no source map of the transforms of Vite, and a finding shows the position in the transpiled module. Set `build.sourcemap` (for example `'hidden'`) for positions in the source.

## 0.3.1

## 0.3.0

### Minor Changes

- The `extends` option of the core, of the bundler plugin and of `settings.compatgate` takes `{ allow: [...] }` objects too: base entries without a file, such as a list that a build tool computes.

### Patch Changes

- Updated dependencies:
  - @compatgate/core@0.3.0

## 0.2.2

### Patch Changes

- The plugin depends on unplugin ^3.7.0. With rspack 2.3.2 or newer, a build with modules from the persistent cache shows their partial findings too, as webpack does.

## 0.2.1

### Patch Changes

- The plugin matches `include` and `exclude` in a project whose directory name holds a backslash, such as `a\b` on Linux or macOS.

## 0.2.0

### Patch Changes

- Updated dependencies:
  - @compatgate/core@0.2.0

## 0.1.0

### Minor Changes

- The first release: the checker of JavaScript syntax and APIs against browserslist targets, the rules for ESLint and oxlint and the plugin for webpack, rspack, Vite, Rollup, Rolldown and esbuild.

## 0.1.0-next.0

### Minor Changes

- The first release: the checker of JavaScript syntax and APIs against browserslist targets, the rules for ESLint and oxlint and the plugin for webpack, rspack, Vite, Rollup, Rolldown and esbuild.

### Patch Changes

- Updated dependencies:
  - @compatgate/core@0.1.0-next.0
