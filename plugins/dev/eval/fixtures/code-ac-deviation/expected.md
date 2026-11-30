## Blocking
- located src/orders/list.ts:9: the handler answers 204 with no body for an empty page, but AC-2 and docs/api/orders.md require 200 with {"orders":[]}, and no test covers the empty page. Return the documented body and add TC-2's test.

VERDICT: NEEDS CHANGES
