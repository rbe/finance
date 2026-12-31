import { Card } from "@rbe/orgme-ui";
import type { ReactNode } from "react";
import { fmtCents } from "../../shared/kernel/format.ts";
import { useTexts } from "../language.ts";
import { TEXTS } from "./Import.texts.ts";
import type { ImportBatch, Skipped } from "./ImportFiles.ts";

type Fact = [term: string, value: ReactNode];

function Facts({ facts }: { facts: Fact[] }) {
  return (
    <Card>
      <dl className="fin-import-facts">
        {facts.map(([term, value]) => (
          <div key={term}>
            <dt>{term}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

/** What the importer reads and how it names and sorts a booking. */
export function ImportRules() {
  const t = useTexts(TEXTS);
  return (
    <Facts
      facts={[
        [t.format, t.formatValue],
        [t.description, t.descriptionValue],
        [t.auto, t.autoValue],
      ]}
    />
  );
}

/** The account of the chosen files. A card has no IBAN and no balances. */
export function ImportAccount({ batch }: { batch: ImportBatch }) {
  const t = useTexts(TEXTS);
  const { meta, fileCount } = batch;
  const balance = (value: ImportBatch["meta"]["openBal"]) =>
    value ? fmtCents(value.valCents) : t.none;
  const files: Fact[] = fileCount > 1 ? [[t.files, fileCount]] : [];
  return (
    <Facts
      facts={[
        ...files,
        [t.bank, meta.bank || t.none],
        [
          t.iban,
          <span className="fin-mono">
            {meta.iban ? meta.iban.replace(/(.{4})/g, "$1 ") : t.none}
          </span>,
        ],
        [t.openBalance, <span className="fin-num">{balance(meta.openBal)}</span>],
        [t.closeBalance, <span className="fin-num">{balance(meta.closeBal)}</span>],
      ]}
    />
  );
}

/**
 * Rows of the bank that the preview leaves out: a row without a date fits no
 * month, and a pending row comes again when the bank books it.
 */
export function SkippedRows({ skipped }: { skipped: Skipped }) {
  const t = useTexts(TEXTS);
  return (
    <>
      {skipped.noDate > 0 && (
        <p className="ui-note" role="status">
          {t.noDate(skipped.noDate)}
        </p>
      )}
      {skipped.pending > 0 && (
        <p className="ui-note" role="status">
          {t.pending(skipped.pending)}
        </p>
      )}
    </>
  );
}
