"""Live tracking API: latest GPS snapshot per network, data sources, and WebSocket updates."""
import asyncio

from fastapi import APIRouter, HTTPException, WebSocket, WebSocketDisconnect

from ..db import SessionLocal
from ..live import hub
from ..security import user_from_token

router = APIRouter(tags=["live"])


@router.get("/api/sources")
def sources():
    """Where every kind of information comes from — shown to riders in the app's Data sources panel."""
    return {"live_gps": [vars(p.info) for p in hub.providers.values()],
            "timetables": [{"network": "tgsrtc", "publisher": "Open Data Telangana (official GTFS)", "type": "published_timetable"},
                           {"network": "apsrtc", "publisher": "reclaim.city (GTFS built from APSRTC data)", "type": "published_timetable"}],
            "estimated": "Arrival predictions are estimates (reclaim.city nowcast / timetable + delay).",
            "private_operators": "No private operator feed is connected yet.",
            "fares": "TGSRTC and APSRTC do not publish fares."}


@router.get("/api/live/{network}")
def live(network: str):
    s = hub.snaps.get(network)
    if network not in hub.providers:
        raise HTTPException(404, "This network is not enabled on the server.")
    if not s:
        raise HTTPException(503, "The live feed has not been fetched yet. Try again in a few seconds.")
    if not s.ok:
        raise HTTPException(502, f"The live feed is unavailable: {s.error}")
    p = hub.providers[network].info
    return {"network": network, "source": vars(p), "fetched_at": s.fetched_at, "feed_time": s.feed_time,
            "vehicle_positions": s.vehicle_positions, "trip_updates": s.trip_updates,
            "vehicles_info": s.vehicles_info}


@router.get("/api/health")
def health():
    return {"ok": True, "networks": {n: {"ok": s.ok, "feed_time": s.feed_time, "vehicles": s.vehicle_count(), "error": s.error}
                                     for n, s in hub.snaps.items()}}


@router.websocket("/ws/live/{network}")
async def ws_live(ws: WebSocket, network: str):
    """Sends {"type":"update"} after every feed refresh; the app then reloads /api/live/{network}."""
    await ws.accept()
    hub.net_clients[network].add(ws)
    try:
        while True:
            await ws.receive_text()   # keep-alive pings from the client
    except WebSocketDisconnect:
        pass
    finally:
        hub.net_clients[network].discard(ws)


@router.websocket("/ws/user")
async def ws_user(ws: WebSocket):
    """Personal alert channel. The first message must be the sign-in token."""
    await ws.accept()
    try:
        token = await asyncio.wait_for(ws.receive_text(), timeout=10)
        with SessionLocal() as db:
            user = user_from_token(db, token)
    except Exception:
        await ws.close(code=4401)
        return
    hub.user_clients[user.id].add(ws)
    try:
        while True:
            await ws.receive_text()
    except WebSocketDisconnect:
        pass
    finally:
        hub.user_clients[user.id].discard(ws)
