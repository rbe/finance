import { useTexts, type Language } from "../language.ts";

// The requests of the pages. Every failed request rejects, so a failed write
// never looks like a successful one (ADR-0004 decisions 4 to 6).

/** An answer of the server that is not OK. `serverMessage` is its German `{ error }` text. */
export class HttpError extends Error {
  readonly status: number;
  readonly serverMessage: string | null;
  constructor(status: number, serverMessage: string | null) {
    super(serverMessage ?? `HTTP ${status}`);
    this.name = "HttpError";
    this.status = status;
    this.serverMessage = serverMessage;
  }
}

/** The page of Finanzen alone hears this event when the sign-in ended. */
export const SIGNED_OUT_EVENT = "finance-signed-out";

async function readServerMessage(answer: Response): Promise<string | null> {
  const body = (await answer.json().catch(() => null)) as { error?: unknown } | null;
  return typeof body?.error === "string" && body.error ? body.error : null;
}

export async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const answer = await fetch(url, init);
  if (answer.status === 401) window.dispatchEvent(new Event(SIGNED_OUT_EVENT));
  if (!answer.ok) throw new HttpError(answer.status, await readServerMessage(answer));
  return answer.status === 204 ? (undefined as T) : ((await answer.json()) as T);
}

export function sendJson<T>(url: string, method: string, body?: unknown): Promise<T> {
  if (body === undefined) return request<T>(url, { method });
  return request<T>(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

// A browser refuses a larger body with keepalive. One character can need three bytes.
const MAX_KEEPALIVE_CHARS = 20_000;
const MAX_STORE_MS = 20_000;

/**
 * The write of a change that a form stores at once. It goes on when the page
 * goes, and one that hangs fails, so that the owner can close the form.
 */
export function storeJson<T>(url: string, method: string, body: unknown): Promise<T> {
  const text = JSON.stringify(body);
  return request<T>(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: text,
    keepalive: text.length <= MAX_KEEPALIVE_CHARS,
    signal: AbortSignal.timeout(MAX_STORE_MS),
  });
}

const de = {
  serverError: (status: number) => `Der Server meldet den Fehler ${status}.`,
  unreachable: "Der Server antwortet nicht.",
};

const TEXTS: Record<Language, typeof de> = {
  de,
  en: {
    serverError: (status) => `The server answered with error ${status}.`,
    unreachable: "The server does not answer.",
  },
};

/** The function that says in one sentence why a request failed. */
export function useProblem(): (error: unknown) => string {
  const t = useTexts(TEXTS);
  return (error) => {
    if (!(error instanceof HttpError)) return t.unreachable;
    return error.serverMessage ?? t.serverError(error.status);
  };
}
