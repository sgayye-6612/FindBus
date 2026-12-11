"""Live API and alert engine, driven by hand-made GTFS-RT snapshots (test fixtures, never served to riders)."""
import time
from app.live import hub, parse
from app.providers.base import Snapshot
from app.alerts_engine import evaluate


def login(client, outbox):
    import re
    client.post("/auth/register", json={"email": "ravi@example.com", "password": "Bus2026safe"})
    tok = re.search(r"verify=([\w\-\.]+)", outbox[-1]["text"]).group(1)
    return {"Authorization": "Bearer " + client.post("/auth/verify", json={"token": tok}).json()["token"]}


def snap(vehicles=(), updates=(), ok=True):
    now = time.time()
    vp = {"header": {"timestamp": int(now)}, "entity": [{"id": v["id"], "vehicle": {"vehicle": {"id": v["id"], "label": v["reg"]}, "trip": {"tripId": v["trip"], "routeId": "R10H"},
          "position": {"latitude": 17.4, "longitude": 78.5}, "timestamp": int(v.get("ts", now))}} for v in vehicles]}
    tu = {"entity": [{"tripUpdate": {"trip": {"tripId": u["trip"], "routeId": "R10H"}, "stopTimeUpdate": [{"stopId": s, "arrival": {"time": int(t), "delay": d}} for s, t, d in u["stops"]]}} for u in updates]}
    return Snapshot("tgsrtc", "test", ok, feed_time=now, vehicle_positions=vp, trip_updates=tu) if ok else Snapshot("tgsrtc", "test", False, error="HTTP 503")


def put(s):
    hub.snaps["tgsrtc"] = s; hub.parsed["tgsrtc"] = parse(s) if s.ok else {"vehicles": {}, "by_trip": {}, "tu": {}, "canceled": set()}


def test_live_endpoint_states(client):
    hub.snaps.pop("tgsrtc", None)
    assert client.get("/api/live/tgsrtc").status_code == 503
    put(snap(ok=False)); assert client.get("/api/live/tgsrtc").status_code == 502
    put(snap([{"id": "1", "reg": "TG09Z0001", "trip": "T1"}]))
    r = client.get("/api/live/tgsrtc").json()
    assert r["source"]["data_type"] == "third_party_gps" and r["source"]["attribution"] == "reclaim.city"
    assert len(r["vehicle_positions"]["entity"]) == 1
    assert client.get("/api/live/nowhere").status_code == 404
    assert "live_gps" in client.get("/api/sources").json()


def test_subscriptions_need_sign_in_and_validate(client, outbox):
    assert client.get("/api/alerts/subscriptions").status_code == 401
    h = login(client, outbox)
    assert client.post("/api/alerts/subscriptions", headers=h, json={"kind": "bus", "network": "tgsrtc"}).status_code == 422
    assert client.post("/api/alerts/subscriptions", headers=h, json={"kind": "bus", "network": "mars", "vehicle_id": "1"}).status_code == 422
    r = client.post("/api/alerts/subscriptions", headers=h, json={"kind": "bus", "network": "tgsrtc", "vehicle_id": "1", "registration": "TG09Z0001", "route": "10H"})
    assert r.status_code == 201
    assert len(client.get("/api/alerts/subscriptions", headers=h).json()) == 1
    assert client.delete(f"/api/alerts/subscriptions/{r.json()['id']}", headers=h).status_code == 200
    assert client.put("/api/alerts/preferences", headers=h, json={"min": 10, "sound": True, "evil": "x"}).json() == {"min": 10, "sound": True}


def test_alert_engine_fires_only_from_feed_data(client, outbox):
    h = login(client, outbox); hub.alert_state.clear()
    client.post("/api/alerts/subscriptions", headers=h, json={"kind": "bus", "network": "tgsrtc", "vehicle_id": "1", "registration": "TG09Z0001", "route": "10H"})
    client.post("/api/alerts/subscriptions", headers=h, json={"kind": "stop", "network": "tgsrtc", "stop_id": "S5", "stop_name": "Ameerpet", "minutes_before": 5})
    now = time.time()
    put(snap([{"id": "1", "reg": "TG09Z0001", "trip": "T1"}])); assert evaluate(hub, "tgsrtc") == []          # live, nothing to say
    put(snap([{"id": "1", "reg": "TG09Z0001", "trip": "T1", "ts": now - 400}]))                              # GPS 6+ min old
    assert [e["type_"] for _, e in evaluate(hub, "tgsrtc")] == ["lost"]
    put(snap([{"id": "1", "reg": "TG09Z0001", "trip": "T1"}], [{"trip": "T1", "stops": [("S5", now + 120, 420)]}]))
    types = sorted(e["type_"] for _, e in evaluate(hub, "tgsrtc"))
    assert types == ["approach", "delay", "restored"], types
    assert evaluate(hub, "tgsrtc") == []                                                                       # no repeats
    hist = client.get("/api/alerts/history", headers=h).json()
    assert {x["type"] for x in hist} == {"lost", "restored", "delay", "approach"}


