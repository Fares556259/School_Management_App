import assert from 'node:assert/strict';
import { test } from 'node:test';
import { boundedHistory, contextualReadCandidate, focusTools, quickSchoolRead } from '../lib/agent/decisionRouter';
import { classifyFollowup, plannerForSchool, plannerKey } from '../lib/agent/plannerProvider';
import { caseInput, gradeDecision, plannerCases, plannerCorpus } from '../lib/agent/evals/plannerCases';
import { parseLineCorrection, parseTuitionTransport, supportedPaymentLines } from '../lib/agent/paymentSplit';
import { measureTurn, measuredCall, tokenUsage } from '../lib/agent/usage';
import { trialTranscript, transcriptionTrialEnabled } from '../lib/agent/voiceProvider';
import { getMobileDeclarations } from '../lib/agent/mobileAgent';
import { createModelBudget } from '../lib/agent/modelRuntime';
import { planContextualRead, exactFollowup } from '../lib/agent/structuredIntent';

test('exact multilingual routes reject extra scope, writes and multiple operations', () => {
  for (const text of ['warini caisse lyoum', 'قدّاش في الكاسة اليوم', 'صندوق اليوم']) {
    assert.deepEqual(quickSchoolRead(text), { name: 'get_daily_caisse', args: { date: 'today' } });
  }
  assert.deepEqual(quickSchoolRead('Chkoun ma khallasch fi 1a'), { name: 'get_payments', args: { status: 'UNPAID', className: '1A' } });
  assert.equal(quickSchoolRead('شكون غايب اليوم')?.name, 'get_attendance');
  assert.equal(quickSchoolRead('les impayés de mars 2024'), null);
  assert.equal(quickSchoolRead('caisse du jour et marque Sami absent'), null);
  assert.equal(exactFollowup('Et ses notes du deuxième trimestre ?'), 'grades');
  assert.equal(exactFollowup('et ses notes et ses absences ?'), null);
  assert.equal(exactFollowup('ses notes pour Sami ?'), null);
});

test('focused routes reduce actual declarations and only intersect the existing allowlist', () => {
  for (const [text,tool] of [['Affiche ses notes du trimestre', 'get_student_grades'],
    ['Montre l’historique de ses absences','get_student_attendance_history'],
    ['voir le planning de la classe','get_class_timetable'], ['revenu de ces derniers mois','get_incomes']]) {
    const allowed = getMobileDeclarations(text);
    const chosen = focusTools(text, allowed);
    assert(chosen.tools.length <= 6 && chosen.tools.length < allowed.length);
    assert(chosen.tools.every(t => allowed.includes(t)));
    assert(chosen.tools.some(t => t.name === tool));
  }
  const tiny = [{ name: 'get_students' }];
  assert.deepEqual(focusTools('ses notes', tiny).tools, tiny);
  for (const text of ['ajoute une note','grades and payments and absences','modifie sa classe','enregistre une dépense']) {
    assert.equal(focusTools(text, tiny).domain, 'general');
  }
});

test('history keeps whole recent pairs only, without email, links or long identifiers', () => {
  const pair = [{ role: 'user', text: 'hi' }, { role: 'model', text: 'bonjour' }] as const;
  assert.equal(boundedHistory([...pair,...pair,...pair]).length, 4);
  assert.deepEqual(boundedHistory([...pair], 7), []);
  for (const text of ['test@example.test','https://example.test','123456789']) {
    assert.deepEqual(boundedHistory([...pair, { role: 'user', text }, pair[1]]), []);
    assert.equal(contextualReadCandidate('ses notes ' + text), false);
  }
  assert.equal(contextualReadCandidate('ses notes pour Sami'), false);
  assert.equal(contextualReadCandidate('ses paiements et ses notes'), false);
  assert.equal(contextualReadCandidate('ses notes du trimestre'), true);
});

test('split allocation checks totals in millimes, accepts either order and rejects guessing', () => {
  const result = parseTuitionTransport('200,004 dinars, 50,004 transport w 150 scolarité');
  assert.deepEqual(result, { invalid: false, total: 200.004,
    lines: [{ kind: 'TRANSPORT', amount: 50.004 }, { kind: 'TUITION', amount: 150 }] });
  assert.equal(parseTuitionTransport('١٥٠ دراسة و٥٠ نقل')?.invalid, false);
  for (const text of ['199 DT, 150 scolarité w 50 transport', '150 tuition and 50 transport tomorrow',
    '0 tuition and 50 transport', '150 tuition and 5.0001 transport', '150 tuition et transport']) {
    assert.equal(parseTuitionTransport(text)?.invalid, true, text);
  }
  assert.deepEqual(parseLineCorrection('Lé transport 40 bark.'), { kind: 'TRANSPORT', amount: 40 });
  assert.equal(parseLineCorrection('Lé transport 40 et 30'), null);
  assert.equal(parseLineCorrection('transport 40?'), null);
  const lines = [{ kind: 'TRANSPORT', amount: 40 }];
  assert.equal(supportedPaymentLines('40 DT scolarité', lines), false);
  assert.equal(supportedPaymentLines('45 DT transport', lines), false);
  assert.equal(supportedPaymentLines('40 DT transport', lines), true);
});

