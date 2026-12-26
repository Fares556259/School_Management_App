import { attachTeacherOvertimeLines } from "@/lib/teacherOvertimeBreakdown";
import { getRole } from "@/lib/role";
import prisma from "@/lib/prisma";
import { notFound } from "next/navigation";
import { getAuthenticatedUser } from "@/utils/supabase/server";
import { getStudentAdminSchool } from "@/lib/studentProfile";
import { getCachedTenantData } from "@/lib/cache";
import { getSchoolId } from "@/lib/school";
import { ScheduleItem } from "./TeacherSchedule";
import TeacherProfileClient, { TeacherBundle } from "./TeacherProfileClient";

const formatTeacherBundle = (t: any, allExpenses: any[]): TeacherBundle => {
  const pIds = (t.payments || []).map((p: any) => p.id.toString());
  const teacherExpenses = (allExpenses || []).filter((exp: any) => {
    if (exp.referenceType === "TeacherSalary" && pIds.includes(exp.referenceId)) return true;
    if (exp.referenceType === "TeacherSalary" && exp.referenceId === t.id) return true;
    if (exp.category === "Advance" && exp.title?.includes(t.name)) return true;
    return false;
  });

  const uniqueSubjectsMap = new Map<number, string>();
  (t.subjects || []).forEach((s: any) => {
    const cleanName = s.name.split("|")[0].trim();
    uniqueSubjectsMap.set(s.id, cleanName);
  });
  const cleanSubjects = Array.from(uniqueSubjectsMap.values());

  const scheduleItems: ScheduleItem[] = (t.timetable && t.timetable.length > 0)
    ? t.timetable.map((slot: any) => ({
        id: slot.id,
        day: (slot.day || "MONDAY").toUpperCase(),
        startTime: typeof slot.startTime === "string" && slot.startTime.trim() ? slot.startTime.trim() : "08:00",
        endTime: typeof slot.endTime === "string" && slot.endTime.trim() ? slot.endTime.trim() : "10:00",
        duration: slot.duration || 120,
        subjectName: slot.subject?.name ? slot.subject.name.split("|")[0].trim() : "Matière",
        subjectId: slot.subjectId || 0,
        className: slot.class?.name || "Classe",
        classId: slot.classId,
        roomName: slot.room?.name || undefined,
      }))
    : (t.lessons || []).map((l: any) => {
        let sh = "08";
        let sm = "00";
        let eh = "09";
        let em = "00";
        let dur = 60;
        try {
          if (l.startTime) {
            const start = new Date(l.startTime);
            if (!isNaN(start.getTime())) {
              sh = String(start.getHours()).padStart(2, "0");
              sm = String(start.getMinutes()).padStart(2, "0");
            }
          }
          if (l.endTime) {
            const end = new Date(l.endTime);
            if (!isNaN(end.getTime())) {
              eh = String(end.getHours()).padStart(2, "0");
              em = String(end.getMinutes()).padStart(2, "0");
              if (l.startTime) {
                const start = new Date(l.startTime);
                const diff = Math.round((end.getTime() - start.getTime()) / (1000 * 60));
                if (diff > 0) dur = diff;
              }
            }
          }
        } catch {}
        return {
          id: l.id,
          day: (l.day || "MONDAY").toUpperCase(),
          startTime: `${sh}:${sm}`,
          endTime: `${eh}:${em}`,
          duration: dur,
          subjectName: l.subject?.name ? l.subject.name.split("|")[0].trim() : (l.name || "Matière"),
          subjectId: l.subjectId || 0,
          className: l.class?.name || "Classe",
          classId: l.classId,
          roomName: undefined,
        };
      });

  const teacherFullName = `${t.name} ${t.surname}`;

  const totalWeeklyMinutes = scheduleItems.reduce((acc, curr) => {
    if (curr.duration) return acc + curr.duration;
    const [sh, sm] = curr.startTime.split(":").map(Number);
    const [eh, em] = curr.endTime.split(":").map(Number);
    const diff = (eh * 60 + (em || 0)) - (sh * 60 + (sm || 0));
    return acc + (diff > 0 ? diff : 120);
  }, 0);

  const totalHours = Math.round(totalWeeklyMinutes / 60);

  return {
    teacher: t,
    expenses: teacherExpenses,
    cleanSubjects,
    scheduleItems,
    teacherFullName,
    totalHours,
  };
};

