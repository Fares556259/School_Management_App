import prisma from "./prisma";
import { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { schoolDate, roundMoney } from "./agent/dataAccuracy";

export const CHARGE_KINDS = ["REGISTRATION", "TRANSPORT", "GARDE"] as const;
export const isCustomChargeKind = (kind: string) =>
  /^CUSTOM_[a-z0-9]{20,32}$/.test(kind);
export type ServiceKind = "TRANSPORT" | "GARDE";
export type BillingFrequency = "MONTHLY" | "YEARLY";
export function serviceFrequency(
  config: {
    transportFrequency: string;
    gardeFrequency: string;
    transportNextFrequency: string | null;
    gardeNextFrequency: string | null;
    transportFrequencyYear: string | null;
    gardeFrequencyYear: string | null;
  },
  kind: ServiceKind,
  academicYear: string,
): BillingFrequency {
  const current = (
    kind === "TRANSPORT" ? config.transportFrequency : config.gardeFrequency
  ) as BillingFrequency;
  const next = (
    kind === "TRANSPORT"
      ? config.transportNextFrequency
      : config.gardeNextFrequency
  ) as BillingFrequency | null;
  const setYear =
    kind === "TRANSPORT"
      ? config.transportFrequencyYear
      : config.gardeFrequencyYear;
  return next && setYear && academicYear > setYear ? next : current;
}
export function discountedServiceAmount(
  price: number,
  discountType: string | null,
  discountValue: number,
) {
  if (discountType === "PERCENT")
    return roundMoney(Math.max(0, price * (1 - discountValue / 100)));
  if (discountType === "FIXED")
    return roundMoney(Math.max(0, price - discountValue));
  return price;
}
export function validateMoney(value: unknown, allowZero = false): number {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < (allowZero ? 0 : 0.001) ||
    value > 1_000_000 ||
    Math.abs(value * 1000 - Math.round(value * 1000)) > 0.00001
  )
    throw new Error("Montant invalide (maximum 3 décimales).");
  return roundMoney(value);
}
export function chargeCalendar(
  config: {
    academicYear: string;
    halfBoundaryMonths?: boolean;
    yearStart?: Date;
  },
  now = new Date(),
) {
  const [year, month] = schoolDate(now).split("-").map(Number);
  const configured = Number(config.academicYear.match(/^(\d{4})/)?.[1] || 0);
  const startYear = Math.max(configured, month >= 9 ? year : year - 1);
  const academicYear = `${startYear}-${startYear + 1}`;
  const startDay = config.halfBoundaryMonths
    ? 15
    : Math.min(28, config.yearStart?.getUTCDate() || 1);
  const start = new Date(
    `${startYear}-09-${String(startDay).padStart(2, "0")}T00:00:00+01:00`,
  );
  const periods = [9, 10, 11, 12, 1, 2, 3, 4, 5, 6]
    .map((m) => ({ month: m, year: m >= 9 ? startYear : startYear + 1 }))
    .map(({ month, year }) => ({
      period: `${year}-${String(month).padStart(2, "0")}`,
      dueDate:
        month === 9
          ? start
          : new Date(
              `${year}-${String(month).padStart(2, "0")}-01T00:00:00+01:00`,
            ),
    }));
  return {
    academicYear,
    start,
    periods: periods.filter((p) => p.dueDate <= now),
  };
}

export function annualRegistrationPreview(config: {
  academicYear: string;
  yearStart: Date;
  halfBoundaryMonths: boolean;
  registrationFeeEnabled: boolean;
  registrationFee: number;
} | null, now = new Date()) {
  if (!config?.registrationFeeEnabled) return null;
  const { academicYear, start } = chargeCalendar(config, now);
  return { academicYear, amount: config.registrationFee, start, dueNow: now >= start };
}

