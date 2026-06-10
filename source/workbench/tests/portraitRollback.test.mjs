import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { applyPortraitPackageToThrowawayInstall } from "../dist-electron/main/portraitApply.js";
import { buildPortraitRollbackPreview, executePortraitRollback } from "../dist-electron/main/portraitRollback.js";
import { writePortraitPackageExport } from "../dist-electron/main/portraitPackageExport.js";
import { buildPortraitPlan } from "../dist-electron/shared/creatorDrafts.js";
import { buildPortraitPackagePlan } from "../dist-electron/shared/portraitPackage.js";

function solidRgba(width, height, red, green, blue) {
  const rgba = [];
  for (let index = 0; index < width * height; index += 1) {
    rgba.push(red, green, blue, 255);
  }
  return { width, height, rgba };
}

async function createInstall(root, userportText = "") {
  await mkdir(path.join(root, "data", "portrait"), { recursive: true });
  await writeFile(path.join(root, "Arcanum.exe"), "");
  if (userportText) {
    await writeFile(path.join(root, "data", "portrait", "userport.mes"), userportText, "utf8");
  }
}

async function createHarleyPackage(exportRoot, repositoryRoot) {
  const draft = {
    fileName: "owned-source.png",
    fileType: "image/png",
    fileBytes: 4096,
    imageWidth: 256,
    imageHeight: 256,
    objectUrl: "blob:test",
    prefix: "HUM",
    baseName: "Harley01",
    zoom: 1,
    offsetX: 0,
    offsetY: 0
  };
  const portraitPlan = buildPortraitPlan(draft);
  const packagePlan = buildPortraitPackagePlan(draft, portraitPlan, {
    entryId: "2",
    generatedAt: "2026-05-01T00:00:00.000Z",
    packageId: "harley-rollback-test",
    packageName: "Harley Rollback Test Portrait Pack"
  });
  return writePortraitPackageExport(
    {
      plan: packagePlan,
      smallPortrait: solidRgba(64, 64, 20, 80, 220),
      largePortrait: solidRgba(128, 128, 20, 80, 220),
      confirmation: "package-export-only",
      exportRoot,
      packageDirectoryName: "harley-test"
    },
    {
      repositoryRoot,
      workbenchRoot: path.join(repositoryRoot, "workbench"),
      isInsideArcanumInstall: async () => false
    }
  );
}

async function applyPackage(exported, installRoot, backupRoot, repositoryRoot) {
  return applyPortraitPackageToThrowawayInstall(
    {
      packageRoot: exported.packageRoot,
      installRoot,
      backupRoot,
      confirmation: "apply-to-throwaway-install"
    },
    repositoryRoot
  );
}

