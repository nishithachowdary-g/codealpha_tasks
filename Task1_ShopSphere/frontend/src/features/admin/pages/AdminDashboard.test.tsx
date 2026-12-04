import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { vi } from "vitest";
import * as adminApi from "@/features/admin/api/adminApi";
import { RequireAdmin } from "@/features/admin/components/RequireAdmin";
import { AdminOrdersPage } from "@/features/admin/pages/AdminOrdersPage";
import { AdminOverviewPage } from "@/features/admin/pages/AdminOverviewPage";
import { AdminProductsPage } from "@/features/admin/pages/AdminProductsPage";
import { AuthContext } from "@/features/auth/context/useAuth";

vi.mock("@/features/admin/api/adminApi");

const CUSTOMER = {
  id: "u-cust",
  email: "customer@example.com",
  first_name: "Sam",
  last_name: "Buyer",
  full_name: "Sam Buyer",
  phone: "",
  role: "CUSTOMER" as const,
  created_at: "2026-11-27T12:00:00Z",
};

const ADMIN = {
  ...CUSTOMER,
  id: "u-admin",
  email: "admin@example.com",
  first_name: "Ada",
  last_name: "Admin",
  full_name: "Ada Admin",
  role: "ADMIN" as const,
};

describe("Admin Dashboard & Guard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("blocks non-admin customers from RequireAdmin routes", () => {
    render(
      <AuthContext.Provider
        value={{
          user: CUSTOMER,
          isInitializing: false,
          login: vi.fn(),
          register: vi.fn(),
          logout: vi.fn(),
          refreshUser: vi.fn(),
        }}
      >
        <MemoryRouter>
          <RequireAdmin>
            <div>Secret Admin Area</div>
          </RequireAdmin>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    expect(screen.getByText(/403 Forbidden/i)).toBeInTheDocument();
    expect(screen.queryByText("Secret Admin Area")).not.toBeInTheDocument();
  });

  it("renders analytics KPIs, low-stock alerts, and supports date filter switching", async () => {
    vi.mocked(adminApi.fetchAdminStats).mockResolvedValue({
      date_range: { start_date: "2026-11-21", end_date: "2026-11-27", days: 7 },
      overview: {
        total_revenue: "1250.00",
        period_revenue: "600.00",
        total_orders: 5,
        period_orders: 2,
        paid_orders: 4,
        pending_payment_orders: 1,
        average_order_value: "312.50",
        total_customers: 3,
        active_customers: 3,
        active_products: 7,
        total_categories: 4,
        total_variants: 11,
        low_stock_count: 1,
        out_of_stock_count: 1,
      },
      revenue_series: [{ date: "2026-11-27", orders: 2, revenue: "600.00" }],
      status_breakdown: [{ status: "PAID", count: 4 }],
      low_stock_alerts: [
        {
          variant_id: "v-1",
          product_id: "p-1",
          product_name: "Monolith Mechanical Keyboard",
          product_slug: "monolith-mechanical-keyboard",
          variant_label: "Slate / Linear",
          sku: "FRM-MON-LIN",
          stock_qty: 0,
          price: "295.00",
        },
      ],
    });
    vi.mocked(adminApi.fetchAdminAuditLogs).mockResolvedValue({
      count: 0,
      next: null,
      previous: null,
      results: [],
    });

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const user = userEvent.setup();

    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <AdminOverviewPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText("$1,250.00")).toBeInTheDocument();
    expect(screen.getByText("Monolith Mechanical Keyboard")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "7 Days" }));
    await waitFor(() => {
      expect(vi.mocked(adminApi.fetchAdminStats)).toHaveBeenLastCalledWith({ days: 7 });
    });
  });

  it("allows admin to inspect order and submit permitted status transition", async () => {
    vi.mocked(adminApi.fetchAdminOrders).mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [
        {
          id: "ord-1",
          order_number: "SS-20261127-ADM01",
          status: "PAID",
          payment_status: "PAID",
          subtotal: "249.00",
          shipping_cost: "18.00",
          tax_amount: "19.92",
          total_amount: "286.92",
          currency: "USD",
          item_count: 1,
          created_at: "2026-11-27T12:00:00Z",
          customer_email: "buyer@example.com",
          customer_name: "Sam Buyer",
        },
      ],
    });
    vi.mocked(adminApi.fetchAdminOrderDetail).mockResolvedValue({
      id: "ord-1",
      order_number: "SS-20261127-ADM01",
      status: "PAID",
      payment_status: "PAID",
      subtotal: "249.00",
      shipping_cost: "18.00",
      tax_amount: "19.92",
      total_amount: "286.92",
      currency: "USD",
      item_count: 1,
      created_at: "2026-11-27T12:00:00Z",
      updated_at: "2026-11-27T12:00:00Z",
      customer_email: "buyer@example.com",
      customer_name: "Sam Buyer",
      allowed_transitions: ["PROCESSING", "SHIPPED"],
      shipping_snapshot: {
        full_name: "Sam Buyer",
        phone: "555-0100",
        line1: "10 Oak Ave",
        city: "Austin",
        state: "TX",
        postal_code: "78701",
        country: "US",
      },
      items: [],
      transactions: [],
      status_history: [],
    });
    vi.mocked(adminApi.updateAdminOrderStatus).mockResolvedValue({
      id: "ord-1",
      order_number: "SS-20261127-ADM01",
      status: "PROCESSING",
      payment_status: "PAID",
      subtotal: "249.00",
      shipping_cost: "18.00",
      tax_amount: "19.92",
      total_amount: "286.92",
      currency: "USD",
      item_count: 1,
      created_at: "2026-11-27T12:00:00Z",
      updated_at: "2026-11-27T12:01:00Z",
      customer_email: "buyer@example.com",
      customer_name: "Sam Buyer",
      allowed_transitions: ["SHIPPED"],
      shipping_snapshot: {
        full_name: "Sam Buyer",
        phone: "555-0100",
        line1: "10 Oak Ave",
        city: "Austin",
        state: "TX",
        postal_code: "78701",
        country: "US",
      },
      items: [],
      transactions: [],
      status_history: [],
    });

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const invalidateSpy = vi.spyOn(client, "invalidateQueries");
    const user = userEvent.setup();

    render(
      <QueryClientProvider client={client}>
        <AuthContext.Provider
          value={{
            user: ADMIN,
            isInitializing: false,
            login: vi.fn(),
            register: vi.fn(),
            logout: vi.fn(),
            refreshUser: vi.fn(),
          }}
        >
          <MemoryRouter>
            <AdminOrdersPage />
          </MemoryRouter>
        </AuthContext.Provider>
      </QueryClientProvider>,
    );

    expect(await screen.findByText("SS-20261127-ADM01")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Inspect & Update/i }));

    expect(await screen.findByLabelText(/Permitted Next Status/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Update Order Status/i }));

    await waitFor(() => {
      expect(vi.mocked(adminApi.updateAdminOrderStatus)).toHaveBeenCalledWith(
        "SS-20261127-ADM01",
        expect.objectContaining({ status: "PROCESSING" }),
      );
    });
    // Non-cancelling fulfillment updates should not needlessly invalidate catalog product caches
    expect(invalidateSpy).not.toHaveBeenCalledWith({ queryKey: ["products"] });
    expect(invalidateSpy).not.toHaveBeenCalledWith({ queryKey: ["admin", "products"] });
  });

  it("displays per-variant SKU and stock summaries and refreshes inventory caches on admin refund", async () => {
    vi.mocked(adminApi.fetchAdminCategories).mockResolvedValue([]);
    vi.mocked(adminApi.fetchAdminProducts).mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [
        {
          id: "prod-1",
          category: "cat-1",
          category_name: "Audio",
          name: "Klang Field Reference Monitor",
          slug: "klang-field-reference-monitor",
          subtitle: "Studio monitor",
          description: "Reference acoustic monitor.",
          brand: "Klang Acoustics",
          base_price: "429.00",
          compare_at_price: null,
          is_featured: true,
          is_active: true,
          total_stock: 15,
          variants: [
            {
              id: "v-wal",
              sku: "KLG-FRM-WAL",
              label: "Walnut / Charcoal",
              attributes: {},
              price: "429.00",
              stock_qty: 9,
              in_stock: true,
              is_default: true,
              is_active: true,
            },
            {
              id: "v-ash",
              sku: "KLG-FRM-ASH",
              label: "Nordic Ash / Sand",
              attributes: {},
              price: "429.00",
              stock_qty: 6,
              in_stock: true,
              is_default: false,
              is_active: true,
            },
          ],
          images: [],
          created_at: "2026-11-27T12:00:00Z",
          updated_at: "2026-11-27T12:00:00Z",
        },
      ],
    });

    vi.mocked(adminApi.fetchAdminOrders).mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [
        {
          id: "ord-2",
          order_number: "SS-20261129-REF01",
          status: "PAID",
          payment_status: "PAID",
          subtotal: "429.00",
          shipping_cost: "0.00",
          tax_amount: "34.32",
          total_amount: "463.32",
          currency: "USD",
          item_count: 1,
          created_at: "2026-11-29T12:00:00Z",
          customer_email: "buyer@example.com",
          customer_name: "Sam Buyer",
        },
      ],
    });
    const baseDetail = {
      id: "ord-2",
      order_number: "SS-20261129-REF01",
      status: "PAID" as const,
      payment_status: "PAID" as const,
      subtotal: "429.00",
      shipping_cost: "0.00",
      tax_amount: "34.32",
      total_amount: "463.32",
      currency: "USD",
      item_count: 1,
      created_at: "2026-11-29T12:00:00Z",
      updated_at: "2026-11-29T12:00:00Z",
      customer_email: "buyer@example.com",
      customer_name: "Sam Buyer",
      allowed_transitions: ["PROCESSING" as const],
      shipping_snapshot: {
        full_name: "Sam Buyer",
        phone: "555-0100",
        line1: "10 Oak Ave",
        city: "Austin",
        state: "TX",
        postal_code: "78701",
        country: "US",
      },
      items: [],
      transactions: [],
      status_history: [],
    };
    vi.mocked(adminApi.fetchAdminOrderDetail).mockResolvedValue(baseDetail);
    vi.mocked(adminApi.refundAdminOrder).mockResolvedValue({
      ...baseDetail,
      status: "REFUNDED",
      payment_status: "REFUNDED",
      stock_restored: true,
    });

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const invalidateSpy = vi.spyOn(client, "invalidateQueries");
    const user = userEvent.setup();

    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <AdminProductsPage />
          <AdminOrdersPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText("Klang Field Reference Monitor")).toBeInTheDocument();
    expect(screen.getByText(/KLG-FRM-WAL/i)).toBeInTheDocument();
    expect(screen.getByText(/KLG-FRM-ASH/i)).toBeInTheDocument();

    await user.click(await screen.findByRole("button", { name: /Inspect & Update/i }));
    await user.click(await screen.findByRole("button", { name: /Issue Verified Refund/i }));
    await user.click(await screen.findByRole("button", { name: /Confirm Refund/i }));

    await waitFor(() => {
      expect(vi.mocked(adminApi.refundAdminOrder)).toHaveBeenCalled();
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["orders"] });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["order"] });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["products"] });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["product"] });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["admin", "products"] });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["admin", "stats"] });
    });
  });
});
