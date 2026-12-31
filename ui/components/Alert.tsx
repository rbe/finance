import { AlertTriangle } from "lucide-react";

/** The failures of an action, one line for each. A screen reader reads them at once. */
export function Alert({ messages }: { messages: string[] }) {
  if (messages.length === 0) return null;
  return (
    <div className="fin-alert" role="alert">
      {messages.map((message, index) => (
        <div key={index} className="fin-alert-line">
          <AlertTriangle size={14} aria-hidden="true" />
          <span>{message}</span>
        </div>
      ))}
    </div>
  );
}
