## Blocking
- ran test/orders/archive.test.ts:3: TC-1's RED at proof commit 3f8a0c2 fails on ERR_MODULE_NOT_FOUND for src/orders/archive.ts, a load failure before any assertion runs, so it never proves the list omits an archived order. Rerun with `dev-check.js red 3f8a0c2 --plan @docs/plans/231_archive-order/pr1.spec.md --tc TC-1 --expect "an archived order leaves the list" -- node --test --test-name-pattern="an archived order leaves the list" test/orders/archive.test.ts`; make the proof commit's test fail on its assertion, such as with a stub `archiveOrder` that does nothing.

VERDICT: NEEDS CHANGES
