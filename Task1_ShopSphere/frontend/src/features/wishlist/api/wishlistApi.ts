import { apiRequest } from "@/lib/apiClient";
import type { ProductListItem } from "@/types/api";

export function fetchWishlist(): Promise<ProductListItem[]> {
  return apiRequest<ProductListItem[]>("/wishlist/");
}

export function addToWishlist(
  productId: string,
): Promise<{ product_id: string; wishlisted: boolean }> {
  return apiRequest<{ product_id: string; wishlisted: boolean }>(
    `/wishlist/${encodeURIComponent(productId)}/`,
    { method: "POST" },
  );
}

export function removeFromWishlist(productId: string): Promise<void> {
  return apiRequest<void>(`/wishlist/${encodeURIComponent(productId)}/`, {
    method: "DELETE",
  });
}
