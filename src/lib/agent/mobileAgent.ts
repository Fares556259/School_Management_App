import { handleSchoolActionTurn } from './schoolActionTurn';
import { isStudentPronoun, previousWebRead, tuitionQuestion, verifiedBillingSubject, webBillingTurn } from "./webBilling";
import { payrollRequest } from "./schoolInsights";
import { ambiguousRead, calendarClarification, schoolFollowup, type WebRead } from "./webReadQueries";
import { looksLikeRoster } from './rosterQuery';
import { buildWebReport, type WebReport } from "./webReports";
import { webAttendanceTurn } from "./webAttendance";
import { type EnrollmentDraft, enrollmentContactReply, enrollmentFeeUpdate, enrollmentQuestion, enrollmentReplyText, startEnrollment, updateEnrollment } from './enrollmentDraft';
import { resolveClassByName } from '@/lib/telegram/tools/classResolver';
import { planContextualRead } from './structuredIntent';
import { boundedHistory, contextualToolHints, contextTypes, focusedPrompt, focusTools } from './decisionRouter';
import { transcriptionTrialEnabled, trialTranscript } from './voiceProvider';
import { measuredCall, measureTurn, routeUsage } from './usage';
import { explicitReceivedAmount, resolveSemanticIntent } from './semanticIntent';
import { prepareReviewedAction, prepareReviewedBatch, reviewPendingAction } from './actionContinuation';
import { bindVerifiedContext, contextReferenceInstruction } from './conversationRuntime';
import { traceStage, traceTurn } from './tracing';
import { executeFreshSchoolRead, formatSchoolRead, getExactSchoolRead } from "./schoolRead";
import { buildReadPresentation } from './readPresentation';
import { buildMobileImageMessage, explicitCurrencyAmounts, getPurchaseDraft } from './purchaseDraft';
import { billingStatusFollowup, getNamedPaymentDraft, getPronounPayment, PAYMENT_WORDS } from './paymentDraft';
import { outputText, outputLanguageInstruction, proposalMessage, claimsUnbackedAction } from './outputLanguage';
import { freezeMobileActionArguments } from './actionPolicy';
import { isConversationalTurn, isVerificationFollowup, isNextPage, needsFreshSchoolData, schoolDate } from "./dataAccuracy";
import { READ_ONLY_ACTIONS } from "./actionPolicy";
import { ActionCardData, buildActionCardMetadata } from "./actionCards";
import { cleanTelegramFormattingForMobile } from "./mobileFormatting";
import { requiresActionConfirmation } from "./actionPolicy";
export type { ActionCardData, ActionCardField } from "./actionCards";
export { buildActionCardMetadata } from "./actionCards";
export { cleanTelegramFormattingForMobile } from "./mobileFormatting";
export { confirmMobileAction } from "./mobileConfirmation";
import { GoogleGenerativeAI, HarmCategory, HarmBlockThreshold } from "@google/generative-ai";
import prisma from "@/lib/prisma";
import { continuationReply, isExplicitReviewRequest, loadContinuation, studentContext, transitionContinuation } from './continuation';
import { normalizeEntityName } from './entityResolution';
import { selectStudent } from './studentSelection';
import { supportedPaymentLines } from './paymentSplit';
import { handlePaymentContinuation, prepareContinuationPayment } from './paymentContinuation';
import { TOOLS, getGeminiFunctionDeclarations, getPrunedGeminiDeclarations } from "@/lib/telegram/tools";
import { ToolContext } from "@/lib/telegram/tools/readTools";
import { buildMobileHniaSystemInstruction } from "./hniaPrompt";
import { analyzeTelegramImage, uploadTelegramPhotoToStorage } from "@/lib/telegram/vision";
import {
  createModelBudget,
  getAvailableModels,
  getHniaModelTimeoutMs,
  getMobileHniaModels,
  isRetryableModelError,
  markModelFailure,
  markModelSuccess,
} from "./modelRuntime";

export interface MobileAgentInput {
  userMessage?: string;
  source?: "mobile" | "web";
  adminId: string;
  schoolId: string;
  conversationId?: string;
  newConversation?: boolean;
  refreshReadId?: string;
  prepareExpenseReversalId?: number;
  nextReadPage?: boolean;
  language?: string;
  audioBase64?: string;
  audioMimeType?: string;
  imageBase64?: string;
  imageMimeType?: string;
  onStatusUpdate?: (status: { step: string; tool?: string }) => void | Promise<void>;
  onTranscription?: (transcription: string) => void | Promise<void>;
  onTokenDelta?: (delta: string) => void | Promise<void>;
  signal?: AbortSignal;
}

export interface MobileAgentResponse {
  success: boolean;
  conversationId: string;
  message: string;
  transcription?: string;
  analyzedDocument?: any;
  imageUrl?: string;
  pendingConfirmation?: ActionCardData | ActionCardData[] | null;
  executedTool?: string;
  evidence?: any;
  widget?: {
    type: "caisse" | "unpaid_tuition" | "pdf_receipt" | "finance_summary" | "student_card" | "attendance_card" | "action_card" | "school_records";
    data: any;
  } | null;
  followUpSuggestions?: string[];
  webReport?: WebReport;
  error?: string;
}

const VOICE_CANDIDATE_MODELS = [
  "gemini-3.5-transcribe",
  "gemini-3.5-flash-lite",
];

/**
 * Fast intent-based tool pruning dedicated for Mobile.
 * - Pure chitchat / greetings / general advice → 0 tools (instant ~350ms text generation).
 * - Focused school queries → relevant tools.
 * - Ambiguous queries / follow-ups (e.g. "Go", "Oui", "Fais-le") → top 16 universal tools so actions are never blocked.
 */
export function getMobileDeclarations(userMessage: string, previousUserMessage?: string, available: readonly string[] = []): any[] {
  const tools = selectMobileDeclarations(userMessage, previousUserMessage);
  const hints = contextualToolHints(userMessage, available);
  for (const tool of tools) hints.delete(tool.name);
  if (!hints.size) return tools;
  return tools.concat(getGeminiFunctionDeclarations().filter(tool =>
    hints.has(tool.name) && READ_ONLY_ACTIONS.has(tool.name) && !requiresActionConfirmation(tool.name, TOOLS[tool.name])));
}

function selectMobileDeclarations(userMessage: string, previousUserMessage?: string): any[] {
  const current = (userMessage || "").trim();
  // Explicit continuations can reuse the previous user's domain. Bare confirmations
  // still go through the action-card endpoint, and model text never selects tools.
  const continuation = /^(?:et (?:pour|en|le|la|les)\s+|and (?:for|in|the)\s+|what about\s+|وماذا عن\s+|وبالنسبة إلى\s+)/iu.test(current);
  const msg = continuation && previousUserMessage
    ? `${current}\n${previousUserMessage}`
    : current;
  const msgLower = msg.toLowerCase();

  if (isConversationalTurn(msgLower)) {
    return [];
  }

  if (/^(?:ajoute un élève|modifie l[’']élève|supprime l[’']élève)\s/i.test(msg.trim())) {
    return getGeminiFunctionDeclarations().filter(tool =>
      ['get_student_profile', 'get_students', 'get_parents', 'get_classes', 'create_student', 'update_student', 'delete_student'].includes(tool.name));
  }

  // Composer shortcuts name one domain and keep their existing confirmation tools available.
  const editShortcut = msg.trim().match(/^Modifie (la séance de la classe|la classe|la recette n°|la dépense n°)/iu)?.[1].toLowerCase();
  if (editShortcut) {
    const tools: Record<string, string[]> = {
      'la séance de la classe': ['get_class_timetable', 'update_timetable_slot', 'reschedule_timetable_slot'],
      'la classe': ['get_classes', 'update_class', 'assign_teacher_to_class', 'remove_teacher_from_class'],
      'la recette n°': ['get_incomes', 'update_income'],
      'la dépense n°': ['get_expenses', 'update_expense'],
    };
    return getGeminiFunctionDeclarations().filter(tool => tools[editShortcut].includes(tool.name));
  }

  const derjaHints = [
    /[ée]l[èée]ve|[ée]tudiant|students?|تلاميذ/iu.test(msg) ? "élève classe" : "",
    /(?:masrouf|sraf|chrina|chrit)/i.test(msg) ? "dépense" : "",
    /(?:khles|5las|flous|madakhil|دفع|خلاص|تسديد|وصل|إيصال|مصروف|مصاريف|راتب|الصندوق)/iu.test(msg) || PAYMENT_WORDS.test(msg) ? "paiement finance" : "",
    /(?:mou3alem|m3alem)/i.test(msg) ? "enseignant" : "",
    /(?:talm|tlem|ya9raw|9esm)/i.test(msg) ? "élève classe" : "",
    /(?:8yeb|ghyeb|غياب|تأخير)/iu.test(msg) ? "absence" : "",
    /(?:planning|توقيت|جدول)/iu.test(msg) ? "emploi du temps" : "",
    /(?:revenus?|مداخيل|الكاسة)/iu.test(msg) ? "recette" : "",
    /(?:اعداد|أعداد|نتائج|معدل)/iu.test(msg) ? "notes" : "",
  ].filter(Boolean).join(" ");
  const declarations = getPrunedGeminiDeclarations(`${msg} ${derjaHints}`.trim());
  if (declarations.length <= 40) return declarations;

  if (/paiement|payment|pay[ée]|salary|salaire|avance|overtime|suppl[ée]ment|bus|garde|transport|inscription|kh[aâe]?l+[ae]?s|5las|خلاص|دفع|راتب|ساعات إضافية/i.test(msg)) {
    const paymentTools = new Set(['get_students', 'get_student_profile', 'get_parents', 'get_teachers', 'get_salary_details', 'get_student_billing', 'record_payment', 'record_parent_payment', 'pay_teacher_salary', 'set_teacher_overtime', 'query_school_records']);
    return getGeminiFunctionDeclarations().filter(tool => paymentTools.has(tool.name));
  }

  // Unclassified mobile questions should not ship the full 100+ tool schema.
  // Keep the fallback read-only; mutation tools are exposed only when a clear
  // domain above is detected and still require an explicit confirmation card.
  const schoolIntent = /(?:[ée]l[èée]ve|[ée]tudiant|students?|تلاميذ|écol|school|madr|mader|talm|tlem|ya9raw|9esm|classe|parent|weli|mou3alem|m3alem|prof|enseign|flous|caisse|khles|5las|paiement|absence|8yeb|planning|emploi|timetable|توقيت|جدول|أعداد|نتائج|غياب)/i.test(msgLower);
  if (!schoolIntent) return [];
  const fallbackNames = new Set([
    "query_school_records", "get_school_stats", "get_morning_briefing",
    "get_students", "get_parents", "get_classes", "get_teachers",
    "get_attendance", "get_payments", "get_financial_summary",
    "get_incomes", "get_expenses", "get_daily_caisse",
  ]);
  // A compound domain (for example "planning de la classe") can overflow
  // the pruner. Preserve the corresponding read tools without granting writes.
  if (/planning|emploi du temps|timetable|توقيت|جدول/iu.test(msg)) {
    fallbackNames.add('get_class_timetable');
    fallbackNames.add('get_teacher_timetable');
  }
  if (/notes?|grades?|أعداد|نتائج/iu.test(msg)) fallbackNames.add('get_student_grades');
  if (/absen|attendance|8yeb|غياب/iu.test(msg)) fallbackNames.add('get_student_attendance_history');
  return getGeminiFunctionDeclarations().filter((declaration) => fallbackNames.has(declaration.name));
}

