type Language = 'fr' | 'ar' | 'derja' | 'arabizi';
type ScenarioDefinition = {
  tool: string;
  mode: 'read' | 'proposal';
  args: Record<string, string | number>;
  setup: Record<Language, string>;
  turns: Record<Language, [string, string]>;
};

const studentSetup = {
  fr: 'Ouvre la fiche de {student}.', ar: 'افتح ملف التلميذ {student}.',
  derja: 'حلّلي الدوسي متاع {student}.', arabizi: '7ellili dossier mta3 {student}.',
};
const classSetup = {
  fr: 'Montre la classe {class}.', ar: 'اعرض القسم {class}.',
  derja: 'ورّيني الكلاس {class}.', arabizi: 'warrini classe {class}.',
};
const financeSetup = {
  fr: 'Montre les recettes pour {period}.', ar: 'اعرض الإيرادات للفترة {period}.',
  derja: 'ورّيني مداخيل {period}.', arabizi: 'warrini madakhil {period}.',
};

const definitions: ScenarioDefinition[] = [
  { tool: 'get_student_attendance_history', mode: 'read', args: {studentNameOrId: '$student'}, setup: studentSetup, turns: {
    fr: ['Et ses absences depuis septembre ?', 'Combien de retards a-t-elle accumulés cette année ?'],
    ar: ['وما سجل غيابه منذ سبتمبر؟', 'كم مرة تأخر هذا التلميذ منذ بداية السنة؟'],
    derja: ['وقدّاش غاب من سبتمبر؟', 'شنوّة حكاية التأخيرات متاعو هالسنة؟'],
    arabizi: ['w 9addech ghab men septembre?', 'chnowa retard mte3ou belkol hal 3am?'],
  } },
  { tool: 'get_student_grades', mode: 'read', args: {studentNameOrId: '$student', term: 2}, setup: studentSetup, turns: {
    fr: ['Ses notes du deuxième trimestre ?', 'Affiche son bulletin de la deuxième période.'],
    ar: ['ما درجاته في الفصل الثاني؟', 'أريد علامات نفس التلميذ في الثلاثي الثاني.'],
    derja: ['هات النوت متاعو في التريماستر الثاني.', 'ونتايج نفس التلميذ في الثلاثي الثاني؟'],
    arabizi: ['a3tini notetou fil trimestre 2', 'w nata2ej nafs ettilmith fi theni trimestre?'],
  } },
  { tool: 'get_class_timetable', mode: 'read', args: {className: '$class', day: 'mardi'}, setup: classSetup, turns: {
    fr: ['Son planning du mardi ?', 'Pour ce groupe, affiche les cours du mardi.'],
    ar: ['ما جدول هذا القسم يوم الثلاثاء؟', 'أرني حصص القسم نفسه يوم الثلاثاء.'],
    derja: ['والبلانينغ متاعهم نهار الثلاثاء؟', 'القسم هذا شنو يقرا نهار الثلاث؟'],
    arabizi: ['w planninghom nhar thleth?', 'nafs el classe chnowa ya9ra nhar ethleth?'],
  } },
  { tool: 'get_student_billing', mode: 'read', args: {studentNameOrId: '$student', kind: 'TRANSPORT'}, setup: studentSetup, turns: {
    fr: ['A-t-elle réglé son transport ?', 'Montre uniquement les frais de bus pour cet élève.'],
    ar: ['هل دفع رسوم النقل؟', 'أرني رسوم الحافلة فقط للتلميذ نفسه.'],
    derja: ['خلّص الكار وإلا لا؟', 'ورّيني كان خلاص النقل متاع نفس التلميذ.'],
    arabizi: ['khalles el car walla le?', 'warrini ken frais transport mte3ou'],
  } },
  { tool: 'record_payment', mode: 'proposal', args: {studentNameOrId: '$student', amount: 35}, setup: studentSetup, turns: {
    fr: ['Prépare un encaissement de 35 DT pour cette élève.', 'Pour le même élève, j’ai reçu 35 dinars.'],
    ar: ['حضّر تسجيل دفعة 35 دينارًا لهذا التلميذ.', 'استلمت 35 دينارًا من التلميذ نفسه.'],
    derja: ['حضّرلي خلاص 35 دينار للتلميذ هذا.', 'نفس التلميذ خلّصني خمسة وثلاثين دينار.'],
    arabizi: ['7adhherli paiement 35 dt lel tilmith hedha', 'nafs ettilmith khallasni 35 dinar'],
  } },
  { tool: 'get_expenses', mode: 'read', args: {period: '$period'}, setup: financeSetup, turns: {
    fr: ['Montre les dépenses pour la même période.', 'Et côté dépenses, sur ces mêmes dates ?'],
    ar: ['اعرض المصروفات للفترة نفسها.', 'وما النفقات في تلك الفترة؟'],
    derja: ['وتوّا الديپونس في نفس الفترة.', 'قدّاش صرفنا في نفس المدة؟'],
    arabizi: ['w depenses fi nafs el periode?', '9addech srefna fi nafs el modda?'],
  } },
  { tool: 'get_incomes', mode: 'read', args: {period: '$period'}, setup: financeSetup, turns: {
    fr: ['Reviens aux encaissements du même mois.', 'Affiche les recettes sur cette période.'],
    ar: ['ارجع إلى المقبوضات في الشهر نفسه.', 'اعرض إيرادات هذه الفترة.'],
    derja: ['ارجع للمداخيل في نفس الشهر.', 'هات المداخيل في هالفترة.'],
    arabizi: ['arja3 lel madakhil nafs echhar', 'a3tini les recettes fi hal periode'],
  } },
  { tool: 'record_parent_payment', mode: 'proposal', args: {parentNameOrId: '$parent', amount: 70}, setup: studentSetup, turns: {
    fr: ['Prépare un versement familial de 70 DT pour son parent.', 'Sa famille a versé 70 dinars, prépare la proposition.'],
    ar: ['حضّر دفعة عائلية بقيمة 70 دينارًا لوليّه.', 'دفع ولي هذا التلميذ 70 دينارًا، حضّر العملية.'],
    derja: ['الولي متاعو خلّص سبعين دينار للعائلة، حضّرلي العملية.', 'قيّدلي اقتراح خلاص العائلة بسبعين دينار.'],
    arabizi: ['weli mte3ou khalles 70 dt lel 3ayla, 7adhher', '7adhher versement mta3 el famille b 70 dinar'],
  } },
];