def test_state_profile_and_journey_alert(client, outbox):
    h = login(client, outbox)
    assert client.get("/auth/me", headers=h).json()["state"] is None
    assert client.put("/auth/me", headers=h, json={"state": "XX"}).status_code == 422
    assert client.put("/auth/me", headers=h, json={"state": "TG"}).json()["state"] == "TG"
    bad = client.post("/api/alerts/subscriptions", headers=h, json={"kind": "journey", "network": "tgsrtc", "data": {"legs": [{}]}})
    assert bad.status_code == 422
    now = time.time(); hub.alert_state.clear()
    legs = [{"trip_id": "T1", "route": "412J", "alight_stop": "S9", "drop": "Secunderabad", "arr": now + 600},
            {"trip_id": "T2", "route": "219I", "board_stop": "S9", "board": "Secunderabad", "dep": now + 700}]
    r = client.post("/api/alerts/subscriptions", headers=h, json={"kind": "journey", "network": "tgsrtc", "route": "412J › 219I", "data": {"legs": legs, "walks": [0]}})
    assert r.status_code == 201, r.text
    # first bus predicted to reach the change stop after the second bus leaves -> "may miss"
    put(snap([{"id": "1", "reg": "TG09Z0001", "trip": "T1"}], [{"trip": "T1", "stops": [("S9", now + 760, 160)]}, {"trip": "T2", "stops": [("S9", now + 700, 0)]}]))
    ev = [e for _, e in evaluate(hub, "tgsrtc")]
    assert any(e["type_"] == "connection" and "miss 219I" in e["text"] for e in ev), ev


def test_register_with_state(client, outbox):
    r = client.post("/auth/register", json={"email": "s@example.com", "password": "Bus2026safe", "state": "TG"})
    assert r.status_code == 202
    assert client.post("/auth/register", json={"email": "t@example.com", "password": "Bus2026safe", "state": "ZZ"}).status_code == 422


def test_push_subscribe_and_send(client, outbox, monkeypatch):
    from app.config import settings
    from app import push
    assert client.get("/api/push/key").status_code == 404           # not configured -> clearly off
    out = __import__("subprocess").run([__import__("sys").executable, "-m", "app.make_vapid"], capture_output=True, text=True).stdout
    keys = dict(l.split("=", 1) for l in out.strip().splitlines())
    monkeypatch.setattr(settings, "vapid_public", keys["VAPID_PUBLIC_KEY"]); monkeypatch.setattr(settings, "vapid_private", keys["VAPID_PRIVATE_KEY"])
    assert client.get("/api/push/key").json()["publicKey"] == keys["VAPID_PUBLIC_KEY"]
    assert "showNotification" in client.get("/sw.js").text
    h = login(client, outbox)
    assert client.post("/api/push/subscribe", json={"endpoint": "https://push.example/x", "keys": {"p256dh": "a", "auth": "b"}}).status_code == 401
    assert client.post("/api/push/subscribe", headers=h, json={"endpoint": "http://bad", "keys": {}}).status_code == 422
    assert client.post("/api/push/subscribe", headers=h, json={"endpoint": "https://push.example/x", "keys": {"p256dh": "a", "auth": "b"}}).status_code == 201
    calls = []
    import pywebpush
    monkeypatch.setattr(pywebpush, "webpush", lambda sub, data, **kw: calls.append((sub["endpoint"], data)))
    uid = client.get("/auth/me", headers=h).json()["id"]
    assert push.send_push(uid, "Find Bus", "412J is 5 min late") == 1 and "412J" in calls[0][1]