/** Idempotent, school-scoped billing. Existing charges and receipts are immutable here. */
export async function ensureAnnualRegistration(
  schoolId: string,
  studentId: string,
  now = new Date(),
  db: Prisma.TransactionClient = prisma,
  reviewed?: ReturnType<typeof annualRegistrationPreview>,
) {
  const [config, student] = await Promise.all([
    db.institution.findUnique({ where: { schoolId } }),
    db.student.findFirst({
      where: { id: studentId, schoolId },
      select: { id: true, createdAt: true },
    }),
  ]);
  const calendar = annualRegistrationPreview(config, now);
  if (reviewed !== undefined && (calendar?.amount !== reviewed?.amount ||
      calendar?.academicYear !== reviewed?.academicYear || calendar?.dueNow !== reviewed?.dueNow ||
      calendar?.start.toISOString() !== reviewed?.start.toISOString())) {
    throw new Error("Frais d’inscription modifiés. Actualisez la page avant de créer l’élève.");
  }
  if (!calendar?.dueNow || !student) return;
  await db.studentCharge.createMany({
    data: [
      {
        schoolId,
        studentId,
        kind: "REGISTRATION",
        period: calendar.academicYear,
        academicYear: calendar.academicYear,
        amount: calendar.amount,
        dueDate:
          student.createdAt > calendar.start
            ? student.createdAt
            : calendar.start,
      },
    ],
    skipDuplicates: true,
  });
}

export async function syncStudentCharges(schoolId: string, now = new Date()) {
  const config = await prisma.institution.findUnique({ where: { schoolId } });
  if (!config) return { created: 0 };
  const calendar = chargeCalendar(config, now);
  if (now < calendar.start)
    return { created: 0, academicYear: calendar.academicYear };
  const [students, services, categories] = await Promise.all([
    config.registrationFeeEnabled
      ? prisma.student.findMany({
          where: { schoolId },
          select: { id: true, createdAt: true },
        })
      : Promise.resolve([]),
    prisma.studentServiceAssignment.findMany({
      where: { schoolId, active: true, student: { schoolId } },
    }),
    prisma.studentChargeCategory.findMany({
      where: { schoolId, active: true },
    }),
  ]);
  const categoryByKind = new Map(
    categories.map((category) => [category.kind, category]),
  );
  const rows: Prisma.StudentChargeCreateManyInput[] = students.map(
    (student) => ({
      schoolId,
      studentId: student.id,
      kind: "REGISTRATION",
      academicYear: calendar.academicYear,
      period: calendar.academicYear,
      amount: config.registrationFee,
      dueDate:
        student.createdAt > calendar.start ? student.createdAt : calendar.start,
    }),
  );
  for (const service of services) {
    const category = isCustomChargeKind(service.kind)
      ? categoryByKind.get(service.kind)
      : null;
    if (isCustomChargeKind(service.kind) && !category) continue;
    const frequency = category
      ? ((category.nextFrequency &&
        category.frequencyYear &&
        calendar.academicYear > category.frequencyYear
          ? category.nextFrequency
          : category.frequency) as BillingFrequency)
      : serviceFrequency(
          config,
          service.kind as ServiceKind,
          calendar.academicYear,
        );
    const amount = discountedServiceAmount(
      service.monthlyFee,
      service.discountType,
      service.discountValue,
    );
    if (frequency === "YEARLY") {
      const firstPeriod = calendar.periods.find(
        (period) => period.period >= service.startPeriod,
      );
      if (firstPeriod)
        rows.push({
          schoolId,
          studentId: service.studentId,
          kind: service.kind,
          academicYear: calendar.academicYear,
          period: calendar.academicYear,
          amount,
          dueDate: firstPeriod.dueDate,
        });
    } else
      for (const period of calendar.periods) {
        if (period.period >= service.startPeriod)
          rows.push({
            schoolId,
            studentId: service.studentId,
            kind: service.kind,
            academicYear: calendar.academicYear,
            period: period.period,
            amount,
            dueDate: period.dueDate,
          });
      }
  }
  if (!rows.length) return { created: 0, academicYear: calendar.academicYear };
  // Batches keep newly opened schools with thousands of students within DB parameter limits.
  let created = 0;
  for (let offset = 0; offset < rows.length; offset += 500)
    created += (
      await prisma.studentCharge.createMany({
        data: rows.slice(offset, offset + 500),
        skipDuplicates: true,
      })
    ).count;
  return { created, academicYear: calendar.academicYear };
}

