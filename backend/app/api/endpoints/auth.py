"""Routes d'authentification : inscription, connexion et profil courant."""

from __future__ import annotations

from typing import Annotated
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.rate_limit import auth_rate_limiter
from app.core.security import (
    create_access_token,
    dummy_verify_password,
    get_current_user,
    hash_password,
    verify_password,
)
from app.models.user import User
from app.schemas.auth import LoginRequest, RegisterRequest, TokenResponse, UserPublic

router = APIRouter()

DbSession = Annotated[Session, Depends(get_db)]
CurrentUser = Annotated[User, Depends(get_current_user)]


def _to_public(user: User) -> UserPublic:
    return UserPublic(
        id=UUID(str(user.id)),
        nom=str(user.nom),
        email=str(user.email),
        preferences=dict(user.preferences) if isinstance(user.preferences, dict) else {},
    )


@router.post(
    "/register",
    response_model=TokenResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Créer un compte utilisateur et émettre un JWT",
)
def register(request: Request, payload: RegisterRequest, db: DbSession) -> TokenResponse:
    """Crée un compte avec identifiant généré côté serveur et mot de passe haché."""
    client_ip = request.client.host if request.client else "unknown"
    auth_rate_limiter.check(client_ip)
    normalized_email = str(payload.email).strip().lower()
    user = User(
        id=str(uuid4()),
        nom=payload.nom,
        email=normalized_email,
        password_hash=hash_password(payload.password),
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
    token = create_access_token(str(user.id))
    return TokenResponse(access_token=token, user=_to_public(user))


@router.post(
    "/login",
    response_model=TokenResponse,
    status_code=status.HTTP_200_OK,
    summary="Authentifier un utilisateur existant et émettre un JWT",
)
def login(request: Request, payload: LoginRequest, db: DbSession) -> TokenResponse:
    """Vérifie les identifiants sans révéler si l'adresse e-mail existe."""
    client_ip = request.client.host if request.client else "unknown"
    auth_rate_limiter.check(client_ip)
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
    token = create_access_token(str(user.id))
    return TokenResponse(access_token=token, user=_to_public(user))


@router.get(
    "/me",
    response_model=UserPublic,
    status_code=status.HTTP_200_OK,
    summary="Retourner le profil de l'utilisateur authentifié",
)
def read_me(current_user: CurrentUser) -> UserPublic:
    """Expose uniquement le profil public lié au JWT vérifié."""
    return _to_public(current_user)
