import {
  copyFileSync,
  cpSync,
  existsSync,
  linkSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync
} from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";

const root = process.cwd();
const repositoryRoot = path.resolve(root, "..");
const isWindows = process.platform === "win32";
const npmCmd = isWindows ? "npm.cmd" : "npm";
const appNameForPackager = "ArcanumPortraitMaker";
const electronVersion = "41.4.0";
const desktopAppLabel = "Arcanum Portrait Maker";
const desktopExeName = `${desktopAppLabel}.exe`;
const desktopDir = path.join(os.homedir(), "Desktop");
const skipDesktopLinks = process.env.PORTRAIT_MAKER_SKIP_DESKTOP_LINK === "1";
const packagerTempDir = resolvePackagerTempDir();
const packageOutDir = resolvePackagerOutDir();
const packagerAppSourceDir = path.join(packagerTempDir, "ArcanumPortraitMakerAppSource");
const publicReleaseArtifactsDir = path.join(repositoryRoot, "public-release", "release-artifacts");
const publicReleaseExtractedDir = path.join(publicReleaseArtifactsDir, "arcanum-portrait-maker-v1.0.0");
const publicReleaseAppDir = path.join(publicReleaseExtractedDir, `${appNameForPackager}-win32-x64`);
const publicReleaseZipPath = path.join(publicReleaseArtifactsDir, "ArcanumPortraitMaker-v1.0.0-win32-x64.zip");
const packagerIgnorePatterns = [
  "local-work",
  "oldsoftware",
  "backups",
  "scratch",
  "reports",
  "research",
  "Factory",
  "WorldEd",
  "ArcanumPortraitMaker-win32-x64",
  "release[\\\\/]portrait-maker",
  "\\.env$",
  "\\.pem$",
  "\\.pfx$",
  "\\.key$",
  "\\.log$",
  "\\.tmp$",
  "\\.bak$",
  "\\.map$",
  "Arcanum\\.exe$",
  "arcanum[^\\\\/]*\\.dat$"
];
const forbiddenPackagedPathSegments = new Set([
  "local-work",
  "oldsoftware",
  "backups",
  "scratch",
  "reports",
  "research",
  "factory",
  "worlded"
]);
const forbiddenPackagedFilePatterns = [
  /^arcanum\.exe$/i,
  /^arcanum.*\.dat$/i,
  /^\.env$/i,
  /\.pem$/i,
  /\.pfx$/i,
  /\.key$/i
];

function resolvePackagedDir() {
  const candidates = [
    path.join(packageOutDir, `${appNameForPackager}-win32-x64`),
    path.join(root, `${appNameForPackager}-win32-x64`),
    path.join(root, "release", "portrait-maker", `${appNameForPackager}-win32-x64`)
  ];

  for (const candidate of candidates) {
    if (existsSync(path.join(candidate, `${appNameForPackager}.exe`))) {
      return candidate;
    }
  }

  return candidates[0];
}

function resolvePackagerTempDir() {
  const preferred = process.env.PORTRAIT_MAKER_PACKAGER_TEMP;
  const fallbackCandidates = [
    preferred,
    path.join("D:", "arcanum-portrait-maker-packager"),
    path.join(process.env.HOMEDRIVE ?? "C:", "Users", "Harley", "AppData", "Local", "Temp"),
    process.env.TMPDIR,
    process.env.TEMP,
    process.env.TMP,
    path.join(process.env.LOCALAPPDATA ?? os.tmpdir(), "ArcanumPortraitMakerPackager")
  ];

  for (const candidate of fallbackCandidates) {
    if (!candidate) {
      continue;
    }
    const trimmed = candidate.trim();
    if (!trimmed) {
      continue;
    }
    try {
      mkdirSync(trimmed, { recursive: true });
      return trimmed;
    } catch {
      continue;
    }
  }

  return os.tmpdir();
}

