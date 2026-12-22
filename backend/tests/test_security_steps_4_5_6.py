"""Tests de sécurité ciblés pour les Points 4, 5 et 6 (LLM03, LLM06, LLM10, ASI02-03)."""

from __future__ import annotations

import asyncio
import os
import sys
from pathlib import Path

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from langchain_core.messages import AIMessage
from pydantic import ValidationError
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
from app.agents.life_coach import AGENT_RECURSION_LIMIT, MAX_HISTORY_MESSAGES, LifeCoachAgent
from app.agents.tools import EnregistrerSeanceArgs, bind_tool_user, enregistrer_seance
from app.api.endpoints import audio as audio_module
from app.core.database import Base, ensure_schema, get_db
from app.core.rate_limit import reset_all_rate_limiters
from app.main import app
from app.models.workout_log import WorkoutLog


@pytest.fixture()
def isolated_env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    db_file = tmp_path / "test_olympia_456.db"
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


def _register(client: TestClient, nom: str, email: str, preferences: dict | None = None):
    payload: dict = {"nom": nom, "email": email, "password": "StrongPass123!"}
    if preferences is not None:
        payload["preferences"] = preferences
    return client.post("/api/auth/register", json=payload)


# ---------------------------------------------------------------------------
# POINT 4 : Validation stricte Function Calling & limites agent
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "bad_kwargs",
    [
        {"type_seance": "course", "duree_minutes": 0, "intensite": "Modérée"},
        {"type_seance": "course", "duree_minutes": -10, "intensite": "Modérée"},
        {"type_seance": "course", "duree_minutes": 9999, "intensite": "Modérée"},
        {"type_seance": "course", "duree_minutes": True, "intensite": "Modérée"},
        {"type_seance": "course", "duree_minutes": 30, "intensite": "Ultra; DROP TABLE"},
        {"type_seance": "<script>x</script>", "duree_minutes": 30, "intensite": "Légère"},
        {"type_seance": "x", "duree_minutes": 30, "intensite": "Légère"},
    ],
)
def test_point4_enregistrer_seance_rejects_invalid_args(bad_kwargs):
    with pytest.raises(ValidationError):
        EnregistrerSeanceArgs(**bad_kwargs)


def test_point4_intensity_normalization_and_single_call_cap(isolated_env):
    _, SessionLocal = isolated_env
    normalized = EnregistrerSeanceArgs(type_seance="course", duree_minutes=30, intensite="moderee")
    assert normalized.intensite == "Modérée"

    uid = "33333333-3333-4333-8333-333333333333"
    with bind_tool_user(uid):
        first = enregistrer_seance.invoke(
            {"type_seance": "musculation", "duree_minutes": 50, "intensite": "legere"}
        )
        second = enregistrer_seance.invoke(
            {"type_seance": "basket", "duree_minutes": 60, "intensite": "Maximale"}
        )

    assert "succès" in first
    assert "une seule séance" in second.lower()

    db = SessionLocal()
    try:
        rows = db.query(WorkoutLog).filter(WorkoutLog.user_id == uid).all()
        assert len(rows) == 1
        assert rows[0].intensite == "Légère"
    finally:
        db.close()


def test_point4_agent_recursion_limit_history_cap_and_timeout(monkeypatch: pytest.MonkeyPatch):
    captured_configs = []

    class _FakeAgent:
        async def ainvoke(self, payload, config=None):
            captured_configs.append(config)
            return {"messages": [AIMessage(content="OK. Prêt ?")]}

    agent = LifeCoachAgent()
    agent._agent = _FakeAgent()
    uid = "44444444-4444-4444-8444-444444444444"

    for i in range(10):
        asyncio.run(
            agent.generate_advice(
                user_profile={"id": uid, "nom": "Test", "preferences": {}},
                user_message=f"Message {i}",
            )
        )

    assert all(cfg == {"recursion_limit": AGENT_RECURSION_LIMIT} for cfg in captured_configs)
    assert len(life_coach_module.session_history[uid]) == MAX_HISTORY_MESSAGES

    async def _slow_invoke(payload, config=None):
        await asyncio.sleep(5)
        return {"messages": [AIMessage(content="Trop tard")]}

    monkeypatch.setattr(life_coach_module, "AGENT_TIMEOUT_SECONDS", 0.05)
    agent._agent.ainvoke = _slow_invoke
    with pytest.raises(HTTPException) as exc_info:
        asyncio.run(
            agent.generate_advice(
                user_profile={"id": uid, "nom": "Test", "preferences": {}},
                user_message="Test timeout",
            )
        )
    assert exc_info.value.status_code == 504


# ---------------------------------------------------------------------------
# POINT 5 : Anti-DoS Audio, Magic Bytes, Rate Limiting, Preferences & SDK
# ---------------------------------------------------------------------------


