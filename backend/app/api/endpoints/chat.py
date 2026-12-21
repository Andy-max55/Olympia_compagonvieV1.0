"""Routes REST et SSE Streaming du dialogue avec l'agent coach de vie + persistance."""

from __future__ import annotations

import json
import re
from collections.abc import AsyncIterator
from datetime import datetime, timezone
from typing import Annotated, Any
from uuid import uuid4

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, status
from fastapi.responses import StreamingResponse
from langchain_core.messages import AIMessage, BaseMessage, HumanMessage
from sqlalchemy.orm import Session

from app.agents.life_coach import LifeCoachAgent
from app.agents.memory import extract_and_store_facts, get_user_memories
from app.core.database import SessionLocal, get_db
from app.core.rate_limit import chat_rate_limiter
from app.core.security import get_current_user
from app.models.conversation import Conversation, ConversationMessage
from app.models.user import User
from app.schemas.chat import ChatRequest, ChatResponse

router = APIRouter()

DbSession = Annotated[Session, Depends(get_db)]
CurrentUser = Annotated[User, Depends(get_current_user)]


def _profile_from_user(user: User) -> dict[str, Any]:
    """Extrait le profil métier sans exposer de secrets ni de champs internes."""
    preferences: dict[str, Any]
    if isinstance(user.preferences, dict):
        preferences = dict(user.preferences)
    else:
        preferences = {}
    return {
        "id": str(user.id),
        "nom": str(user.nom),
        "preferences": preferences,
    }


def _generate_title(message: str) -> str:
    """Crée un titre court et propre à partir du premier message."""
    compact = re.sub(r"\s+", " ", (message or "").strip())
    if not compact:
        return "Nouvelle discussion"
    if len(compact) <= 52:
        return compact
    return compact[:49].rstrip() + "…"


def _resolve_or_create_conversation(
    db: Session,
    user_id: str,
    conversation_id: str | None,
    first_message: str,
) -> tuple[Conversation, list[BaseMessage]]:
    """Vérifie la propriété de la conversation (anti-IDOR) ou en crée une nouvelle."""
    if conversation_id:
        conv = db.get(Conversation, conversation_id)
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
        prior_rows = (
            db.query(ConversationMessage)
            .filter(
                ConversationMessage.conversation_id == conv.id,
                ConversationMessage.user_id == user_id,
            )
            .order_by(ConversationMessage.id.asc())
            .all()
        )
        history: list[BaseMessage] = [
            AIMessage(content=str(row.content))
            if row.role == "olympia"
            else HumanMessage(content=str(row.content))
            for row in prior_rows[-12:]
        ]
        return conv, history

    now = datetime.now(timezone.utc)
    conv = Conversation(
        id=str(uuid4()),
        user_id=user_id,
        title=_generate_title(first_message),
        is_pinned=False,
        created_at=now,
        updated_at=now,
    )
    db.add(conv)
    db.commit()
    db.refresh(conv)
    return conv, []


def _save_message_sync(conversation_id: str, user_id: str, role: str, content: str) -> None:
    """Enregistre un message dans une session dédiée (sûr après StreamingResponse)."""
    db = SessionLocal()
    try:
        conv = db.get(Conversation, conversation_id)
        if conv is None or str(conv.user_id) != user_id:
            return
        db.add(
            ConversationMessage(
                conversation_id=conversation_id,
                user_id=user_id,
                role=role,
                content=content,
            )
        )
        conv.updated_at = datetime.now(timezone.utc)
        db.commit()
    except Exception:
        db.rollback()
    finally:
        db.close()


@router.post(
    "",
    response_model=ChatResponse,
    status_code=status.HTTP_200_OK,
    summary="Obtenir un conseil de l'agent (mode JSON complet)",
)
async def create_chat(
    payload: ChatRequest,
    background_tasks: BackgroundTasks,
    current_user: CurrentUser,
    db: DbSession,
) -> ChatResponse:
    """Charge le profil authentifié, isole les mémoires, persiste et interroge l'agent."""
    try:
        authenticated_user_id = str(current_user.id)
        chat_rate_limiter.check(authenticated_user_id)
        conv, _ = _resolve_or_create_conversation(
            db,
            authenticated_user_id,
            payload.conversation_id,
            payload.message,
        )
        conv_id = str(conv.id)
        conv_title = str(conv.title)

        memory_facts = get_user_memories(authenticated_user_id)
        background_tasks.add_task(
            extract_and_store_facts,
            authenticated_user_id,
            payload.message,
        )

        agent = LifeCoachAgent()
        advice: str = await agent.generate_advice(
            user_profile=_profile_from_user(current_user),
            user_message=payload.message,
            memory_facts=memory_facts,
        )
        _save_message_sync(conv_id, authenticated_user_id, "user", payload.message)
        _save_message_sync(conv_id, authenticated_user_id, "olympia", advice)
        return ChatResponse(advice=advice, conversation_id=conv_id, title=conv_title)
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Une erreur interne est survenue.",
        ) from None


@router.post(
    "/stream",
    status_code=status.HTTP_200_OK,
    summary="Obtenir un conseil de l'agent en streaming SSE temps réel",
)
async def create_chat_stream(
    payload: ChatRequest,
    background_tasks: BackgroundTasks,
    current_user: CurrentUser,
    db: DbSession,
) -> StreamingResponse:
    """Streame chaque fragment via SSE et persiste la conversation en base."""
    authenticated_user_id = str(current_user.id)
    chat_rate_limiter.check(authenticated_user_id)
    conv, history_override = _resolve_or_create_conversation(
        db,
        authenticated_user_id,
        payload.conversation_id,
        payload.message,
    )
    conv_id = str(conv.id)
    conv_title = str(conv.title)

    # Persiste le message utilisateur immédiatement.
    db.add(
        ConversationMessage(
            conversation_id=conv_id,
            user_id=authenticated_user_id,
            role="user",
            content=payload.message,
        )
    )
    conv.updated_at = datetime.now(timezone.utc)
    db.commit()

    memory_facts = get_user_memories(authenticated_user_id)
    profile = _profile_from_user(current_user)
    background_tasks.add_task(
        extract_and_store_facts,
        authenticated_user_id,
        payload.message,
    )

    agent = LifeCoachAgent()

    async def _event_generator() -> AsyncIterator[str]:
        collected: list[str] = []
        yield f"data: {json.dumps({'conversation_id': conv_id, 'title': conv_title}, ensure_ascii=False)}\n\n"
        try:
            async for delta in agent.stream_advice(
                user_profile=profile,
                user_message=payload.message,
                memory_facts=memory_facts,
                history_override=history_override,
            ):
                collected.append(delta)
                yield f"data: {json.dumps({'delta': delta}, ensure_ascii=False)}\n\n"

            full_text = "".join(collected).strip()
            if full_text:
                _save_message_sync(conv_id, authenticated_user_id, "olympia", full_text)
            yield f"data: {json.dumps({'done': True, 'conversation_id': conv_id})}\n\n"
        except HTTPException as error:
            detail = error.detail if isinstance(error.detail, str) else "Erreur réseau."
            yield f"data: {json.dumps({'error': detail}, ensure_ascii=False)}\n\n"
        except Exception:
            err_msg = "Le réseau est temporairement saturé. Réessaie dans un instant."
            yield f"data: {json.dumps({'error': err_msg}, ensure_ascii=False)}\n\n"

    return StreamingResponse(
        _event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )
