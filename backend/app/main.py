from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.endpoints.audio import router as audio_router
from app.api.endpoints.auth import router as auth_router
from app.api.endpoints.chat import router as chat_router
from app.api.endpoints.programs import router as programs_router
from app.api.endpoints.users import router as users_router
from app.core.config import settings
from app.core.database import Base, engine, ensure_schema
from app.models.program import Program  # noqa: F401 — enregistre programs
from app.models.user import User  # noqa: F401 — enregistre le modèle sur Base.metadata
from app.models.user_memory import UserMemory  # noqa: F401 — enregistre user_memories
from app.models.workout_log import WorkoutLog  # noqa: F401 — enregistre workout_logs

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
app.include_router(users_router, prefix="/api/users", tags=["Users"])
app.include_router(chat_router, prefix="/api/chat", tags=["Chat"])
app.include_router(programs_router, prefix="/api/programs", tags=["Programs"])
app.include_router(audio_router, prefix="/api", tags=["Audio"])
