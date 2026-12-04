# RELAY Architecture Document

## 1. Monorepo Structure

```text
relay-monorepo/
├─ .github/workflows/ci.yml        # GitHub Actions CI (backend, frontend, signaling)
├─ .env.example                    # Example environment variables (placeholders only)
├─ package.json                    # npm workspaces root config
├─ packages/
│  ├─ frontend/                    # React 18 + TypeScript + Vite + Tailwind CSS
│  │  ├─ public/_redirects         # Cloudflare Pages SPA fallback
│  │  ├─ package.json
│  │  ├─ vite.config.ts
│  │  └─ src/
│  │     ├─ App.tsx                # Router, Dashboard, Room ID validation
│  │     ├─ components/            # Login, Register, PrivateRoute, MeetingRoom, Card, Button
│  │     ├─ hooks/                 # useSignalingSocket, useWebRTC, useWhiteboard
│  │     ├─ lib/                   # api.ts, jwt.ts, socket.ts
│  │     └─ store/authStore.ts     # Zustand JWT session & refresh state
│  ├─ backend/                     # Django 5 + DRF + SimpleJWT
│  │  ├─ manage.py
│  │  ├─ requirements.txt
│  │  └─ myproject/
│  │     ├─ settings.py
│  │     ├─ urls.py
│  │     ├─ wsgi.py
│  │     └─ users/                 # Health check, registration, JWT token views
│  └─ signaling/                   # Node.js + Express + Socket.IO + Yjs relay
│     ├─ package.json
│     ├─ index.js
│     └─ index.test.js
└─ docs/
   ├─ ARCHITECTURE.md
   ├─ ENVIRONMENT.md
   ├─ SETUP.md
   └─ TESTING.md
```

---

## 2. Implemented Architecture

### Frontend (`packages/frontend`)
- **Routing & Room Validation (`App.tsx`):** Uses `react-router-dom` (`BrowserRouter`) with `/login`, `/register`, `/` (Dashboard), and `/room/:roomId` protected by `PrivateRoute`. `validateRoomId` enforces non-empty trimmed room IDs up to 128 characters on both the Dashboard join form and direct `/room/:roomId` navigation.
- **Auth State (`store/authStore.ts`, `lib/jwt.ts`):** Stores `access` and `refresh` tokens in `localStorage`, decodes JWT claims (`userId`, `username`, `role`), proactively refreshes expiring access tokens via `ensureValidAccessToken()`, and exposes `authorizedFetch` in `lib/api.ts`.
- **API Client (`lib/api.ts`):** Calls `/api/register/`, `/api/token/`, and `/api/token/refresh/` directly in local dev (via Vite proxy) or prefixes `VITE_API_URL` in cross-origin production builds.
- **Meeting UI (`components/MeetingRoom.tsx`):** Coordinates `useSignalingSocket`, `useWebRTC`, and `useWhiteboard`. Exposes `aria-pressed` and descriptive `aria-label` attributes for microphone, camera, and screen-sharing controls, plus an `aria-live="polite"` region (`participant-live-region`) that diffs `remotePeers` by `userId` to announce joins/leaves without repeating state-only updates.

