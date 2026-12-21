"""Schémas Pydantic stricts pour l'historique des conversations."""

from __future__ import annotations

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator


class ConversationMessagePublic(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: int
    role: Literal["user", "olympia"]
    content: str
    created_at: datetime


class ConversationSummary(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: UUID
    title: str
    is_pinned: bool
    message_count: int
    preview: str
    created_at: datetime
    updated_at: datetime


class ConversationDetail(ConversationSummary):
    messages: list[ConversationMessagePublic]


class ConversationUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    title: str | None = Field(default=None, min_length=1, max_length=120)
    is_pinned: bool | None = None

    @field_validator("title")
    @classmethod
    def _non_blank_title(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Le titre ne peut pas être vide.")
        return cleaned
