"""Transcription audio isolée, migrée vers google-genai et durcie (anti-DoS / MIME / Magic Bytes)."""

from __future__ import annotations

import asyncio
from typing import Annotated

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from google import genai
from google.genai import types

from app.core.config import settings
from app.core.gemini_client import FAST_AUDIO_MODELS, get_genai_client, thinking_config_for
from app.core.rate_limit import audio_rate_limiter, gemini_concurrency_semaphore
from app.core.security import get_current_user_id

router = APIRouter()

MAX_AUDIO_BYTES = 5 * 1024 * 1024  # 5 Mo
_CHUNK_SIZE = 64 * 1024
AUDIO_TIMEOUT_SECONDS = 25.0

ALLOWED_AUDIO_MIMES = frozenset(
    {
        "audio/webm",
        "audio/ogg",
        "audio/wav",
        "audio/x-wav",
        "audio/mpeg",
        "audio/mp3",
        "audio/mp4",
        "audio/aac",
    }
)

_PROMPT = (
    "Transcris exactement cet enregistrement vocal en texte. "
    "Ne rajoute aucun commentaire, juste la transcription."
)


def _has_valid_audio_signature(data: bytes) -> bool:
    """Vérifie les magic bytes pour bloquer les fichiers non audio déguisés."""
    if len(data) < 4:
        return False
    if data.startswith(b"\x1a\x45\xdf\xa3"):  # WebM / Matroska
        return True
    if data.startswith(b"OggS"):  # Ogg
        return True
    if len(data) >= 12 and data.startswith(b"RIFF") and data[8:12] == b"WAVE":  # WAV
        return True
    if data.startswith(b"ID3") or (data[0] == 0xFF and (data[1] & 0xE0) == 0xE0):  # MP3 / AAC ADTS
        return True
    if len(data) >= 8 and data[4:8] == b"ftyp":  # MP4 / M4A
        return True
    return False


def _transcribe(content: bytes, mime_type: str, api_key: str) -> str:
    """Appelle gemini-3.5-transcribe en priorité avec bascule immédiate sur gemini-3.5-flash-lite."""
    client = get_genai_client(api_key)
    last_error: Exception | None = None
    for model_name in FAST_AUDIO_MODELS:
        try:
            if model_name == "gemini-3.5-transcribe":
                contents = [types.Part.from_bytes(data=content, mime_type=mime_type)]
            else:
                contents = [_PROMPT, types.Part.from_bytes(data=content, mime_type=mime_type)]
            cfg_kwargs: dict = {"temperature": 0.0, "max_output_tokens": 1024}
            thinking = thinking_config_for(model_name)
            if thinking is not None:
                cfg_kwargs["thinking_config"] = thinking
            response = client.models.generate_content(
                model=model_name,
                contents=contents,
                config=types.GenerateContentConfig(**cfg_kwargs),
            )
            return (response.text or "").strip()
        except Exception as error:
            last_error = error
    if last_error is not None:
        raise last_error
    return ""


@router.post("/transcribe")
async def transcribe_audio(
    user_id: Annotated[str, Depends(get_current_user_id)],
    audio: UploadFile = File(...),
) -> dict[str, str]:
    """Reçoit un fichier audio validé d'un utilisateur authentifié et renvoie la transcription."""
    audio_rate_limiter.check(user_id)

    api_key = settings.GOOGLE_API_KEY
    if not api_key:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="La transcription n'est pas configurée.",
        )

    base_mime = (audio.content_type or "").split(";")[0].strip().lower()
    if base_mime not in ALLOWED_AUDIO_MIMES:
        await audio.close()
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="Format audio non supporté.",
        )

    buffer = bytearray()
    try:
        while True:
            chunk = await audio.read(_CHUNK_SIZE)
            if not chunk:
                break
            buffer.extend(chunk)
            if len(buffer) > MAX_AUDIO_BYTES:
                raise HTTPException(
                    status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                    detail="Le fichier audio dépasse la limite autorisée de 5 Mo.",
                )
    finally:
        await audio.close()

    if not buffer:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Le fichier audio est vide.",
        )

    audio_bytes = bytes(buffer)
    if not _has_valid_audio_signature(audio_bytes):
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="Contenu audio invalide ou corrompu.",
        )

    try:
        async with gemini_concurrency_semaphore:
            text = await asyncio.wait_for(
                asyncio.to_thread(_transcribe, audio_bytes, base_mime, api_key),
                timeout=AUDIO_TIMEOUT_SECONDS,
            )
    except asyncio.TimeoutError:
        raise HTTPException(
            status_code=status.HTTP_504_GATEWAY_TIMEOUT,
            detail="La transcription a pris trop de temps.",
        ) from None
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="La transcription a échoué.",
        ) from None

    return {"text": text}
