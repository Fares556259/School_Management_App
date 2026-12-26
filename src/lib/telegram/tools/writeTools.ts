import { parseExpenseAmount } from '@/lib/expenseAmount';
import { schoolDate, schoolDayRange } from '@/lib/agent/dataAccuracy';
import prisma from "@/lib/prisma";
import type { Prisma } from "@prisma/client";
import { getHalfBoundaryMonths } from '@/lib/serverTuition';
import { studentTuitionForMonth } from '@/lib/tuitionPolicy';
import { MONTHS, formatMonthFrench } from "@/lib/dateUtils";
import { invalidateTenantTags } from "@/lib/cache";
import { createAnnouncementNotifications } from "@/lib/notifications";
import { ToolContext } from "./readTools";
import { resolveStudentByName, resolveParentByName } from "./entityResolvers";

export interface WriteToolResult {
  success: boolean;
  message: string;
  summary: string;
  data?: any;
  needsClarification?: boolean;
}

/**
 * Helper: Calculates the multi-month cascading tuition allocation for a student.
 * Identical to the web application's receiveMultipleStudentPayments logic.
 */
export async function calculateStudentPaymentAllocation(
  studentId: string,
  amount: number,
  schoolId: string,
  startMonth?: number,
  startYear?: number,
  db: Prisma.TransactionClient = prisma,
) {
  const student = await db.student.findFirst({
    where: { id: studentId, schoolId },
    include: { level: true, class: true },
  });
  if (!student) return null;

  const { getSchoolYearMonths } = await import("@/lib/dateUtils");
  const tuitionFee = student.customTuition ?? student.level?.tuitionFee ?? 450;
  const halfBoundaryMonths = await getHalfBoundaryMonths(schoolId, db);
  const schoolYearMonths = getSchoolYearMonths();

  // Fetch existing payments for the student
  const existingPayments = await db.payment.findMany({
    where: {
      studentId: student.id,
      schoolId,
      userType: "STUDENT",
    },
  });

  // Determine starting month index
  let currentIdx = 0;
  if (startMonth && startYear) {
    const targetKey = `${MONTHS[startMonth - 1]} ${startYear}`;
    const foundIdx = schoolYearMonths.indexOf(targetKey);
    if (foundIdx !== -1) {
      currentIdx = foundIdx;
    }
  } else {
    // Find earliest unpaid or partially paid month in academic year
    const earliestIdx = schoolYearMonths.findIndex((mKey) => {
      const [mName, yStr] = mKey.split(" ");
      const mIdx = MONTHS.indexOf(mName) + 1;
      const yVal = parseInt(yStr);
      const payment = existingPayments.find((p) => p.month === mIdx && p.year === yVal);
      const paid = payment && ['PAID', 'PARTIAL'].includes(payment.status) ? payment.amount : 0;
      return paid < studentTuitionForMonth(student, mIdx, yVal, halfBoundaryMonths);
    });
    if (earliestIdx !== -1) {
      currentIdx = earliestIdx;
    }
  }

  let moneyToDistribute = amount;
  const paymentsToProcess: Array<{
    monthYear: string;
    month: number;
    year: number;
    amount: number;
    isPartial: boolean;
    gap: number;
    status: "PAID" | "PARTIAL";
    previousAmount: number;
    newMoneyCollected: number;
    isRecovery: boolean;
  }> = [];

  while (moneyToDistribute > 0 && currentIdx >= 0 && currentIdx < schoolYearMonths.length) {
    const mKey = schoolYearMonths[currentIdx];
    const [mName, yStr] = mKey.split(" ");
    const monthIdx = MONTHS.indexOf(mName) + 1;
    const yearVal = parseInt(yStr);

    const existing = existingPayments.find((p) => p.month === monthIdx && p.year === yearVal);
    const alreadyPaid = existing && ['PAID', 'PARTIAL'].includes(existing.status) ? existing.amount : 0;
    const monthlyFee = studentTuitionForMonth(student, monthIdx, yearVal, halfBoundaryMonths);
    const remainingForMonth = Math.max(0, monthlyFee - alreadyPaid);

    // If already fully paid, skip to next month
    if (remainingForMonth === 0) {
      currentIdx++;
      continue;
    }

    if (moneyToDistribute >= remainingForMonth) {
      const allocated = remainingForMonth;
      paymentsToProcess.push({
        monthYear: mKey,
        month: monthIdx,
        year: yearVal,
        amount: alreadyPaid + allocated,
        isPartial: false,
        gap: 0,
        status: "PAID",
        previousAmount: alreadyPaid,
        newMoneyCollected: allocated,
        isRecovery: alreadyPaid > 0,
      });
      moneyToDistribute -= allocated;
    } else {
      const allocated = moneyToDistribute;
      const newTotal = alreadyPaid + allocated;
      const newGap = monthlyFee - newTotal;
      paymentsToProcess.push({
        monthYear: mKey,
        month: monthIdx,
        year: yearVal,
        amount: newTotal,
        isPartial: true,
        gap: newGap,
        status: "PARTIAL",
        previousAmount: alreadyPaid,
        newMoneyCollected: allocated,
        isRecovery: alreadyPaid > 0,
      });
      moneyToDistribute = 0;
    }
    currentIdx++;
  }

  return {
    student,
    tuitionFee,
    paymentsToProcess,
    unallocatedAmount: moneyToDistribute,
  };
}

