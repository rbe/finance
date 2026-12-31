import { Card, EmptyState, PageHead } from "@rbe/orgme-ui";
import { CheckCircle } from "lucide-react";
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

function ImportFailures({ files, saves }: { files: FileFailure[]; saves: CommitFailure[] }) {
  const t = useTexts(TEXTS);
  const problem = useProblem();
  return (
    <Alert
      messages={[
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

function ImportWork({ cats }: { cats: Category[] }) {
  const t = useTexts(TEXTS);
  const selection = useImportSelection();
  const { batch, nothing, chosen, kept } = selection;
  const { commit, failures, done, pending } = useCommitImport(selection.clear);
  const shown = batch ?? nothing;

  return (
    <>
      <ImportRules />
      {batch && <ImportAccount batch={batch} />}
      {shown && <SkippedRows skipped={shown.skipped} />}
      <ImportDropZone onFiles={(files) => void selection.addFiles(files)} />
      <ImportFailures files={selection.failures} saves={failures} />
      {done && (
        <Card>
          <p className="fin-import-done" role="status">
            <CheckCircle size={24} aria-hidden="true" />
            {t.done(done.added, done.removed)}
          </p>
        </Card>
      )}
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
