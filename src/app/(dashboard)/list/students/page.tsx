import { getRole } from "@/lib/role";
import CrudFormModal from "@/components/CrudFormModal";
import Pagination from "@/components/Pagination";
import Table from "@/components/Table";
import TableSearch from "@/components/TableSearch";
import { createClient, getAuthenticatedUser } from "@/utils/supabase/server";
import Image from "next/image";
import Link from "next/link";
import prisma from "@/lib/prisma";
import { ITEM_PER_PAGE } from "@/lib/settings";
import { Class, Level, Payment, Prisma, Student } from "@prisma/client";
import PaymentTimeline from "@/components/PaymentTimeline";

import { getMonthKey, MONTHS } from "@/lib/dateUtils";
import MonthPaymentSummary from "@/components/MonthPaymentSummary";
import StudentListClient from "./StudentListClient";
import { annualRegistrationPreview } from "@/lib/studentCharges";
import { getSchoolId } from "@/lib/school";
import { getCachedTenantData } from "@/lib/cache";

type StudentList = Student & { class: Class | null } & { level: Level } & { payments: Payment[] };

const columns = [
  {
    header: "Info",
    accessor: "info",
  },
  {
    header: "Student ID",
    accessor: "studentId",
    className: "hidden md:table-cell",
  },
  {
    header: "Grade",
    accessor: "grade",
    className: "hidden md:table-cell",
  },
  {
    header: "Parent",
    accessor: "parent",
    className: "hidden lg:table-cell",
  },
  {
    header: "Identifiant unique",
    accessor: "nationalId",
  },
  {
    header: "Paid Status",
    accessor: "isPaid",
  },
  {
    header: "Actions",
    accessor: "action",
  },
];

