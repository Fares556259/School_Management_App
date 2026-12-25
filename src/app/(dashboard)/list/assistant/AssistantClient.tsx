"use client";

import Image from "next/image";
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
}

export default function AssistantClient({
  panel = false, expanded = false, onClose, onExpand, history = [], logs = [],
  month = new Date().getMonth() + 1, year = new Date().getFullYear(),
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
  const compact = panel && !expanded;
  const chats = [...saved, ...(panel ? recent : history).filter(chat => !saved.some(item => item.id === chat.id))];

  useEffect(() => {
    if (!panel || !showHistory) return;
    let current = true;
    setLoadingHistory(true);
    getConversations(month, year).then(rows => {
      if (current) setRecent(rows);
    }).catch(() => { if (current) setRecent([]); }).finally(() => { if (current) setLoadingHistory(false); });
    return () => { current = false; };
  }, [panel, showHistory, month, year]);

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
  const controls = compact ? "sr-only" : "hidden sm:inline";
  return (
    <div dir={locale === "ar" ? "rtl" : "ltr"} className={`relative flex min-w-0 flex-1 overflow-hidden bg-[#f8f9fc] ${panel ? "h-full" : "h-[calc(100dvh-84px)] rounded-panel border border-ink-200 shadow-panel sm:h-[calc(100dvh-100px)] xl:h-[calc(100dvh-108px)]"}`}
      onKeyDown={event => {
        if (event.key === "Escape" && showHistory) {
          event.stopPropagation();
          setShowHistory(false);
        }
      }}>
      <section aria-label="Hnia" className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 shrink-0 items-center gap-1.5 border-b border-ink-100 bg-white px-3 sm:px-5">
          <div className="me-auto flex min-w-0 items-center gap-2.5">
            <Image unoptimized src="/hnia_mascot_icon.png" width={42} height={42} alt="" className="shrink-0" />
            <div className="min-w-0">
              <h2 className="text-[17px] font-bold leading-6 tracking-tight text-ink-900">Hnia</h2>
              <p className="truncate text-[13px] leading-5 text-ink-500"><bdi>{active?.title || tr("Assistante scolaire", "School assistant", "المساعدة المدرسية")}</bdi></p>
            </div>
          </div>
          <button type="button" className="inline-flex min-h-10 min-w-10 items-center justify-center gap-2 rounded-lg px-2 text-sm font-medium text-ink-600 transition hover:bg-ink-50 aria-expanded:bg-brand-50 aria-expanded:text-brand-700"
            disabled={busy} aria-label={historyLabel} title={historyLabel} aria-expanded={showHistory} onClick={() => setShowHistory(value => !value)}>
            {showHistory ? <X size={18} /> : <History size={18} />}<span className={controls}>{historyLabel}</span>
          </button>
          <button type="button" className="inline-flex min-h-10 min-w-10 items-center justify-center gap-2 rounded-lg bg-brand-600 px-2 text-sm font-semibold text-white transition hover:bg-brand-700 disabled:opacity-60 sm:px-3"
            disabled={busy} aria-label={newLabel} title={newLabel} onClick={() => select()}><SquarePen size={16} />
            <span className={controls}>{tr("Nouvelle discussion", "New chat", "محادثة جديدة")}</span>
          </button>
          {panel && <>
            <button className="ss-icon-button hidden md:inline-flex" aria-label={expandLabel} title={expandLabel}
              onClick={() => { setShowHistory(false); onExpand?.(); }}>{expanded ? <Minimize2 size={17} /> : <Maximize2 size={17} />}</button>
            <button className="ss-icon-button" aria-label={closeLabel} title={closeLabel} onClick={onClose}><X size={19} /></button>
          </>}
        </header>
        {showHistory && <div className="absolute inset-x-0 bottom-0 top-16 z-10 flex justify-end">
          <button type="button" aria-label={closeLabel} onClick={() => setShowHistory(false)} className="flex-1 bg-ink-900/10" />
          <div className="w-full max-w-sm border-s border-ink-100 shadow-lg">
            <AssistantSidebar loading={loadingHistory} conversations={chats} logs={logs} busy={busy} activeId={active?.id || "new"} onSelect={select} />
          </div>
        </div>}
        <div className="flex min-h-0 flex-1 flex-col" inert={showHistory}>
          <SnapAssistant key={chatKey} compact={compact} month={month} year={year}
            sessionTitle={active?.title} activeSessionId={active?.id} updatedAt={active?.updatedAt}
            initialMessages={Array.isArray(active?.messages) ? active.messages as Message[] : []}
            onBusyChange={setBusy}
            onSaved={(id, messages, title, updatedAt) => {
              const thread = { id, messages, title, updatedAt };
              setActive(thread);
              setSaved(previous => [thread, ...previous.filter(chat => chat.id !== id)]);
            }} />
        </div>
      </section>
    </div>
  );
}
