// Adds a "release" signing config (read from gradle.properties) to the generated app/build.gradle
// and points the release build type at it. Run after `expo prebuild`.
import { readFileSync, writeFileSync } from "node:fs";

const file = process.argv[2] ?? "android/app/build.gradle";
let g = readFileSync(file, "utf8");
if (!g.includes("SCOUT_UPLOAD_STORE_FILE")) {
  g = g.replace(
    /signingConfigs\s*\{/,
    `signingConfigs {
        release {
            if (project.hasProperty('SCOUT_UPLOAD_STORE_FILE')) {
                storeFile file(SCOUT_UPLOAD_STORE_FILE)
                storePassword SCOUT_UPLOAD_STORE_PASSWORD
                keyAlias SCOUT_UPLOAD_KEY_ALIAS
                keyPassword SCOUT_UPLOAD_KEY_PASSWORD
            }
        }`,
  );
  g = g.replace(/(buildTypes\s*\{[\s\S]*?release\s*\{[\s\S]*?)signingConfig\s+signingConfigs\.debug/, "$1signingConfig signingConfigs.release");
  writeFileSync(file, g);
  console.log("Release signing configured in", file);
} else console.log("Release signing already configured");
