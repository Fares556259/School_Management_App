import prisma from "@/lib/prisma";
import { getStudentAdminSchool } from "@/lib/studentProfile";
import { revalidatePath } from "next/cache";
import { invalidateTenantTags } from "@/lib/cache";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

const gradeSchema = z.object({
  studentId: z.string(),
  term: z.number().min(1).max(3),
  scores: z.array(z.object({
    subjectId: z.number(),
    score: z.number().min(0).max(20),
  })),
});

export async function GET(req: NextRequest) {
  const schoolId = await getStudentAdminSchool().catch(() => null);
  if (!schoolId) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { searchParams } = new URL(req.url);
  const studentId = searchParams.get("studentId");
  const term = searchParams.get("term");

  if (!studentId || !term || !/^[1-3]$/.test(term)) {
    return NextResponse.json({ error: "Invalid studentId or term" }, { status: 400 });
  }

  try {
    const grades = await prisma.grade.findMany({
      where: {
        studentId,
        term: parseInt(term),
        schoolId,
        student: { schoolId },
        subject: { schoolId },
      },
      include: {
        subject: true,
      },
    });
    return NextResponse.json(grades);
  } catch (error) {
    console.error("Error fetching grades:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const schoolId = await getStudentAdminSchool().catch(() => null);
  if (!schoolId) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  try {
    const body = await req.json();
    const validatedData = gradeSchema.parse(body);
    const { studentId, term, scores } = validatedData;

    // 1. Find the student's class to look for corresponding sheets
    const student = await prisma.student.findFirst({
      where: { id: studentId, schoolId },
      select: { classId: true },
    });

    if (!student) {
      return NextResponse.json({ error: "Student not found" }, { status: 404 });
    }

    if (!student.classId) {
      return NextResponse.json({ error: "Student is not assigned to a class" }, { status: 400 });
    }

    const subjects = await prisma.subject.count({ where: { schoolId, id: { in: Array.from(new Set(scores.map(s => s.subjectId))) } } });
    if (subjects !== new Set(scores.map(s => s.subjectId)).size) {
      return NextResponse.json({ error: "Subject not found in this school" }, { status: 400 });
    }
    const classId = student.classId;

    // Use a transaction to ensure all grades are saved correctly
    const results = await prisma.$transaction(async (tx) => {
      // 2. Ensure GradeSheets exist for all subjects in this payload
      // This is the "Sync Bridge" that makes these grades visible in the Results dashboard
      await tx.gradeSheet.createMany({
        data: scores.map(s => ({
          classId: classId,
          subjectId: s.subjectId,
          term,
          proofUrl: "",
          notes: "",
          schoolId,
        })),
        skipDuplicates: true,
      });

      // Fetch the sheets to get their IDs
      const relevantSheets = await tx.gradeSheet.findMany({
        where: {
          classId: classId,
          schoolId,
          term,
          subjectId: { in: scores.map(s => s.subjectId) }
        },
        select: { id: true, subjectId: true }
      });

      const sheetMap = new Map(relevantSheets.map(rs => [rs.subjectId, rs.id]));

      const updates = scores.map(s => {
        const sheetId = sheetMap.get(s.subjectId);
        
        return tx.grade.upsert({
          where: {
            studentId_subjectId_term: {
              studentId,
              subjectId: s.subjectId,
              term,
            },
          },
          update: {
            score: s.score,
            sheetId: sheetId,
          },
          create: {
            schoolId,
            studentId,
            subjectId: s.subjectId,
            term,
            score: s.score,
            sheetId: sheetId,
          },
        });
      });
      
      return Promise.all(updates);
    });

    // 3. Trigger cache invalidation + path revalidation
    invalidateTenantTags(schoolId, 'exams');
    revalidatePath("/admin/grades");
    revalidatePath("/list/results");

    return NextResponse.json({ success: true, count: results.length });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.errors }, { status: 400 });
    }
    console.error("Error saving grades:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
