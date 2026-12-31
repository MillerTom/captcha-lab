# Changelog

## 0.3.0

- Releases now include a downloadable installer (zip), a SHA-256 checksum and a build provenance attestation.
- CI installs the packaged release on macOS and starts Chrome and Firefox with the installed extensions.
- Added code scanning, dependency review, linting, a coverage floor and pinned browser downloads.

Downloads are not signed with an Apple Developer ID, so macOS warns before opening them.
Needs Node.js 24 and git.

## 0.2.0

- Updated the GitHub Actions used by CI.

## 0.1.0

- First release.
