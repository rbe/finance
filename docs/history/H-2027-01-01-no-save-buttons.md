---
id: H-2027-01-01-no-save-buttons
title: Remove the save buttons
adrs: [ADR-2027-01-01-n4s]
skills: [r-plan, r-record, r-develop, r-node, r-review, r-release]
roadmap: []
proposals: []
---

# Remove the save buttons

## Plan

No form of the Finanzen pages has a save button, and each change of a stored record is stored at once. Out of scope: „Alle kategorisieren“, which changes each booking of a series and is an action.

The owner was asked whether the save buttons on the other OrgMe pages should go too, and wrote on 2027-01-01: "Yes, all "Save"-buttons should go, each action persists".

- Empty case: an emptied reminder date removes the reminder. Error case: the form keeps the text, names the problem, and offers another try.
- size: normal, because it uses a rule and code that exist.
- boundary: the form owns when it writes, `ui/lib/storeWrite.ts` turns a failed request into a rejection, and the server owns the data.
- security: no new listener, no secret, and no new input.
- privacy: no new personal data is stored or logged. The test data is invented.
- ux: a state line, „Fertig“ that waits for the write, and a reason for a field that is not valid.
- api: no route changes.
- observability: a failed write shows in the form, and on the page when the form is gone.
- performance: one write 600 ms after the last key.
- rule change: [ADR-2027-01-01-n4s](../adr/ADR-2027-01-01-n4s.md): "Yes, all "Save"-buttons should go, each action persists", 2027-01-01.

## Develop

- r-node: TypeScript. `@rbe/orgme-ui` goes to v0.2.0, and no dependency is new.
- Decided: a click on the category that is already chosen writes nothing. If wrong: it no longer marks the category as chosen by hand.
- Decided: a keyword that was typed but not added is dropped on „Fertig“. If wrong: the owner types it again.

## Review

- security: no secret, no listener, no HTML from text.
- privacy: no log line, and the test data is invented.
- ux-ui: each button has a text, an error is an alert, the state is a status line, and closing waits for the write.
- api-design: no finding. No route changed.
- observability: a failed write shows in the form, or on the page when the form is gone.
- performance: no finding.
- The reviewer read the diff after the implementer. One finding is fixed: a new text said "Stichwort", and the page says "Keyword".
- plan: proven: a change is stored without a button, and a field that is not valid is named, `Abos.rule.test.tsx`, `Depot.prices.test.tsx`, and `Einstellungen.ux.test.tsx`.
- plan: proven: the category of a booking is stored at once, and the keyword has its own button, `Haushaltsbuch.test.tsx`.
- plan: proven: a failed write rejects, and the page shows it when the form is gone, `storeWrite.test.tsx`.
- regression: not a fault.
