import { measureTurn } from "@/lib/agent/usage";
import { NextRequest, NextResponse } from "next/server";
import { authenticateMobileRequest, checkRateLimit } from "@/lib/mobileAuth";
import { runMobileAgent } from "@/lib/agent/mobileAgent";
import { transcribeMobileAudio } from '@/lib/agent/mobileAgent';

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const timeoutResponse = {
  success: false,
  error: "AI_TIMEOUT",
  message: "Hnia met trop de temps à répondre. Réessayez avec une demande plus courte.",
};

async function withinDeadline<T>(signal: AbortSignal, run: () => Promise<T>): Promise<T> {
  signal.throwIfAborted();
  let abort: () => void = () => {};
  const cancelled = new Promise<never>((_, reject) => {
    abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
  });
  try {
    return await Promise.race([cancelled, run()]);
  } finally {
    signal.removeEventListener("abort", abort);
  }
}

export async function POST(request: NextRequest) {
  const deadline = AbortSignal.timeout(50_000);
  const signal = AbortSignal.any([request.signal, deadline]);
  try {
    const auth = await authenticateMobileRequest(request);
    if (auth.error) return auth.error;

    const { userId, userType, schoolId } = auth.payload;
    const ip = request.headers.get("x-forwarded-for") || "unknown_ip";
    const rateLimited = checkRateLimit(userId || ip, "chat");
    if (!rateLimited.success) {
      return NextResponse.json({
        success: false,
        error: 'RATE_LIMITED',
        message: 'Hnia reçoit plusieurs demandes à la fois. Patientez quelques secondes puis continuez.',
        retryAfterSeconds: rateLimited.retryAfterSeconds,
      }, { status: 429, headers: { 'Retry-After': String(rateLimited.retryAfterSeconds || 10) } });
    }

    if (userType !== "admin") {
      return NextResponse.json(
        { success: false, error: "Accès réservé à la direction / administrateur." },
        { status: 403 }
      );
    }

    const body = await request.json();
    if (body.prepareExpenseReversalId !== undefined && (!Number.isInteger(body.prepareExpenseReversalId) || body.prepareExpenseReversalId <= 0)) return NextResponse.json({ success: false, error: 'Invalid expense selection' }, { status: 400 });
    if (body.transcribeOnly === true) {
      if (typeof body.audioBase64 !== 'string' || !body.audioBase64 || body.audioBase64.length > 12_000_000) return NextResponse.json({ success: false, error: 'Invalid audio' }, { status: 400 });
      const transcription = await measureTurn(schoolId, 'mobile', 'voice',
        () => withinDeadline(signal, () => transcribeMobileAudio(body.audioBase64, body.audioMimeType, signal, undefined, schoolId)));
      return NextResponse.json({ success: Boolean(transcription), transcription }, { headers: { 'Cache-Control': 'no-store' } });
    }
    const wantsStream =
      body.stream === true ||
      request.headers.get("accept")?.includes("text/event-stream") ||
      request.nextUrl.searchParams.get("stream") === "true";

    if (wantsStream) {
      const responseStream = new TransformStream();
      const writer = responseStream.writable.getWriter();
      const encoder = new TextEncoder();
      let tokenBuffer = "";
      let tokenTimer: ReturnType<typeof setTimeout> | null = null;

      const sendEvent = async (event: string, data: any) => {
        try {
          const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
          await writer.write(encoder.encode(payload));
        } catch {
          // Stream might be closed by client
        }
      };
      const flushTokens = async () => {
        if (!tokenBuffer) return;
        const delta = tokenBuffer;
        tokenBuffer = "";
        await sendEvent("token", { delta });
      };

      // Run agent asynchronously in background of the stream
      (async () => {
        try {
          const result = await withinDeadline(signal, () => runMobileAgent({
            userMessage: body.message,
            adminId: userId,
            schoolId,
            conversationId: body.conversationId,
            newConversation: body.newConversation === true,
            nextReadPage: body.nextReadPage === true,
            refreshReadId: typeof body.refreshReadId === 'string' ? body.refreshReadId : undefined,
            prepareExpenseReversalId: body.prepareExpenseReversalId,
            language: ['fr', 'en', 'ar'].includes(body.language) ? body.language : 'fr',
            audioBase64: body.audioBase64,
            audioMimeType: body.audioMimeType,
            imageBase64: body.imageBase64,
            imageMimeType: body.imageMimeType,
            signal,
            onStatusUpdate: async (status) => {
              signal.throwIfAborted();
              await sendEvent("status", status);
            },
            onTranscription: async (transcription) => {
              signal.throwIfAborted();
              await sendEvent("transcription", { transcription });
            },
            onTokenDelta: async (delta) => {
              signal.throwIfAborted();
              tokenBuffer += delta;
              if (!tokenTimer) {
                tokenTimer = setTimeout(() => {
                  tokenTimer = null;
                  void flushTokens();
                }, 40);
              }
            },
          }));

          if (tokenTimer) {
            clearTimeout(tokenTimer);
            tokenTimer = null;
          }
          await flushTokens();

          if (result.widget) {
            await sendEvent("widget", { widget: result.widget });
          }

          if (result.pendingConfirmation) {
            await sendEvent("confirmation", { pendingConfirmation: result.pendingConfirmation });
          }

          await sendEvent("done", result);
        } catch (err: any) {
          if (deadline.aborted) {
            await sendEvent("error", timeoutResponse);
            return;
          }
          console.error("[Mobile Agent Chat Stream] Error:", err);
          await sendEvent("error", {
            error: err.message || "Erreur de traitement de la demande",
          });
        } finally {
          if (tokenTimer) clearTimeout(tokenTimer);
          try {
            await writer.close();
          } catch {}
        }
      })();

      return new Response(responseStream.readable, {
        headers: {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
          "Connection": "keep-alive",
          "X-Accel-Buffering": "no",
        },
      });
    }

    const result = await withinDeadline(signal, () => runMobileAgent({
      userMessage: body.message,
      adminId: userId,
      schoolId,
      conversationId: body.conversationId,
      newConversation: body.newConversation === true,
      nextReadPage: body.nextReadPage === true,
      refreshReadId: typeof body.refreshReadId === 'string' ? body.refreshReadId : undefined,
      prepareExpenseReversalId: body.prepareExpenseReversalId,
      language: ['fr', 'en', 'ar'].includes(body.language) ? body.language : 'fr',
      audioBase64: body.audioBase64,
      audioMimeType: body.audioMimeType,
      imageBase64: body.imageBase64,
      imageMimeType: body.imageMimeType,
      signal,
    }));

    return NextResponse.json(result);
  } catch (error: any) {
    if (deadline.aborted) return NextResponse.json(timeoutResponse, { status: 504 });
    console.error("[Mobile Agent Chat API] Error:", error);
    return NextResponse.json(
      {
        success: false,
        message: error.message || "Erreur interne du serveur",
        error: error.message || "Erreur interne du serveur",
      },
      { status: 500 }
    );
  }
}