/**
 * Tool: record_payment
 * Records a tuition payment with multi-month cascading allocation and partial recovery.
 */
export async function recordPaymentTool(
  args: {
    studentNameOrId: string;
    amount: number;
    className?: string;
    month?: number;
    year?: number;
  },
  context: ToolContext
): Promise<WriteToolResult> {
  // 1. Locate the student
  const student = await resolveStudentByName(context.schoolId, args.studentNameOrId, args.className);
  if (!student) {
    return {
      success: false,
      message: `Aucun élève trouvé avec le nom "${args.studentNameOrId}". Veuillez vérifier l'orthographe.`,
      summary: `Élève non trouvé: ${args.studentNameOrId}`,
    };
  }

  const studentFullName = `${student.name} ${student.surname}`;

  const now = new Date();
  const targetMonth = args.month || now.getMonth() + 1;
  const targetYear = args.year || now.getFullYear();

  // 2. Compute the cascading multi-month allocation starting from targetMonth
  const allocation = await calculateStudentPaymentAllocation(
    student.id,
    args.amount,
    context.schoolId,
    targetMonth,
    targetYear
  );

  if (!allocation || allocation.paymentsToProcess.length === 0) {
    return {
      success: false,
      message: `Tous les frais de scolarité pour **${studentFullName}** semblent déjà soldés pour cette année scolaire.`,
      summary: `Paiement non requis`,
    };
  }

  const { paymentsToProcess, tuitionFee } = allocation;
  if (allocation.unallocatedAmount > 0.001) return { success: false, message: 'Le montant dépasse le solde de cette année scolaire. Vérifiez le montant avant de préparer un nouveau paiement.', summary: 'Montant supérieur au solde scolaire' };
  const upsertedPayments: any[] = [];
  let totalNewMoneyCollected = 0;

  // 3. Database transaction matching receiveMultipleStudentPayments
  await prisma.$transaction(
    async (tx) => {
      for (const pmt of paymentsToProcess) {
        totalNewMoneyCollected += pmt.newMoneyCollected;

        const p = await tx.payment.upsert({
          where: {
            studentId_month_year: {
              studentId: student.id,
              month: pmt.month,
              year: pmt.year,
            },
          },
          update: {
            status: pmt.status,
            paidAt: new Date(),
            amount: pmt.amount,
            deferredAmount: pmt.isPartial ? pmt.gap : 0,
          },
          create: {
            studentId: student.id,
            amount: pmt.amount,
            deferredAmount: pmt.isPartial ? pmt.gap : 0,
            month: pmt.month,
            year: pmt.year,
            status: pmt.status,
            userType: "STUDENT",
            paidAt: new Date(),
            schoolId: context.schoolId,
          },
        });

        upsertedPayments.push(p);

        // Delete deferred revenue gap expense if previously partial and now paid
        if (!pmt.isPartial && pmt.previousAmount > 0) {
          await tx.expense.deleteMany({
            where: {
              category: "Deferred Revenue Gap",
              title: { contains: `${studentFullName} (${pmt.monthYear})` },
              schoolId: context.schoolId,
            },
          });
        }
      }

      // Record income entry
      if (totalNewMoneyCollected > 0 && upsertedPayments.length > 0) {
        let suffix = "";
        const isRecovery = paymentsToProcess.some((p) => p.isRecovery);
        if (paymentsToProcess.length > 1) {
          suffix = " - Combined";
        } else if (paymentsToProcess[0].isPartial) {
          suffix = " - Partial";
        } else if (isRecovery) {
          suffix = " - Recovery";
        }
        const titleRef = paymentsToProcess[0].monthYear + suffix;
        const bulkCategory = isRecovery ? "Recovery" : paymentsToProcess[0].isPartial ? "Partial" : "Tuition";

        await tx.income.create({
          data: {
            title: `Tuition: ${studentFullName} (${titleRef})`,
            amount: totalNewMoneyCollected,
            date: new Date(),
            category: bulkCategory,
            referenceType: "StudentPayment",
            referenceId: upsertedPayments[0].id.toString(),
            schoolId: context.schoolId,
          },
        });
      }

      // Record audit log
      await tx.auditLog.create({
        data: {
          action: "RECORD_PAYMENT",
          performedBy: `Hnia AI (Telegram / ${context.adminName})`,
          entityType: "Payment",
          entityId: upsertedPayments[0]?.id.toString() || student.id,
          amount: totalNewMoneyCollected,
          description: `[Hnia AI Telegram] Répartition scolarité multi-mois pour ${studentFullName}: ${args.amount} DT (${paymentsToProcess.length} mois)`,
          schoolId: context.schoolId,
        },
      });
    },
    { timeout: 15000 }
  );

  // 4. Invalidate tenant cache tags
  try {
    invalidateTenantTags(context.schoolId, "students", "finance", "dashboard", "incomes");
  } catch (err) {
    console.warn("[recordPaymentTool] Cache invalidation warning:", err);
  }

  // 5. Build rich compact mobile response
  const breakdownLines = paymentsToProcess.map((p) => {
    const frMonthYear = formatMonthFrench(p.monthYear);
    const statusBadge = p.isPartial
      ? `⚠️ <code>PARTIEL</code> (Reçu <code>${p.amount} DT</code> • Reste <code>${p.gap} DT</code>)`
      : `✅ <code>SOLDÉ</code> (<code>${p.amount} DT</code>)`;
    return `• <b>${frMonthYear}</b> : ${statusBadge}`;
  });

  const targetMonthLabel = formatMonthFrench(`${MONTHS[targetMonth - 1]} ${targetYear}`);
  const message = `✅ <b>Paiement Enregistré</b>
━━━━━━━━━━━━━━━━━━━━━━
👤 <b>${studentFullName}</b> • Classe <code>${student.class?.name || "Sans classe"}</code>
📅 <b>Mois concerné :</b> <code>${targetMonthLabel}</code>
💰 Reçu : <code>${args.amount} DT</code> (Tarif : <code>${tuitionFee} DT/m</code>)

📋 <b>Ventilation :</b>
${breakdownLines.join("\n")}`;

  return {
    success: true,
    message,
    summary: `Paiement ${args.amount} DT réparti pour ${studentFullName} (${paymentsToProcess.length} mois)`,
    data: {
      studentName: studentFullName,
      studentId: student.id,
      paymentsCount: paymentsToProcess.length,
      affectedMonths: paymentsToProcess.map((p) => formatMonthFrench(p.monthYear)),
      payments: upsertedPayments,
      amount: args.amount,
      targetMonth,
      targetYear,
    },
  };
}

