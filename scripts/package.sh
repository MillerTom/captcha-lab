#!/bin/sh
# Builds dist/captcha-lab-<version>.zip and its SHA-256 from the files committed at HEAD.
set -eu
cd "$(dirname "$0")/.."
version=$(node -p 'require("./package.json").version')
name="captcha-lab-$version"
mkdir -p dist
git archive --format=zip --prefix="$name/" -o "dist/$name.zip" HEAD \
  src catalog.json options scripts docs package.json README.md CHANGELOG.md LICENSE SECURITY.md \
  "Install CAPTCHA Lab.command"
cd dist
shasum -a 256 "$name.zip" > "$name.zip.sha256"
echo "dist/$name.zip"
