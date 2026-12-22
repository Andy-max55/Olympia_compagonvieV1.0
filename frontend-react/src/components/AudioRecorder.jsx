import { useEffect, useRef, useState } from "react";
import { Loader2, Mic, Square } from "lucide-react";

const MAX_AUDIO_BYTES = 5 * 1024 * 1024;

function stopStream(stream) {
  stream?.getTracks().forEach((track) => track.stop());
}

function AudioRecorder({
  apiBaseUrl = "",
  token = "",
  onTranscriptionResult,
  onUnauthorized,
  compact = false,
}) {
  const [isRecording, setIsRecording] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState("");
  const streamRef = useRef(null);
  const recorderRef = useRef(null);

  useEffect(() => {
    return () => {
      const recorder = recorderRef.current;
      if (recorder && recorder.state !== "inactive") {
        recorder.onstop = null;
        recorder.stop();
      }
      stopStream(streamRef.current);
      streamRef.current = null;
      recorderRef.current = null;
    };
  }, []);

  async function sendAudio(blob) {
    if (blob.size > MAX_AUDIO_BYTES) {
      setError("Enregistrement trop volumineux (max 5 Mo).");
      return;
    }

    setIsProcessing(true);
    setError("");
    try {
      const body = new FormData();
      body.append("audio", blob, "objectif.webm");
      const base = String(apiBaseUrl || "").replace(/\/$/, "");
      const headers = token ? { Authorization: `Bearer ${token}` } : {};
      const response = await fetch(`${base}/api/transcribe`, {
        method: "POST",
        headers,
        body,
      });
      if (response.status === 401) {
        onUnauthorized?.();
        return;
      }
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        const detail = typeof data?.detail === "string" ? data.detail : "La transcription a échoué.";
        throw new Error(detail);
      }
      const text = data?.text || data?.transcription || data?.transcript || "";
      if (typeof text === "string" && text.trim()) {
        onTranscriptionResult?.(text.trim());
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "La transcription a échoué.");
    } finally {
      setIsProcessing(false);
    }
  }

  async function startRecording() {
    setError("");
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError("L'enregistrement audio n'est pas disponible sur cet appareil.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const chunks = [];
      const mimeType = MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : undefined;
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      recorderRef.current = recorder;
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          chunks.push(event.data);
        }
      };
      recorder.onstop = () => {
        stopStream(streamRef.current);
        streamRef.current = null;
        const blob = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });
        if (blob.size > 0) {
          sendAudio(blob);
        }
      };
      recorder.start();
      setIsRecording(true);
    } catch {
      stopStream(streamRef.current);
      streamRef.current = null;
      setIsRecording(false);
      setError("Micro refusé. Autorise l'accès pour dicter l'objectif.");
    }
  }

  function stopRecording() {
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      recorder.stop();
    }
    setIsRecording(false);
  }

  if (compact) {
    const title = error || (isProcessing ? "Transcription…" : isRecording ? "Arrêter le micro" : "Micro");
    return (
      <button
        type="button"
        onClick={isRecording ? stopRecording : startRecording}
        disabled={isProcessing}
        aria-pressed={isRecording}
        aria-label={title}
        title={title}
        className={`shrink-0 p-1 transition-colors disabled:opacity-50 ${
          error
            ? "text-amber-400 hover:text-amber-300"
            : isRecording
              ? "animate-pulse text-red-500"
              : "text-gray-400 hover:text-white"
        }`}
      >
        {isProcessing ? (
          <Loader2 size={18} strokeWidth={1.75} className="animate-spin" aria-hidden="true" />
        ) : isRecording ? (
          <Square size={16} strokeWidth={2} aria-hidden="true" />
        ) : (
          <Mic size={18} strokeWidth={1.75} aria-hidden="true" />
        )}
      </button>
    );
  }

  const label = isProcessing ? "Transcription…" : isRecording ? "Arrêter" : "Dicter l'objectif";

  return (
    <div className="mt-3 flex w-full min-w-0 flex-col gap-2">
      <button
        type="button"
        onClick={isRecording ? stopRecording : startRecording}
        disabled={isProcessing}
        aria-pressed={isRecording}
        className={`min-h-12 w-full rounded-full border px-4 text-sm font-medium transition-colors disabled:opacity-60 ${
          isRecording
            ? "animate-pulse border-red-400 bg-red-600 text-white"
            : "border-white/15 bg-white/[0.04] text-gray-200 hover:bg-white/[0.08]"
        }`}
      >
        {label}
      </button>
      {error ? (
        <p role="alert" className="text-sm text-red-400">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export default AudioRecorder;
