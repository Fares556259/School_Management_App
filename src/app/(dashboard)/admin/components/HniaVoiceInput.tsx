"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, LoaderCircle, Mic, RotateCcw, X } from "lucide-react";
import { useLanguage } from "@/lib/translations/LanguageContext";
import { transcribeHniaWebNote } from "../actions/hniaActions";

type Stage = "idle" | "permission" | "recording" | "transcribing" | "retry";

function stopRecorder(recorder: MediaRecorder | null) {
  if (!recorder) return;
  if (recorder.state !== "inactive") recorder.stop();
  recorder.stream.getTracks().forEach(track => track.stop());
}

export default function HniaVoiceInput({ disabled, onBusy, onText, onError }: {
  disabled: boolean;
  onBusy: (busy: boolean) => void;
  onText: (text: string) => void;
  onError: (message: string) => void;
}) {
  const { locale } = useLanguage();
  const tr = (fr: string, en: string, ar: string) => locale === "fr" ? fr : locale === "ar" ? ar : en;
  const [stage, setStage] = useState<Stage>("idle");
  const [seconds, setSeconds] = useState(0);
  const host = useRef<HTMLDivElement>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const version = useRef(0);
  const clip = useRef<Blob | null>(null);

  const discard = useCallback(() => {
    version.current++;
    stopRecorder(recorder.current);
    recorder.current = null;
    clip.current = null;
    onBusy(false);
    setStage("idle");
  }, [onBusy]);

  useEffect(() => {
    const dialog = host.current?.closest("dialog");
    // The dashboard keeps a closed dialog mounted to preserve its draft.
    function close() {
      if (stage !== "idle") discard();
    }
    function hide() { if (document.hidden && recorder.current) close(); }
    dialog?.addEventListener("close", close);
    document.addEventListener("visibilitychange", hide);
    return () => {
      dialog?.removeEventListener("close", close);
      document.removeEventListener("visibilitychange", hide);
    };
  }, [stage, discard]);

  useEffect(() => () => {
    version.current++;
    stopRecorder(recorder.current);
  }, []);

  useEffect(() => {
    if (stage !== "recording") return;
    const start = Date.now();
    const timer = setInterval(() => {
      const elapsed = Math.floor((Date.now() - start) / 1000);
      setSeconds(elapsed);
      if (elapsed >= 60) stopRecorder(recorder.current);
    }, 250);
    return () => clearInterval(timer);
  }, [stage]);

  async function transcribe(id: number) {
    if (!clip.current) return;
    setStage("transcribing");
    onError("");
    const data = new FormData();
    data.set("language", locale);
    data.set("audio", clip.current, "voice." + clip.current.type.split(";")[0].split("/")[1]);
    try {
      const text = await transcribeHniaWebNote(data);
      if (id !== version.current) return;
      discard();
      if (text) onText(text);
      else onError(tr("Aucune parole détectée. Réessayez.", "No speech detected. Try again.", "لم نسمع كلامًا. أعد المحاولة."));
    } catch {
      if (id !== version.current) return;
      setStage("retry");
      onError(tr("Transcription indisponible. Réessayez ou annulez la note.", "Transcription unavailable. Retry or discard the note.", "تعذر تحويل الصوت. أعد المحاولة أو ألغِ التسجيل."));
    }
  }

  async function start() {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      onError(tr("Ce navigateur ne permet pas l’enregistrement audio.", "Recording is unavailable in this browser.", "التسجيل غير متاح في هذا المتصفح."));
      return;
    }
    const id = ++version.current;
    onError("");
    onBusy(true);
    setStage("permission");
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (version.current !== id || document.hidden) {
        stream.getTracks().forEach(track => track.stop());
        if (version.current === id) discard();
        return;
      }
      const mimeType = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"].find(type => MediaRecorder.isTypeSupported(type));
      if (!mimeType) throw new Error("Unsupported recording format");
      const audio = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 64000 });
      recorder.current = audio;
      const chunks: Blob[] = [];
      audio.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
      audio.onerror = () => {
        if (version.current !== id) return;
        discard();
        onError(tr("Enregistrement interrompu.", "Recording interrupted.", "توقف التسجيل."));
      };
      audio.onstop = () => {
        audio.stream.getTracks().forEach(track => track.stop());
        if (version.current !== id) return;
        recorder.current = null;
        clip.current = new Blob(chunks, { type: mimeType.split(";")[0] });
        void transcribe(id);
      };
      audio.start();
      setSeconds(0);
      setStage("recording");
    } catch {
      stream?.getTracks().forEach(track => track.stop());
      if (version.current !== id) return;
      discard();
      onError(tr("Micro indisponible. Vérifiez l’autorisation dans votre navigateur.", "Microphone unavailable. Check browser permissions.", "الميكروفون غير متاح. تحقّق من الإذن في المتصفح."));
    }
  }

  const label = tr("Dicter un message", "Dictate a message", "إملاء رسالة");
  const cancel = tr("Annuler la note", "Discard recording", "إلغاء التسجيل");
  const review = tr("Transcrire la note", "Transcribe recording", "تحويل التسجيل إلى نص");
  return <div ref={host} className="ms-auto flex items-center gap-1.5">
    {stage === "idle" ? <button type="button" className="ss-icon-button" disabled={disabled} title={label} aria-label={label} onClick={start}><Mic size={19} /></button> : <>
      <button type="button" className="ss-icon-button" title={cancel} aria-label={cancel} onClick={() => { discard(); onError(""); }}><X size={18} /></button>
      {stage === "recording" ? <>
        <span role="timer" dir="ltr" className="flex items-center gap-2 rounded-full bg-red-50 px-3 py-2 text-sm tabular-nums text-red-700">
          <span className="size-2 rounded-full bg-red-500 motion-safe:animate-pulse" />{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
        </span>
        <button type="button" title={review} aria-label={review} className="grid size-10 place-items-center rounded-xl bg-brand-600 text-white" onClick={() => stopRecorder(recorder.current)}><Check size={20} /></button>
      </> : stage === "retry" ?
        <button type="button" className="ss-button-secondary gap-2" onClick={() => void transcribe(version.current)}><RotateCcw size={14} />{tr("Réessayer", "Retry", "أعد المحاولة")}</button> :
        <span role="status" className="flex items-center gap-2 text-xs text-brand-700"><LoaderCircle size={16} className="motion-safe:animate-spin" />
          {stage === "permission" ? tr("Autorisez le micro", "Allow microphone", "اسمح بالميكروفون") : tr("Transcription…", "Transcribing…", "تحويل الصوت…")}
        </span>}
    </>}
  </div>;
}
