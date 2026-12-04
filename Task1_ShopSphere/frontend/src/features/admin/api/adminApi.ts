import { apiRequest } from "@/lib/apiClient";
import type {
  OrderDetail,
  OrderStatus,
  OrderSummary,
  PaginatedResponse,
  ProductImage,
  ProductVariant,
  UserRole,
} from "@/types/api";

export interface AdminStatsResponse {
  date_range: {
    start_date: string;
    end_date: string;
    days: number;
  };
  overview: {
    total_revenue: string;
    period_revenue: string;
    total_orders: number;
    period_orders: number;
    paid_orders: number;
    pending_payment_orders: number;
    average_order_value: string;
    total_customers: number;
    active_customers: number;
    active_products: number;
    total_categories: number;
    total_variants: number;
    low_stock_count: number;
    out_of_stock_count: number;
  };
  revenue_series: Array<{
    date: string;
    orders: number;
    revenue: string;
  }>;
  status_breakdown: Array<{
    status: OrderStatus;
    count: number;
  }>;
  low_stock_alerts: Array<{
    variant_id: string;
    product_id: string;
    product_name: string;
    product_slug: string;
    variant_label: string;
    sku: string;
    stock_qty: number;
    price: string;
  }>;
}

export interface AdminAuditLogEntry {
  id: string;
  actor_email: string | null;
  action: string;
  target_type: string;
  target_id: string;
  summary: string;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface AdminCategoryRecord {
  id: string;
  parent: string | null;
  parent_name: string | null;
  name: string;
  slug: string;
  description: string;
  is_active: boolean;
  sort_order: number;
  product_count: number;
  created_at: string;
}

export interface AdminProductRecord {
  id: string;
  category: string;
  category_name: string;
  name: string;
  slug: string;
  subtitle: string;
  description: string;
  brand: string;
  base_price: string;
  compare_at_price: string | null;
  is_featured: boolean;
  is_active: boolean;
  total_stock: number;
  variants: Array<ProductVariant & { is_active: boolean }>;
  images: ProductImage[];
  created_at: string;
  updated_at: string;
}

export interface AdminOrderSummary extends OrderSummary {
  customer_email: string;
  customer_name: string;
}

export interface AdminOrderDetail extends OrderDetail {
  customer_email: string;
  customer_name: string;
  allowed_transitions: OrderStatus[];
}

export interface AdminUserRecord {
  id: string;
  email: string;
  first_name: string;
  last_name: string;
  full_name: string;
  phone: string;
  role: UserRole;
  is_active: boolean;
  is_staff: boolean;
  order_count: number;
  total_spent: string;
  last_login: string | null;
  created_at: string;
}

export function fetchAdminStats(params: {
  days?: number;
  start_date?: string;
  end_date?: string;
} = {}): Promise<AdminStatsResponse> {
  return apiRequest<AdminStatsResponse>("/admin/stats/", {
    query: {
      days: params.days,
      start_date: params.start_date,
      end_date: params.end_date,
    },
  });
}

export function fetchAdminAuditLogs(page = 1): Promise<PaginatedResponse<AdminAuditLogEntry>> {
  return apiRequest<PaginatedResponse<AdminAuditLogEntry>>("/admin/audit-logs/", {
    query: { page },
  });
}

export function fetchAdminCategories(): Promise<AdminCategoryRecord[]> {
  return apiRequest<AdminCategoryRecord[]>("/admin/categories/");
}

export function createAdminCategory(payload: {
  name: string;
  slug?: string;
  parent?: string | null;
  description?: string;
  is_active?: boolean;
  sort_order?: number;
}): Promise<AdminCategoryRecord> {
  return apiRequest<AdminCategoryRecord>("/admin/categories/", {
    method: "POST",
    body: payload,
  });
}

export function updateAdminCategory(
  id: string,
  payload: Partial<{
    name: string;
    slug: string;
    parent: string | null;
    description: string;
    is_active: boolean;
    sort_order: number;
  }>,
): Promise<AdminCategoryRecord> {
  return apiRequest<AdminCategoryRecord>(`/admin/categories/${encodeURIComponent(id)}/`, {
    method: "PATCH",
    body: payload,
  });
}

export function deleteAdminCategory(id: string): Promise<void> {
  return apiRequest<void>(`/admin/categories/${encodeURIComponent(id)}/`, {
    method: "DELETE",
  });
}

export function fetchAdminProducts(params: {
  search?: string;
  category?: string;
  stock_status?: string;
  is_active?: string;
  page?: number;
} = {}): Promise<PaginatedResponse<AdminProductRecord>> {
  return apiRequest<PaginatedResponse<AdminProductRecord>>("/admin/products/", {
    query: params,
  });
}

export function createAdminProduct(payload: {
  category: string;
  name: string;
  slug?: string;
  subtitle?: string;
  description: string;
  brand?: string;
  base_price: string;
  compare_at_price?: string | null;
  is_featured?: boolean;
  is_active?: boolean;
  variants?: Array<{
    sku: string;
    label: string;
    price: string;
    stock_qty: number;
    is_default?: boolean;
  }>;
}): Promise<AdminProductRecord> {
  return apiRequest<AdminProductRecord>("/admin/products/", {
    method: "POST",
    body: payload,
  });
}

export function updateAdminProduct(
  id: string,
  payload: Partial<{
    category: string;
    name: string;
    slug: string;
    subtitle: string;
    description: string;
    brand: string;
    base_price: string;
    compare_at_price: string | null;
    is_featured: boolean;
    is_active: boolean;
  }>,
): Promise<AdminProductRecord> {
  return apiRequest<AdminProductRecord>(`/admin/products/${encodeURIComponent(id)}/`, {
    method: "PATCH",
    body: payload,
  });
}

export function deleteAdminProduct(id: string): Promise<void> {
  return apiRequest<void>(`/admin/products/${encodeURIComponent(id)}/`, {
    method: "DELETE",
  });
}

export function createAdminVariant(
  productId: string,
  payload: {
    sku: string;
    label: string;
    price: string;
    stock_qty: number;
    is_default?: boolean;
  },
): Promise<ProductVariant> {
  return apiRequest<ProductVariant>(
    `/admin/products/${encodeURIComponent(productId)}/variants/`,
    { method: "POST", body: payload },
  );
}

export function updateAdminVariant(
  productId: string,
  variantId: string,
  payload: Partial<{
    sku: string;
    label: string;
    price: string;
    stock_qty: number;
    is_default: boolean;
    is_active: boolean;
  }>,
): Promise<ProductVariant> {
  return apiRequest<ProductVariant>(
    `/admin/products/${encodeURIComponent(productId)}/variants/${encodeURIComponent(variantId)}/`,
    { method: "PATCH", body: payload },
  );
}

export function deleteAdminVariant(productId: string, variantId: string): Promise<void> {
  return apiRequest<void>(
    `/admin/products/${encodeURIComponent(productId)}/variants/${encodeURIComponent(variantId)}/`,
    { method: "DELETE" },
  );
}

export function uploadAdminProductImage(
  productId: string,
  formData: FormData,
): Promise<ProductImage> {
  return apiRequest<ProductImage>(
    `/admin/products/${encodeURIComponent(productId)}/images/`,
    { method: "POST", body: formData },
  );
}

export function patchAdminProductImage(
  productId: string,
  imageId: string,
  payload: { is_primary?: boolean; alt_text?: string },
): Promise<ProductImage> {
  return apiRequest<ProductImage>(
    `/admin/products/${encodeURIComponent(productId)}/images/${encodeURIComponent(imageId)}/`,
    { method: "PATCH", body: payload },
  );
}

export function deleteAdminProductImage(productId: string, imageId: string): Promise<void> {
  return apiRequest<void>(
    `/admin/products/${encodeURIComponent(productId)}/images/${encodeURIComponent(imageId)}/`,
    { method: "DELETE" },
  );
}

export function fetchAdminOrders(params: {
  status?: string;
  payment_status?: string;
  search?: string;
  page?: number;
} = {}): Promise<PaginatedResponse<AdminOrderSummary>> {
  return apiRequest<PaginatedResponse<AdminOrderSummary>>("/admin/orders/", {
    query: params,
  });
}

export function fetchAdminOrderDetail(orderNumber: string): Promise<AdminOrderDetail> {
  return apiRequest<AdminOrderDetail>(`/admin/orders/${encodeURIComponent(orderNumber)}/`);
}

export function updateAdminOrderStatus(
  orderNumber: string,
  payload: { status: OrderStatus; note?: string },
): Promise<AdminOrderDetail> {
  return apiRequest<AdminOrderDetail>(
    `/admin/orders/${encodeURIComponent(orderNumber)}/status/`,
    { method: "PATCH", body: payload },
  );
}

export function refundAdminOrder(
  orderNumber: string,
  payload: { note?: string; restore_stock?: boolean } = {},
): Promise<AdminOrderDetail> {
  return apiRequest<AdminOrderDetail>(
    `/admin/orders/${encodeURIComponent(orderNumber)}/refund/`,
    { method: "POST", body: payload },
  );
}

export function fetchAdminUsers(params: {
  search?: string;
  role?: string;
  is_active?: string;
  page?: number;
} = {}): Promise<PaginatedResponse<AdminUserRecord>> {
  return apiRequest<PaginatedResponse<AdminUserRecord>>("/admin/users/", {
    query: params,
  });
}

export function updateAdminUserStatus(
  userId: string,
  isActive: boolean,
): Promise<AdminUserRecord> {
  return apiRequest<AdminUserRecord>(`/admin/users/${encodeURIComponent(userId)}/`, {
    method: "PATCH",
    body: { is_active: isActive },
  });
}
