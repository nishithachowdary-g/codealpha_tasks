import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { vi } from "vitest";
import * as authApi from "@/features/auth/api/authApi";
import { AuthContext } from "@/features/auth/context/useAuth";
import { BagProvider } from "@/features/bag/context/BagContext";
import * as bagApi from "@/features/bag/api/bagApi";
import { CheckoutPage } from "@/features/checkout/pages/CheckoutPage";
import * as ordersApi from "@/features/orders/api/ordersApi";

vi.mock("@/features/auth/api/authApi");
vi.mock("@/features/bag/api/bagApi");
vi.mock("@/features/orders/api/ordersApi");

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

describe("CheckoutPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
  });

  it("prompts guests to sign in before checkout", () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <AuthContext.Provider
          value={{
            user: null,
            isInitializing: false,
            login: vi.fn(),
            register: vi.fn(),
            logout: vi.fn(),
            refreshUser: vi.fn(),
          }}
        >
          <BagProvider>
            <MemoryRouter initialEntries={["/checkout"]}>
              <CheckoutPage />
            </MemoryRouter>
          </BagProvider>
        </AuthContext.Provider>
      </QueryClientProvider>,
    );

    expect(screen.getByRole("heading", { name: /Sign in to Checkout/i })).toBeInTheDocument();
  });

  it("displays server-computed totals and places an idempotent order from saved address", async () => {
    vi.mocked(bagApi.fetchServerCart).mockResolvedValue({
      id: "cart-1",
      item_count: 1,
      subtotal: "249.00",
      has_stock_issues: false,
      items: [
        {
          id: "ci-1",
          variant_id: "v-1",
          product_id: "p-1",
          product_slug: "solis-anodized-desk-lamp",
          product_name: "Solis Anodized Desk Lamp",
          brand: "Atelier Lumina",
          variant_label: "Obsidian Matte",
          sku: "LUM-SOL-BLK",
          unit_price: "249.00",
          quantity: 1,
          line_total: "249.00",
          stock_qty: 10,
          is_available: true,
          image_url: null,
        },
      ],
    });
    vi.mocked(authApi.fetchAddresses).mockResolvedValue([
      {
        id: "addr-1",
        label: "Studio",
        full_name: "Alice Carter",
        phone: "555-0101",
        line1: "10 Oak Ave",
        line2: "",
        city: "Austin",
        state: "TX",
        postal_code: "78701",
        country: "US",
        is_default: true,
        created_at: "2026-11-27T12:00:00Z",
        updated_at: "2026-11-27T12:00:00Z",
      },
    ]);
    vi.mocked(ordersApi.previewCheckout).mockResolvedValue({
      items: [
        {
          variant_id: "v-1",
          product_name: "Solis Anodized Desk Lamp",
          variant_label: "Obsidian Matte",
          sku: "LUM-SOL-BLK",
          unit_price: "249.00",
          quantity: 1,
          line_total: "249.00",
        },
      ],
      subtotal: "249.00",
      shipping_cost: "18.00",
      tax_amount: "19.92",
      total_amount: "286.92",
      free_shipping_threshold: "250.00",
      currency: "USD",
      payment_options: {
        sandbox_simulator_enabled: true,
        stripe_test_configured: false,
      },
    });
    vi.mocked(ordersApi.createOrder).mockResolvedValue({
      id: "ord-1",
      order_number: "SS-20261127-ABC123",
      status: "PENDING_PAYMENT",
      payment_status: "PENDING",
      subtotal: "249.00",
      shipping_cost: "18.00",
      tax_amount: "19.92",
      total_amount: "286.92",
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
            user: MOCK_USER,
            isInitializing: false,
            login: vi.fn(),
            register: vi.fn(),
            logout: vi.fn(),
            refreshUser: vi.fn(),
          }}
        >
          <BagProvider>
            <MemoryRouter initialEntries={["/checkout"]}>
              <Routes>
                <Route path="/checkout" element={<CheckoutPage />} />
                <Route path="/orders/:orderNumber" element={<div>Order Confirmation Route</div>} />
              </Routes>
            </MemoryRouter>
          </BagProvider>
        </AuthContext.Provider>
      </QueryClientProvider>,
    );

    expect(await screen.findByText("$286.92")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Place Order/i }));

    await waitFor(() => {
      expect(vi.mocked(ordersApi.createOrder)).toHaveBeenCalledWith(
        expect.objectContaining({
          payment_provider: "sandbox_simulator",
          shipping_address: expect.objectContaining({ line1: "10 Oak Ave" }),
        }),
        expect.any(String),
      );
    });
    expect(await screen.findByText("Order Confirmation Route")).toBeInTheDocument();
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["orders"] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["products"] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["product"] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["admin", "products"] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["admin", "stats"] });
    expect(invalidateSpy).not.toHaveBeenCalledWith({ queryKey: ["categories"] });
  });

  it("hides sandbox simulator and blocks checkout when no payment provider is configured", async () => {
    vi.mocked(bagApi.fetchServerCart).mockResolvedValue({
      id: "cart-1",
      item_count: 1,
      subtotal: "249.00",
      has_stock_issues: false,
      items: [
        {
          id: "ci-1",
          variant_id: "v-1",
          product_id: "p-1",
          product_slug: "solis-anodized-desk-lamp",
          product_name: "Solis Anodized Desk Lamp",
          brand: "Atelier Lumina",
          variant_label: "Obsidian Matte",
          sku: "LUM-SOL-BLK",
          unit_price: "249.00",
          quantity: 1,
          line_total: "249.00",
          stock_qty: 10,
          is_available: true,
          image_url: null,
        },
      ],
    });
    vi.mocked(authApi.fetchAddresses).mockResolvedValue([]);
    vi.mocked(ordersApi.previewCheckout).mockResolvedValue({
      items: [
        {
          variant_id: "v-1",
          product_name: "Solis Anodized Desk Lamp",
          variant_label: "Obsidian Matte",
          sku: "LUM-SOL-BLK",
          unit_price: "249.00",
          quantity: 1,
          line_total: "249.00",
        },
      ],
      subtotal: "249.00",
      shipping_cost: "18.00",
      tax_amount: "19.92",
      total_amount: "286.92",
      free_shipping_threshold: "250.00",
      currency: "USD",
      payment_options: {
        sandbox_simulator_enabled: false,
        stripe_test_configured: false,
      },
    });

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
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
          <BagProvider>
            <MemoryRouter initialEntries={["/checkout"]}>
              <CheckoutPage />
            </MemoryRouter>
          </BagProvider>
        </AuthContext.Provider>
      </QueryClientProvider>,
    );

    expect(
      await screen.findByText(/Online payments are currently unavailable/i),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Sandbox Payment Simulator/i)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Place Order/i })).toBeDisabled();
  });
});
