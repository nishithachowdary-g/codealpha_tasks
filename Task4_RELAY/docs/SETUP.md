# Local Setup Guide (Windows / PowerShell)

This guide explains how to install, configure, and run all three RELAY services locally on Windows using PowerShell.

## 1. Required Software

- **Python** 3.12 or newer (`python --version`)
- **Node.js** 20 or newer and **npm** (`node --version`, `npm --version`)
- **Git** (`git --version`)

## 2. Clone and Enter the Repository

```powershell
git clone <your-repo-url>
cd relay-monorepo
```

## 3. Configure Environment Variables

Copy [.env.example](../.env.example) to `.env` at the repository root:

```powershell
Copy-Item .env.example .env
```

For local development (`DJANGO_DEBUG=True` and `NODE_ENV` unset/development), the example values work out of the box, provided `JWT_SECRET` matches between Django and Signaling. See [ENVIRONMENT.md](ENVIRONMENT.md) for all options.

## 4. Backend Setup (Django)

Open **Terminal 1** in `packages\backend`:

```powershell
cd packages\backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

If PowerShell blocks script execution for `Activate.ps1`, allow local scripts for the current user:

```powershell
Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned
```

Apply database migrations (uses `packages\db.sqlite3` by default when `DATABASE_URL` is unset):

```powershell
python manage.py migrate
```

Start the Django development server on `http://127.0.0.1:8000`:

```powershell
python manage.py runserver
```

## 5. Signaling Setup (Node.js + Socket.IO)

Open **Terminal 2** in `packages\signaling`:

```powershell
cd packages\signaling
npm install
npm start
```

This runs `node index.js` and listens on `http://localhost:3001` (or `PORT` from `.env`).

## 6. Frontend Setup (React + Vite)

Open **Terminal 3** in `packages\frontend`:

```powershell
cd packages\frontend
npm install
npm run dev
```

Vite starts on `http://localhost:5173` and proxies `/api` to `http://127.0.0.1:8000` and `/socket.io` to `http://127.0.0.1:3001`.

## 7. Accessing the Application

1. Open `http://localhost:5173` in a modern browser (Chrome or Edge recommended).
2. Register an account on `/register` or sign in on `/login`.
3. Create an instant meeting or enter a room ID (1–128 characters) on the Dashboard.
4. Open a second browser window/profile to test multi-participant WebRTC and Yjs whiteboard sync.

## 8. Running Tests

- **Backend** (from `packages\backend`):
  ```powershell
  python manage.py check
  python manage.py test
  ```
- **Frontend** (from `packages\frontend`):
  ```powershell
  npm run type-check
  npm test
  npm run build
  ```
- **Signaling** (from `packages\signaling`):
  ```powershell
  node --check index.js
  npm test
  ```

## 9. Troubleshooting

- **`Authentication error` on Socket.IO connect:** Ensure `JWT_SECRET` in `.env` is identical for Django and Node signaling, and restart both servers after editing `.env`.
- **Camera / microphone permission denied:** Browser `getUserMedia` requires `http://localhost` (or `https://` in production). If no camera is attached, RELAY falls back to audio-only mode.
- **Database unavailable (`503` on `/api/health/`):** Check that `python manage.py migrate` completed and that `DATABASE_URL` (if set) points to a reachable PostgreSQL instance.
- **Production build preview:** From `packages\frontend`, `npm run build` outputs static assets (including `_redirects`) to `packages\frontend\dist`.
