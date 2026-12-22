"""Routes d'authentification complètes (Lot 1) : JWT + Refresh HttpOnly, OTP, Reset, Magic Link, Mon Compte."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Annotated
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.auth_service import (
    _ensure_utc,
    build_user_public,
    consume_otp_token,
    create_otp_token,
    issue_session,
    revoke_all_user_sessions,
)
from app.core.config import settings
from app.core.database import get_db
from app.core.email_validation import validate_real_email
from app.core.mailer import is_dev_mailer, send_auth_email
from app.core.rate_limit import auth_rate_limiter
from app.core.security import (
    REFRESH_COOKIE_NAME,
    clear_refresh_cookie,
    dummy_verify_password,
    get_current_user,
    hash_password,
    sha256_hex,
    verify_password,
)
from app.models.auth import AuthIdentity, PasskeyCredential, RefreshToken, VerificationToken
from app.models.conversation import Conversation, ConversationMessage
from app.models.program import Program
from app.models.user import User
from app.models.user_memory import UserMemory
from app.models.workout_log import WorkoutLog
from app.schemas.auth import (
    AuthProvidersResponse,
    ChangePasswordRequest,
    DeleteAccountRequest,
    EmailOnlyRequest,
    LoginRequest,
    MagicLinkVerifyRequest,
    MessageResponse,
    ProfileUpdateRequest,
    RegisterRequest,
    ResetPasswordRequest,
    TokenResponse,
    UserPublic,
    VerifyEmailRequest,
)

router = APIRouter()

DbSession = Annotated[Session, Depends(get_db)]
CurrentUser = Annotated[User, Depends(get_current_user)]


def _client_ip(request: Request) -> str:
    return request.client.host if request.client else "unknown"


@router.get(
    "/providers",
    response_model=AuthProvidersResponse,
    summary="Indiquer quelles méthodes de connexion sont configurées sur ce serveur",
)
def auth_providers() -> AuthProvidersResponse:
    return AuthProvidersResponse(
        google_enabled=bool(
            settings.GOOGLE_OAUTH_CLIENT_ID and settings.GOOGLE_OAUTH_CLIENT_SECRET
        ),
        apple_enabled=bool(
            settings.APPLE_OAUTH_CLIENT_ID
            and settings.APPLE_OAUTH_TEAM_ID
            and settings.APPLE_OAUTH_KEY_ID
            and settings.APPLE_OAUTH_PRIVATE_KEY
        ),
        magic_link_enabled=True,
        passkeys_enabled=True,
        dev_mailer=is_dev_mailer(),
    )


@router.post(
    "/register",
    response_model=TokenResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Créer un compte, envoyer le code de vérification e-mail et émettre la session",
)
def register(
    request: Request,
    response: Response,
    payload: RegisterRequest,
    db: DbSession,
) -> TokenResponse:
    auth_rate_limiter.check(_client_ip(request))
    normalized_email = validate_real_email(str(payload.email))
    user = User(
        id=str(uuid4()),
        nom=payload.nom,
        email=normalized_email,
        password_hash=hash_password(payload.password),
        email_verified=False,
        preferences=dict(payload.preferences),
    )
    db.add(user)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Impossible de créer ce compte.",
        ) from None
    db.refresh(user)

    otp = create_otp_token(
        db=db,
        email=normalized_email,
        purpose="email_verify",
        user_id=str(user.id),
    )
    dev_code = send_auth_email(
        to_email=normalized_email,
        subject="Vérifie ton adresse e-mail — Olympia",
        title="Bienvenue sur Olympia",
        intro=f"Bonjour {user.nom}, saisis ce code à 6 chiffres pour confirmer ton adresse e-mail :",
        code=otp,
        footer_note="Ce code expire dans 15 minutes. Si tu n'es pas à l'origine de cette inscription, ignore cet e-mail.",
    )
    return issue_session(
        user=user,
        db=db,
        request=request,
        response=response,
        remember_me=payload.remember_me,
        dev_code=dev_code,
    )


@router.post(
    "/login",
    response_model=TokenResponse,
    status_code=status.HTTP_200_OK,
    summary="Authentifier un utilisateur par e-mail et mot de passe",
)
def login(
    request: Request,
    response: Response,
    payload: LoginRequest,
    db: DbSession,
) -> TokenResponse:
    auth_rate_limiter.check(_client_ip(request))
    normalized_email = str(payload.email).strip().lower()
    user = db.query(User).filter(User.email == normalized_email).first()
    if user is None:
        dummy_verify_password(payload.password)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Identifiants invalides.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    if not verify_password(payload.password, str(user.password_hash or "")):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Identifiants invalides.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return issue_session(
        user=user,
        db=db,
        request=request,
        response=response,
        remember_me=payload.remember_me,
    )


@router.post(
    "/refresh",
    response_model=TokenResponse,
    summary="Renouveler l'access token via le cookie HttpOnly avec rotation sécurisée",
)
def refresh_session(
    request: Request,
    response: Response,
    db: DbSession,
) -> TokenResponse:
    raw_token = request.cookies.get(REFRESH_COOKIE_NAME)
    if not raw_token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Aucune session active.",
        )

    token_row = (
        db.query(RefreshToken)
        .filter(RefreshToken.token_hash == sha256_hex(raw_token))
        .first()
    )
    now = datetime.now(timezone.utc)
    if token_row is None:
        clear_refresh_cookie(response)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session invalide.",
        )

    # Détection de réutilisation d'un refresh token déjà révoqué -> compromet toute la famille.
    if token_row.revoked_at is not None:
        family_rows = (
            db.query(RefreshToken)
            .filter(
                RefreshToken.family_id == token_row.family_id,
                RefreshToken.revoked_at.is_(None),
            )
            .all()
        )
        for row in family_rows:
            row.revoked_at = now
        db.commit()
        clear_refresh_cookie(response)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session révoquée par sécurité. Reconnecte-toi.",
        )

    if _ensure_utc(token_row.expires_at) < now:
        token_row.revoked_at = now
        db.commit()
        clear_refresh_cookie(response)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session expirée. Reconnecte-toi.",
        )

    user = db.get(User, str(token_row.user_id))
    if user is None:
        clear_refresh_cookie(response)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Utilisateur introuvable.",
        )

    # Rotation : révoque l'ancien jeton et émet un successeur dans la même famille.
    remaining_days = max(1, (_ensure_utc(token_row.expires_at) - now).days)
    remember = remaining_days > settings.REFRESH_TOKEN_EXPIRE_DAYS
    token_row.revoked_at = now
    db.commit()

    return issue_session(
        user=user,
        db=db,
        request=request,
        response=response,
        remember_me=remember,
        family_id=str(token_row.family_id),
    )


@router.post(
    "/logout",
    response_model=MessageResponse,
    summary="Déconnecter l'appareil courant et révoquer son refresh token",
)
def logout(request: Request, response: Response, db: DbSession) -> MessageResponse:
    raw_token = request.cookies.get(REFRESH_COOKIE_NAME)
    if raw_token:
        row = (
            db.query(RefreshToken)
            .filter(RefreshToken.token_hash == sha256_hex(raw_token))
            .first()
        )
        if row is not None and row.revoked_at is None:
            row.revoked_at = datetime.now(timezone.utc)
            db.commit()
    clear_refresh_cookie(response)
    return MessageResponse(message="Déconnexion effectuée.")


@router.post(
    "/logout-all",
    response_model=MessageResponse,
    summary="Révoquer toutes les sessions actives sur tous les appareils",
)
def logout_all(
    response: Response,
    current_user: CurrentUser,
    db: DbSession,
) -> MessageResponse:
    revoke_all_user_sessions(db, str(current_user.id))
    clear_refresh_cookie(response)
    return MessageResponse(message="Toutes tes sessions ont été déconnectées.")


# ---------------------------------------------------------------------------
# Vérification d'e-mail (OTP 6 chiffres)
# ---------------------------------------------------------------------------


@router.post(
    "/verify-email",
    response_model=UserPublic,
    summary="Valider son adresse e-mail via le code OTP à 6 chiffres",
)
def verify_email(
    request: Request,
    payload: VerifyEmailRequest,
    db: DbSession,
) -> UserPublic:
    auth_rate_limiter.check(_client_ip(request))
    normalized_email = str(payload.email).strip().lower()
    consume_otp_token(
        db=db,
        email=normalized_email,
        purpose="email_verify",
        code=payload.code,
    )
    user = db.query(User).filter(User.email == normalized_email).first()
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Compte introuvable.")
    user.email_verified = True
    user.email_verified_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(user)
    return build_user_public(user, db)


@router.post(
    "/resend-verification",
    response_model=MessageResponse,
    summary="Renvoyer un code de vérification d'e-mail",
)
def resend_verification(
    request: Request,
    payload: EmailOnlyRequest,
    db: DbSession,
) -> MessageResponse:
    auth_rate_limiter.check(_client_ip(request))
    normalized_email = str(payload.email).strip().lower()
    user = db.query(User).filter(User.email == normalized_email).first()
    dev_code: str | None = None
    if user is not None and not user.email_verified:
        otp = create_otp_token(
            db=db,
            email=normalized_email,
            purpose="email_verify",
            user_id=str(user.id),
        )
        dev_code = send_auth_email(
            to_email=normalized_email,
            subject="Nouveau code de vérification — Olympia",
            title="Confirme ton e-mail",
            intro="Voici ton nouveau code à 6 chiffres pour valider ton compte Olympia :",
            code=otp,
            footer_note="Ce code expire dans 15 minutes.",
        )
    return MessageResponse(
        message="Si ce compte existe et n'est pas encore vérifié, un code vient d'être envoyé.",
        dev_code=dev_code,
    )


# ---------------------------------------------------------------------------
# Mot de passe oublié & réinitialisation sécurisée
# ---------------------------------------------------------------------------


@router.post(
    "/forgot-password",
    response_model=MessageResponse,
    summary="Demander un code de réinitialisation de mot de passe (anti-énumération)",
)
def forgot_password(
    request: Request,
    payload: EmailOnlyRequest,
    db: DbSession,
) -> MessageResponse:
    auth_rate_limiter.check(_client_ip(request))
    normalized_email = str(payload.email).strip().lower()
    user = db.query(User).filter(User.email == normalized_email).first()
    dev_code: str | None = None
    if user is not None:
        otp = create_otp_token(
            db=db,
            email=normalized_email,
            purpose="password_reset",
            user_id=str(user.id),
        )
        dev_code = send_auth_email(
            to_email=normalized_email,
            subject="Réinitialisation de ton mot de passe — Olympia",
            title="Mot de passe oublié",
            intro="Utilise ce code à 6 chiffres pour définir un nouveau mot de passe :",
            code=otp,
            footer_note="Ce code est à usage unique et expire dans 15 minutes. Toutes tes sessions actives seront révoquées.",
        )
    return MessageResponse(
        message="Si un compte correspond à cet e-mail, un code de réinitialisation vient d'être envoyé.",
        dev_code=dev_code,
    )


@router.post(
    "/reset-password",
    response_model=MessageResponse,
    summary="Définir un nouveau mot de passe avec le code OTP et révoquer les anciennes sessions",
)
def reset_password(
    request: Request,
    payload: ResetPasswordRequest,
    db: DbSession,
) -> MessageResponse:
    auth_rate_limiter.check(_client_ip(request))
    normalized_email = str(payload.email).strip().lower()
    consume_otp_token(
        db=db,
        email=normalized_email,
        purpose="password_reset",
        code=payload.code,
    )
    user = db.query(User).filter(User.email == normalized_email).first()
    if user is None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Code invalide ou expiré.")

    user.password_hash = hash_password(payload.new_password)
    if not user.email_verified:
        user.email_verified = True
        user.email_verified_at = datetime.now(timezone.utc)
    db.commit()
    revoke_all_user_sessions(db, str(user.id))
    return MessageResponse(
        message="Mot de passe mis à jour avec succès. Tu peux maintenant te connecter."
    )


# ---------------------------------------------------------------------------
# Lien Magique / Code OTP Passwordless (connexion sans mot de passe)
# ---------------------------------------------------------------------------


@router.post(
    "/magic-link/request",
    response_model=MessageResponse,
    summary="Envoyer un code de connexion sans mot de passe par e-mail",
)
def request_magic_link(
    request: Request,
    payload: EmailOnlyRequest,
    db: DbSession,
) -> MessageResponse:
    auth_rate_limiter.check(_client_ip(request))
    normalized_email = validate_real_email(str(payload.email))
    user = db.query(User).filter(User.email == normalized_email).first()
    otp = create_otp_token(
        db=db,
        email=normalized_email,
        purpose="magic_link",
        user_id=str(user.id) if user else None,
    )
    dev_code = send_auth_email(
        to_email=normalized_email,
        subject="Ton code de connexion rapide — Olympia",
        title="Connexion sans mot de passe",
        intro="Saisis ce code à 6 chiffres dans Olympia pour te connecter immédiatement :",
        code=otp,
        footer_note="Ce code expire dans 15 minutes et ne peut être utilisé qu'une seule fois.",
    )
    return MessageResponse(
        message="Un code de connexion à 6 chiffres vient d'être envoyé à ton adresse e-mail.",
        dev_code=dev_code,
    )


@router.post(
    "/magic-link/verify",
    response_model=TokenResponse,
    summary="Valider un code de connexion Passwordless (crée le compte si nouveau)",
)
def verify_magic_link(
    request: Request,
    response: Response,
    payload: MagicLinkVerifyRequest,
    db: DbSession,
) -> TokenResponse:
    auth_rate_limiter.check(_client_ip(request))
    normalized_email = str(payload.email).strip().lower()
    consume_otp_token(
        db=db,
        email=normalized_email,
        purpose="magic_link",
        code=payload.code,
    )

    now = datetime.now(timezone.utc)
    user = db.query(User).filter(User.email == normalized_email).first()
    if user is None:
        fallback_name = (payload.nom or "").strip() or normalized_email.split("@")[0].capitalize()[:60]
        user = User(
            id=str(uuid4()),
            nom=fallback_name,
            email=normalized_email,
            password_hash="",
            email_verified=True,
            email_verified_at=now,
            preferences={},
        )
        db.add(user)
        db.commit()
        db.refresh(user)
    elif not user.email_verified:
        user.email_verified = True
        user.email_verified_at = now
        db.commit()
        db.refresh(user)

    return issue_session(
        user=user,
        db=db,
        request=request,
        response=response,
        remember_me=payload.remember_me,
    )


# ---------------------------------------------------------------------------
# Espace Mon Compte (profil, changement de mot de passe, suppression RGPD)
# ---------------------------------------------------------------------------


@router.get(
    "/me",
    response_model=UserPublic,
    status_code=status.HTTP_200_OK,
    summary="Retourner le profil complet de l'utilisateur authentifié",
)
def read_me(current_user: CurrentUser, db: DbSession) -> UserPublic:
    return build_user_public(current_user, db)


@router.patch(
    "/me",
    response_model=UserPublic,
    summary="Modifier son nom ou ses préférences sportives",
)
def update_me(
    payload: ProfileUpdateRequest,
    current_user: CurrentUser,
    db: DbSession,
) -> UserPublic:
    if payload.nom is not None:
        current_user.nom = payload.nom
    if payload.preferences is not None:
        current_user.preferences = dict(payload.preferences)
    db.commit()
    db.refresh(current_user)
    return build_user_public(current_user, db)


@router.post(
    "/change-password",
    response_model=MessageResponse,
    summary="Définir ou modifier son mot de passe (révoque les autres sessions)",
)
def change_password(
    payload: ChangePasswordRequest,
    current_user: CurrentUser,
    db: DbSession,
) -> MessageResponse:
    if current_user.password_hash:
        if not payload.current_password or not verify_password(
            payload.current_password,
            str(current_user.password_hash),
        ):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Mot de passe actuel incorrect.",
            )
    current_user.password_hash = hash_password(payload.new_password)
    db.commit()
    revoke_all_user_sessions(db, str(current_user.id))
    return MessageResponse(message="Mot de passe mis à jour avec succès.")


@router.delete(
    "/me",
    response_model=MessageResponse,
    summary="Supprimer définitivement son compte et toutes ses données (RGPD)",
)
def delete_my_account(
    payload: DeleteAccountRequest,
    response: Response,
    current_user: CurrentUser,
    db: DbSession,
) -> MessageResponse:
    _ = payload.confirmation  # validé == "SUPPRIMER" par Pydantic
    uid = str(current_user.id)
    email = str(current_user.email)

    db.query(ConversationMessage).filter(ConversationMessage.user_id == uid).delete(synchronize_session=False)
    db.query(Conversation).filter(Conversation.user_id == uid).delete(synchronize_session=False)
    db.query(Program).filter(Program.user_id == uid).delete(synchronize_session=False)
    db.query(UserMemory).filter(UserMemory.user_id == uid).delete(synchronize_session=False)
    db.query(WorkoutLog).filter(WorkoutLog.user_id == uid).delete(synchronize_session=False)
    db.query(RefreshToken).filter(RefreshToken.user_id == uid).delete(synchronize_session=False)
    db.query(VerificationToken).filter(
        (VerificationToken.user_id == uid) | (VerificationToken.email == email)
    ).delete(synchronize_session=False)
    db.query(AuthIdentity).filter(AuthIdentity.user_id == uid).delete(synchronize_session=False)
    db.query(PasskeyCredential).filter(PasskeyCredential.user_id == uid).delete(synchronize_session=False)
    db.delete(current_user)
    db.commit()

    clear_refresh_cookie(response)
    return MessageResponse(message="Ton compte et toutes tes données ont été supprimés.")
