import assert from "node:assert/strict";
import { test } from "node:test";
import { GoogleGenerativeAI } from "@google/generative-ai";
import { transcribeMobileAudio } from "../lib/agent/mobileAgent";
import { getExactSchoolRead } from "../lib/agent/schoolRead";
import { resetModelHealthForTests } from "../lib/agent/modelRuntime";

test("French web dictation uses school context, preserves amounts and can fall back", async t => {
  const oldKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = "synthetic";
  t.after(() => {
    resetModelHealthForTests();
    if (oldKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = oldKey;
  });
  const models: string[] = [];
  let transcript = "50";
  let failNext = false;
  let prompt = "";
  t.mock.method(GoogleGenerativeAI.prototype, "getGenerativeModel", ({ model }: { model: string }) => {
    models.push(model);
    return {
      async generateContent(parts: { text?: string }[]) {
        prompt = parts[1].text ?? "";
        if (failNext) {
          failNext = false;
          throw Object.assign(new Error("Unavailable"), { status: 503 });
        }
        return { response: { text: () => transcript } };
      },
    };
  });
  resetModelHealthForTests();
  assert.equal(await transcribeMobileAudio("AAAA", "audio/webm", undefined, "fr"), "50");
  assert.match(prompt, /français de Tunisie/);
  assert.equal(models.shift(), "gemini-3.5-flash-lite");
  transcript = "1\n00:00.000 --> 00:01.000\nListe des classes.";
  assert.equal(await transcribeMobileAudio("AAAA"), "Liste des classes.");
  assert.equal(models.shift(), "gemini-3.5-transcribe");
  assert.doesNotMatch(prompt, /français de Tunisie/);
  failNext = true;
  transcript = "Liste de classe.";
  const text = await transcribeMobileAudio("AAAA", "audio/mp4", undefined, "fr");
  assert.equal(getExactSchoolRead(text)?.name, "get_classes");
  assert.deepEqual(models, ["gemini-3.5-flash-lite", "gemini-3.5-transcribe"]);
  transcript = "NO_SPEECH";
  assert.equal(await transcribeMobileAudio("AAAA", "audio/ogg", undefined, "fr"), "");
});
