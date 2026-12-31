import { Btn, Modal } from "@rbe/orgme-ui";
import { X } from "lucide-react";
import { useId, type ReactNode } from "react";
import { Alert } from "../components/Alert.tsx";
import { useTexts } from "../language.ts";
import { TEXTS } from "./Abos.texts.ts";

interface AboDialogProps {
  title: string;
  /** The series or rule that the dialog changes. */
  subject: string;
  /** A failed write, shown here because the dialog covers the page. */
  failures: string[];
  onClose: () => void;
  children: ReactNode;
}

export function AboDialog({ title, subject, failures, onClose, children }: AboDialogProps) {
  const t = useTexts(TEXTS);
  const titleId = useId();
  return (
    <Modal onClose={onClose} labelledBy={titleId}>
      <div className="fin-stack">
        <div className="fin-pair">
          <div>
            <h2 id={titleId}>{title}</h2>
            <p className="fin-hint">{subject}</p>
          </div>
          <span>
            <Btn variant="ghost" size="sm" aria-label={t.close} onClick={onClose}>
              <X size={16} aria-hidden="true" />
            </Btn>
          </span>
        </div>
        <Alert messages={failures} />
        {children}
      </div>
    </Modal>
  );
}
