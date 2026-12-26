"use server";

import { measureTurn } from "@/lib/agent/usage";
import { getStudentAdminSchool } from '@/lib/studentProfile';
import { getAuthenticatedUser } from '@/utils/supabase/server';
import prisma from "@/lib/prisma";
import { runHniaAgent, transcribeMobileAudio } from '@/lib/agent/mobileAgent';
import { confirmMobileAction } from '@/lib/agent/mobileConfirmation';
import { parseStudentSelection, selectStudent } from '@/lib/agent/studentSelection';
import { selectWebReportRow } from "@/lib/agent/webAttendance";
import { schoolDate } from '@/lib/agent/dataAccuracy';
import { getDailyCaisseTool } from '@/lib/telegram/tools/financeTools';
import { buildWebReport } from '@/lib/agent/webReports';
import { birthdayIssue } from '@/lib/agent/enrollmentValidation';
import { outputText } from '@/lib/agent/outputLanguage';
import { loadContinuation } from '@/lib/agent/continuation';
import { prepareReviewedAction } from '@/lib/agent/actionContinuation';
import { actionReviewFingerprint } from '@/lib/agent/actionReview';
import { isActionExpired } from '@/lib/agent/actionPolicy';
import { createClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { z } from 'zod';

const messageSchema = z.object({
  message: z.string().max(8000),
  thread: z.object({ id: z.string().min(1).max(128), updatedAt: z.date() }).optional(),
  pendingIds: z.array(z.string().min(1).max(128)).max(50).optional(),
  conversationId: z.string().max(128).optional(),
  imageBase64: z.string().max(8_000_000).optional(),
  language: z.string().max(16).optional(),
});
const decisionSchema = z.object({
  toolCallId: z.string().min(1).max(128),
  reviewFingerprint: z.string().min(1).max(128),
  action: z.enum(['confirm', 'cancel']),
  language: z.enum(['fr', 'en', 'ar']).optional(),
  updatedArgs: z.union([
    z.object({ name: z.string().trim().min(1).max(100), surname: z.string().trim().min(1).max(100),
      phone: z.string().trim().min(1).max(40), address: z.string().trim().max(250) }).strict(),
    z.object({ address: z.string().trim().min(1).max(250) }).strict(),
    z.object({ date: z.string().date(), status: z.enum(['ABSENT','LATE','PRESENT']), note: z.string().trim().max(200) }).strict(),
    z.object({
      name: z.string().trim().min(1).max(100), surname: z.string().trim().min(1).max(100),
      sex: z.enum(['MALE', 'FEMALE']), className: z.string().min(1).max(100).nullable(),
      nationalId: z.string().trim().min(1).max(64).nullable(), birthday: z.string().max(32).nullable(),
      phone: z.string().trim().max(40).nullable().optional(), address: z.string().trim().max(250).nullable().optional(),
      customTuition: z.number().finite().nonnegative().nullable(),
      tuitionOverrides: z.array(z.object({ period: z.string().max(16), amount: z.number().finite() }).strict()).max(10).optional(),
      parentNameOrPhone: z.string().trim().min(1).max(160).nullable().optional(),
      img: z.string().url().max(2048).nullable().optional(),
    }).strict(),
    z.object({ name: z.string().trim().min(1).max(100), capacity: z.number().int().positive() }).strict(),
    z.object({
      amount: z.number().finite().positive(),
      title: z.string().trim().min(1).max(250).optional(),
      category: z.string().trim().min(1).max(100).optional(),
      date: z.string().date().optional(),
    }).strict(),
    z.object({ items: z.array(z.object({
      kind: z.string().min(1).max(64), period: z.string().min(1).max(64), amount: z.number().finite().positive(),
    }).strict()).min(1).max(50),
      paymentMethod: z.enum(['Espèces', 'Chèque', 'Virement', 'Carte']).optional(),
      paidOn: z.string().date().optional(),
    }).strict(),
  ]).optional(),
});

async function authorizedContext() {
  const schoolId = await getStudentAdminSchool();
  const user = await getAuthenticatedUser();
  if (!user) throw new Error('Forbidden');
  return { schoolId, adminId: user.id };
}

export async function sendHniaWebMessage(input: z.input<typeof messageSchema>) {
  const args = messageSchema.parse(input);
  const context = await authorizedContext();
  // Avoid interpreting a stale follow-up against another tab's newer student or proposal.
  if (args.thread) {
    const where = { id: args.thread.id, schoolId: context.schoolId, userId: context.adminId };
    const current = await prisma.conversation.findFirst({ where, select: { updatedAt: true } });
    if (!current || current.updatedAt.getTime() !== args.thread.updatedAt.getTime()) {
      const changed = current && await prisma.conversation.findFirst({
        where, select: { id: true, updatedAt: true, title: true, messages: true },
      });
      return { changed, success: false as const, message: "Discussion indisponible. Rouvrez l’historique." };
    }
  }
  const result = await runHniaAgent({
    ...context, userMessage: args.message, conversationId: args.conversationId,
    newConversation: !args.conversationId, source: 'web', imageBase64: args.imageBase64, language: args.language,
  });
  // A spoken correction can supersede a proposal. Retire obsolete controls in this same turn.
  const closed = args.pendingIds?.length && args.conversationId && result.success
    ? await prisma.aIToolCall.findMany({
      where: {
        id: { in: args.pendingIds }, conversationId: args.conversationId, requiresConfirm: true,
        status: { in: ['REJECTED', 'FAILED', 'EXPIRED', 'EXECUTED'] },
        conversation: { adminId: context.adminId, admin: { schoolId: context.schoolId } },
      },
      select: { id: true, status: true },
    }) : [];
  const draft = result.pendingConfirmation;
  if (draft && !Array.isArray(draft) && draft.toolName === "create_student" && draft.arguments?.name && !draft.arguments.className) {
    const classes = await prisma.class.findMany({ where: { schoolId: context.schoolId }, select: { name: true }, orderBy: { name: "asc" } });
    result.followUpSuggestions = classes.filter(group => /^\d+\s*[a-z]$/i.test(group.name)).slice(0, 8).map(group => "Classe " + group.name);
  }
  return { ...result, closed };
}

export async function transcribeHniaWebNote(form: FormData) {
  const { schoolId } = await authorizedContext();
  const audio = form.get('audio');
  if (!(audio instanceof File) || !audio.size || audio.size > 3_000_000) return null;
  const mime = audio.type.split(';')[0].toLowerCase();
  if (!['audio/webm', 'audio/ogg', 'audio/mp4'].includes(mime)) return null;
  const base64 = Buffer.from(await audio.arrayBuffer()).toString('base64');
  const locale = z.enum(['fr', 'en', 'ar']).safeParse(form.get('language'));
  const text = await measureTurn(schoolId, 'web', 'voice', () => transcribeMobileAudio(base64, mime, AbortSignal.timeout(40_000), locale.data, schoolId));
  return text.trim() || null;
}

export async function decideHniaWebAction(input: z.input<typeof decisionSchema>) {
  return confirmMobileAction({ ...decisionSchema.parse(input), ...await authorizedContext() });
}

// Old cards have a tool call ID but no receipt ID. Never replay the payment to retrieve it.
export async function getHniaWebReceiptId(id: string) {
  const { schoolId, adminId } = await authorizedContext();
  const call = await prisma.aIToolCall.findFirst({
    where: { id: z.string().min(1).max(128).parse(id), toolName: 'record_payment', requiresConfirm: true, status: 'EXECUTED',
      conversation: { adminId, admin: { schoolId, status: 'active' } } },
    select: { arguments: true },
  });
  const args = z.object({ studentNameOrId: z.string().min(1) }).safeParse(call?.arguments);
  if (!args.success) return null;
  const receipt = await prisma.studentBillingReceipt.findFirst({
    where: { schoolId, idempotencyKey: 'hnia-' + id, studentId: args.data.studentNameOrId },
    select: { id: true },
  });
  return receipt?.id ?? null;
}

export async function refreshHniaCashDay(day: string) {
  const context = await authorizedContext();
  const date = z.string().date().parse(day);
  if (date > schoolDate()) return;
  const data = await getDailyCaisseTool({ date }, { ...context, adminName: 'Admin', language: 'fr', web: true });
  return buildWebReport('get_daily_caisse', { date }, data, '');
}

export async function selectHniaWebStudent(input: unknown, language: string = 'fr') {
  const row = z.object({ task: z.enum(['absence', 'attendanceHistory', 'collect', 'billing']),
    readId: z.string().min(1).max(128), studentId: z.string().min(1).max(128).optional() }).strict().safeParse(input);
  if (row.success) return selectWebReportRow(row.data, { ...await authorizedContext(), adminName: 'Admin', language: z.enum(['fr','en','ar']).parse(language) });
  const selection = parseStudentSelection(input);
  if (!selection) return { success: false, message: 'Sélection non valide.' };
  return selectStudent(selection, { ...await authorizedContext(), web: true, adminName: 'Admin', language: z.enum(['fr', 'ar', 'en']).parse(language) });
}

// Only this historical failure is known to precede every write. Never retry a failed tool.
export async function correctHniaEnrollment(id: string, locale: string) {
  const toolCallId = z.string().min(1).max(128).parse(id);
  const language = z.enum(['fr','en','ar']).parse(locale);
  const context = await authorizedContext();
  const failed = await prisma.aIToolCall.findFirst({
    where: { id: toolCallId, status: 'FAILED', requiresConfirm: true, toolName: 'create_student', executedAt: null,
      conversation: { adminId: context.adminId, status: 'ACTIVE', admin: { schoolId: context.schoolId, status: 'active' } } },
    select: { conversationId: true, arguments: true, confirmedAt: true, result: true },
  });
  if (!failed?.confirmedAt || (failed.result as { error?: string } | null)?.error !== 'EXECUTION_FAILED') return null;
  const args = failed.arguments as Record<string, unknown>;
  if (typeof args?.birthday !== 'string' || birthdayIssue(args.birthday, schoolDate(failed.confirmedAt)) !== 'future') return null;
  const state = await loadContinuation(failed.conversationId, context);
  if (state?.phase !== 'failed' || state.proposalId !== toolCallId || state.operation?.name !== 'create_student') return null;
  // The continuation transaction permits just one replacement, even across multiple tabs.
  const result = await prepareReviewedAction(failed.conversationId, { ...context, language, adminName: 'Admin' },
    state, 'create_student', args, outputText(language,
      'La date de naissance était dans le futur. Vérifiez-la ou laissez le champ vide.',
      'The birth date was in the future. Check it or leave it blank.',
      'كان تاريخ الميلاد في المستقبل. تأكد منه أو اترك الحقل فارغًا.'));
  return result.pendingConfirmation ? { card: result.pendingConfirmation, conversationId: result.conversationId, message: result.message } : null;
}

export async function searchHniaWebParents(search: string) {
  const { schoolId } = await authorizedContext();
  const text = z.string().trim().max(100).parse(search);
  if (text.length < 2) return [];
  const terms = text.split(/\s+/);
  const parents = await prisma.parent.findMany({
    where: { schoolId, AND: terms.map(term => ({ OR: [
      { name: { contains: term, mode: 'insensitive' as const } },
      { surname: { contains: term, mode: 'insensitive' as const } },
      { phone: { contains: term } },
    ] })) },
    orderBy: [{ surname: 'asc' }, { name: 'asc' }], take: 10,
    select: { id: true, name: true, surname: true, phone: true },
  });
  return parents.map(p => ({ id: p.id, label: [p.name, p.surname].join(' ').trim(), phone: p.phone }));
}

// Only accept photos for an owned, pending enrollment. Decode and strip metadata before storage.
export async function uploadHniaEnrollmentPhoto(id: string, fingerprint: string, form: FormData) {
  const { schoolId, adminId } = await authorizedContext();
  const file = form.get('photo');
  if (!(file instanceof File) || file.size < 1 || file.size > 4_000_000 ||
      !['image/jpeg','image/png','image/webp'].includes(file.type)) return null;
  const call = await prisma.aIToolCall.findFirst({
    where: { id: z.string().max(128).parse(id), toolName: 'create_student', requiresConfirm: true, status: 'PENDING',
      conversation: { adminId, status: 'ACTIVE', admin: { schoolId } } },
    select: { arguments: true, createdAt: true },
  });
  if (!call || isActionExpired(call.createdAt) || actionReviewFingerprint(id, 'create_student', call.arguments) !== fingerprint) return null;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  const image = sharp(Buffer.from(await file.arrayBuffer()), { limitInputPixels: 40_000_000 });
  const metadata = await image.metadata();
  if (!['jpeg', 'png', 'webp'].includes(metadata.format)) return null;
  const bytes = await image.rotate().resize(640, 640, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
  const bucket = createClient(url, key, { auth: { persistSession: false } }).storage.from('uploads');
  const path = 'mobile/' + schoolId + '/admin/' + adminId + '/enrollment-photo/' + randomUUID() + '.jpg';
  const { error } = await bucket.upload(path, bytes, { contentType: 'image/jpeg', upsert: false });
  return error ? null : bucket.getPublicUrl(path).data.publicUrl;
}

export async function getHniaWebEnrollment(parentId?: string) {
  const { schoolId } = await authorizedContext();
  const classes = await prisma.class.findMany({ where: { schoolId }, orderBy: { name: 'asc' }, select: { name: true } });
  const parent = parentId ? await prisma.parent.findFirst({
    where: { id: z.string().max(160).parse(parentId), schoolId }, select: { name: true, surname: true },
  }) : null;
  return { classes: classes.map(row => row.name), parent: parent ? [parent.name, parent.surname].join(' ').trim() : null };
}