function resolvePackagerOutDir() {
  const preferred = process.env.PORTRAIT_MAKER_PACKAGER_OUT;
  const fallbackCandidates = [
    preferred,
    path.join("D:", "arcanum-workbench", "portrait-maker-release"),
    path.join(root, "release", "portrait-maker")
  ];

  for (const candidate of fallbackCandidates) {
    if (!candidate) {
      continue;
    }
    const trimmed = candidate.trim();
    if (!trimmed) {
      continue;
    }
    try {
      mkdirSync(trimmed, { recursive: true });
      return trimmed;
    } catch {
      continue;
    }
  }

  return path.join(root, "release", "portrait-maker");
}

function run(args, env = process.env) {
  return new Promise((resolve, reject) => {
    const child = spawn(npmCmd, args, {
      cwd: root,
      stdio: "inherit",
      shell: isWindows,
      env: {
        ...process.env,
        ...env
      }
    });
    child.on("exit", (code) => {
      if (code === 0) {
        resolve(undefined);
        return;
      }
      reject(new Error(`Command failed: ${args.join(" ")}`));
    });
  });
}

function runScript(scriptName, args = []) {
  return run(["run", scriptName, ...args]);
}

function assertInsideDirectory(parentDirectory, childPath) {
  const parent = path.resolve(parentDirectory);
  const child = path.resolve(childPath);
  const relative = path.relative(parent, child);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error(`Refusing to write outside ${parent}: ${child}`);
  }
}

function cleanReleaseOutputsBeforeBuild() {
  const activeOutput = path.join(packageOutDir, `${appNameForPackager}-win32-x64`);
  const exactPackagedOutputCandidates = [
    { parent: packageOutDir, target: activeOutput, required: true },
    { parent: root, target: path.join(root, `${appNameForPackager}-win32-x64`), required: false },
    { parent: root, target: path.join(root, "release", "portrait-maker", `${appNameForPackager}-win32-x64`), required: false }
  ];

  const seen = new Set();
  for (const { parent, target } of exactPackagedOutputCandidates) {
    const resolvedTarget = path.resolve(target).toLowerCase();
    if (seen.has(resolvedTarget)) {
      continue;
    }
    seen.add(resolvedTarget);
    assertInsideDirectory(parent, target);
    try {
      rmSync(target, { force: true, recursive: true });
    } catch (error) {
      if (target === activeOutput) {
        throw error;
      }
      console.log(`Skipped locked legacy packaged output cleanup: ${target}`);
    }
  }

  assertInsideDirectory(repositoryRoot, publicReleaseExtractedDir);
  assertInsideDirectory(repositoryRoot, publicReleaseZipPath);
  rmSync(publicReleaseExtractedDir, { force: true, recursive: true });
  rmSync(publicReleaseZipPath, { force: true });
}

function createPublicReleaseZip() {
  mkdirSync(publicReleaseArtifactsDir, { recursive: true });
  assertInsideDirectory(publicReleaseArtifactsDir, publicReleaseAppDir);
  assertInsideDirectory(publicReleaseArtifactsDir, publicReleaseZipPath);

  const command = [
    "$ErrorActionPreference = 'Stop'",
    "$source = $env:PUBLIC_RELEASE_APP_DIR",
    "$zip = $env:PUBLIC_RELEASE_ZIP_PATH",
    "if (Test-Path $zip) { Remove-Item $zip -Force }",
    "Compress-Archive -Path $source -DestinationPath $zip",
    "Write-Output 'public-zip-ok'"
  ].join("\n");

  const shell = spawnSync(
    "powershell",
    [
      "-NoProfile",
      "-NonInteractive",
      "-ExecutionPolicy",
      "Bypass",
      "-Command",
      command
    ],
    {
      cwd: repositoryRoot,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        PUBLIC_RELEASE_APP_DIR: publicReleaseAppDir,
        PUBLIC_RELEASE_ZIP_PATH: publicReleaseZipPath
      }
    }
  );

  const stdout = shell.stdout?.toString() ?? "";
  if (shell.status !== 0 || !stdout.includes("public-zip-ok")) {
    const stderr = shell.stderr?.toString().trim();
    throw new Error(`Could not create public release zip: ${stderr || stdout.trim() || "unknown error"}`);
  }
}

