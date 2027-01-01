"""CI only: enable the test extension and let it run on http://127.0.0.1 in a stopped Safari.

Safari normally asks a person for this. It is acceptable only because the machine is a disposable
GitHub-hosted runner and the extension is this repository's harmless test extension. The idea of
editing this file comes from btecu/safari-ad.
"""
import datetime
import os
import plistlib
import sys
from pathlib import Path

IDENTIFIER = "local.captcha-lab.fixture.Extension"
ORIGIN = "http://127.0.0.1/*"

if os.environ.get("GITHUB_ACTIONS") != "true" or os.environ.get("RUNNER_ENVIRONMENT") != "github-hosted":
    sys.exit("refusing: this only runs on a disposable GitHub-hosted Mac")

path = Path.home() / "Library/Containers/com.apple.Safari/Data/Library/Safari/WebExtensions/Extensions.plist"
with path.open("rb") as source:
    state = plistlib.load(source)
keys = [k for k in state if k == IDENTIFIER or k.startswith(IDENTIFIER + " (")]
if len(keys) != 1:
    sys.exit(f"expected one registered test extension, found {keys} among {list(state)}")
entry = state[keys[0]]
entry.update(Enabled=True, EnabledByUserGesture=True,
             EnabledModificationDate=datetime.datetime.now(), AccessibleOrigins=[ORIGIN])
entry.setdefault("GrantedPermissionOrigins", {})[ORIGIN] = datetime.datetime(4001, 1, 1)
entry.setdefault("RevokedPermissionOrigins", {}).pop(ORIGIN, None)
with path.open("wb") as target:
    plistlib.dump(state, target, fmt=plistlib.FMT_BINARY)
print("granted", keys[0])
