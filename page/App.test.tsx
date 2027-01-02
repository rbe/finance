// id: ADR-0004
import { act, fireEvent, render, screen, waitForElementToBeRemoved } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { request, SIGNED_OUT_EVENT } from "../ui/lib/http.ts";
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

const ADDRESS = "https://localhost:8453";
const withLogin = (signedIn: boolean, answers = true) => ({
  signedIn,
  login: { address: ADDRESS, answers },
});

it("goes to the login service at once when Finanzen is not open yet", async () => {
  const replace = vi.fn();
  fakeServer({ "GET /api/session": () => withLogin(false) });
  window.localStorage.setItem("finance.language", "de");
  vi.stubGlobal("location", { pathname: "/kat", search: "?id=food", hash: "", replace });
  render(<App />);
  await vi.waitFor(() => expect(replace).toHaveBeenCalledWith("/login?to=%2Fkat%3Fid%3Dfood"));
  expect(screen.getByRole("status")).toHaveTextContent("wird geladen");
  expect(screen.queryByRole("link", { name: "Anmelden" })).toBeNull();
});

it("says that the login service does not answer", async () => {
  fakeServer({ "GET /api/session": () => withLogin(false, false) });
  openAt("/");
  expect(await screen.findByRole("alert")).toHaveTextContent("Anmeldedienst antwortet nicht");
});

it("keeps the page when the sign-in ends, and goes on after a new one", async () => {
  let signedIn = true;
  fakeServer({ "GET /api/session": () => withLogin(signedIn), ...NO_LEDGER });
  openAt("/depot");
  const signOut = await screen.findByRole("link", { name: "Abmelden" });
  expect(signOut).toHaveAttribute("href", ADDRESS);

  signedIn = false;
  fakeServer({
    "GET /api/session": () => withLogin(signedIn),
    "GET /api/any": () => Response.json({ error: "Nicht angemeldet." }, { status: 401 }),
  });
  await expect(request("/api/any")).rejects.toThrow("Nicht angemeldet.");
  const link = await screen.findByRole("link", { name: "Anmelden" });
  expect([link.getAttribute("href"), link.getAttribute("target")]).toEqual(["/login", "_blank"]);
  expect(signOut.closest("[inert]")).not.toBeNull();

  signedIn = true;
  fireEvent.click(screen.getByRole("button", { name: "Erneut prüfen" }));
  await waitForElementToBeRemoved(link);
  expect(signOut.isConnected && signOut.closest("[inert]")).toBeNull();
});

it("ignores a late answer to an older question about the session", async () => {
  const late = Promise.withResolvers<unknown>();
  let questions = 0;
  const session = () => (++questions === 2 ? late.promise : withLogin(true));
  fakeServer({ "GET /api/session": session, ...NO_LEDGER });
  openAt("/depot");
  await screen.findByRole("link", { name: "Abmelden" });
  window.dispatchEvent(new Event(SIGNED_OUT_EVENT));
  window.dispatchEvent(new Event(SIGNED_OUT_EVENT));
  await vi.waitFor(() => expect(questions).toBe(3));
  await act(async () => late.resolve(withLogin(false)));
  expect(screen.queryByRole("link", { name: "Anmelden" })).toBeNull();
});
