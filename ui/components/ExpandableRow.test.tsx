// id: ADR-2026-12-31-z99
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { ExpandableRow } from "./ExpandableRow.tsx";

function Harness() {
  const [expanded, setExpanded] = useState(false);
  return (
    <ul>
      <ExpandableRow
        expanded={expanded}
        onToggle={() => setExpanded((e) => !e)}
        label="Details zu Miete, -800,00 € einblenden"
        lead={<button type="button">Symbol</button>}
        actions={<button type="button">Aktion</button>}
        detail={<p>Mehr</p>}
      >
        <span>Miete</span>
      </ExpandableRow>
    </ul>
  );
}

const opener = () => screen.getByRole("button", { name: /Miete/ });

describe("ExpandableRow", () => {
  it("is a focusable button that names the region it opens", async () => {
    const user = userEvent.setup();
    render(<Harness />);

    expect(opener().tagName).toBe("BUTTON");
    expect(opener()).toHaveAttribute("aria-expanded", "false");
    await user.click(opener());
    const region = screen.getByText("Mehr").parentElement!;
    expect(opener()).toHaveAttribute("aria-controls", region.id);
  });

  it("toggles on Enter", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    opener().focus();

    await user.keyboard("{Enter}");
    expect(opener()).toHaveAttribute("aria-expanded", "true");
    await user.keyboard("{Enter}");
    expect(opener()).toHaveAttribute("aria-expanded", "false");
  });

  it("toggles on Space", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    opener().focus();

    await user.keyboard(" ");
    expect(opener()).toHaveAttribute("aria-expanded", "true");
  });

  it("toggles on a click on the content of the row", async () => {
    const user = userEvent.setup();
    render(<Harness />);

    await user.click(screen.getByText("Miete"));
    expect(opener()).toHaveAttribute("aria-expanded", "true");
  });

  it("does not toggle on a click, Enter, or Space on another control of the row", async () => {
    const user = userEvent.setup();
    render(<Harness />);

    for (const name of ["Symbol", "Aktion"]) {
      const other = screen.getByRole("button", { name });
      await user.click(other);
      await user.keyboard("{Enter}");
      await user.keyboard(" ");
    }
    expect(opener()).toHaveAttribute("aria-expanded", "false");
  });
});
