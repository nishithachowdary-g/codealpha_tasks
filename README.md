# CodeAlpha Full-Stack Development Internship — Tasks Submission

This repository consolidates the completed full-stack engineering tasks for the **CodeAlpha December Batch** internship. Each project is preserved in its own directory alongside its source code, automated tests, documentation, and screenshots.

---

## Completed Tasks

| Task | Project | Live Demo | Original Repository | Folder |
| :--- | :--- | :--- | :--- | :--- |
| **Task 1** | **ShopSphere** — Full-Stack E-Commerce Platform | [shopsphere-storefront-coral.vercel.app](https://shopsphere-storefront-coral.vercel.app) | [nishithachowdary-g/CodeAlpha_ShopSphere](https://github.com/nishithachowdary-g/CodeAlpha_ShopSphere) | [`Task1_ShopSphere/`](Task1_ShopSphere/README.md) |
| **Task 4** | **RELAY** — Real-Time Video Conferencing & Collaboration | [relay-frontend-59a.pages.dev](https://relay-frontend-59a.pages.dev) | [nishithachowdary-g/RELAY](https://github.com/nishithachowdary-g/RELAY) | [`Task4_RELAY/`](Task4_RELAY/README.md) |

---

## Task 1 — ShopSphere

**ShopSphere** is a production-oriented full-stack e-commerce platform featuring an editorial storefront, interactive Three.js hero sculpture, variant SKU selection, persistent shopping bag with anonymous-to-authenticated merge, concurrency-safe checkout, and an admin operations console.

- **Technologies:** React 19, TypeScript, Vite, Tailwind CSS 4, Three.js / React Three Fiber, TanStack Query, Django, Django REST Framework, SimpleJWT, Argon2, PostgreSQL, Stripe Test Mode.
- **Key Features:**
  - Catalog discovery with hierarchical categories, filtering, sorting, and customer reviews.
  - Persistent slide-over `BagDrawer` with server-side stock clamping and guest-to-user cart merge.
  - Deterministic PostgreSQL row-locked (`select_for_update()`) checkout with idempotency keys and single-execution stock restoration on cancellation/refund.
  - Role-protected Studio Admin Dashboard with order fulfillment, verified refunds, and immutable `AdminAuditLog`.
- **Documentation:** See [`Task1_ShopSphere/README.md`](Task1_ShopSphere/README.md).

---

## Task 4 — RELAY

**RELAY** (*Conversations, without limits.*) is a zero-budget, real-time multi-participant video conferencing, screen-sharing, and collaborative whiteboarding platform built across three coordinated services.

- **Technologies:** React 18, TypeScript, Vite, Tailwind CSS 3, Zustand, Django 5, Django REST Framework, SimpleJWT, Node.js, Express, Socket.IO 4, WebRTC, Yjs CRDT, PostgreSQL (Neon) / SQLite.
- **Key Features:**
  - JWT authentication lifecycle (`POST /api/register/`, `POST /api/token/`, `POST /api/token/refresh/`, `POST /api/logout/` with refresh-token blacklisting), scoped auth rate limiting, and database-enforced case-insensitive email uniqueness.
  - Authenticated Socket.IO signaling server with per-client rate limiting (20 msg/s), room capacity caps, and server-side Yjs state sync.
  - Multi-participant WebRTC mesh (`RTCPeerConnection`), `RTCRtpSender.replaceTrack` screen sharing, `RTCDataChannel` media-state synchronization, and conflict-free Yjs collaborative whiteboard.
  - Connection recovery (`Retry Connection` + `reconnect_failed` handling), accessible media controls (`aria-pressed`, `aria-live="polite"`), and GitHub Actions CI.
- **Documentation:** See [`Task4_RELAY/README.md`](Task4_RELAY/README.md).

---

## Repository Structure

```text
codealpha_tasks/
├── README.md
├── .gitignore
├── Task1_ShopSphere/          # Task 1: Full-Stack E-Commerce Platform
└── Task4_RELAY/               # Task 4: Real-Time Collaboration Platform
```
