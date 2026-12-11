"""GPS ingestion: polls every provider, keeps the latest snapshot, tells WebSocket clients, and runs the alert checks."""
import asyncio
import json
import logging
import time
from collections import defaultdict

import httpx
from fastapi import WebSocket

from .config import settings
from .providers.base import Snapshot
from .providers.registry import build_providers

log = logging.getLogger("findbus.live")
LIVE_S, LOST_S, LATE_S = 120, 300, 300


def parse(snap: Snapshot) -> dict:
    """Small indexes over the GTFS-RT JSON used by the alert checks."""
    vehicles, by_trip, tu = {}, {}, {}
    for e in (snap.vehicle_positions or {}).get("entity", []) or []:
        v = e.get("vehicle") or {}
        pos, vd, trip = v.get("position") or {}, v.get("vehicle") or {}, v.get("trip") or {}
        if not pos.get("latitude"):
            continue
        rec = {"id": str(vd.get("id") or e.get("id")), "reg": (vd.get("label") or vd.get("licensePlate") or "").replace(" ", "").upper(),
               "trip": trip.get("tripId"), "route_id": trip.get("routeId"), "lat": pos["latitude"], "lon": pos.get("longitude"),
               "ts": float(v.get("timestamp") or snap.feed_time or 0)}
        vehicles[rec["id"]] = rec
        if rec["trip"]:
            by_trip[rec["trip"]] = rec
    canceled = set()
    for e in (snap.trip_updates or {}).get("entity", []) or []:
        u = e.get("tripUpdate") or {}
        trip = u.get("trip") or {}
        tid = trip.get("tripId")
        if not tid:
            continue
        if trip.get("scheduleRelationship") in ("CANCELED", 3):
            canceled.add(tid)
        stops = []
        for s in u.get("stopTimeUpdate") or []:
            ev = s.get("arrival") or s.get("departure") or {}
            if ev.get("time"):
                stops.append({"stop_id": s.get("stopId"), "t": float(ev["time"]), "d": ev.get("delay")})
        tu[tid] = {"route_id": trip.get("routeId"), "stops": stops}
    return {"vehicles": vehicles, "by_trip": by_trip, "tu": tu, "canceled": canceled}


class Hub:
    def __init__(self):
        self.providers = build_providers()
        self.snaps: dict[str, Snapshot] = {}
        self.parsed: dict[str, dict] = {}
        self.net_clients: dict[str, set[WebSocket]] = defaultdict(set)
        self.user_clients: dict[int, set[WebSocket]] = defaultdict(set)
        self.task: asyncio.Task | None = None
        self.alert_state: dict = {}

    async def poll_once(self, client) -> None:
        for net, p in self.providers.items():
            snap = await p.fetch(client)
            if not snap.ok and net in self.snaps and self.snaps[net].ok:
                log.warning("%s feed failed: %s", net, snap.error)
            self.snaps[net] = snap
            self.parsed[net] = parse(snap) if snap.ok else {"vehicles": {}, "by_trip": {}, "tu": {}, "canceled": set()}
            await self.broadcast_net(net, {"type": "update", "network": net, "ok": snap.ok, "feed_time": snap.feed_time,
                                           "vehicles": snap.vehicle_count(), "fetched_at": snap.fetched_at})
            try:
                from .alerts_engine import evaluate
                from .push import send_push
                for user_id, event in evaluate(self, net):
                    await self.send_user(user_id, {"type": "alert", **event})
                    await asyncio.to_thread(send_push, user_id, "Find Bus", event["text"], f"{event['type_']}-{event['subscription_id']}")
            except Exception:
                log.exception("alert evaluation failed for %s", net)

    async def run(self) -> None:
        async with httpx.AsyncClient(headers={"User-Agent": "FindBus/1.0 (+https://github.com/)"}) as client:
            while True:
                t0 = time.time()
                try:
                    await self.poll_once(client)
                except Exception:
                    log.exception("poll failed")
                await asyncio.sleep(max(1.0, settings.poll_seconds - (time.time() - t0)))

    async def broadcast_net(self, net: str, msg: dict) -> None:
        dead = []
        for ws in list(self.net_clients[net]):
            try:
                await ws.send_text(json.dumps(msg))
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.net_clients[net].discard(ws)

    async def send_user(self, user_id: int, msg: dict) -> None:
        for ws in list(self.user_clients.get(user_id, ())):
            try:
                await ws.send_text(json.dumps(msg, default=str))
            except Exception:
                self.user_clients[user_id].discard(ws)


hub = Hub()
