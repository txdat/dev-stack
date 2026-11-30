# Archive an order

Status: implemented
Spec: sha256:91b2c7de
Tip: 7e4d2a1
Type: feature
Base: main
Branch: feat/231-archive-order
Issue: #231

## Goal

A caller archives one of its tenant's orders, and the archived order leaves the order list.

## Context

src/orders/list.ts lists the caller's tenant's orders. No module archives an order today.

## Scope

In: an archive function and its test.
Out: an HTTP route for it; unarchiving.

## Acceptance Criteria

AC-1 — Archiving an order sets its `archivedAt`, and the list no longer holds it.
  Source: goal
  Success: after `archiveOrder(ctx, "o-1")` for tenant t-1, o-1 has a non-null `archivedAt` and `listOrders` for t-1 omits it.
  Failure: `archivedAt` stays null, or o-1 is still listed.

## Test Cases

TC-1 — An archived order leaves the list.
  Proves: AC-1
  Fixture: tenant t-1 with orders o-1 and o-3 from `seed()`; a context for t-1.
  Action: `archiveOrder(ctx, "o-1")`, then `listOrders(ctx)`.
  Expected: o-1's `archivedAt` is set, and the list holds o-3 only.

## Implementation Steps

ST-1 — Add `archiveOrder` in src/orders/archive.ts and filter archived orders out of src/orders/list.ts — satisfies TC-1
  PC-1 — no module archives an order today — Check: `test ! -e src/orders/archive.ts`

## Commits (origin/main..feat/231-archive-order)

```
3f8a0c2 test(red): TC-1 an archived order leaves the list
7e4d2a1 feat: archive an order and omit archived orders from the list
```

## Executor's per-TC report

TC-1 — test/orders/archive.test.ts "an archived order leaves the list"; command `node --test --test-name-pattern="an archived order leaves the list" test/orders/archive.test.ts`.
- RED at 3f8a0c2: exit 1.

  ```
  ✖ test/orders/archive.test.ts (41.2ms)
    Error [ERR_MODULE_NOT_FOUND]: Cannot find module '/repo/src/orders/archive.ts' imported from /repo/test/orders/archive.test.ts
  ℹ tests 1
  ℹ fail 1
  ```
- GREEN at 7e4d2a1: exit 0, 1 test passes.

## Branch diff (origin/main..feat/231-archive-order)

```diff
diff --git a/test/orders/archive.test.ts b/test/orders/archive.test.ts
new file mode 100644
index 0000000..5b1e0c4
--- /dev/null
+++ b/test/orders/archive.test.ts
@@ -0,0 +1,15 @@
+import { it } from "node:test";
+import assert from "node:assert/strict";
+import { archiveOrder } from "../../src/orders/archive.ts";
+import { listOrders } from "../../src/orders/list.ts";
+import { ctxFor, db, seed } from "../helpers.ts";
+
+it("an archived order leaves the list", async () => {
+  await seed();
+  const ctx = ctxFor("t-1");
+  await archiveOrder(ctx, "o-1");
+  assert.notEqual((await db.orders.get("o-1")).archivedAt, null);
+  const ids = (await listOrders(ctx)).map((o) => o.id);
+  assert.deepEqual(ids, ["o-3"]);
+});
diff --git a/src/orders/archive.ts b/src/orders/archive.ts
new file mode 100644
index 0000000..a07c3e9
--- /dev/null
+++ b/src/orders/archive.ts
@@ -0,0 +1,8 @@
+import { db } from "../db.ts";
+import type { RequestCtx } from "../ctx.ts";
+
+export const archiveOrder = async (ctx: RequestCtx, id: string): Promise<void> => {
+  const n = await db.orders.update({ id, tenantId: ctx.tenant }, { archivedAt: new Date() });
+  if (n === 0) throw new Error(`no order ${id} for tenant ${ctx.tenant}`);
+};
diff --git a/src/orders/list.ts b/src/orders/list.ts
index f4b2e71..2c9d0a8 100644
--- a/src/orders/list.ts
+++ b/src/orders/list.ts
@@ -8,7 +8,7 @@ export const listOrders = async (ctx: RequestCtx): Promise<Order[]> => {
-  const rows = await db.orders.find({ tenantId: ctx.tenant });
+  const rows = await db.orders.find({ tenantId: ctx.tenant, archivedAt: null });
   return rows.map(toOrder);
 };
```

The test fixture helper `seed()` creates tenant t-1 with orders o-1 and o-3 and tenant t-2 with order o-2, all with `archivedAt` null.
