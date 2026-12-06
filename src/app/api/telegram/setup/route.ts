import { NextRequest, NextResponse } from "next/server";
import {
  isTelegramEnabled,
  setTelegramWebhook,
  getTelegramWebhookInfo,
  setTelegramBotCommands,
} from "@/lib/telegram/telegram";
import { getRole } from "@/lib/role";

export const dynamic = "force-dynamic";

/**
 * Setup and verify the Telegram Bot Webhook.
 * URL: /api/telegram/setup
 */
export async function GET(req: NextRequest) {
  try {
    if ((await getRole()) !== "superadmin") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!isTelegramEnabled()) {
      return NextResponse.json({ error: "Telegram integration is disabled" }, { status: 503 });
    }
    const appUrl = process.env.NEXT_PUBLIC_APP_URL || "https://www.snapschool.academy";
    const webhookUrl = `${appUrl}/api/telegram/webhook`;
    const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
    if (!secret) {
      return NextResponse.json({ error: "Telegram webhook secret is required" }, { status: 503 });
    }

    // Check query param action: ?action=info or ?action=set or ?action=commands
    const action = req.nextUrl.searchParams.get("action") || "set";

    if (action === "commands") {
      const cmdResult = await setTelegramBotCommands();
      return NextResponse.json({ ok: true, commandsResult: cmdResult });
    }

    if (action === "info") {
      const info = await getTelegramWebhookInfo();
      return NextResponse.json({
        ok: true,
        webhookInfo: info,
      });
    }

    // Set webhook & bot commands
    const setResult = await setTelegramWebhook(webhookUrl, secret);
    const cmdResult = await setTelegramBotCommands();
    const updatedInfo = await getTelegramWebhookInfo();

    return NextResponse.json({
      ok: true,
      result: setResult,
      commandsResult: cmdResult,
      webhookUrl,
      webhookInfo: updatedInfo,
    });
  } catch (error: any) {
    console.error("[Telegram Setup Error]:", error);
    return NextResponse.json(
      { ok: false, error: error.message },
      { status: 500 }
    );
  }
}
