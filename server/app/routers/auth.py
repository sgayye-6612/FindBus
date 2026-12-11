"""Sign up, verify e-mail, sign in, sign out, forgot / reset password.

An account only becomes usable after its owner clicks the link sent to that address,
so made-up or mistyped addresses never become accounts."""
from email_validator import EmailNotValidError, validate_email
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..config import settings
from ..db import User, get_db
from ..mailer import MailNotConfigured, send_mail
from ..security import (RateLimit, check_password, current_user, hash_password, make_access_token,
                        make_email_token, password_problem, read_email_token)

router = APIRouter(prefix="/auth", tags=["auth"])
login_limit, mail_limit = RateLimit(10, 900), RateLimit(5, 900)
SENT = "If this address can receive e-mail, a link is on its way. Check your inbox (and spam)."


STATES = {"TG", "AP", "KA", "TN", "DL", "MH", "OD", "HR", "CH", "GJ"}


class RegisterIn(BaseModel):
    email: str
    password: str
    name: str = ""
    state: str = ""


class ProfileIn(BaseModel):
    name: str | None = None
    state: str | None = None


class LoginIn(BaseModel):
    email: str
    password: str


class EmailIn(BaseModel):
    email: str


class TokenIn(BaseModel):
    token: str


class ResetIn(BaseModel):
    token: str
    password: str


def clean_email(raw: str) -> str:
    try:
        return validate_email(raw.strip(), check_deliverability=settings.check_email_dns).normalized.lower()
    except EmailNotValidError as e:
        raise HTTPException(422, f"Enter a valid e-mail address. ({e})")


def find_user(db: Session, email: str) -> User | None:
    return db.scalar(select(User).where(func.lower(User.email) == email.lower()))


def _mail(to: str, subject: str, body: str) -> None:
    try:
        send_mail(to, subject, body)
    except MailNotConfigured:
        raise HTTPException(503, "E-mail sending is not set up on this server, so new accounts cannot be verified yet.")
    except Exception:
        raise HTTPException(502, "We could not send the e-mail. Try again in a few minutes.")


def user_out(u: User) -> dict:
    return {"id": u.id, "email": u.email, "name": u.name, "email_verified": u.email_verified, "state": u.state}


@router.post("/register", status_code=202)
def register(body: RegisterIn, request: Request, db: Session = Depends(get_db)):
    email = clean_email(body.email)
    mail_limit.check(request, email)
    if (p := password_problem(body.password)):
        raise HTTPException(422, p)
    if body.state and body.state not in STATES:
        raise HTTPException(422, "Choose a state from the list.")
    if not settings.email_ready:
        raise HTTPException(503, "E-mail sending is not set up on this server, so new accounts cannot be verified yet.")
    u = find_user(db, email)
    if u and u.email_verified:
        _mail(email, "Find Bus: someone tried to create an account", "Someone tried to create a Find Bus account with this e-mail. "
              f"If it was you, sign in or reset your password at {settings.frontend_url}.\nIf not, you can ignore this e-mail.")
        return {"message": SENT}
    if not u:
        u = User(email=email, name=body.name.strip()[:120], password_hash=hash_password(body.password), state=body.state or None)
        db.add(u)
        db.flush()
    else:  # unverified account: let the person set the password again and resend
        u.password_hash, u.name = hash_password(body.password), body.name.strip()[:120] or u.name
        u.state = body.state or u.state
    link = f"{settings.frontend_url}#verify={make_email_token(u, 'verify', 48)}"
    try:
        _mail(email, "Find Bus: confirm your e-mail", f"Welcome to Find Bus!\n\nConfirm your e-mail address to finish creating your account:\n{link}\n\nThe link works for 48 hours.")
    except HTTPException:
        db.rollback()
        raise
    db.commit()
    return {"message": SENT}


@router.post("/verify")
def verify(body: TokenIn, db: Session = Depends(get_db)):
    u = read_email_token(db, body.token, "verify")
    u.email_verified = True
    db.commit()
    return {"token": make_access_token(u), "user": user_out(u)}


@router.post("/login")
def login(body: LoginIn, request: Request, db: Session = Depends(get_db)):
    login_limit.check(request, body.email.strip())
    u = find_user(db, body.email.strip())
    if not u or not check_password(body.password, u.password_hash):
        raise HTTPException(401, "E-mail or password is incorrect.")
    if not u.email_verified:
        raise HTTPException(403, "Confirm your e-mail first — open the link we sent you, or ask for a new one.")
    return {"token": make_access_token(u), "user": user_out(u)}


@router.post("/resend-verification", status_code=202)
def resend(body: EmailIn, request: Request, db: Session = Depends(get_db)):
    email = clean_email(body.email)
    mail_limit.check(request, email)
    u = find_user(db, email)
    if u and not u.email_verified:
        _mail(email, "Find Bus: confirm your e-mail", f"Confirm your e-mail address:\n{settings.frontend_url}#verify={make_email_token(u, 'verify', 48)}")
    return {"message": SENT}


@router.post("/forgot", status_code=202)
def forgot(body: EmailIn, request: Request, db: Session = Depends(get_db)):
    email = clean_email(body.email)
    mail_limit.check(request, email)
    u = find_user(db, email)
    if u:
        _mail(email, "Find Bus: reset your password", f"Set a new password here (works for 1 hour, once):\n{settings.frontend_url}#reset={make_email_token(u, 'reset', 1)}\n\nIf you didn't ask for this, ignore this e-mail.")
    return {"message": SENT}  # same answer whether or not the account exists


@router.post("/reset")
def reset(body: ResetIn, db: Session = Depends(get_db)):
    u = read_email_token(db, body.token, "reset")
    if (p := password_problem(body.password)):
        raise HTTPException(422, p)
    u.password_hash = hash_password(body.password)
    u.email_verified = True        # they proved they read this inbox
    u.token_version += 1           # signs out every other device
    db.commit()
    return {"token": make_access_token(u), "user": user_out(u)}


@router.post("/logout")
def logout(user: User = Depends(current_user), db: Session = Depends(get_db)):
    user.token_version += 1        # every token issued so far stops working
    db.commit()
    return {"ok": True}


@router.get("/me")
def me(user: User = Depends(current_user)):
    return user_out(user)


@router.put("/me")
def update_me(body: ProfileIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Change the profile: name, or the state whose buses are shown first."""
    if body.state is not None:
        if body.state not in STATES:
            raise HTTPException(422, "Choose a state from the list.")
        user.state = body.state
    if body.name is not None:
        user.name = body.name.strip()[:120]
    db.commit()
    return user_out(user)
