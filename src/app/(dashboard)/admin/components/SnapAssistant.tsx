"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowDown, BookOpen, School, ArrowUp, ArrowUpRight, CalendarDays, ClipboardCheck, ImagePlus, LoaderCircle, Users, Wallet, X } from "lucide-react";
import Image from "next/image";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { useRouter } from "next/navigation";
import { useLanguage } from "@/lib/translations/LanguageContext";
import type { ActionCardData } from "@/lib/agent/actionCards";
import { upsertConversation } from "../actions/aiActions";
import { correctHniaEnrollment, sendHniaWebMessage, decideHniaWebAction, selectHniaWebStudent } from "../actions/hniaActions";
import HniaReport, { type RowTask } from "./HniaReport";
import type { WebReport } from "@/lib/agent/webReports";
import { unverifiedRoster, webText } from "@/lib/agent/webText";
import HniaVoiceInput from "./HniaVoiceInput";
import HniaActionCard, { type HniaEdits, type EnrollmentIssue } from "./HniaActionCard";

export interface Message {
  role: "user" | "assistant";
  report?: WebReport;
  content: string;
  image?: string;
  runtimeConversationId?: string;
  reviewedAction?: ActionCardData | ActionCardData[];
  suggestions?: { label: string; prompt: string }[];
  studentChoices?: { readId: string; rows: { studentId: string; title: string; subtitle?: string }[] };
}

interface SnapAssistantProps {
  compact: boolean;
  onSaved: (id: string, messages: Message[], title: string, updatedAt: Date) => void;
  onBusyChange: (busy: boolean) => void;
  sessionTitle?: string;
  initialMessages: Message[];
  activeSessionId?: string;
  updatedAt?: Date;
  month: number;
  year: number;
}

function actions(message: Message) {
  const cards = message.reviewedAction;
  return Array.isArray(cards) ? cards : cards ? [cards] : [];
}

function suggestionsFor(values: string[]) {
  return [...new Set(values)].flatMap(value => {
    if (typeof value !== "string" || !value.trim()) return [];
    if (!value.startsWith("payment-choice:")) {
      const prompt = value.replace(/\p{Extended_Pictographic}|\uFE0F/gu, "").trim();
      return prompt ? [{ label: prompt, prompt }] : [];
    }
    // Mobile sends a human-readable label and a disambiguated request for each match.
    try {
      const pair = JSON.parse(value.slice("payment-choice:".length));
      if (!Array.isArray(pair) || pair.length !== 2 || !pair.every(item => typeof item === "string" && item.trim())) return [];
      return [{ label: pair[0] as string, prompt: pair[1] as string }];
    } catch { return []; }
  }).slice(0, 10);
}

async function resizeImage(file: File) {
  const image = new window.Image();
  image.src = URL.createObjectURL(file);
  try {
    await image.decode();
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 1024 / Math.max(image.width, image.height));
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas unavailable");
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.8);
  } finally {
    URL.revokeObjectURL(image.src);
  }
}