const SingleTeacherPage = async (
  props: {
    params: Promise<{ id: string }>;
  }
) => {
  const params = await props.params;

  const {
    id
  } = params;

  const user = await getAuthenticatedUser();
  const role = await getRole();
  if (!user || (role !== "admin" && !(role === "teacher" && user.id === id))) return notFound();
  const schoolId = role === "admin" ? await getStudentAdminSchool() : await getSchoolId();

  const fetchTeachersAndExpenses = () =>
    Promise.all([
      prisma.teacher.findMany({
        where: { schoolId, ...(role === "teacher" ? { id: user.id } : {}) },
        omit: { password: true, expoPushToken: true },
        include: {
          subjects: { where: { schoolId } },
          classes: { where: { schoolId } },
          payments: { where: { schoolId } },
          timetable: {
            where: { schoolId, isDraft: false, class: { schoolId } },
            include: {
              subject: true,
              class: true,
              room: true,
            },
            orderBy: [{ day: "asc" }, { slotNumber: "asc" }],
          },
          lessons: {
            where: { schoolId, class: { schoolId }, subject: { schoolId } },
            include: {
              subject: true,
              class: true,
            },
          },
          _count: {
            select: {
              lessons: true,
              classes: true,
              subjects: true,
            },
          },
        },
        orderBy: [
          { name: "asc" },
          { surname: "asc" },
        ],
      }),
      role === "admin" ? prisma.expense.findMany({
        where: {
          schoolId,
          OR: [
            { referenceType: "TeacherSalary" },
            { category: "Advance" },
            { category: "Salary" },
          ],
        },
        orderBy: { date: "asc" },
      }) : Promise.resolve([]),
    ]);

  let allTeachersData: any[] = [];
  let allExpenses: any[] = [];

  try {
    const cached = await getCachedTenantData(
      schoolId,
      "teachers",
      [schoolId, "teacher_bundles_v6", role, role === "teacher" ? user.id : "all"],
      fetchTeachersAndExpenses,
      600
    );
    if (Array.isArray(cached) && cached.length >= 2) {
      [allTeachersData, allExpenses] = cached;
    } else {
      [allTeachersData, allExpenses] = await fetchTeachersAndExpenses();
    }
  } catch (err) {
    console.error("[SingleTeacherPage] Cache failed, using direct query:", err);
    try {
      [allTeachersData, allExpenses] = await fetchTeachersAndExpenses();
    } catch (dbErr) {
      console.error("[SingleTeacherPage] Direct DB query failed:", dbErr);
    }
  }

  allTeachersData = Array.isArray(allTeachersData) ? allTeachersData : [];
  allExpenses = Array.isArray(allExpenses) ? allExpenses : [];
  allTeachersData = await attachTeacherOvertimeLines(schoolId, allTeachersData);

  const bundlesMap: Record<string, TeacherBundle> = {};
  allTeachersData.forEach((t: any) => {
    bundlesMap[t.id] = formatTeacherBundle(t, allExpenses);
  });

  const currentBundle = bundlesMap[id];
  if (!currentBundle) {
    return notFound();
  }

  const allTeachersList = allTeachersData.map((t: any) => ({
    id: t.id,
    name: t.name,
    surname: t.surname,
    img: t.img,
    sex: t.sex,
    activated: t.activated,
    subjects: (t.subjects || []).map((s: any) => ({ id: s.id, name: s.name })),
  }));

  return (
    <TeacherProfileClient
      initialTeacherId={id}
      initialBundlesMap={bundlesMap}
      teacher={currentBundle.teacher}
      expenses={currentBundle.expenses}
      cleanSubjects={currentBundle.cleanSubjects}
      scheduleItems={currentBundle.scheduleItems}
      teacherFullName={currentBundle.teacherFullName}
      totalHours={currentBundle.totalHours}
      isAdmin={role === "admin"}
      allTeachers={allTeachersList}
    />
  );
};

export default SingleTeacherPage;
