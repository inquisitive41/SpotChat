// Answers the bot's /start command and inline queries. It runs on Supabase because Telegram
// cannot reach the production server. Deploy with JWT verification off: Telegram authenticates
// with the secret_token passed to setWebhook (TELEGRAM_WEBHOOK_SECRET).
// Keep the replies in step with apps/api/app/routers/telegram.py.
//
// It also sends chat notifications for the API, which cannot reach api.telegram.org:
// requests with the X-SpotChat-Notify-Secret header (NOTIFY_SECRET) are sent with the bot
// (TELEGRAM_BOT_TOKEN). See apps/api/app/services/notifications.py.

const START_MESSAGE =
  "👋 Добро пожаловать в SpotChat!\n\nНаходите людей рядом, знакомьтесь и общайтесь.";
const OPEN_BUTTON_TEXT = "🚀 Открыть SpotChat";
const INLINE_BUTTON_TEXT = "Открыть SpotChat";

function sameSecret(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function sendNotification(req: Request): Promise<Response> {
  const secret = Deno.env.get("NOTIFY_SECRET") ?? "";
  const token = Deno.env.get("TELEGRAM_BOT_TOKEN") ?? "";
  const given = req.headers.get("X-SpotChat-Notify-Secret") ?? "";
  if (!secret || !token || !sameSecret(given, secret)) {
    return new Response("Forbidden", { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const webAppUrl = Deno.env.get("WEB_APP_URL") ?? "https://spotchat.uz/";
  const chatId = body?.chat_id;
  const text = typeof body?.text === "string" ? body.text.slice(0, 500) : "";
  const url = typeof body?.url === "string" ? body.url : "";
  const buttonText = typeof body?.button_text === "string" ? body.button_text.slice(0, 40) : "Открыть";
  // Only buttons that open SpotChat itself
  if (!Number.isSafeInteger(chatId) || !text || !url.startsWith(webAppUrl.replace(/\/?$/, "/"))) {
    return new Response("Bad request", { status: 400 });
  }

  const telegram = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: chatId,
      text,
      reply_markup: { inline_keyboard: [[{ text: buttonText, web_app: { url } }]] },
    }),
  });
  const result = await telegram.json().catch(() => ({}));
  // 403: the person has not started the bot or has blocked it; nothing to retry
  return Response.json({ ok: !!result.ok, error_code: result.error_code ?? null }, {
    status: result.ok || telegram.status === 403 ? 200 : 502,
  });
}

Deno.serve(async (req: Request) => {
  if (req.headers.has("X-SpotChat-Notify-Secret")) {
    return sendNotification(req);
  }

  const secret = Deno.env.get("TELEGRAM_WEBHOOK_SECRET");
  if (!secret || req.headers.get("X-Telegram-Bot-Api-Secret-Token") !== secret) {
    return new Response("Forbidden", { status: 403 });
  }

  const update = await req.json().catch(() => null);
  const webApp = { url: Deno.env.get("WEB_APP_URL") ?? "https://spotchat.uz/" };

  // Inline mode: "@bot" typed in any chat shows the open button above the results
  const inlineQuery = update?.inline_query;
  if (inlineQuery?.id) {
    return Response.json({
      method: "answerInlineQuery",
      inline_query_id: inlineQuery.id,
      results: [],
      cache_time: 300,
      button: { text: INLINE_BUTTON_TEXT, web_app: webApp },
    });
  }

  const message = update?.message;
  const command = (message?.text ?? "").trim().split(/\s+/)[0].split("@")[0];

  // Web App buttons are only allowed in private chats
  if (message?.chat?.type !== "private" || command !== "/start") {
    return Response.json({});
  }

  // Telegram executes the method returned in the webhook response
  return Response.json({
    method: "sendMessage",
    chat_id: message.chat.id,
    text: START_MESSAGE,
    reply_markup: {
      inline_keyboard: [[{ text: OPEN_BUTTON_TEXT, web_app: webApp }]],
    },
  });
});
