# ShopSphere REST API Reference (`/api/v1`)

Interactive OpenAPI / Swagger UI is served at `/api/v1/docs/` and the raw OpenAPI 3 schema at `/api/v1/schema/`.

## Health & Readiness

| Method | Endpoint | Auth | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/health/` | Public | DB connectivity probe (`200 ok` / `503 degraded`) |
| `GET` | `/api/v1/ready/` | Public | Readiness check: DB + zero pending migrations + gateway mode flags |

## Authentication & Customer Account

| Method | Endpoint | Auth | Purpose |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/auth/register/` | Public (throttled `5/min`) | Register customer (Argon2) + set `HttpOnly` refresh cookie |
| `POST` | `/api/v1/auth/login/` | Public (throttled `10/min`) | Issue access token + rotating `HttpOnly` refresh cookie |
| `POST` | `/api/v1/auth/refresh/` | Refresh Cookie (`30/min`) | Rotate refresh cookie, blacklist prior token, issue new access token |
| `POST` | `/api/v1/auth/logout/` | Refresh Cookie / Bearer | Blacklist refresh token and clear cookie |
| `GET, PATCH` | `/api/v1/auth/me/` | Bearer | Inspect or update non-privileged profile fields |
| `POST` | `/api/v1/auth/change-password/` | Bearer | Verify current password and update credentials |
| `GET, POST, PATCH, DELETE` | `/api/v1/auth/addresses/` | Bearer | User-scoped saved shipping addresses |

## Public Catalog & Reviews

| Method | Endpoint | Auth | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/categories/` | Public | Active category hierarchy tree |
| `GET` | `/api/v1/products/` | Public | Filter (`category`, `search`, `min_price`, `max_price`, `in_stock`, `brand`, `is_featured`), sort, paginate |
| `GET` | `/api/v1/products/{slug}/` | Public | Product detail, variants, stock status, images, rating summary |
| `GET` | `/api/v1/products/{slug}/recommendations/` | Public | Related in-category & featured objects |
| `GET, POST` | `/api/v1/products/{slug}/reviews/` | Read: Public / Write: Bearer | List reviews or submit one review per user per product |

## Cart, Wishlist, Checkout & Orders

| Method | Endpoint | Auth | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/cart/` | Bearer | User cart with server-computed line totals and stock warnings |
| `POST` | `/api/v1/cart/items/` | Bearer | Add variant to cart with stock cap validation |
| `PATCH, DELETE` | `/api/v1/cart/items/{item_id}/` | Bearer (Owner) | Update quantity (`0` deletes) or remove cart item |
| `POST` | `/api/v1/cart/merge/` | Bearer | Merge guest `localStorage` bag items on sign-in |
| `GET, POST, DELETE` | `/api/v1/wishlist/`, `/api/v1/wishlist/{product_id}/` | Bearer | Persistent wishlist management |
| `POST` | `/api/v1/checkout/preview/` | Bearer | Authoritative subtotal, shipping, tax, total, and available payment providers |
| `GET, POST` | `/api/v1/orders/` | Bearer (`20/min` POST) | Order history list or atomic idempotent order creation (`Idempotency-Key`) |
| `GET` | `/api/v1/orders/{order_number}/` | Bearer (Owner/Admin) | Full order detail with item snapshots, transactions, and timeline |
| `POST` | `/api/v1/orders/{order_number}/cancel/` | Bearer (Owner/Admin) | Cancel eligible order, process gateway refund if paid, restore stock once |
| `POST` | `/api/v1/orders/{order_number}/retry-payment/` | Bearer (Owner/Admin) | Retry failed `PENDING_PAYMENT` order without duplicating items |
| `POST` | `/api/v1/payments/sandbox-confirm/` | Bearer (Dev/Test only) | Server-verified simulator outcomes (`succeed`, `fail`, `require_action`) |
| `POST` | `/api/v1/payments/stripe-webhook/` | Stripe HMAC Signature | Verified webhook (`payment_intent.succeeded`, `payment_intent.payment_failed`, `charge.refunded`, `refund.updated`) |

## Studio Admin Endpoints (`IsAdminRole` Required)

| Method | Endpoint | Purpose |
| :--- | :--- | :--- |
| `GET` | `/api/v1/admin/stats/` | KPIs, daily `revenue_series`, `status_breakdown`, and `low_stock_alerts` (`days` or `start_date`/`end_date`) |
| `GET` | `/api/v1/admin/audit-logs/` | Paginated admin audit trail (`AdminAuditLog`) |
| `GET, POST, PATCH, DELETE` | `/api/v1/admin/categories/` | Category & subcategory management with `product_count` |
| `POST` | `/api/v1/admin/catalog/bootstrap-seed/` | Disabled-by-default (`404` when off) dual-factor (`Admin JWT` + `X-Catalog-Bootstrap-Token`) one-time initial catalog bootstrap |
| `GET, POST, PATCH, DELETE` | `/api/v1/admin/products/` | Admin product search & inventory filtering (`stock_status=in\|low\|out`) |
| `POST, PATCH, DELETE` | `/api/v1/admin/products/{id}/variants/` | Variant & SKU stock management |
| `POST, PATCH, DELETE` | `/api/v1/admin/products/{id}/images/` | Product image upload (`Pillow` validation), primary toggle, alt text, removal |
| `GET` | `/api/v1/admin/orders/`, `/api/v1/admin/orders/{order_number}/` | Filter & inspect all customer orders and transactions |
| `PATCH` | `/api/v1/admin/orders/{order_number}/status/` | Validated fulfillment & cancellation transitions (`PENDING_PAYMENT`/`PAID`/`PROCESSING`/`SHIPPED`/`DELIVERED`, plus `CANCELLED` from `PENDING_PAYMENT`/`PAID`/`PROCESSING` with gateway refund + single stock restoration; blocks blind `REFUNDED`) |
| `POST` | `/api/v1/admin/orders/{order_number}/refund/` | Gateway-verified refund issuance (`note`, optional `restore_stock` boolean defaulting to `true` and preserved across `charge.refunded`/`refund.updated` webhooks; enters `REFUND_PENDING` until confirmed when Stripe returns pending) |
| `GET, PATCH` | `/api/v1/admin/users/`, `/api/v1/admin/users/{id}/` | Customer analytics (`order_count`, `total_spent`) and account activation toggle |
