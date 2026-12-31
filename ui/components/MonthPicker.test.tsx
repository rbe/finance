// id: ADR-0001
// id: ADR-2026-12-31-z99
import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { LanguageProvider } from "../language.ts";
import { MonthPicker } from "./MonthPicker.tsx";

/** 36 months, 2021-01 to 2023-12, newest first, as the server sends them. */
const MONTHS = [2023, 2022, 2021].flatMap((y) =>
  Array.from({ length: 12 }, (_, i) => `${y}-${String(12 - i).padStart(2, "0")}`),
);

function renderPicker(value = "2023-12", months: string[] = MONTHS) {
  const onChange = vi.fn();
  render(<MonthPicker months={months} value={value} onChange={onChange} />);
  return onChange;
}

function openPanel() {
  fireEvent.click(screen.getByRole("button", { name: /^Monat:/ }));
}

const search = () => screen.getByRole("searchbox", { name: "Monat suchen" });

describe("MonthPicker", () => {
  it("shows the selected month with its full German name", () => {
    renderPicker("2023-03");
    expect(screen.getByRole("button", { name: "Monat: März 2023" })).toBeInTheDocument();
  });

  it("names the month in English on an English page", () => {
    render(
      <LanguageProvider value="en">
        <MonthPicker months={MONTHS} value="2023-03" onChange={vi.fn()} />
      </LanguageProvider>,
    );
    expect(screen.getByRole("button", { name: "Month: March 2023" })).toBeInTheDocument();
  });

  it("reaches the oldest listed month from the grid", () => {
    const onChange = renderPicker();
    openPanel();
    fireEvent.click(screen.getByRole("button", { name: "Januar 2021" }));
    expect(onChange).toHaveBeenCalledWith("2021-01");
  });

  it("steps to the next older and the next newer month with data", () => {
    const onChange = renderPicker("2022-06", ["2023-01", "2022-06", "2021-11"]);
    fireEvent.click(screen.getByRole("button", { name: "Älterer Monat" }));
    expect(onChange).toHaveBeenLastCalledWith("2021-11");
    fireEvent.click(screen.getByRole("button", { name: "Neuerer Monat" }));
    expect(onChange).toHaveBeenLastCalledWith("2023-01");
  });

  it("disables the arrow that has no further month", () => {
    renderPicker("2023-12");
    expect(screen.getByRole("button", { name: "Neuerer Monat" })).toBeDisabled();
  });

  it("chooses the first match when the person types a month and presses Enter", () => {
    const onChange = renderPicker();
    openPanel();
    fireEvent.change(search(), { target: { value: "März 2022" } });
    fireEvent.keyDown(search(), { key: "Enter" });
    expect(onChange).toHaveBeenCalledWith("2022-03");
  });

  it("limits the grid to one year when the person picks a year", () => {
    renderPicker();
    openPanel();
    fireEvent.click(screen.getByRole("button", { name: "2022" }));
    expect(screen.getByRole("region", { name: "2022" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "2023" })).not.toBeInTheDocument();
  });

  it("does not offer a month that has no data", () => {
    const onChange = renderPicker("2023-05", ["2023-05", "2023-03"]);
    openPanel();
    const april = screen.getByRole("button", { name: "April 2023" });
    expect(april).toBeDisabled();
    fireEvent.click(april);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("says so in text when no month matches the query", () => {
    renderPicker();
    openPanel();
    fireEvent.change(search(), { target: { value: "1999" } });
    expect(screen.getByText("Kein Monat passt zu „1999“.")).toBeInTheDocument();
  });

  it("offers the same month of the year before", () => {
    const onChange = renderPicker("2023-04");
    openPanel();
    fireEvent.click(screen.getByRole("button", { name: "Vorjahresmonat" }));
    expect(onChange).toHaveBeenCalledWith("2022-04");
  });

  it("closes on Escape and returns focus to the month button", () => {
    renderPicker();
    openPanel();
    fireEvent.keyDown(search(), { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Monat:/ })).toHaveFocus();
  });

  it("shows a text instead of controls when the server lists no month", () => {
    renderPicker("", []);
    expect(screen.getByText("Keine Monate mit Buchungen")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("closes the panel when the focus leaves the picker", () => {
    render(
      <>
        <MonthPicker months={MONTHS} value="2023-12" onChange={vi.fn()} />
        <button type="button">Danach</button>
      </>,
    );
    openPanel();
    act(() => screen.getByRole("button", { name: /^Monat:/ }).focus());
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    act(() => screen.getByRole("button", { name: "Danach" }).focus());
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it.each([
    ["Älterer Monat", "2023-02"],
    ["Neuerer Monat", "2023-02"],
  ])("keeps the focus when %s reaches the last month", (arrow, value) => {
    renderPicker(value, ["2023-03", "2023-02", "2023-01"]);
    const button = screen.getByRole("button", { name: arrow });
    button.focus();
    fireEvent.click(button);
    expect(screen.getByRole("button", { name: /^Monat:/ })).toHaveFocus();
  });
});
