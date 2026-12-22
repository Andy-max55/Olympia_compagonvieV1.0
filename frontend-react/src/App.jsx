import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  ArrowUp,
  Clock,
  Dumbbell,
  Flame,
  Heart,
  Paperclip,
  Plus,
  Settings,
  Timer,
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
    <div className="olympia-markdown select-text text-sm font-normal leading-relaxed text-gray-200">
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
    <div className="flex items-center gap-3.5" aria-hidden="true">
      <svg
        className="olympia-thinking-logo h-7 w-11 shrink-0 text-red-500"
        viewBox="0 0 88 54"
        fill="none"
      >
        <circle className="olympia-thinking-ring" cx="20" cy="18" r="14" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
        <circle className="olympia-thinking-ring" cx="32" cy="32" r="14" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
        <circle className="olympia-thinking-ring" cx="44" cy="18" r="14" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
        <circle className="olympia-thinking-ring" cx="56" cy="32" r="14" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
        <circle className="olympia-thinking-ring" cx="68" cy="18" r="14" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
      </svg>
      <span className="text-xs tracking-wide text-gray-400">Olympia réfléchit…</span>
    </div>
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
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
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
      setIsHistoryOpen(false);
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
      setIsHistoryOpen(false);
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
    setIsHistoryOpen(false);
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

  return (
    <div
      className="relative flex h-dvh w-full max-w-full select-none overflow-hidden bg-[#0a0a0a] text-white"
      style={UI_FONT}
    >
      {uiSettings.ambientGlow ? (
        <>
          <div
            className="pointer-events-none absolute left-[-8rem] top-1/3 z-0 h-[28rem] w-[28rem] rounded-full bg-cyan-900/10 blur-[120px]"
            aria-hidden="true"
          />
          <div
            className="pointer-events-none absolute right-[-6rem] top-1/4 z-0 h-[32rem] w-[32rem] rounded-full bg-red-900/20 blur-[120px]"
            aria-hidden="true"
          />
        </>
      ) : null}

      <aside
        className="z-30 flex h-full w-16 shrink-0 flex-col justify-between border-r border-white/[0.06] bg-[#0b0d10]/90 py-5 backdrop-blur-xl md:w-60 md:px-4"
        aria-label="Navigation"
      >
        <div className="flex flex-col items-center gap-7 md:items-stretch">
          <div className="flex flex-col items-center gap-2 md:flex-row md:items-center md:gap-3 md:px-1">
            <OlympicRings />
            <div className="hidden min-w-0 md:block">
              <p className="font-serif text-xl font-light italic leading-none text-white" style={DISPLAY_FONT}>
                Olympia
              </p>
              <p className="mt-1 truncate text-[9px] font-semibold uppercase tracking-[0.18em] text-gray-500">
                L'intelligence du mouvement
              </p>
            </div>
          </div>

          <nav className="flex w-full flex-col items-center gap-2 md:items-stretch" aria-label="Votre espace">
            <p className="hidden px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-[0.2em] text-gray-500 md:block">
              Votre espace
            </p>

            <button
              type="button"
              onClick={handleNewChat}
              className={`relative flex items-center justify-center gap-3 rounded-xl p-2.5 text-sm font-medium transition-all md:justify-start md:px-3 ${
                activeView === "chat" && !isHistoryOpen
                  ? "bg-white/[0.06] text-white"
                  : "text-gray-400 hover:bg-white/[0.04] hover:text-white"
              }`}
              aria-label="Coach IA"
              title="Coach IA"
            >
              {activeView === "chat" && !isHistoryOpen ? (
                <span className="absolute left-0 top-2 bottom-2 hidden w-0.5 rounded-full bg-red-500 md:block" aria-hidden="true" />
              ) : null}
              <Plus size={18} strokeWidth={1.75} className={activeView === "chat" && !isHistoryOpen ? "text-red-400" : ""} />
              <span className="hidden md:inline">Coach IA</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveView("program");
                setIsHistoryOpen(false);
              }}
              className={`relative flex items-center justify-center gap-3 rounded-xl p-2.5 text-sm font-medium transition-all md:justify-start md:px-3 ${
                activeView === "program"
                  ? "bg-white/[0.06] text-white"
                  : "text-gray-400 hover:bg-white/[0.04] hover:text-white"
              }`}
              aria-label="Programmes"
              title="Programmes"
            >
              {activeView === "program" ? (
                <span className="absolute left-0 top-2 bottom-2 hidden w-0.5 rounded-full bg-red-500 md:block" aria-hidden="true" />
              ) : null}
              <Dumbbell size={18} strokeWidth={1.75} className={activeView === "program" ? "text-red-400" : ""} />
              <span className="hidden md:inline">Programmes</span>
            </button>

            <button
              type="button"
              onClick={toggleHistory}
              className={`relative flex items-center justify-center gap-3 rounded-xl p-2.5 text-sm font-medium transition-all md:justify-start md:px-3 ${
                isHistoryOpen
                  ? "bg-white/[0.06] text-white"
                  : "text-gray-400 hover:bg-white/[0.04] hover:text-white"
              }`}
              aria-label="Discussions"
              aria-expanded={isHistoryOpen}
              title="Discussions"
            >
              {isHistoryOpen ? (
                <span className="absolute left-0 top-2 bottom-2 hidden w-0.5 rounded-full bg-red-500 md:block" aria-hidden="true" />
              ) : null}
              <Clock size={18} strokeWidth={1.75} className={isHistoryOpen ? "text-red-400" : ""} />
              <span className="hidden md:inline">Discussions</span>
              {conversations.length > 0 ? (
                <span className="ml-auto hidden rounded-full bg-white/10 px-1.5 py-0.5 text-[10px] font-medium text-gray-300 md:inline">
                  {conversations.length}
                </span>
              ) : null}
            </button>
          </nav>
        </div>

        <div className="flex flex-col items-center gap-3 md:items-stretch">
          <button
            type="button"
            onClick={() => openSettings("general")}
            className={`flex items-center justify-center gap-3 rounded-xl p-2.5 text-sm font-medium transition-all md:justify-start md:px-3 ${
              isSettingsOpen ? "bg-white/[0.08] text-white" : "text-gray-400 hover:bg-white/[0.04] hover:text-white"
            }`}
            aria-label="Paramètres"
            aria-expanded={isSettingsOpen}
            title="Paramètres"
          >
            <Settings size={18} strokeWidth={1.75} />
            <span className="hidden md:inline">Paramètres</span>
          </button>

          <button
            type="button"
            onClick={() => openSettings("profile")}
            className="flex w-full items-center justify-center gap-2.5 rounded-2xl border border-white/[0.07] bg-white/[0.03] p-1.5 transition-colors hover:border-white/15 hover:bg-white/[0.07] md:justify-start md:px-2.5 md:py-2"
            aria-label="Profil et paramètres du compte"
            title="Profil et compte"
          >
            <span className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-red-600 text-xs font-semibold text-white">
              {getInitials(auth.user?.nom)}
              {!auth.user?.email_verified ? (
                <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border-2 border-[#0b0d10] bg-amber-400" />
              ) : null}
            </span>
            <span className="hidden min-w-0 flex-1 text-left md:block">
              <span className="block truncate text-xs font-medium text-white">
                {auth.user?.nom || "Athlète"}
              </span>
              <span className="block truncate text-[10px] text-gray-500">
                Profil & Compte
              </span>
            </span>
          </button>
        </div>
      </aside>

      <HistorySidebar
        isOpen={isHistoryOpen}
        conversations={conversations}
        activeConversationId={activeConversationId}
        isLoading={isHistoryLoading}
        searchQuery={historySearch}
        onSearchChange={setHistorySearch}
        onClose={() => setIsHistoryOpen(false)}
        onNewChat={() => {
          handleNewChat();
          setIsHistoryOpen(false);
        }}
        onSelectConversation={handleSelectConversation}
        onRenameConversation={handleRenameConversation}
        onTogglePinConversation={handleTogglePinConversation}
        onDeleteConversation={handleDeleteConversation}
      />

      <main className="relative z-10 flex h-[100dvh] min-w-0 flex-1 flex-col overflow-hidden">
        {activeView === "program" ? (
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
        ) : (
        <div className="mx-auto flex h-full w-full min-w-0 max-w-4xl flex-col px-4 md:px-8">
        <header className="flex w-full shrink-0 items-start justify-between pt-4 md:pt-6">
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-[0.2em] text-red-500">Préparation physique</p>
            <h1 className="font-serif text-5xl font-light italic" style={DISPLAY_FONT}>
              Olympia
            </h1>
          </div>
          <div className="flex items-center gap-2">
            {!auth.user?.email_verified ? (
              <button
                type="button"
                onClick={() => openSettings("security")}
                className="rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-200 transition-colors hover:bg-amber-500/20"
              >
                Vérifier mon e-mail
              </button>
            ) : null}
            <div className="flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-gray-300">
              <span className="h-2 w-2 rounded-full bg-green-500" aria-hidden="true" />
              Coach en ligne
            </div>
          </div>
        </header>

        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        {messages.length === 0 ? (
          <section className="grid w-full grid-cols-2 gap-2 py-3 md:my-auto md:gap-4 md:py-4" aria-label="Suggestions">
            {SUGGESTIONS.map((suggestion) => {
              const Icon = suggestion.icon;
              return (
                <button
                  key={suggestion.title}
                  type="button"
                  onClick={() => handleSend(suggestion.subtitle)}
                  className="cursor-pointer rounded-2xl border border-white/[0.05] bg-white/[0.03] p-3 text-left text-sm backdrop-blur-md transition-all hover:bg-white/[0.05] md:min-h-[120px] md:rounded-3xl md:p-6"
                >
                  <Icon className="h-4 w-4 text-red-500 md:h-[22px] md:w-[22px]" size={22} strokeWidth={1.75} aria-hidden="true" />
                  <h2 className="mt-2 text-sm text-white md:mt-4 md:text-base">{suggestion.title}</h2>
                  <p className="mt-1 line-clamp-3 text-xs leading-snug text-gray-400 md:text-sm">{suggestion.subtitle}</p>
                </button>
              );
            })}
          </section>
        ) : (
          <div
            className={`flex w-full flex-col py-4 ${uiSettings.density === "compact" ? "gap-3" : "gap-6"}`}
            aria-live="polite"
            aria-label="Historique de conversation"
          >
            {messages.map((message, index) =>
              message.role === "user" ? (
                <article key={`${message.role}-${index}`} className="flex min-w-0 justify-end">
                  <div className="flex w-full min-w-0 max-w-full flex-col items-end gap-1.5 sm:max-w-[80%]">
                    <div
                      className={`max-w-full rounded-3xl border border-red-500/20 bg-red-900/20 text-sm font-light leading-relaxed text-gray-100 ${
                        uiSettings.density === "compact" ? "px-4 py-2" : "px-5 py-3"
                      }`}
                    >
                      <p className="m-0 select-text whitespace-pre-wrap [overflow-wrap:anywhere]">{message.text}</p>
                    </div>
                    {uiSettings.showTimestamps && message.sentAt ? (
                      <time dateTime={message.sentAt} className="px-2 text-[11px] text-gray-500">
                        {formatMessageTime(message.sentAt)}
                      </time>
                    ) : null}
                  </div>
                </article>
              ) : (
                <article
                  key={`${message.role}-${index}`}
                  className="flex min-w-0 justify-start"
                  role={message.isError ? "alert" : undefined}
                >
                  <div className="flex w-full min-w-0 max-w-full flex-col gap-3 sm:max-w-[80%]">
                    <div
                      className={`max-w-full rounded-3xl border border-white/[0.05] bg-white/[0.03] text-sm leading-relaxed text-gray-200 backdrop-blur-md ${
                        uiSettings.density === "compact" ? "px-4 py-2" : "px-5 py-3"
                      }`}
                    >
                      {message.isError ? (
                        <p className="m-0 select-text whitespace-pre-wrap text-red-400 [overflow-wrap:anywhere]">{message.text}</p>
                      ) : (
                        <OlympiaMarkdown text={message.text} />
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
                          <input
                            key={`${questionIndex}-${question}`}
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
                            placeholder={questionPlaceholder(question)}
                            aria-label={questionPlaceholder(question)}
                            className="min-h-12 w-full max-w-full rounded-full border border-white/10 bg-white/[0.06] px-4 text-base text-white shadow-sm placeholder:text-gray-500 focus:border-white/25 focus:outline-none md:min-h-11 md:text-sm"
                          />
                        ))}
                      </div>
                    ) : null}
                  </div>
                </article>
              ),
            )}
            {isLoading ? (
              <article className="flex justify-start" role="status" aria-label="Olympia réfléchit">
                <div className="rounded-3xl border border-white/[0.06] bg-white/[0.03] px-5 py-3.5 backdrop-blur-md">
                  <OlympicRingsThinking />
                </div>
              </article>
            ) : null}
            <div ref={messagesEndRef} />
          </div>
        )}
        </div>

        <form className="flex-shrink-0 w-full min-w-0 bg-[#0a0a0a]/80 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur-md" onSubmit={onSubmit}>
          {selectedFile ? (
            <div className="mb-3 flex w-fit items-center gap-2 rounded-lg border border-white/20 bg-white/10 px-3 py-1 text-sm text-gray-300">
              <Paperclip size={14} aria-hidden="true" />
              <span className="max-w-[16rem] truncate">{selectedFile.name}</span>
              <button
                type="button"
                onClick={clearSelectedFile}
                className="text-gray-400 transition-colors hover:text-white"
                aria-label="Retirer le fichier"
              >
                <X size={14} />
              </button>
            </div>
          ) : null}
          <div className="flex w-full min-w-0 items-center gap-2 rounded-full border border-white/10 bg-white/[0.03] p-1.5 shadow-lg backdrop-blur-xl md:gap-3 md:p-2">
            <input ref={fileInputRef} type="file" className="hidden" onChange={handleFileSelect} />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="ml-2 shrink-0 text-gray-400 transition-colors hover:text-white md:ml-4"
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
                  ? "Demandez à Olympia... (Ctrl+Entrée pour envoyer)"
                  : "Demandez à Olympia..."
              }
              className="min-h-12 min-w-0 flex-1 select-text bg-transparent text-base text-white placeholder-gray-500 focus:outline-none md:min-h-10 md:text-sm"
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
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-red-600/90 text-white transition-colors hover:bg-red-500 disabled:opacity-40 md:h-10 md:w-10"
              aria-label="Envoyer"
            >
              <ArrowUp size={18} strokeWidth={2} />
            </button>
          </div>
          <p className="mt-3 text-center text-[10px] text-gray-500">Olympia peut se tromper...</p>
        </form>
        </div>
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
