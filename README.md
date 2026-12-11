# Find Bus 
LIVE LINK: https://findbus-g7nv.onrender.com/

Live bus tracking and journey planning for India. It starts with **Telangana** (Hyderabad city buses and all TGSRTC district services) and is built so that other states plug in the same way.

- **Find bus.** Plans a trip from any place to any place, with direct buses, **Hyderabad Metro** and journeys of up to 3 buses/trains. Type a place, pick a point on the map, or tap a saved place (🏠 Home, 💼 Work) or a recent search. Each journey shows:
  - the walk to the first stop, and any walk between stops at a change
  - every stop along the way, where you change, the wait times and the arrival time
  - labels: *Arrives first*, *Fastest* or *Fewest changes*
  - other buses on the same stretch ("280 **or** 18B") and how often they run ("about every 7 min")
- **Live tracking.** Search by bus number (TG09Z0244), route (10H) or stop. The map shows the real GPS position, the route and stops, the speed, and how old the GPS reading is.
- **Alerts.** Tells you when your bus is approaching or has arrived, is delayed, has left its route, or has lost or regained GPS. It also warns *you may miss your connection* and passes on traffic police alerts for your route. With the server running, alerts reach your phone even when the app is closed.
- **Accounts.** Sign-up with email verification, a state chosen at sign-up, and password reset. Everything also works without an account.
- **Assistant.** Ask in English, Telugu or Hindi. With an AI key on the server it uses Claude, which may only answer from the app's own timetable and live-GPS results; without a key a built-in assistant answers.
- **Install as an app.** When opened from the server, browsers offer *Install app* (phone home screen or desktop). The app page also opens offline.
- **Fast start.** The server sends a ready-made timetable snapshot (about 5 MB, ready in under a second) instead of the 26 MB timetable file.
- **Languages.** English, తెలుగు and हिन्दी (whole interface).

**Honesty rule:** nothing is invented. A bus appears on the map only when it is sending GPS; otherwise the app says *tracking unavailable*. Times are labelled *scheduled* (from the timetable) or *estimated* (from a live prediction).

## Run it

```
cd server
pip install -r requirements.txt
copy .env.example .env      (Windows; use cp on Mac/Linux), then fill in JWT_SECRET: see server/README.md
python -m uvicorn app.main:app --port 8000
```

Open http://localhost:8000. For the full steps, plus email, notifications and hosting, see [server/README.md](server/README.md).

You can also open `server/static/FindBus.html` directly in a browser. Without the server there are no accounts and no server alerts.

## Project layout

| Path | What |
|---|---|
| `frontend/app.html` | The whole user interface: screens, maps, alerts, assistant |
| `frontend/core.js` | Reads timetables (GTFS) and the live feed (GTFS-Realtime); basic search |
| `frontend/planner.js` | Place search (groups stops, handles spellings) and the journey planner (RAPTOR: up to 3 buses plus walking) |
| `frontend/tools/snapshot.cjs` | Makes the fast-start timetable snapshot `server/static/data/<state>.json.gz` (bus + metro). Re-run weekly: `node frontend/tools/snapshot.cjs tgsrtc` |
| `frontend/build.py` | Joins the three files into `server/static/FindBus.html`. Run it after any frontend change: `python frontend/build.py` |
| `server/` | FastAPI and PostgreSQL: accounts, live-feed relay over WebSocket, alerts engine, Web Push |

## Data sources

| Data | Source | Kind |
|---|---|---|
| TGSRTC routes, stops and timetables | Open Data Telangana (official GTFS), via the reclaim.city mirror | Published timetable |
| APSRTC and other states' timetables | reclaim.city GTFS feeds | Published timetable |
| Live GPS, arrival predictions and bus details | [reclaim.city](https://maps.reclaim.city/) GTFS-Realtime | Third-party live data |
| Traffic alerts on routes | reclaim.city (e.g. posts by Hyderabad Traffic Police) | Third-party |
| Hyderabad Metro (Red, Blue, Green lines) | reclaim.city India Metro GTFS | Published timetable only (no live train positions) |
| MMTS trains | — | Not included: no open timetable found |
| Map tiles | Esri World Topographic, © OpenStreetMap contributors | Map |

reclaim.city asks to be credited with a link (the app does this) and publishes no formal licence, so check with them before any commercial use. Private bus operators and fares are not included, because no public data exists for them yet.

## Status

- **Telangana:** fully implemented and tested (Uppal → JNTUH, Kazipet → Hanumakonda, Warangal → Hyderabad, Charminar → Gachibowli, MGBS → Karimnagar and others).
- **Other states:** Andhra Pradesh, Karnataka, Tamil Nadu, Delhi, Maharashtra, Odisha, Haryana, Chandigarh and Gujarat run on the same code and are marked *beta* in the app.
- **Server tests:** `cd server && pytest` runs 19 tests, on PostgreSQL or SQLite.
