# Build and distribution

> **Compiled is not published.** A build produces installable files. Publishing on Google Play, the App Store or a website is a separate step that needs the accounts listed below. Nothing in this repository publishes anything automatically. The release workflows create *draft* GitHub releases only.

## Summary: accounts and costs

| Target | Free path | Account needed to publish | Cost |
|---|---|---|---|
| Web | Self-host anywhere (Docker) | none | free (your server) |
| Android APK (sideload) | GitHub Actions or local Gradle | none | free |
| Android on Google Play (AAB) | GitHub Actions or EAS | Google Play Console | **US$25 once**. New *personal* accounts must run a closed test with ≥12 testers for 14 days before production access; organization accounts are exempt. Identity verification is required. |
| iOS Simulator build | GitHub Actions (`release-ios.yml`) | none | free |
| iOS on your own iPhone | Xcode with a free Apple ID | Apple ID | free, but the app expires after 7 days and the share extension needs a paid team |
| iOS TestFlight / App Store | EAS Build or Xcode on a Mac | Apple Developer Program | **US$99 per year** |
| Windows installer | GitHub Actions or local | none (unsigned) | free; a code-signing certificate is optional and paid |
| macOS app | GitHub Actions (macOS runner) | none (unsigned) | free; signing and notarization need the Apple Developer Program |
| Linux .deb / .rpm / AppImage | GitHub Actions or local | none | free |

EAS Build's free plan currently gives a monthly quota of low-priority cloud builds (about 30, of which up to 15 can be iOS). GitHub Actions is free for public repositories. Private repositories get a monthly allowance of free minutes, and macOS minutes count more heavily.

---

## Web

```bash
pnpm --filter @scout/web build        # static site in apps/web/out
pnpm --filter @scout/api build        # server in apps/api/dist
```

The easiest deployment serves both from one process: set `WEB_DIST_DIR=../web/out` for the API, or use the Docker image (see [SELF_HOSTING.md](SELF_HOSTING.md)). You can also put `apps/web/out` on any static host (Nginx, Caddy, Cloudflare Pages and so on) and set `NEXT_PUBLIC_API_URL` at build time.

## Android

App id: `com.scoutbrain.app`. Change it before publishing with the `SCOUT_ANDROID_PACKAGE` environment variable or in `apps/mobile/app.config.ts`.

### Option A: GitHub Actions (free, no local Android SDK)

Run **Actions → Android builds → Run workflow** (or push a `v*` tag). Artifacts:

- `app-debug.apk`: development build (dev client); install it on any phone
- `app-release.apk`: release build for sideloading
- `app-release.aab`: Android App Bundle for Google Play

Set the repository variable `EXPO_PUBLIC_API_URL` to bake in your server's address. Users can still change it on the sign-in screen.

**Release signing.** Google Play only accepts AABs signed with your upload key. Create one once and keep it safe; losing it means you can't update the app:

```bash
keytool -genkeypair -v -storetype PKCS12 -keystore scout-upload.keystore -alias scout -keyalg RSA -keysize 2048 -validity 10000
base64 -w0 scout-upload.keystore   # → secret ANDROID_KEYSTORE_BASE64
```

Add the repository secrets `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` and `ANDROID_KEY_PASSWORD`. Without them, release outputs are signed with a debug key. They install fine but Google Play rejects them.

### Option B: EAS Build (Expo's cloud)

```bash
cd apps/mobile
npx eas-cli login && npx eas-cli init      # links the project; sets EAS_PROJECT_ID
npx eas-cli build -p android --profile development   # dev client APK
npx eas-cli build -p android --profile preview       # release APK
npx eas-cli build -p android --profile production    # AAB for Play (EAS can manage the keystore)
npx eas-cli submit -p android                        # upload to Play (needs a Play service-account key)
```

### Option C: Locally (Android Studio and JDK 17 installed)

```bash
cd apps/mobile
npx expo prebuild --platform android
cd android && ./gradlew assembleRelease bundleRelease
```

### Publishing on Google Play

1. Create a Play Console account (US$25, identity verification).
2. Create the app, fill in the store listing, content rating, data-safety form and privacy policy URL.
3. Upload the AAB to **Closed testing**. New personal accounts need 12+ testers opted in for 14 continuous days, then can apply for production access.
4. Promote the release to Production after review.

## iOS

Bundle id: `com.scoutbrain.app`. Change it with `SCOUT_IOS_BUNDLE_ID` or in `app.config.ts`. iOS apps can only be compiled on macOS. From Windows, use a cloud Mac (GitHub Actions or EAS).

- **Prove it builds (free):** run **Actions → iOS build check**. It runs `expo prebuild` and `xcodebuild` for the iOS Simulator with signing off, then uploads `ScoutBrain-simulator.zip`.
- **Simulator on a Mac:** `pnpm --filter @scout/mobile ios`, or `eas build -p ios --profile development-simulator`.
- **Physical device:** `eas build -p ios --profile development` (registers the device; needs the Apple Developer Program), or open `ios/*.xcworkspace` in Xcode and run with your Personal Team (free Apple ID; the app expires after 7 days; the share extension needs App Groups, which free teams can't use).
- **TestFlight / App Store:** `eas build -p ios --profile production`, then `eas submit -p ios`. In App Store Connect, complete the privacy labels and screenshots, then submit for review.

`NSAllowsLocalNetworking` is enabled so the app can reach a self-hosted server on your LAN over `http`. For App Store builds, serve the API over **HTTPS**.

## Desktop

```bash
pnpm --filter @scout/desktop build     # builds the web export, then the native bundle for this OS
```

Outputs are in `apps/desktop/src-tauri/target/release/bundle/`:

| OS | Files |
|---|---|
| Windows | `nsis/Scout Brain_0.1.0_x64-setup.exe` (per-user installer; downloads WebView2 if missing), `msi/*.msi` |
| macOS | `dmg/*.dmg`, `macos/Scout Brain.app` |
| Linux | `deb/*.deb`, `rpm/*.rpm`, `appimage/*.AppImage` |

Each OS builds its own installers. **Actions → Desktop installers** builds all of them on GitHub's runners (Windows, macOS on Apple Silicon and Intel, and Linux) and attaches them to a draft release when you push a tag.

**Signing:**

- Windows: unsigned installers work but show a SmartScreen "unknown publisher" warning until reputation builds. Signing needs a code-signing certificate from a commercial CA or Azure Trusted Signing (paid). See https://v2.tauri.app/distribute/sign/windows/
- macOS: unsigned apps are blocked by Gatekeeper. Users can right-click → Open, or run `xattr -cr "/Applications/Scout Brain.app"`. To sign and notarize, join the Apple Developer Program and set the `APPLE_*` secrets used by the workflow. See https://v2.tauri.app/distribute/sign/macos/
- Linux: no signing is required.
