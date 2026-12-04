# One-Time Production Catalog Seeding Runbook (Render Free / Shell-Less Hosts)

Because Render's Free tier does not provide interactive Shell access, ShopSphere includes a disabled-by-default, database-locked one-time bootstrap endpoint:

`POST /api/v1/admin/catalog/bootstrap-seed/`

## Security Guarantees
- **Disabled by default:** Returns **HTTP 404** whenever `CATALOG_BOOTSTRAP_ENABLED=False`.
- **Dual-factor verification:** Requires **both** an active Admin JWT (`IsAdminRole`) **and** a separate `X-Catalog-Bootstrap-Token` HTTP header (>= 32 chars, non-placeholder, checked via `hmac.compare_digest`), plus `5/hour` rate throttling.
- **Cross-worker PostgreSQL row lock:** Acquires `SELECT ... FOR UPDATE` on the migration-created `CatalogBootstrapState` singleton (`singleton_key=1`) before checking completion (`completed_at`) or catalog emptiness (`Product.objects.exists()`). Missing singleton records fail closed (`409`).
- **Atomic rollback & immediate self-disable:** Runs `seed_catalog` inside `transaction.atomic()`, stamps `completed_at`, records an `AdminAuditLog` entry (`CATALOG_BOOTSTRAP_EXECUTED`), and commits atomically—immediately locking out all Gunicorn workers from any second execution. Any exception rolls back all DB changes without leaking secrets or internal tracebacks.

---

## Step 1: Configure Render Environment Variables

In the Render Dashboard (`shopsphere-api` -> **Environment**):
1. Ensure your initial admin credentials are set so `bootstrap_admin` has created your admin account on boot:
   - `DJANGO_SUPERUSER_EMAIL`
   - `DJANGO_SUPERUSER_PASSWORD`
2. Generate a fresh 32+ character random secret locally (never reuse `DJANGO_SECRET_KEY` or DB passwords, and never commit it):
   ```powershell
   # PowerShell example
   -join ((48..57) + (65..90) + (97..122) | Get-Random -Count 40 | ForEach-Object {[char]$_})
   ```
3. Temporarily set on `shopsphere-api`:
   - `CATALOG_BOOTSTRAP_ENABLED=True`
   - `CATALOG_BOOTSTRAP_SECRET=<your-generated-40-char-secret>`
   - `SERVE_MEDIA=True` (already configured in `render.yaml`)

---

## Step 2: Deploy & Verify Migrations

1. Push approved code to `main` (GitHub Actions passes -> Render deploys).
2. Confirm `GET https://<your-api-host>/api/v1/ready/` returns HTTP `200` with `"migrations_applied": true`. (This guarantees `catalog.0003` and the `catalog.0004` data migration creating `CatalogBootstrapState` succeeded.)

---

## Step 3: Execute One-Time Seeding Over HTTPS

Avoid query strings (which appear in HTTP access logs). Send credentials via HTTPS headers/JSON body in a transient terminal session:

```powershell
$ApiBase = "https://<your-api-host>/api/v1"
$LoginBody = @{
  email    = "<DJANGO_SUPERUSER_EMAIL>"
  password = "<DJANGO_SUPERUSER_PASSWORD>"
} | ConvertTo-Json

$LoginResp = Invoke-RestMethod -Method Post -Uri "$ApiBase/auth/login/" -ContentType "application/json" -Body $LoginBody
$AccessToken = $LoginResp.access

$Headers = @{
  Authorization              = "Bearer $AccessToken"
  "X-Catalog-Bootstrap-Token" = "<CATALOG_BOOTSTRAP_SECRET>"
}

Invoke-RestMethod -Method Post -Uri "$ApiBase/admin/catalog/bootstrap-seed/" -Headers $Headers
```

Expected response (`201 Created`):
```json
{
  "status": "seeded",
  "categories": 4,
  "products": 7,
  "bootstrap_locked": true
}
```

Confirm public catalog population:
```powershell
Invoke-RestMethod -Method Get -Uri "$ApiBase/products/"
```

---

## Step 4: Immediate Cleanup

1. The DB singleton lock immediately causes any second request to return `409 Conflict` across all Gunicorn workers.
2. **Immediately** return to Render Dashboard -> `shopsphere-api` -> **Environment**:
   - Set `CATALOG_BOOTSTRAP_ENABLED=False` (or delete it).
   - Delete `CATALOG_BOOTSTRAP_SECRET`.
3. Save changes cleanly so Render restarts with the endpoint permanently returning `HTTP 404`.

---

## Ephemeral Filesystem Note on Render Free

On Render Free Web Services (without a paid Persistent Disk or external object storage such as S3 / Cloudflare R2):
- **PostgreSQL catalog data** (`Category`, `Product`, `ProductVariant`, `ProductImage` metadata, `CatalogBootstrapState`, `AdminAuditLog`) persists permanently in the Render PostgreSQL database.
- **Copied image binaries** written into local `MEDIA_ROOT` during `seed_catalog` live on the container's ephemeral disk, so Render restarts, sleep/wake cycles, or redeploys wipe those local `.webp` copies while DB image paths remain. Adding a persistent volume or object storage later resolves media persistence without changing database models.
