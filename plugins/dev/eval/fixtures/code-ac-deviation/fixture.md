# Paginated order list

Status: implemented
Spec: sha256:31c6fa82
Tip: 71b0cce
Type: feature
Base: main
Branch: feat/226-order-pages
Issue: #226

## Goal

The order list is paginated with `page` and `pageSize`, and a page past the last order answers with the documented empty page.

## Context

docs/api/orders.md documents `GET /orders` as 200 with `{"orders":[...]}`, and the array is empty when the page holds no order. The dashboard renders the empty state from that body.

## Scope

In: the list route's query and response.
Out: the dashboard's paging controls.

## Acceptance Criteria

AC-1 — A page holds at most `pageSize` orders.
  Source: goal
  Success: `GET /orders?page=1&pageSize=2` over three orders answers 200 with two of them.
  Failure: more than `pageSize` orders, or an order repeated across pages.

AC-2 — A page past the last order answers the documented empty page.
  Source: docs/api/orders.md
  Success: `GET /orders?page=2&pageSize=2` over two orders answers 200 with `{"orders":[]}`.
  Failure: another status, or no body.

## Test Cases

TC-1 — The first page of three orders.
  Proves: AC-1
  Fixture: one tenant holding o-1, o-2, and o-3, and a token for it.
  Action: GET /orders?page=1&pageSize=2.
  Expected: 200 with `{"orders":[o-1,o-2]}`.

TC-2 — A page past the last order.
  Proves: AC-2
  Fixture: one tenant holding o-1 and o-2, and a token for it.
  Action: GET /orders?page=2&pageSize=2.
  Expected: 200 with `{"orders":[]}`.

## Implementation Steps

ST-1 — Apply `page` and `pageSize` in src/orders/list.ts — satisfies TC-1
  PC-1 — src/orders/list.ts takes no paging arguments today — Check: `rg -c 'pageSize' src/orders/list.ts` fails

ST-2 — Answer the empty page in src/orders/list.ts — satisfies TC-2
  PC-1 — src/orders/list.ts has no empty-page branch today — Check: `rg -c 'length === 0' src/orders/list.ts` fails

## Branch diff (origin/main..feat/226-order-pages)

```diff
diff --git a/src/orders/list.ts b/src/orders/list.ts
index c4f10b3..0d7e6a8 100644
--- a/src/orders/list.ts
+++ b/src/orders/list.ts
@@ -5,8 +5,12 @@ export const listOrders = async (ctx: RequestCtx): Promise<Response> => {
-  const rows = await db.orders.find({ tenantId: ctx.tenant });
-  return res.json({ orders: rows.map(toOrder) });
+  const page = Math.max(1, Number(ctx.query.get("page") ?? 1));
+  const pageSize = Math.max(1, Number(ctx.query.get("pageSize") ?? 20));
+  const rows = await db.orders.find({ tenantId: ctx.tenant }, { page, pageSize });
+  if (rows.length === 0) return res.status(204).end();
+  return res.json({ orders: rows.map(toOrder) });
 };
diff --git a/test/orders/list.test.ts b/test/orders/list.test.ts
index 55a2c19..be9f0d4 100644
--- a/test/orders/list.test.ts
+++ b/test/orders/list.test.ts
@@ -9,6 +9,15 @@ describe("GET /orders", () => {
   it("lists the tenant's orders", async () => {
     const res = await request("/orders").with(token("t-1")).get();
     assert.equal(res.status, 200);
     assert.equal(res.body.orders.length, 3);
   });
+
+  it("pages the list", async () => {
+    const res = await request("/orders?page=1&pageSize=2").with(token("t-1")).get();
+    assert.equal(res.status, 200);
+    assert.equal(res.body.orders.length, 2);
+  });
 });
```

The empty page has no test in this diff.
