import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useEffect, type ReactNode } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { vi } from "vitest";
import { AuthContext } from "@/features/auth/context/useAuth";
import * as ordersApi from "@/features/orders/api/ordersApi";
import { OrderDetailPage } from "@/features/orders/pages/OrderDetailPage";
import * as stripeLib from "@/lib/stripe";
import type { OrderDetail, PaymentTransaction } from "@/types/api";

const mockConfirmPayment = vi.fn();
const mockStripe = {
  confirmPayment: mockConfirmPayment,
};
const mockElements = {};
let mockElementBehavior: "ready" | "loading" | "error" = "ready";

vi.mock("@/features/orders/api/ordersApi");
vi.mock("@/lib/stripe", () => ({
  getStripePromise: vi.fn(),
}));
vi.mock("@stripe/react-stripe-js", () => ({
  Elements: ({ children }: { children: ReactNode }) => (
    <div data-testid="stripe-elements-wrapper">{children}</div>
  ),
  PaymentElement: ({
    onReady,
    onLoadError,
  }: {
    onReady?: () => void;
    onLoadError?: () => void;
  }) => {
    useEffect(() => {
      if (mockElementBehavior === "ready") {
        onReady?.();
      } else if (mockElementBehavior === "error") {
        onLoadError?.();
      }
    }, [onReady, onLoadError]);
    return <div data-testid="stripe-payment-element">Mock Stripe Payment Element</div>;
  },
  useStripe: () => mockStripe,
  useElements: () => mockElements,
}));

const MOCK_USER = {
  id: "u1",
  email: "alice@example.com",
  first_name: "Alice",
  last_name: "Carter",
  full_name: "Alice Carter",
  phone: "555-0101",
  role: "CUSTOMER" as const,
  created_at: "2026-11-27T12:00:00Z",
};

function makeOrder(overrides: Partial<OrderDetail> = {}): OrderDetail {
  const defaultTx: PaymentTransaction = {
    id: "tx-1",
    provider: "stripe_sandbox",
    provider_reference: "pi_test_123456",
    client_secret: "pi_test_123456_secret_abc",
    amount: "318.60",
    currency: "USD",
    status: "INITIATED",
    failure_reason: "",
    created_at: "2026-11-27T12:00:00Z",
  };
  return {
    id: "ord-1",
    order_number: "SS-20261127-XYZ999",
    status: "PENDING_PAYMENT",
    payment_status: "PENDING",
    subtotal: "295.00",
    shipping_cost: "0.00",
    tax_amount: "23.60",
    total_amount: "318.60",
    currency: "USD",
    item_count: 1,
    created_at: "2026-11-27T12:00:00Z",
    updated_at: "2026-11-27T12:00:00Z",
    shipping_snapshot: {
      full_name: "Alice Carter",
      phone: "555-0101",
      line1: "10 Oak Ave",
      city: "Austin",
      state: "TX",
      postal_code: "78701",
      country: "US",
    },
    items: [
      {
        id: "oi-1",
        product_name: "Monolith Mechanical Keyboard",
        product_slug: "monolith-mechanical-keyboard",
        variant_label: "Sandstone / Tactile",
        sku: "FRM-MON-TAC",
        image_url_snapshot: "",
        unit_price: "295.00",
        quantity: 1,
        line_total: "295.00",
      },
    ],
    transactions: [defaultTx],
    status_history: [
      {
        id: "h-1",
        from_status: "",
        to_status: "PENDING_PAYMENT",
        note: "Order created",
        created_at: "2026-11-27T12:00:00Z",
      },
    ],
    ...overrides,
  };
}

