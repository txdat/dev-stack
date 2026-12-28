import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { rpc } from "../rpc.ts";
import { PACKAGE } from "./harness.ts";

test("the documented build writes a bridge that answers initialize", async (t) => {
  const manifest = join(PACKAGE, "package.json");
  // Without it npm would run the repository root's build.
  assert.ok(existsSync(manifest), "package.json");
  const { scripts } = JSON.parse(readFileSync(manifest, "utf8"));
  const agents = readFileSync(join(PACKAGE, "../../AGENTS.md"), "utf8");
  const section = agents.slice(agents.indexOf("## Commands"));
  // The package's own part, since the root's commands share these script names.
  const at = section.indexOf("plugins/claude-acp");
  assert.ok(at >= 0, "plugins/claude-acp");
  const commands = section.slice(at);
  for (const name of ["build", "typecheck", "test", "test:e2e"]) {
    assert.ok(scripts[name], name);
    assert.match(commands, new RegExp(`npm (run )?${name}(?![\\w:])`), name);
  }
  rmSync(join(PACKAGE, "dist"), { recursive: true, force: true });
  // npm would otherwise leave its compile cache in the temporary directory.
  const env = { ...process.env, NODE_DISABLE_COMPILE_CACHE: "1" };
  execFileSync("npm", ["--prefix", PACKAGE, "run", "build"], { env, stdio: "pipe" });
  const child = spawn(process.execPath, ["dist/claude-acp.js"], { cwd: PACKAGE });
  t.after(() => {
    child.kill("SIGKILL");
  });
  const client = rpc(child.stdin, child.stdout);
  child.on("close", () => client.close("the built bridge exited"));
  const { result } = await client.request("initialize", { protocolVersion: 1 });
  assert.equal(result?.["protocolVersion"], 1);
  const capabilities = result?.["agentCapabilities"] as { sessionCapabilities?: object };
  assert.ok("resume" in (capabilities.sessionCapabilities ?? {}));
});
