#!/bin/sh
# Double-click to open the installer. Keep this folder: the browsers it sets up run from it.
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1 || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 24 ]; then
  echo "CAPTCHA Lab needs Node.js 24 or later. Get it from https://nodejs.org and open this again."
  exit 1
fi
if [ ! -d node_modules/puppeteer-core ]; then
  npm ci --omit=dev --ignore-scripts || exit 1
fi
exec node src/gui/server.ts
