import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  ArrowUp,
  Check,
  Copy,
  CornerUpLeft,
  Dumbbell,
  Flame,
  Heart,
  Paperclip,
  Share2,
  SquarePen,
  Timer,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";

import AudioRecorder from "./components/AudioRecorder.jsx";
import AuthView from "./components/AuthView.jsx";
import HistorySidebar from "./components/HistorySidebar.jsx";
import SettingsModal from "./components/SettingsModal.jsx";
import ProgramsView from "./views/ProgramsView.jsx";

const TOKEN_STORAGE_KEY = "olympia_token";
const UI_SETTINGS_STORAGE_KEY = "olympia_ui_settings";
const DEFAULT_UI_SETTINGS = {
  theme: "dark",
  chatWallpaper: "performance",
  experienceMode: "balanced",
  sendKey: "enter",
  smartReplies: true,
  ambientGlow: true,
  showTimestamps: true,
  density: "comfortable",
};
const API_BASE_URL = (import.meta.env.VITE_API_URL || "http://127.0.0.1:8000").replace(/\/$/, "");
const CHAT_STREAM_URL = `${API_BASE_URL}/api/chat/stream`;
const CONVERSATIONS_URL = `${API_BASE_URL}/api/conversations`;

function getInitials(name) {
  const parts = String(name || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) {
    return "OL";
  }
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

const DISPLAY_FONT = { fontFamily: '"Cormorant Garamond", Georgia, serif' };
const UI_FONT = { fontFamily: 'Inter, system-ui, sans-serif' };

const SUGGESTIONS = [
  {
    icon: Dumbbell,
    title: "Programme force",
    subtitle: "Construis-moi un programme de force sur 8 semaines.",
  },
  {
    icon: Heart,
    title: "Récupération",
    subtitle: "Comment optimiser ma récupération après une séance intense ?",
  },
  {
    icon: Flame,
    title: "Nutrition",
    subtitle: "Que manger avant et après l'entraînement ?",
  },
  {
    icon: Timer,
    title: "Cardio HIIT",
    subtitle: "Propose une séance HIIT de 20 minutes sans matériel.",
  },
];

function formatMessageTime(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  const clockParts = new Intl.DateTimeFormat("fr-FR", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const hour = clockParts.find((part) => part.type === "hour")?.value ?? "00";
  const minute = clockParts.find((part) => part.type === "minute")?.value ?? "00";
  const clock = `${hour}:${minute}`;
  const now = new Date();
  const isToday =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  if (isToday) {
    return `À ${clock}`;
  }
  const dayParts = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short" }).formatToParts(date);
  const day = dayParts.find((part) => part.type === "day")?.value ?? "";
  const month = dayParts.find((part) => part.type === "month")?.value ?? "";
  return `Le ${day} ${month} à ${clock}`;
}

function extractQuestions(text) {
  const plain = text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[*_~#>`]/g, "");
  const matches = plain.match(/[^.!?\n]*\?/g) ?? [];
  return matches
    .map((match) =>
      match
        .replace(/^[\s\-*•]+/, "")
        .replace(/^\d+[.)]\s*/, "")
        .replace(/\s+/g, " ")
        .trim(),
    )
    .filter((question) => question.length > 1 && question.endsWith("?"));
}

function questionPlaceholder(question) {
  const start = question.replace(/\?+$/, "").trim();
  const preview = start.length > 42 ? `${start.slice(0, 42).trimEnd()}…` : start;
  return `Répondre à : ${preview}...`;
}

function composeOutgoingMessage(generalText, questions, answers) {
  const replies = questions.flatMap((question, index) => {
    const value = (answers[index] ?? "").trim();
    return value ? [`[Réponse à "${question}"] : ${value}`] : [];
  });
  const general = generalText.trim();
  if (replies.length && general) {
    return `${replies.join("\n\n ")}\n\n [Message général] : ${general}`;
  }
  if (replies.length) {
    return replies.join("\n\n ");
  }
  return general;
}

function isSafeHref(href) {
  if (typeof href !== "string" || !href.trim()) {
    return false;
  }
  try {
    const parsed = new URL(href);
    return parsed.protocol === "https:" || parsed.protocol === "mailto:";
  } catch {
    return false;
  }
}

const DISALLOWED_MARKDOWN_ELEMENTS = ["img", "iframe", "script", "object", "embed", "style", "form", "input"];

const MARKDOWN_COMPONENTS = {
  p: ({ children }) => <p className="mb-3 leading-relaxed last:mb-0">{children}</p>,
  strong: ({ children }) => <strong className="font-semibold text-white">{children}</strong>,
  em: ({ children }) => <em className="italic text-gray-100">{children}</em>,
  ul: ({ children }) => <ul className="my-3 list-disc space-y-1.5 pl-5 marker:text-gray-400">{children}</ul>,
  ol: ({ children }) => <ol className="my-3 list-decimal space-y-1.5 pl-5 marker:text-gray-400">{children}</ol>,
  li: ({ children }) => <li className="leading-relaxed [&>p]:mb-0">{children}</li>,
  h1: ({ children }) => <h3 className="mb-2 mt-3 text-base font-semibold text-white">{children}</h3>,
  h2: ({ children }) => <h3 className="mb-2 mt-3 text-base font-semibold text-white">{children}</h3>,
  h3: ({ children }) => <h3 className="mb-2 mt-3 text-sm font-semibold text-white">{children}</h3>,
  a: ({ href, children }) =>
    isSafeHref(href) ? (
      <a
        href={href}
        className="text-white underline decoration-white/30 underline-offset-2"
        target="_blank"
        rel="noopener noreferrer"
        referrerPolicy="no-referrer"
      >
        {children}
      </a>
    ) : (
      <span className="text-gray-300">{children}</span>
    ),
  code: ({ children }) => (
    <code className="rounded-md bg-white/10 px-1.5 py-0.5 font-medium text-gray-100">{children}</code>
  ),
};

function OlympiaMarkdown({ text }) {
  return (
    <div className="olympia-markdown select-text text-[15px] font-normal leading-[1.7] text-gray-100">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={MARKDOWN_COMPONENTS}
        disallowedElements={DISALLOWED_MARKDOWN_ELEMENTS}
        unwrapDisallowed
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}

function OlympicRings() {
  return (
    <svg className="h-8 w-12 shrink-0 text-red-600" viewBox="0 0 88 54" fill="none" role="img" aria-label="Anneaux olympiques">
      <circle cx="20" cy="18" r="14" fill="none" stroke="currentColor" strokeWidth="2.2" />
      <circle cx="44" cy="18" r="14" fill="none" stroke="currentColor" strokeWidth="2.2" />
      <circle cx="68" cy="18" r="14" fill="none" stroke="currentColor" strokeWidth="2.2" />
      <circle cx="32" cy="32" r="14" fill="none" stroke="currentColor" strokeWidth="2.2" />
      <circle cx="56" cy="32" r="14" fill="none" stroke="currentColor" strokeWidth="2.2" />
    </svg>
  );
}

function OlympicRingsThinking() {
  return (
    <svg
      className="olympia-thinking-logo h-8 w-12 shrink-0 text-red-500"
      viewBox="0 0 88 54"
      fill="none"
      aria-hidden="true"
    >
      <circle className="olympia-thinking-ring" cx="20" cy="18" r="14" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" />
      <circle className="olympia-thinking-ring" cx="32" cy="32" r="14" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" />
      <circle className="olympia-thinking-ring" cx="44" cy="18" r="14" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" />
      <circle className="olympia-thinking-ring" cx="56" cy="32" r="14" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" />
      <circle className="olympia-thinking-ring" cx="68" cy="18" r="14" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" />
    </svg>
  );
}

function parseStructuredUserMessage(text) {
  const raw = String(text || "");
  const quoteRegex = /\[Réponse à "([^"]+)"\]\s*:\s*([\s\S]*?)(?=\n\s*\n\s*(?:\[Réponse à "|\[Message général\])|$)/g;
  const quotes = [];
  let match = quoteRegex.exec(raw);
  while (match !== null) {
    quotes.push({
      question: match[1].trim(),
      answer: match[2].trim(),
    });
    match = quoteRegex.exec(raw);
  }
  if (quotes.length === 0) {
    return { quotes: [], general: raw };
  }
  const generalMatch = raw.match(/\[Message général\]\s*:\s*([\s\S]*)$/);
  return {
    quotes,
    general: generalMatch ? generalMatch[1].trim() : "",
  };
}

