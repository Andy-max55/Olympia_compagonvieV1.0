import { useEffect, useState } from "react";
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  Fingerprint,
  KeyRound,
  Lock,
  Mail,
  ShieldCheck,
  Sparkles,
  User,
} from "lucide-react";
import { getPasskeyAssertion, isWebAuthnSupported } from "../utils/webauthn.js";

const DISPLAY_FONT = { fontFamily: '"Cormorant Garamond", Georgia, serif' };
const UI_FONT = { fontFamily: "Inter, system-ui, sans-serif" };

function OlympicRings() {
  return (
    <svg className="h-9 w-14 shrink-0 text-red-600" viewBox="0 0 88 54" fill="none" role="img" aria-label="Anneaux olympiques">
      <circle cx="20" cy="18" r="14" fill="none" stroke="currentColor" strokeWidth="2.2" />
      <circle cx="44" cy="18" r="14" fill="none" stroke="currentColor" strokeWidth="2.2" />
      <circle cx="68" cy="18" r="14" fill="none" stroke="currentColor" strokeWidth="2.2" />
      <circle cx="32" cy="32" r="14" fill="none" stroke="currentColor" strokeWidth="2.2" />
      <circle cx="56" cy="32" r="14" fill="none" stroke="currentColor" strokeWidth="2.2" />
    </svg>
  );
}

function GoogleIcon() {
  return (
    <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
      />
      <path
        fill="#34A853"
        d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 000 10.76l3.98-3.09z"
      />
      <path
        fill="#EA4335"
        d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
      />
    </svg>
  );
}

function evaluatePasswordStrength(password) {
  if (!password) {
    return { score: 0, label: "", color: "bg-white/10" };
  }
  let score = 0;
  if (password.length >= 8) score += 1;
  if (/[A-Z]/.test(password) && /[a-z]/.test(password)) score += 1;
  if (/\d/.test(password)) score += 1;
  if (/[^A-Za-z0-9]/.test(password) || password.length >= 12) score += 1;

  const map = [
    { label: "Trop court", color: "bg-red-500" },
    { label: "Faible", color: "bg-red-500" },
    { label: "Moyen", color: "bg-amber-500" },
    { label: "Bon", color: "bg-emerald-400" },
    { label: "Excellent", color: "bg-emerald-500" },
  ];
  return { score, ...map[score] };
}

function parseApiError(data, fallback) {
  if (typeof data?.detail === "string" && data.detail.trim()) {
    return data.detail;
  }
  if (Array.isArray(data?.detail) && data.detail.length > 0) {
    const first = data.detail[0];
    if (typeof first?.msg === "string") {
      return first.msg.replace(/^Value error,\s*/i, "");
    }
  }
  return fallback;
}

const OAUTH_ERROR_LABELS = {
  google_not_configured: "La connexion Google n'est pas configurée sur ce serveur.",
  google_exchange_failed: "Échec de la vérification avec Google. Réessaie.",
  google_network_error: "Impossible de joindre Google pour le moment.",
  apple_not_configured: "Sign in with Apple n'est pas configuré sur ce serveur.",
  apple_verify_failed: "Échec de la vérification Apple. Réessaie.",
};

