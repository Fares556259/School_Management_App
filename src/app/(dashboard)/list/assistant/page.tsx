import prisma from "@/lib/prisma";
import { getStudentAdminSchool } from "@/lib/studentProfile";
import { getAuthenticatedUser } from "@/utils/supabase/server";
import { redirect } from "next/navigation";
import AssistantClient from "./AssistantClient";
import { getAIUsageStats } from "../../admin/actions/aiActions";

export const dynamic = "force-dynamic";

export default async function AssistantPage() {
  const schoolId = await getStudentAdminSchool().catch(() => null);
  const user = await getAuthenticatedUser();
  if (!schoolId || !user) redirect("/sign-in");
  const now = new Date();
  const month = now.getMonth() + 1;
  const year = now.getFullYear();
  const [history, logs, usageStats] = await Promise.all([
    prisma.conversation.findMany({
      where: { schoolId, userId: user.id, month, year },
      orderBy: { updatedAt: "desc" },
      select: { id: true, title: true, messages: true, updatedAt: true },
    }),
    prisma.auditLog.findMany({
      where: { schoolId, performedBy: "zbiba (AI)" },
      orderBy: { timestamp: "desc" },
      select: { id: true, description: true, timestamp: true },
      take: 10,
    }),
    getAIUsageStats(),
  ]);

  return <AssistantClient history={history} logs={logs} month={month} year={year} usageStats={usageStats} />;
}
