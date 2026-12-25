"use client";

import { useEffect, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { useLanguage } from "@/lib/translations/LanguageContext";
import { searchHniaWebParents } from "../actions/hniaActions";

export type Guardian = { id: string; label: string };

export default function HniaParentPicker({ selected, choose }: {
  selected?: string | null;
  choose: (parent: Guardian | null) => void;
}) {
  const { t, locale } = useLanguage();
  const tr = (fr: string, en: string, ar: string) => locale === "fr" ? fr : locale === "ar" ? ar : en;
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Awaited<ReturnType<typeof searchHniaWebParents>>>();
  const [error, setError] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const term = query.trim();
  const selectHint = tr("Sélectionnez un parent ou effacez la recherche.", "Select a parent or clear the search.", "اختر وليًّا أو امسح البحث.");
  useEffect(() => {
    field.current?.setCustomValidity(term ? selectHint : "");
    setResults(undefined);
    setError(false);
    if (term.length < 2) return;
    let current = true;
    const timer = window.setTimeout(() => {
      searchHniaWebParents(term).then(rows => { if (current) setResults(rows); })
        .catch(() => { if (current) setError(true); });
    }, 250);
    return () => { current = false; clearTimeout(timer); };
  }, [term, selectHint]);

  return <div className="min-w-0">
    <span>{tr("Parent", "Parent", "الوليّ")}</span>
    {selected ? <div className="mt-2 flex min-h-11 items-center justify-between gap-2 rounded-control border border-brand-200 bg-brand-50 px-3">
      <bdi className="break-words">{selected}</bdi>
      <button type="button" className="ss-icon-button shrink-0" onClick={() => choose(null)}
        aria-label={tr("Retirer le parent", "Remove parent", "إزالة الوليّ")}><X size={16} /></button>
    </div> : <>
      <div className="relative mt-2">
        <input ref={field} name="parentSearch" className="ss-field pe-9" autoComplete="off" maxLength={100}
          aria-label={t.crud.studentProfile.searchParent} placeholder={t.crud.studentProfile.searchParent}
          value={query} onChange={e => setQuery(e.target.value)} />
        <Search size={16} aria-hidden className="pointer-events-none absolute end-3 top-3 text-ink-500" />
      </div>
      {term && <div role="status" className="mt-1 text-xs text-ink-600">
        {error ? tr("Recherche indisponible.", "Search unavailable.", "البحث غير متاح.") :
          term.length < 2 ? tr("Saisissez au moins deux caractères.", "Type at least two characters.", "أدخل حرفين على الأقل.") :
          !results ? "…" : !results.length ? tr("Aucun parent trouvé.", "No matching parent.", "لا يوجد وليّ مطابق.") : selectHint}
      </div>}
      {!!results?.length && <ul className="mt-1 max-h-44 overflow-y-auto rounded-control border border-ink-200 bg-white">
        {results.map(row => <li key={row.id}>
          <button type="button" className="flex w-full flex-wrap justify-between gap-1 px-3 py-2 text-start hover:bg-brand-50 focus:bg-brand-50"
            onClick={() => { choose({ id: row.id, label: row.label }); setQuery(""); }}>
            <bdi>{row.label}</bdi><span dir="ltr" className="text-xs text-ink-500">{row.phone}</span>
          </button>
        </li>)}
      </ul>}
    </>}
  </div>;
}
