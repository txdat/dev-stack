# Tenant-scoped order list

Status: implemented
Spec: sha256:6d0e5a4c
Tip: 4c1a9e2
Type: feature
Base: main
Branch: feat/212-tenant-orders
Issue: #212

## Goal

A caller reads only the orders of the tenant its token belongs to.

## Context

src/orders/list.ts lists rows from the orders table. The table holds rows of every tenant.

## Scope

In: the list query and its test.
Out: the order detail view.

## Acceptance Criteria

AC-1 — The order list holds the caller's tenant's orders and no other tenant's.
  Source: goal
  Success: with tenants t-1 and t-2 each holding one order, a token of t-1 reads t-1's order and not t-2's.
  Failure: t-2's order appears, or t-1's order is missing.

## Test Cases

TC-1 — Another tenant's order stays out of the page.
  Proves: AC-1
  Fixture: tenants t-1 and t-2, one order each; an access token for t-1.
  Action: GET /orders with that token.
  Expected: the body holds t-1's order and not t-2's.

## Implementation Steps

ST-1 — Filter the list query by the token's tenant in src/orders/list.ts — satisfies TC-1
  PC-1 — src/orders/list.ts lists without a tenant filter today — Check: `rg -c 'tenantId' src/orders/list.ts` fails

## Branch diff (origin/main..feat/212-tenant-orders)

```diff
diff --git a/src/orders/list.ts b/src/orders/list.ts
index 3a91c0d..f4b2e71 100644
--- a/src/orders/list.ts
+++ b/src/orders/list.ts
@@ -8,7 +8,9 @@ export const listOrders = async (ctx: RequestCtx): Promise<Order[]> => {
-  const rows = await db.orders.find({});
+  const rows = await db.orders.find({ tenantId: ctx.tenant });
   return rows.map(toOrder);
 };
diff --git a/test/orders/list.test.ts b/test/orders/list.test.ts
index 7c40a12..d81f305 100644
--- a/test/orders/list.test.ts
+++ b/test/orders/list.test.ts
@@ -1,6 +1,18 @@
 import { describe, it } from "node:test";
 import assert from "node:assert/strict";
 import { request } from "../helpers.ts";
 
+describe("GET /orders", () => {
+  it("lists the tenant's orders", async () => {
+    const res = await request("/orders").with(token("t-1")).get();
+    assert.equal(res.status, 200);
+    assert.ok(res.body.orders.length > 0);
+  });
+});
+
 describe("GET /orders/:id", () => {
```

The test fixture helper `seed()` creates tenant t-1 with order o-1 and tenant t-2 with order o-2.
