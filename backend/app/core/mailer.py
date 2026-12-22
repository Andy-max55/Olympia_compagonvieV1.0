"""Service d'envoi d'e-mails transactionnels (Brevo ou Resend API en prod, console dev en local)."""

from __future__ import annotations

from email.utils import parseaddr

import httpx

from app.core.config import settings

_BREVO_ENDPOINT = "https://api.brevo.com/v3/smtp/email"
_RESEND_ENDPOINT = "https://api.resend.com/emails"


def _parse_sender(raw_from: str) -> tuple[str, str]:
    """Extrait (nom, adresse) depuis 'Olympia <contact@exemple.com>'."""
    name, addr = parseaddr(raw_from or "")
    cleaned_name = name.strip() or "Olympia"
    cleaned_addr = addr.strip() or (raw_from or "").strip()
    return cleaned_name, cleaned_addr


def is_dev_mailer() -> bool:
    """True lorsque aucun fournisseur d'e-mail externe n'est configuré."""
    return not bool(settings.BREVO_API_KEY or settings.RESEND_API_KEY)


def send_auth_email(
    *,
    to_email: str,
    subject: str,
    title: str,
    intro: str,
    code: str,
    footer_note: str,
) -> str | None:
    """Envoie un e-mail transactionnel.

    - En production (``BREVO_API_KEY`` prioritaire ou ``RESEND_API_KEY``) :
      envoie via HTTPS et retourne ``None``.
    - En développement local : affiche le code dans la console backend et retourne le code
      uniquement si ``DEBUG_MODE=True`` pour faciliter les tests locaux.
    """
    html = f"""
    <div style="font-family:Inter,Arial,sans-serif;background:#0a0a0a;color:#f3f4f6;padding:32px;border-radius:16px;max-width:480px;margin:0 auto;">
      <p style="color:#ef4444;font-size:11px;letter-spacing:0.2em;text-transform:uppercase;margin:0;">OLYMPIA</p>
      <h2 style="font-family:Georgia,serif;font-style:italic;font-weight:400;font-size:28px;margin:10px 0 12px;">{title}</h2>
      <p style="font-size:14px;line-height:1.6;color:#d1d5db;">{intro}</p>
      <div style="margin:24px 0;padding:18px;text-align:center;background:#141417;border:1px solid rgba(255,255,255,0.12);border-radius:14px;">
        <span style="font-family:monospace;font-size:30px;letter-spacing:0.35em;font-weight:700;color:#ffffff;">{code}</span>
      </div>
      <p style="font-size:12px;color:#9ca3af;line-height:1.5;">{footer_note}</p>
    </div>
    """
    text_body = f"{title}\n\n{intro}\n\nCode : {code}\n\n{footer_note}"

    if settings.BREVO_API_KEY:
        sender_name, sender_email = _parse_sender(settings.EMAIL_FROM)
        try:
            with httpx.Client(timeout=8.0) as client:
                res = client.post(
                    _BREVO_ENDPOINT,
                    headers={
                        "api-key": settings.BREVO_API_KEY,
                        "Content-Type": "application/json",
                        "Accept": "application/json",
                    },
                    json={
                        "sender": {"name": sender_name, "email": sender_email},
                        "to": [{"email": to_email}],
                        "subject": subject,
                        "htmlContent": html,
                        "textContent": text_body,
                    },
                )
            if res.status_code >= 400:
                print(f"=== MAILER BREVO REFUSÉ (HTTP {res.status_code}) ===")
        except Exception:
            print("=== MAILER BREVO ERREUR D'ENVOI ===")
        return None

    if settings.RESEND_API_KEY:
        try:
            with httpx.Client(timeout=8.0) as client:
                res = client.post(
                    _RESEND_ENDPOINT,
                    headers={
                        "Authorization": f"Bearer {settings.RESEND_API_KEY}",
                        "Content-Type": "application/json",
                    },
                    json={
                        "from": settings.EMAIL_FROM,
                        "to": [to_email],
                        "subject": subject,
                        "html": html,
                        "text": text_body,
                    },
                )
            if res.status_code >= 400:
                print(f"=== MAILER RESEND REFUSÉ (HTTP {res.status_code}) ===")
        except Exception:
            print("=== MAILER ERREUR D'ENVOI ===")
        return None

    print(
        f"\n================ [OLYMPIA DEV MAILER] ================\n"
        f"Destinataire : {to_email}\n"
        f"Sujet        : {subject}\n"
        f"Code OTP     : {code}\n"
        f"======================================================\n"
    )
    return code if settings.DEBUG_MODE else None
