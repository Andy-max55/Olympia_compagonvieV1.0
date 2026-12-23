import { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Dumbbell,
  Loader2,
  MessageSquare,
  Pencil,
  Pin,
  PinOff,
  Search,
  Settings,
  Sparkles,
  SquarePen,
  Trash2,
  X,
} from "lucide-react";

const DISPLAY_FONT = { fontFamily: '"Cormorant Garamond", Georgia, serif' };

function getInitials(name) {
  const parts = String(name || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "OL";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function MenuLinesIcon() {
  return (
    <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true">
      <line x1="4" y1="9" x2="20" y2="9" />
      <line x1="4" y1="15" x2="15" y2="15" />
    </svg>
  );
}

function NavRow({ icon: Icon, label, active, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      className={`flex w-full items-center gap-3 rounded-full px-4 py-2.5 text-left text-[15px] transition-colors ${
        active
          ? "bg-white/[0.1] font-medium text-white"
          : "text-gray-300 hover:bg-white/[0.06] hover:text-white"
      }`}
    >
      <Icon size={17} strokeWidth={1.8} className={active ? "text-red-400" : "text-gray-400"} aria-hidden="true" />
      {label}
    </button>
  );
}

function HistorySidebar({
  isOpen,
  activeView = "chat",
  user = null,
  conversations,
  activeConversationId,
  isLoading,
  searchQuery,
  onSearchChange,
  onClose,
  onNewChat,
  onSelectView,
  onOpenSettings,
  onSelectConversation,
  onRenameConversation,
  onTogglePinConversation,
  onDeleteConversation,
}) {
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [editingTitle, setEditingTitle] = useState("");
  const searchInputRef = useRef(null);
  const editInputRef = useRef(null);

  useEffect(() => {
    if (!isOpen) {
      setEditingId(null);
    }
  }, [isOpen]);

  useEffect(() => {
    if (isOpen && isSearchOpen) {
      const timer = window.setTimeout(() => searchInputRef.current?.focus(), 80);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [isOpen, isSearchOpen]);

  useEffect(() => {
    if (editingId) {
      editInputRef.current?.focus();
      editInputRef.current?.select();
    }
  }, [editingId]);

  // Épinglées en premier, comme sur Gemini.
  const orderedConversations = useMemo(() => {
    const pinned = conversations.filter((conv) => conv.is_pinned);
    const others = conversations.filter((conv) => !conv.is_pinned);
    return [...pinned, ...others];
  }, [conversations]);

  function startEditing(conv, event) {
    event.stopPropagation();
    setEditingId(conv.id);
    setEditingTitle(conv.title);
  }

  function commitEdit(convId) {
    const trimmed = editingTitle.trim();
    if (trimmed) {
      onRenameConversation(convId, trimmed);
    }
    setEditingId(null);
  }

  function handleSearchToggle() {
    setIsSearchOpen((prev) => {
      if (prev && searchQuery) {
        onSearchChange("");
      }
      return !prev;
    });
  }

  return (
    <>
      {/* Voile mobile uniquement : toucher en dehors referme le menu */}
      <div
        className={`fixed inset-0 z-40 bg-black/45 backdrop-blur-[2px] transition-opacity duration-300 md:hidden ${
          isOpen ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Mobile : tiroir verre dépoli (style Gemini Android). Ordinateur : colonne latérale intégrée et repliable. */}
      <aside
        className={`olympia-glass-drawer fixed inset-y-0 left-0 z-50 flex w-[86vw] max-w-[340px] flex-col overflow-hidden transition-[transform,width] duration-300 ease-out md:static md:z-20 md:h-full md:max-w-none md:shrink-0 md:translate-x-0 ${
          isOpen
            ? "translate-x-0 md:w-72"
            : "pointer-events-none -translate-x-full md:w-0 md:border-r-0"
        }`}
        aria-hidden={!isOpen}
        inert={!isOpen}
        aria-label="Menu et historique des conversations"
      >
        <div className="flex h-full w-[86vw] max-w-[340px] flex-col md:w-72 md:max-w-none">
          {/* En-tête : repli (PC) + Olympia + recherche + fermer (mobile) */}
          <div className="flex shrink-0 items-center justify-between px-3 pb-2 pt-[max(1rem,env(safe-area-inset-top))] md:pt-4">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onClose}
                className="hidden h-10 w-10 items-center justify-center rounded-full text-gray-300 transition-colors hover:bg-white/[0.08] hover:text-white md:flex"
                aria-label="Replier le menu"
                title="Replier le menu"
              >
                <MenuLinesIcon />
              </button>
              <span
                className="pl-2 text-2xl font-light italic leading-none text-white md:pl-0"
                style={DISPLAY_FONT}
              >
                Olympia
              </span>
            </div>
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={handleSearchToggle}
                className={`flex h-10 w-10 items-center justify-center rounded-full transition-colors ${
                  isSearchOpen
                    ? "bg-white/10 text-white"
                    : "text-gray-300 hover:bg-white/[0.08] hover:text-white"
                }`}
                aria-label="Rechercher dans l'historique"
                aria-expanded={isSearchOpen}
              >
                <Search size={19} strokeWidth={1.75} />
              </button>
              <button
                type="button"
                onClick={onClose}
                className="flex h-10 w-10 items-center justify-center rounded-full text-gray-300 transition-colors hover:bg-white/[0.08] hover:text-white md:hidden"
                aria-label="Fermer le menu"
              >
                <X size={20} strokeWidth={1.75} />
              </button>
            </div>
          </div>

          {isSearchOpen ? (
            <div className="shrink-0 px-4 pb-3">
              <div className="flex items-center gap-2 rounded-full border border-white/10 bg-black/30 px-3.5 py-2 focus-within:border-white/25">
                <Search size={14} className="shrink-0 text-gray-500" aria-hidden="true" />
                <input
                  ref={searchInputRef}
                  type="search"
                  value={searchQuery}
                  onChange={(event) => onSearchChange(event.target.value)}
                  placeholder="Rechercher une discussion…"
                  aria-label="Rechercher dans l'historique"
                  className="w-full min-w-0 bg-transparent text-xs text-white placeholder:text-gray-500 focus:outline-none"
                />
                {searchQuery ? (
                  <button
                    type="button"
                    onClick={() => onSearchChange("")}
                    className="shrink-0 text-gray-500 hover:text-white"
                    aria-label="Effacer la recherche"
                  >
                    <X size={13} />
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}

          {/* Accès rapides, façon Gemini : lignes sobres sans cadre */}
          <nav className="flex shrink-0 flex-col gap-0.5 px-3 pb-1" aria-label="Espaces Olympia">
            <NavRow icon={Sparkles} label="Coach IA" active={activeView === "chat"} onClick={() => onSelectView?.("chat")} />
            <NavRow icon={Dumbbell} label="Programmes" active={activeView === "program"} onClick={() => onSelectView?.("program")} />
          </nav>

          <p className="shrink-0 px-6 pb-1 pt-4 text-[11px] font-medium uppercase tracking-[0.14em] text-gray-500">
            Discussions
          </p>

          {/* Liste aérée : titres nets, épingle à droite */}
          <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-4">
            {isLoading ? (
              <div className="flex items-center justify-center gap-2 py-12 text-xs text-gray-400">
                <Loader2 size={14} className="animate-spin" aria-hidden="true" />
                Chargement…
              </div>
            ) : orderedConversations.length === 0 ? (
              <div className="px-4 py-10 text-center">
                <MessageSquare size={22} className="mx-auto mb-2 text-gray-500" aria-hidden="true" />
                <p className="text-xs text-gray-400">
                  {searchQuery
                    ? `Aucun résultat pour « ${searchQuery} ».`
                    : "Aucune discussion enregistrée."}
                </p>
                {!searchQuery ? (
                  <p className="mt-1 text-[11px] text-gray-500">
                    Tes échanges avec Olympia apparaîtront ici automatiquement.
                  </p>
                ) : null}
              </div>
            ) : (
              <ul className="flex flex-col gap-0.5" role="list">
                {orderedConversations.map((conv) => {
                  const isActive = conv.id === activeConversationId && activeView === "chat";
                  const isEditing = editingId === conv.id;

                  return (
                    <li
                      key={conv.id}
                      className={`group relative flex items-center gap-1 rounded-full pl-4 pr-2 transition-colors ${
                        isActive
                          ? "bg-white/[0.1] text-white"
                          : "text-gray-200 hover:bg-white/[0.06] hover:text-white"
                      }`}
                    >
                      {isEditing ? (
                        <form
                          className="flex w-full items-center gap-1.5 py-1.5"
                          onSubmit={(event) => {
                            event.preventDefault();
                            commitEdit(conv.id);
                          }}
                        >
                          <input
                            ref={editInputRef}
                            type="text"
                            maxLength={120}
                            value={editingTitle}
                            onChange={(event) => setEditingTitle(event.target.value)}
                            onKeyDown={(event) => {
                              if (event.key === "Escape") {
                                setEditingId(null);
                              }
                            }}
                            className="min-w-0 flex-1 rounded-full border border-white/20 bg-black/40 px-3 py-1.5 text-xs text-white focus:outline-none"
                          />
                          <button
                            type="submit"
                            className="rounded-full p-1.5 text-emerald-400 hover:bg-white/10"
                            aria-label="Valider le titre"
                          >
                            <Check size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="rounded-full p-1.5 text-gray-400 hover:bg-white/10"
                            aria-label="Annuler"
                          >
                            <X size={14} />
                          </button>
                        </form>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => onSelectConversation(conv.id)}
                            className="min-w-0 flex-1 py-2.5 text-left"
                          >
                            <span className={`block truncate text-[15px] leading-snug ${isActive ? "font-medium" : "font-normal"}`}>
                              {conv.title}
                            </span>
                          </button>

                          {/* Épingle toujours visible si épinglé (comme Gemini), actions complètes au survol / si actif */}
                          <div className="flex shrink-0 items-center">
                            {conv.is_pinned ? (
                              <button
                                type="button"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  onTogglePinConversation(conv.id, false);
                                }}
                                title="Désépingler"
                                aria-label="Désépingler"
                                className="rounded-full p-1.5 text-gray-300 hover:bg-white/10 hover:text-white"
                              >
                                <Pin size={14} strokeWidth={1.7} />
                              </button>
                            ) : null}
                            <div
                              className={`flex items-center transition-opacity ${
                                isActive
                                  ? "opacity-100"
                                  : "w-0 overflow-hidden opacity-0 group-hover:w-auto group-hover:opacity-100 focus-within:w-auto focus-within:opacity-100"
                              }`}
                            >
                              {!conv.is_pinned ? (
                                <button
                                  type="button"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    onTogglePinConversation(conv.id, true);
                                  }}
                                  title="Épingler"
                                  aria-label="Épingler"
                                  className="rounded-full p-1.5 text-gray-400 hover:bg-white/10 hover:text-white"
                                >
                                  <PinOff size={13} />
                                </button>
                              ) : null}
                              <button
                                type="button"
                                onClick={(event) => startEditing(conv, event)}
                                title="Renommer"
                                aria-label="Renommer"
                                className="rounded-full p-1.5 text-gray-400 hover:bg-white/10 hover:text-white"
                              >
                                <Pencil size={13} />
                              </button>
                              <button
                                type="button"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  onDeleteConversation(conv.id);
                                }}
                                title="Supprimer"
                                aria-label="Supprimer"
                                className="rounded-full p-1.5 text-gray-400 hover:bg-red-500/20 hover:text-red-400"
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          </div>
                        </>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* Barre basse façon Gemini : engrenage + profil à gauche, pilule « Discuter » à droite */}
          <div className="flex shrink-0 items-center justify-between px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onOpenSettings?.("general")}
                className="flex h-11 w-11 items-center justify-center rounded-full border border-white/10 bg-white/[0.06] text-gray-200 transition-colors hover:bg-white/[0.12] hover:text-white"
                aria-label="Paramètres"
                title="Paramètres"
              >
                <Settings size={19} strokeWidth={1.75} />
              </button>
              {user ? (
                <button
                  type="button"
                  onClick={() => onOpenSettings?.("profile")}
                  className="relative flex h-11 w-11 items-center justify-center rounded-full bg-red-600 text-xs font-semibold text-white shadow-inner transition-transform hover:scale-105"
                  aria-label="Profil et compte"
                  title={user.nom || "Profil & Compte"}
                >
                  {getInitials(user.nom)}
                  {!user.email_verified ? (
                    <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border-2 border-[#0c0c10] bg-amber-400" />
                  ) : null}
                </button>
              ) : null}
            </div>

            <button
              type="button"
              onClick={onNewChat}
              className="flex h-11 items-center gap-2 rounded-full bg-red-600 px-5 text-sm font-medium text-white shadow-[0_6px_22px_rgba(220,38,38,0.4)] transition-all hover:bg-red-500 active:scale-[0.98]"
            >
              <SquarePen size={16} strokeWidth={2} aria-hidden="true" />
              Discuter
            </button>
          </div>
        </div>
      </aside>
    </>
  );
}

export default HistorySidebar;
