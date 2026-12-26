import type { Prisma } from "@prisma/client";

export type NoticeAudience = {
  role: string;
  classIds: number[];
  studentIds: string[];
};

export function parseNoticeClass(value?: string) {
  if (!value) return null;
  const id = Number(value);
  return /^[1-9]\d*$/.test(value) && Number.isSafeInteger(id) && id <= 2147483647 ? id : -1;
}

// A class receives school-wide broadcasts too. Never include another child's individual notice.
export function noticeWhere(schoolId: string, audience: NoticeAudience, classId: number | null, search?: string): Prisma.NoticeWhereInput {
  const conditions: Prisma.NoticeWhereInput[] = [];
  if (classId !== null) {
    if (!audience.classIds.includes(classId)) return { schoolId, id: { in: [] } };
    conditions.push({ OR: [{ classId }, { classId: null, targetStudentId: null }] });
  }
  if (audience.role !== "admin") {
    conditions.push({
      OR: [
        { classId: null, targetStudentId: null },
        { classId: { in: audience.classIds }, targetStudentId: null },
        { targetStudentId: { in: audience.studentIds }, OR: [{ classId: null }, { classId: { in: audience.classIds } }] },
      ],
    });
  }
  if (search) conditions.push({ OR: [
    { title: { contains: search, mode: "insensitive" } },
    { message: { contains: search, mode: "insensitive" } },
  ] });
  return { schoolId, AND: conditions };
}
