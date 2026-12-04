# ShopSphere System Architecture

## High-Level Architecture Diagram

```mermaid
flowchart LR
    U["Browser Client (Desktop & Mobile)"] -->|"HTTPS / TLS"| FE["React 19 + TypeScript SPA (Vite / Vercel / Nginx)"]
    FE -->|"REST JSON + Bearer JWT + HttpOnly Refresh Cookie"| API["Django 6.1 + DRF API (Gunicorn / WhiteNoise)"]
    API -->|"psycopg + Row-Level Locks (select_for_update)"| PG["PostgreSQL 19"]
    API -->|"PaymentIntent & Refund API"| STR["Stripe Test Mode API"]
    STR -->|"HMAC-Signed Webhooks (payment_intent.*, charge.refunded, refund.updated)"| API
    API -->|"Local Media / Persistent Disk / Volume"| MED["Product & Media Storage"]
    GH["GitHub Actions CI/CD"] -->|"Lint + PG19 Tests + Build + Security Audit"| API
    GH -->|"Deploy Gate on main"| FE
```

## Core Architectural Decisions

1. **Separated Auth Persistence:** Short-lived JWT access tokens remain in React memory, while rotating refresh tokens are stored in `HttpOnly` cookies (`SameSite=Lax` in local dev, `SameSite=None; Secure` in cross-origin HTTPS production). Refresh token rotation blacklists spent tokens via `rest_framework_simplejwt.token_blacklist`.
2. **Server-Authoritative Commerce:** All cart subtotals, shipping thresholds (`$250.00` free-shipping threshold / `$18.00` standard shipping), `8%` tax, and order totals are calculated on the backend from locked PostgreSQL `ProductVariant` rows.
3. **Concurrency-Safe Checkout & Single Stock Restoration:**
   - Checkout locks the user cart row and sorts locked `ProductVariant` primary keys deterministically to prevent deadlocks and overselling under concurrent checkout requests.
   - `Order` records immutable `OrderItem` line snapshots (`product_name`, `sku`, `unit_price`) plus `stock_restored` / `stock_restored_at` flags so cancellations and refunds restore stock strictly once.
4. **Gateway-Verified Refunds & Production Sandbox Lock:**
   - `config.settings.prod` hardcodes `PAYMENT_SANDBOX_MODE = False`, blocking all sandbox simulator endpoints and payloads in production.
   - Generic admin order status patching rejects direct transitions to `REFUNDED`. Verified refunds require either Stripe confirmation (`stripe.Refund.create` / signed `charge.refunded` or `refund.updated` webhook) or sandbox confirmation (in dev/test only).
5. **Admin RBAC & Audit Trail:** Administrative mutations require `role="ADMIN"` (`is_staff=True`) enforced via `IsAdminRole`, emitting immutable `AdminAuditLog` entries.
6. **Transport & Browser Security Headers:** Production backend responses enforce HSTS, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, HTTPS cookies, and explicit `CORS_ALLOWED_ORIGINS`. Static Vercel frontend config ([frontend/vercel.json](../frontend/vercel.json)) sets `X-Frame-Options`, `X-Content-Type-Options`, and `Referrer-Policy`, omitting a static `Content-Security-Policy` because `VITE_API_BASE_URL` varies per deployment and Stripe Elements (`js.stripe.com`, `api.stripe.com`, `hooks.stripe.com`), Google Fonts, Three.js WebGL/shaders, and GSAP/Motion inline styles require host-specific CSP tuning and live 3DS verification.
