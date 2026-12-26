import { classCounts } from '@/lib/agent/schoolInsights';
import { sameActionArguments } from '@/lib/agent/actionReview';
import { enrollmentTerms } from '@/lib/agent/schoolActionReview';
import { rankEntityCandidates } from '@/lib/agent/entityResolution';
import { exactPerson } from "@/lib/agent/paymentActions";
import { Prisma } from '@prisma/client';
import { normalizeStudentNationalId, StudentFieldConflict, withUniqueStudentIdentifiers } from "@/lib/studentIdentifier";
import { birthdayIssue, birthdayMessage, validTuition } from "@/lib/agent/enrollmentValidation";
import { randomUUID } from "node:crypto";
import { tuitionBalance, roundMoney, schoolMonth } from "@/lib/agent/dataAccuracy";
import { getHalfBoundaryMonths } from '@/lib/serverTuition';
import { studentTuitionForMonth } from '@/lib/tuitionPolicy';
import {ensureAnnualRegistration} from '@/lib/studentCharges';
import prisma from "@/lib/prisma";
import { MONTHS, getSchoolYearMonths, formatMonthFrench } from "@/lib/dateUtils";
import { invalidateTenantTags } from "@/lib/cache";
import { ToolContext } from "./readTools";
import { WriteToolResult } from "./writeTools";
import { normalizeClassName, resolveClassByName } from "./classResolver";
import { buildNameSearchConditions, cleanHonorifics } from "./nameSearch";
import { resolveStudentByName, resolveParentByName, resolveTeacherByName, resolveStaffByName, resolveSubjectByName } from "./entityResolvers";

type StudentRegistrationFields = {
  nationalId?: string;
  birthday?: string;
  phone?: string;
  address?: string;
  img?: string;
  tuitionOverrides?: { period: string; amount: number }[];
  customTuition?: number;
};

function studentRegistrationFields(args: StudentRegistrationFields) {
  const periods = new Set<string>();
  for (const { period, amount } of args.tuitionOverrides ?? []) {
    if (!/^\d{4}-(?:0[1-6]|09|1[0-2])$/.test(period) || !validTuition(amount) || periods.has(period))
      throw new Error("Tarifs mensuels invalides ou répétés.");
    periods.add(period);
  }
  if (args.customTuition !== undefined && !validTuition(args.customTuition))
    throw new Error("Tarif de scolarité invalide.");
  const issue = birthdayIssue(args.birthday);
  if (issue) throw new Error(birthdayMessage(issue));
  return {
    ...(args.nationalId !== undefined && { nationalId: normalizeStudentNationalId(args.nationalId) ?? null }),
    ...(args.birthday !== undefined && { birthday: args.birthday ? new Date(`${args.birthday}T00:00:00Z`) : null }),
    ...(args.customTuition !== undefined && { customTuition: args.customTuition }),
  };
}

/**
 * Tool: get_student_profile
 * Full 360° overview of a student: personal info, class, level, tuition fee,
 * parent contacts, recent attendance (last 30 days), and latest exam grades.
 */
export async function getStudentProfileTool(
  args: {
    studentNameOrId: string;
    className?: string;
    parentNameOrId?: string;
    exactId?: boolean;
  },
  context: ToolContext
) {
  const raw = args.studentNameOrId.trim();
  let query = raw;
  let detectedClass = args.className?.trim();
  let detectedParent = args.parentNameOrId?.trim();

  // Clean conversational affirmatives/negations and lead-in prefixes
  query = query.replace(/^(?:non|oui|bravo|merci|svp|stp|je parle de|l'élève|l'eleve)\b[\s,:\.\-•|]*/gi, "").trim();

  // Clean class argument if passed with prefix like "classe 1A", "en 1A"
  if (detectedClass) {
    detectedClass = detectedClass.replace(/^(?:en|dans\s+la|classe|de)\s+/i, "").trim();
  }

  // Extract class if embedded in studentNameOrId: e.g. "Bringa bring (3A)" or "Bringa bring 3A", "qui étudie en 1A", "• Classe 1A"
  const classInQueryMatch = query.match(/(?:[•\-\–\|]\s*)?\b(?:en\s+|dans\s+la\s+classe\s+|classe\s+|de\s+|qui\s+étudie\s+en\s+|qui\s+etudie\s+en\s+|étudie\s+en\s+|etudie\s+en\s+)?([1-9][A-Za-z]|[1-9]ème\s*[A-Za-z]?)\b/i);
  if (classInQueryMatch && !detectedClass) {
    detectedClass = classInQueryMatch[1];
    query = query.replace(classInQueryMatch[0], " ").trim();
  }

  // Extract parent info if embedded: e.g. "(Parent: moune saoud)" or "(Parent moune saoud)"
  const parentInQueryMatch = query.match(/\(?(?:parent|tuteur|père|mère|wled|weldet|bent|fils de|fille de)[:\s]+([^)]+)\)?/i);
  if (parentInQueryMatch && !detectedParent) {
    detectedParent = parentInQueryMatch[1].trim();
    query = query.replace(parentInQueryMatch[0], " ").trim();
  }

  query = cleanHonorifics(query).trim();

  let student = await prisma.student.findFirst({
    where: {
      schoolId: context.schoolId,
      ...(args.exactId ? { id: raw } : { OR: [{ id: raw }, { nationalId: raw }, { id: query }] }),
    },
    include: {
      class: true,
      level: true,
      parent: true,
    },
  });

  if (!student && args.exactId) return { found: false, message: "Élève introuvable." };
  if (!student) {
    // If target class or parent was specified, first try resolveStudentByName with scoring
    if (detectedClass || detectedParent) {
      const resolved = await resolveStudentByName(context.schoolId, raw, detectedClass, detectedParent);
      if (resolved) {
        if (detectedClass) {
          const normD = detectedClass.toLowerCase().replace(/[^a-z0-9]/g, "");
          const normC = (resolved.class?.name || "").toLowerCase().replace(/[^a-z0-9]/g, "");
          if (normC === normD || normC.includes(normD) || normD.includes(normC)) {
            student = resolved;
          }
        } else {
          student = resolved;
        }
      }
    }

    if (!student) {
      let candidates = await prisma.student.findMany({
        where: {
          schoolId: context.schoolId,
          OR: buildNameSearchConditions(query),
        },
        include: {
          class: true,
          level: true,
          parent: true,
        },
        take: 20,
      });

      if (candidates.length === 0) {
        return { found: false, message: `Aucun élève trouvé avec le nom "${query}".` };
      }

      // Disambiguate if multiple candidates exist
      if (candidates.length > 1) {
        if (detectedClass) {
          const normClass = detectedClass.toLowerCase().replace(/[^a-z0-9]/g, "");
          const classFiltered = candidates.filter((c) => {
            const candClass = (c.class?.name || "").toLowerCase().replace(/[^a-z0-9]/g, "");
            return candClass === normClass || candClass.includes(normClass) || normClass.includes(candClass);
          });
          if (classFiltered.length === 1) {
            student = classFiltered[0];
          } else if (classFiltered.length > 1) {
            candidates = classFiltered;
          } else {
            return {
              found: false,
              message: `Aucun élève nommé "${query}" n'a été trouvé dans la classe "${detectedClass}".`,
            };
          }
        }

        if (!student && detectedParent) {
          const normParent = detectedParent.toLowerCase().replace(/\s+/g, "");
          const parentFiltered = candidates.filter((c) => {
            const pName = `${c.parent?.name || ""} ${c.parent?.surname || ""}`.toLowerCase().replace(/\s+/g, "");
            const pPhone = (c.parent?.phone || "").replace(/[\s\-\.]/g, "");
            return pName.includes(normParent) || (c.parent?.id && c.parent.id === detectedParent) || (pPhone && pPhone.includes(normParent));
          });
          if (parentFiltered.length === 1) {
            student = parentFiltered[0];
          } else if (parentFiltered.length > 1) {
            candidates = parentFiltered;
          }
        }
      }

      if (!student) {
        if (candidates.length === 1) {
          student = candidates[0];
        } else {
          return {
            found: false,
            multiple: true,
            message: `Plusieurs élèves correspondent à "${query}". Précisez la classe ou le nom du parent :`,
            candidates: candidates.map((c) => ({
              id: c.id,
              name: `${c.name} ${c.surname}`.trim(),
              class: c.class?.name || "Sans classe",
              parentName: c.parent ? `${c.parent.name} ${c.parent.surname}`.trim() : "Non renseigné",
              parentPhone: c.parent?.phone || null,
            })),
          };
        }
      }
    }
  }

  const thirtyDaysAgo = new Date();
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

  const now = new Date();
  const currentAcademicYearStart = new Date(
    now.getMonth() >= 8 ? now.getFullYear() : now.getFullYear() - 1,
    8,
    1,
    0,
    0,
    0,
    0
  );

  // Fetch recent attendance, annual attendance, grades, and all student payments for tuition schedule
  const schoolYearMonths = getSchoolYearMonths();
  const standardTuition = tuitionBalance(student).fee;
  const halfBoundaryMonths = await getHalfBoundaryMonths(context.schoolId);

  const [attendances, yearAttendances, grades, payments] = await Promise.all([
    prisma.attendance.findMany({
      where: {
        studentId: student.id,
        schoolId: context.schoolId,
        date: { gte: thirtyDaysAgo },
      },
      orderBy: { date: "desc" },
      select: {
        status: true,
        date: true,
        note: true,
        lesson: { select: { subject: { select: { name: true } } } },
      },
    }),
    prisma.attendance.findMany({
      where: {
        studentId: student.id,
        schoolId: context.schoolId,
        date: { gte: currentAcademicYearStart },
      },
      select: {
        status: true,
        justificationStatus: true,
      },
    }),
    prisma.grade.findMany({
      where: { studentId: student.id, schoolId: context.schoolId },
      orderBy: { createdAt: "desc" },
      take: 10,
      select: {
        score: true,
        term: true,
        subject: { select: { name: true } },
      },
    }),
    prisma.payment.findMany({
      where: {
        studentId: student.id,
        schoolId: context.schoolId,
        userType: "STUDENT",
      },
      orderBy: [{ year: "asc" }, { month: "asc" }],
      select: {
        month: true,
        year: true,
        amount: true,
        status: true,
        paidAt: true,
        deferredAmount: true,
      },
    }),
  ]);

  const absencesCount = attendances.filter((a) => a.status === "ABSENT").length;
  const latesCount = attendances.filter((a) => a.status === "LATE").length;

  const yearAbsences = yearAttendances.filter((a) => a.status === "ABSENT").length;
  const yearLates = yearAttendances.filter((a) => a.status === "LATE").length;
  const yearExcused = yearAttendances.filter(
    (a) => a.status === "ABSENT" && (a.justificationStatus === "ACCEPTED" || a.justificationStatus === "APPROVED")
  ).length;
  const yearTotal = yearAttendances.length;
  const yearRate = yearTotal > 0 ? `${Math.round(((yearTotal - yearAbsences) / yearTotal) * 100)}%` : "100%";

  // Build the full 10-month academic tuition calendar (Septembre -> Juin)
  const tuitionSchedule = schoolYearMonths.map((mKey) => {
    const [mName, yStr] = mKey.split(" ");
    const monthIdx = MONTHS.indexOf(mName) + 1;
    const yearVal = parseInt(yStr);

    const payment = payments.find((p) => p.month === monthIdx && p.year === yearVal);
    const balance = tuitionBalance(student,payment,monthIdx,halfBoundaryMonths,yearVal);
    const amountPaid = balance.received;
    const remainingDue = balance.due;
    const isPaid = remainingDue === 0;
    const isPartial = !isPaid && amountPaid > 0;

    let statusLabel = "NON PAYÉ ❌";
    if (isPaid) statusLabel = "SOLDÉ ✅";
    else if (isPartial) statusLabel = `PARTIEL ⚠️ (Reste ${remainingDue} DT)`;

    return {
      period: formatMonthFrench(mKey),
      month: monthIdx,
      year: yearVal,
      fee: balance.fee,
      amountPaid: `${amountPaid} DT`,
      remainingDue: `${remainingDue} DT`,
      status: isPaid ? "PAID" : isPartial ? "PARTIAL" : "UNPAID",
      statusLabel,
      paidAt: payment?.paidAt ? payment.paidAt.toISOString().split("T")[0] : null,
    };
  });

  const totalPaidThisYear = tuitionSchedule.reduce(
    (sum, m) => roundMoney(sum + parseFloat(m.amountPaid)),
    0
  );
  const annualTuitionTotal = roundMoney(tuitionSchedule.reduce((sum, row) => sum + row.fee, 0));
  const totalRemainingDue = roundMoney(tuitionSchedule.reduce((sum, row) => sum + parseFloat(row.remainingDue), 0));
  const paidMonthsCount = tuitionSchedule.filter((m) => m.status === "PAID").length;
  const partialMonthsCount = tuitionSchedule.filter((m) => m.status === "PARTIAL").length;
  const unpaidMonthsCount = tuitionSchedule.filter((m) => m.status === "UNPAID").length;

  const receipts = await prisma.studentBillingReceipt.findMany({
    where: { schoolId: context.schoolId, studentId: student.id },
    orderBy: [{ paidAt: "desc" }, { id: "desc" }],
    take: 20,
    select: { id: true, paidAt: true, amount: true, paymentMethod: true },
  });

  return {
    found: true,
    student: {
      id: student.id,
      nationalId: student.nationalId,
      birthday: student.birthday?.toISOString().slice(0, 10),
      sex: student.sex,
      address: student.address,
      phone: student.phone,
      photoUrl: student.img,
      customTuition: student.customTuition,
      tuitionOverrides: student.tuitionOverrides,
      fullName: `${student.name} ${student.surname}`,
      class: student.class?.name || "Sans classe",
      level: student.level ? `Niveau ${student.level.level}` : "N/A",
      tuitionSummary: {
        monthlyFee: `${standardTuition} DT / mois`,
        annualTotal: `${annualTuitionTotal} DT`,
        totalPaid: `${totalPaidThisYear} DT`,
        totalRemainingDue: `${totalRemainingDue} DT`,
        monthsBreakdown: `${paidMonthsCount} soldés, ${partialMonthsCount} partiels, ${unpaidMonthsCount} impayés`,
      },
      parent: student.parent?.schoolId === context.schoolId
        ? {
            name: `${student.parent.name} ${student.parent.surname}`,
            phone: student.parent.phone,
            address: student.parent.address || "Non renseignée",
          }
        : null,
      tuitionSchedule,
      receipts: receipts.map(receipt => ({ ...receipt, paidAt: receipt.paidAt.toISOString() })),
      attendance30Days: {
        absences: absencesCount,
        retards: latesCount,
        recentRecords: attendances.slice(0, 3).map((a) => ({
          status: a.status,
          date: a.date.toISOString().split("T")[0],
          subject: a.lesson?.subject.name || null,
          note: a.note || null,
        })),
      },
      annualAttendance: {
        totalAbsencesWholeYear: yearAbsences,
        excusedAbsences: yearExcused,
        unexcusedAbsences: yearAbsences - yearExcused,
        totalLatesWholeYear: yearLates,
        attendanceRateWholeYear: yearRate,
      },
      recentGrades: grades.slice(0, 4).map((g) => ({
        subject: g.subject.name,
        score: `${g.score} / 20`,
        term: `Trimestre ${g.term}`,
      })),
    },
  };
}

