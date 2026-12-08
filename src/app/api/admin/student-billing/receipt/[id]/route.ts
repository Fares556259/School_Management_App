import { NextRequest, NextResponse } from "next/server";
import { getStudentAdminSchool } from "@/lib/studentProfile";
import { studentBillingReceiptResponse } from "@/lib/pdf/studentBillingReceiptResponse";

export const dynamic = "force-dynamic";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  let schoolId: string;
  try {
    schoolId = await getStudentAdminSchool();
  } catch {
    return NextResponse.json({ error: "Not authorized" }, { status: 403 });
  }
  const { id } = await params;
  return studentBillingReceiptResponse(id, schoolId);
}