/**
 * Strip Telegram-specific formatting (HTML tags, custom separators, code tags)
 * and convert to clean, mobile-optimized markdown.
 */

/**
 * Transcribe mobile audio recording (m4a, aac, wav, ogg) using Gemini multimodal audio.
 */
export async function transcribeMobileAudio(
  base64Audio: string,
  mimeType: string = "audio/m4a",
  signal?: AbortSignal,
  webLocale?: string,
  schoolId?: string,
): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!apiKey) throw new Error("Clé GEMINI_API_KEY manquante");

  const genAI = new GoogleGenerativeAI(apiKey);
  const schoolContext = webLocale === "fr" ? `Interface : français de Tunisie. Transcris la voix de l'admin d'une école, en français ou en derja tunisienne. Pour les demandes courtes et ambiguës, privilégie le vocabulaire scolaire français. Exemples de termes : liste des classes, caisse du jour, absences du jour, impayés du mois, emploi du temps, inscription. Respecte chaque nom, montant et date. Ne corrige ni ne complète une demande. Si l'audio est silencieux, réponds NO_SPEECH.
` : "";
  const prompt = `${schoolContext}You are an ultra-fast, high-precision speech transcriber specialized in Tunisian Arabic (Derja / Tounsi) and French for school administration.
Transcribe the speaker's exact spoken words word-for-word in authentic script (Arabic script or accurate Latin phonetics).

TUNISIAN VOCABULARY & PHONETIC ANCHORS:
- Purchases & Expenses: chrina / chrit (شرينا / شريت = acheté), dabbouza me (دبوزة ماء), kes the (كاس تاي), 9ahwa (قهوة), kaskrout (كسكروت), gaz / mazout (غاز / مازوط / إيصانص), fourfour (فورفور), kra / kré (كراء), tabachir (طباشير), rames (أوراق).
- Actions: qayedli / sajjelli (قيدلي / سجللي = enregistre), 5allas / 5lass (خلاص / خلص = paiement), a3tini (أعطيني), choufli (شوفلي), chkoun (شكون), marqui (ماركي), a7seb (احسب).
- School: tlamdha (تلامذة), asatdha / m3almin (أساتذة / معلمين), 9esm (قسم), chhar (شهر), 8yeb (غياب), rtar (retard), caisse (كاسة), transport / car (كار / نقل), buvette (بيفات).
- Numbers & Monetary Units: alf (1 DT), 2 alaf (2 DT), 5 leff (5 DT), 10 leff / 10 alaf (10 DT), 20 alf (20 DT), 50 alf (50 DT), mya alf (100 DT), melyoun (1000 DT), zouj mleyen (2000 DT).

RULES:
1. Output ONLY the plain transcribed words.
2. Do NOT translate Tunisian dialect to French or standard Arabic. Keep the exact words spoken.
3. Do NOT output timestamps, SRT subtitle codes (e.g. 00:00.000 --> 00:01.000), or speaker labels.
4. If pure noise or silence, output an empty string.`;

  const cleanMime = (mimeType || "").toLowerCase();
  const normalizedMime = cleanMime.includes("m4a") || cleanMime.includes("mp4")
    ? "audio/mp4"
    : /mpeg|mp3/.test(cleanMime)
    ? "audio/mpeg"
    : cleanMime.includes("webm")
    ? "audio/webm"
    : cleanMime.includes("flac")
    ? "audio/flac"
    : cleanMime.includes("aac")
    ? "audio/aac"
    : cleanMime.includes("wav")
    ? "audio/wav"
    : cleanMime.includes("ogg")
    ? "audio/ogg"
    : "audio/mp4";

  console.log(`[Mobile Voice] Starting transcription with ${base64Audio?.length || 0} base64 chars, mime: ${normalizedMime}`);

  if (transcriptionTrialEnabled(schoolId)) {
    try {
      return await trialTranscript(base64Audio, normalizedMime, apiKey, signal);
    } catch {
      if (signal?.aborted) return "";
      // Fall back within the existing per-turn call limit.
    }
  }

  // Short French school phrases benefit from the instruction-following model.
  // Keep the native recorder's default model order and the same failover path.
  const candidateModels = getAvailableModels(webLocale === "fr"
    ? [...VOICE_CANDIDATE_MODELS].reverse() : VOICE_CANDIDATE_MODELS);
  for (let modelIndex = 0; modelIndex < candidateModels.length; modelIndex++) {
    const modelName = candidateModels[modelIndex];
    try {
      const model = genAI.getGenerativeModel({
        model: modelName,
        generationConfig: {
          temperature: 0,
          maxOutputTokens: 256,
        },
      });
      const result = await measuredCall(modelName, "voice", () => model.generateContent([
        {
          inlineData: {
            data: base64Audio,
            mimeType: normalizedMime,
          },
        },
        { text: prompt },
      ], { timeout: getHniaModelTimeoutMs(), signal }), result => result.response.usageMetadata);
      let text = "";
      try {
        text = result.response.text().trim();
      } catch (extractErr: any) {
        console.warn(`[Mobile Voice] Failed to extract text with ${modelName}:`, extractErr.name);
      }
      if (text) {
        // Clean any timestamp artifacts or subtitle tags
        text = text
          // Keep a standalone amount, e.g. “50”, when answering a payment question.
          .replace(/^\d+[ \t]*\n(?=\d{1,2}:\d{2})/gm, "")
          .replace(/\d{1,2}:\d{2}(?:\.\d{1,3})?\s*-->\s*\d{1,2}:\d{2}(?:\.\d{1,3})?/g, "")
          .replace(/^["']|["']$/g, "")
          .trim();
      }
      if (text && !text.toUpperCase().includes("NO_SPEECH") && !text.toUpperCase().includes("EMPTY")) {
        markModelSuccess(modelName);
        console.info("[Mobile Voice] Transcription complete", { model: modelName });
        return text;
      }
    } catch (err: any) {
      console.warn("[Mobile Voice] Transcription attempt failed", { status: err.status, type: err.name });
      const retryable = isRetryableModelError(err);
      if (retryable) markModelFailure(modelName);
      if (!retryable || modelIndex === candidateModels.length - 1) break;
    }
  }
  return "";
}

export function generateSmartConversationTitle(userText: string, doc?: any): string {
  if (doc?.merchant || doc?.title) {
    return `Reçu ${doc.merchant || doc.title}`.slice(0, 35);
  }
  let clean = (userText || "").trim();

  // Strip technical document analysis tags and map them nicely
  if (clean.includes("[DOCUMENT ANALYSÉ]") || clean.includes("[DOCUMENT NUMÉRISÉ]")) {
    const lowerClean = clean.toLowerCase();
    if (lowerClean.includes("bordereau") || lowerClean.includes("bancaire")) return "Bordereau bancaire";
    if (lowerClean.includes("reçu") || lowerClean.includes("recu") || lowerClean.includes("paiement")) return "Reçu de paiement";
    if (lowerClean.includes("facture")) return "Facture scannée";
    if (lowerClean.includes("bulletin") || lowerClean.includes("note")) return "Relevé de notes";
    if (lowerClean.includes("dépense") || lowerClean.includes("depense")) return "Justificatif dépense";
    if (lowerClean.includes("chèque") || lowerClean.includes("cheque")) return "Chèque bancaire";
    return "Document analysé";
  }

  // Strip technical bracket tags like [SOMETHING] or markdown
  clean = clean.replace(/^\[.*?\]\s*/g, "").replace(/[#*_`]/g, "").trim();
  const lower = clean.toLowerCase();

  if (lower.includes("caisse") || lower.includes("recette") || lower.includes("bilan") || lower.includes("chiffre")) {
    return "Point de caisse & recettes";
  }
  if (lower.includes("impayé") || lower.includes("retard") || lower.includes("non payé")) {
    return "Suivi des impayés";
  }
  if (lower.includes("dépense") || lower.includes("facture") || lower.includes("achat")) {
    return "Enregistrement dépense";
  }
  if (lower.includes("absence") || lower.includes("présence") || lower.includes("appel")) {
    return "Suivi des présences";
  }
  if (lower.includes("emploi du temps") || lower.includes("planning") || lower.includes("séance") || lower.includes("cours")) {
    return "Emploi du temps";
  }
  if (lower.includes("élève") || lower.includes("inscrit") || lower.includes("classe")) {
    return "Gestion des élèves";
  }
  if (lower.includes("prof") || lower.includes("enseignant") || lower.includes("salaire")) {
    return "Gestion du personnel";
  }
  if (lower.includes("annonce") || lower.includes("message aux parents") || lower.includes("notification")) {
    return "Diffusion d'annonce";
  }
  if (lower.startsWith("🎙️") || lower.includes("note vocale")) {
    return "Note vocale";
  }
  if (lower.startsWith("📷") || lower.includes("justificatif")) {
    return "Analyse justificatif";
  }

  const simplified = clean
    .replace(/^(donne[- ]moi|montre[- ]moi|combien|peux[- ]tu|est[- ]ce que|ajoute|enregistre|vérifie|calcule|trouve|affiche)\s+/i, "")
    .replace(/[?!.:;]+$/g, "")
    .trim();

  if (simplified.length > 3) {
    return (simplified.charAt(0).toUpperCase() + simplified.slice(1)).slice(0, 35);
  }
  return "Discussion Hnia";
}

/**
 * Main agent runner for SnapSchool Mobile app requests.
 */
async function runConversationTurn(input: MobileAgentInput): Promise<MobileAgentResponse> {
  const requestStartedAt = Date.now();
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  // 1. Parallel startup: fetch admin, transcribe audio (if provided), and load conversation
  const originalUserText = (input.userMessage || "").trim();

  if (input.audioBase64) {
    await input.onStatusUpdate?.({ step: "Transcription de votre message vocal..." });
  } else if (input.imageBase64) {
    await input.onStatusUpdate?.({ step: "Analyse du document / photo..." });
  } else {
    await input.onStatusUpdate?.({ step: "Analyse de votre demande..." });
  }

  const [admin, transcriptionResult, conversationLookup] = await Promise.all([
    prisma.admin.findFirst({
      where: { id: input.adminId, schoolId: input.schoolId, status: 'active', School: { status: 'ACTIVE' } },
      include: { School: true },
    }),
    input.audioBase64
      ? transcribeMobileAudio(input.audioBase64, input.audioMimeType, input.signal, undefined, input.schoolId).catch((audioErr) => {
          console.warn("[MobileAgent] Audio transcription failed", { type: audioErr?.name });
          return "";
        })
      : Promise.resolve(""),
    input.newConversation ? Promise.resolve(null) : input.conversationId
      ? prisma.aIConversation.findFirst({
          where: {
            id: input.conversationId,
            status: { not: "DELETED" },
            OR: [
              { adminId: input.adminId },
              { telegramAccount: { adminId: input.adminId } },
            ],
          },
          include: {
            messages: {
              orderBy: { createdAt: "desc" },
              take: 12,
            },
          },
        })
      : prisma.aIConversation.findFirst({
          where: {
            OR: [
              { adminId: input.adminId },
              { telegramAccount: { adminId: input.adminId } },
            ],
            status: { not: "DELETED" },
          },
          orderBy: { updatedAt: "desc" },
          include: {
            messages: {
              orderBy: { createdAt: "desc" },
              take: 16,
            },
          },
        }),
  ]);

  if (!admin) {
    return {
      success: false,
      conversationId: input.conversationId || "",
      message: "Administrateur introuvable.",
      error: "ADMIN_NOT_FOUND",
    };
  }

  if (input.conversationId && !input.newConversation && !conversationLookup) {
    return {
      success: false, conversationId: input.conversationId, error: 'CONVERSATION_NOT_FOUND',
      message: outputText(input.language, 'Discussion indisponible. Ouvrez une nouvelle discussion.',
        'Conversation unavailable. Start a new chat.', 'المحادثة غير متاحة. ابدأ محادثة جديدة.'),
    };
  }

  const adminName = [admin.name, admin.surname].filter(Boolean).join(" ") || admin.username;
  const schoolName = admin.School?.name || "SnapSchool";

  let transcription: string | undefined = transcriptionResult || undefined;
  if (transcription) {
    if (input.onTranscription) {
      try {
        await input.onTranscription(transcription);
      } catch {}
    }
    await input.onStatusUpdate?.({ step: "Hnia prépare votre action..." });
  }
  let effectiveUserMessage = originalUserText;
  if (transcription) {
    effectiveUserMessage = effectiveUserMessage
      ? `${effectiveUserMessage}\n${transcription}`
      : transcription;
  }
  let uploadedImageUrl: string | undefined;

  const enrollmentContact = conversationLookup ? enrollmentContactReply(effectiveUserMessage) : null;
  const explicitReview = isExplicitReviewRequest(effectiveUserMessage);

  // 3. Handle Image input if provided
  let analyzedDoc: any = null;
  if (input.imageBase64 && !explicitReview && !enrollmentContact) {
    try {
      const buffer = Buffer.from(input.imageBase64, "base64");
      const mime = input.imageMimeType || "image/jpeg";

      // Upload to storage asynchronously
      const publicUrl = await uploadTelegramPhotoToStorage(buffer, input.schoolId, "mobile_doc", mime);

      // Analyze document using Gemini Vision
      analyzedDoc = await analyzeTelegramImage(buffer, effectiveUserMessage);
      if (publicUrl) {
        uploadedImageUrl = publicUrl;
        analyzedDoc.publicUrl = publicUrl;
      }

      if (analyzedDoc) {
        effectiveUserMessage = buildMobileImageMessage(effectiveUserMessage, analyzedDoc, publicUrl || undefined);
      }
    } catch (imgErr) {
      console.warn("[MobileAgent] Image analysis failed", { type: imgErr instanceof Error ? imgErr.name : "unknown" });
    }
  }

  if (!effectiveUserMessage) {
    if (input.audioBase64) {
      return {
        success: true,
        conversationId: input.conversationId || "",
        message: "🎙️ Je n'ai pas entendu de voix ou le son était trop faible. Veuillez réessayer de parler un peu plus fort près du micro.",
      };
    }
    return {
      success: false,
      conversationId: input.conversationId || "",
      message: "Message vide.",
      error: "EMPTY_MESSAGE",
    };
  }

  const intentMessage = input.imageBase64 ? [originalUserText, transcription].filter(Boolean).join('\n') : effectiveUserMessage;

  // 4. Resolve conversation (already fetched concurrently during parallel startup)
  let conversation: any = conversationLookup;

  let conversationId: string;
  let historyMessages: { role: string; content: string; toolCallId?: string | null }[] = [];

  // Format clean user message for DB storage
  let userMessageForDB = intentMessage;
  if (input.imageBase64) {
    if (!userMessageForDB) {
      if (analyzedDoc?.merchant || analyzedDoc?.title) {
        userMessageForDB = `📷 ${analyzedDoc.merchant || analyzedDoc.title}${analyzedDoc.amount ? ` (${analyzedDoc.amount} DT)` : ""}`;
      } else {
        userMessageForDB = "📷 Justificatif / Document envoyé";
      }
    }
  }

  const savedUserContent = uploadedImageUrl
    ? `[IMAGE:${uploadedImageUrl}]\n${userMessageForDB}`
    : (userMessageForDB || effectiveUserMessage);

  if (conversation) {
    conversationId = conversation.id;
    historyMessages = [...conversation.messages].reverse();

    if (!conversation.adminId && input.adminId) {
      await prisma.aIConversation.update({
        where: { id: conversationId },
        data: { adminId: input.adminId },
      }).catch(() => null);
    }

    // If conversation has a default placeholder title, update it with smart generated title
    if (!conversation.title || conversation.title === "Nouvelle discussion" || conversation.title === "Nouvelle conversation") {
      const smartTitle = generateSmartConversationTitle(transcription || userMessageForDB || effectiveUserMessage, analyzedDoc);
      await prisma.aIConversation.update({
        where: { id: conversationId },
        data: { title: smartTitle },
      }).catch(() => null);
    }
  } else {
    const smartTitle = generateSmartConversationTitle(transcription || userMessageForDB || effectiveUserMessage, analyzedDoc);
    const newConv = await prisma.aIConversation.create({
      data: {
        adminId: input.adminId,
        source: input.source ?? "mobile",
        status: "ACTIVE",
        title: smartTitle,
      },
    });
    conversationId = newConv.id;
  }

  // Save user message (await to ensure persistence before function completes)
  try {
    await prisma.aIMessage.create({
      data: {
        conversationId,
        role: "user",
        content: savedUserContent,
      },
    });

    await prisma.aIConversation.update({
      where: { id: conversationId },
      data: { updatedAt: new Date() },
    });
  } catch (saveErr) {
    console.warn("[MobileAgent] User message save failed", { type: saveErr instanceof Error ? saveErr.name : "unknown" });
  }

  // 5. Tool Context
  const context: ToolContext = {
    web: input.source === 'web',
    payrollRequested: payrollRequest(intentMessage),
    schoolId: input.schoolId,
    adminId: input.adminId,
    adminName,
    language: input.language || "fr",
  };

  let state = await loadContinuation(conversationId, context);
  if (input.prepareExpenseReversalId !== undefined) {
    try {
      return await prepareReviewedAction(conversationId, context, state, 'void_expense', { expenseId: input.prepareExpenseReversalId });
    } catch {
      return { success: false, conversationId, message: 'Cette dépense est introuvable ou ne peut plus être annulée.', pendingConfirmation: null };
    }
  }
  const activeState = state && state.expiresAt > Date.now() ? state : null;
  const plainTurn = !input.imageBase64 && !input.refreshReadId;
  const reference = await traceStage('intent', async () => (plainTurn || explicitReview) ? continuationReply(intentMessage) : null);
  // A field correction or a request to see the draft takes precedence over
  // broad read shortcuts (e.g. "montre"). No action executes on this path.
  if (plainTurn) {
    const draftTurn = await handleSchoolActionTurn(intentMessage, conversationId, context, state);
    if (draftTurn) return draftTurn;
  }
  let webRead: WebRead | undefined;
  if (input.source === "web" && plainTurn) {
    const previous = await previousWebRead(conversationId, context, activeState);
    const billing = await webBillingTurn(intentMessage, conversationId, context, state, previous);
    if (billing) return billing;
    webRead = schoolFollowup(intentMessage, previous);
    if (!webRead && (!activeState || activeState.intent === "read")) {
      const question = ambiguousRead(intentMessage);
      if (question && !activeState?.operation) {
        await prisma.aIMessage.create({ data: { conversationId, role: "assistant", content: question } });
        return { success: true, conversationId, message: question, followUpSuggestions: [] };
      }
      const clarification = calendarClarification(intentMessage);
      if (clarification) {
        if (clarification.invalid) return { success: false, conversationId, message: outputText(input.language,
          "Date invalide. Indiquez une date au format AAAA-MM-JJ.", "Invalid date. Use YYYY-MM-DD.", "التاريخ غير صحيح. استخدم الصيغة YYYY-MM-DD.") };
        const message = outputText(input.language, "Vous souhaitez consulter l’emploi du temps ou les absences ?",
          "Would you like the timetable or attendance?", "هل تريد جدول الأوقات أم الغيابات؟");
        await prisma.aIMessage.create({ data: { conversationId, role: "assistant", content: message } });
        return { success: true, conversationId, message, followUpSuggestions: clarification.suggestions };
      }
    }
    // Resolve calendar requests before interpreting an absence query as a name.
    if (webRead?.name !== "get_attendance") {
      const attendance = await webAttendanceTurn(intentMessage, conversationId, context, state);
      if (attendance) return attendance;
    }
  }
  if (enrollmentContact && !input.refreshReadId) {
    const operation = activeState?.operation;
    const pendingEnrollment = operation?.name === 'create_student' && activeState?.proposalFingerprint &&
      (activeState.phase === 'awaiting_enrollment' || activeState.phase === 'awaiting_confirmation');
    const respond = async (message: string) => {
      await prisma.aIMessage.create({ data: { conversationId, role: 'assistant', content: message } });
      const review = pendingEnrollment ? await reviewPendingAction(conversationId, activeState) : null;
      return review ? { ...review, message } : { success: false, conversationId, message };
    };
    if (!pendingEnrollment || !operation) return respond('Ouvrez une fiche d’inscription avant d’ajouter un parent ou une photo.');

    const args = { ...operation.args };
    const notices: string[] = [];
    if (enrollmentContact.parent) {
      const parts = enrollmentContact.parent.trim().split(/\s+/);
      const conditions = parts.slice(1).flatMap((_, i) => {
        const first = parts.slice(0, i + 1).join(' ');
        const last = parts.slice(i + 1).join(' ');
        return [[first, last], [last, first]].map(([name, surname]) => ({
          name: { equals: name, mode: 'insensitive' as const },
          surname: { equals: surname, mode: 'insensitive' as const },
        }));
      });
      const parents = await prisma.parent.findMany({
        where: { schoolId: context.schoolId, OR: conditions }, select: { id: true, name: true, surname: true }, take: 2,
      });
      delete args.parentNameOrPhone;
      delete args.parentPhone;
      delete args.parentName;
      if (parents.length === 1) {
        args.parentNameOrPhone = parents[0].id;
        notices.push(`Parent sélectionné : ${parents[0].name} ${parents[0].surname}.`);
      } else notices.push('Choisissez le parent dans la fiche pour vérifier son identité.');
    }
    if (enrollmentContact.photo) {
      const mime = input.imageMimeType ?? 'image/jpeg';
      const image = input.imageBase64 && /^image\/(?:jpeg|png|webp|heic|heif)$/i.test(mime)
        ? Buffer.from(input.imageBase64, 'base64') : null;
      const url = image?.length ? await uploadTelegramPhotoToStorage(image, context.schoolId, 'enrollment_photo', mime) : null;
      if (url) {
        args.img = url;
        notices.push('Photo ajoutée à la fiche.');
      } else notices.push('Ajoutez la photo depuis la fiche ou renvoyez une image.');
    }
    try {
      return await prepareReviewedAction(conversationId, context, state, 'create_student', args, notices.join(' '));
    } catch {
      return respond('Impossible de mettre à jour la fiche. Vérifiez les renseignements.');
    }
  }
  const collecting = activeState?.phase === 'awaiting_enrollment';
  const enrollment: EnrollmentDraft | null = (plainTurn || explicitReview) && activeState?.proposalFingerprint &&
    (collecting || activeState.phase === 'awaiting_confirmation') && activeState.operation?.name === 'create_student'
    ? activeState.operation.args : null;
  const newEnrollment = plainTurn ? startEnrollment(intentMessage) : null;
  if (enrollment || newEnrollment) {
    const answer = enrollmentReplyText(intentMessage);
    const reply = enrollment ? continuationReply(answer) : reference;
    if (enrollment && reply?.kind === 'cancel') {
      const message = outputText(context.language, 'Inscription annulée. Aucun élève créé.',
        'Enrollment cancelled. No student was created.', 'أُلغي التسجيل. لم تتم إضافة أي تلميذ.');
      const saved = await transitionContinuation(conversationId, context, state, async tx => {
        await tx.aIMessage.create({ data: { conversationId, role: 'assistant', content: message } });
        return { state: { intent: 'action', phase: 'cancelled' }, value: true };
      }, true);
      return { success: Boolean(saved), conversationId, message: saved ? message : 'La discussion a changé. Réessayez.' };
    }

    // A reviewable card still accepts explicit edits. Do not consume unrelated
    // requests as field values or reopen a cancelled or expired proposal.
    const fee = enrollment && plainTurn ? enrollmentFeeUpdate(enrollment, intentMessage) : null;
    const draft = newEnrollment ?? (enrollment && fee?.changes ? { ...enrollment, ...fee.changes }
      : enrollment && !fee && reply?.kind === 'other' ? updateEnrollment(enrollment, intentMessage) : null);
    const showDraft = async (message: string) => {
      const review = activeState?.proposalId ? await reviewPendingAction(conversationId, activeState) : null;
      return review ? { ...review, message } : { success: false, conversationId, message };
    };
    if (fee?.invalid) return showDraft(outputText(context.language,
      'Tarif inchangé. Vérifiez le mois de l’année scolaire et le montant, par exemple « septembre 0 DT ».',
      'Tuition unchanged. Check the school month and amount, for example “September 0 TND”.',
      'لم يتغيّر المعلوم. تحقّق من الشهر والمبلغ، مثلاً «سبتمبر 0 دينار».'));
    if (draft) {
      const group = draft.className ? await resolveClassByName(context.schoolId, draft.className) : null;
      if (draft.className && !group) return showDraft(outputText(context.language,
        'Classe introuvable ou ambiguë. Vérifiez son nom dans la fiche.',
        'Class not found or ambiguous. Check its name on the form.', 'تحقّق من اسم القسم في الاستمارة.'));
      const verified = { ...draft, className: group?.name };
      const note = verified.name && verified.surname && verified.sex && !verified.className
        ? outputText(context.language, 'Vous pouvez encore préciser la classe.', 'You can still choose a class.', 'يمكنك اختيار القسم الآن.')
        : undefined;
      return prepareReviewedAction(conversationId, context, state, 'create_student', verified, note)
        .catch(() => ({ success: false, conversationId, message: 'Impossible de préparer l’inscription. Vérifiez les renseignements.' }));
    }
    if (enrollment && collecting && (reply?.kind === 'review' || reply?.kind === 'resume' ||
        /^\S+$/u.test(answer) || answer !== intentMessage.trim())) {
      return showDraft(enrollmentQuestion(enrollment, context.language) ?? 'Complétez la fiche d’inscription.');
    }
  }
  const guardianRead = activeState?.intent === 'read' && activeState.parentId && reference?.kind === 'guardian'
    ? { name: 'get_parents', args: { exactId: activeState.parentId } } : null;
  const studentRead = activeState?.intent === 'read' && activeState.studentId && reference?.kind === 'student'
    ? { name: 'get_student_profile', args: { studentNameOrId: activeState.studentId, exactId: true } } : null;
  if (activeState?.proposalIds?.length && reference?.kind === 'cancel') {
    const cancelled = await transitionContinuation(conversationId, context, state, async () => ({
      state: { intent: 'action', phase: 'cancelled', required: [] }, value: true,
    }));
    return { success: Boolean(cancelled), conversationId, message: cancelled ? 'Propositions annulées.' : 'Une décision est en cours.' };
  }
  if (activeState?.intent === 'action' && activeState.operation && reference && reference.kind !== 'other') {
    if (reference.kind === 'review') {
      return await reviewPendingAction(conversationId, activeState) ?? { success: false, conversationId, message: 'Aucune proposition active.' };
    }
    if (reference.kind === 'cancel') {
      const saved = await transitionContinuation(conversationId, context, state, async () => ({
        state: { ...activeState, phase: 'cancelled', proposalId: undefined, operation: undefined, required: [] },
        value: true,
      }), Boolean(activeState.proposalFingerprint));
      return { success: Boolean(saved), conversationId, message: saved ? 'Proposition annulée.' : 'La proposition a changé.' };
    }
    if (activeState.phase === 'paused' && reference.kind === 'resume') {
      return prepareReviewedAction(conversationId, context, state, activeState.operation.name, activeState.operation.args)
        .catch(() => ({ success: false, conversationId, message: 'Les détails de cette proposition ne sont plus valides.' }));
    }
    if (activeState.phase === 'awaiting_confirmation' && reference.kind === 'amount' &&
        typeof activeState.operation.args.amount === 'number' && reference.amount > 0) {
      return prepareReviewedAction(conversationId, context, state, activeState.operation.name, { ...activeState.operation.args, amount: reference.amount })
        .catch(() => ({ success: false, conversationId, message: 'Le montant proposé est invalide.' }));
    }
  }
  if (reference?.kind === 'resume' && activeState?.phase === 'awaiting_entity' && activeState.selectionReadId) {
    const read = await prisma.aIToolCall.findFirst({ where: {
      id: activeState.selectionReadId, conversationId, status: 'EXECUTED', requiresConfirm: false,
      toolName: activeState.targetRole === 'parent' ? 'get_parents' : 'get_students',
    } });
    if (read && (read.result as { scopeSchoolId?: string } | null)?.scopeSchoolId === context.schoolId) {
      const message = activeState.targetRole === 'parent' ? 'Précisez le parent dans cette liste.' : 'Sélectionnez l’élève pour reprendre le paiement.';
      await prisma.aIMessage.create({ data: { conversationId, role: 'assistant', content: message, toolCallId: read.id } });
      return { success: true, conversationId, message, ...buildReadPresentation(read.toolName, read.arguments as Record<string, unknown>, read.result, context, read.id) };
    }
  }
  if ((plainTurn || explicitReview) && !guardianRead && !studentRead && !webRead) {
    const continuation = await handlePaymentContinuation(intentMessage, conversationId, context, state);
    if (continuation) return continuation;
  }
  if (explicitReview) {
    const message = 'Aucune proposition active. Ouvrez une nouvelle proposition avant de confirmer.';
    await prisma.aIMessage.create({ data: { conversationId, role: 'assistant', content: message } });
    return { success: true, conversationId, message };
  }
  const billingFollowup = plainTurn ? billingStatusFollowup(intentMessage) : null;
  let billingRead: ReturnType<typeof getExactSchoolRead> = null;
  // Web has already resolved tuition questions with its student picker.
  // For mobile, use the same question parser and the exact, school-scoped read.
  const tuition = plainTurn && input.source !== "web" ? tuitionQuestion(intentMessage) : undefined;
  if (tuition) {
    const pronoun = isStudentPronoun(tuition.name);
    const subject = pronoun ? verifiedBillingSubject(activeState) : tuition.name;
    if (!subject) {
      const message = outputText(input.language, "Quel élève souhaitez-vous vérifier ? Indiquez son nom complet.",
        "Which student should I check? Include their full name.", "أي تلميذ تقصد؟ اذكر اسمه الكامل.");
      await prisma.aIMessage.create({ data: { conversationId, role: "assistant", content: message } });
      return { success: true, conversationId, message };
    }
    billingRead = !pronoun && !subject.includes(" ")
      ? { name: "get_students", args: { query: subject, limit: 50, offset: 0 } }
      : { name: "get_student_billing", args: {
        studentNameOrId: subject, kind: "TUITION", period: tuition.period ?? schoolDate().slice(0, 7),
      } };
  } else if (billingFollowup && activeState?.studentId) {
    billingRead = { name: 'get_student_billing', args: {
      studentNameOrId: activeState.studentId,
      ...(billingFollowup.kind ? { kind: billingFollowup.kind } : {}),
      ...(billingFollowup.currentMonth ? { period: schoolDate().slice(0, 7) } : {}),
    } };
  }
  const pronounPayment = plainTurn ? getPronounPayment(intentMessage) : null;
  if ((pronounPayment || billingFollowup) && !activeState?.studentId) {
    const message = 'De quel élève s’agit-il ? Indiquez son nom ou son identifiant.';
    await prisma.aIMessage.create({ data: { conversationId, role: 'assistant', content: message } });
    return { success: true, conversationId, message };
  }
  const contextualPayment = pronounPayment && activeState?.studentId ? `Élève ${activeState.studentId} ${pronounPayment}` : null;
  if (plainTurn && activeState?.phase === 'awaiting_entity' && activeState.targetRole === 'parent' && activeState.selectionReadId) {
    const previous = await prisma.aIToolCall.findFirst({ where: {
      id: activeState.selectionReadId, conversationId, toolName: 'get_parents', status: 'EXECUTED', requiresConfirm: false,
    } });
    const payload = previous?.result as { scopeSchoolId?: string; parents?: { id: string; fullName: string }[]; hasMore?: boolean } | null;
    const target = intentMessage.trim().replace(/^(?:parent|weli|ولي)\s+/iu, '');
    const matches = payload?.scopeSchoolId === context.schoolId
      ? payload.parents?.filter(parent => parent.id === target || (!payload.hasMore &&
        normalizeEntityName(parent.fullName) === normalizeEntityName(target)))
      : [];
    if (matches?.length === 1) {
      const [year, month] = (activeState.period ?? '').split('-').map(Number);
      return await prepareContinuationPayment(conversationId, context, state, 'record_parent_payment', {
        parentNameOrId: matches[0].id, amount: activeState.amount, paymentMethod: activeState.paymentMethod,
        ...(month && year ? { month, year } : {}),
      }).catch(() => ({ success: false, conversationId, error: 'PAYMENT_UNAVAILABLE', message: 'Vérifiez le bénéficiaire, le mois et le montant.' }));
    }
  }
  const classReply = plainTurn && activeState?.phase === 'awaiting_entity' && activeState.targetRole === 'student'
    ? intentMessage.match(/^(?:(?:celui|celle) (?:de la classe|en)|the one in|classe)?\s*(\d+[a-z])$/iu)?.[1] : undefined;
  if (classReply && activeState?.selectionReadId) {
    const original = await prisma.aIToolCall.findFirst({ where: {
      id: activeState.selectionReadId, conversationId, toolName: 'get_students', status: 'EXECUTED', requiresConfirm: false,
    } });
    const filters = original?.arguments as { query?: string } | undefined;
    if (filters?.query) {
      const args = { query: filters.query, className: classReply, limit: 50 };
      const fresh = await executeFreshSchoolRead('get_students', args, context, conversationId);
      if (fresh.success) {
        const saved = await transitionContinuation(conversationId, context, state, async () => ({
          state: { ...activeState, readId: fresh.toolCallId, selectionReadId: fresh.toolCallId }, value: true,
        }));
        if (!saved) return { success: false, conversationId, error: 'STALE_CONTINUATION', message: 'La discussion a changé. Réessayez.' };
        if (fresh.output.total === 1 && fresh.output.students?.[0]?.id) {
          return { conversationId, ...await selectStudent({
            readId: fresh.toolCallId, studentId: fresh.output.students[0].id, task: 'payment',
          }, context) };
        }
        await prisma.aIMessage.create({ data: { conversationId, role: 'assistant', content: fresh.message, toolCallId: fresh.toolCallId } });
        return { success: true, conversationId, message: fresh.message, executedTool: 'get_students',
          ...buildReadPresentation('get_students', args, fresh.output, context, fresh.toolCallId) };
      }
    }
  }
  const paymentDraft = webRead || billingRead || guardianRead || studentRead ? null : await getNamedPaymentDraft(contextualPayment || intentMessage, context);
  if (paymentDraft?.args && paymentDraft.toolName) {
    try {
      return await prepareContinuationPayment(conversationId, context, state, paymentDraft.toolName, paymentDraft.args);
    } catch (error) {
      return { success: false, conversationId, message: error instanceof Error ? error.message : 'Proposition indisponible.' };
    }
  }
  if (state?.proposalIds?.length) {
    const saved = await transitionContinuation(conversationId, context, state, async () => ({
      state: { intent: 'read', phase: 'ready' }, value: true,
    }));
    if (!saved) return { success: false, conversationId, error: 'STALE_CONTINUATION', message: 'Une décision est en cours.' };
    state = await loadContinuation(conversationId, context);
  }
  if (state?.proposalId) {
    const pending = Boolean(state.proposalFingerprint);
    const interrupted = await transitionContinuation(conversationId, context, state, async () => ({
      state: { ...state!, proposalId: undefined, phase: pending && activeState ? 'paused' : 'ready',
        ...(pending && activeState ? {} : { intent: 'read' }) },
      value: true,
    }), Boolean(pending));
    if (!interrupted) return { success: false, conversationId, error: 'STALE_CONTINUATION', message: 'La discussion a changé. Réessayez.' };
    state = await loadContinuation(conversationId, context);
  }
  if (paymentDraft?.pending?.role) {
    const { role, query, className, month, year, amount, paymentMethod } = paymentDraft.pending;
    const tool = role === 'student' ? 'get_students' : 'get_parents';
    const args = { query, ...(className ? { className } : {}), month, year };
    const fresh = await executeFreshSchoolRead(tool, args, context, conversationId);
    if (fresh.success) {
      const message = role === 'parent'
        ? `${fresh.message}\n\nIndiquez le nom complet ou l’identifiant du parent pour poursuivre.`
        : fresh.output.students?.length ? 'Sélectionnez l’élève pour préparer le paiement.' : 'Aucun élève trouvé. Précisez son nom ou sa classe.';
      const saved = await transitionContinuation(conversationId, context, state, async tx => {
        await tx.aIMessage.create({ data: { conversationId, role: 'assistant', content: message, toolCallId: fresh.toolCallId } });
        return { state: { intent: 'payment', phase: 'awaiting_entity', action: role === 'student' ? 'record_payment' : 'record_parent_payment', targetRole: role,
          period: `${year}-${String(month).padStart(2, '0')}`, amount, paymentMethod, readId: fresh.toolCallId, selectionReadId: fresh.toolCallId,
          required: amount === undefined ? ['entity', 'amount', 'confirmation'] : ['entity', 'confirmation'] }, value: true };
      });
      if (!saved) return { success: false, error: 'STALE_CONTINUATION', conversationId, message: 'La discussion a changé. Réessayez.' };
      return { success: true, conversationId, message,
        ...buildReadPresentation(tool, args, fresh.output, context, fresh.toolCallId) };
    }
  }
  if (paymentDraft) {
    const message = paymentDraft.clarification || proposalMessage(input.language, true);
    await prisma.aIMessage.create({ data: { conversationId, role: 'assistant', content: message } });
    return { success: true, conversationId, message, followUpSuggestions: paymentDraft.suggestions || [] };
  }

  const rememberRead = async (fresh: Awaited<ReturnType<typeof executeFreshSchoolRead>>) => {
    if (!fresh.success || fresh.output?.scopeSchoolId !== context.schoolId) {
      if (input.source === "web" && activeState?.intent === "read") {
        await transitionContinuation(conversationId, context, state, async () => ({
          state: { intent: "read", phase: "failed" }, value: true,
        }));
      }
      return;
    }
    const id = fresh.output.studentId ?? fresh.output.student?.id
      ?? (fresh.output.records?.length === 1 && fresh.output.hasMore === false ? fresh.output.records[0].studentId : undefined);
    const entities = typeof id === 'string' ? await studentContext(id, context.schoolId) : {
      ...(fresh.output.totalClasses === 1 && Number.isInteger(fresh.output.classes?.[0]?.id) ? { classId: fresh.output.classes[0].id as number } : {}),
      ...(Number.isInteger(fresh.output.classId) ? { classId: fresh.output.classId as number } : {}),
      ...(fresh.output.parents?.length === 1 && fresh.output.total === 1 && typeof fresh.output.parents[0].id === 'string'
        ? { parentId: fresh.output.parents[0].id as string } : {}),
    };
    const pending = state && state.expiresAt > Date.now() && (state.phase === 'paused' || state.phase === 'awaiting_entity') ? state : null;
    const candidatePage = pending?.phase === 'awaiting_entity' && pending.targetRole === 'student' && Array.isArray(fresh.output.students);
    await transitionContinuation(conversationId, context, state, async () => ({
      state: {
        ...(pending ?? { intent: 'read', phase: 'ready',
          studentId: input.source === 'web' || Array.isArray(fresh.output.students) ? undefined : activeState?.studentId,
          parentId: input.source === 'web' || Array.isArray(fresh.output.parents) ? undefined : activeState?.parentId,
          classId: input.source === "web" || Array.isArray(fresh.output.classes) ? undefined : activeState?.classId,
          period: Number.isInteger(fresh.output.year) && Number.isInteger(fresh.output.month)
            ? `${fresh.output.year}-${String(fresh.output.month).padStart(2, '0')}` : input.source === "web" ? undefined : activeState?.period,
          ...(webRead?.pickTimetable && { operation: { name: "timetable_lookup", args: webRead.pickTimetable } }),
          ...entities }),
        readId: fresh.toolCallId,
        ...(candidatePage ? { selectionReadId: fresh.toolCallId } : {}),
      },
      value: true,
    }));

  };

  // Resolve explicit purchases before general chat/history can select an unrelated read.
  // This path only creates a proposal; the expense tool runs exclusively in confirmMobileAction.
  const purchaseDraft = getPurchaseDraft(intentMessage, analyzedDoc, uploadedImageUrl, Boolean(input.imageBase64));
  if (purchaseDraft) {
    if (purchaseDraft.clarification) {
      await prisma.aIMessage.create({ data: { conversationId, role: 'assistant', content: purchaseDraft.clarification } });
      return { success: true, conversationId, message: purchaseDraft.clarification, imageUrl: uploadedImageUrl, transcription };
    }
    return { ...await prepareReviewedAction(conversationId, context, state, 'add_expense', purchaseDraft.args || {}),
      transcription, imageUrl: uploadedImageUrl };

  }

  // 6. Fast-path checks
  const msgLower = effectiveUserMessage.trim().toLowerCase();
  if (/^(bonjour|salut|ahla(?: bik)?|aslema|salam|hello|hi)[\s!?.]*$/i.test(msgLower)) {
    const greeting = outputText(input.language, `Bonjour ${adminName}. Je suis Hnia, votre assistante SnapSchool. Comment puis-je vous aider ?`, `Hello ${adminName}. I am Hnia, your SnapSchool assistant. How can I help you?`, `مرحباً ${adminName}. أنا هنية، مساعدتكم في SnapSchool. كيف يمكنني مساعدتكم؟`);
    await prisma.aIMessage.create({
      data: { conversationId, role: "assistant", content: greeting },
    });
    await input.onStatusUpdate?.({ step: "Rédaction de la réponse..." });
    await input.onTokenDelta?.(greeting);
    return {
      success: true,
      conversationId,
      message: greeting,
      transcription,
      analyzedDocument: analyzedDoc,
      imageUrl: uploadedImageUrl,
      followUpSuggestions: ["Caisse du jour 💰", "Absences 📋", "Emploi du temps ⏰"],
    };
  }

  // Only exact, unambiguous shortcuts may bypass model parsing. Scoped questions use native tool arguments.
  let exactRead = billingRead ?? guardianRead ?? studentRead ?? webRead ?? getExactSchoolRead(intentMessage);
  if (input.refreshReadId) {
    const previous = await prisma.aIToolCall.findFirst({ where: { id: input.refreshReadId, conversationId, status: 'EXECUTED', requiresConfirm: false, toolName: { in: [...READ_ONLY_ACTIONS] } } });
    if (!previous) return { success: false, conversationId, message: 'Cette consultation ne peut pas être actualisée.', error: 'READ_NOT_FOUND' };
    if ((previous.result as any)?.scopeSchoolId && (previous.result as any).scopeSchoolId !== input.schoolId) return { success: false, conversationId, message: 'Cette consultation appartient à un autre établissement.', error: 'READ_NOT_FOUND' };
    exactRead = { name: previous.toolName, args: (previous.arguments as Record<string, any>) || {} };
    if (input.nextReadPage === true) {
      const result = previous.result as any;
      if (!Number.isInteger(result?.nextOffset) || result?.hasMore !== true) return { success: false, conversationId, message: 'Aucune page suivante pour cette consultation.', error: 'NO_NEXT_PAGE' };
      exactRead.args = { ...exactRead.args, offset: result.nextOffset };
    }
  }
  const verifying = isVerificationFollowup(intentMessage);
  const nextPage = isNextPage(intentMessage);
  if (!input.refreshReadId && (verifying || nextPage)) {
    const previous = await prisma.aIToolCall.findFirst({
      where: { conversationId, status: "EXECUTED", requiresConfirm: false, toolName: { in: [...READ_ONLY_ACTIONS] }, ...(state?.readId ? { id: state.readId } : nextPage ? { id: '' } : {}) },
      orderBy: { createdAt: "desc" },
    });
    if (previous) {
      const args = { ...((previous.arguments as Record<string, any>) || {}) };
      if (nextPage) {
        const result = previous.result as any;
        if (result?.nextOffset === null || result?.hasMore === false) {
          const message = "La liste vérifiée est déjà complète pour ce filtre. Dites-moi si vous souhaitez consulter une autre classe.";
          await prisma.aIMessage.create({ data: { conversationId, role: "assistant", content: message } });
          return { success: true, conversationId, message };
        }
        if (typeof result?.nextOffset === "number") args.offset = result.nextOffset;
        else {
          const message = outputText(input.language, 'Ce résultat n’a pas de page suivante.', 'This result has no next page.', 'لا توجد صفحة تالية لهذه النتيجة.');
          await prisma.aIMessage.create({ data: { conversationId, role: "assistant", content: message, toolCallId: previous.id } });
          return { success: true, conversationId, message };
        }
      }
      if (verifying || typeof (previous.result as any)?.nextOffset === "number") exactRead = { name: previous.toolName, args };
    } else {
      const message = nextPage
        ? outputText(input.language, 'Quelle liste souhaitez-vous continuer ?', 'Which list would you like to continue?', 'أي قائمة تريد متابعتها؟')
        : "Je n'ai pas de consultation vérifiable à reprendre dans cette discussion. Précisez la classe ou les données à vérifier, par exemple « élèves de la classe 1A ».";
      await prisma.aIMessage.create({ data: { conversationId, role: "assistant", content: message } });
      return { success: true, conversationId, message };
    }
  }
  const turnDeadlineMs = getHniaModelTimeoutMs();
  const modelBudget = createModelBudget(turnDeadlineMs, input.signal);
  const candidateModels = getAvailableModels(getMobileHniaModels());
  // Select tools from the actual request, never from vision output or assistant prose.
  const previousUserMessage = historyMessages.filter(message => message.role === "user").at(-1)?.content;
  const verifiedTypes = plainTurn && activeState?.intent === 'read' && activeState.phase === 'ready' &&
    !activeState.proposalId && !activeState.proposalIds?.length ? contextTypes(activeState) : [];
  const allowed = exactRead ? [] : getMobileDeclarations(intentMessage, previousUserMessage, verifiedTypes)
    .filter(tool => context.payrollRequested || !["get_teacher_payroll", "get_salary_details", "get_salary_payslip"].includes(tool.name));
  const { tools: declarations, domain } = plainTurn && process.env.HNIA_DISABLE_FOCUSED_TOOLS !== "1"
    ? focusTools(intentMessage, allowed) : { tools: allowed, domain: "general" };
  const permittedToolNames = new Set<string>(declarations.map(tool => tool.name));
  if (!exactRead && plainTurn && !input.audioBase64 && activeState) {
    const permitted = new Set<string>(declarations.filter(tool => !requiresActionConfirmation(tool.name, TOOLS[tool.name])).map(tool => tool.name));
    const plan = await planContextualRead({ message: intentMessage, state: activeState, context, permitted, domain,
      fallback: candidateModels[0], budget: modelBudget, timeout: turnDeadlineMs }).catch(() => null);
    if (plan) exactRead = { name: plan.tool, args: plan.args };
  }
  if (exactRead) {
    await input.onStatusUpdate?.({ step: verifying ? "Nouvelle vérification en base..." : "Consultation des données...", tool: exactRead.name });
    const fresh = await executeFreshSchoolRead(exactRead.name, exactRead.args, context, conversationId);
    const requestedClass = 'className' in exactRead.args ? exactRead.args.className : undefined;
    if (input.source === "web" && !fresh.success && typeof requestedClass === "string" &&
        !await resolveClassByName(context.schoolId, requestedClass)) {
      const message = outputText(input.language,
        "Je ne trouve pas de classe unique pour « " + requestedClass + " ». Choisissez une classe dans la liste.",
        "I couldn’t identify that class. Choose a class from the list.", "لم أجد قسماً مطابقاً. اختر قسماً من القائمة.");
      const saved = await transitionContinuation(conversationId, context, state, async tx => {
        await tx.aIMessage.create({ data: { conversationId, role: "assistant", content: message, toolCallId: fresh.toolCallId } });
        return { state: { intent: "read", phase: "ready", readId: fresh.toolCallId }, value: true };
      });
      return { success: Boolean(saved), conversationId, message, followUpSuggestions: ["Liste des classes"] };
    }
    await rememberRead(fresh);
    const message = (verifying && fresh.success ? "**Nouvelle vérification en base effectuée.**\n\n" : "") + fresh.message;
    const presentation = buildReadPresentation(exactRead.name, exactRead.args, fresh.output, { schoolId: input.schoolId, schoolName }, fresh.toolCallId);
    if (presentation.evidence?.total !== null && presentation.evidence?.total !== undefined) await input.onStatusUpdate?.({ step: `${presentation.evidence.total} résultat(s) vérifié(s)`, tool: exactRead.name });
    await prisma.aIMessage.create({ data: { conversationId, role: "assistant", content: message, toolCallId: fresh.toolCallId } });
    return { success: true, conversationId, message, transcription, executedTool: exactRead.name, ...presentation,
      webReport: input.source === 'web' ? buildWebReport(exactRead.name, exactRead.args, fresh.output, fresh.toolCallId, webRead?.pickTimetable) : undefined, followUpSuggestions: [] };
  }

  // 9. Build History
  const rawTurns: { role: "user" | "model"; text: string }[] = [];
  for (const m of historyMessages) {
    if (!m.content?.trim()) continue;
    // Old conversations can contain model-generated names without a school read.
    // Never replay database result bodies, rosters or document payloads to a model.
    if (m.toolCallId || (m.role === "assistant" && looksLikeRoster(m.content)) || m.content.length > 1200) {
      rawTurns.length = 0;
      continue;
    }
    rawTurns.push({
      role: m.role === "assistant" ? "model" : "user",
      text: m.content.trim(),
    });
  }

  const normalizedTurns: { role: "user" | "model"; text: string }[] = [];
  for (const turn of rawTurns) {
    if (
      normalizedTurns.length > 0 &&
      normalizedTurns[normalizedTurns.length - 1].role === turn.role
    ) {
      normalizedTurns[normalizedTurns.length - 1].text += `\n${turn.text}`;
    } else {
      normalizedTurns.push({ role: turn.role, text: turn.text });
    }
  }

  while (normalizedTurns.length > 0 && normalizedTurns[0].role !== "user") {
    normalizedTurns.shift();
  }
  while (
    normalizedTurns.length > 0 &&
    normalizedTurns[normalizedTurns.length - 1].role !== "model"
  ) {
    normalizedTurns.pop();
  }

  const historyContents = boundedHistory(normalizedTurns).map((t) => ({
    role: t.role,
    parts: [{ text: t.text }],
  }));

  const typedAmounts = explicitCurrencyAmounts(intentMessage);
  const receivedAmount = explicitReceivedAmount(intentMessage);
  const proposalArgs = (name: string, args: Record<string, any>) => {
    const value = { ...args };
    if (['record_payment', 'record_parent_payment'].includes(name) && !value.items?.length) {
      delete value.items;
      if (receivedAmount !== undefined) value.amount = receivedAmount;
      else delete value.amount;
    } else if (name === 'add_expense' && typedAmounts.length === 1) value.amount = typedAmounts[0];
    if (['create_student', 'update_student'].includes(name)) {
      if (uploadedImageUrl && /(?:photo|portrait|profil)/iu.test(intentMessage)) value.img = uploadedImageUrl;
      else delete value.img;
    }
    return freezeMobileActionArguments(name, value);
  };
  const mayProposeAction = declarations.some(tool => requiresActionConfirmation(tool.name, TOOLS[tool.name]));
  if (!apiKey) {
    return { success: false, conversationId, message: "Clé GEMINI_API_KEY non configurée sur le serveur.", error: "MISSING_API_KEY" };
  }
  const genAI = new GoogleGenerativeAI(apiKey);
  // The focused paths need no extra class lookup and never put the admin name into the prompt.
  const prompt = domain !== 'general' ? focusedPrompt(domain) : buildMobileHniaSystemInstruction({
    schoolName, adminName,
    classNames: await prisma.class.findMany({
      where: { schoolId: input.schoolId }, select: { name: true }, orderBy: { name: "asc" }, take: 12,
    }).then(classes => classes.map(item => item.name)).catch(() => [] as string[]),
  });
  const references = activeState?.intent === "read" && activeState.phase === "ready" ? contextTypes(activeState) : [];
  const systemInstruction = [prompt, outputLanguageInstruction(input.language), contextReferenceInstruction,
    "Verified reference types: " + (references.join(", ") || "none")].join("\n");
  routeUsage('native', domain, declarations.length, systemInstruction.length + JSON.stringify(declarations).length +
    JSON.stringify(historyContents).length + effectiveUserMessage.length);
  let toolStarted = false;
  const executedToolResults: Map<string, any> = new Map();

  for (let modelIndex = 0; modelIndex < candidateModels.length && modelBudget.available(); modelIndex++) {
    const modelName = candidateModels[modelIndex];
    const modelStartedAt = Date.now();
    let streamedAnyToken = false;
    const attemptLimitMs = modelIndex < candidateModels.length - 1 ? Math.floor(turnDeadlineMs * 0.6) : turnDeadlineMs;
    try {
      const model = genAI.getGenerativeModel({
        model: modelName,
        systemInstruction,
        safetySettings: [
          HarmCategory.HARM_CATEGORY_HARASSMENT,
          HarmCategory.HARM_CATEGORY_HATE_SPEECH,
          HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT,
          HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT,
        ].map(category => ({ category, threshold: HarmBlockThreshold.BLOCK_MEDIUM_AND_ABOVE })),
        ...(declarations.length > 0
          ? {
              tools: [
                {
                  functionDeclarations: declarations,
                },
              ],
            }
          : {}),
        generationConfig: {
          temperature: 0.15,
          maxOutputTokens: domain === "general" ? 2048 : 768,
        },
      });

      const chat = model.startChat({ history: historyContents });
      await input.onStatusUpdate?.({ step: "Recherche en cours..." });
      
      const sendMessage = (parts: Parameters<typeof chat.sendMessage>[0]) => traceStage('model', () => measuredCall(modelName, 'chat', () => modelBudget.run(async requestOptions => {
        if (!input.onTokenDelta) return chat.sendMessage(parts, requestOptions);
        const streamed = await chat.sendMessageStream(parts, requestOptions);
        for await (const chunk of streamed.stream) {
          const delta = chunk.text();
          if (delta && !mayProposeAction && !needsFreshSchoolData(intentMessage)) {
            streamedAnyToken = true;
            await input.onTokenDelta(delta);
          }
        }
        return { response: await streamed.response };
      }, attemptLimitMs), result => result.response.usageMetadata), 'generate');
      let response = await sendMessage([{ text: effectiveUserMessage }]);
      let candidate = response.response;

      let functionCalls = candidate.functionCalls();
      if (!functionCalls?.length && claimsUnbackedAction(candidate.text() || '')) {
        candidate = (await sendMessage([{ text: 'Aucune proposition serveur ne correspond à ce texte. Pour préparer une action, appelle la fonction native autorisée. Ne prétends pas avoir créé une carte. Si le montant manque, demande-le sans en inventer un.' }])).response;
        functionCalls = candidate.functionCalls();
        if (!functionCalls?.length) {
          const message = outputText(input.language, 'Je n’ai pas pu préparer une proposition vérifiable. Précisez le destinataire et le montant. Aucune action n’a été effectuée.', 'I could not prepare a verifiable proposal. Specify the recipient and amount. No action was performed.', 'تعذّر إعداد مقترح قابل للمراجعة. يرجى تحديد المستفيد والمبلغ. لم تُنفَّذ أي عملية.');
          await prisma.aIMessage.create({ data: { conversationId, role: 'assistant', content: message } });
          return { success: true, conversationId, message };
        }
      }
      if (!functionCalls?.length && (needsFreshSchoolData(intentMessage) || looksLikeRoster(candidate.text() || ""))) {
        const grounded = await sendMessage([{ text: "Cette question demande des données actuelles de l'école. Consulte obligatoirement un outil autorisé, en conservant la classe, les dates et les personnes demandées. Si le filtre est ambigu, demande une précision sans annoncer de chiffres." }]);
        candidate = grounded.response;
        functionCalls = candidate.functionCalls();
        if (!functionCalls?.length) {
          const message = outputText(input.language,
            "Je n'ai pas pu vérifier ces données. Pouvez-vous préciser la classe, la personne ou la période ?",
            "I couldn’t verify those records. Which class, person, or period should I look up?",
            "تعذّر التحقق من هذه البيانات. ما القسم أو الشخص أو الفترة التي تقصدها؟");
          await prisma.aIMessage.create({ data: { conversationId, role: "assistant", content: message } });
          return { success: true, conversationId, message };
        }
      }
      let lastExecutedTool: string | undefined;
      let finalReply: string | undefined;
      let webReport: WebReport | undefined;
      let detectedWidget: MobileAgentResponse["widget"] = null;
      let evidence: any = null;
      let readToolCallId: string | undefined;

      const MAX_TOOL_ITERATIONS = 5;
      let iterations = 0;

      while (functionCalls && functionCalls.length > 0 && iterations < MAX_TOOL_ITERATIONS) {
        iterations++;
        if (functionCalls.length > 10 || functionCalls.some(call => !permittedToolNames.has(call.name))) {
          finalReply = "Je n'ai pas pu relier cette réponse à votre demande. Précisez l'opération souhaitée. Aucune modification effectuée.";
          break;
        }
        try {
          functionCalls = await Promise.all(functionCalls.map(async call => {
            const args = await bindVerifiedContext(call.name, call.args || {}, state, context);
            const intent = call.name === 'get_class_timetable' ? 'timetable'
              : call.name === 'get_student_billing' ? 'billing_status' : undefined;
            if (intent) {
              const trusted = resolveSemanticIntent(intent, intentMessage, {
                ...(typeof args.className === 'string' ? { className: args.className } : {}),
                ...(typeof args.studentNameOrId === 'string' ? { studentId: args.studentNameOrId } : {}),
              });
              const slot = intent === 'timetable' ? 'day' : 'kind';
              if (trusted?.args[slot] !== undefined) args[slot] = trusted.args[slot];
            }
            return { ...call, args };
          }));
        } catch {
          finalReply = 'Précisez la personne, la classe ou la période concernée.';
          break;
        }
        const call = functionCalls[0];
        const toolName = call.name;
        const toolArgs = (call.args || {}) as Record<string, any>;
        const toolDef = TOOLS[toolName];

        if (!toolDef) {
          console.warn(`[MobileAgent] Unknown tool call: ${toolName}`);
          let errResponse = await sendMessage([{
            functionResponse: {
              name: toolName,
              response: { error: true, message: `L'outil '${toolName}' n'existe pas. Utilisez un outil valide de la liste disponible.` }
            }
          }]);
          candidate = errResponse.response;
          functionCalls = candidate.functionCalls();
          continue;
        }

        const toolLabels: Record<string, string> = {
          get_daily_caisse: "Calcul de la caisse...",
          get_payments: "Vérification des paiements...",
          get_attendance: "Consultation des présences...",
          get_student_profile: "Recherche de la fiche élève...",
          get_teacher_profile: "Recherche de la fiche enseignant...",
          get_class_timetable: "Consultation de l'emploi du temps...",
          add_expense: "Préparation de la dépense...",
          record_payment: "Préparation de l'encaissement...",
          get_payment_receipt: "Génération de la quittance PDF...",
          mark_class_attendance: "Enregistrement de l'appel...",
          send_push_notification: "Préparation de la notification...",
          search_wikipedia: "Recherche d'informations...",
          teach_hnia: "Mémorisation de la consigne...",
          get_hnia_teachings: "Consultation de la mémoire...",
          get_financial_anomalies: "Analyse des finances...",
          get_school_stats: "Calcul des statistiques...",
        };
        const stepLabel = toolLabels[toolName] || `Exécution : ${toolName}...`;
        await input.onStatusUpdate?.({ step: stepLabel, tool: toolName });

        toolStarted = true;
        if (functionCalls.some(call => requiresActionConfirmation(call.name, TOOLS[call.name]))) {
          // A generative tool call is not evidence of identity, contact details,
          // consent, category or currency. These drafts use server-side extraction.
          if (functionCalls.some(call => ['create_parent', 'create_student', 'update_parent', 'add_expense'].includes(call.name))) {
            finalReply = outputText(input.language,
              'Précisez les champs à préparer (ex. « prénom …, nom … » ou « dépense …, montant … DT, catégorie … »). Aucune modification effectuée.',
              'Please specify the details to review. No changes were made.', 'حدّد البيانات المطلوب مراجعتها. لم يتم أي تغيير.');
            break;
          }
          const payments = functionCalls.filter(call => ['record_payment', 'record_parent_payment'].includes(call.name));
          if (payments.length && (payments.length > 1 || /[?؟]/u.test(intentMessage) ||
              !supportedPaymentLines(intentMessage, (payments[0].args as Record<string,unknown>)?.items))) {
            finalReply = outputText(input.language,
              "Précisez un élève et le montant reçu pour chaque service en DT. Aucun paiement enregistré.",
              "Specify one student and the amount received for each service in TND. No payment recorded.",
              "حدّد تلميذا واحدا والمبلغ المستلم لكل خدمة بالدينار. لم يتم تسجيل أي دفعة.");
            break;
          }
          // Mixed payment requests must be resolved separately. For independent
          // operations the existing batch stages only writes and executes no reads.
          if (payments.length && functionCalls.some(call => !requiresActionConfirmation(call.name, TOOLS[call.name]))) {
            finalReply = outputText(input.language, "Je peux d’abord vérifier les données, puis préparer la modification. Que dois-je vérifier ?",
              "I can check the records first, then prepare the change. What should I verify?", "يمكنني التحقق أولاً ثم إعداد التغيير. ماذا أتحقق منه؟");
            break;
          }
          if (functionCalls.length !== 1) {
            return await prepareReviewedBatch(conversationId, context, state, functionCalls
              .filter(call => requiresActionConfirmation(call.name, TOOLS[call.name]))
              .map(call => ({ name: call.name, args: proposalArgs(call.name, call.args || {}) })));
          }
          const args = proposalArgs(toolName, toolArgs);
          if (toolName === 'record_payment' || toolName === 'record_parent_payment') {
            return await prepareContinuationPayment(conversationId, context, state, toolName, args);
          }
          return await prepareReviewedAction(conversationId, context, state, toolName, args);
        }

        if (functionCalls.length > 1) {
          if (functionCalls.length > 10) {
            finalReply = "Cette demande comporte trop de consultations à la fois. Précisez les catégories prioritaires pour que je vérifie chaque résultat.";
            break;
          }
          const results = await Promise.all(functionCalls.map(c => executeFreshSchoolRead(c.name, (c.args || {}) as Record<string, any>, context, conversationId)));
          if (results.length) await rememberRead(results[results.length - 1]);
          finalReply = results.map(result => result.message).join("\n\n---\n\n");
          evidence = { source: 'school_database', schoolId: input.schoolId, schoolName, reads: results.map((result, index) => buildReadPresentation(functionCalls![index].name, (functionCalls![index].args || {}) as any, result.output, { schoolId: input.schoolId, schoolName }, result.toolCallId).evidence).filter(Boolean), verified: results.every(result => result.success) };
          break;
        }

        // Read-only or instant tool
        lastExecutedTool = toolName;
        let toolOutput: any;
        const cacheKey = toolName + JSON.stringify(toolArgs);
        if (executedToolResults.has(cacheKey)) {
          toolOutput = executedToolResults.get(cacheKey);
        } else {
          const fresh = await executeFreshSchoolRead(toolName, toolArgs, context, conversationId);
          await rememberRead(fresh);
          toolOutput = fresh.output;
          readToolCallId = fresh.toolCallId;
          const presentation = buildReadPresentation(toolName, toolArgs, toolOutput, { schoolId: input.schoolId, schoolName }, fresh.toolCallId);
          evidence = presentation.evidence;
          if (input.source === "web") webReport = buildWebReport(toolName, toolArgs, toolOutput, fresh.toolCallId);
          if (presentation.widget) detectedWidget = presentation.widget as any;
          if (fresh.success && evidence?.total !== null && evidence?.total !== undefined) await input.onStatusUpdate?.({ step: `${evidence.total} résultat(s) vérifié(s)`, tool: toolName });
          executedToolResults.set(cacheKey, toolOutput);
        }

        // Extract widget data if applicable
        if (toolName === "get_daily_caisse" && toolOutput?.summary) {
          const numIncomes = typeof toolOutput.summary?.totalIncomes === "number" ? toolOutput.summary.totalIncomes : parseFloat(String(toolOutput.summary?.totalIncomes || 0).replace(/[^0-9.-]/g, "")) || 0;
          const numExpenses = typeof toolOutput.summary?.totalExpenses === "number" ? toolOutput.summary.totalExpenses : parseFloat(String(toolOutput.summary?.totalExpenses || 0).replace(/[^0-9.-]/g, "")) || 0;
          const numNet = typeof toolOutput.summary?.netCashBalance === "number" ? toolOutput.summary.netCashBalance : parseFloat(String(toolOutput.summary?.netCashBalance || 0).replace(/[^0-9.-]/g, "")) || 0;

          detectedWidget = {
            type: "caisse",
            data: {
              date: toolOutput.date || new Date().toLocaleDateString("fr-FR"),
              totalIncomes: numIncomes,
              totalExpenses: numExpenses,
              netCashBalance: numNet,
              paymentsCount: toolOutput.summary?.paymentsCount || 0,
              expensesCount: toolOutput.summary?.expensesCount || 0,
            },
          };
        } else if ((toolName === "get_attendance" || toolName === "mark_class_attendance") && toolOutput) {
          detectedWidget = {
            type: "attendance_card",
            data: {
              date: toolOutput.date || new Date().toISOString().split("T")[0],
              className: toolOutput.className || "Toute l'école",
              attendanceRate: toolOutput.summary?.attendanceRate || toolOutput.attendanceRate || "Non disponible",
              totalEnrolled: toolOutput.totalEnrolled || toolOutput.summary?.totalInscrits || 0,
              presentCount: toolOutput.summary?.presentCount ?? toolOutput.presentCount ?? 0,
              absentCount: toolOutput.summary?.absentCount ?? toolOutput.absentCount ?? 0,
              lateCount: toolOutput.summary?.lateCount ?? toolOutput.lateCount ?? 0,
              absentStudents: (toolOutput.absentStudents || []).slice(0, 10),
            },
          };
        } else if ((toolName === "get_payments" || toolName === "get_financial_anomalies") && (toolOutput?.records || toolOutput?.unpaidStudents)) {
          const records = toolOutput.records || toolOutput.unpaidStudents || [];
          if (records.length > 0) {
            detectedWidget = {
              type: "unpaid_tuition",
              data: {
                totalOutstanding: toolOutput.totalOutstanding || 0,
                unpaidCount: toolOutput.unpaidCount || records.length,
                students: records.map((r: any) => ({
                  studentId: r.studentId || r.id,
                  studentName: r.studentName || `${r.name || ""} ${r.surname || ""}`.trim(),
                  className: r.class || r.className,
                  dueAmount: r.dueAmount ?? r.tuitionFee ?? 0,
                  parentName: r.parentName,
                  parentPhone: r.parentPhone,
                  feePeriod: r.feePeriod,
                  status: r.status || "UNPAID",
                })),
              },
            };
          }
        } else if (toolName === "get_payment_receipt" && toolOutput?.data) {
          detectedWidget = {
            type: "pdf_receipt",
            data: toolOutput.data,
          };
        }

        finalReply = formatSchoolRead(toolName, toolOutput);
        break;
      }

    if (!finalReply && needsFreshSchoolData(intentMessage)) {
        finalReply = "Je n’ai pas obtenu de données vérifiées pour cette demande. Précisez le filtre ou réessayez la consultation.";
      }

    if (!finalReply) {
        try {
          const rawText = candidate.text() || "Désolé, une erreur s'est produite. Pourriez-vous reformuler votre demande ?";

          // Only a typed, authorized function call can create an action card.
          finalReply = /"action"\s*:/.test(rawText)
            ? outputText(input.language, "Précisez l’opération à préparer. Aucune action effectuée.", "Which operation should I prepare? No action taken.", "ما العملية المطلوبة؟ لم يتم تنفيذ أي إجراء.")
            // The web renderer understands Markdown. Telegram cleanup would
            // rewrite code, comparisons, entities and Markdown separators.
            : input.source === "web" ? rawText : cleanTelegramFormattingForMobile(rawText);
        } catch {
          finalReply = "Désolé, une erreur s'est produite. Pourriez-vous reformuler votre demande ?";
        }
      }

      await input.onStatusUpdate?.({ step: "Terminé" });

      // Save assistant reply
      await prisma.aIMessage.create({
        data: {
          conversationId,
          role: "assistant",
          content: finalReply,
          ...(readToolCallId ? { toolCallId: readToolCallId } : {}),
        },
      });

      // Compute smart follow-up suggestions
      const suggestions: string[] = [];
      if (lastExecutedTool === "get_daily_caisse") {
        suggestions.push("Détail des dépenses 💸", "Absences du jour 📋", "Impayés du mois 💳");
      } else if (lastExecutedTool === "get_attendance") {
        suggestions.push("Notifier les parents 📢", "Voir l'emploi du temps ⏰", "Caisse du jour 💰");
      } else if (input.source !== "web") {
        suggestions.push("Caisse du jour 💰", "Absences 📋", "Planning ⏰");
      }

      markModelSuccess(modelName);
      console.info("[MobileAgent] completed", {
        model: modelName,
        durationMs: Date.now() - requestStartedAt,
        modelDurationMs: Date.now() - modelStartedAt,
        toolCount: declarations.length,
        executedTool: lastExecutedTool || null,
      });
      return {
        success: true,
        conversationId,
        message: finalReply,
        transcription,
        analyzedDocument: analyzedDoc,
        imageUrl: uploadedImageUrl,
        pendingConfirmation: null,
        executedTool: lastExecutedTool,
        evidence,
        widget: detectedWidget, webReport,
        followUpSuggestions: suggestions,
      };
    } catch (modelErr: any) {
      const retryable = isRetryableModelError(modelErr);
      if (retryable) markModelFailure(modelName);
      console.warn(`[MobileAgent] Model ${modelName} error`, {
        errorType: modelErr?.name,
        status: modelErr?.status,
        retryable,
        durationMs: Date.now() - modelStartedAt,
      });
      if (toolStarted || !retryable || streamedAnyToken || modelIndex === candidateModels.length - 1) break;
    }
  }

  return {
    success: false, conversationId,
    message: "Le service IA est temporairement indisponible. Vous pouvez toujours consulter les élèves, les classes ou la caisse avec les raccourcis.",
    error: "AI_GENERATION_FAILED",
  };
}

export function runHniaAgent(input: MobileAgentInput): Promise<MobileAgentResponse> {
  return traceTurn(() => measureTurn(input.schoolId, input.source ?? "mobile", "chat",
    () => traceStage("response", () => runConversationTurn(input))));
}

export const runMobileAgent = runHniaAgent;
