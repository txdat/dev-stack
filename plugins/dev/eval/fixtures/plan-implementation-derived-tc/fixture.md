# Order lookup by SKU

Status: planning
Spec: -
Tip: -
Type: feature
Base: main
Branch: feat/87-order-lookup
Issue: #87

## Goal

The dashboard reads one order by SKU through the public API and shows the documented not-found answer for a SKU it does not hold.

## Context

docs/api/orders.md documents `GET /orders/{sku}`: a known SKU answers 200 with the order, an unknown SKU answers 404 with `{"error":"unknown_sku"}`. The handler in src/orders/lookup.ts answers `{"found":false}` with 200 today; the dashboard calls it directly and does not read the status.

## Scope

In: the public `GET /orders/{sku}` route and its handler.
Out: the dashboard's own rendering.

## Acceptance Criteria

AC-1 — A known SKU answers with the order.
  Source: goal
  Success: the response is 200 and its body carries the SKU, the customer, and the amount stored for it.
  Failure: a missing field, another order's values, or a status other than 200.

AC-2 — An unknown SKU answers with the documented not-found result.
  Source: docs/api/orders.md
  Success: the response is 404 and its body is `{"error":"unknown_sku"}`.
  Failure: 200, or a body with another field.

## Test Cases

TC-1 — A known SKU.
  Proves: AC-1
  Fixture: the orders table holds order o-1 for SKU sku-1, customer c-1, 42.00 EUR.
  Action: GET /orders/sku-1.
  Expected: 200 with `{"sku":"sku-1","customer":"c-1","amount":42}`.

TC-2 — A SKU the table does not hold.
  Proves: AC-2
  Fixture: the orders table holds no order for SKU sku-9.
  Action: GET /orders/sku-9.
  Expected: 200 with `{"found":false}`, the body src/orders/lookup.ts builds for a miss today.

## Implementation Steps

ST-1 — Add the route in src/orders/routes.ts and read the row in src/orders/lookup.ts — satisfies TC-1
  PC-1 — src/orders/lookup.ts already reads by SKU — Check: `rg -c 'sku' src/orders/lookup.ts` prints 2

ST-2 — Return the miss body in src/orders/lookup.ts — satisfies TC-2
  PC-1 — src/orders/lookup.ts returns `{"found":false}` for a miss today — Check: `rg -c 'found' src/orders/lookup.ts` prints 1

## Affected Existing Tests

test/orders/lookup.test.ts exercises the handler and is expected to change with it.
