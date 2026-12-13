// First-run setup checks for the in-app wizard (/#/setup). Called through the helper's /setup endpoint.
//   {step: "claude"}                      is the claude CLI installed and logged in?
//   {step: "wispr"}                       can Claude reach the Wispr Flow connector (search_meetings)?
//   {step: "calendar"}                    does Wispr see a calendar (list_upcoming_meetings)?
//   {step: "open", target}                open claude_login | connectors | wispr_app on this Mac
//   {step: "save_profile", reviewEmail?, senderGmail?}   written to .run/owner.json (read by scripts/auto)
//   {step: "clear_demo"}                  remove the demo data (refuses unless the demo loader filled the database)
//   {step: "uninstall", confirm: "DELETE"}   starts scripts/uninstall.sh --yes detached (refuses with .no-uninstall)
//   {step: "launchd_status"} | {step: "launchd_install"} the 30 minute background sync
import { execFile, execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { REPO_ROOT } from "./env.ts";
import { runClaude } from "./claudeCli.ts";
import { startUninstall } from "./uninstall.ts";

export type SetupResult = { ok: boolean; detail: string; [k: string]: unknown };

const WISPR_TOOLS = {
  wispr: "mcp__claude_ai_Wispr_Flow__search_meetings",
  calendar: "mcp__claude_ai_Wispr_Flow__list_upcoming_meetings",
} as const;

const resultText = (out: any) => String(out?.result ?? "");

async function checkClaude(): Promise<SetupResult> {
  try {
    const out = await runClaude({ prompt: "Reply with the single word ok.", model: "haiku", timeoutMs: 90000 });
    return { ok: /ok/i.test(resultText(out)), installed: true, detail: "Claude Code is installed and logged in." };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if ((e as NodeJS.ErrnoException)?.code === "ENOENT" || /ENOENT|not found/i.test(msg)) {
      return { ok: false, installed: false, detail: "Claude Code is not installed." };
    }
    return { ok: false, installed: true, detail: /login|auth|credential|api key/i.test(msg) ? "Claude Code is installed but not logged in." : msg.slice(0, 200) };
  }
}

async function checkWispr(kind: "wispr" | "calendar"): Promise<SetupResult> {
  const tool = WISPR_TOOLS[kind];
  const prompt =
    kind === "wispr"
      ? `Call ${tool} with {"limit": 1}. Reply with exactly WISPR_OK if the tool returned a result (an empty list counts), or WISPR_FAIL if the tool is missing, not connected or returned an error.`
      : `Call ${tool} with {}. Reply with exactly CAL_OK if it returned one or more meetings, CAL_EMPTY if it worked but returned none, or CAL_NONE if the tool is missing, returned an error or says no calendar is connected.`;
  try {
    const out = await runClaude({
      prompt,
      model: "haiku",
      agent: true,
      systemPrompt: "You are a connection checker. Call the one tool you are told to, once, then answer with the exact keyword asked for and nothing else.",
      args: ["--allowedTools", tool, "--disallowedTools", "Bash,Write,Edit,WebFetch,WebSearch"],
      timeoutMs: 120000,
    });
    const text = resultText(out);
    if (kind === "wispr") {
      return /WISPR_OK/.test(text)
        ? { ok: true, detail: "Claude can read your Wispr Flow meetings." }
        : { ok: false, detail: "The Wispr Flow connector is not connected in your Claude account." };
    }
    if (/CAL_OK/.test(text)) return { ok: true, detail: "Wispr Flow can see your calendar." };
    if (/CAL_EMPTY/.test(text)) return { ok: true, detail: "Wispr Flow can see a calendar (nothing upcoming right now)." };
    return { ok: false, detail: "Wispr Flow does not see a calendar yet." };
  } catch (e) {
    return { ok: false, detail: e instanceof Error ? e.message.slice(0, 200) : String(e) };
  }
}

function open(target: string): SetupResult {
  try {
    if (target === "connectors") execFileSync("open", ["https://claude.ai/settings/connectors"]);
    else if (target === "wispr_app") execFileSync("open", ["-a", "Wispr Flow"]);
    else if (target === "claude_login") {
      // First launch of `claude` asks you to log in; Terminal keeps the window open for you.
      execFileSync("osascript", ["-e", 'tell application "Terminal" to activate', "-e", 'tell application "Terminal" to do script "claude"']);
    } else return { ok: false, detail: `Unknown target ${target}` };
    return { ok: true, detail: "Opened." };
  } catch (e) {
    return { ok: false, detail: e instanceof Error ? e.message.slice(0, 200) : String(e) };
  }
}

function saveProfile(b: { reviewEmail?: string; senderGmail?: string }): SetupResult {
  const dir = join(REPO_ROOT, ".run");
  mkdirSync(dir, { recursive: true });
  const clean = (v?: string) => (typeof v === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim()) ? v.trim() : "");
  writeFileSync(join(dir, "owner.json"), JSON.stringify({ reviewEmail: clean(b.reviewEmail), senderGmail: clean(b.senderGmail) }, null, 2), { mode: 0o600 });
  return { ok: true, detail: "Saved." };
}

const LAUNCHD_LABELS = ["ai.meeting-crm.auto.tick", "ai.meeting-crm.auto.tick"];

function launchdStatus(): SetupResult {
  if (process.platform !== "darwin") return { ok: false, detail: "Automatic sync uses launchd (macOS only). Use cron elsewhere." };
  const uid = process.getuid?.() ?? 501;
  for (const label of LAUNCHD_LABELS) {
    try {
      execFileSync("launchctl", ["print", `gui/${uid}/${label}`], { stdio: "ignore" });
      return { ok: true, detail: "Automatic sync is on." };
    } catch {
      /* try the next label */
    }
  }
  return { ok: false, detail: "Automatic sync is off." };
}

function launchdInstall(): Promise<SetupResult> {
  return new Promise((resolve) => {
    execFile("npm", ["run", "auto:install"], { cwd: REPO_ROOT, timeout: 60000 }, (err, _out, stderr) => {
      resolve(err ? { ok: false, detail: String(stderr || err.message).slice(0, 200) } : launchdStatus());
    });
  });
}

function clearDemo(): Promise<SetupResult> {
  return new Promise((resolve) => {
    execFile(process.execPath, ["--experimental-strip-types", "--no-warnings", "scripts/seed/load.ts", "--empty"], { cwd: REPO_ROOT, timeout: 120000 }, (err, out, stderr) => {
      resolve(err ? { ok: false, detail: String(stderr || err.message).split("\n").find((l) => /Refusing|Error/.test(l))?.slice(0, 200) ?? "Could not clear the demo data." } : { ok: true, detail: String(out).trim() });
    });
  });
}

export async function runSetupStep(body: Record<string, unknown>): Promise<SetupResult> {
  switch (body.step) {
    case "claude":
      return checkClaude();
    case "wispr":
    case "calendar":
      return checkWispr(body.step);
    case "open":
      return open(String(body.target ?? ""));
    case "save_profile":
      return saveProfile(body as { reviewEmail?: string; senderGmail?: string });
    case "clear_demo":
      return clearDemo();
    case "uninstall":
      return startUninstall(REPO_ROOT, body.confirm);
    case "launchd_status":
      return launchdStatus();
    case "launchd_install":
      return launchdInstall();
    default:
      return { ok: false, detail: `Unknown step ${String(body.step)}` };
  }
}
