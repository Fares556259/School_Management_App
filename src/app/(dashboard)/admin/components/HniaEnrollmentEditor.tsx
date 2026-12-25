"use client";

import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import Image from "next/image";
import { UploadCloud, X } from "lucide-react";
import { StudentProfileDialog, StudentProfileSections } from "@/components/StudentProfileDialog";
import StudentTuitionMonths from "@/components/StudentTuitionMonths";
import { useLanguage } from "@/lib/translations/LanguageContext";
import { schoolDate } from "@/lib/agent/dataAccuracy";
import { birthdayIssue, birthdayMessage } from "@/lib/agent/enrollmentValidation";
import { enrollmentPeriods, parseTuition, type TuitionOverride } from "@/lib/studentTuitionSchedule";
import type { ActionCardData } from "@/lib/agent/actionCards";
import { getHniaWebEnrollment, uploadHniaEnrollmentPhoto } from "../actions/hniaActions";
import HniaParentPicker, { type Guardian } from "./HniaParentPicker";

export type EnrollmentEdits = {
  name: string; surname: string; sex: "MALE" | "FEMALE"; className: string | null;
  birthday: string | null; nationalId: string | null; phone: string | null; address: string | null;
  customTuition: number | null; tuitionOverrides: TuitionOverride[];
  parentNameOrPhone?: string | null; img?: string | null;
};
export type EnrollmentIssue = { field: string; message: string };

