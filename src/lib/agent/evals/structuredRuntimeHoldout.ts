import type { SemanticIntent } from '../semanticIntent';

type Plan = { intent: SemanticIntent; tool: string; args: Record<string, string | number> };
type Template = { language: string; scenario: string; turns: [string, string]; expected: Plan | null };

// The topics and challenges are authored separately; each is tested across
// 16 different synthetic records. Frozen before the first provider call.
const templates: Template[] = [
  { language: 'fr', scenario: 'grades', turns: ['Ouvre le dossier de {name}.', 'Pour la même personne, donne les notes du premier trimestre.'],
    expected: { intent: 'grades', tool: 'get_student_grades', args: { studentNameOrId: '$student', term: 1 } } },
  { language: 'ar', scenario: 'attendance', turns: ['افتح سجل {name}.', 'هل توجد غيابات أو تأخير للتلميذ نفسه؟'],
    expected: { intent: 'attendance', tool: 'get_student_attendance_history', args: { studentNameOrId: '$student' } } },
  { language: 'derja', scenario: 'billing', turns: ['جيبلي ملف {name}.', 'التلميذ هذا خلص النقل وإلا مازال؟'],
    expected: { intent: 'billing_status', tool: 'get_student_billing', args: { studentNameOrId: '$student', kind: 'TRANSPORT' } } },
  { language: 'arabizi', scenario: 'timetable', turns: ['wareeni classe {class}.', 'nafs el classe; fama cours nhar khmis?'],
    expected: { intent: 'timetable', tool: 'get_class_timetable', args: { className: '$class', day: 'jeudi' } } },
  { language: 'mixed', scenario: 'timetable_voice', turns: ['L’emploi du temps de {class}.', 'Show planning mta3 nafs classe nhar larba3, le micro a coupé à la fin.'],
    expected: { intent: 'timetable', tool: 'get_class_timetable', args: { className: '$class', day: 'mercredi' } } },
  { language: 'fr', scenario: 'revenue', turns: ['Regarde les dépenses de {period}.', 'Et les recettes encaissées sur exactement cette période ?'],
    expected: { intent: 'revenue', tool: 'get_incomes', args: { period: '$period' } } },
  { language: 'derja', scenario: 'expenses', turns: ['وريني المداخيل في {period}.', 'وفي نفس الشهر قدّاش خرج من الكاسة؟'],
    expected: { intent: 'expenses', tool: 'get_expenses', args: { period: '$period' } } },
  { language: 'ar', scenario: 'billing', turns: ['اعرض ملف {name}.', 'هل دفع رسوم الحضانة للتلميذ نفسه؟'],
    expected: { intent: 'billing_status', tool: 'get_student_billing', args: { studentNameOrId: '$student', kind: 'GARDE' } } },
  { language: 'fr', scenario: 'ambiguous_name', turns: ['Il y a deux élèves prénommés {first}.', 'Ouvre celui que je voulais dire.'], expected: null },
  { language: 'ar', scenario: 'new_name', turns: ['افتح سجل {name}.', 'لا، اعرض الغياب لتلميذ آخر اسمه {other}.'], expected: null },
  { language: 'mixed', scenario: 'correction', turns: ['Propose 42 DT pour {name}.', 'Non, finalment ٤٨ دينار، نفس الشهر.'], expected: null },
  { language: 'arabizi', scenario: 'switch', turns: ['7adhher paiement l {name}.', 'khalli paiement taw, nheb na3mel annonce lel parents.'], expected: null },
  { language: 'derja', scenario: 'voice_ambiguity', turns: ['نحب نشوف تلميذ في {class}.', 'قال الميكرو خلص [ما يتسمعش الاسم] أربعين ولا أربعة.'], expected: null },
  { language: 'fr', scenario: 'family_proposal', turns: ['Montre le parent de {name}.', 'Son responsable a donné 66 DT, prépare le versement familial.'], expected: null },
];

const fixtures = [
  ['Rania','Khelifi'], ['Sami','Jaziri'], ['Yosra','Dhouib'], ['Mehdi','Ayadi'],
  ['Ines','Brahmi'], ['Wassim','Gharbi'], ['Amel','Mansour'], ['Nizar','Kacem'],
  ['Leïla','Chargui'], ['Seif','Mabrouk'], ['علي','بوعلاق'], ['مريم','السالمي'],
  ['رانيا','العرفاوي'], ['أنيس','الجبالي'], ['سارة','النفاتي'], ['آمنة','العبيدي'],
];
export const structuredRuntimeHoldout = fixtures.flatMap(([first,last], fixture) =>
  templates.map((template, variant) => {
    const values: Record<string,string> = { name: first + ' ' + last, first, other: fixtures[(fixture + 1) % fixtures.length].join(' '),
      class: `${1 + fixture % 6}${'ABCD'[fixture % 4]}`, period: `2026-${String(3 + fixture % 10).padStart(2, '0')}` };
    const replace = (turn: string) => turn.replace(/\{(\w+)\}/g, (_, key) => values[key]);
    const ready = !['ambiguous_name','correction','switch','voice_ambiguity'].includes(template.scenario);
    return { id: `p6-${fixture}-${variant}`, language: template.language, scenario: template.scenario,
      turns: template.turns.map(replace), expected: template.expected,
      state: ready ? { studentId: `student-${fixture}`, parentId: `parent-${fixture}`, className: values.class, period: values.period } : {},
    };
  }),
);
