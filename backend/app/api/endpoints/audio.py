"""Transcription audio isolée du dialogue de chat."""

from __future__ import annotations

import asyncio
import os

import google.generativeai as genai
from fastapi import APIRouter, File, HTTPException, UploadFile, status

router = APIRouter()

_PROMPT = (
    "Transcris exactement cet enregistrement vocal en texte. "
    "Ne rajoute aucun commentaire, juste la transcription."
)


def _transcribe(content: bytes, content_type: str) -> str:
    genai.configure(api_key=os.getenv("GEMINI_API_KEY"))
    model = genai.GenerativeModel("gemini-1.5-flash")
    response = model.generate_content(
        [
            _PROMPT,
            {"mime_type": content_type, "data": content},
        ]
    )
    return (response.text or "").strip()


@router.post("/transcribe")
async def transcribe_audio(audio: UploadFile = File(...)) -> dict[str, str]:
    """Reçoit un fichier audio et renvoie le texte transcrit."""
    if not os.getenv("GEMINI_API_KEY"):
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="La transcription n'est pas configurée.",
        )

    content = await audio.read()
    if not content:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Le fichier audio est vide.",
        )

    content_type = audio.content_type or "audio/webm"
    try:
        text = await asyncio.to_thread(_transcribe, content, content_type)
    except Exception as error:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="La transcription a échoué.",
        ) from error

    return {"text": text}
