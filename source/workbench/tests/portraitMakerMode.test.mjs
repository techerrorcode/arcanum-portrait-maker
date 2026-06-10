import assert from "node:assert/strict";
import {
  buildWorkbenchAppRuntime,
  getVisibleWorkbenchViews,
  portraitMakerPublicCopy,
  portraitMakerSafetyNote,
  resolveWorkbenchAppMode
} from "../dist-electron/shared/appMode.js";
import { readFile } from "node:fs/promises";
import path from "node:path";

const portraitRuntime = buildWorkbenchAppRuntime(resolveWorkbenchAppMode("portrait-maker"));
assert.equal(portraitRuntime.mode, "portrait-maker");
assert.equal(portraitRuntime.showDeveloperNavigation, false);
assert.equal(getVisibleWorkbenchViews("portrait-maker").length, 0);

const workbenchRuntime = buildWorkbenchAppRuntime(resolveWorkbenchAppMode("workbench"));
assert.equal(workbenchRuntime.mode, "workbench");
assert.equal(workbenchRuntime.showDeveloperNavigation, true);
assert.ok(getVisibleWorkbenchViews("workbench").some((view) => view.label === "Item Catalog Browser"));
assert.ok(getVisibleWorkbenchViews("workbench").some((view) => view.label === "Factory Review"));

const publicText = [
  portraitRuntime.title,
  portraitRuntime.subtitle,
  portraitMakerSafetyNote,
  ...Object.values(portraitMakerPublicCopy)
].join(" ");

assert.doesNotMatch(publicText, /\bAI\b|artificial intelligence/i);
assert.doesNotMatch(publicText, /throwaway|prototype|item catalog|factory review|experimental|developer|dev tool/i);
assert.match(publicText, /Arcanum Portrait Maker/);
assert.match(publicText, /backup/i);

const portraitMakerSource = await readFile(path.join(process.cwd(), "src", "renderer", "PortraitMakerApp.tsx"), "utf8");
assert.match(portraitMakerSource, /setActiveView\("gallery"\)/);
assert.match(portraitMakerSource, /<StarterGalleryPage/);
assert.match(portraitMakerSource, /Manage Installed Portraits/);
assert.doesNotMatch(portraitMakerSource, /aria-modal="true"|gallery-overlay|gallery-close-btn/);

console.log(JSON.stringify({ ok: true, checks: 12 }, null, 2));
