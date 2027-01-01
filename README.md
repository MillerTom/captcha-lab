# captcha-lab

[![test](https://github.com/zr-opensource/captcha-lab/actions/workflows/test.yml/badge.svg)](https://github.com/zr-opensource/captcha-lab/actions/workflows/test.yml)

**Status: early.** Extensions load in Chrome, Chromium, Firefox and Iztok. In Safari they load in automated tests only; none has been shown running on a page there. One local solver passes its own two sample images. No entry is confirmed to solve a real site's CAPTCHA.

Installs open-source CAPTCHA-solver browser extensions into isolated browser profiles on macOS.

Use it only on sites you own or are permitted to test, and for accessibility needs you have. Solving CAPTCHAs can break a site's terms of service.

## Requirements

- Node 24 or later, then `npm ci --omit=dev --ignore-scripts` (installs Puppeteer, which loads the extensions).
- git.
- podman, with its machine running, for entries that need a build. Upstream build code runs only in a container, which does have network access.
- The target browser. Safari needs Xcode.

## Use

    node src/cli.ts gui            # pick browsers and extensions, press Install
    node src/cli.ts list
    node src/cli.ts upgrade
    node src/cli.ts remove <id>

State lives in `~/.captcha-lab` (override with `CAPTCHA_LAB_HOME`). `remove` leaves the fetched source in `sources/`.

Safari cannot be isolated: the extension goes into your own Safari.

## What "support" means

- `untested`: nothing obvious rules it out.
- `needs-port`: the extension as published uses something that browser lacks.
- `unsupported`: it cannot work there without being redesigned, and the tool refuses to build it.

## Trust

The extensions are third-party code. Each is pinned to one commit, but a pin is not a review. Some ask for access to all sites, carry prebuilt binaries or models, or send page content to a paid service. The installer says when one can read every site. Do not log in to anything personal in these profiles. Nothing here audits their code.

Some builds download packages or binaries at build time, so a pinned commit does not make a build reproducible.

## Adding an entry

Add it to `catalog.json` with a full commit SHA, then run `npm test`. A target's `dir` is the folder holding `manifest.json`; with `build`, the commands run in a container at the source root first.

Safari: you can turn on "Allow unsigned extensions" with `scripts/safari-allow-unsigned.applescript`. It needs Accessibility access and an English Safari. Safari may ask for your password; the script never reads it. The setting resets when Safari quits. You tick each extension yourself.

Chrome: `src/chrome-pipe.ts` loads the extension into regular Google Chrome over its debugging pipe, in a dedicated profile. The command stays in the foreground until you quit that Chrome, and the extension is loaded again on each launch.

Browser tests: `cd e2e && npm ci --ignore-scripts && BROWSER=chrome npm test`. `EXTENSIONS=<id,id>` picks catalog entries and `CHECK_OPTIONS=1` also checks preset options.

Update review: Renovate opens a pull request when a pinned project has newer commits. Read the upstream diff, including manifest permissions, before merging; unchanged permissions do not mean the code is safe.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md), [docs/architecture.md](docs/architecture.md) and [SECURITY.md](SECURITY.md).

## License

MIT for this tool. Catalogued extensions keep their own licenses and are not included here.

## Graphical installer

```
sh scripts/make-installer-app.sh   # once; creates ~/Applications/CAPTCHA Lab/CAPTCHA Lab Installer.app
node src/gui/server.ts             # or run it from a terminal
```

Pick browsers, pick extensions, set their options, press Install. Browsers that need no password are preselected;
Safari is not. See [docs/distribution.md](docs/distribution.md) for what a release for everyday users still needs.

| Browser | What Install does | What you do |
|---|---|---|
| Chrome, Chromium | Builds, then creates "<browser> with CAPTCHA Lab.app" | Open that app |
| Firefox, Iztok | Same; the extensions are temporary add-ons loaded at each start | Open that app |
| Safari | Builds and registers each extension | Turn on "Allow unsigned extensions", tick each one, grant site access |

The launcher apps use their own browser profile. The Chromium one skips the macOS Keychain, so do not save passwords in it. Safari has no separate profile here. Safari blocks software from
ticking extensions, and it forgets "Allow unsigned extensions" whenever it quits. Preset options are written into the
built copy; in Safari they apply once the extension is on. API keys end up in that copy under `~/.captcha-lab`.

Loading and stored options are tested. **Whether an extension solves a CAPTCHA is not.**

## CI/CD

| What | Tool |
|---|---|
| Unit tests and coverage | Vitest |
| Browser end-to-end (Chrome, Chromium, Firefox, Firefox Nightly, Safari; Iztok locally) | WebdriverIO test runner |
| Graphical installer end-to-end | Playwright |
| Lint and static analysis | Biome, TypeScript, shellcheck, actionlint, CodeQL, dependency review |
| Releases | GitHub Actions: zip, `SHA256SUMS`, build provenance, generated notes |

`test` runs on every push and pull request. `extensions` (manual) builds each third-party entry and tests it.
`safari` checks that the installed test extension runs on a local page in real Safari. Safari normally asks a person
for that access, so the test grants it by editing Safari's settings file, which it refuses to do anywhere but a
disposable GitHub-hosted Mac. Started by hand, it also loads the no-build extensions (loading only). `renovate` runs weekly and proposes pin updates. Checks on its pull requests wait
until a maintainer approves them or closes and reopens the pull request. To release, set the version in `package.json` and push a matching `v*` tag.

Verify a download: `gh attestation verify captcha-lab-<version>.zip -R zr-opensource/captcha-lab`.

## Install and stay up to date (Homebrew)

```
brew tap zr-opensource/captcha-lab https://github.com/zr-opensource/captcha-lab
brew trust zr-opensource/captcha-lab
brew install --HEAD zr-opensource/captcha-lab/captcha-lab
brew services start zr-opensource/captcha-lab/captcha-lab
```

The service runs hourly: it installs new commits on `main`, refreshes the installer app and upgrades the
extensions you chose in it. Leave out `--HEAD` to receive numbered releases only. Outside the default Homebrew
prefix, Node 24 or later must already be on your `PATH`.
