"""Routes REST sécurisées du module Programmes (Sprint 2)."""

from __future__ import annotations

from typing import Annotated
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.agents.memory import get_user_memories
from app.agents.program_architect import generate_diagnostic_audit, generate_program_calendar
from app.core.database import get_db
from app.core.rate_limit import program_rate_limiter
from app.core.security import get_current_user
from app.models.program import Program
from app.models.user import User
from app.schemas.program import (
    DiagnosticTestItem,
    ProgramAuditRequest,
    ProgramCalendarOutput,
    ProgramGenerateRequest,
    ProgramProgressRequest,
    ProgramPublic,
    TestResultItem,
)

router = APIRouter()

DbSession = Annotated[Session, Depends(get_db)]
CurrentUser = Annotated[User, Depends(get_current_user)]


def _to_public(program: Program) -> ProgramPublic:
    tests = [DiagnosticTestItem.model_validate(item) for item in (program.tests_audit or [])]
    results = (
        [TestResultItem.model_validate(item) for item in program.resultats_audit]
        if program.resultats_audit
        else None
    )
    calendar = (
        ProgramCalendarOutput.model_validate(program.calendrier)
        if program.calendrier
        else None
    )
    progression = dict(program.progression) if isinstance(program.progression, dict) else {}
    return ProgramPublic(
        id=UUID(str(program.id)),
        nom=str(program.nom),
        objectif=str(program.objectif),
        statut="active" if program.statut == "active" else "pending_tests",
        resume_audit=str(program.resume_audit or ""),
        tests_audit=tests,
        resultats_audit=results,
        calendrier=calendar,
        progression={str(k): bool(v) for k, v in progression.items()},
        created_at=program.created_at,
    )


def _get_owned_program(db: Session, program_id: str, user_id: str) -> Program:
    program = db.get(Program, program_id)
    if program is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Programme introuvable.",
        )
    if str(program.user_id) != user_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Accès refusé.",
        )
    return program


@router.get(
    "",
    response_model=list[ProgramPublic],
    summary="Lister les programmes de l'utilisateur authentifié",
)
def list_programs(current_user: CurrentUser, db: DbSession) -> list[ProgramPublic]:
    uid = str(current_user.id)
    rows = (
        db.query(Program)
        .filter(Program.user_id == uid)
        .order_by(Program.created_at.desc())
        .all()
    )
    return [_to_public(row) for row in rows]


@router.get(
    "/{program_id}",
    response_model=ProgramPublic,
    summary="Consulter un programme (propriétaire uniquement)",
)
def get_program(program_id: str, current_user: CurrentUser, db: DbSession) -> ProgramPublic:
    program = _get_owned_program(db, program_id, str(current_user.id))
    return _to_public(program)


@router.post(
    "/audit",
    response_model=ProgramPublic,
    status_code=status.HTTP_201_CREATED,
    summary="Créer un programme et générer 3 tests d'étalonnage IA",
)
async def create_program_audit(
    payload: ProgramAuditRequest,
    current_user: CurrentUser,
    db: DbSession,
) -> ProgramPublic:
    uid = str(current_user.id)
    program_rate_limiter.check(uid)

    memory_facts = get_user_memories(uid)
    audit = await generate_diagnostic_audit(
        nom=payload.nom,
        objectif=payload.objectif,
        memory_facts=memory_facts,
    )

    program = Program(
        id=str(uuid4()),
        user_id=uid,
        nom=payload.nom,
        objectif=payload.objectif,
        statut="pending_tests",
        resume_audit=audit.resume_analyse,
        tests_audit=[item.model_dump() for item in audit.tests],
        resultats_audit=None,
        calendrier=None,
        progression={},
    )
    db.add(program)
    db.commit()
    db.refresh(program)
    return _to_public(program)


@router.post(
    "/{program_id}/generate",
    response_model=ProgramPublic,
    summary="Générer le calendrier JSON officiel à partir des résultats des 3 tests",
)
async def generate_program(
    program_id: str,
    payload: ProgramGenerateRequest,
    current_user: CurrentUser,
    db: DbSession,
) -> ProgramPublic:
    uid = str(current_user.id)
    program = _get_owned_program(db, program_id, uid)
    program_rate_limiter.check(uid)

    memory_facts = get_user_memories(uid)
    results_dicts = [item.model_dump() for item in payload.resultats]
    calendar = await generate_program_calendar(
        nom=str(program.nom),
        objectif=str(program.objectif),
        tests=list(program.tests_audit or []),
        resultats=results_dicts,
        ajustements=payload.ajustements,
        memory_facts=memory_facts,
    )

    program.resultats_audit = results_dicts
    program.calendrier = calendar.model_dump()
    program.statut = "active"
    db.commit()
    db.refresh(program)
    return _to_public(program)


@router.post(
    "/{program_id}/progress",
    response_model=ProgramPublic,
    summary="Cocher ou décocher une séance terminée du programme",
)
def update_program_progress(
    program_id: str,
    payload: ProgramProgressRequest,
    current_user: CurrentUser,
    db: DbSession,
) -> ProgramPublic:
    uid = str(current_user.id)
    program = _get_owned_program(db, program_id, uid)

    updated = dict(program.progression) if isinstance(program.progression, dict) else {}
    updated[payload.session_key] = bool(payload.completed)
    program.progression = updated
    db.commit()
    db.refresh(program)
    return _to_public(program)
