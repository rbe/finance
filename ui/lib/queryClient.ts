import { MutationCache, QueryClient } from "@tanstack/react-query";
import { failedWrites } from "./failedWrites.ts";

/**
 * The cache of the pages. A page that shows the failure of a write itself says
 * so with `meta: { errorHandledLocally: true }`.
 */
export function createFinanceQueryClient(retry = 1): QueryClient {
  return new QueryClient({
    defaultOptions: { queries: { staleTime: 10_000, retry } },
    mutationCache: new MutationCache({
      onError: (error, _variables, _result, mutation) => {
        if (!mutation.meta?.errorHandledLocally) failedWrites.report(error);
      },
    }),
  });
}

/** One cache for all pages, so that a change of the page shows the last answer at once. */
export const financeQueryClient = createFinanceQueryClient();
