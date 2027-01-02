# Finanzen

Finanzen keeps the ledger of your household on your own machine. It reads the exports of your bank, sorts the bookings into categories, and shows where the money goes. Finanzen itself sends no data to another machine.

- **Import:** account statements as CAMT XML, credit card and depot account as CSV. A second import of the same file adds nothing twice.
- **Haushaltsbuch:** the bookings of a month, with categories, notes, and a search.
- **Dashboard and Jahresansicht:** income, expenses, budgets, and the course of a year.
- **Abos:** payments that come again, with a reminder for a cancellation date.
- **Depot:** your holdings with prices that you enter or import, dividends, and a what-if calculation. It gives no investment advice.

The pages have German and English. Finanzen runs alone, or as a part of [OrgMe](https://github.com/rbe/orgme), whose assistant can then answer questions about your finances.

## Run

You need Make and Podman.

```sh
make setup
make build
make run
```

`make run` prints a sign-in link. Open it in your browser within 10 minutes. The certificate is self-signed, so the browser asks once. The browser stays signed in. `make sign-in` prints a new link, and `make stop` stops Finanzen.

With the image of the login service [rbe/orgme-login](https://github.com/rbe/orgme-login) on your machine, `make run` starts that service too, and its link signs you in to all apps of OrgMe. The browser then asks about one more certificate, for `https://localhost:8453`. "Abmelden" in the bar opens the page of the service, where you sign out this browser or all browsers. Finanzen follows within one minute. `make stop` leaves the service running, because other apps use it too.

To look around first, start it with invented bookings:

```sh
make demo-data
make run DEMO=1
```

The folder `build/demo/to-import/finance` then holds bank files for the page Import.

## Your data

The data is in `~/.local/share/finance`, as JSON files that only your user can read. Set `FINANCE_DIR` to use another folder. To make a backup, copy the folder. Without the login service, delete the file `token` in it and start Finanzen again to sign out every browser.

Inside OrgMe, the data is in the folder `finance` of the data folder of OrgMe.

## In the pod of OrgMe

With `ORGME_SUBSYSTEM_DIR` the server listens only on `https://127.0.0.1:4176`, and each request needs the token of OrgMe. [shared/openapi.json](shared/openapi.json) describes the routes. `GET /tools` lists the functions for the assistant of OrgMe. The assistant can change and delete categories, rules, reminders, and entered depot prices. It can also set the category, the note, and the switch "hide from totals" of a booking. It never adds, changes, or deletes the bank data of a booking.

The answers of these functions go to the AI that you chose in OrgMe. If that AI runs in the cloud, the answers leave your machine. You turn the functions on and off in the settings of OrgMe.

`@rbe/finance/ui` exports the pages for OrgMe.
