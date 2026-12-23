import io
import json
import urllib.error

import pytest

from scripts.setup_telegram_bot import TelegramError, make_call, run

URL = "https://spotchat.uz/"
TOKEN = "123456:secret-token"


class FakeBot:
    def __init__(self, supports_inline=True, webhook=None):
        self.calls = []
        self.supports_inline = supports_inline
        self.webhook = webhook if webhook is not None else {"url": "https://example.com/hook"}

    def __call__(self, method, params):
        self.calls.append((method, params))
        if method == "getMe":
            return {"username": "spot_bot", "supports_inline_queries": self.supports_inline}
        if method == "getWebhookInfo":
            return self.webhook
        return True


def test_sets_menu_button_descriptions_and_commands():
    bot = FakeBot()
    assert run(bot, URL, out=lambda _: None) == []
    methods = [m for m, _ in bot.calls]
    assert methods == ["getMe", "setChatMenuButton", "setMyDescription", "setMyShortDescription",
                       "setMyCommands", "getWebhookInfo"]
    menu = bot.calls[1][1]
    assert "chat_id" not in menu
    assert menu["menu_button"] == {"type": "web_app", "text": "Открыть", "web_app": {"url": URL}}


def test_warns_about_what_only_botfather_or_webhook_can_fix():
    bot = FakeBot(supports_inline=False, webhook={"url": "https://example.com/hook", "allowed_updates": ["message"]})
    warnings = run(bot, URL, out=lambda _: None)
    assert any("/setinline" in w for w in warnings)
    assert any("inline_query" in w for w in warnings)
    assert any("No webhook" in w for w in run(FakeBot(webhook={"url": ""}), URL, out=lambda _: None))


def test_rejects_non_https_url():
    with pytest.raises(TelegramError):
        run(FakeBot(), "http://spotchat.uz/", out=lambda _: None)


class FakeResponse(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *args):
        self.close()


def test_call_returns_result_and_hides_token_in_errors():
    def ok_opener(request, timeout):
        assert request.get_method() == "POST"
        assert json.loads(request.data) == {"a": 1}
        return FakeResponse(json.dumps({"ok": True, "result": 42}).encode())

    assert make_call(TOKEN, ok_opener)("getMe", {"a": 1}) == 42

    def failing_opener(request, timeout):
        body = io.BytesIO(json.dumps({"ok": False, "description": "Unauthorized"}).encode())
        raise urllib.error.HTTPError(request.full_url, 401, "Unauthorized", {}, body)

    with pytest.raises(TelegramError) as exc:
        make_call(TOKEN, failing_opener)("getMe", {})
    assert "Unauthorized" in str(exc.value)
    assert TOKEN not in str(exc.value)
    assert exc.value.__cause__ is None
