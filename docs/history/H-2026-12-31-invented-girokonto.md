---
id: H-2026-12-31-invented-girokonto
title: Test the import with an invented account export
adrs: [ADR-0003, ADR-0013, ADR-0019, ADR-2026-12-31-z99]
skills: [r-plan, r-develop, r-review, r-node, r-security, r-privacy, r-ux-ui-design, r-api-design, r-observability, r-performance]
roadmap: [W-2026-12-31-fjc]
proposals: []
---

# Test the import with an invented account export

## Plan

The tests import one camt.052 report for each booking day of an invented account. Out of scope: the parser, the other test files, and the repository rbe/finanzdesk.

The owner decided on 2026-12-31: test data of a bank is totally anonymised, amounts and patterns too. The old test with a five-month export used amounts of a real account, so it stayed out of this repository. This change gives its checks a successor with no real value.

- size: normal, because the change adds two test files with more than 50 lines.
- boundary: `test/inventedGirokonto.ts` owns the invented bookings and writes the XML. The test reads that XML only through the parser and the import routes.
- security: no listener outside the test, no secret, no new input.
- privacy: the bookings are invented. Only the file format and the booking texts are those of a bank.
- ux-ui-design: no screen changes.
- api-design: not HTTP, not a module.
- observability: the program does not change.
- performance: 8 small files, each read once.

The points of the slice:

1. For each daily report, the opening balance plus the rows is the closing balance, and the days chain.
2. Two equal purchases on one day stay two bookings.
3. A picked neutral category and an account number of the owner keep a booking out of income and expense.
4. A booking counts in the month of its booking date, not of its value date.
5. No amount, date, or pattern comes from a real account, and rule 3 of [ADR-2026-12-31-z99](../adr/ADR-2026-12-31-z99.md) says so.

## Develop

`test/inventedGirokonto.ts` holds 16 invented bookings on 8 days, and `test/camtDailyReports.test.ts` tests them. Most amounts repeat one digit, so that a reader sees that they are invented. The balances and the sums are worked out by hand, not copied from the output of the code. The language skill was r-node.

The version stays, because no user and no other repository gets a change. `r-review` runs the gates.

Decided: nothing without the owner.

## Review

An independent reviewer read the change, and a second one read the fixes. The checks:

- security: test files and one sentence of an ADR. No secret, no listener outside the test.
- privacy: the check agent found nothing in the diff, and no evident real bank data in the older fixtures and documents.
- ux-ui-design: does not apply, no screen changes.
- api-design: does not apply, no route and no export changes.
- observability: does not apply, the program does not change.
- performance: does not apply, the program does not change.
- methods, names, and pattern: one table of bookings and small functions that write the XML. The test reads the XML only through the parser and the routes.

Findings, all fixed in this change: the first version copied details of the replaced numbers and booking texts of the old export, the rule on bank data did not name dates and patterns, two tests repeated others, some fields had no assertion, and one request did not check its status.

Gates: `make gates` passed, with 873 tests and no skipped test. `make integration` has no test in this project.

Left alone: the older files in `test/fixtures/`. Their texts call them invented, and no uncommon amount in them occurs in the old account export. The card and depot files have no real counterpart to compare with.

- plan: proven: each daily report adds up and the days chain, `test/camtDailyReports.test.ts`.
- plan: proven: two equal purchases on one day stay two bookings, `test/camtDailyReports.test.ts`.
- plan: proven: a picked neutral category and an own account number keep a booking out of income and expense, `test/camtDailyReports.test.ts`.
- plan: proven: a booking counts in the month of its booking date, `test/camtDailyReports.test.ts`.
- plan: proven: no amount, date, or pattern comes from a real account, a comparison of `test/inventedGirokonto.ts` with the old export found no uncommon amount and no date in common, and rule 3 is in `docs/adr/ADR-2026-12-31-z99.md`.

regression: none, this change fixes no fault.
