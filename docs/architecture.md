# Architecture

    catalog.json -> fetch -> build -> install -> launch

| Part | File |
|---|---|
| Shared types | src/types.ts |
| Catalog validation | src/catalog.ts |
| Fetch a pinned commit | src/fetch.ts |
| Install, upgrade, remove | src/engine.ts |
| Manifest checks | src/manifest.ts |
| Sandboxed build | src/build.ts |
| Safari packaging (Apple tools) | src/safari.ts |
| Browser loaders (Puppeteer) | src/chrome-pipe.ts, src/bidi.ts |
| Command line | src/cli.ts |
| Extension tests (WebdriverIO) | e2e/specs |
| Update review | renovate.json, .github/workflows/renovate.yml |
