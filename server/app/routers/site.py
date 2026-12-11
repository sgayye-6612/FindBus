"""Things the app itself needs from the server:
- /data/<net>.json       ready-made timetable snapshot (fast first load; made by frontend/tools/snapshot.cjs)
- /manifest.webmanifest  + icons, so the app can be installed on a phone (PWA)
- /api/assistant         the AI assistant (only when ANTHROPIC_API_KEY is set)

The AI never invents bus data: it can only answer from tool results that the app computes
from the official timetable and the live GPS feed, in the user's browser."""
import gzip
import logging
import pathlib
import re
import time
from collections import defaultdict, deque

import httpx
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse, Response
from pydantic import BaseModel

from ..config import settings

log = logging.getLogger("findbus.site")
router = APIRouter()
STATIC = pathlib.Path(__file__).resolve().parent.parent.parent / "static"


# ---------- timetable snapshots ----------
@router.get("/data/{net}.json", include_in_schema=False)
def snapshot(net: str, request: Request):
    if not re.fullmatch(r"[a-z0-9_-]{2,30}", net):
        raise HTTPException(404, "Unknown network.")
    f = STATIC / "data" / f"{net}.json.gz"
    if not f.exists():
        raise HTTPException(404, "No snapshot for this network on this server.")
    body = f.read_bytes()
    headers = {"Cache-Control": "public, max-age=3600", "Vary": "Accept-Encoding"}
    if "gzip" in request.headers.get("accept-encoding", ""):
        headers["Content-Encoding"] = "gzip"   # the browser unzips it; GZipMiddleware leaves it alone
        return Response(body, media_type="application/json", headers=headers)
    return Response(gzip.decompress(body), media_type="application/json", headers=headers)


# ---------- install as an app (PWA) ----------
MANIFEST = {
    "name": "Find Bus", "short_name": "Find Bus", "start_url": "/", "scope": "/", "display": "standalone",
    "background_color": "#ffffff", "theme_color": "#0b1f3a",
    "description": "Live bus tracking and journey planning from official timetables and real GPS.",
    "icons": [{"src": "/icons/icon-192.png", "sizes": "192x192", "type": "image/png", "purpose": "any maskable"},
              {"src": "/icons/icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "any maskable"}],
}


@router.get("/manifest.webmanifest", include_in_schema=False)
def manifest():
    return JSONResponse(MANIFEST, media_type="application/manifest+json")


@router.get("/icons/{name}", include_in_schema=False)
def icon(name: str):
    if name not in ("icon-192.png", "icon-512.png"):
        raise HTTPException(404)
    return FileResponse(STATIC / "icons" / name, media_type="image/png", headers={"Cache-Control": "public, max-age=604800"})


# ---------- AI assistant ----------
SYSTEM = """You are the assistant inside Find Bus, an Indian public-bus app (live tracking + journey planning).
Rules you must always follow:
- Every fact about buses, metro trains, routes, stops, times, GPS positions or delays must come from a tool result in this conversation. Never guess, never invent a bus, route, time or location.
- If a tool says data is unavailable, stale or not found, say so plainly. "Scheduled"/"timetable" times are not live; only say "live" when the tool says live.
- Fares are not available in this app; never state a price.
- Reply in the user's language (English, Telugu or Hindi - match how they wrote). Keep answers short (2-6 lines), plain words, use 24h or am/pm exactly as the tool gave.
- Hyderabad Metro is included as timetable only; MMTS trains are not available.
- For questions unrelated to buses/metro/travel in India, answer briefly and steer back to what the app can do."""

TOOLS = [
    {"name": "plan_trip", "description": "Find direct and connecting buses (and Hyderabad Metro) between two places using the official timetable plus live GPS. Returns up to 6 options.",
     "input_schema": {"type": "object", "properties": {
         "from": {"type": "string", "description": "Start place, e.g. 'Uppal'. Use 'my location' if the user means where they are."},
         "to": {"type": "string", "description": "Destination place, e.g. 'JNTUH'."},
         "day": {"type": "string", "enum": ["today", "tomorrow"]},
         "time": {"type": "string", "description": "Leave at, HH:MM 24h. Omit for 'now'."}}, "required": ["from", "to"]}},
    {"name": "track_route", "description": "Where are the buses of a route number right now (e.g. '10H', '90L'), from the live GPS feed.",
     "input_schema": {"type": "object", "properties": {"route": {"type": "string"}}, "required": ["route"]}},
    {"name": "track_registration", "description": "Where is the bus with this registration number (e.g. 'TS07Z1234') right now.",
     "input_schema": {"type": "object", "properties": {"registration": {"type": "string"}}, "required": ["registration"]}},
    {"name": "stop_departures", "description": "Next buses leaving a stop or area in the next 30 minutes.",
     "input_schema": {"type": "object", "properties": {"stop": {"type": "string"}}, "required": ["stop"]}},
    {"name": "closest_bus", "description": "The live bus closest to the user's current location (needs location permission).",
     "input_schema": {"type": "object", "properties": {}}},
    {"name": "my_bus_arrival", "description": "When the bus the user has open in the app will reach their stop.",
     "input_schema": {"type": "object", "properties": {}}},
]


class AskIn(BaseModel):
    messages: list


_hits: dict = defaultdict(deque)


def _limit(ip: str) -> None:
    q, now = _hits[ip], time.time()
    while q and now - q[0] > 3600:
        q.popleft()
    if len(q) >= settings.assistant_per_hour:
        raise HTTPException(429, "Too many questions — please try again later.")
    q.append(now)


@router.get("/api/assistant/status")
def assistant_status():
    return {"enabled": bool(settings.anthropic_api_key)}


@router.post("/api/assistant")
async def assistant(body: AskIn, request: Request):
    if not settings.anthropic_api_key:
        raise HTTPException(503, "The AI assistant is not set up on this server.")
    msgs = body.messages[-30:]
    if not msgs or len(str(msgs)) > 60_000:
        raise HTTPException(413, "Conversation too long — please start a new one.")
    for m in msgs:
        if not isinstance(m, dict) or m.get("role") not in ("user", "assistant"):
            raise HTTPException(422, "Bad message.")
    while msgs and msgs[0].get("role") != "user":   # the API needs the first message to be the user's
        msgs = msgs[1:]
    _limit(request.client.host if request.client else "?")
    try:
        async with httpx.AsyncClient(timeout=60) as c:
            r = await c.post(settings.anthropic_base_url.rstrip("/") + "/v1/messages",
                             headers={"x-api-key": settings.anthropic_api_key, "anthropic-version": "2023-06-01", "content-type": "application/json"},
                             json={"model": settings.assistant_model, "max_tokens": 800, "system": SYSTEM, "tools": TOOLS, "messages": msgs})
    except httpx.HTTPError as e:
        log.warning("assistant: %s", e)
        raise HTTPException(502, "The AI service could not be reached.")
    if r.status_code != 200:
        log.warning("assistant: HTTP %s %s", r.status_code, r.text[:300])
        raise HTTPException(502, "The AI service returned an error.")
    d = r.json()
    return {"content": d.get("content", []), "stop_reason": d.get("stop_reason")}
