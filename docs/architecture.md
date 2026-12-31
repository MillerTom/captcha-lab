# Architecture

    catalog.json -> fetch -> inspect -> build -> install -> launch

| Part | File |
|---|---|
| Shared types | src/types.ts |
| Catalog validation | src/catalog.ts |
| Fetch a pinned commit | src/fetch.ts |
| Permission and binary report | src/inspect.ts |
| Sandboxed build | src/build.ts |
| Per-browser plans | src/adapters/ |
| Chrome loader | src/chrome-pipe.ts |
| Command line | src/cli.ts |
| Smoke test, update review | src/smoke.ts, src/updates.ts |
