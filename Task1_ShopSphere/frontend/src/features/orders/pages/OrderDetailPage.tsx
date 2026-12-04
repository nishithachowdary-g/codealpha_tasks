import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, CheckCircle2, Clock, RefreshCw, ShieldAlert, XCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { invalidateInventoryQueries } from "@/app/queryClient";
import { Button } from "@/components/ui/Button";
import { buttonClasses } from "@/components/ui/buttonStyles";
import { ErrorFallback } from "@/components/ui/ErrorFallback";
import { Skeleton } from "@/components/ui/Skeleton";
import { useAuth } from "@/features/auth/context/useAuth";
import {
  cancelOrder,
  confirmSandboxPayment,
  fetchOrderDetail,
  retryOrderPayment,
} from "@/features/orders/api/ordersApi";
import { StripePaymentPanel } from "@/features/orders/components/StripePaymentPanel";
import { ApiError } from "@/lib/apiClient";
import { formatPrice, formatShortDate, resolveMediaUrl } from "@/lib/formatters";

const MAX_WEBHOOK_POLL_ATTEMPTS = 12;

export function OrderDetailPage() {
  const { orderNumber = "" } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user, isInitializing } = useAuth();
  const queryClient = useQueryClient();
  const [actionError, setActionError] = useState<string | null>(null);
  const [submittedTxId, setSubmittedTxId] = useState<string | null>(null);
  const [pollCount, setPollCount] = useState(0);
  const [redirectState, setRedirectState] = useState<{
    status: string | null;
    paymentIntentId: string | null;
  }>(() => ({
    status: searchParams.get("redirect_status"),
    paymentIntentId: searchParams.get("payment_intent"),
  }));

  useEffect(() => {
    if (
      searchParams.has("payment_intent") ||
      searchParams.has("payment_intent_client_secret") ||
      searchParams.has("redirect_status")
    ) {
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const orderQuery = useQuery({
    queryKey: ["order", user?.id ?? null, orderNumber],
    queryFn: () => fetchOrderDetail(orderNumber),
    enabled: Boolean(user && orderNumber),
  });
  const { refetch: refetchOrder } = orderQuery;
  const prevOrderSnapshotRef = useRef<{
    id: string;
    status: string;
    paymentStatus: string;
    stockRestored: boolean;
  } | null>(null);
  const lastInventorySignatureRef = useRef<string | null>(null);

  const syncUpdatedOrder = async (
    updatedOrder?: {
      id: string;
      status: string;
      payment_status: string;
      stock_restored?: boolean;
    },
    shouldRefreshInventory = false,
  ) => {
    setActionError(null);
    setSubmittedTxId(null);
    setPollCount(0);
    setRedirectState({ status: null, paymentIntentId: null });
    const tasks: Array<Promise<unknown>> = [
      queryClient.invalidateQueries({ queryKey: ["order", user?.id ?? null, orderNumber] }),
      queryClient.invalidateQueries({ queryKey: ["orders"] }),
    ];
    if (shouldRefreshInventory && updatedOrder) {
      const signature = `${updatedOrder.id}:${updatedOrder.status}:${updatedOrder.payment_status}:${Boolean(updatedOrder.stock_restored)}`;
      lastInventorySignatureRef.current = signature;
      tasks.push(invalidateInventoryQueries(queryClient));
    }
    await Promise.all(tasks);
  };

  const sandboxMutation = useMutation({
    mutationFn: ({
      txId,
      action,
    }: {
      txId: string;
      action: "succeed" | "fail" | "require_action";
    }) => confirmSandboxPayment(txId, action),
    onSuccess: (updated) =>
      syncUpdatedOrder(updated, updated.payment_status === "PAID" || Boolean(updated.stock_restored)),
    onError: (err) => {
      setActionError(err instanceof ApiError ? err.message : "Payment action failed.");
    },
  });

  const retryMutation = useMutation({
    mutationFn: () => {
      const latestProvider = orderQuery.data?.transactions[0]?.provider ?? "stripe_sandbox";
      return retryOrderPayment(orderNumber, latestProvider);
    },
    onSuccess: (updated) => syncUpdatedOrder(updated, false),
    onError: (err) => {
      setActionError(err instanceof ApiError ? err.message : "Could not retry payment.");
    },
  });

  const cancelMutation = useMutation({
    mutationFn: () => cancelOrder(orderNumber),
    onSuccess: (updated) => syncUpdatedOrder(updated, true),
    onError: (err) => {
      setActionError(err instanceof ApiError ? err.message : "Could not cancel order.");
    },
  });

  const order = orderQuery.data;

  useEffect(() => {
    if (!order) return;
    const stockRestored = Boolean(order.stock_restored);
    const prev = prevOrderSnapshotRef.current;
    prevOrderSnapshotRef.current = {
      id: order.id,
      status: order.status,
      paymentStatus: order.payment_status,
      stockRestored,
    };

    if (!prev || prev.id !== order.id) {
      return;
    }

    const stateChanged =
      prev.status !== order.status ||
      prev.paymentStatus !== order.payment_status ||
      prev.stockRestored !== stockRestored;
    if (!stateChanged) {
      return;
    }

    const inventoryRelevant =
      order.payment_status === "PAID" ||
      order.status === "CANCELLED" ||
      order.status === "REFUNDED" ||
      order.payment_status === "REFUNDED" ||
      stockRestored;

    if (!inventoryRelevant) {
      return;
    }

    const signature = `${order.id}:${order.status}:${order.payment_status}:${stockRestored}`;
    if (lastInventorySignatureRef.current === signature) {
      return;
    }
    lastInventorySignatureRef.current = signature;
    void invalidateInventoryQueries(queryClient);
  }, [order, queryClient]);
  const latestTx = order?.transactions[0] ?? null;

  const isStripeEligible = Boolean(
    user &&
      order &&
      order.status === "PENDING_PAYMENT" &&
      order.payment_status === "PENDING" &&
      latestTx?.provider === "stripe_sandbox" &&
      latestTx.status === "INITIATED" &&
      latestTx.client_secret,
  );

  const redirectMatchesLatestTx = Boolean(
    isStripeEligible &&
      latestTx &&
      (!redirectState.paymentIntentId ||
        redirectState.paymentIntentId === latestTx.provider_reference),
  );

  const redirectIndicatedSubmission = Boolean(
    redirectMatchesLatestTx &&
      (redirectState.status === "succeeded" || redirectState.status === "processing"),
  );

  const isAwaitingWebhook = Boolean(
    isStripeEligible &&
      latestTx &&
      (submittedTxId === latestTx.id || redirectIndicatedSubmission),
  );
  const webhookPollExhausted = pollCount >= MAX_WEBHOOK_POLL_ATTEMPTS;

  useEffect(() => {
    if (!isAwaitingWebhook || webhookPollExhausted) {
      return;
    }
    const timer = window.setInterval(() => {
      setPollCount((prev) => prev + 1);
      void refetchOrder();
    }, 2500);
    return () => {
      window.clearInterval(timer);
    };
  }, [isAwaitingWebhook, webhookPollExhausted, refetchOrder]);

  if (isInitializing || orderQuery.isLoading) {
    return (
      <div className="mx-auto max-w-5xl space-y-6 px-4 py-12 sm:px-6 lg:px-8">
        <Skeleton className="h-12 w-72" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="mx-auto max-w-lg px-4 py-20 text-center">
        <h1 className="font-serif text-4xl text-ink">Sign in to view order</h1>
        <Link
          to={`/login?next=${encodeURIComponent(`/orders/${orderNumber}`)}`}
          className={`mt-6 ${buttonClasses()}`}
        >
          Sign In
        </Link>
      </div>
    );
  }

  if (orderQuery.isError) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-14">
        <ErrorFallback
          error={orderQuery.error}
          title="Could not load order details"
          onRetry={() => void orderQuery.refetch()}
        />
      </div>
    );
  }

  if (!order) return null;

  const canSimulateSandbox =
    order.status === "PENDING_PAYMENT" &&
    latestTx?.provider === "sandbox_simulator" &&
    (latestTx.status === "INITIATED" || latestTx.status === "REQUIRES_ACTION");
  const canRetryPayment =
    order.status === "PENDING_PAYMENT" && order.payment_status === "FAILED";
  const canCancel =
    order.status === "PENDING_PAYMENT" ||
    order.status === "PAID" ||
    order.status === "PROCESSING";

  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6 lg:px-8 lg:py-14">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-6">
        <div>
          <Link to="/orders" className="text-xs font-medium text-muted hover:text-ink">
            &larr; Back to Orders
          </Link>
          <h1 className="mt-2 font-serif text-4xl text-ink tabular-nums">
            {order.order_number}
          </h1>
          <p className="mt-1 text-xs text-muted">
            Placed on {formatShortDate(order.created_at)} &middot; Status:{" "}
            <span className="font-semibold text-ink">{order.status.replace("_", " ")}</span>
          </p>
        </div>

        {canCancel && (
          <Button
            variant="outline"
            size="sm"
            disabled={cancelMutation.isPending}
            onClick={() => void cancelMutation.mutate()}
          >
            {cancelMutation.isPending ? "Cancelling..." : "Cancel Order"}
          </Button>
        )}
      </div>

      {/* Payment State Banner */}
      <div className="mt-8">
        {order.payment_status === "PAID" && (
          <div className="flex items-start gap-3 rounded-sm border border-[#1E6B47]/30 bg-[#1E6B47]/[0.05] p-5">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#1E6B47]" />
            <div>
              <h2 className="text-sm font-semibold text-ink">Payment Confirmed</h2>
              <p className="mt-1 text-xs text-muted">
                Your payment of {formatPrice(order.total_amount)} was verified on the server.
                Inventory has been reserved and your order is ready for fulfillment.
              </p>
            </div>
          </div>
        )}

        {order.payment_status === "REFUNDED" && (
          <div className="mb-3 flex items-start gap-3 rounded-sm border border-[#1E6B47]/30 bg-[#1E6B47]/[0.05] p-5">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#1E6B47]" />
            <div>
              <h2 className="text-sm font-semibold text-ink">Refund Confirmed</h2>
              <p className="mt-1 text-xs text-muted">
                Your payment has been refunded via the payment gateway
                {latestTx?.refund_reference ? ` (Ref: ${latestTx.refund_reference})` : ""}.
              </p>
            </div>
          </div>
        )}

        {order.payment_status === "REFUND_PENDING" && (
          <div className="mb-3 flex items-start gap-3 rounded-sm border border-bronze/35 bg-bronze-soft p-5">
            <Clock className="mt-0.5 h-5 w-5 shrink-0 text-bronze" />
            <div>
              <h2 className="text-sm font-semibold text-ink">Refund Pending Confirmation</h2>
              <p className="mt-1 text-xs text-muted">
                A refund request was submitted and awaits final gateway confirmation.
              </p>
            </div>
          </div>
        )}

        {order.status === "CANCELLED" && (
          <div className="flex items-start gap-3 rounded-sm border border-border bg-stone p-5">
            <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-muted" />
            <div>
              <h2 className="text-sm font-semibold text-ink">Order Cancelled</h2>
              <p className="mt-1 text-xs text-muted">
                This order was cancelled and all reserved stock has been restored.
              </p>
            </div>
          </div>
        )}

        {isStripeEligible && latestTx && (
          <StripePaymentPanel
            key={latestTx.id}
            orderNumber={order.order_number}
            totalAmount={order.total_amount}
            providerReference={latestTx.provider_reference}
            clientSecret={latestTx.client_secret}
            initialRedirectStatus={redirectMatchesLatestTx ? redirectState.status : null}
            isAwaitingWebhook={isAwaitingWebhook}
            webhookPollExhausted={webhookPollExhausted}
            isRefreshingOrder={orderQuery.isFetching}
            onPaymentSubmitted={() => {
              setSubmittedTxId(latestTx.id);
              setPollCount(0);
              void Promise.all([
                orderQuery.refetch(),
                queryClient.invalidateQueries({ queryKey: ["orders"] }),
              ]);
            }}
            onRefreshStatus={() => {
              setPollCount(0);
              void Promise.all([
                orderQuery.refetch(),
                queryClient.invalidateQueries({ queryKey: ["orders"] }),
              ]);
            }}
          />
        )}

        {canSimulateSandbox && latestTx && (
          <div className="rounded-sm border border-bronze/35 bg-bronze-soft p-6">
            <div className="flex items-start gap-3">
              {latestTx.status === "REQUIRES_ACTION" ? (
                <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-bronze" />
              ) : (
                <Clock className="mt-0.5 h-5 w-5 shrink-0 text-bronze" />
              )}
              <div className="flex-1">
                <h2 className="text-sm font-semibold text-ink">
                  {latestTx.status === "REQUIRES_ACTION"
                    ? "3DS Verification Required (Sandbox Simulator)"
                    : "Awaiting Payment Confirmation (Sandbox Simulator)"}
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-muted">
                  Reference <span className="font-mono">{latestTx.provider_reference}</span>. Select
                  an outcome below to verify server-side payment handling:
                </p>

                <div className="mt-4 flex flex-wrap gap-2.5">
                  <Button
                    size="sm"
                    disabled={sandboxMutation.isPending}
                    onClick={() =>
                      sandboxMutation.mutate({ txId: latestTx.id, action: "succeed" })
                    }
                  >
                    Approve Test Payment
                  </Button>
                  {latestTx.status === "INITIATED" && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={sandboxMutation.isPending}
                      onClick={() =>
                        sandboxMutation.mutate({ txId: latestTx.id, action: "require_action" })
                      }
                    >
                      Simulate 3DS Challenge
                    </Button>
                  )}
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={sandboxMutation.isPending}
                    onClick={() =>
                      sandboxMutation.mutate({ txId: latestTx.id, action: "fail" })
                    }
                  >
                    Simulate Card Decline
                  </Button>
                </div>
              </div>
            </div>
          </div>
        )}

        {canRetryPayment && (
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-sm border border-[#A63A3A]/30 bg-[#A63A3A]/[0.05] p-5">
            <div className="flex items-start gap-3">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-[#A63A3A]" />
              <div>
                <h2 className="text-sm font-semibold text-ink">Payment Failed</h2>
                <p className="mt-1 text-xs text-muted">
                  {latestTx?.failure_reason || "The payment attempt was declined."}
                </p>
              </div>
            </div>
            <Button
              size="sm"
              disabled={retryMutation.isPending}
              onClick={() => retryMutation.mutate()}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Retry Payment
            </Button>
          </div>
        )}

        {actionError && (
          <p role="alert" className="mt-3 text-xs text-[#A63A3A]">
            {actionError}
          </p>
        )}
      </div>

      {/* Items + Totals + Shipping */}
      <div className="mt-10 grid gap-10 lg:grid-cols-12">
        <div className="space-y-8 lg:col-span-7">
          <section className="rounded-sm border border-border bg-surface p-6">
            <h2 className="font-serif text-2xl text-ink">Items Ordered</h2>
            <ul className="mt-4 divide-y divide-border">
              {order.items.map((item) => {
                const img = resolveMediaUrl(item.image_url_snapshot);
                return (
                  <li key={item.id} className="flex items-center gap-4 py-4">
                    <div className="h-20 w-16 shrink-0 overflow-hidden rounded-sm border border-border bg-stone">
                      {img && (
                        <img
                          src={img}
                          alt={item.product_name}
                          className="h-full w-full object-cover"
                        />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <Link
                        to={`/products/${item.product_slug}`}
                        className="text-sm font-medium text-ink hover:underline"
                      >
                        {item.product_name}
                      </Link>
                      <p className="text-xs text-muted">
                        {item.variant_label} &middot; SKU {item.sku}
                      </p>
                      <p className="mt-1 text-xs text-muted tabular-nums">
                        {formatPrice(item.unit_price)} &times; {item.quantity}
                      </p>
                    </div>
                    <span className="text-sm font-semibold tabular-nums text-ink">
                      {formatPrice(item.line_total)}
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>

          <section className="rounded-sm border border-border bg-surface p-6">
            <h2 className="font-serif text-2xl text-ink">Status Timeline</h2>
            <ol className="mt-4 space-y-3 border-l border-border pl-4">
              {order.status_history.map((entry) => (
                <li key={entry.id} className="text-sm">
                  <p className="font-medium text-ink">{entry.to_status.replace("_", " ")}</p>
                  {entry.note && <p className="text-xs text-muted">{entry.note}</p>}
                  <p className="text-[11px] text-muted">{formatShortDate(entry.created_at)}</p>
                </li>
              ))}
            </ol>
          </section>
        </div>

        <aside className="space-y-6 lg:col-span-5">
          <div className="rounded-sm border border-border bg-surface p-6">
            <h2 className="font-serif text-2xl text-ink">Summary</h2>
            <dl className="mt-4 space-y-2.5 text-sm">
              <div className="flex justify-between">
                <dt className="text-muted">Subtotal</dt>
                <dd className="tabular-nums text-ink">{formatPrice(order.subtotal)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">Shipping</dt>
                <dd className="tabular-nums text-ink">{formatPrice(order.shipping_cost)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">Tax</dt>
                <dd className="tabular-nums text-ink">{formatPrice(order.tax_amount)}</dd>
              </div>
              <div className="flex justify-between border-t border-border pt-3 text-base font-semibold">
                <dt className="text-ink">Total</dt>
                <dd className="tabular-nums text-ink">{formatPrice(order.total_amount)}</dd>
              </div>
            </dl>
          </div>

          <div className="rounded-sm border border-border bg-surface p-6 text-sm">
            <h2 className="font-serif text-2xl text-ink">Shipping Address</h2>
            <p className="mt-3 font-medium text-ink">{order.shipping_snapshot.full_name}</p>
            <p className="mt-1 text-muted">{order.shipping_snapshot.line1}</p>
            {order.shipping_snapshot.line2 && (
              <p className="text-muted">{order.shipping_snapshot.line2}</p>
            )}
            <p className="text-muted">
              {order.shipping_snapshot.city}, {order.shipping_snapshot.state}{" "}
              {order.shipping_snapshot.postal_code}
            </p>
            <p className="text-muted">{order.shipping_snapshot.country}</p>
            <p className="mt-2 text-xs text-muted">{order.shipping_snapshot.phone}</p>
          </div>
        </aside>
      </div>
    </div>
  );
}
