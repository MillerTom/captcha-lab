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
| Extension tests (WebdriverIO) | e2e/specs |
| Update review | renovate.json, .github/workflows/renovate.yml |
