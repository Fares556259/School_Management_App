"use client";

import dynamic from "next/dynamic";
import { useRef, useState } from "react";
import { LoaderCircle, Sparkles } from "lucide-react";
import { useLanguage } from "@/lib/translations/LanguageContext";

const AssistantClient = dynamic(() => import("@/app/(dashboard)/list/assistant/AssistantClient"), {
  ssr: false,
  loading: () => <LoaderCircle className="m-auto animate-spin text-brand-600" aria-label="Hnia" />,
});

export default function HniaLauncher() {
  const { locale } = useLanguage();
  const dialog = useRef<HTMLDialogElement>(null);
  const [mounted, setMounted] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const label = locale === "fr" ? "Demander à Hnia" : locale === "ar" ? "اسأل هنية" : "Ask Hnia";

  function open() {
    setMounted(true);
    dialog.current?.showModal();
    if (window.matchMedia("(pointer: fine)").matches) dialog.current?.querySelector("textarea")?.focus();
  }

  return (
    <>
      <button type="button" onClick={open} aria-label={label} aria-haspopup="dialog"
        className="flex h-10 items-center gap-2 rounded-control border border-brand-200 bg-brand-50 px-3 text-sm font-semibold text-brand-700 transition-colors hover:border-brand-300 hover:bg-brand-100 focus-visible:ring-2 focus-visible:ring-brand-500">
        <Sparkles size={17} aria-hidden />
        <span className="hidden lg:inline">{label}</span><span className="lg:hidden">Hnia</span>
      </button>
      <dialog ref={dialog} aria-label="Hnia" onClick={event => {
        if (event.target === event.currentTarget) dialog.current?.close();
      }}
        className={`fixed inset-y-0 end-0 start-auto m-0 h-dvh max-h-none max-w-full overflow-hidden bg-white p-0 text-ink-900 shadow-overlay backdrop:bg-ink-950/20 open:flex motion-safe:open:animate-in motion-safe:open:fade-in motion-safe:open:slide-in-from-right-4 motion-safe:transition-[width] motion-safe:duration-200 ${expanded ? "w-[min(1120px,100vw)]" : "w-[min(456px,100vw)]"}`}>
        {mounted && <AssistantClient panel expanded={expanded} onExpand={() => setExpanded(value => !value)}
          onClose={() => dialog.current?.close()} />}
      </dialog>
    </>
  );
}
