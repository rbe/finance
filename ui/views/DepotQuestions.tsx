import { Card } from "@rbe/orgme-ui";
import { useTexts } from "../language.ts";
import { TEXTS } from "./Depot.texts.ts";

/** The depot has no chat of its own (ADR-0007): the assistant belongs to OrgMe. */
export function DepotQuestions() {
  const t = useTexts(TEXTS);
  return (
    <Card title={t.questions}>
      <p>{t.askAssistant}</p>
      <p className="fin-hint">{t.noAdvice}</p>
    </Card>
  );
}