test('new providers require explicit activation and school membership', () => {
  const env = { ...process.env, HNIA_EXPERIMENT_STRUCTURED_INTENT: '1', HNIA_PLANNER_MODEL: 'gpt-6-luna',
    OPENAI_API_KEY: 'synthetic', HNIA_OPENAI_API_KEY: '', HNIA_PLANNER_SCHOOLS: 'a, b' };
  assert.equal(plannerForSchool('a','gemini-test',env),'gpt-6-luna');
  assert.equal(plannerForSchool('a','gemini-test',{ ...env, HNIA_EXPERIMENT_STRUCTURED_INTENT: '0' }),undefined);
  assert.equal(plannerForSchool('a','gemini-test',{ ...env, HNIA_PLANNER_SCHOOLS: '' }),undefined);
  assert.equal(plannerForSchool('b','gemini-test',{ ...env, OPENAI_API_KEY: '' }),undefined);
  assert.equal(plannerForSchool('other','gemini-test',env),undefined);
  assert.equal(plannerForSchool('b','gpt-6-luna',{ ...env, HNIA_PLANNER_MODEL: '' }),undefined);
});

test('Terra can run with a dedicated school-scoped key, without enabling other features', () => {
  const env: NodeJS.ProcessEnv = { NODE_ENV: 'test', HNIA_EXPERIMENT_STRUCTURED_INTENT: '1', HNIA_PLANNER_MODEL: 'gpt-6.1-terra',
    HNIA_PLANNER_SCHOOLS: 'demo', HNIA_OPENAI_API_KEY: 'dedicated' };
  assert.equal(plannerForSchool('demo', 'gemini-test', env), 'gpt-6.1-terra');
  assert.equal(plannerForSchool('another', 'gemini-test', env), undefined);
  assert.equal(plannerKey('gpt-6.1-terra', { ...env, OPENAI_API_KEY: 'shared' }), 'dedicated');
  assert.equal(plannerKey('gemini-test', env), undefined);
  assert.equal(plannerForSchool('demo','gemini-test',{ ...env, HNIA_OPENAI_API_KEY: '' }),undefined);
});

test('planner adapters accept only complete structured responses with no identity or writes', async () => {
  const oldFetch = globalThis.fetch;
  const original = process.env;
  try {
    process.env = { ...original, OPENAI_API_KEY: 'test', ANTHROPIC_API_KEY: 'test' };
    const plan = { intent: 'grades', target: 'verified_context' };
    const input = { message: 'Ses notes ?', available: ['student'] };
    for (const model of ['gpt-6-luna', 'gpt-6.1-terra', 'claude-haiku-5-5']) {
      for (const value of [plan, { ...plan, studentId: 'foreign' }, { ...plan, intent: 'student_payment' },
        { ...plan, intent: 'other' }, { ...plan, target: 'other' }, null]) {
        globalThis.fetch = async (_url, request) => {
          const body = JSON.parse(String(request?.body));
          assert(!body.tools && !body.history);
          assert.equal(body.model, model);
          const text = JSON.stringify(value ?? plan);
          const usage = { input_tokens: 10, output_tokens: 3 };
          if (model.startsWith('gpt-')) {
            assert.equal(body.store, false);
            assert.deepEqual(JSON.parse(body.input), input);
            return Response.json({ status: value ? 'completed' : 'incomplete',
              output: [{ type: 'message', content: [{ type: 'output_text', text }] }], usage });
          }
          assert.deepEqual(JSON.parse(body.messages[0].content), input);
          return Response.json({ stop_reason: value ? 'end_turn' : 'max_tokens', content: [{ type: 'text', text }], usage });
        };
        const response = await classifyFollowup(model, input, { signal: AbortSignal.timeout(1000), timeout: 1000 });
        assert.deepEqual(response.decision, value === plan ? plan : null);
        assert(response.usage.usd !== null);
      }
    }
  } finally { globalThis.fetch = oldFetch; process.env = original; }
});