/**
 * Tool: get_parents
 * Search parents by name or phone, view children enrolled and financial status.
 */
export async function getParentsTool(
  args: {
    query?: string;
    exactId?: string;
    month?: number;
    year?: number;
  },
  context: ToolContext
) {
  const where: any = {
    schoolId: context.schoolId,
  };

  if (args.exactId) {
    where.id = args.exactId;
  } else if (args.query) {
    const q = args.query.trim();

    // 1. Extract phone digits if present
    const phoneMatch = q.match(/(?:\+216\s*)?(\d{6,12})/);
    const phoneDigits = phoneMatch ? phoneMatch[1] : null;

    // 2. Strip parenthesized notes (e.g. "(Parent soumou saoud)" or "(3A)")
    const textWithoutParens = q.replace(/\([^)]*\)/g, " ").trim();
    const nameOnly = cleanHonorifics(
      textWithoutParens.replace(/(?:\+216)?\s*\d{6,12}/g, " ").trim()
    ).trim();

    const orConditions: any[] = [];

    if (nameOnly) {
      const nameConds = buildNameSearchConditions(nameOnly);
      orConditions.push(...nameConds);
      // Also match if any of the parent's children match the name
      orConditions.push({
        students: {
          some: {
            schoolId: context.schoolId,
            OR: nameConds,
          },
        },
      });
    }

    if (phoneDigits) {
      orConditions.push({
        phone: { contains: phoneDigits },
      });
    }

    if (orConditions.length > 0) {
      where.OR = orConditions;
    }
  }

  const [exactCount, directoryParents] = await Promise.all([
    prisma.parent.count({ where }),
    prisma.parent.findMany({
      where,
      take: args.query ? 25 : 100,
      orderBy: { name: "asc" },
      include: {
        students: {
          where: { schoolId: context.schoolId },
          select: {
            id: true,
            name: true,
            surname: true,
            customTuition: true,
            tuitionOverrides: true,
            class: { select: { id: true, name: true } },
            level: { select: { id: true, tuitionFee: true } },
            payments: {
              where: { schoolId: context.schoolId, userType: "STUDENT" },
              select: { id: true, amount: true, status: true, month: true, year: true, deferredAmount: true },
            },
          },
        },
      },
    }),
  ]);

  const query = args.query?.trim();
  const fuzzyCandidates = !args.exactId && !exactCount && query && /\p{L}/u.test(query)
    ? rankEntityCandidates(query, await prisma.parent.findMany({
      where: { schoolId: context.schoolId },
      select: { id: true, name: true, surname: true }, take: 1001, orderBy: { id: 'asc' },
    }).then(rows => rows.length <= 1000 ? rows : []))
    : [];
  const fuzzyIds = fuzzyCandidates.slice(0, 25).map(parent => parent.id);
  const fuzzyParents = fuzzyIds.length ? await prisma.parent.findMany({
    where: { schoolId: context.schoolId, id: { in: fuzzyIds } },
    include: { students: { where: { schoolId: context.schoolId }, include: {
      class: true, level: true, payments: { where: { schoolId: context.schoolId, userType: 'STUDENT' } },
    } } },
  }) : [];
  const fuzzyById = new Map(fuzzyParents.map(parent => [parent.id, parent]));
  const parents = fuzzyIds.length ? fuzzyIds.flatMap(id => fuzzyById.get(id) ?? []) : directoryParents;
  const totalCount = exactCount || fuzzyCandidates.length;

  const now = new Date();
  const { month: targetMonth, year: targetYear } = schoolMonth(args.month,args.year);
  const targetMonthLabel = `${MONTHS[targetMonth - 1] || targetMonth} ${targetYear}`;
  const targetMonthLabelFrench = formatMonthFrench(targetMonthLabel);
  const halfBoundaryMonths = await getHalfBoundaryMonths(context.schoolId);

  const mappedParents = parents.map((p) => {
    let familyTotalMonthlyFees = 0;
    let familyTotalPaid = 0;
    let familyTotalRemaining = 0;

    const unpaidChildren: any[] = [];
    const paidChildren: any[] = [];

    const childrenInfo = p.students.map((s) => {
      const fee = studentTuitionForMonth(s, targetMonth, targetYear, halfBoundaryMonths);
      familyTotalMonthlyFees += fee;

      const currentMonthPayment = s.payments.find(
        (pay) => pay.month === targetMonth && pay.year === targetYear
      );

      const balance = tuitionBalance(s,currentMonthPayment,targetMonth,halfBoundaryMonths,targetYear);
      const currentPaid = balance.received;
      const isCurrentPaid = balance.due === 0;
      const remainingForCurrentMonth = balance.due;

      // Past uncollected debt from other months (excluding targetMonth)
      const pastDeferredGap = s.payments
        .filter(
          (pay) =>
            (pay.year < targetYear || (pay.year === targetYear && pay.month < targetMonth)) &&
            pay.status !== "PAID"
        )
        .reduce((acc, pay) => acc + tuitionBalance(s,pay,pay.month,halfBoundaryMonths,pay.year).due, 0);

      const childTotalUnpaid = remainingForCurrentMonth + pastDeferredGap;
      familyTotalPaid += currentPaid;
      familyTotalRemaining += childTotalUnpaid;

      const childStatus = isCurrentPaid
        ? "SOLDÉ"
        : currentPaid > 0
        ? "PARTIEL"
        : "NON_PAYÉ";

      const childSummary = {
        id: s.id,
        name: `${s.name} ${s.surname}`.trim(),
        class: s.class?.name || "Sans classe",
        monthlyFee: fee,
        paidAmount: currentPaid,
        remainingDue: childTotalUnpaid,
        remainingForMonth: remainingForCurrentMonth,
        pastDebt: pastDeferredGap,
        status: childStatus,
        details: isCurrentPaid
          ? `Soldé ✅ (${currentPaid} DT versés)`
          : currentPaid > 0
          ? `Partiel ⚠️ (${currentPaid} DT versés, reste ${remainingForCurrentMonth} DT)`
          : `Non payé ❌ (0 DT versé sur ${fee} DT dus)`,
      };

      if (childTotalUnpaid > 0) {
        unpaidChildren.push(childSummary);
      } else {
        paidChildren.push(childSummary);
      }

      return childSummary;
    });

    const hasDebt = familyTotalRemaining > 0;
    const familyStatus = !hasDebt
      ? "SOLDÉ ✅"
      : familyTotalPaid > 0
      ? "PARTIEL ⚠️"
      : "NON PAYÉ ❌";

    return {
      id: p.id,
      fullName: `${p.name} ${p.surname}`.trim(),
      phone: p.phone,
      address: p.address || "Non renseignée",
      childrenCount: p.students.length,
      financialSummary: {
        totalTuitionDue: familyTotalMonthlyFees,
        totalPaid: familyTotalPaid,
        totalRemainingDue: familyTotalRemaining,
        status: familyStatus,
        explanation: hasDebt
          ? `Total dû pour ${p.students.length} enfant(s) : ${familyTotalMonthlyFees} DT. Total versé : ${familyTotalPaid} DT. Reste à payer pour la famille : ${familyTotalRemaining} DT.`
          : `Scolarité familiale 100% à jour (${familyTotalPaid} DT versés sur ${familyTotalMonthlyFees} DT).`,
      },
      familyTuitionBalance: hasDebt
        ? `⚠️ Reste à payer : ${familyTotalRemaining} DT (${familyTotalPaid} DT versés sur ${familyTotalMonthlyFees} DT dus)`
        : "✅ Scolarité familiale à jour",
      unpaidChildrenCount: unpaidChildren.length,
      paidChildrenCount: paidChildren.length,
      unpaidChildren,
      paidChildren,
      children: childrenInfo,
    };
  });

  let formattedText: string;
  if (mappedParents.length === 1 && args.query) {
    const p = mappedParents[0];
    const phoneFormatted = p.phone ? ` (📞 +216 ${p.phone.replace(/^\+?216\s*/, "")})` : "";
    const childrenList = p.children
      .map((c) => `  • <b>${c.name}</b> (<code>${c.class}</code>) : ${c.details}`)
      .join("\n");

    formattedText = `🏛️ <b>SNAPSCHOOL │ FICHE PARENT</b>\n━━━━━━━━━━━━━━━━━━━━━━\n👨‍👩‍👧‍👦 <b>${p.fullName}</b>${phoneFormatted}\n📍 Adresse : <i>${p.address}</i>\n• 🎓 Nombre d'enfants : <code>${p.childrenCount}</code>\n\n📅 <b>Situation financière (${targetMonthLabel}) :</b>\n${childrenList}\n\n📊 <b>Total famille :</b>\n• Frais totaux : <code>${p.financialSummary.totalTuitionDue} DT</code>\n• Montant versé : <code>${p.financialSummary.totalPaid} DT</code>\n• Reste net dû : <code>${p.financialSummary.totalRemainingDue} DT</code> (${p.financialSummary.status})\n\n<blockquote>💡 <b>Hnia :</b> Pour enregistrer un paiement pour cette famille, dites : <i>"enregistre ${p.financialSummary.totalRemainingDue > 0 ? p.financialSummary.totalRemainingDue : 100} DT pour ${p.fullName}"</i>.</blockquote>`;
  } else if (mappedParents.length === 0) {
    formattedText = `🏛️ <b>SNAPSCHOOL │ PARENTS D'ÉLÈVES</b>\n━━━━━━━━━━━━━━━━━━━━━━\n<i>Aucun parent trouvé pour cette recherche.</i>`;
  } else {
    const list = mappedParents
      .map((p) => {
        const phoneFormatted = p.phone ? ` (📞 +216 ${p.phone.replace(/^\+?216\s*/, "")})` : "";
        const childrenNames = p.children.map((c) => c.name).join(", ");
        return `• <b>${p.fullName}</b>${phoneFormatted} — <code>${p.childrenCount} enfant(s)</code>${childrenNames ? ` <i>(${childrenNames})</i>` : ""}`;
      })
      .join("\n");

    const truncationNotice = totalCount > mappedParents.length
      ? `\n<i>(Affichage des ${mappedParents.length} premiers parents sur ${totalCount} au total)</i>\n`
      : "\n";

    formattedText = `🏛️ <b>SNAPSCHOOL │ RÉPERTOIRE DES PARENTS</b>\n━━━━━━━━━━━━━━━━━━━━━━\n👥 <b>${totalCount}</b> parents d'élèves enregistrés en base de données\n\n${list}${truncationNotice}\n━━━━━━━━━━━━━━━━━━━━━━\n<blockquote>💡 <b>Hnia :</b> Données certifiées issues de la base PostgreSQL. Donnez-moi un nom ou un numéro pour voir la fiche détaillée et les paiements d'une famille.</blockquote>`;
  }

  return {
    total: totalCount,
    returned: mappedParents.length,
    hasMore: mappedParents.length < totalCount,
    source: "school_database",
    fetchedAt: new Date().toISOString(),
    month: targetMonth,
    year: targetYear,
    monthLabel: targetMonthLabel,
    monthLabelFrench: targetMonthLabelFrench,
    parents: mappedParents,
    formattedText,
  };
}

