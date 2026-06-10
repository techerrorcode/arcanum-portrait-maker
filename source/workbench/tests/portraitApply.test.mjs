import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { applyPortraitPackageToThrowawayInstall } from "../dist-electron/main/portraitApply.js";
import { verifyInstalledPortraitVisibility } from "../dist-electron/main/portraitInstallVerification.js";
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

async function createPortraitPackage(exportRoot, repositoryRoot, options = {}) {
  const {
    baseName = "Harley01",
    entryId = "2",
    packageDirectoryName = "harley-test",
    packageId = "portrait-apply-test",
    packageName = "Portrait Apply Test Pack"
  } = options;
  const draft = {
    fileName: "owned-source.png",
    fileType: "image/png",
    fileBytes: 4096,
    imageWidth: 256,
    imageHeight: 256,
    objectUrl: "blob:test",
    prefix: "HUM",
    baseName,
    zoom: 1,
    offsetX: 0,
    offsetY: 0
  };
  const portraitPlan = buildPortraitPlan(draft);
  const packagePlan = buildPortraitPackagePlan(draft, portraitPlan, {
    entryId,
    generatedAt: "2026-05-01T00:00:00.000Z",
    packageId,
    packageName
  });
  return writePortraitPackageExport(
    {
      plan: packagePlan,
      smallPortrait: solidRgba(64, 64, 20, 80, 220),
      largePortrait: solidRgba(128, 128, 20, 80, 220),
      confirmation: "package-export-only",
      exportRoot,
      packageDirectoryName
    },
    {
      repositoryRoot,
      workbenchRoot: path.join(repositoryRoot, "workbench"),
      isInsideArcanumInstall: async () => false
    }
  );
}

