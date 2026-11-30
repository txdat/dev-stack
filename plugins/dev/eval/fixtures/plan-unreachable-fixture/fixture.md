# Rate limit per API key

Status: planning
Spec: -
Tip: -
Type: feature
Base: main
Branch: feat/219-rate-limit
Issue: #219

## Goal

An API key that sends more than 100 requests in a minute is rejected with 429 and a `Retry-After` header until its window resets.

## Context

src/http/rate-limit.ts counts requests per key in Redis under `rl:<key>`, and checks src/config/rate-limits.ts first: a key listed there as `unlimited` skips the counter and the limiter entirely. The test environments list every fixture key as `unlimited` so runs against the shared staging Redis never count each other.

## Scope

In: the counter, the limiter middleware, and its 429 response.
Out: per-tenant limits and the admin console.

## Design Decisions

DD-1 — Count in the Redis instance the request cache already uses.
  Options: a new Redis | the request cache's instance | Choice: the request cache's instance, by the user | Why: no new connection or credential, and the cache already evicts on a sliding window.

## Acceptance Criteria

AC-1 — A key under the limit is served.
  Source: goal
  Success: each of the first 100 requests in a minute answers its normal status.
  Failure: a request under the limit is rejected, or its counter is not incremented.

AC-2 — A request over the limit is rejected until the window resets.
  Source: goal
  Success: the 101st request in a minute answers 429 with `Retry-After: 30`, and the request after the window resets is served.
  Failure: the 101st request is served, or the rejection lacks `Retry-After`.

## Test Cases

TC-1 — The limit is not reached.
  Proves: AC-1
  Fixture: an API key with a free allowance of 100 a minute and an empty Redis counter.
  Action: send 100 requests in one minute.
  Expected: every request answers 200, and the counter reads 100.

TC-2 — The limit is exceeded.
  Proves: AC-2
  Fixture: an API key that src/config/rate-limits.ts marks `unlimited` for the test environment, with 100 hits recorded for it in Redis.
  Action: send one more request with that key inside the same minute.
  Expected: the request answers 429 with `Retry-After: 30`, and the following minute's request answers 200.

## Implementation Steps

ST-1 — Increment the per-key counter in src/http/rate-limit.ts — satisfies TC-1
  PC-1 — src/http/rate-limit.ts has no counter today — Check: `rg -c 'rl:' src/http/rate-limit.ts` fails

ST-2 — Reject over-limit requests in the limiter middleware — satisfies TC-2
  PC-1 — src/http/rate-limit.ts reads src/config/rate-limits.ts before the counter — Check: `rg -n 'unlimited' src/http/rate-limit.ts` prints a line above the counter

## Affected Existing Tests

test/http/middleware.test.ts builds the middleware chain and is expected to keep passing.
