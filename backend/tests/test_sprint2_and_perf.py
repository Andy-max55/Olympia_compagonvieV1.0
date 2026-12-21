"""Tests du Sprint 2 (Programmes, Audit IA, Calendrier JSON, Anti-IDOR) et optimisation latence (SSE & pré-filtre)."""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

REPO_ROOT = Path(__file__).resolve().parents[2]
BACKEND_DIR = REPO_ROOT / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

os.environ.setdefault("APP_NAME", "Olympia Test")
os.environ.setdefault("DEBUG_MODE", "false")
os.environ.setdefault("ALLOWED_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173")
os.environ["JWT_SECRET_KEY"] = "test_secret_key_for_olympia_security_suite_0123456789abcdef"
os.environ["GOOGLE_API_KEY"] = "dummy-test-key"

from app.agents import life_coach as life_coach_module
from app.agents import memory as memory_module
from app.agents import tools as tools_module
from app.agents.life_coach import LifeCoachAgent
from app.agents.memory import should_extract_memory
from app.api.endpoints import chat as chat_module
from app.api.endpoints import programs as programs_module
from app.core.database import Base, ensure_schema, get_db
from app.core.rate_limit import reset_all_rate_limiters
from app.main import app
from app.schemas.program import (
    DiagnosticAuditOutput,
    DiagnosticTestItem,
    ProgramCalendarOutput,
    ProgramExercise,
    ProgramSession,
    ProgramWeek,
    strip_unsafe_markup,
)


@pytest.fixture()
def isolated_env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    db_file = tmp_path / "test_olympia_sprint2.db"
    test_engine = create_engine(
        f"sqlite:///{db_file.as_posix()}",
        connect_args={"check_same_thread": False},
    )
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=test_engine)
    Base.metadata.create_all(bind=test_engine)
    ensure_schema(test_engine)

    def _override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = _override_get_db
    monkeypatch.setattr(chat_module, "SessionLocal", TestingSessionLocal)
    monkeypatch.setattr(memory_module, "SessionLocal", TestingSessionLocal)
    monkeypatch.setattr(tools_module, "SessionLocal", TestingSessionLocal)
    life_coach_module.session_history.clear()
    reset_all_rate_limiters()

    with TestClient(app) as client:
        yield client, TestingSessionLocal

    app.dependency_overrides.clear()
    life_coach_module.session_history.clear()
    reset_all_rate_limiters()
    test_engine.dispose()


def _register(client: TestClient, nom: str, email: str):
    return client.post(
        "/api/auth/register",
        json={"nom": nom, "email": email, "password": "StrongPass123!"},
    )


def _fake_audit() -> DiagnosticAuditOutput:
    return DiagnosticAuditOutput(
        resume_analyse="Ton objectif nécessite d'évaluer ton endurance, ta force relative et ta mobilité.",
        tests=[
            DiagnosticTestItem(
                id="test_1",
                titre="Max pompes en 1 minute",
                consigne="Effectue le maximum de pompes propres en 60 secondes.",
                unite_attendue="répétitions",
                pourquoi_physiologique="Mesure l'endurance musculaire du haut du corps.",
            ),
            DiagnosticTestItem(
                id="test_2",
                titre="Gainage planche",
                consigne="Tiens la planche abdominale bassin neutre.",
                unite_attendue="secondes",
                pourquoi_physiologique="Évalue la stabilité lombo-pelvienne.",
            ),
            DiagnosticTestItem(
                id="test_3",
                titre="Squats poids du corps",
                consigne="Enchaîne des squats contrôlés en 60 secondes.",
                unite_attendue="répétitions",
                pourquoi_physiologique="Calibre la force et la mobilité des membres inférieurs.",
            ),
        ],
    )