function stripMarkdownForSpeech(text) {
  return String(text || "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[*_~#>`]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function OlympiaMessageActions({ text }) {
  const [copied, setCopied] = useState(false);
  const [shared, setShared] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const timerRef = useRef(null);
  const shareTimerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
      if (shareTimerRef.current) window.clearTimeout(shareTimerRef.current);
      if (typeof window !== "undefined" && "speechSynthesis" in window && isSpeaking) {
        window.speechSynthesis.cancel();
      }
    };
  }, [isSpeaking]);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      if (timerRef.current) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard indisponible
    }
  }

  async function handleShare() {
    if (navigator.share) {
      try {
        await navigator.share({ title: "Olympia", text });
        return;
      } catch {
        // Annulation ou fallback copie
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      setShared(true);
      if (shareTimerRef.current) window.clearTimeout(shareTimerRef.current);
      shareTimerRef.current = window.setTimeout(() => setShared(false), 2000);
    } catch {
      // ignore
    }
  }

  function handleToggleSpeak() {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      setIsSpeaking((prev) => !prev);
      return;
    }
    if (isSpeaking) {
      window.speechSynthesis.cancel();
      setIsSpeaking(false);
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(stripMarkdownForSpeech(text));
    utterance.lang = "fr-FR";
    utterance.rate = 1.02;
    utterance.onend = () => setIsSpeaking(false);
    utterance.onerror = () => setIsSpeaking(false);
    setIsSpeaking(true);
    window.speechSynthesis.speak(utterance);
  }

  return (
    <div className="mt-3 flex items-center gap-1 border-t border-white/[0.08] pt-2.5">
      <button
        type="button"
        onClick={handleCopy}
        title={copied ? "Copié !" : "Copier"}
        aria-label={copied ? "Message copié" : "Copier le message"}
        className={`flex h-8 w-8 items-center justify-center rounded-full transition-colors ${
          copied
            ? "bg-emerald-500/15 text-emerald-400"
            : "text-gray-400 hover:bg-white/10 hover:text-white"
        }`}
      >
        {copied ? <Check size={14} strokeWidth={2.2} /> : <Copy size={14} strokeWidth={1.75} />}
      </button>

      <button
        type="button"
        onClick={handleShare}
        title={shared ? "Lien/texte copié" : "Partager"}
        aria-label="Partager le message"
        className={`flex h-8 w-8 items-center justify-center rounded-full transition-colors ${
          shared
            ? "bg-emerald-500/15 text-emerald-400"
            : "text-gray-400 hover:bg-white/10 hover:text-white"
        }`}
      >
        {shared ? <Check size={14} strokeWidth={2.2} /> : <Share2 size={14} strokeWidth={1.75} />}
      </button>

      <button
        type="button"
        onClick={handleToggleSpeak}
        title={isSpeaking ? "Arrêter la lecture" : "Écouter"}
        aria-label={isSpeaking ? "Arrêter la lecture audio" : "Lire le message à voix haute"}
        aria-pressed={isSpeaking}
        className={`flex h-8 w-8 items-center justify-center rounded-full transition-colors ${
          isSpeaking
            ? "bg-red-500/20 text-red-400"
            : "text-gray-400 hover:bg-white/10 hover:text-white"
        }`}
      >
        {isSpeaking ? <VolumeX size={14} strokeWidth={1.9} /> : <Volume2 size={14} strokeWidth={1.75} />}
      </button>
    </div>
  );
}

