import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const required = [
  "ANDROID_HOME",
  "JAVA_HOME",
  "SOMA_ANDROID_KEYSTORE",
  "SOMA_ANDROID_STORE_PASSWORD",
  "SOMA_ANDROID_KEY_PASSWORD",
  "SOMA_ANDROID_KEY_ALIAS",
];
for (const key of required)
  if (!process.env[key])
    throw new Error(`Missing ${key}. See mobile/README.md.`);
function run(command, args, cwd = root) {
  const result = spawnSync(command, args, {
    cwd,
    stdio: "inherit",
    env: { ...process.env, CI: "1", NODE_ENV: "production" },
  });
  if (result.status !== 0)
    throw new Error(`${command} failed (${result.status})`);
}
run("npx", ["expo", "prebuild", "--platform", "android", "--no-install"]);
const gradlePath = resolve(root, "android/app/build.gradle");
let gradle = readFileSync(gradlePath, "utf8");
const anchor = "signingConfigs {";
if (!gradle.includes(anchor))
  throw new Error("Generated Android signing configuration changed");
gradle = gradle.replace(
  anchor,
  `${anchor}\n        somaRelease {\n            storeFile file(System.getenv('SOMA_ANDROID_KEYSTORE'))\n            storePassword System.getenv('SOMA_ANDROID_STORE_PASSWORD')\n            keyAlias System.getenv('SOMA_ANDROID_KEY_ALIAS')\n            keyPassword System.getenv('SOMA_ANDROID_KEY_PASSWORD')\n        }`,
);
const release =
  /release \{\s*(?:\/\/[^\n]*\n\s*)*signingConfig signingConfigs.debug/;
if (!release.test(gradle))
  throw new Error(
    "Refusing to build without a verified release signing configuration",
  );
gradle = gradle.replace(
  release,
  "release {\n            signingConfig signingConfigs.somaRelease",
);
writeFileSync(gradlePath, gradle);
run(
  "./gradlew",
  [
    ":app:assembleRelease",
    "--no-daemon",
    "--max-workers=2",
    "-PreactNativeArchitectures=armeabi-v7a,arm64-v8a",
  ],
  resolve(root, "android"),
);
const apk = resolve(
  root,
  "android/app/build/outputs/apk/release/app-release.apk",
);
const buildTools = process.env.SOMA_ANDROID_BUILD_TOOLS || "36.0.0";
run(resolve(process.env.ANDROID_HOME, "build-tools", buildTools, "apksigner"), [
  "verify",
  "--verbose",
  "--print-certs",
  apk,
]);
const bytes = readFileSync(apk);
const sha256 = createHash("sha256").update(bytes).digest("hex");
const config = JSON.parse(readFileSync(resolve(root, "app.json"), "utf8")).expo;
const output = resolve(root, "release");
mkdirSync(output, { recursive: true });
copyFileSync(apk, resolve(output, `${sha256}.apk`));
writeFileSync(
  resolve(output, "android.json"),
  JSON.stringify(
    {
      version: config.version,
      versionCode: config.android.versionCode,
      sha256,
      size: bytes.length,
      publishedAt: new Date().toISOString(),
    },
    null,
    2,
  ) + "\n",
);
console.log(`Signed Android release ready: ${output}`);
