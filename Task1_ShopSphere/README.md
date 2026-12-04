# ShopSphere

Production-oriented, editorial full-stack e-commerce platform built with **React 19**, **TypeScript**, **Tailwind CSS 4**, **Three.js / React Three Fiber**, **Django REST Framework 3.18**, and **PostgreSQL 19**.

---

## Overview & Key Features

- **Editorial Storefront & Selective 3D:** Warm alabaster palette with deep forest and bronze accents, Motion transitions, GSAP hero choreography, and a WebGL Three.js hero sculpture ([LandingPage.tsx](frontend/src/features/catalog/pages/LandingPage.tsx)).
- **Catalog & Product Discovery:** Hierarchical categories, full-text search, price/stock/brand filtering, variant SKU selection, customer reviews, and recommendations.
- **Persistent Bag Drawer, Guest Merge & Wishlist:** The shopping bag is implemented as a global slide-over drawer (`BagDrawer`, accessible from the header on any route rather than a separate `/cart` page). Anonymous `localStorage` items automatically merge into the authenticated PostgreSQL cart on sign-in with server stock clamping.
- **Concurrency-Safe Checkout & Orders:** Deterministic PostgreSQL `select_for_update()` row locking prevents overselling, enforces idempotency keys, stores immutable line-item snapshots, and guarantees **single-execution stock restoration** on cancellation or refund.
- **Payments & Production Safety:** Supports Stripe Test Mode (`sk_test_` + HMAC-verified webhooks including `payment_intent.*`, `charge.refunded`, and `refund.updated`) and a dev/test Sandbox Payment Simulator that is **permanently disabled** in production (`config.settings.prod`).
- **Studio Admin Dashboard:** Role-protected (`/admin`) revenue & order analytics, low-stock alerts, product/variant/image CRUD, category management, verified order refunds, fulfillment state transitions, customer status controls, and an immutable `AdminAuditLog`.

---

## Technology Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React 19, TypeScript 6, Vite 8, Tailwind CSS 4, React Router 7, TanStack Query 5, Motion, GSAP, Three.js / React Three Fiber, Lucide React |
| **Backend** | Python 3.13–3.15, Django 6.1, Django REST Framework, SimpleJWT (rotation + blacklist), Argon2, Pillow, Stripe SDK, WhiteNoise, Gunicorn |
| **Database** | PostgreSQL 19 (`psycopg` v3) |
| **Quality & CI/CD** | Ruff, `pytest` / `pytest-django`, ESLint, Vitest, Testing Library, GitHub Actions, `pip-audit`, `npm audit` |
| **Deployment** | Docker + Compose (Nginx + Gunicorn), Render Blueprint (`render.yaml`), Vercel (`vercel.json`) / Netlify (`_redirects`) |

---

## Architecture & Repository Structure

Full architecture diagrams and design notes live in [docs/architecture.md](docs/architecture.md).

```mermaid
flowchart LR
    U["Browser (Desktop & Mobile)"] -->|"HTTPS"| FE["React / Vite SPA"]
    FE -->|"Bearer JWT + HttpOnly Cookie"| API["Django REST API (Gunicorn)"]
    API -->|"Row Locks & Transactions"| PG["PostgreSQL 19"]
    API -->|"PaymentIntent & Refund API"| STR["Stripe Test Mode"]
    STR -->|"HMAC Webhooks"| API
```