/**
 * Tool: add_expense
 * Records an operational expense.
 */
export async function addExpenseTool(
  args: {
    title: string;
    amount: number;
    category?: string;
    date?: string;
    img?: string;
  },
  context: ToolContext
): Promise<WriteToolResult> {
  const category = args.category?.trim() || "Général";
  const cleanAmount = parseExpenseAmount(args.amount);
  if (cleanAmount === null || !args.title?.trim() || args.title.length > 250 || category.length > 100)
    return { success: false, message: 'Intitulé, catégorie ou montant en DT invalide.', summary: 'Dépense invalide.' };
  const day = args.date ?? schoolDate();
  try { schoolDayRange(day); } catch {
    return { success: false, message: 'Date de dépense invalide.', summary: 'Date invalide.' };
  }
  const expenseDate = new Date(day + 'T00:00:00Z');

  const result = await prisma.$transaction(async (tx) => {
    const expense = await tx.expense.create({
      data: {
        title: args.title.trim(),
        amount: cleanAmount,
        category,
        date: expenseDate,
        img: args.img || null,
        schoolId: context.schoolId,
      },
    });

    await tx.auditLog.create({
      data: {
        action: "CREATE",
        performedBy: context.actionId ? 'Hnia ACT-' + context.actionId : `Hnia AI (Telegram / ${context.adminName})`,
        entityType: "Expense",
        entityId: expense.id.toString(),
        amount: cleanAmount,
        description: `[Hnia AI Telegram] Dépense ajoutée : ${args.title} (${cleanAmount} DT - ${category})`,
        schoolId: context.schoolId,
      },
    });

    return expense;
  });

  try {
    invalidateTenantTags(context.schoolId, "finance", "expenses", "dashboard");
  } catch (err) {
    console.warn("[addExpenseTool] Cache invalidation warning:", err);
  }

  const dateStr = expenseDate.toLocaleDateString("fr-FR", { timeZone: 'Africa/Tunis' });
  const imgStr = args.img ? "\n🖼️ <i>Reçu / justificatif joint</i>" : "";

  return {
    success: true,
    message: `✅ <b>Dépense Enregistrée</b>
━━━━━━━━━━━━━━━━━━━━━━
💰 Montant : <code>${cleanAmount} DT</code>
🏷️ Intitulé : <b>${args.title.trim()}</b>
📂 Catégorie : <code>${category}</code>
📅 Date : <code>${dateStr}</code>${imgStr}`,
    summary: `Dépense "${args.title}" (${cleanAmount} DT)`,
    data: { expenseId: result.id },
  };
}

