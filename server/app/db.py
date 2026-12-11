"""Database tables. PostgreSQL in production (DATABASE_URL=postgresql+psycopg://...), SQLite for a quick local try."""
from datetime import datetime, timezone

from sqlalchemy import (JSON, Boolean, DateTime, ForeignKey, Integer, String, Text, create_engine)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship, sessionmaker

from .config import settings


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Base(DeclarativeBase):
    pass


class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    email: Mapped[str] = mapped_column(String(320), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(120), default="")
    password_hash: Mapped[str] = mapped_column(String(100))          # bcrypt hash, never the password
    email_verified: Mapped[bool] = mapped_column(Boolean, default=False)
    state: Mapped[str | None] = mapped_column(String(8), nullable=True)   # Indian state chosen at sign-up (TG, AP, KA …)
    token_version: Mapped[int] = mapped_column(Integer, default=0)    # raised on logout / password change
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    subscriptions = relationship("Subscription", back_populates="user", cascade="all, delete-orphan")


class Subscription(Base):
    """What a user wants to hear about: a bus, a trip at a stop, a route at a stop, or a stop."""
    __tablename__ = "subscriptions"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(16))          # bus | trip | getoff | route | stop
    network: Mapped[str] = mapped_column(String(32))
    vehicle_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    registration: Mapped[str | None] = mapped_column(String(32), nullable=True)
    trip_id: Mapped[str | None] = mapped_column(String(128), nullable=True)
    route: Mapped[str | None] = mapped_column(String(64), nullable=True)          # route number shown to people
    route_id: Mapped[str | None] = mapped_column(String(128), nullable=True)      # GTFS route_id, matched against the feed
    stop_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    stop_name: Mapped[str | None] = mapped_column(String(200), nullable=True)
    minutes_before: Mapped[int] = mapped_column(Integer, default=5)
    data: Mapped[dict | None] = mapped_column(JSON, nullable=True)                 # journey legs for "journey" alerts
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    user = relationship("User", back_populates="subscriptions")


class AlertEvent(Base):
    """An alert that fired, kept as the user's history. Only created from live feed data."""
    __tablename__ = "alert_events"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    subscription_id: Mapped[int | None] = mapped_column(ForeignKey("subscriptions.id", ondelete="SET NULL"), nullable=True)
    type: Mapped[str] = mapped_column(String(16))          # approach | arrive | delay | deviation | lost | restored | cancel
    text: Mapped[str] = mapped_column(Text)
    data: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)


class PushSubscription(Base):
    """A browser/phone that agreed to receive notifications for this user."""
    __tablename__ = "push_subscriptions"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    endpoint: Mapped[str] = mapped_column(Text, unique=True)
    p256dh: Mapped[str] = mapped_column(String(200))
    auth: Mapped[str] = mapped_column(String(100))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class Preference(Base):
    __tablename__ = "preferences"
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    data: Mapped[dict] = mapped_column(JSON, default=dict)


engine = create_engine(settings.database_url, pool_pre_ping=True,
                       connect_args={"check_same_thread": False} if settings.database_url.startswith("sqlite") else {})
SessionLocal = sessionmaker(bind=engine, expire_on_commit=False)


def init_db() -> None:
    Base.metadata.create_all(engine)
    _upgrade()


def _upgrade() -> None:
    """Adds columns that newer versions need to a database created by an older version (keeps your data)."""
    from sqlalchemy import inspect, text
    insp = inspect(engine)
    want = {"users": {"state": "VARCHAR(8)"}, "subscriptions": {"data": "JSON"}}
    with engine.begin() as con:
        for table, cols in want.items():
            have = {c["name"] for c in insp.get_columns(table)}
            for col, typ in cols.items():
                if col not in have:
                    con.execute(text(f"ALTER TABLE {table} ADD COLUMN {col} {typ}"))


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
