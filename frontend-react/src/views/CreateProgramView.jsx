import { useEffect, useState } from "react";
import { ArrowLeft, Loader2 } from "lucide-react";
import AudioRecorder from "../components/AudioRecorder.jsx";

const TITLE_FONT = { fontFamily: '"Cormorant Garamond", Georgia, serif' };
const BODY_FONT = { fontFamily: "Inter, system-ui, sans-serif" };

function CreateProgramView({
  apiBaseUrl = "",
  token = "",
  initialName = "",
  initialObjective = "",
  isSubmitting = false,
  externalError = "",
  onUnauthorized,
  onBack,
  onCreateProgram,
}) {
  const [programName, setProgramName] = useState(initialName);
  const [detailedObjective, setDetailedObjective] = useState(initialObjective);
  const [error, setError] = useState("");

  useEffect(() => {
    setProgramName(initialName);
    setDetailedObjective(initialObjective);
  }, [initialName, initialObjective]);

  function handleSubmit(event) {
    event.preventDefault();
    const trimmedName = programName.trim();
    const trimmedObjective = detailedObjective.trim();
    if (trimmedName.length < 2) {
      setError("Indique un nom de programme (au moins 2 caractères).");
      return;
    }
    if (trimmedObjective.length < 10) {
      setError("Décris ton objectif un peu plus en détail (au moins 10 caractères).");
      return;
    }
    setError("");
    onCreateProgram?.({ programName: trimmedName, detailedObjective: trimmedObjective });
  }

  function handleTranscriptionResult(text) {
    setError("");
    setDetailedObjective((current) => (current.trim() ? `${current.trim()} ${text}` : text));
  }

  const displayedError = error || externalError;

  return (
    <div
      className="h-full w-full max-w-full overflow-y-auto px-4 py-8 text-white sm:px-6 md:py-12"
      style={BODY_FONT}
    >
      <div className="mx-auto flex w-full min-w-0 max-w-xl flex-col">
        {onBack ? (
          <button
            type="button"
            onClick={onBack}
            disabled={isSubmitting}
            className="mb-6 flex w-fit items-center gap-2 rounded-full border border-white/10 bg-white/[0.03] px-3.5 py-1.5 text-xs text-gray-300 transition-colors hover:bg-white/[0.08] hover:text-white disabled:opacity-50"
          >
            <ArrowLeft size={14} aria-hidden="true" />
            Retour aux programmes
          </button>
        ) : null}

        <p className="text-xs font-medium uppercase tracking-[0.22em] text-red-500">Olympia • Étape 1/3</p>
        <h1 className="mt-3 text-4xl font-light italic leading-tight text-white sm:text-5xl" style={TITLE_FONT}>
          Nouveau programme
        </h1>
        <p className="mt-3 max-w-full text-sm leading-relaxed text-gray-400 sm:text-base">
          Décris ton objectif par écrit ou au micro. Olympia va d'abord générer 3 tests rapides pour calibrer ton niveau réel.
        </p>

        <form className="mt-8 flex w-full min-w-0 flex-col gap-6" onSubmit={handleSubmit}>
          <div className="flex min-w-0 flex-col gap-2">
            <label htmlFor="program-name" className="text-sm text-gray-300">
              Nom du programme
            </label>
            <input
              id="program-name"
              name="programName"
              type="text"
              maxLength={120}
              disabled={isSubmitting}
              value={programName}
              onChange={(event) => setProgramName(event.target.value)}
              placeholder="Perte de 10 kg, 4 semaines"
              autoComplete="off"
              className="min-h-12 w-full min-w-0 rounded-2xl border border-white/10 bg-white/[0.04] px-4 text-base text-white outline-none placeholder:text-gray-500 focus:border-white/25 disabled:opacity-60"
            />
          </div>

          <div className="flex min-w-0 flex-col gap-2">
            <label htmlFor="detailed-objective" className="text-sm text-gray-300">
              Objectif détaillé
            </label>
            <div className="min-w-0 rounded-3xl border border-white/10 bg-white/[0.03] p-3 sm:p-4">
              <textarea
                id="detailed-objective"
                name="detailedObjective"
                maxLength={2500}
                disabled={isSubmitting}
                value={detailedObjective}
                onChange={(event) => setDetailedObjective(event.target.value)}
                placeholder="Ex : Je veux perdre 10 kg sans perdre de muscle, j'ai accès à une salle 3 fois par semaine, aucune douleur actuelle..."
                rows={7}
                className="min-h-36 w-full min-w-0 resize-y bg-transparent text-base leading-relaxed text-white outline-none placeholder:text-gray-500 disabled:opacity-60"
              />
              <AudioRecorder
                apiBaseUrl={apiBaseUrl}
                token={token}
                onUnauthorized={onUnauthorized}
                onTranscriptionResult={handleTranscriptionResult}
              />
            </div>
          </div>

          {displayedError ? (
            <p role="alert" className="rounded-xl border border-red-500/30 bg-red-900/20 px-3.5 py-2.5 text-sm text-red-300">
              {displayedError}
            </p>
          ) : null}

          <button
            type="submit"
            disabled={isSubmitting}
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-red-600 px-6 text-sm font-medium text-white transition-colors hover:bg-red-500 disabled:opacity-60 sm:w-auto"
          >
            {isSubmitting ? (
              <>
                <Loader2 size={16} className="animate-spin" aria-hidden="true" />
                Olympia conçoit tes 3 tests d'étalonnage...
              </>
            ) : (
              "Générer mes 3 tests d'audit"
            )}
          </button>
        </form>
      </div>
    </div>
  );
}

export default CreateProgramView;