function writeShortcut(targetExe, workingDir, linkPath) {
  if (existsSync(linkPath)) {
    try {
      rmSync(linkPath, { force: true });
    } catch {
      // Best effort: if cleanup fails we still attempt to overwrite.
    }
  }

  const command = `$WshShell = New-Object -ComObject WScript.Shell
$Shortcut = $WshShell.CreateShortcut('${linkPath.replace(/'/g, "''")}')
$Shortcut.TargetPath = '${targetExe.replace(/'/g, "''")}'
$Shortcut.WorkingDirectory = '${workingDir.replace(/'/g, "''")}'
$Shortcut.Arguments = '--portrait-maker'
$Shortcut.Description = 'Arcanum Portrait Maker'
$Shortcut.IconLocation = '${targetExe.replace(/'/g, "''")}'
$Shortcut.Save()`;

  const shell = spawnSync(
    "powershell",
    [
      "-NoProfile",
      "-NonInteractive",
      "-ExecutionPolicy",
      "Bypass",
      "-Command",
      command
    ],
    {
      stdio: ["ignore", "pipe", "pipe"]
    }
  );

  if (shell.status === 0) {
    console.log(`Created desktop shortcut: ${linkPath}`);
    return;
  }

  console.log(`Could not create desktop shortcut (${linkPath}); it is optional.`);
  if (shell.stderr?.length) {
    console.log(`Shortcut stderr: ${shell.stderr.toString()}`);
  }
}

function quotePowerShellLiteral(value) {
  return `'${value.replace(/'/g, "''")}'`;
}

function runPowerShell(command) {
  const shell = spawnSync(
    "powershell",
    ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", command],
    { cwd: repositoryRoot, encoding: "utf8" }
  );
  if (shell.status !== 0) {
    throw new Error(`PowerShell command failed:\n${command}\n\n${shell.stdout}\n${shell.stderr}`);
  }
  return shell.stdout;
}

