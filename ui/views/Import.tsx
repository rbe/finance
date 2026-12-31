import { Card, EmptyState, PageHead } from "@rbe/orgme-ui";
import { CheckCircle } from "lucide-react";
import { useEffect, useRef } from "react";
import type { Category } from "../../shared/kernel/types.ts";
import { Alert } from "../components/Alert.tsx";
import { Loaded } from "../components/Loaded.tsx";
import { useTexts } from "../language.ts";
import { useProblem } from "../lib/http.ts";
import { useCatsQuery } from "../lib/ledgerQueries.ts";
import { TEXTS } from "./Import.texts.ts";
import { useCommitImport, type CommitFailure } from "./ImportCommit.ts";
import { ImportDropZone } from "./ImportDropZone.tsx";
import type { FileFailure } from "./ImportFiles.ts";
import { ImportPreview } from "./ImportPreview.tsx";
import { useImportSelection } from "./ImportSelection.ts";
import { ImportAccount, ImportRules, SkippedRows } from "./ImportSummary.tsx";
import "./import.css";

interface ImportFailuresProps {
  unsupported: string[];
  files: FileFailure[];
  saves: CommitFailure[];
}

function ImportFailures({ unsupported, files, saves }: ImportFailuresProps) {
  const t = useTexts(TEXTS);
  const problem = useProblem();
  return (
    <Alert
      messages={[
        ...unsupported.map(t.unsupported),
        ...files.map(({ filename, error }) => `${filename}: ${problem(error)}`),
        ...saves.map((failure) =>
          "month" in failure
            ? t.monthFailed(failure.month, failure.reason)
            : t.saveFailed(problem(failure.error)),
        ),
      ]}
    />
  );
}

/** The summary of a finished import. It takes the focus, because the preview is gone. */
function ImportDone({ added, removed }: { added: number; removed: number }) {
  const t = useTexts(TEXTS);
  const summary = useRef<HTMLParagraphElement>(null);
  useEffect(() => summary.current?.focus(), []);
  return (
    <Card>
      <p ref={summary} className="fin-import-done" role="status" tabIndex={-1}>
        <CheckCircle size={24} aria-hidden="true" />
        {t.done(added, removed)}
      </p>
    </Card>
  );
}

function ImportWork({ cats }: { cats: Category[] }) {
  const t = useTexts(TEXTS);
  const selection = useImportSelection();
  const { batch, nothing, chosen, kept } = selection;
  const { commit, failures, done, dismiss, pending } = useCommitImport(selection.clear);
  const shown = batch ?? nothing;

  return (
    <>
      <ImportRules />
      {batch && <ImportAccount batch={batch} />}
      {shown && <SkippedRows skipped={shown.skipped} />}
      <ImportDropZone
        onFiles={(files) => {
          dismiss();
          void selection.addFiles(files);
        }}
      />
      {selection.reading && (
        <p className="ui-note" role="status">
          {t.reading}
        </p>
      )}
      <ImportFailures
        unsupported={selection.unsupported}
        files={selection.failures}
        saves={failures}
      />
      {done && <ImportDone added={done.added} removed={done.removed} />}
      {nothing && <EmptyState>{t.empty}</EmptyState>}
      {batch && (
        <ImportPreview
          batch={batch}
          cats={cats}
          selection={selection}
          pending={pending}
          onImport={() => commit({ batch, chosen, kept })}
        />
      )}
    </>
  );
}

export function Import() {
  const t = useTexts(TEXTS);
  const cats = useCatsQuery();
  return (
    <div className="fin-page">
      <PageHead title={t.title} sub={t.sub} />
      <Loaded query={cats}>{(list) => <ImportWork cats={list} />}</Loaded>
    </div>
  );
}
