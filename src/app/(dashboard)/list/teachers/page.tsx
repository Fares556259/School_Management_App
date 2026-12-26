import { attachTeacherOvertimeLines } from "@/lib/teacherOvertimeBreakdown";
export const dynamic = "force-dynamic";

import { getRole } from "@/lib/role";
import { notFound } from "next/navigation";
import { getAuthenticatedUser } from "@/utils/supabase/server";
import { teacherDirectorySelect } from "@/lib/teacherDirectory";
import { getStudentAdminSchool } from "@/lib/studentProfile";
import prisma from "@/lib/prisma";

import { getMonthKey } from "@/lib/dateUtils";
import TeacherListClient from "./TeacherListClient";
import { getSchoolId } from "@/lib/school";
import { getCachedTenantData } from "@/lib/cache";

const columns = [
  { header: "Info", accessor: "info" },
  { header: "Matières", accessor: "subjects", className: "hidden md:table-cell" },
  { header: "Classes", accessor: "classes", className: "hidden md:table-cell" },
  { header: "Téléphone", accessor: "phone", className: "hidden lg:table-cell" },
  { header: "Statut de Paiement", accessor: "isPaid" },
  { header: "Activation", accessor: "isActivated" },
  { header: "Actions", accessor: "action" },
];

const TeacherListPage = async (
  props: {
    searchParams?: Promise<{ [key: string]: string | undefined }>;
  }
) => {
  const searchParams = await props.searchParams;
  const role = await getRole();
  const user = await getAuthenticatedUser();
  if (role !== "admin" && role !== "teacher") return notFound();
  const schoolId = role === "admin" ? await getStudentAdminSchool() : await getSchoolId();
  const p = Number(searchParams?.page) || 1;
  const selectedMonthKey = getMonthKey(searchParams?.month);

  // 1. Static reference data for teacher modal (subjects & classes, TTL: 1 hour / 3600s)
  const fetchStaticReferences = () =>
    Promise.all([
      prisma.subject.findMany({
        where: { schoolId, parentId: null },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      }),
      prisma.class.findMany({
        where: { schoolId },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      }),
    ]);

  // The directory is already paginated on the client. Do not pre-filter it by supervisor.
  const fetchDynamicData = () => prisma.teacher.findMany({
    where: { schoolId },
    select: teacherDirectorySelect(schoolId, role),
    orderBy: [{ name: "asc" }, { surname: "asc" }],
  });

  let subjectsData: any[] = [];
  let classesData: any[] = [];
  let data: any[] = [];
  const [staticRes, dynamicRes] = await Promise.all([
    getCachedTenantData(schoolId, "classes", ["teacher_modal_references"], fetchStaticReferences, 3600)
      .catch(() => fetchStaticReferences()),
    getCachedTenantData(schoolId, "teachers", ["teacher_directory_v2", role], fetchDynamicData, 60)
      .catch(() => fetchDynamicData()),
  ]);
  [subjectsData, classesData] = staticRes;
  data = dynamicRes;
  const safeSubjects = Array.isArray(subjectsData) ? subjectsData : [];
  const safeClasses = Array.isArray(classesData) ? classesData : [];
  const safeData = role === "admin" ? await attachTeacherOvertimeLines(schoolId, data) : data;

  const relatedData = {
    subjects: safeSubjects.map((s: any) => ({ value: (s.id || '').toString(), label: (s.name || '').split('|')[0].trim() })),
    classes: safeClasses.map((c: any) => ({ value: (c.id || '').toString(), label: c.name || '' }))
  };

  return (
    <div className="bg-white p-6 rounded-[8px] border border-[#dddddd] shadow-sm flex-1 m-4 mt-0">
      <TeacherListClient 
        key={selectedMonthKey}
        initialData={safeData} 
        columns={role === "admin" ? columns : columns.filter(c => c.accessor !== "isPaid")}
        page={p}
        role={role}
        viewerId={user?.id}
        selectedMonthKey={selectedMonthKey}
        relatedData={relatedData}
      />
    </div>
  );
};

export default TeacherListPage;
