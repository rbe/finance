// id: ADR-0016
// id: ADR-2026-12-31-z99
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
const save = () => fireEvent.click(screen.getByRole("button", { name: "Speichern" }));

// id: ADR-0016
it("reads a tolerance with a comma or a point and keeps the typed text", async () => {
  const sent = await openRule();

  type("Toleranz Betrag (%)", "2,");
  expect(screen.getByLabelText("Toleranz Betrag (%)")).toHaveValue("2,");
  type("Toleranz Betrag (%)", "2,5");
  type("Toleranz Tage (±)", "1.5");
  expect(screen.getByLabelText("Toleranz Betrag (%)")).toHaveAttribute("inputmode", "decimal");
  save();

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
])("does not save %s with the text '%s'", async (label, value, error) => {
  const sent = await openRule();

  type(label, value);
  save();

  const field = screen.getByLabelText(label);
  expect(field).toHaveFocus();
  expect(field).toHaveValue(value);
  expect(field).toHaveAttribute("aria-invalid", "true");
  expect(field).toHaveAccessibleDescription(error);
  expect(screen.getByRole("dialog")).toBeInTheDocument();
  expect(writes(sent)).toHaveLength(0);
});

// id: ADR-2026-12-31-z99
it("leaves an empty day of the month empty while the owner types", async () => {
  const sent = await openRule();

  type("Erwarteter Tag im Monat", "");
  expect(screen.getByLabelText("Erwarteter Tag im Monat")).toHaveValue("");
  type("Erwarteter Tag im Monat", "5");
  save();

  await waitFor(() => expect(writes(sent)).toHaveLength(1));
  expect(writes(sent)[0].body).toMatchObject({ schedule: { dayOfMonth: 5 } });
});
