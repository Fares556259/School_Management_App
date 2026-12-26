import { tuitionMonthLabel } from '../studentTuitionSchedule';
import { outputText } from './outputLanguage';

export function enrollmentFields(args: Record<string, any>, language?: string) {
  const tr = (fr: string, en: string, ar: string) => outputText(language, fr, en, ar);
  const rows: { label: string; value: string }[] = [];
  const add = (label: string, value: string | number | undefined) => {
    if (value != null && value !== '') rows.push({ label, value: String(value) });
  };
  add(tr('Prénom', 'First name', 'الاسم'), args.name || '—');
  add(tr('Nom de famille', 'Last name', 'اللقب'), args.surname || '—');
  add(tr('Sexe', 'Sex', 'الجنس'), args.sex === 'MALE' ? tr('Garçon', 'Male', 'ذكر') :
    args.sex === 'FEMALE' ? tr('Fille', 'Female', 'أنثى') : '—');
  add(tr('Date de naissance', 'Birth date', 'تاريخ الميلاد'), args.birthday);
  add(tr('Identifiant unique', 'Student ID', 'معرّف التلميذ'), args.nationalId);
  add(tr('Classe', 'Class', 'القسم'), args.className || tr('Non assignée', 'Unassigned', 'بدون قسم'));
  const terms = args.enrollmentTerms;
  add(tr('Niveau', 'Level', 'المستوى'), terms?.level ?? args.levelNumber);
  add(tr('Parent', 'Parent', 'الوليّ'), args.parentName);
  if (!args.parentName && args.parentNameOrPhone) add(tr('Parent lié', 'Linked parent', 'الوليّ المرتبط'), args.parentNameOrPhone);
  add(tr('Téléphone du parent', 'Parent phone', 'هاتف الوليّ'), args.parentPhone || (terms?.guardianPhoneSuffix ? '••••' + terms.guardianPhoneSuffix : undefined));
  add(tr('Téléphone élève', 'Student phone', 'هاتف التلميذ'), args.phone);
  add(tr('Adresse', 'Address', 'العنوان'), args.address);
  if (args.img) add(tr('Photo', 'Photo', 'الصورة'), tr('Photo jointe', 'Attached', 'مرفقة'));
  add(tr('Frais mensuels', 'Monthly tuition', 'المعلوم الشهري'), args.customTuition != null
    ? args.customTuition + ' DT' : tr('Standard', 'Default', 'عادي') + (terms ? ' · ' + terms.tuition + ' DT' : ''));
  if (terms?.halfMonths) add(tr('Septembre et juin', 'September and June', 'سبتمبر وجوان'),
    tr('Demi-tarif sauf dérogation', 'Half rate unless overridden', 'نصف المعلوم ما لم يُعدّل'));
  if (terms) {
    const fee = terms.registration;
    add(tr('Inscription annuelle', 'Annual registration', 'التسجيل السنوي'), fee
      ? fee.amount + ' DT · ' + fee.academicYear + ' · ' + (fee.dueNow
        ? tr('Échéance créée automatiquement', 'Charge created automatically', 'تُضاف تلقائيًا')
        : tr('À la rentrée', 'At school year start', 'عند العودة المدرسية'))
      : tr('Désactivée', 'Disabled', 'معطّل'));
    add(tr('Encaissement', 'Collection', 'الدفع'), tr('Aucun paiement', 'No payment', 'لا دفع'));
  }
  for (const row of args.tuitionOverrides ?? []) {
    add(tr('Tarif', 'Tuition', 'المعلوم') + ' ' + tuitionMonthLabel(row.period, language), row.amount + ' DT');
  }
  return rows;
}
