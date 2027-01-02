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
- observability: a change of a rule now needs the keyword rules. If they cannot be read, the route answers 500 and changes nothing.
- performance: each month file is read once for each change of a rule.

## Develop

`releasedFromRule` in `recurringRoutes.ts` removes the binding and puts the keyword category in place of a category with the source `rule`. `keywordCategory` replaces three equal calls of `autoCategory`. A deleted rule now also hands its bookings to another rule that matches. The test of the deletion expected that the category of the rule stays. Only the comment in that test said so, and the roadmap row [W-2027-01-01-weh](../roadmap/W-2027-01-01-weh.md) names the deletion, so the test now expects the keyword category. The version is 0.3.1.

- Decided: a booking with a rule category and no rule, left from an earlier version, gets its keyword category at the next change of any rule, because no migration is needed then. If wrong: such a booking keeps the old category until then.
- Decided: a deleted rule also takes its category with it, because the roadmap row says so. If wrong: old bookings that no keyword names show the fallback category after the owner deletes a rule. A rule with an end month keeps its old bookings.
- Missed check: a unit test of a released booking, because the tests covered only the binding and not the category.

## Review

- security: no secret, no listener, and no new input in the diff.
- privacy: all bookings in the tests are invented. The new error text holds no data.
- ux-ui-design: does not apply, no screen changes.
- api-design: no route, body, or contract file changes. A failed read of the keyword rules answers 500 with the generic text.
- observability: the error handler logs the cause once.
- performance: a deletion reads each month file twice, a change once. No file is read for each booking.
- finding, fixed: a deleted rule gave its bookings the keyword category although another rule matched them.
- finding, fixed: the routes read the keyword rules after they saved the recurring rule, so a failed read left half of the change.
- finding, fixed: no test covered the end month, a second rule, and a category without a source.
- left alone: a rematch does not clear a hidden flag of the owner.
- gates: editorconfig, format, lint, test, integration, and coverage passed. `test` skipped 0 tests. `integration` says unknown, because there is no integration entry.
- plan: proven: a released booking gets the keyword category, `recurringRoutes.test.ts`, "a booking that a rule releases gets the category of the keywords".
- plan: proven: the category that the owner picked stays, the same tests.
- plan: proven: a rule changes nothing when the keyword rules cannot be read, the same tests.
- regression: the tests for a changed amount, a rule that is off, a deleted rule, and a left over category failed on the old code.
