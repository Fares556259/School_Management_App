import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { authenticateMobileRequest } from "@/lib/mobileAuth";
import { studentBillingReceiptResponse } from "@/lib/pdf/studentBillingReceiptResponse";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authenticateMobileRequest(request);
  if (auth.error) return auth.error;
  if (auth.payload.userType !== "admin") {
    return NextResponse.json({ error: "Not authorized" }, { status: 403 });
  }

  const { id } = await params;
  if (request.nextUrl.searchParams.get("view") === "cashbook") {
    const entries = await prisma.income.findMany({
      where: { schoolId: auth.payload.schoolId, referenceType: "StudentBillingReceipt", referenceId: id },
      orderBy: { id: "asc" },
      select: { title: true, amount: true, date: true },
    });
    if (!entries.length) return NextResponse.json({ error: "Cashbook entries not found" }, { status: 404 });
    return NextResponse.json({ entries }, { headers: { "Cache-Control": "private, no-store" } });
  }

  const response = await studentBillingReceiptResponse(id, auth.payload.schoolId);
  if (!response.ok) return response;

  return NextResponse.json({
    pdfBase64: Buffer.from(await response.arrayBuffer()).toString("base64"),
  }, { headers: { "Cache-Control": "private, no-store" } });
}
