import { NextRequest, NextResponse } from 'next/server';
import { getSchoolYearMonths } from '@/lib/dateUtils';
import prisma from '@/lib/prisma';
import { authenticateMobileRequest } from '@/lib/mobileAuth';

export async function GET(request: NextRequest) {
  const auth = await authenticateMobileRequest(request);
  if (auth.error) return auth.error;
  if (auth.payload.userType !== 'admin') {
    return NextResponse.json({ error: 'FORBIDDEN' }, { status: 403 });
  }
  const { schoolId } = auth.payload;
  const query = request.nextUrl.searchParams.get('parent')?.trim().slice(0, 80);
  if (query && query.length >= 2) {
    const parents = await prisma.parent.findMany({
      where: { schoolId, AND: query.split(/\s+/).slice(0, 5).map(part => ({ OR: [
        { name: { contains: part, mode: 'insensitive' } },
        { surname: { contains: part, mode: 'insensitive' } },
        { phone: { contains: part } },
      ] })) },
      select: { id: true, name: true, surname: true },
      orderBy: [{ surname: 'asc' }, { name: 'asc' }, { id: 'asc' }],
      take: 20,
    });
    return NextResponse.json({ parents }, { headers: { 'Cache-Control': 'no-store' } });
  }
  const classes = await prisma.class.findMany({
    where: { schoolId }, select: { id: true, name: true }, orderBy: { name: 'asc' },
  });
  return NextResponse.json({ classes, tuitionPeriods: getSchoolYearMonths() }, { headers: { 'Cache-Control': 'no-store' } });
}
