import assert from "node:assert/strict";
import * as fs from "node:fs";
import { test } from "node:test";
import { devCheck } from "../plugins/dev/core/check.ts";
import { git, repo, run, tmp, write } from "./helpers.ts";

const setup = (files: Record<string, string>) => {
  const dir = repo(`${tmp("dev-rules-test")}/r`);
  for (const [f, t] of Object.entries(files)) write(`${dir}/${f}`, t);
  git(dir, "add", ".");
  git(dir, "commit", "-qm", "files");
  const rules = (...argv: string[]) => run(devCheck, ["rules", ...argv], { cwd: dir });
  const lines = (at: RegExp, ...paths: string[]) => {
    const r = rules(...paths);
    assert.equal(r.code, 0, r.all);
    return r.out.split("\n").filter((l) => at.test(l));
  };
  return {
    dir,
    rules,
    warns: (...paths: string[]) => lines(/^warn /, ...paths),
    scopes: (...paths: string[]) => lines(/^scope /, ...paths).map((l) => l.split(" | ")[0]),
    refs: (...paths: string[]) =>
      lines(/^ {2}ref /, ...paths).map((l) => (l.split(" | ")[0] as string).slice(6)),
  };
};

test("rules: scopes from the root to the nearest, none without instruction files", () => {
  const { dir, rules, scopes } = setup({
    "AGENTS.md": "- a\n",
    "api/CLAUDE.md": "- b\n",
    "api/src/AGENTS.md": "- c\n",
    "web/AGENTS.md": "- d\n",
  });
  assert.deepEqual(scopes("api/src/x/new.ts"), ["scope .", "scope api", "scope api/src"]);
  assert.deepEqual(scopes(`${dir}/web/x.ts`), ["scope .", "scope web"]);
  // A directory stands for every file under it, and has its own scope without any.
  assert.deepEqual(scopes("api"), ["scope .", "scope api", "scope api/src"]);
  fs.mkdirSync(`${dir}/web/gen`);
  assert.deepEqual(scopes("web/gen"), ["scope .", "scope web"]);
  assert.equal(scopes(".").length, 4);
  for (const argv of [["../x"], ["--cwd", "gone", "a"]]) assert.equal(rules(...argv).code, 1);
  for (const argv of [[], ["--dir", "x", "a"], ["a", "--cwd"]])
    assert.equal(rules(...argv).code, 2);

  const none = setup({ "src/a.ts": "a\n" }).rules("src/a.ts");
  assert.equal(none.code, 0);
  assert.equal(none.out, "no project rules apply\n");
});

test("rules: the output names each scope's files, and where each file is mentioned", () => {
  const { rules } = setup({
    "api/AGENTS.md": "- a\n- read conv.md\n",
    "api/CLAUDE.md": "@conv.md and conv.md, then ../z.md\n",
    "api/conv.md": "c\n",
    "z.md": "z\n",
  });
  assert.equal(
    rules("api/x.ts").out,
    `scope api | applies to api/** | api/AGENTS.md, api/CLAUDE.md
  ref api/conv.md | mentioned at api/AGENTS.md:2, api/CLAUDE.md:1
  ref z.md | mentioned at api/CLAUDE.md:1
`,
  );
});

test("rules: mentions, release logs, placeholders, and broken paths", () => {
  const { refs, warns } = setup({
    "AGENTS.md": "- root\n",
    "api/AGENTS.md": [
      "[link](../conv/link.md#part) @../conv/import.md `conv/tick.md` and conv/bare.md",
      "`/conv/slash.md` **conv/bold.md** `conv/<stack>.md` <role>/SKILL.md https://x.test/conv/url.md",
      "VERSION.md versions.MD ../CHANGELOG.md CHANGELOG-ai.md version-management.md conv/UP.MD",
      "@../../conv/deep.md conv/gone.md ../AGENTS.md AGENTS.md __VERSION.md__ _AGENTS.md_",
      "```",
      "conv/fenced.md",
      "```",
      "",
    ].join("\n"),
    ...Object.fromEntries(
      ["link", "import", "tick", "bare", "slash", "bold", "url", "deep", "fenced"].map((n) => [
        `conv/${n}.md`,
        "x\n",
      ]),
    ),
    "conv/UP.MD": "x\n",
    "api/VERSION.md": "1\n",
    "api/versions.MD": "1\n",
    "CHANGELOG.md": "1\n",
    "api/CHANGELOG-ai.md": "1\n",
    "api/version-management.md": "bump\n",
  });
  assert.deepEqual(refs("api/x.ts"), [
    "api/version-management.md",
    "conv/UP.MD",
    "conv/bare.md",
    "conv/bold.md",
    "conv/deep.md",
    "conv/import.md",
    "conv/link.md",
    "conv/slash.md",
    "conv/tick.md",
  ]);
  assert.deepEqual(warns("api/x.ts"), [
    "warn api/AGENTS.md:4: @../../conv/deep.md does not resolve from its directory; read as conv/deep.md",
    "warn api/AGENTS.md:4: conv/gone.md names no file",
  ]);
});

test("rules: a mentioned instruction file is a ref unless it covers the scope already", () => {
  const { refs, scopes } = setup({
    "CLAUDE.md": "Rules for all code: @.github/AGENTS.md, api/AGENTS.md\n",
    ".github/AGENTS.md": "- a\n",
    "api/AGENTS.md": "- b, see ../CLAUDE.md\n",
    "src/a.ts": "a\n",
  });
  assert.deepEqual(refs("src/a.ts"), [".github/AGENTS.md", "api/AGENTS.md"]);
  assert.deepEqual(refs("api/a.ts", "src/a.ts"), [".github/AGENTS.md", "api/AGENTS.md"]);
  assert.deepEqual(scopes("api/a.ts"), ["scope .", "scope api"]);
});

