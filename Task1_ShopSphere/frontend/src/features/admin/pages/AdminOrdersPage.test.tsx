import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { vi } from "vitest";
import * as adminApi from "@/features/admin/api/adminApi";
import type { AdminOrderDetail, AdminOrderSummary } from "@/features/admin/api/adminApi";
import { AdminOrdersPage } from "@/features/admin/pages/AdminOrdersPage";
import { ApiError } from "@/lib/apiClient";

vi.mock("@/features/admin/api/adminApi");

function makeOrderSummary(overrides: Partial<AdminOrderSummary> = {}): AdminOrderSummary {
  return {
    id: "ord-1",
    order_number: "SS-20261129-REF99",
    status: "PAID",
    payment_status: "PAID",
    subtotal: "95.00",
    shipping_cost: "18.00",
    tax_amount: "7.60",
    total_amount: "120.60",
    currency: "USD",
    stock_restored: false,
    item_count: 1,
    created_at: "2026-11-29T12:00:00Z",
    customer_email: "buyer@example.com",
    customer_name: "Sam Buyer",
    ...overrides,
  };
}

function makeOrderDetail(overrides: Partial<AdminOrderDetail> = {}): AdminOrderDetail {
  return {
    ...makeOrderSummary(),
    updated_at: "2026-11-29T12:00:00Z",
    allowed_transitions: ["PROCESSING", "SHIPPED", "CANCELLED"],
    shipping_snapshot: {
      full_name: "Sam Buyer",
      phone: "555-0100",
      line1: "10 Oak Ave",
      city: "Austin",
      state: "TX",
      postal_code: "78701",
      country: "US",
    },
    items: [
      {
        id: "item-1",
        product_name: "Meridian Valet Desk Tray",
        product_slug: "meridian-valet-desk-tray",
        variant_label: "Cognac Leather",
        sku: "FRM-MRD-COG",
        image_url_snapshot: "",
        unit_price: "95.00",
        quantity: 1,
        line_total: "95.00",
      },
    ],
    transactions: [
      {
        id: "tx-1",
        provider: "stripe_sandbox",
        provider_reference: "pi_test_ref_99",
        client_secret: "",
        amount: "120.60",
        currency: "USD",
        status: "SUCCEEDED",
        failure_reason: "",
        created_at: "2026-11-29T12:00:00Z",
      },
    ],
    status_history: [],
    ...overrides,
  };
}

function renderAdminOrders(client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  return {
    client,
    ...render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <AdminOrdersPage />
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  };
}

