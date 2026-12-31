---
id: H-2026-12-31-lazy-views
title: A page loads its view when it opens
adrs: [ADR-2026-12-31-z99]
skills: [r-plan, r-develop, r-node, r-review, r-performance]
roadmap: []
proposals: []
---

# A page loads its view when it opens

## Plan

The UI package loads each view, and with it the chart library, when its page opens for the first time. Out of scope: a change of a view.

- OrgMe builds in the package, so without this change the chart library loads with every page of OrgMe, also for an owner without Finanzen.
- size: normal, because five files change and one of them is the public UI package.
- boundary: `ui/index.ts` names the views, and `ui/financePage.tsx` shows the text while a view loads.

## Develop

- `ui/index.ts` uses `React.lazy` for each view, and `financePage` has a `Suspense` with "Wird geladen…" or "Loading…".
- `package.json` pins `@rbe/orgme-contract` to the tag `v0.17.0` in place of a commit.

## Review

- security: no listener, no secret, no input.
- privacy: no data.
- ux-ui-design: the loading text has the role `status`, in both languages.
- api-design: the exports of the package keep their names and types.
- observability: no message changes.
- performance: a test shows that the chart library does not load with the bar.
- plan: proven: `ui/index.test.tsx`.
- regression: no fault was fixed.
