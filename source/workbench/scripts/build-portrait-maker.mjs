import { spawn } from "node:child_process";

const root = process.cwd();
const isWindows = process.platform === "win32";
const npmCmd = isWindows ? "npm.cmd" : "npm";

function run(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(npmCmd, args, {
      cwd: root,
      stdio: "inherit",
      shell: isWindows,
      env: {
        ...process.env,
        VITE_WORKBENCH_APP_MODE: "portrait-maker",
        WORKBENCH_APP_MODE: "portrait-maker"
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

await run(["run", "typecheck"]);
await run(["exec", "vite", "build"]);
await run(["run", "build:electron"]);
