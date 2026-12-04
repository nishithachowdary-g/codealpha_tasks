import { QueryClient } from "@tanstack/react-query";

export const INVENTORY_QUERY_KEYS = [
  ["products"],
  ["product"],
  ["admin", "products"],
  ["admin", "stats"],
] as const;

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

/** Invalidate public catalog and admin inventory/analytics queries after stock changes. */
export function invalidateInventoryQueries(client: QueryClient = queryClient): Promise<void[]> {
  return Promise.all(
    INVENTORY_QUERY_KEYS.map((queryKey) => client.invalidateQueries({ queryKey })),
  );
}
