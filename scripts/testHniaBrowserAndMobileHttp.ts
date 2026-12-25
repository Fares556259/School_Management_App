import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { randomBytes, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import jwt from 'jsonwebtoken';
import { chromium, request } from 'playwright';
import prisma from '../src/lib/prisma';
import { generateToken } from '../src/lib/mobileAuth';
import sharp from 'sharp';
import { enrollmentPeriods } from '../src/lib/studentTuitionSchedule';
import { studentTuitionForMonth } from '../src/lib/tuitionPolicy';
import { schoolDate } from '../src/lib/agent/dataAccuracy';

const database = new URL(process.env.DATABASE_URL ?? 'postgresql://invalid/invalid');
assert(['localhost', '127.0.0.1'].includes(database.hostname) && database.pathname.endsWith('_test'),
  'Use a disposable localhost database ending in _test.');
const port = Number(process.env.HNIA_E2E_PORT ?? 3067);
const baseURL = `http://127.0.0.1:${port}`;

async function main() {
  const suffix = randomUUID();
  const schoolId = `e2e-school-${suffix}`;
  const adminId = randomUUID();
  const another = `e2e-other-${suffix}`;
  const [year, month] = schoolDate().split('-').map(Number);
  const academicYear = year - Number(month < 9);
  for (const tenant of [schoolId, another]) {
    await prisma.school.create({ data: { id: tenant, name: 'Synthetic Hnia School', subdomain: tenant, updatedAt: new Date() } });
    await prisma.institution.create({ data: { schoolId: tenant, academicYear: `${academicYear}-${academicYear + 1}`,
      yearStart: new Date(Date.UTC(academicYear, 8, 1)), yearEnd: new Date(Date.UTC(academicYear + 1, 5, 30)) } });
  }
  await prisma.admin.create({ data: { id: adminId, schoolId, status: 'active', username: adminId } });
  await prisma.conversation.create({ data: { userId: randomUUID(), schoolId: another, month, year,
    title: 'FOREIGN-CONVERSATION-SENTINEL', messages: [{ role: 'assistant', content: 'FOREIGN-CHAT-SENTINEL' }] } });
  const level = await prisma.level.create({ data: { schoolId, level: 1, tuitionFee: 1700 } });
  const group = await prisma.class.create({ data: { schoolId, name: `A-${suffix}`, capacity: 35, levelId: level.id } });
  const student = await prisma.student.create({ data: { id: randomUUID(), username: randomUUID(), schoolId,
    classId: group.id, levelId: level.id, name: 'Amine', surname: 'Synthetic', sex: 'MALE', bloodType: '', address: '' } });

  process.env.JWT_SECRET = randomBytes(32).toString('hex');
  const metadata = { role: 'admin', status: 'active' };
  const user = { id: adminId, aud: 'authenticated', role: 'authenticated',
    email: 'e2e-admin@example.test', app_metadata: metadata, user_metadata: {}, created_at: new Date().toISOString() };
  const accessToken = jwt.sign({ sub: adminId, aud: 'authenticated', app_metadata: metadata }, randomBytes(32), { expiresIn: '1h' });
  const session = `base64-${Buffer.from(JSON.stringify({ access_token: accessToken, refresh_token: 'synthetic',
    expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, token_type: 'bearer', user })).toString('base64url')}`;
  let uploads = 0;
  const photoPath = '/storage/v1/object/uploads/mobile/' + schoolId + '/admin/' + adminId + '/enrollment-photo/';
  const auth = createServer((req, res) => {
    res.setHeader('content-type', 'application/json');
    if (req.method === 'POST' && req.url?.startsWith(photoPath) && req.url.endsWith('.jpg') &&
        req.headers['content-type'] === 'image/jpeg' && req.headers.authorization === 'Bearer synthetic-storage') {
      uploads++;
      req.resume();
      res.end(JSON.stringify({ Key: req.url }));
    } else if (req.url === '/auth/v1/user' && req.headers.authorization === `Bearer ${accessToken}`) res.end(JSON.stringify(user));
    else { res.statusCode = 401; res.end(JSON.stringify({ message: 'Invalid synthetic session' })); }
  });
  await new Promise<void>(resolve => auth.listen(process.env.HNIA_BUILT_TEST === '1' ? 34981 : 0, '127.0.0.1', resolve));
  const address = auth.address();
  assert(address && typeof address !== 'string');
  const server = spawn(process.execPath, ['./node_modules/next/dist/bin/next', process.env.HNIA_BUILT_TEST === '1' ? 'start' : 'dev', '-H', '127.0.0.1', '-p', String(port)], {
    env: { ...process.env, NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${address.port}`,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'synthetic-key', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'synthetic-key',
      SUPABASE_SERVICE_ROLE_KEY: 'synthetic-storage', GEMINI_API_KEY: '', GOOGLE_API_KEY: '', OPENAI_API_KEY: '',
      ANTHROPIC_API_KEY: '', TELEGRAM_BOT_TOKEN: '', NEXT_TELEMETRY_DISABLED: '1' },
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  try {
    let started = false;
    for (let attempt = 0; attempt < 60 && server.exitCode === null && !started; attempt++) {
      try { await fetch(`${baseURL}/api/mobile/agent/chat`, { signal: AbortSignal.timeout(1500) }); started = true; }
      catch { await delay(400); }
    }
    assert(started, 'Local Next server did not start');
    const token = generateToken({ userId: adminId, userType: 'admin', schoolId });
    const mobile = await request.newContext({ baseURL, extraHTTPHeaders: { Authorization: `Bearer ${token}` } });
    try {
      const t0 = performance.now();
      const chat = await mobile.post('/api/mobile/agent/chat', { data: { message: 'Amine', newConversation: true } });
      const roster = await chat.json();
      assert(chat.ok() && roster.evidence?.toolCallId, JSON.stringify(roster));
      const lookupMs = Math.round(performance.now() - t0);
      const selected = await (await mobile.post('/api/mobile/agent/select-student', { data: {
        readId: roster.evidence.toolCallId, studentId: student.id, task: 'payment',
      } })).json();
      assert(selected.pendingConfirmation);
      const amount = await (await mobile.post('/api/mobile/agent/chat', { data: { conversationId: roster.conversationId, message: '٥٠' } })).json();
      assert(amount.pendingConfirmation);
      const previous = await (await mobile.post('/api/mobile/agent/confirm', { data: {
        action: 'confirm', toolCallId: selected.pendingConfirmation.toolCallId, reviewFingerprint: selected.pendingConfirmation.reviewFingerprint,
      } })).json();
      assert.equal(previous.actionStatus, 'REJECTED');
      const correction = await (await mobile.post('/api/mobile/agent/chat', { data: {
        conversationId: roster.conversationId, message: 'Finalement ٥٥ دينار',
      } })).json();
      const reviewed = correction.pendingConfirmation;
      assert(reviewed && reviewed.arguments.amount === 55);
      const wrongAmount = await (await mobile.post('/api/mobile/agent/confirm', { data: {
        action: 'confirm', toolCallId: amount.pendingConfirmation.toolCallId, reviewFingerprint: amount.pendingConfirmation.reviewFingerprint,
      } })).json();
      assert.equal(wrongAmount.actionStatus, 'REJECTED');
      const tap = () => mobile.post('/api/mobile/agent/confirm', { data: {
        action: 'confirm', toolCallId: reviewed.toolCallId, reviewFingerprint: reviewed.reviewFingerprint,
      } }).then(response => response.json());
      const decisions = await Promise.all([tap(), tap()]);
      assert(decisions.some(decision => decision.actionStatus === 'EXECUTED'));
      const payments = await prisma.payment.findMany({ where: { schoolId, studentId: student.id } });
      assert.deepEqual(payments.map(payment => payment.amount), [55]);
      const warmStarted = performance.now();
      const secondLookup = await mobile.post('/api/mobile/agent/chat', { data: { message: 'Amine', newConversation: true } });
      assert(secondLookup.ok() && (await secondLookup.json()).evidence?.toolCallId);
      console.log(JSON.stringify({ check: 'mobile_http', result: 'passed', initialLookupMs: lookupMs,
        warmLookupMs: Math.round(performance.now() - warmStarted) }));
    } finally { await mobile.dispose(); }

    const browser = await chromium.launch({ channel: 'chromium', args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
    try {
      const page = await browser.newPage({ locale: 'fr-FR' });
      await page.context().addCookies([
        { url: baseURL, name: 'sb-127-auth-token', value: session },
        { url: baseURL, name: 'NEXT_LOCALE', value: 'fr' },
      ]);
      const start = performance.now();
      const browserErrors: string[] = [];
      page.on('pageerror', error => browserErrors.push(error.name + ' ' + error.message));
      page.on('console', event => {
        if (event.type() === 'error') console.error('Browser error at', event.location().url?.split('?')[0], event.location().lineNumber);
      });
      await page.goto(`${baseURL}/admin`, { waitUntil: 'networkidle' });
      const launcher = page.getByRole('button', { name: 'Demander à Hnia' });
      await launcher.click({ timeout: 45000 }).catch(error => {
        console.error('Dashboard hydration', browserErrors.map(message => message.slice(0, 160)), new URL(page.url()).pathname);
        throw error;
      });
      const panel = page.getByRole('dialog', { name: 'Hnia' });
      const draft = panel.getByRole('textbox', { name: 'Message à Hnia' });
      await draft.fill('Bonjour');
      const mic = panel.getByRole('button', { name: 'Dicter un message' });
      await mic.click();
      await panel.getByRole('button', { name: 'Transcrire la note' }).waitFor();
      await panel.getByRole('button', { name: 'Annuler la note' }).click();
      assert.equal(await draft.inputValue(), 'Bonjour');
      await mic.click();
      await panel.getByRole('button', { name: 'Transcrire la note' }).waitFor();
      await page.keyboard.press('Escape');
      await launcher.click();
      assert.equal(await draft.inputValue(), 'Bonjour');
      await mic.waitFor();
      await panel.getByRole('button', { name: 'Liste des classes' }).click();
      await panel.getByText(group.name, { exact: true }).waitFor();
      assert.equal(await draft.inputValue(), 'Bonjour', 'Quick questions must preserve the draft');
      const suggestions = panel.getByRole('group', { name: 'Suggestions de Hnia' });
      await suggestions.getByRole('button', { name: 'Élèves de la classe «' + group.name + '»' }).click();
      await panel.getByRole('button', { name: 'Préparer un paiement' }).first().click();
      await panel.getByRole('button', { name: 'Préciser le montant' }).click();
      await panel.getByRole('spinbutton').first().fill('25');
      await panel.getByRole('combobox').selectOption('Chèque');
      await panel.getByRole('button', { name: 'Vérifier', exact: true }).click();
      await panel.getByText('25 TND', { exact: true }).waitFor();
      await panel.getByText('Chèque', { exact: true }).waitFor();
      await panel.getByRole('button', { name: 'Annuler', exact: true }).click();
      await panel.getByText('Annulée', { exact: true }).waitFor();
      assert.equal(await prisma.payment.count({ where: { schoolId } }), 1, 'Edited and cancelled payment must not write');
      await panel.getByRole('button', {name:'Nouveau Chat',exact:true}).click();
      await draft.fill("nheb n9ayed eleve jdid");
      await draft.press("Enter");
      await panel.getByRole('button', {name:'Compléter la fiche'}).click();
      const formDialog = page.getByRole('dialog', { name: /Ajouter Élève/ });
      await formDialog.getByRole('textbox', { name: 'Prénom', exact: true }).fill('Test');
      assert.equal(await formDialog.getByRole('region', {name:'Tarifs par mois'}).getByRole('checkbox').count(), 10);
      await formDialog.getByRole('button', {name:'Retour',exact:true}).click();
      await formDialog.waitFor({state:"hidden"});
      await panel.getByRole('button', {name:'Annuler',exact:true}).click();
      await panel.getByText('Annulée', {exact:true}).waitFor();
      console.log('Panel enrollment and return passed');
      await page.keyboard.press('Escape');
      await page.getByRole('link', { name: 'Hnia', exact: true }).click();
      await page.waitForURL('**/list/assistant');
      assert(new URL(page.url()).pathname === '/list/assistant', `Unexpected route: ${page.url()}`);
      assert(!(await page.locator('body').innerText()).includes('FOREIGN-CONVERSATION-SENTINEL'));
      const input = page.getByRole('textbox', { name: 'Message à Hnia', exact: true });
      const send = page.getByRole('button', { name: 'Envoyer le message', exact: true });
      await page.waitForLoadState('networkidle');
      assert.deepEqual(browserErrors, [], 'Unexpected browser errors on initial load: ' + browserErrors.join(', '));
      assert.equal(await input.evaluate(element => !!element.closest('.fixed')), false, 'Hnia should open in the full page');
      await input.fill('Chrina pc b 12 DT', { timeout: 15_000 });
      await send.click({ timeout: 15_000 });
      const confirm = page.getByRole('button', { name: 'Confirmer', exact: true });
      await confirm.waitFor({ timeout: 25_000 });
      const proposalMs = Math.round(performance.now() - start);
      await input.fill('Finalement 13 DT');
      await send.click();
      await page.getByText('13 DT', { exact: true }).waitFor();
      assert.equal(await confirm.count(), 1, 'A corrected amount must retire the first confirmation');
      await page.getByRole('button', { name: 'Modifier', exact: true }).click();
      await page.getByRole('spinbutton').fill('14');
      await page.getByLabel('Description', { exact: true }).fill('Papier test');
      await page.getByLabel('Catégorie', { exact: true }).fill('Fournitures');
      await page.getByRole('button', { name: 'Vérifier', exact: true }).click();
      await page.getByText('14 DT', { exact: true }).waitFor();
      await page.getByText('Papier test', { exact: true }).waitFor();
      assert.equal(await prisma.expense.count({ where: { schoolId } }), 0, 'Review must not execute the expense');
      const confirmStarted = performance.now();
      await confirm.click();
      await confirm.waitFor({ state: 'hidden', timeout: 25_000 });
      const confirmationMs = Math.round(performance.now() - confirmStarted);
      await page.getByRole('button', { name: 'Nouveau Chat' }).click();
      await page.reload({ waitUntil: 'networkidle' });
      await page.getByRole('button', { name: 'Historique', exact: true }).click();
      await page.getByRole('button', { name: /Chrina pc b 12 DT/ }).click();
      await page.locator('.custom-markdown').getByText('Chrina pc b 12 DT', { exact: true }).waitFor();
      assert.equal(await confirm.count(), 0, 'Reopened history must not offer a completed confirmation');
      assert.equal(await prisma.expense.count({ where: { schoolId, amount: 14, title: 'Papier test' } }), 1);
      await page.getByRole('button', { name: 'Nouveau Chat' }).click();
      const firstYear = await prisma.class.create({ data: { schoolId, name: '1A', capacity: 35, levelId: level.id } });
      await input.fill('famma eleve jdid bech n9Aydou');
      await send.click();
      await page.getByText('Quel est le prénom de l’élève ?', { exact: true }).waitFor();
      await input.fill('Sami Test');
      await send.click();
      await page.getByRole('button', { name: 'Classe 1A', exact: true }).click();
      await page.getByRole('button', { name: 'Garçon', exact: true }).click();
      await confirm.waitFor();
      await page.getByRole('button', { name: 'Modifier', exact: true }).click();
      assert.equal(await confirm.count(), 0, 'Cannot confirm while editing');
      assert.equal(await page.getByRole('textbox', { name: 'Prénom', exact: true }).inputValue(), 'Sami');
      await page.getByRole('textbox', { name: 'Nom de famille', exact: true }).fill('Synthetic');
      await page.getByRole('combobox', { name: 'Sexe', exact: true }).selectOption('MALE');
      await page.getByRole('combobox', { name: 'Classe', exact: true }).selectOption(group.name);
      await page.getByLabel('Identifiant unique', { exact: true }).fill('00123000');
      await page.getByRole('button', { name: 'Vérifier', exact: true }).click();
      await page.getByText('00123000', { exact: true }).waitFor();
      await confirm.waitFor();
      await page.getByRole('button', { name: 'Annuler', exact: true }).click();
      await confirm.waitFor({ state: 'hidden' });
      assert.equal(await prisma.student.count({ where: { schoolId } }), 1);
      const pupil = await prisma.student.create({ data: { id: randomUUID(), username: randomUUID(), schoolId,
        classId: firstYear.id, levelId: level.id, name: 'يوسف', surname: 'Famille Démo 6', sex: 'MALE', bloodType: '', address: '' } });
      const fresh = page.getByRole('button', { name: 'Nouveau Chat' });
      const ask = async (text: string) => {
        await input.fill(text);
        await send.click();
        await page.locator('textarea[aria-label="Message à Hnia"]:not([readonly])').waitFor();
      };
      const log = page.getByRole('log', { name: 'Hnia' });
      const latest = log.locator('article').last();
      const cancel = page.getByRole('button', { name: 'Annuler', exact: true });
      await fresh.click();
      await ask('absance fares');
      await latest.getByRole('button', { name: 'Classe 1A' }).click();
      await log.getByText(/pour « fares » en 1A/).waitFor();
      await ask('absance Amine');
      await latest.getByRole('button', { name: 'Noter l’absence' }).click();
      await latest.getByText('Amine Synthetic', { exact: true }).waitFor();
      await page.getByRole('button', { name: 'Modifier', exact: true }).click();
      await page.getByRole('combobox', { name: 'Statut', exact: true }).selectOption('LATE');
      await page.getByLabel('Motif', { exact: true }).fill('Transport');
      await page.getByRole('button', { name: 'Vérifier', exact: true }).click();
      await latest.getByText('En retard', { exact: true }).waitFor();
      await cancel.click();
      await confirm.waitFor({ state: 'hidden' });
      assert.equal(await prisma.attendance.count({ where: { studentId: student.id } }), 0);
      await fresh.click();
      await ask('classe 1A');
      await latest.getByText('يوسف Famille Démo 6', { exact: true }).waitFor();
      assert.doesNotMatch(await latest.innerText(), /createdAt|address|className/);
      await ask('يوسف Famille Démo 6khalesni');
      await latest.getByRole('button', { name: 'Préciser le montant' }).waitFor();
      await cancel.click();
      await fresh.click();
      await ask('Caisse du jour');
      await latest.getByText('Recettes', { exact: true }).waitFor();
      await ask('Impayés du mois');
      await latest.getByText('À jour', { exact: true }).waitFor();
      assert.doesNotMatch(await latest.innerText(), /Tuteur|SNAPSCHOOL|\*\*/);
      await page.setViewportSize({ width: 390, height: 844 });
      assert(await log.evaluate(el => el.scrollWidth <= el.clientWidth + 1), 'Narrow view overflows');
      await latest.getByRole('button', { name: /Préparer un paiement.*Famille Démo/ }).click();
      const period = String(year) + '-' + String(month).padStart(2, '0');
      await latest.getByText(period + ' · 1700 TND', { exact: true }).waitFor();
      await confirm.waitFor();
      assert.equal(await prisma.payment.count({ where: { schoolId, studentId: pupil.id } }), 0);
      await page.getByRole('button', { name: 'Modifier', exact: true }).click();
      assert.equal(await page.getByRole('spinbutton').first().inputValue(), '1700');
      await page.getByRole('button', { name: /Solder/ }).first().click();
      await page.getByRole('spinbutton').first().fill('100');
      await page.getByRole('button', { name: 'Vérifier', exact: true }).click();
      await confirm.waitFor();
      await latest.getByText(period + ' · 100 TND', { exact: true }).waitFor();
      await cancel.click();
      await confirm.waitFor({ state: 'hidden' });
      assert.equal(await prisma.payment.count({ where: { schoolId, studentId: pupil.id } }), 0);
      await page.setViewportSize({ width: 1440, height: 900 });
      await fresh.click();
      await ask('hi');
      await ask('les eleves de 1A');
      await latest.getByRole('region', { name: 'Classe 1A' }).waitFor();
      const tuition = latest.getByRole('button', { name: /Vérifier la scolarité/ });
      assert.equal(await tuition.count(), 1);
      await ask('Amine Synthetic a paye?');
      await latest.getByText(/Aucun élève trouvé.*1A/).waitFor();
      assert.equal(await confirm.count(), 0, 'Do not answer for a student from another class');
      await latest.getByRole('button', { name: 'Élèves de la classe «1A»' }).click();
      await tuition.click();
      await latest.getByText('Non payée', { exact: true }).waitFor();
      assert.equal(await confirm.count(), 0);
      await ask('يوسف Famille Démo 6 a paye?');
      await latest.getByText('Non payée', { exact: true }).waitFor();
      await fresh.click();
      await ask('Amine Synthetic a payé ?');
      await latest.getByText('Partiellement payée', { exact: true }).waitFor();
      await latest.getByText('55 DT', { exact: true }).waitFor();
      assert.equal(await confirm.count(), 0);
      const otherMonth = month === 11 ? 10 : 11;
      const otherPeriod = academicYear + '-' + otherMonth;
      const monthName = (otherMonth === 11 ? 'novembre' : 'octobre') + ' ' + academicYear;
      await ask('Et en ' + monthName + ' ?');
      await latest.getByText('Scolarité · ' + monthName, { exact: true }).waitFor();
      await latest.getByText('Non payée', { exact: true }).waitFor();
      await latest.getByRole('button', { name: 'Préparer un paiement', exact: true }).click();
      await latest.getByText(otherPeriod + ' · 1700 TND', { exact: true }).waitFor();
      await cancel.click();
      await confirm.waitFor({ state: 'hidden' });
      await ask('Classe 1A');
      await latest.getByRole('button', { name: 'Absences · 1A' }).click();
      await latest.getByText('Sans appel', { exact: true }).waitFor();
      assert.match(await latest.innerText(), /1A/);
      await ask('les eleves de 1A');
      await latest.getByRole('button', { name: 'Emploi du temps · 1A' }).click();
      await latest.getByRole('region', {name: 'Emploi du temps'}).waitFor();
      await ask("qui n'a pas payé ?");
      await latest.getByText(/Classe 1A/).waitFor();
      assert.equal(await latest.getByRole('button', { name: /Préparer un paiement/ }).count(), 1);
      assert.doesNotMatch(await latest.innerText(), /Amine Synthetic/);
      await ask('Et en ' + monthName + ' ?');
      await latest.getByText(new RegExp(monthName + ' · Classe 1A', 'i')).waitFor();
      await ask('classe 9Z');
      await latest.getByRole('button', {name: 'Liste des classes'}).click();
      await latest.getByRole('region', {name: 'Classes'}).waitFor();
      await ask('effectifs');
      await latest.getByText('Effectifs de l’école', {exact: true}).waitFor();
      await prisma.student.create({data: { id: randomUUID(), username: randomUUID(), schoolId,
        classId: firstYear.id, levelId: level.id, name: 'Amine', surname: 'Synthetic', sex: 'MALE', bloodType: '', address: '' }});
      await ask('Amine Synthetic a payé en ' + monthName + ' ?');
      await latest.getByText('Quel élève souhaitez-vous vérifier ?', {exact:true}).waitFor();
      assert.equal(await tuition.count(), 2);
      assert.equal(await latest.getByRole('button',{ name: /Préparer un paiement/ }).count(), 0);
      await tuition.first().click();
      await latest.getByText('Scolarité · ' + monthName, {exact:true}).waitFor();
      assert.equal(await confirm.count(), 0);
      assert.equal(await prisma.payment.count({where:{schoolId}}), 1, 'Status questions must never record money');
      // A day without published lessons must stay empty, even if a draft exists.
      const parallel = await prisma.class.create({ data: { schoolId, name: '1B', capacity: 35, levelId: level.id } });
      const subject = await prisma.subject.create({ data: { schoolId, name: "Mathématiques" } });
      const hidden = await prisma.subject.create({ data: { schoolId, name: 'Brouillon de musique' } });
      const slot = { schoolId, classId: firstYear.id, startTime: '08:00', endTime: '09:00', slotNumber: 1, subjectId: subject.id };
      await prisma.timetableSlot.createMany({ data: [
        { ...slot, day: 'MONDAY' },
        { ...slot, day: 'MONDAY', groupId: 2 },
        { ...slot, day: 'TUESDAY', subjectId: hidden.id, isDraft: true },
        { ...slot, day: 'TUESDAY', classId: parallel.id, subjectId: hidden.id, isDraft: true },
        { ...slot, day: 'WEDNESDAY' },
        { ...slot, day: 'FRIDAY' },
      ] });
      const previousDate = new Date(Date.parse(schoolDate()) - 86400000).toISOString().slice(0, 10);
      await prisma.attendance.create({ data: { schoolId, studentId: pupil.id, status: 'ABSENT',
        date: new Date(previousDate + 'T10:30:00Z') } });
      await fresh.click();
      await page.getByRole('button', { name: 'Emploi du temps', exact: true }).click();
      await latest.getByRole('button', { name: 'Emploi du temps de la classe «1A»' }).click();
      const schedule = latest.getByRole('region', { name: 'Emploi du temps' });
      await schedule.waitFor();
      assert.equal(await schedule.getByRole('listitem').count(), 2);
      await schedule.getByRole('button', { name: /Mercredi/ }).click();
      assert.equal(await schedule.getByRole('listitem').count(), 3);
      await schedule.getByRole('button', { name: 'Tout afficher' }).click();
      assert.equal(await schedule.getByRole('listitem').count(), 4);
      assert.match(await schedule.innerText(), /Groupe 2/);
      assert.doesNotMatch(await schedule.innerText(), /Brouillon|Mardi/);
      await schedule.getByRole('button', { name: 'Tout replier' }).click();
      assert.equal(await schedule.getByRole('listitem').count(), 0);
      await ask('Et mardi ?');
      await schedule.getByText(/Aucune séance enregistrée/).waitFor();
      assert.doesNotMatch(await schedule.innerText(), /musique/);
      await ask('Et en 1B ?');
      await schedule.getByText('Brouillon non publié').waitFor();
      assert.match(await schedule.innerText(), /Brouillon de musique/);
      await ask('Et dimanche en 1A ?');
      await schedule.getByText(/Aucune séance enregistrée/).waitFor();
      assert.doesNotMatch(await schedule.innerText(), /Mathématiques/);
      await schedule.getByRole('button', { name: 'Voir toute la semaine' }).click();
      await schedule.getByText(/4 séances/).waitFor();
      await ask('w nhar thnin ?');
      assert.equal(await schedule.getByRole('listitem').count(), 2);
      await ask('Absences de la classe 1A');
      await latest.getByText(/Aucun appel enregistré/).waitFor();
      await latest.getByRole('button', { name: 'Jour précédent' }).click();
      await latest.getByText('Appel incomplet.', { exact: false }).waitFor();
      assert((await latest.innerText()).includes(previousDate));
      assert.match(await latest.innerText(), /يوسف Famille Démo/);
      await latest.getByRole('button', { name: 'Aujourd’hui' }).click();
      await latest.getByText(/Aucun appel enregistré/).waitFor();
      await ask('Et hier ?');
      assert((await latest.innerText()).includes(previousDate));
      await ask('Et en 1B ?');
      assert((await latest.innerText()).includes(previousDate));
      assert.doesNotMatch(await latest.innerText(), /يوسف/);
      await ask('absance Amine');
      await ask('Et en 1A ?');
      assert.equal(await latest.getByRole('button', { name: 'Noter l’absence' }).count(), 1);
      await ask('Planning 1A');
      assert.equal(await log.getByRole('button', { name: 'Noter l’absence' }).count(), 0);
      for (const [width, height] of [[1440, 900], [1024, 768], [820, 1180], [768, 1024], [390, 844], [320, 640]]) {
        await page.setViewportSize({ width, height });
        await schedule.getByRole('button', { name: /Lundi/ }).waitFor();
        assert(await log.evaluate(el => el.scrollWidth <= el.clientWidth + 1), 'Chat overflows at ' + width);
        assert(await schedule.evaluate(el => el.scrollWidth <= el.clientWidth + 1), 'Schedule overflows at ' + width);
      }
      await log.evaluate(el => { el.parentElement!.scrollTop = 0; });
      await page.getByRole('button', { name: 'Aller en bas' }).click();
      assert(await log.evaluate(el => {
        const box = el.parentElement!;
        return box.scrollHeight - box.scrollTop - box.clientHeight < 3;
      }));
      await page.setViewportSize({ width: 1440, height: 900 });
      await fresh.click();
      await ask('Planning mardi');
      await latest.getByText('Pour quelle classe ?').waitFor();
      await ask('1B');
      await schedule.getByText('Brouillon non publié').waitFor();
      await fresh.click();
      await ask('Impayés du mois');
      await latest.getByRole('button', { name: /Préparer un paiement.*Famille Démo/ }).click();
      await confirm.waitFor();
      await ask('Planning 1A');
      await schedule.waitFor();
      assert.equal(await confirm.count(), 0, 'An interrupted payment proposal must be inactive');
      assert.equal(await prisma.payment.count({ where: { schoolId } }), 1);
      assert.equal(await prisma.attendance.count({ where: { schoolId } }), 1);
      await fresh.click();
      await ask('Amine Synthetic a payé en ' + monthName + ' ?');
      await latest.getByText(monthName, { exact: true }).waitFor();
      await ask('Et en 1A ?');
      await latest.getByText('Scolarité · ' + monthName, { exact: true }).waitFor();
      assert.match(await latest.innerText(), /Amine Synthetic.*1A/);
      assert.doesNotMatch(await latest.innerText(), /يوسف/);
      assert.equal(await confirm.count(), 0);
      await fresh.click();
      await ask('Mardi ?');
      await latest.getByRole('button', { name: 'Emploi du temps mardi' }).click();
      await latest.getByText('Pour quelle classe ?').waitFor();
      await ask('1A');
      await schedule.getByText(/Aucune séance enregistrée/).waitFor();
      await ask('Absences de la classe 1A le 2025-02-29');
      await page.getByRole('alert').filter({ hasText: /Date invalide/ }).waitFor();
      assert.equal(await input.inputValue(), 'Absences de la classe 1A le 2025-02-29');
      await ask('Absences de la classe 1A le 2024-02-29');
      assert.match(await latest.innerText(), /2024-02-29/);
      assert.equal(await confirm.count(), 0);
      await fresh.click();
      await ask('Chrina stylo b 42 DT');
      await confirm.waitFor();
      const otherTab = await browser.newPage({ locale: 'fr-FR', storageState: await page.context().storageState() });
      try {
        await otherTab.goto(baseURL + '/list/assistant', { waitUntil: 'networkidle' });
        await otherTab.getByRole('button', { name: 'Historique', exact: true }).click();
        await otherTab.getByRole('button', { name: /Chrina stylo b 42 DT/ }).click();
        const outdated = otherTab.getByRole('button', { name: 'Confirmer', exact: true });
        await outdated.waitFor();
        await ask('Finalement 43 DT');
        await latest.getByText('43 DT', { exact: true }).waitFor();
        await outdated.click();
        await otherTab.locator('textarea[aria-label="Message à Hnia"]:not([readonly])').waitFor();
        await otherTab.getByRole('alert').filter({ hasText: /autre onglet/ }).waitFor();
        await otherTab.getByText('43 DT', { exact: true }).waitFor();
        const stored = await prisma.conversation.findFirst({ where: { userId: adminId, schoolId, title: 'Chrina stylo b 42 DT' } });
        assert.equal(await prisma.expense.count({ where: { schoolId } }), 1, 'Only the earlier confirmed purchase should exist');
        assert(JSON.stringify(stored?.messages).includes('Finalement 43 DT'), 'Stale card overwrote the corrected chat');
        await ask('Finalement 44 DT');
        const staleInput = otherTab.getByRole('textbox', { name: 'Message à Hnia', exact: true });
        await staleInput.fill('Finalement 45 DT');
        await staleInput.press('Enter');
        await otherTab.getByText('44 DT', { exact: true }).waitFor();
        assert.equal(await staleInput.inputValue(), 'Finalement 45 DT', 'A stale correction must remain an unsent draft');
        assert.equal(await prisma.expense.count({ where: { schoolId } }), 1);
      } finally { await otherTab.close(); }
      await cancel.click();
      await confirm.waitFor({ state: 'hidden' });
      // English web enrollment, starting with a name-free Tunisian request.
      await page.context().addCookies([{ url: baseURL, name: 'NEXT_LOCALE', value: 'en' }]);
      await page.reload({ waitUntil: 'networkidle' });
      const english = page.getByRole('textbox', { name: 'Message Hnia', exact: true });
      const idle = page.locator('textarea[aria-label="Message Hnia"]:not([readonly])');
      const enrollmentPrompt = 'bech n9Ayed eleve jdid';
      await page.getByRole('button', { name: 'New chat', exact: true }).click();
      await english.fill(enrollmentPrompt);
      await english.press('Enter');
      await log.getByText('What is the student’s first name?', { exact: true }).waitFor();
      await log.getByRole('button', { name: 'Complete details' }).click();
      const editor = page.getByRole('dialog', { name: /Add.*Student/i });
      const field = (name: string) => editor.locator('[name="' + name + '"]');
      assert.equal(await field('name').inputValue(), '');
      assert.equal(await field('surname').inputValue(), '');
      await field('name').fill('Synthetic');
      await field('surname').fill('Enrollment');
      await field('className').selectOption('1B');
      await field('sex').selectOption('MALE');
      await field('nationalId').fill('000370');
      assert(await field('customTuition').isDisabled());
      const special = editor.getByRole('checkbox', { name: 'Special Tuition Rate' });
      await special.check();
      await field('customTuition').fill('12');
      const guardianId = randomUUID();
      for (const [tenant, surname, id] of [[schoolId, 'Local', guardianId], [another, 'Foreign', randomUUID()]]) {
        await prisma.parent.create({ data: { id, schoolId: tenant, name: 'Guardian', surname,
          username: id, phone: id, address: '' } });
      }
      await field('parentSearch').fill('Guardian');
      const parentChoice = editor.getByRole('button', { name: /Guardian Local/ });
      await parentChoice.waitFor();
      assert.doesNotMatch(await editor.innerText(), /Guardian Foreign/);
      await parentChoice.click();
      const photo = await sharp({ create: { width: 48, height: 48, channels: 3, background: '#246' } }).png().toBuffer();
      await field('img').setInputFiles({ name: 'synthetic.png', mimeType: 'image/png', buffer: photo });
      await editor.getByRole('button', { name: 'Remove photo' }).waitFor();
      const months = editor.getByRole('region', { name: 'Monthly tuition' }).getByRole('checkbox');
      const periods = enrollmentPeriods();
      assert.equal(await months.count(), 10);
      await months.first().check();
      await field('fee-' + periods[0]).fill('0');
      await months.nth(1).check();
      await field('fee-' + periods[1]).fill('25');
      await months.last().check();
      await field('fee-' + periods[9]).fill('42,125');
      const usedPhone = '00' + parseInt(suffix.slice(0, 8), 16).toString().padStart(10, '0');
      await field('phone').fill(usedPhone);
      const tomorrow = new Date(Date.parse(schoolDate()) + 86400000).toISOString().slice(0, 10);
      const review = editor.getByRole('button', { name: 'Review changes', exact: true });
      const approve = log.getByRole('button', { name: 'Confirm', exact: true });
      await field('birthday').fill(tomorrow);
      await editor.getByRole('alert').filter({ hasText: /in the future/ }).waitFor();
      assert(await review.isDisabled());
      assert.equal(await approve.count(), 0);
      await page.setViewportSize({ width: 390, height: 844 });
      assert(await editor.evaluate(el => el.scrollWidth <= el.clientWidth + 1), 'Enrollment overflows the dialog');
      await page.setViewportSize({ width: 1440, height: 900 });
      await field('birthday').fill('');
      await field('fee-' + periods[9]).fill('42.1234');
      await review.click();
      await editor.getByRole('alert').filter({ hasText: /three decimal/ }).waitFor();
      assert.equal(uploads, 0);
      await field('fee-' + periods[9]).fill('42,125');
      await review.click();
      await approve.waitFor();
      await idle.waitFor();
      assert.match(await log.innerText(), /Monthly tuition/);
      assert.equal(uploads, 1);
      assert.match(await log.innerText(), /Guardian Local/);
      assert(!((await log.innerText()).includes(guardianId)));
      await log.getByText('0 DT', { exact: true }).waitFor();
      await log.getByText('42.125 DT', { exact: true }).waitFor();
      await log.getByRole('button', { name: 'Edit', exact: true }).click();
      assert(await special.isChecked());
      assert(await months.first().isChecked());
      assert.equal(await field('fee-' + periods[9]).inputValue(), '42.125');
      await special.uncheck();
      await months.nth(1).uncheck();
      await review.click();
      await approve.waitFor();
      await idle.waitFor();
      assert.equal(await log.getByText('25 DT', { exact: true }).count(), 0);
      assert.equal(await log.getByText('12 DT', { exact: true }).count(), 0);
      await log.getByText('Default', { exact: true }).waitFor();
      await log.getByText('0 DT', { exact: true }).waitFor();
      assert.doesNotMatch(await log.innerText(), /MALE|Naissance|Non renseigné|Nom & Prénom/);
      const registrations = () => prisma.student.findMany({ where: { schoolId, surname: 'Enrollment' },
        select: { name: true, sex: true, classId: true, birthday: true, nationalId: true, customTuition: true, phone: true } });
      assert.deepEqual(await registrations(), []);

      // Reproduce the pre-fix failure without running the write. The original record must stay terminal.
      const thread = await prisma.conversation.findFirstOrThrow({ where: { schoolId, userId: adminId, title: enrollmentPrompt } });
      const history = JSON.parse(JSON.stringify(thread.messages));
      const failedCard = history.at(-1).reviewedAction[0];
      failedCard.status = 'FAILED';
      failedCard.arguments.birthday = tomorrow;
      await prisma.aIToolCall.update({ where: { id: failedCard.toolCallId }, data: { status: 'FAILED',
        confirmedAt: new Date(), result: { error: 'EXECUTION_FAILED' }, arguments: failedCard.arguments } });
      await prisma.conversation.update({ where: { id: thread.id }, data: { messages: history } });
      await page.reload({ waitUntil: 'networkidle' });
      await page.getByRole('button', { name: 'History', exact: true }).click();
      await page.getByRole('button', { name: /bech n9Ayed eleve jdid/ }).click();
      const recover = log.getByRole('button', { name: 'Correct details' });
      await recover.click();
      await field('birthday').waitFor();
      assert.equal(await field('birthday').inputValue(), tomorrow);
      assert.equal(await field('nationalId').inputValue(), '000370');
      assert.equal(await recover.count(), 0);
      assert.deepEqual(await registrations(), []);
      // A duplicate ID must not lose any other edits or consume the replacement.
      await prisma.student.update({ where: { id: pupil.id }, data: { nationalId: '000369' } });
      await field('nationalId').fill('000369');
      await field('birthday').fill('2016-02-29');
      await review.click();
      await editor.getByRole('alert').filter({ hasText: /already in use/ }).waitFor();
      assert.equal(await field('birthday').inputValue(), '2016-02-29');
      assert(await field('customTuition').isDisabled());
      await special.check();
      await field('customTuition').fill('12');
      assert.equal(await field('fee-' + periods[0]).inputValue(), '0');
      assert.equal(await field('className').inputValue(), '1B');
      await field('nationalId').fill('000370');
      await review.click();
      await approve.waitFor();
      assert.deepEqual(await registrations(), []);
      // Simulate the global phone constraint being claimed after review.
      const otherLevel = await prisma.level.create({ data: { schoolId: another, level: 1, tuitionFee: 0 } });
      await prisma.student.create({ data: { id: randomUUID(), username: randomUUID(), schoolId: another, levelId: otherLevel.id,
        name: 'Foreign', surname: 'Private', sex: 'FEMALE', phone: usedPhone, bloodType: '', address: '' } });
      await approve.click();
      await editor.getByRole('alert').filter({ hasText: /number cannot be used/ }).waitFor();
      assert.doesNotMatch(await editor.innerText(), /Foreign|Private/);
      assert.doesNotMatch(await page.locator('[role="log"]').innerText(), /Foreign|Private/);
      assert.deepEqual(await registrations(), []);
      assert.equal(await field('nationalId').inputValue(), '000370');
      assert.equal(await field('birthday').inputValue(), '2016-02-29');
      await field('phone').fill('');
      await review.click();
      await approve.waitFor();
      assert.deepEqual(await registrations(), []);
      await approve.click();
      await approve.waitFor({ state: 'hidden' });
      await idle.waitFor();
      assert.deepEqual(await registrations(), [{ name: 'Synthetic', sex: 'MALE', classId: parallel.id,
        birthday: new Date('2016-02-29T00:00:00Z'), nationalId: '000370', customTuition: 12, phone: null }]);
      const enrolled = await prisma.student.findFirstOrThrow({ where: { schoolId, surname: 'Enrollment' } });
      assert.equal(enrolled.parentId, guardianId);
      assert(enrolled.img?.includes('/enrollment-photo/') && enrolled.img.endsWith('.jpg'));
      assert.equal(uploads, 1);
      assert.deepEqual(enrolled.tuitionOverrides, { [periods[0]]: 0, [periods[9]]: 42.125 });
      assert.equal(studentTuitionForMonth(enrolled, 9, Number(periods[0].slice(0, 4)), true), 0);
      assert.equal(studentTuitionForMonth(enrolled, 10, Number(periods[1].slice(0, 4))), 12);
      assert.equal(studentTuitionForMonth(enrolled, 6, Number(periods[9].slice(0, 4)), true), 42.125);
      assert.equal((await prisma.aIToolCall.findUniqueOrThrow({ where: { id: failedCard.toolCallId } })).status, 'FAILED');
      assert.equal(await recover.count(), 0);
      console.log(JSON.stringify({ check: 'enrollment_validation_recovery_and_confirmation', result: 'passed' }));
      // Persist a synthetic cheque, then reopen the original receipt from both Hnia views.
      // Intercept only the native print prompt. Keep the real PDF generation, fetch and frame.
      await page.addInitScript(() => {
        const getWindow = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'contentWindow')!.get!;
        Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', { get() {
          if (!this.hasAttribute('data-hnia-print')) return getWindow.call(this);
          const frame = this;
          return { print() { frame.dataset.printed = String(Number(frame.dataset.printed ?? 0) + 1); } };
        } });
      });
      await page.context().addCookies([{ url: baseURL, name: 'NEXT_LOCALE', value: 'fr' }]);
      await page.reload({ waitUntil: 'networkidle' });
      await fresh.click();
      await ask('Impayés du mois');
      await latest.getByRole('button', { name: /Préparer un paiement.*Famille Démo/ }).click();
      const printCard = log.getByRole('button', { name: 'Imprimer le reçu', exact: true });
      await confirm.waitFor();
      assert.equal(await printCard.count(), 0);
      await page.getByRole('button', { name: 'Modifier', exact: true }).click();
      await page.getByRole('spinbutton').first().fill('11');
      await log.getByRole('combobox').selectOption('Chèque');
      await page.getByRole('button', { name: 'Vérifier', exact: true }).click();
      await confirm.click();
      await printCard.waitFor();
      assert.doesNotMatch(await log.innerText(), /Aucun paiement effectué/);
      const receipt = await prisma.studentBillingReceipt.findFirstOrThrow({ where: { schoolId, studentId: pupil.id, amount: 11 } });
      assert.equal(receipt.paymentMethod, 'Chèque');
      const receiptPath = '/api/admin/student-billing/receipt/' + receipt.id;
      const printPDF = async (button: typeof printCard, path: string) => {
        const [response] = await Promise.all([page.waitForResponse(baseURL + path), button.click()]);
        assert.equal(response.status(), 200);
        assert.match(response.headers()['content-type'], /^application\/pdf/);
        const preview = page.locator('dialog[open]').filter({ has: page.locator('iframe[data-hnia-print]') });
        await preview.locator('iframe[data-printed="1"]').waitFor({ timeout: 10000 });
        const download = preview.getByRole('link', { name: 'Télécharger' });
        assert.equal(await download.evaluate(async element => {
          const file = await (await fetch((element as HTMLAnchorElement).href)).blob();
          return file.slice(0, 5).text();
        }), '%PDF-');
        await preview.getByRole('button', { name: 'Imprimer', exact: true }).click();
        await preview.locator('iframe[data-printed="2"]').waitFor();
        await preview.getByRole('button', { name: 'Fermer' }).click();
        await preview.waitFor({ state: 'hidden' });
      };
      await printPDF(printCard, receiptPath);
      await ask('Caisse du jour');
      const rowPrint = latest.getByRole('button', { name: /Imprimer le reçu.*Famille Démo/ });
      await rowPrint.waitFor();
      assert.equal(await latest.getByRole('button', { name: /^Imprimer le reçu/ }).count(), 2);
      await printPDF(rowPrint, receiptPath);
      await printPDF(latest.getByRole('button', { name: 'Imprimer la caisse' }), '/api/admin/cash-register/pdf?date=' + schoolDate());
      await page.setViewportSize({ width: 320, height: 640 });
      assert(await log.evaluate(el => el.scrollWidth <= el.clientWidth + 1), 'Receipt controls overflow the chat');
      await page.setViewportSize({ width: 1440, height: 900 });
      const savedCash = await prisma.conversation.findFirstOrThrow({ where: { schoolId, userId: adminId }, orderBy: { updatedAt: 'desc' } });
      const legacy = JSON.parse(JSON.stringify(savedCash.messages));
      const cash = legacy.at(-1).report;
      assert.equal(cash.cashDate, schoolDate());
      delete cash.cashDate;
      for (const row of cash.rows) delete row.receiptId;
      await prisma.conversation.update({ where: { id: savedCash.id }, data: { title: 'Synthetic receipt history', messages: legacy } });
      await page.reload({ waitUntil: 'networkidle' });
      await page.getByRole('button', { name: 'Historique', exact: true }).click();
      await page.getByRole('button', { name: /Synthetic receipt history/ }).click();
      await printPDF(printCard, receiptPath);
      assert.equal(await rowPrint.count(), 0);
      await latest.getByRole('button', { name: 'Actualiser pour voir les reçus' }).click();
      await printPDF(rowPrint, receiptPath);
      // Recover from an unavailable PDF without replaying confirmation. Browsers
      // without built-in PDF support should still receive a downloadable file.
      await page.evaluate(() => { Object.defineProperty(navigator, 'pdfViewerEnabled', { value: false }); });
      await page.route(baseURL + receiptPath, route => route.fulfill({ status: 404 }), { times: 1 });
      await rowPrint.click();
      const unavailable = page.getByRole('dialog', { name: 'Reçu de paiement' });
      await unavailable.getByRole('alert').waitFor();
      assert.equal(await unavailable.getByRole('link').count(), 0);
      await unavailable.getByRole('button', { name: 'Réessayer' }).click();
      const fallbackDownload = unavailable.getByRole('link', { name: 'Télécharger' });
      await fallbackDownload.waitFor();
      assert.equal(await unavailable.locator('iframe').count(), 0);
      assert.match(await fallbackDownload.getAttribute('href') ?? '', /^blob:/);
      await unavailable.getByRole('button', { name: 'Fermer' }).click();
      const foreignStudent = await prisma.student.findFirstOrThrow({ where: { schoolId: another } });
      const foreignReceipt = await prisma.studentBillingReceipt.create({ data: { schoolId: another, studentId: foreignStudent.id,
        paymentMethod: 'Chèque', idempotencyKey: randomUUID(), paidAt: new Date(), amount: 11, allocations: {} } });
      assert.equal((await page.request.get(baseURL + '/api/admin/student-billing/receipt/' + foreignReceipt.id)).status(), 404);
      assert.equal(await prisma.studentBillingReceipt.count({ where: { schoolId } }), 2);
      assert.equal(await prisma.payment.count({ where: { schoolId, studentId: pupil.id } }), 1);
      console.log(JSON.stringify({ check: 'hnia_receipt_cash_register_and_history', result: 'passed' }));
      await page.context().addCookies([{ url: baseURL, name: 'NEXT_LOCALE', value: 'en' }]);
      await page.goto(baseURL + '/list/students', {waitUntil:'networkidle'});
      await page.getByRole('button', {name:/Add New Student/i}).first().click();
      const add = page.getByRole('dialog', {name:/Add New Student/i});
      const rateChecks = add.getByRole('region', {name:'Monthly tuition'}).getByRole('checkbox');
      await rateChecks.first().waitFor();
      assert.equal(await rateChecks.count(),10);
      await rateChecks.first().check();
      await add.locator('[name="fee-'+periods[0]+'"]').fill('0');
      await rateChecks.first().uncheck();
      await page.keyboard.press('Escape');
      await add.waitFor({state:'hidden'});
      console.log('Regular student modal shared monthly fee controls passed');
      assert.deepEqual(browserErrors, []);
      console.log(JSON.stringify({ check: 'chromium_assistant', result: 'passed', pageAndProposalMs: proposalMs, confirmationMs }));
    } finally { await browser.close(); }
  } finally {
    server.kill('SIGTERM');
    await new Promise<void>(resolve => auth.close(() => resolve()));
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => prisma.$disconnect());
