import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { vi } from "vitest";
import { BagDrawer } from "@/components/layout/BagDrawer";
import { AuthProvider } from "@/features/auth/context/AuthContext";
import { BagProvider } from "@/features/bag/context/BagContext";
import * as catalogApi from "@/features/catalog/api/catalogApi";
import { ProductDetailPage } from "@/features/catalog/pages/ProductDetailPage";

vi.mock("@/features/catalog/api/catalogApi");
vi.mock("@/lib/apiClient", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/apiClient")>();
  return {
    ...actual,
    refreshAccessToken: vi.fn().mockResolvedValue(null),
  };
});

describe("ProductDetailPage", () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.clearAllMocks();

    vi.mocked(catalogApi.fetchProductDetail).mockResolvedValue({
      id: "p1",
      name: "Monolith Mechanical Keyboard",
      slug: "monolith-mechanical-keyboard",
      subtitle: "Gasket-mounted 75% CNC keyboard",
      brand: "Forma Studio",
      category: { id: "cat-w", name: "Workspace", slug: "workspace" },
      base_price: "295.00",
      compare_at_price: null,
      primary_image: null,
      total_stock: 16,
      in_stock: true,
      average_rating: 4.9,
      review_count: 1,
      is_featured: true,
      description: "CNC-milled aluminum housing with brass weight.",
      created_at: "2026-11-27T12:00:00Z",
      images: [],
      variants: [
        {
          id: "v1",
          sku: "FRM-MON-TAC",
          label: "Sandstone / Tactile",
          attributes: {},
          price: "295.00",
          stock_qty: 16,
          in_stock: true,
          is_default: true,
        },
        {
          id: "v2",
          sku: "FRM-MON-LIN",
          label: "Slate / Linear",
          attributes: {},
          price: "295.00",
          stock_qty: 0,
          in_stock: false,
          is_default: false,
        },
      ],
    });
    vi.mocked(catalogApi.fetchProductRecommendations).mockResolvedValue([]);
    vi.mocked(catalogApi.fetchProductReviews).mockResolvedValue({
      count: 0,
      next: null,
      previous: null,
      results: [],
    });
  });

  it("switches variants, disables Add to Bag when sold out, and adds in-stock variant to BagDrawer", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const user = userEvent.setup();

    render(
      <QueryClientProvider client={client}>
        <AuthProvider>
          <BagProvider>
            <MemoryRouter initialEntries={["/products/monolith-mechanical-keyboard"]}>
              <Routes>
                <Route path="/products/:slug" element={<ProductDetailPage />} />
              </Routes>
              <BagDrawer />
            </MemoryRouter>
          </BagProvider>
        </AuthProvider>
      </QueryClientProvider>,
    );

    expect(
      await screen.findByRole("heading", { name: "Monolith Mechanical Keyboard" }),
    ).toBeInTheDocument();

    // Select out-of-stock variant
    await user.click(screen.getByRole("button", { name: /Slate \/ Linear/i }));
    expect(screen.getByRole("button", { name: /Out of Stock/i })).toBeDisabled();

    // Select in-stock variant and add to local bag
    await user.click(screen.getByRole("button", { name: /Sandstone \/ Tactile/i }));
    await user.click(screen.getByRole("button", { name: /Add to Bag/i }));

    expect(await screen.findByRole("dialog", { name: /Shopping bag/i })).toBeInTheDocument();
    expect(screen.getByText(/^Subtotal$/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Proceed to Checkout/i })).toBeInTheDocument();
  });

  it("renders styled placeholder when gallery image fails to load", async () => {
    vi.mocked(catalogApi.fetchProductDetail).mockResolvedValueOnce({
      id: "p2",
      name: "Solis Anodized Desk Lamp",
      slug: "solis-anodized-desk-lamp",
      subtitle: "Machined aluminum task luminaire",
      brand: "Atelier Lumina",
      category: { id: "cat-l", name: "Lighting", slug: "lighting" },
      base_price: "249.00",
      compare_at_price: null,
      primary_image: {
        id: "img-1",
        image: "https://api.example.com/media/products/2026/11/solis-anodized-desk-lamp.webp",
        alt_text: "Solis Studio",
        is_primary: true,
        sort_order: 0,
      },
      total_stock: 10,
      in_stock: true,
      average_rating: null,
      review_count: 0,
      is_featured: true,
      description: "Machined aluminum luminaire.",
      created_at: "2026-11-27T12:00:00Z",
      images: [
        {
          id: "img-1",
          image: "https://api.example.com/media/products/2026/11/solis-anodized-desk-lamp.webp",
          alt_text: "Solis Studio",
          is_primary: true,
          sort_order: 0,
        },
      ],
      variants: [
        {
          id: "v-sol",
          sku: "LUM-SOL-BLK",
          label: "Obsidian Matte",
          attributes: {},
          price: "249.00",
          stock_qty: 10,
          in_stock: true,
          is_default: true,
        },
      ],
    });

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <AuthProvider>
          <BagProvider>
            <MemoryRouter initialEntries={["/products/solis-anodized-desk-lamp"]}>
              <Routes>
                <Route path="/products/:slug" element={<ProductDetailPage />} />
              </Routes>
            </MemoryRouter>
          </BagProvider>
        </AuthProvider>
      </QueryClientProvider>,
    );

    const img = await screen.findByRole("img", { name: "Solis Studio" });
    fireEvent.error(img);

    expect(screen.queryByRole("img", { name: "Solis Studio" })).not.toBeInTheDocument();
    expect(screen.getByText("No studio photograph uploaded yet")).toBeInTheDocument();
  });
});
