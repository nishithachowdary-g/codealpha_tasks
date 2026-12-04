# Environment Variable Reference

RELAY reads configuration from a root `.env` file in local development (via `python-dotenv` in Django and `dotenv` in Signaling) and from platform environment variables in production.

Refer to [.env.example](../.env.example) for a safe template. **Never commit `.env` or real secrets.**

---

## 1. Django Backend (`packages/backend/myproject/settings.py`)

| Variable | Required | Dev Default | Purpose & Production Notes |
| :--- | :--- | :--- | :--- |
| `DJANGO_DEBUG` | No | `True` | Set to `False` in production (`true`, `1`, `yes` enable debug). |
| `DJANGO_SECRET_KEY` | Yes (prod) | `django-insecure-change-me` | Django cryptographic key. When `DJANGO_DEBUG=False`, must be `>= 32` chars and not a placeholder. |
| `JWT_SECRET` | Yes (prod) | `signaling-secret` | HS256 signing key (`SIMPLE_JWT["SIGNING_KEY"]`). Must match Signaling `JWT_SECRET` and be `>= 32` chars in prod. |
| `DJANGO_ALLOWED_HOSTS` | Yes (prod) | `localhost,127.0.0.1` | Comma-separated allowed hostnames (required when `DJANGO_DEBUG=False`). |
| `CORS_ALLOWED_ORIGINS` | Yes (cross-origin prod) | `http://localhost:5173` (when `DEBUG=True`), else `""` | Comma-separated allowed frontend origins for `django-cors-headers`. |
| `DATABASE_URL` | No | SQLite (`packages/db.sqlite3`) | PostgreSQL connection URI (`postgres://` or `postgresql://`). Parses `sslmode` query param if present. |
| `DB_SSLMODE` | No | `require` (when `DEBUG=False` and no `sslmode` in `DATABASE_URL`) | Overrides PostgreSQL `OPTIONS["sslmode"]` when `DATABASE_URL` has no query param. |
| `JWT_ACCESS_TOKEN_LIFETIME` | No | `900` | Access token lifetime in seconds (15 minutes). |
| `JWT_REFRESH_TOKEN_LIFETIME` | No | `2592000` | Refresh token lifetime in seconds (30 days). |
| `DRF_THROTTLE_ANON` | No | `30/minute` | Optional override for DRF anonymous request rate limit. |
| `DRF_THROTTLE_USER` | No | `120/minute` | Optional override for DRF authenticated user rate limit. |
| `DRF_THROTTLE_LOGIN` | No | `10/minute` | Optional override for scoped login (`POST /api/token/`) rate limit (`auth_login`). |
| `DRF_THROTTLE_REGISTER` | No | `10/minute` | Optional override for scoped registration (`POST /api/register/`) rate limit (`auth_register`). |
| `DJANGO_SECURE_SSL_REDIRECT` | No | `True` (when `DEBUG=False`) | Redirects HTTP to HTTPS in production. |
| `DJANGO_SECURE_HSTS_SECONDS` | No | `31536000` (when `DEBUG=False`) | HSTS max-age in seconds. |
| `DJANGO_SECURE_HSTS_INCLUDE_SUBDOMAINS` | No | `True` (when `DEBUG=False`) | Includes subdomains in HSTS header. |
| `DJANGO_SESSION_COOKIE_SECURE` | No | `True` (when `DEBUG=False`) | Marks session cookie `Secure`. |
| `DJANGO_CSRF_COOKIE_SECURE` | No | `True` (when `DEBUG=False`) | Marks CSRF cookie `Secure`. |

---

## 2. Node.js Signaling Server (`packages/signaling/index.js`)

| Variable | Required | Dev Default | Purpose & Production Notes |
| :--- | :--- | :--- | :--- |
| `NODE_ENV` | Yes (prod) | `development` | When `production`, enforces strong `JWT_SECRET` and rejects query-string JWTs. |
| `PORT` | No | `3001` | HTTP/Socket.IO listening port (assigned automatically by Render in production). |
| `JWT_SECRET` | Yes (prod) | `signaling-secret` | HS256 verification key. Must match Django `JWT_SECRET` and be `>= 32` chars in prod. |
| `CLIENT_URL` | Yes (prod) | `http://localhost:5173` | Comma-separated allowed CORS origins for Socket.IO. |
| `MAX_ROOM_PARTICIPANTS` | No | `8` | Maximum concurrent participants per room. |
| `RATE_LIMIT_MAX` | No | `20` | Maximum client-originated signaling events per window. |
| `RATE_LIMIT_WINDOW_MS` | No | `1000` | Rate-limit sliding window duration in milliseconds. |
| `TURN_URL` | No | Unset | Optional TURN server URL (e.g. `turn:host:3478`) sent in `turn-config`. |
| `TURN_USER` | No | Unset | Optional TURN username (used when `TURN_URL` and `TURN_PASSWORD` are set). |
| `TURN_PASSWORD` | No | Unset | Optional TURN credential. |
| `TURN_AUTH_SECRET` | No | Unset | Documented in `.env.example` for future ephemeral Coturn credential rotation; not read by current runtime code. |

---

## 3. Frontend (`packages/frontend`, Vite Build-Time)

| Variable | Required | Dev Default | Purpose & Production Notes |
| :--- | :--- | :--- | :--- |
| `VITE_API_URL` | Yes (cross-origin prod) | Unset (`""`) | Base URL of the Django backend (e.g. `https://relay-backend.onrender.com`). Trailing slashes are stripped. Leave unset in dev to use Vite's `/api` proxy. |
| `VITE_SIGNALING_URL` | Yes (cross-origin prod) | Unset (`undefined`) | URL of the Socket.IO signaling server (e.g. `https://relay-signaling.onrender.com`). Leave unset in dev to use Vite's `/socket.io` proxy. |
