// id: ADR-0007
// id: ADR-0023
// The depot has no chat of its own: the assistant belongs to OrgMe. The text
// that this is no investment advice stays on the page.
import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderView } from "../testing/renderView.tsx";
import { DepotQuestions } from "./DepotQuestions.tsx";

describe("Depot questions", () => {
  it("keeps the no-advice text and has no chat or privacy notice of its own", () => {
    renderView(<DepotQuestions />);

    expect(screen.getByText(/^Keine Anlageberatung\./)).toBeInTheDocument();
    expect(screen.getByText(/beantwortet der Assistent von OrgMe/)).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByText(/^Fragen gehen mit/)).toBeNull();
    expect(screen.queryByText(/^Kein KI-Anbieter/)).toBeNull();
  });

  it("says the same in English", () => {
    renderView(<DepotQuestions />, "en");

    expect(screen.getByText(/^No investment advice\./)).toBeInTheDocument();
    expect(screen.getByText(/The assistant of OrgMe answers/)).toBeInTheDocument();
  });
});
