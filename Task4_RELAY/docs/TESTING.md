# Testing & Verification Guide

RELAY uses automated unit and integration suites across all three packages, backed by GitHub Actions CI ([.github/workflows/ci.yml](../.github/workflows/ci.yml)).

---

## 1. Automated Test Suites

### Backend (`packages/backend/myproject/users/tests.py`)
Run from `packages\backend`:
```powershell
python manage.py check
python manage.py test
```
**Coverage (26 tests):**
- Database-aware `/api/health/` endpoint (`200` with `database: "ok"`, `503` when DB check fails without leaking credentials or exception details).
- Registration (`POST /api/register/`): password hashing, JWT claims (`userId`, `username`, `role`), weak/mismatched password rejection, email normalization, case-insensitive duplicate email rejection, `IntegrityError` handling without HTTP 500, and database-level partial unique index `auth_user_email_lower_uniq` enforcement (`0001_email_ci_unique_index`).
- Login (`POST /api/token/`), host vs. attendee role claims, invalid credentials (`401`), and token refresh rotation (`POST /api/token/refresh/`).
- Server-side logout (`POST /api/logout/`): refresh-token blacklisting, rejection of blacklisted tokens on refresh (`401`), unauthenticated `401`, missing/malformed `400`, and cross-user `403` without blacklisting the other user's token.
- Production settings validation (`DJANGO_DEBUG=False`, missing/short `JWT_SECRET`, HTTPS security flags), DRF anonymous/user rate throttling (`429`), and scoped login/registration throttling (`10/minute` -> `429` on 11th request).

### Frontend (`packages/frontend/src/**/*.test.ts*`)
Run from `packages\frontend`:
```powershell
npm run type-check
npm test
npm run build
```
**Coverage (41 tests across 6 files, with `npm run type-check` and `npm run build` passing):**
- `lib/jwt.test.ts`: JWT decoding, expiration checks, and malformed token handling.
- `store/authStore.test.ts`: login/logout state, `localStorage` persistence, automatic token refresh, `POST /api/logout/` server-notifying `logoutSession`, concurrent logout deduplication, local token cleanup on network failure, and expired-access logout without refresh loops.
- `hooks/useWhiteboard.test.ts`: Yjs stroke encoding, remote update application, and board clearing.
- `hooks/useSignalingSocket.test.ts`: authenticated socket creation, JWT refresh on auth `connect_error`, invalid room ID rejection, `retryConnection` socket reuse, and Manager `reconnect_failed` handling + listener cleanup.
- `components/MeetingRoom.test.tsx`: multi-peer WebRTC offers/answers/ICE, screen-share `replaceTrack` + native stop restoration, `RTCDataChannel` media-state sync, audio-only fallback, `aria-pressed` toggles, `aria-live="polite"` participant announcements, and **Retry Connection** recovery.
- `App.test.tsx`: protected-route redirects, login/register/logout flows, and empty/`>128`-character room ID validation on Dashboard and direct `/room/:roomId` routes.

### Signaling (`packages/signaling/index.test.js`)
Run from `packages\signaling`:
```powershell
node --check index.js
npm test
```
**Coverage (17 tests):**
- `GET /health` endpoint.
- HS256 JWT authentication via `auth.token` / `query.token`, rejection of missing/expired/invalid tokens, and production startup enforcement (`JWT_SECRET >= 32` chars, query-token rejection).
- Room join idempotency, `whiteboard-state`, `turn-config`, `participants-list`, targeted `offer`/`answer`/`ice-candidate` relay, cross-room isolation, malformed payload safety, Yjs `whiteboard-op` sync, room capacity (`8`), and `20 msg/s` per-client sliding-window rate limiting with disconnect cleanup.

---

## 2. Live Deployment & Browser E2E Verification

### Live Cloud Deployment (`https://relay-frontend-59a.pages.dev`)
Manually tested against the deployed Cloudflare Pages + Render Free + Neon Free stack with **three independent participants**:
- Authentication and room joining.
- Screen sharing.
- Collaborative Yjs whiteboard synchronization.
- Participant state updates, disconnection, and reconnection behavior.

### Local Headless Browser E2E (Executed in Stage 6)
During Stage 6, a 3-participant Chromium headless browser E2E test was executed against live local Django, Signaling, and Vite dev servers using Chromium synthetic media flags (`--use-fake-ui-for-media-stream`, `--use-fake-device-for-media-stream`) and synthetic canvas/display-media mocks, verifying 3-peer WebRTC connections, bidirectional Yjs whiteboard sync, and screen-share track switching.

---

## 3. Not Yet Tested with Real Hardware / External Infrastructure

- **Physical webcam hardware:** Not tested because no camera was detected on the test laptop (audio-only fallback was exercised).
- **External TURN relay & restrictive NATs:** Cross-network / symmetric-NAT traversal using an external Coturn server (`TURN_URL`, `TURN_USER`, `TURN_PASSWORD`) has not been tested.

---

## 4. Visual Verification / Screenshots

Genuine screenshots captured from the live RELAY deployment (`https://relay-frontend-59a.pages.dev`) are stored in `docs/images/`:

![RELAY Sign In](images/login-register.png)
*Sign-in screen.*

![RELAY Dashboard](images/dashboard.png)
*Authenticated dashboard for instant room creation and room-ID entry.*

![RELAY Multi-Participant Meeting](images/meeting-multi-peer.png)
*Three-participant live WebRTC meeting with connection badges and synced mic status.*

![RELAY Screen Sharing](images/screen-share.png)
*Active screen sharing across connected participants.*

![RELAY Collaborative Whiteboard](images/whiteboard-sync.png)
*Meeting room whiteboard toolbar and canvas with view-only media fallback.*
