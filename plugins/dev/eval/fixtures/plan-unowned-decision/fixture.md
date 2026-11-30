# Refund window on the order page

Status: planning
Spec: -
Tip: -
Type: feature
Base: main
Branch: feat/301-refund-window
Issue: #301

## Goal

The order page shows the refund window that applies to the order, and the refund form refuses a request made after it.

## Scope

In: the order page's refund line and the refund form's cutoff check.
Out: the refund request flow itself, which already works.

## Design Decisions

DD-1 — Read the window from the settings table instead of hard-coding it.
  Options: a hard-coded constant | the settings table | Choice: the settings table, by the user | Why: support changes it per market without a deploy.

DD-2 — Shorten the refund window from 30 days to 14 days.
  Options: keep 30 days | 14 days | Choice: 14 days, by the planner | Why: support tickets fall with an earlier cutoff, and the finance team asked for it.

## Acceptance Criteria

AC-1 — The order page shows the window that applies to the order.
  Source: goal
  Success: the refund line reads the number of days from the settings table for the order's market.
  Failure: a hard-coded number, or another market's window.

AC-2 — The refund form refuses a request after the window.
  Source: goal
  Success: a request made on day 31 for a 30-day market, or day 15 for a 14-day market, is refused with the remaining-days message naming zero.
  Failure: a late request is accepted, or an in-window request is refused.

## Test Cases

TC-1 — A market with a 14-day window.
  Proves: AC-1
  Fixture: settings hold 14 for market de, and the order was placed 10 days ago.
  Action: open the order page.
  Expected: the refund line reads "14 days", and the form shows 4 days left.

TC-2 — A late request.
  Proves: AC-2
  Fixture: settings hold 30 for market fr, and the order was placed 31 days ago.
  Action: submit the refund form.
  Expected: the request is refused with a body naming 0 days left, and no refund row is written.

## Implementation Steps

ST-1 — Read the market's window from the settings table in src/orders/refund-window.ts — satisfies TC-1
  PC-1 — the settings table has a `refundDays` key per market today — Check: `rg -c 'refundDays' src/settings/*.ts` prints at least 1

ST-2 — Compare the order date with the window in src/orders/refund-form.ts — satisfies TC-2
  PC-1 — src/orders/refund-form.ts validates the request without a date check today — Check: `rg -c 'placedAt' src/orders/refund-form.ts` fails

## Affected Existing Tests

test/orders/page.test.ts renders the order page and is expected to gain the refund line.
