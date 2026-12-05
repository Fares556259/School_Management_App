"use client";

import Link from 'next/link';
import { Plus, ChevronDown } from 'lucide-react';
import { useLanguage } from '@/lib/translations/LanguageContext';

export default function QuickActionBar() {
  const { t, locale } = useLanguage();

  return (
    <details className="relative">
      <summary className="ss-button-primary min-h-11 cursor-pointer list-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700 [&::-webkit-details-marker]:hidden">
        <Plus size={16} aria-hidden="true" />
        {locale === 'fr' ? 'Nouvelle opération' : locale === 'ar' ? 'عملية جديدة' : 'New transaction'}
        <ChevronDown size={14} aria-hidden="true" />
      </summary>
      <div className="ss-panel absolute start-0 z-30 mt-2 grid min-w-max gap-1 p-1 shadow-overlay sm:start-auto sm:end-0">
        <Link className="rounded-md px-3 py-2 text-sm hover:bg-slate-100" href="/list/incomes?add=true">{t.adminWidgets.addIncome}</Link>
        <Link className="rounded-md px-3 py-2 text-sm hover:bg-slate-100" href="/list/expenses?add=true">{t.adminWidgets.addExpense}</Link>
      </div>
    </details>
  );
}
