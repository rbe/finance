// id: ADR-0016
import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { expect, it } from "vitest";
import { AmountInput } from "./AmountInput.tsx";

/** A page that keeps the cents, with 0 for text that is no amount. */
function Page() {
  const [cents, setCents] = useState(0);
  return (
    <>
      <AmountInput ariaLabel="Betrag" valueCents={cents} onChangeCents={(c) => setCents(c ?? 0)} />
      <button type="button" onClick={() => setCents(1_250)}>
        set
      </button>
    </>
  );
}

const field = () => screen.getByRole("textbox", { name: "Betrag" });

it.each(["12,", "-"])("keeps the half-typed text %s", (text) => {
  render(<Page />);

  fireEvent.change(field(), { target: { value: text } });

  expect(field()).toHaveValue(text);
});

it("writes another value of the page into the field", () => {
  render(<Page />);
  fireEvent.change(field(), { target: { value: "-" } });

  fireEvent.click(screen.getByRole("button", { name: "set" }));

  expect(field()).toHaveValue("12,50");
});
