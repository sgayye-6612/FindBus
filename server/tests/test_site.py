"""Snapshot data, install-as-app files and the AI assistant endpoint."""
import gzip
import json

import httpx

from app.config import settings
from app.routers import site


def test_snapshot_served_gzipped(client):
    r = client.get("/data/tgsrtc.json", headers={"Accept-Encoding": "gzip"})
    assert r.status_code == 200 and r.headers["content-encoding"] == "gzip"
    d = r.json()   # the test client unzips it, like a browser
    assert d["sid"] and d["tt"] and any(x["mode"] == "metro" for x in d["extra"])


def test_snapshot_unknown_network(client):
    assert client.get("/data/nowhere.json").status_code == 404
    assert client.get("/data/..%2Fsecret.json").status_code == 404


def test_manifest_and_icons(client):
    m = client.get("/manifest.webmanifest").json()
    assert m["display"] == "standalone" and len(m["icons"]) == 2
    assert client.get("/icons/icon-192.png").headers["content-type"] == "image/png"
    assert client.get("/icons/other.png").status_code == 404
    sw = client.get("/sw.js").text
    assert "fetch" in sw and "push" in sw


def test_app_page_links_manifest(client):
    html = client.get("/").text
    assert 'rel="manifest"' in html and "FINDBUS_SERVER" in html


def test_assistant_off_without_key(client, monkeypatch):
    monkeypatch.setattr(settings, "anthropic_api_key", "")
    assert client.get("/api/assistant/status").json() == {"enabled": False}
    assert client.post("/api/assistant", json={"messages": [{"role": "user", "content": "hi"}]}).status_code == 503


def test_assistant_passes_tools_and_never_leaks_key(client, monkeypatch):
    monkeypatch.setattr(settings, "anthropic_api_key", "sk-test")
    seen = {}

    class FakeClient:
        def __init__(self, *a, **k): pass
        async def __aenter__(self): return self
        async def __aexit__(self, *a): return False
        async def post(self, url, headers=None, json=None):
            seen.update(url=url, headers=headers, body=json)
            return httpx.Response(200, json={"content": [{"type": "tool_use", "id": "t1", "name": "plan_trip", "input": {"from": "Uppal", "to": "JNTUH"}}], "stop_reason": "tool_use"})

    monkeypatch.setattr(site.httpx, "AsyncClient", FakeClient)
    site._hits.clear()
    r = client.post("/api/assistant", json={"messages": [{"role": "user", "content": "Uppal to JNTUH?"}]})
    assert r.status_code == 200 and r.json()["stop_reason"] == "tool_use"
    assert "sk-test" not in r.text
    assert {t["name"] for t in seen["body"]["tools"]} >= {"plan_trip", "track_route", "stop_departures"}
    assert "Never guess" in seen["body"]["system"]


def test_assistant_rejects_bad_messages(client, monkeypatch):
    monkeypatch.setattr(settings, "anthropic_api_key", "sk-test")
    assert client.post("/api/assistant", json={"messages": [{"role": "system", "content": "x"}]}).status_code == 422
    assert client.post("/api/assistant", json={"messages": [{"role": "user", "content": "x" * 70000}]}).status_code == 413
