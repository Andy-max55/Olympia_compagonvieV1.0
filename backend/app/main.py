from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.endpoints.audio import router as audio_router
from app.api.endpoints.auth import router as auth_router
from app.api.endpoints.chat import router as chat_router
from app.api.endpoints.conversations import router as conversations_router
from app.api.endpoints.oauth import router as oauth_router
from app.api.endpoints.passkeys import router as passkeys_router
from app.api.endpoints.programs import router as programs_router
from app.api.endpoints.users import router as users_router
from app.core.config import settings
from app.core.database import Base, engine, ensure_schema
from app.core.observability import init_sentry
from app.models.auth import (  # noqa: F401 — enregistre refresh_tokens, verification_tokens, auth_identities, passkey_credentials
    AuthIdentity,
    PasskeyCredential,
    RefreshToken,
    VerificationToken,
)
from app.models.conversation import (  # noqa: F401 — enregistre conversations & conversation_messages
    Conversation,
    ConversationMessage,
)
from app.models.program import Program  # noqa: F401 — enregistre programs
from app.models.user import User  # noqa: F401 — enregistre le modèle sur Base.metadata
from app.models.user_memory import UserMemory  # noqa: F401 — enregistre user_memories
from app.models.workout_log import WorkoutLog  # noqa: F401 — enregistre workout_logs

# Initialise le monitoring d'erreurs (Sentry) uniquement si SENTRY_DSN est défini.
init_sentry()

# Création / migration additive des tables au démarrage.
Base.metadata.create_all(bind=engine)
ensure_schema(engine)

# Initialisation de l'application FastAPI à partir de la configuration centralisée.
app = FastAPI(
    title=settings.APP_NAME,
    version="1.0.0",
    docs_url="/docs" if settings.DEBUG_MODE else None,
    redoc_url=None,
)

# Configuration stricte de la sécurité CORS à partir de ALLOWED_ORIGINS (sans '*').
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
)

app.include_router(auth_router, prefix="/api/auth", tags=["Auth"])
app.include_router(oauth_router, prefix="/api/auth/oauth", tags=["OAuth"])
app.include_router(passkeys_router, prefix="/api/auth/passkeys", tags=["Passkeys"])
app.include_router(users_router, prefix="/api/users", tags=["Users"])
app.include_router(chat_router, prefix="/api/chat", tags=["Chat"])
app.include_router(conversations_router, prefix="/api/conversations", tags=["Conversations"])
app.include_router(programs_router, prefix="/api/programs", tags=["Programs"])
app.include_router(audio_router, prefix="/api", tags=["Audio"])


@app.get("/health", tags=["Health"], summary="Sonde de disponibilité pour Render")
def health_check() -> dict[str, str]:
    """Retourne un statut minimal sans interroger de secret ni de donnée utilisateur."""
    return {
        "status": "ok",
        "service": settings.APP_NAME,
        "environment": settings.ENVIRONMENT,
    }
