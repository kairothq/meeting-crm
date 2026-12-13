// The "uninstall" step of the helper's /setup endpoint: starts scripts/uninstall.sh --yes detached.
// The script stops this helper itself, so the child must outlive it. Refuses when the install folder
// has a .no-uninstall file, and unless the caller sent the typed word DELETE.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, openSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export type UninstallResult = { ok: boolean; detail: string; blocked?: boolean };
type Spawner = (cmd: string, args: string[], opts: { cwd: string; logFile: string }) => void;

const defaultSpawner: Spawner = (cmd, args, { cwd, logFile }) => {
  mkdirSync(join(homedir(), "Library/Logs"), { recursive: true });
  const fd = openSync(logFile, "a");
  const child = spawn(cmd, args, { cwd, detached: true, stdio: ["ignore", fd, fd] });
  child.unref();
};

export function startUninstall(root: string, confirm: unknown, spawner: Spawner = defaultSpawner): UninstallResult {
  if (existsSync(join(root, ".no-uninstall"))) {
    return { ok: false, blocked: true, detail: "Removal is turned off for this install." };
  }
  if (confirm !== "DELETE") return { ok: false, detail: "Type DELETE to confirm." };
  spawner("bash", [join(root, "scripts/uninstall.sh"), "--yes"], { cwd: root, logFile: join(homedir(), "Library/Logs/meeting-crm-uninstall.log") });
  return { ok: true, detail: "Removing... you can close this tab." };
}
