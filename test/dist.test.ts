// The built plugin (scripts/build.ts): built into /tmp, it is self-contained JavaScript whose
// manifests, rule and skill links, and CLI paths resolve, and whose record guard trusts its own
// .js CLIs.

import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { exec, NODE, PLUGIN, RUN, tmp } from "./helpers.ts";

const ROOT = path.resolve(PLUGIN, "../..");
const OUT = path.join(tmp("dev-dist-test"), "dev");
const built = exec([...NODE, path.join(ROOT, "scripts/build.ts"), "--out", OUT]);

const files = (dir: string): string[] =>
  fs
    .readdirSync(dir, { recursive: true, encoding: "utf8" })
    .map((f) => path.join(dir, f))
    .filter((f) => fs.statSync(f).isFile());

test("the build replaces only an earlier build or an empty directory outside the checkout", () => {
  const build = (out: string) =>
    exec([...NODE, path.join(ROOT, "scripts/build.ts"), "--out", out], { cwd: ROOT });
  const other = tmp("dev-dist-other");
  fs.writeFileSync(path.join(other, "keep"), "");
  // A plugin of the same shape without the build's marker is not an earlier build.
  const lookalike = tmp("dev-dist-lookalike");
  for (const f of [".claude-plugin/plugin.json", "hooks/register.js"]) {
    fs.mkdirSync(path.dirname(path.join(lookalike, f)), { recursive: true });
    fs.writeFileSync(path.join(lookalike, f), "");
  }
  const file = path.join(other, "keep");
  const outs = [ROOT, path.dirname(ROOT), path.join(ROOT, "plugins"), "test", other, lookalike];
  for (const out of [...outs, file]) {
    const r = build(out);
    assert.equal(r.code, 2, `${out}: ${r.all}`);
    assert.match(r.err, /refusing to replace/, out);
  }
  assert.ok(fs.existsSync(path.join(other, "keep")));
  assert.ok(fs.existsSync(path.join(ROOT, "test/dist.test.ts")));
  const again = build(OUT);
  assert.equal(again.code, 0, again.all);
  // On a fresh clone dist/ does not exist yet: missing parents are created.
  const fresh = path.join(tmp("dev-dist-fresh"), "missing/dev");
  const first = build(fresh);
  assert.equal(first.code, 0, first.all);
  assert.ok(fs.existsSync(path.join(fresh, "hooks/register.js")));
  assert.deepEqual(
    fs.readdirSync(path.dirname(OUT)).filter((f) => f.includes(".build-")),
    [],
  );
});

test("the build emits JavaScript and copies the plugin's files", () => {
  assert.equal(built.code, 0, built.all);
  const all = files(OUT).map((f) => path.relative(OUT, f));
  assert.deepEqual(
    all.filter((f) => f.endsWith(".ts")),
    [],
  );
  assert.ok(
    !all.includes("rules/delegation-agy.md"),
    "dist/dev excludes Antigravity-only delegation-agy.md",
  );
  assert.ok(
    !all.includes("rules/delegation-codex.md"),
    "dist/dev excludes Codex-only delegation-codex.md",
  );
  assert.ok(all.includes("rules/delegation-pi.md"), "dist/dev keeps the Pi delegation rule");
  assert.ok(
    all.includes("rules/delegation-opencode.md"),
    "dist/dev keeps the OpenCode delegation rule",
  );
  assert.ok(all.includes("rules/delegation-dsh.md"), "dist/dev keeps the DSH delegation rule");
  for (const want of [
    ".claude-plugin/plugin.json",
    "hooks/hooks.json",
    "hooks/register.js",
    "pi/dev.js",
    "dsh/index.js",
    "opencode/index.js",
    "opencode/package.json",
    "bin/hook.js",
    "rules/CORE.md",
    "skills/run-stack/SKILL.md",
    "agents/planner.md",
    "agents/plan-reviewer.md",
    "agents/code-reviewer.md",
  ])
    assert.ok(all.includes(want), want);
  for (const f of all.filter((f) => f.endsWith(".js"))) {
    const text = fs.readFileSync(path.join(OUT, f), "utf8");
    assert.doesNotMatch(
      text,
      /(from|import)\s*\(?\s*"\.{1,2}\/[^"]*\.ts"/,
      `${f} imports a .ts module`,
    );
  }
});

