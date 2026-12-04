import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorFallback } from "@/components/ui/ErrorFallback";
import { Skeleton } from "@/components/ui/Skeleton";
import { fetchAdminUsers, updateAdminUserStatus } from "@/features/admin/api/adminApi";
import { useAuth } from "@/features/auth/context/useAuth";
import { ApiError } from "@/lib/apiClient";
import { formatPrice, formatShortDate } from "@/lib/formatters";

export function AdminCustomersPage() {
  const { user: currentAdmin } = useAuth();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [submittedSearch, setSubmittedSearch] = useState("");
  const [error, setError] = useState<string | null>(null);

  const usersQuery = useQuery({
    queryKey: ["admin", "users", submittedSearch],
    queryFn: () => fetchAdminUsers({ search: submittedSearch || undefined }),
  });

  const toggleMutation = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      updateAdminUserStatus(id, isActive),
    onSuccess: async () => {
      setError(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin", "users"] }),
        queryClient.invalidateQueries({ queryKey: ["admin", "stats"] }),
      ]);
    },
    onError: (err) => {
      setError(err instanceof ApiError ? err.message : "Could not update user status.");
    },
  });

  return (
    <div className="space-y-6">
      <div className="border-b border-border pb-6">
        <p className="text-xs font-semibold tracking-[0.2em] uppercase text-bronze">Directory</p>
        <h1 className="mt-1 font-serif text-4xl text-ink">Customer Accounts</h1>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          setSubmittedSearch(search.trim());
        }}
        className="relative flex max-w-sm items-center"
      >
        <Search className="pointer-events-none absolute left-3 h-4 w-4 text-muted" />
        <input
          type="search"
          aria-label="Search customers"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search name or email..."
          className="w-full rounded-sm border border-border bg-surface py-2 pr-3 pl-9 text-sm text-ink"
        />
      </form>

      {error && (
        <p role="alert" className="rounded-sm border border-[#A63A3A]/30 bg-[#A63A3A]/5 px-4 py-2 text-xs text-[#A63A3A]">
          {error}
        </p>
      )}

      {usersQuery.isLoading ? (
        <Skeleton className="h-48 w-full" />
      ) : usersQuery.isError ? (
        <ErrorFallback error={usersQuery.error} onRetry={() => void usersQuery.refetch()} />
      ) : usersQuery.data?.results.length === 0 ? (
        <EmptyState title="No accounts found" description="Try another search query." />
      ) : (
        <div className="space-y-3">
          {usersQuery.data?.results.map((u) => {
            const isSelf = u.id === currentAdmin?.id;
            return (
              <div
                key={u.id}
                className="flex flex-col justify-between gap-4 rounded-sm border border-border bg-surface p-4 sm:flex-row sm:items-center"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-ink">{u.full_name}</span>
                    <span className="rounded-sm bg-stone px-2 py-0.5 text-[10px] font-semibold uppercase text-muted">
                      {u.role}
                    </span>
                    {!u.is_active && (
                      <span className="rounded-sm bg-[#A63A3A]/10 px-2 py-0.5 text-[10px] font-semibold uppercase text-[#A63A3A]">
                        Suspended
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-muted">
                    {u.email} &middot; Joined {formatShortDate(u.created_at)}
                  </p>
                </div>

                <div className="flex items-center justify-between gap-4 sm:justify-end">
                  <div className="text-right text-xs tabular-nums">
                    <p className="font-semibold text-ink">{formatPrice(u.total_spent)}</p>
                    <p className="text-muted">{u.order_count} orders</p>
                  </div>

                  <Button
                    variant="outline"
                    size="sm"
                    disabled={isSelf || toggleMutation.isPending}
                    onClick={() => toggleMutation.mutate({ id: u.id, isActive: !u.is_active })}
                  >
                    {isSelf ? "Current Admin" : u.is_active ? "Suspend" : "Activate"}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
