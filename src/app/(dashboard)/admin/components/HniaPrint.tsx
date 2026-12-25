"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Download, Loader2, Printer, X } from "lucide-react";
import { useLanguage } from "@/lib/translations/LanguageContext";
import { getHniaWebReceiptId } from "../actions/hniaActions";

type PrintSource = { day: string } | { actionId: string } | { receiptId: string; label: string };

async function documentPath(source: PrintSource) {
  if ("day" in source) return "/api/admin/cash-register/pdf?date=" + encodeURIComponent(source.day);
  const id = "actionId" in source ? await getHniaWebReceiptId(source.actionId) : source.receiptId;
  if (!id || !/^[a-zA-Z0-9_-]{1,128}$/.test(id)) throw new Error("Missing receipt");
  return "/api/admin/student-billing/receipt/" + encodeURIComponent(id);
}

export default function HniaPrint(source: PrintSource) {
  const { locale } = useLanguage();
  const tr = (fr: string, en: string, ar: string) => locale === "fr" ? fr : locale === "ar" ? ar : en;
  const day = "day" in source ? source.day : undefined;
  const compact = "receiptId" in source;
  const label = day ? tr("Imprimer la caisse", "Print cash register", "طباعة سجل الصندوق")
    : tr("Imprimer le reçu", "Print receipt", "طباعة الوصل");
  const title = day ? tr("Caisse du jour", "Daily cash register", "صندوق اليوم") + " · " + day
    : tr("Reçu de paiement", "Payment receipt", "وصل الدفع");
  const heading = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [pdf, setPdf] = useState<string>();
  const [failed, setFailed] = useState(false);
  const [inline, setInline] = useState(true);
  const [ready, setReady] = useState(false);
  const request = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => {
    request.current?.abort();
    if (pdf) URL.revokeObjectURL(pdf);
  }, [pdf]);

  async function open() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setFailed(false);
    setInline(navigator.pdfViewerEnabled !== false);
    if (!dialog.current?.open) dialog.current?.showModal();
    try {
      const response = await fetch(await documentPath(source), { cache: "no-store", signal: controller.signal });
      if (!response.ok || !response.headers.get("content-type")?.startsWith("application/pdf")) throw new Error();
      const blob = await response.blob();
      if (!blob.size) throw new Error();
      if (!controller.signal.aborted) setPdf(URL.createObjectURL(blob));
    } catch {
      if (!controller.signal.aborted) setFailed(true);
    } finally {
      if (request.current === controller) request.current = undefined;
    }
  }

  function close() {
    request.current?.abort();
    request.current = undefined;
    setPdf(undefined);
    setReady(false);
    setFailed(false);
  }

  // Print only the official PDF. The chat may contain unrelated student records.
  function print() {
    try {
      if (!frame.current?.contentWindow) throw new Error();
      frame.current.contentWindow.print();
    } catch {
      setInline(false);
    }
  }

  return <>
    <button type="button" onClick={open} aria-haspopup="dialog"
      aria-label={compact ? label + " · " + source.label : label} title={label}
      className={"inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-lg text-sm font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-brand-500 " +
        (compact ? "min-w-10 px-2 text-brand-700 hover:bg-brand-50" : "border border-brand-200 bg-brand-50 px-3 text-brand-700 hover:bg-brand-100")}>
      <Printer size={16} aria-hidden />
      {compact ? <span className="hidden sm:inline">{tr("Reçu", "Receipt", "الوصل")}</span> : label}
    </button>
    <dialog ref={dialog} aria-labelledby={heading} onClose={close}
      className="m-auto w-[94vw] max-w-4xl overflow-hidden rounded-2xl bg-white p-0 text-ink-900 shadow-xl backdrop:bg-ink-900/45">
      <header className="flex flex-wrap items-center gap-2 border-b border-ink-200 p-3">
        <h3 id={heading} className="me-auto px-2 text-base font-bold">{title}</h3>
        {pdf && <>
          <a href={pdf} download={day ? "caisse-" + day + ".pdf" : "recu.pdf"} className="ss-button-secondary gap-2">
            <Download size={16}/>{tr("Télécharger", "Download", "تنزيل")}
          </a>
          {inline && <button type="button" className="ss-button-primary gap-2" onClick={print} disabled={!ready}>
            <Printer size={16}/>{tr("Imprimer", "Print", "طباعة")}
          </button>}
        </>}
        <button type="button" aria-label={tr("Fermer", "Close", "إغلاق")} className="rounded-lg p-2.5 hover:bg-ink-100" onClick={() => dialog.current?.close()}>
          <X size={18}/>
        </button>
      </header>
      {failed ? <div role="alert" className="space-y-3 p-6 text-center">
        <p>{tr("Document indisponible. Vérifiez votre accès ou réessayez.", "Document unavailable. Check access or try again.", "المستند غير متاح. تحقق من صلاحياتك أو حاول مجددًا.")}</p>
        <button type="button" className="ss-button-secondary" onClick={open}>{tr("Réessayer", "Try again", "إعادة المحاولة")}</button>
      </div> : pdf ? inline ?
        <iframe data-hnia-print ref={frame} title={title} src={pdf} className="block h-[min(70dvh,740px)] w-full border-0"
          onLoad={() => { setReady(true); print(); }} onError={() => setInline(false)} />
        : <p className="p-6 text-center">{tr("Téléchargez le PDF pour l’imprimer.", "Download the PDF to print it.", "نزّل ملف PDF لطباعته.")}</p>
        : <p role="status" className="flex items-center justify-center gap-2 p-6">
          <Loader2 size={18} className="animate-spin"/>{tr("Préparation du PDF…", "Preparing PDF…", "جارٍ تحضير الملف…")}
        </p>}
    </dialog>
  </>;
}
