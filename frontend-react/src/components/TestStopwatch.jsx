import { useEffect, useState } from "react";
import { Pause, Play, RotateCcw, Timer } from "lucide-react";

function formatElapsed(totalSeconds) {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function TestStopwatch({ onUseTime }) {
  const [seconds, setSeconds] = useState(0);
  const [isRunning, setIsRunning] = useState(false);

  useEffect(() => {
    if (!isRunning) {
      return undefined;
    }
    const id = window.setInterval(() => {
      setSeconds((current) => current + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [isRunning]);

  function handleReset() {
    setIsRunning(false);
    setSeconds(0);
  }

  function handleApply() {
    setIsRunning(false);
    if (seconds > 0) {
      onUseTime?.(seconds >= 60 ? `${formatElapsed(seconds)} (${seconds}s)` : `${seconds} secondes`);
    }
  }

  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 rounded-2xl border border-white/10 bg-black/35 px-3 py-2">
      <div className="flex items-center gap-2 pr-1">
        <Timer
          size={14}
          className={isRunning ? "animate-pulse text-red-400" : "text-gray-400"}
          aria-hidden="true"
        />
        <span
          className={`font-mono text-sm font-semibold tabular-nums tracking-wider ${
            isRunning ? "text-red-300" : "text-gray-200"
          }`}
        >
          {formatElapsed(seconds)}
        </span>
      </div>

      <button
        type="button"
        onClick={() => setIsRunning((current) => !current)}
        className={`flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
          isRunning
            ? "border-amber-500/40 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25"
            : "border-red-500/40 bg-red-600/20 text-red-200 hover:bg-red-600/35"
        }`}
      >
        {isRunning ? <Pause size={11} aria-hidden="true" /> : <Play size={11} aria-hidden="true" />}
        {isRunning ? "Pause" : seconds > 0 ? "Reprendre" : "Démarrer"}
      </button>

      {seconds > 0 ? (
        <>
          <button
            type="button"
            onClick={handleReset}
            aria-label="Réinitialiser le chronomètre"
            title="Réinitialiser"
            className="rounded-full border border-white/10 bg-white/5 p-1.5 text-gray-400 transition-colors hover:bg-white/10 hover:text-white"
          >
            <RotateCcw size={11} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={handleApply}
            className="ml-auto rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-300 transition-colors hover:bg-emerald-500/20"
          >
            Utiliser ce temps
          </button>
        </>
      ) : null}
    </div>
  );
}

export default TestStopwatch;