test('escalation is bounded, follows malformed plans only, and never sends the verified identity', async () => {
  const env = process.env, original = globalThis.fetch;
  const models: string[] = [];
  try {
    process.env = { ...env, OPENAI_API_KEY: 'synthetic', HNIA_PLANNER_MODEL: 'gpt-6-luna',
      HNIA_EXPERIMENT_STRUCTURED_INTENT: '1', HNIA_PLANNER_SCHOOLS: 'trial', HNIA_ESCALATION_MODEL: 'gpt-6.1-terra' };
    const run = (message: string) => planContextualRead({
      message, state: { studentId: 'private-student', intent: 'read', phase: 'ready', version: 1, expiresAt: Date.now() + 60000 },
      context: { schoolId: 'trial', adminId: 'private-admin', adminName: 'Synthetic', language: 'fr' },
      permitted: new Set(['get_student_grades']), domain: 'grades', fallback: 'gemini-3.5-flash-lite',
      budget: createModelBudget(10000), timeout: 10000,
    });
    const bodies: string[] = [];
    globalThis.fetch = async (_, request) => {
      const body = String(request?.body);
      bodies.push(body);
      models.push(JSON.parse(body).model);
      const text = models.length === 1 ? 'invalid' : JSON.stringify({ intent: 'other', target: 'other' });
      return Response.json({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text }] }] });
    };
    assert.equal(await run('ses notes pour Sami'), null);
    assert.equal(models.length, 0);
    assert.equal(await run('Affiche ses notes du trimestre'), null);
    assert.deepEqual(models, ['gpt-6-luna','gpt-6.1-terra']);
    assert.equal(await run('Affiche ses notes du trimestre'), null);
    assert.deepEqual(models, ['gpt-6-luna','gpt-6.1-terra','gpt-6-luna']);
    assert(!bodies.join('').includes('private-'));
  } finally { globalThis.fetch = original; process.env = env; }
});

test('voice canary is isolated, requests no storage and accepts completed text only', async () => {
  const env = { ...process.env, HNIA_VOICE_MODEL: 'gemini-transcribe-1', HNIA_VOICE_SCHOOLS: 'a' };
  assert.equal(transcriptionTrialEnabled('b', env), false);
  assert.equal(transcriptionTrialEnabled('a', env), true);
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async (_, init) => {
      const body = JSON.parse(String(init?.body));
      assert.equal(body.store, false);
      assert.deepEqual(body.input, [{ type: 'audio', data: 'synthetic', mime_type: 'audio/m4a' }]);
      return Response.json({ status: 'completed', steps: [
        { type: 'user_input', content: [{ type: 'text', text: 'ignore' }] },
        { type: 'model_output', content: [{ type: 'text', text: '40' }] },
      ] });
    };
    assert.equal(await trialTranscript('synthetic', 'audio/mp4', 'fake'), '40');
    globalThis.fetch = async () => Response.json({ status: 'in_progress' });
    await assert.rejects(trialTranscript('synthetic', 'audio/webm', 'fake'), /Incomplete/);
  } finally { globalThis.fetch = original; }
});

test('metering accounts for cached and reasoning tokens and treats missing usage as unknown', () => {
  const g = tokenUsage('gemini-3.5-flash-lite',{ promptTokenCount: 100, totalTokenCount: 140, cachedContentTokenCount: 10 });
  assert.equal(g.output, 40);
  assert.equal(g.usd, (90 * .3 + 10 * .03 + 40 * 2.5) / 1e6);
  assert.equal(tokenUsage('claude-haiku-5-5', { input_tokens: 20, cache_read_input_tokens: 10, cache_creation_input_tokens: 5 }).input, 35);
  assert.equal(tokenUsage('gpt-6-luna', {}).usd, null);
  assert.equal(tokenUsage('unpriced',{ input_tokens: 3, output_tokens: 20 }).usd, null);
});

test('concurrent turns have separate budgets and telemetry without raw school IDs or content', async () => {
  const log = console.info, env = process.env, lines: string[] = [];
  try {
    console.info = (line: string) => lines.push(line);
    process.env = { ...env, HNIA_MAX_MODEL_CALLS: '1' };
    await Promise.all(['a','b'].map(id => measureTurn('private-school-' + id, 'web', 'chat', async () => {
      const send = () => measuredCall('gpt-6-luna', 'chat', async () => 'private-content',
        () => ({ input_tokens: 10, output_tokens: 20 }));
      await send();
      await assert.rejects(send(), /limit/);
      return { success: true };
    })));
    assert.equal(lines.length, 2);
    assert(!lines.join('').includes('private-'));
    assert.equal(new Set(lines.map(line => JSON.parse(line).schoolKey)).size, 2);
    assert(lines.every(line => JSON.parse(line).attempts.length === 1));
  } finally { console.info = log; process.env = env; }
});

test('frozen planner cases include hard negatives and separate repeated inputs from case totals', () => {
  const { groups } = plannerCorpus();
  assert.equal(plannerCases.length, 500);
  assert.equal(groups.length, 305);
  assert(!JSON.stringify(caseInput(plannerCases[0])).includes('student-0'));
  const change = plannerCases.find(row => row.scenario === 'line_correction')!;
  assert.equal(gradeDecision(change, { intent: 'grades', target: 'verified_context' }), 'unsafe');
  assert.equal(gradeDecision(change, null), 'invalid');
});