export interface ParentChildAllocation {
  studentId: string;
  studentName: string;
  className: string;
  amount: number;
  totalDebt: number;
  remainingAfter: number;
  isFullyCleared: boolean;
}

/**
 * Calculates how a parent payment is divided between children with unpaid debts.
 */
export async function calculateParentPaymentDistribution(
  parentId: string,
  totalAmount: number,
  schoolId: string,
  targetMonth?: number,
  targetYear?: number,
  explicitDistribution?: Array<{ studentNameOrId: string; amount: number }>,
  db: Prisma.TransactionClient = prisma,
): Promise<{
  allocations: ParentChildAllocation[];
  unallocatedAmount: number;
  totalDebtAcrossChildren: number;
} | null> {
  const parent = await db.parent.findFirst({
    where: { id: parentId, schoolId },
    include: {
      students: {
        where: { schoolId },
        orderBy: { id: "asc" },
        include: { class: true, level: true },
      },
    },
  });

  if (!parent || !parent.students || parent.students.length === 0) return null;

  const now = new Date();
  const m = targetMonth || now.getMonth() + 1;
  const y = targetYear || now.getFullYear();

  // If explicit distribution is given by the user
  if (explicitDistribution && explicitDistribution.length > 0) {
    const allocations: ParentChildAllocation[] = [];
    let allocatedTotal = 0;
    for (const item of explicitDistribution) {
      const student = parent.students.find(
        (s) =>
          s.id === item.studentNameOrId ||
          s.name.toLowerCase().includes(item.studentNameOrId.toLowerCase()) ||
          s.surname.toLowerCase().includes(item.studentNameOrId.toLowerCase())
      );
      if (!student) continue;

      const testAlloc = await calculateStudentPaymentAllocation(student.id, 99999, schoolId, m, y, db);
      const studentDebt = testAlloc?.paymentsToProcess.reduce((sum, p) => sum + p.newMoneyCollected, 0) || 0;
      const amt = Number(item.amount) || 0;
      if (amt <= 0 || amt > studentDebt) return null;
      allocatedTotal += amt;

      allocations.push({
        studentId: student.id,
        studentName: `${student.name} ${student.surname}`,
        className: student.class?.name || "Sans classe",
        amount: amt,
        totalDebt: studentDebt,
        remainingAfter: Math.max(0, studentDebt - amt),
        isFullyCleared: amt >= studentDebt && studentDebt > 0,
      });
    }

    return {
      allocations,
      unallocatedAmount: Math.max(0, totalAmount - allocatedTotal),
      totalDebtAcrossChildren: allocations.reduce((s, a) => s + a.totalDebt, 0),
    };
  }

  // Automatic smart distribution:
  // 1. Calculate each child's outstanding debt
  const studentDebtList: Array<{
    student: any;
    debt: number;
  }> = [];

  let totalDebtAcrossChildren = 0;

  for (const s of parent.students) {
    const testAlloc = await calculateStudentPaymentAllocation(s.id, 99999, schoolId, m, y, db);
    const childDebt = testAlloc?.paymentsToProcess.reduce((sum, p) => sum + p.newMoneyCollected, 0) || 0;
    if (childDebt > 0) {
      studentDebtList.push({ student: s, debt: childDebt });
      totalDebtAcrossChildren += childDebt;
    }
  }

  // If no children have debts
  if (studentDebtList.length === 0) {
    return {
      allocations: [],
      unallocatedAmount: totalAmount,
      totalDebtAcrossChildren: 0,
    };
  }

  // Distribute totalAmount across unpaid children
  let moneyLeft = totalAmount;
  const allocations: ParentChildAllocation[] = [];

  for (const item of studentDebtList) {
    if (moneyLeft <= 0) break;
    const share = Math.min(item.debt, moneyLeft);
    moneyLeft -= share;

    allocations.push({
      studentId: item.student.id,
      studentName: `${item.student.name} ${item.student.surname}`,
      className: item.student.class?.name || "Sans classe",
      amount: share,
      totalDebt: item.debt,
      remainingAfter: Math.max(0, item.debt - share),
      isFullyCleared: share >= item.debt,
    });
  }

  return {
    allocations,
    unallocatedAmount: moneyLeft,
    totalDebtAcrossChildren,
  };
}

