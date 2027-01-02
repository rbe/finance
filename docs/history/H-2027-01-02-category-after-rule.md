---
id: H-2027-01-02-category-after-rule
title: A released booking gets its own category back
adrs: [ADR-0013, ADR-0014]
skills: [r-plan, r-develop, r-review, r-record, r-node, r-security, r-privacy, r-ux-ui-design, r-api-design, r-observability, r-performance]
roadmap: [W-2027-01-01-weh]
proposals: []
---

# A released booking gets its own category back

## Plan

When no recurring rule holds a booking any more, the booking gets the category that the keywords give it. Out of scope: which bookings a rule matches, the flags of the statistics, and the category that the owner picked.

- size: normal, because the change touches more than 3 files and a rule in force gets one more sentence.
- boundary: the sidecar `meta_*.json` owns the category. `recurringRoutes.ts` writes it, and `shared/ledger/categorize.ts` computes the keyword category for every caller.
- rule change: [ADR-0013](../adr/ADR-0013.md): "B", 2027-01-02. The owner answered the question "What should I build next?". Option B was "Fix known defects", with the text "finance: a booking gets its own category back when a rule ends".
- security: no listener, no secret, no new input.
- privacy: the bookings of the tests are invented.
- ux-ui-design: no screen changes. The pages show another category after a rule changes.
- api-design: no route and no body changes.
- observability: no new failure.
- performance: each month file is read once for each change of a rule.

## Develop

Not invoked yet.

## Review

Not invoked yet.