export async function collectStudentCharge(input: {
  schoolId: string;
  adminId: string;
  chargeId: string;
  amount: number;
  idempotencyKey: string;
  paymentMethod?: string;
  paidOn?: string;
}) {
  const amount = validateMoney(input.amount);
  if (!/^[\w-]{16,128}$/.test(input.idempotencyKey))
    throw new Error("Identifiant de paiement invalide.");
  const paymentMethod = input.paymentMethod || "Espèces";
  if (!["Espèces", "Chèque", "Virement", "Carte"].includes(paymentMethod))
    throw new Error("Mode de règlement invalide.");
  const now = new Date();
  const today = schoolDate(now);
  const paidOn = input.paidOn || today;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(paidOn) || paidOn > today)
    throw new Error("Date de réception invalide ou future.");
  const paidAt = paidOn === today ? now : new Date(`${paidOn}T12:00:00+01:00`);
  if (Number.isNaN(paidAt.getTime()) || schoolDate(paidAt) !== paidOn)
    throw new Error("Date de réception invalide.");
  return prisma.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT id FROM "StudentCharge" WHERE id = ${input.chargeId} AND "schoolId" = ${input.schoolId} FOR UPDATE`;
      const previous = await tx.studentChargePayment.findUnique({
        where: {
          schoolId_idempotencyKey: {
            schoolId: input.schoolId,
            idempotencyKey: input.idempotencyKey,
          },
        },
      });
      if (previous) {
        if (
          previous.chargeId !== input.chargeId ||
          previous.amount !== amount ||
          previous.paymentMethod !== paymentMethod ||
          schoolDate(previous.paidAt) !== paidOn
        )
          throw new Error(
            "Ce paiement a déjà été utilisé avec des détails différents.",
          );
        return { payment: previous, duplicate: true };
      }
      const charge = await tx.studentCharge.findFirst({
        where: {
          id: input.chargeId,
          schoolId: input.schoolId,
          student: { schoolId: input.schoolId },
        },
        include: { student: { select: { name: true, surname: true } } },
      });
      if (!charge || charge.voidedAt)
        throw new Error("Échéance introuvable ou annulée dans cette école.");
      if (amount > roundMoney(charge.amount - charge.paidAmount))
        throw new Error(
          "Le montant dépasse le solde restant. Actualisez la liste.",
        );
      const payment = await tx.studentChargePayment.create({
        data: {
          id: randomUUID(),
          schoolId: input.schoolId,
          chargeId: charge.id,
          amount,
          paymentMethod,
          idempotencyKey: input.idempotencyKey,
          paidAt,
        },
      });
      await tx.studentCharge.update({
        where: { id: charge.id },
        data: { paidAmount: roundMoney(charge.paidAmount + amount) },
      });
      await tx.income.create({
        data: {
          schoolId: input.schoolId,
          title: `${charge.kind}: ${charge.student.name} ${charge.student.surname} (${charge.period})`,
          category:
            charge.kind === "REGISTRATION"
              ? "Inscription"
              : charge.kind === "TRANSPORT"
                ? "Transport"
                : charge.kind === "GARDE"
                  ? "Garde"
                  : (
                      await tx.studentChargeCategory.findUnique({
                        where: {
                          schoolId_kind: {
                            schoolId: input.schoolId,
                            kind: charge.kind,
                          },
                        },
                        select: { name: true },
                      })
                    )?.name || "Service",
          amount,
          date: paidAt,
          referenceType: "StudentChargePayment",
          referenceId: payment.id,
        },
      });
      await tx.auditLog.create({
        data: {
          schoolId: input.schoolId,
          action: "CREATE",
          performedBy: input.adminId,
          entityType: "StudentChargePayment",
          entityId: payment.id,
          description: `${charge.kind} · ${charge.period} · ${paymentMethod}`,
          amount,
          type: "income",
        },
      });
      return { payment, duplicate: false };
    },
    { timeout: 15000 },
  );
}
