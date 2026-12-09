---
"@compatgate/bundler": patch
---

From Vite 8.4.2 a build without `build.sourcemap` gives no source map of the transforms of Vite, and a finding shows the position in the transpiled module. Set `build.sourcemap` (for example `'hidden'`) for positions in the source.