function MenuTwoLinesIcon() {
  return (
    <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true">
      <line x1="4" y1="9" x2="20" y2="9" />
      <line x1="4" y1="15" x2="15" y2="15" />
    </svg>
  );
}

function App() {
  const [auth, setAuth] = useState(() => {
    const savedToken = window.sessionStorage.getItem(TOKEN_STORAGE_KEY);
    return { token: savedToken || "", user: null, checking: true };
  });
  const [oauthError] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get("auth_error") || "";
  });
  const [activeView, setActiveView] = useState("chat");
  const [messages, setMessages] = useState([]);
  const [conversations, setConversations] = useState([]);
  const [activeConversationId, setActiveConversationId] = useState(null);
  const [historySearch, setHistorySearch] = useState("");
  const [isHistoryLoading, setIsHistoryLoading] = useState(false);
  const [inputValue, setInputValue] = useState("");
  const [smartAnswers, setSmartAnswers] = useState({});
  const [isLoading, setIsLoading] = useState(false);
  const [selectedFile, setSelectedFile] = useState(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState("general");
  const [isHistoryOpen, setIsHistoryOpen] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(min-width: 768px)").matches,
  );
  const [firstPromptGlow, setFirstPromptGlow] = useState(false);
  const glowTimerRef = useRef(null);
  const [uiSettings, setUiSettings] = useState(() => {
    try {
      const raw = window.localStorage.getItem(UI_SETTINGS_STORAGE_KEY);
      if (raw) {
        return { ...DEFAULT_UI_SETTINGS, ...JSON.parse(raw) };
      }
    } catch {
      // ignore
    }
    return DEFAULT_UI_SETTINGS;
  });
  const messagesEndRef = useRef(null);
  const fileInputRef = useRef(null);
  const requestId = useRef(0);
  const lastMessage = messages[messages.length - 1];
  const pendingQuestions =
    lastMessage?.role === "olympia" && !lastMessage.isError ? extractQuestions(lastMessage.text) : [];
  const questionSignature = pendingQuestions.join("\n");

  useEffect(() => {
    if (!auth.checking) {
      return undefined;
    }
    let cancelled = false;
    async function restoreSession() {
      const params = new URLSearchParams(window.location.search);
      const oauthCode = params.get("oauth_code");
      // Nettoie immédiatement les paramètres OAuth de la barre d'adresse.
      if (oauthCode || window.location.search.includes("auth=")) {
        window.history.replaceState({}, document.title, window.location.pathname);
      }
      // 0. Échange un code OAuth à usage unique (60s) après redirection Google / Apple.
      if (oauthCode) {
        try {
          const exRes = await fetch(`${API_BASE_URL}/api/auth/oauth/exchange`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "include",
            body: JSON.stringify({ code: oauthCode }),
          });
          if (exRes.ok) {
            const data = await exRes.json();
            if (data?.access_token && data?.user) {
              window.sessionStorage.setItem(TOKEN_STORAGE_KEY, data.access_token);
              if (!cancelled) {
                setAuth({ token: data.access_token, user: data.user, checking: false });
              }
              return;
            }
          }
        } catch {
          // Passe aux méthodes suivantes
        }
      }
      // 1. Tente l'access token en sessionStorage s'il existe.
      if (auth.token) {
        try {
          const meRes = await fetch(`${API_BASE_URL}/api/auth/me`, {
            headers: { Authorization: `Bearer ${auth.token}` },
          });
          if (meRes.ok) {
            const user = await meRes.json();
            if (!cancelled) {
              setAuth({ token: auth.token, user, checking: false });
            }
            return;
          }
        } catch {
          // Passe au refresh cookie HttpOnly
        }
      }
      // 2. Tente une restauration silencieuse via le cookie HttpOnly (Refresh Token rotatif).
      try {
        const refreshRes = await fetch(`${API_BASE_URL}/api/auth/refresh`, {
          method: "POST",
          credentials: "include",
        });
        if (refreshRes.ok) {
          const data = await refreshRes.json();
          if (data?.access_token && data?.user) {
            window.sessionStorage.setItem(TOKEN_STORAGE_KEY, data.access_token);
            if (!cancelled) {
              setAuth({ token: data.access_token, user: data.user, checking: false });
            }
            return;
          }
        }
      } catch {
        // Non connecté
      }
      window.sessionStorage.removeItem(TOKEN_STORAGE_KEY);
      if (!cancelled) {
        setAuth({ token: "", user: null, checking: false });
      }
    }
    restoreSession();
    return () => {
      cancelled = true;
    };
  }, [auth.checking, auth.token]);

  useEffect(() => {
    setSmartAnswers({});
  }, [questionSignature]);

  useEffect(() => {
    if (!auth.token || !auth.user) {
      return undefined;
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setIsHistoryLoading(true);
      try {
        const query = historySearch.trim();
        const url = query
          ? `${CONVERSATIONS_URL}?q=${encodeURIComponent(query)}`
          : CONVERSATIONS_URL;
        const response = await fetch(url, {
          headers: { Authorization: `Bearer ${auth.token}` },
        });
        if (response.status === 401) {
          if (!cancelled) {
            handleLogout();
          }
          return;
        }
        if (!response.ok) {
          return;
        }
        const data = await response.json();
        if (!cancelled && Array.isArray(data)) {
          setConversations(data);
        }
      } catch {
        // Silence réseau transitoire sur le rafraîchissement d'historique.
      } finally {
        if (!cancelled) {
          setIsHistoryLoading(false);
        }
      }
    }, historySearch.trim() ? 220 : 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [auth.token, auth.user, historySearch]);

  useEffect(() => {
    const media = window.matchMedia("(min-width: 768px)");
    const syncMenu = (event) => setIsHistoryOpen(event.matches);
    media.addEventListener("change", syncMenu);
    return () => media.removeEventListener("change", syncMenu);
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isLoading]);

  useEffect(() => {
    const preference = uiSettings.theme || "dark";
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const applyTheme = () => {
      const resolved = preference === "system" ? (media.matches ? "dark" : "light") : preference;
      document.documentElement.dataset.theme = resolved;
      document.documentElement.style.colorScheme = resolved;
    };
    applyTheme();
    if (preference === "system") {
      media.addEventListener("change", applyTheme);
      return () => media.removeEventListener("change", applyTheme);
    }
    return undefined;
  }, [uiSettings.theme]);

  useEffect(() => {
    function onKeyDown(event) {
      if (event.key !== "Escape") {
        return;
      }
      setIsSettingsOpen(false);
      if (window.innerWidth < 768) {
        setIsHistoryOpen(false);
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  function clearSelectedFile() {
    setSelectedFile(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }

  async function refreshConversations(tokenOverride = auth.token, query = historySearch) {
    if (!tokenOverride) {
      return;
    }
    try {
      const trimmed = String(query || "").trim();
      const url = trimmed
        ? `${CONVERSATIONS_URL}?q=${encodeURIComponent(trimmed)}`
        : CONVERSATIONS_URL;
      const response = await fetch(url, {
        headers: { Authorization: `Bearer ${tokenOverride}` },
      });
      if (response.ok) {
        const data = await response.json();
        if (Array.isArray(data)) {
          setConversations(data);
        }
      }
    } catch {
      // ignore
    }
  }

  function handleNewChat() {
    requestId.current += 1;
    setActiveView("chat");
    setActiveConversationId(null);
    setMessages([]);
    setInputValue("");
    setSmartAnswers({});
    clearSelectedFile();
    setIsLoading(false);
  }

  async function handleSelectConversation(convId) {
    if (!auth.token) {
      return;
    }
    requestId.current += 1;
    setIsLoading(false);
    setActiveView("chat");
    setActiveConversationId(convId);
    setSmartAnswers({});
    try {
      const response = await fetch(`${CONVERSATIONS_URL}/${convId}`, {
        headers: { Authorization: `Bearer ${auth.token}` },
      });
      if (response.status === 401) {
        handleLogout();
        return;
      }
      if (!response.ok) {
        return;
      }
      const data = await response.json();
      setMessages(
        (data.messages ?? []).map((item) => ({
          id: `db-${item.id}`,
          role: item.role,
          text: item.content,
          sentAt: item.created_at,
        })),
      );
      closeHistoryOnMobile();
    } catch {
      // ignore
    }
  }

  async function handleRenameConversation(convId, nextTitle) {
    if (!auth.token) {
      return;
    }
    try {
      const response = await fetch(`${CONVERSATIONS_URL}/${convId}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${auth.token}`,
        },
        body: JSON.stringify({ title: nextTitle }),
      });
      if (response.ok) {
        const updated = await response.json();
        setConversations((current) => current.map((item) => (item.id === convId ? updated : item)));
      }
    } catch {
      // ignore
    }
  }

  async function handleTogglePinConversation(convId, nextPinned) {
    if (!auth.token) {
      return;
    }
    try {
      const response = await fetch(`${CONVERSATIONS_URL}/${convId}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${auth.token}`,
        },
        body: JSON.stringify({ is_pinned: nextPinned }),
      });
      if (response.ok) {
        await refreshConversations();
      }
    } catch {
      // ignore
    }
  }

  async function handleDeleteConversation(convId) {
    if (!auth.token) {
      return;
    }
    try {
      const response = await fetch(`${CONVERSATIONS_URL}/${convId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${auth.token}` },
      });
      if (response.ok || response.status === 204) {
        setConversations((current) => current.filter((item) => item.id !== convId));
        if (activeConversationId === convId) {
          handleNewChat();
        }
      }
    } catch {
      // ignore
    }
  }

  function handleFileSelect(event) {
    const file = event.target.files?.[0] ?? null;
    setSelectedFile(file);
  }

  function openSettings(tab = "general") {
    setSettingsInitialTab(tab);
    setIsSettingsOpen(true);
    closeHistoryOnMobile();
  }

  function handleUiSettingsChange(patch) {
    setUiSettings((current) => {
      const next = { ...current, ...patch };
      try {
        window.localStorage.setItem(UI_SETTINGS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }

  function toggleHistory() {
    setIsHistoryOpen((current) => !current);
  }

  function closeHistoryOnMobile() {
    if (window.innerWidth < 768) {
      setIsHistoryOpen(false);
    }
  }

  function handleAuthenticated({ token, user }) {
    window.sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
    setAuth({ token, user, checking: false });
  }

  function handleLogout() {
    fetch(`${API_BASE_URL}/api/auth/logout`, {
      method: "POST",
      credentials: "include",
    }).catch(() => {});
    window.sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    requestId.current += 1;
    setActiveView("chat");
    setActiveConversationId(null);
    setConversations([]);
    setHistorySearch("");
    setMessages([]);
    setInputValue("");
    setSmartAnswers({});
    clearSelectedFile();
    setIsLoading(false);
    setIsSettingsOpen(false);
    setAuth({ token: "", user: null, checking: false });
  }

  async function handleSend(text) {
    let message = text.trim();
    const attached = selectedFile;
    if ((!message && !attached) || isLoading || !auth.token) {
      return;
    }

    if (attached) {
      const maxBytes = 2 * 1024 * 1024;
      if (attached.size > maxBytes) {
        setMessages((current) => [
          ...current,
          {
            role: "olympia",
            text: `Le fichier "${attached.name}" dépasse la limite de 2 Mo.`,
            isError: true,
            sentAt: new Date().toISOString(),
          },
        ]);
        clearSelectedFile();
        return;
      }
      const isTextLike =
        attached.type.startsWith("text/") ||
        /\.(txt|md|csv|json|log)$/i.test(attached.name);
      if (isTextLike) {
        try {
          const rawContent = (await attached.text()).trim().slice(0, 3500);
          const attachmentBlock = `[Pièce jointe : ${attached.name}]\n${rawContent}`;
          message = message ? `${message}\n\n${attachmentBlock}` : attachmentBlock;
        } catch {
          message = message || `[Pièce jointe : ${attached.name}]`;
        }
      } else {
        const note = `[Pièce jointe : ${attached.name} (${Math.max(1, Math.round(attached.size / 1024))} Ko)]`;
        message = message ? `${message}\n\n${note}` : `${note}\nPeux-tu m'aider à analyser ce document ?`;
      }
    }

    const currentRequest = requestId.current + 1;
    requestId.current = currentRequest;
    if (messages.length === 0) {
      setFirstPromptGlow(true);
      if (glowTimerRef.current) window.clearTimeout(glowTimerRef.current);
      glowTimerRef.current = window.setTimeout(() => setFirstPromptGlow(false), 3200);
    }
    setMessages((current) => [...current, { role: "user", text: message, sentAt: new Date().toISOString() }]);
    setInputValue("");
    clearSelectedFile();
    setIsLoading(true);

    try {
      const bodyPayload = activeConversationId
        ? { message, conversation_id: activeConversationId }
        : { message };
      const response = await fetch(CHAT_STREAM_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${auth.token}`,
        },
        body: JSON.stringify(bodyPayload),
      });
      if (response.status === 401) {
        if (currentRequest === requestId.current) {
          handleLogout();
        }
        return;
      }
      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        const detail = errorData?.detail;
        throw new Error(typeof detail === "string" && detail.trim() ? detail : "Erreur réseau");
      }
      if (!response.body) {
        throw new Error("Flux de réponse indisponible.");
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder("utf-8");
      let buffer = "";
      let messageId = null;
      let accumulated = "";
      let streamError = "";

      while (true) {
        const { value, done } = await reader.read();
        if (done) {
          break;
        }
        if (currentRequest !== requestId.current) {
          reader.cancel().catch(() => {});
          return;
        }
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split("\n\n");
        buffer = events.pop() ?? "";

        for (const rawEvent of events) {
          const dataLine = rawEvent
            .split("\n")
            .find((line) => line.startsWith("data:"));
          if (!dataLine) {
            continue;
          }
          const jsonText = dataLine.slice(5).trim();
          if (!jsonText) {
            continue;
          }
          let payload;
          try {
            payload = JSON.parse(jsonText);
          } catch {
            continue;
          }
          if (typeof payload?.conversation_id === "string" && payload.conversation_id) {
            setActiveConversationId(payload.conversation_id);
          }
          if (payload?.done) {
            refreshConversations();
          }
          if (typeof payload?.error === "string" && payload.error.trim()) {
            streamError = payload.error.trim();
            break;
          }
          if (typeof payload?.delta === "string" && payload.delta) {
            accumulated += payload.delta;
            if (messageId === null) {
              messageId = `olympia-${currentRequest}`;
              setIsLoading(false);
              setMessages((current) => [
                ...current,
                {
                  id: messageId,
                  role: "olympia",
                  text: accumulated,
                  sentAt: new Date().toISOString(),
                },
              ]);
            } else {
              const snapshot = accumulated;
              const targetId = messageId;
              setMessages((current) =>
                current.map((item) => (item.id === targetId ? { ...item, text: snapshot } : item)),
              );
            }
          }
        }
        if (streamError) {
          break;
        }
      }

      if (currentRequest !== requestId.current) {
        return;
      }
      if (streamError) {
        throw new Error(streamError);
      }
      if (!accumulated.trim()) {
        throw new Error("Aucune réponse reçue.");
      }
    } catch (error) {
      if (currentRequest !== requestId.current) {
        return;
      }
      setIsLoading(false);
      const text = error instanceof Error && error.message ? error.message : "Erreur réseau";
      setMessages((current) => [
        ...current,
        {
          role: "olympia",
          text,
          isError: true,
          sentAt: new Date().toISOString(),
        },
      ]);
    } finally {
      if (currentRequest === requestId.current) {
        setIsLoading(false);
      }
    }
  }

  function composeAndSend(generalText = inputValue) {
    const message = composeOutgoingMessage(generalText, pendingQuestions, smartAnswers);
    if ((!message.trim() && !selectedFile) || isLoading) {
      return;
    }
    setSmartAnswers({});
    handleSend(message);
  }

  function onSubmit(event) {
    event.preventDefault();
    composeAndSend(inputValue);
  }

  if (auth.checking) {
    return (
      <div className="flex h-dvh w-full items-center justify-center bg-[#0a0a0a] text-sm text-gray-400" style={UI_FONT}>
        Vérification de la session...
      </div>
    );
  }

  if (!auth.token || !auth.user) {
    return (
      <AuthView
        apiBaseUrl={API_BASE_URL}
        initialError={oauthError}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  const activeWallpaperClass = `olympia-wallpaper-${uiSettings.chatWallpaper || "performance"}`;
  const firstName = String(auth.user?.nom || "").trim().split(/\s+/)[0] || "Athlète";
  const isChatView = activeView === "chat";

  return (
    <div
      className="relative flex h-dvh w-full max-w-full select-none overflow-hidden bg-[#0a0a0a] text-white"
      style={UI_FONT}
    >
      {uiSettings.ambientGlow ? (
        <>
          <div
            className="pointer-events-none absolute left-[-8rem] top-1/4 z-0 h-[28rem] w-[28rem] rounded-full bg-red-950/25 blur-[130px]"
            aria-hidden="true"
          />
          <div
            className="pointer-events-none absolute right-[-6rem] top-1/3 z-0 h-[30rem] w-[30rem] rounded-full bg-red-900/15 blur-[130px]"
            aria-hidden="true"
          />
        </>
      ) : null}

      <HistorySidebar
        isOpen={isHistoryOpen}
        activeView={activeView}
        user={auth.user}
        conversations={conversations}
        activeConversationId={activeConversationId}
        isLoading={isHistoryLoading}
        searchQuery={historySearch}
        onSearchChange={setHistorySearch}
        onClose={() => setIsHistoryOpen(false)}
        onNewChat={() => {
          handleNewChat();
          closeHistoryOnMobile();
        }}
        onSelectView={(view) => {
          setActiveView(view);
          closeHistoryOnMobile();
        }}
        onOpenSettings={(tab) => openSettings(tab)}
        onSelectConversation={handleSelectConversation}
        onRenameConversation={handleRenameConversation}
        onTogglePinConversation={handleTogglePinConversation}
        onDeleteConversation={handleDeleteConversation}
      />

      <main
        className={`relative z-10 flex h-dvh min-w-0 flex-1 flex-col overflow-hidden ${
          isChatView ? activeWallpaperClass : ""
        }`}
      >
        {/* Aurore rouge d'accueil (+ jeu de lumière rouge façon Gemini lors d'une demande) */}
        {isChatView && (messages.length === 0 || firstPromptGlow || isLoading) ? (
          <div
            className={`olympia-aurora ${firstPromptGlow || isLoading ? "olympia-aurora--sweep" : ""}`}
            aria-hidden="true"
          />
        ) : null}

        {/* Barre supérieure commune (Coach IA + Programmes), adaptée mobile / ordinateur */}
        <header className="relative z-20 flex w-full shrink-0 items-center justify-between gap-2 px-3 pb-2 pt-[max(0.75rem,env(safe-area-inset-top))] md:px-6 md:pt-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={toggleHistory}
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/[0.04] text-gray-200 backdrop-blur-md transition-colors hover:bg-white/[0.1] hover:text-white ${
                isHistoryOpen ? "md:hidden" : ""
              }`}
              aria-label="Ouvrir le menu et l'historique"
              aria-expanded={isHistoryOpen}
              title="Menu & historique"
            >
              <MenuTwoLinesIcon />
            </button>

            <span
              className={`truncate font-serif text-2xl font-light italic leading-none text-white md:text-3xl ${
                isHistoryOpen ? "md:hidden" : ""
              }`}
              style={DISPLAY_FONT}
            >
              Olympia
            </span>

            {isChatView ? (
              <span
                className="hidden shrink-0 items-center gap-1.5 whitespace-nowrap text-[11px] font-medium text-emerald-500 sm:inline-flex"
                title="Coach IA actif"
              >
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" aria-hidden="true" />
                En ligne
              </span>
            ) : null}
          </div>

          <div className="flex shrink-0 items-center gap-1.5 md:gap-2">
            {isChatView ? (
              <button
                type="button"
                onClick={() => {
                  setActiveView("program");
                  closeHistoryOnMobile();
                }}
                className={`shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-white/10 bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-gray-200 backdrop-blur-md transition-colors hover:bg-white/[0.1] hover:text-white ${
                  isHistoryOpen ? "hidden" : "hidden md:inline-flex"
                }`}
              >
                <Dumbbell size={14} strokeWidth={1.8} className="text-red-400" aria-hidden="true" />
                Programmes
              </button>
            ) : null}

            {!auth.user?.email_verified ? (
              <button
                type="button"
                onClick={() => openSettings("security")}
                className="hidden shrink-0 whitespace-nowrap rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-[11px] font-medium text-amber-200 transition-colors hover:bg-amber-500/20 sm:inline-flex"
              >
                Vérifier mon e-mail
              </button>
            ) : null}

            <button
              type="button"
              onClick={handleNewChat}
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/[0.04] text-gray-200 backdrop-blur-md transition-colors hover:bg-white/[0.1] hover:text-white ${
                isHistoryOpen ? "md:hidden" : ""
              }`}
              aria-label="Nouvelle discussion"
              title="Nouvelle discussion"
            >
              <SquarePen size={17} strokeWidth={1.75} />
            </button>

            <button
              type="button"
              onClick={() => openSettings("profile")}
              className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-600 text-xs font-semibold text-white shadow-inner transition-transform hover:scale-105"
              aria-label="Profil et paramètres"
              title={auth.user?.nom || "Profil & Compte"}
            >
              {getInitials(auth.user?.nom)}
              {!auth.user?.email_verified ? (
                <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border-2 border-[#0a0a0a] bg-amber-400" />
              ) : null}
            </button>
          </div>
        </header>

        {!isChatView ? (
          <div className="relative z-10 min-h-0 flex-1 overflow-hidden">
            <ProgramsView
              apiBaseUrl={API_BASE_URL}
              token={auth.token}
              onUnauthorized={handleLogout}
              onBackToChat={() => setActiveView("chat")}
              onAskCoach={(promptText) => {
                setActiveView("chat");
                handleSend(promptText);
              }}
            />
          </div>
        ) : (
          <>
            {/* Zone de messages scrollable */}
            <div className="relative z-10 flex min-h-0 flex-1 flex-col overflow-y-auto px-3 md:px-6">
              <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col">
                {messages.length === 0 ? (
                  <div className="my-auto flex w-full flex-col items-center gap-7 py-6 md:gap-9">
                    <div className="flex flex-col items-center text-center">
                      <img
                        src="/olympia-logo.svg"
                        alt="Olympia"
                        className="olympia-logo-hero h-28 w-28 sm:h-32 sm:w-32 md:h-40 md:w-40"
                        draggable={false}
                      />
                      <h1
                        className="mt-5 font-serif text-4xl font-light italic leading-tight text-white sm:text-5xl"
                        style={DISPLAY_FONT}
                      >
                        Prêt, {firstName} ?
                      </h1>
                      <p className="mt-2 max-w-sm text-xs leading-relaxed text-gray-400 sm:text-sm">
                        Parle-moi de ta forme, d'un objectif ou d'une séance du jour.
                      </p>
                    </div>

                    <section className="grid w-full grid-cols-2 gap-2.5 md:gap-3.5" aria-label="Suggestions">
                      {SUGGESTIONS.map((suggestion) => {
                        const Icon = suggestion.icon;
                        return (
                          <button
                            key={suggestion.title}
                            type="button"
                            onClick={() => handleSend(suggestion.subtitle)}
                            className="olympia-bubble-assistant cursor-pointer rounded-2xl p-3.5 text-left text-sm transition-transform hover:scale-[1.015] md:rounded-3xl md:p-5"
                          >
                            <Icon className="h-4 w-4 text-red-500 md:h-5 md:w-5" strokeWidth={1.8} aria-hidden="true" />
                            <h2 className="mt-2.5 text-sm font-medium text-white md:mt-3 md:text-base">
                              {suggestion.title}
                            </h2>
                            <p className="mt-1 line-clamp-2 text-xs leading-snug text-gray-400 md:text-[13px]">
                              {suggestion.subtitle}
                            </p>
                          </button>
                        );
                      })}
                    </section>
                  </div>
                ) : (
                  <div
                    className={`flex w-full flex-col py-4 md:py-6 ${uiSettings.density === "compact" ? "gap-3.5" : "gap-5 md:gap-6"}`}
                    aria-live="polite"
                    aria-label="Historique de conversation"
                  >
                    {messages.map((message, index) => {
                      if (message.role === "user") {
                        const parsed = parseStructuredUserMessage(message.text);
                        const segments =
                          parsed.quotes.length > 0
                            ? [
                                ...parsed.quotes.map((item) => ({ question: item.question, text: item.answer })),
                                ...(parsed.general ? [{ question: null, text: parsed.general }] : []),
                              ]
                            : [{ question: null, text: message.text }];
                        return (
                          <article key={`${message.role}-${index}`} className="flex min-w-0 justify-end">
                            <div className="flex w-full min-w-0 max-w-[88%] flex-col items-end gap-2 sm:max-w-[78%]">
                              {segments.map((segment, segIndex) => (
                                <div key={segIndex} className="flex max-w-full flex-col items-end gap-1">
                                  {segment.question ? (
                                    <div className="flex max-w-full items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.05] px-3 py-1 text-[11px] text-gray-400 backdrop-blur-md">
                                      <CornerUpLeft size={11} strokeWidth={2} className="shrink-0 text-red-400" aria-hidden="true" />
                                      <span className="truncate">{segment.question}</span>
                                    </div>
                                  ) : null}
                                  <div
                                    className={`olympia-bubble-user max-w-full rounded-3xl rounded-br-lg text-[15px] font-normal leading-relaxed text-white ${
                                      uiSettings.density === "compact" ? "px-4 py-2.5" : "px-5 py-3"
                                    }`}
                                  >
                                    <p className="m-0 select-text whitespace-pre-wrap [overflow-wrap:anywhere]">
                                      {segment.text}
                                    </p>
                                  </div>
                                </div>
                              ))}
                              {uiSettings.showTimestamps && message.sentAt ? (
                                <time dateTime={message.sentAt} className="px-2 text-[11px] text-gray-500">
                                  {formatMessageTime(message.sentAt)}
                                </time>
                              ) : null}
                            </div>
                          </article>
                        );
                      }

                      return (
                        <article
                          key={`${message.role}-${index}`}
                          className="flex min-w-0 justify-start"
                          role={message.isError ? "alert" : undefined}
                        >
                          <div className="flex w-full min-w-0 max-w-[92%] flex-col gap-2.5 sm:max-w-[82%]">
                            <div
                              className={`olympia-bubble-assistant max-w-full rounded-3xl rounded-bl-lg text-gray-100 ${
                                uiSettings.density === "compact" ? "px-4 py-2.5" : "px-5 py-4"
                              }`}
                            >
                              {message.isError ? (
                                <p className="m-0 select-text whitespace-pre-wrap text-sm text-red-400 [overflow-wrap:anywhere]">
                                  {message.text}
                                </p>
                              ) : (
                                <>
                                  <OlympiaMarkdown text={message.text} />
                                  <OlympiaMessageActions text={message.text} />
                                </>
                              )}
                            </div>
                            {uiSettings.showTimestamps && message.sentAt ? (
                              <time dateTime={message.sentAt} className="-mt-1 px-2 text-[11px] text-gray-500">
                                {formatMessageTime(message.sentAt)}
                              </time>
                            ) : null}
                            {uiSettings.smartReplies && index === messages.length - 1 && pendingQuestions.length > 0 ? (
                              <div className="flex w-full min-w-0 flex-col gap-2">
                                {pendingQuestions.map((question, questionIndex) => (
                                  <label
                                    key={`${questionIndex}-${question}`}
                                    className="olympia-bubble-assistant block cursor-text rounded-2xl px-4 py-2.5 transition-colors focus-within:border-red-400/40"
                                  >
                                    <span className="flex items-start gap-1.5 text-[12px] leading-snug text-gray-400">
                                      <CornerUpLeft size={12} strokeWidth={2} className="mt-0.5 shrink-0 text-red-400" aria-hidden="true" />
                                      <span className="line-clamp-2">{question}</span>
                                    </span>
                                    <input
                                      type="text"
                                      value={smartAnswers[questionIndex] ?? ""}
                                      onChange={(event) =>
                                        setSmartAnswers((current) => ({
                                          ...current,
                                          [questionIndex]: event.target.value,
                                        }))
                                      }
                                      onKeyDown={(event) => {
                                        if (event.key === "Enter") {
                                          event.preventDefault();
                                          composeAndSend(inputValue);
                                        }
                                      }}
                                      placeholder="Ta réponse…"
                                      aria-label={questionPlaceholder(question)}
                                      className="mt-1.5 w-full bg-transparent text-base text-white placeholder:text-gray-500 focus:outline-none md:text-sm"
                                    />
                                  </label>
                                ))}
                              </div>
                            ) : null}
                          </div>
                        </article>
                      );
                    })}
                    {isLoading ? (
                      <article className="flex justify-start px-1 py-2" role="status" aria-label="Olympia réfléchit">
                        <OlympicRingsThinking />
                      </article>
                    ) : null}
                    <div ref={messagesEndRef} />
                  </div>
                )}
              </div>
            </div>

            {/* Zone de saisie flottante */}
            <form
              className="relative z-20 mx-auto w-full max-w-3xl flex-shrink-0 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2 md:px-6"
              onSubmit={onSubmit}
            >
              {selectedFile ? (
                <div className="olympia-bubble-assistant mb-2.5 flex w-fit items-center gap-2 rounded-full px-3.5 py-1.5 text-xs text-gray-200">
                  <Paperclip size={13} aria-hidden="true" />
                  <span className="max-w-[14rem] truncate">{selectedFile.name}</span>
                  <button
                    type="button"
                    onClick={clearSelectedFile}
                    className="text-gray-400 transition-colors hover:text-white"
                    aria-label="Retirer le fichier"
                  >
                    <X size={13} />
                  </button>
                </div>
              ) : null}
              <div
                className={`olympia-bubble-assistant flex w-full min-w-0 items-center gap-2 rounded-full p-1.5 transition-shadow md:gap-3 md:p-2 ${
                  firstPromptGlow || isLoading ? "olympia-composer-active" : ""
                }`}
              >
                <input ref={fileInputRef} type="file" className="hidden" onChange={handleFileSelect} />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="ml-2 shrink-0 text-gray-300 transition-colors hover:text-white md:ml-3"
                  aria-label="Pièce jointe"
                >
                  <Paperclip size={18} strokeWidth={1.75} />
                </button>
                <label htmlFor="chat-input" className="sr-only">
                  Votre message
                </label>
                <input
                  id="chat-input"
                  name="message"
                  type="text"
                  value={inputValue}
                  onChange={(event) => setInputValue(event.target.value)}
                  onKeyDown={(event) => {
                    if (uiSettings.sendKey === "ctrl+enter" && event.key === "Enter" && !event.ctrlKey && !event.metaKey) {
                      event.preventDefault();
                    } else if (uiSettings.sendKey === "ctrl+enter" && event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
                      event.preventDefault();
                      composeAndSend(inputValue);
                    }
                  }}
                  placeholder={
                    uiSettings.sendKey === "ctrl+enter"
                      ? "Demandez à Olympia... (Ctrl+Entrée)"
                      : "Demandez à Olympia..."
                  }
                  className="min-h-11 min-w-0 flex-1 select-text bg-transparent text-base text-white placeholder:text-gray-400 focus:outline-none md:min-h-10 md:text-sm"
                />
                <AudioRecorder
                  compact
                  apiBaseUrl={API_BASE_URL}
                  token={auth.token}
                  onUnauthorized={handleLogout}
                  onTranscriptionResult={(transcribed) =>
                    setInputValue((current) => (current.trim() ? `${current.trim()} ${transcribed}` : transcribed))
                  }
                />
                <button
                  type="submit"
                  disabled={isLoading}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-red-600 text-white shadow-[0_0_20px_rgba(220,38,38,0.4)] transition-all hover:bg-red-500 disabled:opacity-40 md:h-10 md:w-10"
                  aria-label="Envoyer"
                >
                  <ArrowUp size={18} strokeWidth={2.2} />
                </button>
              </div>
              <p className="mt-2 text-center text-[10px] text-gray-500">Olympia peut se tromper...</p>
            </form>
          </>
        )}
      </main>

      <SettingsModal
        isOpen={isSettingsOpen}
        initialTab={settingsInitialTab}
        apiBaseUrl={API_BASE_URL}
        token={auth.token}
        user={auth.user}
        uiSettings={uiSettings}
        onUiSettingsChange={handleUiSettingsChange}
        onClose={() => setIsSettingsOpen(false)}
        onUserUpdated={(updatedUser) =>
          setAuth((current) => ({ ...current, user: updatedUser }))
        }
        onLoggedOut={handleLogout}
      />
    </div>
  );
}

export default App;
