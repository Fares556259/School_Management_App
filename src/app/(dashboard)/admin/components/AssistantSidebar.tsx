"use client";

import { useState } from "react";
import { History, MessageSquare, Search, SquarePen, Send } from "lucide-react";
import { useLanguage } from "@/lib/translations/LanguageContext";

export type HniaThread = { id: string; title: string; updatedAt: Date; messages: unknown };
export type HniaLog = { id: number | string; description: string; timestamp: Date };

interface Props {
  loading: boolean;
  conversations: HniaThread[];
  logs: HniaLog[];
  busy: boolean;
  activeId: string;
  onSelect: (item: HniaThread) => void;
  onNewChat: () => void;
  usageStats?: { usage: number; quota: number };
}

export default function AssistantSidebar({ loading, conversations, logs, activeId, busy, onSelect, onNewChat, usageStats }: Props) {
  const { locale } = useLanguage();
  const tr = (fr: string, en: string, ar: string) => locale === "fr" ? fr : locale === "ar" ? ar : en;
  const [query, setQuery] = useState("");
  const filtered = conversations.filter(item => item.title.toLowerCase().includes(query.trim().toLowerCase()));
  const date = (value: Date) => new Date(value).toLocaleDateString(locale, { day: "numeric", month: "short" });

  return (
    <aside className="flex h-full min-h-0 w-full flex-col gap-4 border-e border-ink-200 bg-ink-50/70 p-4 text-sm text-ink-600">
      <button type="button" onClick={onNewChat} disabled={busy} className="ss-button-primary w-full gap-2 disabled:opacity-50">
        <SquarePen size={16} />{tr("Nouveau Chat", "New chat", "محادثة جديدة")}
      </button>
      <label className="flex items-center gap-2 rounded-control border border-ink-200 bg-white px-3 focus-within:border-brand-400">
        <Search size={16} />
        <input type="search" value={query} onChange={event => setQuery(event.target.value)}
          aria-label={tr("Rechercher une discussion", "Search chats", "بحث في المحادثات")}
          placeholder={tr("Rechercher", "Search", "بحث")} className="h-10 w-full min-w-0 bg-transparent text-sm outline-none" />
      </label>
      <div className="min-h-0 flex-1 overflow-auto">
        <h2 className="mb-2 px-2 text-xs font-semibold">{tr("Discussions récentes", "Recent chats", "المحادثات الأخيرة")}</h2>
        {loading && <p role="status" className="px-2 py-3 text-xs">{tr("Chargement…", "Loading…", "جارٍ التحميل…")}</p>}
        {!loading && filtered.length === 0 && <p className="px-2 py-3 text-xs">{query ? tr("Aucun résultat", "No results", "لا توجد نتائج") : tr("Aucune discussion ce mois-ci", "No chats this month", "لا توجد محادثات هذا الشهر")}</p>}
        {filtered.map(chat => (
          <button key={chat.id} type="button" disabled={busy} onClick={() => onSelect(chat)} aria-current={activeId === chat.id}
            className="flex w-full items-center gap-2 rounded-control px-2 py-3 text-start text-[13px] hover:bg-white aria-[current=true]:bg-brand-100 aria-[current=true]:text-brand-800">
            <MessageSquare size={15} className="shrink-0" />
            <span className="flex-1 truncate">{chat.title}</span>
            <span className="text-[11px]">{date(chat.updatedAt)}</span>
          </button>
        ))}
        {logs.length > 0 && !query && <section className="mt-5 border-t border-ink-200 pt-4">
          <h2 className="mb-2 flex items-center gap-2 px-2 text-xs font-semibold"><History size={14} />{tr("Activité", "Activity", "النشاط")}</h2>
          {logs.map(log => <details key={log.id} className="px-2 py-2 text-xs">
            <summary className="cursor-pointer truncate">{date(log.timestamp)} · {log.description}</summary>
            <p className="mt-2 break-words leading-relaxed">{log.description}</p>
          </details>)}
        </section>}
      </div>
      {usageStats && <div className="space-y-3 border-t border-ink-200 pt-4 text-xs">
        <div className="flex justify-between">{tr("Messages du jour", "Messages today", "رسائل اليوم")}<span>{usageStats.usage} / {usageStats.quota}</span></div>
        <a href="https://t.me/HniaSnapSchoolBot" target="_blank" rel="noreferrer" className="flex items-center gap-2 text-brand-700 hover:underline"><Send size={14} />{tr("Hnia sur Telegram", "Hnia on Telegram", "هنية على تيليغرام")}</a>
      </div>}
    </aside>
  );
}
