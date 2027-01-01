# Making the installer usable by everyday people

Goal: nothing asks for a password that does not have to, and nothing consent-related is hidden or auto-answered.

## Already true
- Chrome, Chromium, Firefox and Iztok install into the person's own folders: no admin password.
- The Chromium lab profile skips the Keychain prompt.
- Safari is opt-in, and the installer says beforehand what it will ask.

## Still in the way of a non-technical user
| Barrier | Fix | Cost or limit |
|---|---|---|
| Safari needs "Allow unsigned extensions" and a password | Sign with an Apple Developer ID and notarize. An Apple engineer [reports](https://developer.apple.com/forums/thread/782005) support from Safari 18.4; [Apple's docs](https://developer.apple.com/documentation/safariservices/distributing-your-safari-web-extension) describe the route | Apple Developer Program, about $99 a year. Untested here. The person still enables each extension |
| macOS warns about or blocks a downloaded app | Ship the installer itself signed and notarized ([background](https://eclecticlight.co/2024/08/10/gatekeeper-and-notarization-in-sequoia/)) | Same membership |
| Needs Node, git, Xcode (Safari) and podman (some builds) | Ship a self-contained app with prebuilt extensions | See licensing |
| Licensing | 15 of the 31 cataloged projects declare no license, so their builds cannot be redistributed. Ask the authors, or keep building on the person's Mac | GPL and AGPL builds must come with their source |

## Safari with no clicks at all

Possible only on a managed (supervised) Mac with macOS 15 or later, using Apple's
[Safari extensions declaration](https://support.apple.com/guide/deployment/safari-extensions-management-declarative-depff7fad9d8/web)
in your device management tool, with a signed and notarized build (set `CAPTCHA_LAB_TEAM_ID`). Untested here.
No supported way was found for other Macs.

## Do this before inviting everyday users
The extensions are unaudited. Some send passwords or CAPTCHAs over unencrypted HTTP, and many can read every site.
A power user can judge that; most people cannot. A public release should offer only extensions someone has reviewed.

## Stores
Some CAPTCHA solvers are listed in the Chrome Web Store. Its
[program policies](https://developer.chrome.com/docs/webstore/program-policies/policies) do not name CAPTCHAs, but
forbid facilitating unauthorized access to content, so acceptance is not certain. Firefox and App Store policies have
not been checked.
