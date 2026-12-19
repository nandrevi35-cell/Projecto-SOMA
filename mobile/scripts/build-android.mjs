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
    env: {
      ...process.env,
      PATH: `${resolve(process.env.JAVA_HOME, "bin")}:${process.env.PATH || ""}`,
      CI: "1",
      NODE_ENV: "production",
    },
  });
  if (result.status !== 0)
    throw new Error(`${command} failed (${result.status})`);
}
// --clean: android/ se regenera entero desde app.json, así una carpeta que quedó con la variante
// «SOMA local» (docs/copia-local.md) nunca sale en una APK de producción.
if (process.env.SOMA_VARIANT) throw new Error("La APK de producción no se compila con SOMA_VARIANT");
run("npx", ["expo", "prebuild", "--platform", "android", "--clean", "--no-install"]);
// SOMA_STORE=play (docs/google-play.md): el mismo paquete y la misma firma, sin el actualizador propio,
// empaquetado como AAB para subirlo a Play Console. No toca release/android.json (eso es /descargar).
if (process.env.SOMA_STORE === "play") {
  run(
    "./gradlew",
    [":app:bundleRelease", "--no-daemon", "--max-workers=2", "-Pandroid.builder.sdkDownload=false"],
    resolve(root, "android"),
  );
  const aab = resolve(root, "android/app/build/outputs/bundle/release/app-release.aab");
  run(resolve(process.env.JAVA_HOME, "bin", "jarsigner"), ["-verify", aab]);
  run(resolve(process.env.JAVA_HOME, "bin", "keytool"), ["-printcert", "-jarfile", aab]);
  const app = JSON.parse(readFileSync(resolve(root, "app.json"), "utf8")).expo;
  const playOutput = resolve(root, "release/play");
  mkdirSync(playOutput, { recursive: true });
  const name = `soma-${app.version}-${app.android.versionCode}.aab`;
  copyFileSync(aab, resolve(playOutput, name));
  const digest = createHash("sha256").update(readFileSync(aab)).digest("hex");
  console.log(`Signed Play bundle ready: ${resolve(playOutput, name)} (SHA-256 ${digest})`);
  process.exit(0);
}
run(
  "./gradlew",
  [
    ":app:assembleRelease",
    "--no-daemon",
    "--max-workers=2",
    "-Pandroid.builder.sdkDownload=false",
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
const releaseNotes = JSON.parse(readFileSync(resolve(root, "release-notes.json"), "utf8"));
if (!Array.isArray(releaseNotes) || releaseNotes.length > 6 || releaseNotes.some(note => typeof note !== "string" || !note.trim() || note.length > 160)) throw new Error("Invalid release notes");
const output = resolve(root, "release");
mkdirSync(output, { recursive: true });
copyFileSync(apk, resolve(output, `${sha256}.apk`));
writeFileSync(
  resolve(output, "android.json"),
  JSON.stringify(
    {
      version: config.version,
      versionCode: config.android.versionCode,
      releaseNotes,
      sha256,
      size: bytes.length,
      publishedAt: new Date().toISOString(),
    },
    null,
    2,
  ) + "\n",
);
console.log(`Signed Android release ready: ${output}`);
