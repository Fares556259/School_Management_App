import { NextRequest, NextResponse } from 'next/server';
import { authenticateMobileRequest } from '@/lib/mobileAuth';
import { parseStudentSelection, selectStudent } from '@/lib/agent/studentSelection';

export async function POST(request: NextRequest) {
  const auth = await authenticateMobileRequest(request);
  if (auth.error) return auth.error;
  if (auth.payload.userType !== 'admin') {
    return NextResponse.json({ success: false, error: 'FORBIDDEN' }, { status: 403 });
  }
  const selection = parseStudentSelection(await request.json().catch(() => null));
  if (!selection) return NextResponse.json({ success: false, error: 'INVALID_SELECTION' }, { status: 400 });

  const { userId, schoolId } = auth.payload;
  try {
    const result = await selectStudent(selection, { adminId: userId, schoolId, adminName: 'Admin', language: 'fr' });
    return NextResponse.json(result, { status: result.success ? 200 : 409, headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ success: false, error: 'SELECTION_FAILED', message: 'Impossible de charger cette sélection.' }, { status: 500 });
  }
}
