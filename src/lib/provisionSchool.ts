import "server-only";
import prisma from "@/lib/prisma";

/**
 * Shared logic to provision all database records required for a school.
 */
export async function provisionSchool(adminId: string, schoolId: string, schoolName: string) {
  // Callers must establish authorization before provisioning.
  try {
    // 1. Check if school already exists to prevent crashes
    const existingSchool = await prisma.school.findFirst({ where: { id: schoolId } });
    if (existingSchool) return { success: true };

    await prisma.$transaction(async (tx) => {
      // 1. Create School
      await tx.school.create({
        data: {
          id: schoolId,
          name: schoolName,
          subdomain: schoolId,
          updatedAt: new Date(),
          activatedAt: new Date(),
        },
      });

      // 2. Create Institution Settings
      const safeId = Math.floor(Math.random() * 1000000) + 10;
      await tx.institution.create({
        data: {
          id: safeId,
          schoolId: schoolId,
          schoolName: schoolName,
          academicYear: "2025-2026",
          currentSemester: 1,
        },
      });

      // 3. Create Default Levels
      for (const l of [1, 2, 3, 4, 5, 6]) {
        await tx.level.create({
          data: { level: l, schoolId: schoolId },
        });
      }

      // 4. Update Admin
      await tx.admin.update({
        where: { id: adminId },
        data: {
          status: "active",
          schoolId: schoolId,
          pendingSchoolName: null,
        },
      });
    });

    return { success: true };
  } catch (error: any) {
    console.error("Provisioning Error:", error);
    return { success: false, error: error.message || "Failed to provision school." };
  }
}
