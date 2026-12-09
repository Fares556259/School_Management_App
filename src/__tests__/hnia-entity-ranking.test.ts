import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rankEntityCandidates } from '../lib/agent/entityResolution';
import { normalizeClassName } from '../lib/telegram/tools/classResolver';

test('entity ranking measures precision, first position and homonym coverage', () => {
  const rows = [
    { id: '1', name: 'Adem', surname: 'Ben Salah' },
    { id: '2', name: 'Adem', surname: 'Mansour' },
    { id: '3', name: 'Adel', surname: 'Mansour' },
    { id: '4', name: 'حبيب', surname: 'بن صالح' },
    { id: '5', name: 'Khaled', surname: 'Trabelsi' },
    { id: '6', name: 'Khalil', surname: 'Mansour' },
  ];
  const cases: { query: string; relevant: string[]; first?: string }[] = [
    { query: 'Adem', relevant: ['1', '2'], first: '1' },
    { query: 'Adem Mansour', relevant: ['2'], first: '2' },
    { query: 'Adel', relevant: ['3', '1', '2'], first: '3' },
    { query: '7abib', relevant: ['4'], first: '4' },
    { query: 'Habib', relevant: ['4'], first: '4' },
    { query: '5aled', relevant: ['5'], first: '5' },
    { query: 'Trabelzy', relevant: ['5'], first: '5' },
    { query: 'Nour', relevant: [], first: undefined },
  ];
  let relevant = 0;
  let returned = 0;
  let expected = 0;
  let top1 = 0;
  for (const row of cases) {
    const ids = rankEntityCandidates(row.query, rows).map(candidate => candidate.id);

    relevant += ids.filter(id => row.relevant.includes(id)).length;
    returned += ids.length;
    expected += row.relevant.length;
    top1 += Number(ids[0] === row.first);
    if (row.query === 'Adem') assert.deepEqual(ids.slice(0, 2), row.relevant);
  }
  console.log(JSON.stringify({ cases: cases.length, precision: relevant / returned, recall: relevant / expected, top1: top1 / cases.length }));
  assert(relevant / returned >= 0.85);
  assert(relevant / expected >= 0.9);
  assert(top1 / cases.length >= 0.875);
  const classes = ['1A', '1B', '11A'].map(name => ({ id: name, name: normalizeClassName(name), surname: '' }));
  assert.equal(rankEntityCandidates(normalizeClassName('قسم أولى أ'), classes)[0]?.id, '1A');
});
