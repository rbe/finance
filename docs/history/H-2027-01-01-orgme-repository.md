---
id: H-2027-01-01-orgme-repository
title: The texts name rbe/orgme as the repository of OrgMe
adrs: [ADR-2026-12-31-z99]
skills: [r-plan, r-record, r-develop, r-node, r-review, r-release, r-security, r-privacy, r-ux-ui-design, r-api-design, r-observability, r-performance]
roadmap: []
proposals: []
---

# The texts name rbe/orgme as the repository of OrgMe

## Plan

OrgMe moved to the public repository `rbe/orgme` on 2027-01-01. Each text, comment, and link here names that repository in place of the earlier one. The tests get invented amounts where the origin of an amount was not certain (rule 3 of [ADR-2026-12-31-z99](../adr/ADR-2026-12-31-z99.md)). Out of scope: a change of behaviour and a new version.

- size: normal, because the same words change in 14 files.
- boundary: only texts and comments change. The server and its test data are otherwise equal. No code calls the other repository by its name.

## Develop

Three route tests and one storage test hold new invented amounts, because nobody could show that the earlier ones were invented.

The name and the links changed. An id of a closed roadmap row, such as W-39, now stands beside `rbe/orgme`, and its text is only in the earlier private repository.

Decided: nothing without the owner.

## Review

`make gates` passed for the commit that holds the change.

- security: no finding, only texts and comments changed.
- privacy: the amounts of the tests were compared with the real files in the private repository. Uncertain ones are replaced.
- ux-ui-design: no finding, only texts and comments changed.
- api-design: no finding, only texts and comments changed.
- observability: no finding, only texts and comments changed.
- performance: no finding, only texts and comments changed.
- plan: proven: each text names `rbe/orgme`, and a search with `git grep` finds the earlier name in no file.
- regression: none, no behaviour changed.
