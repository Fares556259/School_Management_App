import prisma from "@/lib/prisma";
import { getStudentAdminSchool } from "@/lib/studentProfile";
import { getAuthenticatedUser } from "@/utils/supabase/server";
import { redirect } from "next/navigation";
import { MONTHS } from "@/lib/dateUtils";
import AssistantClient from "./AssistantClient";
import { getAIUsageStats } from "../../admin/actions/aiActions";

export const dynamic = "force-dynamic";

export default async function AssistantPage() {
  const schoolId = await getStudentAdminSchool().catch(() => null);
  const user = await getAuthenticatedUser();
  if (!schoolId || !user) redirect("/sign-in");
  const scope = { schoolId };
  const now = new Date();
  const startDate = new Date(now.getFullYear(), now.getMonth(), 1);
  const endDate = new Date(now.getFullYear(), now.getMonth() + 1, 1);

  const [
    studentCount,
    teacherCount,
    staffCount,
    classCount,
    incomeThisPeriod,
    averageGrade,
    allNotices,
    lessonCount,
    schoolClasses,
    gradeSheets,
    revenueGapThisPeriod,
    aiLogs,
    dbConversations,
    usageStats
  ] = await Promise.all([
    prisma.student.count({ where: scope }),
    prisma.teacher.count({ where: scope }),
    prisma.staff.count({ where: scope }),
    prisma.class.count({ where: scope }),
    prisma.income.aggregate({ _sum: { amount: true }, where: { ...scope, date: { gte: startDate, lt: endDate } } }),
    prisma.grade.aggregate({ where: scope, _avg: { score: true } }),
    prisma.notice.findMany({ where: scope, take: 5, orderBy: { date: "desc" } }),
    prisma.lesson.count({ where: scope }),
    prisma.class.findMany({
      where: scope,
      include: { _count: { select: { students: { where: scope } } } },
      orderBy: { name: "asc" }
    }),
    prisma.gradeSheet.findMany({ where: scope, take: 5, orderBy: { createdAt: "desc" } }),
    prisma.payment.aggregate({
      where: { ...scope, status: "PARTIAL", month: startDate.getMonth() + 1, year: startDate.getFullYear() },
      _sum: { deferredAmount: true }
    }),
    prisma.auditLog.findMany({
      where: { ...scope, performedBy: "zbiba (AI)" },
      orderBy: { timestamp: "desc" },
      take: 10
    }),
    prisma.conversation.findMany({
      where: { ...scope, userId: user.id, month: startDate.getMonth() + 1, year: startDate.getFullYear() },
      orderBy: { updatedAt: "desc" }
    }),
    getAIUsageStats()
  ]);

  const aiActivities = aiLogs.map(log => ({
    id: `log-${log.id}`,
    type: "LOG",
    title: log.description.length > 40 ? log.description.substring(0, 37) + "..." : log.description,
    fullDesc: log.description,
    date: log.timestamp.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }).toUpperCase()
  }));

  const chatHistory = (dbConversations || []).map((conv: any) => ({
    id: conv.id,
    type: "CHAT",
    title: conv.title,
    messages: conv.messages,
    date: conv.updatedAt.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }).toUpperCase()
  }));

  const dashboardContext = {
    month: MONTHS[startDate.getMonth()],
    year: startDate.getFullYear(),
    metrics: { income: incomeThisPeriod._sum.amount || 0, gap: revenueGapThisPeriod._sum.deferredAmount || 0 },
    census: { students: studentCount, teachers: teacherCount, classDetails: schoolClasses.map(c => ({ name: c.name, students: c._count.students })) },
    academics: { overallAvg: averageGrade._avg.score?.toFixed(1) ?? 0, totalLessons: lessonCount, gradeSheets: gradeSheets },
    operations: { notices: allNotices.map(n => ({ title: n.title, message: n.message, date: n.date })) }
  };

  return (
    <AssistantClient 
      dashboardContext={dashboardContext} 
      activities={aiActivities} 
      chatHistory={chatHistory}
      month={startDate.getMonth() + 1}
      year={startDate.getFullYear()}
      usageStats={usageStats}
    />
  );
}
