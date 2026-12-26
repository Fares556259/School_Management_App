"use server";

import prisma from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { getAuthenticatedUser } from "@/utils/supabase/server";
import { getStudentAdminSchool } from "@/lib/studentProfile";
import { amountHint, parseExpenseAmount } from "@/lib/expenseAmount";

export const addFinanceEntry = async (formData: FormData) => {
  const user = await getAuthenticatedUser();
  if (!user) return { success: false, error: "Forbidden" };
  const schoolId = await getStudentAdminSchool().catch(() => null);
  if (!schoolId) return { success: false, error: "Forbidden" };
  const title = String(formData.get("title") ?? "").trim();
  const amount = parseExpenseAmount(formData.get("amount"));
  const category = String(formData.get("category") ?? "").trim();
  const type = formData.get("type");
  const dateStr = formData.get("date");
  const date = dateStr ? new Date(String(dateStr)) : new Date();
  if (amount === null) return { success: false, error: amountHint.fr };
  if (!title || !category || !Number.isFinite(date.getTime()) || (type !== "income" && type !== "expense")) {
    return { success: false, error: "Invalid finance entry" };
  }

  try {
    await prisma.$transaction(async tx => {
      const data = { schoolId, title, amount, category, date };
      const entry = type === "income"
        ? await tx.income.create({ data })
        : await tx.expense.create({ data });
      await tx.auditLog.create({
        data: {
          schoolId,
          action: type === "income" ? "ADD_INCOME" : "ADD_EXPENSE",
          amount,
          type,
          performedBy: user.id,
          entityType: "Finance",
          entityId: entry.id.toString(),
          description: `Manually added ${type} "${title}" — ${amount} DT [${category}]`,
          newValues: { ...entry, date: date.toISOString() },
        },
      });
    });
    const { invalidateTenantTags } = await import("@/lib/cache");
    invalidateTenantTags(schoolId, "dashboard", "finance", "incomes", "expenses");

    revalidatePath("/admin/finance");
    revalidatePath("/admin/audit");
    revalidatePath("/list/incomes");
    revalidatePath("/list/expenses");
    return { success: true };
  } catch {
    return { success: false, error: "Failed to add entry." };
  }
};

