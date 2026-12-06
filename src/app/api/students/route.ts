import prisma from "@/lib/prisma";
import { getRole } from "@/lib/role";
import { getStudentAdminSchool } from "@/lib/studentProfile";
import { getAuthenticatedUser } from "@/utils/supabase/server";
import { NextResponse } from "next/server";

export async function GET(request: Request) {
  const role = await getRole();
  if (role !== "admin" && role !== "teacher") {
    return new NextResponse("Unauthorized", { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const classId = searchParams.get("classId");

  const requestedClassId = Number(classId);
  if (!classId || !/^\d+$/.test(classId) || !Number.isSafeInteger(requestedClassId) ||
      requestedClassId < 1 || requestedClassId > 2_147_483_647) {
    return new NextResponse("Invalid classId", { status: 400 });
  }

  let schoolId: string;
  if (role === "admin") {
    try {
      schoolId = await getStudentAdminSchool();
    } catch {
      return new NextResponse("Forbidden", { status: 403 });
    }
  } else {
    const user = await getAuthenticatedUser();
    if (!user || user.app_metadata?.status !== "active") {
      return new NextResponse("Forbidden", { status: 403 });
    }
    const teacher = await prisma.teacher.findFirst({
      where: { id: user.id, School: { status: "ACTIVE" } },
      select: { schoolId: true },
    });
    if (!teacher) return new NextResponse("Forbidden", { status: 403 });
    schoolId = teacher.schoolId;

    const assignedClass = await prisma.class.findFirst({
      where: {
        id: requestedClassId,
        schoolId,
        OR: [
          { supervisorId: user.id },
          { lessons: { some: { schoolId, teacherId: user.id } } },
          { timetable: { some: { schoolId, teacherId: user.id, isDraft: false } } },
        ],
      },
      select: { id: true },
    });
    if (!assignedClass) return new NextResponse("Class not found", { status: 404 });
  }
  const students = await prisma.student.findMany({
    where: { classId: requestedClassId, schoolId, class: { schoolId } },
    select: { id: true, name: true, surname: true },
    orderBy: { name: "asc" },
  });

  return NextResponse.json(students);
}