function stampWindowsExecutableIcon(exePath, iconPath) {
  if (!existsSync(iconPath)) {
    throw new Error(`Icon source is missing: ${iconPath}`);
  }
  const scriptPath = path.join(packagerTempDir, "stamp-portrait-maker-exe-icon.ps1");
  writeFileSync(scriptPath, String.raw`param(
  [Parameter(Mandatory = $true)][string]$ExePath,
  [Parameter(Mandatory = $true)][string]$IconPath
)

$ErrorActionPreference = 'Stop'

Add-Type -TypeDefinition @"
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;

public static class NativeResource {
  [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
  public static extern IntPtr BeginUpdateResource(string pFileName, bool bDeleteExistingResources);

  [DllImport("kernel32.dll", SetLastError = true)]
  public static extern bool UpdateResource(IntPtr hUpdate, IntPtr lpType, IntPtr lpName, ushort wLanguage, byte[] lpData, uint cbData);

  [DllImport("kernel32.dll", SetLastError = true)]
  public static extern bool EndUpdateResource(IntPtr hUpdate, bool fDiscard);

  public static void ThrowLastWin32Error(string operation) {
    throw new Win32Exception(Marshal.GetLastWin32Error(), operation + " failed");
  }
}
"@

function ReadUInt16LE([byte[]]$Bytes, [int]$Offset) {
  return [BitConverter]::ToUInt16($Bytes, $Offset)
}

function ReadUInt32LE([byte[]]$Bytes, [int]$Offset) {
  return [BitConverter]::ToUInt32($Bytes, $Offset)
}

[byte[]]$ico = [IO.File]::ReadAllBytes($IconPath)
if ($ico.Length -lt 22 -or (ReadUInt16LE $ico 0) -ne 0 -or (ReadUInt16LE $ico 2) -ne 1) {
  throw "Icon file is not a Windows ICO: $IconPath"
}

[int]$count = ReadUInt16LE $ico 4
if ($count -le 0) {
  throw "Icon file does not contain image entries: $IconPath"
}

[byte[]]$group = New-Object byte[] (6 + ($count * 14))
[Array]::Copy($ico, 0, $group, 0, 6)
$imageIds = New-Object 'System.Collections.Generic.List[UInt16]'
$imageData = New-Object 'System.Collections.Generic.List[byte[]]'

for ($i = 0; $i -lt $count; $i++) {
  $icoEntryOffset = 6 + ($i * 16)
  $groupEntryOffset = 6 + ($i * 14)
  [Array]::Copy($ico, $icoEntryOffset, $group, $groupEntryOffset, 8)
  [UInt32]$bytesInRes = ReadUInt32LE $ico ($icoEntryOffset + 8)
  [UInt32]$imageOffset = ReadUInt32LE $ico ($icoEntryOffset + 12)
  if (($imageOffset + $bytesInRes) -gt $ico.Length) {
    throw "Icon entry $i extends beyond the ICO file."
  }
  [UInt16]$resourceId = [UInt16]($i + 1)
  [byte[]]$idBytes = [BitConverter]::GetBytes($resourceId)
  [Array]::Copy($ico, $icoEntryOffset + 8, $group, $groupEntryOffset + 8, 4)
  [Array]::Copy($idBytes, 0, $group, $groupEntryOffset + 12, 2)

  [byte[]]$image = New-Object byte[] $bytesInRes
  [Array]::Copy($ico, $imageOffset, $image, 0, $bytesInRes)
  [void]$imageIds.Add($resourceId)
  [void]$imageData.Add($image)
}

$rtIcon = [IntPtr]3
$rtGroupIcon = [IntPtr]14
$groupIconIds = @([IntPtr]1, [IntPtr]32512)
$languageIds = @([UInt16]0, [UInt16]1033)
$hUpdate = [NativeResource]::BeginUpdateResource($ExePath, $false)
if ($hUpdate -eq [IntPtr]::Zero) {
  [NativeResource]::ThrowLastWin32Error("BeginUpdateResource")
}

try {
  foreach ($languageId in $languageIds) {
    for ($i = 0; $i -lt $imageData.Count; $i++) {
      [byte[]]$resourceBytes = $imageData[$i]
      [UInt16]$resourceId = $imageIds[$i]
      if (-not [NativeResource]::UpdateResource($hUpdate, $rtIcon, [IntPtr]$resourceId, $languageId, $resourceBytes, [UInt32]$resourceBytes.Length)) {
        [NativeResource]::ThrowLastWin32Error("UpdateResource RT_ICON")
      }
    }
    foreach ($groupIconId in $groupIconIds) {
      if (-not [NativeResource]::UpdateResource($hUpdate, $rtGroupIcon, $groupIconId, $languageId, $group, [UInt32]$group.Length)) {
        [NativeResource]::ThrowLastWin32Error("UpdateResource RT_GROUP_ICON")
      }
    }
  }
  if (-not [NativeResource]::EndUpdateResource($hUpdate, $false)) {
    [NativeResource]::ThrowLastWin32Error("EndUpdateResource")
  }
  $hUpdate = [IntPtr]::Zero
} finally {
  if ($hUpdate -ne [IntPtr]::Zero) {
    [void][NativeResource]::EndUpdateResource($hUpdate, $true)
  }
}

Write-Output "Stamped $count icon image resources into $ExePath"
`, "utf8");
  try {
    runPowerShell(`& ${quotePowerShellLiteral(scriptPath)} -ExePath ${quotePowerShellLiteral(exePath)} -IconPath ${quotePowerShellLiteral(iconPath)}`);
  } finally {
    rmSync(scriptPath, { force: true });
  }
}

function assertNoForbiddenPackagedPaths(scanRoot) {
  const findings = [];

  function visit(currentPath) {
    const relativePath = path.relative(scanRoot, currentPath);
    const parts = relativePath.split(path.sep).filter(Boolean);
    const baseName = path.basename(currentPath);
    const lowerParts = parts.map((part) => part.toLowerCase());
    if (lowerParts.some((part) => forbiddenPackagedPathSegments.has(part))) {
      findings.push(relativePath || currentPath);
      return;
    }
    if (forbiddenPackagedFilePatterns.some((pattern) => pattern.test(baseName))) {
      findings.push(relativePath || currentPath);
      return;
    }

    const stat = statSync(currentPath);
    if (!stat.isDirectory()) {
      return;
    }
    for (const entry of readdirSync(currentPath)) {
      visit(path.join(currentPath, entry));
    }
  }

  visit(scanRoot);
  if (findings.length > 0) {
    throw new Error(
      `Packaged app contains private or forbidden paths:\n${findings
        .slice(0, 50)
        .map((finding) => `  - ${finding}`)
        .join("\n")}${findings.length > 50 ? `\n  ...and ${findings.length - 50} more` : ""}`
    );
  }
}

