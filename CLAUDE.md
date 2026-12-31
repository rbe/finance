# finance

Finanzen keeps the ledger of a household: bank imports, categories, budgets, recurring payments, a securities depot, and statistics. It runs alone or as the subsystem `finance` of OrgMe.

This project ships as a container image, with a manual publish.

| Product        | Value                                                                                |
| -------------- | ------------------------------------------------------------------------------------ |
| Image          | `ghcr.io/rbe/finance`                                                                |
| Alone          | https://127.0.0.1:8452 (`make run`), sign in with the printed link                   |
| In a pod       | https://127.0.0.1:4176, with the token of OrgMe                                      |
| Data           | `~/.local/share/finance`, changed by `FINANCE_DIR`; in the pod `<data root>/finance` |
| UI package     | `@rbe/finance/ui`, the pages for OrgMe                                               |
| API            | `shared/openapi.json`                                                                |
| Smoke needle   | `"contract":4`                                                                       |
| Default branch | `main`                                                                               |

[ADR-2026-12-31-z99](docs/adr/ADR-2026-12-31-z99.md) holds the choices of this subsystem. A change of a route changes `shared/openapi.json` in the same commit. The pipeline facts are in `docs/pipeline-rules.md`.

- The repository is public. Never put a real booking, account number, name, or amount into a file, a test, or a commit message.
- The assistant tools may manage all finance data, but they only read the bank data of a booking. They may set its category, its note, and "hide from totals" ([ADR-0007](docs/adr/ADR-0007.md)).

@.claude/skills/r-project-setup/rules.md
