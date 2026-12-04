import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Link, MemoryRouter, Route, Routes } from "react-router-dom";
import { vi } from "vitest";
import * as authApi from "@/features/auth/api/authApi";
import { AuthProvider } from "@/features/auth/context/AuthContext";
import { useAuth } from "@/features/auth/context/useAuth";
import { LoginPage } from "@/features/auth/pages/LoginPage";
import { RegisterPage } from "@/features/auth/pages/RegisterPage";
import * as ordersApi from "@/features/orders/api/ordersApi";
import { OrdersPage } from "@/features/orders/pages/OrdersPage";
import * as apiClient from "@/lib/apiClient";
import type { OrderSummary, PaginatedResponse, User } from "@/types/api";

vi.mock("@/features/auth/api/authApi");
vi.mock("@/features/orders/api/ordersApi");
vi.mock("@/lib/apiClient", async () => {
  const actual = await vi.importActual<typeof import("@/lib/apiClient")>("@/lib/apiClient");
  return {
    ...actual,
    refreshAccessToken: vi.fn(),
    setAccessToken: vi.fn(),
  };
});

const USER_A: User = {
  id: "user-a",
  email: "alice@example.com",
  first_name: "Alice",
  last_name: "Carter",
  full_name: "Alice Carter",
  phone: "555-0101",
  role: "CUSTOMER",
  created_at: "2026-11-27T12:00:00Z",
};

const USER_B: User = {
  id: "user-b",
  email: "bob@example.com",
  first_name: "Bob",
  last_name: "Stone",
  full_name: "Bob Stone",
  phone: "555-0202",
  role: "CUSTOMER",
  created_at: "2026-11-28T12:00:00Z",
};

function makeOrdersPage(orders: OrderSummary[]): PaginatedResponse<OrderSummary> {
  return {
    count: orders.length,
    next: null,
    previous: null,
    results: orders,
  };
}

function makeOrderSummary(orderNumber: string): OrderSummary {
  return {
    id: `ord-${orderNumber}`,
    order_number: orderNumber,
    status: "PAID",
    payment_status: "PAID",
    subtotal: "295.00",
    shipping_cost: "0.00",
    tax_amount: "23.60",
    total_amount: "318.60",
    currency: "USD",
    item_count: 1,
    created_at: "2026-11-27T12:00:00Z",
  };
}

function seedUserAndPublicCaches(client: QueryClient) {
  client.setQueryData(["order", USER_A.id, "SS-USER-A-001"], { order_number: "SS-USER-A-001" });
  client.setQueryData(["checkout", "preview", USER_A.id, []], { total_amount: "318.60" });
  client.setQueryData(["auth", "addresses"], [{ id: "addr-a" }]);
  client.setQueryData(["cart", USER_A.id], { item_count: 1 });
  client.setQueryData(["wishlist", USER_A.id], [{ id: "prod-1" }]);
  client.setQueryData(["admin", "orders", {}], { results: [] });

  client.setQueryData(["categories"], [{ id: "cat-1", name: "Lighting" }]);
  client.setQueryData(["products", "featured"], [{ id: "prod-1", name: "Solis Lamp" }]);
}

function expectUserCachesClearedAndPublicPreserved(client: QueryClient) {
  expect(client.getQueriesData({ queryKey: ["order"] })).toEqual([]);
  expect(client.getQueriesData({ queryKey: ["orders", USER_A.id] })).toEqual([]);
  expect(
    client
      .getQueriesData({ queryKey: ["orders"] })
      .every(([, data]) => data === undefined),
  ).toBe(true);
  expect(client.getQueriesData({ queryKey: ["checkout"] })).toEqual([]);
  expect(client.getQueriesData({ queryKey: ["auth"] })).toEqual([]);
  expect(client.getQueriesData({ queryKey: ["cart"] })).toEqual([]);
  expect(client.getQueriesData({ queryKey: ["wishlist"] })).toEqual([]);
  expect(client.getQueriesData({ queryKey: ["admin"] })).toEqual([]);

  expect(client.getQueryData(["categories"])).toEqual([{ id: "cat-1", name: "Lighting" }]);
  expect(client.getQueryData(["products", "featured"])).toEqual([
    { id: "prod-1", name: "Solis Lamp" },
  ]);
}

function HarnessNav() {
  const { logout, user } = useAuth();
  return (
    <div>
      <span data-testid="active-user">{user?.email ?? "guest"}</span>
      <Link to="/login?next=%2Forders">Go to Login</Link>
      <Link to="/register?next=%2Forders">Go to Register</Link>
      <button type="button" onClick={() => void logout()}>
        Sign Out
      </button>
    </div>
  );
}

