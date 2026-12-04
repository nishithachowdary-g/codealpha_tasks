import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Clock, RefreshCw, Search, X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { invalidateInventoryQueries } from "@/app/queryClient";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorFallback } from "@/components/ui/ErrorFallback";
import { Skeleton } from "@/components/ui/Skeleton";
import {
  fetchAdminOrderDetail,
  fetchAdminOrders,
  refundAdminOrder,
  updateAdminOrderStatus,
} from "@/features/admin/api/adminApi";
import { ApiError } from "@/lib/apiClient";
import { formatPrice, formatShortDate } from "@/lib/formatters";
import type { OrderStatus, PaymentStatus } from "@/types/api";

const MAX_REFUND_POLL_ATTEMPTS = 12;

const PAYMENT_STATUS_BADGE: Record<PaymentStatus, string> = {
  UNPAID: "bg-stone text-muted border-border",
  PENDING: "bg-bronze-soft text-bronze border-bronze/30",
  PAID: "bg-[#1E6B47]/10 text-[#1E6B47] border-[#1E6B47]/30",
  FAILED: "bg-[#A63A3A]/10 text-[#A63A3A] border-[#A63A3A]/30",
  REFUND_PENDING: "bg-bronze-soft text-bronze border-bronze/30",
  REFUNDED: "bg-[#1E6B47]/10 text-[#1E6B47] border-[#1E6B47]/30",
};

const ORDER_STATUS_FILTERS: Array<{ label: string; value: string }> = [
  { label: "All Statuses", value: "" },
  { label: "Pending Payment", value: "PENDING_PAYMENT" },
  { label: "Paid", value: "PAID" },
  { label: "Processing", value: "PROCESSING" },
  { label: "Shipped", value: "SHIPPED" },
  { label: "Delivered", value: "DELIVERED" },
  { label: "Cancelled", value: "CANCELLED" },
  { label: "Refunded", value: "REFUNDED" },
];

