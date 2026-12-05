"use client";

import React from 'react';
import { Wallet, Receipt, TrendingUp, Activity } from 'lucide-react';
import { useLanguage } from '@/lib/translations/LanguageContext';

interface KpiCardProps {
  icon: React.ReactNode;
  iconBg: string;
  title: string;
  value: string;
  suffix?: string;
  isNegative?: boolean;
  featured?: boolean;
  extra?: React.ReactNode;
}

const KpiCard: React.FC<KpiCardProps> = ({ 
  icon,
  iconBg,
  title, 
  value, 
  suffix,
  isNegative = false,
  featured = false,
  extra
}) => {
  return (
    <div
      className={`flex min-w-0 flex-col gap-3 rounded-panel border px-3 py-3 sm:px-4 sm:py-4 ${featured ? 'border-ink-900 bg-ink-900 text-white' : 'border-ink-200 bg-white shadow-panel'}`}
    >
      <div className="flex items-center gap-2">
        <div className={`w-7 h-7 rounded-md flex items-center justify-center shrink-0 ${iconBg}`}>
          {icon}
        </div>
        <span className={`text-xs font-semibold sm:text-sm ${featured ? 'text-ink-100' : 'text-ink-600'}`}>
          {title}
        </span>
      </div>
      
      <div className="flex flex-col justify-end">
        <div className="flex items-baseline flex-wrap gap-x-1.5">
          <span className={`break-words [overflow-wrap:anywhere] text-2xl font-extrabold leading-tight tabular-nums tracking-tight sm:text-[1.75rem] ${featured ? (isNegative ? 'text-rose-300' : 'text-white') : 'text-ink-950'}`}>
            {value}
          </span>
          {suffix && (
            <span className={`text-xs font-medium ${featured ? 'text-ink-200' : 'text-ink-500'}`}>
              {suffix}
            </span>
          )}
        </div>
        {extra}
      </div>
    </div>
  );
};

export interface FinancialKpiSectionProps {
  currentIncome: number;
  prevIncome?: number;
  currentExpense: number;
  prevExpense?: number;
  currentBalance: number;
  prevBalance?: number;
  studentCount?: number;
  collectedTuition?: number;
  totalTuitionDue?: number;
  recoveryPeriod: string;
}

export default function FinancialKpiSection({
  currentIncome,
  currentExpense,
  currentBalance,
  collectedTuition,
  totalTuitionDue,
  recoveryPeriod,
}: FinancialKpiSectionProps) {
  const { t, locale } = useLanguage();
  const currency = t.adminWidgets.currency || "TND";

  const formatMoney = (val: number, forceDecimals?: boolean) => {
    const sign = val < 0 ? '-' : '';
    const abs = Math.abs(val);
    
    if (forceDecimals || abs % 1 !== 0) {
      return `${sign}${abs.toLocaleString('fr-FR', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 3,
      })}`;
    }

    return `${sign}${abs.toLocaleString('fr-FR', {
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    })}`;
  };

  // Card 4: Profit Margin (Marge bénéficiaire)
  const currentMargin = currentIncome === 0 ? 0 : (currentBalance / currentIncome) * 100;
  const isMarginNegative = currentMargin < 0;
  const formattedMargin = Math.abs(currentMargin) % 1 === 0 
    ? Math.abs(currentMargin).toFixed(0) 
    : Math.abs(currentMargin).toFixed(1);

  // Card 5: Collection / Recovery Rate
  const displayCollected = collectedTuition ?? 0;

  const displayTotalDue = totalTuitionDue ?? 0;
  const periodLabel = new Intl.DateTimeFormat(locale, {
    month: 'long', year: 'numeric', timeZone: 'UTC',
  }).format(new Date(recoveryPeriod));
  const recoveryRate = displayTotalDue > 0 ? displayCollected / displayTotalDue : null;
  const formattedRate = recoveryRate === null ? '—' : new Intl.NumberFormat(locale, {
    style: 'percent', maximumFractionDigits: 1,
  }).format(recoveryRate);

  return (
    <div className="ss-kpi-grid grid grid-cols-2 gap-2.5 sm:gap-3">
      {/* 1. Chiffre d'affaires */}
      <KpiCard 
        icon={<Wallet className="w-4 h-4 text-emerald-600 stroke-[2.2]" />}
        iconBg="bg-emerald-50 text-emerald-600"
        title={locale === 'ar' ? 'الإيرادات' : locale === 'fr' ? 'Revenus' : 'Revenue'}
        value={formatMoney(currentIncome)}
        suffix={currency}
      />

      {/* 2. Dépenses */}
      <KpiCard 
        icon={<Receipt className="w-4 h-4 text-slate-600" />}
        iconBg="bg-slate-100"
        title={t.adminWidgets.expenses || "Dépenses"}
        value={formatMoney(currentExpense)}
        suffix={currency}
      />

      {/* 3. Bénéfice net */}
      <KpiCard 
        icon={<TrendingUp className="h-4 w-4 text-ink-100" />}
        iconBg="bg-white/10"
        title={locale === 'ar' ? 'النتيجة الصافية' : locale === 'fr' ? 'Résultat net' : 'Net result'}
        value={formatMoney(currentBalance)}
        suffix={currency}
        isNegative={currentBalance < 0}
        featured
        extra={currentIncome > 0 ? <span className="mt-1 text-xs text-ink-200">{t.adminWidgets.profitMargin} · {isMarginNegative ? '−' : ''}{formattedMargin}%</span> : undefined}
      />

      {/* 5. Taux de recouvrement */}
      <KpiCard 
        icon={<Activity className="w-4 h-4 text-blue-700" />}
        iconBg="bg-blue-50"
        title={t.adminWidgets.recoveryRate || "Taux de recouvrement"}
        value={formattedRate}
        extra={
          <div className="mt-1.5 w-full space-y-1.5">
            <p className="text-xs font-medium text-slate-600">{periodLabel}</p>
            {recoveryRate !== null ? <progress aria-label={t.adminWidgets.recoveryRate} value={recoveryRate} max={1} className="block h-1.5 w-full appearance-none overflow-hidden rounded-full bg-slate-100 [&::-moz-progress-bar]:bg-blue-700 [&::-webkit-progress-bar]:bg-slate-100 [&::-webkit-progress-value]:bg-blue-700" /> : null}
            {recoveryRate !== null && <p className="text-xs leading-snug text-slate-600 tabular-nums">
              {formatMoney(displayCollected)} {currency} {locale === 'fr' ? 'encaissés sur' : locale === 'ar' ? 'محصّلة من' : 'collected of'} {formatMoney(displayTotalDue)} {currency}
            </p>}
          </div>
        }
      />
    </div>
  );
}
