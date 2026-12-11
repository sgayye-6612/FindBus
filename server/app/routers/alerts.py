"""Alert subscriptions, preferences and history for signed-in users."""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from ..db import AlertEvent, Preference, Subscription, User, get_db
from ..live import hub
from ..security import current_user

router = APIRouter(prefix="/api/alerts", tags=["alerts"])
KINDS = {"bus", "trip", "getoff", "route", "stop", "journey"}


class SubIn(BaseModel):
    kind: str
    network: str
    vehicle_id: str | None = None
    registration: str | None = None
    trip_id: str | None = None
    route: str | None = None
    route_id: str | None = None
    stop_id: str | None = None
    stop_name: str | None = None
    minutes_before: int = Field(5, ge=1, le=60)
    data: dict | None = None


def sub_out(s: Subscription) -> dict:
    return {k: getattr(s, k) for k in ("id", "kind", "network", "vehicle_id", "registration", "trip_id", "route", "route_id", "stop_id", "stop_name", "minutes_before", "data")} | {"created_at": s.created_at.isoformat()}


@router.get("/subscriptions")
def list_subs(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return [sub_out(s) for s in db.scalars(select(Subscription).where(Subscription.user_id == user.id).order_by(Subscription.id))]


@router.post("/subscriptions", status_code=201)
def add_sub(body: SubIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if body.kind not in KINDS:
        raise HTTPException(422, "Unknown alert kind.")
    if body.network not in hub.providers:
        raise HTTPException(422, "Live data for this network is not enabled on the server.")
    need = {"bus": body.vehicle_id or body.registration, "trip": body.trip_id and body.stop_id, "getoff": body.trip_id and body.stop_id,
            "route": body.stop_id and (body.route_id or body.route), "stop": body.stop_id,
            "journey": body.data and isinstance(body.data.get("legs"), list) and 2 <= len(body.data["legs"]) <= 4}[body.kind]
    if body.data and len(str(body.data)) > 8000:
        raise HTTPException(422, "Alert data is too large.")
    if not need:
        raise HTTPException(422, "This alert is missing the bus, trip, route or stop it is about.")
    if db.query(Subscription).filter_by(user_id=user.id).count() >= 50:
        raise HTTPException(422, "You can have up to 50 alerts.")
    s = Subscription(user_id=user.id, **body.model_dump())
    db.add(s)
    db.commit()
    return sub_out(s)


@router.delete("/subscriptions/{sub_id}")
def del_sub(sub_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    n = db.execute(delete(Subscription).where(Subscription.id == sub_id, Subscription.user_id == user.id)).rowcount
    db.commit()
    if not n:
        raise HTTPException(404, "Alert not found.")
    return {"ok": True}


@router.get("/history")
def history(limit: int = 100, user: User = Depends(current_user), db: Session = Depends(get_db)):
    rows = db.scalars(select(AlertEvent).where(AlertEvent.user_id == user.id).order_by(AlertEvent.id.desc()).limit(min(limit, 500)))
    return [{"id": e.id, "type": e.type, "text": e.text, "data": e.data, "at": e.created_at.isoformat()} for e in rows]


@router.delete("/history")
def clear_history(user: User = Depends(current_user), db: Session = Depends(get_db)):
    db.execute(delete(AlertEvent).where(AlertEvent.user_id == user.id))
    db.commit()
    return {"ok": True}


@router.get("/preferences")
def get_prefs(user: User = Depends(current_user), db: Session = Depends(get_db)):
    p = db.get(Preference, user.id)
    return p.data if p else {}


@router.put("/preferences")
def put_prefs(data: dict, user: User = Depends(current_user), db: Session = Depends(get_db)):
    allowed = {"min", "approach", "arrive", "delay", "deviation", "lost", "restored", "cancel", "browser", "sound"}
    clean = {k: v for k, v in data.items() if k in allowed and isinstance(v, (bool, int))}
    p = db.get(Preference, user.id) or Preference(user_id=user.id, data={})
    p.data = clean
    db.merge(p)
    db.commit()
    return clean
