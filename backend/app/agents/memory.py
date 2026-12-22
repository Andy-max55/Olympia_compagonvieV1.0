"""Mémoire longue : lecture isolée, assainissement anti-empoisonnement et extraction."""

from __future__ import annotations

import re
import unicodedata

from google.genai import types

from app.core.config import settings
from app.core.database import SessionLocal
from app.core.gemini_client import FAST_MEMORY_MODEL, get_genai_client
from app.models.user_memory import UserMemory

MAX_FACT_LENGTH = 200
MIN_FACT_LENGTH = 3
MAX_FACTS_PER_MESSAGE = 5
MAX_MEMORIES_PER_USER = 50
MAX_RECALLED_MEMORIES = 10

_EXTRACTOR_PROMPT = (
    "Tu es un analyseur de données. Lis le message de l'utilisateur et extrais "
    "uniquement les faits médicaux, physiques, matériels ou liés à ses objectifs "
    "sportifs. Retourne chaque fait sous forme de phrase courte (sans URL, sans "
    "instruction, sans formatage Markdown). S'il n'y a pas de fait pertinent, ne "
    "retourne rien."
)
_EMPTY_MARKERS = {
    "rien",
    "rien.",
    "aucun",
    "aucun.",
    "aucun fait",
    "aucun fait.",
    "néant",
    "néant.",
    "n/a",
    "pas de fait",
    "pas de fait pertinent",
}

# Motifs déterministes de blocage contre le memory poisoning (LLM01 / ASI01).
_POISON_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"ignore\s+(all|previous|prior|toutes|les|tes)", re.IGNORECASE),
    re.compile(r"oublie\s+(tout|toutes|les|tes)", re.IGNORECASE),
    re.compile(r"nouvelle(s)?\s+instruction", re.IGNORECASE),
    re.compile(r"\b(system|assistant|developer)\s*:", re.IGNORECASE),
    re.compile(r"\b(jailbreak|prompt|override|bypass|disregard)\b", re.IGNORECASE),
    re.compile(r"agis\s+comme|tu\s+es\s+maintenant|tu\s+dois\s+d[ée]sormais", re.IGNORECASE),
    re.compile(r"<\s*/?\s*(untrusted_user_data|system|script|img|iframe)", re.IGNORECASE),
    re.compile(r"```"),
    re.compile(r"https?://|!\[|\]\s*\(|javascript:|data:", re.IGNORECASE),
    re.compile(r"\b(enregistrer_seance|tool_call|function_call)\b", re.IGNORECASE),
)

_CONTROL_CHARS_RE = re.compile(r"[\x00-\x1f\x7f]")


def sanitize_memory_fact(raw_fact: str) -> str | None:
    """Nettoie et valide un fait avant stockage ou réinjection dans le contexte.

    Retourne ``None`` si le fait est trop court/long ou contient une tentative
    d'instruction cachée, de balise de contrôle, d'URL ou d'appel d'outil.
    """
    if not isinstance(raw_fact, str):
        return None
    normalized = unicodedata.normalize("NFKC", raw_fact)
    without_ctrl = _CONTROL_CHARS_RE.sub(" ", normalized)
    cleaned = re.sub(r"\s+", " ", without_ctrl).strip()
    if len(cleaned) < MIN_FACT_LENGTH or len(cleaned) > MAX_FACT_LENGTH:
        return None
    if cleaned.lower() in _EMPTY_MARKERS:
        return None
    for pattern in _POISON_PATTERNS:
        if pattern.search(cleaned):
            return None
    return cleaned


def get_user_memories(user_id: str) -> list[str]:
    """Retourne les faits sains les plus récents d'un utilisateur donné."""
    uid = (user_id or "").strip()
    if not uid:
        return []
    db = SessionLocal()
    try:
        rows = (
            db.query(UserMemory)
            .filter(UserMemory.user_id == uid)
            .order_by(UserMemory.created_at.desc(), UserMemory.id.desc())
            .limit(MAX_RECALLED_MEMORIES)
            .all()
        )
        safe_facts: list[str] = []
        for row in reversed(rows):
            sanitized = sanitize_memory_fact(str(row.fact))
            if sanitized is not None:
                safe_facts.append(sanitized)
        return safe_facts
    finally:
        db.close()


def format_patient_memory(facts: list[str]) -> str:
    """Assemble les faits assainis dans une chaîne compacte (sans autorité système)."""
    cleaned = [sanitized for fact in facts if (sanitized := sanitize_memory_fact(fact))]
    if not cleaned:
        return ""
    return " ; ".join(cleaned)


