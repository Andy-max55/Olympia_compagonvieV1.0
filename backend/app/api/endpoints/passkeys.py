"""Lot 3 : Passkeys biométriques WebAuthn (Face ID, Touch ID, Windows Hello)."""

from __future__ import annotations

import json
from datetime import datetime, timezone
from typing import Annotated, Any
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy.orm import Session
from webauthn import (
    generate_authentication_options,
    generate_registration_options,
    options_to_json,
    verify_authentication_response,
    verify_registration_response,
)
from webauthn.helpers import base64url_to_bytes, bytes_to_base64url
from webauthn.helpers.structs import (
    AuthenticatorSelectionCriteria,
    PublicKeyCredentialDescriptor,
    ResidentKeyRequirement,
    UserVerificationRequirement,
)

from app.core.auth_service import issue_session
from app.core.config import settings
from app.core.database import get_db
from app.core.rate_limit import auth_rate_limiter
from app.core.security import create_signed_state, get_current_user, verify_signed_state
from app.models.auth import PasskeyCredential
from app.models.user import User
from app.schemas.auth import (
    PasskeyItemPublic,
    PasskeyLoginOptionsRequest,
    PasskeyLoginVerifyRequest,
    PasskeyRegisterVerifyRequest,
    TokenResponse,
)

router = APIRouter()

DbSession = Annotated[Session, Depends(get_db)]
CurrentUser = Annotated[User, Depends(get_current_user)]


def _client_ip(request: Request) -> str:
    return request.client.host if request.client else "unknown"


@router.get(
    "",
    response_model=list[PasskeyItemPublic],
    summary="Lister les Passkeys biométriques enregistrées sur mon compte",
)
def list_passkeys(current_user: CurrentUser, db: DbSession) -> list[PasskeyItemPublic]:
    rows = (
        db.query(PasskeyCredential)
        .filter(PasskeyCredential.user_id == str(current_user.id))
        .order_by(PasskeyCredential.created_at.desc())
        .all()
    )
    return [
        PasskeyItemPublic(
            id=UUID(str(row.id)),
            label=str(row.label),
            created_at=row.created_at,
            last_used_at=row.last_used_at,
        )
        for row in rows
    ]


@router.delete(
    "/{passkey_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Supprimer une Passkey (propriétaire uniquement)",
)
def delete_passkey(passkey_id: str, current_user: CurrentUser, db: DbSession) -> Response:
    row = db.get(PasskeyCredential, passkey_id)
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Passkey introuvable.")
    if str(row.user_id) != str(current_user.id):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Accès refusé.")
    db.delete(row)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/register/options",
    summary="Générer le challenge WebAuthn pour ajouter Face ID / Touch ID / Windows Hello",
)
def passkey_register_options(current_user: CurrentUser, db: DbSession) -> dict[str, Any]:
    uid = str(current_user.id)
    existing = (
        db.query(PasskeyCredential).filter(PasskeyCredential.user_id == uid).all()
    )
    exclude = [
        PublicKeyCredentialDescriptor(id=base64url_to_bytes(str(item.credential_id)))
        for item in existing
    ]

    options = generate_registration_options(
        rp_id=settings.WEBAUTHN_RP_ID,
        rp_name=settings.WEBAUTHN_RP_NAME,
        user_id=uid.encode("utf-8"),
        user_name=str(current_user.email),
        user_display_name=str(current_user.nom),
        exclude_credentials=exclude,
        authenticator_selection=AuthenticatorSelectionCriteria(
            resident_key=ResidentKeyRequirement.PREFERRED,
            user_verification=UserVerificationRequirement.PREFERRED,
        ),
    )
    challenge_b64 = bytes_to_base64url(options.challenge)
    challenge_token = create_signed_state(
        {"purpose": "passkey_register", "uid": uid, "ch": challenge_b64},
        expires_seconds=300,
    )
    return {
        "options": json.loads(options_to_json(options)),
        "challenge_token": challenge_token,
    }