const StudentListPage = async (
  props: {
    searchParams: Promise<{ [key: string]: string | undefined }>;
  }
) => {
  const searchParams = await props.searchParams;
  const user = await getAuthenticatedUser();
  const userId = user?.id;
  const role = await getRole();
  const safeSearchParams = searchParams || {};
  const { page, ...queryParams } = safeSearchParams;
  const p = page ? parseInt(page) : 1;

  const schoolId = await getSchoolId();

  // Compute month-based payment stats early so we can use it in queries
  const selectedMonthKey = getMonthKey(safeSearchParams.month);
  const [mName, yStr] = selectedMonthKey.split(" ");
  const monthIdx = MONTHS.indexOf(mName) + 1;
  const yearVal = parseInt(yStr);

  // URL QUERY PARAMS CONDITION
  const query: Prisma.StudentWhereInput = { schoolId };

  if (queryParams) {
    for (const [key, value] of Object.entries(queryParams)) {
      if (value !== undefined) {
        switch (key) {
          case "teacherId":
            query.class = {
              lessons: {
                some: {
                  teacherId: value,
                },
              },
            };
            break;
          default:
            break;
        }
      }
    }
  }

  // Fast database counting for the payment summary (ignores status filter to show true context)
  const summaryQuery = { ...query };
  delete summaryQuery.payments;

  let data: any[] = [];
  let count = 0;
  let parents: any[] = [];
  let classes: any[] = [];
  let levels: any[] = [];
  let admin: any = null;
  let school: any = null;
  let institution: any = null;
  let summaryTotal = 0;
  let summaryPaid = 0;
  let summaryPartial = 0;

  // 1. Static reference data for modals & forms (TTL: 1 hour / 3600s)
  const fetchStaticReferences = () =>
    Promise.all([
      prisma.parent.findMany({
        where: { schoolId },
        select: { id: true, name: true, surname: true, phone: true },
      }),
      prisma.class.findMany({
        where: { schoolId },
        select: { id: true, name: true, level: true },
        orderBy: { name: "asc" },
      }),
      prisma.level.findMany({
        where: { schoolId },
        select: { id: true, level: true },
        orderBy: { level: "asc" },
      }),
      role === "admin" && userId
        ? prisma.admin.findUnique({ where: { id: userId }, select: { name: true, surname: true } })
        : Promise.resolve(null),
      prisma.school.findUnique({ where: { id: schoolId }, select: { name: true, subdomain: true } }),
      prisma.institution.findFirst({
        where: { schoolId },
        select: { schoolName: true, ministryName: true, address: true, phone: true, halfBoundaryMonths: true },
      }),
    ]);

  // 2. Dynamic paginated student data & month payment summaries (TTL: 5 min / 300s)
  const fetchDynamicData = (includeServices = true) =>
    Promise.all([
      prisma.student.findMany({
        where: query,
        include: {
          class: true,
          level: true,
          parent: true,
          payments: {
            select: { id: true, amount: true, month: true, year: true, status: true, paidAt: true, deferredAmount: true },
          },
          ...(includeServices ? { serviceAssignments: { where: { active: true }, select: { kind: true } } } : {}),
        },
      }),
      prisma.student.count({ where: query }),
      prisma.student.count({ where: summaryQuery }),
      prisma.student.count({
        where: {
          ...summaryQuery,
          payments: {
            some: {
              month: monthIdx,
              year: yearVal,
              status: "PAID",
            },
          },
        },
      }),
      prisma.student.count({
        where: {
          ...summaryQuery,
          payments: {
            some: {
              month: monthIdx,
              year: yearVal,
              status: "PARTIAL",
            },
          },
        },
      }),
    ]);

  try {
    const staticRefPromise = getCachedTenantData(
      schoolId,
      "classes",
      ["student_modal_references_tuition_v2", userId || "guest"],
      fetchStaticReferences,
      3600
    );
    const [staticRes, dynamicRes] = await Promise.all([
      staticRefPromise.catch(() => fetchStaticReferences()),
      getCachedTenantData(
        schoolId,
        "students",
        [String(p), JSON.stringify(queryParams), String(monthIdx), String(yearVal)],
        fetchDynamicData,
        60
      ).catch(() => fetchDynamicData()),
    ]);

    if (Array.isArray(staticRes) && staticRes.length >= 6) {
      [parents, classes, levels, admin, school, institution] = staticRes;
    } else if (Array.isArray(staticRes) && staticRes.length >= 5) {
      [parents, classes, levels, admin, school] = staticRes;
    } else {
      const freshStatic = await fetchStaticReferences();
      [parents, classes, levels, admin, school, institution] = freshStatic;
    }

    if (Array.isArray(dynamicRes) && dynamicRes.length >= 5) {
      [data, count, summaryTotal, summaryPaid, summaryPartial] = dynamicRes;
    } else {
      const freshDynamic = await fetchDynamicData();
      [data, count, summaryTotal, summaryPaid, summaryPartial] = freshDynamic;
    }
  } catch (err) {
    console.error("[StudentListPage] Data fetch error, running direct fallbacks:", err);
    try {
      const [fallbackStatic, fallbackDynamic] = await Promise.all([
        fetchStaticReferences(),
        fetchDynamicData(false),
      ]);
      [parents, classes, levels, admin, school, institution] = fallbackStatic;
      [data, count, summaryTotal, summaryPaid, summaryPartial] = fallbackDynamic;
    } catch (dbErr) {
      console.error("[StudentListPage] Direct DB fallback also failed:", dbErr);
      throw new Error("Impossible de charger les élèves. La base de données nécessite une mise à jour. Les données existantes sont conservées.");
    }
  }

  const safeData = Array.isArray(data) ? data : [];
  const safeCount = typeof count === "number" ? count : safeData.length;
  const safeParents = Array.isArray(parents) ? parents : [];
  const safeClasses = Array.isArray(classes) ? [...classes] : [];
  const safeLevels = Array.isArray(levels) ? levels : [];
  const safeTotal = typeof summaryTotal === "number" ? summaryTotal : safeData.length;
  const safePaid = typeof summaryPaid === "number" ? summaryPaid : 0;
  const safePartial = typeof summaryPartial === "number" ? summaryPartial : 0;

  // Safe client-side class ordering: Level 0 (Préscolaire) first, then level ascending, then class name ascending
  safeClasses.sort((a, b) => {
    const lvlA = a.level?.level ?? 0;
    const lvlB = b.level?.level ?? 0;
    if (lvlA !== lvlB) return lvlA - lvlB;
    return (a.name || "").localeCompare(b.name || "");
  });

  // A cached form lookup can be an hour old. Read the charge settings afresh before showing a fee.
  const registration = role === "admin"
    ? annualRegistrationPreview(await prisma.institution.findUnique({
        where: { schoolId },
        select: { academicYear: true, yearStart: true, halfBoundaryMonths: true, registrationFeeEnabled: true, registrationFee: true },
      }))
    : null;
  const studentRelatedData = {
    registration,
    parentId: safeParents.map((p) => ({
      value: p.id,
      label: `${p.name} ${p.surname}`,
      rightText: p.phone,
      searchString: `${p.name} ${p.surname} ${p.phone || ""}`
    })),
    classId: [
      { value: "null", label: "Non affecté(e)" },
      ...safeClasses.map((c) => ({ value: String(c.id), label: c.name }))
    ],
    levelId: safeLevels.map((l) => ({
      value: String(l.id),
      label: l.level === 0 ? "Préscolaire (تحضيري)" : `Level ${l.level}`
    })),
    schoolName: institution?.schoolName || school?.name || "SnapSchool",
    ministryName: institution?.ministryName || "وزارة التربية",
    schoolAddress: institution?.address || "",
    schoolSubdomain: school?.subdomain || "snapschool-academy",
    adminName: admin ? `${admin.name} ${admin.surname}` : "Administration",
  };

  return (
    <div className="bg-white p-6 rounded-[8px] border border-[#dddddd] shadow-sm flex-1 m-4 mt-0">
      <StudentListClient
        key={selectedMonthKey}
        initialData={safeData}
        columns={columns}
        count={safeCount}
        page={p}
        role={role}
        selectedMonthKey={selectedMonthKey}
        paidThisMonth={safePaid}
        partialThisMonth={safePartial}
        totalThisMonth={safeTotal}
        relatedData={studentRelatedData}
        halfBoundaryMonths={institution?.halfBoundaryMonths === true}
      />
    </div>
  );
};

export default StudentListPage;
