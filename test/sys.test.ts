// core/sys.ts's run(): how a command that cannot start, is killed, or fails reads to its caller;
// replaceBytes(): one rename that keeps the file's mode.

import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import { test } from "node:test";
import { replaceBytes, run } from "../plugins/dev/core/sys.ts";

test("run: exit codes of a command that cannot start, is killed, or fails", () => {
  const missing = run(["dev-test-no-such-command"], { env: {} });
  assert.equal(missing.code, 127);
  assert.match(missing.stderr, /ENOENT/);
  assert.equal(run(["sh", "-c", "kill -9 $$"], { env: {} }).code, 137, "128 + SIGKILL");
  assert.equal(run(["sh", "-c", "kill -15 $$"], { env: {} }).code, 143, "128 + SIGTERM");
  const failed = run(["sh", "-c", "echo out; echo err >&2; exit 3"], { env: {} });
  assert.deepEqual(failed, { code: 3, stdout: "out\n", stderr: "err\n" });
});

test("run: the child gets the caller's env over this process's", () => {
  process.env["DEV_TEST_KEPT"] = "kept";
  process.env["DEV_TEST_UNSET"] = "set";
  try {
    const ran = run(
      [
        "sh",
        "-c",
        'printf "%s|%s|" "$DEV_TEST_KEPT" "$DEV_TEST_NEW"; printenv DEV_TEST_UNSET || printf unset',
      ],
      {
        env: { DEV_TEST_NEW: "new", DEV_TEST_UNSET: undefined },
      },
    );
    assert.equal(ran.stdout, "kept|new|unset");
  } finally {
    delete process.env["DEV_TEST_KEPT"];
    delete process.env["DEV_TEST_UNSET"];
  }
});

test("replaceBytes: keeps the mode, follows no link, and leaves the file on failure", () => {
  const dir = fs.mkdtempSync(`${os.tmpdir()}/dev-sys-`);
  try {
    const f = `${dir}/f`;
    fs.writeFileSync(f, "old");
    fs.chmodSync(f, 0o640);
    replaceBytes(f, "new\xe9");
    assert.deepEqual(fs.readFileSync(f), Buffer.from("new\xe9", "latin1"), "bytes, not UTF-8");
    assert.equal(fs.statSync(f).mode & 0o777, 0o640);

    replaceBytes(`${dir}/fresh`, "x");
    assert.equal(fs.statSync(`${dir}/fresh`).mode & 0o777, 0o600);

    // A symlink at the path is replaced by the file, with its target's mode; the target is kept.
    fs.symlinkSync(f, `${dir}/link`);
    replaceBytes(`${dir}/link`, "via link");
    assert.ok(!fs.lstatSync(`${dir}/link`).isSymbolicLink());
    assert.equal(fs.statSync(`${dir}/link`).mode & 0o777, 0o640);
    assert.deepEqual(fs.readFileSync(f), Buffer.from("new\xe9", "latin1"));

    // A directory at the path cannot be renamed over; it stays, with no temp file beside it.
    fs.mkdirSync(`${dir}/d`);
    assert.throws(() => replaceBytes(`${dir}/d`, "x"));
    assert.ok(fs.statSync(`${dir}/d`).isDirectory());
    assert.deepEqual(fs.readdirSync(dir).sort(), ["d", "f", "fresh", "link"]);

    // An EEXIST collision on the temp file leaves the existing temp file untouched.
    const realRandom = Math.random;
    Math.random = () => 0.123456789;
    try {
      const collide = `${dir}/collide`;
      const tmpName = `${collide}.${process.pid}.${Math.random().toString(36).slice(2, 8)}`;
      fs.writeFileSync(tmpName, "other-writer");
      assert.throws(() => replaceBytes(collide, "mine"));
      assert.equal(fs.readFileSync(tmpName, "utf8"), "other-writer");
    } finally {
      Math.random = realRandom;
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("run: a command past its timeout is stopped and exits 124", () => {
  const started = Date.now();
  const r = run(["sleep", "5"], { env: {}, timeout: 200 });
  assert.equal(r.code, 124);
  assert.ok(Date.now() - started < 4000, "stopped before the command's own end");
  assert.equal(run(["true"], { env: {}, timeout: 5000 }).code, 0);
});

test("run: a timeout ends the command's children too, and SIGKILL follows a trapped SIGTERM", () => {
  // A grandchild holding the output pipe would keep spawnSync waiting past the deadline.
  let started = Date.now();
  let r = run(["bash", "-c", "sleep 30 & sleep 30; wait"], { env: {}, timeout: 300 });
  assert.equal(r.code, 124);
  assert.ok(
    Date.now() - started < 4000,
    `grandchild outlived the deadline: ${Date.now() - started}ms`,
  );
  // A command that ignores SIGTERM ends at SIGKILL after the grace.
  started = Date.now();
  r = run(["bash", "-c", "trap '' TERM; sleep 30 & wait; sleep 30"], { env: {}, timeout: 300 });
  assert.equal(r.code, 124);
  assert.ok(Date.now() - started < 12_000, `SIGKILL never came: ${Date.now() - started}ms`);
  // A command that ends first returns its own status and output, without waiting for the watcher.
  started = Date.now();
  r = run(["bash", "-c", "echo out; exit 3"], { env: {}, timeout: 30_000 });
  assert.deepEqual([r.code, r.stdout], [3, "out\n"]);
  assert.ok(Date.now() - started < 3000, "the watcher held the call open");
});
