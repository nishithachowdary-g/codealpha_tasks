import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, DollarSign, Package, ShoppingBag, Users } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { buttonClasses } from "@/components/ui/buttonStyles";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorFallback } from "@/components/ui/ErrorFallback";
import { Skeleton } from "@/components/ui/Skeleton";
import { fetchAdminAuditLogs, fetchAdminStats } from "@/features/admin/api/adminApi";
import { formatPrice, formatShortDate } from "@/lib/formatters";

const PRESET_DAYS = [
  { label: "7 Days", value: 7 },
  { label: "30 Days", value: 30 },
  { label: "90 Days", value: 90 },
];

export function AdminOverviewPage() {
  const [days, setDays] = useState<number>(30);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [useCustomRange, setUseCustomRange] = useState(false);

  const statsQuery = useQuery({
    queryKey: ["admin", "stats", useCustomRange ? { startDate, endDate } : { days }],
    queryFn: () =>
      useCustomRange && startDate && endDate
        ? fetchAdminStats({ start_date: startDate, end_date: endDate })
        : fetchAdminStats({ days }),
  });

  const auditQuery = useQuery({
    queryKey: ["admin", "audit-logs", 1],
    queryFn: () => fetchAdminAuditLogs(1),
  });

  const stats = statsQuery.data;
  const series = stats?.revenue_series ?? [];
  const maxRev = Math.max(
    1,
    ...series.map((d) => Number.parseFloat(d.revenue) || 0),
  );

  return (
    <div className="space-y-8">
      {/* Header + Date Filters */}
      <div className="flex flex-col justify-between gap-4 border-b border-border pb-6 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold tracking-[0.2em] uppercase text-bronze">
            Studio Overview
          </p>
          <h1 className="mt-1 font-serif text-4xl text-ink">Analytics &amp; Inventory</h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {PRESET_DAYS.map((preset) => (
            <button
              key={preset.value}
              type="button"
              onClick={() => {
                setUseCustomRange(false);
                setDays(preset.value);
              }}
              className={`rounded-sm border px-3 py-1.5 text-xs font-medium cursor-pointer ${
                !useCustomRange && days === preset.value
                  ? "border-forest bg-forest text-canvas"
                  : "border-border bg-surface text-ink hover:border-ink"
              }`}
            >
              {preset.label}
            </button>
          ))}

          <div className="flex items-center gap-1.5">
            <input
              type="date"
              aria-label="Analytics start date"
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                if (e.target.value && endDate) setUseCustomRange(true);
              }}
              className="rounded-sm border border-border bg-surface px-2.5 py-1.5 text-xs text-ink"
            />
            <span className="text-xs text-muted">–</span>
            <input
              type="date"
              aria-label="Analytics end date"
              value={endDate}
              onChange={(e) => {
                setEndDate(e.target.value);
                if (startDate && e.target.value) setUseCustomRange(true);
              }}
              className="rounded-sm border border-border bg-surface px-2.5 py-1.5 text-xs text-ink"
            />
          </div>
        </div>
      </div>

      {statsQuery.isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, idx) => (
            <Skeleton key={idx} className="h-28 w-full" />
          ))}
        </div>
      ) : statsQuery.isError ? (
        <ErrorFallback
          error={statsQuery.error}
          title="Could not load dashboard metrics"
          onRetry={() => void statsQuery.refetch()}
        />
      ) : stats ? (
        <>
          {/* KPI Cards */}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-sm border border-border bg-surface p-5">
              <div className="flex items-center justify-between text-xs text-muted">
                <span>Total Revenue</span>
                <DollarSign className="h-4 w-4 text-forest" />
              </div>
              <p className="mt-3 font-serif text-3xl text-ink tabular-nums">
                {formatPrice(stats.overview.total_revenue)}
              </p>
              <p className="mt-1 text-xs text-muted tabular-nums">
                {formatPrice(stats.overview.period_revenue)} in selected window
              </p>
            </div>

            <div className="rounded-sm border border-border bg-surface p-5">
              <div className="flex items-center justify-between text-xs text-muted">
                <span>Orders</span>
                <ShoppingBag className="h-4 w-4 text-bronze" />
              </div>
              <p className="mt-3 font-serif text-3xl text-ink tabular-nums">
                {stats.overview.total_orders}
              </p>
              <p className="mt-1 text-xs text-muted tabular-nums">
                {stats.overview.paid_orders} paid &middot; AOV {formatPrice(stats.overview.average_order_value)}
              </p>
            </div>

            <div className="rounded-sm border border-border bg-surface p-5">
              <div className="flex items-center justify-between text-xs text-muted">
                <span>Customers</span>
                <Users className="h-4 w-4 text-forest" />
              </div>
              <p className="mt-3 font-serif text-3xl text-ink tabular-nums">
                {stats.overview.total_customers}
              </p>
              <p className="mt-1 text-xs text-muted tabular-nums">
                {stats.overview.active_customers} active accounts
              </p>
            </div>

            <div className="rounded-sm border border-border bg-surface p-5">
              <div className="flex items-center justify-between text-xs text-muted">
                <span>Inventory Health</span>
                <Package className="h-4 w-4 text-bronze" />
              </div>
              <p className="mt-3 font-serif text-3xl text-ink tabular-nums">
                {stats.overview.active_products} Products
              </p>
              <p className="mt-1 text-xs text-muted tabular-nums">
                {stats.overview.low_stock_count} low &middot; {stats.overview.out_of_stock_count} out of stock
              </p>
            </div>
          </div>

          {/* Revenue Trend SVG + Status Breakdown */}
          <div className="grid gap-6 lg:grid-cols-12">
            <section className="rounded-sm border border-border bg-surface p-6 lg:col-span-8">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="font-serif text-2xl text-ink">Revenue Trend</h2>
                  <p className="text-xs text-muted">
                    {stats.date_range.start_date} to {stats.date_range.end_date}
                  </p>
                </div>
                <span className="text-xs font-medium tabular-nums text-forest">
                  {stats.overview.period_orders} period orders
                </span>
              </div>

              <div className="mt-6">
                <svg
                  viewBox="0 0 600 180"
                  className="h-44 w-full overflow-visible"
                  role="img"
                  aria-label="Daily revenue bar chart"
                >
                  <line x1="0" y1="160" x2="600" y2="160" stroke="#E4E1D8" strokeWidth="1" />
                  {series.map((point, idx) => {
                    const barWidth = Math.max(4, Math.floor(560 / Math.max(1, series.length)) - 2);
                    const step = 600 / Math.max(1, series.length);
                    const value = Number.parseFloat(point.revenue) || 0;
                    const height = Math.max(value > 0 ? 6 : 2, (value / maxRev) * 140);
                    const x = idx * step + (step - barWidth) / 2;
                    const y = 160 - height;
                    return (
                      <rect
                        key={point.date}
                        x={x}
                        y={y}
                        width={barWidth}
                        height={height}
                        rx="1.5"
                        fill={value > 0 ? "#1C3D32" : "#E4E1D8"}
                      >
                        <title>
                          {point.date}: {formatPrice(point.revenue)} ({point.orders} orders)
                        </title>
                      </rect>
                    );
                  })}
                </svg>
              </div>
            </section>

            <section className="rounded-sm border border-border bg-surface p-6 lg:col-span-4">
              <h2 className="font-serif text-2xl text-ink">Order Breakdown</h2>
              {stats.status_breakdown.length === 0 ? (
                <p className="mt-4 text-sm text-muted">No orders in this window.</p>
              ) : (
                <ul className="mt-4 space-y-3">
                  {stats.status_breakdown.map((row) => (
                    <li key={row.status} className="flex items-center justify-between text-sm">
                      <span className="text-muted">{row.status.replace("_", " ")}</span>
                      <span className="font-semibold tabular-nums text-ink">{row.count}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          {/* Low Stock Alerts & Recent Audit Log */}
          <div className="grid gap-6 lg:grid-cols-12">
            <section className="rounded-sm border border-border bg-surface p-6 lg:col-span-7">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 text-bronze" />
                  <h2 className="font-serif text-2xl text-ink">Low &amp; Out-of-Stock Alerts</h2>
                </div>
                <Link
                  to="/admin/products?stock_status=low"
                  className={buttonClasses({ variant: "outline", size: "sm" })}
                >
                  Manage Stock
                </Link>
              </div>

              {stats.low_stock_alerts.length === 0 ? (
                <div className="mt-4">
                  <EmptyState
                    title="Inventory healthy"
                    description="All active variants currently have more than 5 units in stock."
                  />
                </div>
              ) : (
                <ul className="mt-4 divide-y divide-border">
                  {stats.low_stock_alerts.map((alert) => (
                    <li
                      key={alert.variant_id}
                      className="flex items-center justify-between gap-4 py-3 text-sm"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium text-ink">{alert.product_name}</p>
                        <p className="text-xs text-muted">
                          {alert.variant_label} &middot; SKU {alert.sku}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 rounded-sm border px-2.5 py-0.5 text-xs font-semibold tabular-nums ${
                          alert.stock_qty === 0
                            ? "border-[#A63A3A]/30 bg-[#A63A3A]/10 text-[#A63A3A]"
                            : "border-bronze/30 bg-bronze-soft text-bronze"
                        }`}
                      >
                        {alert.stock_qty === 0 ? "Out of stock" : `${alert.stock_qty} left`}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="rounded-sm border border-border bg-surface p-6 lg:col-span-5">
              <h2 className="font-serif text-2xl text-ink">Recent Admin Activity</h2>
              {auditQuery.isLoading ? (
                <Skeleton className="mt-4 h-36 w-full" />
              ) : auditQuery.data?.results.length === 0 ? (
                <p className="mt-4 text-sm text-muted">No recorded admin mutations yet.</p>
              ) : (
                <ul className="mt-4 space-y-3">
                  {auditQuery.data?.results.slice(0, 6).map((entry) => (
                    <li key={entry.id} className="border-b border-border pb-2.5 text-xs last:border-0">
                      <p className="font-medium text-ink">{entry.summary}</p>
                      <p className="mt-0.5 text-muted">
                        {entry.actor_email || "System"} &middot; {formatShortDate(entry.created_at)}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </>
      ) : null}
    </div>
  );
}
