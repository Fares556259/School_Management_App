"use client";

import Link from 'next/link';
import { ArrowUpRight, Briefcase, DoorOpen, GraduationCap, Users } from 'lucide-react';
import { useLanguage } from '@/lib/translations/LanguageContext';

export default function OperationsSnapshot({ students, teachers, staff, classes }: {
  students: number;
  teachers: number;
  staff: number;
  classes: number;
}) {
  const { t, locale } = useLanguage();
  const counts = [
    { label: t.adminWidgets.studentsEnrolled, value: students, href: '/list/students', Icon: Users },
    { label: t.adminWidgets.activeTeachers, value: teachers, href: '/list/teachers', Icon: GraduationCap },
    { label: t.adminWidgets.supportStaff, value: staff, href: '/list/staff', Icon: Briefcase },
    { label: t.adminWidgets.activeClasses, value: classes, href: '/list/classes', Icon: DoorOpen },
  ];

  return (
    <section aria-labelledby="school-overview">
      <h2 id="school-overview" className="mb-2 text-sm font-semibold text-slate-800">{t.adminWidgets.operationalSnapshot}</h2>
      <ul className="ss-kpi-grid grid grid-cols-2 gap-px overflow-hidden rounded-panel border border-ink-200 bg-ink-200">
        {counts.map(({ label, value, href, Icon }) => (
          <li key={href}>
            <Link href={href} className="group relative flex h-full min-w-0 items-start gap-2.5 bg-white px-3 py-2.5 transition-colors hover:bg-ink-50 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-600">
              <Icon aria-hidden="true" size={16} className="mt-1 hidden shrink-0 text-brand-700 sm:block" />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-lg font-bold tabular-nums text-ink-900">{value.toLocaleString(locale)}</span>
                <span className="text-xs text-ink-600">{label}</span>
              </span>
              <ArrowUpRight aria-hidden="true" size={14} className="shrink-0 text-ink-500 group-hover:text-brand-700 rtl:-scale-x-100" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
