"""
Puts the SpotChat Mini App button everywhere the Bot API allows it to be set from code:
the menu button in every private chat, the bot's descriptions and the /start command.

The /start reply and the inline mode button come from the webhook
(supabase/functions/telegram-webhook and app/routers/telegram.py).

Every call is idempotent, so the script can be run again at any time. It needs
TELEGRAM_BOT_TOKEN and WEB_APP_URL in the environment. The production server cannot
reach api.telegram.org, so it is run from GitHub Actions (the bot job of .github/workflows/deploy.yml)
or any computer that can.

    python scripts/setup_telegram_bot.py
"""
import json
import os
import sys
import urllib.error
import urllib.request
from typing import Any, Callable, Dict, List, Optional, Tuple

MENU_BUTTON_TEXT = "Открыть"
DESCRIPTION = (
    "SpotChat — находите людей рядом, знакомьтесь и общайтесь прямо в Telegram.\n\n"
    "Нажмите «Открыть», чтобы начать."
)
SHORT_DESCRIPTION = "Находите людей рядом и общайтесь прямо в Telegram."
COMMANDS = [{"command": "start", "description": "Открыть SpotChat"}]


class TelegramError(Exception):
    pass


Call = Callable[[str, Dict[str, Any]], Any]


def make_call(token: str, opener: Callable[..., Any] = urllib.request.urlopen) -> Call:
    """Returns a function that calls one Bot API method. Errors never include the token."""

    def call(method: str, params: Dict[str, Any]) -> Any:
        request = urllib.request.Request(
            f"https://api.telegram.org/bot{token}/{method}",
            data=json.dumps(params).encode("utf-8"),
            headers={"Content-Type": "application/json"},
        )
        try:
            with opener(request, timeout=20) as response:
                body = json.loads(response.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            try:
                body = json.loads(exc.read().decode("utf-8"))
            except ValueError:
                raise TelegramError(f"{method}: HTTP {exc.code}") from None
        except urllib.error.URLError as exc:
            raise TelegramError(f"{method}: cannot reach Telegram ({exc.reason})") from None
        if not body.get("ok"):
            raise TelegramError(f"{method}: {body.get('description', 'unknown error')}")
        return body.get("result")

    return call


def setup_calls(web_app_url: str) -> List[Tuple[str, Dict[str, Any]]]:
    web_app = {"url": web_app_url}
    return [
        # No chat_id: the default menu button for every private chat with the bot
        ("setChatMenuButton", {"menu_button": {"type": "web_app", "text": MENU_BUTTON_TEXT, "web_app": web_app}}),
        ("setMyDescription", {"description": DESCRIPTION}),
        ("setMyShortDescription", {"short_description": SHORT_DESCRIPTION}),
        ("setMyCommands", {"commands": COMMANDS}),
    ]


def run(call: Call, web_app_url: str, out: Callable[[str], None] = print) -> List[str]:
    """Applies the setup and returns warnings about what only BotFather can change."""
    if not web_app_url.startswith("https://"):
        raise TelegramError("WEB_APP_URL must start with https://")

    bot = call("getMe", {})
    out(f"Bot: @{bot.get('username')}")

    for method, params in setup_calls(web_app_url):
        call(method, params)
        out(f"{method}: ok")

    warnings = []
    if not bot.get("supports_inline_queries"):
        warnings.append("Inline mode is off: enable it in @BotFather (/setinline) for the button under @bot in any chat.")

    webhook = call("getWebhookInfo", {})
    allowed: Optional[List[str]] = webhook.get("allowed_updates")
    if not webhook.get("url"):
        warnings.append("No webhook is set: /start and inline mode get no answer.")
    elif allowed and "inline_query" not in allowed:
        warnings.append("The webhook does not receive inline_query: set it again with inline_query in allowed_updates.")

    for warning in warnings:
        out(f"Warning: {warning}")
    return warnings


def main() -> int:
    token = os.getenv("TELEGRAM_BOT_TOKEN", "")
    web_app_url = os.getenv("WEB_APP_URL", "")
    if not token or not web_app_url:
        print("TELEGRAM_BOT_TOKEN and WEB_APP_URL must be set", file=sys.stderr)
        return 1
    try:
        run(make_call(token), web_app_url)
    except TelegramError as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
