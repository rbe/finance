# Glossary

Each row is one term that the user and the agents use for one thing. `r-record` writes each row. The communication contract says when an agent reads this file.

| Term | Meaning | Path |
| --- | --- | --- |
| Abo | A payment or an income that comes again and again, found in the bookings or stated by a recurring rule. | `ui/views/Abos.tsx` |
| booking | One row of a bank account, with a signed amount in integer cents. | `shared/ledger/ledgerTypes.ts` |
| category | A name with an icon, a colour, and a monthly budget that the owner gives to bookings. | `ui/views/Einstellungen.tsx` |
| depot | The securities of the owner at the bank, from the holdings export and the cash account. | `server/ledger/depotStats.ts` |
| keyword rule | The words that give a booking its category at the import. | `shared/ledger/categorize.ts` |
| login service | The program of `rbe/orgme-login` that signs the browser of the owner in, for OrgMe and each app that runs on its own. | `server/access/loginService.ts` |
| meta entry | What the owner adds to a booking, such as a category or a note. It is in a file beside the bookings. | `server/ledger/meta.ts` |
| neutral category | A category whose bookings are in no total, such as a transfer between own accounts. | `server/ledger/statsQueries.ts` |
| recurring rule | The amount, day, and category that the owner states for a payment that comes again. | `shared/ledger/recurring.ts` |
| snapshot | The last holdings export of the bank. A new one replaces it as a whole. | `server/ledger/depotStore.ts` |
| tool | A function that the assistant of OrgMe may call. | `server/assistant/financeTools.ts` |
| watchlist | The securities that the owner watches at the bank and does not hold. | `server/ledger/depotWatchlistParser.ts` |
