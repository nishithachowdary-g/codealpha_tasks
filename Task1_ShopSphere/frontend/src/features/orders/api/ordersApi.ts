import { apiRequest } from "@/lib/apiClient";
import type {
  CheckoutPreview,
  OrderDetail,
  OrderSummary,
  PaginatedResponse,
  PaymentProvider,
  ShippingAddressInput,
} from "@/types/api";

export function previewCheckout(): Promise<CheckoutPreview> {
  return apiRequest<CheckoutPreview>("/checkout/preview/", {
    method: "POST",
  });
}

export function createOrder(
  payload: {
    shipping_address: ShippingAddressInput;
    payment_provider: PaymentProvider;
  },
  idempotencyKey: string,
): Promise<OrderDetail> {
  return apiRequest<OrderDetail>("/orders/", {
    method: "POST",
    body: payload,
    headers: {
      "Idempotency-Key": idempotencyKey,
    },
  });
}

export function fetchOrders(page = 1): Promise<PaginatedResponse<OrderSummary>> {
  return apiRequest<PaginatedResponse<OrderSummary>>("/orders/", {
    query: { page },
  });
}

export function fetchOrderDetail(orderNumber: string): Promise<OrderDetail> {
  return apiRequest<OrderDetail>(`/orders/${encodeURIComponent(orderNumber)}/`);
}

export function cancelOrder(orderNumber: string): Promise<OrderDetail> {
  return apiRequest<OrderDetail>(`/orders/${encodeURIComponent(orderNumber)}/cancel/`, {
    method: "POST",
  });
}

export function retryOrderPayment(
  orderNumber: string,
  paymentProvider: PaymentProvider,
): Promise<OrderDetail> {
  return apiRequest<OrderDetail>(`/orders/${encodeURIComponent(orderNumber)}/retry-payment/`, {
    method: "POST",
    body: { payment_provider: paymentProvider },
  });
}

export function confirmSandboxPayment(
  transactionId: string,
  action: "succeed" | "fail" | "require_action",
): Promise<OrderDetail> {
  return apiRequest<OrderDetail>("/payments/sandbox-confirm/", {
    method: "POST",
    body: { transaction_id: transactionId, action },
  });
}
