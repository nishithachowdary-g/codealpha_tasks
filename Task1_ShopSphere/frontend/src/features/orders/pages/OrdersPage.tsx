import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Package } from "lucide-react";
import { Link } from "react-router-dom";
import { buttonClasses } from "@/components/ui/buttonStyles";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorFallback } from "@/components/ui/ErrorFallback";
import { Skeleton } from "@/components/ui/Skeleton";
import { useAuth } from "@/features/auth/context/useAuth";
import { fetchOrders } from "@/features/orders/api/ordersApi";
import { formatPrice, formatShortDate } from "@/lib/formatters";
import type { OrderStatus } from "@/types/api";

const STATUS_BADGE: Record<OrderStatus, string> = {
  PENDING_PAYMENT: "bg-bronze-soft text-bronze border-bronze/30",
  PAID: "bg-[#1E6B47]/10 text-[#1E6B47] border-[#1E6B47]/30",
  PROCESSING: "bg-forest/10 text-forest border-forest/30",
  SHIPPED: "bg-forest/10 text-forest border-forest/30",
  DELIVERED: "bg-[#1E6B47]/10 text-[#1E6B47] border-[#1E6B47]/30",
  CANCELLED: "bg-stone text-muted border-border",
  REFUNDED: "bg-stone text-muted border-border",
};

export function OrdersPage() {
  const { user, isInitializing } = useAuth();

  const ordersQuery = useQuery({
    queryKey: ["orders", user?.id ?? null],
    queryFn: () => fetchOrders(1),
    enabled: Boolean(user),
  });

  if (isInitializing) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-14 text-sm text-muted">
        Loading order history...
      </div>
    );
  }

  if (!user) {
    return (
      <div className="mx-auto max-w-lg px-4 py-20 text-center">
        <h1 className="font-serif text-4xl text-ink">Order History</h1>
        <p className="mt-3 text-sm text-muted">Sign in to view your orders and tracking timeline.</p>
        <Link to="/login?next=%2Forders" className={`mt-6 ${buttonClasses()}`}>
          Sign In
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6 lg:px-8 lg:py-14">
      <div className="border-b border-border pb-6">
        <p className="text-xs font-semibold tracking-[0.2em] uppercase text-bronze">Account</p>
        <h1 className="mt-2 font-serif text-4xl text-ink sm:text-5xl">Order History</h1>
      </div>

      <div className="mt-8">
        {ordersQuery.isLoading ? (
          <div className="space-y-4">
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>
        ) : ordersQuery.isError ? (
          <ErrorFallback
            error={ordersQuery.error}
            title="Could not load orders"
            onRetry={() => void ordersQuery.refetch()}
          />
        ) : ordersQuery.data && ordersQuery.data.results.length === 0 ? (
          <EmptyState
            icon={<Package className="h-5 w-5" />}
            title="No orders yet"
            description="When you place an order, its payment status, tracking timeline, and item snapshots will appear here."
            action={
              <Link to="/products" className={buttonClasses({ variant: "outline", size: "sm" })}>
                Explore Collection
              </Link>
            }
          />
        ) : (
          <ul className="space-y-4">
            {ordersQuery.data?.results.map((order) => (
              <li
                key={order.id}
                className="flex flex-col justify-between gap-4 rounded-sm border border-border bg-surface p-6 sm:flex-row sm:items-center"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="font-serif text-2xl text-ink tabular-nums">
                      {order.order_number}
                    </span>
                    <span
                      className={`rounded-sm border px-2.5 py-0.5 text-[11px] font-medium tracking-wide uppercase ${STATUS_BADGE[order.status]}`}
                    >
                      {order.status.replace("_", " ")}
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs text-muted">
                    Placed {formatShortDate(order.created_at)} &middot; {order.item_count}{" "}
                    {order.item_count === 1 ? "item" : "items"} &middot; Payment:{" "}
                    {order.payment_status}
                  </p>
                </div>

                <div className="flex items-center justify-between gap-6 sm:justify-end">
                  <span className="text-base font-semibold tabular-nums text-ink">
                    {formatPrice(order.total_amount)}
                  </span>
                  <Link
                    to={`/orders/${encodeURIComponent(order.order_number)}`}
                    className={buttonClasses({ variant: "outline", size: "sm" })}
                  >
                    View Order
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