const tempRoot = await mkdtemp(path.join(os.tmpdir(), "arcanum-portrait-rollback-"));
try {
  const repositoryRoot = path.join(tempRoot, "repo");
  const packageExportRoot = path.join(repositoryRoot, "local-work", "portrait-packages");
  await mkdir(path.join(repositoryRoot, "local-work", "backups"), { recursive: true });
  const exported = await createHarleyPackage(packageExportRoot, repositoryRoot);

  const installRoot = path.join(tempRoot, "throwaway-install");
  const backupRoot = path.join(repositoryRoot, "local-work", "backups", "portrait-apply", "rollback-created-files");
  await createInstall(installRoot, "{1}{HUMSmokeTest}\n");
  await applyPackage(exported, installRoot, backupRoot, repositoryRoot);

  const preview = await buildPortraitRollbackPreview(
    {
      installRoot,
      backupRoot,
      confirmation: "rollback-dry-run"
    },
    repositoryRoot
  );
  assert.equal(preview.summary.errorCount, 0);
  assert.equal(preview.summary.deleteCount, 2);
  assert.equal(preview.summary.restoreCount, 1);

  const rolledBack = await executePortraitRollback(
    {
      installRoot,
      backupRoot,
      confirmation: "execute-rollback"
    },
    repositoryRoot
  );
  assert.equal(rolledBack.summary.failureCount, 0);
  assert.equal(await readFile(path.join(installRoot, "data", "portrait", "userport.mes"), "utf8"), "{1}{HUMSmokeTest}\n");
  await assert.rejects(() => stat(path.join(installRoot, "data", "portrait", "HUMHarley01.bmp")));
  await assert.rejects(() => stat(path.join(installRoot, "data", "portrait", "HUMHarley01_b.bmp")));

  const installRootWithExistingBmps = path.join(tempRoot, "throwaway-existing-bmps");
  const backupRootExistingBmps = path.join(repositoryRoot, "local-work", "backups", "portrait-apply", "rollback-existing-bmps");
  await createInstall(installRootWithExistingBmps, "{1}{HUMSmokeTest}\n");
  await writeFile(path.join(installRootWithExistingBmps, "data", "portrait", "HUMHarley01.bmp"), "old-small");
  await writeFile(path.join(installRootWithExistingBmps, "data", "portrait", "HUMHarley01_b.bmp"), "old-large");
  await applyPackage(exported, installRootWithExistingBmps, backupRootExistingBmps, repositoryRoot);
  const restoredExisting = await executePortraitRollback(
    {
      installRoot: installRootWithExistingBmps,
      backupRoot: backupRootExistingBmps,
      confirmation: "execute-rollback"
    },
    repositoryRoot
  );
  assert.equal(restoredExisting.summary.failureCount, 0);
  assert.equal(await readFile(path.join(installRootWithExistingBmps, "data", "portrait", "HUMHarley01.bmp"), "utf8"), "old-small");
  assert.equal(await readFile(path.join(installRootWithExistingBmps, "data", "portrait", "HUMHarley01_b.bmp"), "utf8"), "old-large");

  const installRootWithoutUserport = path.join(tempRoot, "throwaway-no-userport");
  const backupRootWithoutUserport = path.join(repositoryRoot, "local-work", "backups", "portrait-apply", "rollback-no-userport");
  await createInstall(installRootWithoutUserport);
  await applyPackage(exported, installRootWithoutUserport, backupRootWithoutUserport, repositoryRoot);
  await writeFile(path.join(installRootWithoutUserport, "data", "portrait", "userport.mes"), "{2}{HUMHarley01}\n{5}{OtherPortrait}\n", "utf8");
  const editedUserport = await executePortraitRollback(
    {
      installRoot: installRootWithoutUserport,
      backupRoot: backupRootWithoutUserport,
      confirmation: "execute-rollback"
    },
    repositoryRoot
  );
  assert.equal(editedUserport.summary.failureCount, 0);
  assert.equal(await readFile(path.join(installRootWithoutUserport, "data", "portrait", "userport.mes"), "utf8"), "{1}{OtherPortrait}\n");

  const invalidBackupRoot = path.join(repositoryRoot, "local-work", "backups", "portrait-apply", "invalid");
  await mkdir(invalidBackupRoot, { recursive: true });
  await writeFile(path.join(invalidBackupRoot, "backup-manifest.json"), "{\"schemaVersion\":\"wrong\"}\n", "utf8");
  const invalidPreview = await buildPortraitRollbackPreview(
    {
      installRoot,
      backupRoot: invalidBackupRoot,
      confirmation: "rollback-dry-run"
    },
    repositoryRoot
  );
  assert.ok(invalidPreview.issues.some((issue) => issue.message.includes("valid Workbench")));

  const outsideBackupRoot = path.join(repositoryRoot, "local-work", "backups", "portrait-apply", "outside-target");
  await mkdir(outsideBackupRoot, { recursive: true });
  await writeFile(
    path.join(outsideBackupRoot, "backup-manifest.json"),
    `${JSON.stringify(
      {
        schemaVersion: "arcanum.workbench.portraitApplyBackup/v1",
        generatedAt: "2026-05-01T00:00:00.000Z",
        packageRoot: exported.packageRoot,
        installRoot,
        portraitBaseName: "HUMHarley01",
        userportLine: "{2}{HUMHarley01}",
        lineAdded: true,
        backupEntries: [{ targetPath: path.join(tempRoot, "outside.bmp"), existed: false }]
      },
      null,
      2
    )}\n`,
    "utf8"
  );
  const outsidePreview = await buildPortraitRollbackPreview(
    {
      installRoot,
      backupRoot: outsideBackupRoot,
      confirmation: "rollback-dry-run"
    },
    repositoryRoot
  );
  assert.ok(outsidePreview.issues.some((issue) => issue.message.includes("outside the selected install root")));

  const missingExecutablePreview = await buildPortraitRollbackPreview(
    {
      installRoot: path.join(tempRoot, "missing-arcanum"),
      backupRoot,
      confirmation: "rollback-dry-run"
    },
    repositoryRoot
  );
  assert.ok(missingExecutablePreview.issues.some((issue) => issue.message.includes("Arcanum.exe")));

  const installRootPartialFailure = path.join(tempRoot, "throwaway-partial-failure");
  const backupRootPartialFailure = path.join(repositoryRoot, "local-work", "backups", "portrait-apply", "rollback-partial-failure");
  await createInstall(installRootPartialFailure, "{1}{HUMSmokeTest}\n");
  await applyPackage(exported, installRootPartialFailure, backupRootPartialFailure, repositoryRoot);
  await rm(path.join(installRootPartialFailure, "data", "portrait", "HUMHarley01.bmp"));
  await mkdir(path.join(installRootPartialFailure, "data", "portrait", "HUMHarley01.bmp"));
  const partialFailure = await executePortraitRollback(
    {
      installRoot: installRootPartialFailure,
      backupRoot: backupRootPartialFailure,
      confirmation: "execute-rollback"
    },
    repositoryRoot
  );
  assert.ok(partialFailure.summary.failureCount >= 1);
  assert.ok(partialFailure.issues.some((issue) => issue.path?.endsWith("HUMHarley01.bmp")));
} finally {
  await rm(tempRoot, { recursive: true, force: true });
}
