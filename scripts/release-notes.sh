#!/bin/sh
# Checks that tag $1 matches package.json and prints that version's section of CHANGELOG.md.
set -eu
cd "$(dirname "$0")/.."
version=$(node -p 'require("./package.json").version')
[ "$1" = "v$version" ] || { echo "tag $1 does not match package.json version $version" >&2; exit 1; }
notes=$(awk -v h="## $version" '$0 == h || index($0, h " ") == 1 { on = 1; next } /^## / { on = 0 } on' CHANGELOG.md)
[ -n "$notes" ] || { echo "CHANGELOG.md has no section for $version" >&2; exit 1; }
printf '%s\n' "$notes"
