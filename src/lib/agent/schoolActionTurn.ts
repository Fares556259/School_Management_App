import type { ToolContext } from '../telegram/tools/readTools';
import prisma from '../prisma';
import { prepareReviewedAction, reviewPendingAction } from './actionContinuation';
import { continuationReply, transitionContinuation, type Continuation } from './continuation';
import { enrollmentNeedsDetails, enrollmentQuestion } from './enrollmentDraft';
import { declinesParentLink, managedActions, missingField, parseSchoolDraft, type SchoolDraft } from './schoolActionDraft';
import { DraftIssue, schoolClass, schoolParent } from './schoolActionReview';

const statusQuestion = /^(?:quelles? (?:informations?|infos?|donn[ée]es?|champs?)|que (?:te )?manque|chno[u]?a (?:yelzmek|na9es)|شنوة (?:يلزمك|ناقص)|(?:montre(?:-moi)?|affiche) (?:le |l['’])?(?:nouvel )?(?:r[ée]capitulatif|aper[çc]u|brouillon)|ne cr[ée]e rien|ne modifie rien|sans (?:cr[ée]er|modifier)|ما تسجل شي)/iu;
const stale = (conversationId: string) => ({ success: false, conversationId, error: 'STALE_CONTINUATION',
  message: 'La proposition a changé. Rouvrez la discussion avant de réessayer.' });

/** Conversation updates only. Explicit confirmation is a different endpoint. */
export async function handleSchoolActionTurn(raw: string, conversationId: string, context: ToolContext,
  state: Continuation | null) {
  const text = raw.trim();
  const active = state?.intent === 'action' && state.expiresAt > Date.now() &&
    ['awaiting_enrollment', 'awaiting_fields', 'awaiting_confirmation'].includes(state.phase) &&
    state.operation && managedActions.has(state.operation.name) ? state : null;
  const current = active?.operation as SchoolDraft | undefined;
  const response = async (message: string) => {
    await prisma.aIMessage.create({ data: { conversationId, role: 'assistant', content: message } });
    return { success: true, conversationId, message };
  };
  const collect = async (draft: SchoolDraft, issue: string) => {
    const message = issue + ' Aucune modification effectuée.';
    const saved = await transitionContinuation(conversationId, context, state, async tx => {
      await tx.aIMessage.create({ data: { conversationId, role: 'assistant', content: message } });
      return { state: { intent: 'action', phase: 'awaiting_fields', operation: draft }, value: true };
    });
    return saved ? { success: true, conversationId, message } : stale(conversationId);
  };
  try {
    const reply = continuationReply(text);
    if (active && current && (reply.kind === 'cancel' || /^(?:je refuse|refuse|annule (?:tout|la proposition|le brouillon))[.!]?$/iu.test(text))) {
      const message = 'Proposition annulée. Aucune modification effectuée.';
      const cancelled = await transitionContinuation(conversationId, context, state, async tx => {
        await tx.aIMessage.create({ data: { conversationId, role: 'assistant', content: message } });
        return { state: { intent: 'action', phase: 'cancelled' }, value: true };
      }, Boolean(active.proposalId));
      return cancelled ? { success: true, conversationId, message } : stale(conversationId);
    }
    const unassociated = current?.name === 'create_parent' && declinesParentLink(text);
    const parsed = parseSchoolDraft(text, current);
    const sameDraft = current && parsed?.name === current.name && !Object.keys(parsed.args).length;
    const clarification = unassociated || (statusQuestion.test(text) && (!parsed || sameDraft));
    if (clarification && !current && (!state || state.intent !== 'payment')) {
      return await response('Pour quel brouillon ? Un parent nécessite prénom, nom et téléphone, un élève prénom, nom et sexe, une dépense intitulé, montant en DT et catégorie. Aucune modification effectuée.');
    }
    if (active && current && (clarification || reply.kind === 'review' || (active.phase === 'awaiting_fields' && reply.kind === 'resume'))) {
      if (active.proposalId) {
        const review = await reviewPendingAction(conversationId, active);
        if (!review) return stale(conversationId);
        const question = current.name === 'create_student' && enrollmentNeedsDetails(current.args)
          ? enrollmentQuestion(current.args, context.language) : null;
        return { ...review, message: question ?? 'Vérifiez la proposition. Seul le bouton Confirmer permet de l’enregistrer.' };
      }
    }
    let draft = active && !active.proposalId && (clarification || ['resume','review'].includes(reply.kind))
      ? current : parsed;
    if (!draft && current?.name === 'create_student' && active?.phase === 'awaiting_fields' && /^\d+\s*[a-z]$/iu.test(text)) {
      draft = { name: current.name, args: { ...current.args, className: text } };
    }
    if (!draft) return null;
    const { args, name } = draft;
    const missing = missingField(draft);
    if (missing) return await collect(draft, missing);
    try {
      if (name === 'create_student' && args.className) args.className = (await schoolClass(context.schoolId, args.className)).name;
      if (args.guardianQuery) {
        const guardian = await schoolParent(context.schoolId, args.guardianQuery);
        if (name === 'create_student') {
          args.parentNameOrPhone = guardian.id;
          args.parentName = [guardian.name, guardian.surname].join(' ').trim();
        } else args.parentNameOrId = guardian.id;
        delete args.guardianQuery;
      }
      return await prepareReviewedAction(conversationId, context, state, name, args);
    } catch (error) {
      if (error instanceof DraftIssue) return await collect(draft, error.message);
      throw error;
    }
  } catch {
    // Never retry an uncertain transition by calling a second model or tool.
    return { success: false, conversationId, error: 'DRAFT_UNAVAILABLE',
      message: 'Vérification du brouillon interrompue. Rouvrez la discussion et vérifiez la dernière proposition avant de réessayer.' };
  }
}
