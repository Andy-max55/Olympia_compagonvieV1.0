"""Tests complets d'authentification pro (Lots 1, 2 et 3) : Refresh rotation, OTP, Reset, Magic Link, OAuth, Passkeys & RGPD."""

from __future__ import annotations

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

from app.api.endpoints import oauth as oauth_module
from app.core import config as config_module
from app.core.database import Base, ensure_schema, get_db
from app.core.rate_limit import reset_all_rate_limiters
from app.core.security import REFRESH_COOKIE_NAME
from app.main import app
from app.models.auth import PasskeyCredential
from app.models.user import User


@pytest.fixture()
def auth_env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    db_file = tmp_path / "test_olympia_auth_pro.db"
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
    monkeypatch.setattr(config_module.settings, "DEBUG_MODE", True)
    monkeypatch.setattr(config_module.settings, "RESEND_API_KEY", None)
    reset_all_rate_limiters()

    with TestClient(app) as client:
        yield client, TestingSessionLocal

    app.dependency_overrides.clear()
    reset_all_rate_limiters()
    test_engine.dispose()


# ---------------------------------------------------------------------------
# LOT 1 : Vérification e-mail, Refresh rotation + réutilisation, Reset, Magic Link, RGPD
# ---------------------------------------------------------------------------


def test_lot1_email_verification_and_single_use_otp(auth_env):
    client, _ = auth_env
    providers = client.get("/api/auth/providers").json()
    assert providers["magic_link_enabled"] is True
    assert providers["passkeys_enabled"] is True

    reg = client.post(
        "/api/auth/register",
        json={"nom": "Claire", "email": "claire@example.com", "password": "StrongPassword1!"},
    )
    assert reg.status_code == 201
    data = reg.json()
    assert data["user"]["email_verified"] is False
    code = data["dev_code"]
    assert code and len(code) == 6
    assert REFRESH_COOKIE_NAME in reg.cookies

    # Mauvais code -> 400
    bad = client.post(
        "/api/auth/verify-email",
        json={"email": "claire@example.com", "code": "000000" if code != "000000" else "111111"},
    )
    assert bad.status_code == 400

    # Bon code -> email_verified True
    ok = client.post(
        "/api/auth/verify-email",
        json={"email": "claire@example.com", "code": code},
    )
    assert ok.status_code == 200
    assert ok.json()["email_verified"] is True

    # Réutilisation du même code -> rejeté (usage unique)
    reuse = client.post(
        "/api/auth/verify-email",
        json={"email": "claire@example.com", "code": code},
    )
    assert reuse.status_code == 400


def test_lot1_refresh_token_rotation_and_reuse_detection(auth_env):
    client, _ = auth_env
    reg = client.post(
        "/api/auth/register",
        json={"nom": "Marc", "email": "marc@example.com", "password": "StrongPassword1!"},
    )
    assert reg.status_code == 201
    token_1 = reg.cookies.get(REFRESH_COOKIE_NAME)
    assert token_1

    # Rotation 1 -> 2
    r1 = client.post("/api/auth/refresh")
    assert r1.status_code == 200
    token_2 = r1.cookies.get(REFRESH_COOKIE_NAME)
    assert token_2 and token_2 != token_1

    # Tentative de réutilisation de token_1 (vol de cookie) -> 401 ET révocation de toute la famille !
    client.cookies.set(REFRESH_COOKIE_NAME, token_1, path="/api/auth")
    stolen = client.post("/api/auth/refresh")
    assert stolen.status_code == 401

    # token_2 (de la même famille) est désormais lui aussi révoqué !
    client.cookies.set(REFRESH_COOKIE_NAME, token_2, path="/api/auth")
    revoked_successor = client.post("/api/auth/refresh")
    assert revoked_successor.status_code == 401


