import { apiRequest } from "@/lib/apiClient";
import type {
  Category,
  PaginatedResponse,
  ProductDetail,
  ProductFilterParams,
  ProductListItem,
  ProductReview,
} from "@/types/api";

export function fetchCategories(): Promise<Category[]> {
  return apiRequest<Category[]>("/categories/");
}

export function fetchProducts(
  params: ProductFilterParams = {},
): Promise<PaginatedResponse<ProductListItem>> {
  return apiRequest<PaginatedResponse<ProductListItem>>("/products/", {
    query: {
      category: params.category,
      search: params.search,
      min_price: params.min_price,
      max_price: params.max_price,
      in_stock: params.in_stock ? "true" : undefined,
      brand: params.brand,
      is_featured: params.is_featured ? "true" : undefined,
      ordering: params.ordering,
      page: params.page,
      page_size: params.page_size,
    },
  });
}

export function fetchProductDetail(slug: string): Promise<ProductDetail> {
  return apiRequest<ProductDetail>(`/products/${encodeURIComponent(slug)}/`);
}

export function fetchProductRecommendations(slug: string): Promise<ProductListItem[]> {
  return apiRequest<ProductListItem[]>(
    `/products/${encodeURIComponent(slug)}/recommendations/`,
  );
}

export function fetchProductReviews(
  slug: string,
  page = 1,
): Promise<PaginatedResponse<ProductReview>> {
  return apiRequest<PaginatedResponse<ProductReview>>(
    `/products/${encodeURIComponent(slug)}/reviews/`,
    { query: { page } },
  );
}

export function createProductReview(
  slug: string,
  payload: { rating: number; title: string; comment: string },
): Promise<ProductReview> {
  return apiRequest<ProductReview>(`/products/${encodeURIComponent(slug)}/reviews/`, {
    method: "POST",
    body: payload,
  });
}