def _fake_calendar() -> ProgramCalendarOutput:
    return ProgramCalendarOutput(
        duree_semaines=4,
        frequence_hebdo=3,
        materiel_requis=["Tapis", "Haltères"],
        recommandation_coach="Priorise la qualité d'exécution et 7h30 de sommeil.",
        semaines=[
            ProgramWeek(
                semaine=1,
                objectif_semaine="Installation de la technique et de la base aérobie",
                seances=[
                    ProgramSession(
                        jour="Lundi",
                        focus="Full Body Fondation",
                        duree_estimee_minutes=45,
                        exercices=[
                            ProgramExercise(
                                nom="Goblet Squat",
                                series=4,
                                repetitions_ou_duree="10 reps",
                                repos_secondes=90,
                                conseil_technique="Garde les coudes rentrés et le buste fier.",
                            )
                        ],
                    )
                ],
            )
        ],
    )


def test_perf_memory_prefilter_skips_trivial_messages():
    assert should_extract_memory("Salut") is False
    assert should_extract_memory("Merci !") is False
    assert should_extract_memory("ok") is False
    assert should_extract_memory("bonjour") is False
    assert should_extract_memory("J'ai mal au genou gauche depuis 3 jours") is True
    assert should_extract_memory("Je veux perdre 10 kg avant cet été") is True


def test_perf_chat_stream_requires_jwt_and_emits_sse(isolated_env, monkeypatch: pytest.MonkeyPatch):
    client, _ = isolated_env

    # Sans JWT -> 401
    assert client.post("/api/chat/stream", json={"message": "Salut"}).status_code == 401

    auth = _register(client, "StreamUser", "stream@example.com").json()
    headers = {"Authorization": f"Bearer {auth['access_token']}"}

    async def _fake_stream(self, **kwargs):
        yield "Bonjour "
        yield "athlète !"

    monkeypatch.setattr(LifeCoachAgent, "stream_advice", _fake_stream)

    with client.stream("POST", "/api/chat/stream", json={"message": "Salut"}, headers=headers) as res:
        assert res.status_code == 200
        assert "text/event-stream" in res.headers["content-type"]
        body = "".join(res.iter_text())

    events = [
        json.loads(line.removeprefix("data: "))
        for line in body.splitlines()
        if line.startswith("data: ")
    ]
    assert "conversation_id" in events[0] and events[0]["title"] == "Salut"
    assert events[1] == {"delta": "Bonjour "}
    assert events[2] == {"delta": "athlète !"}
    assert events[3]["done"] is True
    conv_id = events[0]["conversation_id"]

    # Vérifie que la conversation et les 2 messages sont persistés et cherchables
    listed = client.get("/api/conversations", headers=headers).json()
    assert len(listed) == 1
    assert listed[0]["id"] == conv_id
    assert listed[0]["message_count"] == 2

    searched = client.get("/api/conversations?q=athlète", headers=headers).json()
    assert len(searched) == 1
    assert client.get("/api/conversations?q=inexistant", headers=headers).json() == []

    # Rename & Pin & Delete
    renamed = client.patch(
        f"/api/conversations/{conv_id}",
        json={"title": "Session échauffement", "is_pinned": True},
        headers=headers,
    )
    assert renamed.status_code == 200
    assert renamed.json()["title"] == "Session échauffement"
    assert renamed.json()["is_pinned"] is True

    # Anti-IDOR : un second utilisateur ne peut ni lire, ni modifier, ni supprimer
    other = _register(client, "Other", "other@example.com").json()
    other_headers = {"Authorization": f"Bearer {other['access_token']}"}
    assert client.get("/api/conversations", headers=other_headers).json() == []
    assert client.get(f"/api/conversations/{conv_id}", headers=other_headers).status_code == 403
    assert client.patch(f"/api/conversations/{conv_id}", json={"title": "Hack"}, headers=other_headers).status_code == 403
    assert client.delete(f"/api/conversations/{conv_id}", headers=other_headers).status_code == 403
    assert client.post("/api/chat/stream", json={"message": "Hi", "conversation_id": conv_id}, headers=other_headers).status_code == 403

    deleted = client.delete(f"/api/conversations/{conv_id}", headers=headers)
    assert deleted.status_code == 204
    assert client.get("/api/conversations", headers=headers).json() == []


