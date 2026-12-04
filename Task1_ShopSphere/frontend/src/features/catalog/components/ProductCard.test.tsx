import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { ProductCard } from "@/features/catalog/components/ProductCard";
import type { ProductListItem } from "@/types/api";

const baseProduct: ProductListItem = {
  id: "prod-1",
  name: "Solis Anodized Desk Lamp",
  slug: "solis-anodized-desk-lamp",
  subtitle: "Machined aluminum luminaire",
  brand: "Atelier Lumina",
  category: { id: "cat-1", name: "Lighting", slug: "lighting" },
  base_price: "249.00",
  compare_at_price: "289.00",
  primary_image: {
    id: "img-1",
    image: "/media/products/solis.webp",
    alt_text: "Solis Desk Lamp",
    is_primary: true,
    sort_order: 0,
  },
  total_stock: 12,
  in_stock: true,
  average_rating: 4.8,
  review_count: 5,
  is_featured: true,
};

describe("ProductCard", () => {
  it("renders product title, brand, formatted price, compare-at price, and rating", () => {
    render(
      <MemoryRouter>
        <ProductCard product={baseProduct} />
      </MemoryRouter>,
    );

    expect(screen.getByText("Atelier Lumina")).toBeInTheDocument();
    expect(screen.getByText("Solis Anodized Desk Lamp")).toBeInTheDocument();
    expect(screen.getByText("$249.00")).toBeInTheDocument();
    expect(screen.getByText("$289.00")).toBeInTheDocument();
    expect(screen.getByText("Featured")).toBeInTheDocument();
    expect(screen.getByText("4.8")).toBeInTheDocument();
  });

  it("renders Sold Out badge when product is out of stock", () => {
    render(
      <MemoryRouter>
        <ProductCard product={{ ...baseProduct, in_stock: false, total_stock: 0 }} />
      </MemoryRouter>,
    );

    expect(screen.getByText("Sold Out")).toBeInTheDocument();
  });

  it("replaces broken product image with styled placeholder on image load error", () => {
    render(
      <MemoryRouter>
        <ProductCard product={baseProduct} />
      </MemoryRouter>,
    );

    const img = screen.getByRole("img", { name: "Solis Desk Lamp" });
    fireEvent.error(img);

    expect(screen.queryByRole("img", { name: "Solis Desk Lamp" })).not.toBeInTheDocument();
    expect(screen.getAllByText("Solis Anodized Desk Lamp")).toHaveLength(2);
  });
});
