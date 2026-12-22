"""Lot 2 : Authentification OAuth 2.0 / OIDC (Google PKCE & Sign in with Apple)."""

from __future__ import annotations

import base64
import hashlib
import json
from datetime import datetime, timedelta, timezone
from typing import Annotated, Any
from urllib.parse import urlencode
from uuid import uuid4

import httpx
import jwt
from fastapi import APIRouter, Depends, Form, HTTPException, Query, Request, Response, status
from fastapi.responses import RedirectResponse
from jwt import PyJWKClient
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from app.core.auth_service import issue_session
from app.core.config import settings
from app.core.database import get_db
from app.core.rate_limit import auth_rate_limiter
from app.core.security import create_signed_state, generate_opaque_token, sha256_hex, verify_signed_state
from app.models.auth import AuthIdentity, VerificationToken
from app.models.user import User
from app.schemas.auth import TokenResponse

router = APIRouter()

DbSession = Annotated[Session, Depends(get_db)]

# URLs officielles strictement figées (protection anti-SSRF absolue).
_GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
_GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token"
_GOOGLE_USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo"

_APPLE_AUTH_URL = "https://appleid.apple.com/auth/authorize"
_APPLE_TOKEN_URL = "https://appleid.apple.com/auth/token"
_APPLE_JWKS_URL = "https://appleid.apple.com/auth/keys"


def _client_ip(request: Request) -> str:
    return request.client.host if request.client else "unknown"


def _pkce_challenge(verifier: str) -> str:
    digest = hashlib.sha256(verifier.encode("ascii")).digest()
    return base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")


class OAuthExchangeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    code: str = Field(..., min_length=16, max_length=4096)


def _create_oauth_exchange_code(db: Session, user: User) -> str:
    """Crée un code d'échange OAuth signé à usage unique (60s) pour le transfert cross-site."""
    jti = generate_opaque_token()
    now = datetime.now(timezone.utc)
    db.add(
        VerificationToken(
            user_id=str(user.id),
            email=str(user.email),
            purpose="oauth_exchange",
            code_hash=sha256_hex(jti),
            attempts=0,
            expires_at=now + timedelta(seconds=60),
            consumed_at=None,
        )
    )
    db.commit()
    return create_signed_state(
        {"purpose": "oauth_exchange", "uid": str(user.id), "jti": jti},
        expires_seconds=60,
    )


@router.post(
    "/exchange",
    response_model=TokenResponse,
    summary="Échanger un code OAuth à usage unique (60s) contre une session active",
)
def oauth_exchange(
    request: Request,
    response: Response,
    payload: OAuthExchangeRequest,
    db: DbSession,
) -> TokenResponse:
    auth_rate_limiter.check(_client_ip(request))
    data = verify_signed_state(payload.code, expected_purpose="oauth_exchange")
    user_id = str(data.get("uid") or "")
    jti = str(data.get("jti") or "")
    if not user_id or not jti:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Code OAuth invalide.")

    now = datetime.now(timezone.utc)
    token_row = (
        db.query(VerificationToken)
        .filter(
            VerificationToken.purpose == "oauth_exchange",
            VerificationToken.user_id == user_id,
            VerificationToken.code_hash == sha256_hex(jti),
            VerificationToken.consumed_at.is_(None),
        )
        .first()
    )
    if token_row is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Code OAuth expiré ou déjà utilisé.",
        )

    token_row.consumed_at = now
    db.commit()

    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Utilisateur introuvable.")

    return issue_session(
        user=user,
        db=db,
        request=request,
        response=response,
        remember_me=True,
    )


def _upsert_oauth_user(
    *,
    db: Session,
    provider: str,
    provider_user_id: str,
    email: str,
    display_name: str,
    email_verified: bool,
) -> User:
    """Relie une identité OAuth existante ou crée un compte Olympia sans doublon d'e-mail."""
    normalized_email = email.strip().lower()
    now = datetime.now(timezone.utc)

    identity = (
        db.query(AuthIdentity)
        .filter(
            AuthIdentity.provider == provider,
            AuthIdentity.provider_user_id == provider_user_id,
        )
        .first()
    )
    if identity is not None:
        user = db.get(User, str(identity.user_id))
        if user is not None:
            if email_verified and not user.email_verified:
                user.email_verified = True
                user.email_verified_at = now
                db.commit()
                db.refresh(user)
            return user

    user = db.query(User).filter(User.email == normalized_email).first()
    if user is None:
        safe_name = (display_name or "").strip()[:120] or normalized_email.split("@")[0].capitalize()[:60]
        user = User(
            id=str(uuid4()),
            nom=safe_name,
            email=normalized_email,
            password_hash="",
            email_verified=bool(email_verified),
            email_verified_at=now if email_verified else None,
            preferences={},
        )
        db.add(user)
        db.flush()
    elif email_verified and not user.email_verified:
        user.email_verified = True
        user.email_verified_at = now

    db.add(
        AuthIdentity(
            user_id=str(user.id),
            provider=provider,
            provider_user_id=provider_user_id,
            email=normalized_email,
        )
    )
    db.commit()
    db.refresh(user)
    return user