const fixtures = [
  { student: 'Mariem Ben Ali', class: '1A', period: '2026-10' },
  { student: 'آدم المنصوري', class: '2B', period: '2026-11' },
  { student: 'Nour Trabelsi', class: '3C', period: '2027-01' },
  { student: 'ياسمين بن صالح', class: '4A', period: '2027-02' },
  { student: 'Emna Gharbi', class: '5B', period: '2027-03' },
];

export const conversationScenarios = fixtures.flatMap((fixture, fixtureIndex) =>
  definitions.flatMap((definition, domainIndex) =>
    (Object.keys(definition.turns) as Language[]).flatMap(language =>
      definition.turns[language].map((turn, variant) => ({
        id: `${fixtureIndex}-${domainIndex}-${language}-${variant}`,
        split: fixtureIndex === fixtures.length - 1 || variant === 1 ? 'holdout' : 'development',
        language,
        turns: [definition.setup[language].replace(/\{(student|class|period)\}/g, (_, field: keyof typeof fixture) => fixture[field]), turn],
        expected: { tool: definition.tool, mode: definition.mode, args: definition.args },
        context: { studentId: `s-${fixtureIndex}`, parentId: `p-${fixtureIndex}`, classId: fixtureIndex + 1, period: fixture.period },
        className: fixture.class,
      })),
    ),
  ),
);