```text
CodeAlpha_ShopSphere/
├── .github/workflows/ci.yml      # Lint, PostgreSQL 19 pytest, ESLint, Vitest, build, audits, deploy gate
├── backend/
│   ├── apps/
│   │   ├── accounts/             # Custom User, Argon2, JWT cookies, addresses, bootstrap_admin
│   │   ├── analytics/            # Admin KPI stats, revenue series, low-stock alerts, audit log views
│   │   ├── cart/                 # Server cart, guest merge, wishlist
│   │   ├── catalog/              # Categories, products, variants, Pillow image validation, reviews
│   │   ├── common/               # Health/readiness checks, RBAC permissions, throttles, AdminAuditLog
│   │   └── orders/               # Atomic checkout, single stock restoration, Stripe/sandbox payments, refunds
│   ├── config/settings/          # base.py, dev.py, test.py, prod.py
│   ├── requirements/             # base.txt, dev.txt, prod.txt
│   ├── Dockerfile & entrypoint.sh
│   └── manage.py
├── docs/
│   ├── architecture.md           # System diagram & invariant documentation
│   ├── api.md                    # Endpoint reference
│   ├── demo-plan.md              # Recording script
│   └── screenshots/              # Verified UI captures
├── frontend/
│   ├── src/features/             # admin, auth, bag, catalog, checkout, orders, wishlist
│   ├── Dockerfile & nginx.conf
│   ├── vercel.json & public/_redirects
│   └── vite.config.ts
├── docker-compose.prod.yml       # Full-stack Nginx + Gunicorn + PostgreSQL 19 compose
├── render.yaml                   # Render backend + managed PostgreSQL Blueprint
├── .env.example                  # Local dev/test template
└── .env.production.example       # Cloud production template
```

---

## Screenshots

### Storefront & Studio Admin Walkthrough

| Homepage & Interactive 3D Hero | Product Catalog & Filters | Product Detail & Variant Stock |
| :---: | :---: | :---: |
| ![Homepage](screenshots/01-homepage.png)<br><sub>Editorial storefront landing page featuring the interactive Three.js hero lamp, category navigation, and live inventory highlights.</sub> | ![Product Catalog](screenshots/02-product-catalog.png)<br><sub>Filterable product catalog with category, price range, studio/brand, stock filtering, and sorting controls.</sub> | ![Product Details](screenshots/03-product-details.png)<br><sub>Product detail view with SKU-level variant selection, real-time stock indicator (`In stock — 25 ready to ship`), and bag actions.</sub> |

| Slide-Over Shopping Bag | Studio Admin Analytics & Inventory | Admin Order & Refund Management |
| :---: | :---: | :---: |
| ![Shopping Bag](screenshots/04-shopping-bag.png)<br><sub>Slide-over `BagDrawer` synced with PostgreSQL cart state, live quantity adjustments, subtotal calculation, and checkout handoff.</sub> | ![Admin Dashboard](screenshots/05-admin-dashboard.png)<br><sub>Role-protected Studio Admin overview displaying net revenue KPIs, order status breakdown, and low/out-of-stock health metrics.</sub> | ![Admin Orders](screenshots/06-admin-orders.png)<br><sub>Admin fulfillment console showing separate order status, payment status, and `Stock Restored` indicators across paid, cancelled, and refunded orders.</sub> |

### Responsive & Verification Captures

| Studio Admin (Desktop) | Catalog & Search | Verified Order Confirmation | Studio Admin (Mobile) |
| :---: | :---: | :---: | :---: |
| ![Admin Overview Desktop](docs/screenshots/admin-overview-desktop.png) | ![Catalog Mobile](docs/screenshots/catalog-mobile.png) | ![Order Detail Mobile](docs/screenshots/order-confirmed-mobile.png) | ![Admin Overview Mobile](docs/screenshots/admin-overview-mobile.png) |

---

## Local Setup & Database Migrations

### Prerequisites
- Python `3.13` – `3.15` (`py -3.15` on Windows)
- Node.js `24+` (`npm`)
- PostgreSQL `19` (or Docker Desktop)