describe("AdminOrdersPage Refund Workflow", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useRealTimers();
  });

  it("displays separate order/payment/stock statuses and requires dialog confirmation before refunding", async () => {
    const user = userEvent.setup();
    vi.mocked(adminApi.fetchAdminOrders).mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [makeOrderSummary()],
    });
    vi.mocked(adminApi.fetchAdminOrderDetail).mockResolvedValue(makeOrderDetail());
    vi.mocked(adminApi.refundAdminOrder).mockResolvedValue(
      makeOrderDetail({
        status: "REFUNDED",
        payment_status: "REFUNDED",
        stock_restored: false,
        allowed_transitions: [],
      }),
    );

    const { client } = renderAdminOrders();
    const invalidateSpy = vi.spyOn(client, "invalidateQueries");

    expect(await screen.findByText(/Order: PAID/i)).toBeInTheDocument();
    expect(screen.getByText(/Payment: PAID/i)).toBeInTheDocument();
    expect(screen.getByText(/Stock Restored: No/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Inspect & Update/i }));
    expect(await screen.findByText(/Order Status: PAID/i)).toBeInTheDocument();
    expect(screen.getByText(/Payment Status: PAID/i)).toBeInTheDocument();
    expect(screen.getAllByText(/Stock Restored: No/i).length).toBeGreaterThanOrEqual(2);

    // Uncheck restore_stock and verify cancelling dialog does NOT fire API
    const stockCheckbox = screen.getByRole("checkbox", { name: /Restore item inventory once/i });
    await user.click(stockCheckbox);
    expect(stockCheckbox).not.toBeChecked();

    await user.click(screen.getByRole("button", { name: /Issue Verified Refund/i }));
    const dialog = await screen.findByRole("dialog", { name: /Confirm Verified Refund/i });
    expect(dialog).toHaveTextContent("SS-20261129-REF99");
    expect(dialog).toHaveTextContent("$120.60");
    expect(dialog).toHaveTextContent(/Item inventory will NOT be restored/i);

    await user.click(screen.getByRole("button", { name: /^Cancel$/i }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(vi.mocked(adminApi.refundAdminOrder)).not.toHaveBeenCalled();

    // Confirm refund now
    await user.click(screen.getByRole("button", { name: /Issue Verified Refund/i }));
    await user.click(await screen.findByRole("button", { name: /Confirm Refund/i }));

    await waitFor(() => {
      expect(vi.mocked(adminApi.refundAdminOrder)).toHaveBeenCalledWith("SS-20261129-REF99", {
        note: "",
        restore_stock: false,
      });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["orders"] });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["order"] });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["admin", "orders"] });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["admin", "stats"] });
    });
    expect(invalidateSpy).not.toHaveBeenCalledWith({ queryKey: ["products"] });
  });

  it("displays controlled error banner and closes dialog when refund request fails", async () => {
    const user = userEvent.setup();
    vi.mocked(adminApi.fetchAdminOrders).mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [makeOrderSummary()],
    });
    vi.mocked(adminApi.fetchAdminOrderDetail).mockResolvedValue(makeOrderDetail());
    vi.mocked(adminApi.refundAdminOrder).mockRejectedValue(
      new ApiError("Payment gateway error while processing the refund.", 502, "PAYMENT_GATEWAY_ERROR"),
    );

    renderAdminOrders();

    await user.click(await screen.findByRole("button", { name: /Inspect & Update/i }));
    await user.click(await screen.findByRole("button", { name: /Issue Verified Refund/i }));
    await user.click(await screen.findByRole("button", { name: /Confirm Refund/i }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Payment gateway error while processing the refund.");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("polls REFUND_PENDING orders and stops polling + syncs caches once REFUNDED", async () => {
    vi.useFakeTimers();
    const pendingDetail = makeOrderDetail({
      status: "PAID",
      payment_status: "REFUND_PENDING",
      stock_restored: false,
    });
    const confirmedDetail = makeOrderDetail({
      status: "REFUNDED",
      payment_status: "REFUNDED",
      stock_restored: true,
      allowed_transitions: [],
      transactions: [
        {
          id: "tx-1",
          provider: "stripe_sandbox",
          provider_reference: "pi_test_ref_99",
          client_secret: "",
          amount: "120.60",
          currency: "USD",
          status: "REFUNDED",
          failure_reason: "",
          refund_reference: "re_poll_confirmed_1",
          created_at: "2026-11-29T12:00:00Z",
        },
      ],
    });

    vi.mocked(adminApi.fetchAdminOrders).mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [makeOrderSummary({ payment_status: "REFUND_PENDING" })],
    });
    vi.mocked(adminApi.fetchAdminOrderDetail)
      .mockResolvedValueOnce(pendingDetail)
      .mockResolvedValueOnce(confirmedDetail);

    const { client } = renderAdminOrders();
    const invalidateSpy = vi.spyOn(client, "invalidateQueries");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });
    fireEvent.click(screen.getByRole("button", { name: /Inspect & Update/i }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });

    expect(screen.getByText(/Refund Pending Gateway Confirmation/i)).toBeInTheDocument();
    expect(vi.mocked(adminApi.fetchAdminOrderDetail)).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2550);
    });

    expect(vi.mocked(adminApi.fetchAdminOrderDetail)).toHaveBeenCalledTimes(2);
    expect(screen.getByText(/Payment Refunded/i)).toBeInTheDocument();
    expect(screen.getAllByText(/re_poll_confirmed_1/i).length).toBeGreaterThanOrEqual(1);
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["orders"] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["order"] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["products"] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["admin", "products"] });

    // Polling must stop once REFUNDED
    await act(async () => {
      await vi.advanceTimersByTimeAsync(6000);
    });
    expect(vi.mocked(adminApi.fetchAdminOrderDetail)).toHaveBeenCalledTimes(2);
  });

  it("stops REFUND_PENDING polling if polling request fails", async () => {
    vi.useFakeTimers();
    const pendingDetail = makeOrderDetail({
      status: "PAID",
      payment_status: "REFUND_PENDING",
      stock_restored: false,
    });

    vi.mocked(adminApi.fetchAdminOrders).mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [makeOrderSummary({ payment_status: "REFUND_PENDING" })],
    });
    vi.mocked(adminApi.fetchAdminOrderDetail)
      .mockResolvedValueOnce(pendingDetail)
      .mockRejectedValueOnce(new ApiError("Server error", 500));

    renderAdminOrders();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });
    fireEvent.click(screen.getByRole("button", { name: /Inspect & Update/i }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });

    expect(vi.mocked(adminApi.fetchAdminOrderDetail)).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2550);
    });
    expect(vi.mocked(adminApi.fetchAdminOrderDetail)).toHaveBeenCalledTimes(2);
    expect(screen.getByText(/Could not refresh refund status\. Polling stopped\./i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Refresh Status/i })).toBeInTheDocument();

    // Verify no further polling intervals fire
    await act(async () => {
      await vi.advanceTimersByTimeAsync(6000);
    });
    expect(vi.mocked(adminApi.fetchAdminOrderDetail)).toHaveBeenCalledTimes(2);
  });
});
