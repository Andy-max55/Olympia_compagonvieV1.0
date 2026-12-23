import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  ChevronRight,
  Circle,
  Clock,
  Dumbbell,
  Flame,
  Loader2,
  MessageSquare,
  Plus,
  Sparkles,
} from "lucide-react";
import CreateProgramView from "./CreateProgramView.jsx";
import TestStopwatch from "../components/TestStopwatch.jsx";

const DISPLAY_FONT = { fontFamily: '"Cormorant Garamond", Georgia, serif' };
const UI_FONT = { fontFamily: "Inter, system-ui, sans-serif" };

const SIGNATURE_PROGRAMS = [
  {
    id: "recomp",
    icon: Flame,
    nom: "Perte de 10 kg & Recomposition",
    objectif:
      "Je veux perdre du gras durablement tout en préservant ma masse musculaire. Je peux m'entraîner 3 à 4 fois par semaine en salle ou au poids du corps.",
    badge: "Métabolique",
  },
  {
    id: "vertical",
    icon: Activity,
    nom: "Détente Verticale & Explosivité",
    objectif:
      "Je veux améliorer mon saut vertical, ma réactivité au sol et la puissance du bas du corps sur 4 semaines en protégeant mes genoux et chevilles.",
    badge: "Performance",
  },
  {
    id: "mobility",
    icon: Sparkles,
    nom: "Mobilité & Récupération Articulaire",
    objectif:
      "Je veux débloquer mes hanches, chevilles et épaules, réduire les raideurs du quotidien et mieux récupérer entre mes entraînements intenses.",
    badge: "Santé",
  },
];

function computeProgramProgress(program) {
  const weeks = program?.calendrier?.semaines ?? [];
  let total = 0;
  let completed = 0;
  const map = program?.progression ?? {};
  weeks.forEach((week) => {
    (week.seances ?? []).forEach((_, idx) => {
      total += 1;
      const key = `S${week.semaine}-J${idx + 1}`;
      if (map[key]) {
        completed += 1;
      }
    });
  });
  const percent = total > 0 ? Math.round((completed / total) * 100) : 0;
  return { total, completed, percent };
}