// Pi passes the extension its API, and types/pi.d.ts declares it, so the Pi SDK is not a
// dependency. tsc keeps a value import, which would load the whole SDK on every Pi start.
test("the build imports nothing from the Pi SDK, and the package does not depend on it", () => {
  assert.equal(built.code, 0, built.all);
  const js = files(OUT).filter((f) => f.endsWith(".js"));
  assert.ok(js.includes(path.join(OUT, "pi/dev.js")));
  for (const f of js)
    assert.doesNotMatch(
      fs.readFileSync(f, "utf8"),
      /(from|import)\s*\(?\s*["']@earendil-works\//,
      `${path.relative(OUT, f)} imports the Pi SDK`,
    );
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  for (const field of ["dependencies", "devDependencies", "peerDependencies"])
    assert.deepEqual(
      Object.keys(pkg[field] ?? {}).filter((name) => name.startsWith("@earendil-works/")),
      [],
      `package.json ${field}`,
    );
});

test("the manifests point at the built plugin", () => {
  const hooks = JSON.parse(fs.readFileSync(path.join(OUT, "hooks/hooks.json"), "utf8"));
  for (const m of hooks.modules as string[])
    assert.ok(fs.existsSync(path.join(OUT, "hooks", m)), m);
  const market = JSON.parse(
    fs.readFileSync(path.join(ROOT, ".claude-plugin/marketplace.json"), "utf8"),
  );
  assert.deepEqual(
    market.plugins.map((p: { name: string; source: string }) => [p.name, p.source]),
    [
      ["dev", "./dist/dev"],
      ["typescript-lsp", "./plugins/typescript-lsp"],
    ],
  );
  const lsp = JSON.parse(
    fs.readFileSync(path.join(ROOT, "plugins/typescript-lsp/.claude-plugin/plugin.json"), "utf8"),
  );
  assert.equal(lsp.name, "typescript-lsp");
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  for (const entry of [...pkg.pi.extensions, ...pkg.pi.skills] as string[]) {
    assert.ok(entry.startsWith("./dist/dev/"), entry);
    assert.ok(fs.existsSync(path.join(OUT, entry.slice("./dist/dev/".length))), entry);
  }
  // The DSH bundle manifest points at its patch and at the Host plugin the build emits.
  assert.equal(pkg.dsh.bundle.patch, "./cordis.patch.yml");
  assert.ok(fs.existsSync(path.join(ROOT, pkg.dsh.bundle.patch)), pkg.dsh.bundle.patch);
  const dshEntry = pkg.exports["."] as string;
  assert.ok(dshEntry.startsWith("./dist/dev/"), dshEntry);
  assert.ok(fs.existsSync(path.join(OUT, dshEntry.slice("./dist/dev/".length))), dshEntry);
});

const headingSlug = (raw: string): string =>
  raw
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[`*]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9 _-]+/g, "")
    .replace(/ /g, "-");

const stripFences = (text: string): string => {
  const out: string[] = [];
  let fence = "";
  for (const line of text.split(/\r?\n/)) {
    const m = /^(`{3,}|~{3,})/.exec(line);
    if (m) {
      const mark = m[1] ?? "";
      if (fence === "") fence = mark;
      else if (
        mark[0] === fence[0] &&
        mark.length >= fence.length &&
        line.slice(mark.length).trim() === ""
      )
        fence = "";
      continue;
    }
    if (fence === "") out.push(line);
  }
  return out.join("\n");
};

const headingsOf = (file: string, cache: Map<string, Set<string>>): Set<string> => {
  const cached = cache.get(file);
  if (cached) return cached;
  const anchors = new Set<string>();
  const seen = new Map<string, number>();
  for (const line of stripFences(fs.readFileSync(file, "utf8")).split("\n")) {
    const m = /^#{1,6}[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/.exec(line);
    if (!m) continue;
    const base = headingSlug(m[1] ?? "");
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    anchors.add(count === 0 ? base : `${base}-${count}`);
  }
  cache.set(file, anchors);
  return anchors;
};

