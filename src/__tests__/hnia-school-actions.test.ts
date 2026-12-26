import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseSchoolDraft, missingField } from '../lib/agent/schoolActionDraft';

test('profile details are facts, never inferred from a test instruction, sex or address default', () => {
  const parent = parseSchoolDraft('Ajoute un parent de test synthétique')!;
  assert.deepEqual(parent.args, {});
  assert.deepEqual(parseSchoolDraft('Je veux ajouter un parent de test synthétique. Quelles informations te faut-il ? Ne crée rien pour le moment.'), parent);
  assert.equal(parseSchoolDraft('Donne-moi la liste des enseignants', parent), null);
  assert.equal(parseSchoolDraft('Donne-moi le nom du parent', parent), null);
  assert.equal(parseSchoolDraft('Je veux inscrire un élève : prénom Lina, nom Essai, classe 2A')?.args.surname, 'Essai');
  assert.match(missingField(parent), /prénom.*nom.*téléphone/u);
  assert.deepEqual(parseSchoolDraft('prénom QA, nom HniaTest, téléphone 00000000', parent)?.args,
    { name: 'QA', surname: 'HniaTest', phone: '00000000' });
  assert.deepEqual(parseSchoolDraft('Zid weli esmou QA, laqab HniaTest, tel 00000000')?.args,
    { name: 'QA', surname: 'HniaTest', phone: '00000000' });
  const student = parseSchoolDraft('Ajoute un élève de test synthétique : prénom QAÉlève, nom HniaTest, né le 01/01/2018, classe 1A, parent QA HniaTest. Ne contacte personne.')!;
  assert.deepEqual(student.args, { name: 'QAÉlève', surname: 'HniaTest', birthday: '2018-01-01', className: '1A', guardianQuery: 'QA HniaTest' });
  const changed = parseSchoolDraft('sexe garçon, classe 1A, né le 01/01/2018, parent QA HniaTest. Montre le récapitulatif complet sans créer encore', student);
  assert.deepEqual(changed?.args, { ...student.args, sex: 'MALE' });
  assert.equal(parseSchoolDraft('Quelle est la classe de QA ?', student), null);
  assert.equal(parseSchoolDraft('Prénom QA, nom HniaTest'), null);
  assert.deepEqual(parseSchoolDraft('زيد تلميذ الاسم علي، اللقب تجريبي، جنس ولد، قسم 1A، ولي سالم تجريبي')?.args,
    { name: 'علي', surname: 'تجريبي', sex: 'MALE', className: '1A', guardianQuery: 'سالم تجريبي' });
  assert.deepEqual(parseSchoolDraft('زيد ولي الاسم سالم، اللقب تجريبي، هاتف 00000000')?.args,
    { name: 'سالم', surname: 'تجريبي', phone: '00000000' });
});

test('date and standalone sex are separate fields across turns, including corrections', () => {
  const prefix = 'Ajoute un élève : prénom Ali, nom Essai, ';
  const full = parseSchoolDraft(prefix + 'né le 01/01/2018, garçon, classe 1A, parent Sami Test')!;
  assert.deepEqual(full.args, { name: 'Ali', surname: 'Essai', birthday: '2018-01-01', sex: 'MALE',
    className: '1A', guardianQuery: 'Sami Test' });
  assert.equal(missingField(full), null);
  const corrected = parseSchoolDraft('Correction : née le 29/02/2020, fille', full)!;
  assert.deepEqual(corrected.args, { ...full.args, birthday: '2020-02-29', sex: 'FEMALE' });
  for (const date of ['31/02/2018', '29/02/2019', '01/01/2999']) {
    const invalid = parseSchoolDraft(prefix + 'né le ' + date + ', garçon')!;
    assert.match(missingField(invalid)!, /date de naissance/);
    assert.equal(invalid.args.sex, 'MALE');
    const fixed = parseSchoolDraft('01/01/2018', invalid)!;
    assert.equal(fixed.args.birthday, '2018-01-01');
    assert.equal(fixed.args.sex, 'MALE');
  }
  const unknown = parseSchoolDraft(prefix + 'née le 01/01/2018')!;
  assert.equal(unknown.args.sex, undefined);
  assert.equal(parseSchoolDraft('garçon', unknown)?.args.birthday, '2018-01-01');
  assert.equal(parseSchoolDraft(prefix + 'garçon, fille, classe 1A')?.args.sex, undefined);
  assert.equal(parseSchoolDraft('Ajoute un élève : prénom Ali, nom Garçon, classe 1A')?.args.sex, undefined);
});

