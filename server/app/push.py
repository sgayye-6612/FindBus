"""Web Push: notifications on the user's phone/computer even when Find Bus is closed."""
import json
import logging

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from .config import settings
from .db import PushSubscription, SessionLocal, User, get_db
from .security import current_user

log = logging.getLogger("findbus.push")
router = APIRouter(tags=["push"])
enabled = lambda: bool(settings.vapid_public and settings.vapid_private)


class SubIn(BaseModel):
    endpoint: str
    keys: dict


@router.get("/api/push/key")
def key():
    if not enabled():
        raise HTTPException(404, "Notifications are not set up on this server.")
    return {"publicKey": settings.vapid_public}


@router.post("/api/push/subscribe", status_code=201)
def subscribe(body: SubIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if not enabled():
        raise HTTPException(404, "Notifications are not set up on this server.")
    if not body.endpoint.startswith("https://") or not body.keys.get("p256dh") or not body.keys.get("auth"):
        raise HTTPException(422, "Invalid push subscription.")
    old = db.scalar(select(PushSubscription).where(PushSubscription.endpoint == body.endpoint))
    if old:
        old.user_id, old.p256dh, old.auth = user.id, body.keys["p256dh"], body.keys["auth"]
    else:
        db.add(PushSubscription(user_id=user.id, endpoint=body.endpoint, p256dh=body.keys["p256dh"], auth=body.keys["auth"]))
    db.commit()
    return {"ok": True}


@router.post("/api/push/unsubscribe")
def unsubscribe(body: SubIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    db.execute(delete(PushSubscription).where(PushSubscription.endpoint == body.endpoint, PushSubscription.user_id == user.id))
    db.commit()
    return {"ok": True}


SW = """const SHELL = 'findbus-shell-v1';
self.addEventListener('install', e => { e.waitUntil(caches.open(SHELL).then(c => c.addAll(['/', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png'])).catch(() => {})); self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== SHELL).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
// the app page: always try the network first (fresh version), fall back to the saved copy when offline.
// Live bus data is never served from this cache.
self.addEventListener('fetch', e => { const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  if (e.request.mode === 'navigate' || u.pathname === '/manifest.webmanifest' || u.pathname.startsWith('/icons/')) {
    e.respondWith(fetch(e.request).then(r => { if (r.ok && e.request.mode === 'navigate') { const c = r.clone(); caches.open(SHELL).then(x => x.put('/', c)); } return r; })
      .catch(() => caches.match(e.request.mode === 'navigate' ? '/' : e.request))); } });
self.addEventListener('push', e => { let d = {}; try { d = e.data.json(); } catch (x) { d = {body: e.data && e.data.text()}; }
  e.waitUntil(self.registration.showNotification(d.title || 'Find Bus', {body: d.body || '', tag: d.tag, renotify: true, icon: '/icons/icon-192.png'})); });
self.addEventListener('notificationclick', e => { e.notification.close(); e.waitUntil(clients.matchAll({type: 'window'}).then(ws => ws.length ? ws[0].focus() : clients.openWindow('/'))); });"""


@router.get("/sw.js", include_in_schema=False)
def service_worker():
    return Response(SW, media_type="application/javascript", headers={"Service-Worker-Allowed": "/", "Cache-Control": "no-cache"})


def send_push(user_id: int, title: str, body: str, tag: str = "findbus") -> int:
    """Sends to every device of the user; removes devices the push service says are gone. Returns how many were sent."""
    if not enabled():
        return 0
    from pywebpush import WebPushException, webpush
    sent = 0
    with SessionLocal() as db:
        for s in db.scalars(select(PushSubscription).where(PushSubscription.user_id == user_id)).all():
            try:
                webpush({"endpoint": s.endpoint, "keys": {"p256dh": s.p256dh, "auth": s.auth}}, json.dumps({"title": title, "body": body, "tag": tag}),
                        vapid_private_key=settings.vapid_private, vapid_claims={"sub": settings.vapid_subject}, ttl=600)
                sent += 1
            except WebPushException as e:
                if e.response is not None and e.response.status_code in (404, 410):
                    db.delete(s)
                else:
                    log.warning("push failed: %s", e)
            except Exception as e:
                log.warning("push failed: %s", e)
        db.commit()
    return sent
