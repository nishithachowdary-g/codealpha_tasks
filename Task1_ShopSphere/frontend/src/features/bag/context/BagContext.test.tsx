import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { BagProvider } from "@/features/bag/context/BagContext";
import { useBag } from "@/features/bag/context/useBag";

function createWrapper() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={client}>
        <BagProvider>{children}</BagProvider>
      </QueryClientProvider>
    );
  };
}

describe("BagContext", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("adds guest items, clamps quantities to maxStock, and computes subtotal", async () => {
    const { result } = renderHook(() => useBag(), { wrapper: createWrapper() });

    await act(async () => {
      await result.current.addItem(
        {
          variantId: "var-1",
          productSlug: "solis-anodized-desk-lamp",
          productName: "Solis Anodized Desk Lamp",
          brand: "Atelier Lumina",
          variantLabel: "Obsidian Matte",
          sku: "LUM-SOL-BLK",
          unitPrice: 249,
          maxStock: 2,
          imageUrl: null,
        },
        1,
      );
    });

    expect(result.current.totalCount).toBe(1);
    expect(result.current.subtotal).toBe(249);

    await act(async () => {
      await result.current.updateQuantity("var-1", 5);
    });

    expect(result.current.totalCount).toBe(2);
    expect(result.current.subtotal).toBe(498);

    await act(async () => {
      await result.current.removeItem("var-1");
    });

    expect(result.current.totalCount).toBe(0);
    expect(result.current.items).toHaveLength(0);
  });
});