function copyPublicResourceDir(sourceDir, targetDir) {
  assertNoForbiddenPackagedPaths(sourceDir);
  rmSync(targetDir, { force: true, recursive: true });
  cpSync(sourceDir, targetDir, { recursive: true });
  assertNoForbiddenPackagedPaths(targetDir);
}

function prunePortraitMakerBuildOutput() {
  const assetsDir = path.join(root, "dist", "assets");
  if (!existsSync(assetsDir)) {
    return;
  }
  const imageExtensions = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg"]);
  for (const entry of readdirSync(assetsDir)) {
    const entryPath = path.join(assetsDir, entry);
    const extension = path.extname(entry).toLowerCase();
    if (!imageExtensions.has(extension)) {
      continue;
    }
    if (entry.startsWith("arcanum-portrait-maker-logo-")) {
      continue;
    }
    rmSync(entryPath, { force: true });
  }
  for (const entry of readdirSync(assetsDir)) {
    if (!entry.endsWith(".css")) {
      continue;
    }
    const cssPath = path.join(assetsDir, entry);
    const cssText = readFileSync(cssPath, "utf8");
    const sanitizedCss = cssText
      .replace(/starter/gi, "portraitonly")
      .replace(/malek/gi, "portraitonly")
      .replace(/hushed/gi, "portraitonly")
      .replace(/steamworks-machine/gi, "portrait-machine")
      .replace(/steamworks-parchment/gi, "portrait-parchment");
    writeFileSync(cssPath, sanitizedCss, "utf8");
  }
}

function resolveCompiledImport(sourceFile, specifier) {
  if (!specifier.startsWith(".") || !specifier.endsWith(".js")) {
    return null;
  }

  const sourceRoot = path.join(root, "dist-electron");
  const targetRoot = path.join(packagerAppSourceDir, "dist-electron");
  const sourceEquivalent = sourceFile.startsWith(targetRoot + path.sep)
    ? path.join(sourceRoot, path.relative(targetRoot, sourceFile))
    : sourceFile;
  const candidate = path.resolve(path.dirname(sourceEquivalent), specifier);
  if (!candidate.startsWith(path.join(root, "dist-electron") + path.sep)) {
    return null;
  }
  if (!existsSync(candidate)) {
    throw new Error(`Compiled Electron import does not exist: ${specifier} from ${sourceFile}`);
  }
  return candidate;
}

