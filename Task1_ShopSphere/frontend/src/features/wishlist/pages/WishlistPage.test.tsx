import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { vi } from "vitest";
import { AuthContext } from "@/features/auth/context/useAuth";
import { WishlistContext } from "@/features/wishlist/context/useWishlist";
import { WishlistPage } from "@/features/wishlist/pages/WishlistPage";

describe("WishlistPage", () => {
  it("renders saved wishlist items and calls removeItem", async () => {
    const removeItem = vi.fn().mockResolvedValue(undefined);
    const user = userEvent.setup();

    render(
      <AuthContext.Provider
        value={{
          user: {
            id: "u1",
            email: "alice@example.com",
            first_name: "Alice",
            last_name: "Carter",
            full_name: "Alice Carter",
            phone: "",
            role: "CUSTOMER",
            created_at: "2026-11-27T12:00:00Z",
          },
          isInitializing: false,
          login: vi.fn(),
          register: vi.fn(),
          logout: vi.fn(),
          refreshUser: vi.fn(),
        }}
      >
        <WishlistContext.Provider
          value={{
            items: [
              {
                id: "p1",
                name: "Halo Ambient Table Orb",
                slug: "halo-ambient-table-orb",
                subtitle: "Opal glass orb",
                brand: "Atelier Lumina",
                category: { id: "c1", name: "Lighting", slug: "lighting" },
                base_price: "185.00",
                compare_at_price: null,
                primary_image: null,
                total_stock: 14,
                in_stock: true,
                average_rating: null,
                review_count: 0,
                is_featured: false,
              },
            ],
            isLoading: false,
            isError: false,
            error: null,
            isWishlisted: () => true,
            toggleWishlist: vi.fn(),
            removeItem,
            refetch: vi.fn(),
          }}
        >
          <MemoryRouter>
            <WishlistPage />
          </MemoryRouter>
        </WishlistContext.Provider>
      </AuthContext.Provider>,
    );

    expect(screen.getByRole("heading", { name: "Halo Ambient Table Orb" })).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: "Remove Halo Ambient Table Orb" }),
    );
    expect(removeItem).toHaveBeenCalledWith("p1");
  });
});