const tempRoot = await mkdtemp(path.join(os.tmpdir(), "arcanum-portrait-apply-"));
try {
  const repositoryRoot = path.join(tempRoot, "repo");
  const packageExportRoot = path.join(repositoryRoot, "local-work", "portrait-packages");
  const installRoot = path.join(tempRoot, "throwaway-install");
  const backupRoot = path.join(repositoryRoot, "local-work", "backups", "portrait-apply", "test");
  await mkdir(path.join(repositoryRoot, "local-work", "backups"), { recursive: true });
  const exported = await createPortraitPackage(packageExportRoot, repositoryRoot, {
    baseName: "Harley01",
    entryId: "2",
    packageDirectoryName: "harley-test",
    packageId: "harley-apply-test",
    packageName: "Harley Apply Test Portrait Pack"
  });
  await createInstall(installRoot, "{1}{ExistingPortrait}\n");

  const applied = await applyPortraitPackageToThrowawayInstall(
    {
      packageRoot: exported.packageRoot,
      installRoot,
      backupRoot,
      confirmation: "apply-to-throwaway-install"
    },
    repositoryRoot
  );

  assert.equal(applied.idUsed, "2");
  assert.equal(applied.userportLine, "{2}{HUMHarley01}");
  assert.equal(applied.lineAdded, true);
  assert.equal(applied.verification.passed, true);
  assert.equal(applied.verification.checks.managerScanDetected, true);
  assert.equal((await readFile(path.join(installRoot, "data", "portrait", "userport.mes"), "utf8")).includes("{2}{HUMHarley01}"), true);
  assert.ok((await stat(path.join(installRoot, "data", "portrait", "HUMHarley01.bmp"))).size > 0);
  assert.ok((await stat(path.join(installRoot, "data", "portrait", "HUMHarley01_b.bmp"))).size > 0);
  assert.equal(applied.backupEntries.length, 3);
  assert.ok(applied.backupEntries.some((entry) => entry.targetPath.endsWith("userport.mes") && entry.existed));
  assert.ok(applied.backupEntries.some((entry) => entry.targetPath.endsWith("HUMHarley01.bmp") && !entry.existed));

  const wizardExported = await createPortraitPackage(packageExportRoot, repositoryRoot, {
    baseName: "Wizard01",
    entryId: "4",
    packageDirectoryName: "wizard-test",
    packageId: "wizard-apply-test",
    packageName: "Wizard Apply Test Portrait Pack"
  });
  const wizardInstallRoot = path.join(tempRoot, "throwaway-install-wizard");
  await createInstall(wizardInstallRoot, "{1}{ExistingPortrait}\n");
  const wizardApplied = await applyPortraitPackageToThrowawayInstall(
    {
      packageRoot: wizardExported.packageRoot,
      installRoot: wizardInstallRoot,
      confirmation: "apply-to-throwaway-install"
    },
    repositoryRoot
  );
  assert.equal(wizardApplied.idUsed, "2");
  assert.equal(wizardApplied.userportLine, "{2}{HUMWizard01}");
  assert.equal(wizardApplied.lineAdded, true);
  assert.equal(wizardApplied.verification.passed, true);
  assert.equal(wizardApplied.backupRoot.includes("HUMWizard01"), true);
  assert.ok((await stat(path.join(wizardInstallRoot, "data", "portrait", "HUMWizard01.bmp"))).size > 0);
  assert.ok((await stat(path.join(wizardInstallRoot, "data", "portrait", "HUMWizard01_b.bmp"))).size > 0);
  assert.equal((await readFile(path.join(wizardInstallRoot, "data", "portrait", "userport.mes"), "utf8")).includes("{2}{HUMWizard01}"), true);

  const installRootWithTakenId = path.join(tempRoot, "throwaway-install-taken-id");
  const backupRootTakenId = path.join(repositoryRoot, "local-work", "backups", "portrait-apply", "taken-id");
  await createInstall(installRootWithTakenId, "{2}{ExistingPortrait}\n");
  const appliedWithTakenId = await applyPortraitPackageToThrowawayInstall(
    {
      packageRoot: exported.packageRoot,
      installRoot: installRootWithTakenId,
      backupRoot: backupRootTakenId,
      confirmation: "apply-to-throwaway-install"
    },
    repositoryRoot
  );
  assert.equal(appliedWithTakenId.idUsed, "1");
  assert.equal(appliedWithTakenId.verification.passed, true);
  assert.equal((await readFile(path.join(installRootWithTakenId, "data", "portrait", "userport.mes"), "utf8")).includes("{1}{HUMHarley01}"), true);
  const takenIdUserportLines = (await readFile(path.join(installRootWithTakenId, "data", "portrait", "userport.mes"), "utf8"))
    .trim()
    .split(/\r?\n/);
  assert.deepEqual(takenIdUserportLines, ["{1}{HUMHarley01}", "{2}{ExistingPortrait}"]);
  assert.equal(new Set(takenIdUserportLines.map((line) => line.match(/^\{(\d+)\}/)?.[1])).size, takenIdUserportLines.length);
  assert.equal(new Set(takenIdUserportLines.map((line) => line.match(/\}\{([^}]+)\}$/)?.[1].toLowerCase())).size, takenIdUserportLines.length);

  const installRootWithGap = path.join(tempRoot, "throwaway-install-gap");
  await createInstall(installRootWithGap, "{1}{ExistingPortrait}\n{2}{AnotherPortrait}\n{4}{ThirdPortrait}\n");
  const appliedWithGap = await applyPortraitPackageToThrowawayInstall(
    {
      packageRoot: exported.packageRoot,
      installRoot: installRootWithGap,
      backupRoot: path.join(repositoryRoot, "local-work", "backups", "portrait-apply", "gap-fill"),
      confirmation: "apply-to-throwaway-install"
    },
    repositoryRoot
  );
  assert.equal(appliedWithGap.idUsed, "3");
  assert.equal(appliedWithGap.verification.passed, true);
  assert.equal(
    await readFile(path.join(installRootWithGap, "data", "portrait", "userport.mes"), "utf8"),
    "{1}{ExistingPortrait}\n{2}{AnotherPortrait}\n{3}{HUMHarley01}\n{4}{ThirdPortrait}\n"
  );

  const installRootWithExistingBase = path.join(tempRoot, "throwaway-install-existing-base");
  const backupRootExistingBase = path.join(repositoryRoot, "local-work", "backups", "portrait-apply", "existing-base");
  await createInstall(installRootWithExistingBase, "{1}{HUMHarley01}\n");
  const appliedWithExistingBase = await applyPortraitPackageToThrowawayInstall(
    {
      packageRoot: exported.packageRoot,
      installRoot: installRootWithExistingBase,
      backupRoot: backupRootExistingBase,
      confirmation: "apply-to-throwaway-install"
    },
    repositoryRoot
  );
  assert.equal(appliedWithExistingBase.idUsed, "1");
  assert.equal(appliedWithExistingBase.lineAdded, false);
  assert.equal(appliedWithExistingBase.verification.passed, true);
  assert.equal((await readFile(path.join(installRootWithExistingBase, "data", "portrait", "userport.mes"), "utf8")).trim(), "{1}{HUMHarley01}");

  const brokenMissingUserportRoot = path.join(tempRoot, "verify-missing-userport");
  await createInstall(brokenMissingUserportRoot);
  await writeFile(path.join(brokenMissingUserportRoot, "data", "portrait", "HUMBroken01.bmp"), "small");
  await writeFile(path.join(brokenMissingUserportRoot, "data", "portrait", "HUMBroken01_b.bmp"), "large");
  const missingUserportVerification = await verifyInstalledPortraitVisibility({
    installRoot: brokenMissingUserportRoot,
    stem: "HUMBroken01",
    entryId: "2",
    userportLine: "{2}{HUMBroken01}"
  });
  assert.equal(missingUserportVerification.passed, false);
  assert.ok(missingUserportVerification.issues.some((issue) => issue.code === "missing-userport"));
  assert.ok(missingUserportVerification.issues.some((issue) => issue.code === "missing-stem-entry"));

  const brokenMissingLargeRoot = path.join(tempRoot, "verify-missing-large");
  await createInstall(brokenMissingLargeRoot, "{2}{HUMBroken02}\n");
  await writeFile(path.join(brokenMissingLargeRoot, "data", "portrait", "HUMBroken02.bmp"), "small");
  const missingLargeVerification = await verifyInstalledPortraitVisibility({
    installRoot: brokenMissingLargeRoot,
    stem: "HUMBroken02",
    entryId: "2",
    userportLine: "{2}{HUMBroken02}"
  });
  assert.equal(missingLargeVerification.passed, false);
  assert.ok(missingLargeVerification.issues.some((issue) => issue.code === "missing-large-bmp"));

  const duplicateIdRoot = path.join(tempRoot, "verify-duplicate-id");
  await createInstall(duplicateIdRoot, "{2}{HUMBroken03}\n{2}{OtherPortrait}\n");
  await writeFile(path.join(duplicateIdRoot, "data", "portrait", "HUMBroken03.bmp"), "small");
  await writeFile(path.join(duplicateIdRoot, "data", "portrait", "HUMBroken03_b.bmp"), "large");
  const duplicateIdVerification = await verifyInstalledPortraitVisibility({
    installRoot: duplicateIdRoot,
    stem: "HUMBroken03",
    entryId: "2",
    userportLine: "{2}{HUMBroken03}"
  });
  assert.equal(duplicateIdVerification.passed, false);
  assert.ok(duplicateIdVerification.issues.some((issue) => issue.code === "duplicate-entry-id"));

  const duplicateStemRoot = path.join(tempRoot, "verify-duplicate-stem");
  await createInstall(duplicateStemRoot, "{2}{HUMBroken04}\n{3}{HUMBroken04}\n");
  await writeFile(path.join(duplicateStemRoot, "data", "portrait", "HUMBroken04.bmp"), "small");
  await writeFile(path.join(duplicateStemRoot, "data", "portrait", "HUMBroken04_b.bmp"), "large");
  const duplicateStemVerification = await verifyInstalledPortraitVisibility({
    installRoot: duplicateStemRoot,
    stem: "HUMBroken04",
    entryId: "2",
    userportLine: "{2}{HUMBroken04}"
  });
  assert.equal(duplicateStemVerification.passed, false);
  assert.ok(duplicateStemVerification.issues.some((issue) => issue.code === "duplicate-stem-entry"));

  const gapVerificationRoot = path.join(tempRoot, "verify-gap");
  await createInstall(gapVerificationRoot, "{1}{HUMSmokeTest}\n{3}{HUMBroken05}\n");
  await writeFile(path.join(gapVerificationRoot, "data", "portrait", "HUMBroken05.bmp"), "small");
  await writeFile(path.join(gapVerificationRoot, "data", "portrait", "HUMBroken05_b.bmp"), "large");
  const gapVerification = await verifyInstalledPortraitVisibility({
    installRoot: gapVerificationRoot,
    stem: "HUMBroken05",
    entryId: "3",
    userportLine: "{3}{HUMBroken05}"
  });
  assert.equal(gapVerification.passed, false);
  assert.ok(gapVerification.issues.some((issue) => issue.code === "non-contiguous-ids"));
  assert.ok(gapVerification.issues.some((issue) => issue.code === "gap-before-entry"));

  await assert.rejects(
    () =>
      applyPortraitPackageToThrowawayInstall(
        {
          packageRoot: exported.packageRoot,
          installRoot: path.join(tempRoot, "not-arcanum"),
          backupRoot: path.join(repositoryRoot, "local-work", "backups", "portrait-apply", "missing-install"),
          confirmation: "apply-to-throwaway-install"
        },
        repositoryRoot
      ),
    /Arcanum\.exe/
  );

  await assert.rejects(
    () =>
      applyPortraitPackageToThrowawayInstall(
        {
          packageRoot: path.join(tempRoot, "oldsoftware", "portrait-packages", "harley-test"),
          installRoot,
          backupRoot: path.join(repositoryRoot, "local-work", "backups", "portrait-apply", "blocked-package"),
          confirmation: "apply-to-throwaway-install"
        },
        repositoryRoot
      ),
    /local-work\/portrait-packages/
  );
} finally {
  await rm(tempRoot, { recursive: true, force: true });
}