function renderSessionApp(client: QueryClient) {
  return render(
    <QueryClientProvider client={client}>
      <AuthProvider>
        <MemoryRouter initialEntries={["/orders"]}>
          <HarnessNav />
          <Routes>
            <Route path="/orders" element={<OrdersPage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
          </Routes>
        </MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>,
  );
}

describe("AuthProvider user cache isolation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(apiClient.refreshAccessToken).mockResolvedValue("token-user-a");
    vi.mocked(authApi.fetchCurrentUser).mockResolvedValue(USER_A);
    vi.mocked(authApi.logoutUser).mockResolvedValue({ detail: "Signed out." });
  });

  it("clears User A caches synchronously on direct login to User B without prior logout", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { staleTime: 60_000, retry: false } },
    });
    seedUserAndPublicCaches(client);

    vi.mocked(ordersApi.fetchOrders).mockResolvedValueOnce(
      makeOrdersPage([makeOrderSummary("SS-USER-A-001")]),
    );

    const user = userEvent.setup();
    renderSessionApp(client);

    expect(await screen.findByText("SS-USER-A-001")).toBeInTheDocument();
    expect(screen.getByTestId("active-user")).toHaveTextContent("alice@example.com");

    // Navigate directly to /login?next=/orders while User A is still signed in
    await user.click(screen.getByRole("link", { name: "Go to Login" }));

    let resolveUserBOrders: ((val: PaginatedResponse<OrderSummary>) => void) | undefined;
    vi.mocked(ordersApi.fetchOrders).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveUserBOrders = resolve;
        }),
    );
    vi.mocked(authApi.loginUser).mockResolvedValueOnce({
      access: "token-user-b",
      user: USER_B,
    });

    await user.type(screen.getByLabelText(/Email Address/i), "bob@example.com");
    await user.type(screen.getByLabelText(/Password/i), "BobPassword!123");
    await user.click(screen.getByRole("button", { name: /Sign In/i }));

    // Before User B's orders resolve, User A's orders and private caches must already be cleared
    await waitFor(() => {
      expect(screen.getByTestId("active-user")).toHaveTextContent("bob@example.com");
      expect(vi.mocked(ordersApi.fetchOrders)).toHaveBeenCalledTimes(2);
      expect(resolveUserBOrders).toBeDefined();
    });
    expect(screen.queryByText("SS-USER-A-001")).not.toBeInTheDocument();
    expect(client.getQueriesData({ queryKey: ["orders", USER_A.id] })).toEqual([]);
    expect(client.getQueriesData({ queryKey: ["order"] })).toEqual([]);
    expect(client.getQueriesData({ queryKey: ["checkout"] })).toEqual([]);
    expect(client.getQueriesData({ queryKey: ["auth"] })).toEqual([]);
    expect(client.getQueriesData({ queryKey: ["cart"] })).toEqual([]);
    expect(client.getQueriesData({ queryKey: ["wishlist"] })).toEqual([]);
    expect(client.getQueriesData({ queryKey: ["admin"] })).toEqual([]);
    expect(client.getQueryData(["categories"])).toEqual([{ id: "cat-1", name: "Lighting" }]);

    resolveUserBOrders?.(makeOrdersPage([makeOrderSummary("SS-USER-B-002")]));

    expect(await screen.findByText("SS-USER-B-002")).toBeInTheDocument();
    expect(screen.queryByText("SS-USER-A-001")).not.toBeInTheDocument();
  });

  it("clears User A caches synchronously on direct registration of User B without prior logout", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { staleTime: 60_000, retry: false } },
    });
    seedUserAndPublicCaches(client);

    vi.mocked(ordersApi.fetchOrders)
      .mockResolvedValueOnce(makeOrdersPage([makeOrderSummary("SS-USER-A-001")]))
      .mockResolvedValueOnce(makeOrdersPage([]));

    const user = userEvent.setup();
    renderSessionApp(client);

    expect(await screen.findByText("SS-USER-A-001")).toBeInTheDocument();

    // Navigate directly to /register?next=/orders while User A is still signed in
    await user.click(screen.getByRole("link", { name: "Go to Register" }));

    vi.mocked(authApi.registerUser).mockResolvedValueOnce({
      access: "token-user-b",
      user: USER_B,
    });

    await user.type(screen.getByLabelText(/First Name/i), "Bob");
    await user.type(screen.getByLabelText(/Last Name/i), "Stone");
    await user.type(screen.getByLabelText(/Email Address/i), "bob@example.com");
    await user.type(screen.getByLabelText(/Password/i), "BobPassword!123");
    await user.click(screen.getByRole("button", { name: /Create Account/i }));

    expect(await screen.findByText(/No orders yet/i)).toBeInTheDocument();
    expect(screen.getByTestId("active-user")).toHaveTextContent("bob@example.com");
    expect(screen.queryByText("SS-USER-A-001")).not.toBeInTheDocument();
    expect(client.getQueriesData({ queryKey: ["orders", USER_A.id] })).toEqual([]);
    expect(client.getQueriesData({ queryKey: ["order"] })).toEqual([]);
    expect(client.getQueriesData({ queryKey: ["checkout"] })).toEqual([]);
    expect(client.getQueriesData({ queryKey: ["auth"] })).toEqual([]);
    expect(client.getQueriesData({ queryKey: ["cart"] })).toEqual([]);
    expect(client.getQueriesData({ queryKey: ["wishlist"] })).toEqual([]);
    expect(client.getQueriesData({ queryKey: ["admin"] })).toEqual([]);
    expect(client.getQueryData(["products", "featured"])).toEqual([
      { id: "prod-1", name: "Solis Lamp" },
    ]);
  });

  it("evicts user-scoped caches on logout while keeping public catalog caches intact", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { staleTime: 60_000, retry: false } },
    });
    seedUserAndPublicCaches(client);
    vi.mocked(ordersApi.fetchOrders).mockResolvedValueOnce(
      makeOrdersPage([makeOrderSummary("SS-USER-A-001")]),
    );

    const user = userEvent.setup();
    renderSessionApp(client);

    expect(await screen.findByText("SS-USER-A-001")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Sign Out" }));

    await waitFor(() => {
      expect(screen.getByTestId("active-user")).toHaveTextContent("guest");
    });
    expectUserCachesClearedAndPublicPreserved(client);
  });
});
