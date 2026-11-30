# Refund retry queue

Status: planning
Spec: -
Tip: -
Type: feature
Base: main
Branch: feat/128-refund-queue
Issue: #128

## Goal

A refund request over 500 EUR waits for a second approver before it reaches the payment provider, and a refund request the provider rejects is retried until it succeeds.

## Scope

In: refund intake, the retry queue, and the operator view of it.
Out: the approver screen, which the finance team builds against the same API.

## Design Decisions

DD-1 — Retry inside the existing jobs table.
  Options: a new queue service | the existing jobs table | Choice: the existing jobs table, by the user | Why: no new infrastructure to operate, and the jobs runner already retries a failed row with backoff.

## Acceptance Criteria

AC-1 — A refund request the provider rejects with a retryable error is retried until it succeeds.
  Source: goal
  Success: the request stays in the jobs table as queued, is retried with backoff, then completes once the provider accepts it.
  Failure: a retryable rejection drops the request, or the retry loop gives up before it reaches the provider.

AC-2 — A retried request keeps its customer and amount.
  Source: goal
  Success: the provider receives the customer and the amount the request was created with.
  Failure: a retry sends another amount, or the customer of another request.

## Test Cases

TC-1 — The provider rejects the first attempt with a retryable error.
  Proves: AC-1
  Fixture: a provider stub answering 503 to the first call and 200 to the second, and one queued refund of 50 EUR for customer c-1.
  Action: run the jobs worker twice.
  Expected: the response to the original request was 202, the jobs row reads sent after the second run, and the stub saw two calls.

TC-2 — The retry keeps its payload.
  Proves: AC-2
  Fixture: a provider stub that records each request body, and one queued refund of 350 EUR for customer c-2.
  Action: run the jobs worker until the row reads sent.
  Expected: every recorded body carries 350 EUR and customer c-2, and no other customer.

## Implementation Steps

ST-1 — Add the retry loop to src/refunds/queue.ts — satisfies TC-1
  PC-1 — src/refunds/queue.ts holds no retry today — Check: `rg -c 'retry' src/refunds/queue.ts` fails

ST-2 — Copy the request payload into the jobs row in src/refunds/queue.ts — satisfies TC-2
  PC-1 — the jobs table has a `payload` column today — Check: `rg -c 'payload' src/db/schema.ts` prints 1

## Affected Existing Tests

test/refunds/api.test.ts asserts the 202 response and is expected to keep passing.
