import os, tempfile
os.environ.setdefault("JWT_SECRET", "test-secret-that-is-long-enough-1234567890")
os.environ.setdefault("DATABASE_URL", "sqlite:///" + os.path.join(tempfile.mkdtemp(), "t.db"))
os.environ["START_POLLER"] = "false"
os.environ["CHECK_EMAIL_DNS"] = "false"      # the test machine has no internet DNS
os.environ["SMTP_HOST"] = "smtp.test"; os.environ["SMTP_FROM"] = "Find Bus <noreply@findbus.test>"
import pytest
from fastapi.testclient import TestClient
from app import mailer
from app.routers import auth as auth_router
from app.db import Base, engine


@pytest.fixture()
def outbox(monkeypatch):
    box = []
    monkeypatch.setattr(auth_router, "send_mail", lambda to, subject, text: box.append({"to": to, "subject": subject, "text": text}))
    return box


@pytest.fixture()
def client():
    from app.main import app
    Base.metadata.drop_all(engine); Base.metadata.create_all(engine)
    auth_router.login_limit.hits.clear(); auth_router.mail_limit.hits.clear()
    with TestClient(app) as c:
        yield c
