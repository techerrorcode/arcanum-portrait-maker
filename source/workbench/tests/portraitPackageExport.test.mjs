import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { execFile } from "node:child_process";
import { mkdtemp, readdir, readFile, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { buildPortraitPlan } from "../dist-electron/shared/creatorDrafts.js";
import { buildPortraitPackagePlan } from "../dist-electron/shared/portraitPackage.js";
import {
  applyPortraitImageAdjustments,
  encodeIndexedPortraitBmp,
  encodeRgb332Bmp,
  quantizeAdaptive256,
  resolvePortraitAdjustments
} from "../dist-electron/shared/portraitBitmap.js";
import {
  buildPortraitUserportFragment,
  validatePortraitExportRootPath
} from "../dist-electron/shared/portraitPackageExport.js";
import { writePortraitPackageExport } from "../dist-electron/main/portraitPackageExport.js";

function solidRgba(width, height, red, green, blue) {
  const rgba = [];
  for (let index = 0; index < width * height; index += 1) {
    rgba.push(red, green, blue, 255);
  }
  return { width, height, rgba };
}

function bmpHeader(buffer) {
  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  return {
    signature: String.fromCharCode(buffer[0], buffer[1]),
    width: view.getInt32(18, true),
    height: view.getInt32(22, true),
    bitsPerPixel: view.getUint16(28, true),
    compression: view.getUint32(30, true),
    paletteColors: view.getUint32(46, true)
  };
}

function runPackageValidator(packageRoot) {
  const repositoryRoot = path.resolve(process.cwd(), "..");
  const scriptPath = path.join(repositoryRoot, "tools", "validate_mod_package.ps1");
  const args = [
    "-NoProfile",
    "-NonInteractive",
    "-ExecutionPolicy",
    "Bypass",
    "-File",
    scriptPath,
    "-PackageRoot",
    packageRoot,
    "-ExcludePath",
    "oldsoftware,local-work"
  ];

  return new Promise((resolve, reject) => {
    execFile("powershell.exe", args, { cwd: repositoryRoot }, (error, stdout, stderr) => {
      if (error) {
        reject(new Error(`Package validator failed to run: ${stderr || error.message}`));
        return;
      }
      resolve(JSON.parse(stdout));
    });
  });
}

const draft = {
  fileName: "owned-source.png",
  fileType: "image/png",
  fileBytes: 4096,
  imageWidth: 256,
  imageHeight: 256,
  objectUrl: "blob:test",
  prefix: "HUM",
  baseName: "ExportTest",
  zoom: 1,
  offsetX: 0,
  offsetY: 0
};
const portraitPlan = buildPortraitPlan(draft);
const packagePlan = buildPortraitPackagePlan(draft, portraitPlan, {
  generatedAt: "2026-05-01T00:00:00.000Z",
  packageId: "export-test",
  packageName: "Export Test Portrait Pack"
});

const bmp = encodeRgb332Bmp(solidRgba(64, 64, 220, 80, 30));
const bmpView = new DataView(bmp.buffer, bmp.byteOffset, bmp.byteLength);
assert.equal(String.fromCharCode(bmp[0], bmp[1]), "BM");
assert.equal(bmpView.getInt32(18, true), 64);
assert.equal(bmpView.getInt32(22, true), 64);
assert.equal(bmpView.getUint16(28, true), 8);
assert.equal(bmpView.getUint32(30, true), 0);

const adaptiveBmp = encodeIndexedPortraitBmp(solidRgba(64, 64, 220, 80, 30), "adaptive-256");
assert.deepEqual(bmpHeader(adaptiveBmp), {
  signature: "BM",
  width: 64,
  height: 64,
  bitsPerPixel: 8,
  compression: 0,
  paletteColors: 256
});

const gradient = (() => {
  const rgba = [];
  for (let y = 0; y < 64; y += 1) {
    for (let x = 0; x < 64; x += 1) {
      rgba.push(x * 4, y * 4, (x + y) * 2, 255);
    }
  }
  return { width: 64, height: 64, rgba };
})();
const quantizedGradient = quantizeAdaptive256(gradient);
assert.equal(quantizedGradient.palette.length, 256);
assert.equal(quantizedGradient.indexes.length, 64 * 64);
assert.ok(new Set(quantizedGradient.indexes).size > 16, "adaptive palette should preserve more than RGB332-like coarse ranges for gradient fixtures");

const sharpenedGradient = applyPortraitImageAdjustments(
  gradient,
  resolvePortraitAdjustments({ sharpen: "normal", contrast: 5, saturation: 5 }, "adaptive-256")
);
assert.equal(sharpenedGradient.width, 64);
assert.equal(sharpenedGradient.height, 64);
assert.equal(sharpenedGradient.rgba.length, gradient.rgba.length);
const sharpenedBmpA = encodeIndexedPortraitBmp(
  gradient,
  "adaptive-256",
  resolvePortraitAdjustments({ sharpen: "normal", contrast: 5, saturation: 5 }, "adaptive-256")
);
const sharpenedBmpB = encodeIndexedPortraitBmp(
  gradient,
  "adaptive-256",
  resolvePortraitAdjustments({ sharpen: "normal", contrast: 5, saturation: 5 }, "adaptive-256")
);
assert.deepEqual(bmpHeader(sharpenedBmpA), {
  signature: "BM",
  width: 64,
  height: 64,
  bitsPerPixel: 8,
  compression: 0,
  paletteColors: 256
});
assert.equal(Buffer.compare(Buffer.from(sharpenedBmpA), Buffer.from(sharpenedBmpB)), 0, "same input and settings should produce deterministic BMP output");

assert.equal(buildPortraitUserportFragment(packagePlan), "{1}{HUMExportTest}\n");
assert.doesNotMatch(buildPortraitUserportFragment(packagePlan), /#/);
assert.doesNotMatch(buildPortraitUserportFragment(packagePlan), /package|future|merge/i);

const fakeRepo = "C:/Users/Harley/Projects/Arcanum";
assert.equal(validatePortraitExportRootPath("C:/Users/Harley/Projects/Arcanum/local-work/portrait-packages", fakeRepo).ok, true);
assert.equal(validatePortraitExportRootPath("C:/Users/Harley/Projects/Arcanum/docs", fakeRepo).ok, false);
assert.equal(validatePortraitExportRootPath("C:/Users/Harley/Projects/Arcanum/oldsoftware/portrait-packages", fakeRepo).ok, false);

const exportRoot = await mkdtemp(path.join(os.tmpdir(), "arcanum-portrait-export-"));
try {
  const result = await writePortraitPackageExport(
    {
      plan: packagePlan,
      smallPortrait: solidRgba(64, 64, 220, 80, 30),
      largePortrait: solidRgba(128, 128, 220, 80, 30),
      confirmation: "package-export-only",
      paletteMode: "adaptive-256",
      adjustments: {
        sharpen: "normal",
        contrast: 5,
        saturation: 5
      },
      exportRoot,
      packageDirectoryName: "export-test"
    },
    {
      repositoryRoot: fakeRepo,
      workbenchRoot: path.join(fakeRepo, "workbench"),
      isInsideArcanumInstall: async () => false,
      validatePackage: async (packageRoot) => ({
        PackageRoot: packageRoot,
        Valid: true,
        IssueCount: 0,
        Issues: []
      })
    }
  );

  assert.equal(result.packageRoot, path.join(exportRoot, "export-test"));
  assert.equal(result.paletteMode, "adaptive-256");
  assert.deepEqual(result.adjustments, { sharpen: "normal", contrast: 5, saturation: 5 });
  assert.equal(result.validation.Valid, true);
  assert.equal((await readdir(exportRoot)).length, 1, "export should create one package folder inside the selected output root");

  await assert.rejects(
    () =>
      writePortraitPackageExport(
        {
          plan: packagePlan,
          smallPortrait: solidRgba(64, 64, 0, 0, 0),
          largePortrait: solidRgba(128, 128, 0, 0, 0),
          confirmation: "package-export-only",
          exportRoot,
          packageDirectoryName: "../escape"
        },
        {
          repositoryRoot: fakeRepo,
          workbenchRoot: path.join(fakeRepo, "workbench"),
          isInsideArcanumInstall: async () => false
        }
      ),
    /directory name/
  );

  const manifest = JSON.parse(await readFile(path.join(result.packageRoot, "install-manifest.json"), "utf8"));
  assert.equal(manifest.mod.id, "export-test");
  assert.equal(manifest.targets[0].path, "data/portrait/HUMExportTest.bmp");
  assert.equal(manifest.workbenchExport.portraitPaletteMode, "adaptive-256");
  assert.deepEqual(manifest.workbenchExport.portraitAdjustments, { sharpen: "normal", contrast: 5, saturation: 5 });

  const fragment = await readFile(path.join(result.packageRoot, "fragments", "userport.mes.fragment"), "utf8");
  assert.equal(fragment, "{1}{HUMExportTest}\n");
  assert.doesNotMatch(fragment, /#/);
  assert.doesNotMatch(fragment, /package|future|merge/i);

  const readme = await readFile(path.join(result.packageRoot, "README_TEST_CHECKLIST.md"), "utf8");
  assert.match(readme, /package export only/i);
  assert.match(readme, /Append only the game-ready line/i);

  const smallFile = await readFile(path.join(result.packageRoot, "portrait", "HUMExportTest.bmp"));
  const largeFile = await readFile(path.join(result.packageRoot, "portrait", "HUMExportTest_b.bmp"));
  assert.equal(new DataView(smallFile.buffer, smallFile.byteOffset, smallFile.byteLength).getUint16(28, true), 8);
  assert.equal(new DataView(smallFile.buffer, smallFile.byteOffset, smallFile.byteLength).getUint32(46, true), 256);
  assert.equal(new DataView(largeFile.buffer, largeFile.byteOffset, largeFile.byteLength).getInt32(18, true), 128);

  for (const file of result.files) {
    await stat(file);
    assert.ok(file.startsWith(result.packageRoot), "generated files must stay inside the package root");
  }

  const validation = await runPackageValidator(result.packageRoot);
  assert.equal(validation.Valid, true);
  assert.equal(validation.IssueCount, 0);

  const validatorFailureResult = await writePortraitPackageExport(
    {
      plan: packagePlan,
      smallPortrait: solidRgba(64, 64, 80, 120, 160),
      largePortrait: solidRgba(128, 128, 80, 120, 160),
      confirmation: "package-export-only",
      paletteMode: "rgb332",
      exportRoot,
      packageDirectoryName: "validator-fails"
    },
    {
      repositoryRoot: fakeRepo,
      workbenchRoot: path.join(fakeRepo, "workbench"),
      isInsideArcanumInstall: async () => false,
      validatePackage: async () => {
        throw new Error("validator unavailable");
      }
    }
  );
  assert.equal(validatorFailureResult.packageRoot, path.join(exportRoot, "validator-fails"));
  assert.equal(validatorFailureResult.paletteMode, "rgb332");
  assert.equal(validatorFailureResult.validation.Valid, false);
  assert.match(validatorFailureResult.warnings.join(" "), /validator unavailable/);
  await stat(path.join(validatorFailureResult.packageRoot, "portrait", "HUMExportTest.bmp"));
} finally {
  await rm(exportRoot, { recursive: true, force: true });
}

const arcanumRoot = await mkdtemp(path.join(os.tmpdir(), "arcanum-install-block-"));
try {
  await assert.rejects(
    () =>
      writePortraitPackageExport(
        {
          plan: packagePlan,
          smallPortrait: solidRgba(64, 64, 0, 0, 0),
          largePortrait: solidRgba(128, 128, 0, 0, 0),
          confirmation: "package-export-only",
          exportRoot: arcanumRoot
        },
        {
          repositoryRoot: fakeRepo,
          workbenchRoot: path.join(fakeRepo, "workbench"),
          isInsideArcanumInstall: async () => true
        }
      ),
    /Arcanum installs/
  );
  assert.equal((await readdir(arcanumRoot)).length, 0, "blocked Arcanum export root should not receive files");
} finally {
  await rm(arcanumRoot, { recursive: true, force: true });
}
