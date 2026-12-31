# Contributing

Thanks for helping. Start with an issue labelled `good first issue`.

## Set up

Node 24 or later. The tool has no runtime dependencies, so just run `npm test`.
For the type check, run `npm ci --ignore-scripts && npm run typecheck`.
Browser tests live in `e2e/` and have their own package (see the README).

## Pull requests

- One change per pull request, with a test where behaviour changes.
- TypeScript runs directly in Node: no enums, namespaces or parameter properties; import with `.ts`.
- No new runtime dependencies without discussing it in an issue first.
- Adapters only plan steps. Commands are a file plus an argument array, never a shell string.

## Adding or updating a solver in `catalog.json`

- Link to the source. Never copy third-party code into this repository.
- Pin a full commit SHA and record the license (`none` if there is none).
- Mark a browser `works` only if you ran it there; say how in the pull request.
- When moving a pin, read the upstream diff and note any new permissions (`node src/updates.ts`).

## Scope

This is for testing on sites you own or are permitted to test, and for accessibility.
We do not accept changes that add detection evasion, proxy rotation, bulk solving,
account creation or targeting of specific third-party sites.
