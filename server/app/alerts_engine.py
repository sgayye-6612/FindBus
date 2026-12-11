"""Server-side alert checks, run after every feed update. Each alert comes from the feed itself:
GPS fixes (lost / restored), trip-update delays and predicted arrival times, and cancellations.
Nothing is triggered without data."""
import time

from sqlalchemy import select

from .db import AlertEvent, SessionLocal, Subscription
from .live import LATE_S, LIVE_S, LOST_S


def _fmt(t: float) -> str:
    return time.strftime("%I:%M %p", time.gmtime(t + 19800)).lstrip("0")   # IST


def evaluate(hub, net: str):
    """Returns [(user_id, event_dict)] for alerts that fired now, and stores them as history."""
    snap, P = hub.snaps.get(net), hub.parsed.get(net)
    if not snap or not snap.ok or not P:
        return []
    now, st, fired = time.time(), hub.alert_state, []
    with SessionLocal() as db:
        subs = db.scalars(select(Subscription).where(Subscription.network == net)).all()
        for s in subs:
            out = []

            def once(key, typ, text, data=None):
                k = (s.id, key)
                if k in st:
                    return
                st[k] = now
                out.append((typ, text, data or {}))

            # which vehicle does this subscription follow?
            v = None
            if s.kind == "bus":
                v = P["vehicles"].get(s.vehicle_id or "") or next((x for x in P["vehicles"].values() if s.registration and x["reg"] == s.registration.replace(" ", "").upper()), None)
            elif s.kind in ("trip", "getoff") and s.trip_id:
                v = P["by_trip"].get(s.trip_id)
            name = f"{s.route + ' ' if s.route else ''}{(v or {}).get('reg') or s.registration or ''}".strip()
            if s.kind in ("bus", "trip", "getoff"):
                live = v is not None and now - v["ts"] <= LIVE_S
                seen_key = (s.id, "seen")
                if live:
                    st[seen_key] = True
                if st.get(seen_key) and (v is None or now - v["ts"] > LOST_S) and (s.id, "lost") not in st:
                    st.pop((s.id, "restored"), None)
                    once("lost", "lost", f"{name}: GPS signal lost — no update for 5 min")
                if live and (s.id, "lost") in st and (s.id, "restored") not in st:
                    st.pop((s.id, "lost"), None)
                    once("restored", "restored", f"{name}: live tracking restored")
            trip = s.trip_id or (v or {}).get("trip")
            if trip and trip in P["canceled"]:
                once("cancel" + trip, "cancel", f"{name or 'Your bus'}: trip cancelled in the live feed")
            if trip and trip in P["tu"]:
                ups = P["tu"][trip]["stops"]
                nxt = next((u for u in ups if u["t"] >= now - 60), None)
                if nxt and nxt["d"] is not None and nxt["d"] >= LATE_S:
                    once("late" + trip, "delay", f"{name or 'Your bus'} is running {round(nxt['d'] / 60)} min late")
                if s.stop_id and s.kind in ("trip", "getoff"):
                    u = next((u for u in ups if u["stop_id"] == s.stop_id), None)
                    if u and now < u["t"] <= now + (3 if s.kind == "getoff" else s.minutes_before) * 60:
                        once("approach" + trip, "approach", f"{name} reaches {s.stop_name} at about {_fmt(u['t'])} (estimate)")
            if s.kind == "journey" and s.data:
                # connection check: predicted arrival of bus i at the change stop vs departure of bus i+1 (both from the feed)
                legs = s.data.get("legs") or []
                walks = s.data.get("walks") or []
                for i in range(len(legs) - 1):
                    a, b = legs[i], legs[i + 1]
                    ua = next((u for u in (P["tu"].get(a.get("trip_id"), {}) or {}).get("stops", []) if u["stop_id"] == a.get("alight_stop")), None)
                    ub = next((u for u in (P["tu"].get(b.get("trip_id"), {}) or {}).get("stops", []) if u["stop_id"] == b.get("board_stop")), None)
                    if not ua:
                        continue
                    dep_b = ub["t"] if ub else (b.get("dep") or 0) + ((ub or {}).get("d") or 0)
                    if dep_b < now - 60:
                        continue
                    slack = dep_b - ua["t"] - (walks[i] if i < len(walks) else 0)
                    if slack < 60:
                        once(f"miss{i}", "connection", f"You may miss {b.get('route')} at {a.get('drop')}: you arrive about {_fmt(ua['t'])}, it leaves about {_fmt(dep_b)}.")
                    elif slack < 240:
                        once(f"tight{i}", "connection", f"Tight change to {b.get('route')} at {a.get('drop')}: about {round(slack / 60)} min to spare.")
                for i, lg in enumerate(legs):
                    vv = P["by_trip"].get(lg.get("trip_id"))
                    sk = (s.id, f"seen{i}")
                    if vv and now - vv["ts"] <= LIVE_S:
                        st[sk] = True
                    if st.get(sk) and (vv is None or now - vv["ts"] > LOST_S):
                        once(f"lost{i}", "lost", f"{lg.get('route')}: GPS signal lost — no update for 5 min")
            if s.kind in ("route", "stop") and s.stop_id:
                for tid, u in P["tu"].items():
                    if s.kind == "route" and s.route_id and u["route_id"] and u["route_id"] != s.route_id:
                        continue
                    if s.kind == "route" and s.route_id and not u["route_id"]:
                        continue
                    hit = next((x for x in u["stops"] if x["stop_id"] == s.stop_id), None)
                    if hit and now < hit["t"] <= now + s.minutes_before * 60:
                        once("approach" + tid, "approach", f"A {s.route + ' ' if s.route else ''}bus reaches {s.stop_name} at about {_fmt(hit['t'])} (estimate)", {"trip": tid})
            for typ, text, data in out:
                ev = AlertEvent(user_id=s.user_id, subscription_id=s.id, type=typ, text=text, data={"network": net, **data})
                db.add(ev)
                fired.append((s.user_id, {"type_": typ, "text": text, "network": net, "subscription_id": s.id, "at": now}))
        db.commit()
    # forget old state so repeated trips can alert again on another day
    for k in [k for k, t0 in st.items() if isinstance(t0, float) and now - t0 > 6 * 3600]:
        st.pop(k, None)
    return fired
