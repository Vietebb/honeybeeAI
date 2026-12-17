import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, "..", "..");
const implPath = path.join(__dirname, "runner-impl.ts");

const localTsx = path.join(
  repoRoot,
  "node_modules",
  ".bin",
  process.platform === "win32" ? "tsx.cmd" : "tsx"
);

const args = process.argv.slice(2);
const useLocal = fs.existsSync(localTsx);
const cmd = useLocal
  ? localTsx
  : process.platform === "win32"
    ? "npx.cmd"
    : "npx";
const cmdArgs = useLocal ? [implPath, ...args] : ["tsx", implPath, ...args];

const result = spawnSync(cmd, cmdArgs, {
  cwd: repoRoot,
  stdio: "inherit",
  shell: process.platform === "win32",
});

if (result.error) {
  console.error("[run_evals] Failed to launch tsx:", result.error.message);
  process.exit(1);
}

process.exit(result.status ?? 1);
