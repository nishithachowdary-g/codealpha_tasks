"""URL routes for checkout, orders, and payments."""

from django.urls import path

from .views import (
    CheckoutPreviewView,
    OrderCancelView,
    OrderDetailView,
    OrderListCreateView,
    OrderRetryPaymentView,
    SandboxPaymentConfirmView,
    StripeWebhookView,
)

urlpatterns = [
    path("checkout/preview/", CheckoutPreviewView.as_view(), name="checkout-preview"),
    path("orders/", OrderListCreateView.as_view(), name="order-list-create"),
    path("orders/<str:order_number>/", OrderDetailView.as_view(), name="order-detail"),
    path("orders/<str:order_number>/cancel/", OrderCancelView.as_view(), name="order-cancel"),
    path(
        "orders/<str:order_number>/retry-payment/",
        OrderRetryPaymentView.as_view(),
        name="order-retry-payment",
    ),
    path(
        "payments/sandbox-confirm/",
        SandboxPaymentConfirmView.as_view(),
        name="payment-sandbox-confirm",
    ),
    path("payments/stripe-webhook/", StripeWebhookView.as_view(), name="stripe-webhook"),
]
