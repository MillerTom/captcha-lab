#!/bin/sh
# Creates "CAPTCHA Lab Installer.app", which starts the installer and opens it in your default browser.
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
node=$(command -v node)
apps="$HOME/Applications/CAPTCHA Lab"
mkdir -p "$apps"
osacompile -o "$apps/CAPTCHA Lab Installer.app" -e "do shell script \"PATH='$PATH' '$node' '$root/src/gui/server.ts' >/dev/null 2>&1 &\""
echo "Created: $apps/CAPTCHA Lab Installer.app"
