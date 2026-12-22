"""Validation stricte des adresses e-mail : blocage des domaines jetables + vérification DNS MX."""

from __future__ import annotations

import dns.exception
import dns.resolver
from fastapi import HTTPException, status

from app.core.config import settings

# Domaines jetables / temporaires bloqués à l'inscription et à la connexion par code.
DISPOSABLE_EMAIL_DOMAINS: frozenset[str] = frozenset(
    {
        "yopmail.com",
        "yopmail.fr",
        "yopmail.net",
        "cool.fr.nf",
        "jetable.fr.nf",
        "courriel.fr.nf",
        "moncourrier.fr.nf",
        "monemail.fr.nf",
        "monmail.fr.nf",
        "tempmail.com",
        "temp-mail.org",
        "temp-mail.io",
        "10minutemail.com",
        "10minutemail.net",
        "guerrillamail.com",
        "guerrillamail.org",
        "guerrillamail.net",
        "sharklasers.com",
        "grr.la",
        "mailinator.com",
        "mailinator.net",
        "trashmail.com",
        "trashmail.net",
        "getnada.com",
        "nada.email",
        "dispostable.com",
        "maildrop.cc",
        "mohmal.com",
        "fakeinbox.com",
        "throwawaymail.com",
        "jetable.org",
        "mintemail.com",
        "mytemp.email",
        "mailnesia.com",
        "emailondeck.com",
        "burnermail.io",
        "inboxkitten.com",
        "tempail.com",
    }
)

# Domaines réservés RFC 2606 / tests automatisés (bypass uniquement du lookup réseau DNS).
_RESERVED_TEST_DOMAINS: frozenset[str] = frozenset(
    {
        "example.com",
        "example.org",
        "example.net",
        "olympia.test",
    }
)


def _domain_accepts_mail(domain: str) -> bool:
    """Vérifie via DNS (MX puis repli A/AAAA) que le domaine existe et peut recevoir des mails."""
    resolver = dns.resolver.Resolver()
    resolver.timeout = 2.0
    resolver.lifetime = 2.5

    try:
        mx_answers = resolver.resolve(domain, "MX")
        if any(str(rdata.exchange).strip(".") for rdata in mx_answers):
            return True
    except (dns.resolver.NXDOMAIN, dns.resolver.NoNameservers):
        return False
    except (dns.resolver.NoAnswer, dns.exception.Timeout):
        pass
    except Exception:
        return False

    # Repli RFC 5321 : un domaine sans MX peut recevoir des mails s'il possède un A/AAAA.
    for record_type in ("A", "AAAA"):
        try:
            answers = resolver.resolve(domain, record_type)
            if len(answers) > 0:
                return True
        except (dns.resolver.NXDOMAIN, dns.resolver.NoNameservers):
            return False
        except (dns.resolver.NoAnswer, dns.exception.Timeout):
            continue
        except Exception:
            return False
    return False


def validate_real_email(email: str) -> str:
    """Valide qu'une adresse e-mail est réelle, non jetable et délivrable.

    Lève HTTP 422 si le domaine est jetable ou incapable de recevoir des e-mails.
    """
    normalized = email.strip().lower()
    if "@" not in normalized:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Adresse e-mail invalide.",
        )

    local_part, domain = normalized.rsplit("@", 1)
    if not local_part or not domain or "." not in domain:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Adresse e-mail invalide.",
        )

    if domain in DISPOSABLE_EMAIL_DOMAINS or any(
        domain.endswith(f".{blocked}") for blocked in DISPOSABLE_EMAIL_DOMAINS
    ):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Les adresses e-mail jetables ou temporaires ne sont pas autorisées.",
        )

    if settings.VERIFY_EMAIL_DNS and domain not in _RESERVED_TEST_DOMAINS:
        if not _domain_accepts_mail(domain):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="Cette adresse e-mail ne semble pas exister (domaine introuvable ou sans serveur mail).",
            )

    return normalized