def test_lot1_forgot_reset_password_revokes_sessions(auth_env):
    client, _ = auth_env
    reg = client.post(
        "/api/auth/register",
        json={"nom": "Nina", "email": "nina@example.com", "password": "OldPassword123!"},
    )
    assert reg.status_code == 201
    old_refresh = reg.cookies.get(REFRESH_COOKIE_NAME)

    # Anti-énumération sur e-mail inconnu
    unknown = client.post("/api/auth/forgot-password", json={"email": "unknown@example.com"})
    assert unknown.status_code == 200
    assert unknown.json()["dev_code"] is None

    # Demande pour Nina
    forgot = client.post("/api/auth/forgot-password", json={"email": "nina@example.com"})
    assert forgot.status_code == 200
    reset_code = forgot.json()["dev_code"]
    assert reset_code and len(reset_code) == 6

    # Reset -> révoque toutes les sessions actives
    reset = client.post(
        "/api/auth/reset-password",
        json={
            "email": "nina@example.com",
            "code": reset_code,
            "new_password": "BrandNewPassword9!",
        },
    )
    assert reset.status_code == 200

    # Ancien refresh token révoqué
    client.cookies.set(REFRESH_COOKIE_NAME, old_refresh, path="/api/auth")
    assert client.post("/api/auth/refresh").status_code == 401

    # Ancien mot de passe refusé, nouveau accepté
    assert (
        client.post(
            "/api/auth/login",
            json={"email": "nina@example.com", "password": "OldPassword123!"},
        ).status_code
        == 401
    )
    assert (
        client.post(
            "/api/auth/login",
            json={"email": "nina@example.com", "password": "BrandNewPassword9!"},
        ).status_code
        == 200
    )


def test_lot1_magic_link_and_account_gdpr_delete(auth_env):
    client, SessionLocal = auth_env
    req = client.post("/api/auth/magic-link/request", json={"email": "magic@example.com"})
    assert req.status_code == 200
    otp = req.json()["dev_code"]
    assert otp

    ver = client.post(
        "/api/auth/magic-link/verify",
        json={"email": "magic@example.com", "code": otp, "nom": "Lucas"},
    )
    assert ver.status_code == 200
    payload = ver.json()
    assert payload["user"]["email_verified"] is True
    assert payload["user"]["has_password"] is False
    headers = {"Authorization": f"Bearer {payload['access_token']}"}

    # Mise à jour profil
    upd = client.patch(
        "/api/auth/me",
        json={"nom": "Lucas Pro", "preferences": {"sport": "basket"}},
        headers=headers,
    )
    assert upd.status_code == 200
    assert upd.json()["nom"] == "Lucas Pro"

    # Suppression RGPD exige confirmation == "SUPPRIMER"
    bad_del = client.request("DELETE", "/api/auth/me", json={"confirmation": "NON"}, headers=headers)
    assert bad_del.status_code == 422

    ok_del = client.request("DELETE", "/api/auth/me", json={"confirmation": "SUPPRIMER"}, headers=headers)
    assert ok_del.status_code == 200

    db = SessionLocal()
    try:
        assert db.query(User).filter(User.email == "magic@example.com").first() is None
    finally:
        db.close()


# ---------------------------------------------------------------------------
# LOT 2 : Google OAuth PKCE & Apple Sign-In
# ---------------------------------------------------------------------------


