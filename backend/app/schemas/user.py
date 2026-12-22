"""Schémas de validation liés à l'utilisateur."""

from __future__ import annotations

import json
from typing import Any
from uuid import UUID

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

MAX_PREFERENCES_KEYS = 20
MAX_PREFERENCES_KEY_LENGTH = 64
MAX_PREFERENCES_BYTES = 4096

_SCALAR_TYPES = (str, int, float, bool, type(None))


def validate_preferences_payload(value: dict[str, Any]) -> dict[str, Any]:
    """Valide les clés, la profondeur (<= 2) et la taille JSON (<= 4 Ko) des préférences."""
    if len(value) > MAX_PREFERENCES_KEYS:
        raise ValueError(f"Maximum {MAX_PREFERENCES_KEYS} clés autorisées dans preferences.")

    for key, val in value.items():
        if not isinstance(key, str) or not key.strip():
            raise ValueError("Les clés de preferences doivent être des chaînes non vides.")
        if len(key) > MAX_PREFERENCES_KEY_LENGTH:
            raise ValueError(
                f"Chaque clé de preferences doit contenir au plus {MAX_PREFERENCES_KEY_LENGTH} caractères."
            )
        if isinstance(val, dict):
            if len(val) > MAX_PREFERENCES_KEYS:
                raise ValueError(f"Maximum {MAX_PREFERENCES_KEYS} sous-clés autorisées dans preferences.")
            for sub_key, sub_val in val.items():
                if not isinstance(sub_key, str) or not sub_key.strip() or len(sub_key) > MAX_PREFERENCES_KEY_LENGTH:
                    raise ValueError("Sous-clés de preferences invalides.")
                if not isinstance(sub_val, _SCALAR_TYPES):
                    raise ValueError("La profondeur maximale de preferences est de 2 niveaux.")
        elif isinstance(val, list):
            if len(val) > MAX_PREFERENCES_KEYS:
                raise ValueError(f"Maximum {MAX_PREFERENCES_KEYS} éléments autorisés par liste dans preferences.")
            for item in val:
                if not isinstance(item, _SCALAR_TYPES):
                    raise ValueError("La profondeur maximale de preferences est de 2 niveaux.")
        elif not isinstance(val, _SCALAR_TYPES):
            raise ValueError("Type de valeur non supporté dans preferences.")

    serialized_size = len(json.dumps(value, ensure_ascii=False).encode("utf-8"))
    if serialized_size > MAX_PREFERENCES_BYTES:
        raise ValueError(f"La taille de preferences dépasse la limite de {MAX_PREFERENCES_BYTES} octets.")
    return value


class UserCreate(BaseModel):
    """Payload validé pour la création d'un utilisateur."""

    model_config = ConfigDict(
        extra="forbid",
        str_strip_whitespace=True,
        validate_assignment=True,
        frozen=True,
    )

    id: UUID = Field(
        ...,
        description="Identifiant unique universel de l'utilisateur.",
    )
    nom: str = Field(
        ...,
        min_length=1,
        max_length=255,
        description="Nom affiché de l'utilisateur.",
    )
    email: EmailStr = Field(
        ...,
        description="Adresse e-mail unique, normalisée et validée.",
    )
    preferences: dict[str, Any] = Field(
        ...,
        description="Préférences utilisateur fournies explicitement par le client.",
    )

    @field_validator("nom")
    @classmethod
    def _nom_non_vide(cls, value: str) -> str:
        """Rejette un nom composé uniquement d'espaces."""
        if not value.strip():
            raise ValueError("Le nom ne peut pas être vide.")
        return value

    @field_validator("preferences")
    @classmethod
    def _validate_preferences(cls, value: dict[str, Any]) -> dict[str, Any]:
        return validate_preferences_payload(value)