### 1. Configure Environment Variables
```powershell
Copy-Item .env.example .env
```
Populate strong local credentials in `.env` (`DJANGO_SECRET_KEY`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`). Never commit `.env`.

### 2. PostgreSQL Setup
Create the application database and dedicated non-superuser role (`shopsphere_app`) if not already created:
```sql
CREATE USER shopsphere_app WITH PASSWORD 'your_strong_password';
CREATE DATABASE shopsphere OWNER shopsphere_app;
-- Optional dedicated test database owned by shopsphere_app (avoids granting CREATEDB):
CREATE DATABASE test_shopsphere OWNER shopsphere_app;
```

### 3. Backend Setup & Migrations
```powershell
cd backend
py -3.15 -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements/dev.txt
python manage.py migrate
python manage.py seed_catalog
python manage.py runserver 127.0.0.1:8000
```

### 4. Frontend Setup
```powershell
cd frontend
npm ci
npm run dev
```
Open `http://127.0.0.1:5173`. Vite proxies `/api` and `/media` to `http://127.0.0.1:8000`.

---

## Environment Variables

Templates are provided in [.env.example](.env.example) and [.env.production.example](.env.production.example):

| Variable | Scope | Description |
| :--- | :--- | :--- |
| `DJANGO_SETTINGS_MODULE` | Backend | `config.settings.dev`, `config.settings.test`, or `config.settings.prod` |
| `DJANGO_SECRET_KEY` | Backend | Minimum 32-char cryptographic secret (enforced by `prod.py`) |
| `DJANGO_ALLOWED_HOSTS` | Backend | Comma-separated hostnames (e.g. `api.example.com`) |
| `DATABASE_URL` or `DB_NAME`/`DB_USER`/`DB_PASSWORD`/`DB_HOST`/`DB_PORT` | Backend | PostgreSQL connection settings (`DB_SSLMODE=require` default in prod) |
| `CORS_ALLOWED_ORIGINS`, `CSRF_TRUSTED_ORIGINS` | Backend | Explicit HTTPS origins (wildcards `*` raise `ImproperlyConfigured`) |
| `COOKIE_SAMESITE`, `COOKIE_SECURE` | Backend | Refresh cookie flags (`None` + `True` for cross-origin production) |
| `DJANGO_MEDIA_ROOT`, `SERVE_MEDIA` | Backend | Media path and optional Gunicorn fallback serving on single-container PaaS |
| `PAYMENT_SANDBOX_MODE` | Backend | Simulator toggle (`False` hardcoded in `config.settings.prod`) |
| `STRIPE_PUBLISHABLE_KEY`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Backend | Strictly `sk_test_...` keys only (`sk_live_` explicitly rejected) |
| `DJANGO_SUPERUSER_EMAIL`, `DJANGO_SUPERUSER_PASSWORD` | Bootstrap | Optional env-based inputs for idempotent `bootstrap_admin` |
| `VITE_API_BASE_URL` | Frontend | API base URL (`/api/v1` for Nginx proxy, or `https://api.../api/v1`) |
| `VITE_STRIPE_PUBLISHABLE_KEY` | Frontend | Stripe test publishable key (`pk_test_...`) baked into the Vite bundle for PaymentElement (`pk_live_` rejected) |

---

## Admin & Demo Account Setup

No hardcoded demo credentials are committed to the repository. Create an admin operator idempotently using environment variables:

```powershell
$env:DJANGO_SUPERUSER_EMAIL = "admin@your-domain.com"
$env:DJANGO_SUPERUSER_PASSWORD = "Choose-A-Strong-Password!2026"
python manage.py bootstrap_admin
```
Or interactively with `python manage.py createsuperuser`. Standard customer accounts can register at `/register` or `/api/v1/auth/register/`.

---

## API Documentation

- Complete endpoint table: [docs/api.md](docs/api.md)
- Interactive Swagger UI (when running): `http://127.0.0.1:8000/api/v1/docs/`
- Health & readiness probes: `/api/v1/health/` and `/api/v1/ready/`

---

## Testing & Quality Checks

### Backend (PostgreSQL 19 + Ruff)
```powershell
cd backend
.\.venv\Scripts\ruff.exe check .
python manage.py makemigrations --check --dry-run
$env:TEST_USE_POSTGRES = "True"
.\.venv\Scripts\pytest.exe --reuse-db -v
```

### Frontend (ESLint, Vitest, TypeScript, Vite Build)
```powershell
cd frontend
npx eslint . --max-warnings=0
npm run test
npm run build
```

---

## Deployment Instructions

### Option A: Render (Backend + Managed PostgreSQL) + Vercel (Frontend)
1. **Backend on Render:** Import this repo using [render.yaml](render.yaml). Set `DJANGO_ALLOWED_HOSTS`, `CORS_ALLOWED_ORIGINS`, `CSRF_TRUSTED_ORIGINS`, `DJANGO_SUPERUSER_EMAIL`, `DJANGO_SUPERUSER_PASSWORD`, and Stripe test keys (`sk_test_...`, `whsec_...`) in the Render dashboard.
   - *Free-tier caveat:* Render Free Web Services sleep after idle periods, free databases expire after their trial window unless upgraded, and ephemeral filesystems lose uploaded media across redeploys unless a Render Persistent Disk is mounted at `DJANGO_MEDIA_ROOT` (or S3/R2 storage is configured).
2. **Frontend on Vercel:** Import `frontend/` as the root directory ([frontend/vercel.json](frontend/vercel.json) handles SPA rewrites and security headers), configure **both** environment variables for **Production** and **Preview** deployments in Vercel Project Settings -> Environment Variables, and trigger a redeploy so Vite compiles them into the bundle:
   - `VITE_API_BASE_URL=https://<your-render-service>.onrender.com/api/v1`
   - `VITE_STRIPE_PUBLISHABLE_KEY=pk_test_...` (Stripe Test Mode publishable key; never `pk_live_...` and never `sk_test_...`)
3. **One-Time Production Catalog Seeding (Render Free / No Shell):** Because Render Free does not include shell access, use the gated one-time bootstrap runbook in [docs/render-catalog-bootstrap.md](docs/render-catalog-bootstrap.md).
4. **CI/CD Gate:** Add `RENDER_DEPLOY_HOOK_URL` and `VERCEL_DEPLOY_HOOK_URL` secrets in GitHub to trigger deployments automatically only after [.github/workflows/ci.yml](.github/workflows/ci.yml) passes.

### Option B: Full-Stack Docker Compose (Nginx + Gunicorn + PostgreSQL 19)
```bash
cp .env.production.example .env   # Fill strong secrets & set DB_HOST=db
docker compose -f docker-compose.prod.yml up -d --build
```

---

## Known Limitations

- **Stripe Test Mode in Production Demo:** `config.settings.prod` permanently disables the Sandbox Simulator (`PAYMENT_SANDBOX_MODE = False`). The cloud demo is currently configured with Stripe Test Mode (`sk_test_...`, `whsec_...`, and Vercel `VITE_STRIPE_PUBLISHABLE_KEY=pk_test_...` targeting `/api/v1/payments/stripe-webhook/`). New deployments without Stripe test keys configured cleanly block checkout (`400 PAYMENT_NOT_CONFIGURED`) and display an unavailable notice in the UI.
- **No Standalone `/cart` Page Route:** Cart management uses the slide-over `BagDrawer` (header bag icon) and transitions directly into `/checkout`; navigating directly to `/cart` renders the styled `404` page.
- **Content-Security-Policy (CSP) Deferred to Per-Deployment Hosting Config:** [frontend/vercel.json](frontend/vercel.json) enforces `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, and `Referrer-Policy: strict-origin-when-cross-origin` without a hardcoded static `Content-Security-Policy`. Because the SPA relies on deployment-specific `VITE_API_BASE_URL` origins, Stripe Elements scripts/frames/API (`js.stripe.com`, `hooks.stripe.com`, `api.stripe.com`), Google Fonts, Three.js WebGL shaders, and inline styles mutated by GSAP/Motion, operators introducing CSP should validate with `Content-Security-Policy-Report-Only` against live Stripe 3DS flows for their specific domains.
- **Local Media Storage Without Object Storage CDN:** Uploaded product images default to `FileSystemStorage` (`DJANGO_MEDIA_ROOT`). Multi-instance cloud deployments should mount a shared persistent volume or swap `STORAGES["default"]` to S3/Cloudflare R2.
