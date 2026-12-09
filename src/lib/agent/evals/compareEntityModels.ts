import { GoogleGenerativeAI } from '@google/generative-ai';
import { getMobileHniaModels } from '../modelRuntime';
import { students, scenarios } from './entityScenarios';

async function main() {
  const key = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!key) throw new Error('Model benchmark requires GEMINI_API_KEY or GOOGLE_API_KEY.');
  const provider = new GoogleGenerativeAI(key);
  const models = process.argv.slice(2);
  const batchSize = 16;
  for (const modelId of models.length ? models : getMobileHniaModels()) {
    const model = provider.getGenerativeModel({ model: modelId, generationConfig: { responseMimeType: 'application/json', temperature: 0 } });
    let recall = 0;
    let exact = 0;
    let completed = 0;
    const start = performance.now();
    let errorStatus: number | string | undefined;
    for (let offset = 0; offset < scenarios.length; offset += batchSize) {
      const batch = scenarios.slice(offset, offset + batchSize);
      try {
        const response = await model.generateContent(
          'Rank matching student identities for each search query. Keep all homonyms. Allow spelling errors and inverted names. Return JSON as an array of arrays of IDs, in query order. Use only the synthetic directory provided.\n' +
          JSON.stringify({ students, queries: batch.map(row => row.query) }),
          { timeout: 20_000 },
        );
        const answers: unknown = JSON.parse(response.response.text());
        if (!Array.isArray(answers) || answers.length !== batch.length) {
          errorStatus = 'INVALID_RESPONSE';
          continue;
        }
        completed += batch.length;
        batch.forEach(({ expected }, index) => {
          const ids = answers[index];
          if (!Array.isArray(ids)) return;
          if (expected.every(id => ids.includes(id))) recall++;
          if (expected.every(id => ids.includes(id)) && new Set(ids).size === expected.length) exact++;
        });
      } catch (error) {
        errorStatus = (error as { status?: number }).status || 'REQUEST_FAILED';
        break;
      }
    }
    console.log(JSON.stringify({ model: modelId, scenarios: scenarios.length, completed, recall, exact, elapsedMs: Math.round(performance.now() - start), errorStatus }));
    if (completed !== scenarios.length) process.exitCode = 1;
  }
}

main().catch(error => { console.error(error instanceof Error ? error.message : 'Benchmark failed'); process.exitCode = 1; });
