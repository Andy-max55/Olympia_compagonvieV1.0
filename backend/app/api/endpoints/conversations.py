"""Routes REST sécurisées de gestion de l'historique des conversations."""

from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import get_current_user
from app.models.conversation import Conversation, ConversationMessage
from app.models.user import User
from app.schemas.conversation import (
    ConversationDetail,
    ConversationMessagePublic,
    ConversationSummary,
    ConversationUpdateRequest,
)

router = APIRouter()

DbSession = Annotated[Session, Depends(get_db)]
CurrentUser = Annotated[User, Depends(get_current_user)]


def _get_owned_conversation(db: Session, conv_id: str, user_id: str) -> Conversation:
    conv = db.get(Conversation, conv_id)
    if conv is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Conversation introuvable.",
        )
    if str(conv.user_id) != user_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Accès refusé.",
        )
    return conv


def _build_summary(conv: Conversation, db: Session) -> ConversationSummary:
    messages = (
        db.query(ConversationMessage)
        .filter(
            ConversationMessage.conversation_id == conv.id,
            ConversationMessage.user_id == conv.user_id,
        )
        .order_by(ConversationMessage.id.desc())
        .all()
    )
    count = len(messages)
    preview = ""
    if messages:
        preview = (messages[0].content or "").replace("\n", " ").strip()[:100]
    return ConversationSummary(
        id=UUID(str(conv.id)),
        title=str(conv.title),
        is_pinned=bool(conv.is_pinned),
        message_count=count,
        preview=preview,
        created_at=conv.created_at,
        updated_at=conv.updated_at,
    )


@router.get(
    "",
    response_model=list[ConversationSummary],
    summary="Lister et rechercher les conversations de l'utilisateur authentifié",
)
def list_conversations(
    current_user: CurrentUser,
    db: DbSession,
    q: str = Query(default="", max_length=120, description="Terme de recherche (titre ou contenu)."),
) -> list[ConversationSummary]:
    uid = str(current_user.id)
    query = db.query(Conversation).filter(Conversation.user_id == uid)

    term = q.strip()
    if term:
        pattern = f"%{term}%"
        matching_conv_ids = (
            db.query(ConversationMessage.conversation_id)
            .filter(
                ConversationMessage.user_id == uid,
                ConversationMessage.content.ilike(pattern),
            )
            .subquery()
        )
        query = query.filter(
            or_(
                Conversation.title.ilike(pattern),
                Conversation.id.in_(matching_conv_ids),
            )
        )

    rows = (
        query.order_by(Conversation.is_pinned.desc(), Conversation.updated_at.desc())
        .limit(100)
        .all()
    )
    return [_build_summary(row, db) for row in rows]


@router.get(
    "/{conv_id}",
    response_model=ConversationDetail,
    summary="Récupérer une conversation et ses messages (propriétaire uniquement)",
)
def get_conversation(
    conv_id: str,
    current_user: CurrentUser,
    db: DbSession,
) -> ConversationDetail:
    uid = str(current_user.id)
    conv = _get_owned_conversation(db, conv_id, uid)
    rows = (
        db.query(ConversationMessage)
        .filter(
            ConversationMessage.conversation_id == conv.id,
            ConversationMessage.user_id == uid,
        )
        .order_by(ConversationMessage.id.asc())
        .all()
    )
    summary = _build_summary(conv, db)
    messages = [
        ConversationMessagePublic(
            id=int(m.id),
            role="olympia" if m.role == "olympia" else "user",
            content=str(m.content),
            created_at=m.created_at,
        )
        for m in rows
    ]
    return ConversationDetail(**summary.model_dump(), messages=messages)


@router.patch(
    "/{conv_id}",
    response_model=ConversationSummary,
    summary="Renommer ou épingler une conversation (propriétaire uniquement)",
)
def update_conversation(
    conv_id: str,
    payload: ConversationUpdateRequest,
    current_user: CurrentUser,
    db: DbSession,
) -> ConversationSummary:
    uid = str(current_user.id)
    conv = _get_owned_conversation(db, conv_id, uid)
    if payload.title is not None:
        conv.title = payload.title
    if payload.is_pinned is not None:
        conv.is_pinned = bool(payload.is_pinned)
    db.commit()
    db.refresh(conv)
    return _build_summary(conv, db)


@router.delete(
    "/{conv_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Supprimer définitivement une conversation (propriétaire uniquement)",
)
def delete_conversation(
    conv_id: str,
    current_user: CurrentUser,
    db: DbSession,
) -> Response:
    uid = str(current_user.id)
    conv = _get_owned_conversation(db, conv_id, uid)
    db.delete(conv)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
