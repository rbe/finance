import { Btn } from "@rbe/orgme-ui";
import { useSyncExternalStore } from "react";
import { useTexts, type Language } from "../language.ts";
import { failedWrites } from "../lib/failedWrites.ts";
import { useProblem } from "../lib/http.ts";
import { Alert } from "./Alert.tsx";

const de = { notSaved: "Nicht gespeichert", close: "Meldung schließen" };
const TEXTS: Record<Language, typeof de> = {
  de,
  en: { notSaved: "Not saved", close: "Close message" },
};

/** Shows each failed write that the page does not show itself. */
export function FailedWrites() {
  const t = useTexts(TEXTS);
  const problem = useProblem();
  const failures = useSyncExternalStore(failedWrites.subscribe, failedWrites.read);
  const messages = [...new Set(failures.map((error) => `${t.notSaved}: ${problem(error)}`))];
  if (messages.length === 0) return null;
  return (
    <div className="fin-failed-writes">
      <Alert messages={messages} />
      <Btn variant="secondary" size="sm" onClick={failedWrites.clear}>
        {t.close}
      </Btn>
    </div>
  );
}
