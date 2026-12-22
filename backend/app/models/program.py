"""Modèle ORM des programmes d'entraînement personnalisés d'Olympia (Sprint 2)."""

from __future__ import annotations

from datetime import datetime, timezone
from uuid import uuid4

from sqlalchemy import JSON, Column, DateTime, String, Text

from app.core.database import Base


class Program(Base):
    """Un programme d'entraînement strictement rattaché à son propriétaire ``user_id``."""

    __tablename__ = "programs"

    id = Column(String, primary_key=True, default=lambda: str(uuid4()))
    user_id = Column(String, nullable=False, index=True)
    nom = Column(String, nullable=False)
    objectif = Column(Text, nullable=False)
    statut = Column(String, nullable=False, default="pending_tests")
    resume_audit = Column(Text, nullable=False, default="")
    tests_audit = Column(JSON, nullable=False)
    resultats_audit = Column(JSON, nullable=True)
    calendrier = Column(JSON, nullable=True)
    progression = Column(JSON, nullable=False, default=dict)
    created_at = Column(
        DateTime,
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )
