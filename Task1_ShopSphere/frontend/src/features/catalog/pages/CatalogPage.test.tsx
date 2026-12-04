import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { vi } from "vitest";
import * as catalogApi from "@/features/catalog/api/catalogApi";
import { CatalogPage } from "@/features/catalog/pages/CatalogPage";

vi.mock("@/features/catalog/api/catalogApi");

function renderCatalog(initialEntry = "/products") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <CatalogPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("CatalogPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(catalogApi.fetchCategories).mockResolvedValue([
      {
        id: "cat-1",
        name: "Lighting",
        slug: "lighting",
        description: "Architectural lamps",
        parent_slug: null,
        sort_order: 1,
        children: [],
      },
    ]);
  });

  it("renders backend products and updates query params when filtering by category", async () => {
    vi.mocked(catalogApi.fetchProducts).mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [
        {
          id: "p1",
          name: "Solis Anodized Desk Lamp",
          slug: "solis-anodized-desk-lamp",
          subtitle: "Task luminaire",
          brand: "Atelier Lumina",
          category: { id: "cat-1", name: "Lighting", slug: "lighting" },
          base_price: "249.00",
          compare_at_price: null,
          primary_image: null,
          total_stock: 10,
          in_stock: true,
          average_rating: null,
          review_count: 0,
          is_featured: true,
        },
      ],
    });

    const user = userEvent.setup();
    renderCatalog();

    expect(
      await screen.findByRole("heading", { name: "Solis Anodized Desk Lamp" }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Lighting" }));
    await waitFor(() => {
      expect(vi.mocked(catalogApi.fetchProducts)).toHaveBeenLastCalledWith(
        expect.objectContaining({ category: "lighting" }),
      );
    });
  });

  it("renders explicit ErrorFallback without faking products when API fails", async () => {
    vi.mocked(catalogApi.fetchProducts).mockRejectedValue(
      new Error("Backend database offline"),
    );

    renderCatalog();

    expect(await screen.findByRole("alert")).toHaveTextContent("Backend database offline");
  });

  it("renders EmptyState when zero products match filters", async () => {
    vi.mocked(catalogApi.fetchProducts).mockResolvedValue({
      count: 0,
      next: null,
      previous: null,
      results: [],
    });

    renderCatalog("/products?search=nonexistent");

    expect(await screen.findByText("No matching objects found")).toBeInTheDocument();
  });
});
