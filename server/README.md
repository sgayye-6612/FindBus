# Find Bus server

FastAPI + PostgreSQL. It gives Find Bus:

- **Accounts** — sign up, e-mail verification, sign in, sign out, forgot / reset password. Passwords are stored only as bcrypt hashes; sign-in uses JWT tokens. An account works only after its owner opens the link sent to that address, so made-up e-mails never become accounts.
- **Live GPS relay** — polls each data provider every 15 s, caches it, and pushes "updated" to the app over a WebSocket.
- **Alerts** — saved subscriptions, preferences and history per account; the server checks them after every feed update, even when the app is closed (history + live WebSocket; phone push is not built yet).
- **Data sources** — `/api/sources` says what is third-party GPS, published timetable or estimate.
- **Profile state** — the Indian state chosen at sign-up (TG, AP, KA …) is saved and can be changed (`PUT /auth/me`).
- **Phone notifications** — Web Push: alerts reach the user's phone/computer even when the app is closed (optional; needs VAPID keys).

## Run it (step by step)

1. Install Python 3.11+.
2. In this folder: `pip install -r requirements.txt`
3. Copy `.env.example` to `.env` and fill in `JWT_SECRET`, `DATABASE_URL` and the SMTP lines.
   - For PostgreSQL with Docker: `docker compose up -d`, then use `DATABASE_URL=postgresql+psycopg://findbus:change-me@localhost:5432/findbus`
   - For a local try without e-mail: set `DEV_PRINT_EMAILS=true` (verification links appear in the server window). Never on a public server.
4. Start: `uvicorn app.main:app --port 8000`
5. Open http://localhost:8000 — the server serves `static/FindBus.html` and the page switches to server mode by itself.
6. Optional — phone notifications: run `python -m app.make_vapid`, paste the two lines into `.env`, restart. Then in the app: Alerts → "Notifications when the app is closed" → Turn on.
7. Optional — AI assistant: put an Anthropic API key in `.env` as `ANTHROPIC_API_KEY=...` and restart. The chat then shows an **AI** tag. Without a key the built-in assistant answers. Limit per user: `ASSISTANT_PER_HOUR` (default 60).
8. Timetable snapshot (fast start): `server/static/data/tgsrtc.json.gz` is included. To refresh it with the newest timetable, from the repository root run `node frontend/tools/snapshot.cjs tgsrtc` (needs Node.js 18+ and internet), then restart.
9. Tests: `pytest` (uses SQLite; set `DATABASE_URL` to test PostgreSQL).

Updating from an older version: replace the files and restart. New database columns are added automatically; existing accounts and alerts are kept.

## Put it online (so others can use it)

1. Create a free PostgreSQL database (e.g. Neon or Supabase) and copy its connection string into `DATABASE_URL` (use the `postgresql+psycopg://` prefix).
2. Create a web service on a Python host (e.g. Render or Railway) from this folder. Start command: `uvicorn app.main:app --host 0.0.0.0 --port $PORT`.
3. Set the same environment variables as in `.env` there (never upload `.env` itself). Set `FRONTEND_URL` and `CORS_ORIGINS` to the https address the host gives you.
4. Set the SMTP lines to a real e-mail provider, and set `DEV_PRINT_EMAILS=false`.
5. Open the https address. Location, sign-in and notifications all work there because it is https.

## API

| Method | Path | What |
|---|---|---|
| POST | /auth/register, /auth/verify, /auth/login, /auth/logout, /auth/forgot, /auth/reset, /auth/resend-verification | accounts |
| GET | /auth/me | current user |
| GET | /api/live/{network} | latest GTFS-Realtime positions, trip updates, bus details + source |
| GET | /api/sources, /api/health | data sources, feed health |
| WS | /ws/live/{network} | "updated" after each refresh |
| WS | /ws/user | personal alerts (send the token as the first message) |
| GET/POST/DELETE | /api/alerts/subscriptions | alert subscriptions |
| GET/DELETE | /api/alerts/history | alert history |
| GET/PUT | /api/alerts/preferences | notification preferences |
| PUT | /auth/me | change name or state |
| GET | /api/push/key · POST /api/push/subscribe · /api/push/unsubscribe | phone notifications |
| GET | /data/{network}.json | timetable snapshot (gzip) |
| GET | /manifest.webmanifest, /icons/*, /sw.js | install as an app, offline page, notifications |
| GET | /api/assistant/status · POST /api/assistant | AI assistant (only with `ANTHROPIC_API_KEY`) |

## Adding a data provider

Write a class in `app/providers/` with `info` and `async fetch(client) -> Snapshot` (see `reclaim.py`), and list it in `providers/registry.py`. An official operator API or a private operator's GPS feed plugs in the same way; the app, alerts and WebSocket need no change.

## Data source notes (checked 10 Dec 2026)

reclaim.city: free and open, no API key, open CORS, feeds refresh every 10–15 s, asks for credit “reclaim.city” with a link. No formal licence document is published, and its upstream GPS source is not named — treat it as third-party data and check with them before commercial use.
