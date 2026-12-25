import { measuredCall } from './usage';

const model = 'gemini-transcribe-1';

export function transcriptionTrialEnabled(schoolId?: string, env = process.env) {
  return Boolean(schoolId && env.HNIA_VOICE_MODEL === model &&
    env.HNIA_VOICE_SCHOOLS?.split(',').some(id => id.trim() === schoolId));
}

// Separate speech recognition from tool selection. A transcript still goes
// through the same user review or chat pipeline as the existing recorder.
export async function trialTranscript(audio: string, mime: string, key: string, signal?: AbortSignal) {
  const deadline = AbortSignal.timeout(6000);
  const result = await measuredCall(model, 'voice', async () => {
    const response = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
      method: 'POST', cache: 'no-store', redirect: 'error', signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
      headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
      body: JSON.stringify({ model, store: false,
        input: [{ type: 'audio', data: audio, mime_type: mime === 'audio/mp4' ? 'audio/m4a' : mime }] }),
    });
    if (!response.ok) throw new Error('Transcription unavailable');
    return await response.json() as { usage?: unknown; status: string;
      steps?: { type: string; content?: { type: string; text?: string }[] }[] };
  }, value => value.usage);
  if (result.status !== 'completed') throw new Error('Incomplete transcription');
  const parts = result.steps?.filter(step => step.type === 'model_output')
    .flatMap(step => step.content ?? []).filter(part => part.type === 'text');
  if (!parts?.length) throw new Error('Missing transcription');
  const transcript = parts.map(part => part.text).join(' ').trim();
  return /^(?:NO_SPEECH|EMPTY)$/i.test(transcript) ? '' : transcript;
}