# ---------------------------------------------------------------------------
# GOOGLE OAUTH 2.0 (Authorization Code + PKCE S256 + State signé anti-CSRF)
# ---------------------------------------------------------------------------


@router.get(
    "/google/start",
    summary="Générer l'URL d'autorisation Google OAuth 2.0 (PKCE)",
)
def google_oauth_start(request: Request) -> dict[str, str]:
    auth_rate_limiter.check(_client_ip(request))
    if not settings.GOOGLE_OAUTH_CLIENT_ID or not settings.GOOGLE_OAUTH_CLIENT_SECRET:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="La connexion Google est temporairement indisponible.",
        )

    redirect_uri = (
        settings.GOOGLE_OAUTH_REDIRECT_URI
        or str(request.url_for("google_oauth_callback"))
    )
    code_verifier = generate_opaque_token()
    state_token = create_signed_state(
        {
            "purpose": "oauth_google",
            "cv": code_verifier,
            "ru": redirect_uri,
        },
        expires_seconds=600,
    )
    params = {
        "client_id": settings.GOOGLE_OAUTH_CLIENT_ID,
        "redirect_uri": redirect_uri,
        "response_type": "code",
        "scope": "openid email profile",
        "state": state_token,
        "code_challenge": _pkce_challenge(code_verifier),
        "code_challenge_method": "S256",
        "prompt": "select_account",
    }
    return {"authorization_url": f"{_GOOGLE_AUTH_URL}?{urlencode(params)}"}


@router.get(
    "/google/callback",
    name="google_oauth_callback",
    summary="Callback Google OAuth 2.0 : échange PKCE, pose le cookie HttpOnly et redirige",
)
async def google_oauth_callback(
    request: Request,
    db: DbSession,
    code: str = Query(..., min_length=4, max_length=2048),
    state: str = Query(..., min_length=10, max_length=4096),
) -> RedirectResponse:
    auth_rate_limiter.check(_client_ip(request))
    if not settings.GOOGLE_OAUTH_CLIENT_ID or not settings.GOOGLE_OAUTH_CLIENT_SECRET:
        return RedirectResponse(url=f"{settings.FRONTEND_URL}/?auth_error=google_not_configured")

    state_data = verify_signed_state(state, expected_purpose="oauth_google")
    code_verifier = str(state_data.get("cv") or "")
    redirect_uri = str(state_data.get("ru") or "")

    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            token_res = await client.post(
                _GOOGLE_TOKEN_URL,
                data={
                    "client_id": settings.GOOGLE_OAUTH_CLIENT_ID,
                    "client_secret": settings.GOOGLE_OAUTH_CLIENT_SECRET,
                    "code": code,
                    "code_verifier": code_verifier,
                    "grant_type": "authorization_code",
                    "redirect_uri": redirect_uri,
                },
            )
            if token_res.status_code != 200:
                return RedirectResponse(url=f"{settings.FRONTEND_URL}/?auth_error=google_exchange_failed")
            access_token = token_res.json().get("access_token")
            if not access_token:
                return RedirectResponse(url=f"{settings.FRONTEND_URL}/?auth_error=google_token_missing")

            userinfo_res = await client.get(
                _GOOGLE_USERINFO_URL,
                headers={"Authorization": f"Bearer {access_token}"},
            )
            if userinfo_res.status_code != 200:
                return RedirectResponse(url=f"{settings.FRONTEND_URL}/?auth_error=google_profile_failed")
            profile = userinfo_res.json()
    except Exception:
        return RedirectResponse(url=f"{settings.FRONTEND_URL}/?auth_error=google_network_error")

    sub = str(profile.get("sub") or "").strip()
    email = str(profile.get("email") or "").strip().lower()
    name = str(profile.get("name") or "").strip()
    email_verified = bool(profile.get("email_verified", False))
    if not sub or not email:
        return RedirectResponse(url=f"{settings.FRONTEND_URL}/?auth_error=google_email_missing")

    user = _upsert_oauth_user(
        db=db,
        provider="google",
        provider_user_id=sub,
        email=email,
        display_name=name,
        email_verified=email_verified,
    )
    exchange_code = _create_oauth_exchange_code(db, user)
    redirect = RedirectResponse(
        url=f"{settings.FRONTEND_URL}/?{urlencode({'oauth_code': exchange_code})}",
        status_code=302,
    )
    issue_session(user=user, db=db, request=request, response=redirect, remember_me=True)
    return redirect


# ---------------------------------------------------------------------------
# SIGN IN WITH APPLE (OIDC form_post + ES256 client_secret + JWKS)
# ---------------------------------------------------------------------------


def _build_apple_client_secret() -> str:
    now = datetime.now(timezone.utc)
    private_key = (settings.APPLE_OAUTH_PRIVATE_KEY or "").replace("\\n", "\n")
    return jwt.encode(
        {
            "iss": settings.APPLE_OAUTH_TEAM_ID,
            "iat": now,
            "exp": now + timedelta(minutes=10),
            "aud": "https://appleid.apple.com",
            "sub": settings.APPLE_OAUTH_CLIENT_ID,
        },
        private_key,
        algorithm="ES256",
        headers={"kid": settings.APPLE_OAUTH_KEY_ID},
    )


