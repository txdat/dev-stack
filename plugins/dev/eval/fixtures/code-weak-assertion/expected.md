## Blocking
- ran test/orders/list.test.ts:14: the added test only asserts a 200 status and a non-empty list, so it passes with the tenant filter removed and never checks that t-2's order is absent. Assert TC-1's expected body, including the absence of o-2.

VERDICT: NEEDS CHANGES