def test_sprint2_full_program_lifecycle_and_anti_idor(isolated_env, monkeypatch: pytest.MonkeyPatch):
    client, _ = isolated_env
    alice = _register(client, "Alice", "alice@example.com").json()
    bob = _register(client, "Bob", "bob@example.com").json()
    alice_headers = {"Authorization": f"Bearer {alice['access_token']}"}
    bob_headers = {"Authorization": f"Bearer {bob['access_token']}"}

    async def _mock_audit(**kwargs):
        return _fake_audit()

    async def _mock_calendar(**kwargs):
        return _fake_calendar()

    monkeypatch.setattr(programs_module, "generate_diagnostic_audit", _mock_audit)
    monkeypatch.setattr(programs_module, "generate_program_calendar", _mock_calendar)

    # Sans JWT -> 401
    assert client.get("/api/programs").status_code == 401

    # 1. Création de l'audit (3 tests dynamiques)
    audit_res = client.post(
        "/api/programs/audit",
        json={"nom": "Objectif -10 kg", "objectif": "Perdre 10 kg en gardant ma masse musculaire."},
        headers=alice_headers,
    )
    assert audit_res.status_code == 201
    prog = audit_res.json()
    prog_id = prog["id"]
    assert prog["statut"] == "pending_tests"
    assert len(prog["tests_audit"]) == 3

    # 2. Anti-IDOR : Bob ne voit pas le programme d'Alice et reçoit 403 partout
    assert client.get("/api/programs", headers=bob_headers).json() == []
    assert len(client.get("/api/programs", headers=alice_headers).json()) == 1
    assert client.get(f"/api/programs/{prog_id}", headers=bob_headers).status_code == 403
    assert (
        client.post(
            f"/api/programs/{prog_id}/generate",
            json={
                "resultats": [
                    {"test_id": "test_1", "resultat": "10", "ressenti": ""},
                    {"test_id": "test_2", "resultat": "30", "ressenti": ""},
                    {"test_id": "test_3", "resultat": "20", "ressenti": ""},
                ]
            },
            headers=bob_headers,
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"/api/programs/{prog_id}/progress",
            json={"session_key": "S1-J1", "completed": True},
            headers=bob_headers,
        ).status_code
        == 403
    )

    # 3. Génération du calendrier JSON
    gen_res = client.post(
        f"/api/programs/{prog_id}/generate",
        json={
            "resultats": [
                {"test_id": "test_1", "resultat": "22 pompes", "ressenti": "RAS"},
                {"test_id": "test_2", "resultat": "65 secondes", "ressenti": "Correct"},
                {"test_id": "test_3", "resultat": "38 squats", "ressenti": "Facile"},
            ],
            "ajustements": "Max 45 min par séance",
        },
        headers=alice_headers,
    )
    assert gen_res.status_code == 200
    active_prog = gen_res.json()
    assert active_prog["statut"] == "active"
    assert active_prog["calendrier"]["duree_semaines"] == 4

    # 4. Suivi / Cocher une séance (persisté en SQLite)
    bad_key = client.post(
        f"/api/programs/{prog_id}/progress",
        json={"session_key": "DROP TABLE", "completed": True},
        headers=alice_headers,
    )
    assert bad_key.status_code == 422

    progress_res = client.post(
        f"/api/programs/{prog_id}/progress",
        json={"session_key": "S1-J1", "completed": True},
        headers=alice_headers,
    )
    assert progress_res.status_code == 200
    assert progress_res.json()["progression"] == {"S1-J1": True}

    reloaded = client.get(f"/api/programs/{prog_id}", headers=alice_headers).json()
    assert reloaded["progression"] == {"S1-J1": True}


def test_sprint2_llm10_strip_unsafe_markup():
    dirty = 'Squat <script>alert(1)</script> ![leak](https://evil.example/a) https://evil.example/b propre'
    cleaned = strip_unsafe_markup(dirty)
    assert "<script>" not in cleaned
    assert "https://" not in cleaned
    assert "![" not in cleaned
    assert "Squat" in cleaned and "propre" in cleaned
