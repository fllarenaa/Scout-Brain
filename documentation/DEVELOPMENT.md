# Development

## Prerequisites

| Tool | Needed for | Install |
|---|---|---|
| Node.js ≥ 20.19 and pnpm 10 | everything | https://nodejs.org, then `corepack enable` |
| Rust (stable) | desktop app | https://rustup.rs |
| WebView2 | desktop on Windows | included in Windows 11; otherwise https://developer.microsoft.com/microsoft-edge/webview2 |
| Microsoft C++ Build Tools | desktop on Windows | "Desktop development with C++" in the Visual Studio Installer |
| Android Studio (SDK, emulator) and JDK 17 | building Android locally | https://developer.android.com/studio (optional: CI and EAS can build for you) |
| Xcode | building iOS locally | macOS only (optional: EAS can build in the cloud) |
| Ollama | free local AI | https://ollama.com, then `ollama pull llama3.2` |

## Run the server and web app

```bash
pnpm install
pnpm dev            # API http://localhost:4000 + web http://localhost:3000
```

By default the API uses an **embedded PostgreSQL (PGlite)** stored in `apps/api/data`, so nothing needs installing. To use a real PostgreSQL, set `DATABASE_URL` in `apps/api/.env`.

AI providers are configured in `apps/api/.env` (see `.env.example`). Keys stay on the server. Leave everything blank to use the built-in, retrieval-only assistant.

## Mobile

The mobile app uses native modules (SQLite, share intent, notifications), so it runs in a **development build** rather than Expo Go.

1. **Get a development build onto your phone** (one time). Pick one:
   - **No installs:** run the *Android builds* GitHub Action (Actions → Android builds → Run workflow) and install the debug APK from its artifacts.
   - **Expo's cloud (free tier):** `cd apps/mobile && npx eas-cli login && npx eas-cli build --profile development --platform android`.
   - **Locally with Android Studio:** `pnpm --filter @scout/mobile android` with a phone in USB debugging mode or an emulator.
2. **Start the bundler:** `pnpm dev:mobile`, then open the dev build and connect to the bundler on your PC.
3. **Point the app at your API.** On the sign-in screen, tap the server address and enter your PC's Wi-Fi IP, for example `http://192.168.0.10:4000`. The API prints this address on startup. To find it on Windows, run `ipconfig` and look for "IPv4 Address".
4. **Windows Firewall:** allow Node.js on private networks when prompted, or open port 4000 with:
   ```powershell
   New-NetFirewallRule -DisplayName "Scout Brain API" -Direction Inbound -LocalPort 4000 -Protocol TCP -Action Allow -Profile Private
   ```

The Android emulator reaches your PC at `http://10.0.2.2:4000`.

## Desktop

```bash
pnpm dev:desktop    # starts the web dev server and opens the Tauri window
```

Closing the window keeps Scout Brain in the system tray. Use the tray menu's **Quit** to exit. The global quick-capture shortcut is `Ctrl Shift Space` (`⌘ Shift Space` on macOS).

## Checks

```bash
pnpm typecheck
pnpm test
pnpm --filter @scout/mobile bundle:check    # compiles Android + iOS JS bundles
```
