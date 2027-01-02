---
id: H-2027-01-02-login-service
title: Finanzen signs in at the login service
adrs: [ADR-0004, ADR-2026-12-31-z99]
skills: [r-plan, r-record, r-develop, r-node, r-shell, r-review, r-security, r-privacy, r-ux-ui-design, r-api-design, r-observability, r-performance]
roadmap: []
proposals: []
---

# Finanzen signs in at the login service

## Plan

Finanzen on its own lets the login service `rbe/orgme-login` sign the browser in, when its image is on the machine. Without the image, the sign-in link of Finanzen stays. Out of scope: Finanzen in the pod of OrgMe.

- rule change: [ADR-0004](../adr/ADR-0004.md): "Own login service", 2027-01-01. Decision 13 is new. The page and `GET /api/session` stay open, as in decision 13 of `rbe/orgme`, which the owner merged on 2027-01-01.
- rule change: [ADR-2026-12-31-z99](../adr/ADR-2026-12-31-z99.md): "Own login service", 2027-01-01. Rule 1 names the service, and rule 4 names its two pages as the exception.
- size: large, because it changes who may call the API and adds a protocol.
- boundary: `server/app.ts` mounts either the link or the service. Only `server/access/` knows the service, and the routes know nothing of the sign-in.
- pattern: the same parts as in `rbe/orgme`, which has the same server and the same page that covers the app.
- security: two new open routes, one secret read from a folder, one new outbound address on this machine.
- privacy: no personal data. No token and no code in the log.
- ux-ui-design: a link "Abmelden", and a page that covers Finanzen when the sign-in ends and keeps an input. German and English.
- api-design: `GET /api/session` has the new field `login`. Each route with data can answer `503`. `shared/openapi.json` says so.
- observability: one line for each failure of the service.
- performance: at most one question a minute for each token.
- plan review: `r-reviewer` reads the plan together with the code, see Review.

## Develop

- node: the language skill for the server and the page.
- shell: `scripts/login-service.sh`, the same script as in `rbe/foodie`.
- Decided: a refused request of any page asks for the session again, so the help appears at once. This also holds for the sign-in link. If wrong: remove the event in `ui/lib/http.ts`.

## Review

- security: `r-reviewer` sent 18 forms of addresses and methods to the server, with the link and with the service, and broken answers of the service. It found no way past the guards.
- privacy: no personal data. No token and no code in the log.
- ux-ui-design: before the first redirect, the page showed for a moment the help for a second tab. Fixed: it shows that it loads.
- api-design: `shared/openapi.json` has the field `login` and the answer `503`. The two pages of the sign-in are a named exception, because the contract check asks for JSON errors.
- observability: each failure of the service writes one line.
- performance: one question a minute for each token, proven by a test.

Other findings, both fixed: a late answer about the session covered a page that was signed in again. [ADR-0004](../adr/ADR-0004.md) did not say that the help lies above an open page with the sign-in link too.

Tested with the two images in a real browser: sign-in, sign-out, and the help a minute later. Not tested on a Mac.

Gates: `make gates` passed after the last edit.

- plan: proven: the owner signs in, and a request without a sign-in is refused, `server/access/login.test.ts`.
- plan: proven: nothing changes in the pod and without the variable, `server/start.test.ts` and `server/access/login.test.ts`.
- plan: proven: `make run` starts the service only with its image and on port 8452, `test/loginScript.test.ts`.
- plan: proven: the page shows the sign-out, and it covers and keeps an open page, `page/App.test.tsx`.
- regression: none, this change fixes no fault.
