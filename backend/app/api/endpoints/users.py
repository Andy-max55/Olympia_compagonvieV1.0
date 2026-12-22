"""Routes REST protégées de consultation du profil utilisateur."""

from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status

from app.core.security import get_current_user
from app.models.user import User
from app.schemas.auth import UserPublic

router = APIRouter()

CurrentUser = Annotated[User, Depends(get_current_user)]


def _to_public(user: User) -> UserPublic:
    """Convertit un enregistrement ORM en représentation publique (sans hash)."""
    return UserPublic(
        id=UUID(str(user.id)),
        nom=str(user.nom),
        email=str(user.email),
        preferences=dict(user.preferences) if isinstance(user.preferences, dict) else {},
    )


@router.get(
    "/me",
    response_model=UserPublic,
    summary="Récupérer le profil de l'utilisateur authentifié",
)
def read_current_user(current_user: CurrentUser) -> UserPublic:
    """Retourne exclusivement le profil lié au JWT vérifié."""
    return _to_public(current_user)


@router.get(
    "/{user_id}",
    response_model=UserPublic,
    summary="Récupérer un utilisateur par identifiant (propriétaire uniquement)",
)
def read_user(user_id: str, current_user: CurrentUser) -> UserPublic:
    """Interdit toute lecture de profil tiers (protection anti-IDOR)."""
    if str(current_user.id) != user_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Accès refusé.",
        )
    return _to_public(current_user)
