const names = [
  ['Adem', 'Ben Salem'], ['Adel', 'Trabelsi'], ['Amine', 'Jaziri'], ['Aziz', 'Mansouri'],
  ['Aya', 'Gharbi'], ['Yasmine', 'Hamdi'], ['Meriem', 'Baccouche'], ['Inès', 'Bouzid'],
  ['Sofiene', 'Laabidi'], ['Seif', 'Abidi'], ['Malek', 'Chérif'], ['Rim', 'Miled'],
  ['Wiem', 'Zouari'], ['Sirine', 'Khlifi'], ['Houssem', 'Jaouadi'], ['Sarra', 'Mahjoub'],
  ['Nour', 'Ben Amor'], ['Ilyes', 'Masmoudi'], ['Wassim', 'Feki'], ['Kais', 'Chaabane'],
  ['Hana', 'Guesmi'], ['Nesrine', 'Dridi'], ['Aymen', 'Ayari'], ['Rania', 'Brahmi'],
  ['محمد', 'بن صالح'], ['أحمد', 'الطرابلسي'], ['زينب', 'العابدي'], ['فاطمة', 'المنصوري'],
  ['يوسف', 'الغربي'], ['سارة', 'الجبالي'], ['نُور', 'الحمامي'], ['مريم', 'بوزيد'],
];
export const students = names.flatMap(([name, surname], index) => [
  { id: `student-${index}`, name, surname },
  { id: `homonym-${index}`, name, surname: 'Family Fixture' },
]);
export const scenarios = names.flatMap(([name, surname], index) => {
  const id = `student-${index}`;
  const otherId = `homonym-${index}`;
  const full = `${name} ${surname}`;
  return [
    { query: name, expected: [id, otherId] },
    ...[full, `${surname} ${name}`, full.toUpperCase(), `  ${name}   ${surname}  `,
      `${name}-${surname}`, full.normalize('NFD'), `${full}x`,
      `${name.slice(0, -1)} ${surname}`, surname].map(query => ({ query, expected: [id] })),
  ];
});
