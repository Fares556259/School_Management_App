"use client";

import { useEffect, useState } from "react";
import { History, Maximize2, Minimize2, SquarePen, X } from "lucide-react";
import { useLanguage } from "@/lib/translations/LanguageContext";
import { getConversations } from "../../admin/actions/aiActions";
import SnapAssistant, { type Message } from "../../admin/components/SnapAssistant";
import AssistantSidebar, { type HniaLog, type HniaThread } from "../../admin/components/AssistantSidebar";

interface Props {
  panel?: boolean;
  expanded?: boolean;
  onClose?: () => void;
  onExpand?: () => void;
  history?: HniaThread[];
  logs?: HniaLog[];
  month?: number;
  year?: number;
  usageStats?: { usage: number; quota: number };
}

export default function AssistantClient({
  panel = false, expanded = false, onClose, onExpand, history = [], logs = [],
  month = new Date().getMonth() + 1, year = new Date().getFullYear(), usageStats,
}: Props) {
  const { locale } = useLanguage();
  const tr = (fr: string, en: string, ar: string) => locale === "fr" ? fr : locale === "ar" ? ar : en;
  const [active, setActive] = useState<HniaThread>();
  const [chatKey, setChatKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [saved, setSaved] = useState<HniaThread[]>([]);
  const [recent, setRecent] = useState<HniaThread[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [usage, setUsage] = useState(usageStats);
  const compact = panel && !expanded;
  const chats = [...saved, ...(panel ? recent : history).filter(chat => !saved.some(item => item.id === chat.id))];

  useEffect(() => {
    if (!panel || (!showHistory && !expanded)) return;
    let current = true;
    setLoadingHistory(true);
    getConversations(month, year).then(rows => {
      if (current) setRecent(rows);
    }).catch(() => { if (current) setRecent([]); }).finally(() => { if (current) setLoadingHistory(false); });
    return () => { current = false; };
  }, [panel, showHistory, expanded, month, year]);

  function select(thread?: HniaThread) {
    if (busy) return;
    setShowHistory(false);
    setActive(thread);
    setChatKey(key => key + 1);
  }

  const historyLabel = tr("Historique", "History", "السجل");
  const expandLabel = expanded ? tr("Réduire", "Collapse", "تصغير") : tr("Agrandir", "Expand", "تكبير");
  const closeLabel = tr("Fermer", "Close", "إغلاق");
  const newLabel = tr("Nouveau Chat", "New chat", "محادثة جديدة");
  const controls = compact ? "flex" : "flex md:hidden";
  return (
    <div dir={locale === "ar" ? "rtl" : "ltr"} className={`relative flex min-w-0 flex-1 overflow-hidden bg-white ${panel ? "h-full" : "h-[calc(100dvh-84px)] rounded-panel border border-ink-200 shadow-panel sm:h-[calc(100dvh-100px)] xl:h-[calc(100dvh-108px)]"}`}>
      <div className={showHistory ? "absolute inset-x-0 bottom-0 top-14 z-10 bg-white" : compact ? "hidden" : "hidden w-60 shrink-0 md:block xl:w-64"}>
        <AssistantSidebar loading={loadingHistory} conversations={chats} logs={logs} busy={busy} activeId={active?.id || "new"}
          onSelect={select} onNewChat={() => select()} usageStats={usage} />
      </div>
      <section aria-label="Hnia" className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-14 shrink-0 items-center gap-1 border-b border-ink-100 px-3 sm:px-4">
          <div className="me-auto flex min-w-0 items-center gap-2">
            <span className="truncate font-bold text-ink-900">{panel ? "Hnia" : active?.title || tr("Nouvelle discussion", "New conversation", "محادثة جديدة")}</span>
            {panel && active && <span className="truncate border-s border-ink-200 ps-2 text-sm text-ink-500">{active.title}</span>}
          </div>
          <div className={controls}>
            <button className="ss-icon-button" disabled={busy} aria-label={historyLabel} title={historyLabel} aria-expanded={showHistory}
              onClick={() => setShowHistory(value => !value)}>{showHistory ? <X size={18} /> : <History size={18} />}</button>
            {!showHistory && <button className="ss-icon-button" disabled={busy} aria-label={newLabel} title={newLabel} onClick={() => select()}><SquarePen size={18} /></button>}
          </div>
          {panel && <>
            <button className="ss-icon-button hidden md:inline-flex" aria-label={expandLabel} title={expandLabel}
              onClick={() => { setShowHistory(false); onExpand?.(); }}>{expanded ? <Minimize2 size={17} /> : <Maximize2 size={17} />}</button>
            <button className="ss-icon-button" aria-label={closeLabel} title={closeLabel} onClick={onClose}><X size={19} /></button>
          </>}
        </div>
        <div className="flex min-h-0 flex-1 flex-col" inert={showHistory}>
          <SnapAssistant key={chatKey} compact={compact} month={month} year={year}
            sessionTitle={active?.title} activeSessionId={active?.id}
            initialMessages={Array.isArray(active?.messages) ? active.messages as Message[] : []}
            onBusyChange={setBusy} onUsageUpdate={() => setUsage(prev => prev && { ...prev, usage: prev.usage + 1 })}
            onSaved={(id, messages, title) => {
              const thread = { id, messages, title, updatedAt: new Date() };
              setActive(thread);
              setSaved(previous => [thread, ...previous.filter(chat => chat.id !== id)]);
            }} />
        </div>
      </section>
    </div>
  );
}
