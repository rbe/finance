// id: ADR-2026-12-31-z99
import { useQuery } from "@tanstack/react-query";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";
import { renderView } from "../testing/renderView.tsx";
import { Loaded } from "./Loaded.tsx";

function Page({ read }: { read: () => Promise<string> }) {
  const query = useQuery({ queryKey: ["page"], queryFn: read });
  return (
    <Loaded query={query}>
      {(text) => (
        <>
          <p>{text}</p>
          <button type="button">Weiter</button>
        </>
      )}
    </Loaded>
  );
}

it("moves the focus to the content after a retry that succeeds", async () => {
  let broken = true;
  renderView(
    <Page
      read={() => (broken ? Promise.reject(new Error("Kaputt")) : Promise.resolve("Geladen"))}
    />,
  );

  const again = await screen.findByRole("button", { name: "Erneut laden" });
  broken = false;
  again.focus();
  fireEvent.click(again);

  const content = await screen.findByText("Geladen");
  await waitFor(() => expect(content).toHaveFocus());
  screen.getByRole("button", { name: "Weiter" }).focus();
  expect(content).not.toHaveAttribute("tabindex");
});

it("leaves the focus alone when the first load succeeds", async () => {
  renderView(<Page read={() => Promise.resolve("Geladen")} />);

  expect(await screen.findByText("Geladen")).not.toHaveFocus();
  expect(document.body).toHaveFocus();
});
