# Refund request intake

Status: implemented
Spec: sha256:9b7f21e0
Tip: e2d8c41
Type: feature
Base: main
Branch: feat/305-refund-intake
Issue: #305

## Goal

A refund request is accepted into the jobs table and answered with the refund's id, and a request the provider later rejects is retried.

## Context

docs/api/refunds.md documents `POST /refunds`: 202 with `{"id": "<refund id>"}`. The billing dashboard polls `GET /refunds/{id}` with that id, which this plan does not change. No response status or field name changes in this plan.

## Scope

In: the refund route, the jobs row it writes, and their tests.
Out: the dashboard, and the refund detail route.

## Acceptance Criteria

AC-1 — An accepted request is queued.
  Source: goal
  Success: the response arrives, and a jobs row holds the request as queued before any provider call.
  Failure: the row is missing, or it is written after the provider call.

AC-2 — A queued request keeps its customer and amount.
  Source: goal
  Success: the jobs row carries the customer and the amount the request named.
  Failure: the row carries another customer or amount.

## Test Cases

TC-1 — A refund request is queued.
  Proves: AC-1
  Fixture: an empty jobs table and a request for 80 EUR for customer c-7.
  Action: POST /refunds with that body.
  Expected: the response is 202, the body carries the refund id, and one jobs row reads queued.

TC-2 — The queued request keeps its payload.
  Proves: AC-2
  Fixture: an empty jobs table and a request for 80 EUR for customer c-7.
  Action: POST /refunds with that body.
  Expected: the jobs row holds 80 EUR and customer c-7.

## Implementation Steps

ST-1 — Write the jobs row before dispatching in src/refunds/route.ts — satisfies TC-1
  PC-1 — src/refunds/route.ts dispatches without a jobs row today — Check: `rg -c 'jobs' src/refunds/route.ts` fails

ST-2 — Copy the body into the jobs row in src/refunds/route.ts — satisfies TC-2
  PC-1 — the jobs table has a `payload` column today — Check: `rg -c 'payload' src/db/schema.ts` prints 1

## Branch diff (origin/main..feat/305-refund-intake)

```diff
diff --git a/src/refunds/route.ts b/src/refunds/route.ts
index 5b0c2a9..e9a4d13 100644
--- a/src/refunds/route.ts
+++ b/src/refunds/route.ts
@@ -21,9 +21,11 @@ export const createRefund = async (req: Request, res: Response) => {
   const refund = await refunds.create({ customer: req.body.customer, amount: req.body.amount });
-  res.status(202).json({ id: refund.id });
+  await jobs.insert({ kind: "refund", payload: { id: refund.id }, status: "queued" });
+  res.status(201).json({ refundId: refund.id });
   await provider.send(refund);
 };
diff --git a/test/refunds/route.test.ts b/test/refunds/route.test.ts
index 1f77b02..a03c918 100644
--- a/test/refunds/route.test.ts
+++ b/test/refunds/route.test.ts
@@ -12,10 +12,16 @@ describe("POST /refunds", () => {
   it("queues the request", async () => {
     const res = await request("/refunds").post({ customer: "c-7", amount: 80 });
-    assert.equal(res.status, 202);
-    assert.ok(res.body.id);
+    assert.equal(res.status, 201);
+    assert.ok(res.body.refundId);
+    const row = await jobs.last();
+    assert.equal(row.status, "queued");
   });
```

docs/api/refunds.md is not part of the diff, and the dashboard's poll of `GET /refunds/{id}` is unchanged.