test("rules: emphasised and quoted paths count, a placeholder's tail does not", () => {
  const names = [".r/a.md", "r/b.md", "r/c.md", "r/d.md", "r/e.md", "r/f.md", "r/g.md"];
  const { refs, warns } = setup({
    "AGENTS.md":
      "**.r/a.md** _r/b.md_ __r/c.md__ **./r/d.md** *@./r/e.md* >./r/f.md _r/g.md <x>/h.md **/i.md <pkg>/README.md **/README.md {a,b}/README.md\n",
    "README.md": "root\n",
    ...Object.fromEntries(names.map((n) => [n, "x\n"])),
  });
  assert.deepEqual(refs("x.ts"), names);
  assert.deepEqual(warns("x.ts"), []);
});

test("rules: code fences hide mentions, and end with their quote or list item", () => {
  const files = { "a.md": "a\n", "b.md": "b\n" };
  for (const text of [
    "```inline``` a.md\n````md\n```js\nb.md\n```\nb.md\n````\n~~~ x`y\nb.md\n~~~\n",
    "- a.md\r\n~~~sh\r\n# b.md\r\n~~~\r\n```sh\r\n# b.md\r\n```\r\n",
    "1. ```bash\n   b.md\n   ```\n\n- a.md\n",
    "1.\t```js\n\tb.md\n\t```\na.md\n",
    "> - ```\n>   b.md\n>   ```\n\n- a.md\n",
    "```md\n> ```js\n> b.md\n> ```\nb.md\n```\n- a.md\n",
  ]) {
    const { refs, warns } = setup({ ...files, "AGENTS.md": text });
    assert.deepEqual(refs("x.ts"), ["a.md"], text);
    assert.deepEqual(warns("x.ts"), [], text);
  }
  for (const text of [
    "> ```js\n> b.md\n\n- a.md\n",
    "- ```js\n  b.md\n\na.md\n",
    "a.md\n```\nb.md\n",
  ]) {
    const { refs, warns } = setup({ ...files, "AGENTS.md": text });
    assert.deepEqual(refs("x.ts"), ["a.md"], text);
    assert.match(warns("x.ts").join("\n"), /^warn AGENTS\.md:[12]: code fence never closes/);
  }
});

test("rules: reads the checkout as it is, uncommitted files included, ignored ones not", () => {
  const { dir, rules, scopes, refs } = setup({ "AGENTS.md": "conv.md\n", "src/a.ts": "a\n" });
  assert.deepEqual(refs("src/a.ts"), []);
  write(`${dir}/conv.md`, "- c\n");
  write(`${dir}/src/AGENTS.md`, "- s\n");
  assert.deepEqual(refs("src/a.ts"), ["conv.md"]);
  assert.deepEqual(scopes("src/a.ts"), ["scope .", "scope src"]);
  fs.appendFileSync(`${dir}/.git/info/exclude`, "/src/AGENTS.md\n");
  assert.deepEqual(scopes("src/a.ts"), ["scope ."]);

  // A link to, or a copy of, AGENTS.md adds nothing.
  fs.symlinkSync("AGENTS.md", `${dir}/CLAUDE.md`);
  assert.match(rules("src/a.ts").out, /^scope \. \| applies to \*\* \| AGENTS\.md$/m);

  const wt = `${tmp("dev-rules-wt")}/w`;
  git(dir, "worktree", "add", "-q", "-b", "x", wt);
  write(`${wt}/src/CLAUDE.md`, "- w\n");
  assert.deepEqual(scopes("--cwd", wt, "src/a.ts"), ["scope .", "scope src"]);
});

test("rules: paths outside ASCII and with spaces, and a path Git quoted", () => {
  const { rules, refs, scopes } = setup({
    "tài-liệu à/AGENTS.md": "quy-ước/mã.md và conv.md\n",
    "tài-liệu à/conv.md": "x\n",
    "quy-ước/mã.md": "- không\n",
  });
  assert.deepEqual(scopes("tài-liệu à/x.ts"), ["scope tài-liệu à"]);
  assert.deepEqual(refs("tài-liệu à/x.ts"), ["quy-ước/mã.md", "tài-liệu à/conv.md"]);
  const r = rules('"t\\303\\240i/x.ts"');
  assert.equal(r.code, 1);
  assert.match(r.err, /core\.quotePath=false/);
});

test("rules: absolute paths do not follow symlinks inside the checkout, but resolve symlinked checkout ancestors", () => {
  const { dir, rules, scopes } = setup({
    "api/AGENTS.md": "- api\n",
    "shared/AGENTS.md": "- shared\n",
    "shared/helper.ts": "export const x = 1;\n",
  });
  fs.symlinkSync("../shared/helper.ts", `${dir}/api/helper.ts`);
  fs.symlinkSync("/etc/hosts", `${dir}/api/ext.ts`);
  const linkRoot = `${tmp("dev-rules-link")}/repo-link`;
  fs.symlinkSync(dir, linkRoot);

  assert.deepEqual(scopes("api/helper.ts"), ["scope api"]);
  assert.deepEqual(scopes(`${dir}/api/helper.ts`), ["scope api"]);
  assert.deepEqual(scopes(`${linkRoot}/api/helper.ts`), ["scope api"]);
  assert.deepEqual(scopes("api/ext.ts"), ["scope api"]);
  assert.deepEqual(scopes(`${dir}/api/ext.ts`), ["scope api"]);
  assert.deepEqual(scopes(`${linkRoot}/api/ext.ts`), ["scope api"]);
  assert.equal(rules("/etc/hosts").code, 1);
});
