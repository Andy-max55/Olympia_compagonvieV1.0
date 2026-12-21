"""Schémas Pydantic stricts pour le Sprint 2 (Audit IA, Calendrier JSON & Suivi)."""

from __future__ import annotations

import re
from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

_HTML_TAG_RE = re.compile(r"<[^>]+>")
_MARKDOWN_IMG_RE = re.compile(r"!\[[^\]]*\]\([^)]*\)")
_URL_RE = re.compile(r"https?://\S+", re.IGNORECASE)
_SESSION_KEY_RE = re.compile(r"^S\d{1,2}-J\d{1,2}$")


def strip_unsafe_markup(value: str) -> str:
    """Neutralise les balises HTML, images Markdown et URLs dans les sorties LLM (LLM10)."""
    cleaned = _MARKDOWN_IMG_RE.sub("", value or "")
    cleaned = _URL_RE.sub("", cleaned)
    cleaned = _HTML_TAG_RE.sub("", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned


# ---------------------------------------------------------------------------
# Schémas de sortie structurée Gemini (utilisés directement comme response_schema)
# ---------------------------------------------------------------------------


class DiagnosticTestItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(..., min_length=2, max_length=20)
    titre: str = Field(..., min_length=2, max_length=100)
    consigne: str = Field(..., min_length=5, max_length=400)
    unite_attendue: str = Field(..., min_length=1, max_length=60)
    pourquoi_physiologique: str = Field(..., min_length=5, max_length=250)


class DiagnosticAuditOutput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    resume_analyse: str = Field(..., min_length=5, max_length=450)
    tests: list[DiagnosticTestItem] = Field(..., min_length=3, max_length=3)


class ProgramExercise(BaseModel):
    model_config = ConfigDict(extra="forbid")

    nom: str = Field(..., min_length=2, max_length=100)
    series: int = Field(..., ge=1, le=20)
    repetitions_ou_duree: str = Field(..., min_length=1, max_length=60)
    repos_secondes: int = Field(..., ge=0, le=600)
    conseil_technique: str = Field(..., min_length=2, max_length=240)


class ProgramSession(BaseModel):
    model_config = ConfigDict(extra="forbid")

    jour: str = Field(..., min_length=2, max_length=40)
    focus: str = Field(..., min_length=2, max_length=100)
    duree_estimee_minutes: int = Field(..., ge=5, le=240)
    exercices: list[ProgramExercise] = Field(..., min_length=1, max_length=12)


class ProgramWeek(BaseModel):
    model_config = ConfigDict(extra="forbid")

    semaine: int = Field(..., ge=1, le=12)
    objectif_semaine: str = Field(..., min_length=2, max_length=200)
    seances: list[ProgramSession] = Field(..., min_length=1, max_length=7)


class ProgramCalendarOutput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    duree_semaines: int = Field(..., ge=1, le=12)
    frequence_hebdo: int = Field(..., ge=1, le=7)
    materiel_requis: list[str] = Field(..., max_length=15)
    recommandation_coach: str = Field(..., min_length=5, max_length=500)
    semaines: list[ProgramWeek] = Field(..., min_length=1, max_length=8)


def sanitize_audit_output(audit: DiagnosticAuditOutput) -> DiagnosticAuditOutput:
    """Assainit tous les champs texte et normalise les identifiants des 3 tests."""
    safe_tests = [
        DiagnosticTestItem(
            id=f"test_{idx}",
            titre=strip_unsafe_markup(item.titre)[:100] or f"Test {idx}",
            consigne=strip_unsafe_markup(item.consigne)[:400] or "Effectue le test en contrôle.",
            unite_attendue=strip_unsafe_markup(item.unite_attendue)[:60] or "Résultat",
            pourquoi_physiologique=strip_unsafe_markup(item.pourquoi_physiologique)[:250]
            or "Calibre ton niveau de départ.",
        )
        for idx, item in enumerate(audit.tests[:3], start=1)
    ]
    return DiagnosticAuditOutput(
        resume_analyse=strip_unsafe_markup(audit.resume_analyse)[:450]
        or "Audit initial préparé selon ton objectif.",
        tests=safe_tests,
    )


def sanitize_calendar_output(calendar: ProgramCalendarOutput) -> ProgramCalendarOutput:
    """Assainit l'ensemble du calendrier généré avant stockage et affichage."""
    safe_weeks: list[ProgramWeek] = []
    for week in calendar.semaines:
        safe_sessions: list[ProgramSession] = []
        for session in week.seances:
            safe_exercises = [
                ProgramExercise(
                    nom=strip_unsafe_markup(ex.nom)[:100] or "Exercice",
                    series=ex.series,
                    repetitions_ou_duree=strip_unsafe_markup(ex.repetitions_ou_duree)[:60] or "10 reps",
                    repos_secondes=ex.repos_secondes,
                    conseil_technique=strip_unsafe_markup(ex.conseil_technique)[:240]
                    or "Garde un mouvement contrôlé.",
                )
                for ex in session.exercices
            ]
            safe_sessions.append(
                ProgramSession(
                    jour=strip_unsafe_markup(session.jour)[:40] or "Jour",
                    focus=strip_unsafe_markup(session.focus)[:100] or "Séance",
                    duree_estimee_minutes=session.duree_estimee_minutes,
                    exercices=safe_exercises,
                )
            )
        safe_weeks.append(
            ProgramWeek(
                semaine=week.semaine,
                objectif_semaine=strip_unsafe_markup(week.objectif_semaine)[:200]
                or "Progression maîtrisée",
                seances=safe_sessions,
            )
        )
    safe_equipment = [
        cleaned[:60] for item in calendar.materiel_requis if (cleaned := strip_unsafe_markup(item))
    ][:15]
    return ProgramCalendarOutput(
        duree_semaines=calendar.duree_semaines,
        frequence_hebdo=calendar.frequence_hebdo,
        materiel_requis=safe_equipment,
        recommandation_coach=strip_unsafe_markup(calendar.recommandation_coach)[:500]
        or "Respecte les temps de repos et écoute tes articulations.",
        semaines=safe_weeks,
    )


# ---------------------------------------------------------------------------
# Schémas REST Entrée / Sortie
# ---------------------------------------------------------------------------


class ProgramAuditRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    nom: str = Field(..., min_length=2, max_length=120)
    objectif: str = Field(..., min_length=10, max_length=2500)


class TestResultItem(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    test_id: str = Field(..., min_length=1, max_length=20)
    resultat: str = Field(..., min_length=1, max_length=300)
    ressenti: str = Field(default="", max_length=300)


class ProgramGenerateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    resultats: list[TestResultItem] = Field(..., min_length=3, max_length=3)
    ajustements: str = Field(default="", max_length=500)


class ProgramProgressRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    session_key: str = Field(..., min_length=4, max_length=8)
    completed: bool

    @field_validator("session_key")
    @classmethod
    def _valid_session_key(cls, value: str) -> str:
        if not _SESSION_KEY_RE.fullmatch(value):
            raise ValueError("Format de clé de séance invalide (attendu : S1-J1).")
        return value


class ProgramPublic(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: UUID
    nom: str
    objectif: str
    statut: Literal["pending_tests", "active"]
    resume_audit: str
    tests_audit: list[DiagnosticTestItem]
    resultats_audit: list[TestResultItem] | None
    calendrier: ProgramCalendarOutput | None
    progression: dict[str, bool]
    created_at: datetime