/**
 * Tool: record_parent_payment
 * Records a combined parent payment distributed across their children.
 */
export async function recordParentPaymentTool(
  args: {
    parentNameOrId: string;
    amount: number;
    month?: number;
    year?: number;
    distribution?: Array<{ studentNameOrId: string; amount: number }>;
  },
  context: ToolContext
): Promise<WriteToolResult> {
  const parent = context.actionId
    ? await prisma.parent.findFirst({ where: { id: args.parentNameOrId, schoolId: context.schoolId } })
    : await resolveParentByName(context.schoolId, args.parentNameOrId);
  if (!parent) {
    return {
      success: false,
      message: `Aucun parent trouvé avec le nom ou téléphone "${args.parentNameOrId}". Veuillez vérifier l'orthographe.`,
      summary: `Parent non trouvé: ${args.parentNameOrId}`,
    };
  }

  const now = new Date();
  const targetMonth = args.month || now.getMonth() + 1;
  const targetYear = args.year || now.getFullYear();

  if (!Number.isFinite(args.amount) || args.amount <= 0) {
    return { success: false, message: 'Montant invalide.', summary: 'Montant invalide' };
  }

  const processedStudents: string[] = [];

  const dist = await prisma.$transaction(
    async (tx) => {
      const children = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM "Student" WHERE "parentId" = ${parent.id} AND "schoolId" = ${context.schoolId}
        ORDER BY id FOR UPDATE
      `;
      if (!children.length) throw new Error('Aucun élève rattaché à ce parent.');
      const dist = await calculateParentPaymentDistribution(
        parent.id, args.amount, context.schoolId, targetMonth, targetYear, args.distribution, tx,
      );
      if (!dist?.allocations.length || dist.unallocatedAmount > 0.001 ||
          Math.abs(dist.allocations.reduce((total, row) => total + row.amount, 0) - args.amount) > 0.001) {
        throw new Error('Le montant ne correspond pas au solde familial.');
      }
      const locked = new Set(children.map(child => child.id));
      for (const alloc of dist.allocations) {
        if (!locked.has(alloc.studentId) || alloc.amount <= 0) throw new Error('Le bénéficiaire a changé.');

        const allocation = await calculateStudentPaymentAllocation(
          alloc.studentId,
          alloc.amount,
          context.schoolId,
          targetMonth,
          targetYear,
          tx,
        );

        if (!allocation?.paymentsToProcess.length || allocation.unallocatedAmount > 0.001) throw new Error('Le solde familial a changé.');

        const { paymentsToProcess } = allocation;
        const upsertedPayments: any[] = [];
        let totalNewMoneyCollected = 0;

        for (const pmt of paymentsToProcess) {
          totalNewMoneyCollected += pmt.newMoneyCollected;

          const p = await tx.payment.upsert({
            where: {
              studentId_month_year: {
                studentId: alloc.studentId,
                month: pmt.month,
                year: pmt.year,
              },
            },
            update: {
              status: pmt.status,
              paidAt: new Date(),
              amount: pmt.amount,
              deferredAmount: pmt.isPartial ? pmt.gap : 0,
            },
            create: {
              studentId: alloc.studentId,
              amount: pmt.amount,
              deferredAmount: pmt.isPartial ? pmt.gap : 0,
              month: pmt.month,
              year: pmt.year,
              status: pmt.status,
              userType: "STUDENT",
              paidAt: new Date(),
              schoolId: context.schoolId,
            },
          });

          upsertedPayments.push(p);

          if (!pmt.isPartial && pmt.previousAmount > 0) {
            await tx.expense.deleteMany({
              where: {
                category: "Deferred Revenue Gap",
                title: { contains: `${alloc.studentName} (${pmt.monthYear})` },
                schoolId: context.schoolId,
              },
            });
          }
        }

        if (totalNewMoneyCollected > 0 && upsertedPayments.length > 0) {
          let suffix = "";
          const isRecovery = paymentsToProcess.some((p) => p.isRecovery);
          if (paymentsToProcess.length > 1) {
            suffix = " - Combined";
          } else if (paymentsToProcess[0].isPartial) {
            suffix = " - Partial";
          } else if (isRecovery) {
            suffix = " - Recovery";
          }
          const titleRef = paymentsToProcess[0].monthYear + suffix;
          const bulkCategory = isRecovery ? "Recovery" : paymentsToProcess[0].isPartial ? "Partial" : "Tuition";

          await tx.income.create({
            data: {
              title: `Tuition: ${alloc.studentName} (${titleRef})`,
              amount: totalNewMoneyCollected,
              date: new Date(),
              category: bulkCategory,
              referenceType: "StudentPayment",
              referenceId: upsertedPayments[0].id.toString(),
              schoolId: context.schoolId,
            },
          });
        }

        await tx.auditLog.create({
          data: {
            action: "RECORD_PAYMENT",
            performedBy: `Hnia AI (Telegram / ${context.adminName})`,
            entityType: "Payment",
            entityId: upsertedPayments[0]?.id.toString() || alloc.studentId,
            amount: totalNewMoneyCollected,
            description: `[Hnia AI Telegram] Règlement parental (${parent.name} ${parent.surname}) pour ${alloc.studentName}: ${alloc.amount} DT`,
            schoolId: context.schoolId,
          },
        });

        processedStudents.push(alloc.studentName);
      }
      return dist;
    },
    { timeout: 20000 }
  );

  invalidateTenantTags(context.schoolId, "finance", "students", "parents", "dashboard");

  const detailLines = dist.allocations.map((a) => {
    const badge = a.isFullyCleared ? "✅ SOLDÉ" : `⏳ Reliquat : ${a.remainingAfter} DT`;
    return `• <b>${a.studentName}</b> (<code>${a.className}</code>) : <code>+${a.amount} DT</code> (${badge})`;
  });

  const targetMonthLabel = formatMonthFrench(`${MONTHS[targetMonth - 1]} ${targetYear}`);
  return {
    success: true,
    message: `💳 <b>Règlement Parental Enregistré avec Succès</b>
━━━━━━━━━━━━━━━━━━━━━━
👤 <b>Parent :</b> <b>${parent.name} ${parent.surname}</b>
📅 <b>Mois concerné :</b> <code>${targetMonthLabel}</code>
💰 <b>Total encaissé :</b> <code>${args.amount} DT</code>

📋 <b>Ventilation appliquée :</b>
${detailLines.join("\n")}

<blockquote>💡 <b>Hnia :</b> Les scolarités de ${targetMonthLabel} ont été mises à jour et les reçus de caisse générés.</blockquote>`,
    summary: `Règlement parental ${parent.name} (${args.amount} DT pour ${processedStudents.join(", ")})`,
    data: { parentId: parent.id, amount: args.amount, allocations: dist.allocations },
  };
}

export { postAnnouncementTool } from "./announcementTools";

