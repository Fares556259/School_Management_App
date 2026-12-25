"use server";

import { getStudentAdminSchool } from '@/lib/studentProfile';
import { getAuthenticatedUser } from '@/utils/supabase/server';
import prisma from "@/lib/prisma";
import { runHniaAgent, transcribeMobileAudio } from '@/lib/agent/mobileAgent';
import { confirmMobileAction } from '@/lib/agent/mobileConfirmation';
import { parseStudentSelection, selectStudent } from '@/lib/agent/studentSelection';
import { selectWebReportRow } from "@/lib/agent/webAttendance";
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
    z.object({ date: z.string().date(), status: z.enum(['ABSENT','LATE','PRESENT']), note: z.string().trim().max(200) }).strict(),
    z.object({
      name: z.string().trim().min(1).max(100), surname: z.string().trim().min(1).max(100),
      sex: z.enum(['MALE', 'FEMALE']), className: z.string().min(1).max(100).nullable(),
      nationalId: z.string().trim().min(1).max(64).nullable(), birthday: z.string().date().nullable(),
      customTuition: z.number().finite().nonnegative().nullable(),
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
  await authorizedContext();
  const audio = form.get('audio');
  if (!(audio instanceof File) || !audio.size || audio.size > 3_000_000) return null;
  const mime = audio.type.split(';')[0].toLowerCase();
  if (!['audio/webm', 'audio/ogg', 'audio/mp4'].includes(mime)) return null;
  const base64 = Buffer.from(await audio.arrayBuffer()).toString('base64');
  const locale = z.enum(['fr', 'en', 'ar']).safeParse(form.get('language'));
  const text = await transcribeMobileAudio(base64, mime, AbortSignal.timeout(40_000), locale.data);
  return text.trim() || null;
}

export async function decideHniaWebAction(input: z.input<typeof decisionSchema>) {
  return confirmMobileAction({ ...decisionSchema.parse(input), ...await authorizedContext() });
}

export async function selectHniaWebStudent(input: unknown, language: string = 'fr') {
  const row = z.object({ task: z.enum(['absence', 'attendanceHistory', 'collect', 'billing']),
    readId: z.string().min(1).max(128), studentId: z.string().min(1).max(128).optional() }).strict().safeParse(input);
  if (row.success) return selectWebReportRow(row.data, { ...await authorizedContext(), adminName: 'Admin', language: z.enum(['fr','en','ar']).parse(language) });
  const selection = parseStudentSelection(input);
  if (!selection) return { success: false, message: 'Sélection non valide.' };
  return selectStudent(selection, { ...await authorizedContext(), web: true, adminName: 'Admin', language: z.enum(['fr', 'ar', 'en']).parse(language) });
}

export async function getHniaWebClasses() {
  const { schoolId } = await authorizedContext();
  const classes = await prisma.class.findMany({ where: { schoolId }, orderBy: { name: 'asc' }, select: { name: true } });
  return classes.map(row => row.name);
}
