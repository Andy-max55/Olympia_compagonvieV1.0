"""Schémas de validation du fil de discussion avec l'agent."""

from __future__ import annotations

from pydantic import BaseModel, ConfigDict, Field, field_validator


class ChatRequest(BaseModel):
    """Payload d'une demande de conseil.

    L'identité de l'utilisateur provient exclusivement du jeton JWT vérifié
    côté serveur ; tout champ ``user_id`` envoyé par le client est rejeté.
    """

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    message: str = Field(
        ...,
        min_length=1,
        max_length=4000,
        description="Message adressé à l'agent.",
    )
    conversation_id: str | None = Field(
        default=None,
        max_length=64,
        description="Identifiant optionnel de la conversation existante.",
    )

    @field_validator("message")
    @classmethod
    def _non_vide(cls, value: str) -> str:
        """Refuse les champs composés uniquement d'espaces."""
        if not value.strip():
            raise ValueError("Ce champ ne peut pas être vide.")
        return value


class ChatResponse(BaseModel):
    """Réponse de l'agent de coaching."""

    model_config = ConfigDict(extra="forbid")

    advice: str = Field(..., min_length=1, description="Conseil généré pour l'utilisateur.")
    conversation_id: str | None = Field(
        default=None,
        description="Identifiant de la conversation persistée.",
    )
    title: str | None = Field(
        default=None,
        description="Titre de la conversation.",
    )
