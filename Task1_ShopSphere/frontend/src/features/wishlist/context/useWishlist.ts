import { createContext, useContext } from "react";
import type { ProductListItem } from "@/types/api";

export interface WishlistContextValue {
  items: ProductListItem[];
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  isWishlisted: (productId: string) => boolean;
  toggleWishlist: (productId: string) => Promise<boolean>;
  removeItem: (productId: string) => Promise<void>;
  refetch: () => Promise<void>;
}

const FALLBACK_WISHLIST: WishlistContextValue = {
  items: [],
  isLoading: false,
  isError: false,
  error: null,
  isWishlisted: () => false,
  toggleWishlist: async () => false,
  removeItem: async () => {},
  refetch: async () => {},
};

export const WishlistContext = createContext<WishlistContextValue | null>(null);

export function useWishlist(): WishlistContextValue {
  return useContext(WishlistContext) ?? FALLBACK_WISHLIST;
}