test('explicit update and preview formulations collect the same target and change', () => {
  const a = parseSchoolDraft('Pour le parent de test QA HniaTest, remplace l’adresse par Adresse test Hnia. Ne contacte personne. Montre l’aperçu sans modifier pour l’instant.');
  const b = parseSchoolDraft('Modifie l’adresse du parent de test QA HniaTest : Adresse test Hnia. Ne contacte personne.');
  assert.deepEqual(a, { name: 'update_parent', args: { guardianQuery: 'QA HniaTest', address: 'Adresse test Hnia' } });
  assert.deepEqual(a, b);
  assert.deepEqual(parseSchoolDraft('Baddel adresse mta3 weli QA HniaTest : Adresse test Hnia'), a);
});

test('expense corrections retain the title, date and category, reject ambiguity and invalid money', () => {
  const initial = parseSchoolDraft('Ajoute une dépense de test synthétique intitulée TEST HNIA - correction, pour 3,111 DT, catégorie Autre, le 26/12/2026.')!;
  assert.deepEqual(initial.args, { title: 'TEST HNIA - correction', amount: 3.111, category: 'Autre', date: '2026-12-26' });
  const revised = parseSchoolDraft('Correction : le montant est 4,222 DT, pas 3,111 DT. Ne crée rien ; montre le nouvel aperçu.', initial)!;
  assert.deepEqual(revised.args, { ...initial.args, amount: 4.222 });
  assert.equal(parseSchoolDraft('زيد مصروف نقل ب 42 دينار، صنف أخرى')?.args.amount, 42);
  assert.equal(parseSchoolDraft('Zid masrouf transport b 1 234,222 DT, catégorie Autre')?.args.amount, 1234.222);
  for (const value of ['-1 DT', '- 1 DT', '− 1 DT', '0 DT', '1,1234 DT', '10 EUR', '5 DT et 6 DT']) {
    const record = parseSchoolDraft('Correction : ' + value, initial)!;
    assert.match(missingField(record), /montant/u, value);
    assert.equal(record.args.amount, undefined);
  }
  assert.match(missingField(parseSchoolDraft('date 31/02/2026', initial)!), /date/);
  assert.equal(parseSchoolDraft('Caisse du 25/12/2026', initial), null);
});

test('preview qualifiers and unrelated requests cannot supply identity or contact details', () => {
  const parent = parseSchoolDraft('Je voudrais préparer la création d’un parent fictif, sans l’enregistrer ni contacter personne.')!;
  assert.deepEqual(parent, { name: 'create_parent', args: {} });
  assert.equal(parseSchoolDraft('Liste des élèves sans parent', parent), null);
  assert.deepEqual(parseSchoolDraft('adresse Rue 20000001', parent)?.args, { address: 'Rue 20000001' });
  assert.deepEqual(parseSchoolDraft('Ali Ben Test et téléphone +216 20 000 001. Prépare l’aperçu sans enregistrer.', parent)?.args,
    { name: 'Ali', surname: 'Ben Test', phone: '+216 20 000 001' });
  assert.equal(parseSchoolDraft('Aucun élève associé.'), null);
  const student = parseSchoolDraft('Prépare une inscription pour une élève fictive, aperçu seulement.')!;
  assert.deepEqual(student.args, {});
  const part = parseSchoolDraft('Lina Essai, classe 1A, née le 29/02/2019', student)!;
  assert.match(missingField(part)!, /naissance/);
  assert.equal(part.args.sex, undefined);
  assert.deepEqual(parseSchoolDraft('29/02/2020, fille', part)?.args,
    { name: 'Lina', surname: 'Essai', birthday: '2020-02-29', className: '1A', sex: 'FEMALE' });
});
