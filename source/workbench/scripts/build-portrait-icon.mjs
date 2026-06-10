import { existsSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const workbenchRoot = path.resolve(__dirname, "..");
const logoPath = path.join(workbenchRoot, "assets", "arcanum-portrait-maker-logo.png");
const iconPath = path.join(workbenchRoot, "assets", "arcanum-portrait-maker.ico");

if (!existsSync(logoPath)) {
  throw new Error(`Portrait Maker logo source is missing: ${logoPath}`);
}

const result = spawnSync(
  "magick",
  [
    logoPath,
    "-alpha",
    "on",
    "-resize",
    "256x256",
    "-background",
    "none",
    "-gravity",
    "center",
    "-extent",
    "256x256",
    "-define",
    "icon:auto-resize=256,128,64,48,32,16",
    iconPath
  ],
  {
    cwd: workbenchRoot,
    encoding: "utf8"
  }
);

if (result.status !== 0) {
  throw new Error(
    [
      "Failed to build Portrait Maker ICO from the generated logo.",
      "Install ImageMagick 7 or rebuild the ICO manually from assets/arcanum-portrait-maker-logo.png.",
      result.stdout,
      result.stderr
    ].filter(Boolean).join("\n")
  );
}

console.log(iconPath);
