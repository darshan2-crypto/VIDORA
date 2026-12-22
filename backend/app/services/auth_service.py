"""Authentication, password hashing, JWT tokens, and local-dev user support."""

import base64
import hashlib
import hmac
import json
import secrets
import threading
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database.session import get_db
from app.models.entities import Profile, User, UserSettings

bearer_scheme = HTTPBearer(auto_error=False)
_LOCAL_DEV_LOCK = threading.Lock()


def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    iterations = 200_000
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), iterations)
    return f"pbkdf2_sha256${iterations}${salt}${dk.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        scheme, iter_s, salt, expected_hex = stored_hash.split("$", 3)
        if scheme != "pbkdf2_sha256":
            return False
        dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), int(iter_s))
        return hmac.compare_digest(dk.hex(), expected_hex)
    except Exception:
        return False


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(data: str) -> bytes:
    padding = "=" * (-len(data) % 4)
    return base64.urlsafe_b64decode(data + padding)


def create_access_token(user_id: str, username: str, email: str, expires_minutes: Optional[int] = None) -> str:
    settings = get_settings()
    exp_mins = expires_minutes or settings.access_token_expire_minutes
    now = datetime.now(timezone.utc)
    payload = {
        "sub": user_id,
        "username": username,
        "email": email,
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(minutes=exp_mins)).timestamp()),
        "iss": "verilogtutor",
    }
    header = {"alg": "HS256", "typ": "JWT"}
    h_b64 = _b64url_encode(json.dumps(header, separators=(",", ":")).encode("utf-8"))
    p_b64 = _b64url_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    signing_input = f"{h_b64}.{p_b64}".encode("ascii")
    sig = hmac.new(settings.secret_key.encode("utf-8"), signing_input, hashlib.sha256).digest()
    return f"{h_b64}.{p_b64}.{_b64url_encode(sig)}"


def decode_access_token(token: str) -> dict:
    settings = get_settings()
    parts = token.split(".")
    if len(parts) != 3:
        raise ValueError("Malformed token")
    h_b64, p_b64, s_b64 = parts
    signing_input = f"{h_b64}.{p_b64}".encode("ascii")
    expected_sig = hmac.new(settings.secret_key.encode("utf-8"), signing_input, hashlib.sha256).digest()
    actual_sig = _b64url_decode(s_b64)
    is_supabase = False
    if not hmac.compare_digest(expected_sig, actual_sig):
        # Optional Supabase HS256 fallback if configured
        if settings.supabase_jwt_secret:
            supa_sig = hmac.new(settings.supabase_jwt_secret.encode("utf-8"), signing_input, hashlib.sha256).digest()
            if not hmac.compare_digest(supa_sig, actual_sig):
                raise ValueError("Invalid token signature")
            is_supabase = True
        else:
            raise ValueError("Invalid token signature")

    payload = json.loads(_b64url_decode(p_b64).decode("utf-8"))
    if not is_supabase and payload.get("iss") != "verilogtutor":
        raise ValueError("Invalid token issuer")
    if int(payload.get("exp", 0)) < int(datetime.now(timezone.utc).timestamp()):
        raise ValueError("Token expired")
    if is_supabase:
        payload["_supabase"] = True
    return payload


def _resolve_user_from_token_payload(payload: dict, db: Session) -> Optional[User]:
    user_id = payload.get("sub")
    if not user_id:
        return None
    user = db.query(User).filter(User.id == user_id, User.is_active == True).first()  # noqa: E712
    if user:
        return user
    # Auto-provision local profile mirror for verified Supabase JWT identities
    if payload.get("_supabase"):
        email = str(payload.get("email") or f"{user_id}@supabase.local").strip().lower()[:255]
        raw_uname = str(payload.get("username") or email.split("@")[0] or f"supa_{str(user_id)[:8]}")
        username = "".join(c for c in raw_uname if c.isalnum() or c in "_.-")[:56] or f"user_{str(user_id)[:8]}"
        if db.query(User).filter(User.username == username).first():
            username = f"{username[:48]}_{str(user_id)[:6]}"
        try:
            user = User(
                id=str(user_id)[:36],
                email=email,
                username=username,
                password_hash=hash_password(secrets.token_urlsafe(32)),
                is_active=True,
                is_local_dev=False,
            )
            db.add(user)
            db.flush()
            db.add(Profile(user_id=user.id, display_name=username))
            db.add(UserSettings(user_id=user.id))
            db.commit()
            db.refresh(user)
            return user
        except IntegrityError:
            db.rollback()
            return db.query(User).filter(User.id == str(user_id)[:36], User.is_active == True).first()  # noqa: E712
    return None


def get_or_create_local_dev_user(db: Session) -> User:
    existing = db.query(User).filter(User.is_local_dev == True).first()  # noqa: E712
    if existing:
        return existing
    with _LOCAL_DEV_LOCK:
        existing = db.query(User).filter(
            (User.is_local_dev == True) | (User.username == "localdev") | (User.email == "local@verilogtutor.dev")  # noqa: E712
        ).first()
        if existing:
            return existing
        user = User(
            email="local@verilogtutor.dev",
            username="localdev",
            password_hash=hash_password(secrets.token_urlsafe(32)),
            is_active=True,
            is_local_dev=True,
        )
        try:
            db.add(user)
            db.flush()
            db.add(Profile(user_id=user.id, display_name="Local Engineer"))
            db.add(UserSettings(user_id=user.id))
            db.commit()
            db.refresh(user)
            return user
        except IntegrityError:
            db.rollback()
            fallback = db.query(User).filter(
                (User.is_local_dev == True) | (User.username == "localdev") | (User.email == "local@verilogtutor.dev")  # noqa: E712
            ).first()
            if fallback:
                return fallback
            raise


def get_current_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> User:
    settings = get_settings()
    if credentials and credentials.credentials:
        try:
            payload = decode_access_token(credentials.credentials)
            user = _resolve_user_from_token_payload(payload, db)
            if not user:
                raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User account not found or inactive")
            return user
        except HTTPException:
            raise
        except Exception as exc:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail=f"Invalid authentication credentials: {exc}",
            ) from exc

    if settings.allow_local_dev_mode:
        return get_or_create_local_dev_user(db)

    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Authentication required",
    )


def authenticate_ws_token(token: Optional[str], db: Session) -> Optional[User]:
    settings = get_settings()
    if token:
        try:
            payload = decode_access_token(token)
            return _resolve_user_from_token_payload(payload, db)
        except Exception:
            return None
    if settings.allow_local_dev_mode:
        return get_or_create_local_dev_user(db)
    return None


def get_optional_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> Optional[User]:
    if credentials and credentials.credentials:
        try:
            payload = decode_access_token(credentials.credentials)
            return _resolve_user_from_token_payload(payload, db)
        except Exception:
            return None
    settings = get_settings()
    if settings.allow_local_dev_mode:
        return get_or_create_local_dev_user(db)
    return None
