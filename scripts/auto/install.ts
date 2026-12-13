// Install or remove the launchd agents for automatic sync (T17).
//   node --experimental-strip-types scripts/auto/install.ts [--uninstall] [--dry-run]
// Agents: ai.meeting-crm.auto.morning (07:00 calendar read), ai.meeting-crm.auto.tick (every 5 min),
// ai.meeting-crm.auto.daily (03:30 fallback sync). Log: ~/Library/Logs/meeting-crm-auto.log
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { REPO_ROOT } from "../agent-helper/env.ts";
import { readFileSync } from "node:fs";

const LOG = join(homedir(), "Library/Logs/meeting-crm-auto.log");
const DIR = join(homedir(), "Library/LaunchAgents");
const args = process.argv.slice(2);
const DRY = args.includes("--dry-run");

const jobs = [
  { label: "ai.meeting-crm.auto.morning", cmd: "morning", when: `<key>StartCalendarInterval</key><dict><key>Hour</key><integer>7</integer><key>Minute</key><integer>0</integer></dict>` },
  { label: "ai.meeting-crm.auto.tick", cmd: "tick", when: `<key>StartInterval</key><integer>300</integer>` },
  { label: "ai.meeting-crm.auto.daily", cmd: "daily", when: `<key>StartCalendarInterval</key><dict><key>Hour</key><integer>3</integer><key>Minute</key><integer>30</integer></dict>` },
];

// launchd gives jobs a bare PATH: pass the installer's own (node, claude, docker, npx) plus the usual homes.
const NODE = existsSync(join(homedir(), ".local/node/bin/node")) ? join(homedir(), ".local/node/bin/node") : process.execPath;
const PATH_ENV = [...new Set([dirname(NODE), join(homedir(), ".local/bin"), "/opt/homebrew/bin", ...(process.env.PATH ?? "").split(":"), "/usr/local/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin"].filter(Boolean))]
  .join(":")
  .replace(/&/g, "&amp;");

const plist = (j: (typeof jobs)[number]) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${j.label}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${NODE}</string>
    <string>--experimental-strip-types</string>
    <string>--no-warnings</string>
    <string>scripts/auto/auto.ts</string>
    <string>${j.cmd}</string>
  </array>
  <key>WorkingDirectory</key><string>${REPO_ROOT}</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key><string>${PATH_ENV}</string>
    <key>HOME</key><string>${homedir()}</string>
  </dict>
  ${j.when}
  <key>RunAtLoad</key><false/>
  <key>StandardOutPath</key><string>${LOG}</string>
  <key>StandardErrorPath</key><string>${LOG}</string>
</dict>
</plist>
`;

const uid = String(process.getuid?.() ?? 501);
const launchctl = (...a: string[]) => {
  try {
    execFileSync("launchctl", a, { stdio: "ignore" });
  } catch {
    /* not loaded */
  }
};

mkdirSync(DIR, { recursive: true });
if (!DRY && !args.includes("--uninstall")) {
  // notes emails only for calls from now on, never a backfill of old meetings
  const f = join(REPO_ROOT, "scripts/auto/state/state.json");
  mkdirSync(join(REPO_ROOT, "scripts/auto/state"), { recursive: true });
  let st = {};
  try {
    st = JSON.parse(readFileSync(f, "utf8"));
  } catch {
    /* new */
  }
  writeFileSync(f, JSON.stringify({ ...st, notes_since: (st as any).notes_since ?? new Date().toISOString() }, null, 2));
}
for (const j of jobs) {
  const file = join(DIR, `${j.label}.plist`);
  if (args.includes("--uninstall")) {
    if (DRY) process.stdout.write(`dry run: would remove ${file}\n`);
    else {
      launchctl("bootout", `gui/${uid}/${j.label}`);
      if (existsSync(file)) unlinkSync(file);
      process.stdout.write(`removed ${j.label}\n`);
    }
    continue;
  }
  if (DRY) {
    const tmp = join(REPO_ROOT, "scripts/auto/state", `${j.label}.plist`);
    mkdirSync(join(REPO_ROOT, "scripts/auto/state"), { recursive: true });
    writeFileSync(tmp, plist(j));
    execFileSync("plutil", ["-lint", tmp], { stdio: "inherit" });
    process.stdout.write(`dry run: would install ${file} (${j.cmd})\n`);
    continue;
  }
  writeFileSync(file, plist(j));
  launchctl("bootout", `gui/${uid}/${j.label}`);
  execFileSync("launchctl", ["bootstrap", `gui/${uid}`, file], { stdio: "inherit" });
  process.stdout.write(`installed ${j.label}\n`);
}
if (!DRY && !args.includes("--uninstall")) process.stdout.write(`Logs: ${LOG}\n`);
