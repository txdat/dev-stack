// The views of dev-stack next (stack.ts): `--tab` prints its rows tab-separated, `--tree` as a
// tree, and `--md` as a Markdown table, the last two with a symbol per status. Every view cuts
// only the plan-path prefix all its rows share, so a plan keeps every part that tells it apart.

import { b } from "./bytes.ts";

const STATUS: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries({
    planning: "○",
    "needs-changes": "◑",
    ready: "●",
    approved: "◇",
    "auto-approved": "◆",
    implemented: "□",
    reviewed: "■",
    published: "★",
  }).map(([k, v]) => [k, b(v)]),
);
const MARK: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries({
    "review-feature": "▸",
    "execute-feature": "▸",
    "review-code": "▸",
    "create-pr": "▸",
    "merge-forward": "⇄",
    revise: "✎",
    repair: "✎",
    "wait-user": "⚑",
    "wait-parent": "⧗",
    blocked: "✗",
    stopped: "⊘",
    done: "✓",
  }).map(([k, v]) => [k, b(v)]),
);

const marked = (v: string, map: Readonly<Record<string, string>>): string =>
  v === "-" || v === "" ? v : `${Object.hasOwn(map, v) ? map[v] : b("?")} ${v}`;

/**
 * The directory prefix every plan in rows shares, ending at a `/`, within pre. "" when a plan
 * lies outside pre, so no view cuts a prefix the rows do not all share.
 */
const sharedPrefix = (rows: readonly string[], pre: string): string => {
  const dirs = rows.map((r) => {
    const plan = r.split("\t")[0] ?? "";
    return plan.slice(0, plan.lastIndexOf("/") + 1);
  });
  if (dirs.length === 0 || dirs.some((d) => !d.startsWith(pre))) return "";
  let cut = dirs[0] ?? "";
  for (const d of dirs.slice(1)) {
    let i = 0;
    while (i < cut.length && i < d.length && cut[i] === d[i]) i++;
    const common = cut.slice(0, i);
    cut = common.slice(0, common.lastIndexOf("/") + 1);
    if (cut === "") break;
  }
  return cut;
};

/** Cuts the shared prefix cut from every plan path in text, and a following pr<N>'s `.spec.md`. */
const short = (text: string, cut: string): string => {
  if (cut === "") return text;
  let s = text;
  let out = "";
  for (let at = s.indexOf(cut); at >= 0; at = s.indexOf(cut)) {
    out += s.slice(0, at);
    s = s.slice(at + cut.length);
    const m = /^((?:[A-Za-z0-9._-]+\/)*pr[0-9]+)\.spec\.md/.exec(s);
    if (m) s = m[1] + s.slice(m[0].length);
  }
  return out + s;
};

/** TSV rows from next, with only the prefix every plan shares cut from each plan path. */
export const tabView = (rows: readonly string[], pre: string): string => {
  const cut = sharedPrefix(rows, pre);
  return rows
    .map(
      (r) =>
        `${r
          .split("\t")
          .map((x) => short(x, cut))
          .join("\t")}\n`,
    )
    .join("");
};

/** TSV rows from next as a Markdown table, with "|" escaped and the shared prefix cut. */
export const mdView = (rows: readonly string[], pre: string): string => {
  const cut = sharedPrefix(rows, pre);
  let out = "| plan | status | parent | action | reason |\n|---|---|---|---|---|\n";
  for (const row of rows) {
    const f = row.split("\t").map((x) => short(x, cut).replace(/\|/g, "\\|"));
    out += `| ${f[0] ?? ""} | ${marked(f[1] ?? "", STATUS)} | ${f[2] ?? ""} | ${marked(f[3] ?? "", MARK)} | ${f[4] ?? ""} |\n`;
  }
  return out;
};

/** TSV rows from next, root first and parents before children, as a tree. */
export const treeView = (rows: readonly string[], pre: string): string => {
  const cut = sharedPrefix(rows, pre);
  const at = new Map<string, number>();
  const kids = new Map<number | undefined, number[]>();
  const line: string[] = [];
  rows.forEach((row, i) => {
    const f = row.split("\t").map((x) => short(x, cut));
    const [plan = "", status = "", parent = "", action = "", reason = ""] = f;
    at.set(plan, i);
    if (i > 0) {
      const p = at.get(parent);
      kids.set(p, [...(kids.get(p) ?? []), i]);
    }
    line[i] =
      `${plan} ${marked(status, STATUS)}  ${marked(action, MARK)}${reason === "-" ? "" : ` ${b("—")} ${reason}`}`;
  });
  let out = "";
  const show = (i: number, lead: string, branch: string, below: string): void => {
    out += `${lead}${branch}${line[i]}\n`;
    const ks = kids.get(i) ?? [];
    ks.forEach((k, j) => {
      const last = j === ks.length - 1;
      show(k, below, last ? b("└─ ") : b("├─ "), below + (last ? "   " : b("│  ")));
    });
  };
  if (rows.length > 0) show(0, "", "", "");
  return out;
};