/**
 * Tool: get_classes
 * List all classes with capacity, student count, and supervisor teacher.
 */
export async function getClassesTool(
  args: {
    largest?: boolean;
    levelNumber?: number;
    query?: string;
  },
  context: ToolContext
) {
  const where: any = {
    schoolId: context.schoolId,
  };

  if (args.levelNumber !== undefined) {
    where.level = { level: args.levelNumber };
  }

  const classes = await prisma.class.findMany({
    where,
    orderBy: { name: "asc" },
    include: {
      level: { select: { level: true, tuitionFee: true } },
      supervisor: { select: { name: true, surname: true, schoolId: true } },
      lessons: { where: { schoolId: context.schoolId }, select: { teacher: { select: { id: true, name: true, surname: true, schoolId: true } } } },
      _count: { select: { students: { where: { schoolId: context.schoolId } } } },
    },
  });

  const query = args.query ? normalizeClassName(args.query) : undefined;
  const exact = query ? classes.filter(row => normalizeClassName(row.name) === query) : [];
  const ranked = exact.length ? exact : query ? rankEntityCandidates(query, classes.map(row => ({
    id: String(row.id), name: normalizeClassName(row.name), surname: '', row,
  }))).map(candidate => candidate.row) : classes;
  const rows = ranked.map((c) => ({
      id: c.id,
      name: c.name,
      teachers: [...new Map(c.lessons.flatMap(({ teacher }) => teacher?.schoolId === context.schoolId
        ? [[teacher.id, `${teacher.name} ${teacher.surname}`.trim()] as const] : [])).values()],
      capacity: c.capacity,
      studentCount: c._count.students,
      level: `Niveau ${c.level?.level}`,
      tuitionFee: `${c.level?.tuitionFee} DT`,
      supervisor: c.supervisor?.schoolId === context.schoolId ? `${c.supervisor.name} ${c.supervisor.surname}` : "Non assigné",
    }));
  if (query || args.levelNumber !== undefined) return { totalClasses: rows.length, classes: rows };
  const unassigned = await prisma.student.count({ where: { schoolId: context.schoolId, classId: null } });
  return classCounts(rows, unassigned, args.largest === true);
}

/**
 * Tool: create_student
 * Enrolls a new student, connects or creates parent, resolves level from class.
 */
