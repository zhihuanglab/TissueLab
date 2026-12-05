// Add the macOS 26 asset catalog to the packaged app.
//
// Tahoe composes an app icon from layers rather than drawing a bitmap: shape,
// glass material, specular highlights, shadow and the Dark / Clear / Tinted
// appearances all come from the system, out of the Assets.car it finds via
// CFBundleIconName (set through mac.extendInfo). electron-builder has no option
// for that file, so it is copied in here.
//
// Assets.car is committed rather than compiled during the build: producing it
// needs `actool` from Xcode 26+, and packaging should not require a 7 GB
// toolchain. Regenerate it with `node scripts/build-icon.js` after editing
// TissueLab.icon, and commit the result.
//
// mac.icon stays the hand-made icon.icns, which is what macOS 12-25 draw. Do not
// point mac.icon at the .icon instead: electron-builder would then derive that
// .icns from it via actool, and actool's copy stops at 256px and has Tahoe's
// glass baked into the bitmap - which older macOS draws as-is, on systems that
// have no glass anywhere else.
//
// Runs before code signing, so the added file lands inside the signature.
//
// Both this file and TissueLab.icon are excluded from `files` in package.json:
// nothing reads them at runtime, so leaving them in would ship the megabyte
// twice, once in Contents/Resources and once inside the asar.
const fs = require("fs");
const path = require("path");

const APP_ROOT = path.join(__dirname, "..");

// Files the app reads at runtime that a broad `files` exclusion can drop
// without any build error (a `!**/*.md` once removed all of them): source
// folder -> where it lands inside app.asar.unpacked.
const RUNTIME_DATA = [
  ["render/public/legal", "render/.next/standalone/public/legal"],
  ["render/public/announcements", "render/.next/standalone/public/announcements"],
  [
    "service/app/services/agent/discovery/prompts",
    "electron/assets/TissueLab_AI/_internal/app/services/agent/discovery/prompts",
  ],
];

function listFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? listFiles(full).map((f) => path.join(entry.name, f)) : [entry.name];
  });
}

function checkRuntimeData(unpacked) {
  const missing = [];
  for (const [src, dest] of RUNTIME_DATA) {
    if (dest.startsWith("electron/assets/TissueLab_AI/") && !fs.existsSync(path.join(APP_ROOT, "electron/assets/TissueLab_AI"))) {
      console.warn(`  • afterPack: no bundled service in electron/assets/TissueLab_AI, skipping the check of ${dest}`);
      continue;
    }
    for (const file of listFiles(path.join(APP_ROOT, src))) {
      if (!fs.existsSync(path.join(unpacked, dest, file))) missing.push(path.join(dest, file));
    }
  }
  if (missing.length) {
    throw new Error(`afterPack: runtime files missing from the package (check "files" in package.json):\n  ${missing.join("\n  ")}`);
  }
  console.log("  • runtime data  legal, announcements and discovery prompts are in the bundle");
}

exports.default = async function afterPack(context) {
  const isMac = context.electronPlatformName === "darwin";
  const resources = isMac
    ? path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`, "Contents", "Resources")
    : path.join(context.appOutDir, "resources");
  checkRuntimeData(path.join(resources, "app.asar.unpacked"));

  if (!isMac) {
    return;
  }
  const source = path.join(__dirname, "..", "electron", "assets", "icons", "Assets.car");
  if (!fs.existsSync(source)) {
    throw new Error(`afterPack: ${source} is missing — run \`node scripts/build-icon.js\``);
  }
  fs.copyFileSync(source, path.join(resources, "Assets.car"));
  console.log("  • macOS 26 icon  Assets.car added to the bundle");
};
