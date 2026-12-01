// The views of dev-stack next (stack.ts): `--tree` prints its rows as a tree and `--md` as a
// Markdown table, both with a status symbol and a mark per action.

import { b } from "./bytes.ts";

const STATUS: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries({
    planning: "⚪",
    "needs-changes": "🟠",
    ready: "🟢",
    approved: "🔷",
    "auto-approved": "🔶",
    implemented: "🟩",
    reviewed: "🟦",
    published: "🟪",
  }).map(([k, v]) => [k, b(v)]),
);
const MARK: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries({
    "review-feature": "▶️",
    "execute-feature": "▶️",
    "review-code": "▶️",
    "create-pr": "▶️",
    "merge-forward": "🔀",
    revise: "📝",
    "wait-user": "👤",
    "wait-parent": "⏳",
    blocked: "❌",
    stopped: "🛑",
    done: "✅",
  }).map(([k, v]) => [k, b(v)]),
);

const marked = (v: string, map: Readonly<Record<string, string>>): string =>
  v === "-" || v === "" ? v : `${Object.hasOwn(map, v) ? map[v] : b("❓")} ${v}`;

/** Cuts the plan paths in s, all under pre, to their pr<N>. */
const short = (text: string, pre: string): string => {
  let s = text;
  let out = "";
  for (let at = s.indexOf(pre); at >= 0; at = s.indexOf(pre)) {
    out += s.slice(0, at);
    s = s.slice(at + pre.length).replace(/^[^/]*\//, "");
    const m = /^pr[0-9]+\.spec\.md/.exec(s);
    if (m) s = s.slice(0, m[0].length - 8) + s.slice(m[0].length);
  }
  return out + s;
};

/** TSV rows from next as a Markdown table, with "|" escaped and plans shortened to pr<N>. */
export const mdView = (rows: readonly string[], pre: string): string => {
  let out = "| plan | status | parent | action | reason |\n|---|---|---|---|---|\n";
  for (const row of rows) {
    const f = row.split("\t").map((x) => short(x, pre).replace(/\|/g, "\\|"));
    out += `| ${f[0] ?? ""} | ${marked(f[1] ?? "", STATUS)} | ${f[2] ?? ""} | ${marked(f[3] ?? "", MARK)} | ${f[4] ?? ""} |\n`;
  }
  return out;
};

/** TSV rows from next, root first and parents before children, as a tree. */
export const treeView = (rows: readonly string[], pre: string): string => {
  const at = new Map<string, number>();
  const kids = new Map<number | undefined, number[]>();
  const line: string[] = [];
  rows.forEach((row, i) => {
    const f = row.split("\t").map((x) => short(x, pre));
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
