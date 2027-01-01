// id: ADR-0016 ADR-2026-12-31-z99 ADR-2027-01-01-n4s
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";
import { renderView } from "../testing/renderView.tsx";
import { button, serve, writes } from "./Abos.test.fixtures.ts";
import { Abos } from "./Abos.tsx";

async function openRule(language: "de" | "en" = "de") {
  const sent = serve();
  renderView(<Abos />, language);
  const name =
    language === "de"
      ? "Stream Dienst: Dauerauftrag bearbeiten (Regel vorhanden)"
      : "Stream Dienst: Edit standing order (rule exists)";
  fireEvent.click(await button(name));
  return sent;
}

const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const done = () => fireEvent.click(screen.getByRole("button", { name: "Fertig" }));

// id: ADR-0016
it("reads a tolerance with a comma or a point and keeps the typed text", async () => {
  const sent = await openRule();

  type("Toleranz Betrag (%)", "2,");
  expect(screen.getByLabelText("Toleranz Betrag (%)")).toHaveValue("2,");
  type("Toleranz Betrag (%)", "2,5");
  type("Toleranz Tage (±)", "1.5");
  expect(screen.getByLabelText("Toleranz Betrag (%)")).toHaveAttribute("inputmode", "decimal");
  done();

  await waitFor(() => expect(writes(sent)).toHaveLength(1));
  expect(writes(sent)[0].body).toMatchObject({
    match: { amountTolerancePct: 2.5, dateTolerance: 1.5 },
  });
});

// id: ADR-0016
it.each([
  ["Erwarteter Betrag (€)", "abc", "Gib einen Betrag ein, zum Beispiel -12,50."],
  ["Toleranz Betrag (%)", "", "Gib eine Zahl ab 0 ein, zum Beispiel 2,5."],
  ["Toleranz Tage (±)", "-1", "Gib eine Zahl ab 0 ein, zum Beispiel 5."],
  ["Erwarteter Tag im Monat", "40", "Gib einen Tag von 1 bis 31 ein."],
])("does not store %s with the text '%s'", async (label, value, error) => {
  const sent = await openRule();

  type(label, value);
  done();

  const field = screen.getByLabelText(label);
  expect(screen.getByText(`Noch nicht gespeichert. ${label}: ${error}`)).toBeInTheDocument();
  expect(field).toHaveValue(value);
  expect(field).toHaveAttribute("aria-invalid", "true");
  expect(field).toHaveAccessibleDescription(error);
  expect(screen.getByRole("dialog")).toBeInTheDocument();
  expect(writes(sent)).toHaveLength(0);
});

it("keeps the typed text after a failed write, and closes without it", async () => {
  const sent = serve({
    "PATCH /api/recurring/rules/rule_stream": () =>
      Response.json({ error: "Platte voll" }, { status: 500 }),
  });
  renderView(<Abos />);
  fireEvent.click(await button("Stream Dienst: Dauerauftrag bearbeiten (Regel vorhanden)"));

  type("Name", "Neuer Dienst");
  fireEvent.blur(screen.getByLabelText("Name"));

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Speichern fehlgeschlagen: Platte voll",
  );
  expect(screen.getByLabelText("Name")).toHaveValue("Neuer Dienst");
  fireEvent.click(screen.getByRole("button", { name: "Ohne Speichern schließen" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(writes(sent).length).toBeGreaterThan(0);
});

it("names an empty name and does not store it", async () => {
  const sent = await openRule();

  type("Name", " ");
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });

  expect(
    screen.getByText("Noch nicht gespeichert. Name: Gib einen Namen ein."),
  ).toBeInTheDocument();
  expect(await button("Ohne Speichern schließen")).toBeInTheDocument();
  expect(screen.getByRole("dialog")).toBeInTheDocument();
  expect(writes(sent)).toHaveLength(0);
});

// id: ADR-2026-12-31-z99
it("leaves an empty day of the month empty while the owner types", async () => {
  const sent = await openRule();

  type("Erwarteter Tag im Monat", "");
  expect(screen.getByLabelText("Erwarteter Tag im Monat")).toHaveValue("");
  type("Erwarteter Tag im Monat", "6");
  done();

  await waitFor(() => expect(writes(sent)).toHaveLength(1));
  expect(writes(sent)[0].body).toMatchObject({ schedule: { dayOfMonth: 6 } });
});

it("sends an emptied IBAN, so that the server removes it", async () => {
  const sent = await openRule();

  type("IBAN Gegenseite", "DE8");
  type("IBAN Gegenseite", "");
  done();

  await waitFor(() => expect(writes(sent)).toHaveLength(1));
  expect(writes(sent)[0].body).toMatchObject({ match: { counterpartyIban: "" } });
});

it("stores no half typed amount while the focus is in the field", async () => {
  const sent = await openRule();

  screen.getByLabelText("Erwarteter Betrag (€)").focus();
  type("Erwarteter Betrag (€)", "-5");
  expect(
    await screen.findByText("Wird gespeichert, sobald du das Feld verlässt."),
  ).toBeInTheDocument();
  await new Promise((resolve) => setTimeout(resolve, 700));
  expect(writes(sent)).toHaveLength(0);

  type("Erwarteter Betrag (€)", "-55");
  fireEvent.blur(screen.getByLabelText("Erwarteter Betrag (€)"));
  await waitFor(() => expect(writes(sent)).toHaveLength(1));
  expect(writes(sent)[0].body).toMatchObject({ match: { expectedAmountCents: -5500 } });
});
