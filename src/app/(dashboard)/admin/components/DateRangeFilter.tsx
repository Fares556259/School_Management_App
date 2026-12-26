"use client";

import React, { useState, useEffect, useRef, useTransition } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Calendar, X, Loader2 } from 'lucide-react';
import { useLanguage } from '@/lib/translations/LanguageContext';
import { DateRangePicker, createStaticRanges } from 'react-date-range';
import { startOfMonth, endOfMonth, format, parseISO } from 'date-fns';
import { dashboardPresets, pickerDay } from '@/lib/dashboardPresets';
import 'react-date-range/dist/styles.css';
import 'react-date-range/dist/theme/default.css';
import { ar, fr, enUS } from 'date-fns/locale';

interface DateRangeFilterProps {
  activeStartDate?: string;
  activeEndDate?: string;
}

const DateRangeFilter: React.FC<DateRangeFilterProps> = ({ activeStartDate, activeEndDate }) => {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [isOpen, setIsOpen] = useState(false);
  const [calendarMonths, setCalendarMonths] = useState(1);
  const { locale } = useLanguage();
  const { today, presets, inputs } = dashboardPresets(locale);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const dfnsLocale = locale === 'ar' ? ar : locale === 'fr' ? fr : enUS;

  const initialStartDate = activeStartDate ? parseISO(activeStartDate) : startOfMonth(today);
  const initialEndDate = activeEndDate ? parseISO(activeEndDate) : endOfMonth(today);

  const [isPending, startTransition] = useTransition();
  const [state, setState] = useState([
    {
      startDate: initialStartDate,
      endDate: initialEndDate,
      key: 'selection'
    }
  ]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    const media = window.matchMedia("(min-width: 1280px)");
    const update = () => setCalendarMonths(media.matches ? 2 : 1);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setIsOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [isOpen]);

  const handleApply = () => {
    const params = new URLSearchParams(searchParams.toString());
    params.set('start', pickerDay(state[0].startDate));
    params.set('end', pickerDay(state[0].endDate));
    params.delete('month');
    params.delete('year');
    params.delete('timeFilter');
    setIsOpen(false);
    startTransition(() => {
      router.push(`?${params.toString()}`, { scroll: false });
    });
  };

  const clearFilter = (e: React.MouseEvent) => {
    e.stopPropagation();
    const params = new URLSearchParams(searchParams.toString());
    params.delete('start');
    params.delete('end');
    params.delete('month');
    params.delete('year');
    params.delete('timeFilter');
    setState([{ startDate: startOfMonth(today), endDate: endOfMonth(today), key: 'selection' }]);
    setIsOpen(false);
    startTransition(() => {
      router.push(`?${params.toString()}`, { scroll: false });
    });
  };

  const isFiltered = !!(activeStartDate && activeEndDate);

  return (
    <div className="relative flex items-center gap-1" ref={containerRef}>
      <button 
        type="button"
        ref={triggerRef}
        aria-expanded={isOpen}
        onClick={() => {
          if (!isOpen) setState([{ startDate: initialStartDate, endDate: initialEndDate, key: "selection" }]);
          setIsOpen(!isOpen);
        }}
        className={`ss-button-secondary min-h-11 text-start ${isFiltered ? 'border-brand-300 bg-brand-50' : ''}`}
      >
        {isPending ? <Loader2 size={16} aria-hidden="true" className="shrink-0 animate-spin" /> : <Calendar size={16} aria-hidden="true" className="shrink-0" />}
        <span className="text-sm font-medium">
          {isFiltered ? `${format(initialStartDate, 'PP', {locale: dfnsLocale})} – ${format(initialEndDate, 'PP', {locale: dfnsLocale})}` : locale === 'fr' ? 'Toutes les dates' : locale === 'ar' ? 'كل التواريخ' : 'All dates'}
        </span>
      </button>
      {isFiltered ? (
        <button type="button" onClick={clearFilter} aria-label={locale === 'fr' ? 'Effacer la période' : locale === 'ar' ? 'إلغاء تحديد الفترة' : 'Clear date range'} className="rounded-lg p-2 text-slate-600 hover:bg-slate-100">
          <X size={16} aria-hidden="true" />
        </button>
      ) : null}

      {isOpen && (
        <div className="ss-dialog ss-date-picker fixed inset-x-3 top-20 z-50 mx-auto flex max-h-[calc(100dvh-6rem)] max-w-md flex-col overflow-hidden xl:top-24 xl:w-max xl:max-w-[calc(100vw-2rem)] xl:max-h-[calc(100dvh-7rem)]">
          <div className="min-h-0 overflow-auto" tabIndex={0}>
            <DateRangePicker
              onChange={(item: any) => setState([item.selection])}
              moveRangeOnFirstSelection={false}
              months={calendarMonths}
              ranges={state}
              direction="horizontal"
              locale={dfnsLocale}
              rangeColors={['#2563eb']}
              staticRanges={createStaticRanges(presets)}
              inputRanges={inputs}
            />
          </div>
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-ink-100 bg-ink-50 p-3">
             <div className="text-sm font-medium text-ink-700">
                {format(state[0].startDate, 'MMM d', {locale: dfnsLocale})} - {format(state[0].endDate, 'MMM d', {locale: dfnsLocale})}
             </div>
             <div className="flex gap-2">
                <button type="button" onClick={() => { setIsOpen(false); triggerRef.current?.focus(); }} className="ss-button-secondary">
                   {locale === "fr" ? "Annuler" : locale === "ar" ? "إلغاء" : "Cancel"}
                </button>
                <button type="button" onClick={handleApply} className="ss-button-primary">
                   {locale === "fr" ? "Appliquer" : locale === "ar" ? "تطبيق" : "Apply"}
                </button>
             </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default DateRangeFilter;