@router.post(
    "/register/verify",
    response_model=PasskeyItemPublic,
    status_code=status.HTTP_201_CREATED,
    summary="Vérifier cryptographiquement et enregistrer une nouvelle Passkey",
)
def passkey_register_verify(
    payload: PasskeyRegisterVerifyRequest,
    current_user: CurrentUser,
    db: DbSession,
) -> PasskeyItemPublic:
    state = verify_signed_state(payload.challenge_token, expected_purpose="passkey_register")
    uid = str(current_user.id)
    if state.get("uid") != uid:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Challenge invalide.")

    expected_challenge = base64url_to_bytes(str(state.get("ch") or ""))
    try:
        verified = verify_registration_response(
            credential=payload.credential,
            expected_challenge=expected_challenge,
            expected_origin=settings.WEBAUTHN_ORIGIN,
            expected_rp_id=settings.WEBAUTHN_RP_ID,
            require_user_verification=False,
        )
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Vérification biométrique refusée ou invalide.",
        ) from None

    cred_id_b64 = bytes_to_base64url(verified.credential_id)
    pub_key_b64 = bytes_to_base64url(verified.credential_public_key)

    if (
        db.query(PasskeyCredential)
        .filter(PasskeyCredential.credential_id == cred_id_b64)
        .first()
        is not None
    ):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cette Passkey est déjà enregistrée.",
        )

    record = PasskeyCredential(
        id=str(uuid4()),
        user_id=uid,
        credential_id=cred_id_b64,
        public_key=pub_key_b64,
        sign_count=int(verified.sign_count),
        label=payload.label.strip()[:80] or "Mon appareil",
        transports=[],
    )
    db.add(record)
    db.commit()
    db.refresh(record)
    return PasskeyItemPublic(
        id=UUID(str(record.id)),
        label=str(record.label),
        created_at=record.created_at,
        last_used_at=record.last_used_at,
    )


@router.post(
    "/login/options",
    summary="Générer le challenge WebAuthn pour se connecter avec une Passkey",
)
def passkey_login_options(
    request: Request,
    payload: PasskeyLoginOptionsRequest,
    db: DbSession,
) -> dict[str, Any]:
    auth_rate_limiter.check(_client_ip(request))
    allow_credentials: list[PublicKeyCredentialDescriptor] | None = None

    if payload.email:
        user = db.query(User).filter(User.email == str(payload.email).lower()).first()
        if user is not None:
            creds = (
                db.query(PasskeyCredential)
                .filter(PasskeyCredential.user_id == str(user.id))
                .all()
            )
            if creds:
                allow_credentials = [
                    PublicKeyCredentialDescriptor(id=base64url_to_bytes(str(c.credential_id)))
                    for c in creds
                ]

    options = generate_authentication_options(
        rp_id=settings.WEBAUTHN_RP_ID,
        allow_credentials=allow_credentials,
        user_verification=UserVerificationRequirement.PREFERRED,
    )
    challenge_b64 = bytes_to_base64url(options.challenge)
    challenge_token = create_signed_state(
        {"purpose": "passkey_login", "ch": challenge_b64},
        expires_seconds=300,
    )
    return {
        "options": json.loads(options_to_json(options)),
        "challenge_token": challenge_token,
    }


@router.post(
    "/login/verify",
    response_model=TokenResponse,
    summary="Vérifier l'assertion biométrique WebAuthn et ouvrir la session",
)
def passkey_login_verify(
    request: Request,
    response: Response,
    payload: PasskeyLoginVerifyRequest,
    db: DbSession,
) -> TokenResponse:
    auth_rate_limiter.check(_client_ip(request))
    state = verify_signed_state(payload.challenge_token, expected_purpose="passkey_login")
    expected_challenge = base64url_to_bytes(str(state.get("ch") or ""))

    raw_id = str(payload.credential.get("id") or payload.credential.get("rawId") or "").strip()
    if not raw_id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Identifiant Passkey manquant.")

    record = (
        db.query(PasskeyCredential)
        .filter(PasskeyCredential.credential_id == raw_id)
        .first()
    )
    if record is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Passkey non reconnue sur Olympia.",
        )

    try:
        verified = verify_authentication_response(
            credential=payload.credential,
            expected_challenge=expected_challenge,
            expected_origin=settings.WEBAUTHN_ORIGIN,
            expected_rp_id=settings.WEBAUTHN_RP_ID,
            credential_public_key=base64url_to_bytes(str(record.public_key)),
            credential_current_sign_count=int(record.sign_count),
            require_user_verification=False,
        )
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentification biométrique invalide.",
        ) from None

    record.sign_count = int(verified.new_sign_count)
    record.last_used_at = datetime.now(timezone.utc)
    db.commit()

    user = db.get(User, str(record.user_id))
    if user is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Compte introuvable.")

    return issue_session(
        user=user,
        db=db,
        request=request,
        response=response,
        remember_me=payload.remember_me,
    )
