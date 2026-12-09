import type { SemanticIntent } from '../semanticIntent';

type Case = readonly [language: string, utterance: string, intent: SemanticIntent, args: Record<string, string | number>];

// Frozen before any scored run. The selected entity and period were verified on
// an earlier turn, and the follow-up must use that context where appropriate.
export const semanticHoldout: readonly Case[] = [
  ['fr', 'Pour son responsable, prépare le versement de 42 DT que je viens de recevoir.', 'family_payment', { parentNameOrId: '$parent', amount: 42 }],
  ['ar', 'استلمت ٨٣ دينار من الولي المعني للعائلة، حضّر مقترح الدفع.', 'family_payment', { parentNameOrId: '$parent', amount: 83 }],
  ['derja', 'قيّدلي مقترح خلاص العايلة، الولي متاعو عطاني ٦٤ دينار.', 'family_payment', { parentNameOrId: '$parent', amount: 64 }],
  ['arabizi', 'el weli mte3ha 3tani 57 dt lel 3ayla, 7adhherli el versement', 'family_payment', { parentNameOrId: '$parent', amount: 57 }],
  ['fr', 'Prépare un reçu pour les 28,5 DT versés par cet élève.', 'student_payment', { studentNameOrId: '$student', amount: 28.5 }],
  ['ar', 'حضّر مقترح تسجيل دفعة التلميذ نفسه، وصلتني ٣١٫٥ دينار.', 'student_payment', { studentNameOrId: '$student', amount: 31.5 }],
  ['derja', 'التلميذة هاذي خلصت ٤٧ دينار، حضّرلي العملية.', 'student_payment', { studentNameOrId: '$student', amount: 47 }],
  ['arabizi', 'hiya khalset 63,25 DT; 7adhher paiement lel tilmidha bark', 'student_payment', { studentNameOrId: '$student', amount: 63.25 }],
  ['fr', 'Pour ce groupe, je voudrais les créneaux de jeudi.', 'timetable', { className: '$class', day: 'jeudi' }],
  ['ar', 'ما حصص هذا القسم يوم الاثنين؟', 'timetable', { className: '$class', day: 'lundi' }],
  ['derja', 'شنوة يقراو القسم هذا نهار الاربعا؟', 'timetable', { className: '$class', day: 'mercredi' }],
  ['arabizi', 'nafs el classe; warini planning nhar jom3a', 'timetable', { className: '$class', day: 'vendredi' }],
  ['fr', 'Pour cette élève, le règlement de la garderie est à jour ?', 'billing_status', { studentNameOrId: '$student', kind: 'GARDE' }],
  ['ar', 'هل سدد هذا التلميذ رسوم التسجيل؟', 'billing_status', { studentNameOrId: '$student', kind: 'REGISTRATION' }],
  ['derja', 'شوفلي كان الاشتراك متاع النقل تخلّص للتلميذ هذا.', 'billing_status', { studentNameOrId: '$student', kind: 'TRANSPORT' }],
  ['arabizi', 'el frais de scolarité mta3 nafs ettilmith, payé walla mazelt?', 'billing_status', { studentNameOrId: '$student', kind: 'TUITION' }],
  ['fr', 'Reprends le même mois et montre seulement ce qui est entré en caisse.', 'revenue', { period: '$period' }],
  ['derja', 'في نفس الفترة ورّيني قدّاش خرج من الصندوق.', 'expenses', { period: '$period' }],
  ['ar', 'كم مرة تغيب التلميذ نفسه منذ بداية السنة؟', 'attendance', { studentNameOrId: '$student' }],
  ['arabizi', 'a3tini note mte3 nafs el tilmith fil trimestre 3', 'grades', { studentNameOrId: '$student', term: 3 }],
];

export const semanticHoldoutContext = {
  studentId: 'fixture-student',
  parentId: 'fixture-guardian',
  className: '4D',
  period: '2026-11',
};
