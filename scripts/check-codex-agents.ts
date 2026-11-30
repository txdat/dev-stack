// Checks the Codex agent links README.md's install step makes: each role in the build's
// dist/dev-codex/codex/agents/ needs a symlink of its own name in Codex's agents directory
// ($CODEX_HOME/agents, else ~/.codex/agents) that resolves to it. A dev-*.toml link there into
// that directory that no built role backs is stale. Reports each problem with the command that
// fixes it; changes nothing. Exits 1 on a problem or a missing build.
// Usage: node scripts/check-codex-agents.ts

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fs.realpathSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."));
const ROLES = path.join(ROOT, "dist/dev-codex/codex/agents");

const realOrUndefined = (p: string): string | undefined => {
  try {
    return fs.realpathSync(p);
  } catch {
    return undefined;
  }
};

/** A path quoted for the shell, so a printed fix command survives spaces. */
const q = (p: string): string => `'${p.replace(/'/g, "'\\''")}'`;

const main = (): number => {
  const home = path.resolve(process.env["CODEX_HOME"] || path.join(os.homedir(), ".codex"));
  const agents = path.join(home, "agents");
  if (!fs.existsSync(ROLES)) {
    process.stderr.write(`check-codex-agents: no build at ${ROLES}; run npm run build:codex\n`);
    return 1;
  }
  const roles = fs
    .readdirSync(ROLES)
    .filter((n) => n.endsWith(".toml"))
    .sort();
  const problems: string[] = [];
  if (!fs.existsSync(agents))
    problems.push(`no agents directory: ${agents}\n  mkdir -p ${q(agents)}`);
  for (const role of roles) {
    const link = path.join(agents, role);
    const target = path.join(ROLES, role);
    let stat: fs.Stats | undefined;
    try {
      stat = fs.lstatSync(link);
    } catch {}
    if (stat === undefined) problems.push(`missing: ${link}\n  ln -s ${q(target)} ${q(link)}`);
    else if (!stat.isSymbolicLink())
      problems.push(`not a symlink (a stale copy): ${link}\n  ln -sf ${q(target)} ${q(link)}`);
    else if (realOrUndefined(link) !== fs.realpathSync(target))
      problems.push(
        `points elsewhere: ${link} -> ${fs.readlinkSync(link)}\n  ln -sf ${q(target)} ${q(link)}`,
      );
  }
  let present: string[] = [];
  try {
    present = fs.readdirSync(agents);
  } catch {}
  for (const name of present.filter((n) => /^dev-.*\.toml$/.test(n) && !roles.includes(n)).sort()) {
    const link = path.join(agents, name);
    // Only a link into this build is ours to remove; the user's own files and links stay.
    if (!fs.lstatSync(link).isSymbolicLink()) continue;
    const to = path.resolve(realOrUndefined(agents) ?? agents, fs.readlinkSync(link));
    // The parent resolves even when the stale role file is gone; ROLES is resolved from ROOT.
    if (realOrUndefined(path.dirname(to)) === realOrUndefined(ROLES))
      problems.push(`stale, no built role: ${link}\n  rm ${q(link)}`);
  }
  if (problems.length > 0) {
    process.stdout.write(`${problems.join("\n")}\n`);
    return 1;
  }
  process.stdout.write(`OK: ${roles.length} roles linked in ${agents}\n`);
  return 0;
};

process.exitCode = main();
