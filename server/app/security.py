"""Passwords (bcrypt), sign-in tokens (JWT) and one-time e-mail tokens."""
import hashlib
import re
import time
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone

import bcrypt
import jwt
from fastapi import Depends, HTTPException, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from .config import settings
from .db import User, get_db

ALG = "HS256"


def hash_password(pw: str) -> str:
    return bcrypt.hashpw(pw.encode("utf-8")[:72], bcrypt.gensalt(rounds=12)).decode()


def check_password(pw: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(pw.encode("utf-8")[:72], hashed.encode())
    except ValueError:
        return False


def password_problem(pw: str) -> str | None:
    if len(pw) < 8:
        return "Use at least 8 characters."
    if len(pw) > 128:
        return "Use at most 128 characters."
    if not re.search(r"[A-Za-z]", pw) or not re.search(r"\d", pw):
        return "Use at least one letter and one number."
    return None


def _now() -> datetime:
    return datetime.now(timezone.utc)


def make_access_token(user: User) -> str:
    return jwt.encode({"sub": str(user.id), "ver": user.token_version, "typ": "access",
                       "exp": _now() + timedelta(days=settings.jwt_days), "iat": _now()}, settings.jwt_secret, ALG)


def _pw_fingerprint(user: User) -> str:
    # ties reset links to the current password, so a link stops working once it has been used
    return hashlib.sha256(user.password_hash.encode()).hexdigest()[:16]


def make_email_token(user: User, purpose: str, hours: int) -> str:
    claims = {"sub": str(user.id), "typ": purpose, "exp": _now() + timedelta(hours=hours)}
    if purpose == "reset":
        claims["pw"] = _pw_fingerprint(user)
    return jwt.encode(claims, settings.jwt_secret, ALG)


def read_email_token(db: Session, token: str, purpose: str) -> User:
    try:
        c = jwt.decode(token, settings.jwt_secret, algorithms=[ALG])
    except jwt.ExpiredSignatureError:
        raise HTTPException(400, "This link has expired. Ask for a new one.")
    except jwt.PyJWTError:
        raise HTTPException(400, "This link is not valid.")
    if c.get("typ") != purpose:
        raise HTTPException(400, "This link is not valid.")
    user = db.get(User, int(c["sub"]))
    if not user or (purpose == "reset" and c.get("pw") != _pw_fingerprint(user)):
        raise HTTPException(400, "This link has already been used or is not valid.")
    return user


bearer = HTTPBearer(auto_error=False)


def user_from_token(db: Session, token: str) -> User:
    try:
        c = jwt.decode(token, settings.jwt_secret, algorithms=[ALG])
    except jwt.PyJWTError:
        raise HTTPException(401, "Please sign in again.")
    if c.get("typ") != "access":
        raise HTTPException(401, "Please sign in again.")
    user = db.get(User, int(c["sub"]))
    if not user or user.token_version != c.get("ver"):
        raise HTTPException(401, "Please sign in again.")
    return user


def current_user(cred: HTTPAuthorizationCredentials | None = Depends(bearer), db: Session = Depends(get_db)) -> User:
    if not cred:
        raise HTTPException(401, "Sign in to use this.")
    return user_from_token(db, cred.credentials)


class RateLimit:
    """Simple in-memory limit: N attempts per window per key (e-mail + IP)."""

    def __init__(self, n: int, seconds: int):
        self.n, self.s, self.hits = n, seconds, defaultdict(deque)

    def check(self, request: Request, key: str) -> None:
        k = f"{request.client.host if request.client else '-'}|{key.lower()}"
        q, now = self.hits[k], time.time()
        while q and now - q[0] > self.s:
            q.popleft()
        if len(q) >= self.n:
            raise HTTPException(429, "Too many attempts. Wait a few minutes and try again.")
        q.append(now)
