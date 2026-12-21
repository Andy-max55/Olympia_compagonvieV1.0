import { useState } from "react";
import { Lock, Mail, User } from "lucide-react";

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

function AuthView({ apiBaseUrl, onAuthenticated }) {
  const [mode, setMode] = useState("login");
  const [nom, setNom] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const isRegister = mode === "register";

  function switchMode(nextMode) {
    setMode(nextMode);
    setError("");
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setError("Merci de remplir ton e-mail et ton mot de passe.");
      return;
    }
    if (isRegister) {
      if (!nom.trim()) {
        setError("Merci d'indiquer ton nom.");
        return;
      }
      if (password.length < 8) {
        setError("Le mot de passe doit contenir au moins 8 caractères.");
        return;
      }
    }

    setIsSubmitting(true);
    try {
      const endpoint = isRegister ? "/api/auth/register" : "/api/auth/login";
      const payload = isRegister
        ? { nom: nom.trim(), email: trimmedEmail, password }
        : { email: trimmedEmail, password };

      const response = await fetch(`${apiBaseUrl}${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        const detail =
          typeof data?.detail === "string" && data.detail.trim()
            ? data.detail
            : isRegister
              ? "Impossible de créer le compte."
              : "Identifiants invalides.";
        throw new Error(detail);
      }
      if (!data?.access_token || !data?.user) {
        throw new Error("Réponse d'authentification invalide.");
      }
      onAuthenticated({ token: data.access_token, user: data.user });
    } catch (cause) {
      setError(cause instanceof Error && cause.message ? cause.message : "Erreur réseau.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div
      className="relative flex min-h-dvh w-full items-center justify-center overflow-hidden bg-[#0a0a0a] px-4 py-10 text-white"
      style={UI_FONT}
    >
      <div
        className="pointer-events-none absolute left-[-8rem] top-1/4 z-0 h-[28rem] w-[28rem] rounded-full bg-cyan-900/15 blur-[120px]"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute right-[-6rem] bottom-1/4 z-0 h-[32rem] w-[32rem] rounded-full bg-red-900/20 blur-[120px]"
        aria-hidden="true"
      />

      <section className="relative z-10 w-full max-w-md rounded-3xl border border-white/10 bg-white/[0.03] p-6 shadow-2xl backdrop-blur-xl sm:p-8">
        <div className="mb-6 flex flex-col items-center text-center">
          <OlympicRings />
          <p className="mt-4 text-xs font-semibold uppercase tracking-[0.22em] text-red-500">
            Accès sécurisé
          </p>
          <h1 className="mt-1 text-4xl font-light italic text-white sm:text-5xl" style={DISPLAY_FONT}>
            Olympia
          </h1>
          <p className="mt-2 text-sm text-gray-400">
            {isRegister
              ? "Crée ton espace personnel isolé pour démarrer ton suivi."
              : "Connecte-toi pour retrouver ton coach et tes données."}
          </p>
        </div>

        <div className="mb-6 grid grid-cols-2 rounded-full border border-white/10 bg-white/[0.03] p-1" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={!isRegister}
            onClick={() => switchMode("login")}
            className={`rounded-full py-2 text-sm font-medium transition-colors ${
              !isRegister ? "bg-red-600 text-white" : "text-gray-400 hover:text-white"
            }`}
          >
            Connexion
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={isRegister}
            onClick={() => switchMode("register")}
            className={`rounded-full py-2 text-sm font-medium transition-colors ${
              isRegister ? "bg-red-600 text-white" : "text-gray-400 hover:text-white"
            }`}
          >
            Créer un compte
          </button>
        </div>

        <form className="flex flex-col gap-4" onSubmit={handleSubmit} noValidate>
          {isRegister ? (
            <div className="flex flex-col gap-1.5">
              <label htmlFor="auth-nom" className="text-xs font-medium text-gray-300">
                Nom
              </label>
              <div className="flex items-center gap-2.5 rounded-2xl border border-white/10 bg-white/[0.04] px-3.5 focus-within:border-white/25">
                <User size={16} className="shrink-0 text-gray-400" aria-hidden="true" />
                <input
                  id="auth-nom"
                  name="nom"
                  type="text"
                  autoComplete="name"
                  value={nom}
                  onChange={(event) => setNom(event.target.value)}
                  placeholder="Ton prénom ou pseudo"
                  className="min-h-11 w-full bg-transparent text-sm text-white placeholder:text-gray-500 focus:outline-none"
                />
              </div>
            </div>
          ) : null}

          <div className="flex flex-col gap-1.5">
            <label htmlFor="auth-email" className="text-xs font-medium text-gray-300">
              E-mail
            </label>
            <div className="flex items-center gap-2.5 rounded-2xl border border-white/10 bg-white/[0.04] px-3.5 focus-within:border-white/25">
              <Mail size={16} className="shrink-0 text-gray-400" aria-hidden="true" />
              <input
                id="auth-email"
                name="email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="athlete@exemple.com"
                className="min-h-11 w-full bg-transparent text-sm text-white placeholder:text-gray-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="auth-password" className="text-xs font-medium text-gray-300">
              Mot de passe
            </label>
            <div className="flex items-center gap-2.5 rounded-2xl border border-white/10 bg-white/[0.04] px-3.5 focus-within:border-white/25">
              <Lock size={16} className="shrink-0 text-gray-400" aria-hidden="true" />
              <input
                id="auth-password"
                name="password"
                type="password"
                autoComplete={isRegister ? "new-password" : "current-password"}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder={isRegister ? "Minimum 8 caractères" : "••••••••"}
                className="min-h-11 w-full bg-transparent text-sm text-white placeholder:text-gray-500 focus:outline-none"
              />
            </div>
          </div>

          {error ? (
            <p
              role="alert"
              className="rounded-xl border border-red-500/30 bg-red-900/20 px-3.5 py-2.5 text-xs text-red-300"
            >
              {error}
            </p>
          ) : null}

          <button
            type="submit"
            disabled={isSubmitting}
            className="mt-2 min-h-12 w-full rounded-full bg-red-600 px-6 text-sm font-medium text-white transition-colors hover:bg-red-500 disabled:opacity-50"
          >
            {isSubmitting
              ? "Vérification..."
              : isRegister
                ? "Créer mon compte"
                : "Se connecter"}
          </button>
        </form>
      </section>
    </div>
  );
}

export default AuthView;