export default function HniaEnrollmentEditor({ card, busy, issue, setIssue, close, review, restoreFocus }: {
  card: ActionCardData; busy: boolean; issue?: EnrollmentIssue;
  setIssue: (issue?: EnrollmentIssue) => void;
  close: () => void; review: (edits: EnrollmentEdits) => void; restoreFocus: () => void;
}) {
  const args = card.arguments ?? {};
  const { locale, t } = useLanguage();
  const tr = (fr: string, en: string, ar: string) => locale === "fr" ? fr : locale === "ar" ? ar : en;
  // The dashboard's native modal makes portals outside it inert, regardless of z-index.
  const anchor = useRef<HTMLSpanElement>(null);
  const [host, setHost] = useState<HTMLDialogElement | null>();
  useLayoutEffect(() => { setHost(anchor.current?.closest("dialog") ?? null); }, []);
  const form = useRef<HTMLFormElement>(null);
  const [options, setOptions] = useState<Awaited<ReturnType<typeof getHniaWebEnrollment>>>();
  const [loadFailed, setLoadFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [guardian, setGuardian] = useState<Guardian | null>();
  const [birthDate, setBirthDate] = useState<string>(args.birthday ?? "");
  const [special, setSpecial] = useState(args.customTuition != null);
  const [amounts, setAmounts] = useState<Record<string, string>>(() => Object.fromEntries(
    (args.tuitionOverrides ?? []).map((row: TuitionOverride) => [row.period, String(row.amount)])));
  const [photo, setPhoto] = useState<File | null>();
  const [preview, setPreview] = useState("");
  const [uploaded, setUploaded] = useState<string>();
  const [uploading, setUploading] = useState(false);
  const locked = busy || uploading;
  const today = schoolDate();
  const dateProblem = birthdayIssue(birthDate, today);
  const photoError = tr("Choisissez une photo JPEG, PNG ou WebP de 4 Mo maximum.",
    "Choose a JPEG, PNG or WebP photo up to 4 MB.", "اختر صورة JPEG أو PNG أو WebP بحجم أقصاه 4 ميغابايت.");
  const feeError = tr("Indiquez un montant de 0 à 1 000 000 DT, avec trois décimales au maximum.",
    "Enter 0 to 1,000,000 DT with up to three decimal places.", "أدخل مبلغًا من 0 إلى 1,000,000 دينار بثلاث منازل عشرية على الأكثر.");

  useEffect(() => {
    let current = true;
    setLoadFailed(false);
    getHniaWebEnrollment(args.parentNameOrPhone).then(data => { if (current) setOptions(data); })
      .catch(() => { if (current) setLoadFailed(true); });
    return () => { current = false; };
  }, [args.parentNameOrPhone, retry]);
  useEffect(() => {
    if (!photo) { setPreview(""); return; }
    const url = URL.createObjectURL(photo);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);
  useEffect(() => {
    if (!issue || locked) return;
    const field = form.current?.elements.namedItem(issue.field);
    if (field instanceof HTMLElement) {
      field.focus({ preventScroll: true });
      field.scrollIntoView({ block: "center" });
    }
  }, [issue, locked, host]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked || !options || dateProblem) return;
    const data = new FormData(event.currentTarget);
    const value = (name: string) => String(data.get(name) ?? "").trim();
    const customTuition = special ? parseTuition(value("customTuition")) : null;
    if (special && customTuition === null) return setIssue({ field: "customTuition", message: feeError });
    const tuitionOverrides: TuitionOverride[] = [];
    const periods = enrollmentPeriods();
    for (const period of Object.keys(amounts).sort()) {
      const amount = parseTuition(amounts[period]);
      if (amount === null || !periods.includes(period)) return setIssue({ field: "fee-" + period, message: amount === null ? feeError :
        tr("Décochez le mois hors année scolaire.", "Uncheck the month outside the school year.", "أزل تحديد الشهر خارج السنة الدراسية.") });
      tuitionOverrides.push({ period, amount });
    }
    let img = uploaded;
    if (photo && !img) {
      const body = new FormData();
      body.set("photo", photo);
      setUploading(true);
      try {
        const url = await uploadHniaEnrollmentPhoto(card.toolCallId, card.reviewFingerprint, body);
        if (!url) throw new Error();
        setUploaded(url);
        img = url;
      } catch {
        setIssue({ field: "img", message: tr("Photo non envoyée. Réessayez ou retirez-la.",
          "Photo upload failed. Retry or remove the photo.", "تعذر رفع الصورة. أعد المحاولة أو احذفها.") });
        return;
      } finally { setUploading(false); }
    }
    review({
      name: value("name"), surname: value("surname"), sex: value("sex") as EnrollmentEdits["sex"],
      birthday: birthDate || null, nationalId: value("nationalId") || null, className: value("className") || null,
      phone: value("phone") || null, address: value("address") || null, customTuition, tuitionOverrides,
      ...(guardian !== undefined && { parentNameOrPhone: guardian?.id ?? null }),
      ...(photo !== undefined && { img: img ?? null }),
    });
  }

  const required = <span aria-hidden className="ms-1 text-red-600">*</span>;
  const originalParent = options?.parent || args.parentName || args.parentPhone || (args.parentNameOrPhone
    ? tr("Parent à vérifier", "Check parent", "تحقق من الوليّ") : null);
  const photoUrl = photo === undefined && args.img?.startsWith(process.env.NEXT_PUBLIC_SUPABASE_URL + "/storage/v1/object/public/uploads/")
    ? args.img : preview;
  const fields: Record<string, ReactNode> = {
    name: <label>{tr("Prénom", "First name", "الاسم")}{required}
      <input name="name" required pattern=".*\S.*" maxLength={100} defaultValue={args.name} className="ss-field mt-2" />
    </label>,
    surname: <label>{tr("Nom de famille", "Last name", "اللقب")}{required}
      <input name="surname" required pattern=".*\S.*" maxLength={100} defaultValue={args.surname} className="ss-field mt-2" />
    </label>,
    birthday: <label>{tr("Date de naissance", "Birth date", "تاريخ الميلاد")}
      <input type="date" name="birthday" max={today} value={birthDate} onChange={e => setBirthDate(e.target.value)}
        aria-invalid={Boolean(dateProblem)} className="ss-field mt-2" />
      {dateProblem && <span role="alert" className="mt-1 block text-xs text-red-700">{birthdayMessage(dateProblem, locale)}</span>}
    </label>,
    sex: <label>{tr("Sexe", "Sex", "الجنس")}{required}
      <select required name="sex" defaultValue={args.sex ?? ""} className="ss-field mt-2">
        <option disabled value="">{tr("Choisir", "Select", "اختر")}</option>
        <option value="FEMALE">{tr("Fille", "Female", "أنثى")}</option>
        <option value="MALE">{tr("Garçon", "Male", "ذكر")}</option>
      </select>
    </label>,
    nationalId: <div>
      <label>{tr("Identifiant unique", "Student ID", "معرّف التلميذ")}
        <input name="nationalId" maxLength={64} defaultValue={args.nationalId} className="ss-field mt-2" aria-invalid={issue?.field === "nationalId"} />
      </label>
      <p className="mt-2 text-xs leading-5 text-ink-500">{t.crud.studentProfile.nationalIdHint}</p>
    </div>,
    img: <div>
      <span>{t.crud.fields["Profile Photo"]}</span>
      <div className="mt-2 flex items-center gap-2">
        {photoUrl && <Image src={photoUrl} width={44} height={44} unoptimized className="h-11 w-11 rounded-lg object-cover" alt={t.crud.fields["Profile Photo"]} />}
        <label className="relative flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-2 rounded-control border border-dashed border-ink-300 bg-ink-50 px-2 text-ink-700 focus-within:ring-2 focus-within:ring-brand-500">
          <UploadCloud size={16} />{t.crud.studentProfile.uploadPhoto}
          <input type="file" name="img" accept="image/jpeg,image/png,image/webp" className="absolute inset-0 w-full cursor-pointer opacity-0"
            onChange={event => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (!file) return;
              if (!file.size || file.size > 4_000_000 || !["image/jpeg","image/png","image/webp"].includes(file.type))
                return setIssue({ field: "img", message: photoError });
              setIssue(); setUploaded(undefined); setPhoto(file);
            }} />
        </label>
        {(photo || (photo === undefined && args.img)) && <button type="button" className="ss-icon-button"
          aria-label={tr("Retirer la photo", "Remove photo", "إزالة الصورة")} onClick={() => { setPhoto(null); setUploaded(undefined); setIssue(); }}><X size={16} /></button>}
      </div>
      <p className="mt-2 text-xs leading-5 text-ink-500">{t.crud.studentProfile.photoHint}</p>
    </div>,
    classId: <label>{tr("Classe", "Class", "القسم")}
      {options ? <select name="className" defaultValue={args.className || ""} className="ss-field mt-2">
        <option value="">{tr("Non affecté(e)", "Unassigned", "بدون قسم")}</option>
        {args.className && !options.classes.includes(args.className) && <option>{args.className}</option>}
        {options.classes.map(name => <option key={name}>{name}</option>)}
      </select> : <span className="block text-xs">…</span>}
    </label>,
    parentId: <HniaParentPicker selected={guardian === undefined ? originalParent : guardian?.label}
      choose={parent => { setGuardian(parent); setIssue(); }} />,
    phone: <label>{t.crud.fields.Phone}
      <input type="tel" name="phone" maxLength={40} defaultValue={args.phone} className="ss-field mt-2" aria-invalid={issue?.field === "phone"} />
    </label>,
    address: <label className="sm:col-span-2">{t.crud.fields.Address}
      <input name="address" maxLength={250} defaultValue={args.address} className="ss-field mt-2" />
    </label>,
    customTuition: <div>
      <label className="flex cursor-pointer items-center gap-2">
        <input className="h-4 w-4 accent-brand-600" type="checkbox" checked={special} onChange={e => setSpecial(e.target.checked)} />
        {t.crud.fields["Special Tuition Rate"]}
      </label>
      <input type="text" inputMode="decimal" dir="ltr" aria-label={t.crud.fields["Special Tuition Rate"] + " (DT)"}
        required={special} disabled={!special} name="customTuition" placeholder="0.00" defaultValue={args.customTuition ?? ""}
        className="ss-field mt-3 disabled:bg-ink-50" />
    </div>,
  };

  if (host === undefined) return <span hidden ref={anchor} />;
  return <StudentProfileDialog container={host} mode="create" open busy={locked} onOpenChange={open => { if (!open) close(); }} restoreFocus={restoreFocus}>
    <form ref={form} className="flex min-h-0 flex-1 flex-col text-sm text-ink-900" onSubmit={submit}
      onInput={() => { if (issue) setIssue(); }}>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-6 sm:px-7">
        <fieldset className="min-w-0" disabled={locked}>
          <StudentProfileSections renderField={name => <div key={name} className="contents">{fields[name]}</div>} />
          <StudentTuitionMonths values={amounts} onChange={setAmounts} />
        </fieldset>
      </div>
      {issue && <p role="alert" className="bg-red-50 px-5 py-2 text-sm text-red-800">{issue.message}</p>}
      {loadFailed && <button type="button" className="ss-button-secondary" onClick={() => setRetry(n => n + 1)}>
        {tr("Recharger les classes", "Reload classes", "إعادة تحميل الأقسام")}</button>}
      <footer className="flex shrink-0 flex-wrap items-center gap-2 border-t border-ink-200 bg-ink-50 px-5 py-4 sm:px-7">
        <span className="me-auto hidden text-xs text-ink-500 sm:block">{t.crud.studentProfile.requiredHint}</span>
        <button type="button" disabled={locked} className="ss-button-secondary" onClick={close}>{tr("Retour", "Back", "رجوع")}</button>
        <button type="submit" disabled={locked || !options || Boolean(dateProblem)} className="ss-button-primary">
          {uploading ? tr("Envoi…", "Uploading…", "جارٍ الرفع…") : tr("Vérifier", "Review changes", "مراجعة")}
        </button>
      </footer>
    </form>
  </StudentProfileDialog>;
}