def test_point5_audio_size_mime_and_magic_bytes(isolated_env, monkeypatch: pytest.MonkeyPatch):
    client, _ = isolated_env
    auth = _register(client, "AudioUser", "audio@example.com").json()
    headers = {"Authorization": f"Bearer {auth['access_token']}"}

    # MIME interdit -> 415
    bad_mime = client.post(
        "/api/transcribe",
        files={"audio": ("bad.bin", b"\x1a\x45\xdf\xa3" + b"\x00" * 16, "application/octet-stream")},
        headers=headers,
    )
    assert bad_mime.status_code == 415

    # Exécutable déguisé en audio/webm -> 415 (magic bytes invalides)
    spoof_exe = client.post(
        "/api/transcribe",
        files={"audio": ("fake.webm", b"MZ\x90\x00" + b"\x00" * 64, "audio/webm")},
        headers=headers,
    )
    assert spoof_exe.status_code == 415

    # Payload > 5 Mo -> 413
    oversized = b"\x1a\x45\xdf\xa3" + b"\x00" * (audio_module.MAX_AUDIO_BYTES + 1)
    too_big = client.post(
        "/api/transcribe",
        files={"audio": ("big.webm", oversized, "audio/webm")},
        headers=headers,
    )
    assert too_big.status_code == 413

    # WebM valide avec codecs=opus -> 200 (SDK mocké)
    monkeypatch.setattr(audio_module, "_transcribe", lambda content, mime, key: "Je veux courir 10 km.")
    valid_webm = b"\x1a\x45\xdf\xa3" + b"\x00" * 32
    ok = client.post(
        "/api/transcribe",
        files={"audio": ("note.webm", valid_webm, "audio/webm;codecs=opus")},
        headers=headers,
    )
    assert ok.status_code == 200
    assert ok.json() == {"text": "Je veux courir 10 km."}


def test_point5_rate_limiting_returns_429_with_retry_after(isolated_env, monkeypatch: pytest.MonkeyPatch):
    client, _ = isolated_env
    auth = _register(client, "RateUser", "rate@example.com").json()
    headers = {"Authorization": f"Bearer {auth['access_token']}"}

    # Audio rate limit : 6 requêtes / min
    monkeypatch.setattr(audio_module, "_transcribe", lambda content, mime, key: "ok")
    valid_webm = b"\x1a\x45\xdf\xa3" + b"\x00" * 16
    for _ in range(6):
        res = client.post(
            "/api/transcribe",
            files={"audio": ("note.webm", valid_webm, "audio/webm")},
            headers=headers,
        )
        assert res.status_code == 200
    limited_audio = client.post(
        "/api/transcribe",
        files={"audio": ("note.webm", valid_webm, "audio/webm")},
        headers=headers,
    )
    assert limited_audio.status_code == 429
    assert "Retry-After" in limited_audio.headers

    # Chat rate limit : 15 requêtes / min
    async def _fake_advice(self, **kwargs):
        return "Réponse courte."

    monkeypatch.setattr(LifeCoachAgent, "generate_advice", _fake_advice)
    for _ in range(15):
        res = client.post("/api/chat", json={"message": "Salut"}, headers=headers)
        assert res.status_code == 200
    limited_chat = client.post("/api/chat", json={"message": "Salut"}, headers=headers)
    assert limited_chat.status_code == 429
    assert "Retry-After" in limited_chat.headers

    # Auth rate limit : 10 requêtes / min (1 register déjà consommé -> 9 logins autorisés)
    for _ in range(9):
        res = client.post(
            "/api/auth/login",
            json={"email": "rate@example.com", "password": "WrongPassword!"},
        )
        assert res.status_code == 401
    limited_auth = client.post(
        "/api/auth/login",
        json={"email": "rate@example.com", "password": "WrongPassword!"},
    )
    assert limited_auth.status_code == 429
    assert "Retry-After" in limited_auth.headers


def test_point5_preferences_payload_bounds(isolated_env):
    client, _ = isolated_env

    too_many_keys = {f"k{i}": i for i in range(21)}
    assert _register(client, "P1", "p1@example.com", preferences=too_many_keys).status_code == 422

    too_deep = {"niveau1": {"niveau2": {"niveau3": "trop profond"}}}
    assert _register(client, "P2", "p2@example.com", preferences=too_deep).status_code == 422

    too_big = {"bio": "a" * 5000}
    assert _register(client, "P3", "p3@example.com", preferences=too_big).status_code == 422

    valid_prefs = {"sport": "basket", "tags": ["detente", "cardio"], "details": {"seances": 4}}
    assert _register(client, "P4", "p4@example.com", preferences=valid_prefs).status_code == 201


def test_point5_no_deprecated_google_generativeai_import():
    app_dir = BACKEND_DIR / "app"
    for py_file in app_dir.rglob("*.py"):
        content = py_file.read_text(encoding="utf-8")
        assert "google.generativeai" not in content, f"Import déprécié dans {py_file}"


# ---------------------------------------------------------------------------
# POINT 6 : Vérifications statiques des garde-fous UI & câblage Phase 1
# ---------------------------------------------------------------------------


def test_point6_frontend_markdown_hardening_and_phase1_wiring():
    app_jsx = (REPO_ROOT / "frontend-react" / "src" / "App.jsx").read_text(encoding="utf-8")
    programs_jsx = (REPO_ROOT / "frontend-react" / "src" / "views" / "ProgramsView.jsx").read_text(encoding="utf-8")
    assert "disallowedElements" in app_jsx
    assert '"img"' in app_jsx and '"iframe"' in app_jsx
    assert "unwrapDisallowed" in app_jsx
    assert "isSafeHref" in app_jsx
    assert 'parsed.protocol === "https:"' in app_jsx
    assert "ProgramsView" in app_jsx
    assert "CreateProgramView" in programs_jsx
    assert "AudioRecorder" in app_jsx
