import { QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import type { ReactElement } from "react";
import { vi } from "vitest";
import { FailedWrites } from "../components/FailedWrites.tsx";
import { LanguageProvider, type Language } from "../language.ts";
import { createLedgerApi, LedgerApiProvider } from "../lib/ledgerApi.ts";
import { createFinanceQueryClient } from "../lib/queryClient.ts";

/** Shows a view as a page of the package shows it, with a new cache. */
export function renderView(view: ReactElement, language: Language = "de") {
  return render(
    <QueryClientProvider client={createFinanceQueryClient(0)}>
      <LedgerApiProvider value={createLedgerApi("")}>
        <LanguageProvider value={language}>
          {view}
          <FailedWrites />
        </LanguageProvider>
      </LedgerApiProvider>
    </QueryClientProvider>,
  );
}

/** One request that a page sent. */
export interface SentRequest {
  method: string;
  url: string;
  body: unknown;
}

/** The answer of a fake route: a value with status 200, or a whole answer such as a refusal. */
export type FakeRoute = (sent: SentRequest) => unknown;

function readBody(init?: RequestInit): unknown {
  if (typeof init?.body !== "string") return init?.body;
  const json = String(new Headers(init.headers).get("Content-Type")).includes("json");
  return json ? JSON.parse(init.body) : init.body;
}

/**
 * Answers the requests of a page. A key is "GET /api/stats/dashboard": the
 * method and the path without the query. A request without a route gets 404.
 * Returns the list of all requests, which grows while the test runs.
 */
export function fakeServer(routes: Record<string, FakeRoute>): SentRequest[] {
  const sent: SentRequest[] = [];
  const answer = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const request = { method: init?.method ?? "GET", url: String(input), body: readBody(init) };
    sent.push(request);
    const route = routes[`${request.method} ${request.url.split("?")[0]}`];
    if (!route) return Response.json({ error: `Unbekannte Route ${request.url}` }, { status: 404 });
    const value = await route(request);
    return value instanceof Response ? value : Response.json(value ?? null);
  };
  vi.stubGlobal("fetch", vi.fn(answer));
  return sent;
}

/** A value of the key-value store, as `GET /api/kv/<key>` answers it. */
export function stored(value: unknown): { value: string } {
  return { value: JSON.stringify(value) };
}