export default function SnapAssistant({
  compact, onSaved, onBusyChange, sessionTitle, initialMessages, activeSessionId, updatedAt, month, year,
}: SnapAssistantProps) {
  const router = useRouter();
  const { locale } = useLanguage();
  const tr = (fr: string, en: string, ar: string) => locale === "fr" ? fr : locale === "ar" ? ar : en;
  const [messages, setMessages] = useState<Message[]>(initialMessages);
  const [input, setInput] = useState("");
  const [image, setImage] = useState<string>();
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [recovered, setRecovered] = useState<string>();
  const latestAction = messages.flatMap(actions).at(-1);
  const file = useRef<HTMLInputElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const feed = useRef<HTMLDivElement>(null);
  const pending = useRef(false);
  const [away, setAway] = useState(false);
  const reading = useRef(false);
  const [voiceBusy, setVoiceBusy] = useState(false);
  const voiceChange = useCallback((active: boolean) => {
    setVoiceBusy(active);
    onBusyChange(active);
  }, [onBusyChange]);
  const busy = Boolean(status) || voiceBusy;
  const prompts = [
    { text: tr("Caisse du jour", "Today’s cash balance", "صندوق اليوم"), icon: Wallet, style: "bg-emerald-50 text-emerald-700" },
    { text: tr("Absences du jour", "Today’s absences", "غيابات اليوم"), icon: ClipboardCheck, style: "bg-amber-50 text-amber-700" },
    { text: tr("Liste des classes", "List classes", "قائمة الأقسام"), icon: Users, style: "bg-brand-50 text-brand-600" },
    { text: tr("Impayés du mois", "Unpaid tuition this month", "المستحقات غير المدفوعة لهذا الشهر"), icon: CalendarDays, style: "bg-rose-50 text-rose-700" },
    { text: tr("Emploi du temps", "Timetable", "جدول الأوقات"), icon: BookOpen, style: "bg-sky-50 text-sky-700" },
    { text: tr("Effectifs de l’école", "School enrolment", "إحصائيات المدرسة"), icon: School, style: "bg-teal-50 text-teal-700" },
  ];

  useEffect(() => {
    if (window.matchMedia("(pointer: fine)").matches) textarea.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const log = feed.current;
    if (!log) return;
    // A slow reply must not pull the reader away from an earlier message.
    if (!status && reading.current) {
      setAway(log.scrollHeight - log.clientHeight - log.scrollTop > 80);
      return;
    }
    const latest = log.querySelector("article:last-of-type");
    // Keep the beginning of a long answer visible, and bottom-align short turns.
    const offset = latest && !status ? latest.getBoundingClientRect().top - log.getBoundingClientRect().top + log.scrollTop : log.scrollHeight;
    log.scrollTop = Math.min(log.scrollHeight, Math.max(0, offset - (status ? 0 : 16)));
    setAway(log.scrollHeight - log.clientHeight - log.scrollTop > 80);
  }, [messages, status]);

  useEffect(() => {
    const element = textarea.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = Math.min(element.scrollHeight, 140) + "px";
  }, [input]);

  async function run(label: string, task: () => Promise<void>, failure: string) {
    if (pending.current || voiceBusy) return;
    reading.current = false;
    pending.current = true;
    setStatus(label);
    setError("");
    onBusyChange(true);
    try {
      await task();
    } catch {
      setError(failure);
    } finally {
      pending.current = false;
      setStatus("");
      onBusyChange(false);
    }
  }

  function recoverThread(current: { id: string; title: string; messages: unknown; updatedAt: Date }) {
    const history = Array.isArray(current.messages) ? current.messages as Message[] : [];
    setMessages(history);
    onSaved(current.id, history, current.title, current.updatedAt);
    setError(tr("Cette discussion a changé dans un autre onglet. Vérifiez la dernière réponse avant de continuer.",
      "This chat changed in another tab. Review the latest reply before continuing.",
      "تغيّرت المحادثة في نافذة أخرى. راجع آخر ردّ قبل المتابعة."));
  }

  async function saveTurn(next: Message[]) {
    setMessages(next);
    const greeting = /^(?:bonjour|salut|ahla|aslema|salam|hello|hi|مرحبا)[.! ]*$/iu;
    const first = next.find(message => message.role === "user" && !greeting.test(message.content))?.content || next[0]?.content || "Hnia";
    const title = sessionTitle && !greeting.test(sessionTitle) ? sessionTitle : (first.length > 42 ? first.slice(0, 42) + "…" : first);
    const history = next.map(message => message.image?.startsWith("data:") ? { ...message, image: undefined } : message);
    try {
      const saved = await upsertConversation({ id: activeSessionId, title, messages: history, month, year, expectedUpdatedAt: updatedAt });
      if (saved.current) return recoverThread(saved.current);
      if (!saved.success || !saved.conversation) throw new Error("History unavailable");
      onSaved(saved.conversation.id, history, title, saved.conversation.updatedAt);
    } catch {
      setError(tr("Historique non enregistré. La réponse reste visible ici.", "History could not be saved. Your reply is still visible here.", "تعذّر حفظ المحادثة. لا تزال الإجابة ظاهرة هنا."));
    }
  }

  function correctEnrollment(card: ActionCardData) {
    const failure = tr("Fiche indisponible. Vérifiez l’historique et la liste des élèves.",
      "This draft is unavailable. Check the chat history and student list.", "الملف غير متاح. راجع المحادثة وقائمة التلاميذ.");
    void run(tr("Ouverture de la fiche…", "Opening draft…", "جارٍ فتح الملف…"), async () => {
      const draft = await correctHniaEnrollment(card.toolCallId, locale);
      if (!draft) return setError(failure);
      setRecovered(draft.card.toolCallId);
      await saveTurn([...messages, { role: "assistant", content: draft.message,
        reviewedAction: draft.card, runtimeConversationId: draft.conversationId }]);
    }, failure);
  }

  function decide(card: ActionCardData, action: "confirm" | "cancel", updatedArgs?: HniaEdits, validation?: (issue: EnrollmentIssue) => void) {
    void run(tr("Vérification…", "Checking…", "جارٍ التحقق…"), async () => {
      const result = await decideHniaWebAction({ toolCallId: card.toolCallId, reviewFingerprint: card.reviewFingerprint, action, updatedArgs, language: locale }).catch(error => {
        if (!updatedArgs || !validation) throw error;
        validation({ field: "form", message: tr("Vérification impossible. Réessayez.", "Review unavailable. Please retry.", "تعذرت المراجعة. أعد المحاولة.") });
        return null;
      });
      if (!result) return;
      const revised = "proposal" in result && result.proposal ? result.proposal : undefined;
      const state = "actionStatus" in result ? result.actionStatus : undefined;
      const next = messages.map(message => {
        if (!actions(message).some(item => item.toolCallId === card.toolCallId)) return message;
        return { ...message, reviewedAction: actions(message).map(item =>
          item.toolCallId !== card.toolCallId ? item : revised ?? { ...item, status: state ?? item.status }) };
      });
      if (state === "PENDING" && !revised && !result.success) {
        if (validation) validation({ field: "field" in result && result.field || "form", message: result.message });
        else setError(result.message);
        return;
      }
      if (card.toolCallId === recovered) setRecovered(undefined);
      if (revised) {
        await saveTurn(next.map(message => actions(message).some(item => item.toolCallId === card.toolCallId)
          ? { ...message, content: result.message, suggestions: undefined } : message));
      } else {
        await saveTurn([...next, { role: "assistant", content: result.message,
          suggestions: state === "EXECUTED" && ["expense", "income", "payment"].includes(card.actionType)
            ? suggestionsFor([prompts[0].text, prompts[3].text]) : undefined }]);
      }
      if (state === "EXECUTED") router.refresh();
    }, tr("Décision non vérifiée. Vérifiez les données avant de réessayer.", "Decision unverified. Check your records before retrying.", "تعذر التحقق من العملية. راجع البيانات قبل إعادة المحاولة."));
  }

  function chooseStudent(readId: string, studentId: string | undefined, task: RowTask) {
    void run(task === "billing" ? tr("Vérification de la scolarité…", "Checking tuition…", "التحقق من الدفع…") : task === "absence" || task === "attendanceHistory" ? tr("Vérification des présences…", "Checking attendance…", "مراجعة الحضور…") : task !== "profile" ? tr("Préparation du paiement…", "Preparing payment…", "إعداد الدفعة…") : tr("Ouverture de la fiche…", "Opening profile…", "جارٍ فتح الملف…"), async () => {
      const response = await selectHniaWebStudent({ readId, studentId, task }, locale);
      if (!response.success) {
        setError(response.message);
        return;
      }
      const report = "webReport" in response ? response.webReport : undefined;
      await saveTurn([...messages, {
        role: "assistant", content: report?.title || response.message, report,
        runtimeConversationId: "conversationId" in response ? response.conversationId : undefined,
        reviewedAction: "pendingConfirmation" in response ? response.pendingConfirmation : undefined,
      }]);
    }, tr("Sélection indisponible.", "Selection unavailable.", "الاختيار غير متاح."));
  }

  function send(suggestion?: string) {
    const text = suggestion ?? input.trim();
    const attachment = suggestion ? undefined : image;
    if (!text && !attachment) return;
    if (text.length > 8000) {
      setError(tr("Raccourcissez le message à 8 000 caractères.", "Shorten your message to 8,000 characters.", "اختصر الرسالة إلى 8000 حرف."));
      return;
    }
    void run(tr("Hnia réfléchit…", "Hnia is thinking…", "هنية تفكّر…"), async () => {
      const user: Message = { role: "user", content: text || tr("Image jointe", "Attached image", "صورة مرفقة"), image: attachment };
      if (!suggestion) {
        setInput("");
        setImage(undefined);
      }
      setMessages([...messages, user]);
      const conversationId = [...messages].reverse().find(item => item.runtimeConversationId)?.runtimeConversationId;
      function restoreDraft() {
        setMessages(messages);
        if (!suggestion) {
          setInput(input);
          setImage(attachment);
        }
      }
      try {
        const pendingIds = messages.flatMap(actions).filter(card => card.status === "PENDING").map(card => card.toolCallId).slice(-50);
        const thread = activeSessionId && updatedAt ? { id: activeSessionId, updatedAt } : undefined;
        const result = await sendHniaWebMessage({ pendingIds, thread, message: text, conversationId, imageBase64: attachment?.split(",")[1], language: locale });
        if (!result.success) {
          restoreDraft();
          if ("changed" in result && result.changed) return recoverThread(result.changed);
          setError(result.message);
          return;
        }
        const data = result.widget?.type === "school_records" ? result.widget.data : null;
        const readId = result.evidence?.toolCallId;
        const rows = data?.kind === "get_students" ? data.rows?.filter((row: { studentId?: string }) => row.studentId) : undefined;
        const incoming = result.pendingConfirmation;
        const newIds = new Set((Array.isArray(incoming) ? incoming : incoming ? [incoming] : []).map(card => card.toolCallId));
        const enrollment = !Array.isArray(incoming) && incoming?.toolName === "create_student" ? incoming.arguments : undefined;
        const history = result.closed.length || newIds.size ? messages.map(message => {
          if (!message.reviewedAction) return message;
          return { ...message, reviewedAction: actions(message).filter(card => {
            if (newIds.has(card.toolCallId)) return false;
            // The server retires the previous draft on each field edit. Show
            // one current form, keeping a real cancellation in the history.
            return !(enrollment && card.toolName === "create_student" && card.status === "PENDING" &&
              result.closed.some(item => item.id === card.toolCallId && item.status === "REJECTED"));
          }).map(card => {
            const closed = result.closed.find(item => item.id === card.toolCallId);
            return closed ? { ...card, status: closed.status as ActionCardData["status"] } : card;
          }) };
        }) : messages;
        const report = incoming ? undefined : result.webReport;
        let suggestions: Message["suggestions"];
        if (enrollment?.name && !enrollment.className && result.followUpSuggestions?.length) {
          suggestions = suggestionsFor(result.followUpSuggestions.map(text => text.replace(/^Classe /, tr("Classe ", "Class ", "القسم "))));
        } else if (enrollment?.name && enrollment.surname && enrollment.className && !enrollment.sex) {
          suggestions = [
            { label: tr("Fille", "Girl", "بنت"), prompt: tr("Fille", "Girl", "بنت") },
            { label: tr("Garçon", "Boy", "ولد"), prompt: tr("Garçon", "Boy", "ولد") },
          ];
        } else if (!incoming && !rows?.length && !report) {
          const suggested = suggestionsFor(result.followUpSuggestions ?? []);
          // Map the agent's short captions to complete, localized school queries.
          const quickReads: Record<string, string> = {
            "Caisse du jour": prompts[0].text, "Absences": prompts[1].text, "Absences du jour": prompts[1].text,
            "Impayés du mois": prompts[3].text, "Emploi du temps": prompts[4].text, "Détail des dépenses": tr("Dépenses du mois", "Expenses this month", "مصروفات الشهر"),
          };
          suggestions = suggested.map(item => {
                const prompt = Object.hasOwn(quickReads, item.prompt) && quickReads[item.prompt];
                return prompt ? { label: prompt, prompt } : item;
              });
        }
        await saveTurn([...history, { ...user, image: result.imageUrl || attachment }, {
          role: "assistant", content: report?.title || result.message, report, runtimeConversationId: result.conversationId || conversationId,
          reviewedAction: result.pendingConfirmation ?? undefined, suggestions,
          studentChoices: !report && readId && rows?.length ? { readId, rows } : undefined,
        }]);
      } catch (reason) {
        restoreDraft();
        throw reason;
      }
    }, tr("Envoi interrompu. Votre message est prêt à être renvoyé.", "Send failed. Your draft is ready to retry.", "تعذّر الإرسال. يمكنك إعادة المحاولة."));
  }

  const placeholder = tr("Message à Hnia", "Message Hnia", "اكتب لهنية");
  const sendLabel = tr("Envoyer le message", "Send message", "إرسال الرسالة");
  return (
    <>
      <div className="relative flex min-h-0 flex-1 flex-col">
      <div ref={feed} onScroll={({ currentTarget: log }) => {
        const above = log.scrollHeight - log.clientHeight - log.scrollTop > 80;
        if (pending.current) reading.current = above;
        setAway(above);
      }} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 sm:px-5">
        {!messages.length && !status && <div className="mx-auto flex min-h-full max-w-[610px] flex-col justify-center py-6">
          <Image unoptimized src="/hnia_mascot_icon.png" alt="" width={84} height={84} className="mx-auto size-16 sm:size-[76px]" />
          <h1 className={`mb-5 mt-2 text-center font-bold tracking-tight text-ink-900 ${compact ? "text-[22px]" : "text-2xl md:text-3xl"}`}>
            {tr("Que souhaitez-vous faire ?", "How can I help?", "كيف يمكنني مساعدتك؟")}
          </h1>
          <div className={`grid gap-2.5 ${compact ? "" : "sm:grid-cols-2"}`}>
            {prompts.map(({ icon: Icon, text, style }) => (
              <button type="button" key={text} disabled={busy} onClick={() => send(text)}
                className="group flex min-h-14 items-center gap-3 rounded-xl border border-ink-200 bg-white px-3 py-2.5 motion-safe:active:scale-[0.99] text-start text-[15px] font-semibold text-ink-800 transition hover:border-brand-300 hover:shadow-panel focus-visible:ring-2 focus-visible:ring-brand-400">
                <span className={`grid size-8 shrink-0 place-items-center rounded-control ${style}`}><Icon size={17} /></span>
                {text}<ArrowUpRight size={16} className="ms-auto shrink-0 text-ink-400 transition group-hover:text-brand-600 motion-safe:group-hover:-translate-y-0.5 rtl:-scale-x-100" />
              </button>
            ))}
          </div>
        </div>}
        <div role="log" aria-label="Hnia" className="mx-auto max-w-[840px] space-y-5 py-5 empty:hidden text-[15px] leading-[1.6] text-ink-900">
          {messages.map((message, i) => {
            const previous = messages[i - 1];
            const cards = actions(message);
            const completedPayment = cards.length === 1 && cards[0].status === "EXECUTED" && cards[0].toolName === "record_payment";
            const recheck = message.role === "assistant" && previous?.role === "user" &&
              !message.report && !message.studentChoices && !message.reviewedAction
              ? unverifiedRoster(previous.content, message.content) : undefined;
            return (
            <article key={i} className={`break-words [overflow-wrap:anywhere] ${message.role === "user" ? "ms-auto w-fit max-w-[85%]" : "flex items-start gap-2"}`}>
              {message.role === "assistant" && <Image unoptimized src="/hnia_mascot_icon.png" alt="Hnia" width={40} height={40}
                className={compact ? "hidden" : "hidden shrink-0 sm:block"} />}
              <div className={message.role === "assistant" ? "min-w-0 max-w-[740px] flex-1" : "min-w-0"}>
              {recheck ? <div className="w-fit rounded-2xl border border-ink-100 bg-white px-4 py-3">
                <p>{tr("Cette ancienne liste n’est pas vérifiable.", "This older list can’t be verified.", "لا يمكن التحقق من هذه القائمة السابقة.")}</p>
                <button type="button" className="mt-2 rounded-lg bg-brand-50 px-3 py-2 text-sm font-semibold text-brand-700"
                  disabled={busy} onClick={() => send("Élèves de la classe «" + recheck + "»")}>
                  {tr("Vérifier la classe", "Check class", "التحقق من القسم")} <bdi>{recheck}</bdi>
                </button>
              </div> : message.report ? <HniaReport report={message.report} active={i === messages.length - 1} busy={busy} send={send} select={chooseStudent} /> :
                completedPayment ? null : <div className={`custom-markdown space-y-2 overflow-x-auto [&_a]:underline [&_li]:ms-5 [&_li]:py-1 [&_ol]:list-decimal [&_p]:whitespace-pre-line [&_pre]:overflow-x-auto [&_td]:border [&_td]:p-2 [&_th]:border [&_th]:p-2 [&_ul]:list-disc ${message.role === "user" ? "rounded-2xl rounded-ee-md bg-brand-600 px-4 py-2.5 text-white shadow-sm" : "w-fit rounded-2xl rounded-ss-md border border-ink-100 bg-white px-4 py-3"}`}>
                  {message.image && <Image unoptimized src={message.image} alt={tr("Pièce jointe", "Attachment", "مرفق")} width={180} height={150} className="mb-2 max-h-44 rounded-control object-contain" />}
                  {message.role === "user" ? <p dir="auto" className="whitespace-pre-wrap">{message.content}</p> :
                    <ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml components={{ img: () => null }}>
                      {cards.some(card => card.status === "PENDING" && card.toolName === "record_payment" && !card.arguments?.items?.length)
                        ? tr("Quel montant avez-vous reçu ?", "How much did you receive?", "ما المبلغ الذي استلمته؟") : webText(message.content)}
                    </ReactMarkdown>}
                </div>}
              {i === messages.length - 1 && message.studentChoices && <div className="mt-3 max-h-64 divide-y overflow-y-auto rounded-control border border-ink-200">
                {message.studentChoices.rows.map(row => <div key={row.studentId} className="flex items-center gap-2 p-2">
                  <button type="button" disabled={busy} className="min-w-0 flex-1 rounded-control p-2 text-start font-medium hover:bg-brand-50"
                    onClick={() => chooseStudent(message.studentChoices!.readId, row.studentId, "profile")}>
                    {row.title} <span className="text-xs text-ink-500">{row.subtitle}</span>
                  </button>
                  <button type="button" disabled={busy} className="shrink-0 rounded-control bg-brand-50 px-3 py-2 text-xs font-semibold text-brand-700 hover:bg-brand-100"
                    onClick={() => chooseStudent(message.studentChoices!.readId, row.studentId, "payment")}>
                    {tr("Préparer un paiement", "Prepare payment", "إعداد دفعة")}
                  </button>
                </div>)}
              </div>}
              {!recheck && !message.content.startsWith("La lecture des données a échoué") && i === messages.length - 1 && Boolean(message.suggestions?.length) && <div role="group"
                aria-label={tr("Suggestions de Hnia", "Hnia suggestions", "اقتراحات هنية")} className="mt-2.5 flex flex-wrap gap-2">
                {message.suggestions?.map(({ label, prompt }) => <button key={prompt} type="button" disabled={busy} onClick={() => send(prompt)}
                  className="inline-flex max-w-full items-center gap-2 rounded-2xl border border-brand-200 bg-white px-3 py-2 text-start text-[13px] font-medium text-brand-700 transition hover:bg-brand-100 disabled:opacity-60">
                  <span dir="auto">{label}</span><ArrowUpRight size={14} className="shrink-0 rtl:-scale-x-100" />
                </button>)}
              </div>}
              {cards.map(card => <HniaActionCard key={card.toolCallId + card.reviewFingerprint} card={card} busy={busy}
                startEditing={card.toolCallId === recovered}
                recover={card === latestAction && card.status === "FAILED" && card.toolName === "create_student" && card.arguments?.birthday
                  ? () => correctEnrollment(card) : undefined}
                decide={(decision, edits, validation) => decide(card, decision, edits, validation)} />)}
              </div>
            </article>
            );
          })}
          {status && <p role="status" className="flex items-center gap-2 py-4 text-sm text-brand-700"><LoaderCircle size={15} className="motion-safe:animate-spin" />{status}</p>}
        </div>
      </div>
      {away && messages.length > 0 && <button type="button"
        aria-label={tr("Aller en bas", "Scroll to bottom", "الانتقال إلى الأسفل")}
        onClick={() => {
          const log = feed.current;
          if (log) log.scrollTop = log.scrollHeight;
          reading.current = false;
          setAway(false);
          textarea.current?.focus({ preventScroll: true });
        }}
        className="absolute bottom-2 left-1/2 grid size-11 -translate-x-1/2 place-items-center rounded-full border border-ink-200 bg-white text-ink-800 shadow-md transition-colors hover:border-brand-300 hover:text-brand-700 focus-visible:ring-2 focus-visible:ring-brand-500">
        <ArrowDown size={19} />
      </button>}
      </div>
      <div className="mx-auto w-full max-w-[880px] shrink-0 px-3 pb-3 pt-1 sm:px-5 sm:pb-5">
        {error && <p role="alert" className="mb-2 rounded-control bg-red-50 p-3 text-sm text-red-800">{error}</p>}
        <form className="rounded-[20px] border border-ink-200 bg-white p-2 shadow-[0_4px_18px_rgba(25,44,90,0.07)] transition focus-within:border-brand-400 focus-within:ring-2 focus-within:ring-brand-100"
          onSubmit={event => { event.preventDefault(); send(); }}>
          {image && <div className="relative m-2 w-fit">
            <Image unoptimized src={image} alt="" width={64} height={64} className="size-16 rounded-control object-cover" />
            <button type="button" aria-label={tr("Retirer l’image", "Remove image", "إزالة الصورة")} disabled={busy} className="absolute -end-2 -top-2 rounded-full border bg-white p-1" onClick={() => setImage(undefined)}><X size={15} /></button>
          </div>}
          <div className="flex items-end gap-1">
            <input ref={file} hidden type="file" accept="image/*" onChange={event => {
              const upload = event.target.files?.[0];
              event.target.value = "";
              if (upload) void run(tr("Préparation…", "Preparing…", "جارٍ التحضير…"), async () => {
                setImage(await resizeImage(upload));
              }, tr("Cette image est illisible.", "Cannot open this image.", "تعذّر فتح الصورة."));
            }} />
            <button type="button" disabled={busy} aria-label={tr("Joindre une image", "Attach image", "إرفاق صورة")} className="ss-icon-button shrink-0" onClick={() => file.current?.click()}><ImagePlus size={19} /></button>
          <textarea rows={1} maxLength={8000} dir="auto" aria-label={placeholder} ref={textarea} value={input} readOnly={busy}
            onChange={event => setInput(event.target.value)} placeholder={tr("Message…", "Message…", "رسالة…")}
            onKeyDown={event => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                send();
              }
            }}
            className="block min-w-0 flex-1 resize-none bg-transparent px-2 py-2 text-base leading-6 text-ink-900 outline-none placeholder:text-ink-400" />
            <HniaVoiceInput disabled={Boolean(status)} onBusy={voiceChange} onError={setError} onText={text => {
              setInput(previous => [previous.trimEnd(), text].filter(Boolean).join(" "));
              requestAnimationFrame(() => textarea.current?.focus({ preventScroll: true }));
            }} />
            {!voiceBusy && <button type="submit" disabled={busy || (!input.trim() && !image)} aria-label={sendLabel} title={sendLabel}
              className="grid size-10 shrink-0 place-items-center rounded-[14px] bg-brand-600 text-white transition hover:bg-brand-700 disabled:bg-ink-100 disabled:text-ink-500"><ArrowUp size={20} /></button>}
          </div>
        </form>
        {!!messages.length && !compact && <p className="mt-2 text-center text-xs text-ink-500">{tr("Vérifiez les informations importantes avant de confirmer.", "Check important details before confirming.", "تحقّق من التفاصيل المهمة قبل التأكيد.")}</p>}
      </div>
    </>
  );
}
