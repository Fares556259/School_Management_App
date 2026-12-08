import prisma from "@/lib/prisma";
import { getSchoolId } from "@/lib/school";
import { getAuthenticatedUser } from "@/utils/supabase/server";

/** Student profile mutations require a server-owned admin membership. */
export async function getStudentAdminSchool(): Promise<string> {
  const user = await getAuthenticatedUser();
  if (!user) throw new Error("Not authorized to manage students.");
  const schoolId = await getSchoolId();
  const admin = await prisma.admin.findFirst({ where: { id: user.id, schoolId, status: "active", School: { status: "ACTIVE" } }, select: { id: true } });
  if (!admin) throw new Error("Not authorized to manage students.");
  return schoolId;
}

export { normalizeStudentNationalId } from "@/lib/studentIdentifier";
