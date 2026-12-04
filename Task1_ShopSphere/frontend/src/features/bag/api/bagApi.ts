import { apiRequest } from "@/lib/apiClient";
import type { ServerCart } from "@/types/api";

export function fetchServerCart(): Promise<ServerCart> {
  return apiRequest<ServerCart>("/cart/");
}

export function addServerCartItem(variantId: string, quantity = 1): Promise<ServerCart> {
  return apiRequest<ServerCart>("/cart/items/", {
    method: "POST",
    body: { variant_id: variantId, quantity },
  });
}

export function updateServerCartItem(itemId: string, quantity: number): Promise<ServerCart> {
  return apiRequest<ServerCart>(`/cart/items/${encodeURIComponent(itemId)}/`, {
    method: "PATCH",
    body: { quantity },
  });
}

export function removeServerCartItem(itemId: string): Promise<ServerCart> {
  return apiRequest<ServerCart>(`/cart/items/${encodeURIComponent(itemId)}/`, {
    method: "DELETE",
  });
}

export function clearServerCart(): Promise<ServerCart> {
  return apiRequest<ServerCart>("/cart/", { method: "DELETE" });
}

export function mergeGuestCart(
  items: Array<{ variant_id: string; quantity: number }>,
): Promise<ServerCart> {
  return apiRequest<ServerCart>("/cart/merge/", {
    method: "POST",
    body: { items },
  });
}