@router.get(
    "/apple/start",
    summary="Générer l'URL d'autorisation Sign in with Apple",
)
def apple_oauth_start(request: Request) -> dict[str, str]:
    auth_rate_limiter.check(_client_ip(request))
    if not (
        settings.APPLE_OAUTH_CLIENT_ID
        and settings.APPLE_OAUTH_TEAM_ID
        and settings.APPLE_OAUTH_KEY_ID
        and settings.APPLE_OAUTH_PRIVATE_KEY
    ):
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="La connexion Apple est temporairement indisponible.",
        )

    redirect_uri = (
        settings.APPLE_OAUTH_REDIRECT_URI
        or str(request.url_for("apple_oauth_callback"))
    )
    nonce = generate_opaque_token()
    state_token = create_signed_state(
        {
            "purpose": "oauth_apple",
            "nonce": nonce,
            "ru": redirect_uri,
        },
        expires_seconds=600,
    )
    params = {
        "client_id": settings.APPLE_OAUTH_CLIENT_ID,
        "redirect_uri": redirect_uri,
        "response_type": "code",
        "response_mode": "form_post",
        "scope": "name email",
        "state": state_token,
        "nonce": nonce,
    }
    return {"authorization_url": f"{_APPLE_AUTH_URL}?{urlencode(params)}"}


@router.post(
    "/apple/callback",
    name="apple_oauth_callback",
    summary="Callback Sign in with Apple (form_post) : vérifie id_token JWKS, pose cookie HttpOnly",
)
async def apple_oauth_callback(
    request: Request,
    db: DbSession,
    code: str = Form(...),
    state: str = Form(...),
    user_payload: str | None = Form(default=None, alias="user"),
) -> RedirectResponse:
    auth_rate_limiter.check(_client_ip(request))
    if not settings.APPLE_OAUTH_CLIENT_ID:
        return RedirectResponse(url=f"{settings.FRONTEND_URL}/?auth_error=apple_not_configured", status_code=302)

    state_data = verify_signed_state(state, expected_purpose="oauth_apple")
    expected_nonce = str(state_data.get("nonce") or "")
    redirect_uri = str(state_data.get("ru") or "")

    try:
        client_secret = _build_apple_client_secret()
        async with httpx.AsyncClient(timeout=10.0) as client:
            token_res = await client.post(
                _APPLE_TOKEN_URL,
                data={
                    "client_id": settings.APPLE_OAUTH_CLIENT_ID,
                    "client_secret": client_secret,
                    "code": code,
                    "grant_type": "authorization_code",
                    "redirect_uri": redirect_uri,
                },
            )
            if token_res.status_code != 200:
                return RedirectResponse(url=f"{settings.FRONTEND_URL}/?auth_error=apple_exchange_failed", status_code=302)
            id_token = token_res.json().get("id_token")
            if not id_token:
                return RedirectResponse(url=f"{settings.FRONTEND_URL}/?auth_error=apple_token_missing", status_code=302)

        jwks_client = PyJWKClient(_APPLE_JWKS_URL)
        signing_key = jwks_client.get_signing_key_from_jwt(id_token)
        claims: dict[str, Any] = jwt.decode(
            id_token,
            signing_key.key,
            algorithms=["RS256"],
            audience=settings.APPLE_OAUTH_CLIENT_ID,
            issuer="https://appleid.apple.com",
        )
        if expected_nonce and claims.get("nonce") != expected_nonce:
            return RedirectResponse(url=f"{settings.FRONTEND_URL}/?auth_error=apple_nonce_mismatch", status_code=302)
    except Exception:
        return RedirectResponse(url=f"{settings.FRONTEND_URL}/?auth_error=apple_verify_failed", status_code=302)

    sub = str(claims.get("sub") or "").strip()
    email = str(claims.get("email") or "").strip().lower()
    email_verified = str(claims.get("email_verified", "true")).lower() == "true"

    display_name = ""
    if user_payload:
        try:
            parsed_user = json.loads(user_payload)
            name_obj = parsed_user.get("name") or {}
            first = str(name_obj.get("firstName") or "").strip()
            last = str(name_obj.get("lastName") or "").strip()
            display_name = f"{first} {last}".strip()
        except Exception:
            display_name = ""

    if not sub or not email:
        return RedirectResponse(url=f"{settings.FRONTEND_URL}/?auth_error=apple_email_missing", status_code=302)

    user = _upsert_oauth_user(
        db=db,
        provider="apple",
        provider_user_id=sub,
        email=email,
        display_name=display_name,
        email_verified=email_verified,
    )
    exchange_code = _create_oauth_exchange_code(db, user)
    redirect = RedirectResponse(
        url=f"{settings.FRONTEND_URL}/?{urlencode({'oauth_code': exchange_code})}",
        status_code=302,
    )
    issue_session(user=user, db=db, request=request, response=redirect, remember_me=True)
    return redirect
