"""Routes REST et SSE Streaming du dialogue avec l'agent coach de vie."""

from __future__ import annotations

import json
from collections.abc import AsyncIterator
from typing import Annotated, Any

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, status
from fastapi.responses import StreamingResponse

from app.agents.life_coach import LifeCoachAgent
from app.agents.memory import extract_and_store_facts, get_user_memories
from app.core.rate_limit import chat_rate_limiter
from app.core.security import get_current_user
from app.models.user import User
from app.schemas.chat import ChatRequest, ChatResponse

router = APIRouter()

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
) -> ChatResponse:
    """Charge le profil authentifié, isole les mémoires et interroge l'agent."""
    try:
        authenticated_user_id = str(current_user.id)
        chat_rate_limiter.check(authenticated_user_id)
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
        return ChatResponse(advice=advice)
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
) -> StreamingResponse:
    """Streame chaque fragment de réponse via Server-Sent Events dès ~600 ms."""
    authenticated_user_id = str(current_user.id)
    chat_rate_limiter.check(authenticated_user_id)
    memory_facts = get_user_memories(authenticated_user_id)
    profile = _profile_from_user(current_user)
    background_tasks.add_task(
        extract_and_store_facts,
        authenticated_user_id,
        payload.message,
    )

    agent = LifeCoachAgent()

    async def _event_generator() -> AsyncIterator[str]:
        try:
            async for delta in agent.stream_advice(
                user_profile=profile,
                user_message=payload.message,
                memory_facts=memory_facts,
            ):
                yield f"data: {json.dumps({'delta': delta}, ensure_ascii=False)}\n\n"
            yield f"data: {json.dumps({'done': True})}\n\n"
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