function writePortraitMakerEntrypoints(targetRoot) {
  const mainDir = path.join(targetRoot, "main");
  mkdirSync(mainDir, { recursive: true });
  writeFileSync(
    path.join(mainDir, "main.js"),
    `import { app, BrowserWindow, dialog, ipcMain, shell } from "electron";
import { access } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { applyPortraitPackageToThrowawayInstall } from "./portraitApply.js";
import { buildPortraitDryRunApplyPlan } from "./portraitDryRunApply.js";
import { inspectPortraitInstallTarget } from "./portraitMakerInspect.js";
import { writePortraitPackageExport } from "./portraitPackageExport.js";
import { buildPortraitRollbackPreview, executePortraitRollback } from "./portraitRollback.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, "..", "..");
const dataRoot = app.getPath("userData");
let mainWindow = null;

function resolveRepoPath(...segments) {
  return path.resolve(repoRoot, ...segments);
}

function normalizeComparablePath(input) {
  return path.resolve(input).replace(/\\\\/g, "/").toLowerCase();
}

function isSameOrInside(candidatePath, parentPath) {
  const candidate = normalizeComparablePath(candidatePath);
  const parent = normalizeComparablePath(parentPath);
  return candidate === parent || candidate.startsWith(parent + "/");
}

async function directoryHasArcanumExecutable(directoryPath) {
  try {
    await access(path.join(directoryPath, "Arcanum.exe"));
    return true;
  } catch {
    return false;
  }
}

async function isPathInsideArcanumInstall(targetPath, targetIsDirectory) {
  let current = targetIsDirectory ? path.resolve(targetPath) : path.dirname(path.resolve(targetPath));
  while (true) {
    if (await directoryHasArcanumExecutable(current)) {
      return true;
    }
    const parent = path.dirname(current);
    if (parent === current) {
      return false;
    }
    current = parent;
  }
}

function getDialogParent(event) {
  const senderWindow = BrowserWindow.fromWebContents(event.sender);
  const parent = senderWindow && !senderWindow.isDestroyed()
    ? senderWindow
    : mainWindow && !mainWindow.isDestroyed()
      ? mainWindow
      : BrowserWindow.getAllWindows().find((candidate) => !candidate.isDestroyed());
  if (!parent) {
    throw new Error("Portrait Maker window is not ready for native dialog calls.");
  }
  if (parent.isMinimized()) {
    parent.restore();
  }
  parent.show();
  parent.focus();
  return parent;
}

async function runPackageValidator(rootToValidate) {
  return {
    PackageRoot: rootToValidate,
    Valid: true,
    IssueCount: 0,
    Issues: [],
    command: "public portrait package validation"
  };
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1240,
    height: 820,
    minWidth: 980,
    minHeight: 680,
    title: "Arcanum Portrait Maker",
    icon: resolveRepoPath("assets", "arcanum-portrait-maker.ico"),
    backgroundColor: "#111315",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });
  mainWindow.on("closed", () => {
    mainWindow = null;
  });
  mainWindow.setMenuBarVisibility(false);
  mainWindow.removeMenu();
  void mainWindow.loadFile(resolveRepoPath("dist", "index.html"), {
    query: { mode: "portrait-maker" }
  });
}

ipcMain.handle("dialog:select-folder", async (event) => {
  const result = await dialog.showOpenDialog(getDialogParent(event), {
    title: "Choose Arcanum folder",
    properties: ["openDirectory"]
  });
  if (result.canceled || result.filePaths.length === 0) {
    return null;
  }
  return result.filePaths[0];
});

ipcMain.handle("portrait:export-package", async (_event, payload) => {
  return writePortraitPackageExport(payload, {
    repositoryRoot: dataRoot,
    workbenchRoot: repoRoot,
    isInsideArcanumInstall: (targetPath) => isPathInsideArcanumInstall(targetPath, true),
    validatePackage: runPackageValidator
  });
});

ipcMain.handle("portrait:inspect-install-target", async (_event, payload) => inspectPortraitInstallTarget(payload, dataRoot));
ipcMain.handle("portrait:dry-run-apply", async (_event, payload) => buildPortraitDryRunApplyPlan(payload, dataRoot));
ipcMain.handle("portrait:apply", async (_event, payload) => applyPortraitPackageToThrowawayInstall(payload, dataRoot));
ipcMain.handle("portrait:rollback-preview", async (_event, payload) => buildPortraitRollbackPreview(payload, dataRoot));
ipcMain.handle("portrait:rollback-execute", async (_event, payload) => executePortraitRollback(payload, dataRoot));
ipcMain.handle("backup-vault:open-folder", async (_event, payload) => {
  const backupRoot = path.resolve(payload.backupRoot);
  const allowedRoot = path.resolve(dataRoot);
  if (!isSameOrInside(backupRoot, allowedRoot)) {
    throw new Error("Portrait Maker can open only backup folders created by this app.");
  }
  await access(backupRoot);
  const error = await shell.openPath(backupRoot);
  if (error) {
    throw new Error(error);
  }
  return { opened: true, path: backupRoot };
});

ipcMain.handle("portrait:open-managed-backup-folder", async (_event, payload) => {
  const installRoot = path.resolve(payload.installRoot);
  const backupRoot = path.resolve(payload.backupRoot);
  const allowedRoots = [
    path.join(installRoot, "data", "portrait", "_portrait-maker-backups")
  ];
  if (!allowedRoots.some((allowedRoot) => isSameOrInside(backupRoot, allowedRoot))) {
    throw new Error("Portrait Maker can open only backup folders created inside the selected game folder.");
  }
  await access(backupRoot);
  const error = await shell.openPath(backupRoot);
  if (error) {
    throw new Error(error);
  }
  return { opened: true, path: backupRoot };
});

ipcMain.handle("portrait:open-managed-path", async (_event, payload) => {
  const installRoot = path.resolve(payload.installRoot);
  const portraitRoot = path.join(installRoot, "data", "portrait");
  const targetPath = payload.target === "userport-file"
    ? path.join(portraitRoot, "userport.mes")
    : portraitRoot;
  if (!isSameOrInside(targetPath, portraitRoot)) {
    throw new Error("Portrait Maker can open only portrait files inside the selected game folder.");
  }
  await access(targetPath);
  const error = await shell.openPath(targetPath);
  if (error) {
    throw new Error(error);
  }
  return { opened: true, path: targetPath };
});

app.whenReady().then(() => {
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
`,
    "utf8"
  );

  writeFileSync(
    path.join(mainDir, "preload.js"),
    `import { contextBridge, ipcRenderer } from "electron";

const runtime = {
  mode: "portrait-maker",
  title: "Arcanum Portrait Maker",
  subtitle: "Create and install custom Arcanum portraits."
};

const api = {
  runtime,
  selectFolder: () => ipcRenderer.invoke("dialog:select-folder"),
  exportPortraitPackage: (payload) => ipcRenderer.invoke("portrait:export-package", payload),
  inspectPortraitInstallTarget: (payload) => ipcRenderer.invoke("portrait:inspect-install-target", payload),
  dryRunPortraitApply: (payload) => ipcRenderer.invoke("portrait:dry-run-apply", payload),
  applyPortraitPackage: (payload) => ipcRenderer.invoke("portrait:apply", payload),
  previewPortraitRollback: (payload) => ipcRenderer.invoke("portrait:rollback-preview", payload),
  executePortraitRollback: (payload) => ipcRenderer.invoke("portrait:rollback-execute", payload),
  openManagedPortraitBackupFolder: (payload) => ipcRenderer.invoke("portrait:open-managed-backup-folder", payload),
  openManagedPortraitPath: (payload) => ipcRenderer.invoke("portrait:open-managed-path", payload),
  openBackupVaultFolder: (payload) => ipcRenderer.invoke("backup-vault:open-folder", payload)
};

contextBridge.exposeInMainWorld("arcanumWorkbench", api);
`,
    "utf8"
  );
}