const brokenReferences = (root: string, coreDir: string): string[] => {
  const problems: string[] = [];
  const headingCache = new Map<string, Set<string>>();
  for (const f of files(root).filter((f) => f.endsWith(".md"))) {
    const text = stripFences(fs.readFileSync(f, "utf8"));
    for (const [, rawTarget = "", rawAnchor = ""] of text.matchAll(
      /\]\(([^)#\s]*)(?:#([^)\s]*))?\)/g,
    )) {
      if (rawTarget === "" && rawAnchor === "") continue;
      if (/^[a-z]+:/.test(rawTarget)) continue;
      const to = rawTarget === "" ? f : path.resolve(path.dirname(f), rawTarget);
      if (!to.startsWith(`${root}/`)) {
        problems.push(`${f}: ${rawTarget} leaves the plugin`);
        continue;
      }
      if (!fs.existsSync(to)) {
        problems.push(`${f}: ${rawTarget} does not exist`);
        continue;
      }
      if (rawAnchor !== "" && fs.statSync(to).isFile()) {
        if (!headingsOf(to, headingCache).has(rawAnchor))
          problems.push(`${f}: ${rawTarget}#${rawAnchor} matches no heading`);
      }
    }
    for (const [cli] of text.matchAll(/\$DEV_LIB\/bin\/[a-z-]+\.[a-z]+/g))
      if (!fs.existsSync(path.join(root, cli.slice("$DEV_LIB/".length))))
        problems.push(`${f}: ${cli} does not exist`);
  }
  for (const f of files(coreDir).filter((f) => f.endsWith(".ts"))) {
    const text = fs.readFileSync(f, "utf8");
    for (const [, target = "", anchor = ""] of text.matchAll(
      /((?:rules|skills|agents)\/[A-Za-z0-9_./-]+\.md)(?:#([A-Za-z0-9-]+))?/g,
    )) {
      const to = path.join(root, target);
      if (!fs.existsSync(to)) {
        problems.push(`${f}: ${target} does not exist`);
        continue;
      }
      if (anchor !== "" && !headingsOf(to, headingCache).has(anchor))
        problems.push(`${f}: ${target}#${anchor} matches no heading`);
    }
  }
  return problems;
};

test("the rules' and skills' links, anchors, and CLI paths resolve in the built plugin", () => {
  assert.deepEqual(brokenReferences(OUT, path.join(PLUGIN, "core")), []);

  for (const [script, slug] of [
    ["scripts/build-agy.ts", "dev-agy"],
    ["scripts/build-codex.ts", "dev-codex"],
  ] as const) {
    const out = path.join(tmp(`dev-dist-${slug}`), slug);
    const r = exec([...NODE, path.join(ROOT, script), "--out", out]);
    assert.equal(r.code, 0, r.all);
    assert.deepEqual(brokenReferences(out, path.join(PLUGIN, "core")), [], slug);
  }

  const fakeRoot = tmp("dev-dist-anchors-root");
  const fakeCore = tmp("dev-dist-anchors-core");
  fs.mkdirSync(path.join(fakeRoot, "rules"), { recursive: true });
  fs.writeFileSync(
    path.join(fakeRoot, "rules/a.md"),
    [
      "# Title (`x`)",
      "## Dup",
      "## Dup",
      "```markdown",
      "## Fenced Only",
      "```",
      "[ok](#dup)",
      "[ok2](#dup-1)",
      "[bad-self](#missing)",
      "[bad-fence](#fenced-only)",
      "",
    ].join("\n"),
  );
  fs.writeFileSync(path.join(fakeRoot, "rules/b.md"), "[good](a.md#title-x)\n[bad](a.md#nope)\n");
  fs.writeFileSync(
    path.join(fakeCore, "msg.ts"),
    'const ok = "(rules/a.md#title-x)";\nconst bad = "(rules/a.md#missing)";\nconst badFile = "(rules/none.md#x)";\n',
  );
  const found = brokenReferences(fakeRoot, fakeCore);
  assert.equal(found.length, 5, JSON.stringify(found));
  assert.ok(found.some((e) => e.includes("#missing") && e.includes("a.md")));
  assert.ok(found.some((e) => e.includes("#fenced-only")));
  assert.ok(found.some((e) => e.includes("a.md#nope")));
  assert.ok(found.some((e) => e.includes("msg.ts: rules/a.md#missing")));
  assert.ok(found.some((e) => e.includes("msg.ts: rules/none.md does not exist")));
});

test("the built hook guards the user's commands and trusts its own .js CLIs", () => {
  const cwd = tmp("dev-dist-cwd");
  const plans = `${cwd}/docs/plans/1_dist`;
  const hook = (command: string) => {
    const r = exec([...NODE, path.join(OUT, "bin/hook.js")], {
      cwd,
      input: JSON.stringify({
        hook_event_name: "PreToolUse",
        tool_name: "Bash",
        tool_input: { command },
      }),
    });
    assert.equal(r.code, 0, r.all);
    return r.out.trim() === "" ? "" : JSON.parse(r.out).hookSpecificOutput.permissionDecision;
  };
  assert.equal(hook(`${RUN} '${OUT}/bin/dev-stack.js' resume ${plans}/pr1.spec.md`), "deny");
  assert.equal(
    hook(`${RUN} '${OUT}/bin/dev-stack.js' next ${plans}/pr1.spec.md; cat ${plans}/log`),
    "",
  );
  const fake = tmp("dev-dist-fake");
  assert.equal(hook(`node ${fake}/dev-stack.js ${plans}/log`), "deny");
});

test("the built Pi extension loads", async () => {
  // Pi's package resolves from the checkout's node_modules, as dist/dev's does.
  fs.symlinkSync(path.join(ROOT, "node_modules"), path.join(path.dirname(OUT), "node_modules"));
  const mod = await import(pathToFileURL(path.join(OUT, "pi/dev.js")).href);
  assert.equal(typeof mod.default, "function");
});

test("the built DSH Host plugin loads", async () => {
  const mod = await import(pathToFileURL(path.join(OUT, "dsh/index.js")).href);
  assert.equal(typeof mod.apply, "function");
  assert.ok(Array.isArray(mod.inject), "the plugin declares no inject list");
  for (const service of ["commands", "skills", "systemPrompt", "tools", "workingDirectory"])
    assert.ok(mod.inject.includes(service), `inject lacks ${service}`);
});

test("the built OpenCode plugin loads", async () => {
  const mod = await import(pathToFileURL(path.join(OUT, "opencode/index.js")).href);
  assert.equal(mod.default.id, "dev-stack");
  assert.equal(typeof mod.default.setup, "function");
});