def test_lot2_oauth_google_and_apple_pkce_and_identity_linking(auth_env, monkeypatch: pytest.MonkeyPatch):
    client, SessionLocal = auth_env

    # Non configurés par défaut -> 503 explicite
    monkeypatch.setattr(config_module.settings, "GOOGLE_OAUTH_CLIENT_ID", None)
    monkeypatch.setattr(config_module.settings, "APPLE_OAUTH_CLIENT_ID", None)
    assert client.get("/api/auth/oauth/google/start").status_code == 503
    assert client.get("/api/auth/oauth/apple/start").status_code == 503

    # Google configuré -> URL officielle + PKCE S256
    monkeypatch.setattr(config_module.settings, "GOOGLE_OAUTH_CLIENT_ID", "google-client-id")
    monkeypatch.setattr(config_module.settings, "GOOGLE_OAUTH_CLIENT_SECRET", "google-secret")
    g_start = client.get("/api/auth/oauth/google/start")
    assert g_start.status_code == 200
    g_url = g_start.json()["authorization_url"]
    assert g_url.startswith("https://accounts.google.com/o/oauth2/v2/auth?")
    assert "code_challenge_method=S256" in g_url
    assert "state=" in g_url

    # Apple configuré -> URL officielle form_post
    monkeypatch.setattr(config_module.settings, "APPLE_OAUTH_CLIENT_ID", "com.olympia.web")
    monkeypatch.setattr(config_module.settings, "APPLE_OAUTH_TEAM_ID", "TEAM123")
    monkeypatch.setattr(config_module.settings, "APPLE_OAUTH_KEY_ID", "KEY123")
    monkeypatch.setattr(config_module.settings, "APPLE_OAUTH_PRIVATE_KEY", "dummy-key")
    a_start = client.get("/api/auth/oauth/apple/start")
    assert a_start.status_code == 200
    a_url = a_start.json()["authorization_url"]
    assert a_url.startswith("https://appleid.apple.com/auth/authorize?")
    assert "response_mode=form_post" in a_url

    # Liaison multi-fournisseurs sans doublon d'utilisateur
    db = SessionLocal()
    try:
        u1 = oauth_module._upsert_oauth_user(
            db=db,
            provider="google",
            provider_user_id="google-sub-1",
            email="omni@example.com",
            display_name="Omni Athlete",
            email_verified=True,
        )
        u2 = oauth_module._upsert_oauth_user(
            db=db,
            provider="apple",
            provider_user_id="apple-sub-1",
            email="omni@example.com",
            display_name="Omni Athlete",
            email_verified=True,
        )
        assert u1.id == u2.id
        assert db.query(User).filter(User.email == "omni@example.com").count() == 1

        # Code d'échange OAuth à usage unique (60s) : marche 1 fois, rejeté en 400 au rejeu
        exchange_code = oauth_module._create_oauth_exchange_code(db, u1)
    finally:
        db.close()

    ex_ok = client.post("/api/auth/oauth/exchange", json={"code": exchange_code})
    assert ex_ok.status_code == 200
    assert ex_ok.json()["access_token"]
    assert ex_ok.json()["user"]["email"] == "omni@example.com"

    ex_replay = client.post("/api/auth/oauth/exchange", json={"code": exchange_code})
    assert ex_replay.status_code == 400


# ---------------------------------------------------------------------------
# LOT 3 : Passkeys WebAuthn (Challenges & Anti-IDOR)
# ---------------------------------------------------------------------------


def test_lot3_passkeys_options_and_anti_idor(auth_env):
    client, SessionLocal = auth_env
    alice = client.post(
        "/api/auth/register",
        json={"nom": "Alice", "email": "alice.pk@example.com", "password": "StrongPassword1!"},
    ).json()
    bob = client.post(
        "/api/auth/register",
        json={"nom": "Bob", "email": "bob.pk@example.com", "password": "StrongPassword1!"},
    ).json()
    alice_headers = {"Authorization": f"Bearer {alice['access_token']}"}
    bob_headers = {"Authorization": f"Bearer {bob['access_token']}"}

    # Sans JWT -> 401
    assert client.post("/api/auth/passkeys/register/options").status_code == 401

    # Génération des options d'enregistrement WebAuthn
    reg_opt = client.post("/api/auth/passkeys/register/options", headers=alice_headers)
    assert reg_opt.status_code == 200
    assert reg_opt.json()["options"]["rp"]["id"] == config_module.settings.WEBAUTHN_RP_ID
    assert reg_opt.json()["challenge_token"]

    # Génération des options de login WebAuthn (public)
    login_opt = client.post("/api/auth/passkeys/login/options", json={"email": "alice.pk@example.com"})
    assert login_opt.status_code == 200
    assert login_opt.json()["options"]["challenge"]

    # Anti-IDOR : Bob ne peut pas supprimer la passkey d'Alice
    db = SessionLocal()
    try:
        cred = PasskeyCredential(
            id="55555555-5555-4555-8555-555555555555",
            user_id=alice["user"]["id"],
            credential_id="cred_abc_123",
            public_key="pubkey_xyz",
            sign_count=0,
            label="MacBook Touch ID",
        )
        db.add(cred)
        db.commit()
    finally:
        db.close()

    assert len(client.get("/api/auth/passkeys", headers=alice_headers).json()) == 1
    assert client.get("/api/auth/passkeys", headers=bob_headers).json() == []
    assert (
        client.delete("/api/auth/passkeys/55555555-5555-4555-8555-555555555555", headers=bob_headers).status_code
        == 403
    )
    assert (
        client.delete("/api/auth/passkeys/55555555-5555-4555-8555-555555555555", headers=alice_headers).status_code
        == 204
    )
