/**
 * DeepSeek Harness host half for APISwitch.
 *
 * The gateway is a separate loopback process so it can also serve the
 * standalone APISwitch page.  Starting it here makes Settings -> APISwitch
 * immediately usable after Harness launches; start-plugin.ps1 is idempotent
 * and returns without spawning a second gateway when one is healthy.
 */
import { spawn } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const name = "apiswitch-deepseek-harness";
const inject = [];

function apply() {
  if (process.platform !== "win32") return;
  const pluginRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
  const script = resolve(pluginRoot, "scripts", "start-plugin.ps1");
  const child = spawn("powershell.exe", [
    "-NoProfile",
    "-ExecutionPolicy", "Bypass",
    "-File", script
  ], { detached: true, windowsHide: true, stdio: "ignore" });
  child.unref();
}

export { apply, inject, name };