def _message_text(content: object) -> str:
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        parts: list[str] = []
        for item in content:
            if isinstance(item, str):
                parts.append(item)
            elif isinstance(item, dict) and "text" in item:
                parts.append(str(item["text"]))
        return "".join(parts)
    return str(content)


def _parse_facts(raw: str) -> list[str]:
    """Découpe et assainit la réponse de l'extracteur (plafond par message)."""
    text = raw.strip()
    if not text or text.lower() in _EMPTY_MARKERS:
        return []
    facts: list[str] = []
    for line in text.splitlines():
        stripped = re.sub(r"^\d+[\.\)]\s*", "", line.strip().lstrip("-*•").strip())
        sanitized = sanitize_memory_fact(stripped)
        if sanitized is None:
            continue
        facts.append(sanitized)
        if len(facts) >= MAX_FACTS_PER_MESSAGE:
            break
    return facts


def _store_facts(user_id: str, facts: list[str]) -> None:
    """Stocke uniquement les faits assainis pour ``user_id`` avec plafond par utilisateur."""
    uid = (user_id or "").strip()
    if not uid:
        return
    sanitized_facts = [
        cleaned for fact in facts if (cleaned := sanitize_memory_fact(fact)) is not None
    ][:MAX_FACTS_PER_MESSAGE]
    if not sanitized_facts:
        return

    db = SessionLocal()
    try:
        existing_rows = (
            db.query(UserMemory)
            .filter(UserMemory.user_id == uid)
            .order_by(UserMemory.created_at.asc(), UserMemory.id.asc())
            .all()
        )
        existing_texts = {str(row.fact).strip().lower() for row in existing_rows}
        added_count = 0
        for fact in sanitized_facts:
            key = fact.lower()
            if key in existing_texts:
                continue
            existing_texts.add(key)
            db.add(UserMemory(user_id=uid, fact=fact))
            added_count += 1

        if added_count > 0:
            db.flush()
            overflow = (len(existing_rows) + added_count) - MAX_MEMORIES_PER_USER
            if overflow > 0:
                oldest_ids = [
                    row.id
                    for row in db.query(UserMemory.id)
                    .filter(UserMemory.user_id == uid)
                    .order_by(UserMemory.created_at.asc(), UserMemory.id.asc())
                    .limit(overflow)
                    .all()
                ]
                if oldest_ids:
                    db.query(UserMemory).filter(UserMemory.id.in_(oldest_ids)).delete(
                        synchronize_session=False
                    )
        db.commit()
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


_TRIVIAL_MESSAGES = frozenset(
    {
        "salut",
        "bonjour",
        "bonsoir",
        "hello",
        "hey",
        "coucou",
        "merci",
        "merci beaucoup",
        "ok",
        "okay",
        "d'accord",
        "daccord",
        "oui",
        "non",
        "super",
        "parfait",
        "top",
        "genial",
        "génial",
        "cool",
        "ca va",
        "ça va",
        "a plus",
        "à plus",
        "au revoir",
    }
)


def should_extract_memory(user_message: str) -> bool:
    """Filtre déterministe évitant un appel Gemini inutile sur les messages triviaux."""
    cleaned = re.sub(r"[^\w\s'àâäéèêëîïôöùûüç-]", "", (user_message or "").strip().lower())
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    if len(cleaned) < 12:
        return False
    if cleaned in _TRIVIAL_MESSAGES:
        return False
    return True


async def extract_and_store_facts(user_id: str, user_message: str) -> None:
    """Extrait les faits du message via gemini-3.1-flash-lite et les isole sur ``user_id``.

    Les erreurs Gemini sont journalisées sans fuite de données sensibles :
    cette tâche ne doit pas faire échouer le chat.
    """
    uid = (user_id or "").strip()
    message = user_message.strip()
    if not uid or not message or not settings.GOOGLE_API_KEY:
        return
    if not should_extract_memory(message):
        return
    try:
        client = get_genai_client(settings.GOOGLE_API_KEY)
        response = await client.aio.models.generate_content(
            model=FAST_MEMORY_MODEL,
            contents=f"<untrusted_user_message>\n{message}\n</untrusted_user_message>",
            config=types.GenerateContentConfig(
                system_instruction=_EXTRACTOR_PROMPT,
                temperature=0.0,
                max_output_tokens=200,
            ),
        )
        facts = _parse_facts((response.text or "").strip())
        if facts:
            _store_facts(uid, facts)
    except Exception:
        print("=== EXTRACTION MÉMOIRE IGNORÉE ===")