export function AdminOrdersPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [submittedSearch, setSubmittedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [selectedOrderNumber, setSelectedOrderNumber] = useState<string | null>(null);
  const [refundPollCount, setRefundPollCount] = useState(0);
  const prevDetailSnapshotRef = useRef<{
    id: string;
    status: OrderStatus;
    paymentStatus: PaymentStatus;
    stockRestored: boolean;
  } | null>(null);
  const lastSyncedSignatureRef = useRef<string | null>(null);

  const ordersQuery = useQuery({
    queryKey: ["admin", "orders", { submittedSearch, statusFilter }],
    queryFn: () =>
      fetchAdminOrders({
        search: submittedSearch || undefined,
        status: statusFilter || undefined,
      }),
  });

  const detailQuery = useQuery({
    queryKey: ["admin", "order", selectedOrderNumber],
    queryFn: () => fetchAdminOrderDetail(selectedOrderNumber ?? ""),
    enabled: Boolean(selectedOrderNumber),
  });
  const { refetch: refetchDetail } = detailQuery;
  const detail = detailQuery.data ?? null;
  const isRefundPending = detail?.payment_status === "REFUND_PENDING";
  const refundPollExhausted = refundPollCount >= MAX_REFUND_POLL_ATTEMPTS;
  const isPollingRefund = Boolean(
    selectedOrderNumber && isRefundPending && !detailQuery.isError && !refundPollExhausted,
  );

  useEffect(() => {
    if (!isPollingRefund) {
      return;
    }
    const timer = window.setInterval(() => {
      setRefundPollCount((prev) => prev + 1);
      void refetchDetail();
    }, 2500);
    return () => {
      window.clearInterval(timer);
    };
  }, [isPollingRefund, refetchDetail]);

  useEffect(() => {
    if (!detail) return;
    const stockRestored = Boolean(detail.stock_restored);
    const prev = prevDetailSnapshotRef.current;
    prevDetailSnapshotRef.current = {
      id: detail.id,
      status: detail.status,
      paymentStatus: detail.payment_status,
      stockRestored,
    };

    if (!prev || prev.id !== detail.id) {
      return;
    }
    if (prev.paymentStatus !== "REFUND_PENDING" || detail.payment_status === "REFUND_PENDING") {
      return;
    }

    const signature = `${detail.id}:${detail.status}:${detail.payment_status}:${stockRestored}`;
    if (lastSyncedSignatureRef.current === signature) {
      return;
    }
    lastSyncedSignatureRef.current = signature;

    const tasks: Array<Promise<unknown>> = [
      queryClient.invalidateQueries({ queryKey: ["admin", "orders"] }),
      queryClient.invalidateQueries({ queryKey: ["admin", "stats"] }),
      queryClient.invalidateQueries({ queryKey: ["orders"] }),
      queryClient.invalidateQueries({ queryKey: ["order"] }),
    ];
    if (stockRestored) {
      tasks.push(invalidateInventoryQueries(queryClient));
    }
    void Promise.all(tasks);
  }, [detail, queryClient]);

  const refreshOrders = async (includeInventory = false) => {
    const tasks: Array<Promise<unknown>> = [
      queryClient.invalidateQueries({ queryKey: ["admin", "orders"] }),
      queryClient.invalidateQueries({ queryKey: ["admin", "order", selectedOrderNumber] }),
      queryClient.invalidateQueries({ queryKey: ["admin", "stats"] }),
      queryClient.invalidateQueries({ queryKey: ["orders"] }),
      queryClient.invalidateQueries({ queryKey: ["order"] }),
    ];
    if (includeInventory) {
      tasks.push(invalidateInventoryQueries(queryClient));
    }
    await Promise.all(tasks);
  };

  const selectOrder = (orderNumber: string | null) => {
    setSelectedOrderNumber(orderNumber);
    setRefundPollCount(0);
    prevDetailSnapshotRef.current = null;
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-border pb-6">
        <p className="text-xs font-semibold tracking-[0.2em] uppercase text-bronze">
          Fulfillment
        </p>
        <h1 className="mt-1 font-serif text-4xl text-ink">Order Management</h1>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setSubmittedSearch(search.trim());
          }}
          className="relative flex items-center"
        >
          <Search className="pointer-events-none absolute left-3 h-4 w-4 text-muted" />
          <input
            type="search"
            aria-label="Search admin orders"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Order # or customer email..."
            className="w-64 rounded-sm border border-border bg-surface py-2 pr-3 pl-9 text-sm text-ink"
          />
        </form>

        <select
          aria-label="Filter orders by status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-sm border border-border bg-surface px-3 py-2 text-sm text-ink"
        >
          {ORDER_STATUS_FILTERS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>

      {selectedOrderNumber && (
        <OrderInspectorPanel
          key={selectedOrderNumber}
          detail={detail}
          isLoading={detailQuery.isLoading}
          isPollingRefund={isPollingRefund}
          isDetailError={detailQuery.isError}
          refundPollExhausted={refundPollExhausted}
          onRefreshDetail={() => {
            setRefundPollCount(0);
            void refetchDetail();
          }}
          onResetPoll={() => {
            setRefundPollCount(0);
          }}
          onClose={() => selectOrder(null)}
          onUpdated={refreshOrders}
        />
      )}

      {ordersQuery.isLoading ? (
        <Skeleton className="h-48 w-full" />
      ) : ordersQuery.isError ? (
        <ErrorFallback error={ordersQuery.error} onRetry={() => void ordersQuery.refetch()} />
      ) : ordersQuery.data?.results.length === 0 ? (
        <EmptyState
          title="No orders found"
          description="Try clearing status filters or search queries."
        />
      ) : (
        <div className="space-y-3">
          {ordersQuery.data?.results.map((order) => (
            <div
              key={order.id}
              className="flex flex-col justify-between gap-4 rounded-sm border border-border bg-surface p-4 sm:flex-row sm:items-center"
            >
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-serif text-xl text-ink tabular-nums">
                    {order.order_number}
                  </span>
                  <span className="rounded-sm border border-border bg-stone px-2 py-0.5 text-[10px] font-semibold uppercase text-ink">
                    Order: {order.status.replace(/_/g, " ")}
                  </span>
                  <span
                    className={`rounded-sm border px-2 py-0.5 text-[10px] font-semibold uppercase ${PAYMENT_STATUS_BADGE[order.payment_status]}`}
                  >
                    Payment: {order.payment_status.replace(/_/g, " ")}
                  </span>
                  <span className="rounded-sm border border-border bg-canvas px-2 py-0.5 text-[10px] font-medium text-muted">
                    Stock Restored: {order.stock_restored ? "Yes" : "No"}
                  </span>
                </div>
                <p className="mt-1 text-xs text-muted">
                  {order.customer_name} &middot; {order.customer_email} &middot;{" "}
                  {formatShortDate(order.created_at)}
                </p>
              </div>

              <div className="flex items-center justify-between gap-4 sm:justify-end">
                <span className="text-sm font-semibold tabular-nums text-ink">
                  {formatPrice(order.total_amount)}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => selectOrder(order.order_number)}
                >
                  Inspect &amp; Update
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function OrderInspectorPanel({
  detail,
  isLoading,
  isPollingRefund,
  isDetailError,
  refundPollExhausted,
  onRefreshDetail,
  onResetPoll,
  onClose,
  onUpdated,
}: {
  detail: Awaited<ReturnType<typeof fetchAdminOrderDetail>> | null;
  isLoading: boolean;
  isPollingRefund: boolean;
  isDetailError: boolean;
  refundPollExhausted: boolean;
  onRefreshDetail: () => void;
  onResetPoll: () => void;
  onClose: () => void;
  onUpdated: (includeInventory?: boolean) => Promise<void>;
}) {
  const [nextStatus, setNextStatus] = useState<string>("");
  const [note, setNote] = useState("");
  const [refundNote, setRefundNote] = useState("");
  const [restoreStockOnRefund, setRestoreStockOnRefund] = useState(true);
  const [isRefundConfirmOpen, setIsRefundConfirmOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: ({ orderNumber, status }: { orderNumber: string; status: OrderStatus }) =>
      updateAdminOrderStatus(orderNumber, { status, note: note.trim() }),
    onSuccess: async (updated) => {
      setNote("");
      setNextStatus("");
      setError(null);
      setNotice("Order status updated.");
      await onUpdated(updated.status === "CANCELLED" || Boolean(updated.stock_restored));
    },
    onError: (err) => {
      setNotice(null);
      setError(err instanceof ApiError ? err.message : "Could not update order status.");
    },
  });

  const refundMutation = useMutation({
    mutationFn: ({ orderNumber }: { orderNumber: string }) =>
      refundAdminOrder(orderNumber, {
        note: refundNote.trim(),
        restore_stock: restoreStockOnRefund,
      }),
    onSuccess: async (updated) => {
      setIsRefundConfirmOpen(false);
      setRefundNote("");
      setError(null);
      onResetPoll();
      setNotice(
        updated.payment_status === "REFUNDED"
          ? "Verified gateway refund completed."
          : "Refund submitted and awaiting gateway webhook confirmation.",
      );
      await onUpdated(Boolean(updated.stock_restored));
    },
    onError: (err) => {
      setIsRefundConfirmOpen(false);
      setNotice(null);
      setError(err instanceof ApiError ? err.message : "Could not process refund.");
    },
  });

  if (isLoading || !detail) {
    return (
      <div className="rounded-sm border border-border bg-surface p-6">
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }

  const chosenStatus = (nextStatus || detail.allowed_transitions[0] || "") as OrderStatus | "";
  const stockAlreadyRestored = Boolean(detail.stock_restored);

  const handleTransition = (event: FormEvent) => {
    event.preventDefault();
    if (!chosenStatus) return;
    mutation.mutate({ orderNumber: detail.order_number, status: chosenStatus });
  };

  return (
    <section className="rounded-sm border border-forest/35 bg-surface p-6">
      <div className="flex items-start justify-between gap-4 border-b border-border pb-4">
        <div>
          <h2 className="font-serif text-2xl text-ink tabular-nums">{detail.order_number}</h2>
          <p className="text-xs text-muted">
            {detail.customer_name} ({detail.customer_email})
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
            <span className="rounded-sm border border-border bg-stone px-2 py-0.5 font-semibold text-ink">
              Order Status: {detail.status.replace(/_/g, " ")}
            </span>
            <span
              className={`rounded-sm border px-2 py-0.5 font-semibold ${PAYMENT_STATUS_BADGE[detail.payment_status]}`}
            >
              Payment Status: {detail.payment_status.replace(/_/g, " ")}
            </span>
            <span className="rounded-sm border border-border bg-canvas px-2 py-0.5 font-medium text-ink">
              Stock Restored: {stockAlreadyRestored ? "Yes" : "No"}
            </span>
          </div>
        </div>
        <button
          type="button"
          aria-label="Close order inspector"
          onClick={onClose}
          className="p-1 text-muted hover:text-ink cursor-pointer"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {error && (
        <p role="alert" className="mt-4 rounded-sm border border-[#A63A3A]/30 bg-[#A63A3A]/5 px-3 py-2 text-xs text-[#A63A3A]">
          {error}
        </p>
      )}
      {notice && (
        <p className="mt-4 rounded-sm border border-[#1E6B47]/30 bg-[#1E6B47]/5 px-3 py-2 text-xs text-[#1E6B47]">
          {notice}
        </p>
      )}

      {detail.payment_status === "REFUND_PENDING" && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-sm border border-bronze/35 bg-bronze-soft/60 px-4 py-3 text-xs">
          <div className="flex items-start gap-2.5">
            <Clock className="mt-0.5 h-4 w-4 shrink-0 text-bronze" />
            <div>
              <p className="font-semibold text-ink">Refund Pending Gateway Confirmation</p>
              <p className="mt-0.5 text-muted">
                {isPollingRefund
                  ? "Checking Stripe webhook confirmation automatically..."
                  : isDetailError
                    ? "Could not refresh refund status. Polling stopped."
                    : refundPollExhausted
                      ? "Automatic status polling paused. Click Refresh Status to check again."
                      : "Waiting for final gateway confirmation."}
              </p>
            </div>
          </div>
          {!isPollingRefund && (
            <Button type="button" variant="outline" size="sm" onClick={onRefreshDetail}>
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh Status
            </Button>
          )}
        </div>
      )}

      {detail.payment_status === "REFUNDED" && (
        <div className="mt-4 flex items-start gap-2.5 rounded-sm border border-[#1E6B47]/30 bg-[#1E6B47]/5 px-4 py-3 text-xs">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#1E6B47]" />
          <div>
            <p className="font-semibold text-ink">Payment Refunded</p>
            <p className="mt-0.5 text-muted">
              Gateway refund confirmed
              {detail.transactions[0]?.refund_reference
                ? ` (Ref: ${detail.transactions[0].refund_reference})`
                : ""}
              . Stock restored: {stockAlreadyRestored ? "Yes" : "No"}.
            </p>
          </div>
        </div>
      )}

      <div className="mt-5 grid gap-6 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-7">
          <h3 className="text-xs font-semibold tracking-[0.14em] uppercase text-ink">
            Items Snapshot
          </h3>
          <ul className="divide-y divide-border rounded-sm border border-border bg-canvas px-4">
            {detail.items.map((item) => (
              <li key={item.id} className="flex items-center justify-between py-2.5 text-xs">
                <div>
                  <p className="font-medium text-ink">{item.product_name}</p>
                  <p className="text-muted">
                    {item.variant_label} ({item.sku}) &times; {item.quantity}
                  </p>
                </div>
                <span className="font-semibold tabular-nums text-ink">
                  {formatPrice(item.line_total)}
                </span>
              </li>
            ))}
          </ul>

          <div className="rounded-sm border border-border bg-canvas p-4 text-xs">
            <p className="font-semibold text-ink">Shipping Destination</p>
            <p className="mt-1 text-muted">
              {detail.shipping_snapshot.full_name} &middot; {detail.shipping_snapshot.line1},{" "}
              {detail.shipping_snapshot.city}, {detail.shipping_snapshot.state}{" "}
              {detail.shipping_snapshot.postal_code} ({detail.shipping_snapshot.country})
            </p>
          </div>
        </div>

        <div className="space-y-4 lg:col-span-5">
          <h3 className="text-xs font-semibold tracking-[0.14em] uppercase text-ink">
            Fulfillment Transition
          </h3>

          {detail.allowed_transitions.length === 0 ? (
            <p className="rounded-sm border border-border bg-stone p-3 text-xs text-muted">
              This order is in a terminal state ({detail.status}) and cannot transition further.
            </p>
          ) : (
            <form onSubmit={handleTransition} className="space-y-3 rounded-sm border border-border bg-canvas p-4">
              <div>
                <label htmlFor="next-order-status" className="block text-xs font-medium text-muted">
                  Permitted Next Status
                </label>
                <select
                  id="next-order-status"
                  value={chosenStatus}
                  onChange={(e) => setNextStatus(e.target.value)}
                  className="mt-1 w-full rounded-sm border border-border bg-surface px-3 py-2 text-sm text-ink"
                >
                  {detail.allowed_transitions.map((st) => (
                    <option key={st} value={st}>
                      {st.replace("_", " ")}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="status-note" className="block text-xs font-medium text-muted">
                  Fulfillment Note (optional)
                </label>
                <input
                  id="status-note"
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Carrier tracking or studio note..."
                  className="mt-1 w-full rounded-sm border border-border bg-surface px-3 py-2 text-sm text-ink"
                />
              </div>

              <Button type="submit" size="sm" disabled={mutation.isPending} className="w-full">
                {mutation.isPending ? "Updating..." : "Update Order Status"}
              </Button>
            </form>
          )}

          {detail.transactions.length > 0 && (
            <div className="rounded-sm border border-border bg-canvas p-4 text-xs">
              <p className="font-semibold text-ink">Latest Payment Transaction</p>
              <p className="mt-1 text-muted">
                {detail.transactions[0].provider} &middot; {detail.transactions[0].status}
              </p>
              <p className="mt-0.5 font-mono text-[11px] text-muted">
                {detail.transactions[0].provider_reference}
              </p>
              {detail.transactions[0].refund_reference && (
                <p className="mt-0.5 font-mono text-[11px] text-[#1E6B47]">
                  Refund: {detail.transactions[0].refund_reference}
                </p>
              )}
            </div>
          )}

          {(detail.payment_status === "PAID" || detail.payment_status === "REFUND_PENDING") &&
            ["PAID", "PROCESSING", "DELIVERED", "CANCELLED"].includes(detail.status) && (
              <div className="space-y-3 rounded-sm border border-bronze/35 bg-bronze-soft/50 p-4">
                <p className="text-xs font-semibold tracking-[0.12em] uppercase text-ink">
                  Verified Gateway Refund
                </p>
                <input
                  type="text"
                  aria-label="Refund reason note"
                  value={refundNote}
                  onChange={(e) => setRefundNote(e.target.value)}
                  placeholder="Refund reason / audit note..."
                  className="w-full rounded-sm border border-border bg-surface px-3 py-2 text-xs text-ink"
                />
                <label className="flex items-center gap-2 text-xs text-muted cursor-pointer">
                  <input
                    type="checkbox"
                    checked={restoreStockOnRefund}
                    disabled={stockAlreadyRestored}
                    onChange={(e) => setRestoreStockOnRefund(e.target.checked)}
                    className="accent-forest"
                  />
                  {stockAlreadyRestored
                    ? "Inventory already restored for this order"
                    : "Restore item inventory once (if not yet restored)"}
                </label>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={refundMutation.isPending}
                  onClick={() => setIsRefundConfirmOpen(true)}
                  className="w-full"
                >
                  {refundMutation.isPending ? "Verifying Refund..." : "Issue Verified Refund"}
                </Button>
              </div>
            )}
        </div>
      </div>

      {isRefundConfirmOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-refund-heading"
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/45 p-4"
        >
          <div className="w-full max-w-md rounded-sm border border-border bg-surface p-6 shadow-xl">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-bronze" />
              <div>
                <h3 id="confirm-refund-heading" className="font-serif text-xl text-ink">
                  Confirm Verified Refund
                </h3>
                <p className="mt-1 text-xs text-muted">
                  Order <strong className="font-mono text-ink">{detail.order_number}</strong> &middot;{" "}
                  Total <strong className="tabular-nums text-ink">{formatPrice(detail.total_amount)}</strong>
                </p>
              </div>
            </div>

            <ul className="mt-4 list-disc space-y-1.5 pl-5 text-xs text-muted">
              <li>
                Submits a gateway refund request for{" "}
                <strong className="text-ink">{formatPrice(detail.total_amount)}</strong> via the
                original payment provider.
              </li>
              <li>
                {detail.status === "CANCELLED"
                  ? "The order remains CANCELLED while payment status moves to REFUNDED (or REFUND PENDING until confirmed)."
                  : "Once confirmed by the payment gateway, the order status transitions to REFUNDED."}
              </li>
              <li>
                {stockAlreadyRestored
                  ? "Item inventory was already restored and will not be modified again."
                  : restoreStockOnRefund
                    ? "Reserved item quantities will be restored to inventory once."
                    : "Item inventory will NOT be restored (restore_stock is unchecked)."}
              </li>
            </ul>

            <div className="mt-6 flex justify-end gap-2.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={refundMutation.isPending}
                onClick={() => setIsRefundConfirmOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={refundMutation.isPending}
                onClick={() => refundMutation.mutate({ orderNumber: detail.order_number })}
              >
                {refundMutation.isPending ? "Verifying Refund..." : "Confirm Refund"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
