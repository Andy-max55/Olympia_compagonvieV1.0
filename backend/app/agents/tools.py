"""Outils que le coach peut appeler pendant la conversation (contrôle d'agence strict)."""

from __future__ import annotations

import re
import threading
from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass, field
from typing import Literal

from langchain.tools import tool
from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.core.database import SessionLocal
from app.models.workout_log import WorkoutLog

MAX_TOOL_CALLS_PER_TURN = 1

_SESSION_TYPE_RE = re.compile(r"^[A-Za-zÀ-ÖØ-öø-ÿ0-9 '\-/]+$")

_INTENSITY_MAP: dict[str, Literal["Légère", "Modérée", "Maximale"]] = {
    "legere": "Légère",
    "légère": "Légère",
    "moderee": "Modérée",
    "modérée": "Modérée",
    "maximale": "Maximale",
}


@dataclass
class _ToolTurnState:
    """État mutable partagé entre threads d'un même tour agent (anti-boucle fiable)."""

    user_id: str
    calls: int = 0
    lock: threading.Lock = field(default_factory=threading.Lock)


# État d'exécution injecté côté serveur uniquement.
# Le LLM ne peut jamais choisir ou falsifier le ``user_id`` cible ni boucler.
_active_turn_state: ContextVar[_ToolTurnState | None] = ContextVar(
    "active_turn_state",
    default=None,
)


class EnregistrerSeanceArgs(BaseModel):
    """Schéma Pydantic strict validant tous les arguments avant écriture en base."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    type_seance: str = Field(
        ...,
        min_length=2,
        max_length=60,
        description="Nature de la séance (lettres, chiffres, espaces, apostrophe, tiret ou slash).",
    )
    duree_minutes: int = Field(
        ...,
        ge=1,
        le=480,
        description="Durée réelle de la séance en minutes (entre 1 et 480).",
    )
    intensite: Literal["Légère", "Modérée", "Maximale"] = Field(
        ...,
        description="Intensité ressentie : Légère, Modérée ou Maximale.",
    )

    @field_validator("type_seance")
    @classmethod
    def _validate_type_seance(cls, value: str) -> str:
        if not _SESSION_TYPE_RE.fullmatch(value):
            raise ValueError("Caractères non autorisés dans le type de séance.")
        return value

    @field_validator("duree_minutes", mode="before")
    @classmethod
    def _reject_bool_duration(cls, value: object) -> object:
        if isinstance(value, bool):
            raise ValueError("La durée doit être un entier en minutes, pas un booléen.")
        return value

    @field_validator("intensite", mode="before")
    @classmethod
    def _normalize_intensity(cls, value: object) -> object:
        if not isinstance(value, str):
            return value
        normalized = _INTENSITY_MAP.get(value.strip().lower())
        if normalized is None:
            raise ValueError("Intensité invalide. Valeurs autorisées : Légère, Modérée, Maximale.")
        return normalized


@contextmanager
def bind_tool_user(user_id: str) -> Iterator[None]:
    """Lie l'exécution des outils au ``user_id`` authentifié et initialise le compteur."""
    uid = (user_id or "").strip()
    if not uid:
        raise ValueError("Un user_id authentifié est requis pour exécuter les outils.")
    token = _active_turn_state.set(_ToolTurnState(user_id=uid))
    try:
        yield
    finally:
        _active_turn_state.reset(token)


@tool(args_schema=EnregistrerSeanceArgs)
def enregistrer_seance(
    type_seance: str,
    duree_minutes: int,
    intensite: Literal["Légère", "Modérée", "Maximale"],
) -> str:
    """Enregistre une séance de sport que l'athlète vient de terminer.

    Appelle cet outil uniquement lorsque le type, la durée en minutes et
    l'intensité ont été donnés. Intensités attendues : Légère, Modérée, Maximale.
    """
    state = _active_turn_state.get()
    if state is None or not state.user_id:
        return "Séance refusée : aucun utilisateur authentifié n'est lié à cet appel."

    with state.lock:
        if state.calls >= MAX_TOOL_CALLS_PER_TURN:
            return "Séance refusée : une seule séance peut être enregistrée par message."
        state.calls += 1
        uid = state.user_id

    db = SessionLocal()
    try:
        db.add(
            WorkoutLog(
                user_id=uid,
                type_seance=type_seance,
                duree_minutes=int(duree_minutes),
                intensite=intensite,
            )
        )
        db.commit()
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()
    return "Séance enregistrée avec succès dans la base."