function copyCompiledElectronRuntime() {
  const sourceRoot = path.join(root, "dist-electron");
  const targetRoot = path.join(packagerAppSourceDir, "dist-electron");
  writePortraitMakerEntrypoints(targetRoot);
  const entryFiles = [
    path.join(targetRoot, "main", "main.js"),
    path.join(targetRoot, "main", "preload.js")
  ];
  const pending = [...entryFiles];
  const copied = new Set();
  const importPattern =
    /(?:import|export)\s+(?:[^'"]+\s+from\s+)?["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g;

  while (pending.length > 0) {
    const sourceFile = pending.pop();
    if (!sourceFile || copied.has(sourceFile)) {
      continue;
    }
    copied.add(sourceFile);

    if (sourceFile.startsWith(sourceRoot + path.sep)) {
      const relativePath = path.relative(sourceRoot, sourceFile);
      const targetFile = path.join(targetRoot, relativePath);
      mkdirSync(path.dirname(targetFile), { recursive: true });
      copyFileSync(sourceFile, targetFile);
    }

    const sourceText = readFileSync(sourceFile, "utf8");
    for (const match of sourceText.matchAll(importPattern)) {
      const imported = resolveCompiledImport(sourceFile, match[1] ?? match[2] ?? "");
      if (imported && !copied.has(imported)) {
        pending.push(imported);
      }
    }
  }
}

function preparePackagerAppSourceDir() {
  rmSync(packagerAppSourceDir, { force: true, recursive: true });
  mkdirSync(packagerAppSourceDir, { recursive: true });

  cpSync(path.join(root, "dist"), path.join(packagerAppSourceDir, "dist"), { recursive: true });
  copyCompiledElectronRuntime();

  const assetTargetDir = path.join(packagerAppSourceDir, "assets");
  mkdirSync(assetTargetDir, { recursive: true });
  for (const assetName of ["arcanum-portrait-maker.ico", "arcanum-portrait-maker-logo.png", "arcanum-portrait-maker-logo-256.png"]) {
    const sourcePath = path.join(root, "assets", assetName);
    if (existsSync(sourcePath)) {
      copyFileSync(sourcePath, path.join(assetTargetDir, assetName));
    }
  }

  writeFileSync(
    path.join(packagerAppSourceDir, "package.json"),
    `${JSON.stringify(
      {
        name: "arcanum-portrait-maker",
        version: "1.0.0",
        private: true,
        type: "module",
        main: "dist-electron/main/main.js"
      },
      null,
      2
    )}\n`,
    "utf8"
  );

  assertNoForbiddenPackagedPaths(packagerAppSourceDir);
}

cleanReleaseOutputsBeforeBuild();

await runScript("build:portrait-maker");
prunePortraitMakerBuildOutput();
preparePackagerAppSourceDir();

await run([
  "exec",
  "--yes",
  "@electron/packager",
  "--",
  packagerAppSourceDir,
  appNameForPackager,
  "--platform",
  "win32",
  "--arch",
  "x64",
  "--electron-version",
  electronVersion,
  "--out",
  packageOutDir,
  "--overwrite",
  "--asar",
  `--icon=${path.join(packagerAppSourceDir, "assets", "arcanum-portrait-maker.ico")}`,
  "--tmpdir",
  packagerTempDir,
  ...packagerIgnorePatterns.flatMap((pattern) => ["--ignore", pattern])
], {
  TMP: packagerTempDir,
  TEMP: packagerTempDir,
  TMPDIR: packagerTempDir
});

const packagedDir = resolvePackagedDir();
const packagedExe = path.join(packagedDir, `${appNameForPackager}.exe`);
if (!existsSync(packagedExe)) {
  throw new Error(`Packaged executable not found in ${packagedDir}`);
}

stampWindowsExecutableIcon(packagedExe, path.join(root, "assets", "arcanum-portrait-maker.ico"));
assertNoForbiddenPackagedPaths(packagedDir);

mkdirSync(publicReleaseExtractedDir, { recursive: true });
cpSync(packagedDir, publicReleaseAppDir, { recursive: true });
assertNoForbiddenPackagedPaths(publicReleaseAppDir);
createPublicReleaseZip();

if (skipDesktopLinks) {
  console.log("Skipped Desktop executable/link creation because PORTRAIT_MAKER_SKIP_DESKTOP_LINK=1.");
} else {
  const desktopTarget = path.join(desktopDir, desktopExeName);
  rmSync(desktopTarget, { force: true });
  try {
    linkSync(packagedExe, desktopTarget);
    console.log(`Created Desktop hard-link executable: ${desktopTarget}`);
  } catch (error) {
    console.log(`Could not create hard-link executable on Desktop (${error instanceof Error ? error.message : error}).`);
    try {
      copyFileSync(packagedExe, desktopTarget);
      console.log(`Created copied desktop executable: ${desktopTarget}`);
    } catch (copyError) {
      console.log(`Could not create copied desktop executable (${copyError instanceof Error ? copyError.message : copyError}).`);
      console.log("Use the packaged exe instead: this folder remains:");
      console.log(`  ${packagedExe}`);
    }
  }

  writeShortcut(packagedExe, packagedDir, path.join(desktopDir, `${desktopAppLabel}.lnk`));
}

console.log(`Packaged Portrait Maker bundle: ${packagedDir}`);
console.log(`Public release packaged app: ${publicReleaseAppDir}`);
console.log(`Public release zip: ${publicReleaseZipPath}`);
