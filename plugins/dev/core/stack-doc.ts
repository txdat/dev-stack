// dev-stack doc-review and doc-check (stack.ts): a runbook's or architecture document's review
// verdict and Spec check (../rules/documents.md#lifecycle).

import { type Ctx, fail, type Output } from "./cli.ts";
import { DOC_STATUSES, docHashResult, docKind, FROZEN, parseDoc, withHeader } from "./doc.ts";
import { dirname, isFile, readBytes, realpathM, replaceBytes } from "./sys.ts";

/** A runbook or architecture document's path, text, kind, and parse; fails on anything else. */
const loadDoc = (ctx: Ctx, arg: string) => {
  const path = realpathM(arg, ctx.cwd);
  const kind = docKind(path);
  if (kind === undefined)
    fail(
      `${arg} is not a runbook (docs/runbook/<issue>_<slug>/runbook.md) or an architecture document (docs/architecture/<issue>_<slug>.html).`,
    );
  const text = isFile(path) ? readBytes(path) : undefined;
  if (text === undefined) fail(`Cannot read ${path}.`);
  const doc = parseDoc(text, kind);
  if (!doc.isDoc)
    fail(`${path} has no 'Status:' and 'Spec:' header lines (rules/documents.md#lifecycle).`);
  if (doc.dupes.length > 0)
    fail(
      `${path} repeats header keys: ${doc.dupes.join("; ")}. Keep each key once (rules/documents.md#lifecycle).`,
    );
  if (!DOC_STATUSES[kind].includes(doc.status))
    fail(
      `${path} has Status '${doc.status}'; ${kind === "runbook" ? "a runbook" : "an architecture document"} takes ${DOC_STATUSES[kind].join(", ")}.`,
    );
  return { path, kind, doc };
};

/** Records a ready or needs-changes verdict on a runbook or architecture document. */
export const docReview = (ctx: Ctx, o: Output, arg: string, verdict: string): void => {
  const { path, doc } = loadDoc(ctx, arg);
  if (FROZEN.has(doc.status))
    fail(
      `${path} is '${doc.status}' and frozen; only the user returns it to draft for a change (rules/documents.md#lifecycle).`,
    );
  let status = "draft";
  let spec = "-";
  if (verdict === "ready") {
    const res = docHashResult(doc, dirname(path), ctx.env);
    if (res.hash === "") fail(`Cannot hash ${path}: ${res.error}.`);
    [status, spec] = ["ready", res.hash];
  }
  try {
    replaceBytes(path, withHeader(doc, status, spec));
  } catch (e) {
    fail(`Cannot write ${path}: ${e instanceof Error ? e.message : String(e)}.`);
  }
  o.out(`Status: ${status} and Spec: ${spec} recorded in ${path}\n`);
};

/** Prints the document's Status and whether its Spec holds; false when a ready or later one's does not. */
export const docCheck = (ctx: Ctx, o: Output, arg: string): boolean => {
  const { path, doc } = loadDoc(ctx, arg);
  const res = docHashResult(doc, dirname(path), ctx.env);
  if (res.hash === "") fail(`Cannot hash ${path}: ${res.error}.`);
  const holds = doc.spec !== "-" && doc.spec === res.hash;
  const reviewed = doc.status !== "draft";
  o.out(
    `${path} ${doc.status} ${holds ? "spec-holds" : doc.spec === "-" ? "unreviewed" : "spec-changed"}\n`,
  );
  return !reviewed || holds;
};
