export type UserRole = "CUSTOMER" | "ADMIN";

export interface User {
  id: string;
  email: string;
  first_name: string;
  last_name: string;
  full_name: string;
  phone: string;
  role: UserRole;
  created_at: string;
}

export interface Address {
  id: string;
  label: string;
  full_name: string;
  phone: string;
  line1: string;
  line2: string;
  city: string;
  state: string;
  postal_code: string;
  country: string;
  is_default: boolean;
  created_at: string;
  updated_at: string;
}

export interface CategorySummary {
  id: string;
  name: string;
  slug: string;
}

export interface Category extends CategorySummary {
  description: string;
  parent_slug: string | null;
  sort_order: number;
  children: CategorySummary[];
}

export interface ProductImage {
  id: string;
  image: string;
  alt_text: string;
  is_primary: boolean;
  sort_order: number;
}

export interface ProductVariant {
  id: string;
  sku: string;
  label: string;
  attributes: Record<string, string>;
  price: string;
  stock_qty: number;
  in_stock: boolean;
  is_default: boolean;
}

export interface ProductListItem {
  id: string;
  name: string;
  slug: string;
  subtitle: string;
  brand: string;
  category: CategorySummary;
  base_price: string;
  compare_at_price: string | null;
  primary_image: ProductImage | null;
  total_stock: number;
  in_stock: boolean;
  average_rating: number | null;
  review_count: number;
  is_featured: boolean;
}

export interface ProductDetail extends ProductListItem {
  description: string;
  variants: ProductVariant[];
  images: ProductImage[];
  created_at: string;
}

export interface ProductReview {
  id: string;
  author_name: string;
  rating: number;
  title: string;
  comment: string;
  is_verified_purchase: boolean;
  created_at: string;
}

export interface PaginatedResponse<T> {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
}

export interface ProductFilterParams {
  category?: string;
  search?: string;
  min_price?: string;
  max_price?: string;
  in_stock?: boolean;
  brand?: string;
  is_featured?: boolean;
  ordering?: string;
  page?: number;
  page_size?: number;
}

export interface ApiErrorEnvelope {
  error?: {
    code?: string;
    message?: string;
    details?: Record<string, unknown>;
  };
}

export interface ServerCartItem {
  id: string;
  variant_id: string;
  product_id: string;
  product_slug: string;
  product_name: string;
  brand: string;
  variant_label: string;
  sku: string;
  unit_price: string;
  quantity: number;
  line_total: string;
  stock_qty: number;
  is_available: boolean;
  image_url: string | null;
}

export interface ServerCart {
  id: string;
  items: ServerCartItem[];
  item_count: number;
  subtotal: string;
  has_stock_issues: boolean;
  notices?: string[];
}

export interface ShippingAddressInput {
  full_name: string;
  phone: string;
  line1: string;
  line2?: string;
  city: string;
  state: string;
  postal_code: string;
  country: string;
}

export interface CheckoutPreview {
  items: Array<{
    variant_id: string;
    product_name: string;
    variant_label: string;
    sku: string;
    unit_price: string;
    quantity: number;
    line_total: string;
  }>;
  subtotal: string;
  shipping_cost: string;
  tax_amount: string;
  total_amount: string;
  free_shipping_threshold: string;
  currency: string;
  payment_options: {
    sandbox_simulator_enabled: boolean;
    stripe_test_configured: boolean;
  };
}

export type OrderStatus =
  | "PENDING_PAYMENT"
  | "PAID"
  | "PROCESSING"
  | "SHIPPED"
  | "DELIVERED"
  | "CANCELLED"
  | "REFUNDED";

export type PaymentStatus =
  | "UNPAID"
  | "PENDING"
  | "PAID"
  | "FAILED"
  | "REFUND_PENDING"
  | "REFUNDED";
export type PaymentProvider = "stripe_sandbox" | "sandbox_simulator";
export type TransactionStatus =
  | "INITIATED"
  | "REQUIRES_ACTION"
  | "SUCCEEDED"
  | "FAILED"
  | "CANCELLED"
  | "REFUNDED";

export interface OrderItem {
  id: string;
  product_name: string;
  product_slug: string;
  variant_label: string;
  sku: string;
  image_url_snapshot: string;
  unit_price: string;
  quantity: number;
  line_total: string;
}

export interface PaymentTransaction {
  id: string;
  provider: PaymentProvider;
  provider_reference: string;
  client_secret: string;
  amount: string;
  currency: string;
  status: TransactionStatus;
  failure_reason: string;
  refund_reference?: string;
  refunded_at?: string | null;
  created_at: string;
}

export interface OrderStatusHistoryItem {
  id: string;
  from_status: string;
  to_status: string;
  note: string;
  created_at: string;
}

export interface OrderSummary {
  id: string;
  order_number: string;
  status: OrderStatus;
  payment_status: PaymentStatus;
  subtotal: string;
  shipping_cost: string;
  tax_amount: string;
  total_amount: string;
  currency: string;
  stock_restored?: boolean;
  item_count: number;
  created_at: string;
}

export interface OrderDetail extends OrderSummary {
  shipping_snapshot: ShippingAddressInput;
  items: OrderItem[];
  transactions: PaymentTransaction[];
  status_history: OrderStatusHistoryItem[];
  updated_at: string;
}
