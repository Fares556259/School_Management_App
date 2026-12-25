"use server";

import { getStudentAdminSchool } from '@/lib/studentProfile';
import { getAuthenticatedUser } from '@/utils/supabase/server';
import { runHniaAgent } from '@/lib/agent/mobileAgent';
import { confirmMobileAction } from '@/lib/agent/mobileConfirmation';
import { parseStudentSelection, selectStudent } from '@/lib/agent/studentSelection';
import { z } from 'zod';

const messageSchema = z.object({
  message: z.string().max(8000),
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
    z.object({ amount: z.number().finite().positive() }).strict(),
    z.object({ items: z.array(z.object({
      kind: z.string().min(1).max(64), period: z.string().min(1).max(64), amount: z.number().finite().positive(),
    }).strict()).min(1).max(50) }).strict(),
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
  return runHniaAgent({
    ...await authorizedContext(), userMessage: args.message, conversationId: args.conversationId,
    newConversation: !args.conversationId, source: 'web', imageBase64: args.imageBase64, language: args.language,
  });
}

export async function decideHniaWebAction(input: z.input<typeof decisionSchema>) {
  return confirmMobileAction({ ...decisionSchema.parse(input), ...await authorizedContext() });
}

export async function selectHniaWebStudent(input: unknown) {
  const selection = parseStudentSelection(input);
  if (!selection) return { success: false, message: 'Sélection non valide.' };
  return selectStudent(selection, { ...await authorizedContext(), adminName: 'Admin', language: 'fr' });
}