function AuthView({ apiBaseUrl, initialError = "", onAuthenticated }) {
  // "login" | "register" | "magic" | "forgot" | "verify_email"
  const [mode, setMode] = useState("login");
  const [nom, setNom] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(true);
  const [showPassword, setShowPassword] = useState(false);

  // OTP / Reset / Magic states
  const [otpCode, setOtpCode] = useState("");
  const [otpRequested, setOtpRequested] = useState(false);
  const [devCodeHint, setDevCodeHint] = useState("");
  const [cooldown, setCooldown] = useState(0);

  // Pending authenticated session right after register (for optional immediate email verification)
  const [pendingAuth, setPendingAuth] = useState(null);

  const [providers, setProviders] = useState({
    google_enabled: false,
    apple_enabled: false,
    magic_link_enabled: true,
    passkeys_enabled: true,
    dev_mailer: true,
  });
  const [error, setError] = useState(
    OAUTH_ERROR_LABELS[initialError] || initialError || "",
  );
  const [notice, setNotice] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const strength = evaluatePasswordStrength(password);

  useEffect(() => {
    let cancelled = false;
    fetch(`${apiBaseUrl}/api/auth/providers`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data) {
          setProviders(data);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [apiBaseUrl]);

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const id = window.setInterval(() => {
      setCooldown((current) => Math.max(0, current - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [cooldown]);

  function switchMode(nextMode) {
    setMode(nextMode);
    setError("");
    setNotice("");
    setOtpCode("");
    setOtpRequested(false);
    setDevCodeHint("");
  }

  async function handleOAuthStart(provider) {
    setError("");
    setNotice("");
    setIsSubmitting(true);
    try {
      const response = await fetch(`${apiBaseUrl}/api/auth/oauth/${provider}/start`, {
        credentials: "include",
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(parseApiError(data, `Connexion ${provider} indisponible.`));
      }
      if (data?.authorization_url) {
        window.location.href = data.authorization_url;
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Erreur OAuth.");
      setIsSubmitting(false);
    }
  }

  async function handlePasskeyLogin() {
    setError("");
    setNotice("");
    if (!isWebAuthnSupported()) {
      setError("Ton navigateur ne supporte pas les Passkeys (WebAuthn).");
      return;
    }
    setIsSubmitting(true);
    try {
      const optRes = await fetch(`${apiBaseUrl}/api/auth/passkeys/login/options`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ email: email.trim() || null }),
      });
      const optData = await optRes.json().catch(() => null);
      if (!optRes.ok) {
        throw new Error(parseApiError(optData, "Impossible de préparer la connexion biométrique."));
      }

      const credential = await getPasskeyAssertion(optData.options);
      const verifyRes = await fetch(`${apiBaseUrl}/api/auth/passkeys/login/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          challenge_token: optData.challenge_token,
          credential,
          remember_me: rememberMe,
        }),
      });
      const verifyData = await verifyRes.json().catch(() => null);
      if (!verifyRes.ok) {
        throw new Error(parseApiError(verifyData, "Passkey non reconnue."));
      }
      onAuthenticated({ token: verifyData.access_token, user: verifyData.user });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Connexion biométrique annulée.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleEmailPasswordSubmit(event) {
    event.preventDefault();
    setError("");
    setNotice("");
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setError("Merci de remplir ton e-mail et ton mot de passe.");
      return;
    }
    if (mode === "register") {
      if (!nom.trim()) {
        setError("Merci d'indiquer ton nom.");
        return;
      }
      if (password.length < 8) {
        setError("Le mot de passe doit contenir au moins 8 caractères.");
        return;
      }
      if (password !== confirmPassword) {
        setError("Les deux mots de passe ne correspondent pas.");
        return;
      }
    }

    setIsSubmitting(true);
    try {
      const endpoint = mode === "register" ? "/api/auth/register" : "/api/auth/login";
      const payload =
        mode === "register"
          ? { nom: nom.trim(), email: trimmedEmail, password, remember_me: rememberMe }
          : { email: trimmedEmail, password, remember_me: rememberMe };

      const response = await fetch(`${apiBaseUrl}${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(payload),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(
          parseApiError(
            data,
            mode === "register" ? "Impossible de créer le compte." : "Identifiants invalides.",
          ),
        );
      }

      if (mode === "register") {
        setPendingAuth({ token: data.access_token, user: data.user });
        setDevCodeHint(data.dev_code || "");
        setCooldown(60);
        setNotice("Un code à 6 chiffres vient d'être envoyé à ton e-mail.");
        setMode("verify_email");
        return;
      }
      onAuthenticated({ token: data.access_token, user: data.user });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Erreur réseau.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleVerifyEmail(event) {
    event.preventDefault();
    setError("");
    if (otpCode.trim().length !== 6) {
      setError("Saisis le code exact à 6 chiffres.");
      return;
    }
    setIsSubmitting(true);
    try {
      const response = await fetch(`${apiBaseUrl}/api/auth/verify-email`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ email: email.trim(), code: otpCode.trim() }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(parseApiError(data, "Code invalide ou expiré."));
      }
      if (pendingAuth) {
        onAuthenticated({ token: pendingAuth.token, user: data });
      } else {
        setNotice("Adresse e-mail vérifiée ! Tu peux te connecter.");
        switchMode("login");
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Vérification impossible.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleResendVerification() {
    if (cooldown > 0 || !email.trim()) return;
    setError("");
    setIsSubmitting(true);
    try {
      const response = await fetch(`${apiBaseUrl}/api/auth/resend-verification`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim() }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(parseApiError(data, "Impossible de renvoyer le code."));
      }
      setDevCodeHint(data?.dev_code || "");
      setNotice("Nouveau code envoyé !");
      setCooldown(60);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Erreur réseau.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleMagicRequest(event) {
    event.preventDefault();
    setError("");
    setNotice("");
    if (!email.trim()) {
      setError("Indique ton adresse e-mail.");
      return;
    }
    setIsSubmitting(true);
    try {
      const response = await fetch(`${apiBaseUrl}/api/auth/magic-link/request`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim() }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(parseApiError(data, "Impossible d'envoyer le code."));
      }
      setOtpRequested(true);
      setDevCodeHint(data?.dev_code || "");
      setNotice(data?.message || "Code envoyé !");
      setCooldown(60);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Erreur réseau.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleMagicVerify(event) {
    event.preventDefault();
    setError("");
    if (otpCode.trim().length !== 6) {
      setError("Saisis le code à 6 chiffres reçu par e-mail.");
      return;
    }
    setIsSubmitting(true);
    try {
      const response = await fetch(`${apiBaseUrl}/api/auth/magic-link/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          email: email.trim(),
          code: otpCode.trim(),
          remember_me: rememberMe,
        }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(parseApiError(data, "Code invalide ou expiré."));
      }
      onAuthenticated({ token: data.access_token, user: data.user });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Erreur réseau.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleForgotRequest(event) {
    event.preventDefault();
    setError("");
    setNotice("");
    if (!email.trim()) {
      setError("Indique ton adresse e-mail.");
      return;
    }
    setIsSubmitting(true);
    try {
      const response = await fetch(`${apiBaseUrl}/api/auth/forgot-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim() }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(parseApiError(data, "Demande impossible."));
      }
      setOtpRequested(true);
      setDevCodeHint(data?.dev_code || "");
      setNotice(data?.message || "Code de réinitialisation envoyé.");
      setCooldown(60);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Erreur réseau.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleResetPassword(event) {
    event.preventDefault();
    setError("");
    if (otpCode.trim().length !== 6) {
      setError("Saisis le code à 6 chiffres.");
      return;
    }
    if (password.length < 8) {
      setError("Le nouveau mot de passe doit contenir au moins 8 caractères.");
      return;
    }
    setIsSubmitting(true);
    try {
      const response = await fetch(`${apiBaseUrl}/api/auth/reset-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim(),
          code: otpCode.trim(),
          new_password: password,
        }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(parseApiError(data, "Impossible de réinitialiser le mot de passe."));
      }
      setPassword("");
      setOtpCode("");
      setOtpRequested(false);
      setMode("login");
      setNotice("Mot de passe mis à jour ! Connecte-toi avec ton nouveau mot de passe.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Erreur réseau.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div
      className="relative flex min-h-dvh w-full overflow-hidden bg-[#0a0a0a] text-white"
      style={UI_FONT}
    >
      <div
        className="pointer-events-none absolute left-[-10rem] top-1/4 z-0 h-[30rem] w-[30rem] rounded-full bg-cyan-900/15 blur-[130px]"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute right-[-8rem] bottom-1/4 z-0 h-[34rem] w-[34rem] rounded-full bg-red-900/20 blur-[130px]"
        aria-hidden="true"
      />

      <div className="relative z-10 mx-auto grid w-full max-w-6xl grid-cols-1 items-center gap-10 px-4 py-10 lg:grid-cols-12 lg:px-8">
        {/* Colonne éditoriale gauche (desktop) */}
        <section className="hidden flex-col justify-between gap-10 lg:col-span-6 lg:flex lg:pr-8">
          <div>
            <div className="flex items-center gap-3">
              <OlympicRings />
              <span className="text-xs font-semibold uppercase tracking-[0.24em] text-red-500">
                L'intelligence du mouvement
              </span>
            </div>
            <h1
              className="mt-6 text-6xl font-light italic leading-[1.05] text-white"
              style={DISPLAY_FONT}
            >
              Ton architecte de performance personnelle.
            </h1>
            <p className="mt-5 max-w-md text-sm leading-relaxed text-gray-400">
              Audit physique en 3 tests, programmes calibrés sur mesure et coaching vocal en temps réel — dans un espace chiffré et strictement privé.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 max-w-md">
            <div className="flex items-start gap-3 rounded-2xl border border-white/[0.06] bg-white/[0.02] p-4">
              <Sparkles size={18} className="mt-0.5 shrink-0 text-red-500" aria-hidden="true" />
              <div>
                <p className="text-sm font-medium text-white">Coaching IA en streaming (&lt; 1s)</p>
                <p className="mt-0.5 text-xs text-gray-400">Réponses instantanées, dictée vocale et suivi de tes séances.</p>
              </div>
            </div>
            <div className="flex items-start gap-3 rounded-2xl border border-white/[0.06] bg-white/[0.02] p-4">
              <ShieldCheck size={18} className="mt-0.5 shrink-0 text-emerald-400" aria-hidden="true" />
              <div>
                <p className="text-sm font-medium text-white">Sécurité & Confidentialité natives</p>
                <p className="mt-0.5 text-xs text-gray-400">Sessions HttpOnly rotatives, Passkeys biométriques et isolation totale de tes données.</p>
              </div>
            </div>
          </div>
        </section>

        {/* Carte Auth droite */}
        <section className="mx-auto w-full max-w-md rounded-3xl border border-white/10 bg-white/[0.03] p-6 shadow-2xl backdrop-blur-2xl sm:p-8 lg:col-span-6">
          <div className="mb-6 flex flex-col items-center text-center lg:items-start lg:text-left">
            <div className="lg:hidden">
              <OlympicRings />
            </div>
            <p className="mt-3 text-[11px] font-semibold uppercase tracking-[0.22em] text-red-500 lg:mt-0">
              {mode === "verify_email"
                ? "Vérification d'e-mail"
                : mode === "forgot"
                  ? "Récupération de compte"
                  : mode === "magic"
                    ? "Connexion sans mot de passe"
                    : "Accès sécurisé"}
            </p>
            <h2 className="mt-1 text-3xl font-light italic text-white sm:text-4xl" style={DISPLAY_FONT}>
              {mode === "register"
                ? "Créer ton espace"
                : mode === "verify_email"
                  ? "Confirme ton e-mail"
                  : mode === "forgot"
                    ? "Mot de passe oublié"
                    : mode === "magic"
                      ? "Code de connexion"
                      : "Bon retour sur Olympia"}
            </h2>
          </div>

          {/* Onglets principaux Connexion / Inscription */}
          {mode === "login" || mode === "register" ? (
            <div className="mb-5 grid grid-cols-2 rounded-full border border-white/10 bg-black/30 p-1" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={mode === "login"}
                onClick={() => switchMode("login")}
                className={`rounded-full py-2 text-xs font-medium transition-colors ${
                  mode === "login" ? "bg-red-600 text-white" : "text-gray-400 hover:text-white"
                }`}
              >
                Connexion
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === "register"}
                onClick={() => switchMode("register")}
                className={`rounded-full py-2 text-xs font-medium transition-colors ${
                  mode === "register" ? "bg-red-600 text-white" : "text-gray-400 hover:text-white"
                }`}
              >
                Créer un compte
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => switchMode("login")}
              className="mb-5 flex items-center gap-1.5 text-xs text-gray-400 transition-colors hover:text-white"
            >
              <ArrowLeft size={14} aria-hidden="true" />
              Retour à la connexion
            </button>
          )}

          {/* Notifications & encart dev local */}
          {notice ? (
            <p className="mb-4 flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-950/30 px-3.5 py-2.5 text-xs text-emerald-300">
              <CheckCircle2 size={14} className="shrink-0" aria-hidden="true" />
              {notice}
            </p>
          ) : null}

          {devCodeHint ? (
            <div className="mb-4 rounded-xl border border-amber-500/30 bg-amber-950/25 px-3.5 py-2.5 text-xs text-amber-200">
              <strong>Mode Dev local (sans serveur mail) :</strong> ton code est{" "}
              <code className="rounded bg-black/50 px-1.5 py-0.5 font-mono text-sm font-bold text-white">
                {devCodeHint}
              </code>
            </div>
          ) : null}

          {error ? (
            <p
              role="alert"
              className="mb-4 rounded-xl border border-red-500/30 bg-red-900/20 px-3.5 py-2.5 text-xs text-red-300"
            >
              {error}
            </p>
          ) : null}

          {/* ================= MODE LOGIN / REGISTER ================= */}
          {mode === "login" || mode === "register" ? (
            <>
              <form className="flex flex-col gap-3.5" onSubmit={handleEmailPasswordSubmit} noValidate>
                {mode === "register" ? (
                  <div className="flex flex-col gap-1">
                    <label htmlFor="auth-nom" className="text-xs font-medium text-gray-300">
                      Nom
                    </label>
                    <div className="flex items-center gap-2.5 rounded-2xl border border-white/10 bg-white/[0.04] px-3.5 focus-within:border-white/25">
                      <User size={15} className="shrink-0 text-gray-400" aria-hidden="true" />
                      <input
                        id="auth-nom"
                        type="text"
                        autoComplete="name"
                        value={nom}
                        onChange={(e) => setNom(e.target.value)}
                        placeholder="Ton prénom ou pseudo"
                        className="min-h-11 w-full bg-transparent text-sm text-white placeholder:text-gray-500 focus:outline-none"
                      />
                    </div>
                  </div>
                ) : null}

                <div className="flex flex-col gap-1">
                  <label htmlFor="auth-email" className="text-xs font-medium text-gray-300">
                    E-mail
                  </label>
                  <div className="flex items-center gap-2.5 rounded-2xl border border-white/10 bg-white/[0.04] px-3.5 focus-within:border-white/25">
                    <Mail size={15} className="shrink-0 text-gray-400" aria-hidden="true" />
                    <input
                      id="auth-email"
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="athlete@exemple.com"
                      className="min-h-11 w-full bg-transparent text-sm text-white placeholder:text-gray-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between">
                    <label htmlFor="auth-password" className="text-xs font-medium text-gray-300">
                      Mot de passe
                    </label>
                    {mode === "login" ? (
                      <button
                        type="button"
                        onClick={() => switchMode("forgot")}
                        className="text-[11px] text-red-400 transition-colors hover:text-red-300"
                      >
                        Mot de passe oublié ?
                      </button>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-2.5 rounded-2xl border border-white/10 bg-white/[0.04] px-3.5 focus-within:border-white/25">
                    <Lock size={15} className="shrink-0 text-gray-400" aria-hidden="true" />
                    <input
                      id="auth-password"
                      type={showPassword ? "text" : "password"}
                      autoComplete={mode === "register" ? "new-password" : "current-password"}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={mode === "register" ? "Minimum 8 caractères" : "••••••••"}
                      className="min-h-11 w-full bg-transparent text-sm text-white placeholder:text-gray-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="shrink-0 text-gray-400 transition-colors hover:text-white"
                      aria-label={showPassword ? "Masquer le mot de passe" : "Afficher le mot de passe"}
                    >
                      {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>

                  {mode === "register" && password ? (
                    <div className="mt-1 flex items-center gap-2">
                      <div className="grid flex-1 grid-cols-4 gap-1">
                        {[1, 2, 3, 4].map((step) => (
                          <span
                            key={step}
                            className={`h-1 rounded-full transition-colors ${
                              strength.score >= step ? strength.color : "bg-white/10"
                            }`}
                          />
                        ))}
                      </div>
                      <span className="text-[11px] text-gray-400">{strength.label}</span>
                    </div>
                  ) : null}
                </div>

                {mode === "register" ? (
                  <div className="flex flex-col gap-1">
                    <label htmlFor="auth-confirm-password" className="text-xs font-medium text-gray-300">
                      Confirmer le mot de passe
                    </label>
                    <div className="flex items-center gap-2.5 rounded-2xl border border-white/10 bg-white/[0.04] px-3.5 focus-within:border-white/25">
                      <Lock size={15} className="shrink-0 text-gray-400" aria-hidden="true" />
                      <input
                        id="auth-confirm-password"
                        type={showPassword ? "text" : "password"}
                        autoComplete="new-password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Répète ton mot de passe"
                        className="min-h-11 w-full bg-transparent text-sm text-white placeholder:text-gray-500 focus:outline-none"
                      />
                    </div>
                  </div>
                ) : null}

                <label className="mt-0.5 flex cursor-pointer items-center gap-2 text-xs text-gray-400">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-white/20 bg-black/40 accent-red-600"
                  />
                  Rester connecté (30 jours)
                </label>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="mt-1 min-h-11 w-full rounded-full bg-red-600 px-6 text-sm font-medium text-white transition-colors hover:bg-red-500 disabled:opacity-50"
                >
                  {isSubmitting
                    ? "Vérification..."
                    : mode === "register"
                      ? "Créer mon compte"
                      : "Se connecter"}
                </button>
              </form>

              {/* Séparateur */}
              <div className="my-5 flex items-center gap-3 text-[11px] text-gray-500">
                <span className="h-px flex-1 bg-white/10" />
                <span>ou continuer avec</span>
                <span className="h-px flex-1 bg-white/10" />
              </div>

              {/* 3 méthodes alternatives actives : Google, Passkey, Code OTP E-mail */}
              <div className="flex flex-col gap-2.5">
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => handleOAuthStart("google")}
                  className="flex min-h-11 w-full items-center justify-center gap-2.5 rounded-2xl border border-white/10 bg-white/[0.04] px-3 text-xs font-medium text-gray-200 transition-colors hover:bg-white/[0.09] disabled:opacity-50"
                >
                  <GoogleIcon />
                  Continuer avec Google
                </button>

                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={handlePasskeyLogin}
                    className="flex min-h-11 items-center justify-center gap-2 rounded-2xl border border-white/10 bg-white/[0.04] px-3 text-xs font-medium text-gray-200 transition-colors hover:bg-white/[0.09] disabled:opacity-50"
                  >
                    <Fingerprint size={15} className="text-red-400" aria-hidden="true" />
                    Passkey
                  </button>

                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => switchMode("magic")}
                    className="flex min-h-11 items-center justify-center gap-2 rounded-2xl border border-white/10 bg-white/[0.04] px-3 text-xs font-medium text-gray-200 transition-colors hover:bg-white/[0.09] disabled:opacity-50"
                  >
                    <KeyRound size={15} className="text-red-400" aria-hidden="true" />
                    Code e-mail
                  </button>
                </div>
              </div>
            </>
          ) : null}

          {/* ================= MODE VERIFY EMAIL ================= */}
          {mode === "verify_email" ? (
            <form className="flex flex-col gap-4" onSubmit={handleVerifyEmail}>
              <p className="text-xs leading-relaxed text-gray-400">
                Entre le code à 6 chiffres envoyé à <strong className="text-white">{email}</strong>.
              </p>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                placeholder="000000"
                aria-label="Code de vérification à 6 chiffres"
                className="min-h-12 w-full rounded-2xl border border-white/15 bg-black/40 text-center font-mono text-2xl tracking-[0.4em] text-white placeholder:text-gray-600 focus:border-red-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={isSubmitting || otpCode.length !== 6}
                className="min-h-11 w-full rounded-full bg-red-600 text-sm font-medium text-white transition-colors hover:bg-red-500 disabled:opacity-50"
              >
                {isSubmitting ? "Validation..." : "Valider mon e-mail"}
              </button>
              <div className="flex items-center justify-between text-xs">
                <button
                  type="button"
                  disabled={cooldown > 0 || isSubmitting}
                  onClick={handleResendVerification}
                  className="text-gray-400 transition-colors hover:text-white disabled:opacity-50"
                >
                  {cooldown > 0 ? `Renvoyer dans ${cooldown}s` : "Renvoyer le code"}
                </button>
                <span className="text-[11px] text-gray-500">
                  Vérification obligatoire pour activer ton compte
                </span>
              </div>
            </form>
          ) : null}

          {/* ================= MODE MAGIC LINK / PASSWORDLESS ================= */}
          {mode === "magic" ? (
            <form
              className="flex flex-col gap-4"
              onSubmit={otpRequested ? handleMagicVerify : handleMagicRequest}
            >
              <div className="flex flex-col gap-1">
                <label htmlFor="magic-email" className="text-xs font-medium text-gray-300">
                  E-mail
                </label>
                <div className="flex items-center gap-2.5 rounded-2xl border border-white/10 bg-white/[0.04] px-3.5 focus-within:border-white/25">
                  <Mail size={15} className="shrink-0 text-gray-400" aria-hidden="true" />
                  <input
                    id="magic-email"
                    type="email"
                    value={email}
                    disabled={otpRequested}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="athlete@exemple.com"
                    className="min-h-11 w-full bg-transparent text-sm text-white placeholder:text-gray-500 focus:outline-none disabled:opacity-60"
                  />
                </div>
              </div>

              {otpRequested ? (
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  placeholder="000000"
                  aria-label="Code de connexion à 6 chiffres"
                  className="min-h-12 w-full rounded-2xl border border-white/15 bg-black/40 text-center font-mono text-2xl tracking-[0.4em] text-white placeholder:text-gray-600 focus:border-red-500 focus:outline-none"
                />
              ) : null}

              <button
                type="submit"
                disabled={isSubmitting}
                className="min-h-11 w-full rounded-full bg-red-600 text-sm font-medium text-white transition-colors hover:bg-red-500 disabled:opacity-50"
              >
                {isSubmitting
                  ? "Traitement..."
                  : otpRequested
                    ? "Se connecter avec ce code"
                    : "Recevoir mon code par e-mail"}
              </button>
            </form>
          ) : null}

          {/* ================= MODE FORGOT PASSWORD ================= */}
          {mode === "forgot" ? (
            <form
              className="flex flex-col gap-4"
              onSubmit={otpRequested ? handleResetPassword : handleForgotRequest}
            >
              <div className="flex flex-col gap-1">
                <label htmlFor="forgot-email" className="text-xs font-medium text-gray-300">
                  E-mail du compte
                </label>
                <div className="flex items-center gap-2.5 rounded-2xl border border-white/10 bg-white/[0.04] px-3.5 focus-within:border-white/25">
                  <Mail size={15} className="shrink-0 text-gray-400" aria-hidden="true" />
                  <input
                    id="forgot-email"
                    type="email"
                    value={email}
                    disabled={otpRequested}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="athlete@exemple.com"
                    className="min-h-11 w-full bg-transparent text-sm text-white placeholder:text-gray-500 focus:outline-none disabled:opacity-60"
                  />
                </div>
              </div>

              {otpRequested ? (
                <>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    placeholder="Code à 6 chiffres"
                    aria-label="Code de réinitialisation"
                    className="min-h-11 w-full rounded-2xl border border-white/15 bg-black/40 text-center font-mono text-xl tracking-[0.35em] text-white placeholder:text-gray-600 focus:border-red-500 focus:outline-none"
                  />
                  <div className="flex items-center gap-2.5 rounded-2xl border border-white/10 bg-white/[0.04] px-3.5 focus-within:border-white/25">
                    <Lock size={15} className="shrink-0 text-gray-400" aria-hidden="true" />
                    <input
                      type={showPassword ? "text" : "password"}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Nouveau mot de passe (8+ car.)"
                      className="min-h-11 w-full bg-transparent text-sm text-white placeholder:text-gray-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="shrink-0 text-gray-400 hover:text-white"
                    >
                      {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                </>
              ) : null}

              <button
                type="submit"
                disabled={isSubmitting}
                className="min-h-11 w-full rounded-full bg-red-600 text-sm font-medium text-white transition-colors hover:bg-red-500 disabled:opacity-50"
              >
                {isSubmitting
                  ? "Traitement..."
                  : otpRequested
                    ? "Réinitialiser mon mot de passe"
                    : "Envoyer le code de récupération"}
              </button>
            </form>
          ) : null}
        </section>
      </div>
    </div>
  );
}

export default AuthView;
