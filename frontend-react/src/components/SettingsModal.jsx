import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Brain,
  Check,
  CheckCircle2,
  Database,
  Download,
  Dumbbell,
  Fingerprint,
  Lock,
  LogOut,
  Palette,
  Search,
  Shield,
  Sliders,
  Sparkles,
  Trash2,
  User,
  X,
} from "lucide-react";
import { createPasskeyCredential, isWebAuthnSupported } from "../utils/webauthn.js";

const TABS = [
  {
    id: "general",
    label: "Général",
    group: "Paramètres",
    icon: Sliders,
    keywords: "general mode interface envoi clavier entree ctrl unites kg lbs micro voix",
  },
  {
    id: "profile",
    label: "Profil athlète",
    group: "Paramètres",
    icon: User,
    keywords: "profil nom sport objectif niveau materiel equipement athlete",
  },
  {
    id: "appearance",
    label: "Apparence",
    group: "Paramètres",
    icon: Palette,
    keywords: "apparence theme sombre clair systeme dark light fond wallpaper motif performance musculation recuperation uni verre glass halos lumiere densite horodatage heure",
  },
  {
    id: "coach",
    label: "Coach IA & Mémoire",
    group: "Paramètres",
    icon: Brain,
    keywords: "coach ia ton style direct exigeant bienveillant memoire details",
  },
  {
    id: "security",
    label: "Sécurité & Connexion",
    group: "Compte",
    icon: Shield,
    keywords: "securite mot de passe email verifier otp passkey face id touch id windows hello google apple sessions",
  },
  {
    id: "privacy",
    label: "Données & RGPD",
    group: "Compte",
    icon: Database,
    keywords: "donnees export json confidentialite supprimer compte rgpd danger",
  },
];