export async function createStudentTool(
  args: {
    name: string;
    surname: string;
    className?: string;
    levelNumber?: number;
    parentNameOrPhone?: string;
    parentPhone?: string;
    parentName?: string;
    enrollmentTerms?: Awaited<ReturnType<typeof enrollmentTerms>>;
    customTuition?: number;
    sex?: "MALE" | "FEMALE";
  } & StudentRegistrationFields,
  context: ToolContext
): Promise<WriteToolResult> {
  const className = args.className?.trim();
  const registration = studentRegistrationFields(args);
  const studentName = args.name.trim();
  const studentSurname = args.surname.trim();

  // Find class
  const targetClass = await resolveClassByName(context.schoolId, args.className);

  if (className && !targetClass) {
    return {
      success: false,
      message: `La classe "${args.className}" n'existe pas. Veuillez d'abord la créer.`,
      summary: `Classe introuvable : ${args.className}`,
    };
  }

  const level = targetClass ? { id: targetClass.levelId } : await prisma.level.findFirst({
    where: { schoolId: context.schoolId, ...(args.levelNumber !== undefined && { level: args.levelNumber }) },
    orderBy: { level: "asc" }, select: { id: true },
  });
  if (!level) return { success: false, message: "Choisissez un niveau existant.", summary: "Niveau introuvable" };
  if (!studentName || !studentSurname || !args.sex) {
    return { success: false, message: "Prénom, nom et sexe sont obligatoires.", summary: "Identité incomplète" };
  }
  const existingParent = args.parentNameOrPhone
    ? context.actionId
      ? await prisma.parent.findFirst({ where: { schoolId: context.schoolId, id: args.parentNameOrPhone }, select: { id: true } })
      : await resolveParentByName(context.schoolId, args.parentNameOrPhone)
    : null;
  if (args.parentNameOrPhone && !existingParent) {
    return { success: false, message: "Parent introuvable ou ambigu.", summary: "Parent introuvable" };
  }

  const student = await withUniqueStudentIdentifiers(context.schoolId, [{ nationalId: registration.nationalId }], async (tx) => {
    const now = new Date();
    if (context.actionId) {
      const actual = await enrollmentTerms(context.schoolId, args, tx, now);
      if (!sameActionArguments(actual, args.enrollmentTerms) || actual.classId !== (targetClass?.id ?? null) ||
        actual.levelId !== level.id || args.parentPhone) throw new Error('Revoir l’inscription avant de confirmer.');
    }
    let parentId = existingParent?.id ?? null;
    if (args.parentPhone && !parentId) {
      const cleanPhone = args.parentPhone.replace(/[\s\-\.\+]/g, "").trim();
      let parent = await tx.parent.findFirst({
        where: { OR: [{ phone: cleanPhone }, { phone: cleanPhone.length === 8 ? `216${cleanPhone}` : cleanPhone.slice(-8) }] },
      });
      if (parent && parent.schoolId !== context.schoolId) {
        throw new Error("Ce téléphone ne peut pas être associé à un parent de cette école.");
      }

      if (!parent) {
        const pName = args.parentName || `Parent de ${studentName}`;
        parent = await tx.parent.create({
          data: {
            id: `p_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
            username: `parent_${cleanPhone}`,
            name: pName.split(" ")[0] || "Parent",
            surname: pName.split(" ").slice(1).join(" ") || studentSurname,
            phone: cleanPhone,
            address: "",
            schoolId: context.schoolId,
          },
        });
      }
      parentId = parent.id;
  }

    const id = randomUUID();
    const newStudent = await tx.student.create({
      data: {
        id,
        username: `student_${id}`,
        name: studentName,
        surname: studentSurname,
        classId: targetClass?.id ?? null,
        levelId: level.id,
        parentId,
        ...registration,
        tuitionOverrides: Object.fromEntries((args.tuitionOverrides ?? []).map(row => [row.period, row.amount])),
        sex: args.sex!,
        phone: args.phone?.trim() || null,
        img: args.img || null,
        address: args.address?.trim() || "",
        bloodType: "",
        schoolId: context.schoolId,
      },
    }).catch(error => {
      // Student.phone has a global unique index. Never query another school's students.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002' &&
          Array.isArray(error.meta?.target) && error.meta.target.includes('phone')) {
        throw new StudentFieldConflict('phone');
      }
      throw error;
    });

    await tx.auditLog.create({
      data: {
        action: "CREATE",
        performedBy: context.actionId ? 'Hnia ACT-' + context.actionId : `Hnia AI (Telegram / ${context.adminName})`,
        entityType: "Student",
        entityId: newStudent.id,
        description: `[Hnia AI Telegram] Inscription élève : ${studentName} ${studentSurname} en classe ${targetClass?.name || "Sans classe"}`,
        schoolId: context.schoolId,
      },
    });

    if (context.actionId) {
      const expected = args.enrollmentTerms!.registration;
      await ensureAnnualRegistration(context.schoolId, newStudent.id, now, tx,
        expected && { ...expected, start: new Date(expected.start) });
      const charge = await tx.studentCharge.findFirst({ where: { schoolId: context.schoolId, studentId: newStudent.id,
        kind: 'REGISTRATION' }, select: { amount: true, academicYear: true } });
      if (expected?.dueNow ? !charge || charge.amount !== expected.amount || charge.academicYear !== expected.academicYear : charge)
        throw new Error('Échéance d’inscription non vérifiée.');
    }
    return newStudent;
  });

  if (!context.actionId) await ensureAnnualRegistration(context.schoolId,student.id).catch(()=>console.warn('[Enrollment] Registration billing will retry during daily sync'));
  invalidateTenantTags(context.schoolId, "students", "classes", "dashboard");

  return {
    success: true,
    message: `✅ L'élève **${studentName} ${studentSurname}** a été inscrit avec succès en classe **${targetClass?.name || "Sans classe"}** (Identifiant : ${student.username}).`,
    summary: `Inscription de ${studentName} ${studentSurname} (${targetClass?.name || "Sans classe"})`,
    data: { studentId: student.id, username: student.username },
  };
}

/**
 * Tool: create_parent
 * Registers a new parent record and optionally links an enrolled student.
 */
export async function createParentTool(
  args: {
    name: string;
    surname: string;
    phone: string;
    address?: string;
    studentNameOrId?: string;
  },
  context: ToolContext
): Promise<WriteToolResult> {
  const cleanPhone = args.phone.replace(/[\s\-\.]/g, "");
  const pName = args.name.trim();
  const pSurname = args.surname.trim();
  // Empty is the storage representation for an unknown optional address.
  const address = args.address?.trim() || "";

  // Phone uniqueness is global. Never read or expose another school's
  // identities when detecting a duplicate.
  const localPhone = cleanPhone.replace(/^\+?216(?=\d{8}$)/, '');
  const existing = await prisma.parent.count({
    where: { phone: { in: [localPhone, '216' + localPhone, '+216' + localPhone] } },
  });
  if (existing) return {
    success: false, message: 'Ce numéro ne peut pas être utilisé. Vérifiez la fiche et le téléphone du parent.',
    summary: 'Téléphone indisponible.',
  };

  // Look for student to link if specified
  let studentToLink: any = null;
  if (args.studentNameOrId) {
    const sQuery = args.studentNameOrId.trim();
    studentToLink = await prisma.student.findFirst({
      where: {
        schoolId: context.schoolId,
        OR: [
          { id: sQuery },
          ...buildNameSearchConditions(sQuery),
        ],
      },
    });
  }

  const parentId = randomUUID();

  const newParent = await prisma.$transaction(async (tx) => {
    const p = await tx.parent.create({
      data: {
        id: parentId,
        username: `parent_${cleanPhone}`,
        name: pName,
        surname: pSurname,
        phone: cleanPhone,
        address,
        schoolId: context.schoolId,
      },
    });

    if (studentToLink) {
      await tx.student.update({
        where: { id: studentToLink.id, schoolId: context.schoolId },
        data: { parentId: p.id },
      });
    }

    await tx.auditLog.create({
      data: {
        action: "CREATE_PARENT",
        performedBy: context.actionId ? 'Hnia ACT-' + context.actionId : `Hnia AI (Telegram / ${context.adminName})`,
        entityType: "Parent",
        entityId: p.id,
        description: `[Hnia AI Telegram] Nouveau parent enregistré : ${pName} ${pSurname} (Tél : ${cleanPhone})${studentToLink ? ` relié à ${studentToLink.name} ${studentToLink.surname}` : ""}`,
        schoolId: context.schoolId,
      },
    });

    return p;
  });

  try {
    invalidateTenantTags(context.schoolId, "parents", "students", "dashboard");
  } catch (err) {
    console.warn("[createParentTool] Cache invalidation warning:", err);
  }

  const linkNote = studentToLink
    ? `\n🔗 Associé à l'élève : <b>${studentToLink.name} ${studentToLink.surname}</b>`
    : "";

  return {
    success: true,
    message: `✅ <b>Parent Enregistré</b>
━━━━━━━━━━━━━━━━━━━━━━
👤 <b>${pName} ${pSurname}</b>
📞 Téléphone : <code>${cleanPhone}</code>
📍 Adresse : <code>${address || 'Non renseignée'}</code>${linkNote}`,
    summary: `Parent ${pName} ${pSurname} créé (${cleanPhone})`,
    data: {
      parentId: newParent.id,
      parentName: `${pName} ${pSurname}`,
      phone: cleanPhone,
      linkedStudent: studentToLink ? `${studentToLink.name} ${studentToLink.surname}` : null,
    },
  };
}

/**
 * Tool: create_class
 * Creates a new class division and links to appropriate level.
 */
export async function createClassTool(
  args: {
    name: string;
    capacity?: number;
    levelNumber?: number;
  },
  context: ToolContext
): Promise<WriteToolResult> {
  const name = args.name.trim();
  const capacity = args.capacity || 25;

  // Infer level number from name if not provided (e.g. "8ème B" -> 8, "1A" -> 1)
  let levelNum = args.levelNumber;
  if (levelNum === undefined) {
    const match = name.match(/(\d+)/);
    levelNum = match ? parseInt(match[1]) : 1;
  }

  // Find or create level
  let level = await prisma.level.findFirst({
    where: { schoolId: context.schoolId, level: levelNum },
  });

  if (!level) {
    level = await prisma.level.create({
      data: {
        level: levelNum,
        tuitionFee: 450,
        schoolId: context.schoolId,
      },
    });
  }

  const existing = await prisma.class.findFirst({
    where: { schoolId: context.schoolId, name },
  });

  if (existing) {
    return {
      success: false,
      message: `La classe **${name}** existe déjà dans l'école.`,
      summary: `Classe déjà existante : ${name}`,
    };
  }

  const newClass = await prisma.$transaction(async (tx) => {
    const cls = await tx.class.create({
      data: {
        name,
        capacity,
        levelId: level.id,
        schoolId: context.schoolId,
      },
    });

    await tx.auditLog.create({
      data: {
        action: "CREATE",
        performedBy: `Hnia AI (Telegram / ${context.adminName})`,
        entityType: "Class",
        entityId: cls.id.toString(),
        description: `[Hnia AI Telegram] Création classe : ${name} (Capacité : ${capacity}, Niveau : ${levelNum})`,
        schoolId: context.schoolId,
      },
    });

    return cls;
  });

  invalidateTenantTags(context.schoolId, "classes", "institution", "dashboard");

  return {
    success: true,
    message: `✅ La classe **${name}** a été créée avec succès (Capacité : ${capacity} élèves, Niveau ${levelNum}).`,
    summary: `Création de la classe ${name}`,
    data: { classId: newClass.id },
  };
}

/**
 * Tool: assign_student_to_class
 * Moves or assigns a student to a class.
 */
export async function assignStudentToClassTool(
  args: {
    studentNameOrId?: string;
    studentNames?: string[];
    className: string;
  },
  context: ToolContext
): Promise<WriteToolResult> {
  const className = (args.className || "").trim();
  const targetClass = await resolveClassByName(context.schoolId, className);

  if (!targetClass) {
    return {
      success: false,
      message: `La classe "${className}" n'existe pas.`,
      summary: "Classe introuvable",
    };
  }

  // Collect target student names
  const queries: string[] = [];
  if (Array.isArray(args.studentNames) && args.studentNames.length > 0) {
    queries.push(...args.studentNames.map(s => String(s).trim()).filter(Boolean));
  } else if (args.studentNameOrId) {
    const parts = args.studentNameOrId.split(/,|\bet\b|\bو\b/i).map(s => s.trim()).filter(Boolean);
    queries.push(...parts);
  }

  if (queries.length === 0) {
    return {
      success: false,
      message: "Veuillez spécifier le nom d'au moins un élève.",
      summary: "Élève non spécifié",
    };
  }

  const assigned: string[] = [];
  const notFound: string[] = [];

  for (const q of queries) {
    const student = await resolveStudentByName(context.schoolId, q);
    if (!student) {
      notFound.push(q);
      continue;
    }

    await prisma.$transaction(async (tx) => {
      await tx.student.update({
        where: { id: student.id },
        data: {
          classId: targetClass.id,
          levelId: targetClass.levelId,
        },
      });

      await tx.auditLog.create({
        data: {
          action: "UPDATE",
          performedBy: `Hnia AI (Telegram / ${context.adminName})`,
          entityType: "Student",
          entityId: student.id,
          description: `[Hnia AI Telegram] Affectation de classe pour ${student.name} ${student.surname} : vers ${targetClass.name}`,
          schoolId: context.schoolId,
        },
      });
    });

    assigned.push(`${student.name} ${student.surname}`);
  }

  invalidateTenantTags(context.schoolId, "students", "classes", "dashboard");

  let msg = "";
  if (assigned.length > 0) {
    msg += `✅ <b>${assigned.length} élève(s) affecté(s) à la classe ${targetClass.name} :</b>\n` +
      assigned.map(name => `• <b>${name}</b>`).join("\n");
  }
  if (notFound.length > 0) {
    if (msg) msg += "\n\n";
    msg += `⚠️ <b>Introuvable(s) :</b> ${notFound.map(n => `"${n}"`).join(", ")}`;
  }

  return {
    success: assigned.length > 0,
    message: msg,
    summary: `Affectation vers ${targetClass.name} (${assigned.length} élèves)`,
  };
}

/**
 * Tool: list_unassigned_students
 * Lists students who have no assigned class (classId == null) or no parent (parentId == null).
 */
export async function listUnassignedStudentsTool(
  args: {
    filter?: "no_class" | "no_parent" | "both";
    limit?: number;
  },
  context: ToolContext
) {
  const limit = Math.min(args.limit || 50, 100);
  const filter = args.filter || "no_class";

  const where: any = {
    schoolId: context.schoolId,
  };

  if (filter === "no_class") {
    where.classId = null;
  } else if (filter === "no_parent") {
    where.parentId = null;
  } else if (filter === "both") {
    where.OR = [{ classId: null }, { parentId: null }];
  }

  const [totalCount, students] = await Promise.all([
    prisma.student.count({ where }),
    prisma.student.findMany({
      where,
      take: limit,
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        surname: true,
        phone: true,
        classId: true,
        parentId: true,
        class: { select: { name: true } },
        parent: { select: { name: true, surname: true, phone: true } },
      },
    }),
  ]);

  return {
    filter,
    totalCount,
    countReturned: students.length,
    students: students.map((s) => ({
      id: s.id,
      fullName: `${s.name} ${s.surname}`.trim(),
      phone: s.phone || null,
      classe: s.class ? s.class.name : "Non classé ⚠️",
      parent: s.parent
        ? `${s.parent.name} ${s.parent.surname} (${s.parent.phone})`
        : "Sans parent ⚠️",
    })),
  };
}

/**
 * Tool: link_student_to_parent
 * Links an existing student to an existing parent (by name or phone).
 */
export async function linkStudentToParentTool(
  args: {
    studentNameOrId: string;
    parentPhoneOrName: string;
  },
  context: ToolContext
): Promise<WriteToolResult> {
  const student = await resolveStudentByName(context.schoolId, args.studentNameOrId);
  if (!student) {
    return {
      success: false,
      message: `Élève "${args.studentNameOrId}" introuvable.`,
      summary: "Élève introuvable",
    };
  }

  const parent = await resolveParentByName(context.schoolId, args.parentPhoneOrName);
  if (!parent) {
    return {
      success: false,
      message: `Parent "${args.parentPhoneOrName}" introuvable. Veuillez vérifier le nom ou le numéro de téléphone.`,
      summary: "Parent introuvable",
    };
  }

  await prisma.$transaction(async (tx) => {
    await tx.student.update({
      where: { id: student.id },
      data: { parentId: parent.id },
    });

    await tx.auditLog.create({
      data: {
        action: "UPDATE",
        performedBy: `Hnia AI (Telegram / ${context.adminName})`,
        entityType: "Student",
        entityId: student.id,
        description: `[Hnia AI Telegram] Liaison de l'élève ${student.name} ${student.surname} au parent ${parent.name} ${parent.surname}`,
        schoolId: context.schoolId,
      },
    });
  });

  invalidateTenantTags(context.schoolId, "students", "parents", "dashboard");

  return {
    success: true,
    message: `✅ L'élève <b>${student.name} ${student.surname}</b> a été associé(e) au parent <b>${parent.name} ${parent.surname}</b> (📞 ${parent.phone}) avec succès.`,
    summary: `Liaison de ${student.name} à ${parent.name}`,
  };
}

/**
 * Tool: update_parent_phone
 * Updates the phone number for a parent (found via student or parent name).
 */
export async function updateParentPhoneTool(
  args: {
    studentNameOrParentName: string;
    newPhone: string;
  },
  context: ToolContext
): Promise<WriteToolResult> {
  const cleanPhone = args.newPhone.replace(/[\s\-\+]/g, "").slice(-8);
  if (!cleanPhone || cleanPhone.length < 8) {
    return {
      success: false,
      message: `⚠️ Le numéro "${args.newPhone}" est invalide (doit comporter 8 chiffres).`,
      summary: "Numéro invalide",
    };
  }

  // 1. Try finding via student first
  const student = await resolveStudentByName(context.schoolId, args.studentNameOrParentName);
  let targetParent: any = null;

  if (student && student.parentId) {
    targetParent = await prisma.parent.findUnique({
      where: { id: student.parentId },
    });
  }

  // 2. If not found via student, search Parent table directly
  if (!targetParent) {
    const q = args.studentNameOrParentName.trim();
    targetParent = await prisma.parent.findFirst({
      where: {
        schoolId: context.schoolId,
        OR: [
          { name: { contains: q, mode: "insensitive" } },
          { surname: { contains: q, mode: "insensitive" } },
        ],
      },
    });
  }

  if (!targetParent) {
    return {
      success: false,
      message: `Parent / Élève "${args.studentNameOrParentName}" introuvable.`,
      summary: "Parent introuvable",
    };
  }

  // Check global uniqueness across all schools
  const existingWithPhone = await prisma.parent.findFirst({
    where: {
      OR: [
        { phone: cleanPhone },
        ...(cleanPhone.startsWith("216") && cleanPhone.length === 11 ? [{ phone: cleanPhone.slice(3) }] : []),
        ...(!cleanPhone.startsWith("216") && cleanPhone.length === 8 ? [{ phone: `216${cleanPhone}` }] : []),
      ],
      id: { not: targetParent.id },
    },
    select: { id: true, name: true, surname: true, schoolId: true },
  });

  if (existingWithPhone) {
    if (existingWithPhone.schoolId === context.schoolId) {
      return {
        success: false,
        message: `⚠️ Le numéro <code>${cleanPhone}</code> est déjà attribué à <b>${existingWithPhone.name} ${existingWithPhone.surname}</b> dans cette école.`,
        summary: "Numéro déjà utilisé dans cette école",
      };
    }
    return {
      success: false,
      message: `⚠️ Le numéro de téléphone <code>${cleanPhone}</code> existe déjà dans le système.`,
      summary: "Numéro déjà utilisé",
    };
  }

  const oldPhone = targetParent.phone;

  await prisma.$transaction(async (tx) => {
    await tx.parent.update({
      where: { id: targetParent.id },
      data: { phone: cleanPhone },
    });

    await tx.auditLog.create({
      data: {
        action: "UPDATE",
        performedBy: `Hnia AI (Telegram / ${context.adminName})`,
        entityType: "Parent",
        entityId: targetParent.id,
        description: `[Hnia AI Telegram] Mise à jour téléphone parent ${targetParent.name} ${targetParent.surname} : ${oldPhone || "N/A"} ➔ ${cleanPhone}`,
        schoolId: context.schoolId,
      },
    });
  });

  invalidateTenantTags(context.schoolId, "parents", "students", "dashboard");

  return {
    success: true,
    message: `📱 <b>Numéro de Téléphone Mis à Jour</b>
━━━━━━━━━━━━━━━━━━━━━━
👤 <b>Parent :</b> <b>${targetParent.name} ${targetParent.surname}</b>
📞 <b>Nouveau Téléphone :</b> +216 ${cleanPhone}

<blockquote>💡 <b>Hnia :</b> Le contact a été synchronisé sur l'ensemble de la plateforme SnapSchool.</blockquote>`,
    summary: `Mise à jour tél parent ${targetParent.name} (${cleanPhone})`,
    data: { parentId: targetParent.id, phone: cleanPhone },
  };
}

/**
 * Tool: update_student
 * Updates student attributes (name, surname, class transfer, tuition fee, phone, address, bloodType, birthday, sex, photo, parent).
 */
export async function updateStudentTool(
  args: {
    studentNameOrId: string;
    className?: string;
    name?: string;
    surname?: string;
    newClassName?: string;
    customTuition?: number;
    phone?: string;
    address?: string;
    bloodType?: string;
    birthday?: string;
    sex?: "MALE" | "FEMALE";
    img?: string;
    parentNameOrPhone?: string;
  } & StudentRegistrationFields,
  context: ToolContext
): Promise<WriteToolResult> {
  const target = await exactPerson("student", args.studentNameOrId, context.schoolId, args.className);
  const student = await prisma.student.findFirst({ where: { id: target.id, schoolId: context.schoolId } });
  if (!student) {
    return {
      success: false,
      message: `Élève "${args.studentNameOrId}" introuvable.`,
      summary: "Élève introuvable",
    };
  }

  const registration = studentRegistrationFields(args);
  const updateData: any = { ...registration };
  const changeDescriptions: string[] = [];
  if (args.nationalId !== undefined) changeDescriptions.push("Identifiant unique");
  if (args.tuitionOverrides?.length) changeDescriptions.push("Tarifs par mois");

  if (args.name && args.name.trim() !== student.name) {
    updateData.name = args.name.trim();
    changeDescriptions.push(`Prénom : <b>${args.name.trim()}</b>`);
  }

  if (args.surname && args.surname.trim() !== student.surname) {
    updateData.surname = args.surname.trim();
    changeDescriptions.push(`Nom : <b>${args.surname.trim()}</b>`);
  }

  if (args.phone) {
    const cleanPhone = args.phone.replace(/[\s\-\+]/g, "").slice(-8);
    if (cleanPhone !== student.phone) {
      updateData.phone = cleanPhone;
      changeDescriptions.push(`Tél élève : <code>${cleanPhone}</code>`);
    }
  }

  if (args.address && args.address.trim() !== student.address) {
    updateData.address = args.address.trim();
    changeDescriptions.push(`Adresse : <code>${args.address.trim()}</code>`);
  }

  if (args.bloodType && args.bloodType.trim() !== student.bloodType) {
    updateData.bloodType = args.bloodType.trim();
    changeDescriptions.push(`Groupe sanguin : <code>${args.bloodType.trim()}</code>`);
  }

  if (args.birthday) {
    const bDate = new Date(args.birthday);
    if (!isNaN(bDate.getTime())) {
      updateData.birthday = bDate;
      changeDescriptions.push(`Date de naissance : <code>${bDate.toISOString().slice(0, 10)}</code>`);
    }
  }

  if (args.sex && args.sex !== student.sex) {
    updateData.sex = args.sex;
    changeDescriptions.push(`Sexe : <code>${args.sex === "MALE" ? "Garçon (M)" : "Fille (F)"}</code>`);
  }

  if (args.img !== undefined) {
    updateData.img = args.img || null;
    changeDescriptions.push(`Photo de profil mise à jour 🖼️`);
  }

  if (args.customTuition !== undefined) {
    const newFee = Number(args.customTuition);
    if (newFee !== student.customTuition) {
      updateData.customTuition = newFee;
      changeDescriptions.push(`Tarif mensuel : <code>${newFee} DT/mois</code>`);
    }
  }

  if (args.newClassName) {
    const targetClass = await resolveClassByName(context.schoolId, args.newClassName);
    if (!targetClass) {
      return {
        success: false,
        message: `Classe "${args.newClassName}" introuvable.`,
        summary: "Classe introuvable",
      };
    }
    if (targetClass.id !== student.classId) {
      updateData.classId = targetClass.id;
      updateData.levelId = targetClass.levelId;
      changeDescriptions.push(`Classe : <code>${targetClass.name}</code>`);
    }
  }

  if (args.parentNameOrPhone) {
    const parent = await resolveParentByName(context.schoolId, args.parentNameOrPhone);
    if (!parent) {
      return {
        success: false,
        message: `Tuteur / Parent "${args.parentNameOrPhone}" introuvable.`,
        summary: "Parent introuvable",
      };
    }
    if (parent.id !== student.parentId) {
      updateData.parentId = parent.id;
      changeDescriptions.push(`Parent / Tuteur : <b>${parent.name} ${parent.surname}</b> (${parent.phone})`);
    }
  }

  if (Object.keys(updateData).length === 0 && !args.tuitionOverrides?.length) {
    return {
      success: false,
      message: "Aucune modification spécifiée pour cet élève.",
      summary: "Aucune modification",
    };
  }

  await withUniqueStudentIdentifiers(context.schoolId, [{ nationalId: registration.nationalId, studentId: student.id }], async (tx) => {
    if (args.tuitionOverrides?.length) {
      const [current] = await tx.$queryRaw<{ tuitionOverrides: unknown }[]>`
        SELECT "tuitionOverrides" FROM "Student"
        WHERE id = ${student.id} AND "schoolId" = ${context.schoolId} FOR UPDATE
      `;
      if (!current) throw new Error("Élève introuvable dans cette école.");
      const overrides = current.tuitionOverrides;
      updateData.tuitionOverrides = {
        ...(overrides && typeof overrides === "object" && !Array.isArray(overrides) ? overrides : {}),
        ...Object.fromEntries(args.tuitionOverrides.map(row => [row.period, row.amount])),
      };
    }
    await tx.student.update({
      where: { id: student.id, schoolId: context.schoolId },
      data: updateData,
    });

    await tx.auditLog.create({
      data: {
        action: "UPDATE",
        performedBy: `Hnia AI (Telegram / ${context.adminName})`,
        entityType: "Student",
        entityId: student.id,
        description: `[Hnia AI Telegram] Mise à jour élève ${student.name} ${student.surname} : ${changeDescriptions.join(", ")}`,
        schoolId: context.schoolId,
      },
    });
  });

  invalidateTenantTags(context.schoolId, "students", "classes", "dashboard", "finance");

  return {
    success: true,
    message: `✏️ <b>Fiche Élève Mise à Jour</b>
━━━━━━━━━━━━━━━━━━━━━━
👤 <b>Élève :</b> <b>${student.name} ${student.surname}</b>
• ${changeDescriptions.join("\n• ")}

<blockquote>💡 <b>Hnia :</b> Les informations ont été actualisées avec succès dans le dossier de l'élève.</blockquote>`,
    summary: `Mise à jour élève ${student.name} ${student.surname}`,
    data: { studentId: student.id, updates: updateData },
  };
}

/**
 * Tool: delete_student
 * Safely deletes a student from the school registry, removing related grades, attendances, results, payments and notifications.
 */
export async function deleteStudentTool(
  args: {
    studentNameOrId: string;
    className?: string;
  },
  context: ToolContext
): Promise<WriteToolResult> {
  const target = await exactPerson("student", args.studentNameOrId, context.schoolId, args.className);
  const student = await prisma.student.findFirst({ where: { id: target.id, schoolId: context.schoolId }, include: { class: true } });
  if (!student) {
    return {
      success: false,
      message: `Élève "${args.studentNameOrId}" introuvable.`,
      summary: "Élève introuvable",
    };
  }

  const studentFullName = `${student.name} ${student.surname}`;
  const studentClassName = (student as any).class?.name || "Non classé";

  await prisma.$transaction(async (tx) => {
    const scope = { studentId: student.id, schoolId: context.schoolId };
    const [payments, receipts, charges] = await Promise.all([
      tx.payment.count({ where: scope }),
      tx.studentBillingReceipt.count({ where: scope }),
      tx.studentCharge.count({ where: scope }),
    ]);
    if (payments || receipts || charges) {
      throw new Error("Ce dossier contient un historique financier. La suppression est impossible.");
    }

    // 1. Delete associated attendances
    await tx.attendance.deleteMany({ where: { studentId: student.id } });
    // 2. Delete associated grades
    await tx.grade.deleteMany({ where: { studentId: student.id } });
    // 3. Delete exam results
    await tx.result.deleteMany({ where: { studentId: student.id } });
    // 5. Delete notifications
    await tx.notification.deleteMany({ where: { studentId: student.id } });
    // 6. Unlink target notices
    await tx.notice.updateMany({
      where: { targetStudentId: student.id },
      data: { targetStudentId: null },
    });
    // 7. Delete student record
    await tx.student.delete({ where: { id: student.id } });

    // 8. Log Audit
    await tx.auditLog.create({
      data: {
        action: "DELETE",
        performedBy: `Hnia AI (Telegram / ${context.adminName})`,
        entityType: "Student",
        entityId: student.id,
        description: `[Hnia AI Telegram] Suppression définitive élève : ${studentFullName} (Classe: ${studentClassName}, ID: ${student.id})`,
        schoolId: context.schoolId,
      },
    });
  });

  invalidateTenantTags(context.schoolId, "students", "classes", "dashboard", "finance", "attendance", "exams");

  return {
    success: true,
    message: `🗑️ <b>Élève Supprimé Définitivement</b>
━━━━━━━━━━━━━━━━━━━━━━
👤 <b>Élève :</b> <b>${studentFullName}</b>
🏫 <b>Classe :</b> <code>${studentClassName}</code>
🆔 <b>Identifiant :</b> <code>${student.id}</code>

<blockquote>💡 <b>Hnia :</b> L'élève ainsi que son historique associé (notes, présences, paiements) ont été retirés de la base de données de l'école.</blockquote>`,
    summary: `Suppression élève ${studentFullName}`,
    data: { studentId: student.id, studentFullName, className: studentClassName },
  };
}

/**
 * Tool: update_parent
 * Updates parent/guardian information (name, surname, phone, address, photo).
 */
export async function updateParentTool(
  args: {
    parentNameOrId: string;
    name?: string;
    surname?: string;
    phone?: string;
    address?: string;
    img?: string;
    targetName?: string;
    previousAddress?: string;
  },
  context: ToolContext
): Promise<WriteToolResult> {
  const parent = context.actionId
    ? await prisma.parent.findFirst({ where: { schoolId: context.schoolId, id: args.parentNameOrId } })
    : await resolveParentByName(context.schoolId, args.parentNameOrId);
  if (!parent) {
    return {
      success: false,
      message: `Parent / Tuteur "${args.parentNameOrId}" introuvable.`,
      summary: "Parent introuvable",
    };
  }

  const updateData: any = {};
  const changeDescriptions: string[] = [];

  if (args.name && args.name.trim() !== parent.name) {
    updateData.name = args.name.trim();
    changeDescriptions.push(`Prénom : <b>${args.name.trim()}</b>`);
  }

  if (args.surname && args.surname.trim() !== parent.surname) {
    updateData.surname = args.surname.trim();
    changeDescriptions.push(`Nom : <b>${args.surname.trim()}</b>`);
  }

  if (args.phone) {
    const cleanPhone = args.phone.replace(/[\s\-\+]/g, "").slice(-8);
    if (cleanPhone !== parent.phone) {
      updateData.phone = cleanPhone;
      changeDescriptions.push(`Téléphone : <code>${cleanPhone}</code>`);
    }
  }

  if (args.address && args.address.trim() !== parent.address) {
    updateData.address = args.address.trim();
    changeDescriptions.push(`Adresse : <code>${args.address.trim()}</code>`);
  }

  if (args.img !== undefined) {
    updateData.img = args.img || null;
    changeDescriptions.push(`Photo de profil mise à jour 🖼️`);
  }

  if (Object.keys(updateData).length === 0) {
    return {
      success: false,
      message: "Aucune modification spécifiée pour ce parent.",
      summary: "Aucune modification",
    };
  }

  await prisma.$transaction(async (tx) => {
    if (context.actionId && (!args.address || args.previousAddress !== parent.address ||
        args.targetName !== [parent.name, parent.surname].join(' ').trim() || Object.keys(updateData).some(k => k !== 'address')))
      throw new Error('Le parent a changé. Vérifiez les détails.');
    const updated = await tx.parent.updateMany({
      where: { id: parent.id, schoolId: context.schoolId, ...(context.actionId && {
        name: parent.name, surname: parent.surname, address: args.previousAddress,
      }) },
      data: updateData,
    });
    if (updated.count !== 1) throw new Error('Le parent a changé. Vérifiez les détails.');

    await tx.auditLog.create({
      data: {
        action: "UPDATE",
        performedBy: context.actionId ? 'Hnia ACT-' + context.actionId : `Hnia AI (Telegram / ${context.adminName})`,
        entityType: "Parent",
        entityId: parent.id,
        description: `[Hnia] Mise à jour parent ${parent.name} ${parent.surname} : ${changeDescriptions.join(", ")}`,
        schoolId: context.schoolId,
      },
    });
  });

  invalidateTenantTags(context.schoolId, "parents", "students", "dashboard");

  return {
    success: true,
    message: `👨‍👩‍👧 <b>Fiche Parent Mise à Jour</b>
━━━━━━━━━━━━━━━━━━━━━━
👤 <b>Parent :</b> <b>${parent.name} ${parent.surname}</b>
• ${changeDescriptions.join("\n• ")}

<blockquote>💡 <b>Hnia :</b> Les coordonnées du parent ont été mises à jour avec succès.</blockquote>`,
    summary: `Mise à jour parent ${parent.name} ${parent.surname}`,
    data: { parentId: parent.id, updates: updateData },
  };
}

/**
 * Tool: delete_parent
 * Safely deletes a parent/guardian from the school, unlinking any enrolled children so student records remain preserved.
 */
export async function deleteParentTool(
  args: {
    parentNameOrId: string;
  },
  context: ToolContext
): Promise<WriteToolResult> {
  const parent = await resolveParentByName(context.schoolId, args.parentNameOrId);
  if (!parent) {
    return {
      success: false,
      message: `Parent / Tuteur "${args.parentNameOrId}" introuvable.`,
      summary: "Parent introuvable",
    };
  }

  const parentFullName = `${parent.name} ${parent.surname}`;

  const childrenCount = await prisma.student.count({
    where: { schoolId: context.schoolId, parentId: parent.id },
  });

  await prisma.$transaction(async (tx) => {
    // 1. Safely unlink enrolled children (preserve student accounts)
    await tx.student.updateMany({
      where: { parentId: parent.id },
      data: { parentId: null },
    });

    // 2. Delete notifications sent to this parent
    await tx.notification.deleteMany({
      where: { parentId: parent.id },
    });

    // 3. Delete parent record
    await tx.parent.delete({
      where: { id: parent.id },
    });

    // 4. Audit log
    await tx.auditLog.create({
      data: {
        action: "DELETE",
        performedBy: `Hnia AI (Telegram / ${context.adminName})`,
        entityType: "Parent",
        entityId: parent.id,
        description: `[Hnia AI Telegram] Suppression parent ${parentFullName} (Tél: ${parent.phone}, ID: ${parent.id}, ${childrenCount} enfants détachés)`,
        schoolId: context.schoolId,
      },
    });
  });

  invalidateTenantTags(context.schoolId, "parents", "students", "dashboard");

  return {
    success: true,
    message: `🗑️ <b>Parent Supprimé Définitivement</b>
━━━━━━━━━━━━━━━━━━━━━━
👤 <b>Parent :</b> <b>${parentFullName}</b>
📞 <b>Téléphone :</b> <code>${parent.phone}</code>
👶 <b>Enfants détachés :</b> <code>${childrenCount} élève(s)</code>

<blockquote>💡 <b>Hnia :</b> La fiche parent a été supprimée. Les dossiers scolaires de ses enfants ont été préservés (ils apparaissent désormais comme "sans tuteur").</blockquote>`,
    summary: `Suppression parent ${parentFullName}`,
    data: { parentId: parent.id, parentFullName, childrenCount },
  };
}

/**
 * Tool: update_person_photo
 * Unified tool to assign or update the profile picture / avatar of any person in the school
 * (Student, Teacher, Staff, or Parent).
 */
export async function updatePersonPhotoTool(
  args: {
    personType: "student" | "teacher" | "staff" | "parent";
    nameOrId: string;
    photoUrl: string;
    className?: string;
  },
  context: ToolContext
): Promise<WriteToolResult> {
  const pType = args.personType.toLowerCase();
  const photo = args.photoUrl.trim();

  let resolvedId: string | null = null;
  let resolvedName = "";
  let entityType = "";

  if (pType === "student") {
    const student = await resolveStudentByName(context.schoolId, args.nameOrId, args.className);
    if (!student) {
      return { success: false, message: `Élève "${args.nameOrId}" introuvable.`, summary: "Élève introuvable" };
    }
    resolvedId = student.id;
    resolvedName = `${student.name} ${student.surname}`;
    entityType = "Student";

    await prisma.$transaction(async (tx) => {
      await tx.student.update({ where: { id: student.id }, data: { img: photo } });
      await tx.auditLog.create({
        data: {
          action: "UPDATE_PHOTO",
          performedBy: `Hnia AI (Telegram / ${context.adminName})`,
          entityType: "Student",
          entityId: student.id,
          description: `[Hnia AI Telegram] Mise à jour photo de profil élève : ${resolvedName}`,
          schoolId: context.schoolId,
        },
      });
    });
    invalidateTenantTags(context.schoolId, "students", "dashboard");
  } else if (pType === "teacher") {
    const teacher = await resolveTeacherByName(context.schoolId, args.nameOrId);
    if (!teacher) {
      return { success: false, message: `Enseignant "${args.nameOrId}" introuvable.`, summary: "Enseignant introuvable" };
    }
    resolvedId = teacher.id;
    resolvedName = `${teacher.name} ${teacher.surname}`;
    entityType = "Teacher";

    await prisma.$transaction(async (tx) => {
      await tx.teacher.update({ where: { id: teacher.id }, data: { img: photo } });
      await tx.auditLog.create({
        data: {
          action: "UPDATE_PHOTO",
          performedBy: `Hnia AI (Telegram / ${context.adminName})`,
          entityType: "Teacher",
          entityId: teacher.id,
          description: `[Hnia AI Telegram] Mise à jour photo de profil enseignant : ${resolvedName}`,
          schoolId: context.schoolId,
        },
      });
    });
    invalidateTenantTags(context.schoolId, "teachers", "dashboard");
  } else if (pType === "staff") {
    const staff = await resolveStaffByName(context.schoolId, args.nameOrId);
    if (!staff) {
      return { success: false, message: `Membre du personnel "${args.nameOrId}" introuvable.`, summary: "Personnel introuvable" };
    }
    resolvedId = staff.id;
    resolvedName = `${staff.name} ${staff.surname}`;
    entityType = "Staff";

    await prisma.$transaction(async (tx) => {
      await tx.staff.update({ where: { id: staff.id }, data: { img: photo } });
      await tx.auditLog.create({
        data: {
          action: "UPDATE_PHOTO",
          performedBy: `Hnia AI (Telegram / ${context.adminName})`,
          entityType: "Staff",
          entityId: staff.id,
          description: `[Hnia AI Telegram] Mise à jour photo de profil personnel : ${resolvedName}`,
          schoolId: context.schoolId,
        },
      });
    });
    invalidateTenantTags(context.schoolId, "staff", "dashboard");
  } else if (pType === "parent") {
    const parent = await resolveParentByName(context.schoolId, args.nameOrId);
    if (!parent) {
      return { success: false, message: `Parent "${args.nameOrId}" introuvable.`, summary: "Parent introuvable" };
    }
    resolvedId = parent.id;
    resolvedName = `${parent.name} ${parent.surname}`;
    entityType = "Parent";

    await prisma.$transaction(async (tx) => {
      await tx.parent.update({ where: { id: parent.id }, data: { img: photo } });
      await tx.auditLog.create({
        data: {
          action: "UPDATE_PHOTO",
          performedBy: `Hnia AI (Telegram / ${context.adminName})`,
          entityType: "Parent",
          entityId: parent.id,
          description: `[Hnia AI Telegram] Mise à jour photo de profil parent : ${resolvedName}`,
          schoolId: context.schoolId,
        },
      });
    });
    invalidateTenantTags(context.schoolId, "parents", "dashboard");
  } else {
    return {
      success: false,
      message: `Type de personne "${args.personType}" non reconnu (valeurs acceptées : student, teacher, staff, parent).`,
      summary: "Type invalide",
    };
  }

  const roleEmoji = pType === "student" ? "🎒" : pType === "teacher" ? "👨‍🏫" : pType === "staff" ? "💼" : "👨‍👩‍👧";

  return {
    success: true,
    message: `${roleEmoji} <b>Photo de Profil Enregistrée</b>
━━━━━━━━━━━━━━━━━━━━━━
👤 <b>Personne :</b> <b>${resolvedName}</b> (<i>${entityType}</i>)
🖼️ <b>Statut :</b> <code>Photo officielle actualisée</code>

<blockquote>💡 <b>Hnia :</b> La photo de profil a été rattachée et est désormais visible dans la fiche et sur l'application mobile.</blockquote>`,
    summary: `Photo profil actualisée pour ${resolvedName}`,
    data: { personType: entityType, personId: resolvedId, photoUrl: photo },
  };
}

/**
 * Tool: update_class
 * Modifies an existing class (name, capacity, supervisor teacher, level).
 */
export async function updateClassTool(
  args: {
    className: string;
    newName?: string;
    capacity?: number;
    supervisorNameOrId?: string;
    levelNumber?: number;
  },
  context: ToolContext
): Promise<WriteToolResult> {
  const className = (args.className || "").trim();
  const targetClass = await resolveClassByName(context.schoolId, className);

  if (!targetClass) {
    return {
      success: false,
      message: `La classe "${className}" n'existe pas dans l'école.`,
      summary: `Classe "${className}" introuvable`,
    };
  }

  const updates: any = {};
  const changesSummary: string[] = [];

  // 1. Rename class
  if (args.newName && args.newName.trim() !== targetClass.name) {
    const newName = args.newName.trim();
    const existing = await prisma.class.findFirst({
      where: { schoolId: context.schoolId, name: newName, NOT: { id: targetClass.id } },
    });
    if (existing) {
      return {
        success: false,
        message: `Une classe nommée "${newName}" existe déjà dans l'école.`,
        summary: `Nom de classe en doublon : ${newName}`,
      };
    }
    updates.name = newName;
    changesSummary.push(`Nom : <b>${targetClass.name}</b> ➔ <b>${newName}</b>`);
  }

  // 2. Capacity
  if (args.capacity !== undefined && args.capacity > 0 && args.capacity !== targetClass.capacity) {
    updates.capacity = Number(args.capacity);
    changesSummary.push(`Capacité : <b>${targetClass.capacity}</b> ➔ <b>${args.capacity}</b> élèves`);
  }

  // 3. Supervisor / Titulaire
  if (args.supervisorNameOrId !== undefined) {
    const supQuery = args.supervisorNameOrId.trim();
    if (!supQuery || /^(aucun|none|null|supprimer|retirer|sans)$/i.test(supQuery)) {
      if (targetClass.supervisorId) {
        updates.supervisorId = null;
        changesSummary.push(`Professeur principal retiré`);
      }
    } else {
      const teacher = await resolveTeacherByName(context.schoolId, supQuery);
      if (!teacher) {
        return {
          success: false,
          message: `Professeur "${supQuery}" introuvable pour la supervision de la classe.`,
          summary: `Enseignant introuvable : ${supQuery}`,
        };
      }
      updates.supervisorId = teacher.id;
      changesSummary.push(`Professeur principal : <b>${teacher.name} ${teacher.surname}</b>`);
    }
  }

  // 4. Level
  if (args.levelNumber !== undefined && args.levelNumber > 0) {
    let level = await prisma.level.findFirst({
      where: { schoolId: context.schoolId, level: args.levelNumber },
    });
    if (!level) {
      level = await prisma.level.create({
        data: {
          level: args.levelNumber,
          tuitionFee: 450,
          schoolId: context.schoolId,
        },
      });
    }
    if (level.id !== targetClass.levelId) {
      updates.levelId = level.id;
      changesSummary.push(`Niveau : <b>${args.levelNumber}</b>`);
    }
  }

  if (Object.keys(updates).length === 0) {
    return {
      success: true,
      message: `Aucune modification requise pour la classe <b>${targetClass.name}</b> (les valeurs fournies sont identiques aux données actuelles).`,
      summary: `Aucune modification pour ${targetClass.name}`,
    };
  }

  const updated = await prisma.$transaction(async (tx) => {
    const cls = await tx.class.update({
      where: { id: targetClass.id },
      data: updates,
      include: {
        supervisor: true,
        level: true,
      },
    });

    await tx.auditLog.create({
      data: {
        action: "UPDATE",
        performedBy: `Hnia AI (Telegram / ${context.adminName})`,
        entityType: "Class",
        entityId: cls.id.toString(),
        description: `[Hnia AI Telegram] Mise à jour classe ${targetClass.name} : ${changesSummary.join(", ")}`,
        schoolId: context.schoolId,
      },
    });

    return cls;
  });

  invalidateTenantTags(context.schoolId, "classes", "students", "institution", "dashboard");

  return {
    success: true,
    message: `✅ <b>Classe ${updated.name} mise à jour avec succès :</b>\n` +
      changesSummary.map((c) => `• ${c}`).join("\n"),
    summary: `Mise à jour de la classe ${updated.name}`,
    data: { classId: updated.id, name: updated.name },
  };
}

/**
 * Tool: assign_teacher_to_class
 * Assigns a teacher to a class as supervisor (titulaire) or subject teacher (through lessons).
 */
export async function assignTeacherToClassTool(
  args: {
    teacherNameOrId: string;
    className: string;
    role?: "supervisor" | "subject_teacher";
    subjectName?: string;
  },
  context: ToolContext
): Promise<WriteToolResult> {
  const teacher = await resolveTeacherByName(context.schoolId, args.teacherNameOrId);
  if (!teacher) {
    return {
      success: false,
      message: `Enseignant "${args.teacherNameOrId}" introuvable.`,
      summary: "Enseignant introuvable",
    };
  }

  const targetClass = await resolveClassByName(context.schoolId, args.className);
  if (!targetClass) {
    return {
      success: false,
      message: `Classe "${args.className}" introuvable.`,
      summary: "Classe introuvable",
    };
  }

  const teacherFullName = `${teacher.name} ${teacher.surname}`;
  const isSupervisorRole =
    args.role === "supervisor" ||
    (!args.subjectName && args.role !== "subject_teacher");

  if (isSupervisorRole && !args.subjectName) {
    // Set as class supervisor
    await prisma.$transaction(async (tx) => {
      await tx.class.update({
        where: { id: targetClass.id },
        data: { supervisorId: teacher.id },
      });

      await tx.auditLog.create({
        data: {
          action: "UPDATE",
          performedBy: `Hnia AI (Telegram / ${context.adminName})`,
          entityType: "Class",
          entityId: targetClass.id.toString(),
          description: `[Hnia AI Telegram] Affectation titulaire/superviseur : ${teacherFullName} pour la classe ${targetClass.name}`,
          schoolId: context.schoolId,
        },
      });
    });

    invalidateTenantTags(context.schoolId, "classes", "teachers", "dashboard");

    return {
      success: true,
      message: `✅ <b>${teacherFullName}</b> a été nommé(e) <b>professeur principal / titulaire</b> de la classe <b>${targetClass.name}</b>.`,
      summary: `${teacherFullName} ➔ Titulaire de ${targetClass.name}`,
    };
  }

  // Assign as subject teacher
  if (!args.subjectName) {
    return {
      success: false,
      message: `Veuillez spécifier la matière enseignée par ${teacherFullName} pour la classe ${targetClass.name} (ex: Mathématiques, Français, etc.).`,
      summary: "Matière non spécifiée",
    };
  }

  const subject = await resolveSubjectByName(context.schoolId, args.subjectName);
  if (!subject) {
    return {
      success: false,
      message: `Matière "${args.subjectName}" introuvable dans l'école.`,
      summary: "Matière introuvable",
    };
  }

  await prisma.$transaction(async (tx) => {
    // Connect teacher to subject relation if not already connected
    await tx.subject.update({
      where: { id: subject.id },
      data: {
        teachers: {
          connect: { id: teacher.id },
        },
      },
    });

    // Check if an active lesson exists for this class & subject
    const existingLesson = await tx.lesson.findFirst({
      where: {
        classId: targetClass.id,
        subjectId: subject.id,
        schoolId: context.schoolId,
      },
    });

    if (existingLesson) {
      await tx.lesson.update({
        where: { id: existingLesson.id },
        data: { teacherId: teacher.id },
      });
    } else {
      // Create baseline lesson for this subject in the class
      const now = new Date();
      const startTime = new Date(now);
      startTime.setHours(8, 0, 0, 0);
      const endTime = new Date(now);
      endTime.setHours(10, 0, 0, 0);

      await tx.lesson.create({
        data: {
          name: `${subject.name} - ${targetClass.name}`,
          day: "MONDAY",
          startTime,
          endTime,
          subjectId: subject.id,
          classId: targetClass.id,
          teacherId: teacher.id,
          schoolId: context.schoolId,
        },
      });
    }

    if (args.role === "supervisor") {
      await tx.class.update({
        where: { id: targetClass.id },
        data: { supervisorId: teacher.id },
      });
    }

    await tx.auditLog.create({
      data: {
        action: "UPDATE",
        performedBy: `Hnia AI (Telegram / ${context.adminName})`,
        entityType: "Class",
        entityId: targetClass.id.toString(),
        description: `[Hnia AI Telegram] Affectation prof matière : ${teacherFullName} en ${subject.name} pour la classe ${targetClass.name}`,
        schoolId: context.schoolId,
      },
    });
  });

  invalidateTenantTags(context.schoolId, "classes", "teachers", "subjects", "dashboard");

  return {
    success: true,
    message: `✅ <b>${teacherFullName}</b> a été affecté(e) comme professeur de <b>${subject.name}</b> pour la classe <b>${targetClass.name}</b>.`,
    summary: `${teacherFullName} ➔ ${subject.name} (${targetClass.name})`,
  };
}

/**
 * Tool: remove_teacher_from_class
 * Removes a teacher from a class (as supervisor or from teaching lessons in that class).
 */
export async function removeTeacherFromClassTool(
  args: {
    teacherNameOrId: string;
    className: string;
    subjectName?: string;
  },
  context: ToolContext
): Promise<WriteToolResult> {
  const teacher = await resolveTeacherByName(context.schoolId, args.teacherNameOrId);
  if (!teacher) {
    return {
      success: false,
      message: `Enseignant "${args.teacherNameOrId}" introuvable.`,
      summary: "Enseignant introuvable",
    };
  }

  const targetClass = await resolveClassByName(context.schoolId, args.className);
  if (!targetClass) {
    return {
      success: false,
      message: `Classe "${args.className}" introuvable.`,
      summary: "Classe introuvable",
    };
  }

  const teacherFullName = `${teacher.name} ${teacher.surname}`;
  const actionsTaken: string[] = [];

  await prisma.$transaction(async (tx) => {
    // 1. If teacher is supervisor, remove supervision
    if (targetClass.supervisorId === teacher.id && (!args.subjectName || /^(principal|titulaire|superviseur)$/i.test(args.subjectName))) {
      await tx.class.update({
        where: { id: targetClass.id },
        data: { supervisorId: null },
      });
      actionsTaken.push(`Retiré de la fonction de professeur principal / titulaire`);
    }

    // 2. If subjectName specified or general removal, update/remove lessons
    let subjectId: number | undefined;
    if (args.subjectName && !/^(principal|titulaire|superviseur)$/i.test(args.subjectName)) {
      const subject = await resolveSubjectByName(context.schoolId, args.subjectName);
      if (subject) subjectId = subject.id;
    }

    const lessonsQuery: any = {
      classId: targetClass.id,
      teacherId: teacher.id,
      schoolId: context.schoolId,
    };
    if (subjectId) {
      lessonsQuery.subjectId = subjectId;
    }

    const matchedLessons = await tx.lesson.findMany({ where: lessonsQuery, include: { subject: true } });
    if (matchedLessons.length > 0) {
      await tx.lesson.deleteMany({ where: { id: { in: matchedLessons.map((l) => l.id) } } });
      const subjNames = Array.from(new Set(matchedLessons.map((l) => l.subject.name))).join(", ");
      actionsTaken.push(`Séances de cours retirées (${subjNames})`);
    }

    if (actionsTaken.length > 0) {
      await tx.auditLog.create({
        data: {
          action: "DELETE",
          performedBy: `Hnia AI (Telegram / ${context.adminName})`,
          entityType: "Class",
          entityId: targetClass.id.toString(),
          description: `[Hnia AI Telegram] Retrait enseignant ${teacherFullName} de la classe ${targetClass.name} : ${actionsTaken.join(", ")}`,
          schoolId: context.schoolId,
        },
      });
    }
  });

  if (actionsTaken.length === 0) {
    return {
      success: true,
      message: `L'enseignant <b>${teacherFullName}</b> n'est actuellement ni titulaire ni affecté à une matière dans la classe <b>${targetClass.name}</b>.`,
      summary: `Aucune affectation trouvée pour ${teacherFullName} en ${targetClass.name}`,
    };
  }

  invalidateTenantTags(context.schoolId, "classes", "teachers", "subjects", "dashboard");

  return {
    success: true,
    message: `✅ <b>${teacherFullName}</b> a été retiré(e) de la classe <b>${targetClass.name}</b> :\n` +
      actionsTaken.map((a) => `• ${a}`).join("\n"),
    summary: `Retrait de ${teacherFullName} de ${targetClass.name}`,
  };
}


