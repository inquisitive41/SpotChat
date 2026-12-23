// Answers the bot's /start command and inline queries. It runs on Supabase because Telegram
// cannot reach the production server. Deploy with JWT verification off: Telegram authenticates
// with the secret_token passed to setWebhook (TELEGRAM_WEBHOOK_SECRET).
// Keep the replies in step with apps/api/app/routers/telegram.py.

const START_MESSAGE =
  "👋 Добро пожаловать в SpotChat!\n\nНаходите людей рядом, знакомьтесь и общайтесь.";
const OPEN_BUTTON_TEXT = "🚀 Открыть SpotChat";
const INLINE_BUTTON_TEXT = "Открыть SpotChat";

Deno.serve(async (req: Request) => {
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
