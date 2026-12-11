import re
from app.config import settings

link = lambda mail, kind: re.search(kind + r"=([\w\-\.]+)", mail["text"]).group(1)


def signup(client, outbox, email="asha@example.com", pw="Bus2026safe"):
    r = client.post("/auth/register", json={"email": email, "password": pw, "name": "Asha"})
    assert r.status_code == 202, r.text
    return link(outbox[-1], "verify")


def test_rejects_bad_email_and_weak_password(client, outbox):
    assert client.post("/auth/register", json={"email": "not-an-email", "password": "Bus2026safe"}).status_code == 422
    assert client.post("/auth/register", json={"email": "a@example.com", "password": "short1"}).status_code == 422
    assert client.post("/auth/register", json={"email": "a@example.com", "password": "onlyletters"}).status_code == 422
    assert outbox == []


def test_no_account_without_email_service(client, monkeypatch):
    monkeypatch.setattr(settings, "smtp_host", ""); monkeypatch.setattr(settings, "dev_print_emails", False)
    r = client.post("/auth/register", json={"email": "b@example.com", "password": "Bus2026safe"})
    assert r.status_code == 503
    assert client.post("/auth/login", json={"email": "b@example.com", "password": "Bus2026safe"}).status_code == 401


def test_full_account_flow(client, outbox):
    tok = signup(client, outbox)
    # not verified yet -> cannot sign in
    assert client.post("/auth/login", json={"email": "asha@example.com", "password": "Bus2026safe"}).status_code == 403
    r = client.post("/auth/verify", json={"token": tok}); assert r.status_code == 200
    assert r.json()["user"]["email_verified"] is True
    # wrong password / unknown account -> same 401 message
    bad1 = client.post("/auth/login", json={"email": "asha@example.com", "password": "Wrong2026x"})
    bad2 = client.post("/auth/login", json={"email": "nobody@example.com", "password": "Bus2026safe"})
    assert bad1.status_code == bad2.status_code == 401 and bad1.json() == bad2.json()
    r = client.post("/auth/login", json={"email": "ASHA@example.com", "password": "Bus2026safe"}); assert r.status_code == 200
    h = {"Authorization": "Bearer " + r.json()["token"]}
    assert client.get("/auth/me", headers=h).json()["email"] == "asha@example.com"
    assert client.post("/auth/logout", headers=h).status_code == 200
    assert client.get("/auth/me", headers=h).status_code == 401          # token no longer works


def test_password_reset_is_single_use(client, outbox):
    client.post("/auth/verify", json={"token": signup(client, outbox)})
    assert client.post("/auth/forgot", json={"email": "unknown@example.com"}).status_code == 202   # no hint whether it exists
    n = len(outbox)
    assert client.post("/auth/forgot", json={"email": "asha@example.com"}).status_code == 202
    assert len(outbox) == n + 1
    rt = link(outbox[-1], "reset")
    assert client.post("/auth/reset", json={"token": rt, "password": "weak"}).status_code == 422
    assert client.post("/auth/reset", json={"token": rt, "password": "NewPass2026"}).status_code == 200
    assert client.post("/auth/reset", json={"token": rt, "password": "Other2026pw"}).status_code == 400   # used
    assert client.post("/auth/login", json={"email": "asha@example.com", "password": "NewPass2026"}).status_code == 200
    assert client.post("/auth/login", json={"email": "asha@example.com", "password": "Bus2026safe"}).status_code == 401


def test_password_stored_hashed(client, outbox):
    signup(client, outbox)
    from app.db import SessionLocal, User
    with SessionLocal() as db:
        u = db.query(User).one()
        assert "Bus2026safe" not in u.password_hash and u.password_hash.startswith("$2")


def test_login_rate_limited(client, outbox):
    codes = [client.post("/auth/login", json={"email": "x@example.com", "password": "Nope12345"}).status_code for _ in range(12)]
    assert codes[-1] == 429