### Django Backend & Authentication (`packages/backend`)
- **Endpoints (`myproject/users/urls.py`):**
  - `GET /api/health/` — executes `SELECT 1` against the configured database; returns HTTP 200 (`database: "ok"`) or HTTP 503 (`database: "unavailable"`) without leaking credentials or exception text.
  - `POST /api/register/` — validates matching passwords, Django password validators, username uniqueness, and case-insensitive normalized email uniqueness (`transaction.atomic()` + `IntegrityError` handling returning HTTP 400), throttled by `auth_register` (`10/minute` default). Returns user profile plus `access` and `refresh` JWTs.
  - `POST /api/token/` — issues `access` and `refresh` HS256 JWTs containing `userId`, `username`, and `role` (`"host"` if `user.is_staff`, else `"attendee"`), throttled by `auth_login` (`10/minute` default).
  - `POST /api/token/refresh/` — rotates refresh tokens and blacklists used tokens (`ROTATE_REFRESH_TOKENS=True`, `BLACKLIST_AFTER_ROTATION=True`).
  - `POST /api/logout/` — requires `IsAuthenticated`; validates the submitted `refresh` token via `RefreshToken`, verifies `user_id` matches `request.user.id` (returning HTTP `403` on cross-user attempts without blacklisting the other user's token, and HTTP `400` on missing/malformed tokens without exposing token details), and calls `token.blacklist()`.
- **Database & Production Serving (`myproject/settings.py`):** Uses SQLite (`packages/db.sqlite3`) by default in local dev and PostgreSQL via `DATABASE_URL` (supporting `sslmode` query params or `DB_SSLMODE=require` in production). Migration `users/migrations/0001_email_ci_unique_index.py` enforces case-insensitive uniqueness at the database level via partial unique index `auth_user_email_lower_uniq` on `LOWER(email)` (`WHERE email <> ''`). Configured with `WhiteNoiseMiddleware`, `STATIC_ROOT`, `django-cors-headers` (`CORS_ALLOWED_ORIGINS`), and `gunicorn`.

### Socket.IO Signaling (`packages/signaling`)
- **Authentication:** `io.use` middleware verifies HS256 JWTs signed with `JWT_SECRET` and requires `userId` and `username` claims. In `NODE_ENV=production`, query-string tokens (`?token=...`) are rejected; clients must pass `handshake.auth.token` (or `Authorization: Bearer`).
- **Room & Relay Events (`index.js`):**
  - `GET /health` returns `{ status: "ok", message: "Signaling server is running" }`.
  - `join-room` / `leave-room`: validates room IDs (`<= 128` chars), enforces room capacity (`MAX_ROOM_PARTICIPANTS`, default `8`), deduplicates same-user sockets in participant lists, emits `turn-config`, `whiteboard-state`, and `participants-list` to the joiner, and broadcasts `user-joined` / `user-left`.
  - `offer`, `answer`, `ice-candidate`: validates room membership and routes payloads strictly to the targeted `targetId` within the same room.
  - `whiteboard-op`: validates `Uint8Array` / `ArrayBuffer` / `Buffer` updates (`<= 1 MB`), applies them to the room's server-side `Y.Doc`, and broadcasts to other room members.
  - **Rate Limiting:** Sliding-window per-socket rate limiter (`RATE_LIMIT_MAX=20` messages per `RATE_LIMIT_WINDOW_MS=1000` ms) emits `signaling-error` on excess and cleans up state on disconnect.

### WebRTC Mesh, Media-State Sync & Connection Recovery
- **Mesh Connections (`hooks/useWebRTC.ts`):** Creates one `RTCPeerConnection` per remote peer using STUN (`stun:stun.l.google.com:19302`) plus any `turn-config` received from signaling. Uses deterministic offerer negotiation to avoid glare, falls back to audio-only if no camera is found, and cleans up tracks/connections on leave or unmount.
- **Screen Sharing:** Replaces the outgoing video track on all peer senders (`replaceTrack`) and binds `onended` on the screen track to restore the camera track automatically.
- **Real-Time Media-State Sync:** Each peer opens a `relay-media-state` `RTCDataChannel` to broadcast `{ type: "media-state", micEnabled, cameraEnabled, isScreenSharing }` updates so remote tiles reflect mute/camera/screen status immediately.
- **Connection Recovery (`hooks/useSignalingSocket.ts`):** Handles `disconnect`, `connect_error` (refreshing expired JWTs automatically when an authentication error occurs), and Socket.IO Manager `reconnect_attempt` / `reconnect_failed`. In `error` state, `MeetingRoom` displays a **Retry Connection** button that reuses the existing socket with a refreshed token without duplicating sockets or `RTCPeerConnection`s.

### Collaborative Yjs Whiteboard (`hooks/useWhiteboard.ts`)
- Maintains a local `Y.Doc` (`strokes` `Y.Array`) rendered on an HTML5 `<canvas>` (`1200x500` logical resolution).
- Local strokes are encoded via `Y.encodeStateAsUpdate` / transaction diffs and emitted on `whiteboard-op`; incoming `whiteboard-state` and `whiteboard-op` binary updates are applied with `Y.applyUpdate` inside a `'remote'` transaction origin to prevent echo loops.

---

## 3. Security Boundaries

- **Shared JWT Secret:** Django (`SIMPLE_JWT["SIGNING_KEY"]`) and Signaling (`JWT_SECRET`) must share the same HS256 secret. Both services refuse to start in production mode if `JWT_SECRET` is `< 32` characters or a placeholder.
- **API & Signaling Abuse Protection:** Django enforces DRF `AnonRateThrottle` (`30/minute`), `UserRateThrottle` (`120/minute`), and `ScopedRateThrottle` (`auth_login` and `auth_register`, each defaulting to `10/minute`); Signaling enforces `20 msg/s` per socket and `8` participants per room.
- **CORS & Origin Restrictions:** Production HTTP CORS is restricted via `CORS_ALLOWED_ORIGINS` (Django) and `CLIENT_URL` (Signaling).
- **Transport Encryption:** Production Django enables `SECURE_SSL_REDIRECT`, HSTS, and secure session/CSRF cookies behind `SECURE_PROXY_SSL_HEADER`. WebRTC media uses DTLS-SRTP; signaling requires WSS/HTTPS in production.

---

## 4. Planned / Out-of-Scope Functionality (Not Yet Implemented)

The following items are **not implemented** in the current codebase and remain future work:
- **Peer-to-Peer / Chunked File Sharing** (`RTCDataChannel` file transfer or Django `/api/files/` endpoints).
- **Database-Backed `RoomMembership` / Host Moderation** (mute/kick controls enforced by a DB membership table).
- **Automated Coturn Deployment** (hourly `TURN_AUTH_SECRET` credential rotation; currently `TURN_URL`/`TURN_USER`/`TURN_PASSWORD` are static optional env vars).
- **SFU Media Routing, Recording, and Breakout Rooms.**
