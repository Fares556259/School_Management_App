import { durationLabel } from "./schoolInsights";
import { quickSchoolRead } from './decisionRouter';
import { rosterClassName } from './rosterQuery';
import { isConversationalTurn, isNextPage, isVerificationFollowup } from './dataAccuracy';
import { namedBillingStatus } from './paymentDraft';
import prisma from '@/lib/prisma';
import type { ToolContext } from '@/lib/telegram/tools/readTools';
import { registeredTool, runRegisteredTool, ToolFailure } from './toolRegistry';
import { cleanTelegramFormattingForMobile } from './mobileFormatting';
import { isSchoolKnowledgeQuestion } from './schoolKnowledge';

export function getExactSchoolRead(message: string): { name: string; args: Record<string, any> } | null {
  const text=message.trim().replace(/[?!.؟]+$/,'').replace(/^(?:bonjour|salut|aslema|ahla)[, !]+(?=\S)/iu, '').trim();
  if (isConversationalTurn(text) || isNextPage(text) || isVerificationFollowup(text)) return null;
  const quick = quickSchoolRead(text);
  if (quick) return quick;
  const className = rosterClassName(text);
  if (className) return { name: 'get_students', args: { className, limit: 100, offset: 0 } };
  if (/^(?:d[ée]penses du mois|expenses this month|مصروفات الشهر)$/iu.test(text)) return { name: 'get_expenses', args: {} };
  if (isSchoolKnowledgeQuestion(text)) return { name: 'search_school_knowledge', args: { query: text } };
  const billingName = namedBillingStatus(text);
  if (billingName) return { name: 'get_students', args: { query: billingName, limit: 50, offset: 0 } };
  const enrollmentLookup = text.match(/^([\p{L}\p{M}’'-]+(?: +[\p{L}\p{M}’'-]+){1,4})\s+(?:sajeltou|sajaltou|sajjeltou)$/iu);
  if (enrollmentLookup) return { name: 'get_students', args: { query: enrollmentLookup[1], limit: 50, offset: 0 } };
  const timetable = text.match(/^(?:(?:montre|affiche)\s+(?:l[’'])?)?(?:emploi du temps|timetable)\s+(?:(?:de (?:la )?classe|for class)\s+)?(\d+\s*[a-z])$/iu);
  if (timetable) return { name: 'get_class_timetable', args: { className: timetable[1].replace(/\s/g, '').toUpperCase() } };
  if (/^(?:(?:liste des|affiche les)\s+)?classes$|^liste de classes?$|^list classes$|^قائمة الأقسام$/iu.test(text)) return { name: 'get_classes', args: {} };
  if (/^(?:tableau de bord financier|bilan financier|finance dashboard|financial overview)$/iu.test(text)) return { name: 'get_financial_summary', args: {} };
  const ledger = text.match(/^(recettes|d[ée]penses) à modifier(?: (\d{4})-(0[1-9]|1[0-2]))?$/iu);
  if (ledger) return {
    name: /^recettes$/iu.test(ledger[1]) ? 'get_incomes' : 'get_expenses',
    args: ledger[2] ? { year: Number(ledger[2]), month: Number(ledger[3]) } : {},
  };
  if (/^(?:(?:la )?liste des |les )?(?:[ée]l[èe]ves|[ée]tudiants)$|^list students$/iu.test(text)) return { name: 'get_students', args: {} };
  const directory = text.match(/^élèves (payés|partiels|non payés)(?: (\d{4})-(0[1-9]|1[0-2]))?(?: classe (.+))?$/iu);
  if (directory) {
    const statuses: Record<string, string> = { 'payés': 'PAID', partiels: 'PARTIAL', 'non payés': 'UNPAID' };
    return { name: 'get_students', args: {
      paymentStatus: statuses[directory[1].toLowerCase()],
      ...(directory[4] && { className: directory[4] }),
      ...(directory[2] ? { year: Number(directory[2]), month: Number(directory[3]) } : {}),
    } };
  }
  const student = text.match(/^(fiche|paiements) de l[’']élève (.+)$/iu);
  if (student) return {
    name: student[1].toLowerCase() === 'fiche' ? 'get_student_profile' : 'get_student_billing',
    args: { studentNameOrId: student[2] },
  };
  const yearRoster = text.match(/^(?:chkoun|chkoune|chkon)\s+ya[9q]raw?\s+(?:fi\s+)?s[ae]na\s+(thenya|theniya|thania)$/iu);
  if (yearRoster) return { name: 'get_students', args: { levelNumber: 2, limit: 100, offset: 0 } };
  const unpaidClass = text.match(/^(\d+\s*[a-z])\s+(?:chkoun|chkon)\s+ya[9q]raw?\s+w\s*ma\s*kh[aâe]?l+[ae]?s(?:ch|h)$/iu);
  if (unpaidClass) return { name: 'get_payments', args: { className: unpaidClass[1].replace(/\s/g, '').toUpperCase(), status: 'UNPAID' } };
  if(/^(?:caisse(?: du jour)?|point de caisse|today[’']s cash balance|صندوق اليوم|كاسة)$/i.test(text)) return {name:'get_daily_caisse',args:{date:'today'}};
  if(/^(?:impay[ée]s(?: du mois| de ce mois)?|paiements en attente|qui n'a pas pay[ée] ce mois|unpaid tuition this month|المستحقات غير المدفوعة لهذا الشهر)$/i.test(text)) return {name:'get_payments',args:{status:'UNPAID'}};
  if(/^(?:revenus?(?: du mois| de ce mois)?|recettes du mois|chiffre d'affaires)$/i.test(text)) return {name:'get_financial_summary',args:{}};
  if(/^(?:absences du jour|absents aujourd'hui|qui est absent aujourd'hui|today[’']s absences|غيابات اليوم|شكون غايب)$/i.test(text)) return {name:'get_attendance',args:{}};
  if(/^(?:effectif(?:s)?(?: [ée]cole)?|statistiques [ée]cole|stats [ée]cole|aperçu opérationnel|school enrolment)$/i.test(text)) return {name:'get_school_stats',args:{}};
  const parentSearch = text.match(/^(?:cherche|recherche|search)\s+(?:le\s+)?(?:parent|weli|ولي)\s+(.+)$/iu);
  if (parentSearch) return { name: 'get_parents', args: { query: parentSearch[1] } };
  const classSearch = text.match(/^(?:cherche|recherche|search)\s+(?:la\s+)?(?:classe|class|قسم)\s+(.+)$/iu);
  if (classSearch) return { name: 'get_classes', args: { query: classSearch[1] } };
  const explicitSearch = text.match(/^(?:cherche|recherche)\s+l[’']élève\s+([\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N}\s’'-]{1,99})$/iu);
  if (explicitSearch) return { name: 'get_students', args: { query: explicitSearch[1].trim(), limit: 50, offset: 0 } };
  const singleName = /\p{L}/u.test(text) && /^[\p{L}\p{M}235789’'-]{2,40}$/u.test(text);
  const shortcutWord = /^(?:bonjour|salut|ahla|aslema|salam|coucou|hello|hi|merci|chokran|bye|oui|non|yes|no|ok|okay|confirme|annule|continue|suivant|réessaye|impayés|planning|finance|paiements?|recettes?|dépenses?|scolarité|inscription|transport|parents?|enseignants?|personnel|تمام|نعم|لا|شكرا|مرحبا)$/iu;
  if (singleName && !shortcutWord.test(text)) return { name: 'get_students', args: { query: text, limit: 50, offset: 0 } };
  return null;
}

export function formatSchoolRead(name: string, output: any): string {
  if(!output || output.error || output.success===false || output.found===false) return cleanTelegramFormattingForMobile(output?.message || 'La vérification en base a échoué. Aucun résultat actuel vérifié.');
  if (name === 'get_classes' && Array.isArray(output.classes)) {
    const scope = output.enrolled == null ? "" : `École · ${output.enrolled} élèves dont ${output.unassigned} sans classe.\n`;
    return output.classes.length ? scope + (output.largest ? "Effectif le plus élevé\n" : "") + output.classes.map((row: any) =>
      `**${row.name}** · ${row.level} · ${row.studentCount} élèves · Capacité ${row.capacity} · Titulaire : ${row.supervisor}`).join('\n') : 'Aucune classe enregistrée.';
  }
  if (name === 'get_class_timetable' && Array.isArray(output.schedule)) {
    const heading = [output.class, output.enrolled != null && output.enrolled + " élèves",
      output.minutes != null && durationLabel(output.minutes), output.isDraft && "Brouillon"].filter(Boolean).join(" · ");
    return heading + "\n" + (output.schedule.length ? output.schedule.map((row: any) =>
      `**${row.day} · ${row.time}** — ${[row.subject, row.teacher, row.room].filter(Boolean).join(' · ')}`).join('\n') : output.hasTimetable === false ? "Aucun planning enregistré." : 'Aucune séance enregistrée pour cette sélection.');
  }
  if(output.formattedText) return cleanTelegramFormattingForMobile(output.formattedText);
  if(name==='get_student_profile' && output.student) {
    const student=output.student;
    return `**Fiche élève : ${student.fullName || "Non renseigné"}**\n\n• Classe : ${student.class || "Non renseignée"}\n• Niveau : ${student.level || "Non renseigné"}\n• Parent : ${student.parent?.name || 'Non renseigné'}\n• Téléphone parent : ${student.parent?.phone || 'Non renseigné'}\n• Tarif : ${student.tuitionSummary?.monthlyFee || 'Non disponible'}\n• Réglé sur l’année scolaire : ${student.tuitionSummary?.totalPaid || 'Non disponible'}\n• Reste sur l’année scolaire : ${student.tuitionSummary?.totalRemainingDue || 'Non disponible'}\n• Appels enregistrés sur 30 jours : ${student.attendance30Days?.absences ?? 'Non disponible'} absence(s), ${student.attendance30Days?.retards ?? 'Non disponible'} retard(s)\n\n**Dernières notes**\n${student.recentGrades?.length ? student.recentGrades.map((grade:any)=>`• ${grade.subject} : ${grade.score} (${grade.term})`).join('\n') : 'Aucune note enregistrée.'}`;
  }
  if ((name === 'get_incomes' || name === 'get_expenses') && output.records) {
    const total = output.summary?.selectedTotal ?? output.summary?.filteredPeriodTotal ?? 'Non disponible';
    const count = output.summary?.selectedCount ?? output.summary?.filteredPeriodCount;
    return `**${name === 'get_incomes' ? 'Recettes' : 'Dépenses'} — ${output.period}**\n\nTotal filtré : **${total}**\n\n` +
      output.records.map((record:any)=>`• **${record.title}** — ${record.amount} (${record.category}, ${record.date})`).join('\n') +
      `\n\n${output.records.length} enregistrement(s) affiché(s)${count !== undefined ? ` sur ${count}` : ''}.`;
  }
  if(output.message) return cleanTelegramFormattingForMobile(output.message);
  // Structured data remains verifiable; never invent a profile/status to fill an absent field.
  const labels: Record<string,string> = { total:'Total', count:'Nombre', name:'Nom', fullName:'Nom complet', className:'Classe', subject:'Matière', score:'Note', term:'Trimestre', students:'Élèves', teachers:'Enseignants', parents:'Parents', grades:'Notes', records:'Enregistrements', date:'Date', status:'Statut', amount:'Montant', summary:'Résumé', title:'Titre', description:'Description', phone:'Téléphone', classes:'Classes' };
  const render = (value:any, depth=0):string => {
    if(value === null || value === undefined) return 'Non disponible';
    if(Array.isArray(value)) return value.length ? value.map((item,index)=>`${index+1}. ${render(item,depth+1)}`).join('\n') : 'Aucun enregistrement.';
    if(typeof value !== 'object') return String(value);
    if(depth>5) return 'Détails supplémentaires disponibles dans le dossier.';
    return Object.entries(value).filter(([key])=>!['id','source','fetchedAt'].includes(key) && !key.endsWith('Id') && !/password|token|secret/i.test(key))
      .map(([key,child])=>`• ${labels[key] || key.replace(/([A-Z])/g,' $1')} : ${render(child,depth+1)}`).join('\n');
  };
  return cleanTelegramFormattingForMobile(render(output));
}

export async function executeFreshSchoolRead(name:string,args:Record<string,any>,context:ToolContext,conversationId:string) {
  if (registeredTool(name).policy !== 'read') throw new Error('Cette vérification nécessite un outil de consultation autorisé.');
  let output:any;
  try { output=await runRegisteredTool(name,args,context,'read'); }
  catch (error) { output={success:false,error:true,errorCode:error instanceof ToolFailure ? error.code : 'TOOL_FAILED',message:'La lecture des données a échoué. Je ne peux pas confirmer le résultat actuel.'}; }
  const failed=!output || output.error || output.success===false || output.found===false;
  const fetchedAt=new Date().toISOString();
  if(output && typeof output==='object') output={...output,source:'school_database',fetchedAt,scopeSchoolId:context.schoolId};
  // Persist before replying so "U sure" can re-run the exact filters on the next turn.
  const toolCall = await prisma.aIToolCall.create({data:{conversationId,toolName:name,arguments:args,result:output,status:failed?'FAILED':'EXECUTED',executedAt:new Date(),requiresConfirm:false}});
  return {output,message:formatSchoolRead(name,output),fetchedAt,success:!failed,toolCallId:toolCall.id};
}
