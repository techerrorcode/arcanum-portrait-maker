import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildPortraitPlan } from "../dist-electron/shared/creatorDrafts.js";
import { buildPortraitPackagePlan, buildPortraitUserportPreview } from "../dist-electron/shared/portraitPackage.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const workbenchRoot = path.resolve(__dirname, "..");

function snapshotDirectoryNames(directory) {
  return readdirSync(directory)
    .map((entry) => entry.toString())
    .sort();
}

const before = snapshotDirectoryNames(workbenchRoot);

const draft = {
  fileName: "owned-source.png",
  fileType: "image/png",
  fileBytes: 4096,
  imageWidth: 256,
  imageHeight: 256,
  objectUrl: "blob:test",
  prefix: "HUM",
  baseName: "Portrait Pack 01!",
  zoom: 1,
  offsetX: 0,
  offsetY: 0
};

const portraitPlan = buildPortraitPlan(draft);
const packagePlan = buildPortraitPackagePlan(draft, portraitPlan, {
  author: "Clean-room tester",
  entryId: "1",
  generatedAt: "2026-05-01T00:00:00.000Z",
  packageId: "clean-room-portrait-pack",
  packageName: "Clean Room Portrait Pack"
});

assert.equal(buildPortraitUserportPreview("HUMPortraitPack01", "42").previewLine, "{42}{HUMPortraitPack01}");
assert.equal(buildPortraitUserportPreview("HUMPortraitPack01").previewLine, "{1}{HUMPortraitPack01}");
assert.equal(packagePlan.schemaVersion, "arcanum.workbench.portraitPackagePlan/v1");
assert.equal(packagePlan.baseFileName, "HUMPortraitPack01");
assert.equal(packagePlan.userport.previewLine, "{1}{HUMPortraitPack01}");
assert.equal(packagePlan.userport.requiresLocalIdSelection, false);
assert.ok(packagePlan.files.some((file) => file.relativePath === "portrait/HUMPortraitPack01.bmp"));
assert.ok(packagePlan.files.some((file) => file.relativePath === "portrait/HUMPortraitPack01_b.bmp"));
assert.ok(packagePlan.files.some((file) => file.relativePath === "fragments/userport.mes.fragment"));
assert.equal(packagePlan.manifestPreview.mod.id, "clean-room-portrait-pack");
assert.equal(packagePlan.manifestPreview.targets[0].path, "data/portrait/HUMPortraitPack01.bmp");
assert.equal(packagePlan.manifestPreview.targets[2].fragment, "fragments/userport.mes.fragment");
assert.ok(packagePlan.manifestPreview.declarations.noOfficialAssetsIncluded);
assert.ok(packagePlan.testChecklist.some((item) => item.includes("throwaway Arcanum install")));
assert.ok(packagePlan.validation.issues.some((issue) => issue.field === "formatProof"));

const needsIdPlan = buildPortraitPackagePlan(draft, portraitPlan, { generatedAt: "2026-05-01T00:00:00.000Z" });
assert.equal(needsIdPlan.userport.entryId, "1");
assert.equal(needsIdPlan.userport.previewLine, "{1}{HUMPortraitPack01}");
assert.ok(!needsIdPlan.validation.issues.some((issue) => issue.field === "userport"));

const smallDraft = { ...draft, imageWidth: 32, imageHeight: 32 };
const smallPackagePlan = buildPortraitPackagePlan(smallDraft, buildPortraitPlan(smallDraft), {
  generatedAt: "2026-05-01T00:00:00.000Z"
});
assert.ok(smallPackagePlan.validation.issues.some((issue) => issue.field === "sourceImage"));

const after = snapshotDirectoryNames(workbenchRoot);
assert.deepEqual(after, before, "portrait package helpers must not create files or folders");

const helperSource = readFileSync(path.join(workbenchRoot, "src", "shared", "portraitPackage.ts"), "utf8");
assert.doesNotMatch(helperSource, /node:fs|from\s+["']fs|writeFile|appendFile|createWriteStream/);
