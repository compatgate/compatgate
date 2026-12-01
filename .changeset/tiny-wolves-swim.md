---
"@compatgate/core": patch
---

The package depends on browserslist ^4.29.6. The loader of the native binding comes from @napi-rs/cli 3.11.1: it knows FreeBSD on ppc64 and reports the WASI build that a fallback of another package puts in place of the native one.
