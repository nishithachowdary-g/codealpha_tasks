# RELAY

**Conversations, without limits.**

[![CI](https://img.shields.io/badge/CI-GitHub%20Actions-2088FF?logo=githubactions&logoColor=white)](.github/workflows/ci.yml)
[![Frontend](https://img.shields.io/badge/Frontend-React%2018%20%7C%20TypeScript%20%7C%20Vite-61DAFB?logo=react&logoColor=black)](packages/frontend/package.json)
[![Backend](https://img.shields.io/badge/Backend-Django%205%20%7C%20DRF-092E20?logo=django&logoColor=white)](packages/backend/requirements.txt)
[![Signaling](https://img.shields.io/badge/Signaling-Node.js%20%7C%20Socket.IO%204-339933?logo=nodedotjs&logoColor=white)](packages/signaling/package.json)
[![Whiteboard](https://img.shields.io/badge/Whiteboard-Yjs%20CRDT-blue)](packages/frontend/src/hooks/useWhiteboard.ts)

RELAY is a zero-budget, full-stack real-time video conferencing and collaboration monorepo built with **React**, **TypeScript**, **Django**, **Node.js / Socket.IO**, **WebRTC**, and **Yjs**.

---

## Table of Contents

- [Introduction](#introduction)
- [Problem & Solution](#problem--solution)
- [Key Features](#key-features)
- [Screenshots](#screenshots)
- [Technology Stack](#technology-stack)
- [Architecture Overview](#architecture-overview)
- [Repository Structure](#repository-structure)
- [How It Works](#how-it-works)
- [Prerequisites](#prerequisites)
- [Local Installation & Running Services](#local-installation--running-services)
- [Environment Configuration](#environment-configuration)
- [Testing](#testing)
- [Security Considerations](#security-considerations)
- [Current Limitations](#current-limitations)
- [Future Improvements](#future-improvements)
- [Project Status & Documentation](#project-status--documentation)

---

## Introduction

RELAY provides authenticated multi-participant WebRTC audio/video meetings, screen sharing, and conflict-free collaborative whiteboarding in a modular three-service architecture. It is designed to run cleanly on local hardware with SQLite and deploy on zero-budget cloud tiers without paid media servers or third-party auth SaaS.

## Problem & Solution

- **Problem:** Many real-time collaboration demos either rely on paid SaaS SDKs (for auth, signaling, or media), lack JWT enforcement on WebSocket connections, or mix unauthenticated signaling with fragile client-side state.
- **Solution:** RELAY separates identity/API management (Django + SimpleJWT), authenticated real-time signaling (Node.js + Socket.IO), and peer-to-peer media (WebRTC mesh + `RTCDataChannel` media-state sync + Yjs CRDT whiteboard) into three cohesive packages sharing a single `JWT_SECRET`.

## Key Features

- **JWT Authentication & Session Lifecycle:** User registration (`POST /api/register/`), login (`POST /api/token/`), rotating refresh tokens (`POST /api/token/refresh/`), and authenticated server-side logout (`POST /api/logout/` with ownership-checked refresh-token blacklisting), alongside custom `userId`, `username`, and `role` claims, database-enforced case-insensitive email uniqueness (`0001_email_ci_unique_index` / `auth_user_email_lower_uniq`), and scoped authentication rate throttling (`10/minute` default on login and registration).
- **Multi-Participant WebRTC Mesh:** Peer-to-peer audio/video connections using native `RTCPeerConnection` with polite-peer/deterministic offerer handling, audio-only fallback when no camera is present, and remote tile connection status.
- **Screen Sharing:** Live video track replacement (`RTCRtpSender.replaceTrack`) across all connected peers, automatic camera restoration when native browser sharing stops, and mid-session attachment for newly joined peers.
- **Real-Time Media-State Sync:** Microphone, camera, and screen-sharing states synchronized across peers over `RTCDataChannel`.
- **Collaborative Yjs Whiteboard:** Conflict-free shared HTML5 `<canvas>` drawing (`pen`, `eraser`, color picker, stroke size, clear board) backed by `Y.Doc` updates relayed over Socket.IO with late-joiner state sync.
- **Reliability & Accessibility:** Validated room IDs (1–128 chars), Socket.IO connection recovery (`Retry Connection` button + `reconnect_failed` handling), `aria-pressed` media toggles, and an `aria-live="polite"` participant announcement region.

## Screenshots

![RELAY Sign In](docs/images/login-register.png)
*JWT-authenticated sign-in screen.*

![RELAY Dashboard](docs/images/dashboard.png)
*Authenticated dashboard with instant room creation and validated room joining.*

![RELAY Multi-Participant Meeting](docs/images/meeting-multi-peer.png)
*Active three-participant WebRTC meeting with live connection status, audio-only fallback, and per-peer media state.*

![RELAY Screen Sharing](docs/images/screen-share.png)
*Live screen-sharing session using `RTCRtpSender.replaceTrack` with active sharing controls.*

![RELAY Collaborative Whiteboard](docs/images/whiteboard-sync.png)
*Meeting room controls and collaborative Yjs whiteboard canvas (`Pen`, `Eraser`, `Colour`, `Stroke size`, `Clear board`) with view-only media fallback.*

## Technology Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React 18, TypeScript, Vite 5, Tailwind CSS 3, Zustand, React Router 7, Socket.IO Client 4, Yjs |
| **Backend** | Python 3.12+, Django 5.1, Django REST Framework, SimpleJWT, `django-cors-headers`, WhiteNoise, Gunicorn |
| **Database** | SQLite (local development) / PostgreSQL via `DATABASE_URL` (production) |
| **Signaling** | Node.js 20+, Express 4, Socket.IO 4, `jsonwebtoken`, Yjs |
| **Media & Sync** | WebRTC (`RTCPeerConnection`, `RTCDataChannel`), STUN/TURN, Yjs CRDT |
| **CI** | GitHub Actions (`backend`, `frontend`, and `signaling` jobs) |

## Architecture Overview

```
┌───────────────────────────┐        HTTPS / REST (JWT)         ┌───────────────────────────┐
│   React SPA (Vite / TS)   │ ────────────────────────────────► │  Django + DRF + SimpleJWT │
│   packages/frontend       │                                   │  packages/backend         │
└─────────────┬─────────────┘                                   └─────────────┬─────────────┘
              │                                                               │
              │ WSS / Socket.IO (HS256 JWT)                                   ▼
              ▼                                                     SQLite / PostgreSQL
┌───────────────────────────┐
│  Node.js + Socket.IO 4    │  ◄── Relays offer / answer / ICE / Yjs whiteboard-op
│  packages/signaling       │
└───────────────────────────┘
              │
              │ Direct P2P (DTLS-SRTP media + RTCDataChannel state)
              ▼
       WebRTC Mesh Peers
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for detailed component contracts and security boundaries.

## Repository Structure

```text
relay-monorepo/
├─ .github/workflows/ci.yml        # Automated CI for backend, frontend, signaling
├─ .env.example                    # Example environment variables (placeholders only)
├─ package.json                    # npm workspaces configuration
├─ docs/
│  ├─ ARCHITECTURE.md              # System architecture and implemented vs. planned scope
│  ├─ ENVIRONMENT.md               # Complete environment variable reference
│  ├─ SETUP.md                     # Step-by-step local Windows/PowerShell setup guide
│  └─ TESTING.md                   # Automated unit/integration & E2E verification guide
├─ packages/
│  ├─ backend/                     # Django 5 + DRF + SimpleJWT API
│  ├─ frontend/                    # React + TypeScript + Vite SPA (+ public/_redirects)
│  └─ signaling/                   # Node.js + Express + Socket.IO signaling & Yjs relay
└─ scripts/                        # Reserved helper scripts directory
```

## How It Works

1. **Authenticate:** The user registers or signs in via Django (`/api/register/` or `/api/token/`), receiving access and refresh JWTs signed with `JWT_SECRET`.
2. **Connect to Signaling:** `useSignalingSocket` obtains a valid access token (refreshing if expired) and opens an authenticated Socket.IO connection (`auth: { token }`).
3. **Join Room:** After media initialization settles, the client emits `join-room` with a validated room ID (`1..128` chars). The signaling server returns `turn-config`, `whiteboard-state`, and `participants-list`, and notifies existing peers via `user-joined`.
4. **Establish Mesh & Collaborate:** `useWebRTC` creates `RTCPeerConnection`s, exchanges SDP `offer`/`answer` and `ice-candidate` messages, syncs mic/camera/screen state via `RTCDataChannel`, and `useWhiteboard` syncs drawing strokes via `Y.Doc` + `whiteboard-op`.

## Prerequisites

- **Python** 3.12+
- **Node.js** 20+ and **npm**
- **Git**

## Local Installation & Running Services

Full step-by-step instructions (including virtual environment setup and PowerShell commands) are in [docs/SETUP.md](docs/SETUP.md). Quick start:

```powershell
# 1. Copy example environment file
Copy-Item .env.example .env

# 2. Backend (Terminal 1)
cd packages\backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
python manage.py migrate
python manage.py runserver

# 3. Signaling (Terminal 2)
cd packages\signaling
npm install
npm start

# 4. Frontend (Terminal 3)
cd packages\frontend
npm install
npm run dev
```

Open `http://localhost:5173`. Vite proxies `/api` to `http://127.0.0.1:8000` and `/socket.io` to `http://127.0.0.1:3001`.

## Environment Configuration

All variables are documented in [docs/ENVIRONMENT.md](docs/ENVIRONMENT.md) and templated in [.env.example](.env.example). Never commit `.env` or real secrets.

## Testing

Detailed coverage and E2E notes are in [docs/TESTING.md](docs/TESTING.md). Summary commands:

- **Backend:** `cd packages\backend` → `python manage.py test` and `python manage.py check`
- **Frontend:** `cd packages\frontend` → `npm run type-check`, `npm test`, `npm run build`
- **Signaling:** `cd packages\signaling` → `node --check index.js`, `npm test`

## Security Considerations

- Production mode (`DJANGO_DEBUG=False` / `NODE_ENV=production`) refuses weak or placeholder `DJANGO_SECRET_KEY` and `JWT_SECRET` values (`< 32` chars).
- Query-string JWTs are rejected by the signaling server in production (`auth.token` or `Authorization: Bearer` required).
- Signaling enforces per-client rate limiting (default `20` messages/second) and room capacity caps (default `8` participants).
- Django enforces DRF anonymous/user rate throttling (`30/minute` and `120/minute`), dedicated scoped authentication throttles (`10/minute` default for login and registration), and HTTPS/HSTS/secure-cookie settings when `DJANGO_DEBUG=False`.
- Known dependency note: `packages/frontend` carries an upstream `ws` advisory (`GHSA-37g9-w4hg-h9qr`) via `socket.io-client` -> `engine.io-client` (browser runtime uses native `WebSocket`; `npm audit fix --force` is avoided because it downgrades `socket.io-client`).

## Current Limitations

- **Free-Tier Spin-Down & Cold Starts:** Render Free services can spin down after inactivity, causing cold-start delays on initial requests.
- **In-Memory Signaling State:** Active room membership and Yjs whiteboard documents are held in signaling-server memory and can be lost if the signaling instance restarts or sleeps.
- **STUN-Only Connectivity:** STUN-only WebRTC connectivity is currently configured; restrictive symmetric-NAT traversal and external TURN relay have not been verified.
- **Physical Webcam Untested:** Physical webcam hardware was not tested because no camera was detected on the test laptop (audio-only fallback was exercised).
- **Mesh Topology:** WebRTC peer-to-peer mesh is best suited for small rooms (default max 8 participants) rather than large broadcasts.
- **Portfolio / Demo Tier:** The hosted deployment runs on free-tier infrastructure for portfolio/demonstration use, not as a commercial or 24/7 SLA service.

## Future Improvements

- Self-hosted Coturn TURN server with ephemeral credentials (`TURN_AUTH_SECRET`).
- Optional SFU (e.g., mediasoup/LiveKit) for larger rooms.
- Persistent whiteboard/chat history storage.
- Encrypted peer-to-peer or server-backed file sharing.

## Project Status & Documentation

RELAY has completed backend, frontend, signaling, WebRTC collaboration, security hardening, reliability/accessibility, CI, and zero-budget cloud deployment setup:
- **Live Demo:** https://relay-frontend-59a.pages.dev (Cloudflare Pages + Render Free + Neon Free PostgreSQL)
- **Production Verification Status:** Stage 9.1–9.3 security improvements (scoped auth rate limits, database-level case-insensitive email uniqueness, and server-side logout refresh-token blacklisting) have been pushed to GitHub and verified in automated regression tests. On the live deployment, the Django backend health check (`database: "ok"`) and the `/api/logout/` endpoint (`HTTP 401` on an unauthenticated check) are confirmed present; exact deployed commit SHAs on Cloudflare and Render remain unverified via provider APIs, and production throttling and email uniqueness were not independently tested against production.

- [Architecture Overview](docs/ARCHITECTURE.md)
- [Local Setup Guide](docs/SETUP.md)
- [Environment Reference](docs/ENVIRONMENT.md)
- [Testing & Verification](docs/TESTING.md)