function renderOrderPage(
  initialEntry = "/orders/SS-20261127-XYZ999",
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
) {
  return render(
    <QueryClientProvider client={client}>
      <AuthContext.Provider
        value={{
          user: MOCK_USER,
          isInitializing: false,
          login: vi.fn(),
          register: vi.fn(),
          logout: vi.fn(),
          refreshUser: vi.fn(),
        }}
      >
        <MemoryRouter initialEntries={[initialEntry]}>
          <Routes>
            <Route path="/orders/:orderNumber" element={<OrderDetailPage />} />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
}

describe("OrderDetailPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockElementBehavior = "ready";
    vi.mocked(stripeLib.getStripePromise).mockReturnValue(Promise.resolve({} as never));
  });

  it("handles sandbox payment confirmation and displays verified paid state", async () => {
    vi.mocked(ordersApi.fetchOrderDetail).mockResolvedValue(
      makeOrder({
        transactions: [
          {
            id: "tx-sim-1",
            provider: "sandbox_simulator",
            provider_reference: "sim_12345",
            client_secret: "",
            amount: "318.60",
            currency: "USD",
            status: "INITIATED",
            failure_reason: "",
            created_at: "2026-11-27T12:00:00Z",
          },
        ],
      }),
    );
    vi.mocked(ordersApi.confirmSandboxPayment).mockResolvedValue(
      makeOrder({ status: "PAID", payment_status: "PAID", transactions: [] }),
    );

    const user = userEvent.setup();
    renderOrderPage();

    expect(await screen.findByText(/Awaiting Payment Confirmation/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Approve Test Payment/i }));

    await waitFor(() => {
      expect(vi.mocked(ordersApi.confirmSandboxPayment)).toHaveBeenCalledWith(
        "tx-sim-1",
        "succeed",
      );
    });
  });

  it("renders Stripe PaymentElement loading state and disables submit until ready", async () => {
    mockElementBehavior = "loading";
    vi.mocked(ordersApi.fetchOrderDetail).mockResolvedValue(makeOrder());

    renderOrderPage();

    expect(await screen.findByText(/Complete Payment \(Stripe Test Mode\)/i)).toBeInTheDocument();
    expect(screen.getByLabelText("Loading payment form")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Pay \$318\.60/i })).toBeDisabled();
  });

  it("submits confirmPayment with return_url, awaits webhook verification without claiming Payment Confirmed prematurely, and updates once PAID", async () => {
    const pendingOrder = makeOrder();
    const paidOrder = makeOrder({
      status: "PAID",
      payment_status: "PAID",
      transactions: [
        {
          id: "tx-1",
          provider: "stripe_sandbox",
          provider_reference: "pi_test_123456",
          client_secret: "",
          amount: "318.60",
          currency: "USD",
          status: "SUCCEEDED",
          failure_reason: "",
          created_at: "2026-11-27T12:00:00Z",
        },
      ],
    });

    vi.mocked(ordersApi.fetchOrderDetail)
      .mockResolvedValueOnce(pendingOrder)
      .mockResolvedValueOnce(pendingOrder)
      .mockResolvedValueOnce(paidOrder);
    mockConfirmPayment.mockResolvedValue({
      paymentIntent: { id: "pi_test_123456", status: "succeeded" },
    });

    const user = userEvent.setup();
    renderOrderPage();

    const payButton = await screen.findByRole("button", { name: /Pay \$318\.60/i });
    await waitFor(() => expect(payButton).toBeEnabled());

    await user.click(payButton);

    await waitFor(() => {
      expect(mockConfirmPayment).toHaveBeenCalledWith({
        elements: mockElements,
        confirmParams: {
          return_url: `${window.location.origin}/orders/SS-20261127-XYZ999`,
        },
        redirect: "if_required",
      });
    });

    // Browser confirmation alone NEVER displays "Payment Confirmed" while webhook is pending
    expect(
      await screen.findByText(/Payment Submitted — Awaiting Webhook Verification/i),
    ).toBeInTheDocument();
    expect(screen.queryByText("Payment Confirmed")).not.toBeInTheDocument();

    // Refreshing once webhook updates server status reveals authoritative Payment Confirmed
    await user.click(screen.getByRole("button", { name: /Refresh Order Status/i }));
    expect(await screen.findByText("Payment Confirmed")).toBeInTheDocument();
    expect(screen.queryByTestId("stripe-payment-element")).not.toBeInTheDocument();
  });

  it("displays Stripe confirmation error and keeps payment form retryable", async () => {
    vi.mocked(ordersApi.fetchOrderDetail).mockResolvedValue(makeOrder());
    mockConfirmPayment.mockResolvedValue({
      error: { type: "card_error", message: "Your card was declined." },
    });

    const user = userEvent.setup();
    renderOrderPage();

    const payButton = await screen.findByRole("button", { name: /Pay \$318\.60/i });
    await waitFor(() => expect(payButton).toBeEnabled());

    await user.click(payButton);

    expect(await screen.findByRole("alert")).toHaveTextContent("Your card was declined.");
    expect(screen.queryByText("Payment Confirmed")).not.toBeInTheDocument();
    expect(screen.getByTestId("stripe-payment-element")).toBeInTheDocument();
  });

  it("does not trust redirect_status=succeeded without verified backend PAID state", async () => {
    vi.mocked(ordersApi.fetchOrderDetail).mockResolvedValue(makeOrder());

    renderOrderPage(
      "/orders/SS-20261127-XYZ999?payment_intent=pi_test_123456&payment_intent_client_secret=secret_tmp&redirect_status=succeeded",
    );

    expect(
      await screen.findByText(/Payment Submitted — Awaiting Webhook Verification/i),
    ).toBeInTheDocument();
    expect(screen.queryByText("Payment Confirmed")).not.toBeInTheDocument();
  });

  it("shows clear configuration notice when publishable key is unavailable", async () => {
    vi.mocked(stripeLib.getStripePromise).mockReturnValue(null);
    vi.mocked(ordersApi.fetchOrderDetail).mockResolvedValue(makeOrder());

    renderOrderPage();

    expect(await screen.findByText(/Stripe Checkout Unavailable/i)).toBeInTheDocument();
    expect(screen.queryByTestId("stripe-payment-element")).not.toBeInTheDocument();
  });

  it.each([
    ["PAID", { status: "PAID" as const, payment_status: "PAID" as const }],
    ["CANCELLED", { status: "CANCELLED" as const, payment_status: "PENDING" as const }],
    ["REFUNDED", { status: "REFUNDED" as const, payment_status: "REFUNDED" as const }],
  ])("hides Stripe payment controls for %s orders", async (_label, patch) => {
    vi.mocked(ordersApi.fetchOrderDetail).mockResolvedValue(makeOrder(patch));

    renderOrderPage();

    await screen.findByText("SS-20261127-XYZ999");
    expect(screen.queryByText(/Complete Payment \(Stripe Test Mode\)/i)).not.toBeInTheDocument();
    expect(screen.queryByTestId("stripe-payment-element")).not.toBeInTheDocument();
  });

  it("hides Stripe payment controls on FAILED orders and preserves retry flow", async () => {
    const failedOrder = makeOrder({
      status: "PENDING_PAYMENT",
      payment_status: "FAILED",
      transactions: [
        {
          id: "tx-failed",
          provider: "stripe_sandbox",
          provider_reference: "pi_test_failed",
          client_secret: "",
          amount: "318.60",
          currency: "USD",
          status: "FAILED",
          failure_reason: "Insufficient funds.",
          created_at: "2026-11-27T12:00:00Z",
        },
      ],
    });
    const retriedOrder = makeOrder({
      transactions: [
        {
          id: "tx-retry-2",
          provider: "stripe_sandbox",
          provider_reference: "pi_test_retry_2",
          client_secret: "pi_test_retry_2_secret_xyz",
          amount: "318.60",
          currency: "USD",
          status: "INITIATED",
          failure_reason: "",
          created_at: "2026-11-27T12:02:00Z",
        },
      ],
    });

    vi.mocked(ordersApi.fetchOrderDetail).mockResolvedValue(failedOrder);
    vi.mocked(ordersApi.retryOrderPayment).mockResolvedValue(retriedOrder);

    const user = userEvent.setup();
    renderOrderPage();

    expect(await screen.findByText("Insufficient funds.")).toBeInTheDocument();
    expect(screen.queryByTestId("stripe-payment-element")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Retry Payment/i }));
    await waitFor(() => {
      expect(vi.mocked(ordersApi.retryOrderPayment)).toHaveBeenCalledWith(
        "SS-20261127-XYZ999",
        "stripe_sandbox",
      );
    });
  });

  it("invalidates catalog and admin inventory queries when order becomes PAID, cancelled, or refunded, and skips on retry/mount", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const invalidateSpy = vi.spyOn(client, "invalidateQueries");
    const user = userEvent.setup();

    const pendingOrder = makeOrder();
    const paidOrder = makeOrder({
      status: "PAID",
      payment_status: "PAID",
      transactions: [
        {
          id: "tx-1",
          provider: "stripe_sandbox",
          provider_reference: "pi_test_123456",
          client_secret: "",
          amount: "318.60",
          currency: "USD",
          status: "SUCCEEDED",
          failure_reason: "",
          created_at: "2026-11-27T12:00:00Z",
        },
      ],
    });
    const cancelledOrder = makeOrder({
      status: "CANCELLED",
      payment_status: "REFUNDED",
      stock_restored: true,
      transactions: [],
    });

    vi.mocked(ordersApi.fetchOrderDetail)
      .mockResolvedValueOnce(pendingOrder)
      .mockResolvedValueOnce(paidOrder)
      .mockResolvedValueOnce(cancelledOrder);
    vi.mocked(ordersApi.cancelOrder).mockResolvedValueOnce(cancelledOrder);
    mockConfirmPayment.mockResolvedValue({
      paymentIntent: { id: "pi_test_123456", status: "succeeded" },
    });

    renderOrderPage("/orders/SS-20261127-XYZ999", client);

    const payButton = await screen.findByRole("button", { name: /Pay \$318\.60/i });
    await waitFor(() => expect(payButton).toBeEnabled());
    // Initial load must not invalidate catalog or admin inventory caches unnecessarily
    expect(invalidateSpy).not.toHaveBeenCalledWith({ queryKey: ["products"] });

    await user.click(payButton);
    expect(await screen.findByText("Payment Confirmed")).toBeInTheDocument();

    await waitFor(() => {
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["products"] });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["product"] });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["admin", "products"] });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["admin", "stats"] });
    });

    invalidateSpy.mockClear();
    await user.click(screen.getByRole("button", { name: /Cancel Order/i }));

    await waitFor(() => {
      expect(vi.mocked(ordersApi.cancelOrder)).toHaveBeenCalledWith("SS-20261127-XYZ999");
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["products"] });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["admin", "products"] });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["admin", "stats"] });
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: ["order", MOCK_USER.id, "SS-20261127-XYZ999"],
      });
    });
  });

  it("does not wastefully invalidate inventory caches on payment retry", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const invalidateSpy = vi.spyOn(client, "invalidateQueries");
    const user = userEvent.setup();

    const failedOrder = makeOrder({ status: "PENDING_PAYMENT", payment_status: "FAILED" });
    const retriedOrder = makeOrder();
    vi.mocked(ordersApi.fetchOrderDetail).mockResolvedValue(failedOrder);
    vi.mocked(ordersApi.retryOrderPayment).mockResolvedValueOnce(retriedOrder);

    renderOrderPage("/orders/SS-20261127-XYZ999", client);

    await user.click(await screen.findByRole("button", { name: /Retry Payment/i }));
    await waitFor(() => {
      expect(vi.mocked(ordersApi.retryOrderPayment)).toHaveBeenCalled();
    });
    expect(invalidateSpy).not.toHaveBeenCalledWith({ queryKey: ["products"] });
    expect(invalidateSpy).not.toHaveBeenCalledWith({ queryKey: ["admin", "products"] });
  });
});
