// id: ADR-0001
import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import type { Transaction } from "../../shared/kernel/types.ts";
import { LanguageProvider, type Language } from "../language.ts";
import { TransactionDetail } from "./TransactionDetail.tsx";

const DEBIT: Transaction = {
  txId: "t1",
  date: "2026-07-14",
  desc: "Testwerke",
  amountCents: -1234,
  _cdtrNm: "Testwerke Nord GmbH",
  _mndtId: "MANDAT-1",
  _addl: "FOLGELASTSCHRIFT",
  _purp: "RENT",
  _e2eId: "NOTPROVIDED",
  _ccy: "EUR",
};

function renderDetail(tx: Transaction, language: Language = "de") {
  return render(
    <LanguageProvider value={language}>
      <TransactionDetail tx={tx} />
    </LanguageProvider>,
  );
}

it("labels the purpose code and the type of the mandate in German", () => {
  renderDetail(DEBIT);

  expect(screen.getByRole("heading", { name: "Empfänger" })).toBeInTheDocument();
  expect(screen.getByText("Folgelastschrift")).toBeInTheDocument();
  expect(screen.getByText(/^Miete/)).toHaveTextContent("Miete (RENT)");
  expect(screen.queryByText("End-to-End-ID")).not.toBeInTheDocument();
});

it("labels the purpose code and the type of the mandate in English", () => {
  renderDetail({ ...DEBIT, _addl: "ERSTLASTSCHRIFT" }, "en");

  expect(screen.getByRole("heading", { name: "Payee" })).toBeInTheDocument();
  expect(screen.getByText("First direct debit")).toBeInTheDocument();
  expect(screen.getByText(/^Rent/)).toHaveTextContent("Rent (RENT)");
});

it("shows both sides, the remittance, and the booking text of an income", () => {
  renderDetail({
    txId: "t2",
    date: "2026-07-14",
    desc: "Lohn",
    amountCents: 5000,
    _dbtrNm: "Muster AG",
    _dbtrIban: "DE00TEST",
    _cdtrNm: "Konto Test",
    _remit: "Abrechnung Juli",
    _remitStrd: "RF00",
    _addl: "Gutschrift aus Sammelauftrag",
  });

  expect(screen.getByRole("heading", { name: "Auftraggeber" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "Empfänger" })).toBeInTheDocument();
  expect(screen.getByText("Abrechnung Juli")).toBeInTheDocument();
  expect(screen.getByText("Ref: RF00")).toBeInTheDocument();
  expect(screen.getByText("Gutschrift aus Sammelauftrag")).toBeInTheDocument();
});
