// id: ADR-0004
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { fakeServer } from "../ui/testing/renderView.tsx";
import { App } from "./App.tsx";

const NO_LEDGER = { "GET /api/kv/fdv2_cats": () => null };

function openAt(address: string) {
  window.localStorage.setItem("finance.language", "de");
  window.history.replaceState(null, "", address);
  render(<App />);
}

afterEach(() => window.history.replaceState(null, "", "/"));

it("asks for a sign-in and shows no page before it", async () => {
  fakeServer({ "GET /api/session": () => ({ signedIn: false }) });
  openAt("/buch");

  expect(await screen.findByRole("heading", { name: "Bei Finanzen anmelden" })).toBeVisible();
  expect(screen.queryByRole("navigation")).toBeNull();
});

it("signs in with the link and takes its code out of the address", async () => {
  const sent = fakeServer({ "POST /api/session": () => ({ signedIn: true }), ...NO_LEDGER });
  openAt("/depot#sign-in=the-code");

  const link = await screen.findByRole("link", { name: "Depot" });
  expect(link).toHaveAttribute("aria-current", "page");
  expect(sent[0]).toMatchObject({ method: "POST", body: { code: "the-code" } });
  expect(window.location.hash).toBe("");
});

it("says that an expired link was refused", async () => {
  fakeServer({
    "POST /api/session": () => Response.json({ error: "abgelaufen" }, { status: 401 }),
    "GET /api/session": () => ({ signedIn: false }),
  });
  openAt("/#sign-in=old");

  expect(await screen.findByRole("alert")).toHaveTextContent("abgelaufen oder ungültig");
});

it("asks again when the server did not answer", async () => {
  let down = true;
  fakeServer({
    "GET /api/session": () => (down ? Response.json(null, { status: 502 }) : { signedIn: true }),
    ...NO_LEDGER,
  });
  openAt("/");

  expect(await screen.findByRole("alert")).toHaveTextContent("Finanzen antwortet nicht");
  down = false;
  fireEvent.click(screen.getByRole("button", { name: "Erneut prüfen" }));
  expect(await screen.findByRole("navigation", { name: "Finanzen" })).toBeInTheDocument();
});

it("changes the language of the bar and of the page", async () => {
  fakeServer({ "GET /api/session": () => ({ signedIn: true }), ...NO_LEDGER });
  openAt("/kat");

  await screen.findByRole("navigation", { name: "Finanzen" });
  fireEvent.click(screen.getByRole("button", { name: "English" }));
  expect(screen.getByRole("link", { name: "Settings" })).toHaveAttribute("aria-current", "page");
  expect(document.title).toBe("Category · Finance");
});
