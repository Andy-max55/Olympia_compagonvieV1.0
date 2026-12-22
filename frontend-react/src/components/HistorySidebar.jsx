import { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Loader2,
  MessageSquare,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";

function groupConversationsByDate(conversations) {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfYesterday = startOfToday - 86400000;
  const startOfWeek = startOfToday - 7 * 86400000;

  const groups = {
    pinned: [],
    today: [],
    yesterday: [],
    week: [],
    older: [],
  };

  for (const conv of conversations) {
    if (conv.is_pinned) {
      groups.pinned.push(conv);
      continue;
    }
    const ts = new Date(conv.updated_at).getTime();
    if (Number.isNaN(ts) || ts >= startOfToday) {
      groups.today.push(conv);
    } else if (ts >= startOfYesterday) {
      groups.yesterday.push(conv);
    } else if (ts >= startOfWeek) {
      groups.week.push(conv);
    } else {
      groups.older.push(conv);
    }
  }

  return [
    { key: "pinned", label: "Épinglées", items: groups.pinned },
    { key: "today", label: "Aujourd'hui", items: groups.today },
    { key: "yesterday", label: "Hier", items: groups.yesterday },
    { key: "week", label: "7 derniers jours", items: groups.week },
    { key: "older", label: "Plus ancien", items: groups.older },
  ].filter((section) => section.items.length > 0);
}

function HistorySidebar({
  isOpen,
  conversations,
  activeConversationId,
  isLoading,
  searchQuery,
  onSearchChange,
  onClose,
  onNewChat,
  onSelectConversation,
  onRenameConversation,
  onTogglePinConversation,
  onDeleteConversation,
}) {
  const [editingId, setEditingId] = useState(null);
  const [editingTitle, setEditingTitle] = useState("");
  const searchInputRef = useRef(null);
  const editInputRef = useRef(null);

  useEffect(() => {
    if (isOpen) {
      const timer = window.setTimeout(() => searchInputRef.current?.focus(), 180);
      return () => window.clearTimeout(timer);
    }
    setEditingId(null);
    return undefined;
  }, [isOpen]);

  useEffect(() => {
    if (editingId) {
      editInputRef.current?.focus();
      editInputRef.current?.select();
    }
  }, [editingId]);

  const sections = useMemo(() => groupConversationsByDate(conversations), [conversations]);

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

  return (
    <aside
      className={`fixed bottom-0 left-16 top-0 z-40 flex w-72 flex-col border-r border-white/10 bg-[#0d0d0f]/95 backdrop-blur-2xl transition-transform duration-300 ease-out md:left-60 md:w-80 ${
        isOpen
          ? "translate-x-0 shadow-2xl shadow-black/60"
          : "pointer-events-none -translate-x-[calc(100%+4rem)] md:-translate-x-[calc(100%+15rem)]"
      }`}
      aria-hidden={!isOpen}
      inert={!isOpen}
      aria-label="Historique des conversations"
    >
      {/* En-tête */}
      <div className="flex shrink-0 items-center justify-between border-b border-white/5 px-4 py-4">
        <h2 className="text-sm font-semibold tracking-wide text-white">Discussions</h2>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg p-1.5 text-gray-400 transition-colors hover:bg-white/5 hover:text-white"
          aria-label="Fermer l'historique"
        >
          <X size={16} />
        </button>
      </div>

      {/* Nouvelle discussion + Barre de recherche */}
      <div className="flex shrink-0 flex-col gap-3 px-3 pt-3">
        <button
          type="button"
          onClick={onNewChat}
          className="flex w-full items-center justify-center gap-2 rounded-2xl border border-white/10 bg-white/[0.05] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-red-600/90 hover:border-red-500/40"
        >
          <Plus size={16} strokeWidth={2} aria-hidden="true" />
          Nouvelle discussion
        </button>

        <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-black/40 px-3 py-2 focus-within:border-white/25">
          <Search size={15} className="shrink-0 text-gray-500" aria-hidden="true" />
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

      {/* Liste groupée */}
      <div className="mt-3 min-h-0 flex-1 overflow-y-auto px-2 pb-4">
        {isLoading ? (
          <div className="flex items-center justify-center gap-2 py-10 text-xs text-gray-400">
            <Loader2 size={14} className="animate-spin" aria-hidden="true" />
            Chargement…
          </div>
        ) : sections.length === 0 ? (
          <div className="px-4 py-10 text-center">
            <MessageSquare size={22} className="mx-auto mb-2 text-gray-600" aria-hidden="true" />
            <p className="text-xs text-gray-400">
              {searchQuery
                ? `Aucun résultat pour « ${searchQuery} ».`
                : "Aucune discussion enregistrée."}
            </p>
            {!searchQuery ? (
              <p className="mt-1 text-[11px] text-gray-600">
                Tes échanges avec Olympia apparaîtront ici automatiquement.
              </p>
            ) : null}
          </div>
        ) : (
          <div className="flex flex-col gap-5">
            {sections.map((section) => (
              <div key={section.key} className="flex flex-col gap-0.5">
                <p className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-gray-500">
                  {section.label}
                </p>
                {section.items.map((conv) => {
                  const isActive = conv.id === activeConversationId;
                  const isEditing = editingId === conv.id;

                  return (
                    <div
                      key={conv.id}
                      className={`group relative flex items-center gap-2 rounded-xl px-2.5 py-2 transition-colors ${
                        isActive
                          ? "bg-red-600/15 text-white ring-1 ring-red-500/25"
                          : "text-gray-300 hover:bg-white/[0.06] hover:text-white"
                      }`}
                    >
                      {isEditing ? (
                        <form
                          className="flex w-full items-center gap-1.5"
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
                            className="min-w-0 flex-1 rounded-lg border border-white/20 bg-black/50 px-2 py-1 text-xs text-white focus:outline-none"
                          />
                          <button
                            type="submit"
                            className="rounded-md p-1 text-green-400 hover:bg-white/10"
                            aria-label="Valider le titre"
                          >
                            <Check size={13} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="rounded-md p-1 text-gray-400 hover:bg-white/10"
                            aria-label="Annuler"
                          >
                            <X size={13} />
                          </button>
                        </form>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => onSelectConversation(conv.id)}
                            className="flex min-w-0 flex-1 items-start gap-2.5 text-left"
                          >
                            {conv.is_pinned ? (
                              <Pin
                                size={13}
                                className="mt-0.5 shrink-0 text-red-400"
                                aria-hidden="true"
                              />
                            ) : (
                              <MessageSquare
                                size={13}
                                className={`mt-0.5 shrink-0 ${
                                  isActive ? "text-red-400" : "text-gray-500"
                                }`}
                                aria-hidden="true"
                              />
                            )}
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-xs font-medium leading-snug">
                                {conv.title}
                              </span>
                              {conv.preview ? (
                                <span className="block truncate text-[11px] text-gray-500">
                                  {conv.preview}
                                </span>
                              ) : null}
                            </span>
                          </button>

                          <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                            <button
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation();
                                onTogglePinConversation(conv.id, !conv.is_pinned);
                              }}
                              title={conv.is_pinned ? "Désépingler" : "Épingler"}
                              aria-label={conv.is_pinned ? "Désépingler" : "Épingler"}
                              className="rounded-md p-1 text-gray-400 hover:bg-white/10 hover:text-white"
                            >
                              {conv.is_pinned ? <PinOff size={12} /> : <Pin size={12} />}
                            </button>
                            <button
                              type="button"
                              onClick={(event) => startEditing(conv, event)}
                              title="Renommer"
                              aria-label="Renommer"
                              className="rounded-md p-1 text-gray-400 hover:bg-white/10 hover:text-white"
                            >
                              <Pencil size={12} />
                            </button>
                            <button
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation();
                                onDeleteConversation(conv.id);
                              }}
                              title="Supprimer"
                              aria-label="Supprimer"
                              className="rounded-md p-1 text-gray-400 hover:bg-red-500/20 hover:text-red-400"
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
}

export default HistorySidebar;
