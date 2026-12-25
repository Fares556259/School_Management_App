"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUp, ArrowUpRight, CalendarDays, ClipboardCheck, ImagePlus, LoaderCircle, Users, Wallet, X } from "lucide-react";
import Image from "next/image";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { useRouter } from "next/navigation";
import { useLanguage } from "@/lib/translations/LanguageContext";
import type { ActionCardData } from "@/lib/agent/actionCards";
import { upsertConversation } from "../actions/aiActions";
import { sendHniaWebMessage, decideHniaWebAction, selectHniaWebStudent } from "../actions/hniaActions";
import HniaVoiceInput from "./HniaVoiceInput";
import HniaActionCard, { type HniaEdits } from "./HniaActionCard";

export interface Message {
  role: "user" | "assistant";
  content: string;
  image?: string;
  runtimeConversationId?: string;
  reviewedAction?: ActionCardData | ActionCardData[];
  suggestions?: { label: string; prompt: string }[];
  studentChoices?: { readId: string; rows: { studentId: string; title: string; subtitle?: string }[] };
}

interface SnapAssistantProps {
  compact: boolean;
  onSaved: (id: string, messages: Message[], title: string) => void;
  onBusyChange: (busy: boolean) => void;
  sessionTitle?: string;
  onUsageUpdate: () => void;
  initialMessages: Message[];
  activeSessionId?: string;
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
  compact, onSaved, onBusyChange, sessionTitle, onUsageUpdate, initialMessages, activeSessionId, month, year,
}: SnapAssistantProps) {
  const router = useRouter();
  const { locale } = useLanguage();
  const tr = (fr: string, en: string, ar: string) => locale === "fr" ? fr : locale === "ar" ? ar : en;
  const [messages, setMessages] = useState<Message[]>(initialMessages);
  const [input, setInput] = useState("");
  const [image, setImage] = useState<string>();
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const feed = useRef<HTMLDivElement>(null);
  const pending = useRef(false);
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
    { text: tr("Impayés du mois", "Unpaid tuition this month", "المستحقات غير المدفوعة لهذا الشهر"), icon: CalendarDays, style: "bg-purple-50 text-purple-700" },
  ];

  useEffect(() => {
    if (window.matchMedia("(pointer: fine)").matches) textarea.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    if (feed.current) feed.current.scrollTop = feed.current.scrollHeight;
  }, [messages, status]);

  useEffect(() => {
    const element = textarea.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = Math.min(element.scrollHeight, 140) + "px";
  }, [input]);

  async function run(label: string, task: () => Promise<void>, failure: string) {
    if (pending.current || voiceBusy) return;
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

  async function saveTurn(next: Message[]) {
    setMessages(next);
    const first = next.find(message => message.role === "user")?.content || "Hnia";
    const title = sessionTitle || (first.length > 42 ? first.slice(0, 42) + "…" : first);
    const history = next.map(message => message.image?.startsWith("data:") ? { ...message, image: undefined } : message);
    try {
      const saved = await upsertConversation({ id: activeSessionId, title, messages: history, month, year });
      if (!saved.success || !saved.conversation) throw new Error("History unavailable");
      onSaved(saved.conversation.id, history, title);
    } catch {
      setError(tr("Historique non enregistré. La réponse reste visible ici.", "History could not be saved. Your reply is still visible here.", "تعذّر حفظ المحادثة. لا تزال الإجابة ظاهرة هنا."));
    }
  }

  function decide(card: ActionCardData, action: "confirm" | "cancel", updatedArgs?: HniaEdits) {
    void run(tr("Vérification…", "Checking…", "جارٍ التحقق…"), async () => {
      const result = await decideHniaWebAction({ toolCallId: card.toolCallId, reviewFingerprint: card.reviewFingerprint, action, updatedArgs, language: locale });
      const revised = "proposal" in result && result.proposal ? result.proposal : undefined;
      const state = "actionStatus" in result ? result.actionStatus : undefined;
      const next = messages.map(message => {
        if (!actions(message).some(item => item.toolCallId === card.toolCallId)) return message;
        return { ...message, reviewedAction: actions(message).map(item =>
          item.toolCallId !== card.toolCallId ? item : revised ?? { ...item, status: state ?? item.status }) };
      });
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

  function chooseStudent(readId: string, studentId: string, task: "profile" | "payment") {
    void run(task === "payment" ? tr("Préparation du paiement…", "Preparing payment…", "إعداد الدفعة…") : tr("Ouverture de la fiche…", "Opening profile…", "جارٍ فتح الملف…"), async () => {
      const response = await selectHniaWebStudent({ readId, studentId, task }, locale);
      if (!response.success) {
        setError(response.message);
        return;
      }
      await saveTurn([...messages, {
        role: "assistant", content: response.message,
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
        const result = await sendHniaWebMessage({ pendingIds, message: text, conversationId, imageBase64: attachment?.split(",")[1], language: locale });
        if (!result.success) {
          restoreDraft();
          setError(result.message);
          return;
        }
        onUsageUpdate();
        const data = result.widget?.type === "school_records" ? result.widget.data : null;
        const readId = result.evidence?.toolCallId;
        const rows = data?.kind === "get_students" ? data.rows?.filter((row: { studentId?: string }) => row.studentId) : undefined;
        const incoming = result.pendingConfirmation;
        const newIds = new Set((Array.isArray(incoming) ? incoming : incoming ? [incoming] : []).map(card => card.toolCallId));
        const history = result.closed.length || newIds.size ? messages.map(message => {
          if (!message.reviewedAction) return message;
          return { ...message, reviewedAction: actions(message).filter(card => !newIds.has(card.toolCallId)).map(card => {
            const closed = result.closed.find(item => item.id === card.toolCallId);
            return closed ? { ...card, status: closed.status as ActionCardData["status"] } : card;
          }) };
        }) : messages;
        const classes = data?.kind === "get_classes"
          ? data.rows?.slice(0, 3).map((row: { title: string }) =>
              tr("Élèves de la classe", "Students in class", "تلاميذ القسم") + " «" + row.title + "»") : undefined;
        const fallback = result.executedTool === "get_daily_caisse"
          ? [tr("Dépenses du mois", "Expenses this month", "مصروفات الشهر"), prompts[3].text]
          : prompts.map(prompt => prompt.text).filter(prompt => prompt !== text).slice(0, 3);
        const enrollment = !Array.isArray(incoming) && incoming?.toolName === "create_student" ? incoming.arguments : undefined;
        let suggestions: Message["suggestions"];
        if (enrollment?.name && enrollment.surname && enrollment.className && !enrollment.sex) {
          suggestions = [
            { label: tr("Fille", "Girl", "بنت"), prompt: locale === "ar" ? "بنت" : "Fille" },
            { label: tr("Garçon", "Boy", "ولد"), prompt: locale === "ar" ? "ولد" : "Garçon" },
          ];
        } else if (!incoming && !rows?.length) {
          const suggested = suggestionsFor(result.followUpSuggestions ?? []);
          // Map the agent's short captions to complete, localized school queries.
          const quickReads: Record<string, string> = {
            "Caisse du jour": prompts[0].text, "Absences": prompts[1].text, "Absences du jour": prompts[1].text,
            "Impayés du mois": prompts[3].text, "Détail des dépenses": tr("Dépenses du mois", "Expenses this month", "مصروفات الشهر"),
          };
          suggestions = classes?.length ? suggestionsFor(classes) : suggested.length
            ? suggested.map(item => {
                const prompt = Object.hasOwn(quickReads, item.prompt) && quickReads[item.prompt];
                return prompt ? { label: prompt, prompt } : item;
              })
            : suggestionsFor(fallback);
        }
        await saveTurn([...history, { ...user, image: result.imageUrl || attachment }, {
          role: "assistant", content: result.message, runtimeConversationId: result.conversationId || conversationId,
          reviewedAction: result.pendingConfirmation ?? undefined, suggestions,
          studentChoices: readId && rows?.length ? { readId, rows } : undefined,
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
      <div ref={feed} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5">
        {!messages.length && !status && <div className="mx-auto flex min-h-full max-w-xl flex-col justify-center py-7">
          <Image unoptimized src="/hnia_mascot_icon.png" alt="" width={72} height={72} className="mx-auto" />
          <h1 className={`mb-7 mt-4 text-center font-semibold tracking-tight text-ink-900 ${compact ? "text-[22px]" : "text-2xl md:text-3xl"}`}>
            {tr("Comment puis-je vous aider ?", "How can I help?", "كيف يمكنني مساعدتك؟")}
          </h1>
          <div className={`grid gap-2.5 ${compact ? "" : "sm:grid-cols-2"}`}>
            {prompts.map(({ icon: Icon, text, style }) => (
              <button type="button" key={text} disabled={busy} onClick={() => send(text)}
                className="group flex min-h-14 items-center gap-3 rounded-panel border border-ink-200 bg-white p-3 text-start text-sm font-medium text-ink-800 transition hover:border-brand-300 hover:shadow-panel focus-visible:ring-2 focus-visible:ring-brand-400">
                <span className={`grid size-8 shrink-0 place-items-center rounded-control ${style}`}><Icon size={17} /></span>
                {text}<ArrowUpRight size={16} className="ms-auto shrink-0 text-ink-400 transition group-hover:text-brand-600 rtl:-scale-x-100" />
              </button>
            ))}
          </div>
        </div>}
        <div role="log" aria-label="Hnia" className="mx-auto max-w-3xl space-y-6 text-[14px] leading-relaxed">
          {messages.map((message, i) => (
            <article key={i} className={`break-words first:pt-5 last:pb-5 [overflow-wrap:anywhere] ${message.role === "user" ? "ms-auto w-fit max-w-[88%]" : ""}`}>
              {message.role === "assistant" && <div className="mb-2 flex items-center gap-2 font-semibold"><Image unoptimized src="/hnia_mascot_icon.png" alt="" width={26} height={26} />Hnia</div>}
              <div dir="auto" className={`custom-markdown space-y-2 overflow-x-auto [&_a]:underline [&_li]:ms-5 [&_ol]:list-decimal [&_pre]:overflow-x-auto [&_td]:border [&_td]:p-2 [&_th]:border [&_th]:p-2 [&_ul]:list-disc ${message.role === "user" ? "rounded-2xl bg-brand-50 px-4 py-2.5 text-ink-900" : ""}`}>
                {message.image && <Image unoptimized src={message.image} alt={tr("Pièce jointe", "Attachment", "مرفق")} width={180} height={150} className="mb-2 max-h-44 rounded-control object-contain" />}
                {message.role === "user" ? <p className="whitespace-pre-wrap">{message.content}</p> :
                  <ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml components={{ img: () => null }}>{message.content}</ReactMarkdown>}
              </div>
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
              {i === messages.length - 1 && Boolean(message.suggestions?.length) && <div role="group"
                aria-label={tr("Suggestions de Hnia", "Hnia suggestions", "اقتراحات هنية")} className="mt-4 flex flex-wrap gap-2">
                {message.suggestions?.map(({ label, prompt }) => <button key={prompt} type="button" disabled={busy} onClick={() => send(prompt)}
                  className="inline-flex max-w-full items-center gap-2 rounded-2xl border border-brand-200 bg-brand-50/60 px-3 py-2 text-start text-[13px] font-medium text-brand-700 transition hover:bg-brand-100 disabled:opacity-60">
                  <span dir="auto">{label}</span><ArrowUpRight size={14} className="shrink-0 rtl:-scale-x-100" />
                </button>)}
              </div>}
              {actions(message).map(card => <HniaActionCard key={card.toolCallId + card.reviewFingerprint} card={card} busy={busy}
                decide={(decision, edits) => decide(card, decision, edits)} />)}
            </article>
          ))}
          {status && <p role="status" className="flex items-center gap-2 py-4 text-sm text-brand-700"><LoaderCircle size={15} className="motion-safe:animate-spin" />{status}</p>}
        </div>
      </div>
      <div className="mx-auto w-full max-w-3xl px-4 pb-4 pt-2">
        {error && <p role="alert" className="mb-2 rounded-control bg-red-50 p-3 text-sm text-red-800">{error}</p>}
        <form className="rounded-2xl border border-ink-300 bg-white p-2 shadow-panel transition focus-within:border-brand-400 focus-within:ring-2 focus-within:ring-brand-100"
          onSubmit={event => { event.preventDefault(); send(); }}>
          {image && <div className="relative m-2 w-fit">
            <Image unoptimized src={image} alt="" width={64} height={64} className="size-16 rounded-control object-cover" />
            <button type="button" aria-label={tr("Retirer l’image", "Remove image", "إزالة الصورة")} disabled={busy} className="absolute -end-2 -top-2 rounded-full border bg-white p-1" onClick={() => setImage(undefined)}><X size={15} /></button>
          </div>}
          <textarea rows={1} maxLength={8000} dir="auto" aria-label={placeholder} ref={textarea} value={input} readOnly={busy}
            onChange={event => setInput(event.target.value)} placeholder={placeholder + "…"}
            onKeyDown={event => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                send();
              }
            }}
            className="block w-full resize-none bg-transparent px-2 py-2 text-base leading-6 text-ink-900 outline-none placeholder:text-ink-400 md:text-sm" />
          <div className="flex items-center gap-1">
            <input ref={file} hidden type="file" accept="image/*" onChange={event => {
              const upload = event.target.files?.[0];
              event.target.value = "";
              if (upload) void run(tr("Préparation…", "Preparing…", "جارٍ التحضير…"), async () => {
                setImage(await resizeImage(upload));
              }, tr("Cette image est illisible.", "Cannot open this image.", "تعذّر فتح الصورة."));
            }} />
            <button type="button" disabled={busy} aria-label={tr("Joindre une image", "Attach image", "إرفاق صورة")} className="ss-icon-button" onClick={() => file.current?.click()}><ImagePlus size={19} /></button>
            <HniaVoiceInput disabled={Boolean(status)} onBusy={voiceChange} onError={setError} onText={text => {
              setInput(previous => [previous.trimEnd(), text].filter(Boolean).join(" "));
              requestAnimationFrame(() => textarea.current?.focus({ preventScroll: true }));
            }} />
            {!voiceBusy && <button type="submit" disabled={busy || (!input.trim() && !image)} aria-label={sendLabel} title={sendLabel}
              className="grid size-10 place-items-center rounded-xl bg-brand-600 text-white transition hover:bg-brand-700 disabled:bg-ink-100 disabled:text-ink-400"><ArrowUp size={20} /></button>}
          </div>
        </form>
        <p className="mt-2 text-center text-xs text-ink-500">{tr("Vérifiez les informations importantes avant de confirmer.", "Check important details before confirming.", "تحقّق من التفاصيل المهمة قبل التأكيد.")}</p>
      </div>
    </>
  );
}
