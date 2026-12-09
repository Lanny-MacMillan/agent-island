# Packaging

Builds use [electron-builder](https://www.electron.build). Output goes to `dist/` (git-ignored).

## Test build for friends (unsigned)

    npm run dist:mac

Makes `dist/Agent-Island-<version>-arm64.zip` (Apple Silicon) and `-x64.zip` (Intel). It needs the art
pack in `assets/modern-interiors/` and fails without it, so a build you hand out always has the art.

What goes in the app:
- `src/`, `scenes/` and `package.json`. No tests, docs or scripts.
- Only the art the scenes use, staged by `scripts/stage-art.js` into the git-ignored `build-art/`:
  every image a scene names plus the 16x16 character layers (about 12 MB instead of the 320 MB pack).
  It lives inside `app.asar`, never as loose files, which is how the LimeZu license allows it.
- LimeZu's credit is in the app's About dialog.

Sending it: share the zip through a private link or AirDrop. **Don't attach it to a public GitHub release or
a public repo.** The zip contains the licensed art, which is only allowed inside the app you hand out to people.
The repo is private and has no collaborators, so a GitHub release would not reach friends anyway.

The build is ad-hoc signed, not signed with an Apple Developer ID, so macOS blocks it the first time.
Tell testers: unzip, drag **Agent Island.app** to Applications, then either right-click it, choose **Open**, and
confirm; or run `xattr -cr "/Applications/Agent Island.app"` once and open it normally.

Check a build: `node scripts/check-packaged.js "dist/mac-arm64/Agent Island.app"` launches it against a scratch
home folder and confirms the scene loads and the art loads from inside the app.

## Signed and notarized build (needs an Apple Developer account)

    npm run dist:mac:signed

Not yet run: it needs a paid Apple Developer account. The preflight (`scripts/require-signing.js`) stops
with a clear message if anything below is missing, because electron-builder would otherwise quietly skip signing.

1. In your Apple Developer account, create a **Developer ID Application** certificate and install it in your
   keychain (or export it as a `.p12` and set `CSC_LINK` to its path and `CSC_KEY_PASSWORD`).
2. Notarization credentials, either:
   - `APPLE_ID` (your Apple ID), `APPLE_APP_SPECIFIC_PASSWORD` (from appleid.apple.com) and `APPLE_TEAM_ID`; or
   - an App Store Connect API key: `APPLE_API_KEY` (path to the `.p8`), `APPLE_API_KEY_ID`, `APPLE_API_ISSUER`.
3. Run the command. It signs with the hardened runtime and `build-resources/entitlements.mac.plist`, submits
   to Apple, and staples the ticket. Then run `check-packaged.js` on the result and
   `spctl -a -vv "dist/mac-arm64/Agent Island.app"`, which should say "Notarized Developer ID".

## Icon

`build-resources/icon.icns` is drawn from the original island art. Redraw it with
`python3 scripts/art/make_icon.py` (needs Pillow). It uses nothing from the LimeZu pack.

## CI

- `art-guard` fails if the art, staged art or a built app (`.zip`, `.asar`, `.app`) is tracked now or in any
  commit in history.
- `package-linux` builds the AppImage and tar.gz without the art, launches the unpacked app under a virtual
  display and fails if any LimeZu file is inside. It runs on every pull request.
- `package-windows` builds the Windows zip and installer without the art on a Windows runner, launches the
  unpacked app and fails if any LimeZu file is inside. Windows minutes bill at 2x, so it runs on pushes to
  main only.
- There are no macOS jobs: GitHub's hosted macOS runners were rarely assigned. Before merging, check the
  Mac build locally, on a checkout without the art:

      npm test && npm run test:smoke
      node scripts/stage-art.js
      npx electron-builder --mac --arm64 --dir -c.mac.identity=- -c.mac.hardenedRuntime=false --publish never
      node scripts/check-packaged.js "dist/mac-arm64/Agent Island.app" --expect-no-art

## Windows (experimental)

    npm run dist:win

Needs the art pack locally (`--require-art`) and makes `dist/Agent-Island-<version>-win-x64.zip` and
`dist/Agent-Island-Setup-<version>-win-x64.exe`. The unpacked app also cross-builds from a Mac with
`npx electron-builder --win dir --x64`. Builds are unsigned, so Windows SmartScreen warns on first run
(More info, then Run anyway). A build that carries the art is for testers only: never commit it or put it in
the repo. The agents' hooks run `Agent Island.exe --hook <agent>`, and the process check uses PowerShell.
