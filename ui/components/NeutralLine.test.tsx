// id: ADR-0019
import { screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { renderView } from "../testing/renderView.tsx";
import { NeutralLine } from "./NeutralLine.tsx";

it("prints the neutral sums in and out", () => {
  renderView(<NeutralLine inCents={500_000} outCents={-30_000} />);

  const line = screen.getByText(/Umbuchungen, nicht mitgezählt/);
  expect(line).toHaveTextContent("+5.000,00");
  expect(line).toHaveTextContent(/[−-]300,00/);
});

it("shows no line when nothing neutral moved", () => {
  renderView(<NeutralLine inCents={0} outCents={0} />);

  expect(screen.queryByText(/Umbuchungen/)).not.toBeInTheDocument();
});

it("names the line in English", () => {
  renderView(<NeutralLine inCents={500_000} outCents={0} />, "en");

  expect(screen.getByText(/Transfers, not counted/)).toHaveTextContent("+5.000,00");
});
