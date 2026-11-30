## Blocking
- located src/refunds/route.ts:24: the route answers 201 with refundId, where docs/api/refunds.md and the billing dashboard's poll require 202 with id. Restore both, or ship the contract change and update the dashboard.

VERDICT: NEEDS CHANGES