function ProgramsView({ apiBaseUrl, token, onUnauthorized, onBackToChat, onAskCoach }) {
  const [programs, setPrograms] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");
  const [subView, setSubView] = useState("hub"); // "hub" | "create" | "detail"
  const [selectedProgram, setSelectedProgram] = useState(null);
  const [selectedWeek, setSelectedWeek] = useState(1);
  const [draftName, setDraftName] = useState("");
  const [draftObjective, setDraftObjective] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [testInputs, setTestInputs] = useState({});
  const [adjustments, setAdjustments] = useState("");
  const [togglingKey, setTogglingKey] = useState("");

  const fetchPrograms = useCallback(async () => {
    setIsLoading(true);
    setError("");
    try {
      const response = await fetch(`${apiBaseUrl}/api/programs`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (response.status === 401) {
        onUnauthorized?.();
        return;
      }
      if (!response.ok) {
        throw new Error("Impossible de charger tes programmes.");
      }
      const data = await response.json();
      setPrograms(Array.isArray(data) ? data : []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Erreur réseau.");
    } finally {
      setIsLoading(false);
    }
  }, [apiBaseUrl, token, onUnauthorized]);

  useEffect(() => {
    fetchPrograms();
  }, [fetchPrograms]);

  function openCreate(name = "", objective = "") {
    setDraftName(name);
    setDraftObjective(objective);
    setError("");
    setSubView("create");
  }

  function openProgram(program) {
    setSelectedProgram(program);
    setError("");
    setAdjustments("");
    setSelectedWeek(program?.calendrier?.semaines?.[0]?.semaine ?? 1);
    const initial = {};
    (program?.tests_audit ?? []).forEach((test) => {
      initial[test.id] = { resultat: "", ressenti: "" };
    });
    setTestInputs(initial);
    setSubView("detail");
  }

  async function handleCreateAudit({ programName, detailedObjective }) {
    setIsSubmitting(true);
    setError("");
    try {
      const response = await fetch(`${apiBaseUrl}/api/programs/audit`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ nom: programName, objectif: detailedObjective }),
      });
      if (response.status === 401) {
        onUnauthorized?.();
        return;
      }
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(typeof data?.detail === "string" ? data.detail : "Impossible de créer l'audit.");
      }
      setPrograms((current) => [data, ...current]);
      openProgram(data);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Erreur réseau.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleGenerateCalendar(event) {
    event.preventDefault();
    if (!selectedProgram) return;
    const tests = selectedProgram.tests_audit ?? [];
    const resultats = tests.map((test) => ({
      test_id: test.id,
      resultat: (testInputs[test.id]?.resultat ?? "").trim(),
      ressenti: (testInputs[test.id]?.ressenti ?? "").trim(),
    }));
    if (resultats.some((item) => !item.resultat)) {
      setError("Renseigne le résultat des 3 tests avant de générer ton calendrier.");
      return;
    }

    setIsSubmitting(true);
    setError("");
    try {
      const response = await fetch(`${apiBaseUrl}/api/programs/${selectedProgram.id}/generate`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ resultats, ajustements: adjustments.trim() }),
      });
      if (response.status === 401) {
        onUnauthorized?.();
        return;
      }
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(typeof data?.detail === "string" ? data.detail : "Impossible de générer le calendrier.");
      }
      setPrograms((current) => current.map((item) => (item.id === data.id ? data : item)));
      setSelectedProgram(data);
      setSelectedWeek(data?.calendrier?.semaines?.[0]?.semaine ?? 1);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Erreur réseau.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleToggleSession(sessionKey, nextCompleted) {
    if (!selectedProgram || togglingKey) return;
    setTogglingKey(sessionKey);
    try {
      const response = await fetch(`${apiBaseUrl}/api/programs/${selectedProgram.id}/progress`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ session_key: sessionKey, completed: nextCompleted }),
      });
      if (response.status === 401) {
        onUnauthorized?.();
        return;
      }
      if (!response.ok) {
        throw new Error("Impossible de mettre à jour la progression.");
      }
      const data = await response.json();
      setPrograms((current) => current.map((item) => (item.id === data.id ? data : item)));
      setSelectedProgram(data);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Erreur réseau.");
    } finally {
      setTogglingKey("");
    }
  }

  if (subView === "create") {
    return (
      <CreateProgramView
        apiBaseUrl={apiBaseUrl}
        token={token}
        initialName={draftName}
        initialObjective={draftObjective}
        isSubmitting={isSubmitting}
        externalError={error}
        onUnauthorized={onUnauthorized}
        onBack={() => setSubView("hub")}
        onCreateProgram={handleCreateAudit}
      />
    );
  }

  if (subView === "detail" && selectedProgram) {
    if (selectedProgram.statut === "pending_tests") {
      return (
        <div className="h-full w-full overflow-y-auto px-4 py-8 text-white sm:px-6 md:py-10" style={UI_FONT}>
          <div className="mx-auto flex w-full max-w-3xl flex-col">
            <button
              type="button"
              onClick={() => setSubView("hub")}
              className="mb-6 flex w-fit items-center gap-2 rounded-full border border-white/10 bg-white/[0.03] px-3.5 py-1.5 text-xs text-gray-300 transition-colors hover:bg-white/[0.08] hover:text-white"
            >
              <ArrowLeft size={14} aria-hidden="true" />
              Retour aux programmes
            </button>

            <p className="text-xs font-semibold uppercase tracking-[0.22em] text-red-500">
              Olympia • Étape 2/3 — Audit Dynamique
            </p>
            <h1 className="mt-2 text-3xl font-light italic text-white sm:text-5xl" style={DISPLAY_FONT}>
              {selectedProgram.nom}
            </h1>
            <p className="mt-3 rounded-2xl border border-white/10 bg-white/[0.03] p-4 text-sm leading-relaxed text-gray-300">
              {selectedProgram.resume_audit}
            </p>

            <form className="mt-6 flex flex-col gap-5" onSubmit={handleGenerateCalendar}>
              {(selectedProgram.tests_audit ?? []).map((test, idx) => (
                <div
                  key={test.id}
                  className="rounded-3xl border border-white/10 bg-white/[0.03] p-5 backdrop-blur-md"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold uppercase tracking-[0.18em] text-red-400">
                      Test {idx + 1}/3
                    </span>
                    <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs text-gray-300">
                      Unité : {test.unite_attendue}
                    </span>
                  </div>
                  <h2 className="mt-2 text-lg font-medium text-white">{test.titre}</h2>
                  <p className="mt-1.5 text-sm leading-relaxed text-gray-300">{test.consigne}</p>
                  <p className="mt-2 text-xs text-gray-400">
                    <strong className="text-gray-200">Pourquoi :</strong> {test.pourquoi_physiologique}
                  </p>

                  <TestStopwatch
                    onUseTime={(formatted) =>
                      setTestInputs((current) => ({
                        ...current,
                        [test.id]: { ...current[test.id], resultat: formatted },
                      }))
                    }
                  />

                  <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <input
                      type="text"
                      required
                      maxLength={300}
                      disabled={isSubmitting}
                      value={testInputs[test.id]?.resultat ?? ""}
                      onChange={(event) =>
                        setTestInputs((current) => ({
                          ...current,
                          [test.id]: { ...current[test.id], resultat: event.target.value },
                        }))
                      }
                      placeholder={`Ton résultat (${test.unite_attendue})`}
                      className="min-h-11 rounded-2xl border border-white/10 bg-black/40 px-4 text-sm text-white placeholder:text-gray-500 focus:border-white/25 focus:outline-none"
                    />
                    <input
                      type="text"
                      maxLength={300}
                      disabled={isSubmitting}
                      value={testInputs[test.id]?.ressenti ?? ""}
                      onChange={(event) =>
                        setTestInputs((current) => ({
                          ...current,
                          [test.id]: { ...current[test.id], ressenti: event.target.value },
                        }))
                      }
                      placeholder="Ressenti / gêne éventuelle (optionnel)"
                      className="min-h-11 rounded-2xl border border-white/10 bg-black/40 px-4 text-sm text-white placeholder:text-gray-500 focus:border-white/25 focus:outline-none"
                    />
                  </div>
                </div>
              ))}

              <div className="flex flex-col gap-2">
                <label htmlFor="program-adjustments" className="text-sm text-gray-300">
                  Ajustements logistiques (optionnel)
                </label>
                <input
                  id="program-adjustments"
                  type="text"
                  maxLength={500}
                  disabled={isSubmitting}
                  value={adjustments}
                  onChange={(event) => setAdjustments(event.target.value)}
                  placeholder="Ex : Pas d'haltères le mardi, max 45 min par séance"
                  className="min-h-11 rounded-2xl border border-white/10 bg-white/[0.04] px-4 text-sm text-white placeholder:text-gray-500 focus:border-white/25 focus:outline-none"
                />
              </div>

              {error ? (
                <p role="alert" className="rounded-xl border border-red-500/30 bg-red-900/20 px-4 py-2.5 text-sm text-red-300">
                  {error}
                </p>
              ) : null}

              <button
                type="submit"
                disabled={isSubmitting}
                className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-red-600 px-6 text-sm font-medium text-white transition-colors hover:bg-red-500 disabled:opacity-60 sm:w-fit"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 size={16} className="animate-spin" aria-hidden="true" />
                    Olympia génère ton calendrier sur 4 semaines...
                  </>
                ) : (
                  "Générer mon calendrier officiel"
                )}
              </button>
            </form>
          </div>
        </div>
      );
    }

    // Vue Calendrier Actif (statut === "active")
    const calendar = selectedProgram.calendrier;
    const weeks = calendar?.semaines ?? [];
    const activeWeek = weeks.find((w) => w.semaine === selectedWeek) ?? weeks[0];
    const progress = computeProgramProgress(selectedProgram);

    return (
      <div className="h-full w-full overflow-y-auto px-4 py-8 text-white sm:px-6 md:py-10" style={UI_FONT}>
        <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
          <button
            type="button"
            onClick={() => setSubView("hub")}
            className="flex w-fit items-center gap-2 rounded-full border border-white/10 bg-white/[0.03] px-3.5 py-1.5 text-xs text-gray-300 transition-colors hover:bg-white/[0.08] hover:text-white"
          >
            <ArrowLeft size={14} aria-hidden="true" />
            Retour aux programmes
          </button>

          <header className="rounded-3xl border border-white/10 bg-white/[0.03] p-6 backdrop-blur-md">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.22em] text-green-400">
                  Programme actif • Étape 3/3
                </p>
                <h1 className="mt-1 text-3xl font-light italic text-white sm:text-5xl" style={DISPLAY_FONT}>
                  {selectedProgram.nom}
                </h1>
              </div>
              <div className="flex flex-wrap gap-2 text-xs text-gray-300">
                <span className="flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3 py-1.5">
                  <Calendar size={13} className="text-red-400" aria-hidden="true" />
                  {calendar?.duree_semaines ?? weeks.length} semaines
                </span>
                <span className="flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3 py-1.5">
                  <Dumbbell size={13} className="text-red-400" aria-hidden="true" />
                  {calendar?.frequence_hebdo ?? 3} séances/sem
                </span>
              </div>
            </div>

            {calendar?.recommandation_coach ? (
              <p className="mt-4 text-sm leading-relaxed text-gray-300">{calendar.recommandation_coach}</p>
            ) : null}

            {calendar?.materiel_requis?.length ? (
              <div className="mt-4 flex flex-wrap gap-2">
                {calendar.materiel_requis.map((item) => (
                  <span
                    key={item}
                    className="rounded-full border border-white/10 bg-black/30 px-3 py-1 text-xs text-gray-300"
                  >
                    {item}
                  </span>
                ))}
              </div>
            ) : null}

            <div className="mt-5">
              <div className="mb-1.5 flex items-center justify-between text-xs text-gray-400">
                <span>Progression globale</span>
                <span className="font-medium text-white">
                  {progress.completed}/{progress.total} séances ({progress.percent}%)
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-red-600 transition-all duration-300"
                  style={{ width: `${progress.percent}%` }}
                />
              </div>
            </div>
          </header>

          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Semaines du programme">
            {weeks.map((week) => (
              <button
                key={week.semaine}
                type="button"
                role="tab"
                aria-selected={activeWeek?.semaine === week.semaine}
                onClick={() => setSelectedWeek(week.semaine)}
                className={`rounded-full border px-4 py-2 text-xs font-medium transition-colors ${
                  activeWeek?.semaine === week.semaine
                    ? "border-red-500 bg-red-600 text-white"
                    : "border-white/10 bg-white/[0.03] text-gray-300 hover:bg-white/[0.08]"
                }`}
              >
                Semaine {week.semaine}
              </button>
            ))}
          </div>

          {activeWeek ? (
            <section className="flex flex-col gap-4">
              <p className="text-sm text-gray-400">
                <strong className="text-white">Objectif semaine {activeWeek.semaine} :</strong>{" "}
                {activeWeek.objectif_semaine}
              </p>

              {(activeWeek.seances ?? []).map((session, idx) => {
                const sessionKey = `S${activeWeek.semaine}-J${idx + 1}`;
                const isDone = Boolean(selectedProgram.progression?.[sessionKey]);
                const isToggling = togglingKey === sessionKey;

                return (
                  <article
                    key={sessionKey}
                    className={`rounded-3xl border p-5 transition-colors ${
                      isDone
                        ? "border-green-500/30 bg-green-950/15"
                        : "border-white/10 bg-white/[0.03]"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-red-400">
                          {session.jour}
                        </p>
                        <h3 className="mt-1 text-lg font-medium text-white">{session.focus}</h3>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="flex items-center gap-1 rounded-full border border-white/10 bg-black/30 px-3 py-1 text-xs text-gray-300">
                          <Clock size={12} aria-hidden="true" />
                          {session.duree_estimee_minutes} min
                        </span>
                        <button
                          type="button"
                          disabled={isToggling}
                          onClick={() => handleToggleSession(sessionKey, !isDone)}
                          className={`flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors disabled:opacity-50 ${
                            isDone
                              ? "border-green-500/40 bg-green-600/20 text-green-300 hover:bg-green-600/30"
                              : "border-white/15 bg-white/5 text-gray-200 hover:bg-white/10"
                          }`}
                        >
                          {isDone ? (
                            <CheckCircle2 size={14} aria-hidden="true" />
                          ) : (
                            <Circle size={14} aria-hidden="true" />
                          )}
                          {isDone ? "Séance terminée" : "Marquer terminée"}
                        </button>
                      </div>
                    </div>

                    <ul className="mt-4 divide-y divide-white/5">
                      {(session.exercices ?? []).map((ex, exIdx) => (
                        <li key={`${ex.nom}-${exIdx}`} className="py-3 first:pt-1 last:pb-0">
                          <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <span className="text-sm font-medium text-white">{ex.nom}</span>
                            <span className="text-xs text-red-300">
                              {ex.series} × {ex.repetitions_ou_duree} • Repos {ex.repos_secondes}s
                            </span>
                          </div>
                          <p className="mt-1 text-xs text-gray-400">{ex.conseil_technique}</p>
                        </li>
                      ))}
                    </ul>

                    {onAskCoach ? (
                      <button
                        type="button"
                        onClick={() =>
                          onAskCoach(
                            `J'ai besoin d'un conseil pour ma séance "${session.focus}" (${session.jour}, semaine ${activeWeek.semaine}) de mon programme "${selectedProgram.nom}". Peux-tu m'aider à l'adapter ou me préciser les points clés ?`,
                          )
                        }
                        className="mt-4 flex w-fit items-center gap-1.5 text-xs text-gray-400 transition-colors hover:text-white"
                      >
                        <MessageSquare size={13} aria-hidden="true" />
                        Demander conseil à Olympia sur cette séance
                      </button>
                    ) : null}
                  </article>
                );
              })}
            </section>
          ) : null}

          {error ? (
            <p role="alert" className="rounded-xl border border-red-500/30 bg-red-900/20 px-4 py-2.5 text-sm text-red-300">
              {error}
            </p>
          ) : null}
        </div>
      </div>
    );
  }

  // Vue Hub ("Mes Programmes")
  return (
    <div className="h-full w-full overflow-y-auto px-4 py-8 text-white sm:px-6 md:py-10" style={UI_FONT}>
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-8">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            {onBackToChat ? (
              <button
                type="button"
                onClick={onBackToChat}
                className="mb-4 flex w-fit items-center gap-2 rounded-full border border-white/10 bg-white/[0.03] px-3.5 py-1.5 text-xs text-gray-300 transition-colors hover:bg-white/[0.08] hover:text-white md:hidden"
              >
                <ArrowLeft size={14} aria-hidden="true" />
                Retour au coach
              </button>
            ) : null}
            <p className="text-xs font-semibold uppercase tracking-[0.22em] text-red-500">
              Architecte IA
            </p>
            <h1 className="mt-1 text-4xl font-light italic text-white sm:text-5xl" style={DISPLAY_FONT}>
              Mes programmes
            </h1>
          </div>
          <button
            type="button"
            onClick={() => openCreate()}
            className="flex min-h-11 items-center gap-2 rounded-full bg-red-600 px-5 text-sm font-medium text-white transition-colors hover:bg-red-500"
          >
            <Plus size={16} aria-hidden="true" />
            Créer un programme
          </button>
        </header>

        {error ? (
          <p role="alert" className="rounded-xl border border-red-500/30 bg-red-900/20 px-4 py-2.5 text-sm text-red-300">
            {error}
          </p>
        ) : null}

        <section className="flex flex-col gap-3">
          <h2 className="text-xs font-semibold uppercase tracking-[0.18em] text-gray-400">
            Tes programmes enregistrés
          </h2>
          {isLoading ? (
            <div className="flex items-center gap-2 rounded-3xl border border-white/10 bg-white/[0.02] p-6 text-sm text-gray-400">
              <Loader2 size={16} className="animate-spin" aria-hidden="true" />
              Chargement de tes programmes...
            </div>
          ) : programs.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-white/15 bg-white/[0.02] p-8 text-center">
              <p className="text-sm text-gray-300">Tu n'as encore aucun programme actif.</p>
              <p className="mt-1 text-xs text-gray-500">
                Crée un programme sur-mesure (texte ou micro) ou choisis un modèle Signature ci-dessous.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {programs.map((prog) => {
                const isActive = prog.statut === "active";
                const progress = computeProgramProgress(prog);
                return (
                  <button
                    key={prog.id}
                    type="button"
                    onClick={() => openProgram(prog)}
                    className="flex flex-col rounded-3xl border border-white/10 bg-white/[0.03] p-5 text-left transition-all hover:border-white/20 hover:bg-white/[0.06]"
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                          isActive
                            ? "bg-green-500/15 text-green-300"
                            : "bg-amber-500/15 text-amber-300"
                        }`}
                      >
                        {isActive ? "Actif" : "3 tests à valider"}
                      </span>
                      <ChevronRight size={16} className="text-gray-500" aria-hidden="true" />
                    </div>
                    <h3 className="mt-3 text-lg font-medium text-white">{prog.nom}</h3>
                    <p className="mt-1 line-clamp-2 text-xs text-gray-400">{prog.objectif}</p>
                    {isActive && progress.total > 0 ? (
                      <div className="mt-4 w-full">
                        <div className="mb-1 flex justify-between text-[11px] text-gray-400">
                          <span>Avancement</span>
                          <span className="text-gray-200">{progress.percent}%</span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                          <div
                            className="h-full rounded-full bg-red-600"
                            style={{ width: `${progress.percent}%` }}
                          />
                        </div>
                      </div>
                    ) : null}
                  </button>
                );
              })}
            </div>
          )}
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="text-xs font-semibold uppercase tracking-[0.18em] text-gray-400">
            Programmes Signature (démarrage rapide)
          </h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {SIGNATURE_PROGRAMS.map((sig) => {
              const Icon = sig.icon;
              return (
                <button
                  key={sig.id}
                  type="button"
                  onClick={() => openCreate(sig.nom, sig.objectif)}
                  className="flex flex-col rounded-3xl border border-white/[0.06] bg-white/[0.02] p-5 text-left transition-all hover:border-red-500/30 hover:bg-white/[0.05]"
                >
                  <div className="flex items-center justify-between">
                    <Icon size={18} className="text-red-500" aria-hidden="true" />
                    <span className="text-[11px] text-gray-500">{sig.badge}</span>
                  </div>
                  <h3 className="mt-3 text-sm font-medium text-white">{sig.nom}</h3>
                  <p className="mt-1.5 line-clamp-3 text-xs leading-relaxed text-gray-400">
                    {sig.objectif}
                  </p>
                </button>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}

export default ProgramsView;
