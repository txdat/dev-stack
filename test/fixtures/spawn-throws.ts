// Preloaded with `node --import` by adapter-crash.test.ts: every child process the hook starts
// throws, so each check that calls Git fails inside the real hook process.
import cp from "node:child_process";
import { syncBuiltinESMExports } from "node:module";

cp.spawnSync = (() => {
  throw new Error("boom");
}) as typeof cp.spawnSync;
syncBuiltinESMExports();