function getInitials(name) {
  const parts = String(name || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "OL";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function GlassSwitch({ checked, onChange, label }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border p-0.5 transition-all duration-200 ${
        checked
          ? "border-red-400/50 bg-red-600 shadow-[0_0_14px_rgba(239,68,68,0.45)]"
          : "border-white/15 bg-white/10"
      }`}
    >
      <span
        className={`block h-[18px] w-[18px] rounded-full bg-white shadow-sm transition-transform duration-200 ${
          checked ? "translate-x-[20px]" : "translate-x-0"
        }`}
      />
    </button>
  );
}

function SegmentedControl({ options, value, onChange, fullWidth = false }) {
  return (
    <div
      className={`${
        fullWidth ? "flex w-full" : "inline-flex shrink-0"
      } rounded-full border border-white/10 bg-black/45 p-0.5 backdrop-blur-md`}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            onClick={() => onChange(opt.value)}
            className={`${
              fullWidth ? "flex-1" : ""
            } whitespace-nowrap rounded-full px-3 py-1 text-xs font-medium transition-all ${
              active
                ? "bg-white/15 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]"
                : "text-gray-400 hover:text-gray-200"
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

function SettingsModal({
  isOpen,
  initialTab = "general",
  apiBaseUrl,
  token,
  user,
  uiSettings,
  onUiSettingsChange,
  onClose,
  onUserUpdated,
  onLoggedOut,
}) {
  const [activeTab, setActiveTab] = useState(initialTab);
  const [searchQuery, setSearchQuery] = useState("");

  // Champs Profil & Coach synchronisés avec SQLite (PATCH /api/auth/me)
  const [nom, setNom] = useState(user?.nom || "");
  const [sport, setSport] = useState(user?.preferences?.sport || "");
  const [objectif, setObjectif] = useState(user?.preferences?.objectif || "");
  const [niveau, setNiveau] = useState(user?.preferences?.niveau || "Intermédiaire");
  const [materiel, setMateriel] = useState(user?.preferences?.materiel || "");
  const [units, setUnits] = useState(user?.preferences?.unites || "metric");
  const [coachTone, setCoachTone] = useState(user?.preferences?.ton_coach || "equilibre");
  const [coachDepth, setCoachDepth] = useState(user?.preferences?.detail_reponses || "equilibre");

  // Sécurité : email, mot de passe, passkeys, suppression RGPD
  const [verifyCode, setVerifyCode] = useState("");
  const [devCodeHint, setDevCodeHint] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [passkeys, setPasskeys] = useState([]);
  const [passkeyLabel, setPasskeyLabel] = useState("Mon appareil");
  const [deleteConfirm, setDeleteConfirm] = useState("");

  const [savedToast, setSavedToast] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [isBusy, setIsBusy] = useState(false);

  const loadPasskeys = useCallback(async () => {
    if (!token) return;
    try {
      const res = await fetch(`${apiBaseUrl}/api/auth/passkeys`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setPasskeys(Array.isArray(data) ? data : []);
      }
    } catch {
      // ignore
    }
  }, [apiBaseUrl, token]);

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab || "general");
      setSearchQuery("");
      setNom(user?.nom || "");
      setSport(user?.preferences?.sport || "");
      setObjectif(user?.preferences?.objectif || "");
      setNiveau(user?.preferences?.niveau || "Intermédiaire");
      setMateriel(user?.preferences?.materiel || "");
      setUnits(user?.preferences?.unites || "metric");
      setCoachTone(user?.preferences?.ton_coach || "equilibre");
      setCoachDepth(user?.preferences?.detail_reponses || "equilibre");
      setDeleteConfirm("");
      setErrorMsg("");
      setSavedToast("");
      loadPasskeys();
    }
  }, [isOpen, initialTab, user, loadPasskeys]);

  const filteredTabs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return TABS;
    return TABS.filter(
      (tab) => tab.label.toLowerCase().includes(q) || tab.keywords.includes(q),
    );
  }, [searchQuery]);

  useEffect(() => {
    if (filteredTabs.length > 0 && !filteredTabs.some((t) => t.id === activeTab)) {
      setActiveTab(filteredTabs[0].id);
    }
  }, [filteredTabs, activeTab]);

  if (!isOpen || !user) {
    return null;
  }

  function showSaved(message = "Enregistré") {
    setErrorMsg("");
    setSavedToast(message);
    window.setTimeout(() => {
      setSavedToast((curr) => (curr === message ? "" : curr));
    }, 2600);
  }

  async function persistPreferences(partialPrefs, customNom = null, toastText = "Préférences enregistrées") {
    setIsBusy(true);
    setErrorMsg("");
    try {
      const merged = { ...(user.preferences || {}), ...partialPrefs };
      Object.keys(merged).forEach((k) => {
        if (merged[k] === "" || merged[k] === null || merged[k] === undefined) {
          delete merged[k];
        }
      });
      const payload = { preferences: merged };
      if (customNom !== null && customNom.trim()) {
        payload.nom = customNom.trim();
      }
      const res = await fetch(`${apiBaseUrl}/api/auth/me`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.detail || "Impossible d'enregistrer.");
      }
      onUserUpdated(data);
      showSaved(toastText);
    } catch (cause) {
      setErrorMsg(cause instanceof Error ? cause.message : "Erreur réseau.");
    } finally {
      setIsBusy(false);
    }
  }

  async function handleSaveProfile(event) {
    event.preventDefault();
    await persistPreferences(
      {
        sport: sport.trim(),
        objectif: objectif.trim(),
        niveau,
        materiel: materiel.trim(),
      },
      nom,
      "Profil athlète mis à jour",
    );
  }

  async function handleSendVerifyCode() {
    setIsBusy(true);
    setErrorMsg("");
    try {
      const res = await fetch(`${apiBaseUrl}/api/auth/resend-verification`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: user.email }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.detail || "Envoi impossible.");
      setDevCodeHint(data?.dev_code || "");
      showSaved("Code de vérification envoyé");
    } catch (cause) {
      setErrorMsg(cause instanceof Error ? cause.message : "Erreur réseau.");
    } finally {
      setIsBusy(false);
    }
  }

  async function handleConfirmEmail(event) {
    event.preventDefault();
    setIsBusy(true);
    setErrorMsg("");
    try {
      const res = await fetch(`${apiBaseUrl}/api/auth/verify-email`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: user.email, code: verifyCode.trim() }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.detail || "Code invalide ou expiré.");
      onUserUpdated(data);
      setVerifyCode("");
      setDevCodeHint("");
      showSaved("Adresse e-mail vérifiée");
    } catch (cause) {
      setErrorMsg(cause instanceof Error ? cause.message : "Erreur réseau.");
    } finally {
      setIsBusy(false);
    }
  }

  async function handleChangePassword(event) {
    event.preventDefault();
    if (newPassword.length < 8) {
      setErrorMsg("Le mot de passe doit contenir au moins 8 caractères.");
      return;
    }
    setIsBusy(true);
    setErrorMsg("");
    try {
      const res = await fetch(`${apiBaseUrl}/api/auth/change-password`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          current_password: user.has_password ? currentPassword : null,
          new_password: newPassword,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.detail || "Modification impossible.");
      setCurrentPassword("");
      setNewPassword("");
      showSaved("Mot de passe mis à jour");
    } catch (cause) {
      setErrorMsg(cause instanceof Error ? cause.message : "Erreur réseau.");
    } finally {
      setIsBusy(false);
    }
  }

  async function handleAddPasskey() {
    if (!isWebAuthnSupported()) {
      setErrorMsg("Ton navigateur ne supporte pas les Passkeys (WebAuthn).");
      return;
    }
    setIsBusy(true);
    setErrorMsg("");
    try {
      const optRes = await fetch(`${apiBaseUrl}/api/auth/passkeys/register/options`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      const optData = await optRes.json().catch(() => null);
      if (!optRes.ok) throw new Error(optData?.detail || "Impossible de créer la Passkey.");

      const credential = await createPasskeyCredential(optData.options);
      const verRes = await fetch(`${apiBaseUrl}/api/auth/passkeys/register/verify`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          challenge_token: optData.challenge_token,
          credential,
          label: passkeyLabel.trim() || "Mon appareil",
        }),
      });
      const verData = await verRes.json().catch(() => null);
      if (!verRes.ok) throw new Error(verData?.detail || "Validation Passkey refusée.");
      await loadPasskeys();
      showSaved("Passkey biométrique ajoutée");
    } catch (cause) {
      setErrorMsg(cause instanceof Error ? cause.message : "Ajout Passkey annulé.");
    } finally {
      setIsBusy(false);
    }
  }

  async function handleDeletePasskey(id) {
    setIsBusy(true);
    try {
      const res = await fetch(`${apiBaseUrl}/api/auth/passkeys/${id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok || res.status === 204) {
        setPasskeys((curr) => curr.filter((p) => p.id !== id));
        showSaved("Passkey supprimée");
      }
    } finally {
      setIsBusy(false);
    }
  }

  async function handleLogoutAll() {
    setIsBusy(true);
    try {
      await fetch(`${apiBaseUrl}/api/auth/logout-all`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        credentials: "include",
      });
      onLoggedOut();
    } finally {
      setIsBusy(false);
    }
  }

  async function handleExportMyData() {
    setIsBusy(true);
    setErrorMsg("");
    try {
      const [meRes, convRes, progRes] = await Promise.all([
        fetch(`${apiBaseUrl}/api/auth/me`, { headers: { Authorization: `Bearer ${token}` } }),
        fetch(`${apiBaseUrl}/api/conversations`, { headers: { Authorization: `Bearer ${token}` } }),
        fetch(`${apiBaseUrl}/api/programs`, { headers: { Authorization: `Bearer ${token}` } }),
      ]);
      const exportPayload = {
        exported_at: new Date().toISOString(),
        profile: meRes.ok ? await meRes.json() : user,
        conversations: convRes.ok ? await convRes.json() : [],
        programs: progRes.ok ? await progRes.json() : [],
      };
      const blob = new Blob([JSON.stringify(exportPayload, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `olympia-export-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showSaved("Export JSON téléchargé");
    } catch {
      setErrorMsg("Impossible de générer l'export.");
    } finally {
      setIsBusy(false);
    }
  }

  async function handleDeleteAccount(event) {
    event.preventDefault();
    if (deleteConfirm.trim() !== "SUPPRIMER") {
      setErrorMsg('Tape exactement "SUPPRIMER" pour confirmer.');
      return;
    }
    setIsBusy(true);
    try {
      const res = await fetch(`${apiBaseUrl}/api/auth/me`, {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        credentials: "include",
        body: JSON.stringify({ confirmation: "SUPPRIMER" }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new Error(data?.detail || "Suppression impossible.");
      }
      onLoggedOut();
    } catch (cause) {
      setErrorMsg(cause instanceof Error ? cause.message : "Erreur réseau.");
    } finally {
      setIsBusy(false);
    }
  }

  const paramTabs = filteredTabs.filter((t) => t.group === "Paramètres");
  const accountTabs = filteredTabs.filter((t) => t.group === "Compte");

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-3 backdrop-blur-md sm:p-6"
      onClick={onClose}
      role="presentation"
    >
      {/* Fenêtre principale Apple Liquid Glass inspirée d'Antigravity */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Paramètres Olympia"
        onClick={(event) => event.stopPropagation()}
        className="relative flex h-[min(86dvh,740px)] w-full max-w-5xl flex-col overflow-hidden rounded-[28px] border border-white/[0.12] bg-[#0c0d11]/88 text-white shadow-[0_32px_100px_rgba(0,0,0,0.85),inset_0_1px_0_rgba(255,255,255,0.14)] backdrop-blur-3xl md:flex-row"
      >
        {/* Reflet lumineux Apple Glass subtil */}
        <div
          className="pointer-events-none absolute -top-24 left-1/3 h-48 w-96 rounded-full bg-red-600/12 blur-[90px]"
          aria-hidden="true"
        />

        {/* ==================== COLONNE GAUCHE (SIDEBAR PARAMÈTRES) ==================== */}
        <aside className="flex shrink-0 flex-col justify-between border-b border-white/[0.08] bg-white/[0.025] p-3.5 md:w-64 md:border-b-0 md:border-r md:p-4">
          <div className="flex flex-col gap-4">
            {/* Barre de recherche pill */}
            <div className="flex items-center gap-2 rounded-full border border-white/10 bg-black/40 px-3.5 py-2 shadow-[inset_0_1px_2px_rgba(0,0,0,0.5)] focus-within:border-white/25">
              <Search size={14} className="shrink-0 text-gray-500" aria-hidden="true" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Rechercher…"
                aria-label="Rechercher un paramètre"
                className="w-full min-w-0 bg-transparent text-xs text-white placeholder:text-gray-500 focus:outline-none"
              />
              {searchQuery ? (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="text-gray-500 hover:text-white"
                  aria-label="Effacer"
                >
                  <X size={12} />
                </button>
              ) : null}
            </div>

            {/* Navigation onglets (scroll horizontal sur mobile, vertical sur desktop) */}
            <nav className="flex gap-1 overflow-x-auto pb-1 md:flex-col md:overflow-visible md:pb-0">
              {paramTabs.length > 0 ? (
                <div className="flex gap-1 md:flex-col">
                  <p className="hidden px-2.5 pb-1 pt-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-gray-500 md:block">
                    Paramètres
                  </p>
                  {paramTabs.map((tab) => {
                    const Icon = tab.icon;
                    const active = activeTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setActiveTab(tab.id)}
                        className={`flex shrink-0 items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium transition-all ${
                          active
                            ? "bg-white/[0.11] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.16)]"
                            : "text-gray-400 hover:bg-white/[0.05] hover:text-gray-200"
                        }`}
                      >
                        <Icon
                          size={15}
                          strokeWidth={1.75}
                          className={active ? "text-red-400" : "text-gray-500"}
                          aria-hidden="true"
                        />
                        {tab.label}
                      </button>
                    );
                  })}
                </div>
              ) : null}

              {accountTabs.length > 0 ? (
                <div className="flex gap-1 md:mt-3 md:flex-col">
                  <p className="hidden px-2.5 pb-1 pt-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-gray-500 md:block">
                    Compte
                  </p>
                  {accountTabs.map((tab) => {
                    const Icon = tab.icon;
                    const active = activeTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setActiveTab(tab.id)}
                        className={`flex shrink-0 items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium transition-all ${
                          active
                            ? "bg-white/[0.11] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.16)]"
                            : "text-gray-400 hover:bg-white/[0.05] hover:text-gray-200"
                        }`}
                      >
                        <Icon
                          size={15}
                          strokeWidth={1.75}
                          className={active ? "text-red-400" : "text-gray-500"}
                          aria-hidden="true"
                        />
                        {tab.label}
                        {tab.id === "security" && !user.email_verified ? (
                          <span className="ml-auto h-2 w-2 rounded-full bg-amber-400" aria-label="E-mail non vérifié" />
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </nav>
          </div>

          {/* Carte utilisateur en bas (comme Antigravity) */}
          <div className="mt-3 hidden items-center justify-between gap-2 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-2.5 md:flex">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-red-500 to-red-700 text-xs font-semibold text-white shadow-inner">
                {getInitials(user.nom)}
              </span>
              <div className="min-w-0">
                <p className="truncate text-xs font-medium text-white">{user.nom}</p>
                <p className="truncate text-[10px] text-gray-500">{user.email}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={onLoggedOut}
              title="Se déconnecter"
              aria-label="Se déconnecter"
              className="rounded-lg p-1.5 text-gray-400 transition-colors hover:bg-red-500/15 hover:text-red-400"
            >
              <LogOut size={15} />
            </button>
          </div>
        </aside>

        {/* ==================== COLONNE DROITE (CONTENU) ==================== */}
        <div className="relative flex min-h-0 flex-1 flex-col">
          {/* Barre supérieure avec toast + bouton fermer */}
          <div className="flex shrink-0 items-center justify-between border-b border-white/[0.06] px-6 py-4">
            <div className="flex items-center gap-3">
              <h2 className="text-base font-semibold tracking-tight text-white">
                {TABS.find((t) => t.id === activeTab)?.label || "Paramètres"}
              </h2>
              {savedToast ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
                  <Check size={12} />
                  {savedToast}
                </span>
              ) : null}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onLoggedOut}
                className="flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-gray-300 hover:bg-red-500/15 hover:text-red-300 md:hidden"
              >
                <LogOut size={13} />
                Déconnexion
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="Fermer les paramètres"
                className="rounded-full border border-white/10 bg-white/[0.04] p-1.5 text-gray-400 transition-colors hover:bg-white/10 hover:text-white"
              >
                <X size={16} />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto px-6 py-6">
            {errorMsg ? (
              <p role="alert" className="mb-5 rounded-2xl border border-red-500/30 bg-red-950/30 px-4 py-3 text-xs text-red-300">
                {errorMsg}
              </p>
            ) : null}

            {/* -------------------- ONGLET GÉNÉRAL -------------------- */}
            {activeTab === "general" ? (
              <div className="flex flex-col gap-6">
                <section>
                  <h3 className="mb-3 text-xs font-semibold uppercase tracking-[0.16em] text-gray-400">
                    Mode d'expérience Olympia
                  </h3>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {[
                      {
                        id: "balanced",
                        icon: Sparkles,
                        title: "Compagnon Essentiel",
                        desc: "Interface épurée, explications pédagogiques et rythme progressif au quotidien.",
                      },
                      {
                        id: "pro",
                        icon: Dumbbell,
                        title: "Performance & Pro",
                        desc: "Vocabulaire biomécanique précis, métriques avancées et suivi intensif.",
                      },
                    ].map((card) => {
                      const Icon = card.icon;
                      const selected = uiSettings.experienceMode === card.id;
                      return (
                        <button
                          key={card.id}
                          type="button"
                          onClick={() => {
                            onUiSettingsChange({ experienceMode: card.id });
                            persistPreferences({ mode_experience: card.id }, null, "Mode mis à jour");
                          }}
                          className={`flex flex-col rounded-2xl border p-4 text-left transition-all ${
                            selected
                              ? "border-red-500/50 bg-red-500/[0.08] shadow-[0_0_24px_rgba(239,68,68,0.14),inset_0_1px_0_rgba(255,255,255,0.12)]"
                              : "border-white/[0.08] bg-white/[0.025] hover:border-white/15 hover:bg-white/[0.05]"
                          }`}
                        >
                          <Icon
                            size={18}
                            className={selected ? "text-red-400" : "text-gray-400"}
                            aria-hidden="true"
                          />
                          <p className="mt-2.5 text-sm font-semibold text-white">{card.title}</p>
                          <p className="mt-1 text-xs leading-relaxed text-gray-400">{card.desc}</p>
                        </button>
                      );
                    })}
                  </div>
                </section>

                <section>
                  <h3 className="mb-3 text-xs font-semibold uppercase tracking-[0.16em] text-gray-400">
                    Saisie & Unités
                  </h3>
                  <div className="divide-y divide-white/[0.06] rounded-2xl border border-white/[0.08] bg-white/[0.025]">
                    <div className="flex items-center justify-between gap-4 px-4 py-3.5">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-white">Raccourci d'envoi</p>
                        <p className="text-xs text-gray-400">
                          Choisis quelle touche envoie ton message dans le chat.
                        </p>
                      </div>
                      <SegmentedControl
                        value={uiSettings.sendKey}
                        onChange={(val) => {
                          onUiSettingsChange({ sendKey: val });
                          showSaved("Raccourci enregistré");
                        }}
                        options={[
                          { value: "enter", label: "Entrée" },
                          { value: "ctrl+enter", label: "Ctrl+Entrée" },
                        ]}
                      />
                    </div>

                    <div className="flex items-center justify-between gap-4 px-4 py-3.5">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-white">Système d'unités</p>
                        <p className="text-xs text-gray-400">
                          Utilisé par Olympia dans tes séances et charges conseillées.
                        </p>
                      </div>
                      <SegmentedControl
                        value={units}
                        onChange={(val) => {
                          setUnits(val);
                          persistPreferences({ unites: val }, null, "Unités enregistrées");
                        }}
                        options={[
                          { value: "metric", label: "kg / km" },
                          { value: "imperial", label: "lbs / mi" },
                        ]}
                      />
                    </div>

                    <div className="flex items-center justify-between gap-4 px-4 py-3.5">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-white">Réponses rapides aux questions</p>
                        <p className="text-xs text-gray-400">
                          Génère des champs dédiés quand Olympia te pose des questions de diagnostic.
                        </p>
                      </div>
                      <GlassSwitch
                        label="Réponses rapides aux questions"
                        checked={uiSettings.smartReplies}
                        onChange={(val) => {
                          onUiSettingsChange({ smartReplies: val });
                          showSaved("Préférence enregistrée");
                        }}
                      />
                    </div>
                  </div>
                </section>
              </div>
            ) : null}

            {/* -------------------- ONGLET PROFIL ATHLÈTE -------------------- */}
            {activeTab === "profile" ? (
              <form className="flex flex-col gap-5" onSubmit={handleSaveProfile}>
                <p className="text-xs leading-relaxed text-gray-400">
                  Ces informations calibrent automatiquement les conseils du coach IA et les 3 tests de tes nouveaux programmes (stockées sur ton compte uniquement).
                </p>

                <div className="grid grid-cols-1 gap-4 rounded-2xl border border-white/[0.08] bg-white/[0.025] p-5 sm:grid-cols-2">
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="set-nom" className="text-xs font-medium text-gray-300">
                      Prénom / Pseudo
                    </label>
                    <input
                      id="set-nom"
                      type="text"
                      maxLength={120}
                      value={nom}
                      onChange={(e) => setNom(e.target.value)}
                      className="min-h-10 rounded-xl border border-white/10 bg-black/40 px-3.5 text-sm text-white focus:border-white/25 focus:outline-none"
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="set-sport" className="text-xs font-medium text-gray-300">
                      Sport principal
                    </label>
                    <input
                      id="set-sport"
                      type="text"
                      maxLength={80}
                      value={sport}
                      onChange={(e) => setSport(e.target.value)}
                      placeholder="Ex : Basket, Musculation"
                      className="min-h-10 rounded-xl border border-white/10 bg-black/40 px-3.5 text-sm text-white placeholder:text-gray-500 focus:border-white/25 focus:outline-none"
                    />
                  </div>

                  <div className="flex flex-col gap-1.5 sm:col-span-2">
                    <label htmlFor="set-objectif" className="text-xs font-medium text-gray-300">
                      Objectif actuel
                    </label>
                    <input
                      id="set-objectif"
                      type="text"
                      maxLength={180}
                      value={objectif}
                      onChange={(e) => setObjectif(e.target.value)}
                      placeholder="Ex : Perdre 10 kg, augmenter ma détente verticale"
                      className="min-h-10 rounded-xl border border-white/10 bg-black/40 px-3.5 text-sm text-white placeholder:text-gray-500 focus:border-white/25 focus:outline-none"
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label className="text-xs font-medium text-gray-300">Niveau sportif</label>
                    <SegmentedControl
                      fullWidth
                      value={niveau}
                      onChange={setNiveau}
                      options={[
                        { value: "Débutant", label: "Débutant" },
                        { value: "Intermédiaire", label: "Interm." },
                        { value: "Avancé", label: "Avancé" },
                      ]}
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="set-materiel" className="text-xs font-medium text-gray-300">
                      Matériel habituel
                    </label>
                    <input
                      id="set-materiel"
                      type="text"
                      maxLength={120}
                      value={materiel}
                      onChange={(e) => setMateriel(e.target.value)}
                      placeholder="Ex : Salle, Haltères, Maison"
                      className="min-h-10 rounded-xl border border-white/10 bg-black/40 px-3.5 text-sm text-white placeholder:text-gray-500 focus:border-white/25 focus:outline-none"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isBusy}
                  className="w-fit rounded-full bg-red-600 px-6 py-2.5 text-xs font-medium text-white shadow-[0_0_20px_rgba(239,68,68,0.3)] transition-colors hover:bg-red-500 disabled:opacity-50"
                >
                  {isBusy ? "Enregistrement…" : "Enregistrer mon profil"}
                </button>
              </form>
            ) : null}

            {/* -------------------- ONGLET APPARENCE -------------------- */}
            {activeTab === "appearance" ? (
              <div className="flex flex-col gap-6">
                <div className="divide-y divide-white/[0.06] rounded-2xl border border-white/[0.08] bg-white/[0.025]">
                  <div className="flex items-center justify-between gap-4 px-4 py-3.5">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-white">Thème de l'interface</p>
                      <p className="text-xs text-gray-400">
                        Bascule instantanément entre le mode Sombre, Clair ou celui de ton appareil.
                      </p>
                    </div>
                    <SegmentedControl
                      value={uiSettings.theme || "dark"}
                      onChange={(val) => {
                        onUiSettingsChange({ theme: val });
                        showSaved("Thème mis à jour");
                      }}
                      options={[
                        { value: "dark", label: "Sombre" },
                        { value: "light", label: "Clair" },
                        { value: "system", label: "Système" },
                      ]}
                    />
                  </div>

                  <div className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-white">Fond du chat</p>
                      <p className="text-xs text-gray-400">
                        Motifs discrets en filigrane visibles à travers les bulles en verre dépoli.
                      </p>
                    </div>
                    <SegmentedControl
                      value={uiSettings.chatWallpaper || "performance"}
                      onChange={(val) => {
                        onUiSettingsChange({ chatWallpaper: val });
                        showSaved("Fond du chat mis à jour");
                      }}
                      options={[
                        { value: "performance", label: "Perf." },
                        { value: "musculation", label: "Muscu" },
                        { value: "recuperation", label: "Récup." },
                        { value: "uni", label: "Uni" },
                      ]}
                    />
                  </div>

                  <div className="flex items-center justify-between gap-4 px-4 py-3.5">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-white">Halos lumineux ambiants</p>
                      <p className="text-xs text-gray-400">
                        Lueurs rouge et cyan diffuses en arrière-plan de l'interface.
                      </p>
                    </div>
                    <GlassSwitch
                      label="Halos lumineux ambiants"
                      checked={uiSettings.ambientGlow}
                      onChange={(val) => {
                        onUiSettingsChange({ ambientGlow: val });
                        showSaved("Apparence mise à jour");
                      }}
                    />
                  </div>

                  <div className="flex items-center justify-between gap-4 px-4 py-3.5">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-white">Horodatage des messages</p>
                      <p className="text-xs text-gray-400">
                        Affiche l'heure d'envoi sous chaque bulle de conversation.
                      </p>
                    </div>
                    <GlassSwitch
                      label="Horodatage des messages"
                      checked={uiSettings.showTimestamps}
                      onChange={(val) => {
                        onUiSettingsChange({ showTimestamps: val });
                        showSaved("Apparence mise à jour");
                      }}
                    />
                  </div>

                  <div className="flex items-center justify-between gap-4 px-4 py-3.5">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-white">Densité de lecture</p>
                      <p className="text-xs text-gray-400">
                        Ajuste l'espacement entre les messages du chat.
                      </p>
                    </div>
                    <SegmentedControl
                      value={uiSettings.density}
                      onChange={(val) => {
                        onUiSettingsChange({ density: val });
                        showSaved("Densité enregistrée");
                      }}
                      options={[
                        { value: "comfortable", label: "Confortable" },
                        { value: "compact", label: "Compact" },
                      ]}
                    />
                  </div>
                </div>
              </div>
            ) : null}

            {/* -------------------- ONGLET COACH IA & MÉMOIRE -------------------- */}
            {activeTab === "coach" ? (
              <div className="flex flex-col gap-6">
                <div className="divide-y divide-white/[0.06] rounded-2xl border border-white/[0.08] bg-white/[0.025]">
                  <div className="flex items-center justify-between gap-4 px-4 py-3.5">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-white">Tempérament du coach</p>
                      <p className="text-xs text-gray-400">
                        Adapte l'attitude d'Olympia dans ses retours quotidiens.
                      </p>
                    </div>
                    <SegmentedControl
                      value={coachTone}
                      onChange={(val) => {
                        setCoachTone(val);
                        persistPreferences({ ton_coach: val }, null, "Style du coach mis à jour");
                      }}
                      options={[
                        { value: "bienveillant", label: "Bienveillant" },
                        { value: "equilibre", label: "Équilibré" },
                        { value: "exigeant", label: "Exigeant" },
                      ]}
                    />
                  </div>

                  <div className="flex items-center justify-between gap-4 px-4 py-3.5">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-white">Longueur des réponses</p>
                      <p className="text-xs text-gray-400">
                        Privilégie des consignes courtes sur le terrain ou des analyses détaillées.
                      </p>
                    </div>
                    <SegmentedControl
                      value={coachDepth}
                      onChange={(val) => {
                        setCoachDepth(val);
                        persistPreferences({ detail_reponses: val }, null, "Style du coach mis à jour");
                      }}
                      options={[
                        { value: "concis", label: "Concis" },
                        { value: "equilibre", label: "Équilibré" },
                        { value: "detaille", label: "Détaillé" },
                      ]}
                    />
                  </div>
                </div>

                <div className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4 text-xs leading-relaxed text-gray-400">
                  <p className="font-medium text-white">Mémoire longue sécurisée active</p>
                  <p className="mt-1">
                    Olympia retient automatiquement tes blessures, ton matériel et tes objectifs sportifs sur ton compte isolé (filtrage anti-injection et anti-empoisonnement actif).
                  </p>
                </div>
              </div>
            ) : null}

            {/* -------------------- ONGLET SÉCURITÉ & CONNEXION -------------------- */}
            {activeTab === "security" ? (
              <div className="flex flex-col gap-5">
                {/* Vérification d'e-mail */}
                <section className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-sm font-medium">
                      <CheckCircle2
                        size={16}
                        className={user.email_verified ? "text-emerald-400" : "text-amber-400"}
                      />
                      <span>
                        {user.email_verified ? "Adresse e-mail vérifiée" : "Adresse e-mail non vérifiée"}
                      </span>
                    </div>
                    {!user.email_verified ? (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={handleSendVerifyCode}
                        className="rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs text-gray-200 hover:bg-white/10"
                      >
                        Recevoir le code
                      </button>
                    ) : null}
                  </div>
                  {devCodeHint ? (
                    <p className="mt-2 rounded-xl border border-amber-500/30 bg-amber-950/25 px-3 py-1.5 text-xs text-amber-200">
                      Code dev local : <strong className="font-mono text-white">{devCodeHint}</strong>
                    </p>
                  ) : null}
                  {!user.email_verified ? (
                    <form className="mt-3 flex gap-2" onSubmit={handleConfirmEmail}>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        value={verifyCode}
                        onChange={(e) => setVerifyCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                        placeholder="Code à 6 chiffres"
                        className="min-h-10 flex-1 rounded-xl border border-white/10 bg-black/40 px-3 font-mono text-sm tracking-widest text-white focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={isBusy || verifyCode.length !== 6}
                        className="rounded-xl bg-red-600 px-4 text-xs font-medium text-white hover:bg-red-500 disabled:opacity-50"
                      >
                        Valider
                      </button>
                    </form>
                  ) : null}
                </section>

                {/* Passkeys biométriques */}
                <section className="flex flex-col gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4">
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-gray-400">
                    <Fingerprint size={14} className="text-red-400" />
                    Passkeys (Face ID / Touch ID / Windows Hello)
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <input
                      type="text"
                      maxLength={80}
                      value={passkeyLabel}
                      onChange={(e) => setPasskeyLabel(e.target.value)}
                      placeholder="Nom de l'appareil"
                      className="min-h-10 flex-1 rounded-xl border border-white/10 bg-black/40 px-3 text-xs text-white focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={handleAddPasskey}
                      className="rounded-xl bg-red-600/90 px-4 py-2 text-xs font-medium text-white hover:bg-red-500 disabled:opacity-50"
                    >
                      Ajouter cet appareil
                    </button>
                  </div>
                  {passkeys.length > 0 ? (
                    <ul className="divide-y divide-white/5">
                      {passkeys.map((pk) => (
                        <li key={pk.id} className="flex items-center justify-between py-2 text-xs">
                          <span className="text-gray-200">{pk.label}</span>
                          <button
                            type="button"
                            onClick={() => handleDeletePasskey(pk.id)}
                            className="rounded-md p-1 text-gray-400 hover:bg-red-500/20 hover:text-red-400"
                            aria-label="Supprimer cette Passkey"
                          >
                            <Trash2 size={13} />
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs text-gray-500">Aucune Passkey enregistrée.</p>
                  )}
                </section>

                {/* Mot de passe */}
                <form
                  className="flex flex-col gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4"
                  onSubmit={handleChangePassword}
                >
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-gray-400">
                    <Lock size={13} className="text-red-400" />
                    {user.has_password ? "Changer le mot de passe" : "Définir un mot de passe"}
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {user.has_password ? (
                      <input
                        type="password"
                        value={currentPassword}
                        onChange={(e) => setCurrentPassword(e.target.value)}
                        placeholder="Mot de passe actuel"
                        className="min-h-10 rounded-xl border border-white/10 bg-black/40 px-3 text-xs text-white focus:outline-none"
                      />
                    ) : null}
                    <input
                      type="password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Nouveau mot de passe (8+ car.)"
                      className="min-h-10 rounded-xl border border-white/10 bg-black/40 px-3 text-xs text-white focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={isBusy}
                    className="w-fit rounded-full bg-white/10 px-4 py-2 text-xs font-medium text-white hover:bg-white/15"
                  >
                    Mettre à jour le mot de passe
                  </button>
                </form>

                {/* Sessions */}
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4">
                  <div>
                    <p className="text-sm font-medium text-white">Sessions actives</p>
                    <p className="text-xs text-gray-400">
                      Révoque immédiatement tous les cookies HttpOnly sur tes autres appareils.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={handleLogoutAll}
                    className="flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-3.5 py-2 text-xs font-medium text-gray-200 hover:bg-white/10"
                  >
                    <LogOut size={13} />
                    Tout déconnecter
                  </button>
                </div>
              </div>
            ) : null}

            {/* -------------------- ONGLET DONNÉES & RGPD -------------------- */}
            {activeTab === "privacy" ? (
              <div className="flex flex-col gap-5">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4">
                  <div>
                    <p className="text-sm font-medium text-white">Exporter mes données (JSON)</p>
                    <p className="text-xs text-gray-400">
                      Télécharge ton profil, tes discussions et tes programmes au format portable.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={handleExportMyData}
                    className="flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-4 py-2 text-xs font-medium text-white hover:bg-white/10"
                  >
                    <Download size={13} />
                    Exporter
                  </button>
                </div>

                <form
                  className="flex flex-col gap-3 rounded-2xl border border-red-500/25 bg-red-950/15 p-4"
                  onSubmit={handleDeleteAccount}
                >
                  <p className="flex items-center gap-1.5 text-sm font-medium text-red-400">
                    <AlertTriangle size={15} />
                    Supprimer définitivement mon compte (RGPD)
                  </p>
                  <p className="text-xs leading-relaxed text-gray-400">
                    Efface de façon irréversible ton profil, toutes tes conversations, tes programmes, tes souvenirs IA, tes séances et tes Passkeys.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <input
                      type="text"
                      value={deleteConfirm}
                      onChange={(e) => setDeleteConfirm(e.target.value)}
                      placeholder='Tape "SUPPRIMER" pour confirmer'
                      className="min-h-10 flex-1 rounded-xl border border-red-500/30 bg-black/45 px-3 text-xs text-white placeholder:text-gray-500 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={isBusy || deleteConfirm.trim() !== "SUPPRIMER"}
                      className="rounded-xl bg-red-700 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-red-600 disabled:opacity-40"
                    >
                      Supprimer définitivement
                    </button>
                  </div>
                </form>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}

export default SettingsModal;
